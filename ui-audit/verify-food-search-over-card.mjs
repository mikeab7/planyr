#!/usr/bin/env node
/* verify-food-search-over-card — tapping the search bar while a place card is open (owner 2026-12-31, two iPhone screenshots: the card jumped
 * up over the search bar and the results floated on the card). Phone emulation with the iOS keyboard MODEL (lib/foodIosPage.mjs): layout height
 * unchanged, visual viewport shrinks. It is not a real iPhone keyboard.
 *   BAR    the search bar is the thing on screen at its own spot, the card is not over it, the results are fully above the keyboard
 *   BACK   the keyboard's ✓ (a bare blur) closes the list, shows the matches, and the card comes back where it was
 *   DRAFT  a half-typed visit survives searching and coming back
 *   CARD   (reverse) a field INSIDE the card still pins the card above the keyboard
 *   SIDE   the same with the phone held sideways (docked card)
 * Usage: fixture build + `npx vite preview --port 4180`, then node ui-audit/verify-food-search-over-card.mjs [baseUrl] [--webkit] [--shots=<dir>] */
import { chromium, webkit } from "playwright";
import { open, openPlace, searchBox } from "./lib/foodIosPage.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const WK = process.argv.includes("--webkit");
const SHOTS = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
let bad = 0;
const row = (arm, ok, d = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${arm}${d ? " — " + d : ""}`); };
const CARD = '[data-testid="food-bottom-sheet"], [data-testid="food-visit-panel"]';
// what is really painted on top at the middle of the search box, and how the card / list / keyboard sit
const look = (page) => page.evaluate((sel) => {
  const i = document.querySelector('input[aria-label="Search restaurants"]'), b = i.getBoundingClientRect();
  const card = document.querySelector(sel), list = document.querySelector('[data-testid="food-search-results"]'), panel = list?.parentElement;
  const c = card?.getBoundingClientRect();
  return { top: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === i, cardSeen: !!card && getComputedStyle(card).visibility !== "hidden", cardTop: c ? Math.round(c.top) : null,
    list: !!list, listBottom: panel ? Math.round(panel.getBoundingClientRect().bottom) : null, kbTop: window.__kb.band().bottom, kb: window.__kb.open };
}, CARD);

const b = WK ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
async function run(phone, label) {
  const { ctx, page, errs } = await open(b, phone, "ios");
  await assertMeasurable(page, "verify-food-search-over-card");
  const box = searchBox(page);
  await openPlace(page, "aburi", "Aburi");
  const before = await look(page);
  row(`${label} known answer: card open, keyboard down, list closed`, before.cardSeen && !before.kb && !before.list, JSON.stringify(before));
  await box.tap(); await page.waitForTimeout(900);
  const s = await look(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}-tap-search.png` });
  row(`${label} BAR the keyboard is up and the search bar is still on top`, s.kb && s.top, JSON.stringify(s));
  row(`${label} BAR the card is out of the way, results end above the keyboard`, !s.cardSeen && s.list && s.listBottom <= s.kbTop, `list ends ${s.listBottom}, keyboard ${s.kbTop}`);
  await page.keyboard.press("End"); await page.keyboard.type("x"); await page.keyboard.press("Backspace"); await page.waitForTimeout(900);
  row(`${label} BAR still true while typing`, (await look(page)).top);
  await box.evaluate((e) => e.blur()); await page.waitForTimeout(900);
  const d = await look(page);
  row(`${label} BACK ✓ closes the list and the card is back where it was`, !d.list && d.cardSeen && Math.abs(d.cardTop - before.cardTop) < 3, JSON.stringify(d));

  await page.getByTestId("food-log-visit-btn").tap(); await page.waitForTimeout(600);
  const notes = page.getByTestId("visit-notes-input");
  await notes.scrollIntoViewIfNeeded(); await notes.tap(); await page.keyboard.type("half typed"); await page.waitForTimeout(900);
  const n = await page.evaluate((sel) => { const c = document.querySelector(sel).getBoundingClientRect(), f = document.activeElement.getBoundingClientRect(); return { cardBottom: Math.round(c.bottom), kbTop: window.__kb.band().bottom, field: Math.round(f.bottom) }; }, CARD);
  row(`${label} CARD its own field still pins it above the keyboard`, Math.abs(n.cardBottom - n.kbTop) <= 2 && n.field <= n.kbTop, JSON.stringify(n));
  await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(700);
  // a full-height form covers the header on an upright phone, so go in the way the keyboard "previous field" arrow does
  await box.focus(); await page.waitForTimeout(700);
  const g = await look(page);
  row(`${label} DRAFT searching over an open form: the bar is on top`, g.top && !g.cardSeen, JSON.stringify(g));
  await box.evaluate((e) => e.blur()); await page.waitForTimeout(700);
  row(`${label} DRAFT the half-typed note is still there`, (await notes.inputValue()) === "half typed" && (await look(page)).cardSeen);
  row(`${label} no page errors`, errs.length === 0, errs.join("|"));
  await ctx.close();
}
try { await Promise.all([run("iPhone 15", "upright"), run("iPhone 15 landscape", "sideways")]); } finally { await b.close(); }
console.log(bad ? `\n${bad} FAILED` : "\nall passed"); process.exit(bad ? 1 : 0);
