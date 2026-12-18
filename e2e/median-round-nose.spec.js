/* Owner, 2026-12-18 — "The median in a divided boulevard should round out at the end and then have a gray line to signify the curved line that holds
 * the median." (lib/medianNose.js). Seeded like the owner's screenshot: a 4-lane divided boulevard (12 · 12 · 20 median · 12 · 12) with side roads
 * teeing in from one side, plus a lone boulevard with free ends, at several angles.
 * Asked of the drawn picture: each median is a <path data-median-nose> with a curb-coloured stroke; at a tee the median OPENS (two pieces); every piece's
 * ends are ROUND (the outline has no square corner); and the band is no longer a flat-ended <polygon>. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const BLVD = [{ type: "curbGutter", w: 2 }, { type: "travel", w: 12 }, { type: "travel", w: 12 }, { type: "median", w: 20 }, { type: "travel", w: 12 }, { type: "travel", w: 12 }, { type: "curbGutter", w: 2 }];
const P = (x, y) => ({ x, y });
const road = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 72, curb: 0.5, roadClass: "local", cx: pts[0].x, cy: pts[0].y, w: 10, h: 10, rot: 0, xsection: { bands: BLVD }, ...o });
const plain = (id, pts) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 28, curb: 0.5, roadClass: "local", cx: pts[0].x, cy: pts[0].y, w: 10, h: 10, rot: 0 });

async function open(page, els, scheme = "light") {
  const ID = "median-nose";
  const site = {
    id: ID, groupId: ID, site: "median nose", name: "Plan 1", origin: null, county: null,
    parcels: [{ id: "pc1", locked: false, points: [P(-900, -700), P(900, -700), P(900, 700), P(-900, 700)] }],
    els, measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now(),
  };
  await page.emulateMedia({ colorScheme: scheme });
  await armPlannerHooks(page);
  await page.addInitScript(([id, s]) => {
    try { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: s })); localStorage.setItem("planarfit:currentSite:v1", id); } catch (e) { /* */ }
  }, [ID, site]);
  await page.goto("/");
  await page.getByTestId("module-tab-site-planner").filter({ visible: true }).click({ timeout: 8000 }).catch(() => {});
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20000 });
  await expect.poll(async () => page.evaluate(() => !!(window.__plannerRoadNet && window.__plannerRoadNet())), { timeout: 15000 }).toBeTruthy();
  await page.waitForTimeout(600);
}

/** Each median outline in screen px, plus its stroke. */
const medians = (page, id) => page.evaluate((rid) => [...document.querySelectorAll(`[data-median-nose="${rid}"]`)].map((p) => ({
  d: p.getAttribute("d"), stroke: p.getAttribute("stroke"), sw: +p.getAttribute("stroke-width"), fill: p.getAttribute("fill"),
})), id);
const rings = (d) => d.split("Z").filter((s) => s.trim()).map((s) => [...s.matchAll(/[ML]\s*(-?[\d.e+-]+),(-?[\d.e+-]+)/g)].map((m) => ({ x: +m[1], y: +m[2] })));
/** A square end leaves a ~90° turn in the outline; a round nose never turns more than a few degrees between points. */
const sharpestTurnDeg = (r) => {
  let worst = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[(i - 1 + r.length) % r.length], b = r[i], c = r[(i + 1) % r.length];
    const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - b.x, y: c.y - b.y }, lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
    if (lu < 1e-6 || lv < 1e-6) continue;
    const cos = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (lu * lv)));
    worst = Math.max(worst, (Math.acos(cos) * 180) / Math.PI);
  }
  return worst;
};

test.describe("divided boulevard: the median has round noses and a curb line", () => {
  for (const deg of [0, 37, 90]) {
    test(`a lone boulevard at ${deg}° — round at both ends, curb-stroked`, async ({ page }) => {
      const a = (deg * Math.PI) / 180, e = (t) => P(Math.cos(a) * t, Math.sin(a) * t);
      await open(page, [road("B", [e(-300), e(300)])]);
      const m = await medians(page, "B");
      expect(m, "one median piece").toHaveLength(1);
      expect(m[0].stroke, "outlined in a colour (the road's curb grey)").toBeTruthy();
      expect(m[0].sw).toBeGreaterThan(0);
      const r = rings(m[0].d);
      expect(r).toHaveLength(1);
      expect(sharpestTurnDeg(r[0]), "no square corner anywhere on the outline").toBeLessThan(30);
      expect(await page.locator('[data-median-nose="B"] ~ polygon').count(), "the old square-ended band polygon is gone").toBe(0);
    });
  }

  test("side roads tee in (the owner's layout) — the median opens at each tee and every piece is rounded", async ({ page }) => {
    // boulevard runs north–south; two plain side roads tee in from the east, like the screenshot
    await open(page, [road("B", [P(0, -500), P(0, 500)]), plain("S1", [P(400, -150), P(0, -150)]), plain("S2", [P(400, 200), P(0, 200)])]);
    await expect.poll(async () => page.evaluate(() => window.__plannerRoadNet().tees.length), { timeout: 10000 }).toBe(2);
    const m = await medians(page, "B");
    const pieces = m.flatMap((x) => rings(x.d));
    expect(pieces.length, "three median pieces: before, between and after the two openings").toBe(3);
    for (const r of pieces) expect(sharpestTurnDeg(r), "each piece has round ends").toBeLessThan(30);
    await page.evaluate(() => window.__plannerView && window.__plannerView.centerOn(0, 0, 0.9));
    await page.waitForTimeout(700);
    if (process.env.SHOTS_DIR) await page.getByTestId("planner-canvas").screenshot({ path: `${process.env.SHOTS_DIR}/median-tees-light.png` });
  });

  test("dark theme draws the same rounded, outlined median", async ({ page }) => {
    await open(page, [road("B", [P(0, -500), P(0, 500)]), plain("S1", [P(400, -150), P(0, -150)])], "dark");
    const m = await medians(page, "B");
    expect(m.flatMap((x) => rings(x.d)).length).toBe(2);
    await page.evaluate(() => window.__plannerView && window.__plannerView.centerOn(0, -150, 1.2));
    await page.waitForTimeout(700);
    if (process.env.SHOTS_DIR) await page.getByTestId("planner-canvas").screenshot({ path: `${process.env.SHOTS_DIR}/median-tee-dark.png` });
    if (process.env.SHOTS_DIR) {
      await page.evaluate(() => window.__plannerView.centerOn(0, -120, 6));
      await page.waitForTimeout(700);
      await page.getByTestId("planner-canvas").screenshot({ path: `${process.env.SHOTS_DIR}/median-nose-close-dark.png` });
    }
  });

  test("undo brings the median straight back after the side road is deleted, and it is one rounded piece again", async ({ page }) => {
    await open(page, [road("B", [P(0, -500), P(0, 500)]), plain("S1", [P(400, -150), P(0, -150)])]);
    expect((await medians(page, "B")).flatMap((x) => rings(x.d)).length).toBe(2);
    // click the side road's own pavement (a real press, then a real Delete key)
    const v = await page.evaluate(() => window.__plannerView.get());
    const box = await page.getByTestId("planner-canvas").boundingBox();
    await page.mouse.click(box.x + v.offX + 260 * v.ppf, box.y + v.offY + -150 * v.ppf);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await medians(page, "B")).flatMap((x) => rings(x.d)).length, { timeout: 8000 }).toBe(1);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await medians(page, "B")).flatMap((x) => rings(x.d)).length, { timeout: 8000 }).toBe(2);
  });
});
