#!/usr/bin/env node
/* verify-pdf-stacking-parity — found 2026-12-22 on Goose Creek PIII: a sidewalk covers the outer half of a building's wall line on screen and in the
 * flattened PDF, but the EDITABLE PDF printed that wall as a full black line, because the building was filed at its bump-out's place in the stack.
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-pdf-stacking-parity.mjs [BASE] [--out <dir>] [--only <variant>]     (planyr.io works signed out)
 *
 * Seeds a THROWAWAY plan (signed out, this browser's storage only) holding every one of the 120 orders in which a building, its bump-out, a sidewalk,
 * a truck court and a car lot can be drawn, downloads it with "Flatten markups" on and off, and compares the weight of every stretch of each building's
 * outline. The flattened PDF is the screen's own drawing, so it is the reference. Variants: the sidewalk stops at the building's corner / runs on past
 * the bump-out / the car lot really covers part of the bump-out. KNOWN ARM: the far wall, which nothing touches, reads as a line and the fill beside it does not. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { dogEarGeom } from "../src/workspaces/site-planner/lib/dogEar.js";

const argv = process.argv.slice(2), opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
const BASE = (argv.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = opt("--out") || "/tmp/pdf-stacking-parity";
mkdirSync(OUT, { recursive: true });
let fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); if (!c) fail++; };

const KINDS = ["building", "bump", "sidewalk", "court", "lot"];
const perms = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
const ORDERS = perms(KINDS), COLS = 12, CW = 620, CH = 420, DPI = 600;
const VARIANTS = { corner: { walk: [-205, 0, 10, 200], lot: [-270, 0, 120, 200] }, past: { walk: [-205, -30, 10, 260], lot: [-270, -30, 120, 260] }, covers: { walk: [-205, 0, 10, 200], lot: [-240, -120, 110, 60] } };

function planFor(v, id) {
  const els = [];
  ORDERS.forEach((order, i) => {
    const ox = (i % COLS) * CW, oy = Math.floor(i / COLS) * CH, z = (k) => order.indexOf(k) + 1, n = `c${i}`;
    const host = { id: `${n}-b`, type: "building", z: z("building"), cx: ox, cy: oy, w: 400, h: 200, rot: 0, dock: "none", noLabel: true };
    const de = { side: "top", sign: -1, along: 55, proj: 60 };
    els.push(host, { id: `${n}-e`, type: "building", z: z("bump"), dock: "none", noFit: true, noLabel: true, attachedTo: host.id, dogEar: de, ...dogEarGeom(host, de) });
    const box = (k, type, [x, y, w, h]) => els.push({ id: `${n}-${k}`, type, z: z(k), cx: ox + x, cy: oy + y, w, h, rot: 0, noLabel: true });
    box("sidewalk", "sidewalk", VARIANTS[v].walk); box("court", "paving", [27.5, -160, 345, 120]); box("lot", "parking", VARIANTS[v].lot);
  });
  const W = COLS * CW, H = Math.ceil(ORDERS.length / COLS) * CH, p = (x, y) => ({ x: x - CW / 2 - 60, y: y - CH / 2 - 60 });
  return { schemaVersion: 12, id, groupId: id, site: "ZZ-THROWAWAY stacking", name: v, updatedAt: Date.now(), status: "active", data: { status: "active" }, origin: { lat: 29.79, lon: -94.98 }, county: "harris",
    markups: [], measures: [], callouts: [], sheetOverlays: [], underlay: null, settings: { showDocks: false, showGrid: false, showDims: false }, parcels: [{ id: "pc1", points: [p(-1500, 0), p(W + 260, 0), p(W + 260, H + 700), p(-1500, H + 700)] }], els };
}
const pgm = (file) => { const b = readFileSync(file); let i = 0; const tok = () => { while (b[i] <= 32) i++; let s = ""; while (b[i] > 32) s += String.fromCharCode(b[i++]); return s; }; tok(); const w = +tok(), h = +tok(); tok(); return { w, h, d: b.subarray(i + 1) }; };

const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync(EXEC) ? { executablePath: EXEC } : {}) });
async function run(v) {
  const ID = `zz-stack-${v}-${Math.random().toString(36).slice(2, 7)}`, ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } }), page = await ctx.newPage();
  await page.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));   // no map servers: the drawing only
  await page.addInitScript(([id, rec]) => {
    window.__PLANYR_E2E = true;
    if (localStorage.getItem("planarfit:currentSite:v1") !== id) { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec })); localStorage.setItem("planarfit:currentSite:v1", id); }
    const real = URL.createObjectURL.bind(URL); window.__pdfs = [];
    URL.createObjectURL = (b) => { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); return real(b); };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
  }, [ID, planFor(v, ID)]);
  await page.goto(`${BASE}/#/project/${ID}/site`);
  await page.locator('[data-el-id="c0-b"]').first().waitFor({ state: "attached", timeout: 60000 });
  await pacedWait(page, 1500);
  await assertMeasurable(page, "verify-pdf-stacking-parity");
  console.log(`${v} · served build:`, (await page.evaluate(() => fetch("/version.json", { cache: "no-store" }).then((r) => r.text()).catch(() => "n/a"))).slice(0, 80));
  const box = await page.getByTestId("planner-canvas").boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 60); }   // the sheet then frames the whole plan, not the view
  await pacedWait(page, 900);
  const img = {}; let geo = null;
  for (const flatten of [false, true]) {
    await page.getByRole("button", { name: "File ▾" }).click();
    await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
    await page.getByRole("button", { name: "Continue ➜" }).click();
    await page.getByTestId("print-compose").waitFor();
    await page.getByTestId("print-compose").getByRole("button", { name: /24.*36/ }).click();
    const cb = page.getByLabel("Flatten markups"); if ((await cb.isChecked()) !== flatten) await cb.click();
    const table = page.getByLabel(/buildings table/i); if (await table.count() && await table.first().isChecked()) await table.first().uncheck();   // it would cover cells
    await pacedWait(page, 800);
    // read while the print screen is up: its picked frame is what the PDF is made from
    if (flatten) geo = await page.evaluate(async () => {
      const c = await window.__plannerExportComposed({ paper: "archd", orient: "landscape", annotate: false }).catch((e) => ({ err: String(e) })); if (c.err) return c;
      const host = document.createElement("div"); host.style.cssText = "position:fixed;left:0;top:0;visibility:hidden"; host.innerHTML = c.sheetSvg; document.body.appendChild(host);
      const s = host.querySelector("svg"), sb = s.getBoundingClientRect(), wIn = parseFloat(s.getAttribute("width")), k = wIn / sb.width;
      const mid = (id) => { const r = host.querySelector(`[data-el-id="${id}"] rect`).getBoundingClientRect(); return { x: (r.x + r.width / 2 - sb.x) * k, y: (r.y + r.height / 2 - sb.y) * k }; };
      const out = { a: mid("c0-b"), b: mid("c119-b"), wIn }; host.remove(); return out;
    });
    const before = await page.evaluate(() => window.__pdfs.length);
    await page.getByRole("button", { name: /Download PDF/ }).first().click();
    let pdfs = []; for (let i = 0; i < 480; i++) { pdfs = await page.evaluate(() => window.__pdfs); if (pdfs.length > before) break; await page.waitForTimeout(250); }
    if (pdfs.length <= before) { check(false, `[${v}] a PDF was produced (flatten ${flatten})`); await ctx.close(); return; }
    const tag = `${v}-${flatten ? "flattened" : "editable"}`, file = join(OUT, `${tag}.pdf`); writeFileSync(file, Buffer.from(pdfs[pdfs.length - 1], "base64"));
    execFileSync("pdftoppm", ["-r", String(DPI), "-gray", "-singlefile", file, join(OUT, tag)]);
    img[flatten] = pgm(join(OUT, `${tag}.pgm`));
    if (await page.getByTestId("print-compose").isVisible().catch(() => false)) await page.keyboard.press("Escape");
    await pacedWait(page, 500);
  }
  await ctx.close();
  if (geo.err) { check(false, `[${v}] sheet geometry: ${geo.err}`); return; }
  const s = ((geo.b.x - geo.a.x) * DPI) / ((COLS - 1) * CW), E = img[false], F = img[true];   // pixels per foot
  // Dark ink of the building's line, in pixels, across each stretch of its outline (middle average of 41 crossings). Grey courts and blue stalls do not count.
  const LINES = { "wall by the sidewalk": (k) => [[-200, -70 + 17 * k], [1, 0]], "wall under the court": (k) => [[-100 + 30 * k, -100], [0, 1]], "far wall": (k) => [[-100 + 30 * k, 100], [0, 1]],
    "bump-out by the court": (k) => [[-145, -154 + 5 * k], [1, 0]], "bump-out end": (k) => [[-195 + 5 * k, -160], [0, 1]], "bump-out by the lot": (k) => [[-200, -154 + 5 * k], [1, 0]] };
  const line = (P, i, f, off = 0) => { const v = []; for (let n = 0; n <= 40; n++) { const [[x, y], [dx, dy]] = f(n / 5); let q = 0;
      const px = geo.a.x * DPI + ((i % COLS) * CW + x) * s, py = geo.a.y * DPI + (Math.floor(i / COLS) * CH + y) * s;
      for (let d = -9; d <= 9; d++) q += Math.max(0, Math.min(1, (205 - P.d[Math.round(py + dy * (d + off)) * P.w + Math.round(px + dx * (d + off))]) / 157)); v.push(q); } v.sort((a, b) => a - b); return v.slice(8, 33).reduce((a, b) => a + b, 0) / 25; };
  const far = LINES["far wall"];
  check(line(F, 0, far) > 1 && Math.abs(line(F, 0, far, 26) - line(F, 0, far)) > 1, `[${v}] known arm: the far wall reads as a line (${line(F, 0, far).toFixed(1)}), bare fill beside it does not (${line(F, 0, far, 26).toFixed(1)})`);
  const wrong = ORDERS.flatMap((o, i) => { const bad = Object.entries(LINES).map(([n, f]) => [n, line(F, i, f), line(E, i, f)]).filter(([, a, b]) => (a > 2.75) !== (b > 3.7)); return bad.length ? [{ i, o, bad }] : []; });
  check(!wrong.length, `[${v}] every wall weighs the same in the editable and the flattened PDF, in all ${ORDERS.length} drawing orders (${wrong.length} differ)`);
  for (const r of wrong.slice(0, opt("--all") ? 120 : 8)) console.log(`      #${r.i} ${r.o.join(" → ")}: ${r.bad.map(([n, a, b]) => `${n} ${a.toFixed(1)} → ${b.toFixed(1)}`).join(" · ")}`);
}
try { for (const v of Object.keys(VARIANTS)) if (!opt("--only") || opt("--only") === v) await run(v); } finally { await browser.close(); }
console.log(fail ? `\n${fail} FAILED` : "\nall passed", "·", OUT);
process.exit(fail ? 1 : 0);
