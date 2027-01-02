#!/usr/bin/env node
/* verify-food-trip-plans — TRIP PLANS on the Food map (owner 2027-01-01: "plan a trip and start marking stuff ... have all the
 * trips you've offered and just be able to deselect it for while I'm planning that trip ... I don't want to delete a potential
 * trip entirely. I just want it to not show as I'm trying to plan this current one"). The full app on the mocked signed-in
 * session (lib/foodFixture.mjs, `experiences: true, trips: true`: five experiences on the map, two of them whole trips, one passed).
 *   START    Lists menu → Plan a trip → a name opens the plan's card; signed out there is no such menu
 *   HIDE     a trip idea switched off leaves the map; switched on it is back (both directions); nothing is deleted
 *   BULK     "Hide all the others" hides everything not marked; "Show all" returns them
 *   MARK     "Add to trip" on an experience card and "+ Trip" on a restaurant card mark it; the same control takes it off
 *   SEARCH   a hidden idea is still found (tagged "Hidden in plan"), opens with "Show it", and is not counted in what the map draws
 *   DONE     Done closes the plan and everything is back; the plan is still in the menu; reopening hides the same ones; a reload keeps it open
 *   PLAN-THIS "Plan this trip" on a trip's card makes a plan named after it, marks it, hides the OTHER trips only; plans are independent
 *   RENAME / DELETE  a taken name is refused; deleting a plan deletes no experience; deleting a marked experience leaves no ghost
 *   LIST     picking a restaurant list closes the plan (never both at once)
 *   FAIL     a refused write is taken back and said out loud
 *   PHONE    the card's trip row is on screen without pulling the card up; the plan's card steps aside for a place card and returns
 * Every probe has a known-answer arm first.
 * Usage: fixture build + `npx vite preview --port 4180 --outDir <dist>`, then
 *   node ui-audit/verify-food-trip-plans.mjs [baseUrl] [--shots=<dir>] [--only=phone|desktop] */
import { chromium, devices } from "playwright";
import { makeFixture, installFixture, EXP_IDS } from "./lib/foodFixture.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const BASE = process.argv.find((a, i) => i > 1 && a.startsWith("http")) || "http://localhost:4180";
const SHOTS = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
let bad = 0;
const row = (arm, ok, d = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${arm}${d ? " — " + d : ""}`); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const wait = (page, ms = 600) => page.waitForTimeout(ms);
const T = (id) => `[data-testid="${id}"]`;

async function openApp(b, { device, theme = "light", signedIn = true, state = makeFixture({ experiences: true, trips: true }) } = {}) {
  const ctx = await b.newContext(device ? { ...devices[device] } : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await installFixture(page, state);
  await page.addInitScript(([t, on]) => {
    try { localStorage.setItem("planarfit:theme", t); if (!on) for (const k of Object.keys(localStorage)) if (/auth-token$/.test(k)) localStorage.removeItem(k); } catch (_) {}
  }, [theme, signedIn]);
  await page.goto(`${BASE}/#/food`);
  await page.waitForFunction(() => window.__foodMap?.gl && document.querySelector('[data-testid="food-map"]')?.dataset.experienceCount != null, null, { timeout: 40000 });
  await wait(page, 1200);
  if (theme === "dark") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  return { ctx, page, errs, state };
}
const shown = (page) => page.evaluate(() => (document.querySelector('[data-testid="food-map"]').dataset.experienceIds || "").split(" ").filter(Boolean).sort());
const marked = (page) => page.evaluate(() => (document.querySelector('[data-testid="food-map"]').dataset.tripMarked || "").split(" ").filter(Boolean).sort());
const counts = (page) => page.locator(T("food-trip-counts")).textContent();
const ids = (...names) => names.map((n) => EXP_IDS[n]).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pinPoint = (page, id) => page.evaluate((expId) => {
  const gl = window.__foodMap.gl, d = gl.getSource("experiences")?._data, f = (d?.geojson || d)?.features?.find((x) => x.properties.id === expId);
  if (!f) return null;
  const p = gl.project(f.geometry.coordinates), r = gl.getCanvas().getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y };
}, id);
const tapPin = async (page, id, touch) => { const p = await pinPoint(page, id); if (!p) return false; if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await wait(page, 1600); return true; };
const press = async (page, testId, touch) => { const l = page.locator(T(testId)).first(); if (touch) await l.tap(); else await l.click(); await wait(page); };
const tripState = (page) => page.locator(T("food-exp-trip-row")).getAttribute("data-state").catch(() => null);
const ideaSwitch = (page, id) => page.locator(`${T("food-trip-idea-row")}[data-exp-id="${id}"] ${T("food-trip-idea-switch")}`);
async function startPlan(page, name, touch) {
  await press(page, "food-trips-button", touch);
  if (await page.locator(T("food-trip-new-input")).count() === 0) await press(page, "food-trip-new", touch); // with no plans yet the menu opens on the name field
  await page.locator(T("food-trip-new-input")).fill(name);
  await page.keyboard.press("Enter");
  await wait(page, 900);
}
const openPlanFromMenu = async (page, name, touch) => { await press(page, "food-trips-button", touch); const l = page.locator(T("food-trip-chip"), { hasText: name }); if (touch) await l.tap(); else await l.click(); await wait(page, 800); };


/* ADD ANY PLACE (owner 2027-01-02: "I need to be able to add places all the time and very easily and quickly"): the plan card's
 * "+ Add a place" puts the cursor in the search box; "Look up … everywhere" finds a park / trail / hotel that is on no list of
 * ours and one tap saves it where it is and puts it on the trip. The geocoder is mocked (foodFixture LOOKUP_ROWS). */
const expCount = (page) => page.evaluate(() => (document.querySelector('[data-testid="food-map"]').dataset.experienceIds || "").split(" ").filter(Boolean).length);
async function typeSearch(page, text) { const box = page.locator(T("food-search-box")); await box.fill(""); await box.type(text, { delay: 20 }); await wait(page, 700); }
async function addAnyPlace(page, L, state, touch) {
  const before = await expCount(page);
  await press(page, "food-trip-add-place", touch);
  row(`${L} ADD "+ Add a place" on the plan's card puts the cursor in the search box`, await page.evaluate(() => document.activeElement?.dataset.testid === "food-search-box"));
  await typeSearch(page, "arches");
  row(`${L} ADD known answer: typing alone never calls the lookup service`, !state.lookupCalls && await page.locator(T("food-search-lookup")).count() === 1, `calls ${state.lookupCalls || 0}`);
  state.failLookup = true;
  await press(page, "food-search-lookup", touch); await wait(page, 500);
  row(`${L} ADD a lookup that fails says so (never "nothing found")`, (await page.locator(T("food-search-lookup")).getAttribute("data-state")) === "failed" && await page.locator(T("food-search-lookup-none")).count() === 0);
  state.failLookup = false;
  await press(page, "food-search-lookup", touch); await wait(page, 500);
  const rows = page.locator(T("food-search-lookup-row"));
  row(`${L} ADD the retry lists the place with its kind and region`, await rows.count() === 1 && /Arches National Park/.test(await rows.first().innerText()) && /Utah/.test(await rows.first().innerText()) && /\+ Trip/.test(await rows.first().innerText()), await rows.first().innerText().catch(() => ""));
  await shot(page, `${L}-7-lookup`);
  if (touch) await rows.first().tap(); else await rows.first().click();
  await wait(page, 1800);
  const made = state.experiences.find((e) => e.name === "Arches National Park");
  row(`${L} ADD one tap saves it where it is, as an idea`, !!made && made.status === "idea" && made.kind === "trip" && Math.abs(made.lat - 38.7331) < 1e-6 && made.region === "Grand County, Utah, United States", JSON.stringify(made || null));
  row(`${L} ADD it is on the trip, on the map, and its card is open`, !!made && (await marked(page)).includes(`exp:${made.id}`) && (await expCount(page)) === before + 1 && (await tripState(page)) === "marked" && (await page.locator(T("food-search-box")).inputValue()) === "");
  await shot(page, `${L}-8-added`);
  await press(page, "food-exp-close", touch);
  // Adjacent: the same place again is opened, never made twice.
  await press(page, "food-trip-add-place", touch);
  await typeSearch(page, "arches");
  row(`${L} ADD a place he already has is found by the ordinary search too`, await page.locator(`${T("food-search-results")} [data-row-kind="experience"]`).count() === 1);
  await press(page, "food-search-lookup", touch); await wait(page, 500);
  if (touch) await rows.first().tap(); else await rows.first().click();
  await wait(page, 1500);
  row(`${L} ADD adding the same place twice makes no second one`, state.experiences.filter((e) => e.name === "Arches National Park").length === 1 && (await expCount(page)) === before + 1);
  // Reverse: take it off the trip (it stays an idea), then delete it.
  await press(page, "food-exp-trip-mark", touch);
  row(`${L} ADD (reverse) off the trip again, still in his ideas`, (await tripState(page)) === "shown" && !(await marked(page)).includes(`exp:${made?.id}`) && state.experiences.some((e) => e.id === made?.id));
  await press(page, "food-exp-close", touch);
}

async function desktop(b, theme) {
  const L = `desktop/${theme}`;
  const { ctx, page, errs, state } = await openApp(b, { theme });
  await assertMeasurable(page, "verify-food-trip-plans");
  const ALL = ids("zion", "bend", "trail", "moab", "banff");
  row(`${L} known answer: five experiences drawn, no plan card, nothing ringed`, same(await shown(page), ALL) && await page.locator(T("food-trip-panel")).count() === 0 && (await marked(page)).length === 0, (await shown(page)).length + "");

  await startPlan(page, "Utah in April");
  row(`${L} START a named plan opens its card, open for managing`, (await page.locator(T("food-trip-name")).textContent()) === "Utah in April" && await page.locator(T("food-trip-empty")).isVisible());
  row(`${L} START nothing is hidden by starting a plan from the menu`, same(await shown(page), ALL) && (await counts(page)) === "0 marked");
  row(`${L} START the ideas list has every experience on the map and not the passed one`, await page.locator(T("food-trip-idea-row")).count() === 5 && await page.locator(`${T("food-trip-idea-row")}[data-exp-id="${EXP_IDS.passed}"]`).count() === 0);
  await shot(page, `${L}-1-started`);

  await ideaSwitch(page, EXP_IDS.zion).click(); await wait(page);
  row(`${L} HIDE switching an idea off takes its pin off the map`, same(await shown(page), ids("bend", "trail", "moab", "banff")) && (await counts(page)) === "0 marked · 1 trip idea hidden", await counts(page));
  row(`${L} HIDE the experience itself is untouched (no write to food_experiences)`, state.experiences.length === 6 && !state.writes.some((w) => w.table === "food_experiences"));
  await ideaSwitch(page, EXP_IDS.zion).click(); await wait(page);
  row(`${L} HIDE reverse: switching it on brings the pin back`, same(await shown(page), ALL) && (await counts(page)) === "0 marked" && state.tripPlanItems.length === 0);

  await press(page, "food-trip-hide-others");
  row(`${L} BULK "Hide all the others" with nothing marked hides every idea`, (await shown(page)).length === 0 && (await counts(page)) === "0 marked · 5 trip ideas hidden", await counts(page));
  await press(page, "food-trip-show-all");
  row(`${L} BULK reverse: "Show all" returns them all`, same(await shown(page), ALL) && state.tripPlanItems.length === 0);

  await tapPin(page, EXP_IDS.bend);
  row(`${L} MARK known answer: the open card is not on the trip yet`, (await tripState(page)) === "shown" && (await marked(page)).length === 0);
  await press(page, "food-exp-trip-mark");
  row(`${L} MARK "Add to trip" marks it: the card says so, the pin is ringed, the plan counts it`, (await tripState(page)) === "marked" && same(await marked(page), [`exp:${EXP_IDS.bend}`]) && (await counts(page)) === "1 marked", await counts(page));
  await shot(page, `${L}-2-marked`);
  await press(page, "food-exp-trip-mark");
  row(`${L} MARK reverse: the same button takes it off`, (await tripState(page)) === "shown" && (await marked(page)).length === 0 && (await counts(page)) === "0 marked");
  await press(page, "food-exp-trip-mark");
  await press(page, "food-exp-close");
  await press(page, "food-trip-hide-others");
  row(`${L} BULK "Hide all the others" keeps what is marked`, same(await shown(page), ids("bend")) && (await counts(page)) === "1 marked · 4 trip ideas hidden", await counts(page));
  await shot(page, `${L}-3-others-hidden`);

  // SEARCH: a hidden idea is still found, tagged, and opens with a way back.
  const search = page.locator('input[aria-label="Search restaurants"]');
  await search.fill("Zion"); await wait(page, 1500);
  const tag = page.locator(`${T("food-search-results")} ${T("food-search-hidden-tag")}`);
  row(`${L} SEARCH a hidden idea is still found and tagged "Hidden in plan"`, await tag.count() === 1, String(await tag.count()));
  row(`${L} SEARCH it is not drawn on the map while only searched for`, (await shown(page)).length === 0);
  await shot(page, `${L}-4-search-hidden`);
  await page.locator(`${T("food-search-results")} [role="option"]`, { hasText: "Zion Canyon Overlook" }).first().click(); await wait(page, 1600);
  row(`${L} SEARCH picking it opens its card, says it is hidden, and draws its pin while open`, (await tripState(page)) === "hidden" && (await shown(page)).includes(EXP_IDS.zion));
  await press(page, "food-exp-trip-show");
  row(`${L} SEARCH "Show it" brings it back into the plan's map`, (await tripState(page)) === "shown" && (await counts(page)) === "1 marked · 3 trip ideas hidden", await counts(page));
  await press(page, "food-exp-trip-hide");
  row(`${L} HIDE "Hide for this plan" on the card hides it again and offers the way back`, (await tripState(page)) === "hidden" && (await counts(page)) === "1 marked · 4 trip ideas hidden");
  await press(page, "food-exp-close");
  await search.fill(""); await wait(page, 900);
  row(`${L} SEARCH cleared: the map is the plan's again`, same(await shown(page), ids("bend")));

  // MARK a restaurant.
  await search.fill("Fadi"); await wait(page, 1500);
  await page.locator(`${T("food-search-results")} [role="option"]`, { hasText: "Fadi's" }).first().click(); await wait(page, 1800);
  const pill = page.locator(T("food-trip-pill"));
  row(`${L} MARK known answer: a restaurant card shows "+ Trip", off`, await pill.count() === 1 && (await pill.getAttribute("data-on")) === "0");
  await pill.click(); await wait(page);
  row(`${L} MARK a restaurant is marked from its card`, (await pill.getAttribute("data-on")) === "1" && (await counts(page)).startsWith("2 marked") && state.tripPlanItems.some((i) => i.place_id === "fx-fadis" && i.role === "marked"), await counts(page));
  const emph = await page.evaluate(() => document.querySelector('[data-testid="food-map"]').dataset.listEmphasis || "");
  row(`${L} MARK its pin is ringed on the map`, emph.split("\n").includes("place:fx-fadis"), emph);
  await shot(page, `${L}-5-restaurant`);
  await pill.click(); await wait(page);
  row(`${L} MARK reverse: the pill takes the restaurant off`, (await pill.getAttribute("data-on")) === "0" && (await counts(page)).startsWith("1 marked"));
  await pill.click(); await wait(page);
  await press(page, "food-panel-close").catch(() => {});
  await page.keyboard.press("Escape"); await search.fill(""); await wait(page, 900);
  row(`${L} MARK the plan's card lists both marked things`, await page.locator(T("food-trip-marked-row")).count() === 2, String(await page.locator(T("food-trip-marked-row")).count()));

  // DONE / reopen / reload.
  await press(page, "food-trip-done");
  row(`${L} DONE closes the plan and every idea is back; nothing was deleted`, await page.locator(T("food-trip-panel")).count() === 0 && same(await shown(page), ALL) && state.experiences.length === 6 && (await marked(page)).length === 0);
  await openPlanFromMenu(page, "Utah in April");
  row(`${L} DONE reverse: the plan is in the Lists menu and reopens as it was left`, same(await shown(page), ids("bend")) && (await counts(page)) === "2 marked · 4 trip ideas hidden", await counts(page));
  await page.reload();
  await page.waitForFunction(() => window.__foodMap?.gl && document.querySelector('[data-testid="food-trip-panel"]'), null, { timeout: 40000 });
  await wait(page, 1500);
  row(`${L} DONE a reload keeps the plan open on this browser`, same(await shown(page), ids("bend")) && (await page.locator(T("food-trip-name")).textContent()) === "Utah in April");
  await press(page, "food-trip-done");

  // PLAN THIS TRIP from a card.
  await tapPin(page, EXP_IDS.moab);
  row(`${L} PLAN-THIS known answer: with no plan open the card offers "Plan this trip"`, (await tripState(page)) === "none");
  await press(page, "food-exp-plan-this"); await wait(page, 700);
  row(`${L} PLAN-THIS makes a plan named after the trip and marks it`, (await tripState(page)) === "marked" && same(await marked(page), [`exp:${EXP_IDS.moab}`]));
  row(`${L} PLAN-THIS hides the OTHER trips only (the hike, the Jeep loop and the ride stay)`, same(await shown(page), ids("zion", "bend", "trail", "moab")));
  row(`${L} PLAN-THIS says what happened`, /Planning Moab\. Your other trip ideas are hidden/.test(await page.locator(T("food-exp-notice")).textContent()));
  await shot(page, `${L}-6-plan-this`);
  await press(page, "food-exp-close");
  row(`${L} PLAN-THIS the new plan's card is up`, (await page.locator(T("food-trip-name")).textContent()) === "Moab" && (await counts(page)) === "1 marked · 1 trip idea hidden");
  await openPlanFromMenu(page, "Utah in April");
  row(`${L} PLAN-THIS plans are independent: the first still hides its own four`, same(await shown(page), ids("bend")) && (await counts(page)) === "2 marked · 4 trip ideas hidden");

  // RENAME / DELETE.
  await press(page, "food-trip-toggle");
  await press(page, "food-trip-rename");
  await page.locator(T("food-trip-rename-input")).fill("moab"); await page.keyboard.press("Enter"); await wait(page);
  row(`${L} RENAME a name another plan has is refused, and says so`, /already have a trip called "Moab"/.test(await page.locator(T("food-trip-name-error")).textContent().catch(() => "")));
  await page.locator(T("food-trip-rename-input")).fill("Utah, April 2027"); await page.keyboard.press("Enter"); await wait(page);
  row(`${L} RENAME a free name is kept`, (await page.locator(T("food-trip-name")).textContent()) === "Utah, April 2027" && state.tripPlans.some((p) => p.name === "Utah, April 2027"));

  // FAIL: a refused write is taken back and said.
  state.failTripWrites = true;
  await ideaSwitch(page, EXP_IDS.bend).click(); await wait(page, 900);
  row(`${L} FAIL a refused hide is taken back and said out loud`, same(await shown(page), ids("bend")) && await page.locator(T("food-trip-error")).isVisible());
  state.failTripWrites = false;

  // A marked experience that is deleted leaves no ghost.
  await page.locator(`${T("food-trip-marked-row")} button`, { hasText: "Big Bend Jeep Loop" }).first().click(); await wait(page, 1600);
  row(`${L} OPEN a name in "On this trip" opens that place's card`, (await tripState(page)) === "marked");
  await press(page, "food-exp-edit");
  await press(page, "food-exp-delete"); await press(page, "food-exp-delete-confirm");
  await wait(page, 900);
  row(`${L} DELETE an experience that was marked leaves no ghost on the plan`, !state.experiences.some((e) => e.id === EXP_IDS.bend) && (await counts(page)).startsWith("1 marked"), await counts(page));

  await press(page, "food-trip-delete"); await press(page, "food-trip-delete-yes"); await wait(page, 700);
  row(`${L} DELETE a plan deletes no experience and no restaurant, and everything is back on the map`, await page.locator(T("food-trip-panel")).count() === 0 && state.experiences.length === 5 && same(await shown(page), ids("zion", "trail", "moab", "banff")) && state.tripPlans.length === 1 && !state.tripPlanItems.some((i) => i.plan_id !== state.tripPlans[0].id));

  // LIST: a restaurant list and a plan are never open together.
  await openPlanFromMenu(page, "Moab");
  await press(page, "food-lists-button"); await press(page, "food-list-new");
  await page.locator(T("food-list-new-input")).fill("Lunch"); await page.keyboard.press("Enter"); await wait(page, 900);
  row(`${L} LIST picking a restaurant list closes the plan and brings the ideas back`, await page.locator(T("food-trip-panel")).count() === 0 && await page.locator(T("food-list-panel")).count() === 1 && same(await shown(page), ids("zion", "trail", "moab", "banff")));
  await openPlanFromMenu(page, "Moab");
  row(`${L} LIST reverse: opening the plan closes the list`, await page.locator(T("food-list-panel")).count() === 0 && await page.locator(T("food-trip-panel")).count() === 1);

  row(`${L} no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

/* THE TRIPS BUTTON (owner 2027-01-02: "I should be able to plan a trip outside of the trip card"): a plan is started straight
 * from the map, EMPTY, with no card open. */
async function tripsDoor(b, device, theme) {
  const L = `${device || "desktop"}/${theme}`, touch = !!device;
  const { ctx, page, errs, state } = await openApp(b, { device, theme });
  await assertMeasurable(page, "verify-food-trip-plans");
  const btn = page.locator(T("food-trips-button"));
  const box = await btn.boundingBox(), lists = await page.locator(T("food-lists-button")).boundingBox();
  const others = await page.evaluate(() => [...document.querySelectorAll(".maplibregl-ctrl, [data-testid='food-basemap-toggle'], [data-testid='food-basemap']")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => ({ x: r.x, y: r.y, r: r.right, b: r.bottom })));
  const hits = others.filter((o) => box && !(o.r <= box.x || o.x >= box.x + box.width || o.b <= box.y || o.y >= box.y + box.height));
  row(`${L} TRIPS the button sits beside Lists, on screen, touching no other map control`, !!box && !!lists && box.x >= lists.x + lists.width && Math.abs(box.y - lists.y) < 2 && box.x + box.width <= page.viewportSize().width && hits.length === 0, JSON.stringify({ box, hits }));
  const narrowest = (page.viewportSize().width < 360);
  row(`${L} TRIPS it reads "Trips" (the symbol alone only on the narrowest phones)`, (await btn.getAttribute("data-compact")) === (narrowest ? "1" : "0") && (narrowest || /Trips/.test(await btn.innerText())));
  row(`${L} TRIPS known answer: no card is open and no plan exists`, await page.locator(T("food-exp-trip-row")).count() === 0 && state.tripPlans.length === 0);
  await press(page, "food-trips-button", touch);
  row(`${L} TRIPS with no plans yet the menu opens straight on the name field`, await page.locator(T("food-trip-new-input")).count() === 1 && await page.evaluate(() => document.activeElement?.dataset.testid === "food-trip-new-input"));
  await page.keyboard.press("Enter"); await wait(page, 300);
  row(`${L} TRIPS a blank name is refused and says so`, state.tripPlans.length === 0 && await page.locator(T("food-trip-menu-error")).count() === 1);
  await page.locator(T("food-trip-new-input")).fill("Utah in April"); await page.keyboard.press("Enter"); await wait(page, 900);
  row(`${L} TRIPS naming it starts an EMPTY plan, open on the map, nothing hidden`, state.tripPlans.length === 1 && state.tripPlanItems.length === 0 && (await page.locator(T("food-trip-name")).textContent()) === "Utah in April" && (await shown(page)).length === 5);
  await shot(page, `${L}-trips-1-started`);
  await press(page, "food-trips-button", touch);
  await shot(page, `${L}-trips-2-menu`);
  row(`${L} TRIPS the menu now lists the plan (ticked), "Plan a trip" and "Stop planning"`, await page.locator(T("food-trip-chip")).count() === 1 && await page.locator(T("food-trip-new")).count() === 1 && await page.locator(T("food-trip-stop")).count() === 1);
  await press(page, "food-trip-new", touch);
  await page.locator(T("food-trip-new-input")).fill("utah in april"); await page.keyboard.press("Enter"); await wait(page, 300);
  row(`${L} TRIPS the same name again (any case) is refused`, state.tripPlans.length === 1 && await page.locator(T("food-trip-menu-error")).count() === 1);
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await wait(page, 300);
  await press(page, "food-trips-button", touch); await press(page, "food-trip-stop", touch);
  row(`${L} TRIPS "Stop planning" closes the plan and keeps it`, await page.locator(T("food-trip-panel")).count() === 0 && state.tripPlans.length === 1);
  await openPlanFromMenu(page, "Utah in April", touch);
  row(`${L} TRIPS (reverse) picking it from the menu opens it again`, (await page.locator(T("food-trip-name")).textContent()) === "Utah in April");
  await press(page, "food-lists-button", touch);
  row(`${L} TRIPS the Lists menu no longer carries a second trips section`, await page.locator(`${T("food-lists-menu")} ${T("food-trip-new")}`).count() === 0);
  await page.keyboard.press("Escape");
  row(`${L} TRIPS no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

async function addPlace(b, device, theme) {
  const L = `${device || "desktop"}/${theme}`, touch = !!device;
  const { ctx, page, errs, state } = await openApp(b, { device, theme });
  await assertMeasurable(page, "verify-food-trip-plans");
  await startPlan(page, "Utah in April", touch);
  if (!device) await press(page, "food-trip-toggle"); // desktop opens the card for managing; the add button is on its short form too
  await addAnyPlace(page, L, state, touch);
  // FROM THE LIST (owner 2027-01-02: "via list, just from the existing list") and BY LOCATION ("plan it from location-wise").
  if ((await page.locator(T("food-trip-toggle")).getAttribute("aria-expanded")) !== "true") await press(page, "food-trip-toggle", touch);
  const ideaMark = (id) => page.locator(`${T("food-trip-idea-row")}[data-exp-id="${id}"] ${T("food-trip-idea-mark")}`);
  const tapL = async (l) => { if (touch) await l.tap(); else await l.click(); await wait(page); };
  const order0 = await page.locator(T("food-trip-idea-row")).evaluateAll((els) => els.map((e) => e.dataset.expId));
  await tapL(ideaMark(EXP_IDS.banff));
  row(`${L} LIST one tap on + in the ideas list puts it on the trip`, (await marked(page)).includes(`exp:${EXP_IDS.banff}`) && (await ideaMark(EXP_IDS.banff).getAttribute("data-on")) === "1");
  row(`${L} LIST the row does not jump when it is added`, same(order0, await page.locator(T("food-trip-idea-row")).evaluateAll((els) => els.map((e) => e.dataset.expId))));
  await tapL(ideaMark(EXP_IDS.banff));
  row(`${L} LIST (reverse) a second tap takes it off`, !(await marked(page)).includes(`exp:${EXP_IDS.banff}`) && (await ideaMark(EXP_IDS.banff).getAttribute("data-on")) === "0");
  await tapL(page.locator(`${T("food-trip-idea-row")}[data-exp-id="${EXP_IDS.moab}"] ${T("food-trip-idea-switch")}`));
  await tapL(ideaMark(EXP_IDS.moab));
  row(`${L} LIST adding a hidden idea brings it back onto the map, on the trip`, (await shown(page)).includes(EXP_IDS.moab) && (await marked(page)).includes(`exp:${EXP_IDS.moab}`));
  await tapL(ideaMark(EXP_IDS.moab));
  const all = await page.locator(T("food-trip-idea-row")).count();
  row(`${L} AREA known answer: "All" lists every idea`, all === (await expCount(page)), `${all}`);
  await page.evaluate(() => window.__foodMap.gl.jumpTo({ center: [-109.55, 38.65], zoom: 9 })); await wait(page, 1500); // Moab / Arches
  await tapL(page.locator(`${T("food-trip-scope")} button`, { hasText: "In this map view" }));
  const near = await page.locator(T("food-trip-idea-row")).evaluateAll((els) => els.map((e) => e.textContent));
  row(`${L} AREA "In this map view" lists only what is in the area the map shows`, near.length > 0 && near.length < all && near.some((t) => /Arches National Park/.test(t)) && !near.some((t) => /Banff|Buffalo Bayou/.test(t)), near.join(" | "));
  await page.evaluate(() => window.__foodMap.gl.jumpTo({ center: [10, -50], zoom: 9 })); await wait(page, 1500); // open ocean
  row(`${L} AREA an area with none of his ideas says so`, await page.locator(T("food-trip-idea-row")).count() === 0 && await page.locator(T("food-trip-scope-empty")).isVisible());
  await tapL(page.locator(`${T("food-trip-scope")} button`, { hasText: "All" }));
  row(`${L} AREA (reverse) "All" brings the whole list back`, await page.locator(T("food-trip-idea-row")).count() === all);
  await shot(page, `${L}-9-list`);
  // With NO plan open the same lookup saves an idea and marks nothing.
  await press(page, "food-trip-done", touch);
  await page.locator(T("food-search-box")).click();
  await typeSearch(page, "hoodoo");
  await press(page, "food-search-lookup", touch); await wait(page, 500);
  const r = page.locator(T("food-search-lookup-row")).first();
  row(`${L} ADD with no plan open the row offers "+ Save"`, /\+ Save/.test(await r.innerText().catch(() => "")), await r.innerText().catch(() => ""));
  const items = state.tripPlanItems.length;
  if (touch) await r.tap(); else await r.click();
  await wait(page, 1500);
  const hotel = state.experiences.find((e) => e.name === "Hoodoo Moab Hotel");
  row(`${L} ADD with no plan open it is saved as an idea and put on no trip`, !!hotel && hotel.kind === "other" && state.tripPlanItems.length === items && (await tripState(page)) === "none");
  row(`${L} ADD no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

async function signedOut(b) {
  const { ctx, page } = await openApp(b, { signedIn: false });
  await page.locator(T("food-search-box")).click();
  await typeSearch(page, "arches");
  row(`signed out: the search box offers no "look up everywhere" (nowhere to save it)`, await page.locator(T("food-search-lookup")).count() === 0);
  await page.locator(T("food-search-box")).fill(""); await page.keyboard.press("Escape");
  row(`signed out: no Lists button, no plan card, no stale plan`, await page.locator(T("food-lists-button")).count() === 0 && await page.locator(T("food-trip-panel")).count() === 0);
  await ctx.close();
}

async function phone(b, device, theme) {
  const L = `${device}/${theme}`;
  const { ctx, page, errs } = await openApp(b, { device, theme });
  await assertMeasurable(page, "verify-food-trip-plans");
  await startPlan(page, "Utah in April", true);
  const panel = page.locator(T("food-trip-panel"));
  const box = await panel.boundingBox(), vw = page.viewportSize().width;
  row(`${L} PHONE the plan's card fits the screen width`, box && box.x >= 0 && box.x + box.width <= vw, JSON.stringify(box));
  await shot(page, `${L}-1-plan-open`);
  await press(page, "food-trip-toggle", true); // collapse: the map is needed for the next tap
  await tapPin(page, EXP_IDS.zion, true);
  const r = await page.locator(T("food-exp-trip-mark")).boundingBox(), vh = page.viewportSize().height;
  row(`${L} PHONE the card's "Add to trip" is on screen without pulling the card up`, r && r.y > 0 && r.y + r.height <= vh, JSON.stringify(r));
  row(`${L} PHONE the plan's card steps aside while a place card is open`, await panel.count() === 0);
  await press(page, "food-exp-trip-mark", true);
  row(`${L} PHONE a tap marks it`, (await tripState(page)) === "marked" && same(await marked(page), [`exp:${EXP_IDS.zion}`]));
  await shot(page, `${L}-2-card-marked`);
  await press(page, "food-exp-trip-hide", true);
  row(`${L} PHONE "Hide for this plan" then "Show it" (reverse) on the card`, (await tripState(page)) === "hidden");
  await press(page, "food-exp-trip-show", true);
  await press(page, "food-exp-trip-mark", true);
  await press(page, "food-exp-close", true);
  row(`${L} PHONE closing the place card brings the plan's card back with the count`, await panel.count() === 1 && (await counts(page)) === "1 marked", await counts(page).catch(() => ""));
  await press(page, "food-trip-toggle", true);
  await press(page, "food-trip-hide-others", true);
  row(`${L} PHONE "Hide all the others" leaves only the marked one`, same(await shown(page), ids("zion")));
  await shot(page, `${L}-3-managed`);
  await press(page, "food-trip-show-all-quick", true);
  row(`${L} PHONE the one-line "Show all" returns them`, (await shown(page)).length === 5);
  await press(page, "food-trip-done", true);
  row(`${L} PHONE Done closes the plan`, await panel.count() === 0 && (await shown(page)).length === 5);
  // With no plan open the offer to start one waits in the card's body, so the resting card stays small (constraint #92).
  await tapPin(page, EXP_IDS.zion, true);
  const offer = await page.locator(T("food-exp-plan-this")).boundingBox();
  row(`${L} PHONE with no plan open "Plan this trip" is in the card but below the resting peek`, (await tripState(page)) === "none" && offer && offer.y >= vh - 1, JSON.stringify(offer));
  await press(page, "food-exp-close", true);
  row(`${L} no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

const b = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
try {
  if (ONLY === "trips") { await tripsDoor(b, null, "light"); await tripsDoor(b, "iPhone 15", "light"); await tripsDoor(b, "iPhone SE", "dark"); }
  if (!ONLY) { await tripsDoor(b, null, "dark"); await tripsDoor(b, "iPhone 15", "dark"); await tripsDoor(b, "iPhone SE", "light"); }
  if (ONLY === "add") { await addPlace(b, null, "light"); await addPlace(b, "iPhone 15", "light"); await addPlace(b, "iPhone SE", "dark"); }
  if (ONLY !== "phone" && ONLY !== "add" && ONLY !== "trips") { await desktop(b, "light"); await desktop(b, "dark"); await signedOut(b); await addPlace(b, null, "dark"); }
  if (ONLY !== "desktop" && ONLY !== "add" && ONLY !== "trips") { await phone(b, "iPhone 15", "light"); await phone(b, "iPhone SE", "dark"); await addPlace(b, "iPhone 15", "light"); await addPlace(b, "iPhone SE", "dark"); }
} finally { await b.close(); }
console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
process.exit(bad ? 1 : 0);
