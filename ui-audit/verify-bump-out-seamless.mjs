#!/usr/bin/env node
/* verify-bump-out-seamless — owner 2026-12-22: the bump-out "should match the rest of the building in terms of its outline, and it should look more
 * seamless. I don't know why it's casting a shadow on the building."
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-bump-out-seamless.mjs [BASE] [--out <dir>] [--dark] [--no-grid]     (planyr.io works signed out)
 *
 * Seeds a THROWAWAY plan (signed out, this browser's storage only) and reads REAL pixels, on the canvas at three zooms and in the downloaded PDF with
 * "Flatten markups" off and on. For every bump-out: the seam carries ONE column line, inked like the building's other column lines (owner 2026-12-29:
 * "you've even eliminated the column line"), and nothing else (no wall, no shadow); with the column grid off it is pure building fill. And
 * the outline along its court-side face weighs the same as the building's own dock wall. Scene: all four corners of a building turned 1.5 degrees with
 * truck courts, a car lot really covering a bump-out at 33 degrees (the `raised` path), a side-docked dark building, a see-through one, a bare one.
 * RED on the build before the fix (seam line + shadow). Exit 1 on any failure. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { decodePng } from "./lib/pngDiff.mjs";
import { dogEarGeom } from "../src/workspaces/site-planner/lib/dogEar.js";
import { computeBuildingGrid, resolveGridSettings } from "../src/workspaces/site-planner/lib/buildingGrid.js";
import { footprintDepth, footprintLength, footprintAxes } from "../src/workspaces/site-planner/lib/dockZones.js";
import { buildingOutlineRing } from "../src/workspaces/site-planner/lib/buildingOutline.js";

const argv = process.argv.slice(2);
const BASE = (argv.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "/tmp/bump-out-seamless";
mkdirSync(OUT, { recursive: true });
let fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); if (!c) fail++; };

const GRID = !argv.includes("--no-grid"), SETTINGS = { showDocks: false, showGrid: GRID, showDims: false };
const N = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const ID = "zz-bump-" + Math.random().toString(36).slice(2, 7);
const w2 = (b, x, y) => { const r = (b.rot * Math.PI) / 180; return { x: b.cx + Math.cos(r) * x - Math.sin(r) * y, y: b.cy + Math.sin(r) * x + Math.cos(r) * y }; };
const bld = (id, cx, cy, w, h, rot, o = {}) => ({ id, type: "building", z: 2, cx, cy, w, h, rot, dock: "cross", noLabel: true, ...o });
const ear = (b, side, sign, z = 6) => { const de = { side, sign, along: 55, proj: 60 }; return { id: `${b.id}-${side}${sign}`, type: "building", z, dock: "none", noFit: true, noLabel: true, attachedTo: b.id, dogEar: de, ...dogEarGeom(b, de) }; };
const kid = (id, type, b, x, y, w, h, z) => { const c = w2(b, x, y); return { id, type, z, cx: c.x, cy: c.y, w, h, rot: b.rot, noLabel: true }; };
const A = bld("A", 0, 0, 900, 400, -1.5), B = bld("B", 1000, 0, 500, 300, 33), C = bld("C", 0, 750, 300, 500, 0, { fill: "#26323f", stroke: "#e8eaed" }), D = bld("D", 600, 750, 400, 260, 315, { fillOpacity: 0.5 }), F = bld("F", 1150, 750, 400, 260, 90);
const ears = [ear(A, "top", -1), ear(A, "top", 1), ear(A, "bottom", -1), ear(A, "bottom", 1), ear(B, "top", -1), ear(C, "left", 1), ear(C, "right", -1), ear(D, "bottom", 1), ear(F, "top", 1)];
const els = [A, B, C, D, F, ...ears,
  kid("A-c1", "paving", A, 0, -270, 790, 140, 3), kid("A-c2", "paving", A, 0, 270, 790, 140, 3),
  kid("B-c", "paving", B, 27.5, -220, 445, 140, 3), kid("B-lot", "parking", B, -340, -100, 200, 400, 4),   // reaches 10 ft over the bump-out
  kid("C-c", "paving", C, -220, -27.5, 140, 445, 3)];
const plan = { schemaVersion: 12, id: ID, groupId: ID, site: "ZZ-THROWAWAY bump-outs", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], underlay: null, settings: SETTINGS,
  parcels: [{ id: "pc1", points: [{ x: -600, y: -500 }, { x: 1500, y: -500 }, { x: 1500, y: 1150 }, { x: -600, y: 1150 }] }], els };

/* read an image at a point given in the plan's feet */
const reader = (png, at) => {
  const { width: W, height: H, data } = decodePng(png), ch = Math.round(data.length / (W * H));
  const rgb = (p) => { const q = at(p), i = (Math.floor(q.y) * W + Math.floor(q.x)) * ch; return [data[i], data[i + 1], data[i + 2]]; };
  return { rgb, seen: (p) => { const q = at(p); return q.x > 4 && q.y > 4 && q.x < W - 4 && q.y < H - 4; } };
};
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
function judge(label, img, ppf, only = null) {
  for (const e of ears) {
    if (only && e.id !== only) continue;
    const b = els.find((x) => x.id === e.attachedTo), [nx, ny] = N[e.dogEar.side], tx = ny ? 1 : 0, ty = ny ? 0 : 1, sg = e.dogEar.sign;
    const half = ny ? b.h / 2 : b.w / 2, len = ny ? b.w : b.h;
    // (u along the wall from the building's middle, v out from the dock face), feet
    const P = (u, v) => w2(b, nx * (half + v) + tx * u, ny * (half + v) + ty * u);
    const uMid = sg * (len / 2 - 20), fill = img.rgb(P(uMid, 30));
    let worst = 0;   // away from the line itself
    for (let v = -9 / ppf - 1.5; v <= 9 / ppf + 1.5; v += 0.25 / ppf) if (!GRID || Math.abs(v) > (label.startsWith("pdf") ? 6 : 2.2) / ppf) worst = Math.max(worst, diff(img.rgb(P(uMid, v)), fill));
    // a column line's ink: the drop from the fill, summed across it; middle of nine crossings. `v` = where the line runs, out from the bump-out's wall
    const column = (v, us) => { const all = us.map((u) => { let q = 0; for (let d = -2.2; d <= 2.2; d += 0.1) q += 0.1 * diff(img.rgb(P(u, v + d / ppf)), fill); return q; }).sort((x, y) => x - y); return all[all.length >> 1]; };
    const near = Array.from({ length: 9 }, (_, i) => sg * (len / 2 - 8 - 4.5 * i)), g = computeBuildingGrid({ length: footprintLength(b), depth: footprintDepth(b), dock: b.dock, grid: resolveGridSettings(b, SETTINGS) });
    const lines = (footprintAxes(b).depth === (ny ? "h" : "w") ? g.depthLines : g.lengthLines).filter((l) => l.role !== "flex").map((l) => (nx + ny > 0 ? l.at - 2 * half : -l.at));   // both ends of the walls are docks here, so lines count from the low edge
    const next = lines.sort((x, y) => y - x)[0];
    // ink across a face = how much darker / lighter than the two grounds beside it, summed over the crossing (pixels)
    const ink = (q) => { const n = 5; const g0 = img.rgb(q(-n / ppf)), ref = b.stroke ? [232, 234, 237] : [51, 48, 43]; let s = 0;
      for (let d = -n; d <= 0; d += 0.1) { const c = img.rgb(q(d / ppf)); s += 0.1 * Math.min(1, diff(c, g0) / Math.max(1, diff(ref, g0))); } return s; };   // the inside half only: what lies outside differs per wall
    const uFace = sg * (len / 2 - 55), wall = [], face = [], cap = [];
    for (const k of [0.32, 0.4, 0.46, 0.55, 0.6]) { wall.push(ink((d) => P(sg * (len / 2 - 55 - 60 * k), d))); face.push(ink((d) => P(uFace - sg * d, 60 * k + 4))); cap.push(ink((d) => P(sg * (len / 2 - 55 * k), 60 + d))); }
    const med = (a) => a.slice().sort((x, y) => x - y)[2], m = [wall, face, cap].map(med);
    // on a 600 dpi raster one line's edge can land a pixel either way (0.12 pt), and a court covers the outer half along the two walls but not the end
    const pdf = label.startsWith("pdf"), even = pdf ? Math.abs(m[0] - m[1]) : Math.max(...m) - Math.min(...m);
    check(worst <= 10, `[${label}] ${e.id}: no wall or shadow at the seam (worst step ${worst})`);
    if (GRID) { const at = column(0, near), ref = column(next, near); check(ref > 4 && at > ref * 0.6 && at < ref * 1.6, `[${label}] ${e.id}: the column line runs across the seam like the next one in (${at.toFixed(0)} against ${ref.toFixed(0)})`); }
    if (!b.fillOpacity) check(even <= (pdf ? 1.2 : 0.45), `[${label}] ${e.id}: outline as heavy as the building's own wall (wall ${m[0].toFixed(2)}, face ${m[1].toFixed(2)}, end ${m[2].toFixed(2)})`);
  }
}

const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync(EXEC) ? { executablePath: EXEC } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, colorScheme: argv.includes("--dark") ? "dark" : "light" });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));   // no map servers: the drawing only
  await page.addInitScript(([id, rec]) => {
    window.__PLANYR_E2E = true;
    if (localStorage.getItem("planarfit:currentSite:v1") !== id) { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec })); localStorage.setItem("planarfit:currentSite:v1", id); }
    const real = URL.createObjectURL.bind(URL); window.__pdfs = [];
    URL.createObjectURL = (b) => { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); return real(b); };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
  }, [ID, plan]);
  await page.goto(`${BASE}/#/project/${ID}/site`);
  await page.locator('[data-el-id="A"]').first().waitFor({ state: "attached", timeout: 60000 });
  await pacedWait(page, 1500);
  await assertMeasurable(page, "verify-bump-out-seamless");
  console.log("served build:", await page.evaluate(() => fetch("/version.json", { cache: "no-store" }).then((r) => r.text()).catch(() => "n/a")).then((t) => t.slice(0, 160)));
  await page.screenshot({ path: join(OUT, "whole.png") });
  const svg = page.getByTestId("planner-canvas"), box = await svg.boundingBox();
  for (const ppf of [0.55, 1.2, 4]) for (const e of ears) {
    const [nx, ny] = N[e.dogEar.side], b = els.find((x) => x.id === e.attachedTo), r = (b.rot * Math.PI) / 180;
    // aim a little inside the bump-out so its seam, its court side and the wall beside it are all in the open part of the canvas
    const aim = { x: e.cx - 20 * (nx * Math.cos(r) - ny * Math.sin(r)), y: e.cy - 20 * (nx * Math.sin(r) + ny * Math.cos(r)) };
    await page.evaluate(([x, y, z]) => window.__plannerView.centerOn(x, y, z), [aim.x, aim.y, ppf]);
    await pacedWait(page, 350);
    const png = await page.screenshot(); writeFileSync(join(OUT, `screen-${ppf}-${e.id}.png`), png);
    // the press target's own box gives the exact feet → pixel map
    const c = await page.evaluate((id) => { const q = document.querySelector(`[data-el-id="${id}"] rect`).getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, e.id);
    judge(`screen ${ppf}`, reader(png, (p) => ({ x: c.x + (p.x - e.cx) * ppf, y: c.y + (p.y - e.cy) * ppf })), ppf, e.id);
  }
  check(!errors.length, `no page errors (${errors.slice(0, 2).join(" | ")})`);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 60); }
  await pacedWait(page, 900);
  for (const flatten of [false, true]) {
    const tag = flatten ? "pdf-flattened" : "pdf-editable";
    await page.getByRole("button", { name: "File ▾" }).click();
    await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
    await page.getByRole("button", { name: "Continue ➜" }).click();
    await page.getByTestId("print-compose").waitFor();
    const cb = page.getByLabel("Flatten markups");
    if ((await cb.isChecked()) !== flatten) await cb.click();
    await pacedWait(page, 800);
    const geo = await page.evaluate(async () => {
      const c = await window.__plannerExportComposed({ paper: "letter", annotate: false });
      const host = document.createElement("div"); host.style.cssText = "position:fixed;left:0;top:0;visibility:hidden"; host.innerHTML = c.sheetSvg; document.body.appendChild(host);
      const s = host.querySelector("svg"), vb = s.viewBox.baseVal, wIn = parseFloat(s.getAttribute("width")), inv = s.getScreenCTM().inverse(), p = host.querySelector('[data-el-id="A"] [data-testid="building-union"]');
      const pts = p ? p.getAttribute("d").slice(1, -1).split("L").map((t) => { const [x, y] = t.split(",").map(Number); const q = new DOMPoint(x, y).matrixTransform(p.getScreenCTM()).matrixTransform(inv); return { x: ((q.x - vb.x) / vb.width) * wIn, y: ((q.y - vb.y) / vb.width) * wIn }; }) : null;
      host.remove(); return pts;
    });
    const before = await page.evaluate(() => window.__pdfs.length);
    await page.getByRole("button", { name: /Download PDF/ }).first().click();
    let pdfs = [];
    for (let i = 0; i < 240; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
    if (pdfs.length <= before) { check(false, `[${tag}] a PDF was produced`); continue; }
    const file = join(OUT, `${tag}.pdf`); writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
    execFileSync("pdftoppm", ["-r", "600", "-png", "-singlefile", file, join(OUT, tag)]);
    if (!geo) { check(false, `[${tag}] the building prints as one outline`); continue; }
    const ring = buildingOutlineRing(A, ears.filter((e) => e.attachedTo === "A")).ring;
    const k = Math.hypot(geo[1].x - geo[0].x, geo[1].y - geo[0].y) / Math.hypot(ring[1].x - ring[0].x, ring[1].y - ring[0].y) * 600;
    judge(tag, reader(readFileSync(join(OUT, `${tag}.png`)), (p) => ({ x: geo[0].x * 600 + (p.x - ring[0].x) * k, y: geo[0].y * 600 + (p.y - ring[0].y) * k })), k);
    const done = page.getByTestId("print-compose"); if (await done.isVisible().catch(() => false)) await page.keyboard.press("Escape");
    await pacedWait(page, 500);
  }
} finally { await browser.close(); }
console.log(fail ? `\n${fail} FAILED` : "\nall passed", "·", OUT);
process.exit(fail ? 1 : 0);
