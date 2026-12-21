/* Verify B2671395 ×2 — "the flash when zooming in or out" on a Map site plan (owner, Falcon, 2026-12-21).
 *
 * ROOT CAUSE. The Map installs shared/map/lockstepZoom.js, which takes over every `.leaflet-zoom-animated` element during a zoom and writes
 * its transform each frame. It only understood Leaflet's `translate3d() scale()`; the site plan (rotatedImageLayer.js) places itself with
 * `matrix(a,b,c,d,e,f)`, which parsed as "translate 0, scale 1". So every frame of every zoom the loop wrote `translate3d(0,0,0) scale(1)`
 * onto the plan. The plan's own Web Animation hid that most of the time, but it started a frame or two later than the tiles (30–60 px
 * behind), and whenever it ended before Leaflet's end timer the raw write showed: the picture at its own pixel size, unrotated, at the
 * pane corner (measured up to ~960 px off on a wheel notch). The earlier harness (site-plan-zoom-anim-harness) used a PLAIN Leaflet map,
 * so it never saw the lockstep (WRONG-CASE).
 *
 * This drives the Map's real zoom stack (FREE_ZOOM_OPTIONS + attachFreeWheelZoom + lockstepZoomAnimation) with the real layer, samples the
 * plan's PAINTED (computed) transform each frame against L.markers at two of its corners, for buttons, double-click-style zoom, back-to-back
 * zooms, pan-then-zoom, real wheel notches and trackpad pinch, with and without a busy main thread.
 * Run: npx vite --port 5199 &  then  BASE_URL=http://localhost:5199 node ui-audit/verify-siteplan-overlay-lockstep-zoom.mjs */
import { chromium } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const BASE = process.env.BASE_URL || "http://localhost:5173";
const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const TOLERANCE_PX = 4;

const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "PASS" : "FAIL"} — ${name}${extra ? "  ::  " + extra : ""}`); };

const browser = await chromium.launch({ executablePath: EXEC });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
let pageErrors = 0;
page.on("pageerror", (e) => { pageErrors++; console.log("  [pageerror]", String(e).slice(0, 200)); });
await page.goto(`${BASE}/ui-audit/site-plan-lockstep-zoom-harness.html`, { waitUntil: "load" });
await assertMeasurable(page, "verify-siteplan-overlay-lockstep-zoom");
await page.waitForFunction(() => window.__h && window.__h.ready, null, { timeout: 8000 });
await page.waitForTimeout(600);

const judge = (name, s) => {
  const bad = s.filter((x) => x.err > TOLERANCE_PX);
  const worst = Math.max(0, ...s.map((x) => x.err));
  ok(`${name}: plan stays on its corners every frame`, s.length > 10 && bad.length === 0, `frames=${s.length} off=${bad.length} worst=${worst.toFixed(1)}px`);
};
const run = async (name, src, ms, jank) => judge(name, await page.evaluate(async ([src, ms, jank]) => window.__h.record(new Function("h", src).bind(null, window.__h), ms, jank), [src, ms, jank]));
for (const jank of [0, 80]) {
  const j = jank ? " (busy page)" : "";
  await run(`+ button${j}`, "h.map.zoomIn(1)", 700, jank);
  await run(`− button${j}`, "h.map.zoomOut(1)", 700, jank);
  await run(`double-click zoom about a point${j}`, "h.map.setZoomAround(h.L.point(300,200), h.map.getZoom()+1)", 700, jank);
  await run(`back-to-back in, in, out${j}`, "h.map.zoomIn(1); setTimeout(()=>h.map.zoomIn(1),120); setTimeout(()=>h.map.zoomOut(1),300)", 1200, jank);
  await run(`pan then zoom out${j}`, "h.map.panBy([200,80]); setTimeout(()=>h.map.zoomOut(1),100)", 1200, jank);
}
const wheel = async (name, dy, ctrl, n, gap) => {
  const rec = page.evaluate(() => window.__h.record(() => {}, 1600, 0));
  await page.mouse.move(500, 350);
  for (let i = 0; i < n; i++) { if (ctrl) await page.keyboard.down("Control"); await page.mouse.wheel(0, dy); if (ctrl) await page.keyboard.up("Control"); await page.waitForTimeout(gap); }
  judge(name, await rec);
};
await wheel("wheel notch in", -100, false, 1, 10);
await wheel("wheel notch out", 100, false, 1, 10);
await wheel("three fast notches out", 100, false, 3, 90);
await wheel("three fast notches in", -100, false, 3, 90);
await wheel("trackpad pinch in", -6, true, 20, 16);
await wheel("trackpad pinch out", 6, true, 20, 16);
ok("no page errors", pageErrors === 0, `pageErrors=${pageErrors}`);

await browser.close();
const fail = results.filter((r) => !r).length;
console.log(`\n${fail === 0 ? "ALL PASS" : `${fail} FAILURE(S)`} (${results.length} checks)`);
process.exit(fail === 0 ? 0 : 1);
