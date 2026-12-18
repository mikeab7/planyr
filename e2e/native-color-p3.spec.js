/* Colour picked off the screen on a wide-colour Mac (Michael, 2026-12-17, Goose Creek: "I did a color match to the
 * fill color of the architect's site plan … whenever I match the color, it doesn't match correctly").
 *
 * Chrome on macOS hands the page the colour panel's colour in the DISPLAY's numbers (Display P3), and the page painted
 * them as sRGB: his overlay green (sRGB 125,149,94) came back as 131,148,98. The fix (`shared/ui/nativeColor.js`,
 * `NativeColorInput.jsx`) translates the panel's numbers on exactly that pairing. This drives the REAL Fill colour
 * control with the value his panel returned, on an emulated Mac Chrome + P3 screen (the arm under test) and on a
 * plain screen (the known arm: unchanged), signed out, no external GIS.
 */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";

const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const canvas = (p) => p.getByTestId("planner-canvas");
const building = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  const s = map[Object.keys(map)[0]] || {};
  return (s.els || []).find((e) => e.type === "building") || null;
});

async function setup(page, p3) {
  await page.addInitScript((p3) => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/color-gamut:\s*p3/.test(q) ? { matches: p3, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(q));
  }, p3);
  await page.goto("/");
  await openModule(page, "site-planner");
  await page.getByTestId("map-toolbar-draw").click(); await page.getByTestId("map-draw-start-blank").click();
  await expect(canvas(page)).toBeVisible();
  const box = await canvas(page).boundingBox();
  await page.getByRole("button", { name: "Building", exact: true }).click();
  await page.mouse.move(box.x + 260, box.y + 200); await page.mouse.down();
  await page.mouse.move(box.x + 320, box.y + 240, { steps: 5 }); await page.mouse.move(box.x + 500, box.y + 340, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => building(page)).not.toBeNull();
  await page.mouse.dblclick(box.x + 380, box.y + 270);
  await page.getByRole("button", { name: /^Fill color$/i }).first().click();
  return page.getByLabel("Custom color").first();
}

// What the macOS panel's magnifier hands back after a click on the overlay green: its P3 numbers.
const pickOnScreen = (wheel, hex) => wheel.evaluate((el, v) => {
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}, hex);

test.describe("Mac Chrome on a P3 screen", () => {
  test.use({ userAgent: MAC_CHROME });
  test("a colour picked off the screen is stored as the colour that is on the screen", async ({ page }) => {
    const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
    const wheel = await setup(page, true);
    await pickOnScreen(wheel, "#839462");                 // Michael's picked value, 131,148,98
    await expect.poll(async () => ((await building(page)) || {}).fill).toBe("#7f955c"); // 127,149,92 vs overlay 125,149,94
    // the native input now holds the panel's own numbers for that colour, so reopening the panel shows the same colour
    await expect(wheel).toHaveValue("#839462");
    // and a blur with nothing picked never rewrites the stored colour (no round-trip drift)
    await wheel.evaluate((el) => el.dispatchEvent(new Event("blur")));
    await page.keyboard.press("Escape");
    expect(((await building(page)) || {}).fill).toBe("#7f955c");
    expect(errors).toEqual([]);
  });
});

test.describe("any other screen (known arm)", () => {
  test("the picked value is stored unchanged", async ({ page }) => {
    const wheel = await setup(page, false);
    await pickOnScreen(wheel, "#839462");
    await expect.poll(async () => ((await building(page)) || {}).fill).toBe("#839462");
    await expect(wheel).toHaveValue("#839462");
  });
});
