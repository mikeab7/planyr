#!/usr/bin/env node
/* verify-food-search-filter — while the search box has text the Food map shows ONLY the matches, like Google (owner 2026-12-31).
 * Real /food against the mocked signed-in Supabase (lib/foodFixture.mjs) and stand-in tiles; pins are read from the map's own pin
 * source. Arms run on a touch phone and on a desktop mouse:
 *   BASE   known answer: with no search his own pins are on the map
 *   TYPE   typing leaves only the matches (saved and never-saved), at the zoom that normally hides never-saved places
 *   KIND   "the capital grill" does not show The Capital Pizza, on the map or in the list
 *   SEARCH the Search key closes the list, puts the keyboard away on a phone, and keeps the map put when a match is on screen
 *   AWAY   with the map looking elsewhere, Search flies to the nearest town's matches only
 *   PICK   picking a match opens it and the other matches stay; closing the card keeps the search
 *   NONE   no matches: an empty map that says so, list stays open with its "Drop a pin" way out
 *   CLEAR  the ✕ and deleting the text both bring every pin back
 *   LIST   a selected restaurant list does not hide matches, and comes back after clearing
 *   FAIL   a failed search never hides pins or claims "No matches"; Try again works
 * Usage: build with the fixture env (see lib/foodFixture.mjs), `npx vite preview --port 4180`, then
 *        node ui-audit/verify-food-search-filter.mjs [baseUrl] [--webkit] [--shots=<dir>] */
import { chromium, webkit, devices } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { makeFixture, installFixture, FIXTURE_UID } from "./lib/foodFixture.mjs";
import { fakeTilePng, parseTileUrl } from "./lib/fakeTile.mjs";
import { openListsMenu } from "./lib/foodListsKit.mjs";

const BASE = process.argv.find((a, i) => i > 1 && a.startsWith("http")) || "http://localhost:4180";
const SHOTS = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
const WK = process.argv.includes("--webkit");
let bad = 0;
const row = (arm, ok, d = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${arm}${d ? " — " + d : ""}`); };
const P = (id, name, lat, lon, address) => ({ id, name, lat, lon, address, category: "restaurant", cuisine: "steak", brand: null, source: "fixture", source_licence: "x", metro: "x", confidence: 0.9 });
const PLACES = [
  P("cg-west", "The Capital Grille", 29.7400, -95.4700, "5365 Westheimer Rd, Houston, TX"), P("cg-sam", "The Capital Grille", 29.7800, -95.4100, "840 W Sam Houston Pkwy N, Houston, TX"),
  P("cg-wood", "The Capital Grille", 30.1600, -95.4600, "1155 Lake Woodlands Dr, The Woodlands, TX"), P("cg-dal", "The Capital Grille", 32.7930, -96.8060, "500 Crescent Ct, Dallas, TX"),
  P("pizza", "The capital pizza", 29.7500, -95.3900, "4837 Bubby Drive, Houston, TX"),
];
const words = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && w !== "the");

async function session(browser, label, ctxOpts, phone) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  const state = makeFixture({ aburi: true });
  state.places.push(...PLACES);
  state.visits.push({ ...state.visits[1], id: "00000000-0000-4000-8000-0000000000c1", place_id: "cg-west", user_id: FIXTURE_UID });
  state.lists = [{ id: "l1", user_id: FIXTURE_UID, name: "Katy Quick", color: "#2F8F83", position: 0 }];
  state.listItems = [{ id: "i1", list_id: "l1", user_id: FIXTURE_UID, place_id: "fx-aburi" }];
  await installFixture(page, state);
  let down = false;
  const cors = { "access-control-allow-origin": "*" };
  await page.route(/rpc\/food_places_search_by_(name|address)/, (r) => {
    if (r.request().method() === "OPTIONS") return r.fallback();
    if (down) return r.fulfill({ status: 500, headers: cors, contentType: "application/json", body: '{"message":"down"}' });
    const q = words(JSON.parse(r.request().postData() || "{}").p_query || "");
    const hit = /by_name/.test(r.request().url()) ? state.places.filter((p) => q.some((w) => p.name.toLowerCase().replace(/'/g, "").includes(w))) : [];
    return r.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(hit.map((p) => ({ ...p, sim: 0.8, distance_km: 1 }))) });
  });
  await page.route(/server\.arcgisonline\.com/, (r) => { const t = parseTileUrl(r.request().url()); return r.fulfill({ status: 200, contentType: "image/png", headers: cors, body: fakeTilePng(t.z, t.x, t.y) }); });
  await page.goto(`${BASE}/#/food`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__foodMap && window.__foodMap.gl.getSource("pins"), null, { timeout: 30000 });
  await assertMeasurable(page, "verify-food-search-filter");
  const pins = () => page.evaluate(() => window.__foodMap.gl.getStyle().sources.pins.data.features.filter((f) => f.properties.i != null).map((f) => `${f.properties.t}@${f.geometry.coordinates[1].toFixed(2)}`).sort());
  const until = async (pred, ms = 6000) => { const t = Date.now(); let p = await pins(); while (!pred(p) && Date.now() - t < ms) { await page.waitForTimeout(100); p = await pins(); } return p; };
  const view = () => page.evaluate(() => { const m = window.__foodMap, c = m.getCenter(); return { lat: c.lat, lng: c.lng, z: m.getZoom() }; });
  const still = async () => { await page.waitForFunction(() => !window.__foodMap.gl.isMoving(), null, { timeout: 15000 }); await page.waitForTimeout(500); };
  const box = page.getByTestId("food-search-box"), list = page.getByTestId("food-search-results");
  const press = (l) => (phone ? l.tap() : l.click());
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}-${n}.png` }); };
  const CG = ["The Capital Grille@29.74", "The Capital Grille@29.78", "The Capital Grille@30.16", "The Capital Grille@32.79"];
  const isCG = (p) => JSON.stringify(p) === JSON.stringify(CG);
  const A = (s) => `${label} ${s}`;

  const base = await until((p) => p.length >= 3);
  const back = (p) => JSON.stringify(p) === JSON.stringify(base);
  row(A("BASE his own pins are on the map"), base.length === 3, base.join(", "));
  row(A("BASE no clear ✕ on an empty box"), (await page.getByTestId("food-search-clear").count()) === 0);

  await press(box); await page.keyboard.type("The capital grill", { delay: 15 });
  let p = await until(isCG);
  row(A("TYPE only the matches are left"), isCG(p), p.join(", "));
  row(A("KIND The Capital Pizza is not in the list either"), !/pizza/i.test(await list.innerText()));
  await shot("typed");
  const v0 = await view();
  await page.keyboard.press("Enter"); await page.waitForTimeout(400); await still();
  const v1 = await view();
  row(A("SEARCH closes the list"), (await list.count()) === 0);
  if (phone) row(A("SEARCH puts the keyboard away"), !(await box.evaluate((e) => document.activeElement === e)));
  row(A("SEARCH map stays put when a match is on screen"), Math.abs(v0.lat - v1.lat) < 1e-6 && v0.z === v1.z);
  row(A("SEARCH says what is showing"), /Only showing “The capital grill”/.test(await page.getByTestId("food-search-notice").innerText()));
  await shot("searched");

  await press(box); row(A("SEARCH tapping the box brings the list back"), await list.isVisible());
  await press(list.getByRole("option").first()); await page.waitForTimeout(600); await still();
  p = await pins();
  row(A("PICK opens the card, other matches stay"), (await page.locator('[data-testid="food-bottom-sheet"], [data-testid="food-visit-panel"]').count()) > 0 && isCG(p), `${p.length} pins`);
  await shot("picked");
  await page.getByRole("button", { name: /^close/i }).first().click(); await page.waitForTimeout(400);
  row(A("PICK closing the card keeps the search"), isCG(await pins()));

  await press(page.getByTestId("food-search-clear"));
  p = await until(back);
  row(A("CLEAR ✕ brings every pin back"), (await box.inputValue()) === "" && !p.some((x) => /32\.79|30\.16/.test(x)) && p.some((x) => /DAO/.test(x)) && p.some((x) => /Aburi/.test(x)), p.join(", "));
  row(A("CLEAR the search notice is gone"), (await page.getByTestId("food-search-notice").count()) === 0);

  await page.evaluate(() => window.__foodMap.setView([28.6, -96.6], 11)); await page.waitForTimeout(900);
  await press(box); await page.keyboard.type("capital grille", { delay: 15 }); await until(isCG);
  row(A("AWAY says none are here"), await page.getByTestId("food-search-show-nearest").isVisible());
  await page.keyboard.press("Enter"); await page.waitForTimeout(400); await still();
  const on = await page.evaluate((ps) => ps.map(([a, b]) => { const q = window.__foodMap.latLngToContainerPoint([a, b]), s = window.__foodMap.getSize(); return q.x > 0 && q.y > 0 && q.x < s.x && q.y < s.y; }), PLACES.slice(0, 4).map((x) => [x.lat, x.lon]));
  row(A("AWAY Search frames the nearest town's matches, not Dallas"), on[0] && on[1] && on[2] && !on[3], JSON.stringify(on));
  await shot("framed");

  await press(box); await box.fill("zzqxjv"); p = await until((x) => x.length === 0);
  await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  row(A("NONE empty map that says so"), p.length === 0 && /No matches for “zzqxjv”/.test(await page.getByTestId("food-search-notice").innerText()));
  row(A("NONE list stays with Drop a pin"), await page.getByTestId("food-search-drop-pin").isVisible());
  await shot("none");
  await box.fill(""); p = await until(back);
  row(A("CLEAR deleting the text brings every pin back"), back(p), p.join(", "));
  if (phone) await box.evaluate((e) => e.blur());

  await openListsMenu(page);
  await page.getByText("Katy Quick").first().click(); await page.waitForTimeout(400);
  await press(box); await box.fill("the capital grill"); p = await until(isCG);
  row(A("LIST a selected list does not hide matches"), isCG(p), p.join(", "));
  await press(page.getByTestId("food-search-clear")); p = await until((x) => x.length === base.length);
  row(A("LIST comes back after clearing"), (await page.locator('[data-testid="food-map"]').getAttribute("data-list-emphasis")) === "place:fx-aburi");

  down = true; await press(box); await box.fill("torchys tacos");
  await page.getByTestId("food-search-failed").waitFor({ timeout: 8000 }).catch(() => {});
  row(A("FAIL pins stay, never 'No matches'"), (await page.getByTestId("food-search-failed").count()) === 1 && back(await pins()) && !/No matches/.test(await list.innerText()));
  down = false; await press(page.getByTestId("food-search-failed")); p = await until((x) => x.length === 2 && x.every((t) => /Torchy/.test(t)));
  row(A("FAIL Try again works"), p.length === 2 && p.every((t) => /Torchy/.test(t)), p.join(", "));
  await page.getByText("List", { exact: true }).click(); await page.waitForTimeout(300); await page.getByText("Map", { exact: true }).click();
  await page.waitForFunction(() => !!window.__foodMap?.gl.getSource("pins"), null, { timeout: 20000 });
  p = await until((x) => x.length === 2 && x.every((t) => /Torchy/.test(t)));
  row(A("LIST VIEW and back keeps the same search on the map"), p.length === 2, p.join(", "));
  row(A("no page errors"), errs.length === 0, errs.join(" | "));
  await ctx.close();
}

const GL = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];
const b = WK ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: GL });
try {
  await Promise.all([
    session(b, WK ? "webkit-phone" : "phone", { ...devices["iPhone 15"], ...(SHOTS ? null : { deviceScaleFactor: 1 }) }, true),
    session(b, WK ? "webkit-desktop" : "desktop", { viewport: { width: 1280, height: 760 }, colorScheme: "dark" }, false),
  ]);
} finally { await b.close(); }
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
