/* How whatever is selected looks: points on its corners and sides, no outline, a blue tint on anything with an inside (constraint #84,
 * owner 2026-12-22 "Ship blue tint", 2026-12-29 "Points only"). Logged out, throwaway
 * local plan. Shapes: test/selectionHighlight.test.js.
 * Run: npx playwright test e2e/selection-highlight.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const ID = "e2e-sel-highlight";
const SITE = {
  id: ID, groupId: ID, site: "ZZ highlight (throwaway)", name: "Plan 1", origin: null, county: null, parcels: [], settings: { snap: false },
  els: [
    { id: "b1", type: "building", cx: -300, cy: 0, w: 240, h: 160, rot: 0, dock: "none", z: 1000 },
    { id: "tc1", type: "paving", cx: -300, cy: 130, w: 240, h: 100, rot: 0, attachedTo: "b1", z: 2000 },
    { id: "b2", type: "building", cx: 200, cy: 0, w: 240, h: 160, rot: 0, dock: "none", locked: true, z: 3000 },
    { id: "rd", type: "road", pts: [{ x: -420, y: 230 }, { x: 0, y: 230 }, { x: 420, y: 300 }], cx: 0, cy: 265, w: 30, h: 30, rot: 0, travelW: 30, z: 6000 },
  ],
  markups: [{ id: "m1", kind: "line", a: { x: -400, y: -160 }, b: { x: -200, y: -160 }, stroke: "#c00", weight: 3 },
    { id: "r1", kind: "rect", cx: 420, cy: -160, w: 120, h: 60, stroke: "#c00", fill: "#ffee00", fillOpacity: 1, weight: 3 }],
  measures: [{ id: "d1", mode: "line", pts: [{ x: 60, y: -160 }, { x: 320, y: -160 }] }],
  callouts: [{ id: "text", text: "Text box", noLeader: true, box: { x: -300, y: 330 } }],
  sheetOverlays: [], parcelDrawings: [], updatedAt: 1,
};

const look = (page) => page.evaluate(() => {
  const q = (s) => [...document.querySelectorAll(s)], line = document.querySelector('[data-sel-part="site-tint"]');
  const n = (s) => q(s).reduce((t, g) => t + Number(g.dataset.n), 0);
  return {
    several: q('[data-testid="selection-ring"]').length > 0, one: q('[data-testid="selection-highlight"]').length > 0,
    site: line ? line.getAttribute("d") : "", loops: line ? line.getAttribute("d").split("Z").length - 1 : 0,
    points: n('[data-sel-live] [data-sel-part="points"]'), held: n('[data-sel-held] [data-sel-part="points"]'), items: q('[data-sel-part="items-tint"]').length,
    outlines: q('[data-sel-live] path, [data-sel-held] path, [data-handle-layer="1"] polygon').filter((p) => p.getAttribute("fill") === "none" && p.getAttribute("stroke") !== "none" && !p.closest('[data-sel-part="points"]')).length, tint: [...new Set(q("[data-tint]").map((n) => n.dataset.tint))].join(),
    at: q('[data-sel-live] [data-sel-part="points"] path')[0]?.getAttribute("d") || "", slide: q("[data-sel-live]").map((n) => n.getAttribute("transform"))[0], stay: q("[data-sel-held]").map((n) => n.getAttribute("transform"))[0],
    grips: q('rect[data-handle="corner"]').length, count: document.querySelector('[data-testid="selection-count"]')?.textContent || "",
  };
});
const mid = (page, feature) => page.evaluate((f) => { const r = document.querySelector(`[data-feature="${f}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, feature);

const sq = (x, y) => [{ x: x - 60, y: y - 40 }, { x: x + 60, y: y - 40 }, { x: x + 60, y: y + 40 }, { x: x - 60, y: y + 40 }];
const cloud = (id, x, y, more) => ({ id, kind: "cloud", pts: sq(x, y), arcFt: 4, stroke: "#2563eb", fill: "#2563eb", fillOpacity: 0, weight: 2, ...more });
const CLOUDS = { ...SITE, els: [], measures: [], callouts: [], markups: [cloud("open", -200, 0), cloud("full", 0, 0, { fillOpacity: 0.3 }), cloud("lock", 200, 0, { locked: true }),
  { id: "rr", kind: "rect", cx: -200, cy: 160, w: 120, h: 60, rot: 30, stroke: "#c00", fill: "#c00", fillOpacity: 0, weight: 2 }] };

test.beforeEach(async ({ page }, info) => {
  const clouds = info.title.startsWith("a cloud");
  await armPlannerHooks(page);
  await page.addInitScript(([id, r]) => { if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1"); localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: r })); localStorage.setItem("planarfit:currentSite:v1", id); localStorage.setItem("planarfit:startHintDismissed", "1"); }, [ID, clouds ? CLOUDS : SITE]);
  await page.goto("/");
  await expect(page.getByTestId("planner-canvas")).toBeVisible();
  await expect(page.locator(clouds ? '[data-feature="markup:open"]' : '[data-feature="el:b1"]').first()).toBeVisible();
  // The app's own opening view can land after ours, and how many points a side gets depends on the zoom: ask until ours holds.
  const ask = [clouds ? "markup:open" : "el:b1", clouds ? 120 : 240];
  await expect.poll(() => page.evaluate(async ([f, w]) => {
    const wide = () => Math.abs(document.querySelector(`[data-feature="${f}"]`).getBoundingClientRect().width - w) < 30;
    if (!wide()) window.__plannerView.centerOn(0, 80, 1);
    await new Promise((r) => setTimeout(r, 500));
    return wide();
  }, ask), { intervals: [100] }).toBe(true);
  await page.evaluate(() => window.__plannerView.centerOn(0, 80, 1));
  await page.waitForTimeout(300);
});

test("select all: touching pieces are one blue shape, locked is grey points, and a tag counts them", async ({ page }) => {
  await page.keyboard.press("Control+a");
  await expect.poll(async () => (await look(page)).count).toBe("7 selected · 1 locked");
  const s = await look(page);
  expect(s).toMatchObject({ several: true, one: false, held: 8, tint: "1", grips: 0, outlines: 0 });
  expect(s.points).toBeGreaterThan(20);
  expect(s.loops, "building + court is one shape, the road another").toBe(2);
  await page.evaluate(() => window.__plannerView.centerOn(0, 80, 0.6));
  await page.waitForTimeout(300);
  const z = await look(page);
  expect(z.site, "zooming moves the outline, it never redraws it").toBe(s.site);
  expect(z.slide).not.toBe(s.slide);
  await page.evaluate(() => window.__plannerView.centerOn(0, 80, 2.4)); await page.waitForTimeout(300);
  expect((await look(page)).site, "zoomed in too").toBe(s.site);
  await page.keyboard.press("Escape");
  await expect.poll(async () => { const e = await look(page); return e.several || e.one || e.count; }).toBe("");
});

test("one thing selected gets the same highlight, with its drag points", async ({ page }) => {
  const p = await mid(page, "el:b1");
  await page.mouse.click(p.x + 30, p.y + 30);
  await expect.poll(async () => { const s = await look(page); return [s.one, s.several, s.loops, s.grips, s.tint, s.count, s.outlines].join(); }).toBe("true,false,1,4,1,,0");
  await page.keyboard.press("Escape");
  const b = await mid(page, "el:b2");                       // locked: grey points, no drag points
  await page.mouse.click(b.x + 30, b.y + 30);
  await expect.poll(async () => { const s = await look(page); return [s.one, s.site, s.held >= 8, s.points, s.grips].join(); }).toBe("true,,true,0,0");
  await page.keyboard.press("Escape");
  const o = await page.getByTestId("planner-canvas").boundingBox();   // the road: its pavement edges, not its centreline
  await page.evaluate(() => window.__plannerView.centerOn(-200, 230, 1));
  await page.waitForTimeout(300);
  await page.mouse.click(o.x + o.width / 2, o.y + o.height / 2);
  await expect.poll(async () => (await look(page)).loops).toBe(1);
  const ys = (await look(page)).site.match(/-?[\d.]+ -?[\d.]+/g).map((q) => q.split(" ").map(Number)).filter(([x]) => x < -300).map((q) => q[1]);
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(29);
});

test("a group drag slides the highlight as one, leaves the locked one, and undo brings it back", async ({ page }) => {
  await page.keyboard.press("Control+a");
  await expect.poll(async () => (await look(page)).several).toBe(true);
  const s = await look(page), p = await mid(page, "el:b1");
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + 20, p.y + 10, { steps: 3 }); await page.mouse.move(p.x + 60, p.y + 40, { steps: 3 });
  await page.waitForTimeout(150);
  const d = await look(page);
  expect(d.site).toBe(s.site); expect(d.slide).not.toBe(s.slide); expect(d.stay).toBe(s.stay);
  await page.mouse.up();
  await expect.poll(async () => (await look(page)).slide).toBe(s.slide);
  expect((await look(page)).site).not.toBe(s.site);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await look(page)).site).toBe(s.site);
});

test("hiding a kind takes it out of the selection and its highlight", async ({ page }) => {
  await page.keyboard.press("Control+a");
  await expect.poll(async () => (await look(page)).count).toBe("7 selected · 1 locked");
  await page.getByTestId("view-menu-btn").click();
  await page.getByTestId("view-row-markups").click();
  await expect.poll(async () => (await look(page)).count).toBe("5 selected · 1 locked");
});

test("changing a colour lifts the tint so the true colour shows; picking the shape again brings it back", async ({ page }) => {
  await page.evaluate(() => window.__plannerView.centerOn(300, -60, 1));
  await page.waitForTimeout(300);
  const at = async () => { const r = await page.locator('[data-mk-id="r1"]').first().boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 4 }; };
  const p = await at();
  await page.mouse.dblclick(p.x, p.y);
  await expect.poll(async () => { const s = await look(page); return [s.one, s.items, s.tint, s.outlines].join(); }).toBe("true,1,1,0");
  await page.getByLabel(/fill colou?r/i).first().click();
  await page.locator('[data-swatch="1"][aria-pressed="false"]').last().click();
  await expect.poll(async () => { const s = await look(page); return [s.one, s.items, s.tint, s.points > 3].join(); }).toBe("true,0,0,true");
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await expect.poll(async () => (await look(page)).one).toBe(false);
  const again = await at();
  await page.mouse.click(again.x, again.y);
  await expect.poll(async () => (await look(page)).tint).toBe("1");
});

test("a cloud with no fill gets its points and no tint, however it is picked, moved or turned", async ({ page }) => {
  await expect.poll(() => page.evaluate(() => { window.__plannerView.centerOn(0, 80, 1); return new Promise((r) => setTimeout(() => r(Math.round(document.querySelector('[data-feature="markup:open"]').getBoundingClientRect().width / 10)), 300)); }), "wait out the opening view").toBeGreaterThan(11);
  const o = await page.getByTestId("planner-canvas").boundingBox(), at = (x, y) => [o.x + o.width / 2 + x, o.y + o.height / 2 + y - 80];
  const seen = () => page.evaluate(() => {
    const d = (s) => document.querySelector(s)?.getAttribute("d") || "";
    const n = (s) => Number(document.querySelector(`${s} [data-sel-part="points"]`)?.dataset.n || 0);
    return { tints: (d('[data-sel-part="items-tint"]').match(/Z/g) || []).length, live: n("[data-sel-live]"), held: n("[data-sel-held]"), d: d('[data-sel-live] [data-sel-part="points"] path') };
  });
  const is = (tints, live, held = 0) => expect.poll(async () => { const s = await seen(); return [s.tints, s.live, s.held]; }).toEqual([tints, live, held]);
  await page.mouse.click(...at(-200, 0)); await is(0, 0);            // empty inside: still not a click on the cloud
  await page.mouse.click(...at(-200, -43)); await is(0, 4);          // its line picks it: a point on each corner
  await page.evaluate(() => window.__plannerView.centerOn(0, 80, 0.4)); await page.waitForTimeout(200); await is(0, 4);
  await page.evaluate(() => window.__plannerView.centerOn(0, 80, 1)); await page.waitForTimeout(300);
  const was = (await seen()).d;
  await page.mouse.move(...at(-230, -43)); await page.mouse.down(); await page.mouse.move(...at(-220, -70), { steps: 4 }); await page.mouse.move(...at(-215, -90), { steps: 4 });
  await is(0, 4);
  expect((await seen()).d, "the points move with the cloud").not.toBe(was);
  await page.mouse.up(); await is(0, 4);
  await page.keyboard.press("Control+z"); await page.keyboard.press("Escape"); await is(0, 0);
  await page.mouse.click(...at(0, 0)); await is(1, 4);               // a filled one keeps its tint
  await page.keyboard.press("Escape");
  await page.mouse.click(...at(200, -43)); await is(0, 0, 4);        // locked: grey points
  await page.keyboard.press("Escape"); await is(0, 0);
  await page.keyboard.press("Control+a"); await is(1, 12, 4);        // all four: only the filled one is tinted
  await page.mouse.move(...at(0, 0)); await page.mouse.down(); await page.mouse.move(...at(30, 20), { steps: 4 }); await page.mouse.move(...at(50, 30), { steps: 4 });
  await is(1, 12, 4);
  await page.mouse.up(); await is(1, 12, 4);
  await page.keyboard.press("Escape"); await is(0, 0);
});
