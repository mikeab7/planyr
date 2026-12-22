#!/usr/bin/env node
/* verify-grid-and-trees-far — owner 2026-12-22: "I can't see the column grid on the site mapper tool from this view" (a whole 1.2M SF site), and
 * on prints: island trees missing when exported zoomed out, column grid missing on whole-site sheets.
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-grid-and-trees-far.mjs [BASE] [--out <dir>] [--dark]     (planyr.io works signed out)
 *
 * Seeds a THROWAWAY plan (signed out, browser storage only, removed at the end): a 1,817 ft cross-dock, a small building at 30 degrees, a
 * dark-filled building, a reshaped building, an island lot and an island lot a road cuts through. Checks:
 *   · SCREEN: every building draws its grid at the owner's zoom, all or none at every zoom, off again further out, lighter as it recedes;
 *   · SHEETS (letter both ways, 11x17, 24x36): the same grid lines and the same trees whether exported zoomed in or zoomed out;
 *   · PDF, "Flatten markups" off and on: the grid and the trees are really inked at 300 dpi. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { decodePng } from "./lib/pngDiff.mjs";
import { convertBuildingToPolygon } from "../src/workspaces/site-planner/lib/footprintEdit.js";
import { GRID_MIN_PPF } from "../src/workspaces/site-planner/lib/buildingGrid.js";

const BASE = (process.argv.slice(2).find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "/tmp/grid-trees-far";
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); c ? pass++ : fail++; };

const P = (x, y) => ({ x, y });
const ID = "zz-gridfar-" + Math.random().toString(36).slice(2, 7);
const B4r = { id: "B4", type: "building", z: 2, cx: -700, cy: 1000, w: 700, h: 400, rot: 0, dock: "single", dockSide: "bottom" };
const B4 = { ...B4r, ...convertBuildingToPolygon(B4r), points: [P(-1050, 800), P(-600, 800), P(-600, 900), P(-350, 900), P(-350, 1200), P(-1050, 1200)] };
const islands = { kind: "spacing", value: 12, ends: true };
const plan = {
  schemaVersion: 12, id: ID, groupId: ID, site: "ZZ-THROWAWAY grid and trees", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: {}, underlay: null,
  parcels: [{ id: "pc1", points: [P(-1700, -1100), P(2100, -1100), P(2100, 1450), P(-1700, 1450)] }],
  els: [
    { id: "B1", type: "building", z: 2, cx: 0, cy: 0, w: 1817, h: 664, rot: -1.5, dock: "cross" },
    { id: "B2", type: "building", z: 2, cx: 1500, cy: 200, w: 260, h: 900, rot: 0, dock: "cross", fill: "#26323f" },
    { id: "B3", type: "building", z: 2, cx: 400, cy: 950, w: 300, h: 180, rot: 30, dock: "single" }, B4,
    { id: "K1", type: "parking", z: 3, cx: -1300, cy: 300, w: 250, h: 450, rot: 0, cfg: { islands } },
    { id: "K2", type: "parking", z: 3, cx: 1000, cy: 1000, w: 500, h: 260, rot: 0, cfg: { islands } },
    { id: "RD", type: "road", z: 4, cx: 1200, cy: 1050, w: 40, h: 700, rot: 30, travelW: 40, pts: [P(1050, 1400), P(1400, 780)], curb: 0.5 },
  ],
};
/* green, not just dark: a trunk that does not shrink with the sheet paints the canopy brown */
/* composes the sheet and reports its grid lines, and where grid lines and trees land in sheet inches */
const composeSheet = async (o) => {
  const c = await window.__plannerExportComposed({ ...o, annotate: false });
  const host = document.createElement("div"); host.style.cssText = "position:fixed;left:0;top:0;visibility:hidden"; host.innerHTML = c.sheetSvg; document.body.appendChild(host);
  const svg = host.querySelector("svg"), vb = svg.viewBox.baseVal, wIn = parseFloat(svg.getAttribute("width")), hIn = parseFloat(svg.getAttribute("height")), inv = svg.getScreenCTM().inverse();
  const inch = (el, x, y) => { const q = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()).matrixTransform(inv); return [((q.x - vb.x) / vb.width) * wIn, ((q.y - vb.y) / vb.height) * hIn]; };
  const grid = {}, pts = [];
  for (const l of host.querySelectorAll('[data-el-id^="B"] line')) {
    if ((l.getAttribute("stroke") || "").toLowerCase() !== "#6b7480") continue;
    const id = l.closest("[data-el-id]").getAttribute("data-el-id"); grid[id] = (grid[id] || 0) + 1;
    const v = (k) => +l.getAttribute(k), f = 0.23; // a point on the line, off the label
    if (id === "B1") pts.push(inch(l, v("x1") + (v("x2") - v("x1")) * f, v("y1") + (v("y2") - v("y1")) * f));
  }
  const trees = [...host.querySelectorAll('[data-testid="park-island-tree"]')].map((t) => { const b = t.getBBox(); return inch(t, b.x + b.width * 0.72, b.y + b.height / 2); });
  host.remove();
  const img = new Image(); img.src = URL.createObjectURL(new Blob([c.sheetSvg], { type: "image/svg+xml" })); await img.decode();
  const k = Math.min(300, Math.sqrt(22e6 / (wIn * hIn))), cv = document.createElement("canvas"); cv.width = Math.round(wIn * k); cv.height = Math.round(hIn * k); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return { grid, pts, trees, wIn, png: cv.toDataURL("image/png").split(",")[1] };
};
function inked(png, r) {
  const { width: W, height: H, data } = decodePng(png), ch = Math.round(data.length / (W * H)), k = W / r.wIn;
  const px = ([x, y], dx = 0, dy = 0) => { const i = ((Math.round(y * k) + dy) * W + Math.round(x * k) + dx) * ch; return [data[i], data[i + 1], data[i + 2]]; };
  const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const line = (p) => { let lo = 255, hi = 0; for (let d = -4; d <= 4; d++) for (const v of [lum(px(p, d, 0)), lum(px(p, 0, d))]) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo >= 12; };
  const tree = (p) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = px(p, a, b); if (c[1] - c[2] >= 25 && c[1] - c[0] >= 4 && lum(c) < 170) return true; } return false; };
  const share = (a, f) => (a.length ? a.filter(f).length / a.length : 0);
  return { grid: share(r.pts, line), trees: share(r.trees, tree) };
}
const pct = (v) => `${Math.round(v * 100)}%`;
const judge = (label, png, r) => { const s = inked(png, r); check(s.grid >= 0.85, `[${label}] column grid lines are inked (${pct(s.grid)})`); check(s.trees >= 0.9, `[${label}] island trees are inked (${pct(s.trees)} of ${r.trees.length})`); };

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {}) });
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, colorScheme: process.argv.includes("--dark") ? "dark" : "light" });
  await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
  if (/127\.0\.0\.1|localhost/.test(BASE)) await ctx.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((r) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); all[r.id] = r; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, plan);
  await page.goto(`${BASE}/#/project/${ID}/site`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("planner-canvas").waitFor({ state: "visible", timeout: 90000 });
  await page.waitForFunction(() => !!window.__plannerView && !!window.__plannerExportComposed, null, { timeout: 30000 });
  await pacedWait(page, 2500);
  await assertMeasurable(page, "verify-grid-and-trees-far");
  console.log("build:", await page.evaluate(async () => { try { return (await (await fetch("/version.json", { cache: "no-store" })).text()).slice(0, 200); } catch { return "n/a"; } }));

  const at = async (ppf) => {
    await page.evaluate((p) => window.__plannerView.centerOn(200, 370, p), ppf); await pacedWait(page, 500);
    return page.evaluate(() => { const n = {}; let op = null; for (const l of document.querySelectorAll('[data-testid="planner-canvas"] [data-el-id^="B"] line')) if ((l.getAttribute("stroke") || "").toLowerCase() === "#6b7480") { const id = l.closest("[data-el-id]").getAttribute("data-el-id"); n[id] = (n[id] || 0) + 1; op = +l.getAttribute("opacity"); } return { n, op }; });
  };
  let last = 1;
  for (const ppf of [0.4, 0.25, 0.18, GRID_MIN_PPF * 1.02]) {
    const g = await at(ppf); await page.screenshot({ path: join(OUT, `screen-${ppf.toFixed(3)}.png`) });
    check(Object.keys(g.n).length === 4, `[screen ${ppf.toFixed(3)}] all four buildings draw the grid (${JSON.stringify(g.n)})`);
    check(g.op <= last, `[screen ${ppf.toFixed(3)}] no heavier than closer in (${g.op.toFixed(2)})`); last = g.op;
  }
  check(Object.keys((await at(GRID_MIN_PPF * 0.95)).n).length === 0, "[screen] just past the floor every grid is off together");

  const seen = {};
  for (const [zoom, ppf] of [["in", 1.2], ["out", 0.05]]) {
    await at(ppf);
    for (const [label, o] of [["letter", { paper: "letter" }], ["letter-portrait", { paper: "letter", orient: "portrait" }], ["tabloid", { paper: "tabloid" }], ["archd", { paper: "archd" }]]) {
      if (zoom === "in" && label === "tabloid") continue;
      const r = await page.evaluate(composeSheet, o), png = Buffer.from(r.png, "base64"); writeFileSync(join(OUT, `${label}-${zoom}.png`), png);
      check(Object.keys(r.grid).length === 4, `[${label}, zoomed ${zoom}] all four buildings print the grid`);
      judge(`${label}, zoomed ${zoom}`, png, r);
      seen[`${label}-${zoom}`] = JSON.stringify([r.grid, r.trees.length]);
    }
  }
  check(new Set(Object.values(seen)).size === 1, `same grid and trees on every sheet from every zoom (${[...new Set(Object.values(seen))].join(" | ")})`);

  await page.evaluate(() => {
    window.__pdfs = [];
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { try { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); } catch (_) {} return real(b); };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
  });
  for (const flatten of [false, true]) {
    await page.getByRole("button", { name: "File ▾" }).click();
    await page.getByRole("button", { name: "Download PDF / pick frame…" }).click(); await pacedWait(page, 600);
    await page.getByRole("button", { name: "Continue ➜" }).click(); await pacedWait(page, 1500);
    const box = page.getByLabel("Flatten markups"); if ((await box.isChecked()) !== flatten) await box.click();
    const geo = await page.evaluate(composeSheet, { paper: "letter" }), before = await page.evaluate(() => window.__pdfs.length);
    await page.getByRole("button", { name: /Download PDF/ }).first().click();
    let pdfs = []; for (let i = 0; i < 240; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
    const tag = flatten ? "pdf-flattened" : "pdf-editable";
    if (pdfs.length <= before) { check(false, `[${tag}] a PDF was produced`); continue; }
    writeFileSync(join(OUT, `${tag}.pdf`), Buffer.from(pdfs[pdfs.length - 1], "base64"));
    execFileSync("pdftoppm", ["-r", "300", "-png", "-singlefile", join(OUT, `${tag}.pdf`), join(OUT, tag)]);
    judge(tag, readFileSync(join(OUT, `${tag}.png`)), geo); await pacedWait(page, 800);
  }
  check(errors.length === 0, `no page error${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
  await page.evaluate((id) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); delete all[id]; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, ID);
} finally { await browser.close(); }
console.log(`\n${pass} passed, ${fail} failed — pictures and PDFs in ${OUT}`);
process.exit(fail ? 1 : 0);
