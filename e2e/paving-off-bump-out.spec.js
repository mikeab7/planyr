/* Owner 2026-12-16 ("when I extend the paving, and there's a bump out, it covers the bump out … the area is less the bump out").
 * A truck court dragged past the building's corner over a corner bump-out stops at the bump-out (the fill is cut, derived, nothing stored)
 * and the Yield's paving is less the bump-out's footprint. Grow, shrink back, delete the bump-out, undo, reload; two rotations.
 * Run: BASE_URL=http://localhost:4173 npx playwright test e2e/paving-off-bump-out.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, addWallLayer, dragWallLayerEnd, panelPlus } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const hostOf = async (page) => (await plan(page)).find((e) => e.type === "building" && !e.dogEar);
const carves = (page) => page.locator('[data-testid="paving-carve"]').count();

for (const deg of [0, 315]) test(`rot ${deg} · a court dragged over a bump-out is cut around it`, async ({ page }) => {
  test.setTimeout(120_000);
  await armPlannerHooks(page);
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
  if (deg) { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); }
  const row = page.locator('[data-testid="wall-row"][data-role="dock"]').first(), side = await row.getAttribute("data-sides");
  await addWallLayer(row, "court");
  await panelPlus(page, "Bump-outs").click();
  const isBump = (e) => !!e.dogEar, isCourt = (e) => !!e.truckCourt;
  await expect.poll(async () => !!(await plan(page)).find(isBump) && !!(await plan(page)).find(isCourt)).toBe(true);
  await page.waitForTimeout(1500);
  expect(await carves(page), "no overlap yet, no cut").toBe(0);
  // drag the court end that carries the bump-out well past the corner
  const bump = (await plan(page)).find(isBump), court = (await plan(page)).find(isCourt);
  for (const e of ["plus", "minus"]) {
    await dragWallLayerEnd(page, await hostOf(page), side, (await plan(page)).find(isCourt), e, -120);
    if (await carves(page)) break;
  }
  await expect.poll(() => carves(page), { message: "the court reaches the bump-out, so it is cut around it" }).toBeGreaterThan(0);
  // the panel's Area is the court's rectangle less the bump-out's footprint
  const c1 = (await plan(page)).find(isCourt), bump1 = (await plan(page)).find(isBump);
  const shown = async () => Number((await page.getByTestId("dock-area").innerText()).replace(/[^0-9]/g, ""));
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 3), [bump1.cx, bump1.cy]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/tmp/paving-bump-${deg}.png` });
  // Chromium paints an evenodd cut only when its frame is sane (a 1e7 frame silently painted the whole court): keep it just past the court
  expect(await page.evaluate(() => Math.abs(Number(document.querySelector('[data-testid="paving-carve"] clipPath path').getAttribute('d').match(/^M(-?[0-9.]+)/)[1])))).toBeLessThan(1e6);
  await page.waitForTimeout(1500);   // the drag's save is deferred; read the rectangle after it lands
  const c2 = (await plan(page)).find(isCourt), rect = Math.round(c2.w * c2.h), cut = await shown();
  expect(rect - cut, "area is less the bump-out footprint").toBeGreaterThan(1500);
  expect(rect - cut).toBeLessThanOrEqual(Math.round(bump1.w * bump1.h) + 20);
  // 2026-12-22 (constraint #69): the selected court's outline traces AROUND the bump-out, its corner grips stay on the rectangle
  const outline = () => page.evaluate(() => {
    const ring = document.querySelector('[data-sel-outline="el"]'), grips = [...document.querySelectorAll('rect[data-handle="corner"]')];
    if (!ring) return null;
    const pts = ring.getAttribute("points").trim().split(/\s+/).map((t) => t.split(",").map(Number));
    const off = grips.filter((g) => !pts.some(([x, y]) => Math.hypot(x - +g.getAttribute("x") - 5, y - +g.getAttribute("y") - 5) < 0.75)).length;
    return { points: pts.length, turns: document.querySelectorAll("[data-sel-turn]").length, grips: grips.length, off };
  });
  expect(await outline(), "past the bump-out: down its outside as well, every grip on the line").toEqual({ points: 8, turns: 4, grips: 4, off: 0 });
  await page.reload();
  await expect.poll(() => carves(page), { timeout: 20000, message: "kept through a reload" }).toBeGreaterThan(0);
  // remove the bump-out: the cut goes with it; undo brings both back
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 3), [bump1.cx, bump1.cy]);
  await page.waitForTimeout(300);
  const bb = await canvas(page).boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.keyboard.press("Delete");
  await expect.poll(async () => !!(await plan(page)).find(isBump), { message: "bump-out deleted" }).toBe(false);
  await expect.poll(() => carves(page), { message: "no bump-out, no cut" }).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => !!(await plan(page)).find(isBump), { message: "undo restores the bump-out" }).toBe(true);
  await expect.poll(() => carves(page), { message: "undo restores the cut" }).toBeGreaterThan(0);
});

/* Owner 2026-12-22 (constraint #69): the owner's own case, a court whose end meets the bump-out's outer face (within a foot). The outline steps around
 * the bump-out (three new points), the court's outer corner grip stays, and it follows the bump-out being resized, undone and deleted. */
for (const [deg, nth] of [[0, 0], [0, 1], [0, 2], [0, 3], [33, 0], [270, 3]]) test(`rot ${deg} · corner ${nth} · the outline of a flush court traces the bump-out`, async ({ page }) => {
  test.setTimeout(90_000);
  await armPlannerHooks(page);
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
  if (deg) { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); }
  await addWallLayer(page.locator('[data-testid="wall-row"][data-role="dock"]').first(), "court");
  const corners = page.getByTestId("picker-corner-add"), n = await corners.count();
  await corners.nth(Math.min(nth, n - 1)).click({ force: true });
  const isBump = (e) => !!e.dogEar;
  await expect.poll(async () => (await plan(page)).some(isBump)).toBe(true);
  await page.waitForTimeout(800);
  const bump = (await plan(page)).find(isBump), side = bump.dogEar.side;
  let court = (await plan(page)).find((e) => e.truckCourt && (e.truckCourt.side || e.truckCourt) === side);
  if (!court) { // the bump-out is on the other dock wall: give that wall its court
    await page.locator(`[data-testid="wall-row"][data-role="dock"]`).first().getByTestId("wall-add-court").click().catch(() => {});
    court = (await plan(page)).filter((e) => e.type === "paving").sort((p, q) => Math.hypot(p.cx - bump.cx, p.cy - bump.cy) - Math.hypot(q.cx - bump.cx, q.cy - bump.cy))[0];
  }
  const horiz = ["top", "bottom"].includes(side), clear = horiz ? court.w : court.h, reach = horiz ? bump.w : bump.h;
  await dragWallLayerEnd(page, await hostOf(page), side, court, bump.dogEar.sign > 0 ? "plus" : "minus", -120);
  const len = page.getByLabel(/^Length/).first();   // then typed back to a foot past the bump-out's outer face, like the owner's plan
  await len.fill(String(Math.round(clear + reach + 1))); await len.press("Enter");
  const outline = () => page.evaluate(() => {
    const ring = document.querySelector('[data-sel-outline="el"]');
    const pts = ring ? ring.getAttribute("points").trim().split(/\s+/).map((t) => t.split(",").map(Number)) : [];
    const off = [...document.querySelectorAll('rect[data-handle="corner"]')].filter((g) => !pts.some(([x, y]) => Math.hypot(x - +g.getAttribute("x") - 5, y - +g.getAttribute("y") - 5) < 0.75)).length;
    return { points: pts.length, turns: document.querySelectorAll("[data-sel-turn]").length, off };
  });
  const TRACED = { points: 6, turns: 3, off: 1 };   // one corner grip: the court's own corner, on the bump-out's outer corner
  await expect.poll(outline).toEqual(TRACED);
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 2), [bump.cx, bump.cy]);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/tmp/trace-${deg}-${nth}.png` });
  await page.waitForTimeout(1200);
  const c0 = (await plan(page)).find((e) => e.id === court.id);
  // delete the bump-out: a plain rectangle again; undo: traced again; the court itself never changes
  const cb = await canvas(page).boundingBox(), mid = { x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 };
  const selectCourt = async () => {
    await page.keyboard.press("Escape"); await page.waitForTimeout(250);   // the side panel may close, which resizes the canvas: measure after
    await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 2), [c0.cx, c0.cy]);
    await page.waitForTimeout(300);
    const r = await canvas(page).boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(250);
  };
  await page.mouse.click(mid.x, mid.y);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await plan(page)).some(isBump)).toBe(false);
  await selectCourt();
  await expect.poll(outline).toEqual({ points: 4, turns: 0, off: 0 });
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await plan(page)).some(isBump)).toBe(true);
  await selectCourt();
  await expect.poll(outline).toEqual(TRACED);
  // selected together with the building, everything touching reads as one shape round the outside: court, building and bump-out
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 0.35), [b.cx, b.cy]);
  await page.waitForTimeout(300);
  const at = await page.evaluate((id) => { const r = document.querySelector(`[data-el-id="${id}"]`).querySelector("rect, path").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, b.id);
  await page.keyboard.down("Shift"); await page.mouse.click(at.x + 9, at.y + 14); await page.keyboard.up("Shift");
  await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="selection-ring"] [data-sel-part="site"] path')?.getAttribute("d").match(/M/g) || []).length)).toBe(1);
  const c1 = (await plan(page)).find((e) => e.id === court.id);
  expect([c1.w, c1.h, c1.cx, c1.cy].map(Math.round), "the court's stored rectangle never moved").toEqual([c0.w, c0.h, c0.cx, c0.cy].map(Math.round));
});
