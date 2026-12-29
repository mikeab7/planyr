/* Constraint #90 (owner pick B, 2026-12-29: "Drag points, rows stay square"): a car lot is reshaped with points on the plan; undo, remove a point, Reset to rectangle, Split and back, and a free-drawn lot. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const SITE = "zz-shape";
const LOT = { id: "lot", type: "parking", cx: 0, cy: 0, w: 600, h: 300, rot: 0, cfg: { connect: { ends: "drive", every: 400 } } };
async function open(page, els = [LOT]) {
  await armPlannerHooks(page);
  await page.addInitScript(([id, e]) => {
    if (localStorage.getItem("planarfit:currentSite:v1")) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: { id, groupId: id, site: "Shape", name: "A", origin: { lat: 29.8, lon: -95 }, county: "harris", parcels: [], els: e, measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now() } }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE, els]);
  await page.goto("/");
  await page.getByTestId("module-tab-site-planner").filter({ visible: true }).click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible();
  await page.waitForFunction(() => !!window.__plannerView);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__plannerView.centerOn(0, 0, 0.8));
  await page.waitForTimeout(300);
}
const total = (page) => page.evaluate(() => [...window.__plannerRoadNet().stallClips].reduce((t, c) => t + (c.count ?? c[1].count), 0));
const pts = (page) => page.locator('[data-testid^="lot-shape-pt-"]');
const mid = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function drag(page, i, dx, dy) {
  const p = await mid(page.getByTestId(`lot-shape-pt-${i}`));
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + dx / 2, p.y + dy / 2, { steps: 3 }); await page.mouse.move(p.x + dx, p.y + dy, { steps: 3 });
  await expect(page.getByTestId("lot-shape-live")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("lot-shape-live")).toHaveCount(0);
}
const lotEl = (page) => page.locator('[data-el-id="lot"]').first();

test("reshape from the menu, drag a corner, add and remove a point, undo, reset", async ({ page }) => {
  await open(page);
  await lotEl(page).click({ button: "right", force: true });
  await page.getByTestId("el-menu-reshape-lot").click();
  await expect(pts(page)).toHaveCount(4);
  await expect(page.getByTestId("lot-shape-guide")).toHaveCount(1);
  await expect(page.locator('[data-sel-part="points"]')).toHaveCount(0);   // no look-alike marks beside the real points
  const full = await total(page);
  await drag(page, 3, 0, -110);
  await expect.poll(() => total(page)).toBeLessThan(full);
  const cut = await total(page);
  await page.keyboard.press("Control+z");
  await expect.poll(() => total(page)).toBe(full);
  await page.keyboard.press("Control+y");
  await expect.poll(() => total(page)).toBe(cut);
  // press the outline: a new point, no stall changed; right-click takes it away again
  const a = await mid(page.getByTestId("lot-shape-pt-2")), b = await mid(page.getByTestId("lot-shape-pt-3"));
  await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
  await expect(pts(page)).toHaveCount(5);
  await expect.poll(() => total(page)).toBe(cut);
  await page.getByTestId("lot-shape-pt-3").click({ button: "right" });
  await page.getByText("Delete control point").click();
  await expect(pts(page)).toHaveCount(4);
  await expect.poll(() => total(page)).toBe(cut);
  await lotEl(page).click({ button: "right", force: true });
  await page.getByTestId("el-menu-reset-lot").click();
  await expect(pts(page)).toHaveCount(0);
  await expect.poll(() => total(page)).toBe(full);
});

test("Escape puts a dragged point back, and an outline that would cross itself is held", async ({ page }) => {
  await open(page);
  await lotEl(page).dblclick({ force: true });
  await page.getByTestId("park-reshape").click();
  const full = await total(page), p = await mid(page.getByTestId("lot-shape-pt-2"));   // the open panel covers the lot's left side
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x, p.y - 100, { steps: 4 });
  await expect(page.getByTestId("lot-shape-live")).toBeVisible();
  await page.keyboard.press("Escape"); await page.mouse.up();
  await expect(page.getByTestId("lot-shape-live")).toHaveCount(0);
  await expect.poll(() => total(page)).toBe(full);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 200, p.y - 700, { steps: 2 });
  await expect(page.getByText("Reshape held")).toBeVisible();
  await page.keyboard.press("Escape"); await page.mouse.up();
  await expect(page.getByTestId("park-reset-shape")).toBeVisible();
});

test("a shaped lot splits into rows without losing a stall, and Reshape makes one lot of them again", async ({ page }) => {
  await open(page, [{ ...LOT, cfg: { ...LOT.cfg, shape: { w: 600, h: 300, pts: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 150 }, { x: 0, y: 300 }] } } }]);
  const n = await total(page);
  await lotEl(page).dblclick({ force: true });
  await expect(pts(page)).toHaveCount(4);
  await page.getByTestId("split-parking").click();
  await expect(pts(page)).toHaveCount(0);
  await expect.poll(() => total(page)).toBe(n);
  await page.getByTestId("park-reshape").click();
  await expect(pts(page)).toHaveCount(4);
  await expect.poll(() => total(page)).toBe(n);
});

test("a free-drawn car lot gets real stalls and the same points", async ({ page }) => {
  await open(page, [{ ...LOT, id: "far", cx: 9000 }]);
  await page.getByRole("button", { name: /^Parking/ }).first().click();
  const c = await page.getByTestId("planner-canvas").boundingBox(), at = (x, y) => page.mouse.click(c.x + c.width * x, c.y + c.height * y);
  const before = await total(page);
  for (const [x, y] of [[0.2, 0.25], [0.7, 0.2], [0.75, 0.6], [0.45, 0.85], [0.22, 0.7]]) { await at(x, y); await page.waitForTimeout(450); }
  await page.keyboard.press("Enter");
  await expect(pts(page)).toHaveCount(5);
  await expect.poll(() => total(page)).toBeGreaterThan(before + 100);
});
