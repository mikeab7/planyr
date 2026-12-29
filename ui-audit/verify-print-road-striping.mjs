#!/usr/bin/env node
/* verify-print-road-striping — owner report 2026-12-22 (his Goose Creek sheet): "when we print, the striping on streets gets too thin, or like too
 * finely spaced … the striping collides on like printed exhibits too".
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-print-road-striping.mjs [BASE] [--out <dir>] [--quick] [--deg n] [--zoom near|far]     (default http://127.0.0.1:4173; planyr.io works signed out)
 *
 * Seeds a THROWAWAY local plan (signed out, browser storage only, removed at the end): a divided boulevard with a square and a slanted side road, two side
 * roads opposite each other, a curve, a 5-lane road, a road crossing another, a drive into car parking and one into a truck court, turned by 0 and 27 degrees.
 * For several papers and scales, with "Flatten markups" OFF and ON, from a working zoom and from far out, it downloads the REAL PDF, rasterises it and reads
 * the lane-line white along known lines in feet (four magenta squares on the plan give the feet → page transform):
 *   · OPEN ROAD (known-good arm): white IS there, and one dash plus gap is the physical length `lanePrintStyle` promises, never dots;
 *   · MOUTHS: no white at all across each opening, along both the side road's axis and the boulevard's lane lines.
 * Exit 1 on any failure. Needs `pdftoppm`. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { decodePng } from "./lib/pngDiff.mjs";

const BASE = (process.argv.slice(2).find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "/tmp/print-road-striping";
const QUICK = process.argv.includes("--quick");
const DEG = process.argv.includes("--deg") ? Number(process.argv[process.argv.indexOf("--deg") + 1]) : null, ZOOM = process.argv.includes("--zoom") ? process.argv[process.argv.indexOf("--zoom") + 1] : null;   // one shard, so shards can run side by side
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); c ? pass++ : fail++; };
const T = (w) => ({ type: "travel", w }), BLVD = [T(12), T(12), { type: "median", w: 20 }, T(12), T(12)], TWO = [T(15), T(15)], FIVE = [T(12), T(12), { type: "turnLane", w: 14 }, T(12), T(12)];

function makePlan(deg) {
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  const P = (x, y) => ({ x: x * co - y * si, y: x * si + y * co });
  const road = (id, pts, bands, o = {}) => ({ id, type: "road", z: 1, pts: pts.map(([x, y]) => P(x, y)), vtx: pts.map(() => ({})), travelW: bands.reduce((s, b) => s + b.w, 0), curb: 0.5, roadClass: "local", cx: 0, cy: 0, w: 10, h: 10, rot: 0, xsection: { bands }, ...o });
  const rect = (id, type, cx, cy, w, h, o = {}) => ({ id, type, z: 5, ...(({ x, y }) => ({ cx: x, cy: y }))(P(cx, cy)), w, h, rot: deg, ...o });
  const id = `zz-stripe-${deg}-${Math.random().toString(36).slice(2, 7)}`;
  const marks = [[-900, -900], [900, -900], [-900, 900], [900, 900]];
  return {
    P, marks,
    rec: {
      schemaVersion: 12, id, groupId: id, site: "ZZ-THROWAWAY road striping", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
      origin: { lat: 29.79, lon: -94.98 }, county: "harris", measures: [], callouts: [], sheetOverlays: [], settings: { showDims: false }, underlay: null,
      markups: marks.map(([x, y], i) => { const c = P(x, y); return { id: `MK${i}`, kind: "polygon", pts: [[-12, -12], [12, -12], [12, 12], [-12, 12]].map(([a, b]) => ({ x: c.x + a, y: c.y + b })), stroke: "#ff00ff", fill: "#ff00ff", fillOpacity: 1, weight: 1 }; }),
      parcels: [{ id: "pc1", points: [P(-1000, -1000), P(1000, -1000), P(1000, 1000), P(-1000, 1000)] }],
      els: [
        road("BLVD", [[-700, -950], [-700, -500], [-700, 0], [-700, 500], [-700, 950]], BLVD),
        road("SQ", [[-700, -500], [-300, -500]], TWO),
        road("SLANT", [[-700, 0], [-400, 160], [-200, 160]], TWO),
        road("OPPA", [[-700, 500], [-300, 500]], TWO),
        road("OPPB", [[-700, 500], [-950, 500]], TWO),
        road("FIVE", [[100, -950], [100, -500], [100, 100]], FIVE),
        road("XROAD", [[-150, -250], [450, -250]], TWO, { z: 2 }),
        road("BIGCURVE", [[250, -900], [700, -900], [700, -450]], TWO, { vtx: [{}, { radius: 250, treatment: "arc" }, {}] }),
        road("X1", [[-600, -750], [-420, -750], [-200, -750]], TWO), road("X2", [[-420, -920], [-420, -750], [-420, -600]], TWO),   // two roads crossing at a shared point
        road("Y1", [[300, 50], [450, 50]], TWO), road("Y2", [[620, 50], [450, 50]], TWO), road("Y3", [[450, 220], [450, 50]], TWO),   // three road ends meeting at one point
        rect("PARK", "parking", 100, 500, 500, 183),
        road("TOPARK", [[100, 850], [100, 591.5]], TWO, { driveTee: { kind: "parking", flare: 0, returnR: 15, targetId: "PARK" } }),
        rect("COURT", "paving", 700, 400, 400, 140),
        road("TOCOURT", [[700, 850], [700, 470]], TWO, { driveTee: { kind: "truckcourt", flare: 0, returnR: 24, targetId: "COURT" } }),
      ],
    },
  };
}
// probes in the un-turned plan's feet: `open` = a clear run of a dashed line, `shut` = an opening a line must not cross
const OPEN = [["boulevard lane line", [-722, -340], [-722, -160]], ["boulevard lane line, other side", [-678, 640], [-678, 860]], ["side road centre", [-560, -500], [-340, -500]], ["turn-lane line", [93, -880], [93, -640]], ["curved road's end", [300, -900], [430, -900]], ["drive to parking", [100, 830], [100, 640]], ["drive to truck court", [700, 830], [700, 540]]];
const SHUT = [["square side road over the boulevard", [-730, -500], [-668, -500]], ["boulevard lane at the square mouth", [-678, -512], [-678, -488]], ["boulevard far lane at the square mouth", [-722, -512], [-722, -488]],
  ["slanted side road over the boulevard", [-712, -6], [-670, 16]], ["boulevard lane at the slanted mouth", [-678, 0], [-678, 24]], ["boulevard far lane at the slanted mouth", [-722, -8], [-722, 16]],
  ["two opposite side roads", [-730, 500], [-670, 500]], ["three road ends, across", [438, 50], [462, 50]], ["three road ends, stem", [450, 50], [450, 62]], ["drive stops at the parking", [100, 588], [100, 560]], ["drive stops at the truck court", [700, 466], [700, 440]]];

const { lanePrintStyle, sheetPt } = await import("../src/workspaces/site-planner/lib/exportStyle.js");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.PW_CHROME || existsSync("/opt/pw-browsers/chromium") ? { executablePath: process.env.PW_CHROME || "/opt/pw-browsers/chromium" } : {}) });
const PAPERS = QUICK ? [["11", "0"]] : [["8.5", "0"], ["11", "0"], ["24", "0"], ["24", "150"]];
try {
  for (const deg of DEG != null ? [DEG] : QUICK ? [0] : [0, 27]) {
    const { P, marks, rec } = makePlan(deg);
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
    if (/127\.0\.0\.1|localhost/.test(BASE)) await ctx.route(/^https?:\/\//, (q) => (q.request().url().startsWith(BASE) ? q.continue() : q.abort()));
    const page = await ctx.newPage();
    const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.dismiss().catch(() => {}));
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate((q) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); all[q.id] = q; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, rec);
    await page.goto(`${BASE}/#/project/${rec.id}/site`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.getByTestId("planner-canvas").waitFor({ state: "visible", timeout: 90000 });
    await pacedWait(page, 3500);
    await assertMeasurable(page, "verify-print-road-striping");
    await page.screenshot({ path: join(OUT, `screen-${deg}.png`) });
    await page.evaluate(() => {
      window.__pdfs = [];
      const real = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { try { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); } catch (_) {} return real(b); };
      const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
    });
    const cv = await page.getByTestId("planner-canvas").boundingBox();
    for (const zoom of ZOOM ? [ZOOM] : QUICK ? ["far"] : ["near", "far"]) {
      if (zoom === "far") { await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2); for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 100); } await pacedWait(page, 1200); }
      for (const [paper, scale] of PAPERS) for (const flatten of [false, true]) {
        const tag = `${deg}deg-${zoom}-${paper}in-${scale === "0" ? "fit" : scale}-${flatten ? "flat" : "editable"}`;
        await page.getByRole("button", { name: "File ▾" }).click();
        await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
        await pacedWait(page, 500);
        await page.getByRole("button", { name: "Continue ➜" }).click();
        await pacedWait(page, 1200);
        await page.getByRole("button", { name: new RegExp(`^${paper.replace(".", "\\.")}[ ″"]*[×x]`) }).first().click();
        await page.locator("select[aria-label=Scale]").selectOption(scale);
        const box = page.getByLabel("Flatten markups");
        if ((await box.isChecked()) !== flatten) await box.click();
        const before = await page.evaluate(() => window.__pdfs.length);
        await page.getByRole("button", { name: /Download PDF/ }).first().click();
        let pdfs = [];
        for (let i = 0; i < 240; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
        if (pdfs.length <= before) { check(false, `[${tag}] a PDF was produced`); continue; }
        const file = join(OUT, `${tag}.pdf`), dpi = paper === "24" ? 200 : 300;
        writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
        execFileSync("pdftoppm", ["-r", String(dpi), "-png", "-singlefile", file, join(OUT, tag)]);
        judge(tag, join(OUT, `${tag}.png`), dpi, P, marks);
        await pacedWait(page, 600);
      }
    }
    check(errors.length === 0, `[${deg}deg] no page error${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
    await page.evaluate((id) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); delete all[id]; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, rec.id);
    await ctx.close();
  }
} finally { await browser.close(); }

function judge(tag, png, dpi, P, marks) {
  const { width: W, height: H, data } = decodePng(readFileSync(png)), ch = Math.round(data.length / (W * H));
  const px = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * ch; return x < 0 || y < 0 || x >= W || y >= H ? null : [data[i], data[i + 1], data[i + 2]]; };
  // the magenta squares: flood each blob, take its centre, and match blobs to plan points by their order along both diagonals
  const mag = ([r, g, b]) => r > 200 && g < 90 && b > 200, seen = new Uint8Array(W * H), blobs = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    if (seen[y * W + x] || !mag(px(x, y))) continue;
    const st = [[x, y]]; let n = 0, sx = 0, sy = 0;
    while (st.length) { const [a, b] = st.pop(); if (a < 0 || b < 0 || a >= W || b >= H || seen[b * W + a] || !mag(px(a, b))) continue; seen[b * W + a] = 1; n++; sx += a; sy += b; st.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); }
    if (n > 20) blobs.push({ x: sx / n, y: sy / n });
  }
  const pts = marks.map(([x, y]) => P(x, y));
  if (blobs.length !== 4) {
    // a true-scale sheet can crop the frame: that is its own check, not a silent skip
    check(false, `[${tag}] VOID: found ${blobs.length} of 4 reference squares`); return;
  }
  const by = (f) => (a, b) => f(a) - f(b);
  const pair = (f) => [[...pts].sort(by(f)), [...blobs].sort(by(f))];
  const [pd, bd] = pair((p) => p.x + p.y * 1.0001), a0 = pd[0], a1 = pd[3], b0 = bd[0], b1 = bd[3];
  const k = Math.hypot(b1.x - b0.x, b1.y - b0.y) / Math.hypot(a1.x - a0.x, a1.y - a0.y);
  const to = ([x, y]) => { const q = P(x, y); return { x: b0.x + (q.x - a0.x) * k, y: b0.y + (q.y - a0.y) * k }; };
  /* asphalt is about 160 at its darkest channel and a lane line 242; the flattened PDF is a picture, so its thin lines are softened toward the asphalt.
   * A probe that lies on a parking field or a truck court (light ink of their own) asks for the full lane white. */
  const white = (c, min) => c && Math.min(...c) >= min;
  // white along a→b, each sample the best of a small cross-section (half a lane line's width of registration slack)
  const scan = (a, b, min = 192) => { const A = to(a), B = to(b), L = Math.hypot(B.x - A.x, B.y - A.y), n = Math.ceil(L), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, out = []; for (let i = 0; i <= n; i++) { let hit = false; for (let s = -4; s <= 4 && !hit; s++) hit = white(px(A.x + ux * i - uy * s, A.y + uy * i + ux * s), min); out.push(hit); } return out; };
  const ptPerPx = 72 / dpi, scalePpf = (k * 96) / dpi, want = lanePrintStyle(scalePpf).dash.split(" ").reduce((s, v) => s + Number(v), 0) / sheetPt(1);
  for (const [name, a, b] of OPEN) {
    const s = scan(a, b), starts = []; for (let i = 1; i < s.length; i++) if (s[i] && !s[i - 1]) starts.push(i);
    const period = starts.length > 1 ? ((starts[starts.length - 1] - starts[0]) / (starts.length - 1)) * ptPerPx : 0, long = s.length * ptPerPx;
    if (long < want * 2.2) { check(s.some(Boolean), `[${tag}] ${name}: painted (too short on this paper to time a dash)`); continue; }
    check(Math.abs(period - want) < want * 0.15, `[${tag}] ${name}: one dash and gap is ${period.toFixed(1)} pt (expected ${want.toFixed(1)})`);
  }
  for (const [name, a, b] of SHUT) { const s = scan(a, b, /drive stops/.test(name) ? 228 : 192), n = s.filter(Boolean).length; check(n === 0, `[${tag}] ${name}: ${n ? `${Math.round((n / s.length) * 100)}% white` : "clear"}`); }
}
console.log(`\n${pass} passed, ${fail} failed — shots and PDFs in ${OUT}`);
process.exit(fail ? 1 : 0);
