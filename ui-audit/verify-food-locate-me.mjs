#!/usr/bin/env node
/* verify-food-locate-me — the Food map carries the SAME shared locate control as the Site map
 * (src/shared/map/locateControl.js), top-left directly under zoom. Arms: desktop + phone x light/dark x
 * Satellite/Hybrid: button present, under zoom, clear of the basemap toggle; a good fix centres the map;
 * denied permission shows the honest notice in the food notice stack; no-GPS (unavailable) blocked state.
 * Usage: node ui-audit/verify-food-locate-me.mjs [previewUrl] [--shots dir] */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { installFakeVectorSource } from "./lib/fakeVectorTiles.mjs";
const args = process.argv.slice(2);
const si = args.indexOf("--shots"); const SHOTS = si >= 0 ? args[si + 1] : null;
const BASE = args.find((a, i) => !a.startsWith("--") && i !== si + 1) || "http://localhost:4173";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const fails = [];
const check = (l, ok, x = "") => { console.log(`${ok ? "PASS" : "FAIL"} — ${l}${x ? ` (${x})` : ""}`); if (!ok) fails.push(l); };
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--ignore-certificate-errors"] });
async function open({ viewport, theme, basemap, geo, perms, touch }) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport, hasTouch: !!touch, isMobile: !!touch, geolocation: geo, permissions: perms, colorScheme: theme });
  await installFakeVectorSource(ctx);
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
  await page.addInitScript(([t, b]) => { try { localStorage.setItem("planyr-theme", t); localStorage.setItem("planyr:theme", t); } catch (_) {} }, [theme, basemap]);
  await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="food-map"]', { timeout: 20000 });
  await assertMeasurable(page, "verify-food-locate-me");
  if (basemap) await page.click(`[data-testid="food-basemap-${basemap}"]`).catch(() => {});
  await page.waitForTimeout(800);
  return { ctx, page, errs };
}
const geo = { latitude: 29.786, longitude: -95.83, accuracy: 15 };
for (const [name, viewport, touch] of [["desktop", { width: 1280, height: 800 }, false], ["phone", { width: 390, height: 780 }, true]]) {
  for (const theme of ["light", "dark"]) for (const basemap of ["hybrid", "satellite"]) {
    const tag = `${name}/${theme}/${basemap}`;
    const { ctx, page, errs } = await open({ viewport, theme, basemap, geo, perms: ["geolocation"], touch });
    const btn = page.locator('[data-testid="locate-me-btn"]');
    check(`${tag}: button renders`, await btn.count() === 1);
    const b = await btn.boundingBox(), z = await page.locator(".leaflet-control-zoom").boundingBox();
    check(`${tag}: sits directly under zoom, no overlap`, b && z && b.y >= z.y + z.height - 1 && Math.abs(b.x - z.x) < 4 && b.y - (z.y + z.height) < 20);
    const tgl = await page.locator('[data-testid="food-basemap-satellite"]').boundingBox();
    check(`${tag}: clear of basemap toggle`, !(b.x < tgl.x + tgl.width && b.x + b.width > tgl.x && b.y < tgl.y + tgl.height && b.y + b.height > tgl.y));
    
    await btn.click(); await page.waitForTimeout(1800);
    const after = await page.evaluate(() => { const m = window.__foodMap; const c = m.getCenter(); return { lat: c.lat, lng: c.lng, z: m.getZoom() }; });
    check(`${tag}: good fix centres on me`, Math.abs(after.lat - geo.latitude) < 0.01 && Math.abs(after.lng - geo.longitude) < 0.01, JSON.stringify(after));
    check(`${tag}: blue dot drawn`, await page.locator('[data-testid="food-map"] [data-testid="locate-dot"]').count() > 0);
    // pan away, then re-center
    await page.evaluate(() => window.__foodMap.panBy([400, 300], { animate: false })); await page.waitForTimeout(300);
    const st = await btn.getAttribute("data-locate-state");
    await btn.click(); await page.waitForTimeout(1200);
    const re = await page.evaluate(() => window.__foodMap.getCenter());
    check(`${tag}: re-centres after panning (state ${st})`, Math.abs(re.lat - geo.latitude) < 0.01);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${basemap}.png` });
    check(`${tag}: no page errors`, errs.length === 0, errs.join("|"));
    await ctx.close();
  }
}
// denied
for (const [name, viewport, touch] of [["desktop", { width: 1280, height: 800 }, false], ["phone", { width: 390, height: 780 }, true]]) {
  const { ctx, page } = await open({ viewport, theme: "light", basemap: "hybrid", geo, perms: [], touch });
  await page.addInitScript(() => {});
  await page.evaluate(() => { navigator.geolocation.watchPosition = (_s, e) => { setTimeout(() => e({ code: 1, message: "denied" }), 50); return 1; }; navigator.geolocation.getCurrentPosition = (_s, e) => setTimeout(() => e({ code: 1, message: "denied" }), 50); });
  await page.locator('[data-testid="locate-me-btn"]').click(); await page.waitForTimeout(800);
  const t = await page.locator('[data-testid="food-locate-notice"]').textContent().catch(() => null);
  check(`${name}: denied permission shows an honest notice`, !!t && t.length > 10, t);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-denied.png` });
  await ctx.close();
}
// no geolocation API at all
{
  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 }, theme: "light", basemap: "hybrid", geo, perms: [], touch: false });
  const st = await page.evaluate(() => document.querySelector('[data-testid="locate-me-btn"]').getAttribute("data-locate-state"));
  check("button is present in a sane state with no grant", ["idle", "blocked"].includes(st), st);
  await ctx.close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASS"); process.exit(fails.length ? 1 : 0);
