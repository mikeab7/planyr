#!/usr/bin/env node
/* verify-food-pinch-glide — what a two-finger pinch does on /food (2027-01-01; lib/pinchGlide.js). Real touch input (CDP) at an iPhone size
 * in CHROMIUM with stand-in tiles and mocked data: it proves the behaviour, not how an iPhone's own touch hardware feels.
 * Event times are stated explicitly, so a slow software-WebGL box still sends a pinch of a KNOWN speed.
 *
 * Arms: fast / slow × in / out × near / far · fingers lifted one after the other · a pause before the lift · closed then re-opened · both zoom
 * limits · caught mid-glide (and the catch opens no pin) · a tap after the glide opens its pin · card open · one report per glide · one-finger
 * fling, wheel and + / − unchanged (numbers printed: compare with `--measure` on the previous build) · reduced motion · no page errors.
 *
 * Usage: node ui-audit/verify-food-pinch-glide.mjs [baseUrl]   (fixture build: see lib/foodFixture.mjs; CHROME_BIN for another Chromium)
 *        FOOD_FIXTURE_HOST=<live Supabase host> node … https://planyr.io   the DEPLOYED bundle, every data call mocked
 *        --measure: print the numbers without judging them. */
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { chromium, devices } from "playwright";
import { makeFixture, installFixture } from "./lib/foodFixture.mjs";
import { fakeTilePng, parseTileUrl } from "./lib/fakeTile.mjs";
import { installFakeVectorSource } from "./lib/fakeVectorTiles.mjs";

const BASE = process.argv.find((a, i) => i > 1 && a.startsWith("http")) || "http://localhost:4180";
const MEASURE = process.argv.includes("--measure");
let failed = 0;
const row = (arm, ok, detail) => { if (!ok) failed++; console.log(`${MEASURE ? "    " : ok ? "PASS" : "FAIL"}  ${arm} — ${detail}`); };
const errors = [];
const HOST = '[data-testid="food-map"]';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const f2 = (n) => Number(n).toFixed(2);

async function open(browser, { reducedMotion } = {}) {
  const ctx = await browser.newContext({ ...devices["iPhone 15"], deviceScaleFactor: 1, ...(reducedMotion ? { reducedMotion } : null) });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
  await installFixture(page, makeFixture({ variant: "plain" }));
  await installFakeVectorSource(page, "x");
  await page.route(/server\.arcgisonline\.com/, (route) => { const t = parseTileUrl(route.request().url()); return route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: fakeTilePng(t.z, t.x, t.y) }); });
  await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 45000 });
  await assertMeasurable(page, "verify-food-pinch-glide");
  await sleep(1000);
  const build = await page.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /FoodApp/.test(n)).map((n) => n.split("/").pop()).join(" "));
  console.log(`build chunk: ${build}`);
  await page.evaluate(() => { window.__ends = 0; window.__foodMap.gl.on("moveend", () => { window.__ends++; }); });
  const cdp = await ctx.newCDPSession(page);
  const box = await page.locator(HOST).boundingBox();
  return { ctx, page, cdp, box };
}

const view = (s, z, at = [29.738, -95.53]) => s.page.evaluate(([ll, zz]) => { window.__foodMap.setView(ll, zz); window.__ends = 0; }, [at, z]).then(() => sleep(350));
const zoom = (s) => s.page.evaluate(() => window.__foodMap.getZoom());
const settled = async (s) => { await sleep(150); await s.page.waitForFunction(() => !window.__foodMap.gl.isMoving(), null, { timeout: 8000, polling: 50 }); await sleep(60); };

/* path: [[ms, spread px]…]; second finger leaves `gap` ms after the first. Returns zoom at the lift, and once everything stops. */
async function pinch(s, path, { gap = 0, hold = 0, at = null, wait = true } = {}) {
  const cx = at ? at.x : s.box.x + s.box.width / 2, cy = at ? at.y : s.box.y + s.box.height / 2;
  const pts = (d) => [{ x: cx - d / 2, y: cy, id: 0 }, { x: cx + d / 2, y: cy, id: 1 }];
  const t0 = Date.now() / 1000;
  const send = async (type, touchPoints, ms) => { const due = t0 * 1000 + ms - Date.now(); if (due > 0) await sleep(due); await s.cdp.send("Input.dispatchTouchEvent", { type, touchPoints, timestamp: t0 + ms / 1000 }); };
  const from = await zoom(s);
  await send("touchStart", pts(path[0][1]), 0);
  let end = 0;
  for (let i = 1; i < path.length; i++) {
    const [ta, da] = path[i - 1], [tb, db] = path[i], n = Math.max(1, Math.round((tb - ta) / 16));
    for (let k = 1; k <= n; k++) { end = ta + ((tb - ta) * k) / n; await send("touchMove", pts(da * (db / da) ** (k / n)), end); }
  }
  end += hold || 4;
  const last = path[path.length - 1][1];
  // Read through the app's own move events: the zoom the fingers left behind, before any momentum.
  if (gap) { await send("touchEnd", [pts(last)[1]], end); end += gap; }
  await send("touchEnd", [], end);
  const expected = Math.log2(last / path[0][1]);
  if (!wait) return { from, travel: expected };
  await settled(s);
  const to = await zoom(s);
  return { from, to, moved: to - from, travel: expected, beyond: to - from - expected, ends: await s.page.evaluate(() => window.__ends) };
}
const FAST_OUT = [[0, 300], [180, 110]], FAST_IN = [[0, 110], [180, 300]];
const SLOW_OUT = [[0, 300], [700, 150], [1100, 140]], SLOW_IN = [[0, 140], [400, 150], [900, 290], [1300, 300]];
const say = (r) => `fingers ${f2(r.travel)}, map ${f2(r.moved)} (${f2(r.from)} → ${f2(r.to)})`;
const ground = (s, x, y) => s.page.evaluate(([px, py]) => window.__foodMap.containerPointToLatLng([px, py]), [x - s.box.x, y - s.box.y]);
const where = (s, ll) => s.page.evaluate((a) => window.__foodMap.latLngToContainerPoint([a.lat, a.lng]), ll);

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
try {
  const s = await open(browser);
  let r;
  await view(s, 14); r = await pinch(s, FAST_OUT); const fastOutNear = r;
  row("FAST OUT, city", r.beyond < -1 && r.beyond > -4, say(r));
  row("the glide is one movement (the pinch's end, then the glide's)", r.ends <= 2, `${r.ends} moveend`);
  await view(s, 14); r = await pinch(s, FAST_IN); row("FAST IN, city", r.beyond > 1 && r.beyond < 4, say(r));
  await view(s, 14); r = await pinch(s, SLOW_OUT); row("SLOW OUT, city: 1:1 and stays put", Math.abs(r.beyond) < 0.12, say(r));
  await view(s, 14); r = await pinch(s, SLOW_IN); row("SLOW IN, city: 1:1 and stays put", Math.abs(r.beyond) < 0.12, say(r));
  await view(s, 7); r = await pinch(s, SLOW_OUT); row("SLOW OUT, far: more than the fingers, still stays put", r.beyond < -0.25 && r.beyond > -0.8, say(r));
  await view(s, 5); r = await pinch(s, SLOW_IN); row("SLOW IN, far: 1:1", Math.abs(r.beyond) < 0.12, say(r));
  await view(s, 9); r = await pinch(s, FAST_OUT); row("FAST OUT, far: further than the same pinch in the city", r.moved < fastOutNear.moved - 0.3, say(r));
  await view(s, 4); r = await pinch(s, FAST_IN); row("FAST IN, far", r.beyond > 1 && r.beyond < 4, say(r));
  await view(s, 6); r = await pinch(s, [[0, 300], [500, 130], [1000, 290], [1300, 300]]); row("CLOSED THEN RE-OPENED returns to the start", Math.abs(r.moved) < 0.15, say(r));
  await view(s, 14); r = await pinch(s, FAST_OUT, { gap: 70 }); row("FINGERS LIFTED ONE AFTER THE OTHER still glide", r.beyond < -1, say(r));
  await view(s, 14); r = await pinch(s, FAST_OUT, { gap: 450 }); row("second finger left down: no glide", Math.abs(r.beyond) < 0.15, say(r));
  await view(s, 14); r = await pinch(s, FAST_OUT, { hold: 350 }); row("PAUSE before the lift: no glide", Math.abs(r.beyond) < 0.15, say(r));

  // limits
  // a globe's zoom number at the floor depends on the latitude in the middle (lib/pinchGlide.js globeFloor)
  const floor = () => s.page.evaluate(() => window.__foodMap.getMinZoom() + Math.log2(Math.cos((window.__foodMap.getCenter().lat * Math.PI) / 180)));
  const min = await s.page.evaluate(() => window.__foodMap.getMinZoom());
  await view(s, min + 1.5); r = await pinch(s, FAST_OUT); row("ALL THE WAY OUT stops at the whole globe", Math.abs(r.to - (await floor())) < 0.06, `${say(r)}, floor ${f2(await floor())}`);
  r = await pinch(s, FAST_OUT); row("already all the way out: nothing moves", Math.abs(r.moved) < 0.02 && r.ends >= 1, say(r));
  r = await pinch(s, FAST_IN); row("and back in from there", r.moved > 2, say(r));
  await view(s, 20); r = await pinch(s, FAST_IN); row("ALL THE WAY IN stops at the limit", Math.abs(r.to - 21) < 0.02, say(r));

  // the spot between the fingers stays between them, off-centre, through the glide
  const spot = { x: s.box.x + s.box.width * 0.5, y: s.box.y + s.box.height * 0.3 };
  for (const [name, z, path] of [["out", 15, FAST_OUT], ["in", 13, FAST_IN]]) {
    await view(s, z); const g = await ground(s, spot.x, spot.y); r = await pinch(s, path, { at: spot });
    const p = await where(s, g), off = Math.hypot(p.x + s.box.x - spot.x, p.y + s.box.y - spot.y);
    row(`ANCHOR (${name}) the spot between the fingers stays there`, off < 6, `${f2(off)} px off after ${say(r)}`);
  }

  // smooth: zoom only ever moves one way, and no frame jumps back
  await view(s, 13);
  await s.page.evaluate(() => { window.__z = []; const m = window.__foodMap.gl, f = () => window.__z.push(m.getZoom()); m.on("move", f); window.__stopZ = () => m.off("move", f); });
  r = await pinch(s, FAST_OUT); const zs = await s.page.evaluate(() => { window.__stopZ(); return window.__z; });
  row("SMOOTH never backs up", zs.length > 5 && zs.every((z, i) => !i || z <= zs[i - 1] + 1e-3), `${zs.length} frames`);

  // caught mid-glide, by a tap on a real pin's spot
  await view(s, 14); r = await pinch(s, FAST_OUT, { wait: false }); await sleep(60);
  await s.page.evaluate(() => { const m = window.__foodMap.gl, c = m.getContainer(); window.__catch = null; c.addEventListener("touchstart", () => setTimeout(() => { window.__catch = m.getZoom(); }, 0), { once: true, capture: true }); });
  const pinAt = await where(s, { lat: 29.738, lng: -95.53 });
  await s.page.touchscreen.tap(s.box.x + pinAt.x, s.box.y + pinAt.y);
  const caught = await s.page.evaluate(() => window.__catch); await sleep(700);
  const after = await zoom(s), sel = await s.page.evaluate((h) => document.querySelector(h).dataset.selectedPin, HOST);
  row("CAUGHT mid-glide it stops dead and opens nothing", Math.abs(after - 1 - caught) < 0.02 && after > fastOutNear.to + 0.1 && !sel, `stopped at ${f2(after)} (uncaught ${f2(fastOutNear.to)}), selected "${sel || ""}"`);
  await s.page.touchscreen.tap(s.box.x + (await where(s, { lat: 29.738, lng: -95.53 })).x, s.box.y + (await where(s, { lat: 29.738, lng: -95.53 })).y); await sleep(500);
  row("THE NEXT TAP opens the pin", !!(await s.page.evaluate((h) => document.querySelector(h).dataset.selectedPin, HOST)), "after the catch");
  await sleep(1500);
  r = await pinch(s, FAST_IN, { at: { x: s.box.x + s.box.width / 2, y: s.box.y + 120 } });
  row("CARD OPEN: glides, card and pin stay", r.beyond > 1 && !!(await s.page.evaluate((h) => document.querySelector(h).dataset.selectedPin, HOST)), say(r));
  await s.page.waitForTimeout(200);
  await s.page.reload(); await s.page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.isStyleLoaded(), null, { timeout: 45000 }); await sleep(1000);

  // unchanged things
  for (const z of [14, 6]) {
    await view(s, z);
    const a = await ground(s, s.box.x + 200, s.box.y + 250), t0 = Date.now() / 1000, X = s.box.x + 200;
    const send = async (type, tp, ms) => { const due = t0 * 1000 + ms - Date.now(); if (due > 0) await sleep(due); await s.cdp.send("Input.dispatchTouchEvent", { type, touchPoints: tp, timestamp: t0 + ms / 1000 }); };
    await send("touchStart", [{ x: X, y: s.box.y + 250, id: 0 }], 0);
    for (let k = 1; k <= 14; k++) await send("touchMove", [{ x: X, y: s.box.y + 250 + k * 20, id: 0 }], k * 16);
    await send("touchEnd", [], 226); await settled(s);
    const p = await where(s, a), z2 = await zoom(s);
    row(`ONE-FINGER FLING at zoom ${z}: pans as it always did`, p.y - 250 > (z < 10 ? 279 : 284) && p.y - 250 < 600 && (z < 10 || Math.abs(z2 - z) < 0.01), `dragged 280, went ${f2(p.y - 250)}, zoom ${f2(z2)}`);
  }
  await view(s, 12); const b0 = await zoom(s);
  await s.page.locator(".maplibregl-ctrl-zoom-in").tap(); await settled(s); const b1 = await zoom(s);
  await s.page.locator(".maplibregl-ctrl-zoom-out").tap(); await settled(s); const b2 = await zoom(s);
  row("+ / − buttons move one level", Math.abs(b1 - b0 - 1) < 0.01 && Math.abs(b2 - b0) < 0.01, `${f2(b0)} → ${f2(b1)} → ${f2(b2)}`);
  await view(s, 6); await s.page.evaluate((h) => { const c = document.querySelector(`${h} canvas`), q = c.getBoundingClientRect(); for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true, clientX: q.x + q.width / 2, clientY: q.y + q.height / 2 })); }, HOST);
  await sleep(400); await settled(s); const w = await zoom(s); row("WHEEL still zooms on its own rules", w < 6, `6.00 → ${f2(w)}`);
  await s.ctx.close();

  const q = await open(browser, { reducedMotion: "reduce" });
  await view(q, 14); r = await pinch(q, FAST_OUT); row("REDUCED MOTION: no glide, no jump", Math.abs(r.beyond) < 0.15, say(r));
  await q.ctx.close();
  row("no page errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
} finally { await browser.close(); }
console.log(MEASURE ? "measured" : failed ? `${failed} FAILED` : "ALL PASS");
process.exit(!MEASURE && failed ? 1 : 0);
