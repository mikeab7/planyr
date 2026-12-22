#!/usr/bin/env node
/* perf-pii-session — THE 2026-12-22 22:20Z "SLOW" REPORT, REPLAYED (problem_reports bf1424d8, build 95cefa9).
 *
 * ⛔ THE REPORT. The owner's plan "PII - Walmart" (site smxy44ohgndk, 17 live elements + 1 markup + 2 lots, a boulevard with an
 * 800 ft bend, two drive tees into a car lot with islands, a truck court with a truck turn). His capture: 212 long tasks /
 * 31.2 s of blocking in a ~286 s tab, worst 838 ms, heap 553 MB. The attributed names were minified: `_S` is React-DOM's
 * dispatchDiscreteEvent (a click / key press / pointer-up and the render it flushes), `Y` is the React scheduler's
 * performWorkUntilDeadline (a render started from a pointer-MOVE or an async result), and the one `MessagePort.onmessage:SitePlanner:10`
 * resolves (source map, build 95cefa9) to `lib/runChunked.js:35` (a grading slice).
 *
 * WHAT THIS DRIVES: real pointer input on that plan's own pieces — drag the building, drag the truck turn circle and resize it,
 * drag a boulevard control point, drag each drive tee's end, drag the car lot — each out and back, so the geometry is unchanged
 * for the next arm. Per step: long tasks, long-animation-frame script attribution, frames over 100 ms, heap after GC.
 *
 *   python3 -m http.server 4173 -d <dist>   # or vite preview
 *   xvfb-run -a --server-args="-screen 0 1800x1000x24" node ui-audit/perf-pii-session.mjs [--label x] [--out f.json] [--profile] [--only turn,road]
 */
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { readFixture, buildFixtureState } from "./lib/fixtureSeeding.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { waitForSelectorReleased } from "./lib/waitRelease.mjs";
import { selfTimeByFunction } from "./lib/cpuProfile.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.BASE_URL || "http://localhost:4173/").replace(/\/?$/, "/");
const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const argOf = (f, d) => { const i = process.argv.indexOf(f); return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : d; };
const has = (f) => process.argv.includes(f);
const LABEL = argOf("--label", "run"), OUT = argOf("--out", ""), PROFILE = has("--profile");
const ONLY = argOf("--only", "").split(",").filter(Boolean);
const SHOTS = argOf("--shots", "");
const REPEAT = Number(argOf("--repeat", 1)) || 1;
const DPR = Number(argOf("--dpr", "2.125")), VW = Number(argOf("--vw", 1205)), VH = Number(argOf("--vh", 700));
const SITE = "pii-walmart-plan";
const ID = { bldg: "e1455576caozib", court: "e1455586mglwpc", blvd: "e1455592xatroh", tee1: "e1455591agxbkg", tee2: "e1455593rwktqe", park: "e1455585mglwpc", pond: "e1454718dshobp", road: "e1455360fgrbyj" };

const INSTRUMENT = `(() => {
  window.__E2E = true; window.__PLANYR_E2E = true; window.__lt = []; window.__loaf = []; window.__fr = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), +e.duration.toFixed(1)]); }).observe({ type: "longtask", buffered: true }); } catch (_) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ t: Math.round(e.startTime), d: +e.duration.toFixed(1), s: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || "", inv: s.invoker || "", url: String(s.sourceURL || "").split("/").pop(), pos: s.sourceCharPosition, d: +s.duration.toFixed(1) })) }); }).observe({ type: "long-animation-frame", buffered: true }); } catch (_) {}
  let last = 0; const tick = (t) => { if (last && t - last > 100) window.__fr.push([Math.round(t), Math.round(t - last)]); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  window.__hp = 0; setInterval(() => { const u = performance.memory && performance.memory.usedJSHeapSize; if (u > window.__hp) window.__hp = u; }, 40);
  window.__reset = () => { window.__lt.length = 0; window.__loaf.length = 0; window.__fr.length = 0; window.__hp = 0; };
})();`;

const pointOnEl = (page, id, off = false) => page.evaluate(([elId, o]) => {
  const n = document.querySelector(`[data-feature="el:${elId}"]`);
  if (!n || typeof window.__plannerHitTarget !== "function") return null;
  const r = n.getBoundingClientRect();
  const ok = (x, y) => { const t = window.__plannerHitTarget(x, y); return t && t.kind === "el" && t.id === elId; };
  const gs = o ? [0.2, 0.8, 0.3, 0.7, 0.12, 0.88, 0.4, 0.6] : [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6, 0.25, 0.75, 0.05, 0.95];
  for (const gy of [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6, 0.25, 0.75]) for (const gx of gs) {
    const x = r.left + r.width * gx, y = r.top + r.height * gy;
    if (x > 0 && y > 60 && x < innerWidth - 8 && y < innerHeight - 8 && ok(x, y)) return { x: Math.round(x), y: Math.round(y) };
  }
  return null;
}, [id, off]);
const center = (page, sel, idx = 0) => page.evaluate(([s, i]) => { const h = document.querySelectorAll(s)[i]; if (!h) return null; const b = h.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; }, [sel, idx]);

const browser = await chromium.launch({ executablePath: EXEC, headless: false, args: ["--no-sandbox", "--disable-dev-shm-usage", "--enable-precise-memory-info"] });
const out = { label: LABEL, base: BASE, steps: [], notes: [] };
try {
  const fixture = readFixture("pii");
  const built = await buildFixtureState(browser, { base: BASE, fixture, siteId: SITE, cacheDir: join(HERE, ".raster-cache"), viewport: { width: VW, height: VH } });
  const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, storageState: built.state });
  await context.addInitScript(INSTRUMENT);
  await context.route("**/*", (route) => { const u = route.request().url(); return u.startsWith(BASE) || u.startsWith("data:") || u.startsWith("blob:") ? route.continue() : route.abort(); });
  const page = await context.newPage();
  await assertMeasurable(page, "perf-pii-session");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable"); await cdp.send("HeapProfiler.enable");
  await page.goto(`${BASE}#/project/${SITE}/site`, { waitUntil: "load" });
  await waitForSelectorReleased(page, '[data-testid="planner-canvas"]', { timeout: 60000 });
  await pacedWait(page, 4000);
  const feats = await page.evaluate(() => [...new Set([...document.querySelectorAll("[data-feature]")].map((n) => n.getAttribute("data-feature")))]);
  out.features = feats.length;
  out.hasHost = feats.includes(`el:${ID.bldg}`);
  /* his ppf was 0.462 px/ft: wheel-zoom on the building until its box is ~840 px wide (1817 ft × 0.462), then centre it */
  for (let i = 0; i < 40; i++) {
    const b = await page.evaluate((id) => { const n = document.querySelector(`[data-feature="el:${id}"]`); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }, ID.bldg);
    if (!b) break; if (b.w >= 780) break;
    await page.mouse.move(b.x, b.y); await page.mouse.wheel(0, -240); await page.waitForTimeout(120);
  }
  await pacedWait(page, 1500);
  out.bldgW = await page.evaluate((id) => { const n = document.querySelector(`[data-feature="el:${id}"]`); return n ? Math.round(n.getBoundingClientRect().width) : null; }, ID.bldg);
  if (has("--shot")) await page.screenshot({ path: "/tmp/fx/zoomed.png" });
  if (PROFILE) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 300 }); await cdp.send("Profiler.start"); }

  const heap = async () => { try { await cdp.send("HeapProfiler.collectGarbage"); } catch (_) {} const m = await cdp.send("Performance.getMetrics"); return +(m.metrics.find((x) => x.name === "JSHeapUsedSize").value / 1048576).toFixed(1); };
  const step = async (name, fn) => {
    if (ONLY.length && !ONLY.some((o) => name.startsWith(o))) return;
    await page.evaluate(() => window.__reset());
    const t0 = Date.now();
    let ok = true; try { await fn(); } catch (e) { ok = false; out.notes.push(`${name}: ${e.message}`); }
    await page.waitForTimeout(700);
    const r = await page.evaluate(() => ({ lt: window.__lt.slice(), loaf: window.__loaf.slice(), fr: window.__fr.slice(), hp: Math.round(window.__hp / 1048576) }));
    const fnTotals = {};
    for (const f of r.loaf) for (const s of f.s) { const k = `${s.fn || s.inv}@${s.url}:${s.pos}`; fnTotals[k] = (fnTotals[k] || 0) + s.d; }
    const rec = { name, ok, peakHeapMB: r.hp, wallMs: Date.now() - t0, longTasks: r.lt.length, longTaskMs: +r.lt.reduce((a, x) => a + x[1], 0).toFixed(0), maxTaskMs: Math.max(0, ...r.lt.map((x) => x[1])), frames100: r.fr.length, worstFrame: Math.max(0, ...r.fr.map((x) => x[1])), scripts: Object.entries(fnTotals).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${Math.round(v)}ms ${k}`) };
    out.steps.push(rec);
    process.stderr.write(`· ${name.padEnd(22)} ${ok ? "" : "FAILED "}lt ${String(rec.longTasks).padStart(3)} / ${String(rec.longTaskMs).padStart(5)} ms (max ${rec.maxTaskMs})  frames>100ms ${rec.frames100} (worst ${rec.worstFrame})  peak heap ${rec.peakHeapMB} MB\n`);
  };
  const dragPts = async (a, dx, dy, n = 12) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + dx, a.y + dy, { steps: n }); await page.mouse.up(); };
  const hashOf = () => page.evaluate(() => { const c = document.querySelector('[data-testid="planner-canvas"]'); const s = c ? c.innerHTML : ""; let x = 5381; for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}:${x.toString(16)}`; });
  out.hashes = {};
  const deselect = async () => { await page.keyboard.press("Escape"); await page.mouse.click(Math.round(VW * 0.03), Math.round(VH * 0.6)).catch(() => {}); await page.waitForTimeout(250); };
  const select = async (id, off) => { await deselect(); const p = await pointOnEl(page, id, off); if (!p) throw new Error(`no hit point on ${id}`); await page.mouse.click(p.x, p.y); await page.waitForTimeout(350); return p; };

  for (let rep = 0; rep < REPEAT; rep++) {
    await step(`pan${rep}`, async () => { await dragPts({ x: Math.round(VW * 0.5), y: Math.round(VH * 0.93) }, 120, -30); await dragPts({ x: Math.round(VW * 0.5) + 120, y: Math.round(VH * 0.93) - 30 }, -120, 30); });
    await step(`select-bldg${rep}`, async () => { await select(ID.bldg); });
    await step(`bldg-drag${rep}`, async () => { await deselect(); const p = await pointOnEl(page, ID.bldg); if (!p) throw new Error("no bldg pt"); await dragPts(p, 60, 30); await page.waitForTimeout(500); out.hashes[`bldg-out${rep}`] = await hashOf(); if (SHOTS) await page.screenshot({ path: `${SHOTS}-out.png` }); const q = { x: p.x + 60, y: p.y + 30 }; await dragPts(q, -60, -30); await page.waitForTimeout(500); out.hashes[`bldg-back${rep}`] = await hashOf(); if (SHOTS) await page.screenshot({ path: `${SHOTS}-back.png` }); });
    await step(`select-court${rep}`, async () => { await select(ID.court); });
    await step(`turn-move${rep}`, async () => { const h = await center(page, '[data-handle="turn-move"]'); if (!h) throw new Error("no turn-move handle"); await dragPts(h, 0, 40); await dragPts({ x: h.x, y: h.y + 40 }, 0, -40); });
    await step(`turn-size${rep}`, async () => { const h = await center(page, '[data-handle="turn-size"]'); if (!h) throw new Error("no turn-size handle"); await dragPts(h, 20, 0); await dragPts({ x: h.x + 20, y: h.y }, -20, 0); });
    if (!ONLY.length || ONLY.some((o) => ["blvd", "tee", "park", "pond", "undo"].some((n) => n.startsWith(o) || o.startsWith(n)))) {
      /* the boulevard, drive tees, car lot and pond sit up to 1,600 ft left of the building: zoom out (the wheel, like a person) until they are on screen */
      await deselect();
      for (let i = 0; i < 6; i++) { await page.mouse.move(Math.round(VW * 0.45), Math.round(VH * 0.5)); await page.mouse.wheel(0, 240); await page.waitForTimeout(150); }
      await pacedWait(page, 1200);
    }
    await step(`blvd-vertex${rep}`, async () => { await select(ID.blvd, true); const h = await center(page, '[data-testid="road-vtx-2"]') || await center(page, '[data-testid^="road-vtx-"]', 1); if (!h) throw new Error("no road vertex"); await dragPts(h, 25, 20); await dragPts({ x: h.x + 25, y: h.y + 20 }, -25, -20); });
    await step(`tee1-end${rep}`, async () => { await select(ID.tee1, true); const h = await center(page, '[data-road-endpoint="1"]'); if (!h) throw new Error("no tee1 endpoint"); await dragPts(h, 15, -10); await dragPts({ x: h.x + 15, y: h.y - 10 }, -15, 10); });
    await step(`tee2-end${rep}`, async () => { await select(ID.tee2, true); const h = await center(page, '[data-road-endpoint="1"]'); if (!h) throw new Error("no tee2 endpoint"); await dragPts(h, 15, -10); await dragPts({ x: h.x + 15, y: h.y - 10 }, -15, 10); });
    await step(`park-drag${rep}`, async () => { await deselect(); const p = await pointOnEl(page, ID.park); if (!p) throw new Error("no parking pt"); await dragPts(p, 40, 20); await dragPts({ x: p.x + 40, y: p.y + 20 }, -40, -20); });
    await step(`park-panel${rep}`, async () => {
      await select(ID.park, true);
      const v = page.getByTestId("park-islands-value"); if (!(await v.count())) throw new Error("no islands box (panel closed?)");
      await v.fill("5"); await v.press("Enter"); await page.waitForTimeout(400); await v.fill("12"); await v.press("Enter");
    });
    await step(`pond-vertex${rep}`, async () => { await select(ID.pond); const h = await center(page, '[data-handle="vertex"], [data-handle="corner"]'); if (!h) throw new Error("no pond vertex"); await dragPts(h, 20, 10); await dragPts({ x: h.x + 20, y: h.y + 10 }, -20, -10); });
    await step(`undo${rep}`, async () => { await deselect(); for (let i = 0; i < 4; i++) { await page.keyboard.press("Control+z"); await page.waitForTimeout(150); } });
  }
  out.bo = await page.evaluate(() => Object.entries(window.__bo || {}).map(([k, v]) => [k, v.n, Math.round(v.ms), Math.round(v.pts / Math.max(1, v.n))]).sort((a, b) => b[2] - a[2]).slice(0, 14));
  out.heapMB = await heap();
  const cn = await page.evaluate(() => ({ dom: document.getElementsByTagName("*").length }));
  out.dom = cn.dom;
  if (PROFILE) { const { profile } = await cdp.send("Profiler.stop"); out.profileTop = [...selfTimeByFunction(profile).entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, +v.toFixed(1)]); if (OUT) writeFileSync(OUT.replace(/\.json$/, "") + ".cpuprofile", JSON.stringify(profile)); }
  await context.close();
} finally { await browser.close(); }
if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 1));
const tot = out.steps.reduce((a, s) => ({ lt: a.lt + s.longTaskMs, n: a.n + s.longTasks }), { lt: 0, n: 0 });
console.log(`HASHES ${JSON.stringify(out.hashes)}`);
console.log(`${LABEL}: ${out.steps.length} steps · ${tot.n} long tasks · ${tot.lt} ms blocking · heap ${out.heapMB} MB · dom ${out.dom}`);
for (const s of out.steps) if (s.longTasks || !s.ok) console.log(`  ${s.name}: ${s.longTasks} tasks ${s.longTaskMs} ms max ${s.maxTaskMs}  ${s.scripts.slice(0, 2).join(" | ")}`);
if (out.bo && out.bo.length) console.log("CLIPPER BY CALLER (calls, ms, avg pts)\n" + out.bo.map((r) => `  ${String(r[2]).padStart(6)} ms ${String(r[1]).padStart(6)}x ${String(r[3]).padStart(5)}pts  ${r[0]}`).join("\n"));
if (out.notes.length) console.log("NOTES\n" + out.notes.join("\n"));
if (out.profileTop) console.log("\nTOP SELF (ms)\n" + out.profileTop.slice(0, 25).map(([k, v]) => `${String(v).padStart(8)}  ${k}`).join("\n"));
