#!/usr/bin/env node
/* verify-print-dock-doors — owner report 2026-12-22: "we're not showing doors on print, like when we print."
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-print-dock-doors.mjs [BASE] [--out <dir>]     (default http://127.0.0.1:4173; planyr.io works signed out)
 *
 * Cause: a print judged its door marks on the SCREEN's zoom tiers, so a whole-site Letter sheet folded every door into one hairline lying
 * on the building's outline. Seeds a THROWAWAY plan (signed out, browser storage only, removed at the end): a 1,885 ft cross-dock turned a
 * degree and a half, a dark building docked left and right, a blue building at 30 degrees with a corner bump-out, a reshaped building, two
 * drive-in ramps and a drive-in door on an end wall. For every sheet it samples the REAL pixels at 300 dpi:
 *   · ink on each door bracket AND a clear gap to the next door, or a pale door face, (so a long wall reads as doors, never one solid band);
 *   · on planyr.io (or locally with --aerial) two dock walls have no truck court, so their doors must read over the aerial photo;
 *   · every sheet carries the same number of doors, exported zoomed in or zoomed out;
 *   · a sheet too small to hold single doors falls back to one line, clear of the wall and broken at each stair;
 *   · the drive-in door marker stands clear of its wall;
 *   · the downloaded PDF, "Flatten markups" OFF and ON, has the doors at the same places.
 * Exit 1 on any failure. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { decodePng } from "./lib/pngDiff.mjs";
import { convertBuildingToPolygon } from "../src/workspaces/site-planner/lib/footprintEdit.js";
import { newRampRecord, rampBox } from "../src/workspaces/site-planner/lib/driveInRamp.js";

const BASE = (process.argv.slice(2).find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "/tmp/print-dock-doors";
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); c ? pass++ : fail++; };

const P = (x, y) => ({ x, y });
const ID = "zz-dockprint-" + Math.random().toString(36).slice(2, 7);
const ramp = (host, id, side, at, marker = false) => { const r = newRampRecord(side, at); return { id, type: "driveInRamp", z: 9, attachedTo: host.id, noLabel: true, ramp: r, ...rampBox(host, r, { marker, dockHeightIn: 48 }) }; };
const at = (b, dx, dy) => { const r = (b.rot * Math.PI) / 180; return { cx: b.cx + Math.cos(r) * dx - Math.sin(r) * dy, cy: b.cy + Math.sin(r) * dx + Math.cos(r) * dy, rot: b.rot }; };
const court = (id, b, dy, h = 140) => ({ id, type: "paving", z: 3, ...at(b, 0, dy), w: b.w, h });
const B1 = { id: "B1", type: "building", z: 2, cx: 0, cy: 0, w: 1885, h: 640, rot: -1.5, dock: "cross" };
const B2 = { id: "B2", type: "building", z: 2, cx: 1500, cy: 200, w: 260, h: 900, rot: 0, dock: "cross", fill: "#26323f" };
const B3 = { id: "B3", type: "building", z: 2, cx: 300, cy: 950, w: 700, h: 260, rot: 30, dock: "single", fill: "#1d4ed8" };
const B4r = { id: "B4", type: "building", z: 2, cx: -800, cy: 900, w: 700, h: 400, rot: 0, dock: "single", dockSide: "bottom" };
const B4 = { ...B4r, ...convertBuildingToPolygon(B4r), points: [P(-1150, 700), P(-700, 700), P(-700, 800), P(-450, 800), P(-450, 1100), P(-1150, 1100)] };
const plan = {
  schemaVersion: 12, id: ID, groupId: ID, site: "ZZ-THROWAWAY dock doors print", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: {}, underlay: null,
  parcels: [{ id: "pc1", points: [P(-1250, -700), P(1900, -700), P(1900, 1350), P(-1250, 1350)] }],
  els: [B1, B2, B3, B4, court("C1", B1, 390), court("C2", B1, -390), court("C3", B3, 200),
    { id: "C4", type: "paving", z: 3, cx: 1695, cy: 200, w: 130, h: 900, rot: 0 },
    { id: "DE", type: "building", z: 6, ...at(B3, -320, 160), w: 60, h: 60, dock: "none", noLabel: true, noFit: true, attachedTo: "B3", dogEar: { side: "bottom", sign: -1, proj: 60, along: 60 } },
    ramp(B1, "R1", "bottom", 300), ramp(B2, "R2", "right", 300), ramp(B1, "R3", "left", 200, true)],
};

/* Runs in the page: compose the sheet, rasterise it at 300 dpi, and report where every door and gap lands in sheet inches. */
const composeSheet = async (o) => {
  const c = await window.__plannerExportComposed({ ...o, annotate: false });
  const host = document.createElement("div"); host.style.cssText = "position:fixed;left:0;top:0;visibility:hidden"; host.innerHTML = c.sheetSvg; document.body.appendChild(host);
  const svg = host.querySelector("svg"), vb = svg.viewBox.baseVal, wIn = parseFloat(svg.getAttribute("width")), hIn = parseFloat(svg.getAttribute("height"));
  const inv = svg.getScreenCTM().inverse();
  const inch = (el, x, y) => { const q = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()).matrixTransform(inv); return [((q.x - vb.x) / vb.width) * wIn, ((q.y - vb.y) / vb.height) * hIn]; };
  const subs = (el) => el.getAttribute("d").split("M").filter(Boolean).map((s) => s.replace("Z", "").split("L").map((p) => p.split(",").map(Number)).map(([x, y]) => inch(el, x, y)));
  const walls = [];
  for (const g of host.querySelectorAll("[data-dock-marks]")) for (const p of g.querySelectorAll("[data-dock-doors],[data-dock-line]"))
    walls.push({ b: g.getAttribute("data-dock-marks"), kind: p.hasAttribute("data-dock-line") ? "line" : "doors", subs: subs(p) });
  const mk = host.querySelector('[data-ramp-marker] polygon');
  const marker = mk ? mk.getAttribute("points").split(" ").map((p) => p.split(",").map(Number)).map(([x, y]) => inch(mk, x, y)) : null;
  host.remove();
  const img = new Image(); img.src = URL.createObjectURL(new Blob([c.sheetSvg], { type: "image/svg+xml" })); await img.decode();
  const k = Math.min(300, Math.sqrt(22e6 / (wIn * hIn)));   // the app's own print resolution, page-size cap included
  const cv = document.createElement("canvas"); cv.width = Math.round(wIn * k); cv.height = Math.round(hIn * k); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return { walls, marker, wIn, png: cv.toDataURL("image/png").split(",")[1] };
};
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/* share of neighbouring door pairs whose two brackets carry ink with a lighter gap between them */
function readable(png, r) {
  const { width: W, height: H, data } = decodePng(png), ch = Math.round(data.length / (W * H)), k = W / r.wIn;
  const lum = ([x, y]) => { const i = (Math.round(y * k - 0.5) * W + Math.round(x * k - 0.5)) * ch; return 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]; };
  const near = (p, f) => { let v = lum(p); for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) v = f(v, lum([p[0] + dx / k, p[1] + dy / k])); return v; };
  return r.walls.filter((w) => w.kind === "doors").map((w) => {
    let ok = 0, n = 0;
    for (let i = 1; i < w.subs.length; i++) {
      const a = w.subs[i - 1], b = w.subs[i];
      const ink = near(mid(a[1], a[2]), Math.min), gap = near(mid(a[2], b[1]), Math.max), door = near(mid(mid(a[0], a[3]), mid(a[1], a[2])), Math.max);
      n++; if (Math.max(gap, door) - ink >= 50) ok++;   // over a dark aerial the gap is dark, so the pale door itself is what reads
    }
    return { b: w.b, doors: w.subs.length, share: n ? ok / n : 0 };
  });
}
const judge = (label, png, r) => {
  const w = readable(png, r);
  check(w.length === 6, `[${label}] every dock wall prints single doors (${w.length} of 6: ${w.map((x) => `${x.b} ${x.doors}`).join(", ")})`);
  // a dimension, a label or the buildings table may sit over a few doors
  const poor = w.filter((x) => x.share < 0.8);
  check(w.length > 0 && !poor.length, `[${label}] doors read one by one, never a solid band (worst wall ${Math.round(100 * Math.min(1, ...w.map((x) => x.share)))}% clear)${poor.length ? ` — POOR: ${poor.map((x) => x.b).join(", ")}` : ""}`);
  return w.map((x) => x.doors).join(",");
};

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.PW_CHROME || existsSync("/opt/pw-browsers/chromium") ? { executablePath: process.env.PW_CHROME || "/opt/pw-browsers/chromium" } : {}) });
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, colorScheme: process.argv.includes("--dark") ? "dark" : "light" });
  await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
  if (/127\.0\.0\.1|localhost/.test(BASE)) await ctx.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) || (process.argv.includes("--aerial") && /arcgisonline/.test(r.request().url())) ? r.continue() : r.abort()));
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((r) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); all[r.id] = r; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, plan);
  await page.goto(`${BASE}/#/project/${ID}/site`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("planner-canvas").waitFor({ state: "visible", timeout: 90000 });
  await pacedWait(page, 3500);
  await assertMeasurable(page, "verify-print-dock-doors");
  console.log("build:", await page.evaluate(async () => { try { return (await (await fetch("/version.json", { cache: "no-store" })).text()).slice(0, 200); } catch { return "n/a"; } }));
  await page.screenshot({ path: join(OUT, "screen.png") });

  const sheet = async (label, o) => {
    const r = await page.evaluate(composeSheet, o);
    const png = Buffer.from(r.png, "base64"); writeFileSync(join(OUT, `${label}.png`), png);
    return { r, png };
  };
  const counts = {}; let letter = null;
  for (const [label, o] of [["letter", { paper: "letter" }], ["letter-portrait", { paper: "letter", orient: "portrait" }], ["tabloid", { paper: "tabloid" }], ["archc", { paper: "archc" }], ["archd", { paper: "archd" }]]) {
    const s = await sheet(label, o); if (label === "letter") letter = s.r;
    if (label === "letter-portrait") { // the smallest scale here: single doors or the fallback line, but never nothing
      check(s.r.walls.length === 6, `[${label}] every dock wall carries a mark (${s.r.walls.map((w) => w.kind).join(",")})`);
      if (s.r.walls.every((w) => w.kind === "line")) continue;
    }
    counts[label] = judge(label, s.png, s.r);
    const m = s.r.marker;
    check(!!m && dist(m[1], m[2]) * 72 >= 1.35, `[${label}] the drive-in door marker stands clear of its wall (${m ? (dist(m[1], m[2]) * 72).toFixed(2) : "none"} pt)`);
  }
  // so small that single doors cannot fit: one line, off the wall, broken at the stairs
  const tiny = await sheet("tiny", { page: { w: 550, h: 425, wIn: 5.5, hIn: 4.25 } });
  check(tiny.r.walls.length === 6 && tiny.r.walls.every((w) => w.kind === "line" && w.subs.length >= 3), `[tiny] too small for single doors: one line per wall, broken at the stairs (${tiny.r.walls.map((w) => `${w.b} ${w.kind} ${w.subs.length}`).join(", ")})`);

  // ---- exported while zoomed out: the sheet must not follow the screen's zoom
  const cv = await page.getByTestId("planner-canvas").boundingBox();
  await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2);
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 100); }
  await pacedWait(page, 1000);
  const zo = await sheet("letter-zoomedout", { paper: "letter" });
  counts.zoomedout = judge("letter-zoomedout", zo.png, zo.r);
  check(new Set(Object.values(counts)).size === 1, `the same doors print on every sheet and from every zoom (${JSON.stringify(counts)})`);

  // ---- the real downloads
  await page.evaluate(() => {
    window.__pdfs = [];
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { try { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); } catch (_) {} return real(b); };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
  });
  for (const flatten of [false, true]) {
    await page.getByRole("button", { name: "File ▾" }).click();
    await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
    await pacedWait(page, 600);
    await page.getByRole("button", { name: "Continue ➜" }).click();
    await pacedWait(page, 1500);
    const box = page.getByLabel("Flatten markups");
    if ((await box.isChecked()) !== flatten) await box.click();
    // the sheet as THIS dialog frames it (its own crop and settings), for the sample points
    const geo = await page.evaluate(composeSheet, { paper: "letter" });
    const before = await page.evaluate(() => window.__pdfs.length);
    await page.getByRole("button", { name: /Download PDF/ }).first().click();
    let pdfs = [];
    for (let i = 0; i < 240; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
    const tag = flatten ? "pdf-flattened" : "pdf-editable";
    if (pdfs.length <= before) { check(false, `[${tag}] a PDF was produced`); continue; }
    const file = join(OUT, `${tag}.pdf`); writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
    execFileSync("pdftoppm", ["-r", "300", "-png", "-singlefile", file, join(OUT, tag)]);
    judge(tag, readFileSync(join(OUT, `${tag}.png`)), geo);
    await pacedWait(page, 800);
  }
  check(letter !== null && errors.length === 0, `no page error${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
  await page.evaluate((id) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); delete all[id]; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, ID);
} finally { await browser.close(); }
console.log(`\n${pass} passed, ${fail} failed — sheets and PDFs in ${OUT}`);
process.exit(fail ? 1 : 0);
