/* Trailer stall lines run the FULL depth of the stall, on the canvas and on the printed sheet, at every zoom the plan is exported from.
 * Owner report 2026-12-22 (his Goose Creek print): "the lines … literally cut halfway into the trailer parking … only the end spots lines
 * actually go from front to back". The strip hiding the truck court's edge (B2671421) was a filled rect, which the print pass does not thin
 * the way it thins lines, so on a whole-plan sheet it covered the court half of every stall. Ink is measured, not node coordinates, and the
 * sheet is held to the canvas row by row. The real PDF files: ui-audit/verify-trailer-stall-lines-print.mjs. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";
import { SCENE_ROWS, scenePlan, canvasSvg, printedSheetSvg, stallInkOfSvg } from "../ui-audit/lib/stallInk.mjs";

const ID = "e2e-trailer-stall-lines";

test("trailer stall lines go front to back on screen and in print, close in and zoomed out", async ({ page }) => {
  test.setTimeout(90_000);
  await armPlannerHooks(page);
  await page.addInitScript(([id, rec]) => {
    if (localStorage.getItem("planarfit:currentSite:v1") === id) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [ID, scenePlan(ID)]);
  await page.goto(`/#/project/${ID}/site`);
  const cv = page.getByTestId("planner-canvas");
  await expect(cv).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-el-id="Tfree"]').first()).toBeAttached({ timeout: 20_000 });
  await page.waitForTimeout(800);

  const full = Object.fromEntries(SCENE_ROWS.map((r) => [r.id, 1]));
  const judge = async (where) => {
    const screen = await stallInkOfSvg(page, await canvasSvg(page), SCENE_ROWS);
    const sheet = await stallInkOfSvg(page, await printedSheetSvg(page), SCENE_ROWS);
    expect(screen, `${where}: canvas`).toEqual(full);
    expect(sheet, `${where}: printed sheet`).toEqual(full);
  };
  await judge("plan fitted to the window");
  const b = await cv.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 240); await page.waitForTimeout(60); }
  await page.waitForTimeout(700);
  // From this far out a whole row is about a pixel on screen, so only the sheet is judged: it must match the close-in canvas (all full).
  expect(await stallInkOfSvg(page, await printedSheetSvg(page), SCENE_ROWS), "zoomed out: printed sheet").toEqual(full);
  // the sheet he prints is any paper size
  const big = await stallInkOfSvg(page, await printedSheetSvg(page, { paper: "tabloid", orient: "portrait" }), SCENE_ROWS);
  expect(big, "zoomed out: 11x17 portrait sheet").toEqual(full);
});
