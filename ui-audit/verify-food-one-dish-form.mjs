#!/usr/bin/env node
/* verify-food-one-dish-form — a dish is entered through the SAME form everywhere (2026-12-25, owner: "the input, if it's in the overall restaurant
 * like pill, is different than if it's solo").
 *
 *   F  the visit form's dish row, "+ Add a dish" on the card, and the dish sheet (edit) show the same fields, in the same order, with the
 *      same words, type sizes and control heights. KNOWN ANSWER: the same comparison against the Food rating group must report a difference.
 *   W  what each door writes: add alone (dated today), edit (same row, nothing new), a new rating of a saved dish (a new row, course + price kept, older one stays),
 *      delete (every rating), log a visit with two dishes after removing a third, and an unnamed rated dish is refused, not dropped.
 * Usage: build with the fixture env (ui-audit/lib/foodFixture.mjs), `npx vite preview --port 4180`, then
 *   node ui-audit/verify-food-one-dish-form.mjs [baseUrl] [--shots=<dir>]
 *   FOOD_FIXTURE_HOST=<the live Supabase host> node … https://planyr.io : the DEPLOYED bundle with every data call mocked (nothing written). */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { open, openPlace } from "./lib/foodIosPage.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const SHOTS = (process.argv.find((a) => a.startsWith("--shots=")) || "").slice(8);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (id, ok, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail ? "  — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tid = (id) => `[data-testid="${id}"]`;

/** What a person sees of a form: every field from its name box to its note box, as "kind|words|text size|height". */
const shape = (page, root, first, last) => page.evaluate(([r, a, b]) => {
  const box = document.querySelector(r); if (!box) return null;
  const all = [...box.querySelectorAll("input,textarea,select,button,span,div")];
  const from = a ? all.indexOf(box.querySelector(a)) : 0, to = b ? all.indexOf(box.querySelector(b)) : all.length - 1;
  const out = [];
  for (const e of all.slice(from, to + 1)) {
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || (e.tagName === "BUTTON" && /order-again/.test(e.dataset.testid || ""));
    const label = !e.children.length && getComputedStyle(e).textTransform === "uppercase";
    if (!field && !label) continue;
    const cs = getComputedStyle(e);
    out.push([e.tagName === "DIV" || e.tagName === "SPAN" ? "label" : e.type || e.tagName, label ? e.textContent.trim() : e.placeholder || e.textContent.trim().replace(/^\W+/, ""), cs.fontSize, cs.fontWeight, Math.round(e.getBoundingClientRect().height)].join("|"));
  }
  return out;
}, [root, first, last]);

const blur = (page) => page.evaluate(() => document.activeElement?.blur?.());

async function run(br, phone, scheme) {
  const tag = `[${phone} ${scheme}]`;
  const { ctx, page, errs, state } = await open(br, phone, "ios", { dishes: true });
  await assertMeasurable(page, "verify-food-one-dish-form");
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${phone.replace(/\W+/g, "")}-${scheme}-${n}.png` }); };
  const ourWrites = (m) => state.writes.filter((w) => w.table === "food_dishes" && (!m || w.method === m));
  try {
    await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), scheme);
    Object.assign(state.dishes[0], { course: "starter", price_cents: 1850 }); // an older dish stored with a course + price
    await page.reload(); await page.waitForSelector(tid("food-map"));
    await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), scheme);
    await sleep(1200);
    await openPlace(page, "aburi sushi", /aburi/i);

    // 1. alone, from the card
    await page.locator(tid("food-add-dish-btn")).tap(); await sleep(500);
    const alone = await shape(page, tid("dish-edit-row"), tid("dish-name-input"), tid("dish-note-input"));
    await page.locator(tid("dish-name-input")).fill("Beef Roti");
    await page.locator(`${tid("dish-edit-row")} input[type=range]`).fill("8.25");
    await page.locator(`${tid("dish-edit-row")} ${tid("dish-order-again-yes")}`).tap();
    await page.locator(tid("dish-note-input")).fill("extra curry"); await blur(page); await sleep(500);
    await shot("alone");
    await page.locator(tid("dish-save-close-btn")).tap(); await sleep(700);
    const added = ourWrites("POST")[0]?.body;
    check(`${tag} W1 a dish added alone is written once, dated today`, ourWrites("POST").length === 1 && added.name === "Beef Roti" && added.score === 8.25 && added.order_again === "yes" && added.note === "extra curry" && !!added.rated_on, JSON.stringify(added));

    // 2. the dish sheet: edit, then rate again
    const rowOf = (name) => page.locator(tid("dish-row")).filter({ hasText: name });
    await rowOf("Aburi Salmon").tap(); await sleep(500);
    const sheet = await shape(page, tid("dish-sheet"), tid("dish-sheet-name"), tid("dish-sheet-note"));
    await shot("sheet");
    await page.locator(tid("dish-sheet-note")).fill("torch it twice"); await blur(page); await sleep(400);
    await page.locator(tid("dish-sheet-done")).tap(); await sleep(700);
    check(`${tag} W2 an edit changes that rating and adds none`, ourWrites("PATCH").length === 1 && ourWrites("PATCH")[0].body.note === "torch it twice" && !("price_cents" in ourWrites("PATCH")[0].body) && ourWrites("POST").length === 1);
    check(`${tag} W3 the sheet only edits: no Rate again`, (await page.locator(tid("dish-rate-again-btn")).count()) === 0);
    // a new rating of a saved dish: "+ Add a dish" and its name
    await page.locator(tid("food-add-dish-btn")).tap(); await sleep(400);
    await page.locator(tid("dish-name-input")).fill("aburi salmon"); await sleep(300);
    await page.locator(tid("dish-suggestion")).first().tap(); await sleep(200);
    await page.locator(`${tid("dish-edit-row")} input[type=range]`).fill("9"); await blur(page); await sleep(400);
    await page.locator(tid("dish-save-close-btn")).tap(); await sleep(700);
    check(`${tag} W4 picking a saved dish in the add form adds a rating, keeps the old one, carries its note, course and price`, state.dishes.filter((d) => /aburi salmon/i.test(d.name)).length === 2 && (({ name, note, course, price_cents }) => name === "Aburi Salmon Nigiri" && note === "torch it twice" && course === "starter" && price_cents === 1850)(ourWrites("POST").at(-1).body), JSON.stringify(ourWrites("POST").at(-1).body));
    // delete takes every rating
    await rowOf("Aburi Salmon").tap(); await sleep(400);
    await page.locator(tid("dish-row-delete")).tap(); await page.locator(tid("dish-row-delete-confirm")).tap(); await sleep(900);
    check(`${tag} W5 delete removes every rating of the dish and only that dish`, !state.dishes.some((d) => /aburi salmon/i.test(d.name)) && state.dishes.some((d) => d.name === "Beef Roti"));

    // 3. inside a visit
    await page.locator(tid("food-log-visit-btn")).tap(); await sleep(600);
    const inVisit = await shape(page, tid("visit-dish-row"), tid("visit-dish-name"), tid("visit-dish-note"));
    const food = await shape(page, tid("visit-food-group"));
    check(`${tag} KNOWN ANSWER: the comparison tells two different forms apart`, JSON.stringify(food) !== JSON.stringify(inVisit) && food.length > 0);
    check(`${tag} F1 in a visit = added alone`, inVisit?.length >= 8 && JSON.stringify(inVisit) === JSON.stringify(alone), JSON.stringify(inVisit) === JSON.stringify(alone) ? `${alone.length} parts` : `\n   visit ${JSON.stringify(inVisit)}\n   alone ${JSON.stringify(alone)}`);
    check(`${tag} F2 edit = added alone`, JSON.stringify(sheet) === JSON.stringify(alone), JSON.stringify(sheet) === JSON.stringify(alone) ? "" : `\n   sheet ${JSON.stringify(sheet)}`);
    const rows = page.locator(tid("visit-dish-row"));
    await rows.nth(0).locator("input[type=range]").fill("6"); // rated, no name
    await page.getByRole("button", { name: "Log this visit" }).tap(); await sleep(400);
    check(`${tag} W6 a rated dish with no name is refused out loud`, (await page.locator(tid("visit-dish-error")).count()) === 1 && !state.writes.some((w) => w.table === "food_visits"));
    await page.locator(tid("visit-dish-add")).tap(); await page.locator(tid("visit-dish-add")).tap(); await sleep(300);
    await rows.nth(0).locator(tid("visit-dish-name")).fill("Hainan Chicken");
    await rows.nth(1).locator(tid("visit-dish-name")).fill("Wrong One");
    await rows.nth(2).locator(tid("visit-dish-name")).fill("Mango Sago"); await rows.nth(2).locator("input[type=range]").fill("9.75");
    await blur(page); await sleep(400);
    await rows.nth(1).locator(tid("visit-dish-remove")).tap(); await sleep(300);
    await rows.nth(0).scrollIntoViewIfNeeded(); await shot("visit");
    const over = await page.evaluate(() => { const s = document.querySelector('[data-testid="food-bottom-sheet"]').children[1]; return s.scrollWidth - s.clientWidth; });
    check(`${tag} no sideways overflow`, over <= 0, `${over}`);
    const before = ourWrites("POST").length;
    await page.getByRole("button", { name: "Log this visit" }).tap(); await page.waitForSelector(tid("food-save-confirmation")); await sleep(500);
    const w = ourWrites("POST").slice(before).flatMap((x) => [x.body].flat()).map((d) => `${d.name}:${d.score}`);
    check(`${tag} W7 the visit saves the two kept dishes, not the removed one`, JSON.stringify(w) === JSON.stringify(["Hainan Chicken:6", "Mango Sago:9.75"]), JSON.stringify(w));
    // 4. a repeat visit rating the same dish again keeps the earlier rating
    await page.locator(tid("food-log-visit-btn")).tap(); await sleep(500);
    await rows.nth(0).locator(tid("visit-dish-name")).fill("beef rot"); await sleep(300);
    await rows.nth(0).locator(tid("dish-suggestion")).first().tap(); await rows.nth(0).locator("input[type=range]").fill("5"); await blur(page); await sleep(300);
    await page.getByRole("button", { name: "Log this visit" }).tap(); await sleep(1500);
    await rowOf("Beef Roti").tap(); await sleep(500);
    check(`${tag} W8 rating a dish again inside a new visit keeps the earlier rating in its history`, (await page.locator(tid("dish-history-entry")).count()) === 2, (await page.locator(tid("dish-sheet-history")).innerText().catch(() => "none")).replace(/\s+/g, " "));
    check(`${tag} no page errors`, !errs.length, errs[0] || "");
  } catch (e) { check(`${tag} aborted`, false, String(e.message).split("\n").slice(0, 3).join(" ")); await shot("abort"); }
  finally { await ctx.close(); }
}
const br = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
await Promise.all([run(br, "iPhone 15", "light"), run(br, "iPhone SE", "dark")]);
await br.close();
const bad = results.filter((r) => !r).length;
console.log(`${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
