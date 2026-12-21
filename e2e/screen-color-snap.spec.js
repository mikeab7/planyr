/* A colour picked off the screen lands on the colour really drawn there (B2671419; Michael, 2026-12-17, Goose Creek:
 * "I did a color match to the fill color of the architect's site plan … it doesn't match correctly").
 *
 * His overlay's green is sRGB 125,149,94 (#7d955e); Chrome's eyedropper handed back 131,148,98 (#839462), that green in
 * his screen's own numbers. The eyedropper itself is a native window a test cannot click, so this drives the REAL Fill
 * colour control with the value it returned, on a plan whose overlay is the architect's flat green (plus a second,
 * rotated overlay), signed out, no external GIS. Known arms: no overlay → kept as picked; a deliberately different
 * colour → kept as picked. Undo restores the previous fill in one step.
 */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const W = 600, H = 400;
const sheet = (fill, other) => "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'><rect width='${W}' height='${H}' fill='#ffffff'/><rect x='40' y='40' width='360' height='260' fill='${fill}'/><rect x='420' y='60' width='140' height='280' fill='${other}'/></svg>`);

const siteFor = (id, overlays) => ({
  schemaVersion: 12, id, groupId: id, site: "Screen colour fixture", name: "Screen colour fixture", updatedAt: 1783000000000,
  teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null, origin: null, status: "active",
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 700 }, { x: 0, y: 700 }], active: true, z: 0 }],
  sheetOverlays: overlays, underlay: null, parcelDrawings: [], settings: {},
  els: [{ id: "b1", type: "building", cx: 450, cy: 350, w: 300, h: 200, rot: 0 }],
});
const OV = (id, src, extra = {}) => ({ id, name: `${id}.png`, src, x: 0, y: 0, imgW: W, imgH: H, ftPerPx: 1.5, rotation: 0, opacity: 1, locked: false, visible: true, ...extra });

const building = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  const s = map[Object.keys(map)[0]] || {};
  return ((s.els || []).find((e) => e.id === "b1") || {}).fill || null;
});

async function openPlan(page, overlays) {
  const id = `screen-color-${overlays.length}`;
  await armPlannerHooks(page);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(({ s, id }) => { try { localStorage.setItem("planarfit:sites:v1", s); localStorage.setItem("planarfit:currentSite:v1", id); } catch (_) {} },
    { s: JSON.stringify({ [id]: siteFor(id, overlays) }), id });
  await page.goto(`/#/project/${id}/site`, { waitUntil: "load" });
  await page.locator('[data-testid="planner-canvas"]').first().waitFor({ state: "visible", timeout: 20000 });
  await page.waitForTimeout(1200); // overlay palettes decode once per source, off the first paint
  const r = await page.locator('[data-el-id="b1"]').first().boundingBox();
  await page.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2);
  await page.getByRole("button", { name: /^Fill color$/i }).first().click();
  return page.getByLabel("Custom color").first();
}

// What Chrome's eyedropper does when the person clicks a spot on the screen.
const pickOnScreen = (wheel, hex) => wheel.evaluate((el, v) => {
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}, hex);

test("his pick off the architect's green stores the overlay's exact green; a second rotated overlay's colour too; undo", async ({ page }) => {
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const wheel = await openPlan(page, [OV("ov1", sheet("#7d955e", "#c8b48c")), OV("ov2", sheet("#9fb8d4", "#5b7fa6"), { x: 700, rotation: 30 })]);
  const before = await building(page);
  await pickOnScreen(wheel, "#839462");
  await expect.poll(() => building(page)).toBe("#7d955e");
  // the second, rotated overlay's blue, read back in the same screen's numbers
  await pickOnScreen(wheel, "#a3b7d2");
  await expect.poll(() => building(page)).toBe("#9fb8d4");
  // a colour nothing on screen is near: kept exactly as picked
  await pickOnScreen(wheel, "#c0392b");
  await expect.poll(() => building(page)).toBe("#c0392b");
  // a bare blur rewrites nothing
  await wheel.evaluate((el) => el.dispatchEvent(new Event("blur")));
  expect(await building(page)).toBe("#c0392b");
  // the whole picking session is one undo step
  await page.keyboard.press("Escape");
  await page.locator('[data-testid="planner-canvas"]').first().click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("Control+z");
  await expect.poll(() => building(page)).toBe(before);
  expect(errors).toEqual([]);
});

test("known arm: no overlay on the plan, the pick is stored exactly as picked", async ({ page }) => {
  const wheel = await openPlan(page, []);
  await pickOnScreen(wheel, "#839462");
  await expect.poll(() => building(page)).toBe("#839462");
});

test("a hidden overlay is not on screen, so it does not pull the pick", async ({ page }) => {
  const wheel = await openPlan(page, [OV("ov1", sheet("#7d955e", "#c8b48c"), { visible: false })]);
  await pickOnScreen(wheel, "#839462");
  await expect.poll(() => building(page)).toBe("#839462");
});
