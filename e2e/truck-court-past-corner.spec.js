/* Owner 2026-12-16 ("it doesn't allow any truck court to go past the building wall … it lets me drag it, but then it snaps back").
 * A truck court — on a DOCK wall and on an end wall — dragged past the building's corner stays there: grow past AND shrink back,
 * the trailer parking behind a dock court follows it, and a reload keeps it. Real inspector, logged out, measured on the saved
 * model in the HOST's frame (rotation-proof).
 * Run: BASE_URL=http://localhost:4173 npx playwright test e2e/truck-court-past-corner.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, addWallLayer, dragWallLayerEnd } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const hostOf = async (page) => (await plan(page)).find((e) => e.type === "building" && !e.dogEar);
async function boot(page, deg) {
  await startBlank(page);
  await page.getByRole("button", { name: "Building", exact: true }).click();
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 200, box.y + 260); await page.mouse.down();
  await page.mouse.move(box.x + 620, box.y + 400, { steps: 12 }); await page.mouse.up();
  await expect.poll(async () => !!(await hostOf(page))).toBe(true);
  const b = await hostOf(page);
  const pt = await page.evaluate((id) => { const r = document.querySelector(`[data-el-id="${id}"]`).querySelector("rect, path").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, b.id);
  await page.mouse.dblclick(pt.x, pt.y);
  await expect(page.getByTestId("building-header")).toBeVisible();
  if (deg) { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); await expect.poll(async () => Math.round((await hostOf(page)).rot)).toBe(deg); }
  return b;
}
const alongLen = (h, side, k) => {
  const rel = (((k.rot - h.rot) % 360) + 360) % 360, cross = Math.min(Math.abs(rel - 90), Math.abs(rel - 270)) < 45;
  return (side === "top" || side === "bottom") ? (cross ? k.h : k.w) : (cross ? k.w : k.h);
};
const endsOf = (h, side, k) => {
  const r = (h.rot * Math.PI) / 180, dx = k.cx - h.cx, dy = k.cy - h.cy, lx = dx * Math.cos(r) + dy * Math.sin(r), ly = -dx * Math.sin(r) + dy * Math.cos(r);
  const c = (side === "top" || side === "bottom") ? lx : ly, L = alongLen(h, side, k);
  return { lo: Math.round(c - L / 2), hi: Math.round(c + L / 2) };
};
const heldEnd = async (page, pick, side, end) => { const h = await hostOf(page); const k = (await plan(page)).find(pick); const e = endsOf(h, side, k); return end === "plus" ? e.lo : e.hi; };
const wallOf = (h, side) => ((side === "top" || side === "bottom") ? h.w : h.h);
const over = async (page, pick, side) => { const h = await hostOf(page); const k = (await plan(page)).find(pick); return k ? Math.round(alongLen(h, side, k) - wallOf(h, side)) : null; };

test.beforeEach(async ({ page }) => { await armPlannerHooks(page); });

for (const deg of [0, 315]) for (const end of ["plus", "minus"]) {
  test(`rot ${deg} · a DOCK-wall truck court drags past the building's ${end} corner, its trailer parking follows, it shrinks back, a reload keeps it`, async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, deg);
    const row = page.locator('[data-testid="wall-row"][data-role="dock"]').first(), side = await row.getAttribute("data-sides");
    await addWallLayer(row, "court"); await addWallLayer(row, "trailer");
    const isCourt = (e) => !!e.truckCourt, isTrailer = (e) => e.type === "trailer" && !!e.forCourt;
    await expect.poll(async () => !!(await plan(page)).find(isTrailer)).toBe(true);
    const court0 = (await plan(page)).find(isCourt);
    const held0 = await heldEnd(page, isCourt, side, end);
    await dragWallLayerEnd(page, await hostOf(page), side, court0, end, -120);           // grow OUT past the corner
    await expect.poll(() => over(page, isCourt, side), { message: "the court runs past the corner" }).toBeGreaterThan(60);
    expect(await heldEnd(page, isCourt, side, end), "only the GRABBED end moves; the other end stays put").toBe(held0);
    await expect(page.getByText(/Largest allowed is/), "a length dragged past the corner is not flagged as too long").toHaveCount(0);
    const grown = await over(page, isCourt, side);
    await expect.poll(() => over(page, isTrailer, side), { message: "its trailer parking follows" }).toBe(grown);
    expect(await heldEnd(page, isTrailer, side, end), "the trailer parking keeps the same held end").toBe(held0);
    await page.waitForTimeout(1500);
    await page.reload();
    await expect.poll(() => over(page, isCourt, side), { timeout: 20000, message: "kept through a reload" }).toBe(grown);
    // and back in: drag the same end inward, past the corner again → back inside the wall
    const courtNow = (await plan(page)).find(isCourt);
    await page.getByTestId("planner-canvas").click({ position: { x: 5, y: 5 } }).catch(() => {});
    await dragWallLayerEnd(page, await hostOf(page), side, courtNow, end, grown + 60);
    await expect.poll(() => over(page, isCourt, side), { message: "shrank back inside the wall" }).toBeLessThan(0);
  });

  test(`rot ${deg} · an END-wall truck court drags past the building's ${end} corner and stays through a reload`, async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, deg);
    const row = page.locator('[data-testid="wall-row"][data-role="ends"]').first(), side = await row.getAttribute("data-sides");
    await addWallLayer(row, "court");
    const isCourt = (e) => !!e.wallCourt;
    await expect.poll(async () => !!(await plan(page)).find(isCourt)).toBe(true);
    const held0 = await heldEnd(page, isCourt, side, end);
    await dragWallLayerEnd(page, await hostOf(page), side, (await plan(page)).find(isCourt), end, -120);
    await expect.poll(() => over(page, isCourt, side), { message: "the court runs past the corner" }).toBeGreaterThan(60);
    expect(await heldEnd(page, isCourt, side, end), "only the GRABBED end moves; the other end stays put").toBe(held0);
    const grown = await over(page, isCourt, side);
    await page.waitForTimeout(1500);
    await page.reload();
    await expect.poll(() => over(page, isCourt, side), { timeout: 20000 }).toBe(grown);
  });

  test(`rot ${deg} · an END-wall TRAILER PARKING row grows only from the grabbed ${end} end, past the corner`, async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, deg);
    const row = page.locator('[data-testid="wall-row"][data-role="ends"]').first(), side = await row.getAttribute("data-sides");
    await addWallLayer(row, "trailer");
    const isTr = (e) => e.type === "trailer" && !!e.wallTrailer;
    await expect.poll(async () => !!(await plan(page)).find(isTr)).toBe(true);
    const held0 = await heldEnd(page, isTr, side, end);
    await dragWallLayerEnd(page, await hostOf(page), side, (await plan(page)).find(isTr), end, -120);
    await expect.poll(() => over(page, isTr, side), { message: "runs past the corner" }).toBeGreaterThan(60);
    expect(await heldEnd(page, isTr, side, end), "only the GRABBED end moves").toBe(held0);
  });
  for (const [role, pre] of [["ends", []], ["ends", ["court"]], ["ends", ["trailer"]], ["ends", ["buffer"]], ["ends", ["court", "trailer"]], ["rear", []], ["dock", ["court"]], ["dock", ["court", "trailer"]]]) test(`rot ${deg} · a ${role}-wall ROAD${pre.length ? ` (after ${pre.join(" + ")})` : ""} (Owner 2026-12-16 "street adjacent to the building … can't extend it past the end wall") grows only from the grabbed ${end} end, past the corner, holds through a reload, then shrinks back`, async ({ page }) => {
    test.setTimeout(90_000);
    await boot(page, deg);
    const row = page.locator('[data-testid="wall-row"][data-role="' + role + '"]').first(), side = await row.getAttribute("data-sides");
    for (const k of pre) { await addWallLayer(row, k); await page.waitForTimeout(300); }
    await addWallLayer(row, "road");
    const isRd = (e) => e.type === "road" && !e.points && (!!e.attachedTo || !!e.prevZone);
    await expect.poll(async () => !!(await plan(page)).find(isRd)).toBe(true);
    const held0 = await heldEnd(page, isRd, side, end);
    await dragWallLayerEnd(page, await hostOf(page), side, (await plan(page)).find(isRd), end, -120);
    await expect.poll(() => over(page, isRd, side), { message: "the road runs past the corner" }).toBeGreaterThan(60);
    expect(await heldEnd(page, isRd, side, end), "only the GRABBED end moves").toBe(held0);
    const grown = await over(page, isRd, side);
    await page.keyboard.press("Control+z");
    await expect.poll(() => over(page, isRd, side), { message: "Ctrl+Z takes the extension back" }).toBeLessThan(grown - 30);
    await page.keyboard.press("Control+y");
    await expect.poll(() => over(page, isRd, side), { message: "redo brings it back" }).toBe(grown);
    await page.waitForTimeout(1500);
    await page.reload();
    await expect.poll(() => over(page, isRd, side), { timeout: 20000, message: "kept through a reload" }).toBe(grown);
    await page.getByTestId("planner-canvas").click({ position: { x: 5, y: 5 } }).catch(() => {});
    await dragWallLayerEnd(page, await hostOf(page), side, (await plan(page)).find(isRd), end, grown + 60);
    await expect.poll(() => over(page, isRd, side), { message: "shrank back inside the wall" }).toBeLessThan(0);
  });
}
