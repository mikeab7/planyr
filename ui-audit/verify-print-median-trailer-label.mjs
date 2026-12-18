#!/usr/bin/env node
/* verify-print-median-trailer-label — B2671412 + B2671413 (owner report 2026-12-16, his Goose Creek print):
 *   (1) "when we print a 4-lane road with a boulevard dividing it, the boulevard doesn't show up";
 *   (2) "the 45 foot trailer parking label … is getting out into the truck court".
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-print-median-trailer-label.mjs [BASE] [--out <dir>]     (default http://127.0.0.1:4173; planyr.io works signed out)
 *
 * Seeds a THROWAWAY local plan (signed out, browser storage only; removed at the end) shaped like his: a long building with a
 * truck court and a thin 45′ trailer row behind it, the same row repeated at 0°, 30°, 90°, 135° and as a SHORT row, two rows
 * back to back, and a 4-lane divided boulevard (12/12/20 median/12/12, the app's own preset) beside a plain road.
 * Checks, light AND dark theme:
 *   · SCREEN and SHEET (the export clone, __plannerExportSvg): every trailer label is ONE line, and every corner of its
 *     drawn text box lies inside its own row (tested in the row's own frame) — never in the truck court;
 *   · the sheet clone carries NO `var(--…)` colour (the median's fill is a real colour there);
 *   · the editable PDF (Flatten OFF) and the flattened PDF (ON) both PAINT the median: the pixel on the boulevard's centre
 *     line is green-tinted and differs from the same spot on the plain road (KNOWN-GOOD ARM: the plain road's centre is
 *     asphalt grey, so the probe can tell a painted median from none).
 *   · B2671421 (owner pick "A" + "L3 · barely there", 2026-12-18) + B2671422 (same day, "always be gray"): on the SCREEN and
 *     on the SHEET a trailer row carries no trailer hatch, T0 (behind the truck court) takes the court's own fill with ONE
 *     faint divider on the court side, a row touching no court takes the plain paving fill with no divider; and NEITHER
 *     PDF has any trailer-tan pixel left (KNOWN-BAD ARM: before this change every trailer row printed tan).
 * Exit 1 on any failure. Shots + PDFs in --out. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { decodePng } from "./lib/pngDiff.mjs";

const BASE = (process.argv.slice(2).find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "/tmp/print-median-trailer";
mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); c ? pass++ : fail++; };

const P = (x, y) => ({ x, y });
const BOULEVARD = [{ type: "travel", w: 12 }, { type: "travel", w: 12 }, { type: "median", w: 20 }, { type: "travel", w: 12 }, { type: "travel", w: 12 }];
const road = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 24, curb: 0.5, roadClass: "local", cx: pts[0].x, cy: pts[0].y, w: 10, h: 10, rot: 0, ...o });
const trailer = (id, cx, cy, w, rot = 0, h = 45) => ({ id, type: "trailer", z: 5, cx, cy, w, h, rot, cfg: { trailerL: 45 } });
const ID = "zz-printmt-" + Math.random().toString(36).slice(2, 7);
const plan = {
  schemaVersion: 12, id: ID, groupId: ID, site: "ZZ-THROWAWAY print median+trailer", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: {}, underlay: null,
  parcels: [{ id: "pc1", points: [P(-1500, -1200), P(1500, -1200), P(1500, 1300), P(-1500, 1300)] }],
  els: [
    { id: "B1", type: "building", z: 2, cx: 0, cy: 0, w: 1200, h: 400, rot: 0, dock: "none" },
    { id: "TC", type: "paving", z: 3, cx: 0, cy: -270, w: 1200, h: 140, rot: 0 },
    trailer("T0", 0, -362.5, 1200),                 // the owner's case: a long thin 45′ row behind the truck court
    trailer("T30", -900, 700, 500, 30),
    trailer("T90", 1300, 0, 600, 90),
    trailer("T135", 700, 800, 500, 135),
    trailer("TSHORT", -1200, -700, 110),           // only a few trailers: the full sentence cannot fit along it
    trailer("TS1", 300, 1100, 600), trailer("TS2", 300, 1145, 600), // back to back
    road("BLVD", [P(-1400, -1100), P(-1400, 1200)], { travelW: 68, xsection: { bands: BOULEVARD } }),
    road("PLAIN", [P(-1000, -1100), P(-1000, -500)], { travelW: 24 }),
  ],
};
const TRAILERS = plan.els.filter((e) => e.type === "trailer");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.PW_CHROME || existsSync("/opt/pw-browsers/chromium") ? { executablePath: process.env.PW_CHROME || "/opt/pw-browsers/chromium" } : {}) });
const results = {};
try {
  for (const scheme of ["light", "dark"]) {
    console.log(`\n=== ${scheme} ===`);
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, colorScheme: scheme });
    await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
    if (/127\.0\.0\.1|localhost/.test(BASE)) await ctx.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
    const page = await ctx.newPage();
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate((r) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); all[r.id] = r; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, plan);
    await page.goto(`${BASE}/#/project/${ID}/site`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.getByTestId("planner-canvas").waitFor({ state: "visible", timeout: 90000 });
    await pacedWait(page, 3500);
    await assertMeasurable(page, "verify-print-median-trailer-label");
    await page.screenshot({ path: join(OUT, `screen-${scheme}.png`) });

    // ---- trailer labels: one line, inside their own row (screen DOM and sheet clone measured the same way)
    const labelAudit = (rootSel) => page.evaluate(({ rootSel, trailers }) => {
      const host = document.querySelector(rootSel);
      if (!host) return { err: "no root" };
      // the drawing's own <svg>: the host itself, else the largest <svg> inside it (icons are svgs too)
      const svgs = host.tagName.toLowerCase() === "svg" ? [host] : [...host.querySelectorAll("svg")];
      const svg = svgs.sort((a, b) => (b.getBoundingClientRect().width * b.getBoundingClientRect().height) - (a.getBoundingClientRect().width * a.getBoundingClientRect().height))[0];
      if (!svg) return { err: "no svg" };
      const root = svg;
      const inv = svg.getScreenCTM().inverse();
      const toUser = (el, x, y) => { const pt = svg.createSVGPoint(); pt.x = x; pt.y = y; const q = pt.matrixTransform(el.getScreenCTM()).matrixTransform(inv); return { x: q.x, y: q.y }; };
      const texts = [...root.querySelectorAll("text")].filter((t) => /trailers/.test(t.textContent));
      const out = [];
      for (const t of texts) {
        const g = t.closest("g") || t;
        const lines = [...g.querySelectorAll("text")].map((x) => x.textContent).filter((s) => s.trim());
        const bb = t.getBBox();
        const corners = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]].map(([x, y]) => toUser(t, x, y));
        out.push({ text: t.textContent, lines, corners });
      }
      return { out };
    }, { rootSel, trailers: TRAILERS });
    let f2p = null;
    const refreshF2p = async () => { f2p = await page.evaluate(() => (window.__plannerExportF2p ? window.__plannerExportF2p() : null)); };
    await refreshF2p();
    const insideRow = (pFt, el) => {
      const r = (-(el.rot || 0) * Math.PI) / 180, dx = pFt.x - el.cx, dy = pFt.y - el.cy;
      const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
      return Math.abs(lx) <= el.w / 2 + 0.5 && Math.abs(ly) <= el.h / 2 + 0.5;
    };
    // a canvas-unit point → feet, through the export's own affine (origin, +x foot, +y foot)
    const toFt = (p) => {
      const [o, ex, ey] = f2p; const ax = ex.x - o.x, ay = ex.y - o.y, bx = ey.x - o.x, by = ey.y - o.y, det = ax * by - ay * bx;
      const X = p.x - o.x, Y = p.y - o.y; return { x: (X * by - Y * bx) / det, y: (ax * Y - ay * X) / det };
    };
    const judge = (label, audit) => {
      if (audit.err || !f2p) { check(false, `${label}: could not measure (${audit.err || "no f2p hook"})`); return; }
      const seen = new Set();
      for (const a of audit.out) {
        const cs = a.corners.map(toFt);
        const ctr = cs.reduce((s, p) => ({ x: s.x + p.x / 4, y: s.y + p.y / 4 }), { x: 0, y: 0 });
        const host = TRAILERS.find((t) => insideRow(ctr, t)) || TRAILERS.find((t) => ["TS1", "TS2"].includes(t.id) && Math.abs(ctr.y - 1122.5) < 50 && Math.abs(ctr.x - 300) < 320);
        const stack = host && ["TS1", "TS2"].includes(host.id);
        const inside = host && cs.every((p) => insideRow(p, host) || (stack && (insideRow(p, TRAILERS.find((t) => t.id === "TS1")) || insideRow(p, TRAILERS.find((t) => t.id === "TS2")))));
        if (host) seen.add(stack ? "STACK" : host.id);
        check(!!host && inside && a.lines.length === 1, `${label}: "${a.text}" is one line (${a.lines.length}) and sits inside ${host ? host.id : "NO ROW"}${inside ? "" : " — a corner hangs OFF the row"}`);
      }
      check(seen.has("T0"), `${label}: the owner's long 45′ row behind the truck court is labelled (rows labelled: ${[...seen].join(", ") || "none"})`);
    };
    // zoomed out a label may vanish (declutter), but any label that IS drawn must be one line and inside its row
    const judgeZoomed = (label, audit) => {
      if (audit.err || !f2p) { check(false, `${label}: could not measure`); return; }
      const bad = audit.out.filter((a) => { const cs = a.corners.map(toFt); const ctr = cs.reduce((q, p) => ({ x: q.x + p.x / 4, y: q.y + p.y / 4 }), { x: 0, y: 0 }); const host = TRAILERS.find((t) => insideRow(ctr, t)); return a.lines.length !== 1 || !host || !cs.every((p) => TRAILERS.some((t) => insideRow(p, t))); });
      check(bad.length === 0, `${label}: ${audit.out.length} trailer label(s) drawn, none off its row${bad.length ? " — OFF: " + bad.map((b) => b.text).join(" | ") : ""}`);
    };
    judge(`[${scheme}] screen`, await labelAudit('[data-testid="planner-canvas"]'));
    const look = (root) => page.evaluate((sel) => {
      const r = document.querySelector(sel); if (!r) return null;
      const g = (id) => r.querySelector(`[data-el-id="${id}"]`);
      const info = (id) => { const e = g(id); if (!e) return null; const rects = [...e.querySelectorAll(":scope > rect")]; return { hatch: rects.some((x) => /pat-trailer/.test(x.getAttribute("fill") || "")), fill: rects[0] && rects[0].getAttribute("fill"), dividers: [...e.querySelectorAll("[data-trailer-divider]")].map((d) => d.getAttribute("data-trailer-divider")) }; };
      const tc = g("TC"); const tcRect = tc && tc.querySelector("rect");
      return { T0: info("T0"), T30: info("T30"), court: tcRect && tcRect.getAttribute("fill") };
    }, root);
    const scr = await look('[data-testid="planner-canvas"]');
    // B2671422 (owner 2026-12-18: "I actually want it to always be gray"): the SCREEN now matches the print.
    check(scr && scr.T0 && !scr.T0.hatch && scr.T0.fill === scr.court && scr.T0.dividers.length === 1, `[${scheme}] screen: the row behind the truck court is court grey, no hatch, one faint divider ${JSON.stringify(scr)}`);
    check(scr && scr.T30 && !scr.T30.hatch && scr.T30.dividers.length === 0 && /^#d5d9de$/i.test(scr.T30.fill || ""), `[${scheme}] screen: a row touching no court is plain paving grey, no divider`);

    // ---- the sheet clone
    const sheet = await page.evaluate(() => window.__plannerExportSvg && window.__plannerExportSvg());
    check(!!sheet, `[${scheme}] the export sheet clone was built`);
    if (sheet) {
      writeFileSync(join(OUT, `sheet-${scheme}.svg`), sheet);
      const leftover = (sheet.match(/(fill|stroke|stop-color)="var\(--[^"]*\)"/g) || []);
      check(leftover.length === 0, `[${scheme}] sheet: no colour is left as a page-only token (${leftover.length}${leftover.length ? ": " + leftover.slice(0, 3).join(" ") : ""})`);
      await page.evaluate((s) => { const d = document.createElement("div"); d.id = "__sheetProbe"; d.style.cssText = "position:fixed;left:0;top:0;width:2000px;height:1400px;z-index:99999;background:#fff"; d.innerHTML = s; document.body.appendChild(d); }, sheet);
      judge(`[${scheme}] sheet`, await labelAudit("#__sheetProbe"));
      const sh = await look("#__sheetProbe");
      check(sh && sh.T0 && !sh.T0.hatch && !sh.T30.hatch, `[${scheme}] sheet: no trailer row carries the diagonal hatch`);
      check(sh && sh.T0 && sh.T0.fill === sh.court, `[${scheme}] sheet: the row behind the truck court prints in the court's own fill (${sh && sh.T0 && sh.T0.fill} vs court ${sh && sh.court})`);
      check(sh && sh.T0 && sh.T0.dividers.length === 1, `[${scheme}] sheet: exactly one faint divider where that row meets the court (${sh && sh.T0 && sh.T0.dividers.join(",")})`);
      check(sh && sh.T30 && sh.T30.dividers.length === 0 && /^#d5d9de$/i.test(sh.T30.fill || ""), `[${scheme}] sheet: a row touching no court takes the plain paving fill and no divider (${sh && sh.T30 && sh.T30.fill})`);
      await page.evaluate(() => document.getElementById("__sheetProbe")?.remove());
    }

    await page.evaluate(() => {
      window.__pdfs = [];
      const real = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { try { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); } catch (_) {} return real(b); };
      const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
    });
    const exportPdfs = async (suffix) => {
    for (const flatten of [false, true]) {
      await page.getByRole("button", { name: "File ▾" }).click();
      await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
      await pacedWait(page, 600);
      await page.getByRole("button", { name: "Continue ➜" }).click();
      await pacedWait(page, 1500);
      const box = page.getByLabel("Flatten markups");
      if ((await box.isChecked()) !== flatten) await box.click();
      const before = await page.evaluate(() => window.__pdfs.length);
      await page.getByRole("button", { name: /Download PDF/ }).first().click();
      let pdfs = [];
      for (let i = 0; i < 240; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
      const tag = `${scheme}-${flatten ? "flat" : "editable"}${suffix}`;
      if (pdfs.length <= before) { check(false, `[${tag}] a PDF was produced`); continue; }
      const file = join(OUT, `${tag}.pdf`);
      writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
      execFileSync("pdftoppm", ["-r", "150", "-png", "-singlefile", file, join(OUT, tag)]);
      results[tag] = file;
      await pacedWait(page, 800);
    }
    };
    // ---- ZOOMED OUT: a thin row on screen must lose its label rather than spill, and a sheet exported from here must still
    //      carry the median (the band's legibility gate reads the SHEET's scale, not this zoom) and inside-the-row labels
    const cv = await page.getByTestId("planner-canvas").boundingBox();
    await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 120); }
    await pacedWait(page, 1500);
    await page.screenshot({ path: join(OUT, `screen-zoomedout-${scheme}.png`) });
    await refreshF2p();
    judgeZoomed(`[${scheme}] screen zoomed out`, await labelAudit('[data-testid="planner-canvas"]'));
    const sheetOut = await page.evaluate(() => window.__plannerExportSvg && window.__plannerExportSvg());
    if (sheetOut) {
      writeFileSync(join(OUT, `sheet-zoomedout-${scheme}.svg`), sheetOut);
      const blvd = (sheetOut.match(/<g clip-path="url\(#xsclip-BLVD\)">[\s\S]*?<\/g>/) || [""])[0];
      /* 2026-12-18 — the median is now ONE rounded, curb-stroked <path data-median-nose> (lib/medianNose.js), not a square-ended <polygon>. */
      const medianTag = (blvd.match(/<path[^>]*data-median-nose="BLVD"[^>]*>/) || [""])[0];
      check(/fill="(#|rgb)/.test(medianTag), `[${scheme}] sheet exported while zoomed out still paints the median band (${medianTag ? "band present" : "NO band"})`);
      check(/stroke="(#|rgb)/.test(medianTag), `[${scheme}] sheet: the median's rounded curb line prints in a real colour (${(medianTag.match(/stroke="[^"]*"/) || ["none"])[0]})`);
      await page.evaluate((s) => { const d = document.createElement("div"); d.id = "__sheetProbe"; d.style.cssText = "position:fixed;left:0;top:0;width:2000px;height:1400px;z-index:99999;background:#fff"; d.innerHTML = s; document.body.appendChild(d); const sv = d.querySelector("svg"); sv.setAttribute("width", 2000); sv.setAttribute("height", 1400); }, sheetOut);
      judge(`[${scheme}] sheet from zoomed-out view`, await labelAudit("#__sheetProbe"));
      await page.evaluate(() => document.getElementById("__sheetProbe")?.remove());
    }
    await exportPdfs("-zoomedout");
    await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -240); await pacedWait(page, 120); }
    await pacedWait(page, 1500);
    await refreshF2p();

    // ---- real PDFs: editable + flattened, probe the median pixel
    await exportPdfs("");
    check(errors.length === 0, `[${scheme}] no page error${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
    await page.evaluate((id) => { const all = JSON.parse(localStorage.getItem("planarfit:sites:v1") || "{}"); delete all[id]; localStorage.setItem("planarfit:sites:v1", JSON.stringify(all)); }, ID);
    await ctx.close();
  }
} finally { await browser.close(); }

// The median probe. Both roads run north-south on the sheet's left; scan rows through the middle of the plan and take the
// non-paper runs in the left third: the WIDEST is the boulevard, the next one to its right is the plain road. KNOWN-GOOD ARM:
// the plain road's centre is asphalt grey, so "the boulevard's centre is green and the plain road's is not" can only pass when
// the median actually painted.
for (const [tag] of Object.entries(results)) {
  const img = decodePng(readFileSync(join(OUT, `${tag}.png`)));
  const { width: W, height: H, data } = img;
  const ch = Math.round(data.length / (W * H)); // decodePng hands back RGB or RGBA
  const px = (x, y) => { const i = (y * W + x) * ch; return [data[i], data[i + 1], data[i + 2]]; };
  const paper = ([r, g, b]) => r > 248 && g > 248 && b > 248;
  let verdict = null;
  for (let y = Math.round(H * 0.15); y < Math.round(H * 0.6) && !verdict; y += 5) {
    const runs = []; let st = -1;
    for (let x = Math.round(W * 0.17); x < Math.round(W * 0.33); x++) {
      const p = !paper(px(x, y));
      if (p && st < 0) st = x; if (!p && st >= 0) { runs.push([st, x - 1]); st = -1; }
    }
    const wide = runs.filter((r) => r[1] - r[0] >= 4).sort((a, b) => a[0] - b[0]);
    if (wide.length < 2) continue;
    const blvd = wide.reduce((m, r) => (r[1] - r[0] > m[1] - m[0] ? r : m), wide[0]);
    const plain = wide.find((r) => r[0] > blvd[1]);
    if (!plain) continue;
    const c1 = px(Math.round((blvd[0] + blvd[1]) / 2), y), c2 = px(Math.round((plain[0] + plain[1]) / 2), y);
    verdict = { y, blvd, plain, c1, c2 };
  }
  if (!verdict) { check(false, `[${tag}] VOID: could not find the two roads on the sheet`); continue; }
  const green = ([r, g, b]) => g - r >= 15 && g >= b - 5;
  check(green(verdict.c1) && !green(verdict.c2), `[${tag}] the boulevard's centre is a painted median (rgb ${verdict.c1}) while the plain road's centre is asphalt (rgb ${verdict.c2})`);
  // B2671421 — no trailer-tan (#e3d4b2) left anywhere on the printed page.
  let tan = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const [r, g, b] = px(x, y); if (Math.abs(r - 227) <= 6 && Math.abs(g - 212) <= 6 && Math.abs(b - 178) <= 8) tan++; }
  check(tan < 50, `[${tag}] no trailer-tan left on the printed page (${tan} sampled tan pixels)`);
}
console.log(`\n${pass} passed, ${fail} failed — shots and PDFs in ${OUT}`);
process.exit(fail ? 1 : 0);
