/* 2026-12-14 — "I scroll to the bottom of the Schedule and click the + New task row and nothing happens".
 * Cause: Grid and Gantt kept 100+ blank rows under the last task, so the very bottom of the scroll showed only
 * blank rows and the "+ New task" row was a hundred rows above the screen. Fixed by `emptyPadRows` (layout.js).
 *
 * Runs against the app's own in-memory seed schedule (never a real account), padded with N extra tasks.
 * Real pointer + real keys only. Known-good arm: the add itself is counted before and after.
 * Run:  node ui-audit/verify-schedule-new-task-bottom.mjs [extraTasks]   (try 0, 60, 300) */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { ensureVendored, rewriteCdn, serveVendored } from "./lib/vendorCdn.mjs";

const ROOT = new URL("../public/", import.meta.url).pathname;
const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const EXTRA = +process.argv[2] || 0;
const fails = [];
const ok = (n, c, x = "") => { console.log((c ? "PASS" : "FAIL") + " — " + n + (x ? " :: " + x : "")); if (!c) fails.push(n); };

function rewriteSeed(html) {
  const tag = "window.__PLANAR_DATA__="; const a = html.indexOf(tag); const b = html.indexOf(";</script>", a);
  const doc = JSON.parse(html.slice(a + tag.length, b)); const proj = doc.projects[doc.aPid];
  const base = proj.tasks.slice();
  let id = Math.max(...base.map(t => t.id));
  for (let i = 0; i < EXTRA; i++) { const s = base[i % base.length]; id++; proj.tasks.push({ ...s, id, _sid: undefined, parentId: null, predecessors: [], name: "Extra " + id }); }
  return html.slice(0, a + tag.length) + JSON.stringify(doc) + html.slice(b);
}
await ensureVendored();
const server = createServer(async (req, res) => { try {
  if (await serveVendored(req, res)) return;
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  const fp = normalize(join(ROOT, p)); let body = await readFile(fp);
  if (p.endsWith("sequence/index.html")) body = Buffer.from(rewriteSeed(rewriteCdn(body.toString("utf8"))));
  res.writeHead(200, { "Content-Type": MIME[extname(fp)] || "application/octet-stream" }); res.end(body);
} catch { res.writeHead(404); res.end("nf"); } });
await new Promise(r => server.listen(0, r));
const browser = await chromium.launch({ executablePath: EXEC, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
await assertMeasurable(page, "verify-schedule-new-task-bottom");
const errs = []; page.on("pageerror", e => errs.push(e.message));
await page.goto(`http://localhost:${server.address().port}/sequence/`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-task-row]"); await page.waitForTimeout(800);

const total = () => page.evaluate(() => document.querySelectorAll("[data-task-row]").length);
const scrollEnd = () => page.evaluate(() => { let s = document.querySelector("[data-task-row]"); while (s && !(s.scrollHeight > s.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (s) s.scrollTop = s.scrollHeight; });
const inView = async () => { const r = page.locator("[data-new-task-row]"); if (!(await r.count())) return null; const b = await r.first().boundingBox(); return b && b.y >= 0 && b.y + b.height <= page.viewportSize().height ? b : null; };

await scrollEnd(); await page.waitForTimeout(400);
const box = await inView();
ok(`at the very bottom of the plan (+${EXTRA} tasks) the "+ New task" row is on screen`, !!box, JSON.stringify(box));
const before = await total();
if (box) await page.mouse.click(box.x + 100, box.y + box.height / 2);
await page.waitForTimeout(700);
ok("one click adds exactly one task row", (await total()) === before + 1, `${before} -> ${await total()}`);
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
await page.keyboard.press("Control+z"); await page.waitForTimeout(700);
ok("Ctrl+Z removes it again (grow AND shrink)", (await total()) === before, `-> ${await total()}`);
await scrollEnd(); await page.waitForTimeout(400);
const box2 = await inView();
ok("row still on screen after undo", !!box2);
if (box2) await page.mouse.click(box2.x + 700, box2.y + box2.height / 2);   // empty middle of the row
await page.waitForTimeout(600);
ok("clicking the empty middle of the row also adds", (await total()) === before + 1);
ok("no page errors", errs.length === 0, errs.slice(0, 2).join(" | "));
await browser.close(); server.close();
process.exit(fails.length ? 1 : 0);
