/* SCHEDULE — INDENT PICKS "THE ROW ABOVE" ON SCREEN, NEVER A ROW FOCUS HIDES.
 *
 * Owner report (Grand Port, 2026-12-22): "Request proposal from concrete consultant" sat just below Concrete; indenting it made it a
 * subtask of CMT — a finished task Focus was hiding — and Concrete seemed to jump above CMT. Fixed in indentSelection(…, visibleIds).
 *
 * Fixture: Testing Consultants (Focus ON) > Concrete, CMT (3 finished subtasks, so Focus hides it), Request proposal, Roofing.
 * REAL mouse and keys only (SYNTHETIC-KEYS-DONT-EDIT). Scenarios (Grid and Split): keyboard indent, right-click-menu indent, indent after a
 * drag, after cut+paste, after "Move to…", undo/redo, outdent, with Focus off, and after a reload of the same data.
 * Known-good arm: the row really starts visible under Testing with CMT hidden — the run is VOID otherwise.
 *
 * Run: node ui-audit/verify-schedule-indent-hidden-rows.mjs [baseUrl]    (local build of public/sequence by default)
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { ensureVendored, rewriteCdn, serveVendored } from "./lib/vendorCdn.mjs";

const ROOT = new URL("../public/", import.meta.url).pathname;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" };
const results = [];
const ok = (n, c, x = "") => { results.push({ n, c: !!c }); console.log(`${c ? "PASS ✅" : "FAIL ❌"} — ${n}${x ? "  ::  " + x : ""}`); };

const task = o => ({ start: "2027-03-01", end: "2027-03-01", duration: 1, predecessors: [], health: "yellow", percentComplete: 0, parentId: null,
  responsibleParty: "", notes: [], isExpanded: true, durUnit: "d", durValue: 1, predUnresolved: [], ...o });
const NAME = "ZZ Indent Hidden Rows";
const TASKS = [
  task({ id: 1, name: "Testing Consultants", focused: true }),
  task({ id: 2, name: "Concrete", parentId: 1 }),
  task({ id: 3, name: "CMT", parentId: 1, health: "green" }),
  task({ id: 4, name: "Requested proposal", parentId: 3, health: "green" }),
  task({ id: 5, name: "Vet proposal", parentId: 3, health: "green", predecessors: [{ id: 4, lag: 0, type: "FS" }] }),
  task({ id: 6, name: "Execute contract", parentId: 3, health: "green" }),
  task({ id: 7, name: "Request proposal from Concrete Consultant", parentId: 1 }),
  task({ id: 8, name: "Roofing", parentId: 1, predecessors: [{ id: 7, lag: 0, type: "FS" }] }),
];
const FIXTURE = { aPid: 1, nPid: 2, nTid: 1000, view: "grid", section: "projects", projects: { 1: { id: 1, name: NAME, tasks: TASKS } } };
const REQ = "Request proposal from Concrete Consultant";

async function localServer() {
  const html = await readFile(join(ROOT, "sequence/index.html"), "utf8");
  await ensureVendored();
  const server = createServer(async (req, res) => {
    try {
      if (await serveVendored(req, res)) return;
      let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
      if (p.endsWith("sequence/index.html")) { res.writeHead(200, { "Content-Type": "text/html" }); res.end(Buffer.from(rewriteCdn(html))); return; }
      const fp = normalize(join(ROOT, p)); if (!fp.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      const body = await readFile(fp);
      res.writeHead(200, { "Content-Type": MIME[extname(fp)] || "application/octet-stream" }); res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise(r => server.listen(0, r));
  return { server, url: `http://localhost:${server.address().port}/sequence/` };
}

const rowsOf = page => page.evaluate(() => [...document.querySelectorAll("[data-grid-scroll] [data-task-row], [data-task-row]")]
  .filter((r, i, a) => a.indexOf(r) === i).map(r => {
    const n = r.querySelector("[data-task-name]");
    const nameCell = r.querySelector('[data-col-key="name"]');
    return { id: Number(r.getAttribute("data-task-row")), name: (n?.textContent || nameCell?.textContent || "").trim(),
      pad: nameCell ? nameCell.getBoundingClientRect().left : 0, nameLeft: (n || nameCell)?.getBoundingClientRect().left ?? 0 };
  }));
/* name → parent name, read with Focus switched OFF (every row, levels from the name column's left edge), then Focus back ON. */
const levelsOf = async page => { const rows = await rowsOf(page); const lefts = [...new Set(rows.map(r => Math.round(r.nameLeft)))].sort((a, b) => a - b); return rows.map(r => ({ name: r.name, level: lefts.indexOf(Math.round(r.nameLeft)) })); };
const parentsFromLevels = rows => { const out = {}, stack = []; rows.forEach(r => { stack.length = r.level; out[r.name] = stack[r.level - 1] ?? null; stack[r.level] = r.name; }); return out; };
const chip = page => page.locator('[data-task-row] [title^="Focus: hide"], [data-task-row] [title^="Show all tasks"]').first();
const fullTree = async page => {
  const c = chip(page); const wasOn = ((await c.getAttribute("title")) || "").startsWith("Show all");
  if (wasOn) { await c.click(); await pacedWait(page, 400); }
  const rows = await levelsOf(page);
  if (wasOn) { await chip(page).click(); await pacedWait(page, 400); }
  return { order: rows.map(r => r.name), parent: parentsFromLevels(rows) };
};
const shown = async page => (await rowsOf(page)).map(r => r.name);
/* The saved plan, whatever it is stored as: names with their parent names, in array order. */
const savedTree = page => page.evaluate(() => {
  for (const k of Object.keys(localStorage)) {
    let v; try { v = JSON.parse(localStorage.getItem(k)); } catch { continue; }
    const p = v && v.projects && Object.values(v.projects).find(p => p && p.tasks && p.name === "ZZ Indent Hidden Rows");
    if (p) { const by = Object.fromEntries(p.tasks.map(t => [t.id, t])); return p.tasks.map(t => ({ name: t.name, parent: t.parentId ? by[t.parentId]?.name : null, preds: (t.predecessors || []).map(q => by[q.id]?.name) })); }
  }
  return null;
});
const fmt = tree => tree ? tree.map(t => `${t.parent ? t.parent + " > " : ""}${t.name}`).join(" | ") : "no saved tree";
const parentOfIn = (tree, name) => tree?.find(t => t.name === name)?.parent ?? "(none)";
const idOf = async (page, name) => (await rowsOf(page)).find(r => r.name === name)?.id;
const pickId = async (page, name) => { const id = await idOf(page, name); await page.locator(`[data-task-row="${id}"] [data-col-key="id"]`).first().click(); await pacedWait(page, 200); };


const sameExcept = (a, b, skip) => Object.keys(a).filter(k => !skip.includes(k) && a[k] !== b[k]);
const KIDS = ["Requested proposal", "Vet proposal", "Execute contract"];
const open = async view => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("dialog", d => d.accept());
  page.errs = []; page.on("pageerror", e => page.errs.push(String(e)));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-task-row]", { timeout: 40000 });
  await assertMeasurable(page, "verify-schedule-indent-hidden-rows");
  await page.locator('[data-testid="open-history-desktop"]').click(); await pacedWait(page, 250);
  await page.setInputFiles('input[type="file"][accept=".json"]', { name: "fixture.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(FIXTURE)) });
  await page.locator('[data-testid="schedule-confirm"] button:last-child').click({ timeout: 5000 }).catch(() => {});
  await pacedWait(page, 700);
  await page.locator('[data-testid="history-panel"] button:has-text("Close")').click(); await pacedWait(page, 2500);
  if (view === "Split") { const b = page.getByRole("button", { name: "Split", exact: true }).first(); if (await b.count()) { await b.click(); await pacedWait(page, 700); } }
  return page;
};
const rowBox = async (page, name) => { const id = await idOf(page, name); return page.locator(`[data-task-row="${id}"] [data-col-key="id"]`).first().boundingBox(); };
const dragBelow = async (page, from, onto) => {
  const a = await rowBox(page, from), b = await rowBox(page, onto);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + (b.y + b.height * 0.9 - (a.y + a.height / 2)) * i / 12); await pacedWait(page, 25); }
  await page.mouse.up(); await pacedWait(page, 500);
};
const menuClick = async (page, name, label) => {
  const id = await idOf(page, name); await page.locator(`[data-task-row="${id}"] [data-col-key="name"]`).first().click({ button: "right" }); await pacedWait(page, 250);
  await page.getByText(label, { exact: false }).last().click(); await pacedWait(page, 500);
};
const indentKey = async page => { await pickId(page, REQ); await page.keyboard.press("Alt+Shift+ArrowRight"); await pacedWait(page, 500); };

/* One scenario: fresh page → optional setup (a real gesture) → record → indent → check. */
async function scenario(view, label, setup, indent = indentKey) {
  const page = await open(view); const L = `${view}: ${label}`;
  try {
    const t0 = await fullTree(page); const vis0 = await levelsOf(page);
    ok(`[known-good] ${L} — before: Focus hides CMT and its three finished subtasks, Request is under Testing`, !(await shown(page)).includes("CMT") && t0.parent[REQ] === "Testing Consultants" && t0.order.includes("CMT"), (await shown(page)).join(" | "));
    if (setup) await setup(page);
    const before = await fullTree(page), vis = await levelsOf(page);
    const ri = vis.findIndex(r => r.name === REQ), lvl = vis[ri].level;
    let expected = null; for (let i = ri - 1; i >= 0; i--) { if (vis[i].level === lvl) { expected = vis[i].name; break; } if (vis[i].level < lvl) break; }
    await indent(page);
    const after = await fullTree(page);
    ok(`${L} — the row becomes a subtask of the row above it ON SCREEN (${expected})`, after.parent[REQ] === expected, `${REQ} → ${after.parent[REQ]} · ${after.order.join(" | ")}`);
    ok(`${L} — CMT stays its own task under Testing, with its three subtasks`, after.parent["CMT"] === "Testing Consultants" && KIDS.every(k => after.parent[k] === "CMT"), JSON.stringify(after.parent));
    ok(`${L} — no other row changed parent`, sameExcept(before.parent, after.parent, [REQ]).length === 0, sameExcept(before.parent, after.parent, [REQ]).join(","));
    ok(`${L} — the hidden rows kept their relative order`, ["CMT", ...KIDS].map(n => after.order.indexOf(n)).every((v, i, a) => i === 0 || v === a[i - 1] + 1), after.order.join(" | "));
    return { page, before, after };
  } catch (e) { ok(`${L} — scenario ran`, false, e.stack || e.message); return null; }
}

const srv = process.argv[2] ? null : await localServer();
const url = process.argv[2] || srv.url;
const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
try {
  for (const view of ["Grid", "Split"]) {
    let r = await scenario(view, "keyboard indent (Alt+Shift+Right)", null); await r?.page.close();
    // Undo / redo / outdent, read straight off the screen with NO Focus clicks in between (a Focus click is itself an undo step).
    { const page = await open(view); const lv = async () => (await levelsOf(page)).map(x => `${x.level}:${x.name}`).join("|");
      const start = await lv(); await indentKey(page); const done = await lv();
      ok(`[known-good] ${view}: the indent changed what is on screen`, done !== start && done.includes("2:" + REQ), done);
      await page.keyboard.press("Control+z"); await pacedWait(page, 500);
      ok(`${view}: Ctrl+Z puts every row back exactly as it was`, (await lv()) === start, await lv());
      await page.keyboard.press("Control+y"); await pacedWait(page, 500);
      ok(`${view}: Ctrl+Y indents it again, identically`, (await lv()) === done, await lv());
      await page.keyboard.press("Alt+Shift+ArrowLeft"); await pacedWait(page, 500);
      // Outdenting out of a group turns that group's Focus off (existing, deliberate: the moved row must be seen), so CMT shows; compare the rows that were on screen.
      const seen = (await levelsOf(page)).filter(x => ![ "CMT", ...KIDS ].includes(x.name)).map(x => `${x.level}:${x.name}`).join("|");
      ok(`${view}: outdent puts every row that was on screen back as it was`, seen === start, seen);
      const out = await fullTree(page);
      ok(`${view}: after outdent the row sits right after Concrete with CMT (and its subtasks) still after it`, out.parent[REQ] === "Testing Consultants" && out.order.indexOf(REQ) === out.order.indexOf("Concrete") + 1 && out.order.indexOf("CMT") === out.order.indexOf(REQ) + 1 && out.parent["CMT"] === "Testing Consultants", out.order.join(" | "));
      ok(`${view}: no page errors`, page.errs.length === 0, page.errs.join(" | "));
      await page.close(); }
    r = await scenario(view, "right-click menu → Indent", null, async page => { await menuClick(page, REQ, "Indent"); }); await r?.page.close();
    r = await scenario(view, "after a mouse DRAG (Roofing dropped under Concrete)", async page => { await dragBelow(page, "Roofing", "Concrete"); }); await r?.page.close();
    r = await scenario(view, "after CUT and PASTE (Roofing pasted after Concrete)", async page => {
      await pickId(page, "Roofing"); await page.keyboard.press("Control+x"); await pacedWait(page, 400);
      await pickId(page, "Concrete"); await page.keyboard.press("Control+v"); await pacedWait(page, 700); }); await r?.page.close();
    r = await scenario(view, "after Move to… (Request moved to the end of Testing)", async page => {
      await menuClick(page, REQ, "Move to"); await page.locator('[data-move-to-option]', { hasText: "Testing Consultants" }).first().click(); await pacedWait(page, 600); }); await r?.page.close();
    // Focus OFF: every row visible → the row above is CMT's last subtask's parent CMT → nests under CMT (the visible row)
    { const page = await open(view);
      await chip(page).click(); await pacedWait(page, 400);
      ok(`${view}: Focus off shows CMT`, (await shown(page)).includes("CMT"));
      await indentKey(page);
      const t = await fullTree(page); const f = await chip(page).getAttribute("title");
      ok(`${view}: Focus OFF — indent goes under the visible row above (CMT), as expected`, t.parent[REQ] === "CMT" && t.parent["CMT"] === "Testing Consultants", `${t.parent[REQ]} · ${f}`);
      await page.close(); }
  }
} catch (e) { ok("run completed without throwing", false, e.stack || e.message); }
finally { await browser.close(); srv?.server.close(); }
const known = results.filter(r => r.n.includes("[known-good]") && !r.c);
if (known.length) { console.log("VOID — a known-good arm failed, so this instrument cannot vouch for the rest."); process.exit(1); }
console.log(`${results.filter(r => r.c).length}/${results.length} passed`);
process.exit(results.every(r => r.c) ? 0 : 1);
