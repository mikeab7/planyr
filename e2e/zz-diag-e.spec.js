/* TEMPORARY triage diagnostic (scratch branch only, never merged). */
import { test, expect } from "@playwright/test";
import { openPlannerLayers, setLayer } from "./lib/layersPanel.js";

const rects = (page) => page.evaluate(() => {
  const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const d = document.querySelector('[data-testid="start-hint-dismiss"]');
  let hit = null;
  if (d) { const r = d.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); hit = t ? (t.getAttribute("data-testid") || t.tagName) : null; }
  const view = [...document.querySelectorAll("button")].find((b) => /^View/.test((b.textContent || "").trim()));
  const vr = view ? view.getBoundingClientRect() : null;
  return { vw: innerWidth, vh: innerHeight, hint: q('[data-testid="start-hint"]'), dismiss: q('[data-testid="start-hint-dismiss"]'), layers: q('[data-testid="layers-expand"]'), view: vr && [Math.round(vr.x), Math.round(vr.y), Math.round(vr.width), Math.round(vr.height)], canvas: q('[data-testid="planner-canvas"]'), hit };
});

const VP = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
  smallPhone: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  smallLandscape: { viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  landscape: { viewport: { width: 734, height: 343 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
};
for (const [name, dev] of Object.entries(VP)) {
  test.describe(`diag hint ${name}`, () => {
    test.use(dev);
    test(`hint rects ${name}`, async ({ page }) => {
      await page.goto("/");
      const tab = page.getByTestId("module-tab-site-planner").filter({ visible: true });
      await tab.waitFor({ state: "visible", timeout: 20_000 });
      await tab.click();
      await page.getByTestId("map-toolbar-draw").first().click();
      await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(2000);
      console.log(`DIAG hint ${name}`, JSON.stringify(await rects(page)));
    });
  });
}

const LAT = 29.7858, LON = -95.8244;
const SITE = { schemaVersion: 12, id: "diag-elec", groupId: "diag-elec", site: "Diag Elec", name: "Diag Elec", updatedAt: 1783000000000, teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null, origin: { lat: LAT, lon: LON }, county: "harris", status: "active", parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1320, y: 0 }, { x: 1320, y: 1320 }, { x: 0, y: 1320 }], active: true, z: 0 }], underlay: null, sheetOverlays: [], parcelDrawings: [], settings: {}, els: [] };
const meta = (g, n) => ({ currentVersion: 11.1, id: 0, name: n, type: "Feature Layer", geometryType: g, objectIdField: "OBJECTID", supportedQueryFormats: "JSON, geoJSON", capabilities: "Query", extent: { xmin: -130, ymin: 20, xmax: -60, ymax: 55, spatialReference: { wkid: 4326 } }, fields: [{ name: "OBJECTID", type: "esriFieldTypeOID", alias: "OBJECTID" }], advancedQueryCapabilities: { supportsPagination: true } });
const SUB = { type: "FeatureCollection", features: [{ type: "Feature", id: 1, geometry: { type: "Point", coordinates: [LON, LAT] }, properties: { OBJECTID: 1, NAME: "Addicks", MAX_VOLTAG: 138, CITY: "Houston" } }] };
const TXLON = LON + 0.0012;
const TX = { type: "FeatureCollection", features: [{ type: "Feature", id: 1, geometry: { type: "LineString", coordinates: [[TXLON, LAT - 0.02], [TXLON, LAT + 0.02]] }, properties: { OBJECTID: 1, VOLTAGE: 138, OWNER: "CenterPoint Energy" } }] };
const esri = (fc, g) => ({ objectIdFieldName: "OBJECTID", geometryType: g, spatialReference: { wkid: 4326 }, fields: [{ name: "OBJECTID", type: "esriFieldTypeOID" }], features: fc.features.map((f) => ({ attributes: f.properties, geometry: f.geometry.type === "Point" ? { x: f.geometry.coordinates[0], y: f.geometry.coordinates[1] } : { paths: [f.geometry.coordinates] } })) });

test("diag identify", async ({ page }) => {
  test.setTimeout(90_000);
  const hits = [];
  const serve = (fc, g, n) => async (route) => { const u = route.request().url(); hits.push(n + " " + u.slice(0, 160)); if (!/\/query\b/i.test(u)) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(meta(g, n)) }); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(/[?&]f=geojson\b/i.test(u) ? fc : esri(fc, g)) }); };
  await page.route("**services.arcgis.com/**Electric_Substations**", serve(SUB, "esriGeometryPoint", "SUB"));
  await page.route("**arcgis.netl.doe.gov/**", serve(TX, "esriGeometryPolyline", "TX"));
  await page.route("**overpass**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"elements":[]}' }));
  await page.route("**/*.jpg", (r) => r.abort());
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
  await page.addInitScript((s) => { localStorage.setItem("planarfit:sites:v1", s); }, JSON.stringify({ [SITE.id]: SITE }));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("CONSOLE", m.type(), m.text().slice(0, 200)); });
  await page.goto("/#/site-planner", { waitUntil: "load" });
  await page.getByText("Diag Elec").first().click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(900);
  await openPlannerLayers(page);
  await setLayer(page, "electric", true);
  await page.waitForTimeout(3000);
  const proj = (la, ln) => page.evaluate(([a, b]) => { const m = window.__geoMap; if (!m) return null; const p = m.latLngToContainerPoint([a, b]); const r = m.getContainer().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y, z: m.getZoom() }; }, [la, ln]);
  const what = (x, y) => page.evaluate(([x, y]) => { const out = []; let t = document.elementFromPoint(x, y); for (let i = 0; t && i < 6; i++, t = t.parentElement) out.push(`${t.tagName}${t.getAttribute("data-testid") ? "#" + t.getAttribute("data-testid") : ""}${t.getAttribute("data-feature") ? "[" + t.getAttribute("data-feature") + "]" : ""}`); return out.join(" < "); }, [x, y]);
  for (const [label, la, ln] of [["sub", LAT, LON], ["tx", LAT - 0.0018, TXLON]]) {
    const at = await proj(la, ln);
    console.log("DIAG id", label, JSON.stringify(at), await what(at.x, at.y));
    await page.mouse.move(at.x, at.y); await page.waitForTimeout(400); await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(3500);
    const card = page.getByTestId("gis-identify");
    console.log("DIAG id card", label, await card.count(), (await card.count()) ? JSON.stringify(await card.first().innerText()) : "-");
    const outer = (await card.count()) ? await card.first().evaluate((e) => e.outerHTML.slice(0, 1500)) : "";
    console.log("DIAG id html", label, outer);
    await page.keyboard.press("Escape"); await page.mouse.click(5, 5).catch(() => {}); await page.waitForTimeout(500);
  }
  console.log("DIAG id hits", hits.length, JSON.stringify(hits.slice(0, 8)));
});

const CLAT = 29.77938, CLON = -95.89503;
const CSITE = { schemaVersion: 12, id: "diag-contour", groupId: "diag-contour", site: "Diag Contour", name: "Diag Contour", updatedAt: 1783000000000, teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null, origin: { lat: CLAT, lon: CLON }, county: "waller", status: "active", parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1320, y: 0 }, { x: 1320, y: 1320 }, { x: 0, y: 1320 }], active: true, z: 0 }], underlay: null, sheetOverlays: [], parcelDrawings: [], settings: {}, els: [] };
test("diag contour", async ({ page }) => {
  test.setTimeout(150_000);
  const elev = [];
  await page.route("**elevation.nationalmap.gov/**", async (route) => { try { const r = await fetch(route.request().url()); const buf = Buffer.from(await r.arrayBuffer()); elev.push(r.status); await route.fulfill({ status: r.status, contentType: r.headers.get("content-type") || "application/octet-stream", body: buf }); } catch (e) { elev.push("ERR " + e); await route.abort(); } });
  await page.route("**/*.jpg", (r) => r.abort());
  await page.addInitScript((s) => { localStorage.setItem("planarfit:sites:v1", s); }, JSON.stringify({ [CSITE.id]: CSITE }));
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
  await page.goto("/#/site-planner", { waitUntil: "load" });
  await page.getByText("Diag Contour").first().click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(3000);
  const icons = () => page.evaluate(() => [...document.querySelectorAll(".leaflet-marker-icon")].map((e) => `${e.className.replace(/leaflet-\S+/g, "").trim()}|${(e.innerHTML || "").replace(/style="[^"]*"/g, "").slice(0, 90)}`));
  console.log("DIAG contour icons-before", JSON.stringify((await icons()).slice(0, 12)));
  const zoom = await page.evaluate(() => window.__geoMap && window.__geoMap.getZoom());
  console.log("DIAG contour zoom", zoom);
  await openPlannerLayers(page);
  const row = await setLayer(page, "contours", true);
  await page.keyboard.press("Escape").catch(() => {});
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(5000); const ic = await icons(); console.log("DIAG contour t", i, "icons", ic.length, JSON.stringify(ic.slice(0, 4)), "row", JSON.stringify((await row.innerText().catch(() => "?")).slice(0, 160)), "elev", JSON.stringify(elev.slice(-5))); if (ic.filter((s) => !/lot-no/.test(s)).length > 2) break; }
  const box = await page.getByTestId("planner-canvas").boundingBox();
  let n = 0;
  for (let i = 0; i < 60; i++) { await page.mouse.move(box.x + 120 + i * 8, box.y + 120 + i * 6); await page.waitForTimeout(40); n += await page.locator(".planyr-contour-hover").count(); }
  console.log("DIAG contour hovercount", n, "readout", JSON.stringify(await page.locator('[data-readout-part="exist"]').innerText().catch(() => "?")));
});
