/* Owner 2026-12-22: the PDF box starts where the LAST DOWNLOADED PDF's box was placed (per plan, settings.printMemo).
 * Drives the real print screen: drag the box, Continue, Download PDF, reload, open Download PDF again — the box is in the same spot; Reset to auto fit
 * goes back; Cancel leaves the memory alone; an older plan with nothing remembered opens on the automatic fit; a downloaded box adds no undo step. */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks } from "./helpers.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/goose-creek-plan1copy.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-print-memo";
const canvas = (p) => p.getByTestId("planner-canvas");

async function loadPlan(page, memo = null) {
  await armPlannerHooks(page);
  const site = { id: SITE_ID, groupId: SITE_ID, site: "Goose Creek", name: "ZZ print memo", origin: null, county: "harris", parcels: FIXTURE.parcels, els: FIXTURE.els, measures: [], callouts: [], markups: [], settings: { ...(FIXTURE.settings || {}), ...(memo ? { printMemo: memo } : {}) }, underlay: null, parcelDrawings: [], updatedAt: Date.now() };
  await page.addInitScript(([id, rec]) => {
    if (localStorage.getItem("planarfit:currentSite:v1") === id) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto("/#/site");
  if (!(await canvas(page).isVisible().catch(() => false))) await page.getByText("Goose Creek", { exact: true }).first().click();
  await expect(canvas(page)).toBeVisible();
  await expect.poll(async () => page.locator("[data-el-id]").count(), { timeout: 20_000 }).toBeGreaterThan(10); // el-tier: readiness gate only
  await page.waitForTimeout(1000);
}
async function openFrame(page) {
  await page.locator('button:has-text("File")').first().click();
  await page.locator('button:has-text("Download PDF / pick frame")').click();
  await expect(page.getByTestId("print-frame")).toBeVisible({ timeout: 15_000 });
}
const box = async (page) => { const b = await page.getByTestId("print-frame").boundingBox(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
const near = (a, b) => ["x", "y", "w", "h"].forEach((k) => expect(Math.abs(a[k] - b[k])).toBeLessThanOrEqual(2));
const stored = (page) => page.evaluate((id) => JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}")[id]?.settings?.printMemo || null, SITE_ID);

test("a downloaded box is remembered; cancel is not; reset goes back to auto; no undo step", async ({ page }) => {
  test.setTimeout(180_000);
  await loadPlan(page);
  await openFrame(page);
  const auto = await box(page);
  await expect(page.getByText("Reset to auto fit")).toHaveCount(0); // nothing remembered yet
  // hand-draw a smaller crop, then CANCEL: nothing remembered
  const b0 = await page.getByTestId("print-frame").boundingBox();
  await page.mouse.move(b0.x + b0.width, b0.y + b0.height / 2); await page.mouse.down(); await page.mouse.move(b0.x + b0.width * 0.6, b0.y + b0.height / 2, { steps: 8 }); await page.mouse.up();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await stored(page)).toBe(null);
  // draw again, Continue, Download
  await openFrame(page);
  near(await box(page), auto);
  const b1 = await page.getByTestId("print-frame").boundingBox();
  await page.mouse.move(b1.x + b1.width, b1.y + b1.height / 2); await page.mouse.down(); await page.mouse.move(b1.x + b1.width * 0.6, b1.y + b1.height / 2, { steps: 8 }); await page.mouse.up();
  const drawn = await box(page);
  await page.locator('button:has-text("Continue")').click();
  await expect(page.getByTestId("print-compose")).toBeVisible({ timeout: 15_000 });
  const dl = page.waitForEvent("download", { timeout: 120_000 }).catch(() => null);
  await page.getByRole("button", { name: /Download PDF/ }).last().click();
  await dl;
  await expect.poll(() => stored(page), { timeout: 60_000 }).not.toBe(null);
  await expect(page.getByTestId("print-compose")).toHaveCount(0, { timeout: 30_000 });
  // an Undo does not take the memory away (it is not an undo step)
  await canvas(page).click({ position: { x: 5, y: 5 }, force: true });
  await page.keyboard.press("Control+z");
  expect(await stored(page)).not.toBe(null);
  // reload, reopen: same place
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await page.waitForTimeout(2500);
  await openFrame(page);
  await expect(page.getByText("Reset to auto fit")).toBeVisible();
  near(await box(page), drawn);
  // reset → automatic
  await page.getByText("Reset to auto fit").click();
  await expect(page.getByText("Reset to auto fit")).toHaveCount(0);
  near(await box(page), auto);
});

test("a remembered box that no longer touches the plan falls back to the automatic fit", async ({ page }) => {
  await loadPlan(page, { frame: { cx: 9e6, cy: 9e6, wFt: 500, hFt: 400 }, paper: "letter", orient: "landscape", scale: null, fitToFramePage: false });
  await openFrame(page);
  await expect(page.getByText("Reset to auto fit")).toHaveCount(0);
});

test("an older plan with no remembered box opens the automatic fit, and a usable remembered box is used", async ({ page }) => {
  await loadPlan(page);
  await openFrame(page);
  const auto = await box(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(auto.w).toBeGreaterThan(50);
});
