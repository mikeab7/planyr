/* verify-notes-table-edge.mjs — a table's outer line and the box's border are TWO grab zones that used to overlap, so one
 * press on a table's bottom line both stretched the last row AND moved the box (owner report 2026-11-30, "permits and
 * entitlements" table). ONE PRESS DOES ONE THING.
 *
 *   node ui-audit/verify-notes-table-edge.mjs [http://localhost:4181]
 *
 * Every drag is a REAL mouse; positions are read from the STORED document, polled past the save debounce.
 * Arms: A) press on the border band beside a table moves the box and changes NO row height / column width.
 *       B) press on the table's own last row line stretches the row and moves NO box.
 *       C) no point along any edge answers to BOTH (probe: row/column zone x band zone).
 * Fixtures: table-only box, text-then-table, table-then-text, table in the middle.
 * ⛔ KNOWN-GOOD ARM: a drag from the table's inner row line must still resize the row, else the run is VOID (exit 2). */
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";

const BASE = (process.argv[2] || process.env.BASE_URL || "http://localhost:4181").replace(/\/$/, "");
const EXEC = process.env.PW_CHROME || ["/opt/pw-browsers/chromium-1194/chrome-linux/chrome", "/opt/pw-browsers/chromium/chrome-linux/chrome"].find(existsSync);
const THEME = process.env.THEME || "light";
const ZOOM = Number(process.env.ZOOM || 1);
const TREE_KEY = "planyr:notes:tree:v1:local";
const PAGE_PREFIX = "planyr:notes:page:v1:local:";
const results = [];
const check = (name, got, want) => {
  const ok = typeof want === "function" ? want(got) : got === want;
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  → ${typeof got === "object" ? JSON.stringify(got) : got}`);
};
const browser = await chromium.launch({ executablePath: EXEC, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: THEME });
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));

const P = (t) => (t ? { type: "paragraph", content: [{ type: "text", text: t }] } : { type: "paragraph" });
const cell = (t) => ({ type: "tableCell", attrs: {}, content: [P(t)] });
const table = (rows = 3, cols = 3) => ({ type: "table", content: Array.from({ length: rows }, (_, r) => ({ type: "tableRow", content: Array.from({ length: cols }, (_, c) => cell(`r${r}c${c}`)) })) });
const FIX = {
  only: [table()],
  textThenTable: [P("Heading"), table()],
  tableThenText: [table(), P("after")],
  middle: [P("before"), table(), P("after")],
};

async function seed(kind, x = 120, y = 100, w = 420) {
  await page.goto(`${BASE}/#/notes`, { waitUntil: "domcontentloaded" });
  await page.evaluate(([tk, pp, content, x, y, w, theme]) => {
    localStorage.clear();
    if (theme === "dark") localStorage.setItem("planyr:theme", "dark");
    localStorage.setItem(tk, JSON.stringify({ v: 3, tombs: [], trash: [], pages: [{ id: "p1", title: "Table edge", createdAt: 1, updatedAt: 1, projectId: null, pages: [] }] }));
    localStorage.setItem("planyr:notes:activePage:v1:local", "p1");
    localStorage.setItem(pp + "p1", JSON.stringify({ type: "doc", content: [{ type: "noteAnchor", attrs: { x, y, w }, content }, { type: "paragraph" }] }));
  }, [TREE_KEY, PAGE_PREFIX, FIX[kind], x, y, w, THEME]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="note-anchor"]', { timeout: 30000 });
  if (THEME === "dark") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await pacedWait(page, 1200);
  await assertMeasurable(page, "verify-notes-table-edge");
}
const stored = () => page.evaluate((pp) => {
  const d = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(pp) && k.endsWith(":p1"))));
  const a = d.content.find((n) => n.type === "noteAnchor");
  const rows = []; const widths = [];
  const walk = (n) => { if (n.type === "tableRow") rows.push(n.attrs?.rowHeight ?? null); if (n.type === "tableCell") widths.push(n.attrs?.colwidth ?? null); (n.content || []).forEach(walk); };
  walk(a);
  return { x: a.attrs.x, y: a.attrs.y, w: a.attrs.w, h: a.attrs.h ?? null, rows, widths: JSON.stringify(widths) };
}, PAGE_PREFIX);
const geo = () => page.evaluate(() => {
  const box = document.querySelector('[data-testid="note-anchor"]').getBoundingClientRect();
  const t = document.querySelector('[data-testid="note-anchor"] table');
  const tr = t.getBoundingClientRect(); const last = t.rows[t.rows.length - 1].getBoundingClientRect();
  return { box: { l: box.left, t: box.top, r: box.right, b: box.bottom }, tbl: { l: tr.left, t: tr.top, r: tr.right, b: tr.bottom }, lastB: last.bottom, rowH: [...t.rows].map((r) => r.getBoundingClientRect().height) };
});
const settle = async () => { await pacedWait(page, 1100); };
async function drag(x, y, dx, dy, steps = 8) {
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps);
  await page.mouse.up(); await settle();
}
const who = (x, y) => page.evaluate(([px, py]) => {
  const el = document.elementFromPoint(px, py);
  return el?.closest(".planyr-anchor-edge") ? "band" : el?.closest("td,th") ? "cell" : el ? el.className?.toString().slice(0, 30) || el.tagName : "none";
}, [x, y]);
async function hoverClass(x, y) {
  await page.mouse.move(x - 3, y - 3); await page.mouse.move(x, y);
  return page.evaluate(() => { const c = document.querySelector(".ProseMirror").classList; return { row: c.contains("planyr-row-resize"), col: c.contains("resize-cursor") }; });
}
if (ZOOM !== 1) await page.addInitScript((z) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.zoom = String(z); }); }, ZOOM);
for (const kind of Object.keys(FIX)) {
  console.log(`\n── fixture: ${kind} (${THEME}) ──`);
  // scan: along every edge of the box, at each pixel across the band-to-table gap, is the point claimed by BOTH a table zone and the band?
  await seed(kind);
  const g = await geo();
  const lastB = g.lastB;
  const both = [];
  const sidesY = [g.tbl.t + 6, (g.tbl.t + g.tbl.b) / 2, g.tbl.b - 6];
  for (let x = g.box.l - 8; x <= g.box.r + 8; x += 1) for (const y of [lastB - 8, lastB - 4, lastB - 2, lastB, lastB + 1, lastB + 2, lastB + 3, lastB + 4, lastB + 6, lastB + 9, g.box.b - 1, g.box.b + 3]) {
    if (x < g.tbl.l - 2 || x > g.tbl.r + 2) continue;
    const w = await who(x, y);
    if (w !== "band") continue;
    const h = await hoverClass(x, y);
    if (h.row || h.col) both.push([Math.round(x - g.box.l), Math.round(y - lastB)]);
    if (both.length > 5) break;
  }
  check(`${kind}: no point on the box border band is also a table row/column zone`, both.slice(0, 5), (v) => v.length === 0);

  // A: drag the bottom band (just outside the table) downward → box moves, rows unchanged
  await seed(kind); const g1 = await geo(); const s0 = await stored();
  const bx = (g1.box.l + g1.box.r) / 2, by = g1.box.b; // on the border line itself
  const wb = await who(bx, by);
  await drag(bx, by, 0, 60);
  const s1 = await stored();
  check(`${kind}: bottom border drag → box moved, no row height or column width written`, { moved: s1.y - s0.y, rowsSame: JSON.stringify(s1.rows) === JSON.stringify(s0.rows), widthsSame: s1.widths === s0.widths, hit: wb }, (v) => v.moved > 40 && v.rowsSame && v.widthsSame);

  // A2: the last pixel row of padding just under the table (what the owner grabbed)
  await seed(kind); const g2 = await geo();
  for (const off of [1, 2, 3]) {
    await seed(kind); const gg = await geo(); const sa = await stored();
    const x = (gg.tbl.l + gg.tbl.r) / 2, y = gg.lastB + off;
    const hit = await who(x, y);
    await drag(x, y, 0, 50);
    const sb = await stored(); const g3 = await geo();
    const rowGrew = g3.rowH[g3.rowH.length - 1] - gg.rowH[gg.rowH.length - 1];
    const moved = sb.y - sa.y;
    check(`${kind}: press ${off}px under the table bottom (hit ${hit}) does ONE thing`, { moved: Math.round(moved), rowGrew: Math.round(rowGrew), rowStored: sb.rows.at(-1) }, (v) => !(Math.abs(v.moved) > 5 && Math.abs(v.rowGrew) > 5));
  }

  // B: the table's own last line (from inside) stretches the row and moves no box
  await seed(kind); const g4 = await geo(); const sB0 = await stored();
  const x4 = (g4.tbl.l + g4.tbl.r) / 2, y4 = g4.lastB - 2;
  const h4 = await hoverClass(x4, y4);
  await drag(x4, y4, 0, 40);
  const sB1 = await stored(); const g5 = await geo();
  check(`${kind}: last row line from inside stretches the row, moves no box`, { grew: Math.round(g5.rowH.at(-1) - g4.rowH.at(-1)), moved: sB1.y - sB0.y, stored: sB1.rows.at(-1), cursor: h4 }, (v) => v.grew > 20 && v.moved === 0);
  // undo: one Ctrl+Z puts the row back
  await page.keyboard.press("Control+z"); await settle();
  const g6 = await geo(); const sB2 = await stored();
  check(`${kind}: Ctrl+Z restores the row height`, { rowBack: Math.abs(g6.rowH.at(-1) - g4.rowH.at(-1)) < 2, stored: sB2.rows.at(-1) }, (v) => v.rowBack);
}

/* ── the other edges: every side and corner of the box, and the table's own column lines ── */
for (const kind of ["only", "middle"]) {
  console.log(`\n── sides & corners: ${kind} ──`);
  for (const side of ["left", "right", "top", "bottom", "tl", "tr", "bl", "br"]) {
    await seed(kind); const g = await geo(); const s0 = await stored();
    const B = g.box; const mx = (B.l + B.r) / 2, my = (B.t + B.b) / 2;
    const pt = { left: [B.l, my], right: [B.r - 1, my], top: [mx, B.t], bottom: [mx, B.b - 1], tl: [B.l + 1, B.t + 1], tr: [B.r - 2, B.t + 1], bl: [B.l + 1, B.b - 2], br: [B.r - 2, B.b - 2] }[side];
    const hit = await who(pt[0], pt[1]);
    await drag(pt[0], pt[1], 30, 40);
    const s1 = await stored();
    const touchedTable = JSON.stringify(s1.rows) !== JSON.stringify(s0.rows) || s1.widths !== s0.widths;
    // a corner may be a RESIZE handle (w/h change) — fine; the failure is moving/resizing the box AND editing the table
    const boxChanged = s1.x !== s0.x || s1.y !== s0.y || s1.w !== s0.w || s1.h !== s0.h;
    check(`${kind}: ${side} edge (hit ${hit}): box change and table change are never both`, { boxChanged, touchedTable }, (v) => !(v.boxChanged && v.touchedTable) && !v.touchedTable);
  }
  // column lines: the table's right edge and an inner column line resize a column and move no box
  for (const which of ["inner", "right"]) {
    await seed(kind); const g = await geo(); const s0 = await stored();
    const cols = await page.evaluate(() => [...document.querySelector('[data-testid="note-anchor"] table').rows[0].cells].map((c) => c.getBoundingClientRect().right));
    const x = which === "inner" ? cols[0] : cols[cols.length - 1] - 1;
    const y = (g.tbl.t + g.tbl.b) / 2 - 10;
    const hv = await hoverClass(x, y);
    await drag(x, y, 25, 0);
    const s1 = await stored();
    check(`${kind}: ${which} column line resizes a column, moves no box`, { hv, moved: s1.x - s0.x + (s1.y - s0.y), widthChanged: s1.widths !== s0.widths }, (v) => v.moved === 0 && v.widthChanged);
  }
}
check("no page errors", errs, (v) => v.length === 0);
await browser.close();
const bad = results.filter((r) => !r).length;
console.log(bad ? `\nFAILED ${bad} of ${results.length}` : `\nALL ${results.length} PASS`);
process.exit(bad ? 1 : 0);
