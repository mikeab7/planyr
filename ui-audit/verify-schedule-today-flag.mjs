/* SCHEDULE — THE RED "TODAY" TAG SITS IN OPEN SPACE ON ITS LINE.
 *
 * Owner report (2026-12-22, Grand Port, Split view, 33%): the tag was pinned to the top of the chart, over row 1's bar
 * and name. It must find a clear spot itself. On the owner's real 200-row program (checked-in fixture, a throwaway
 * import) this asserts, at several dates, zooms, views, window sizes and both themes, at many scroll positions:
 *   the tag is wholly inside the visible chart; touches the line; and covers no bar, name, date label or dependency
 *   line whenever ANY clear spot was available (rows are scanned independently here). Then: it holds still through a small
 *   scroll and an unrelated edit, moves off when a bar is dropped on it, survives collapse, and still shows on an empty chart.
 *
 * Run: node ui-audit/verify-schedule-today-flag.mjs [baseUrl]
 *   PAGE_JS=<file> serve that bundle instead (known-bad arm: origin/main's page.js must FAIL) · BROWSER=webkit · SHOT=<dir>
 */
import * as pw from "playwright";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { assertMeasurable, pacedWait } from "./lib/tabTiming.mjs";
import { ensureVendored, rewriteCdn, serveVendored } from "./lib/vendorCdn.mjs";
import { expandFixture } from "../e2e/fixtures/schedules/expand.mjs";

const ROOT = new URL("../public/", import.meta.url).pathname;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" };
let passed = 0; const failures = [];
const ok = (name, cond, extra = "") => { if (cond) passed++; else { failures.push(name); console.log(`FAIL ❌ — ${name}  ::  ${extra}`); } };

async function localServer() {
  const html = await readFile(join(ROOT, "sequence/index.html"), "utf8");
  await ensureVendored();
  const server = createServer(async (req, res) => {
    try {
      if (await serveVendored(req, res)) return;
      let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
      if (p.endsWith("sequence/index.html")) { res.writeHead(200, { "Content-Type": "text/html" }); res.end(Buffer.from(rewriteCdn(html))); return; }
      const fp = process.env.PAGE_JS && p.endsWith("sequence/page.js") ? process.env.PAGE_JS : normalize(join(ROOT, p));
      const body = await readFile(fp);
      res.writeHead(200, { "Content-Type": MIME[extname(fp)] || "application/octet-stream" }); res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise(r => server.listen(0, r));
  return { server, url: `http://localhost:${server.address().port}/sequence/` };
}

const PROJ = expandFixture(JSON.parse(readFileSync(new URL("../e2e/fixtures/schedules/grand-port.fixture.json", import.meta.url), "utf8")));
const fixture = ({ labels = false, deps = false, tasks = PROJ.tasks } = {}) => ({
  aPid: 1, nPid: 2, nTid: 1000, view: "split", section: "projects",
  ...(labels ? { settings: { barLabels: { left: "start", right: "end", year: false } } } : {}),
  projects: { 1: { ...PROJ, id: 1, name: "ZZ Today Flag Fixture", tasks: tasks.map((t, i) => deps && i % 2 && i > 1 ? { ...t, predecessors: [{ id: tasks[i - 1].id, type: "FS" }] } : t) } } });

/* What is really painted, in window pixels, and whether a clear spot existed: every row centre, both sides of the line. */
const read = page => page.evaluate(() => {
  const line = [...document.querySelectorAll("[data-gantt-scroll] div")].find(d => d.style.willChange === "transform" && d.style.width === "2px");
  const pane = document.querySelector("[data-gantt-scroll]"); if (!line || !pane) return null;
  const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const flag = R(line.firstElementChild), ln = R(line), p = R(pane), head = R(pane.firstElementChild);
  const view = { l: p.l, t: head.b, r: p.l + (p.r - p.l) * pane.clientWidth / pane.offsetWidth, b: p.t + (p.b - p.t) * pane.clientHeight / pane.offsetHeight };
  const boxes = [...document.querySelectorAll("[data-gantt-row] *")].map(e => ({ ...R(e), what: e.textContent || "bar" }));
  for (const d of pane.querySelectorAll('path[stroke-dasharray="4 3"]')) {
    const m = d.getScreenCTM(), n = d.getTotalLength(), b = R(d);
    if (b.l > flag.r + 80 || b.r < flag.l - 80) continue;
    for (let i = 0; i <= n; i += 3) { const q = d.getPointAtLength(i).matrixTransform(m); boxes.push({ l: q.x - .6, r: q.x + .6, t: q.y - .6, b: q.y + .6, what: "arrow" }); }
  }
  const hit = f => boxes.filter(b => b.l < f.r - .3 && b.r > f.l + .3 && b.t < f.b - .3 && b.b > f.t + .3);
  const rows = [...document.querySelectorAll("[data-gantt-row]")].map(R), w = flag.r - flag.l, h = flag.b - flag.t;
  const free = rows.filter(r => { const t = (r.t + r.b - h) / 2; return [[ln.l, ln.l + w], [ln.r - w, ln.r]].some(([l, rr]) => {
    const f = { l: l - 3, r: rr + 3, t, b: t + h }; return t >= view.t && t + h <= view.b && l >= view.l && rr <= view.r && !hit(f).length; }); }).length;
  return { flag, ln, view, free, rows: rows.filter(r => r.b > view.t && r.t < view.b).length, lineSeen: ln.r > view.l && ln.l < view.r, hits: hit(flag).map(b => b.what), top: pane.scrollTop, y: flag.t + pane.scrollTop };
});
const judge = (tag, s) => {
  if (!s) return ok(`${tag}: chart present`, false);
  const { flag: f, view: v, ln } = s, e = 0.6;
  ok(`${tag}: tag is inside the visible chart`, f.t >= v.t - e && f.b <= v.b + e && (!s.lineSeen || (f.l >= v.l - e && f.r <= v.r + e)), JSON.stringify({ f, v }));
  ok(`${tag}: tag touches its line`, f.l <= ln.r && f.r >= ln.l);
  if (s.free) ok(`${tag}: tag covers nothing (${s.free} clear rows)`, !s.hits.length, s.hits.slice(0, 4).join(" | ")); else crowded++;
};
let crowded = 0, probes = 0;

const T = await localServer().then(x => process.argv[2] ? (x.server.close(), { url: process.argv[2] }) : x);
const kind = process.env.BROWSER || "chromium";
const browser = await pw[kind].launch(kind === "chromium" ? { executablePath: process.env.PW_CHROME || undefined } : {});
console.log(`${kind} · ${T.url}${process.env.PAGE_JS ? " · PAGE_JS " + process.env.PAGE_JS : ""}`);

const load = async (page, data) => {
  await page.locator('[data-testid="open-history-desktop"]').click();
  await page.locator('input[type="file"][accept=".json"]').setInputFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await page.locator('[data-testid="schedule-confirm"] button:last-child').click({ timeout: 5000 }).catch(() => {});
  await pacedWait(page, 700);
  await page.locator('[data-testid="history-panel"] button:has-text("Close")').click();
};
const wheelTo = async (page, top) => { await page.evaluate(t => { document.querySelector("[data-gantt-scroll]").scrollTop = t; }, top); await pacedWait(page, 330); };

async function run(cfg) {
  const tag = `${cfg.date} ${cfg.w}x${cfg.h} ${cfg.view}${cfg.zoom ? " zoom" + cfg.zoom : ""}${cfg.grow ? " rows" + cfg.grow : ""}${cfg.labels ? " dates" : ""}${cfg.deps ? " arrows" : ""}${cfg.dark ? " dark" : ""}`;
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 }, colorScheme: cfg.dark ? "dark" : "light", deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(String(e)));
  page.on("dialog", d => d.accept());
  await page.clock.setFixedTime(new Date(cfg.date + "T12:00:00"));
  await page.goto(T.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-task-row]", { timeout: 40000 });
  await assertMeasurable(page, "verify-schedule-today-flag");
  await load(page, fixture(cfg));
  if (cfg.dark) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.getByRole("button", { name: cfg.view, exact: true }).first().click();
  await page.waitForSelector("[data-gantt-row]", { timeout: 15000 });
  await page.setViewportSize({ width: cfg.w, height: cfg.h });
  for (let i = 0; i < Math.abs(cfg.zoom || 0); i++) await page.locator("button", { hasText: cfg.zoom > 0 ? /^\+$/ : /^[−–-]$/ }).first().click({ timeout: 3000 });
  if (cfg.grow) {                                     // Ctrl+wheel over the grid scales both panes' rows (CSS zoom)
    await page.mouse.move(300, 400); await page.keyboard.down("Control");
    for (let i = 0; i < Math.abs(cfg.grow); i++) { await page.mouse.wheel(0, cfg.grow > 0 ? -120 : 120); await pacedWait(page, 60); }
    await page.keyboard.up("Control");
    const z = await page.evaluate(() => getComputedStyle(document.querySelector("[data-gantt-scroll]")).zoom);
    ok(`${tag}: rows really scaled`, Number(z) !== 1, z);
  }
  await pacedWait(page, 500);
  const max = await page.evaluate(() => { const e = document.querySelector("[data-gantt-scroll]"); return e.scrollHeight - e.clientHeight; });
  // Bring the line into the pane (zooming recentres on another date), then to each edge of it.
  const put = f => page.evaluate(f => { const e = document.querySelector("[data-gantt-scroll]"), l = [...e.querySelectorAll("div")].find(d => d.style.willChange === "transform" && d.style.width === "2px");
    e.scrollLeft += l.getBoundingClientRect().left - e.getBoundingClientRect().left - e.clientWidth * f; }, f);
  for (const f of [0.35, 0.02, 0.97]) {
    await put(f);
    for (const k of f === 0.35 ? [0, .07, .16, .29, .43, .61, .8, 1] : [0, .3]) {
      await wheelTo(page, max * k); probes++;
      judge(`${tag} · line at ${f} · scrolled ${k}`, await read(page));
    }
    if (f === 0.35 && process.env.SHOT) { await wheelTo(page, 0); await page.screenshot({ path: join(process.env.SHOT, tag.replace(/\W+/g, "-") + ".png") }); }
  }
  ok(`${tag}: no page errors`, !errs.length, errs[0]);
  await ctx.close();
}

async function behaviour() {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date("2026-08-14T12:00:00"));
  await page.goto(T.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-task-row]", { timeout: 40000 });
  const mk = (id, start, end) => ({ id, name: "Task " + id, start, end, duration: 5, predecessors: [], health: "gray", percentComplete: 0, parentId: id > 1 && id < 6 ? 1 : null, responsibleParty: "", notes: [], isExpanded: true });
  const base = Array.from({ length: 30 }, (_, i) => i < 6 ? mk(i + 1, "2026-08-10", "2026-08-21") : mk(i + 1, "2027-06-07", "2027-06-11"));
  await load(page, fixture({ tasks: base }));
  await page.getByRole("button", { name: "Split", exact: true }).first().click();
  await pacedWait(page, 600);
  const a = await read(page); judge("behaviour start", a);
  await wheelTo(page, 40); const b = await read(page);
  ok("holds its row through a small scroll", Math.abs(a.y - b.y) < 1, `${a.y} → ${b.y}`);
  await wheelTo(page, 0);
  const moves = await page.evaluate(async () => {                 // no work while a scroll is running, one look when it stops
    const e = document.querySelector("[data-gantt-scroll]"); let n = 0; const o = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { if (e.contains(this)) n++; return o.call(this); };
    for (let i = 0; i < 20; i++) { e.scrollTop = i * 3; await new Promise(requestAnimationFrame); }
    const during = n; await new Promise(r => setTimeout(r, 300)); Element.prototype.getBoundingClientRect = o; return { during, after: n - during };
  });
  ok("measures nothing while scrolling", moves.during === 0, JSON.stringify(moves));
  await wheelTo(page, 0);
  const c0 = await read(page), rowAt = c0 && await page.evaluate(y => +([...document.querySelectorAll("[data-gantt-row]")].find(r => { const q = r.getBoundingClientRect(); return q.top <= y && q.bottom > y; })?.dataset.ganttRow || 0), (c0.flag.t + c0.flag.b) / 2);
  ok("tag is on a real row", rowAt > 0, String(rowAt));
  await load(page, fixture({ tasks: base.map(t => t.id === rowAt ? mk(t.id, "2026-08-10", "2026-08-21") : t) })); await pacedWait(page, 600);
  const c = await read(page); judge("a bar lands on the tag's row", c);
  ok("tag left that row", Math.abs(c.y - c0.y) > 5);
  await load(page, fixture({ tasks: base.map(t => t.id === 1 ? { ...t, isExpanded: false } : t) })); await pacedWait(page, 600);
  judge("group collapsed", await read(page));
  await load(page, fixture({ tasks: base.slice(0, 1) })); await pacedWait(page, 600);
  judge("one task", await read(page));
  await load(page, fixture({ tasks: Array.from({ length: 80 }, (_, i) => ({ ...mk(i + 1, "2025-01-06", "2028-08-21"), parentId: null, name: "A long wall to wall name ".repeat(12) })) })); await pacedWait(page, 600);
  const full = await read(page); judge("every row full", full);
  await ctx.close();
}

const M = [
  { date: "2026-07-31", w: 1500, h: 950, view: "Split" },
  { date: "2026-12-22", w: 1500, h: 950, view: "Split", labels: true },
  { date: "2026-12-22", w: 1500, h: 950, view: "Split", labels: true, deps: true, zoom: -2 },
  { date: "2026-10-05", w: 1200, h: 600, view: "Split", labels: true, zoom: 2, dark: true },
  { date: "2026-09-15", w: 1400, h: 820, view: "Gantt", deps: true, dark: true },
  { date: "2027-03-10", w: 1120, h: 465, view: "Gantt", labels: true, deps: true },
  { date: "2026-12-22", w: 1500, h: 950, view: "Split", labels: true, grow: 4 },
  { date: "2026-08-20", w: 1500, h: 950, view: "Split", deps: true, grow: -4 },
  { date: "2026-12-22", w: 390, h: 700, view: "Gantt", labels: true },
  { date: "2026-12-22", w: 390, h: 700, view: "Split", labels: true, dark: true },
];
for (let i = 0; i < M.length; i += 4) await Promise.all(M.slice(i, i + 4).map(run));
await behaviour();
await browser.close(); T.server?.close();
console.log(`\n${passed} passed, ${failures.length} failed · ${probes} scroll positions, ${crowded} with no clear row`);
process.exit(failures.length ? 1 : 0);
