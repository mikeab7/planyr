// TEMPORARY diag for triage E (scratch branch only)
import { test, expect } from "@playwright/test";
import { panelSel, openPlannerLayers, selectGroup, groupKeys } from "./lib/layersPanel.js";
const LAT = 29.769820, LON = -95.850035;
const SITE = {
  schemaVersion: 12, id: "new1-elev-latency", groupId: "new1-elev-latency",
  site: "Elevation Latency Guard", name: "Elevation Latency Guard",
  updatedAt: 1783000000000, teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null,
  origin: { lat: LAT, lon: LON }, county: "fortbend", status: "active",
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1320, y: 0 }, { x: 1320, y: 1320 }, { x: 0, y: 1320 }], active: true, z: 0 }],
  underlay: null, sheetOverlays: [], parcelDrawings: [], settings: {}, els: [],
};
const jsonBody = (o) => ({ status: 200, contentType: "application/json", body: JSON.stringify(o) });
test("diag drainage timing", async ({ page }) => {
  test.setTimeout(90_000);
  const log = { t0: Date.now(), hits: [] };
  const note = (kind, url) => log.hits.push({ kind, at: Date.now() - log.t0, url: url.slice(0, 140) });
  await page.route("**/*.{jpg,jpeg,png,webp}", (route) => route.abort());
  await page.route("**gisportal.fortbendcountytx.gov/**", (route) => { note("wse", route.request().url()); route.fulfill(jsonBody({ samples: [{ value: "" }] })); });
  await page.route("**hazards.fema.gov/**", (route) => { note("gis", route.request().url()); route.fulfill(jsonBody({ features: [] })); });
  await page.route("**arcgis**/**", (route) => { note("gis", route.request().url()); route.fulfill(jsonBody({ features: [] })); });
  await page.route("**elevation.nationalmap.gov/**", (route) => { note("dem", route.request().url()); route.fulfill(jsonBody({})); });
  await page.route("**elevation.nationalmap.gov/**getSamples**", async (route) => {
    note("elev", route.request().url());
    await new Promise((r) => setTimeout(r, 5000));
    route.fulfill(jsonBody({ samples: Array.from({ length: 9 }, () => ({ value: "30.0" })) }));
  });
  await page.addInitScript((s) => { try { localStorage.setItem("planarfit:sites:v1", s); } catch (_) {} }, JSON.stringify({ [SITE.id]: SITE }));
  await page.goto("/#/site-planner", { waitUntil: "load" });
  await page.getByText("Elevation Latency Guard", { exact: false }).first().click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(900);
  log.hits.length = 0; log.t0 = Date.now();
  await page.locator('[data-rail-tab="drainage"]').first().click();
  await expect(page.getByTestId("drainage-panel").first()).toBeVisible({ timeout: 15000 });
  const tOpen = Date.now() - log.t0;
  await page.waitForTimeout(4000);
  const btn = page.getByRole("button", { name: /Re-check flood data/i }).first();
  const tClick = Date.now() - log.t0;
  await btn.click();
  await page.waitForTimeout(8000);
  console.log("DIAGDRAIN " + JSON.stringify({ tOpen, tClick, hits: log.hits }));
});

const GP = { lat: 29.807276, lon: -94.877079 };
const site2 = {
  schemaVersion: 12, id: "ldg1", groupId: "ldg1", site: "Layers Divider Gap", name: "Layers Divider Gap",
  updatedAt: 1783000000000, teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null,
  origin: { lat: GP.lat, lon: GP.lon }, county: null, status: "active",
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1320, y: 0 }, { x: 1320, y: 1320 }, { x: 0, y: 1320 }], active: true, z: 0 }],
  underlay: null, sheetOverlays: [], parcelDrawings: [], settings: {}, els: [],
};
const CANDS = ["Drainage Plan Basins (Mont Belvieu)", "Drainage Plan Projects (Mont Belvieu)", "Drainage Basins (Mont Belvieu)", "Drainage Projects (Mont Belvieu)", "Drainage Plan Basins (Mt Belvieu)", "Drainage Plan Projects (Mt Belvieu)", "Storm Drains (Mont Belvieu)", "Mont Belvieu Drainage Basins", "Mont Belvieu Drainage Projects"];
for (const surface of ["planner", "finder"]) {
  test(`diag layer widths ${surface}`, async ({ page }) => {
    await page.route(/\.(jpg|jpeg|png|webp)(\?|$)/, (r) => r.abort());
    await page.addInitScript((j) => { try { localStorage.setItem("planarfit:sites:v1", j); window.__PLANYR_E2E = true; } catch (_) {} }, JSON.stringify({ [site2.id]: site2 }));
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(surface === "planner" ? `/#/project/${site2.id}/site` : "/#/site-planner", { waitUntil: "load" });
    if (surface === "planner") {
      await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 25000 });
      await page.waitForTimeout(1200);
      await openPlannerLayers(page);
    } else {
      await page.waitForFunction(() => !!window.__mapFinderMap, null, { timeout: 30000 });
      await page.evaluate(([lat, lon]) => window.__mapFinderMap.setView([lat, lon], 14, { animate: false }), [GP.lat, GP.lon]);
      await page.waitForTimeout(1200);
      const chip = page.getByTestId("finder-layers-expand").filter({ visible: true });
      if (await chip.count()) await chip.first().click();
    }
    const panel = page.locator(panelSel(surface)).first();
    await panel.waitFor({ state: "visible", timeout: 20000 });
    await page.waitForTimeout(800);
    await selectGroup(panel, "flood");
    const m = await panel.evaluate((p, cands) => {
      const pane = p.querySelector('[data-testid="layer-pane"]').getBoundingClientRect();
      const rows = [...p.querySelectorAll('[data-testid="layer-pane"] [data-testid^="layer-row-"]')].filter((r) => r.querySelector("label span[title]"));
      const out = rows.map((row) => { const nm = row.querySelector("label span[title]"); const rg = document.createRange(); rg.selectNodeContents(nm.firstChild); const nb = rg.getBoundingClientRect(); return { id: row.dataset.testid, text: nm.textContent, left: nb.left, w: nb.width, avail: pane.right + 1 - nb.left, font: getComputedStyle(nm).font }; });
      const c = document.createElement("canvas").getContext("2d"); c.font = out[0] ? out[0].font : "12px sans-serif";
      return { paneRight: pane.right, rows: out, cands: cands.map((t) => [t, c.measureText(t).width]) };
    }, CANDS);
    console.log("DIAGWIDTH " + surface + " " + JSON.stringify(m));
  });
}

const mkSite = (id, name, lat, lon, county) => ({
  schemaVersion: 12, id, groupId: id, site: name, name, updatedAt: 1783000000000, teamId: null, ownerId: null,
  scheduleProjectId: null, scheduleProjectName: null, origin: { lat, lon }, county, status: "active",
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 1400 }, { x: 0, y: 1400 }], active: true, z: 0 }],
  underlay: null, sheetOverlays: [], parcelDrawings: [], settings: {}, els: [],
});
for (const [nm, site] of [["TX", mkSite("lp-scroll-tx", "LP Scroll TX", 29.735, -94.977, "harris")], ["CO", mkSite("lp-scroll-co", "LP Scroll CO", 40.19, -104.72, "co_weld")]]) {
  test(`diag pipelines hosts ${nm}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const reqs = [];
    page.on("request", (r) => reqs.push(r.url()));
    await page.route(/\.(jpg|jpeg|png|webp)(\?|$)/, (route) => route.abort());
    await page.addInitScript((s) => { try { localStorage.setItem("planarfit:sites:v1", s); } catch (_) {} }, JSON.stringify({ [site.id]: site }));
    await page.goto("/#/site-planner", { waitUntil: "load" });
    await page.getByText(site.name, { exact: false }).first().click();
    await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 25000 });
    await page.waitForTimeout(1000);
    await openPlannerLayers(page);
    const panel = page.locator(panelSel("planner"));
    await page.waitForTimeout(500);
    const n0 = reqs.length;
    let found = false;
    for (const key of await groupKeys(panel)) {
      await selectGroup(panel, key);
      const cb = panel.getByTestId("layer-row-pipelines").locator('input[type="checkbox"]').first();
      if (await cb.count()) { await cb.check({ force: true }); found = true; break; }
    }
    await page.waitForTimeout(4000);
    const after = reqs.slice(n0).filter((u) => !/\.(js|css|woff2?)(\?|$)/.test(u)).map((u) => u.slice(0, 120));
    console.log("DIAGPIPE " + nm + " " + JSON.stringify({ found, rrc: reqs.filter((u) => /rrc\.texas\.gov/i.test(u)).length, after }));
  });
}
