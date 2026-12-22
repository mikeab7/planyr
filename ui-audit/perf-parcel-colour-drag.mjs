#!/usr/bin/env node
/* perf-parcel-colour-drag — what does ONE input event of the parcel Appearance colour wheel cost on a heavy plan?
 * (Michael 2026-12-22: the Setback line colour wheel "moves super slow" on the Goose Creek plan.)
 * Drives the REAL native colour input with N input events (what the OS wheel fires while dragging), measures main-thread
 * work per event (CDP Performance.getMetrics + long tasks), counts localStorage writes (autosave) and undo frames.
 *   xvfb-run -a node ui-audit/perf-parcel-colour-drag.mjs [--fixture goose2] [--events 40] [--scope parcel|default] [--field setback|boundary]
 * Needs a build served at BASE_URL (default http://localhost:4173/). */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFixture, buildFixtureState } from "./lib/fixtureSeeding.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { waitForSelectorReleased } from "./lib/waitRelease.mjs";
import { selfTimeByFunction } from "./lib/cpuProfile.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.BASE_URL || "http://localhost:4173/").replace(/\/?$/, "/");
const EXEC = process.env.PW_CHROME || undefined;
const argOf = (f, d) => { const i = process.argv.indexOf(f); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const FIXTURE = argOf("--fixture", "goose2"), EVENTS = Number(argOf("--events", 40)), SCOPE = argOf("--scope", "parcel"), FIELD = argOf("--field", "setback");
const JSON_OUT = process.argv.includes("--json");
const SITE = "colour-drag-plan";
const browser = await chromium.launch({ ...(EXEC ? { executablePath: EXEC } : {}), headless: false, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const fixture = readFixture(FIXTURE);
  const built = await buildFixtureState(browser, { base: BASE, fixture, siteId: SITE, cacheDir: join(HERE, ".raster-cache"), viewport: { width: 1722, height: 800 } });
  const context = await browser.newContext({ viewport: { width: 1722, height: 800 }, deviceScaleFactor: 1, storageState: built.state });
  await context.addInitScript(() => {
    window.__PLANYR_E2E = true; window.__E2E = true; window.__lt = []; window.__ls = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: "longtask", buffered: true }); } catch (_) {}
    const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { window.__ls++; return set.call(this, k, v); };
  });
  await context.route("**/*", (route) => { const u = route.request().url(); return u.startsWith(BASE) || u.startsWith("data:") || u.startsWith("blob:") ? route.continue() : route.abort(); });
  const page = await context.newPage();
  await assertMeasurable(page, "perf-parcel-colour-drag");
  const cdp = await context.newCDPSession(page); await cdp.send("Performance.enable");
  await page.goto(`${BASE}#/project/${SITE}/site`, { waitUntil: "load" });
  await waitForSelectorReleased(page, '[data-testid="planner-canvas"]', { timeout: 60000 });
  await pacedWait(page, 3000);
  await page.locator('[data-rail-tab="parcel"]').click();
  await page.waitForTimeout(500);
  const row = page.locator('[data-testid^="parcel-row-"]').filter({ hasText: /./ }).first();
  await row.click();
  await page.getByTestId("parcel-style-panel").waitFor();
  if (SCOPE === "default") await page.getByTestId("parcel-style-scope-default").click();
  const input = page.getByTestId(`look-${FIELD}-color`);
  const m = async () => { const r = await cdp.send("Performance.getMetrics"); const g = {}; for (const { name, value } of r.metrics) g[name] = value; return g; };
  const hex = (i) => "#" + [(i * 53) % 256, (i * 97 + 40) % 256, (i * 31 + 90) % 256].map((v) => v.toString(16).padStart(2, "0")).join("");
  const PROFILE = process.argv.includes("--profile");
  if (PROFILE) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start"); }
  const hist0 = await page.evaluate(() => (localStorage.getItem("planarfit:sites:history:v1") || "").length);
  await page.evaluate(() => { window.__lt.length = 0; window.__ls = 0; });
  const m0 = await m(); const t0 = Date.now();
  await input.focus(); // the OS wheel keeps focus on the input while it is open
  const per = [];
  for (let i = 0; i < EVENTS; i++) {
    const a = await m();
    // one real "input" per rAF-ish tick, as the OS wheel does while the mouse moves
    await input.evaluate((el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }, hex(i + 1));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const b = await m();
    per.push((b.TaskDuration - a.TaskDuration) * 1000);
  }
  const wall = Date.now() - t0;
  const lsDuring = await page.evaluate(() => window.__ls);
  await input.blur();
  await page.waitForTimeout(1500);
  const m1 = await m();
  const lt = await page.evaluate(() => window.__lt.slice());
  const lsWrites = await page.evaluate(() => window.__ls);
  const hist1 = await page.evaluate(() => (localStorage.getItem("planarfit:sites:history:v1") || "").length);
  if (PROFILE) { const { profile } = await cdp.send("Profiler.stop"); const top = [...selfTimeByFunction(profile).entries()].sort((a, b) => b[1] - a[1]).slice(0, 25); if (process.argv.includes("--inclusive")) { const byId = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map(); profile.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id))); const inc = new Map(); profile.samples.forEach((sid, i) => { const us = (profile.timeDeltas[i] || 0) / 1000; const seen = new Set(); for (let id = sid; id != null; id = parent.get(id)) { const cf = byId.get(id).callFrame; const k = `${cf.functionName || "(anon)"} @ ${(cf.url || "").split("/").pop()}:${cf.lineNumber + 1}`; if (!seen.has(k)) { seen.add(k); inc.set(k, (inc.get(k) || 0) + us); } } }); console.log("--- inclusive"); console.log([...inc.entries()].sort((a, b) => b[1] - a[1]).filter(([k]) => /SitePlanner|parking|road|Parcel|parcel|clip|Clipper\.Execute @/.test(k)).slice(0, 40).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`).join("\n")); }
  console.log(top.map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`).join("\n")); }
  per.sort((a, b) => a - b);
  const res = { fixture: FIXTURE, scope: SCOPE, field: FIELD, events: EVENTS, perEventMedianMs: +per[Math.floor(per.length / 2)].toFixed(1), perEventP90Ms: +per[Math.floor(per.length * 0.9)].toFixed(1), perEventMaxMs: +per[per.length - 1].toFixed(1),
    totalScriptMs: +((m1.ScriptDuration - m0.ScriptDuration) * 1000).toFixed(0), totalTaskMs: +((m1.TaskDuration - m0.TaskDuration) * 1000).toFixed(0), longTasks: lt.length, longTaskTotalMs: +lt.reduce((a, b) => a + b, 0).toFixed(0), wallMs: wall, localStorageWritesDuringDrag: lsDuring, localStorageWritesTotal: lsWrites, historyBytesGrowth: hist1 - hist0 };
  console.log(JSON_OUT ? JSON.stringify(res) : res);
} finally { await browser.close(); }
