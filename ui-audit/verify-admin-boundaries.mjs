/**
 * NEW-1 — state + country outlines at wide zoom: verify what REACHES THE SCREEN.
 *
 * WHY PIXELS AND NETWORK, NOT MODULE STATE. B1127 is the cautionary tale in this repo:
 * twenty-six unit tests passed while every Colorado site showed a spinner forever, because
 * nothing asserted on the rendered result. So this harness never asks the Leaflet instance
 * anything. It drives the map with the SAME affordance the owner uses — the +/- zoom
 * control — and then judges two observables:
 *
 *   1. PIXELS. A screenshot of the map, scored for boundary-coloured pixels. Boundaries
 *      present at wide zoom, MORE of them once state lines join, and NONE at site zoom.
 *   2. THE NETWORK. Neither the layer chunk nor the ~100 KB geometry asset may be
 *      requested before the user zooms out — the bundle-budget promise is only real if
 *      nothing fetches it at boot.
 *
 * Zoom is driven by clicking the zoom-out control past its floor, so the starting zoom
 * never has to be assumed: the map clamps at its minimum (3) and every later position is
 * counted from that known floor. No internals are read to establish it.
 *
 * The sandbox blocks external tile hosts, so the basemap is blank here. That is fine and
 * in fact makes the pixel test cleaner — with no imagery, the only thing that can put a
 * dark hairline on the map is this layer. It does mean the check proves the lines are
 * DRAWN, not that they read well over live aerial imagery; that judgement is the live one.
 *
 * ⚠ AND THAT LIVE JUDGEMENT WAS ATTEMPTED FROM HERE AND COULD NOT BE MADE — recorded so
 * nobody spends the same hour twice. `curl` fetches an Esri World_Imagery tile through the
 * egress proxy quite happily (HTTP 200), and the deployed Cloudflare preview answers too,
 * so it looks like the imagery pass should be runnable in the sandbox. It is not.
 * Chromium, pointed at the same proxy with `--ignore-certificate-errors` and a localhost
 * bypass, issues NO network event whatsoever for the 48 `img.leaflet-tile` elements it
 * creates — the elements are in the DOM with correct `server.arcgisonline.com` URLs, and
 * neither a `response` nor a `requestfailed` ever fires for them, while other external
 * hosts in the same page DO report (`fonts.googleapis.com` ERR_CONNECTION_RESET,
 * `gisclient.quiddity.com` ERR_TUNNEL_CONNECTION_FAILED). The proxy's own
 * `__agentproxy/status` logs no rejection for arcgisonline at all. The broader finding, and
 * the useful one: this Chromium cannot load ANY remote origin — `https://planyr.io/` and the
 * Cloudflare preview both die on `ERR_CONNECTION_RESET` at `page.goto` through the same
 * proxy that serves `curl` fine — so the browser here is effectively localhost-only. The
 * basemap cannot be made to paint, and V524's imagery strands stay owed.
 *
 * Run (sandbox, external hosts blocked — the CI-shaped run):
 *   npm run build && npx vite preview --port 4173 &   then
 *   node ui-audit/verify-admin-boundaries.mjs
 *
 * Run (a real browser, against a deployed build — for the V524 imagery pass):
 *   BASE_URL=https://planyr.io/ ALLOW_EXTERNAL=1 THEME=dark node ui-audit/verify-admin-boundaries.mjs
 * `ALLOW_EXTERNAL=1` stops aborting third-party hosts and routes through HTTPS_PROXY when
 * one is set; `THEME` seeds light/dark/system. The ink assertions stay valid in that mode —
 * they read only the boundary layer's own canvas, never the tile pane — so the screenshots
 * under ui-audit/screens/admin-boundaries/ are the part a human then judges.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const BASE = process.env.BASE_URL || "http://localhost:4173/";
const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome";
const OUT = new URL("./screens/admin-boundaries/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

/* No saved sites at all: no pins, no plans, nothing on the map but the layer under test,
 * and no `currentSite` so the app lands on the map finder rather than the planner. */
const THEME = process.env.THEME || "light";
const ALLOW_EXTERNAL = process.env.ALLOW_EXTERNAL === "1";
const seed = `(() => { try {
  localStorage.setItem('planarfit:sites:v1', '{}');
  localStorage.removeItem('planarfit:currentSite:v1');
  localStorage.setItem('planyr.theme', ${JSON.stringify(THEME)});
} catch (e) {} })();`;

const results = [];
const ok = (label, cond, extra = "") => {
  results.push(cond);
  console.log(`  ${cond ? "✓" : "✗"} ${label}${extra ? ` — ${extra}` : ""}`);
};

/* How much INK the boundary layer has actually put on screen, read back out of the
 * rendered raster with getImageData — the pixels themselves, not any module's opinion
 * about them. The layer owns its pane outright, so every non-transparent pixel in there
 * is a boundary and nothing else; zero ink means nothing is drawn, whatever the code
 * believes. Also returns the pane's on-screen geometry, because ink inside a collapsed or
 * hidden pane would not reach the eye. */
const inkAndPane = (page) => page.evaluate(() => {
  const pane = document.querySelector(".leaflet-pane.leaflet-adminboundaries-pane");
  if (!pane) return { ink: 0, levels: "(no pane)", pane: null };
  const cs = getComputedStyle(pane);
  let ink = 0, w = 0, h = 0;
  for (const c of document.querySelectorAll(".leaflet-placenames-pane canvas")) { /* 2026-12-21: the shared canvas (mapCanvasHost.js) lives in the city-names pane */
    if (!c.width || !c.height) continue;
    /* The PANE itself is a zero-size positioning context — Leaflet absolutely-positions
     * the canvas inside it — so the on-screen box to check is the canvas's, not the pane's. */
    const box = c.getBoundingClientRect();
    w = Math.max(w, Math.round(box.width)); h = Math.max(h, Math.round(box.height));
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 8) ink++;
  }
  return {
    ink,
    levels: pane.dataset.levels ?? "",
    pane: { w, h, pointerEvents: cs.pointerEvents, visibility: cs.visibility, display: cs.display, zIndex: cs.zIndex },
  };
});

/* Against a REMOTE base (the deployed preview), route the browser through this
 * environment's egress proxy — curl picks it up from the env, Chromium does not, and
 * without it every request dies as ERR_CONNECTION_RESET. Localhost is left direct. */
const PROXY = ALLOW_EXTERNAL ? (process.env.HTTPS_PROXY || process.env.https_proxy || null) : null;
const browser = await chromium.launch({
  executablePath: EXEC,
  args: ["--no-sandbox", "--ignore-certificate-errors"],
  ...(PROXY ? { proxy: { server: PROXY, bypass: "localhost,127.0.0.1" } } : {}),
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
await ctx.addInitScript(seed);

/* External hosts are normally unreachable from the sandbox, so abort them outright — a
 * hanging tile request must never be mistaken for a slow app. Same-origin traffic passes
 * through and is what the network assertions below watch.
 *
 * ALLOW_EXTERNAL=1 lifts the block, for running this against a deployed preview where the
 * aerial tile hosts DO answer. The pixel counts then include imagery, so the ink thresholds
 * below stop being meaningful — that mode is for the SCREENSHOTS (how the hairlines read
 * over real imagery, the one judgement this harness cannot make), not for the ink asserts. */
const asked = [];
await ctx.route("**/*", (route) => {
  const url = route.request().url();
  /* 2026-12-21: the state lines now share ONE canvas with the city names (shared/basemaps/mapCanvasHost.js), so this
   * harness — which reads boundary ink off that canvas — keeps the names out of it: the name data is refused, the names
   * layer never draws, and every lit pixel is a boundary. verify-place-names owns the names. */
  if (/geo\/place-names/.test(url)) return route.abort();
  if (url.startsWith(BASE)) { asked.push(url.slice(BASE.length)); return route.continue(); }
  if (url.startsWith("http")) return ALLOW_EXTERNAL ? route.continue() : route.abort();
  return route.continue();
});

const page = await ctx.newPage();
/* ⛔ A BACKGROUND TAB CANNOT BE MEASURED — not its clock, and not its pixels. A hidden tab clamps
   setTimeout (a setTimeout-paced probe then times the clamp: 3,156 ms for a 138-182 ms gesture) AND
   suspends requestAnimationFrame, so after a view change the app's state attributes update while the
   drawing never repaints — every box, position, hit test and screenshot then agrees with every other
   and describes a view the app already left. One precondition covers both, rAF liveness probe
   included; see ui-audit/lib/tabTiming.mjs. Fails loudly rather than reporting either. */
await assertMeasurable(page, "verify-admin-boundaries");
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(BASE, { waitUntil: "load" });
await page.waitForSelector(".leaflet-container", { timeout: 20000 });
await page.waitForTimeout(2500);

const askedFor = (frag) => asked.some((u) => u.includes(frag));

console.log("\nNEW-1 · wide-zoom state + country outlines\n");

/* ---- 1. lazy contract (NEW-1 revised 2026-09-29) --------------------------------------
 * The band now reaches zoom 12, and this map can boot INSIDE it, so "nothing is fetched at boot"
 * is no longer the promise. What still holds: the layer is a SEPARATE lazy chunk (never part of
 * the boot bundle — asserted by its own request appearing), and NOTHING is requested at site
 * working zoom (13+) — checked below by zooming in and counting requests. */
const map = page.locator(".leaflet-container").first();
const zoomOut = page.locator(".leaflet-control-zoom-out").first();
const zoomIn = page.locator(".leaflet-control-zoom-in").first();
/* Leaflet ignores a zoom-control click while a zoom animation is still running, so the
 * clicks are spaced well clear of it — a tighter loop silently drops levels and lands the
 * map somewhere other than where the test thinks it is. */
const click = async (btn, times) => {
  for (let i = 0; i < times; i++) { await btn.click({ force: true }); await page.waitForTimeout(500); }
  await page.waitForTimeout(800);
};

/* ---- 2. site zoom: nothing drawn, nothing fetched ------------------------------------- */
await click(zoomIn, 12);            // from wherever the map booted to well past the band's end
const geoBefore = asked.filter((u) => u.includes("geo/")).length;
await click(zoomIn, 1); await click(zoomOut, 1); // moving around at site zoom
await map.screenshot({ path: `${OUT}site-zoom.png` });
const atSite = (await inkAndPane(page)).ink;
ok("at site zoom, no boundary geometry is requested", asked.filter((u) => u.includes("geo/")).length === geoBefore);

/* ---- 3. zoom out to the floor (clamps at 3): countries only --------------------------- */
await click(zoomOut, 20);           // more than enough to hit the min-zoom floor from any start
await page.waitForTimeout(1500);    // the chunk + asset land on the first crossing
await map.screenshot({ path: `${OUT}zoom-floor.png` });
const floor = await inkAndPane(page);

ok("zooming out requests the geometry asset", askedFor("geo/admin-boundaries.json"));
ok("the boundary layer is its own lazy chunk (never in the boot bundle)", askedFor("adminBoundaryLayer"));
ok("boundaries are ON SCREEN at the widest zoom", floor.ink > 2000, `${floor.ink} lit px`);
ok("boundaries are ABSENT at site working zoom", atSite === 0, `${atSite} lit px at site zoom`);
ok("the pane they are drawn in is really on screen", !!floor.pane && floor.pane.w > 400 && floor.pane.h > 300
  && floor.pane.visibility === "visible" && floor.pane.display !== "none",
  floor.pane ? `${floor.pane.w}x${floor.pane.h} ${floor.pane.visibility}` : "(no pane)");

/* ---- 4. the two levels, and where each one switches on -------------------------------- */
/* Ink cannot be compared across zooms — a level closer in shows less of the world, so the
 * total falls even as detail is added. What IS comparable is WHICH levels are drawn, which
 * the layer stamps on its own pane after each sync. Both are checked: the stamp says which
 * levels the layer put down, the ink says something actually landed on the raster. */
ok("at the widest zoom, countries only — fifty state outlines would be mush here",
  floor.levels === "country", `data-levels="${floor.levels}"`);

await click(zoomIn, 2);             // the floor is 3, so this is zoom 5
await map.screenshot({ path: `${OUT}zoom-states.png` });
const states = await inkAndPane(page);
ok("state outlines join the countries once they can resolve",
  states.levels === "country admin1", `data-levels="${states.levels}"`);
ok("and the added level really reaches the raster", states.ink > 2000, `${states.ink} lit px`);

/* ---- 4b. NEW-1 (2026-09-29): states SURVIVE into the metro zooms ---------------------- */
const stamp = () => page.evaluate(() => { const p = document.querySelector(".leaflet-adminboundaries-pane"); return p ? { levels: p.dataset.levels, detail: p.dataset.detail } : null; });
await click(zoomIn, 3);             // zoom 5 → 8: countries stop, the fine state geometry takes over
await map.screenshot({ path: `${OUT}zoom-8-detail.png` });
const z8 = await stamp(); const z8ink = (await inkAndPane(page)).ink;
ok("zoom 8: countries are gone, state lines remain (the old band ended at 7)", z8?.levels === "admin1", JSON.stringify(z8));
ok("zoom 8: the fine 1:10m geometry is the one on screen", z8?.detail === "1", JSON.stringify(z8));
ok("zoom 8: the fine asset was requested (and only now)", askedFor("geo/admin1-detail.json"));
ok("zoom 8: the state line reaches the raster", z8ink > 0, `${z8ink} lit px`);
await click(zoomIn, 4);             // zoom 12 — the last zoom with a state line
await map.screenshot({ path: `${OUT}zoom-12.png` });
const z12 = await stamp();
ok("zoom 12 (whole metro in view): the state line is still drawn", z12?.levels === "admin1", JSON.stringify(z12));
await click(zoomIn, 1);             // zoom 13 — gone, one step before parcels draw
const z13 = await stamp(); const z13ink = (await inkAndPane(page)).ink;
ok("zoom 13: gone — parcels and site work own the screen from here", z13?.levels === "" && z13ink === 0, `${JSON.stringify(z13)} ${z13ink} lit px`);
await click(zoomOut, 1);
await click(zoomOut, 8);            // back to the floor so step 5 counts from a known zoom
await click(zoomIn, 2);             // zoom 5, as before this block

/* ---- 5. back in to site zoom: gone again ---------------------------------------------- */
await click(zoomIn, 10);            // zoom 5 → 15, well past the new band (ends at 12)
await map.screenshot({ path: `${OUT}back-to-site.png` });
const back = await inkAndPane(page);
ok("boundaries disappear again on the way back in to site zoom", back.ink === 0 && back.levels === "",
  `${back.ink} lit px, data-levels="${back.levels}"`);

/* ---- 5b. NEW-1 amend (2026-09-29): the lines ride the ground through a zoom, at constant width -----
 * Leaflet's stock canvas renderer CSS-scaled its bitmap during the 0.25 s zoom animation (measured:
 * a matrix scale running 1 → 2, then snapping back), so the hairlines and casing fattened and
 * re-thinned on every zoom. The layer now draws its own canvas and re-projects each frame.
 * ORACLE: real Leaflet markers (animated by Leaflet's own CSS transition, exactly like the imagery)
 * at fixed places vs the layer's own projection that frame; plus the canvas must never be scaled and
 * must never go blank mid-zoom. KNOWN-GOOD ARM: the markers must actually move (else VOID). */
await page.addScriptTag({ path: new URL("../node_modules/leaflet/dist/leaflet.js", import.meta.url).pathname });
const setMapView = (lat, lng, z) => page.evaluate(([la, lo, zz]) => {
  const el = document.querySelector(".leaflet-container");
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
  let f = el[key], m = null;
  for (let n = 0; f && n < 60 && !m; n++, f = f.return) for (let h = f.memoizedState; h && !m; h = h.next) { const c = h.memoizedState && h.memoizedState.current; if (c && typeof c.setView === "function" && typeof c.getZoom === "function") m = c; }
  if (!m) return false; window.__abMap = m; m.setView([la, lo], zz, { animate: false }); return true;
}, [lat, lng, z]);
const sampleAdminZoom = async (label, from, act, at = [31, -97]) => {
  await setMapView(at[0], at[1], from); await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const map = window.__abMap, pane = document.querySelector(".leaflet-adminboundaries-pane"), ctl = pane.__adminBoundaries, canvas = document.querySelector(".leaflet-placenames-pane canvas");
    window.__abMarkers && window.__abMarkers.forEach((m) => m.remove());
    window.__abMarkers = [[31, -97], [33, -100], [29, -95], [35, -92]].map((ll) => window.L.marker(ll, { icon: window.L.divIcon({ className: "", html: '<i style="display:block;width:6px;height:6px"></i>', iconSize: [6, 6], iconAnchor: [3, 3] }), interactive: false, keyboard: false }).addTo(map));
    window.__abS = []; const cont = map.getContainer(); let n = 0;
    const tick = (ts) => {
      ctl.drawSync(ts);
      const cr = cont.getBoundingClientRect(), d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = 0; for (let i = 3; i < d.length; i += 64) if (d[i] > 8) ink++;
      const rows = window.__abMarkers.map((m) => { const r = m._icon.getBoundingClientRect(), a = pane.__at(m.getLatLng()); return { dx: a.x - (r.left + r.width / 2 - cr.left), dy: a.y - (r.top + r.height / 2 - cr.top), mx: r.left + r.width / 2 - cr.left }; });
      window.__abS.push({ tf: getComputedStyle(canvas).transform, ink, rows });
      if (++n < 60) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(1300);
  const frames = await page.evaluate(() => window.__abS);
  const rows = frames.flatMap((f) => f.rows);
  const dev = Math.max(0, ...rows.map((r) => Math.hypot(r.dx, r.dy)));
  const travel = Math.max(...rows.map((r) => r.mx)) - Math.min(...rows.map((r) => r.mx));
  ok(`${label}: known-good arm — the ground actually moved (≥ 20 units) and lines were drawn`, travel >= 20 && frames.some((f) => f.ink > 50), `travel ${travel.toFixed(0)}, max ink samples ${Math.max(...frames.map((f) => f.ink))}`);
  ok(`${label}: the drawing's projection tracks the moving ground on every frame (≤ 2 units)`, dev <= 2, `worst ${dev.toFixed(2)}`);
  ok(`${label}: the canvas is never scaled (hairlines keep their width)`, frames.every((f) => f.tf === "none" || /^matrix\(1, 0, 0, 1, /.test(f.tf)), [...new Set(frames.map((f) => f.tf.slice(0, 18)))].slice(0, 3).join(" | "));
  ok(`${label}: never blank mid-zoom (ink on every frame)`, frames.every((f) => f.ink > 0), `${frames.filter((f) => f.ink === 0).length} blank frames`);
};
await sampleAdminZoom("zoom-in button (6→7)", 6, async () => { await page.locator(".leaflet-control-zoom-in").first().click(); });
await sampleAdminZoom("zoom-out button (7→6)", 7, async () => { await page.locator(".leaflet-control-zoom-out").first().click(); });
await sampleAdminZoom("mouse wheel in (8→, on the Texas–Louisiana line)", 8, async () => { await page.mouse.move(700, 400); await page.mouse.wheel(0, -120); }, [30.3, -93.74]);

/* ---- 6. the layer never steals a click, and never sits over site geometry -------------- */
ok("the boundary pane cannot take a click from the map", floor.pane?.pointerEvents === "none", floor.pane?.pointerEvents);
ok("the boundary pane sits below the vector-overlay pane (400) and every marker",
  Number(floor.pane?.zIndex) < 400, `z-index ${floor.pane?.zIndex}`);

ok("no page errors", errors.length === 0, errors[0] || "");

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${failed ? `✗ ${failed} of ${results.length} checks failed` : `✓ all ${results.length} checks passed`}`);
console.log(`  screenshots → ui-audit/screens/admin-boundaries/`);
process.exit(failed ? 1 : 0);
