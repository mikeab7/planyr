/* Map Draw IN PLACE (owner ask 2026-12-16): "when I click draw … it bumps me somewhere else on the map … I should stay in
 * the exact same spot … I can just now click the vertices. And there should be a checkbox that just says show parcels."
 *
 * Guards, each one the reverse or a neighbour of the main path (Michael: test grow AND shrink, add AND remove, undo):
 *   • Draw leaves the map EXACTLY where it was (centre and zoom), and Cancel / Escape leave it there too.
 *   • Corners add on click; Undo point and Backspace take the last one back; Escape cancels the whole outline.
 *   • A double-click neither finishes nor zooms (owner: no double-click); Enter finishes.
 *   • Clicking the first corner closes the outline; the decide bar then says "Drawn outline" and "Plan this site" opens a
 *     plan whose one parcel is marked Drawn (source "drawn").
 *   • "Show parcels" round-trips (on → off → on) and is remembered.
 *   • Too far out (the same cutoff as Select parcels) a click adds no corner and says "zoom in"; the map never zooms for you;
 *     zoomed in, the note goes and clicks add corners again.
 * Nothing here talks to a county server: the outline is drawn by hand. */
import { test, expect } from "@playwright/test";

async function openMap(page, { close = true } = {}) {
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
  await page.addInitScript(() => {
    if (localStorage.getItem("e2e:mapSeeded")) return;
    localStorage.setItem("e2e:mapSeeded", "1");
    localStorage.removeItem("planarfit:currentSite:v1");
    localStorage.setItem("planarfit:sites:v1", "{}");
  });
  await page.goto("/#/site");
  await expect(page.getByTestId("map-toolbar-draw")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  if (close) {
    // Draw, like Select parcels, needs a close-enough view (2026-12-16): put the map at a real site's zoom first.
    await page.evaluate(() => window.__mapFinderMap.setView([29.7836, -95.9563], 16, { animate: false }));
    await page.waitForTimeout(400);
  }
}

const view = (page) => page.evaluate(() => {
  const m = window.__mapFinderMap;
  if (!m) return null;
  const c = m.getCenter();
  return { lat: +c.lat.toFixed(7), lng: +c.lng.toFixed(7), zoom: m.getZoom() };
});
const sitesInStore = (page) => page.evaluate(() => JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}"));

/* A point inside the map container, as a fraction of its box (clear of the toolbar on top and the tip at the bottom). */
async function mapPoint(page, fx, fy) {
  const box = await page.locator(".leaflet-container:visible").first().boundingBox();
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}
async function clickMap(page, fx, fy) { const p = await mapPoint(page, fx, fy); await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); }

test.describe("Map Draw in place", () => {
  test("Draw keeps the view; corners, undo, Escape and Cancel all leave the map where it was", async ({ page }) => {
    await openMap(page);
    const before = await view(page);
    expect(before, "the map handle is exposed").not.toBeNull();

    await page.getByTestId("map-toolbar-draw").click();
    await expect(page.getByTestId("map-draw-status")).toBeVisible();
    await expect(page.getByTestId("map-draw-show-parcels")).toBeVisible();
    await expect(page.getByTestId("map-draw-finish")).toBeDisabled();
    await page.waitForTimeout(400);
    expect(await view(page), "pressing Draw moved the map").toEqual(before);
    expect(await page.locator('[data-testid="planner-canvas"]').isVisible().catch(() => false), "Draw must not open the planner").toBe(false);

    await clickMap(page, 0.35, 0.40);
    await clickMap(page, 0.60, 0.40);
    await expect(page.getByTestId("map-draw-status")).toContainText("2 points");
    await clickMap(page, 0.60, 0.65);
    await expect(page.getByTestId("map-draw-status")).toContainText("3 points");
    await expect(page.getByTestId("map-draw-finish")).toBeEnabled();

    // Undo point (button), then Backspace (key) — each takes back exactly one corner.
    await page.getByTestId("map-draw-undo").click();
    await expect(page.getByTestId("map-draw-status")).toContainText("2 points");
    await page.locator(".leaflet-container:visible").first().focus().catch(() => {});
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("map-draw-status")).toContainText("1 point");

    // Escape cancels the whole thing and the at-rest toolbar is back, map unmoved.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("map-draw-status")).toBeHidden();
    await expect(page.getByTestId("map-toolbar-draw")).toBeVisible();
    expect(await view(page)).toEqual(before);

    // Cancel button does the same.
    await page.getByTestId("map-toolbar-draw").click();
    await clickMap(page, 0.4, 0.4);
    await page.getByTestId("map-draw-cancel").click();
    await expect(page.getByTestId("map-toolbar-draw")).toBeVisible();
    expect(await view(page)).toEqual(before);
    expect(Object.keys(await sitesInStore(page)), "cancelling wrote nothing").toHaveLength(0);
  });

  test("a double-click does not finish or zoom; Enter finishes; the address box stays away until the ✕", async ({ page }) => {
    await openMap(page);
    const before = await view(page);
    await page.getByTestId("map-toolbar-draw").click();
    await expect(page.locator('input[placeholder^="Type an address"]')).toHaveCount(0);
    await clickMap(page, 0.35, 0.40);
    await clickMap(page, 0.60, 0.40);
    const p = await mapPoint(page, 0.55, 0.65);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("map-draw-status")).toContainText("3 points"); // one corner, still drawing
    expect(await view(page), "the double-click moved or zoomed the map").toEqual(before);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("map-decide-summary")).toContainText("Drawn outline");
    await expect(page.locator('input[placeholder^="Type an address"]'), "no address box beside a drawn outline").toHaveCount(0);
    expect(await view(page)).toEqual(before);
    await page.getByTestId("map-decide-clear").click();
    await expect(page.getByTestId("map-toolbar-draw")).toBeVisible();
    await expect(page.locator('input[placeholder^="Type an address"]')).toHaveCount(1);
  });

  test("clicking the first corner closes the outline and Plan this site opens a plan with a Drawn parcel", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("map-toolbar-draw").click();
    await clickMap(page, 0.35, 0.40);
    await clickMap(page, 0.60, 0.40);
    await clickMap(page, 0.60, 0.65);
    await clickMap(page, 0.35, 0.65);
    await clickMap(page, 0.35, 0.40); // the first corner again → closes
    await expect(page.getByTestId("map-decide-summary")).toContainText("Drawn outline");
    await expect(page.getByTestId("map-decide-summary")).toContainText("AC");
    await page.getByTestId("map-decide-verb-site").click();
    await expect(page.locator('[data-testid="planner-canvas"]')).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => Object.keys(await sitesInStore(page)).length, { timeout: 20_000 }).toBe(1);
    const site = Object.values(await sitesInStore(page))[0];
    expect(site.parcels, "one parcel from the drawn outline").toHaveLength(1);
    expect(site.parcels[0].source).toBe("drawn");
    expect(site.parcels[0].points.length).toBeGreaterThanOrEqual(4);
    expect(site.origin && Number.isFinite(site.origin.lat)).toBe(true);
  });

  test("Show parcels round-trips and is remembered; a bow-tie outline is refused in plain words", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("map-toolbar-draw").click();
    const box = page.getByTestId("map-draw-show-parcels").locator("input");
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(box).not.toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem("planyr:mapDraw:showParcels"))).toBe("0");
    await page.getByTestId("map-draw-cancel").click();
    await page.getByTestId("map-toolbar-draw").click();
    await expect(page.getByTestId("map-draw-show-parcels").locator("input")).not.toBeChecked();
    await page.getByTestId("map-draw-show-parcels").locator("input").check();
    expect(await page.evaluate(() => localStorage.getItem("planyr:mapDraw:showParcels"))).toBe("1");

    // bow-tie: TL, BR, TR, BL
    await clickMap(page, 0.35, 0.40);
    await clickMap(page, 0.60, 0.65);
    await clickMap(page, 0.60, 0.40);
    await clickMap(page, 0.35, 0.65);
    await page.getByTestId("map-draw-finish").click();
    await expect(page.getByTestId("map-draw-status")).toContainText("crosses itself");
    await expect(page.getByTestId("map-decide-summary")).toBeHidden();
  });

  test("too far out, a click adds no corner and says to zoom in; the map never zooms for you; zoomed in it works", async ({ page }) => {
    await openMap(page, { close: false });
    await page.evaluate(() => window.__mapFinderMap.setView([31, -97], 5, { animate: false }));
    await page.waitForTimeout(400);
    const before = await view(page);
    await page.getByTestId("map-toolbar-draw").click();
    await expect(page.getByTestId("map-draw-tip")).toContainText("Zoom in to draw");
    await clickMap(page, 0.35, 0.40);
    await expect(page.getByTestId("map-draw-status")).toContainText("Zoom in closer to draw a corner.");
    await expect(page.getByTestId("map-draw-status")).not.toContainText("1 point");
    expect(await view(page), "a refused click must not move the map").toEqual(before);
    await page.evaluate(() => window.__mapFinderMap.setView([29.7836, -95.9563], 16, { animate: false }));
    await expect(page.getByTestId("map-draw-status")).not.toContainText("Zoom in closer");
    await expect(page.getByTestId("map-draw-tip")).toContainText("Click the map at each corner");
    await clickMap(page, 0.35, 0.40);
    await expect(page.getByTestId("map-draw-status")).toContainText("1 point");
    await page.keyboard.press("Escape");
  });
});
