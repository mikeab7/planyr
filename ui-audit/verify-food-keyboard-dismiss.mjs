#!/usr/bin/env node
/* verify-food-keyboard-dismiss — on a phone the on-screen keyboard goes away when typing is finished (2026-12-25, owner: "once I click on one of
 * these options from the drop down, the keyboard should go away").
 * What it can prove: which element has FOCUS (an iOS keyboard is up exactly while a text field has focus). Linux WebKit draws no real keyboard.
 *   K1 tapping a search result: focus leaves the search box, the place card opens (first tap registers)
 *   K3 pressing the Search key (Enter) with nothing highlighted closes the keyboard and the list (the matches are on the map, 2026-12-31)
 *   K4 reopening search after a pick: the box takes focus and results show again
 *   K5 a search with no matches: "Drop a pin" closes the keyboard
 *   K6 DESKTOP (mouse): picking a result keeps focus (keyboard-only use), place still opens
 * HONEST LIMIT: arms M1/V1/V2/D1 pass on the OLD build too (WebKit on Linux drops focus on a map press, a button tap, or when the form unmounts), so they are
 * smoke tests that the new calls do no harm; only K1/K3 (and the desktop arm K6) are red-without-the-fix. Whether a real iPhone keeps the keyboard there needs a device.
 * Usage: build with the fixture env (ui-audit/lib/foodFixture.mjs), `npx vite preview --port 4180`, then node ui-audit/verify-food-keyboard-dismiss.mjs [baseUrl]
 */
import { webkit, chromium } from "playwright";
import { open, searchBox } from "./lib/foodIosPage.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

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
  await assertMeasurable(page, "verify-food-keyboard-dismiss");
  const box = searchBox(page);

  await box.tap(); await page.keyboard.type("torchy", { delay: 20 }); await page.waitForTimeout(900);
  check("arm: typing leaves the field focused", await typing(page), await focused(page));
  // K3 Search key
  await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("K3 Search key closes the keyboard", !(await typing(page)), await focused(page));
  check("K3 the list closes so the matches on the map show", (await rows(page).count()) === 0);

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
} finally { /* second phone session below */  }
{
  const { ctx, page } = await open(wk, "iPhone 15", "ios");
  const box = searchBox(page);
  // M1 a finger dragging the map puts the keyboard away
  await box.tap(); await page.keyboard.type("tor", { delay: 20 }); await page.waitForTimeout(500);
  check("arm M1: search focused before the drag", await typing(page), await focused(page));
  const mb = await page.getByTestId("food-map").boundingBox();
  const sx = mb.x + mb.width / 2, sy = mb.y + mb.height * 0.75;
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 60, sy + 40, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(400);
  check("M1 dragging the map closes the keyboard", !(await typing(page)), await focused(page));
  // V1/V2 visit form: Cancel, then Log
  await box.fill(""); await page.evaluate(() => document.activeElement?.blur?.());
  await box.tap(); await page.keyboard.type("fadi", { delay: 20 }); await page.waitForTimeout(900);
  await rows(page).first().tap(); await page.waitForTimeout(1200);
  await page.getByTestId("food-log-visit-btn").tap(); await page.waitForTimeout(600);
  const notes = page.getByTestId("visit-notes-input");
  await notes.tap(); await page.keyboard.type("great", { delay: 20 });
  check("arm V: notes box focused", await typing(page), await focused(page));
  await page.getByRole("button", { name: "Cancel" }).tap(); await page.waitForTimeout(500);
  check("V1 Cancel on the visit form closes the keyboard", !(await typing(page)), await focused(page));
  await page.getByTestId("food-log-visit-btn").tap(); await page.waitForTimeout(600);
  await page.getByTestId("visit-notes-input").tap(); await page.keyboard.type("again", { delay: 20 });
  await page.getByRole("button", { name: "Log this visit" }).tap(); await page.waitForTimeout(300);
  check("V2 Log this visit closes the keyboard", !(await typing(page)), await focused(page));
  await page.waitForSelector('[data-testid="food-save-confirmation"]', { timeout: 15000 }).catch(() => {});
  // D1/D2 dish editor on a place that already has a visit (Aburi)
  await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForSelector('[data-testid="food-map"]'); await page.waitForTimeout(1500);
  await searchBox(page).tap(); await page.keyboard.type("aburi", { delay: 20 }); await page.waitForTimeout(900);
  await rows(page).first().tap(); await page.waitForTimeout(1200);
  const add = page.getByTestId("food-add-dish-btn");
  if (await add.count()) {
    await add.tap(); await page.waitForTimeout(500);
    await page.getByTestId("dish-name-input").first().fill("Test dish"); await page.getByTestId("dish-name-input").first().tap();
    check("arm D: dish name focused", await typing(page), await focused(page));
    await page.getByTestId("dish-save-btn").tap(); await page.waitForTimeout(500);
    const stillOpen = await page.getByTestId("dish-edit-row").count();
    check("D2 Save & add another keeps the editor open for the next dish", stillOpen > 0, `editor=${stillOpen} (focus after a button tap is the browser's own; the code does not blur here)`);
    await page.getByTestId("dish-name-input").first().tap(); await page.keyboard.type("x");
    await page.getByTestId("dish-save-close-btn").tap(); await page.waitForTimeout(400);
    check("D1 Save & close on the dish editor closes the keyboard", !(await typing(page)), await focused(page));
  } else check("arm D: add-dish button reachable", false);
  await ctx.close();
}
try {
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
