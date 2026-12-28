/* SCHEDULE — THE PRINT SCREEN OPENS WITH GROUPS OPEN OR CLOSED EXACTLY AS THEY ARE ON THE SCHEDULE.
 *
 * Owner (2026-12-28): "whether things are open or closed … the print screen should default to how it's currently shown".
 * For Grid, Split and Gantt it compares the rows a person sees on the schedule with the rows in the preview, after:
 * a mix of open and closed groups (two levels, plus a group with NO saved open/closed value, which the grid shows closed),
 * closing and reopening the print screen after changing the schedule, and after leaving it on Expand all / a Detail level
 * (which must not be remembered). Then Focus (the filter on a group that hides its finished / paused / not-started tasks):
 * on in two groups, on and off in others, off everywhere; Hide / Show, Expand all and Tasks = Done with it on; Gantt off. It also asserts the preview's arrows, Expand all, Collapse all and Detail never change the
 * schedule, that the printed page has the preview's rows, and that no raw \\u code shows in the panel.
 *
 * Run: node ui-audit/verify-schedule-print-open-state.mjs [baseUrl]
 *   PAGE_JS=<file>  serve that page bundle instead (the known-bad arm: origin/main's page.js must FAIL)
 *   BROWSER=webkit · SHOT=<dir> saves pictures · PW_CHROME=<path>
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

const task = (id, name, parentId, more = {}) => ({ id, name, parentId, start: "2026-01-05", end: "2026-01-09", duration: 5, durUnit: "d", durValue: 5,
  predecessors: [], health: "yellow", percentComplete: 0, responsibleParty: "", notes: [], isExpanded: true, ...more });
const never = task(8, "Charlie", null); delete never.isExpanded;
const TASKS = [
  task(1, "Alpha", null), task(2, "Alpha Sub", 1, { isExpanded: false }), task(3, "Alpha Sub Leaf", 2), task(4, "Alpha Leaf", 1, { health: "green", percentComplete: 100 }),
  task(5, "Bravo", null, { isExpanded: false }), task(6, "Bravo Sub", 5), task(7, "Bravo Sub Leaf", 6, { health: "paused" }),
  never, task(9, "Charlie Leaf", 8, { health: "gray", start: "2031-01-06", end: "2031-01-10" }), task(10, "Delta", null),
];
const FIXTURE = { aPid: 1, nPid: 2, nTid: 1000, view: "grid", section: "projects", projects: { 1: { id: 1, name: "ZZ Print Fixture", tasks: TASKS } } };
const NAMES = TASKS.map(t => t.name);

const T = await localServer().then(x => process.argv[2] ? (x.server.close(), { url: process.argv[2] }) : x);
const kind = process.env.BROWSER || "chromium";
const browser = await pw[kind].launch(kind === "chromium" ? { executablePath: process.env.PW_CHROME || undefined } : {});
console.log(`${kind} · ${T.url}${process.env.PAGE_JS ? " · PAGE_JS " + process.env.PAGE_JS : ""}`);

async function run(cfg) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 }, colorScheme: cfg.dark ? "dark" : "light", deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(String(e)));
  page.on("dialog", d => d.accept());
  await page.goto(T.url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-task-row]", { timeout: 40000 });
  await assertMeasurable(page, "verify-schedule-print-open-state");
  await page.locator('[data-testid="open-history-desktop"]').click();
  await page.locator('input[type="file"][accept=".json"]').setInputFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(FIXTURE)) });
  await page.locator('[data-testid="schedule-confirm"] button:last-child').click({ timeout: 5000 }).catch(() => {});
  await pacedWait(page, 700);
  await page.locator('[data-testid="history-panel"] button:has-text("Close")').click();
  await page.waitForFunction(() => /Alpha/.test(document.body.innerText), null, { timeout: 15000 });
  if (cfg.dark) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  const at = cfg.view;
  const setView = async v => { await page.getByRole("button", { name: v, exact: true }).first().click(); await pacedWait(page, 250); };
  // What the schedule shows: read off the grid, by row. Gantt view has no grid, so its rows are read just after switching.
  const live = async () => {
    if (cfg.view === "Gantt") await setView("Split");
    const rows = await page.evaluate(names => [...document.querySelectorAll("[data-grid-scroll] [data-task-row]")]
      .map(r => (r.querySelector('[data-col-key="name"]') || r).innerText.split("\n").map(x => x.trim()).find(x => names.includes(x))).filter(Boolean), NAMES);
    if (cfg.view === "Gantt") await setView("Gantt");
    return rows.join(" | ");
  };
  const toggleLive = async name => {
    if (cfg.view === "Gantt") await setView("Split");
    const row = page.locator("[data-grid-scroll] [data-task-row]").filter({ has: page.getByText(name, { exact: true }) }).first();
    await row.locator('[title="Collapse"], [title="Expand"]').first().click();
    await pacedWait(page, 250);
    if (cfg.view === "Gantt") await setView("Gantt");
  };
  const frame = page.frameLocator('iframe[title="PDF Preview"]');
  const printed = async () => { await pacedWait(page, 700); return (await frame.locator(".pl-name").allInnerTexts()).map(x => x.replace(/^[▾▸]\s*/, "").trim()).join(" | "); };
  const open = async () => {
    await page.locator('button[title^="Export"]').first().click();
    await page.getByText("PDF / Print Exhibit", { exact: true }).last().click();
    await page.locator('iframe[title="PDF Preview"]').waitFor({ timeout: 8000 });
  };
  const close = async () => { await page.getByRole("button", { name: /Cancel|Close|✕|×/ }).last().click(); await page.locator('iframe[title="PDF Preview"]').waitFor({ state: "detached", timeout: 5000 }); };
  const same = async (what, want) => { const got = await printed(); ok(`${at}: ${what}`, got === want, `schedule: ${want}  ·  print: ${got}`); return got; };
  const press = async label => page.getByText(label, { exact: true }).last().click();
  const ALL = NAMES.join(" | "), TOP = "Alpha | Bravo | Charlie | Delta";

  await setView(cfg.view);
  let now = await live();
  ok(`${at}: fixture shows open and closed groups`, now === "Alpha | Alpha Sub | Alpha Leaf | Bravo | Charlie | Delta", now);
  await open();
  await same("opens as the schedule is shown", now);
  const panel = await page.locator("body").innerText();
  ok(`${at}: the tip reads as words`, /to change only the printout/.test(panel) && !/\\u[0-9a-fA-F]{4}/.test(panel));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/print-${cfg.view}${cfg.dark ? "-dark" : ""}.png` });

  await frame.locator('.pl-tri[title="Expand"]').first().click();
  ok(`${at}: a preview arrow opens its group`, (await printed()).includes("Alpha Sub Leaf"));
  await frame.locator('.pl-tri[title="Collapse"]').first().click();
  ok(`${at}: a preview arrow closes its group`, !(await printed()).includes("Alpha Leaf"));
  await press("1–2"); await same("Detail 1–2", "Alpha | Alpha Sub | Alpha Leaf | Bravo | Bravo Sub | Charlie | Charlie Leaf | Delta");
  await press("Collapse all"); await same("Collapse all", TOP);
  await press("Expand all"); const preview = await same("Expand all", ALL);

  const [pop] = await Promise.all([page.waitForEvent("popup", { timeout: 8000 }), page.getByRole("button", { name: /Print \/ Save as PDF/ }).click()]);
  await pop.waitForSelector(".pl-name", { state: "attached", timeout: 8000 });
  ok(`${at}: the printed page has the preview's rows`, (await pop.locator(".pl-name").allInnerTexts()).map(x => x.trim()).join(" | ") === preview);
  await pop.close();

  await close();
  ok(`${at}: the schedule did not change`, (await live()) === now, await live());
  await open(); await same("Expand all is not remembered on reopening", now); await close();

  await toggleLive("Bravo"); await toggleLive("Alpha"); // one opened, one closed
  now = await live();
  ok(`${at}: the schedule changed both ways`, now === "Alpha | Bravo | Bravo Sub | Bravo Sub Leaf | Charlie | Delta", now);
  await open(); await same("reopens as the schedule is shown now", now); await close();
  await toggleLive("Alpha"); await toggleLive("Charlie"); now = await live();
  await open(); await same("reopens after opening groups again", now); await close();

  // ── Focus ──
  const focus = async name => {
    if (cfg.view === "Gantt") await setView("Split");
    await page.locator("[data-grid-scroll] [data-task-row]").filter({ has: page.getByText(name, { exact: true }) }).first().locator("[data-focus-chip]").click();
    await pacedWait(page, 250);
    if (cfg.view === "Gantt") await setView("Gantt");
  };
  const printsLikePreview = async (what, want) => {
    const [w] = await Promise.all([page.waitForEvent("popup", { timeout: 8000 }), page.getByRole("button", { name: /Print \/ Save as PDF/ }).click()]);
    await w.waitForSelector(".pl-name", { state: "attached", timeout: 8000 });
    const got = (await w.locator(".pl-name").allInnerTexts()).map(x => x.trim()).join(" | ");
    ok(`${at}: ${what}`, got === want, `want ${want}  ·  page: ${got}`); await w.close();
  };
  const hiddenRow = () => page.getByText(/^Hidden tasks \(\d+\)$/);
  const toggle = async label => page.getByText(label, { exact: true }).last().locator("xpath=following-sibling::*[1]").click();
  const full = await live();
  await focus("Alpha"); await focus("Bravo"); now = await live();
  ok(`${at}: Focus hides on the schedule`, now === "Alpha | Alpha Sub | Bravo | Charlie | Charlie Leaf | Delta", now);
  await open(); await same("Focus: opens with the same tasks hidden", now);
  ok(`${at}: Focus: says how many are hidden`, (await hiddenRow().innerText()) === "Hidden tasks (2)");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/focus-${cfg.view}${cfg.dark ? "-dark" : ""}.png` });
  await printsLikePreview("Focus: printed page hides them too", now);
  await toggle("Gantt"); await same("Focus: hidden with the Gantt off", now); await toggle("Gantt");
  await press("Show"); await same("Focus: Show brings them back", full);
  await printsLikePreview("Focus: printed page shows them after Show", full);
  await press("Hide"); await same("Focus: Hide hides them again", now);
  await press("Expand all"); await same("Focus: Expand all opens groups, hidden stay hidden", "Alpha | Alpha Sub | Alpha Sub Leaf | Bravo | Charlie | Charlie Leaf | Delta");
  await press("Done"); await same("Focus: Tasks = Done still lists finished tasks", "Alpha Leaf");
  ok(`${at}: Focus: no Hide/Show while Tasks is Done`, (await hiddenRow().count()) === 0);
  await page.getByText("Tasks", { exact: true }).last().locator("xpath=following-sibling::*[1]/*[1]").click();
  await press("Show"); await pacedWait(page, 400); await close();
  ok(`${at}: Focus: the schedule did not change`, (await live()) === now, await live());
  await open(); await same("Focus: Show is not remembered on reopening", now); await close();
  await focus("Alpha"); await focus("Charlie"); now = await live();
  ok(`${at}: Focus: changed both ways`, now === "Alpha | Alpha Sub | Alpha Leaf | Bravo | Charlie | Delta", now);
  await open(); await same("Focus: reopens with the new set", now); await close();
  await focus("Bravo"); await focus("Charlie");
  await open(); await same("Focus: all off prints everything", full);
  ok(`${at}: Focus: no Hide/Show when nothing is hidden`, (await hiddenRow().count()) === 0); await close();
  ok(`${at}: no page errors`, !errs.length, errs.join(" · "));
  await ctx.close();
}
const done = await Promise.allSettled([{ view: "Grid" }, { view: "Split", dark: true }, { view: "Gantt" }].map(run));
done.filter(d => d.status === "rejected").forEach(d => ok("run finished", false, String(d.reason).slice(0, 600)));
await browser.close(); T.server?.close();
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
