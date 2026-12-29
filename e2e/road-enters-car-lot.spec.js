/* A road entering a car lot (constraint #91, lib/driveEntry.js), in the running app: the owner's PII - Walmart case (a wide access road at an angle, landing beside the lot's
 * corner where its loop drive runs), dragged along the lot's edge and past the corner, undone, and printed both ways. The sweep over sides, angles and widths is the unit
 * suite test/driveEntry.test.js. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, roadNetwork } from "./helpers.js";

const P = (x, y) => ({ x, y }), ID = "road-enters-lot";
const lot = (cfg = {}) => ({ id: "F", type: "parking", z: 1, cx: 0, cy: 0, w: 300, h: 120, rot: 0, cfg: { stallW: 10, islands: { ends: true, kind: "spacing", value: 12 }, connect: { ends: "drive", every: 400 }, ...cfg } });
const road = (o = {}) => ({ id: "R", type: "road", z: 2, cx: -200, cy: 150, w: 10, h: 10, rot: 0, travelW: 40, curb: 0.5, roadClass: "public", pts: [P(-122, 60), P(-262, 200)], vtx: [{}, {}], driveTee: { kind: "parking", flare: 0, returnR: 15, targetId: "F" }, ...o });

async function open(page, els) {
  await armPlannerHooks(page);
  const site = { id: ID, groupId: ID, site: "Entrance", name: "A", origin: null, county: "harris", parcels: [{ id: "pc", locked: false, points: [P(-400, -300), P(400, -300), P(400, 300), P(-400, 300)] }], els, measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now() };
  await page.addInitScript(([id, s]) => { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: s })); localStorage.setItem("planarfit:currentSite:v1", id); localStorage.setItem("planarfit:startHintDismissed", "1"); }, [ID, site]);
  await page.goto("/");
  await page.getByTestId("module-tab-site-planner").filter({ visible: true }).click().catch(() => {});
  await expect(page.getByTestId("planner-canvas")).toBeVisible();
  await expect.poll(async () => (await roadNetwork(page))?.drives.length ?? 0).toBe(1);
  await expect.poll(async () => { await page.evaluate(() => window.__plannerView.centerOn(-120, 60, 2)); await page.waitForTimeout(300); return page.evaluate(() => window.__plannerView.get().ppf); }).toBeCloseTo(2, 3);
}
const at = async (page, p) => { const b = await page.getByTestId("planner-canvas").boundingBox(), v = await page.evaluate(() => window.__plannerView.get()); return { x: b.x + v.offX + p.x * v.ppf, y: b.y + v.offY + p.y * v.ppf }; };
/** where the road's two curbs meet the lot's bottom edge, left to right (world x) */
const mouth = async (page) => { const n = await roadNetwork(page); return n.curbs.find((s) => s.ids.includes("R")).lines.flatMap((l) => [l[0], l[l.length - 1]]).filter((p) => Math.abs(p.y - 60) < 0.6 && p.x > -200).map((p) => p.x).sort((a, b) => a - b); };
const count = async (page) => (await roadNetwork(page)).stallClips.find((c) => c.id === "F")?.count;

test("beside the corner it carries the loop drive on: aisle-wide, its outer curb in line with the lot's edge", async ({ page }) => {
  await open(page, [lot(), road()]);
  const m = await mouth(page);
  expect(m.length).toBe(2);
  expect(m[1] - m[0]).toBeCloseTo(24, 0);
  expect(m[0]).toBeCloseTo(-150.25, 1);   // half a curb out: the lot's own curb lies along the outside of its edge, so the two are one line
});

test("dragging its end along the lot and past the corner re-aims it every time; Ctrl+Z puts it back exactly", async ({ page }) => {
  await open(page, [lot(), road()]);
  const first = await mouth(page), n0 = await count(page);
  await page.mouse.click(...Object.values(await at(page, P(-220, 158))));
  const seen = [];
  for (const x of [-20, 60, -149, -170]) {
    const grip = page.getByTestId("road-vtx-0"), g = await grip.boundingBox(), to = await at(page, P(x, 60));
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
    await page.mouse.move(to.x - 6, to.y, { steps: 5 }); await page.mouse.move(to.x, to.y, { steps: 3 }); await page.mouse.up();
    await page.waitForTimeout(350);
    const m = await mouth(page);
    if (m.length) { expect(m[0]).toBeGreaterThan(-150.3); expect(m[1] - m[0]).toBeCloseTo(24, 0); }
    seen.push(m.map((v) => v.toFixed(1)).join());
  }
  expect(new Set(seen).size, "it really moved").toBeGreaterThan(2);
  for (let i = 0; i < 4; i++) { await page.keyboard.press("Control+z"); await page.waitForTimeout(150); }
  expect(await mouth(page)).toEqual(first);
  expect(await count(page)).toBe(n0);
});

test("the print clone carries the same entrance and islands as the screen", async ({ page }) => {
  await open(page, [lot(), road({ pts: [P(-20, 60), P(-160, 200)] })]);
  const r = await page.evaluate(async () => {
    const el = new DOMParser().parseFromString(await window.__plannerExportSvg(), "image/svg+xml");
    const d = (root) => [...root.querySelectorAll('[data-testid="road-network-surface"]')].map((n) => (n.getAttribute("d") || "").split(/[ML]/).length);
    return { screen: d(document), sheet: d(el) };
  });
  expect(r.screen.length).toBe(1);
  expect(r.sheet).toEqual(r.screen);
});

test("its Properties say what it meets, and a flare widens it up to the road's own width", async ({ page }) => {
  await open(page, [lot(), road({ pts: [P(-20, 60), P(-160, 200)] })]);
  await page.mouse.dblclick(...Object.values(await at(page, P(-130, 170))));
  const panel = page.getByTestId("property-panel"); await expect(panel).toBeVisible();
  const sec = panel.getByRole("button", { name: "Intersection", exact: true });
  if ((await sec.getAttribute("aria-expanded")) !== "true") await sec.click();
  await expect(panel.getByTestId("road-drive-params")).toContainText("its aisle's width, 24′");
  await expect(panel.getByLabel("Curb return")).toHaveCount(0);
  const before = await mouth(page), box = panel.getByRole("textbox", { name: "Throat flare" }).or(panel.getByLabel("Throat flare")).first();
  await box.fill("6"); await box.press("Enter"); await page.waitForTimeout(300);
  const after = await mouth(page);
  expect(after[1] - after[0]).toBeCloseTo(before[1] - before[0] + 12, 0);
});
