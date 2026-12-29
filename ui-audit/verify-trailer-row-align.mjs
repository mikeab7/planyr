#!/usr/bin/env node
/* verify-trailer-row-align — (2026-12-29) (1) an attached trailer row's stall lines fall on the row it touches; (2) a stall a truck turnaround covers keeps NO stripes.
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-trailer-row-align.mjs [BASE] [--shots <dir>]      (planyr.io works signed out)
 *
 * Seeds THROWAWAY local plans (signed out, this browser's storage only) built from the Goose Creek PII-Walmart shape (long row on a truck court with a 130' turn at its
 * left end, a shorter row attached under its right-hand part), at several rotations, with the turn on and off and at either end. Reads the drawn stall lines back from the
 * DOM, projects each onto its row's own axis and checks: every line of the short row sits on the long row's grid, and no line stands inside the covered stalls.
 * Exit 1 on any failure. */
import { chromium } from "playwright";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";

const argv = process.argv.slice(2), opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const BASE = (argv.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const SHOTS = opt("--shots", "/tmp/trailer-row-align"); mkdirSync(SHOTS, { recursive: true });
let fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); if (!c) fail++; };

const R0 = 358.543241069641;
const base = (turn) => [
  { id: "B", type: "building", w: 1817, h: 664, cx: -85, cy: 423, rot: R0, dock: "cross", dockAxis: "x", dockSide: "bottom", z: 1 },
  { id: "C", type: "paving", w: 1907, h: 135, cx: -30, cy: 821.5, rot: R0, zd: 135, truckCourt: { side: "bottom" }, attachedTo: "B", alongLen: 1907, alongOff: 0, alongPast: true, alongAnchor: -1, z: 2, ...(turn ? { turns: [turn] } : {}) },
  { id: "T1", type: "trailer", w: 1907, h: 50, cx: -27.5, cy: 914, rot: R0, zd: 50, forCourt: "C", prevZone: "C", attachedTo: "B", noFit: true, cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 }, z: 3 },
  { id: "T2", type: "trailer", w: 867, h: 50, cx: 493.5, cy: 950.7, rot: R0, zd: 50, prevZone: "T1", stackSide: "bottom", attachedTo: "B", noFit: true, alongLen: 867, alongOff: 0, alongPast: true, alongAnchor: 1, cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 }, z: 4 },
];
const spin = (els, d) => els.map((e) => { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { ...e, cx: e.cx * c - e.cy * s, cy: e.cx * s + e.cy * c, rot: ((e.rot + d) % 360 + 360) % 360 }; });
const plan = (id, els) => ({ schemaVersion: 12, id, groupId: id, site: "ZZ-THROWAWAY trailer row align", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" }, origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: {}, underlay: null, parcels: [{ id: "pc1", points: [{ x: -4000, y: -3000 }, { x: 4000, y: -3000 }, { x: 4000, y: 3000 }, { x: -4000, y: 3000 }] }], els });

const SCENES = [
  { name: "turn at left end", els: base({ d: 130, du: -64.8, vw: 160.7, end: -1 }), covered: 12 },
  { name: "no turn", els: base(null), covered: 0 },
  { name: "turn at left end, assembly turned 37°", els: spin(base({ d: 130, du: -64.8, vw: 160.7, end: -1 }), 37), covered: 12 },
  { name: "no turn, assembly turned 180°", els: spin(base(null), 180), covered: 0 },
];

const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync(EXEC) ? { executablePath: EXEC } : {}) });
try {
  for (const sc of SCENES) {
    const ID = "zz-align-" + Math.random().toString(36).slice(2, 7);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
    await page.addInitScript(([id, rec]) => { window.__PLANYR_E2E = true; localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec })); localStorage.setItem("planarfit:currentSite:v1", id); }, [ID, plan(ID, sc.els)]);
    await page.goto(`${BASE}/#/project/${ID}/site`);
    await page.locator('[data-el-id="T2"]').first().waitFor({ state: "attached", timeout: 60000 });
    await pacedWait(page, 1500);
    await assertMeasurable(page, "verify-trailer-row-align");
    console.log(`\n${sc.name}  (served ${await page.evaluate(() => fetch("/version.json", { cache: "no-store" }).then((r) => r.text()).catch(() => "no version.json"))})`);
    const read = () => page.evaluate(() => {
      const out = {};
      for (const id of ["T1", "T2"]) {
        const g = document.querySelector(`[data-el-id="${id}"]`); if (!g) { out[id] = null; continue; }
        const ls = [];
        for (const l of g.querySelectorAll("line")) {
          const m = l.getScreenCTM(); if (!m) continue;
          const a = new DOMPoint(+l.getAttribute("x1"), +l.getAttribute("y1")).matrixTransform(m), b = new DOMPoint(+l.getAttribute("x2"), +l.getAttribute("y2")).matrixTransform(m);
          ls.push([a.x, a.y, b.x, b.y]);
        }
        for (const p of g.querySelectorAll("path")) {   // collapsed (zoomed-out) stripes are one path of M x y L/V segments
          const d = p.getAttribute("d") || "", m = p.getScreenCTM(); if (!m || !/^M/.test(d)) continue;
          for (const s of d.matchAll(/M([\d.+-e]+)[ ,]([\d.+-e]+)[ ]?L?([\d.+-e]+)[ ,]([\d.+-e]+)/g)) { const a = new DOMPoint(+s[1], +s[2]).matrixTransform(m), b = new DOMPoint(+s[3], +s[4]).matrixTransform(m); ls.push([a.x, a.y, b.x, b.y]); }
        }
        out[id] = ls;
      }
      return out;
    });
    const zoomTo = async (x, y, steps) => { await page.mouse.move(x, y); for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, -240); await pacedWait(page, 60); } await pacedWait(page, 900); };
    // the row's own ends on screen (its group's box through its own transform): left end = lowest along the row axis
    const ends = (id, rotDeg) => page.evaluate(([id, rotDeg]) => {
      const g = document.querySelector(`[data-el-id="${id}"]`), bb = g.getBBox(), m = g.getScreenCTM();
      const P = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x + bb.width, bb.y + bb.height], [bb.x, bb.y + bb.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
      const r = (rotDeg * Math.PI) / 180, ax = { x: Math.cos(r), y: Math.sin(r) }, us = P.map((p) => p.x * ax.x + p.y * ax.y);
      const lo = us.indexOf(Math.min(...us)), hi = us.indexOf(Math.max(...us));
      return { ax, left: { x: P[lo].x, y: P[lo].y }, right: { x: P[hi].x, y: P[hi].y }, uL: Math.min(...us) };
    }, [id, rotDeg]);
    const rotOf = (id) => sc.els.find((e) => e.id === id).rot;
    // only the stall lines: across the row (the court-edge divider and the outlines run ALONG it)
    const lines = (ls) => (ls || []).filter(([x1, y1, x2, y2]) => { const n = Math.hypot(x2 - x1, y2 - y1), r = (rotOf("T1") * Math.PI) / 180; return n > 2 && Math.abs(((x2 - x1) * Math.cos(r) + (y2 - y1) * Math.sin(r)) / n) < 0.2; });
    // ---- the turn end of the long row
    const e1 = await ends("T1", rotOf("T1"));
    await zoomTo(e1.left.x + 20, e1.left.y, 9);
    const e1z = await ends("T1", rotOf("T1")), got = await read(), L1 = lines(got.T1), ax = e1z.ax;
    const u = (l) => ((l[0] + l[2]) / 2) * ax.x + ((l[1] + l[3]) / 2) * ax.y;
    const us1 = L1.map(u).sort((a, b) => a - b), d1 = us1.slice(1).map((v, i) => v - us1[i]).filter((v) => v > 0.5).sort((a, b) => a - b), pitch = d1[Math.floor(d1.length / 2)];
    check(L1.length > 10 && pitch > 3, `stall lines are drawn separately (${L1.length} read, stall ${Math.round(pitch)} on screen)`);
    const covered = us1.filter((v) => v > e1z.uL + 0.35 * pitch && v < e1z.uL + (sc.covered - 0.35) * pitch).length;
    const beyond = us1.filter((v) => v > e1z.uL + (sc.covered + 0.35) * pitch && v < e1z.uL + (sc.covered + 8) * pitch).length;
    check(covered === 0, `no stripes inside the ${sc.covered} covered stalls (${covered} found)`);
    check(beyond >= 5, `stripes resume past them (${beyond} in the next 8 stalls)`);
    await page.screenshot({ path: join(SHOTS, sc.name.replace(/[^a-z0-9]+/gi, "-") + "-turn.png") });
    // ---- the short row's left end against the long row's grid
    await page.getByRole("button", { name: "Fit" }).click().catch(() => {});
    await pacedWait(page, 800);
    const e2 = await ends("T2", rotOf("T2"));
    await zoomTo(e2.left.x + 20, e2.left.y, 9);
    const e2z = await ends("T2", rotOf("T2")), got2 = await read(), A = lines(got2.T1), Bl = lines(got2.T2);
    const ax2 = e2z.ax, u2 = (l) => ((l[0] + l[2]) / 2) * ax2.x + ((l[1] + l[3]) / 2) * ax2.y;
    const ref = A.map(u2).sort((a, b) => a - b), rp = (() => { const d = ref.slice(1).map((v, i) => v - ref[i]).filter((v) => v > 0.5).sort((a, b) => a - b); return d[Math.floor(d.length / 2)]; })();
    const frac = (v) => { const r = (((v - ref[Math.floor(ref.length / 2)]) / rp) % 1 + 1) % 1; return Math.min(r, 1 - r); };
    const off = Bl.map((l) => frac(u2(l))).filter((o) => o > 0.04).length;
    check(Bl.length > 10 && A.length > 10, `both rows' stripes are readable at the short row's end (${A.length} + ${Bl.length})`);
    check(off === 0, `every stripe of the short row sits on the long row's grid (${off} of ${Bl.length} off)`);
    await page.screenshot({ path: join(SHOTS, sc.name.replace(/[^a-z0-9]+/gi, "-") + "-short.png") });
    await page.close();
  }
} finally { await browser.close(); }
console.log(fail ? `\n${fail} FAILED` : "\nall passed"); process.exit(fail ? 1 : 0);
