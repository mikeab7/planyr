/* A double-click opens the thing UNDER THE CURSOR, whatever was double-clicked before it.
 *
 * Owner, 2026-12-16: "I double clicked on parcels, then I tried to double click on a building, and then double click on an
 * overlay, and the double clicks wouldn't hold on either the building or the overlay. The properties menu stays on the parcel."
 *
 * Root cause (overlay half): a placed overlay is `data-feature="reference:<id>"` but `reference` was not a kind the double-click
 * resolver knew, so it skipped the overlay and fell through to "empty land inside a lot" (parcelAtPoint) → the lot's page opened.
 * Seeded fixture: a lot with a building and an overlay both drawn INSIDE it (not on its line), logged out, GIS-free.
 */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const mk = (over = {}) => ({
  schemaVersion: 12, id: "e2e-dbl-after-parcel", groupId: "e2e-dbl-after-parcel", site: "Dbl After Parcel", name: "Plan 1",
  origin: { lat: 29.76, lon: -95.37 }, county: "harris", updatedAt: 1783000000000, status: "active", teamId: null, ownerId: null,
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }], active: true, z: 0 }],
  els: [{ id: "b1", type: "building", cx: 250, cy: 400, w: 300, h: 200, rot: 0, z: 1, ...(over.bld || {}) }],
  markups: [],
  sheetOverlays: [{ id: "ov1", name: "Exhibit.png", src: PNG, x: 600, y: 300, imgW: 250, imgH: 250, ftPerPx: 1, rotation: 0, opacity: 0.9, locked: false, visible: true, aboveParcel: true, ...(over.ov || {}) }],
  measures: [], callouts: [], underlay: null, parcelDrawings: [], settings: {},
});

async function load(page, site) {
  await armPlannerHooks(page);
  await page.route("**/*.jpg", (route) => route.abort());
  await page.addInitScript((s) => {
    if (localStorage.getItem("planarfit:currentSite:v1") === s.id) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [s.id]: s }));
    localStorage.setItem("planarfit:currentSite:v1", s.id);
  }, site);
  await page.goto("/#/site-planner", { waitUntil: "load" });
  await page.getByText("Dbl After Parcel", { exact: false }).first().click().catch(() => {});
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20000 });
  await expect.poll(() => page.locator('[data-el-id="b1"]').count(), { timeout: 20000 }).toBe(1);
  await page.waitForTimeout(1200);
}
const centre = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
// a point ON the lot's left line, off the dimension chips at the middle of each side
const lotEdge = async (page) => { const r = await page.evaluate(() => { const b = document.querySelector('[data-feature="parcel:p1"] [data-testid="parcel-outline"]').getBoundingClientRect(); return { x: b.right - 1, y: b.top + b.height * 0.3 }; }); return r; };
async function twoPresses(page, x, y) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(500); }
const T = (page, id) => page.getByTestId(id);
const showing = async (page) => ({
  parcel: (await T(page, "parcel-page").count()) > 0,
  props: (await T(page, "property-panel").count()) > 0,
  overlays: (await T(page, "overlays-panel").count()) > 0,
});
const BLD = '[data-el-id="b1"]', OV = '[data-overlay-id="ov1"]';

test("parcel → building → overlay → parcel → overlay → building: each double-click shows what is under the cursor", async ({ page }) => {
  await load(page, mk());
  for (let round = 0; round < 2; round++) {
    await twoPresses(page, ...Object.values(await lotEdge(page)));
    expect(await showing(page), `round ${round}: lot edge`).toMatchObject({ parcel: true, props: false, overlays: false });
    const b = await centre(page, BLD); await twoPresses(page, b.x, b.y);
    expect(await showing(page), `round ${round}: building`).toMatchObject({ parcel: false, props: true, overlays: false });
    const o = await centre(page, OV); await twoPresses(page, o.x, o.y);
    expect(await showing(page), `round ${round}: overlay`).toMatchObject({ parcel: false, props: false, overlays: true });
    await twoPresses(page, ...Object.values(await lotEdge(page)));
    expect(await showing(page), `round ${round}: lot edge again`).toMatchObject({ parcel: true });
    const o2 = await centre(page, OV); await twoPresses(page, o2.x, o2.y);
    expect(await showing(page), `round ${round}: overlay after lot`).toMatchObject({ parcel: false, overlays: true });
    const b2 = await centre(page, BLD); await twoPresses(page, b2.x, b2.y);
    expect(await showing(page), `round ${round}: building after overlay`).toMatchObject({ parcel: false, props: true });
  }
});

test("a LOCKED overlay is click-through (the lot under it answers); an unlocked one answers", async ({ page }) => {
  await load(page, mk({ ov: { locked: true } }));
  const o = await centre(page, OV); await twoPresses(page, o.x, o.y);
  expect(await showing(page)).toMatchObject({ parcel: true, overlays: false });
});

test("Escape and undo after an overlay double-click leave a consistent state", async ({ page }) => {
  await load(page, mk());
  const o = await centre(page, OV); await twoPresses(page, o.x, o.y);
  expect(await showing(page)).toMatchObject({ overlays: true });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  const b = await centre(page, BLD); await twoPresses(page, b.x, b.y);
  expect(await showing(page)).toMatchObject({ props: true, parcel: false });
});

test("a LOCKED building opens Properties on a double-click, after a lot was double-clicked", async ({ page }) => {
  await load(page, mk({ bld: { locked: true } }));
  await twoPresses(page, ...Object.values(await lotEdge(page)));
  expect(await showing(page)).toMatchObject({ parcel: true });
  const b = await centre(page, BLD); await twoPresses(page, b.x, b.y);
  expect(await showing(page)).toMatchObject({ parcel: false, props: true });
  const b2 = await centre(page, BLD); // …and it did not move
  expect(Math.abs(b2.x - b.x) + Math.abs(b2.y - b.y)).toBeLessThan(2);
});

test("a parcel double-click does not leave Edit parcels armed; building and overlay still answer inside Edit parcels", async ({ page }) => {
  await load(page, mk());
  await twoPresses(page, ...Object.values(await lotEdge(page)));
  const edit = T(page, "parcels-edit-btn");
  if (!(await T(page, "parcel-page").count()) && !(await T(page, "parcels-panel").count())) await page.locator('[data-rail-tab="parcel"]').click();
  if (await T(page, "parcel-page-back").count()) await T(page, "parcel-page-back").click();
  await expect(edit).toBeVisible();
  expect(await edit.getAttribute("aria-pressed"), "a double-click must not arm Edit parcels").not.toBe("true");
  await edit.click();
  const b = await centre(page, BLD); await twoPresses(page, b.x, b.y);
  expect(await showing(page), "building inside Edit parcels").toMatchObject({ parcel: false, props: true });
  const o = await centre(page, OV); await twoPresses(page, o.x, o.y);
  expect(await showing(page), "overlay inside Edit parcels").toMatchObject({ overlays: true });
});

test("a LOCKED markup opens Properties on a double-click and does not move", async ({ page }) => {
  const s = mk();
  s.markups = [{ id: "mk1", kind: "rect", cx: 250, cy: 650, w: 200, h: 100, rot: 0, stroke: "#e11d48", weight: 2, fill: "#e11d48", fillOpacity: 0.4, locked: true, z: 2 }];
  await load(page, s);
  const m0 = await centre(page, '[data-feature="markup:mk1"]');
  await twoPresses(page, m0.x, m0.y);
  expect(await showing(page)).toMatchObject({ props: true, parcel: false });
  // the dock opening re-flows the canvas, so compare the STORED position, not the screen position
  const stored = await page.evaluate(() => { const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}"); const m = (map["e2e-dbl-after-parcel"] || {}).markups || []; return m[0] && { cx: m[0].cx, cy: m[0].cy }; });
  expect(stored).toEqual({ cx: 250, cy: 650 });
});
