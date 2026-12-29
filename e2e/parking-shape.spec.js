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
async function drag(page, i, dx, dy, held) {
  const p = await mid(page.getByTestId(`lot-shape-pt-${i}`));
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + dx / 2, p.y + dy / 2, { steps: 3 }); await page.mouse.move(p.x + dx, p.y + dy, { steps: 3 });
  await expect(page.getByTestId("lot-shape-live")).toBeVisible();
  if (held) await held();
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
  // while the point rests, the count it would give stands beside it and the paving's edge is drawn: what it says is what the lot then has
  let said = "";
  await drag(page, 3, 0, -110, async () => { await expect(page.getByTestId("lot-shape-ahead").first()).toBeAttached(); await expect(page.getByTestId("lot-shape-count")).toContainText("fewer"); said = await page.getByTestId("lot-shape-count").textContent(); });
  await expect.poll(() => total(page)).toBeLessThan(full);
  const cut = await total(page);
  expect(parseInt(said, 10)).toBe(cut);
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

test("a driveway still reaches the pavement after Reset, a new setback, and a resize toward the street", async ({ page }) => {
  const at = (x, y) => ({ x, y }), road = (id, pts, travelW, more) => ({ id, type: "road", pts, vtx: pts.map(() => ({})), travelW, curb: 0.5, rot: 0, ...more });
  const shape = { w: 700, h: 300, pts: [at(0, 0), at(700, 0), at(700, 300), at(120, 300)] };          // the left side leans away from the street
  await open(page, [{ ...LOT, cx: -50, w: 700, cfg: { ...LOT.cfg, parkSetbackFt: 70, shape } },
    road("st", [at(-480, -500), at(-480, 500)], 40), road("dr", [at(-480, -40), at(-356, -40)], 30, { driveTee: { targetId: "lot", kind: "parking", returnR: 15 } })]);
  // feet between the right end of the drawn road pavement and the left edge of the drawn lot, along the driveway's own line
  const gap = () => page.evaluate(() => {
    const v = window.__plannerView.get(), box = document.querySelector('[data-testid="planner-canvas"]').getBoundingClientRect(), y = box.y + v.offY - 40 * v.ppf;
    const inside = (sel, x) => [...document.querySelectorAll(sel)].some((n) => n.isPointInFill && n.isPointInFill(new DOMPoint(x, y).matrixTransform(n.getScreenCTM().inverse())));
    let road = null, lot = null;
    for (let x = -440; x < -250; x += 0.5) {
      const px = box.x + v.offX + x * v.ppf;
      if (inside('[data-testid="road-network-surface"]', px)) road = x;
      if (lot == null && inside('[data-el-id="lot"] path, path[data-el-id="lot"]', px)) lot = x;
    }
    return lot - road;
  });
  const flush = async () => { await expect.poll(async () => Math.abs(await gap())).toBeLessThan(2.5); };
  await flush();
  await lotEl(page).click({ button: "right", force: true });
  await page.getByTestId("el-menu-reset-lot").click();
  await expect(pts(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  if (process.env.SHOT) { console.log("gap", await gap()); await page.screenshot({ path: process.env.SHOT }); }
  await flush();
  // the setback number moves the pavement; one undo puts both back
  const setback = async (n) => { const b = page.getByRole("textbox", { name: "Setback from road", exact: true }); await b.fill(String(n)); await b.press("Enter"); await page.waitForTimeout(400); };
  await lotEl(page).dblclick({ force: true });
  await setback(95); await flush();
  await setback(80); await flush();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z"); await page.waitForTimeout(400); await flush();
  // the lot's street side pulled toward the street and away again
  const pull = async (from, to) => {
    const p = await page.evaluate(([a, b]) => { const v = window.__plannerView.get(), c = document.querySelector('[data-testid="planner-canvas"]').getBoundingClientRect(); return { y: c.y + v.offY, a: c.x + v.offX + a * v.ppf, b: c.x + v.offX + b * v.ppf }; }, [from, to]);
    await page.mouse.move(p.a, p.y); await page.mouse.down(); await page.mouse.move((p.a + p.b) / 2, p.y, { steps: 3 }); await page.mouse.move(p.b, p.y, { steps: 3 }); await page.mouse.up();
    await page.waitForTimeout(500);
    if (process.env.SHOT) { console.log("pulled", await gap()); await page.screenshot({ path: process.env.SHOT }); }
  };
  await pull(-400, -430); await flush();
});
