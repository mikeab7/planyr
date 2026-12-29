/* A lot's own "Setback from road" (owner, 2026-12-22: "I should be able to edit that more. And it should be like an input"; constraint #63). The box in the car and
 * trailer panels: bigger, smaller, zero, undo, back to the plan's number, reload, a split lot, several lots at once, and the default in Standards → Parking. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");
const SITE = "e2e-parking-road-setback";
const road = (id, y) => ({ id, type: "road", z: 1, pts: [{ x: -260, y }, { x: 260, y }], vtx: [{}, {}], travelW: 26, curb: 0.5, roadClass: "aisle", cx: 0, cy: y, w: 520, h: 0, rot: 0 });
const lot = (id, cy, o = {}) => ({ id, type: "parking", z: 2, cx: 0, cy, w: 360, h: 60, rot: 0, ...o });
const planEls = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const cfgOf = async (page, id) => ((await planEls(page)).find((e) => e.id === id) || {}).cfg || {};

async function open(page, els) {
  await armPlannerHooks(page);
  const site = { id: SITE, groupId: SITE, site: "Setback", name: "A", origin: null, county: "harris", parcels: [], els, measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now() };
  await page.addInitScript(([id, rec]) => {
    if (localStorage.getItem("planarfit:currentSite:v1")) return;      // a reload keeps what the app saved
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
    localStorage.setItem("planarfit:startHintDismissed", "1");
  }, [SITE, site]);
  await page.goto("/");
  await page.getByTestId("module-tab-site-planner").filter({ visible: true }).click().catch(() => {});
  await expect(canvas(page)).toBeVisible();
  await page.evaluate(() => window.__plannerView.centerOn(0, 0, 1.6));
  await page.waitForTimeout(300);
}
async function at(page, x, y) {
  const b = await canvas(page).boundingBox(), v = await page.evaluate(() => window.__plannerView.get());
  return { x: b.x + v.offX + x * v.ppf, y: b.y + v.offY + y * v.ppf };
}
async function props(page, x, y) {
  const p = await at(page, x, y);
  await page.mouse.dblclick(p.x, p.y);
}
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);
const count = async (page, id) => Number((await page.getByTestId(id).textContent()).replace(/,/g, ""));
async function type(page, id, v) { const b = page.getByTestId(id); await b.fill(String(v)); await b.press("Enter"); }

test("car lot: the box takes any number, the count follows, undo, back to the standard, and it is saved", async ({ page }) => {
  await open(page, [lot("P", 0), road("R", -45)]);                      // curb 1.5 ft off the lot's top edge
  await props(page, 100, 0);
  const box = page.getByTestId("park-road-setback"), n = () => count(page, "park-stat-count");
  await expect(box).toHaveValue("5");
  await expect(page.getByTestId("park-road-setback-standard")).toHaveCount(0);
  const std = await n();
  await type(page, "park-road-setback", 0);
  await expect.poll(n).toBeGreaterThan(std);
  const full = await n();
  await expect.poll(async () => (await cfgOf(page, "P")).parkSetbackFt).toBe(0);
  await type(page, "park-road-setback", 40);
  await expect(page.getByText("keyboard is still on the panel")).toHaveCount(0);   // Enter is a commit, not a refused Delete
  await expect.poll(n).toBeLessThan(std);
  await shot(page, "car");
  await type(page, "park-road-setback", 9999);                          // capped out loud, an empty lot, no crash
  await expect(box).toHaveValue("500");
  await expect.poll(n).toBe(0);
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await props(page, 100, 0);                                            // an emptied lot can still be picked
  await type(page, "park-road-setback", 0);
  await expect.poll(n).toBe(full);
  await page.getByTestId("park-road-setback-standard").click();
  await expect(box).toHaveValue("5");
  await expect.poll(n).toBe(std);
  await expect.poll(async () => "parkSetbackFt" in (await cfgOf(page, "P"))).toBe(false);
  await box.blur();
  await page.keyboard.press("Control+z");                               // one step back: the lot's own 0
  await expect(box).toHaveValue("0");
  await expect.poll(n).toBe(full);
  await expect.poll(async () => (await cfgOf(page, "P")).parkSetbackFt).toBe(0);
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect.poll(async () => (await cfgOf(page, "P")).parkSetbackFt).toBe(0);
});

test("the default in Standards → Parking moves the lots that follow it, never one with its own number", async ({ page }) => {
  await open(page, [lot("P", 0, { cfg: { parkSetbackFt: 0 } }), road("R", -45), lot("Q", 100), road("R2", 145)]);
  await props(page, 100, 100);
  const followed = await count(page, "park-stat-count");
  await page.getByTestId("parking-standards").click();
  await type(page, "std-park-setback", 0);
  await props(page, 100, 100);                                          // Standards takes the Properties panel's place
  await expect(page.getByTestId("park-road-setback")).toHaveValue("0");
  await expect.poll(() => count(page, "park-stat-count")).toBeGreaterThan(followed);
  await page.getByTestId("parking-standards").click();
  await type(page, "std-park-setback", 30);
  await props(page, 100, 100);
  await expect(page.getByTestId("park-road-setback")).toHaveValue("30");
  await props(page, 100, 0);
  await expect(page.getByTestId("park-road-setback")).toHaveValue("0");
});

test("a split lot is one lot: the number lands on every row; a trailer row has the same box", async ({ page }) => {
  await open(page, [lot("P", 0), road("R", -45), { id: "T", type: "trailer", z: 2, cx: 0, cy: 100, w: 360, h: 53, rot: 0, cfg: { single: true, trailerL: 53 } }, road("R2", 142)]);
  await props(page, 100, 0);
  await page.getByTestId("split-parking").click();
  await props(page, 100, 22);
  await type(page, "park-road-setback", 0);
  await expect.poll(async () => (await planEls(page)).filter((e) => e.type === "parking").map((e) => e.cfg && e.cfg.parkSetbackFt)).toEqual([0, 0]);
  await expect(page.getByTestId("park-trim-empty")).toHaveCount(1);     // one row beside a road: the default takes every trailer, and the row can still be clicked
  await props(page, 100, 100);
  await shot(page, "trailer-empty");
  await type(page, "trailer-road-setback", 0);
  await expect(page.getByTestId("park-trim-empty")).toHaveCount(0);
  const all = await count(page, "trailer-stat-count");
  expect(all).toBeGreaterThan(0);
  await type(page, "trailer-road-setback", 20);
  await expect.poll(() => count(page, "trailer-stat-count")).toBeLessThan(all);
  const onSheet = await page.evaluate(async () => new DOMParser().parseFromString(await window.__plannerExportSvg(), "image/svg+xml").querySelectorAll('[data-testid="park-trim-empty"]').length);
  expect(onSheet).toBe(0);                                              // the ghost never prints
});
