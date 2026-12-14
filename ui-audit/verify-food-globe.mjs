#!/usr/bin/env node
/* verify-food-globe — the /food GLOBE map (2026-12-08, owner: "just go for the globe thing"). Drives the REAL /food at
 * an iPhone-sized touch viewport (Chromium, DPR 3) against a MOCKED Supabase origin (lib/foodFixture.mjs) and STAND-IN
 * tiles (the cloud sandbox cannot reach Esri / OpenFreeMap: lib/fakeTile.mjs + lib/fakeVectorTiles.mjs). The tile
 * pictures are fake, so this proves GEOMETRY and BEHAVIOUR (projection, occlusion, taps, flights, protocol), never what the
 * live imagery looks like. WebGL is software (SwiftShader) — slow but exact.
 *
 * Arms (each prints a row; exit 1 on any FAIL):
 *   GLOBE       zoomed all the way out the map is a GLOBE that fits the screen, ringed by dark space (no flat bands)
 *   FAR-SIDE    a pin on the far side of the globe is NOT drawn; one on the near side is (known answers both ways, pixels)
 *   TAP-GLOBE   tapping the pin on the globe opens its place card
 *   STREET      at street level the map is flat Mercator (no globe curvature left), pins draw, a tap opens the place
 *   JUMP        a search jump Texas -> Tahiti -> Texas: the camera lifts out toward the globe mid-flight (zoom dips far
 *               below both ends), lands on the target at pin zoom, and the target sits in the part of the map the sheet leaves visible
 *   PLACEHOLDER a tile the provider answers with its grey "Map data not yet available" picture is NEVER shown: replaced by the
 *               parent tile; with no real ancestor it is left clear (the dark backdrop), never the grey picture
 *   BASEMAP     Hybrid draws the vector roads/names (and reports ready); an unreachable vector source falls back and SAYS so;
 *               Satellite draws neither
 *   LOCATE      the locate button finds the (mock) position, draws the blue dot and follows it
 *   ERRORS      no page error, no console error through all of the above
 *
 * Usage: node ui-audit/verify-food-globe.mjs [baseUrl]  (build with the fixture env first, see lib/foodFixture.mjs;
 *        `CHROME_BIN=/path/to/chrome` if the repo's Playwright browser is not installed). */
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { chromium, devices } from "playwright";
import { makeFixture, installFixture } from "./lib/foodFixture.mjs";
import { fakeTilePng, parseTileUrl, encodeRgbPng } from "./lib/fakeTile.mjs";
import { installFakeVectorSource } from "./lib/fakeVectorTiles.mjs";
import { decodePng } from "./lib/pngDiff.mjs";

const BASE = process.argv.find((a, i) => i > 1 && a.startsWith("http")) || "http://localhost:4180";
const results = [];
const row = (arm, ok, detail) => { results.push({ arm, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${arm} — ${detail}`); };
const SPACE = [11, 16, 24];            // --map-space #0b1018
const BACKDROP = [42, 51, 36];         // glBasemap BACKDROP #2a3324
const PLACEHOLDER_GREY = [200, 200, 200];
const near = (c, t, tol = 14) => Math.abs(c[0] - t[0]) <= tol && Math.abs(c[1] - t[1]) <= tol && Math.abs(c[2] - t[2]) <= tol;
const HOST = '[data-testid="food-map"]';
const TAHITI = { id: "fx-tahiti", name: "Tahiti Fixture Cafe", lat: -17.5516, lon: -149.5585, category: "restaurant", cuisine: "french", address: "1 Quai, Papeete, French Polynesia", brand: null, source: "fixture", source_licence: "x", metro: "tahiti", confidence: 0.97 };

const ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];
const errors = [];

async function open(browser, { tiles = "fake", vector = "fake", geo = null, placeholderFrom = null } = {}) {
  const ctx = await browser.newContext({ ...devices["iPhone 15"], ...(geo ? { geolocation: geo, permissions: ["geolocation"] } : null) });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (vector === "none" && /openfreemap/.test(m.text())) return; /* this arm CUTS the vector host on purpose */ if (m.type() === "error" && !/Failed to load resource|GPU stall|net::ERR|vector roads|labels unavailable/.test(m.text())) errors.push(`console[${page.__arm || "?"}]: ${m.text().split("\n")[0]}`); });
  const state = makeFixture({ variant: "plain" });
  state.places.push(TAHITI);
  await installFixture(page, state);
  if (vector === "fake") await installFakeVectorSource(page, "x"); // on the PAGE: the fixture's own page route (which blocks other hosts) would win over a context route
  const requested = [];
  await page.route(/server\.arcgisonline\.com/, (route) => {
    const t = parseTileUrl(route.request().url());
    requested.push(t);
    const cors = { "access-control-allow-origin": "*" };
    if (placeholderFrom != null && t.z >= placeholderFrom) {
      // The provider's "no data" tile: flat light grey, HTTP 200 (a few white specks, like the real one).
      return route.fulfill({ status: 200, contentType: "image/png", headers: cors, body: encodeRgbPng(256, 256, (r, c, p, raw) => { const w = (r * 7 + c * 13) % 331 === 0 ? 255 : 200; raw[p] = raw[p + 1] = raw[p + 2] = w; }) });
    }
    return route.fulfill({ status: 200, contentType: "image/png", headers: cors, body: fakeTilePng(t.z, t.x, t.y) });
  });
  await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(HOST, { timeout: 20000 });
  await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 30000 });
  await assertMeasurable(page, "verify-food-globe");
  await page.waitForTimeout(1500);
  return { ctx, page, state, requested };
}

const rgbAt = async (page, x, y) => {
  const png = decodePng(await page.screenshot({ clip: { x: Math.max(0, x - 1), y: Math.max(0, y - 1), width: 3, height: 3 } }));
  const i = (1 * png.width + 1) * png.channels;
  return [png.data[i], png.data[i + 1], png.data[i + 2]];
};
const mapRect = (page) => page.locator(HOST).boundingBox();
async function settle(page, ms = 1800) { await page.waitForTimeout(ms); }
// map (container) point -> page point
const toPage = (box, p) => ({ x: box.x + p.x, y: box.y + p.y });

// Test pins live in their OWN source + circle layer (same layer type as the app's pins) so the app's own redraws (it refetches the
// places whenever the view moves) can never overwrite them.
async function setTestPins(page, pins) {
  await page.evaluate((list) => {
    const m = window.__foodMap.gl;
    const data = { type: "FeatureCollection", features: list.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: { c: p.color } })) };
    if (m.getSource("test-pins")) { m.getSource("test-pins").setData(data); return; }
    m.addSource("test-pins", { type: "geojson", data });
    m.addLayer({ id: "test-pins", type: "circle", source: "test-pins", paint: { "circle-radius": 11, "circle-color": ["get", "c"], "circle-opacity": 1 } });
  }, pins);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ARGS });
try {
  // ───────────────────────────── GLOBE / FAR-SIDE / TAP-GLOBE / STREET ─────────────────────────────
  {
    const { page, ctx } = await open(browser);
    page.__arm = "globe";
    const box = await mapRect(page);
    const proj = await page.evaluate(() => JSON.stringify(window.__foodMap.gl.getProjection()));
    row("GLOBE projection is on", /"globe"/.test(proj), proj);

    await page.evaluate(() => { const m = window.__foodMap.gl; m.jumpTo({ center: [-95.37, 29.76], zoom: m.getMinZoom() }); });
    await settle(page, 2500);
    const g = await page.evaluate(() => { const m = window.__foodMap.gl; const c = m.getContainer(); return { w: c.clientWidth, h: c.clientHeight, zoom: m.getZoom(), min: m.getMinZoom() }; });
    const cx = Math.round(box.x + g.w / 2), cy = Math.round(box.y + g.h / 2);
    const centre = await rgbAt(page, cx, cy);
    const corners = [await rgbAt(page, box.x + 4, box.y + 4), await rgbAt(page, box.x + g.w - 5, box.y + 4), await rgbAt(page, box.x + 4, box.y + g.h - 5), await rgbAt(page, box.x + g.w - 5, box.y + g.h - 5)];
    // Mid-edge samples, clear of the floating controls: the left edge mid-height and the right edge mid-height.
    const edges = [await rgbAt(page, box.x + 3, cy), await rgbAt(page, box.x + g.w - 4, cy)];
    row("GLOBE zoomed all the way out: dark space round the ball (left/right edge at mid-height)", edges.every((c) => near(c, SPACE, 10)) && !near(centre, SPACE, 25), `edges ${JSON.stringify(edges)} centre ${JSON.stringify(centre)}`);
    row("GLOBE the whole ball fits the screen (it is not clipped at the sides)", await page.evaluate(() => { const m = window.__foodMap.gl; const c = m.getContainer(); const a = m.unproject([0, c.clientHeight / 2]); return !!a && Number.isFinite(a.lng) && m.getZoom() <= m.getMinZoom() + 0.01; }), `zoom ${g.zoom.toFixed(2)} = min ${g.min.toFixed(2)}`);

    // FAR-SIDE: Houston is the centre. Dallas is on the near side; (-45, 70) is on the far side (southern Indian Ocean).
    // Then the globe is turned to face the Indian Ocean: the two swap roles. Their projected positions never overlap.
    const dallas = { lat: 32.78, lng: -96.8 };
    const ocean = { lat: -45, lng: 70 };
    const magenta = (c) => c[0] > 200 && c[1] < 80 && c[2] > 200;
    const at = async (ll) => { const p = await page.evaluate((a) => window.__foodMap.latLngToContainerPoint([a.lat, a.lng]), ll); return rgbAt(page, box.x + p.x, box.y + p.y); };
    await setTestPins(page, [{ ...dallas, color: "#ff00ff" }, { ...ocean, color: "#ff00ff" }]);
    await settle(page, 1200);
    const cv = await at(dallas), ch = await at(ocean);
    row("FAR-SIDE a pin on the near side of the globe is drawn", magenta(cv), `Dallas pin pixel ${JSON.stringify(cv)}`);
    row("FAR-SIDE a pin on the far side of the globe is NOT drawn", !magenta(ch), `Indian Ocean pin pixel ${JSON.stringify(ch)}`);
    await page.evaluate(() => window.__foodMap.gl.jumpTo({ center: [70, -30] }));
    await settle(page, 1500);
    const c1 = await at(ocean), c2 = await at(dallas);
    row("FAR-SIDE after turning the globe: the pin that came round is drawn, the one that went behind is not", magenta(c1) && !magenta(c2), `now-near ${JSON.stringify(c1)} now-far ${JSON.stringify(c2)}`);
    await page.evaluate(() => { const m = window.__foodMap.gl; m.removeLayer("test-pins"); m.removeSource("test-pins"); });

    // TAP-GLOBE: back on Houston, restore the real pins and tap the manual pin the fixture has (DAO'N).
    await page.evaluate(() => window.__foodMap.gl.jumpTo({ center: [-95.37, 29.76] }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const m = window.__foodMap.gl; m.jumpTo({ center: [-95.5, 29.74], zoom: m.getMinZoom() }); });
    await settle(page, 2500);
    const dao = await page.evaluate(() => window.__foodMap.latLngToContainerPoint([29.738, -95.53]));
    const pt = toPage(box, dao);
    await page.touchscreen.tap(pt.x, pt.y);
    await page.waitForTimeout(900);
    const sel = await page.evaluate((h) => document.querySelector(h).dataset.selectedPin, HOST);
    row("TAP-GLOBE tapping the pin on the globe opens its place card", /manual|DAO/i.test(sel || "") || (sel || "").length > 0, `selected pin "${sel}"`);

    // STREET: flat Mercator, pins, tap.
    await page.evaluate(() => window.__foodMap.setView([29.738, -95.53], 17));
    await settle(page, 2500);
    const st = await page.evaluate(() => { const m = window.__foodMap.gl; const p = m.getProjection(); const d = document.querySelector('[data-testid="food-map"]').dataset; return { proj: JSON.stringify(p), zoom: window.__foodMap.getZoom(), pins: d.pinCount, tooSmall: !!document.querySelector('[data-testid="food-zoomed-out-notice"]') }; });
    row("STREET at street level the notice is gone and the pins draw", !st.tooSmall && Number(st.pins) >= 1, JSON.stringify(st));
    // Curvature test: at street level two points the same distance either side of the centre project symmetrically (a
    // globe would pinch them). 0.001 degrees east/west of centre.
    const flat = await page.evaluate(() => { const m = window.__foodMap.gl; const c = m.getCenter(); const a = m.project([c.lng - 0.001, c.lat]); const b = m.project([c.lng + 0.001, c.lat]); const o = m.project([c.lng, c.lat]); return { l: o.x - a.x, r: b.x - o.x }; });
    row("STREET the map is flat here (equal screen distance either side of centre)", Math.abs(flat.l - flat.r) < 0.5, JSON.stringify(flat));
    await ctx.close();
  }

  // ───────────────────────────── JUMP (Texas ↔ Tahiti through the real search UI) ─────────────────────────────
  {
    const { page, ctx } = await open(browser);
    page.__arm = "jump";
    const pick = async (query, nameRe) => {
      const box = page.locator('[data-testid="food-search-box"]');
      await box.tap(); await box.fill(""); await page.keyboard.type(query, { delay: 25 });
      await page.waitForTimeout(900);
      await page.locator('[data-testid="food-search-results"] button', { hasText: nameRe }).first().tap();
    };
    const track = () => page.evaluate(() => { window.__minZ = window.__foodMap.getZoom(); const m = window.__foodMap.gl; m.on("zoom", () => { window.__minZ = Math.min(window.__minZ, window.__foodMap.getZoom()); }); });
    await track();
    const z0 = await page.evaluate(() => window.__foodMap.getZoom());
    await pick("tahiti", /Tahiti Fixture/);
    await page.waitForTimeout(6500);
    const t = await page.evaluate(() => { const c = window.__foodMap.getCenter(); return { lat: c.lat, lng: c.lng, z: window.__foodMap.getZoom(), minZ: window.__minZ }; });
    const sheet = await page.evaluate(() => ({ sel: document.querySelector('[data-testid="food-map"]').dataset.selectedPin }));
    row("JUMP Texas to Tahiti: lifts out toward the globe mid-flight", t.minZ < z0 - 3, `start z${z0.toFixed(1)}, lowest z${t.minZ.toFixed(1)}`);
    row("JUMP lands on Tahiti at pin zoom with its card open", Math.abs(t.lat - TAHITI.lat) < 0.05 && t.z >= 15.9 && /fx-tahiti/.test(sheet.sel || ""), JSON.stringify({ ...t, sel: sheet.sel }));
    // visible-area check: the target pin must sit above the sheet
    const vis = await page.evaluate(() => { const m = window.__foodMap; const p = m.latLngToContainerPoint([-17.5516, -149.5585]); const sheetEl = document.querySelector('[data-testid="visit-panel"], [data-sheet]'); const top = sheetEl ? sheetEl.getBoundingClientRect().top - m.getContainer().getBoundingClientRect().top : m.getSize().y; return { y: p.y, sheetTop: top }; });
    row("JUMP the Tahiti pin sits in the map the sheet leaves visible", vis.y > 20 && vis.y < vis.sheetTop - 10, JSON.stringify(vis));
    await page.evaluate(() => { window.__minZ = window.__foodMap.getZoom(); });
    await pick("fadi", /Fadi/);
    await page.waitForTimeout(6500);
    const b = await page.evaluate(() => { const c = window.__foodMap.getCenter(); return { lat: c.lat, lng: c.lng, z: window.__foodMap.getZoom(), minZ: window.__minZ, sel: document.querySelector('[data-testid="food-map"]').dataset.selectedPin }; });
    row("JUMP Tahiti back to Texas lands on Fadi's with its card open", Math.abs(b.lat - 29.68) < 0.05 && Math.abs(b.lng + 95.46) < 0.1 && b.z >= 15.9 && /fx-fadis/.test(b.sel || ""), JSON.stringify(b));
    await ctx.close();
  }

  // ───────────────────────────── PLACEHOLDER ─────────────────────────────
  for (const [label, from] of [["with a real parent tile", 18], ["with NO real ancestor at all", 1]]) {
    const { page, ctx } = await open(browser, { placeholderFrom: from, vector: "none" });
    page.__arm = `placeholder-${from}`;
    await page.evaluate(() => window.__foodMap.setView([29.738, -95.53], 17));
    await settle(page, 4000);
    const box = await mapRect(page);
    const samples = [];
    for (const [fx, fy] of [[0.3, 0.45], [0.62, 0.3], [0.7, 0.55], [0.4, 0.65], [0.6, 0.75]]) samples.push(await rgbAt(page, box.x + box.width * fx, box.y + box.height * fy));
    const anyGrey = samples.some((c) => near(c, PLACEHOLDER_GREY, 6));
    if (from === 1) row(`PLACEHOLDER ${label}: the grey picture is never shown (clear backdrop instead)`, !anyGrey && samples.every((c) => near(c, BACKDROP, 14)), JSON.stringify(samples));
    else row(`PLACEHOLDER ${label}: the grey picture is never shown (the parent tile is drawn instead)`, !anyGrey && samples.every((c) => !near(c, BACKDROP, 6)), JSON.stringify(samples));
    await ctx.close();
  }

  // ───────────────────────────── BASEMAP ─────────────────────────────
  {
    const { page, ctx } = await open(browser);
    page.__arm = "basemap";
    await page.evaluate(() => window.__foodMap.setView([29.8195, -95.54], 16));
    await page.getByRole("button", { name: "Hybrid", exact: true }).tap();
    await page.waitForTimeout(4500);
    const hy = await page.evaluate(() => { const m = window.__foodMap.gl; return { vec: !!m.getSource("vec"), roads: m.getStyle().layers.filter((l) => l.source === "vec").length, fallbackNotice: !!document.querySelector('[data-testid="food-labels-fallback"]') }; });
    row("BASEMAP Hybrid draws the vector roads/names, no fallback notice", hy.vec && hy.roads > 5 && !hy.fallbackNotice, JSON.stringify(hy));
    await page.getByRole("button", { name: "Satellite", exact: true }).tap();
    await page.waitForTimeout(1500);
    const sat = await page.evaluate(() => { const m = window.__foodMap.gl; const ids = m.getStyle().layers.filter((l) => l.source === "vec").map((l) => l.id); return { ids, pins: !!m.getLayer("pins") }; });
    row("BASEMAP Satellite draws ONLY country lines + country names (no roads, states, cities); the pins stay", sat.ids.join() === "boundary-country-casing,boundary-country,place-country" && sat.pins, JSON.stringify(sat));
    await ctx.close();
  }
  {
    const { page, ctx } = await open(browser, { vector: "none" });
    page.__arm = "fallback";
    await ctx.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    // Satellite (the default) wants only country lines + names: when the source is down it says so and NEVER swaps in raster road names.
    await page.waitForSelector('[data-testid="food-countries-failed"]', { timeout: 20000 }).then(
      () => row("BASEMAP Satellite with the vector source down says so and draws no road names", true, "notice shown"),
      () => row("BASEMAP Satellite with the vector source down says so and draws no road names", false, "no notice within 20 s"));
    await page.getByRole("button", { name: "Hybrid", exact: true }).tap();
    await page.waitForSelector('[data-testid="food-labels-fallback"]', { timeout: 20000 }).then(
      () => row("BASEMAP an unreachable vector source falls back to the raster road names and SAYS so", true, "notice shown"),
      () => row("BASEMAP an unreachable vector source falls back to the raster road names and SAYS so", false, "no notice within 20 s"));
    await ctx.close();
  }

  // ───────────────────────────── LOCATE ─────────────────────────────
  {
    const { page, ctx } = await open(browser, { geo: { latitude: 29.7, longitude: -95.4, accuracy: 30 } });
    await page.locator('[data-testid="locate-me-btn"]').tap();
    await page.waitForTimeout(3500);
    const l = await page.evaluate(() => { const c = window.__foodMap.getCenter(); return { state: document.querySelector('[data-testid="locate-me-btn"]').dataset.locateState, dot: !!document.querySelector('[data-testid="locate-dot"]'), lat: c.lat, lng: c.lng, z: window.__foodMap.getZoom() }; });
    row("LOCATE finds the position, draws the blue dot and follows it", l.state === "following" && l.dot && Math.abs(l.lat - 29.7) < 0.01 && Math.abs(l.lng + 95.4) < 0.01, JSON.stringify(l));
    await ctx.close();
  }

  // ───────────────────────────── ADJACENT: desktop / sideways / rotate / drop-a-pin / dark / zoom buttons ─────────────────────────────
  {
    // Desktop mouse window: the whole ball fits and stays centred at the minimum zoom; − at the minimum does nothing odd.
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage(); page.__arm = "desktop";
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    const state = makeFixture({ variant: "plain" });
    await installFixture(page, state); await installFakeVectorSource(page, "x");
    await page.route(/server\.arcgisonline\.com/, (r) => { const t = parseTileUrl(r.request().url()); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: fakeTilePng(t.z, t.x, t.y) }); });
    await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 30000 });
    await page.evaluate(() => window.__foodMap.gl.jumpTo({ zoom: 0, center: [0, 20] }));
    await page.waitForTimeout(800);
    const box = await mapRect(page);
    const edge = await rgbAt(page, box.x + box.width / 2, box.y + 6);
    const mid = await rgbAt(page, box.x + box.width / 2, box.y + box.height / 2);
    row("DESKTOP the whole globe fits the window, space above it, planet in the middle", near(edge, SPACE, 24) && !near(mid, SPACE, 24), JSON.stringify({ edge, mid }));
    const z0 = await page.evaluate(() => window.__foodMap.gl.getZoom());
    await page.locator(".maplibregl-ctrl-zoom-out").click(); await page.waitForTimeout(600);
    const z1 = await page.evaluate(() => window.__foodMap.gl.getZoom());
    row("DESKTOP zoom-out at the minimum stays put (no jump, no blank map)", Math.abs(z1 - z0) < 0.05, `${z0.toFixed(2)} -> ${z1.toFixed(2)}`);
    // Drop-a-pin: arm it, click the map, the new-pin card opens.
    await page.evaluate(() => window.__foodMap.gl.jumpTo({ zoom: 15, center: [-95.4, 29.7] })); await page.waitForTimeout(800);
    await page.getByRole("button", { name: /Drop a pin/ }).first().click();
    const armed = await page.evaluate(() => !!document.querySelector(".food-pin-mode"));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(900);
    const card = await page.evaluate(() => /pin|name|place/i.test(document.body.innerText) && !document.querySelector(".food-pin-mode"));
    row("DROP-A-PIN armed mode shows the crosshair state, a map click opens the new-pin card and disarms", armed && card, JSON.stringify({ armed, card }));
    await ctx.close();
  }
  {
    // Dark theme + sideways phone + rotate back to upright.
    const ctx = await browser.newContext({ ...devices["iPhone 15 landscape"] });
    await ctx.addInitScript(() => { try { localStorage.setItem("planyr-theme", "dark"); localStorage.setItem("planyr:theme", "dark"); } catch (_) {} window.__PLANYR_E2E = true; });
    const page = await ctx.newPage(); page.__arm = "sideways";
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    const state = makeFixture({ variant: "plain" });
    await installFixture(page, state); await installFakeVectorSource(page, "x");
    await page.route(/server\.arcgisonline\.com/, (r) => { const t = parseTileUrl(r.request().url()); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: fakeTilePng(t.z, t.x, t.y) }); });
    await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const ctl = await page.evaluate(() => { const r = document.querySelector(".maplibregl-ctrl-top-left .maplibregl-ctrl")?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width } : null; });
    row("SIDEWAYS controls are on screen and clear of the left notch edge", !!ctl && ctl.x >= 10 && ctl.y >= 0, JSON.stringify(ctl));
    await page.evaluate(() => window.__foodMap.gl.jumpTo({ zoom: 0, center: [0, 20] })); await page.waitForTimeout(700);
    const zl = await page.evaluate(() => ({ z: window.__foodMap.gl.getZoom(), min: window.__foodMap.gl.getMinZoom(), h: document.querySelector('[data-testid="food-map"]').clientHeight }));
    await page.setViewportSize({ width: 393, height: 852 }); await page.waitForTimeout(1200);
    const after = await page.evaluate(() => ({ z: window.__foodMap.gl.getZoom(), min: window.__foodMap.gl.getMinZoom(), w: document.querySelector('[data-testid="food-map"]').clientWidth }));
    row("ROTATE turning the phone upright re-fits the globe to the new shape (never below the new minimum)", after.z >= after.min - 0.15 && after.z > zl.z && after.w < 500, JSON.stringify({ landscape: zl, ...after }));
    await ctx.close();
  }
} finally {
  await browser.close();
}
row("ERRORS no page error / console error", errors.length === 0, errors.slice(0, 5).join(" | ") || "clean");
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
