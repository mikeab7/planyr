#!/usr/bin/env node
/* verify-food-tap-speed — every Food save answers ON THE TAP, not after the network (2027-01-01, owner: "when I click log a visit, it
 * almost seems like it doesn't log it for a second"). Writes are held for DELAY ms; each row times tap -> what he sees.
 *   T1 Log this visit: the form is gone and "Saving visit…" shows long before the write answers; then "✓ Visit saved", with its dish
 *   T2 it sends exactly two writes (visit, dishes in one) and reads nothing back
 *   F1 a refused save brings the form back with everything typed, and no phantom visit
 *   F2 refused AFTER the card was closed: a retry bar keeps it, and Try again saves it
 *   W1 "Want to try" flips on the tap, and flips back (saying so) when refused
 *   N  local taps for the record: open a place, open the form, Map -> List -> Map
 * Chromium iPhone 15 on the mocked fixture (nothing real is written). Build with the fixture env (lib/foodFixture.mjs), `npx vite
 * preview --port 4180`, then `node ui-audit/verify-food-tap-speed.mjs [baseUrl]`. */
import { chromium } from "playwright";
import { open, openPlace, closeLeakedLive } from "./lib/foodIosPage.mjs";
import { SUPABASE_HOST } from "./lib/foodFixture.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const DELAY = 1500;
const results = [];
const check = (id, ok, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail ? "  — " + detail : ""}`); };
const note = (id, detail) => console.log(`INFO  ${id}  — ${detail}`);

async function session(br) {
  const o = await open(br, "iPhone 15", "ios");
  const net = { fail: false, writes: [], reads: 0 };
  await o.page.route((u) => u.hostname === SUPABASE_HOST && /\/rest\/v1\/food_(visits|dishes|wishlist)/.test(u.pathname), async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    if (req.method() === "GET") { net.reads++; return route.fallback(); }
    net.writes.push(`${req.method()} ${new URL(req.url()).pathname.split("/").pop()}`);
    await new Promise((r) => setTimeout(r, DELAY));
    if (net.fail) return route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "server said no" }) });
    return route.fallback();
  });
  await assertMeasurable(o.page, "verify-food-tap-speed");
  return { ...o, net };
}

// Milliseconds from the tap until `fn` is true in the page (polled every frame).
async function timed(page, locator, fn) {
  await page.evaluate(() => { window.__t0 = null; document.addEventListener("click", () => { window.__t0 = performance.now(); }, { capture: true, once: true }); });
  await locator.tap();
  const h = await page.waitForFunction(`(${fn})() && window.__t0 != null && (performance.now() - window.__t0) + 1`, null, { polling: "raf", timeout: 15000 });
  return Math.round(await h.jsonValue());
}
const q = (id) => `!!document.querySelector('[data-testid="${id}"]')`;
const saidSaved = `() => /Visit saved/.test(document.querySelector('[data-testid="food-save-confirmation"]')?.textContent || "")`;

async function fillVisit(page, { dish = "Beef rendang" } = {}) {
  await page.locator('[data-testid="food-log-visit-btn"]').tap();
  await page.locator('[data-testid="visit-food-group"] input[type="range"]').fill("8.5");
  await page.locator('[data-testid="visit-dish-name"]').first().fill(dish);
  await page.locator('[data-testid="visit-notes-input"]').fill("keep me");
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.waitForTimeout(500);
}
const submit = (page) => page.locator('[data-testid="visit-form-actions"] button[type="submit"]');

const br = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {});
try {
  { // T1 / T2
    const { ctx, page, net, errs } = await session(br);
    await openPlace(page, "fadi", /fadi/i);
    await fillVisit(page);
    net.writes.length = 0; net.reads = 0;
    const reacted = await timed(page, submit(page), `() => !${q("visit-form-actions")} && /Saving visit/.test(document.body.textContent)`);
    check("T1 the form closes and says Saving on the tap", reacted < DELAY / 2, `${reacted} ms with writes held ${DELAY} ms`);
    await page.waitForFunction(`(${saidSaved})()`, null, { timeout: 15000 });
    check("T1 then confirms, and the dish is listed", /Beef rendang/.test(await page.locator('[data-testid="food-dishes-section"]').textContent()));
    check("T2 two writes, no read-back", net.writes.join(",") === "POST food_visits,POST food_dishes" && net.reads === 0, `${net.writes.join(",")} · reads ${net.reads}`);
    check("no page errors", !errs.length, errs.join(" | "));
    await ctx.close();
  }
  { // F1
    const { ctx, page, net } = await session(br);
    await openPlace(page, "fadi", /fadi/i);
    await fillVisit(page);
    net.fail = true;
    await submit(page).tap();
    await page.waitForSelector('[data-testid="visit-form-actions"]', { state: "hidden" });
    await page.waitForSelector('[data-testid="visit-form-actions"]', { timeout: 15000 });
    const kept = await page.evaluate(() => ({ notes: document.querySelector('[data-testid="visit-notes-input"]').value, dish: document.querySelector('[data-testid="visit-dish-name"]').value, said: /server said no/.test(document.body.textContent), phantom: document.querySelectorAll('[data-testid="food-visit-card"]').length, saved: /Visit saved|Saving visit/.test(document.body.textContent) }));
    check("F1 refused save: form back with every entry, error said, no phantom", kept.notes === "keep me" && kept.dish === "Beef rendang" && kept.said && !kept.phantom && !kept.saved, JSON.stringify(kept));
    await ctx.close();
  }
  { // F2
    const { ctx, page, net } = await session(br);
    await openPlace(page, "fadi", /fadi/i);
    await fillVisit(page);
    net.fail = true;
    await submit(page).tap();
    await page.locator('[data-testid="food-panel-close"]').tap();
    await page.waitForSelector('[data-testid="food-save-failed"]', { timeout: 15000 });
    net.fail = false; net.writes.length = 0;
    await page.locator('[data-testid="food-save-retry"]').tap();
    await page.waitForTimeout(DELAY * 2 + 1000);
    const bar = await page.locator('[data-testid="food-save-failed"]').count();
    check("F2 card closed mid-save: the bar keeps it and Try again saves it", bar === 0 && net.writes.join(",") === "POST food_visits,POST food_dishes", net.writes.join(","));
    await ctx.close();
  }
  { // W1
    const { ctx, page, net } = await session(br);
    await openPlace(page, "fadi", /fadi/i);
    const btn = page.locator('[data-testid="food-wishlist-toggle"]');
    const on = await timed(page, btn, `() => document.querySelector('[data-testid="food-wishlist-toggle"]')?.getAttribute("aria-pressed") === "true"`);
    check("W1 Want to try flips on the tap", on < DELAY / 2, `${on} ms`);
    await page.waitForTimeout(DELAY + 500);
    net.fail = true;
    await btn.tap();
    await page.waitForTimeout(DELAY + 800);
    check("W1 refused: flips back and says so", (await btn.getAttribute("aria-pressed")) === "true" && /server said no/.test(await page.textContent("body")));
    await ctx.close();
  }
  { // N
    const { ctx, page } = await session(br);
    await openPlace(page, "fadi", /fadi/i);
    note("open the log form", `${await timed(page, page.locator('[data-testid="food-log-visit-btn"]'), `() => ${q("visit-form-actions")}`)} ms`);
    await page.locator('[data-testid="food-panel-close"]').tap();
    const list = page.getByRole("radio", { name: "List" }).or(page.getByRole("button", { name: "List" })).first();
    const map = page.getByRole("radio", { name: "Map" }).or(page.getByRole("button", { name: "Map" })).first();
    note("Map -> List", `${await timed(page, list, `() => !${q("food-map")}`)} ms`);
    note("List -> Map (map element back)", `${await timed(page, map, `() => ${q("food-map")}`)} ms`);
    await ctx.close();
  }
} finally { await closeLeakedLive(); await br.close(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
