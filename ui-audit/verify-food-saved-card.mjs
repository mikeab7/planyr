#!/usr/bin/env node
/* verify-food-saved-card — the Food place card right after "Log this visit" on an iPhone (2026-12-25, owner's screenshot of Phat Eatery: the green
 * "Visit saved" box cut off at its top, and the visit just logged hidden behind the "Log a visit" bar).
 *
 *   N1  the notice is whole: its top edge is below the sticky header, with a visible gap (the header used to paint over its top edge)
 *   N2  the notice is a slim strip and its "Edit visit" button still has a 44-tall touch area
 *   V1  when everything fits on the screen NOTHING hides behind the bar: the last visit row ends above "Log a visit" and the list has no scroll left
 *       (the sheet's height used to leave out the phone's bottom safe area, so exactly that much was always hidden)
 *   V2  pulled down to its lowest stop, the bar does not cover the score pills
 *   G1  even spacing: the ink gap above and below the pills row is one group step (+/-2)
 *   E1  "Edit visit" opens the form, and saving it shows a whole "Changes saved" notice
 * Chromium iPhone emulation with a REAL injected safe-area inset (CDP; WebKit on Linux reports 0 and cannot be given one), light and dark, the small and the large
 * phone, with and without dishes, a first and a repeat visit. The inset is read back as the known-answer arm: a run whose inset is not applied is VOID.
 *
 * Usage: build with the fixture env (ui-audit/lib/foodFixture.mjs), `npx vite preview --port 4180`, then
 *   node ui-audit/verify-food-saved-card.mjs [baseUrl] [--shots=<dir>]
 *   --live [baseUrl]: the DEPLOYED site as the test account; every row it writes is deleted at the end.
 *   FOOD_FIXTURE_HOST=<the live Supabase host> node … https://planyr.io : the DEPLOYED bundle with every data call mocked (no login needed, nothing written).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { open, openPlace, LIVE, BASE, touchSession, cleanupLive, closeLeakedLive } from "./lib/foodIosPage.mjs";
import { setSafeAreas, readSafeAreas } from "./lib/foodPhoneKit.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const SHOTS = (process.argv.find((a) => a.startsWith("--shots=")) || "").slice(8);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const GROUP_STEP = 16; // src/workspaces/food/lib/foodType.js
const results = [];
const check = (id, ok, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail ? "  — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CASES = [
  { phone: "iPhone 15 Pro Max", scheme: "dark", inset: 34, dishes: 0 },
  { phone: "iPhone 15", scheme: "light", inset: 34, dishes: 1 },
  { phone: "iPhone SE", scheme: "dark", inset: 0, dishes: 0 },
  { phone: "iPhone 15", scheme: "dark", inset: 34, dishes: 0, repeat: true },
];

const read = (page) => page.evaluate(() => {
  const sheet = document.querySelector('[data-testid="food-bottom-sheet"]');
  const q = (id) => sheet.querySelector(`[data-testid="${id}"]`);
  const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height }; };
  const scroller = sheet.children[1];
  const rows = [...sheet.querySelectorAll('[data-testid="food-visit-card"]')];
  const pills = q("food-score-pills") ? [...q("food-score-pills").querySelectorAll("[data-chip]")] : [];
  const below = sheet.querySelector('[data-section-label-text], [data-testid="food-add-dish-btn"]');
  const link = q("food-directions-link");
  const edit = q("food-saved-edit-btn");
  let editHit = 0;
  if (edit) { const b = edit.getBoundingClientRect(); const x = b.left + b.width / 2; for (let y = b.top - 30; y < b.bottom + 30; y++) if (document.elementFromPoint(x, y) === edit) editHit++; }
  return {
    header: box(sheet.querySelector('[data-sheet-sticky="top"]')), notice: box(q("food-save-confirmation")), noticeText: q("food-save-confirmation")?.textContent,
    address: link ? box(link) : null, editHit, bar: box(q("food-actions-row")), lastRow: box(rows.at(-1)), rows: rows.length, pill: box(pills[0]), below: box(below), belowIsLabel: below?.hasAttribute("data-section-label-text"),
    hidden: scroller.scrollHeight - scroller.clientHeight, scrollTop: scroller.scrollTop, sheet: box(sheet), snap: sheet.dataset.sheetSnap, vh: innerHeight, dark: getComputedStyle(sheet).backgroundColor,
  };
});

function checkNotice(tag, m) {
  check(`${tag} N1 the notice clears the header`, m.notice && m.header && m.notice.top - m.header.bottom >= 0, `gap ${m.notice && (m.notice.top - m.header.bottom).toFixed(1)}`);
}

async function runCase(br, c) {
  const tag = `[${c.phone} ${c.scheme}${c.dishes ? " +dish" : ""}${c.repeat ? " repeat" : ""}]`;
  const { ctx, page, errs } = await open(br, c.phone, "ios");
  try {
    await page.emulateMedia({ colorScheme: c.scheme });
    await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), c.scheme);
    const context = page.context();
    if (c.inset) await setSafeAreas(context, page, { top: 0, left: 0, right: 0, bottom: c.inset });
    const got = await readSafeAreas(page);
    check(`${tag} KNOWN ANSWER: the safe-area inset is applied`, got.bottom === c.inset, JSON.stringify(got));
    await assertMeasurable(page, "verify-food-saved-card");
    await (c.repeat || LIVE ? openPlace(page, "aburi sushi", /aburi/i) : openPlace(page, "fadi", /fadi/i));
    await page.locator('[data-testid="food-log-visit-btn"]').tap();
    await sleep(500);
    const slider = page.locator('[data-testid="visit-food-group"] input[type="range"]');
    await slider.fill("8.5");
    if (c.dishes) { await page.locator('[data-testid="visit-dish-name"]').first().fill("Beef rendang"); await page.evaluate(() => document.activeElement?.blur?.()); await sleep(300); const s = page.locator('[data-testid="visit-dish-row"] input[type="range"]').first(); await s.fill("9"); }
    await page.evaluate(() => document.activeElement?.blur?.());
    await sleep(300);
    await page.getByRole("button", { name: "Log this visit" }).tap();
    await page.waitForSelector('[data-testid="food-save-confirmation"]', { timeout: 20000 });
    await sleep(700);
    const m = await read(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(/[^\w]+/g, "_")}saved.png` });
    checkNotice(tag, m);
    check(`${tag} N2 slim notice, 44-tall Edit visit`, m.notice.h <= 36 && m.editHit >= 43, `height ${m.notice.h}, touch ${m.editHit}`);
    const fits = m.sheet.h < m.vh - 66;
    check(`${tag} V1 the visit just logged is on screen`, m.rows > 0 && (!fits || (m.lastRow.bottom <= m.bar.top + 1 && m.hidden <= 1)), `rows ${m.rows}, row ends ${(m.bar.top - m.lastRow.bottom).toFixed(1)} above the bar, hidden ${m.hidden}, scrolled ${m.scrollTop}, ${fits ? "fits" : "taller than the screen"}`);
    const above = m.pill.top - m.notice.bottom;
    check(`${tag} G1 even spacing around the pills`, Math.abs(above - GROUP_STEP) <= 2 && (!m.belowIsLabel || Math.abs(m.below.top - m.pill.bottom - GROUP_STEP) <= 2), `above ${above.toFixed(1)}, below ${(m.below.top - m.pill.bottom).toFixed(1)}`);
    // Edit visit → save → "Changes saved"
    await page.locator('[data-testid="food-saved-edit-btn"]').tap();
    await page.waitForSelector('[data-testid="food-visit-card-editing"]');
    await sleep(400);
    await page.getByRole("button", { name: "Save changes" }).tap();
    await page.waitForFunction(() => /Changes saved/.test(document.querySelector('[data-testid="food-save-confirmation"]')?.textContent || ""), null, { timeout: 20000 });
    await sleep(600);
    const e = await read(page);
    checkNotice(`${tag} edited:`, e);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(/[^\w]+/g, "_")}edited.png` });
    await page.waitForSelector('[data-testid="food-save-confirmation"]', { state: "detached", timeout: 12000 });
    await sleep(400);
    const g = await read(page);
    check(`${tag} V1 still nothing hidden once the notice goes`, g.sheet.h >= g.vh - 66 || g.hidden <= 1, `hidden ${g.hidden}`);
    check(`${tag} G1 address to pills`, Math.abs(g.pill.top - (g.address.bottom - 8) - GROUP_STEP) <= 2, `${(g.pill.top - g.address.bottom + 8).toFixed(1)}`);
    // lowest stop: flick the handle down by a third
    const t = await touchSession(page);
    const y = g.sheet.top + 12;
    await t.drag(200, y, y + (g.sheet.h - (g.pill.bottom - g.sheet.top)) * 0.9, { ms: 900, steps: 20 });
    await t.detach();
    await sleep(500);
    const p = await read(page).catch(() => null);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(/[^\w]+/g, "_")}low.png` });
    check(`${tag} V2 lowest stop: the bar leaves the pills readable`, p && p.bar.top >= p.pill.bottom, p ? `snap ${p.snap}, bar ${(p.bar.top - p.pill.bottom).toFixed(1)} below the pills` : "the card closed");
    check(`${tag} no page errors`, !errs.length, errs[0] || "");
  } catch (err) { check(`${tag} aborted`, false, String(err.message).split("\n")[0]); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(/[^\w]+/g, "_")}abort.png` }).catch(() => {}); }
  finally { await ctx.close(); }
}

const br = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
try {
  if (LIVE) for (const c of CASES) await runCase(br, c); // one account, one row set: in turn
  else await Promise.all([0, 1].map(async (k) => { for (let i = k; i < CASES.length; i += 2) await runCase(br, CASES[i]); }));
} finally {
  await closeLeakedLive();
  await br.close();
  if (LIVE) { const c = await cleanupLive(); check("CLEANUP: no throwaway rows left", c.left === 0 && !c.error, JSON.stringify(c)); }
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed (${BASE})`);
process.exit(bad ? 1 : 0);
