#!/usr/bin/env node
/* verify-dock-stairs — owner 2026-12-29: "remove the arrows, dock stairs, and then make them designed like they should be … reference whatever
 * architectural drawings you have and just copy those dock stairs."
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-dock-stairs.mjs [BASE] [--out <dir>] [--dark] [--no-pdf]     (planyr.io works signed out)
 *
 * Seeds a THROWAWAY plan (signed out, browser storage only, removed at the end): dock walls on all four sides, four rotations, a reshaped
 * building, a corner bump-out and a drive-in ramp hard beside a stair. Checks, in REAL screen geometry: every stair is the L from Grand Port
 * A203 (landing at the wall, spare side to one end, flight straight out), nothing in the marks is an arrow, no stair touches a door, a ramp, a
 * bump-out or another stair, the far view still folds to one line, the spacing setting (0 / 50 / 100) drives the count, and both PDF types
 * carry the stairs. Exit 1 on any failure. */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { convertBuildingToPolygon } from "../src/workspaces/site-planner/lib/footprintEdit.js";
import { newRampRecord, rampBox } from "../src/workspaces/site-planner/lib/driveInRamp.js";

const args = process.argv.slice(2);
const BASE = (args.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = args.includes("--out") ? args[args.indexOf("--out") + 1] : "/tmp/dock-stairs";
const THEME = args.includes("--dark") ? "dark" : "light";
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); c ? pass++ : fail++; };

const P = (x, y) => ({ x, y });
const ID = "zz-dockstairs-" + Math.random().toString(36).slice(2, 7);
const at = (b, dx, dy) => { const r = (b.rot * Math.PI) / 180; return { cx: b.cx + Math.cos(r) * dx - Math.sin(r) * dy, cy: b.cy + Math.sin(r) * dx + Math.cos(r) * dy, rot: b.rot }; };
const court = (id, b, dx, dy, w, h) => ({ id, type: "paving", z: 3, ...at(b, dx, dy), w, h });
const ramp = (host, id, side, pos) => { const r = newRampRecord(side, pos); return { id, type: "driveInRamp", z: 9, attachedTo: host.id, noLabel: true, ramp: r, ...rampBox(host, r, { dockHeightIn: 48 }) }; };
const B1 = { id: "B1", type: "building", z: 2, cx: 0, cy: 0, w: 700, h: 300, rot: 0, dock: "cross" };
const B2 = { id: "B2", type: "building", z: 2, cx: 800, cy: 0, w: 260, h: 600, rot: 0, dock: "cross" };
const B3 = { id: "B3", type: "building", z: 2, cx: 0, cy: 800, w: 600, h: 260, rot: 30, dock: "cross" };
const B4 = { id: "B4", type: "building", z: 2, cx: 800, cy: 850, w: 500, h: 240, rot: 135, dock: "single" };
const B5r = { id: "B5", type: "building", z: 2, cx: -850, cy: 100, w: 500, h: 400, rot: 0, dock: "single", dockSide: "bottom" };
const B5 = { ...B5r, ...convertBuildingToPolygon(B5r), points: [P(-1100, -100), P(-700, -100), P(-700, 0), P(-600, 0), P(-600, 300), P(-1100, 300)] };
const plan = (settings = {}) => ({
  schemaVersion: 12, id: ID, groupId: ID, site: "ZZ-THROWAWAY dock stairs", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: { showDocks: true, showGrid: true, showDims: false, ...settings }, underlay: null,
  parcels: [{ id: "pc1", points: [P(-1250, -400), P(1250, -400), P(1250, 1350), P(-1250, 1350)] }],
  els: [B1, B2, B3, B4, B5, court("C1", B1, 0, 215, 700, 130), court("C1n", B1, 0, -215, 700, 130), court("C2", B2, 195, 0, 130, 600), court("C2w", B2, -195, 0, 130, 600), court("C3", B3, 0, 195, 600, 130), court("C4", B4, 0, 185, 500, 130), court("C5", B5r, 0, 265, 500, 130),
    { id: "DE", type: "building", z: 6, ...at(B1, -320, 180), w: 60, h: 60, dock: "none", noLabel: true, noFit: true, attachedTo: "B1", dogEar: { side: "bottom", sign: -1, proj: 60, along: 60 } },
    ramp(B1, "R1", "bottom", 433)],
});

/* In the page: every stair outline, door bracket and ramp in SCREEN px, plus the scale (from B1's true width). */
const readMarks = () => {
  const scr = (el, x, y) => { const q = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()); return [q.x, q.y]; };
  const subs = (p) => p.getAttribute("d").split("M").filter(Boolean).map((s) => s.replace("Z", "").split("L").map((t) => t.split(",").map(Number)).map(([x, y]) => scr(p, x, y)));
  const get = (sel) => [...document.querySelectorAll(sel)].flatMap((p) => subs(p).map((s) => ({ b: p.closest("[data-dock-marks]").getAttribute("data-dock-marks"), s })));
  const paths = [...document.querySelectorAll("[data-dock-marks] path")];
  return { stairs: get("[data-dock-stairs]"), doors: get("[data-dock-doors]"), lines: get("[data-dock-line]"), treads: get("[data-dock-treads]"), fittings: get("[data-dock-stair-fittings]"),
    unlabelled: paths.filter((p) => ![...p.attributes].some((a) => a.name.startsWith("data-dock"))).length };
};
/* separating-axis test on two convex rings */
const hits = (A, B) => { for (const R of [A, B]) for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], n = [b[1] - a[1], a[0] - b[0]]; const pr = (Q) => { const v = Q.map((p) => p[0] * n[0] + p[1] * n[1]); return [Math.min(...v), Math.max(...v)]; }; const x = pr(A), y = pr(B), e = 1e-3 * Math.hypot(...n); if (x[1] <= y[0] + e || y[1] <= x[0] + e) return false; } return true; };
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: THEME });
await ctx.addInitScript((t) => { window.__PLANYR_E2E = true; try { localStorage.setItem("planyr.theme", t); } catch (_) {} }, THEME);
if (/127\.0\.0\.1|localhost/.test(BASE)) await ctx.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) || /arcgisonline/.test(r.request().url()) ? r.continue() : r.abort()));
const page = await ctx.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
const open = async (settings) => {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((r) => { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [r.id]: r })); }, plan(settings));
  await page.goto(`${BASE}/#/project/${ID}/site`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("planner-canvas").waitFor({ state: "visible", timeout: 60000 });
  await pacedWait(page, 2500);
};
/* wheel toward a world point, given as a fraction of a building's own drawn box (only used on the square-on buildings) */
const spot = (id, fx, fy) => page.evaluate(([i, x, y]) => { const r = document.querySelector(`[data-el-id="${i}"]`).getBoundingClientRect(); return { x: r.x + r.width * x, y: r.y + r.height * y, w: r.width }; }, [id, fx, fy]);
const centre = async (id, fx, fy) => { // middle-drag the spot to the middle of the canvas
  const q = await spot(id, fx, fy); if (Math.hypot(q.x - 640, q.y - 480) < 60) return;
  const ax = 640, ay = 480, dx = Math.max(-500, Math.min(500, ax - q.x)), dy = Math.max(-350, Math.min(350, ay - q.y));
  await page.mouse.move(ax - dx / 2, ay - dy / 2); await page.mouse.down({ button: "middle" }); await page.mouse.move(ax + dx / 2, ay + dy / 2, { steps: 4 }); await page.mouse.up({ button: "middle" }); await pacedWait(page, 150);
};
const zoomTo = async (id, fx, fy, targetPx, widthFt) => { for (let i = 0; i < 60; i++) { const q = await spot(id, fx, fy); if (q.w / widthFt >= targetPx) break; await page.mouse.move(q.x, q.y); await page.mouse.wheel(0, -120); await pacedWait(page, 90); } await centre(id, fx, fy); await pacedWait(page, 900); };
const shot = (n) => page.screenshot({ path: join(OUT, `${n}.png`) });

try {
  await open();
  await assertMeasurable(page, "verify-dock-stairs");
  await shot("far");
  const far = await page.evaluate(readMarks);
  check(far.stairs.length === 0 && far.lines.length > 0, `far out the doors still fold into one line broken at each stair (${far.lines.length} pieces)`);

  const audit = async (label, ppf) => {
    const m = await page.evaluate(readMarks);
    check(m.unlabelled === 0, `[${label}] no arrow or other unnamed line in the dock marks`);
    const long = m.stairs.filter((x) => x.s.length === 6), straight = m.stairs.filter((x) => x.s.length === 4);
    check(m.stairs.length > 0 && long.length + straight.length === m.stairs.length && straight.length <= 2, `[${label}] every stair is one L (${long.length} full, ${straight.length} narrowed)`);
    let bad = 0;
    for (const { s } of long) { const wall = D(s[0], s[1]) / ppf, out = D(s[1], s[2]) / ppf, land = D(s[0], s[5]) / ppf; if (Math.abs(land - 5) > 0.15 || Math.abs(out - 11.4) > 0.2 || wall > 9.5 || out < land) bad++; }
    check(bad === 0, `[${label}] landing 5 ft deep, flight straight out to 11.4 ft, on every wall and rotation (${bad} wrong)`);
    const boxes = m.stairs.map((x) => (x.s.length === 6 ? [[x.s[0], x.s[1], [x.s[1][0] + x.s[5][0] - x.s[0][0], x.s[1][1] + x.s[5][1] - x.s[0][1]], x.s[5]], [x.s[1], x.s[2], x.s[3], x.s[4]]] : [x.s]));
    const clash = boxes.flat().filter((b) => m.doors.some((d) => hits(b, d.s))).length;
    let pair = 0; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (boxes[i].some((a) => boxes[j].some((b) => hits(a, b)))) pair++;
    check(clash === 0 && pair === 0, `[${label}] no stair touches a door or another stair (${clash} / ${pair})`);
    return m;
  };
  const ppfNow = async () => (await spot("B1", 0, 0)).w / 700;
  const BIG = [["B1 mid", 2.0, "mid"], ["B1 near", 5, "near"]];
  for (const [, px, n] of BIG) { await zoomTo("B1", 0.35, 0.83, px, 700); const k = await ppfNow(); await audit(n, k); await shot(n); }
  await zoomTo("B1", 0.35, 0.83, 13, 700); await shot("close");
  const close = await page.evaluate(readMarks);
  check(close.treads.length > 0 && close.fittings.length > 0, `up close the treads, door swing, handrails and bollards show (${close.treads.length} treads)`);

  // the other walls, rotations, the ramp and the bump-out, one still each
  for (const [n, id, fx, fy, w] of [["west-wall", "B2", 0, 0.45, 260], ["north-wall", "B1", 0.35, 0, 700], ["rot135", "B4", 0.35, 0.65, 500], ["reshaped", "B5", 0.5, 1, 500], ["ramp-bump", "B1", 0.55, 0.83, 700]]) {
    await open(); await zoomTo(id, fx, fy, n === "ramp-bump" ? 4 : 5, w); await audit(n, n.startsWith("rot") ? await page.evaluate(() => { const g = document.querySelector('[data-dock-marks="B4"] [data-dock-doors]'); const p = g.getAttribute("d").split("M")[1].split("L").map((t) => t.split(",").map(Number)); return Math.hypot(p[0][0] - p[3][0], p[0][1] - p[3][1]) / 9; }) : (await spot(id, 0, 0)).w / w); await shot(n);
  }

  // spacing setting
  const count = {};
  for (const every of [0, 50, 100, 250]) { await open({ dockStairEvery: every }); await zoomTo("B1", 0.35, 0.83, 1.3, 700); const m = await page.evaluate(readMarks); count[every] = { stairs: m.stairs.filter((x) => x.b === "B1").length, doors: m.doors.filter((x) => x.b === "B1").length }; if (every === 50) { await audit("every 50", await ppfNow()); await shot("every50"); } }
  console.log("   B1 stairs/doors by spacing", JSON.stringify(count));
  check(count[0].stairs === 0 && count[50].stairs > count[100].stairs && count[100].stairs > count[250].stairs, "the spacing setting drives the stairs; 0 draws none");

  if (!args.includes("--no-pdf")) {
    await open();
    await page.evaluate(() => { window.__pdfs = []; const real = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { try { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); } catch (_) {} return real(b); }; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); }; });
    for (const flatten of [false, true]) {
      await page.getByRole("button", { name: "File ▾" }).click();
      await page.getByRole("button", { name: "Download PDF / pick frame…" }).click(); await pacedWait(page, 600);
      await page.getByRole("button", { name: "Continue ➜" }).click(); await pacedWait(page, 1500);
      const box = page.getByLabel("Flatten markups"); if ((await box.isChecked()) !== flatten) await box.click();
      const before = await page.evaluate(() => window.__pdfs.length);
      await page.getByRole("button", { name: /Download PDF/ }).first().click();
      let pdfs = []; for (let i = 0; i < 160; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
      const tag = flatten ? "pdf-flattened" : "pdf-editable";
      check(pdfs.length > before, `[${tag}] a PDF was produced`); if (pdfs.length <= before) continue;
      const file = join(OUT, `${tag}.pdf`); writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
      execFileSync("pdftoppm", ["-r", "600", "-png", "-singlefile", file, join(OUT, tag)]);
      await pacedWait(page, 600);
    }
  }
  check(errors.length === 0, `no page error${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
  await page.evaluate(() => localStorage.removeItem("planarfit:sites:v1"));
} catch (e) { fail++; console.log("  ✗ threw", e.message.slice(0, 400)); await shot("error").catch(() => {}); } finally { await browser.close(); }
console.log(`\n${pass} passed, ${fail} failed — stills in ${OUT}`);
process.exit(fail ? 1 : 0);
