/* SCHEDULE — EVERY RIGHT-CLICK MENU, AND EVERYTHING THAT OPENS FROM ONE, IS FULLY ON SCREEN.
 *
 * Owner report (2026-12-22, a real schedule in Split view): right-click a Start cell low in the grid → the row menu's
 * format bar sat on the bottom edge of the window, and its text-color and highlight palettes opened below the screen.
 * The menu was placed from a guessed height and the palettes from nothing at all.
 *
 * For each window size × view × theme it right-clicks cells at the top, middle and bottom, left and right, and asserts:
 * row menu and format bar inside the window and not overlapping; text size, text color, highlight and the meeting-calendar
 * submenu inside the window AND reachable (the pixel at each choice's centre belongs to it); a real wheel inside the size
 * list does not close the menu; picking a highlight colors the cell. Then the column-header menu + Insert column submenu,
 * and the traffic-light / status pickers on the last visible row. Cells at the grid's cut-off edge are included: revealing one
 * scrolls the grid, which must not close the menu that the same right-click opened.
 *
 * Run: node ui-audit/verify-schedule-menus-on-screen.mjs [baseUrl]
 *   PAGE_JS=<file>  serve that page bundle instead (the known-bad arm: origin/main's page.js must FAIL)
 *   BROWSER=webkit  same matrix in WebKit · SHOT=<dir> saves pictures
 */
import * as pw from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { assertMeasurable, pacedWait } from "./lib/tabTiming.mjs";
import { ensureVendored, rewriteCdn, serveVendored } from "./lib/vendorCdn.mjs";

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

const task = o => ({ start: "2026-01-05", end: "2026-01-09", duration: 5, predecessors: [], health: "yellow", percentComplete: 0, parentId: null,
  responsibleParty: "", notes: [], isExpanded: true, durUnit: "d", durValue: 5, ...o });
const body = (i, n) => ({ id: "mb_fix" + i, name: n, freq: "monthly", weekday: 2, ordinals: [1], months: "all", exceptions: [] });
const FIXTURE = { aPid: 1, nPid: 2, nTid: 1000, view: "grid", section: "projects", projects: { 1: { id: 1, name: "ZZ Menu Fit Fixture",
  meetingBodies: Array.from({ length: 14 }, (_, i) => body(i, "Commission " + (i + 1))),
  tasks: Array.from({ length: 60 }, (_, i) => task({ id: i + 1, name: "Task number " + (i + 1), parentId: i % 6 ? i - (i % 6) + 1 : null })) } } };

/* In-page: the box of the popup that holds `probe`, and whether each of `picks` is really hittable. */
const boxOf = (page, sel, text) => page.evaluate(([sel, text]) => {
  let el = [...document.querySelectorAll(sel)].filter(e => !text || e.textContent.trim() === text).pop();
  if (!el) return null;
  const seed = el;
  while (el && el !== document.body && !["fixed", "absolute"].includes(getComputedStyle(el).position)) el = el.parentElement;
  if (!el || el === document.body) return null;
  const r = el.getBoundingClientRect();
  const rows = seed.tagName === "BUTTON" ? [...el.querySelectorAll("button")] : [seed];
  const hit = rows.filter(b => { const q = b.getBoundingClientRect(), t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!t && el.contains(t); }).length;
  return { l: r.left, t: r.top, r: r.right, b: r.bottom, hit, of: rows.length, scrolls: el.scrollHeight > el.clientHeight + 1, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(el).visibility };
}, [sel, text]);
const on = b => !!b && b.vis === "visible" && b.l >= 0 && b.t >= 0 && b.r <= b.vw && b.b <= b.vh;
const s = b => b ? `[${[b.l, b.t, b.r, b.b].map(Math.round)}] in ${b.vw}x${b.vh} hit ${b.hit}/${b.of}` : "missing";
const apart = (a, b) => a && b && (a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t);

const T = await localServer().then(x => process.argv[2] ? (x.server.close(), { url: process.argv[2] }) : x);
const kind = process.env.BROWSER || "chromium";
const browser = await pw[kind].launch(kind === "chromium" ? { executablePath: process.env.PW_CHROME || undefined } : {});
console.log(`${kind} · ${T.url}${process.env.PAGE_JS ? " · PAGE_JS " + process.env.PAGE_JS : ""}`);

const MATRIX = [
  { w: 1400, h: 820, view: "Split" }, { w: 1120, h: 600, view: "Split", dark: true }, { w: 1120, h: 465, view: "Grid" },
  { w: 900, h: 380, view: "Split", dark: true }, { w: 747, h: 480, view: "Grid" }, { w: 390, h: 700, view: null, dark: true }, { w: 700, h: 340, view: null },
];
async function run(cfg) {
  const tag = `${cfg.w}x${cfg.h} ${cfg.view || "phone"}${cfg.dark ? " dark" : ""}`;
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 }, colorScheme: cfg.dark ? "dark" : "light", deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(String(e)));
  page.on("dialog", d => d.accept());
  await page.goto(T.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-task-row]", { timeout: 40000 });
  await assertMeasurable(page, "verify-schedule-menus-on-screen");
  await page.locator('[data-testid="open-history-desktop"]').click();
  await page.locator('input[type="file"][accept=".json"]').setInputFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(FIXTURE)) });
  await page.locator('[data-testid="schedule-confirm"] button:last-child').click({ timeout: 5000 }).catch(() => {});
  await pacedWait(page, 700);
  await page.locator('[data-testid="history-panel"] button:has-text("Close")').click();
  await page.waitForFunction(() => /Task number 1/.test(document.body.innerText), null, { timeout: 15000 });
  if (cfg.dark) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  if (cfg.view) { const b = page.getByRole("button", { name: cfg.view, exact: true }).first(); if (await b.count()) await b.click(); }
  await page.setViewportSize({ width: cfg.w, height: cfg.h });
  await pacedWait(page, 500);

  // Cells a person can really see, as page points.
  const cells = () => page.evaluate(() => [...document.querySelectorAll("[data-grid-scroll] [data-task-row] [data-col-key]")].map(e => {
    const r = e.getBoundingClientRect(), x = r.left + Math.min(r.width - 4, 14), y = r.top + r.height / 2, t = document.elementFromPoint(x, y);
    return { x, y, col: e.getAttribute("data-col-key"), row: Number(e.closest("[data-task-row]").getAttribute("data-task-row")), seen: x > 0 && y > 0 && !!t && e.contains(t) };
  }).filter(c => c.seen));
  const vis = await cells();
  ok(`${tag}: the grid has cells to click`, vis.length > 3, String(vis.length));
  if (!vis.length) { await ctx.close(); return; }
  const rows = [...new Set(vis.map(c => c.row))];
  const picks = [];
  for (const row of [rows[0], rows[rows.length >> 1], rows[rows.length - 1]]) {
    const inRow = vis.filter(c => c.row === row);
    for (const c of [inRow.find(c => c.col === "start") || inRow[0], inRow.find(c => c.col === "name"), inRow[inRow.length - 1]]) if (c && !picks.includes(c)) picks.push(c);
  }
  const openMenu = async c => { await page.mouse.click(c.x, c.y, { button: "right" }); await pacedWait(page, 90); };
  const closeMenu = async () => { await page.keyboard.press("Escape"); await pacedWait(page, 60); };

  for (const c of picks) {
    const at = `${tag} · ${c.col} row ${c.row}`;
    await openMenu(c);
    const menu = await boxOf(page, "span", "Duplicate Row"), bar = await boxOf(page, '[title="Text size"]');
    ok(`${at}: row menu on screen`, on(menu), s(menu));
    ok(`${at}: format bar on screen`, on(bar), s(bar));
    ok(`${at}: format bar clear of the menu`, apart(menu, bar), s(menu) + " " + s(bar));
    if (menu && !menu.scrolls) ok(`${at}: Delete Row reachable`, (await boxOf(page, "span", "Delete Row"))?.hit === 1);
    for (const [name, title, probe, text] of [["text color", "Text color options", 'button[title="None (clear)"]'], ["highlight", "Highlight / fill options", 'button[title="None (clear)"]'], ["text size", "Text size options", "div", "12"]]) {
      const btn = page.locator(`[title="${title}"]`);
      const bb = await btn.boundingBox({ timeout: 500 }).catch(() => null); if (!bb) { ok(`${at}: ${name} button`, false, "missing"); continue; }
      await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await pacedWait(page, 60);
      const p = await boxOf(page, probe, text);
      ok(`${at}: ${name} opens on screen`, on(p) && (name === "text size" || p.hit === p.of), s(p));
      if (name === "text size" && p && p.scrolls) {
        await page.mouse.move((p.l + p.r) / 2, (p.t + p.b) / 2); await page.mouse.wheel(0, 60); await pacedWait(page, 150);
        ok(`${at}: scrolling the size list keeps it open`, !!(await boxOf(page, "div", "12")));
      }
      if (process.env.SHOT && c === picks[picks.length - 1]) await page.screenshot({ path: join(process.env.SHOT, `${tag}-${name}.png`.replace(/ /g, "_")) });
      if (await btn.count()) { await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await pacedWait(page, 40); }
    }
    const cal = page.getByText("Bind to meeting calendar", { exact: true });
    if (await cal.count()) {
      const m0 = await boxOf(page, "span", "Bind to meeting calendar");
      if (m0?.hit) {
        const cb = await cal.boundingBox(); await page.mouse.move(cb.x + 20, cb.y + cb.height / 2); await pacedWait(page, 90);
        const f = await boxOf(page, "span", "— none —"); ok(`${at}: calendar submenu on screen`, on(f) && f.hit === 1, s(f));
        if (f) { // travel into it: it must stay open under the pointer, and its last row must be reachable by wheel
          const rowY = cb.y + cb.height / 2, inX = Math.max(f.l + 12, Math.min(cb.x + 20, f.r - 12));
          await page.mouse.move(inX, rowY, { steps: 6 }); await page.mouse.move(inX, Math.max(f.t + 30, Math.min(rowY, f.b - 12)), { steps: 3 }); await page.mouse.wheel(0, 2000); await pacedWait(page, 200);
          const last = await boxOf(page, "span", "Manage meeting calendars…"); ok(`${at}: calendar submenu's last row reachable`, last?.hit === 1, s(last));
        }
      } else ok(`${at}: calendar row reachable by scrolling`, !!menu?.scrolls, s(m0));
    }
    await closeMenu();
    ok(`${at}: Escape closes it`, !(await boxOf(page, "span", "Duplicate Row")));
  }

  // A highlight picked from the lowest row really lands on the cell.
  const low = picks[picks.length - 1];
  await openMenu(low);
  await page.locator('[title="Highlight / fill options"]').click({ timeout: 3000 }).catch(() => {});
  await pacedWait(page, 60);
  const sw = await page.evaluate(() => { const b = [...document.querySelectorAll('button[title="None (clear)"]')].pop()?.parentElement.querySelectorAll("button")[5]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + 9, y: r.top + 9, c: getComputedStyle(b).backgroundColor }; });
  if (sw) await page.mouse.click(sw.x, sw.y);
  await pacedWait(page, 200);
  const painted = sw && await page.evaluate(([row, col, c]) => { const e = document.querySelector(`[data-task-row="${row}"] [data-col-key="${col}"]`); return !!e && [e, ...e.querySelectorAll("*")].some(n => getComputedStyle(n).backgroundColor === c); }, [low.row, low.col, sw.c]);
  ok(`${tag}: a highlight picked from the lowest row colors the cell`, painted, JSON.stringify(sw));
  await closeMenu();

  // Column header menu, at the leftmost and rightmost visible headers.
  const heads = await page.evaluate(() => [...document.querySelectorAll("[data-hdr-col]")].map(e => { const r = e.getBoundingClientRect(), x = Math.min(r.right - 10, innerWidth - 4), y = r.top + r.height / 2, t = document.elementFromPoint(x, y); return { x, y, k: e.getAttribute("data-hdr-col"), seen: !!t && e.contains(t) }; }).filter(h => h.seen));
  for (const h of [heads[0], heads[heads.length - 1]].filter(Boolean)) {
    await page.mouse.click(h.x, h.y, { button: "right" }); await pacedWait(page, 90);
    const m = await boxOf(page, "span", "Insert column"); if (!m) continue;
    ok(`${tag} · header ${h.k}: menu on screen`, on(m), s(m));
    const ib = await page.getByText("Insert column", { exact: true }).boundingBox();
    await page.mouse.move(ib.x + 10, ib.y + ib.height / 2); await pacedWait(page, 90);
    const f = await page.evaluate(() => { const row = [...document.querySelectorAll("span")].find(e => e.textContent === "Insert column").parentElement.parentElement; const e = [...document.querySelectorAll('[data-sched-menu="flyout"]')].pop() || row.querySelector('div[style*="absolute"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(e).visibility }; });
    if (f) ok(`${tag} · header ${h.k}: Insert column submenu on screen`, on(f), s(f));
    await page.mouse.click(4, cfg.h - 4); await pacedWait(page, 80);
  }

  // The cell pickers on the last visible row.
  for (const col of ["health", "status"]) {
    const c = (await cells()).filter(c => c.col === col).pop(); if (!c) continue;
    if ((c.row - 1) % 6 === 0) c.row -= 1;   // a phase row's dot is computed, not a picker
    const p = await page.evaluate(([row, col]) => { const r = document.querySelector(`[data-task-row="${row}"] [data-col-key="${col}"] span`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, [c.row, col]);
    await page.mouse.click(p.x, p.y); await pacedWait(page, 120);
    const b = await page.evaluate(() => { const e = [...document.body.children].filter(n => getComputedStyle(n).position === "fixed" && n.querySelectorAll("span").length >= 5).pop(); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(e).visibility }; });
    if (b) ok(`${tag}: ${col} picker on the last row on screen`, on(b), s(b)); else console.log(`  (${tag}: ${col} picker did not open — not scored)`);
    await closeMenu();
  }
  // A status picker follows its cell through a scroll, closes when the cell leaves, and a choice made from it is saved.
  if (cfg.h >= 600 && cfg.view) {
    const cell = (await cells()).filter(c => c.col === "status" && (c.row - 1) % 6 !== 0).slice(3)[0];
    const pop = () => page.evaluate(row => { const e = [...document.body.children].find(n => getComputedStyle(n).position === "fixed" && /^Not Started/.test(n.textContent)), q = document.querySelector(`[data-task-row="${row}"] [data-col-key="status"] span`); if (!e || !q) return null; const r = e.getBoundingClientRect(), c = q.getBoundingClientRect(); return { gap: r.top - c.bottom, y: r.top }; }, cell.row);
    if (cell) {
      await page.mouse.click(cell.x, cell.y); await pacedWait(page, 100);
      const p0 = await pop();
      await page.evaluate(() => { document.querySelector("[data-grid-scroll]").scrollTop += 40; }); await pacedWait(page, 150);
      const p1 = await pop();
      ok(`${tag}: status picker follows its cell`, p0 && p1 && Math.abs(p0.gap - p1.gap) < 1.5 && Math.abs(p0.y - p1.y) > 20, JSON.stringify([p0, p1]));
      await page.getByText("Complete", { exact: true }).last().click(); await pacedWait(page, 200);
      ok(`${tag}: a status chosen from it is saved`, await page.evaluate(row => /Complete/.test(document.querySelector(`[data-task-row="${row}"] [data-col-key="status"]`).textContent), cell.row));
      const c2 = (await cells()).filter(c => c.col === "status" && (c.row - 1) % 6 !== 0)[4];
      await page.mouse.click(c2.x, c2.y); await pacedWait(page, 100);
      await page.evaluate(() => { document.querySelector("[data-grid-scroll]").scrollTop += 400; }); await pacedWait(page, 150);
      ok(`${tag}: picker closes when its cell scrolls away`, !(await page.evaluate(() => [...document.body.children].some(n => getComputedStyle(n).position === "fixed" && /^Not Started/.test(n.textContent)))));
    } else ok(`${tag}: a status cell to drive`, cfg.w < 1200);
  }

  // The schedule switcher's own right-click menu, then the Task Report's status menu on its last visible row.
  const sw2 = page.locator("button:has(i.ti-chevron-down)").filter({ hasText: "ZZ Menu Fit" }).first();
  if (await sw2.isVisible().catch(() => false)) {
    await sw2.click(); await pacedWait(page, 100);
    const row = await page.locator('span[title*="ZZ Menu Fit"]').last().boundingBox({ timeout: 500 }).catch(() => null);
    if (row) {
      await page.mouse.click(row.x + 20, row.y + 6, { button: "right" }); await pacedWait(page, 100);
      const m = await page.evaluate(() => { const e = [...document.body.children].filter(n => getComputedStyle(n).position === "fixed" && /^\s*RenameDuplicate/.test(n.textContent)).pop(); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(e).visibility }; });
      ok(`${tag}: schedule switcher right-click menu on screen`, on(m), s(m)); await closeMenu();
    }
  }
  const dash = page.getByRole("button", { name: "Dashboard", exact: true }).first();
  if (await dash.isVisible().catch(() => false)) {
    await dash.click(); await pacedWait(page, 500);
    const c = await page.evaluate(() => [...document.querySelectorAll("td[data-hmenu]")].map(e => { const r = e.getBoundingClientRect(), x = r.left + 20, y = r.top + r.height / 2, t = document.elementFromPoint(x, y); return { x, y, seen: x > 0 && !!t && e.contains(t) }; }).filter(c => c.seen).pop());
    if (c) {
      await page.mouse.dblclick(c.x, c.y); await pacedWait(page, 150);
      const m = await page.evaluate(() => { const e = document.querySelector("div[data-hmenu]"); if (!e) return null; const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8); return { l: r.left, t: r.top, r: r.right, b: r.bottom, hit: e.contains(t) ? 1 : 0, of: 1, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(e).visibility }; });
      ok(`${tag}: Task Report status menu on its last row on screen`, on(m) && m.hit === 1, s(m)); await closeMenu();
    } else console.log(`  (${tag}: Task Report shows no status cell — not scored)`);
  }
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
const queue = MATRIX.filter(c => !process.env.ONLY || `${c.w}x${c.h}` === process.env.ONLY);
await Promise.all([0, 1, 2].map(async () => { for (let c; (c = queue.shift());) await run(c); }));   // three windows at a time
await browser.close(); T.server?.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
