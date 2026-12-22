#!/usr/bin/env node
/* verify-trailer-stall-lines-print — the REAL PDF files (owner report 2026-12-22: the lines between trailer stalls "cut halfway into the trailer parking").
 *
 *   npx vite build && npx vite preview --port 4173 &
 *   node ui-audit/verify-trailer-stall-lines-print.mjs [BASE] [--out <dir>] [--paper letter|tabloid]     (planyr.io works signed out)
 *
 * Seeds a THROWAWAY local plan (signed out, this browser's storage only; ui-audit/lib/stallInk.mjs scene: a trailer row on either long side of a truck court
 * at 0/37/90/180/270 degrees, two rows with an aisle, a 60 ft stall, back-to-back rows, a row with no court), zooms the canvas far OUT (the defect grew as
 * the canvas zoomed out), downloads the PDF through the real print screen with "Flatten markups" off and on, rasterises each file at 600 dpi and measures the
 * ink down every stall line. KNOWN-GOOD ARM: Tfree touches no court, so it was always full depth; if it reads short the probe is misaligned, not the app.
 * Exit 1 on any failure. PDFs in --out. The CI guard for the same rule is e2e/trailer-stall-lines-print.spec.js. */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";
import { SCENE_ROWS, scenePlan, printedSheetSvg, mountStalls, unmountStalls, inkShare, edgeShade, EDGE_MAX } from "./lib/stallInk.mjs";

const argv = process.argv.slice(2), opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const BASE = (argv.find((a) => /^https?:/.test(a)) || "http://127.0.0.1:4173").replace(/\/$/, "");
const OUT = opt("--out", "/tmp/trailer-stall-lines"), PAPER = opt("--paper", "letter"), DPI = 600;
mkdirSync(OUT, { recursive: true });
let fail = 0;
const check = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); if (!c) fail++; };
const pgm = (file) => { const b = readFileSync(file); const m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(b.subarray(0, 40).toString("latin1")); return { width: +m[1], height: +m[2], channels: 1, data: b.subarray(m[0].length) }; };

const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(existsSync(EXEC) ? { executablePath: EXEC } : {}) });
const ID = "zz-stall-" + Math.random().toString(36).slice(2, 7);
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route(/^https?:\/\//, (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));   // no map servers: the drawing only
  await page.addInitScript(([id, rec]) => {
    window.__PLANYR_E2E = true;
    if (localStorage.getItem("planarfit:currentSite:v1") !== id) { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec })); localStorage.setItem("planarfit:currentSite:v1", id); }
    const real = URL.createObjectURL.bind(URL); window.__pdfs = [];
    URL.createObjectURL = (b) => { if (b && b.type === "application/pdf") b.arrayBuffer().then((ab) => { let s = ""; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); window.__pdfs.push(btoa(s)); }); return real(b); };
  }, [ID, scenePlan(ID)]);
  await page.goto(`${BASE}/#/project/${ID}/site`);
  await page.locator('[data-el-id="Tfree"]').first().waitFor({ state: "attached", timeout: 60000 });
  await pacedWait(page, 1500);
  await assertMeasurable(page, "verify-trailer-stall-lines-print");
  console.log("served build:", await page.evaluate(() => [...document.scripts].map((s) => s.src).filter(Boolean).pop()), "·", await page.evaluate(() => fetch("/version.json", { cache: "no-store" }).then((r) => r.text()).catch(() => "no version.json")));
  const cv = await page.getByTestId("planner-canvas").boundingBox();
  await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 240); await pacedWait(page, 60); }
  await pacedWait(page, 900);

  for (const flatten of [false, true]) {
    const tag = `${PAPER}-${flatten ? "flattened" : "editable"}`;
    await page.getByRole("button", { name: "File ▾" }).click();
    await page.getByRole("button", { name: "Download PDF / pick frame…" }).click();
    await page.getByRole("button", { name: "Continue ➜" }).click();
    await page.getByTestId("print-compose").waitFor();
    if (PAPER === "tabloid") await page.getByTestId("print-compose").getByRole("button", { name: /11 ?[×x] ?17|17 ?[×x] ?11/ }).first().click();
    const box = page.getByLabel("Flatten markups");
    if ((await box.isChecked()) !== flatten) await box.click();
    await pacedWait(page, 800);
    // where every stall line falls on this exact page: the same composed sheet, read while the print screen holds the same frame
    const svg = await printedSheetSvg(page, { paper: PAPER });
    const at = await mountStalls(page, svg, SCENE_ROWS);
    const pg = await page.evaluate(() => { const s = document.querySelector("#__stallProbe svg"), vb = s.viewBox.baseVal, m = s.getScreenCTM(); return { x: vb.x * m.a + m.e, y: vb.y * m.d + m.f, w: vb.width * m.a }; });
    await unmountStalls(page);
    const before = await page.evaluate(() => window.__pdfs.length);
    await page.getByRole("button", { name: /Download PDF/ }).last().click();
    await page.waitForFunction((n) => window.__pdfs.length > n, before, { timeout: 90000 });
    const file = join(OUT, `${tag}.pdf`);
    writeFileSync(file, Buffer.from(await page.evaluate(() => window.__pdfs.at(-1)), "base64"));
    await page.getByTestId("print-compose").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
    execFileSync("pdftoppm", ["-r", String(DPI), "-gray", "-singlefile", file, join(OUT, tag)]);
    const img = pgm(join(OUT, `${tag}.pgm`)); rmSync(join(OUT, `${tag}.pgm`));
    const k = img.width / pg.w, px = (p) => ({ x: (p.x - pg.x) * k, y: (p.y - pg.y) * k }), vec = (v) => ({ x: v.x * k, y: v.y * k });
    const share = Object.fromEntries(SCENE_ROWS.map((r) => [r.id, at[r.id] ? Math.min(...at[r.id].lines.map((l) => inkShare(img, px(l.a), px(l.b), vec(l.across), 3))) : null]));
    check(share.Tfree === 1, `[${tag}] probe is aligned: the row with no truck court reads full depth (${share.Tfree})`);
    for (const r of SCENE_ROWS) if (r.id !== "Tfree") check(share[r.id] === 1, `[${tag}] ${r.id}: every stall line runs front to back (${share[r.id] == null ? "row not drawn" : Math.round(share[r.id] * 100) + "% of the depth"})`);
    // constraint #73: the line where a row meets its truck court is "barely there"
    if (flatten) for (const r of SCENE_ROWS) if (r.court != null && at[r.id]) { const s = edgeShade(img, at[r.id].edge.map((e) => ({ on: px(e.on), paved: px(e.paved), out: px(e.out) })), at[r.id].lines.map((l) => ({ a: px(l.a), b: px(l.b) }))); check(s <= EDGE_MAX, `[${tag}] ${r.id}: the line at the truck court is faint (${Math.round(s * 100)}% of a stall line)`); }
  }
} finally { await browser.close(); }
console.log(fail ? `FAILED: ${fail}` : "ALL PASS");
process.exit(fail ? 1 : 0);
