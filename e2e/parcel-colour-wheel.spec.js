/* Parcel colour wheel (timing harness: ui-audit/perf-parcel-colour-drag.mjs) (Michael 2026-12-22, "the colour wheel moves super slow"): dragging the native wheel on the
 * parcel Appearance panel fires an input event per shade. This proves, in a real browser:
 *   · the line previews every shade live
 *   · NO whole-plan save runs while the wheel is open (that was a store-wide write per event), and the FINAL shade
 *     lands on the device the moment the wheel closes
 *   · the whole drag is ONE undo step (one Ctrl+Z restores the colour from before the drag)
 *   · a second drag is a second undo step
 */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");
const sites = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return map[Object.keys(map)[0]] || {};
});
const wheel = (loc, v) => loc.evaluate((el, val) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, v);

test("one wheel drag = live preview, no save until it closes, one undo step", async ({ page }) => {
  await page.goto("/");
  await openModule(page, "site-planner");
  await page.getByTestId("map-toolbar-draw").click(); await page.getByTestId("map-draw-start-blank").click();
  await expect(canvas(page)).toBeVisible();
  await page.locator('[data-rail-tab="parcel"]').click();
  await page.getByRole("button", { name: /Draw a (new boundary|parcel)/i }).click();
  const box = await canvas(page).boundingBox();
  const ring = [[220, 150], [480, 150], [480, 360], [220, 360]].map(([x, y]) => [box.x + x, box.y + y]);
  for (const [x, y] of ring) { await page.mouse.click(x, y); await page.waitForTimeout(60); }
  await page.mouse.click(ring[0][0], ring[0][1]);
  await page.keyboard.press("Escape");
  const [pc] = (await sites(page)).parcels || [];
  expect(pc).toBeTruthy();
  await page.getByTestId(`parcel-row-${pc.id}`).click();
  await expect(page.getByTestId("parcel-style-panel")).toBeVisible();

  const input = page.getByTestId("look-setback-color");
  const sb = page.getByTestId("setback-ring").first();
  const writes = () => page.evaluate(() => window.__colourWrites || 0);
  await page.evaluate(() => { window.__colourWrites = 0; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).includes("sites:v1")) window.__colourWrites++; return set.call(this, k, v); }; });

  // drag 1
  await input.focus();
  for (const c of ["#110000", "#220000", "#330000", "#440000"]) { await wheel(input, c); await expect(sb).toHaveAttribute("stroke", c); }
  await page.waitForTimeout(700);
  expect(await writes()).toBe(0);                       // nothing saved while the wheel is open
  await input.blur();
  await expect.poll(async () => ((await sites(page)).parcels || [])[0]?.sbStroke).toBe("#440000"); // the FINAL shade is what is kept
  const afterFirst = await writes();
  expect(afterFirst).toBeGreaterThan(0);                // and it was saved when the wheel closed

  // drag 2
  await input.focus();
  for (const c of ["#001100", "#002200"]) await wheel(input, c);
  await input.blur();
  await expect(sb).toHaveAttribute("stroke", "#002200");

  // one undo = drag 2 only; a second = drag 1
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await expect(sb).toHaveAttribute("stroke", "#440000");
  await page.keyboard.press("Control+z");
  await expect(sb).not.toHaveAttribute("stroke", "#440000");
});

test("the last shade survives a reload with the wheel still open", async ({ page }) => {
  await page.goto("/");
  await openModule(page, "site-planner");
  await page.getByTestId("map-toolbar-draw").click(); await page.getByTestId("map-draw-start-blank").click();
  await expect(canvas(page)).toBeVisible();
  await page.locator('[data-rail-tab="parcel"]').click();
  await page.getByRole("button", { name: /Draw a (new boundary|parcel)/i }).click();
  const box = await canvas(page).boundingBox();
  const ring = [[220, 150], [480, 150], [480, 360], [220, 360]].map(([x, y]) => [box.x + x, box.y + y]);
  for (const [x, y] of ring) { await page.mouse.click(x, y); await page.waitForTimeout(60); }
  await page.mouse.click(ring[0][0], ring[0][1]);
  await page.keyboard.press("Escape");
  const [pc] = (await sites(page)).parcels || [];
  await page.getByTestId(`parcel-row-${pc.id}`).click();
  const input = page.getByTestId("look-setback-color");
  await input.focus();
  for (const c of ["#123456", "#234567", "#345678"]) await wheel(input, c);
  await page.waitForTimeout(300);
  await page.reload();                                   // wheel never closed
  await expect.poll(async () => ((await sites(page)).parcels || [])[0]?.sbStroke).toBe("#345678");
});
