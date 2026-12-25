#!/usr/bin/env node
/* verify-food-keyboard-dismiss — on a phone the on-screen keyboard goes away when typing is finished (2026-12-25, owner: "once I click on one of
 * these options from the drop down, the keyboard should go away").
 * What it can prove: which element has FOCUS (an iOS keyboard is up exactly while a text field has focus). Linux WebKit draws no real keyboard.
 *   K1 tapping a search result: focus leaves the search box, the place card opens (first tap registers)
 *   K3 pressing the Search key (Enter) with nothing highlighted closes the keyboard, results stay on screen
 *   K4 reopening search after a pick: the box takes focus and results show again
 *   K5 a search with no matches: "Drop a pin" closes the keyboard
 *   K6 DESKTOP (mouse): picking a result keeps focus (keyboard-only use), place still opens
 * Usage: build with the fixture env (ui-audit/lib/foodFixture.mjs), `npx vite preview --port 4180`, then node ui-audit/verify-food-keyboard-dismiss.mjs [baseUrl]
 */
import { webkit, chromium } from "playwright";
import { open, searchBox } from "./lib/foodIosPage.mjs";

const results = [];
const check = (id, ok, d = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id}${d ? "  — " + d : ""}`); };
const focused = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}${a.type ? ":" + a.type : ""}${a.getAttribute("data-testid") ? "#" + a.getAttribute("data-testid") : ""}` : "none"; });
const typing = async (page) => /^(INPUT:(search|text)|TEXTAREA)/.test(await focused(page));
const rows = (page) => page.locator('[data-testid="food-search-results"] [role=option], [data-testid="food-search-results"] button');
const sheet = (page) => page.locator('[data-testid="food-bottom-sheet"], [data-testid="food-visit-panel"]');

const wk = await webkit.launch();
try {
  const { ctx, page } = await open(wk, "iPhone 15", "ios");
  const mq = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  check("arm: phone emulation is a coarse pointer (known answer)", mq === true);
  const box = searchBox(page);

  await box.tap(); await page.keyboard.type("torchy", { delay: 20 }); await page.waitForTimeout(900);
  check("arm: typing leaves the field focused", await typing(page), await focused(page));
  // K3 Search key
  await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("K3 Search key closes the keyboard", !(await typing(page)), await focused(page));
  check("K3 results stay on screen", (await rows(page).count()) > 0);

  // K1 pick
  await box.tap(); await page.waitForTimeout(500);
  const first = rows(page).first();
  await first.tap(); await page.waitForTimeout(1200);
  check("K1 first tap picks the place (card opens)", (await sheet(page).count()) > 0);
  check("K1 keyboard closed after the pick", !(await typing(page)), await focused(page));

  // K4 reopen
  await box.tap(); await page.waitForTimeout(300);
  check("K4 reopened search takes focus", await typing(page), await focused(page));
  await page.keyboard.press("Control+a"); await page.keyboard.type("dao", { delay: 20 }); await page.waitForTimeout(900);
  check("K4 results show again", (await rows(page).count()) > 0);
  // K5 no results
  await page.keyboard.press("Control+a"); await page.keyboard.type("zzqxjv", { delay: 20 }); await page.waitForTimeout(1500);
  const drop = page.getByTestId("food-search-drop-pin");
  if (await drop.count()) { await drop.tap(); await page.waitForTimeout(600); check("K5 Drop a pin closes the keyboard", !(await typing(page)), await focused(page)); }
  else check("K5 no-results state reachable", false, "drop-pin button not shown");
  await ctx.close();
} finally { await wk.close(); }

const ch = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || "/opt/pw-browsers/chromium" });
try {
  const { ctx, page } = await open(ch, "desktop", "ios");
  const box = searchBox(page);
  await box.click(); await page.keyboard.type("torchy", { delay: 20 }); await page.waitForTimeout(900);
  await rows(page).first().click(); await page.waitForTimeout(1200);
  check("K6 desktop: place opens", (await sheet(page).count()) > 0);
  check("K6 desktop: focus stays in the search box", (await focused(page)).includes("food-search-box"), await focused(page));
  await ctx.close();
} finally { await ch.close(); }

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
