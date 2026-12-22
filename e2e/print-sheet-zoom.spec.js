/* Zoom and pan on the print screen, like Bluebeam (owner 2026-12-21: "I should be able to zoom in and out a bit like … in Bluebeam").
 *
 * Drives the REAL print screen on the Goose Creek plan with real wheel / mouse / key input and checks: the point under the cursor stays
 * put, dragging moves the sheet, the presets and keys work, the sheet is redrawn at the new size (sharp, not a stretched picture), another
 * paper size starts from the whole page, and NOTHING about the print changes: the sheet, the print box and the scale are identical after. */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks } from "./helpers.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/goose-creek-plan1copy.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-print-zoom";
const canvas = (p) => p.getByTestId("planner-canvas");

async function openPrint(page) {
  await armPlannerHooks(page);
  const site = { id: SITE_ID, groupId: SITE_ID, site: "Goose Creek", name: "ZZ print zoom", origin: null, county: "harris", parcels: FIXTURE.parcels, els: FIXTURE.els,
    measures: [], callouts: [], markups: [], settings: FIXTURE.settings || {}, underlay: null, parcelDrawings: [], updatedAt: Date.now() };
  await page.addInitScript(([id, rec]) => {
    if (localStorage.getItem("planarfit:currentSite:v1") === id) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto("/#/site");
  if (!(await canvas(page).isVisible().catch(() => false))) await page.getByText("Goose Creek", { exact: true }).first().click();
  await expect(canvas(page)).toBeVisible();
  await expect.poll(async () => page.locator("[data-feature]").count(), { timeout: 20_000 }).toBeGreaterThan(10);
  await page.waitForTimeout(800);
  await page.locator('button:has-text("File")').first().click();
  await page.locator('button:has-text("Download PDF / pick frame")').click();
  await expect(page.getByTestId("print-frame")).toBeVisible({ timeout: 15_000 });
  await page.locator('button:has-text("Continue")').click();
  await expect(page.getByAltText("Sheet preview")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800);
}
const box = (page) => page.getByTestId("sheet-page").boundingBox();
const settled = (page) => page.waitForTimeout(450);
// (the export stamps a random clip id into every build, so that one id is normalised)
const sheetText = (page) => page.evaluate(async () => (await (await fetch(document.querySelector('img[alt="Sheet preview"]').src)).text()).replace(/exportFrameClip\w+/g, "exportFrameClip"));
const wheel = async (page, x, y, notches) => { await page.mouse.move(x, y); for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, notches > 0 ? -100 : 100); await settled(page); };

test.describe("Print screen — zoom the sheet", () => {
  test("wheel, drag, presets and keys move the view and never the print", async ({ page }) => {
    test.setTimeout(90_000);
    await openPrint(page);
    const fit = await box(page), before = await sheetText(page);
    const vp = await page.getByTestId("sheet-viewport").boundingBox();
    expect(fit.width).toBeLessThanOrEqual(vp.width); expect(fit.height).toBeLessThanOrEqual(vp.height);

    // wheel in at an off-centre spot: that spot of the sheet stays under the cursor
    const at = { x: fit.x + fit.width * 0.2, y: fit.y + fit.height * 0.75 };
    await wheel(page, at.x, at.y, 12);
    let b = await box(page);
    expect(b.width / fit.width).toBeGreaterThan(3);
    expect((at.x - b.x) / b.width).toBeCloseTo(0.2, 2); expect((at.y - b.y) / b.height).toBeCloseTo(0.75, 2);
    // redrawn at the new size, not a stretched picture
    expect(await page.getByTestId("sheet-page").evaluate((n) => n.offsetWidth)).toBeCloseTo(b.width, -1);
    expect(await page.getByTestId("sheet-page").evaluate((n) => n.style.transform)).not.toContain("scale");

    for (const button of ["left", "middle"]) {
      const a = await box(page);
      await page.mouse.move(vp.x + 300, vp.y + 300); await page.mouse.down({ button }); await page.mouse.move(vp.x + 220, vp.y + 260, { steps: 6 }); await page.mouse.up({ button });
      await settled(page);
      const c = await box(page);
      expect(c.x - a.x, `${button} drag`).toBeCloseTo(-80, 0); expect(c.y - a.y).toBeCloseTo(-40, 0); expect(c.width).toBeCloseTo(a.width, 0);
      await page.waitForTimeout(450);
    }
    // back out past the whole page: centred again, and it stops
    await wheel(page, at.x, at.y, -40);
    b = await box(page);
    expect(b.width).toBeLessThan(fit.width); expect(b.width).toBeGreaterThan(fit.width * 0.4);
    expect(b.x + b.width / 2).toBeCloseTo(vp.x + vp.width / 2, -1);

    const bar = page.getByTestId("print-compose");
    await bar.getByRole("button", { name: "Actual size" }).click(); await settled(page);
    await expect(page.getByTestId("sheet-zoom-level")).toHaveText("100%");
    await page.keyboard.press("+"); await settled(page);
    await expect(page.getByTestId("sheet-zoom-level")).toHaveText("125%");
    await page.keyboard.press("-"); await page.keyboard.press("Control+0"); await settled(page);
    expect((await box(page)).width).toBeGreaterThan(vp.width * 0.9);
    await page.keyboard.press("Control+9"); await settled(page);
    expect((await box(page)).width).toBeCloseTo(fit.width, 0);

    // the wheel over the settings column scrolls the settings, and leaves the sheet alone
    await page.mouse.move(vp.x + vp.width + 190, vp.y + 300); await page.mouse.wheel(0, 200); await settled(page);
    expect(await bar.getByRole("button", { name: "Portrait" }).evaluate((n) => { for (let q = n; q; q = q.parentElement) if (q.scrollTop > 0) return q.scrollTop; return 0; })).toBeGreaterThan(0);
    expect((await box(page)).width).toBeCloseTo(fit.width, 0);

    // typing in a settings box is typing, not zooming
    await bar.getByPlaceholder("Name or firm").fill(""); await bar.getByPlaceholder("Name or firm").press("-"); await settled(page);
    await expect(bar.getByPlaceholder("Name or firm")).toHaveValue("-"); expect((await box(page)).width).toBeCloseTo(fit.width, 0);
    await bar.getByPlaceholder("Name or firm").fill(""); await page.waitForTimeout(1500);

    // changing what is on the sheet keeps your place
    await wheel(page, at.x, at.y, 6);
    const kept = await box(page);
    await bar.getByRole("checkbox", { name: "Dimensions" }).click(); await page.waitForTimeout(1500);
    expect(await box(page)).toEqual(kept);
    await bar.getByRole("checkbox", { name: "Dimensions" }).click(); await page.waitForTimeout(1500);

    expect((await sheetText(page)) === before, "the sheet that prints is byte-identical after all that zooming").toBe(true); // a boolean: the text is half a megabyte
    // another paper size starts from the whole page
    await bar.getByRole("button", { name: "Portrait" }).click(); await page.waitForTimeout(1500);
    b = await box(page);
    expect(b.height).toBeLessThanOrEqual(vp.height); expect(b.height).toBeGreaterThan(b.width);
  });
});
