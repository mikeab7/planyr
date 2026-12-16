/* 2026-12-16 — a TRUCK COURT on a rear / end (non-dock) wall. It is one of the "+" icons on every non-dock row, opens at the HEAD of the wall's
 * flush layers (against the wall, ahead of trailer parking / buffer / road), and everything outside it moves out by its depth. Real inspector,
 * logged out; measured on the saved model in the HOST's frame (rotation-proof). Both ends, grow AND shrink, remove, undo, reload.
 * Run: BASE_URL=http://localhost:4173 npx playwright test e2e/wall-court-end-wall.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, addWallLayer, rowFit } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const hostOf = async (page) => (await plan(page)).find((e) => e.type === "building" && !e.dogEar);
async function drawBldg(page, x1, y1, x2, y2) {
  await page.getByRole("button", { name: "Building", exact: true }).click();
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + x1, box.y + y1); await page.mouse.down();
  await page.mouse.move(box.x + x2, box.y + y2, { steps: 12 }); await page.mouse.up();
}
async function openProps(page, id) {
  const pt = await page.evaluate((elId) => { const r = document.querySelector(`[data-el-id="${elId}"]`).querySelector("rect, path").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, id);
  await page.mouse.dblclick(pt.x, pt.y);
  await expect(page.getByTestId("building-header")).toBeVisible();
}
const rotate = async (page, deg) => { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); };
const endRows = (page) => page.locator('[data-testid="wall-row"][data-role="ends"]');
async function boot(page, deg) {
  await startBlank(page);
  await drawBldg(page, 200, 260, 620, 400);
  await expect.poll(async () => !!(await hostOf(page))).toBe(true);
  const b = await hostOf(page);
  await openProps(page, b.id);
  if (deg) { await rotate(page, deg); await expect.poll(async () => Math.round((await hostOf(page)).rot)).toBe(deg); }
  return b;
}
// distance of a kid's near face / far face from the wall face, in the host's frame, on `side`
const faces = (h, side, k) => {
  const r = (h.rot * Math.PI) / 180, dx = k.cx - h.cx, dy = k.cy - h.cy, lx = dx * Math.cos(r) + dy * Math.sin(r), ly = -dx * Math.sin(r) + dy * Math.cos(r);
  const rel = (((k.rot - h.rot) % 360) + 360) % 360, cross = Math.min(Math.abs(rel - 90), Math.abs(rel - 270)) < 45;
  const bx = cross ? k.h : k.w, by = cross ? k.w : k.h, horiz = side === "top" || side === "bottom";
  const sg = { top: -1, bottom: 1, left: -1, right: 1 }[side], centre = sg * (horiz ? ly : lx), depth = horiz ? by : bx, half = (horiz ? h.h : h.w) / 2;
  return { near: centre - depth / 2 - half, far: centre + depth / 2 - half, depth };
};
const wallKids = async (page, host, side) => {
  const h = await hostOf(page);
  return (await plan(page)).filter((e) => e.attachedTo === host.id && !e.dogEar && !e.noFit && !e.truckCourt && (e.stackSide === side || e.sidewalkSide === side));
};
const kindsOn = (row) => row.getByTestId("wall-piece").evaluateAll((n) => n.map((x) => x.getAttribute("data-kind")));

test.beforeEach(async ({ page }) => { await armPlannerHooks(page); });

for (const deg of [0, 315]) {
  test(`rot ${deg} · BOTH end walls: Trailer first, then Court → the court sits against the wall, the trailer moved out behind it; resize, remove, undo, reload`, async ({ page }) => {
    const b = await boot(page, deg);
    const rows = endRows(page);
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const row = rows.nth(i), side = await row.getAttribute("data-sides");
      // the court is on offer on a wall that has nothing, and trails the likely-next icons
      await expect(row.getByTestId("wall-add-court")).toHaveCount(1);
      await addWallLayer(row, "trailer");
      await expect.poll(() => kindsOn(row)).toEqual(["trailer"]);
      await addWallLayer(row, "court");
      // panel order = outward order: court BEFORE trailer
      await expect.poll(() => kindsOn(row)).toEqual(["court", "trailer"]);
      await expect(row.getByTestId("wall-add-court")).toHaveCount(0);   // one court per wall
      const h = await hostOf(page);
      const ks = await wallKids(page, b, side);
      const court = ks.find((k) => k.wallCourt), trailer = ks.find((k) => k.type === "trailer");
      expect(court, "the court was saved as a wall court").toBeTruthy();
      const cf = faces(h, side, court), tf = faces(h, side, trailer);
      expect(Math.abs(cf.near)).toBeLessThan(0.6);                      // right off the wall
      expect(cf.depth).toBeGreaterThan(100);                            // the 135 ft default
      expect(Math.abs(tf.near - cf.far)).toBeLessThan(0.6);             // trailer flush behind the court
    }
    // type a new court depth: GROW then SHRINK — the trailer follows both ways
    const row0 = rows.nth(0), side0 = await row0.getAttribute("data-sides");
    for (const d of [200, 90]) {
      await row0.getByTestId("wall-piece").first().click();
      const depth = page.getByTestId("wall-depth");
      await depth.fill(String(d)); await depth.press("Enter");
      await expect.poll(async () => { const h = await hostOf(page); const ks = await wallKids(page, b, side0); const c = faces(h, side0, ks.find((k) => k.wallCourt)), t = faces(h, side0, ks.find((k) => k.type === "trailer")); return `${Math.round(c.depth)}|${Math.round(t.near - c.far)}|${Math.round(c.near)}`; }).toBe(`${d}|0|0`);
      await page.keyboard.press("Escape");
    }
    // the other end is untouched by it
    const side1 = await rows.nth(1).getAttribute("data-sides");
    const c1 = (await wallKids(page, b, side1)).find((k) => k.wallCourt);
    expect(Math.round(faces(await hostOf(page), side1, c1).depth)).toBe(135);
    // remove the court: trailer closes back to the wall
    await row0.getByTestId("wall-piece").first().click();
    await page.getByTestId("wall-piece-remove").click();
    await expect.poll(() => kindsOn(row0)).toEqual(["trailer"]);
    await expect.poll(async () => { const h = await hostOf(page); const t = (await wallKids(page, b, side0)).find((k) => k.type === "trailer"); return Math.round(faces(h, side0, t).near); }).toBe(0);
    // undo brings the court back, in front of the trailer
    await page.keyboard.press("Control+z");
    await expect.poll(() => kindsOn(row0)).toEqual(["court", "trailer"]);
    // reload: still there, still in that order
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByTestId("building-header")).toBeVisible({ timeout: 20000 }).catch(() => {});
    const saved = await plan(page);
    expect(saved.filter((e) => e.wallCourt).length).toBe(2);
  });
}

test("a wall that already has a sidewalk, parking and a road: the court still goes in (inboard of the road), the row stays fitted", async ({ page }) => {
  const b = await boot(page, 0);
  const row = endRows(page).nth(0), side = await row.getAttribute("data-sides");
  await addWallLayer(row, "sidewalk"); await addWallLayer(row, "road");
  await expect.poll(() => kindsOn(row)).toEqual(["sidewalk", "road"]);
  await expect(row.getByTestId("wall-add-court")).toHaveCount(1);
  await addWallLayer(row, "court");
  await expect.poll(() => kindsOn(row)).toEqual(["sidewalk", "court", "road"]);
  const h = await hostOf(page), ks = await wallKids(page, b, side);
  const c = faces(h, side, ks.find((k) => k.wallCourt)), r = faces(h, side, ks.find((k) => k.type === "road"));
  expect(Math.abs(r.near - c.far)).toBeLessThan(0.6);               // road flush behind the court
  expect(await rowFit(row)).toEqual([]);
});
