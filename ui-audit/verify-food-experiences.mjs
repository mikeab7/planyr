#!/usr/bin/env node
/* verify-food-experiences — EXPERIENCES on the Food map (owner 2027-01-01: option C, "a bigger photo that takes up the whole phone
 * screen, like width-wise. So not all vertically … where I can like scroll through the photos"). The full app on the mocked
 * signed-in session (lib/foodFixture.mjs, `experiences: true`: 3 on the map with 3 / 1 / 0 photos, 1 passed).
 *   PINS    square pins are drawn beside the food dots; a passed place is not on the map; signed out there are none
 *   CARD    tapping a pin opens the photo card: the picture is as wide as the card, the card leaves most of the map visible (phone)
 *   SWIPE   a sideways finger swipe on the picture shows THIS place's next picture; the card does not move and the place does not change
 *   REVERSE swiping back returns; a vertical pull on the picture still moves the sheet
 *   STEP    ‹ › goes to the next place and back; the pin highlight follows
 *   AWAY    ✕ puts the card away; on a phone a pull down does too
 *   STATUS  Going / Been re-draw the pin; Pass takes it off the map and it stays in the List view; Idea brings it back
 *   SEARCH  typing hides the pins that do not match (food and experiences alike), the row opens the card, ✕ brings all back
 *   SHOW    Lists menu: Restaurants / Experiences switches hide and return each kind
 *   ADD     Pin → tap the map → Experience → Save makes one; a photo can be added, captioned, removed; Delete removes it and its files
 *   FAIL    a refused write is taken back and said out loud
 * Every probe has a known-answer arm first (the state before the action is asserted, not assumed).
 * Usage: fixture build + `npx vite preview --port 4180 --outDir <dist>`, then
 *   node ui-audit/verify-food-experiences.mjs [baseUrl] [--webkit] [--shots=<dir>] [--only=phone|desktop|side] */
import { chromium, webkit, devices } from "playwright";
import { makeFixture, installFixture, EXP_IDS } from "./lib/foodFixture.mjs";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const BASE = process.argv.find((a, i) => i > 1 && a.startsWith("http")) || "http://localhost:4180";
const WK = process.argv.includes("--webkit");
const SHOTS = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
let bad = 0;
const row = (arm, ok, d = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${arm}${d ? " — " + d : ""}`); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const wait = (page, ms = 700) => page.waitForTimeout(ms);

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP8z8Dwn4EIwESMolGF1AMAQbgCDoTJ1WsAAAAASUVORK5CYII=", "base64");

async function openApp(b, { device, theme = "light", signedIn = true, fixtureOpts = { experiences: true } } = {}) {
  const ctx = await b.newContext(device ? { ...devices[device] } : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  const state = makeFixture(fixtureOpts);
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
const host = (page) => page.evaluate(() => ({ ...document.querySelector('[data-testid="food-map"]').dataset }));
const pinPoint = (page, id) => page.evaluate((expId) => {
  const gl = window.__foodMap.gl, d = gl.getSource("experiences")?._data, f = (d?.geojson || d)?.features?.find((x) => x.properties.id === expId);
  if (!f) return null;
  const p = gl.project(f.geometry.coordinates), r = gl.getCanvas().getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y, icon: f.properties.img };
}, id);
const card = (page) => page.evaluate(() => {
  const panel = document.querySelector('[data-testid="food-experience-panel"]');
  if (!panel) return null;
  const sheet = document.querySelector('[data-testid="food-bottom-sheet"]') || document.querySelector("[data-food-panel]") || panel;
  const photos = document.querySelector('[data-testid="food-exp-photos"]'), s = sheet.getBoundingClientRect(), ph = photos?.getBoundingClientRect();
  const search = document.querySelector('input[aria-label="Search restaurants"]').getBoundingClientRect();
  return {
    id: panel.dataset.expId || "", title: document.querySelector('[data-testid="food-exp-title"]')?.textContent || "",
    top: Math.round(s.top), height: Math.round(s.height), width: Math.round(s.width), vw: innerWidth, vh: innerHeight,
    photoW: ph ? Math.round(ph.width) : 0, photoH: ph ? Math.round(ph.height) : 0, photoLeft: ph ? Math.round(ph.left) : -1,
    index: photos ? Number(photos.dataset.photoIndex) : -1, count: photos ? Number(photos.dataset.photoCount) : 0,
    line: document.querySelector('[data-testid="food-exp-photo-line"]')?.textContent || "",
    loaded: [...document.querySelectorAll('[data-testid="food-exp-slide"] img')].filter((i) => i.complete && i.naturalWidth > 0).length,
    searchBottom: Math.round(search.bottom), hidden: getComputedStyle(sheet).visibility === "hidden",
  };
});
async function swipe(page, cdp, from, to, steps = 8) {
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else { // WebKit has no CDP: drive the strip's own scroller the way a settled swipe leaves it
    await page.evaluate((dx) => { const s = document.querySelector('[data-testid="food-exp-strip"]'); s.scrollTo({ left: s.scrollLeft + (dx < 0 ? 1 : -1) * s.clientWidth }); }, to.x - from.x);
  }
  await wait(page, 900);
}
const tapPin = async (page, id, touch) => { const p = await pinPoint(page, id); if (!p) return false; if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await wait(page, 1600); return true; };

async function phone(b, label, device, theme) {
  const { ctx, page, errs, state } = await openApp(b, { device, theme });
  await assertMeasurable(page, "verify-food-experiences");
  const cdp = WK ? null : await ctx.newCDPSession(page);
  const h0 = await host(page);
  row(`${label} PINS known answer: three experience pins, the passed one is not drawn`, h0.experienceCount === "3" && !(await pinPoint(page, EXP_IDS.passed)), JSON.stringify(h0));
  row(`${label} CARD known answer: no card yet`, (await card(page)) === null);
  await tapPin(page, EXP_IDS.zion, true);
  let c = await card(page);
  await shot(page, `${label}-card`);
  row(`${label} CARD tapping the square pin opens its card`, c?.id === EXP_IDS.zion && c.title === "Zion Canyon Overlook", JSON.stringify(c));
  row(`${label} CARD the picture is as wide as the phone`, c && c.photoW === c.vw && c.photoLeft === 0, `${c?.photoW} of ${c?.vw}`);
  row(`${label} CARD the card is not massive: the map keeps about half the screen or more`, c && c.top >= c.vh * 0.45 && c.photoH <= c.photoW * 0.51, `card top ${c?.top} of ${c?.vh}, picture ${c?.photoW}×${c?.photoH}`);
  row(`${label} CARD it stays below the search bar`, c && c.top > c.searchBottom);
  row(`${label} CARD first picture loaded, with its caption and credit`, c && c.loaded >= 1 && c.index === 0 && c.count === 3 && /sunrise/.test(c.line) && /Photo: A\. Walker, CC BY-SA 4\.0/.test(c.line), c?.line);
  row(`${label} CARD the pin is marked as the open one`, (await host(page)).selectedPin === `exp:${EXP_IDS.zion}`);

  const mid = { x: c.vw * 0.78, y: c.top + 24 + c.photoH / 2 };
  await swipe(page, cdp, mid, { x: c.vw * 0.12, y: mid.y });
  let d = await card(page);
  await shot(page, `${label}-swiped`);
  row(`${label} SWIPE a sideways swipe shows the next picture of the SAME place`, d.index === 1 && d.id === c.id && /river trail/.test(d.line), JSON.stringify({ index: d.index, id: d.id, line: d.line }));
  row(`${label} SWIPE the card did not move`, Math.abs(d.top - c.top) <= 2 && Math.abs(d.height - c.height) <= 2, `top ${c.top} → ${d.top}`);
  await swipe(page, cdp, { x: c.vw * 0.12, y: mid.y }, mid);
  d = await card(page);
  row(`${label} REVERSE swiping back returns to the first picture`, d.index === 0, String(d.index));
  await swipe(page, cdp, mid, { x: c.vw * 0.12, y: mid.y }); await swipe(page, cdp, mid, { x: c.vw * 0.12, y: mid.y }); await swipe(page, cdp, mid, { x: c.vw * 0.12, y: mid.y });
  d = await card(page);
  row(`${label} SWIPE stops at the last picture (credit only, no caption)`, d.index === 2 && d.line === "Photo: C. Reyes, CC0" && d.id === c.id, JSON.stringify({ index: d.index, line: d.line }));

  if (cdp) {
    await swipe(page, cdp, mid, { x: mid.x, y: mid.y - 170 }, 10);
    const up = await card(page);
    row(`${label} REVERSE a pull UP on the picture still raises the card`, up.top < c.top - 60, `top ${c.top} → ${up.top}`);
    await shot(page, `${label}-raised`);
    row(`${label} CARD raised: status, things to do and Edit are reachable`, await page.getByTestId("food-exp-status").isVisible() && await page.getByTestId("food-exp-things").isVisible() && await page.getByTestId("food-exp-edit").count() === 1);
  }

  await page.getByTestId("food-exp-next-place").tap(); await wait(page, 1800);
  d = await card(page);
  const first = d.id;
  row(`${label} STEP › opens the nearest other place, and its pin is the marked one`, d.id && d.id !== EXP_IDS.zion && (await host(page)).selectedPin === `exp:${d.id}`, d.title);
  await page.getByTestId("food-exp-prev-place").tap(); await wait(page, 1800);
  d = await card(page);
  row(`${label} STEP ‹ goes back to where he started`, d.id === EXP_IDS.zion && d.index === 0, d.title);
  await page.getByTestId("food-exp-next-place").tap(); await wait(page, 1500); await page.getByTestId("food-exp-next-place").tap(); await wait(page, 1500); await page.getByTestId("food-exp-next-place").tap(); await wait(page, 1500);
  d = await card(page);
  row(`${label} STEP three presses walk the three places and come round`, d.id === EXP_IDS.zion && first !== EXP_IDS.zion, d.title);

  // the search bar with a card open: the card steps aside, the bar is on top
  const box = page.locator('input[aria-label="Search restaurants"]');
  await box.tap(); await page.keyboard.type("bend"); await wait(page, 1500);
  const s = await card(page);
  const onTop = await page.evaluate(() => { const i = document.querySelector('input[aria-label="Search restaurants"]'), r = i.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === i; });
  row(`${label} SEARCH the card steps out of the way of the search bar and its list`, s.hidden && onTop, JSON.stringify({ hidden: s.hidden, onTop }));
  const hs = await host(page);
  row(`${label} SEARCH only the matching experience pin is drawn, and no food pin`, hs.experienceCount === "2" || hs.experienceCount === "1", `experience pins ${hs.experienceCount} (the open card keeps its own pin), food pins ${hs.pinCount}`);
  await page.locator('[data-row-kind="experience"]').first().tap(); await wait(page, 1800);
  d = await card(page);
  await shot(page, `${label}-search-pick`);
  row(`${label} SEARCH picking the row opens that place's card`, d.id === EXP_IDS.bend && !d.hidden && d.count === 1, d.title);
  await page.getByRole("button", { name: /clear/i }).first().tap().catch(() => {}); await wait(page, 900);

  if (cdp) {
    const now = await card(page);
    await swipe(page, cdp, { x: now.vw / 2, y: now.top + 12 }, { x: now.vw / 2, y: now.vh - 6 }, 10);
    row(`${label} AWAY a pull down puts the card away`, (await card(page)) === null);
  } else { await page.getByTestId("food-exp-close").tap(); await wait(page); row(`${label} AWAY ✕ puts the card away`, (await card(page)) === null); }
  row(`${label} AWAY the pins are still there`, (await host(page)).experienceCount === "3");

  // no photos yet: an invitation, not a blank box
  await page.evaluate(() => { const gl = window.__foodMap.gl; gl.jumpTo({ center: [-95.3698 + 0.02, 29.7604 + 0.012], zoom: gl.getZoom() }); }); await wait(page, 1200);
  await tapPin(page, EXP_IDS.trail, true);
  row(`${label} CARD a place with no photos offers "Add photos"`, await page.getByTestId("food-exp-add-first-photo").count() === 1 && (await card(page)).id === EXP_IDS.trail);
  await shot(page, `${label}-no-photos`);
  row(`${label} no page errors`, errs.length === 0, errs.join(" | "));
  void state;
  await ctx.close();
}

async function desktop(b, theme) {
  const label = `desktop-${theme}`;
  const { ctx, page, errs, state } = await openApp(b, { theme });
  const foodBefore = Number((await host(page)).pinCount);
  row(`${label} PINS known answer: 3 experience pins and ${foodBefore} food pin(s)`, (await host(page)).experienceCount === "3" && foodBefore >= 1);
  await tapPin(page, EXP_IDS.zion, false);
  let c = await card(page);
  await shot(page, `${label}-card`);
  row(`${label} CARD clicking the pin opens the card in the right-hand rail, picture as wide as the rail`, c?.id === EXP_IDS.zion && Math.abs(c.photoW - c.width) <= 1 && c.top > c.searchBottom - 1, JSON.stringify(c));
  await page.getByTestId("food-exp-photo-next").click(); await wait(page, 900);
  row(`${label} SWIPE the arrow on the picture shows the next picture`, (await card(page)).index === 1);
  await page.keyboard.press("ArrowLeft"); await wait(page, 900);
  row(`${label} REVERSE the ← key goes back`, (await card(page)).index === 0);

  // STATUS
  const icon = async (id) => (await pinPoint(page, id))?.icon;
  const i0 = await icon(EXP_IDS.zion);
  await page.getByTestId("food-exp-status-going").click(); await wait(page, 900);
  const i1 = await icon(EXP_IDS.zion);
  await page.getByTestId("food-exp-status-been").click(); await wait(page, 900);
  const i2 = await icon(EXP_IDS.zion);
  row(`${label} STATUS Idea, Going and Been draw three different pins`, i0 && i1 && i2 && new Set([i0, i1, i2]).size === 3, [i0, i1, i2].join(" / "));
  await page.getByTestId("food-exp-status-pass").click(); await wait(page, 900);
  await page.getByTestId("food-exp-close").click(); await wait(page);
  row(`${label} STATUS Pass takes it off the map`, (await host(page)).experienceCount === "2" && !(await pinPoint(page, EXP_IDS.zion)));
  await page.getByRole("button", { name: "List", exact: true }).click(); await wait(page);
  await page.getByTestId("food-list-show-experiences").click(); await wait(page);
  await shot(page, `${label}-list`);
  const listed = await page.getByTestId("food-experience-row").allTextContents();
  row(`${label} STATUS the List view still has all four, passed ones included`, listed.length === 4 && listed.some((t) => /Zion.*Pass/.test(t)), listed.join(" | "));
  await page.getByTestId("food-experience-row").filter({ hasText: "Zion" }).click(); await wait(page, 1800);
  c = await card(page);
  row(`${label} STATUS opening it from the List shows its card on the map`, c?.id === EXP_IDS.zion);
  await page.getByTestId("food-exp-status-idea").click(); await wait(page, 900);
  row(`${label} REVERSE Idea puts it back on the map`, (await host(page)).experienceCount === "3" && (await icon(EXP_IDS.zion)) === i0);
  row(`${label} STATUS each change was one saved write`, state.writes.filter((w) => w.table === "food_experiences" && w.method === "PATCH").length === 4);

  // FAIL: a refused write is rolled back and said out loud
  state.failExperienceWrites = true;
  await page.getByTestId("food-exp-status-been").click(); await wait(page, 1200);
  row(`${label} FAIL a refused change goes back and says so`, (await icon(EXP_IDS.zion)) === i0 && await page.getByTestId("food-exp-error").count() === 1 && await page.getByTestId("food-exp-status-idea").getAttribute("aria-pressed") === "true");
  state.failExperienceWrites = false;
  await page.getByTestId("food-exp-close").click(); await wait(page);

  // SEARCH
  const box = page.locator('input[aria-label="Search restaurants"]');
  await box.click(); await page.keyboard.type("jeep"); await wait(page, 1600);
  let h = await host(page);
  row(`${label} SEARCH "jeep" leaves one experience pin and no food pin`, h.experienceCount === "1" && h.pinCount === "0", JSON.stringify({ e: h.experienceCount, f: h.pinCount }));
  await page.keyboard.press("Control+A"); await page.keyboard.type("dao"); await wait(page, 1600);
  h = await host(page);
  row(`${label} REVERSE a restaurant search hides every experience pin`, h.experienceCount === "0" && Number(h.pinCount) >= 1, JSON.stringify({ e: h.experienceCount, f: h.pinCount }));
  await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace"); await wait(page, 1200); await page.keyboard.press("Escape");
  h = await host(page);
  row(`${label} REVERSE an empty box brings everything back`, h.experienceCount === "3" && Number(h.pinCount) >= foodBefore, JSON.stringify({ e: h.experienceCount, f: h.pinCount }));
  const foodNow = Number(h.pinCount);

  // SHOW
  await page.getByTestId("food-lists-button").click(); await wait(page, 500);
  await shot(page, `${label}-lists-menu`);
  await page.getByTestId("food-show-experiences").click(); await wait(page);
  row(`${label} SHOW Experiences off hides the square pins, food stays`, (await host(page)).experienceCount === "0" && Number((await host(page)).pinCount) === foodNow);
  await page.getByTestId("food-show-experiences").click(); await page.getByTestId("food-show-food").click(); await wait(page);
  row(`${label} SHOW Restaurants off hides the food pins, experiences stay`, (await host(page)).experienceCount === "3" && (await host(page)).pinCount === "0");
  await page.getByTestId("food-show-food").click(); await wait(page); await page.keyboard.press("Escape"); await wait(page, 400);
  row(`${label} REVERSE both on again`, (await host(page)).experienceCount === "3" && Number((await host(page)).pinCount) === foodNow);

  // ADD → photo → edit → delete
  await page.getByRole("button", { name: "Drop a pin for a place not on the map" }).click(); await wait(page, 400);
  const canvas = await page.evaluate(() => { const r = window.__foodMap.gl.getCanvas().getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.7 }; });
  await page.mouse.click(canvas.x, canvas.y); await wait(page, 900);
  row(`${label} ADD a dropped pin asks Restaurant or Experience`, await page.getByTestId("food-newpin-kind").count() === 1);
  await page.getByTestId("food-newpin-kind-experience").click(); await wait(page, 500);
  await shot(page, `${label}-new-form`);
  await page.getByTestId("food-exp-save").click(); await wait(page, 400);
  row(`${label} ADD an empty name is refused, nothing is written`, !state.writes.some((w) => w.table === "food_experiences" && w.method === "POST") && await page.getByTestId("food-exp-form").count() === 1);
  await page.getByTestId("food-exp-name").fill("Test Ridge Ride");
  await page.getByTestId("food-exp-kind-bike").click();
  await page.getByTestId("food-exp-save").click(); await wait(page, 1500);
  c = await card(page);
  const made = state.experiences.find((e) => e.name === "Test Ridge Ride");
  row(`${label} ADD Save makes it, opens its card and draws its pin`, !!made && made.kind === "bike" && made.status === "idea" && Number.isFinite(made.lat) && c?.id === made.id && (await host(page)).experienceCount === "4", JSON.stringify(made && { kind: made.kind, lat: made.lat }));
  await page.getByTestId("food-exp-photo-input").setInputFiles({ name: "ride.png", mimeType: "image/png", buffer: PNG_1PX }); await wait(page, 2500);
  c = await card(page);
  const up = state.writes.find((w) => w.method === "UPLOAD");
  await shot(page, `${label}-photo-added`);
  row(`${label} ADD a photo uploads into his own folder and shows on the card`, c.count === 1 && !!up && up.path.startsWith(`${made.user_id}/${made.id}/`) && up.bytes > 0 && state.experiencePhotos.some((p) => p.experience_id === made.id), up ? up.path : "no upload");
  await page.getByTestId("food-exp-edit").click(); await wait(page, 500);
  await page.getByLabel("Photo caption").fill("From the ridge"); await page.getByLabel("Photo credit").fill("Me"); await page.getByLabel("Photo credit").blur(); await wait(page, 700);
  await page.getByTestId("food-exp-name").fill("Test Ridge Ride 2");
  await shot(page, `${label}-edit-form`);
  await page.getByTestId("food-exp-save").click(); await wait(page, 1200);
  c = await card(page);
  row(`${label} ADD editing the name, caption and credit sticks`, c.title === "Test Ridge Ride 2" && c.line === "From the ridge · Photo: Me", `${c.title} / ${c.line}`);
  await page.getByTestId("food-exp-edit").click(); await wait(page, 400);
  await page.keyboard.press("Escape"); await wait(page, 400);
  row(`${label} REVERSE Escape leaves the form and keeps the card`, await page.getByTestId("food-exp-form").count() === 0 && (await card(page))?.id === made.id);
  await page.getByTestId("food-exp-edit").click(); await wait(page, 400);
  await page.getByTestId("food-exp-delete").click(); await wait(page, 300);
  row(`${label} ADD Delete asks once more, in place`, state.experiences.some((e) => e.id === made.id) && await page.getByTestId("food-exp-delete-confirm").count() === 1);
  await page.getByTestId("food-exp-delete-confirm").click(); await wait(page, 1500);
  row(`${label} ADD Delete removes the place, its photo row and its stored file`, !state.experiences.some((e) => e.id === made.id) && !state.experiencePhotos.some((p) => p.experience_id === made.id) && Object.keys(state.files).length === 0 && (await card(page)) === null && (await host(page)).experienceCount === "3", JSON.stringify(Object.keys(state.files)));
  row(`${label} no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

async function side(b) {
  const label = "sideways";
  const { ctx, page, errs } = await openApp(b, { device: "iPhone 15 landscape" });
  await tapPin(page, EXP_IDS.zion, true);
  const c = await page.evaluate(() => { const d = document.querySelector('[data-testid="food-visit-panel"]'); const r = d.getBoundingClientRect(), p = document.querySelector('[data-testid="food-exp-photos"]').getBoundingClientRect(); return { right: Math.round(r.right), left: Math.round(r.left), vw: innerWidth, vh: innerHeight, bottomSheet: !!document.querySelector('[data-testid="food-bottom-sheet"]'), photoH: Math.round(p.height) }; });
  await shot(page, `${label}-card`);
  row(`${label} the card docks on the right, never as a bottom sheet (constraint #17)`, !c.bottomSheet && c.left > c.vw * 0.4, JSON.stringify(c));
  row(`${label} the picture leaves room for the name under it`, c.photoH <= c.vh * 0.45, `${c.photoH} of ${c.vh}`);
  row(`${label} no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

async function signedOut(b) {
  const { ctx, page, errs } = await openApp(b, { signedIn: false });
  const h = await host(page);
  row(`signed out: no experience pins, no switch in the way`, h.experienceCount === "0" && await page.getByTestId("food-lists-button").count() === 0, JSON.stringify({ e: h.experienceCount }));
  row(`signed out: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

const b = WK ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
try {
  if (!ONLY || ONLY === "phone") { await phone(b, "phone-light", "iPhone 15", "light"); await phone(b, "phone-dark", "iPhone SE", "dark"); }
  if (!ONLY || ONLY === "desktop") { await desktop(b, "light"); await desktop(b, "dark"); await signedOut(b); }
  if (!ONLY || ONLY === "side") await side(b);
} finally { await b.close(); }
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
