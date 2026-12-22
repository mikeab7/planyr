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

/* B2671444 — with "Flatten markups" off each object is its own annotation, painted in list order. A truck court showing its red dimension was listed at the
 * DIMENSION's place (the last pass), so it printed over the trailer row beside it and the "barely there" line (constraint #73) came out full weight. */
test("editable PDF: a truck court with a dimension is written before the trailer row above it", async ({ page }) => {
  test.setTimeout(60_000);
  await armPlannerHooks(page);
  await page.addInitScript(([id, rec]) => {
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [ID, scenePlan(ID)]);
  await page.goto(`/#/project/${ID}/site`);
  await expect(page.locator('[data-el-id="Tfree"]').first()).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const names = await page.evaluate(async () => (await window.__plannerExportComposed()).annots.map((a) => a.nm));
  expect(await printedSheetSvg(page), "vacuity guard: the court really prints its dimension").toContain('data-el-dim-pass="C0"');
  const at = (nm) => names.indexOf(nm);
  for (const tag of ["0", "0up", "37", "90", "180", "270", "two", "deep", "bk"]) {
    expect(at(`planyr-element-C${tag}`), `court ${tag} is lifted`).toBeGreaterThanOrEqual(0);
    expect(at(`planyr-element-T${tag}`), `row ${tag} paints over its court`).toBeGreaterThan(at(`planyr-element-C${tag}`));
    // …and the court's red dimension over both: under the row, half of its end slash is hidden and it reads as a hook (B2671424)
    expect(at(`planyr-dimension-C${tag}`), `court ${tag}'s dimension is on top`).toBeGreaterThan(at(`planyr-element-T${tag}`));
  }
});
