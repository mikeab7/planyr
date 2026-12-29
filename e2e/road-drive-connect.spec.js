/* B955/NEW-1 — road → parking-drive / truck-court connect. Drives the REAL canvas LOGGED OUT with
 * Snap OFF: a road drawn to a PARKING field's edge welds on and renders a type-scaled clean
 * intersection (car-scale curb returns), and editing the curb-return radius re-solves it. The
 * intersection + edge-detection geometry is unit-tested in test/roadGeometry.test.js (rectEdges /
 * nearestRectEdge / teeGeometry car-vs-truck); this is the connect + render + wiring guard. The
 * truck-court variant shares this exact path with a truck-scale radius (see V415, live-verify). */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, roadNetwork, netSurfaces } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");

async function startBlank(page) {
  await armPlannerHooks(page);
  // PR #1900 (B1989504) docked the "Start your site" card to the canvas's top-left on a blank plan; it is
  // intended product behaviour and sits over the (20,20) focus click below, so dismiss it the way a user
  // would have once (its own ✕ persists this key), as e2e/drive-follows-parking.spec.js does.
  await page.addInitScript(() => localStorage.setItem("planarfit:startHintDismissed", "1"));
  await page.goto("/");
  await page.getByTestId("map-toolbar-draw").click(); await page.getByTestId("map-draw-start-blank").click();
  await expect(canvas(page)).toBeVisible();
}
async function pickRoadPreset(page) {
  await page.getByRole("button", { name: "Road", exact: true }).click();
  await page.getByRole("button", { name: "Road presets" }).click();
  await page.getByRole("button", { name: /^\d+′$/ }).first().click();
}
function driveRoad(page) {
  return page.evaluate(() => {
    const map = JSON.parse((globalThis.__planyrSitesRaw||((k)=>localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
    const site = map[Object.keys(map)[0]] || {};
    return (site.els || []).find((e) => e.type === "road" && e.driveTee) || null;
  });
}

async function drawParkingThenRoad(page, box, kind = "Parking") {
  // Parking field (free-drag rectangle). B900416 — Car Parking merged into the "Parking" row;
  // a fresh session's caret default is "car", so the row body still arms it directly.
  await page.getByRole("button", { name: kind, exact: true }).click();
  await page.mouse.move(box.x + 300, box.y + 450);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + 520, { steps: 5 });
  await page.mouse.move(box.x + 820, box.y + 640, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  // Road ending ON the parking field's top edge → drive connect.
  await pickRoadPreset(page);
  await page.mouse.click(box.x + 560, box.y + 200);
  await page.mouse.click(box.x + 560, box.y + 450);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
}

test.describe("B955 — road → parking-drive connect", () => {
  test("a road drawn to a parking field welds on + runs its curbs into the lot's islands (Snap OFF)", async ({ page }) => {
    await startBlank(page);
    await canvas(page).click({ position: { x: 20, y: 20 } }); // Snap stays OFF (default)
    const box = await canvas(page).boundingBox();
    await drawParkingThenRoad(page, box);

    const road = await driveRoad(page);
    expect(road).toBeTruthy();
    expect(road.driveTee.kind).toBe("parking");
    expect(road.driveTee.returnR).toBe(15); // car-scale seed (B989 — lowered 20→15, tidy default)
    // NEW-1/NEW-2 — the drive + its two curb-return wedges dissolve into one pavement region.
    await expect.poll(async () => (await roadNetwork(page))?.drives.length ?? 0).toBe(1);
    const net = await roadNetwork(page);
    expect(net.drives[0].kind).toBe("parking");
    expect(net.drives[0].R).toBe(0);   // constraint #90: beside a row of stalls the curbs run on into its islands
    await expect(netSurfaces(page)).toHaveCount(1);
  });

  test("editing the drive curb-return radius re-solves the returns", async ({ page }) => {
    await startBlank(page);
    await canvas(page).click({ position: { x: 20, y: 20 } });
    const box = await canvas(page).boundingBox();
    await drawParkingThenRoad(page, box, "Paving");
    await expect.poll(async () => (await roadNetwork(page))?.drives.length ?? 0).toBe(1);
    const before = (await roadNetwork(page)).drives[0].R;

    // Open the road's Properties (double-click its stub away from the mid-span dim label), bump the
    // Drive curb return, and confirm the return polyline changes.
    await page.mouse.dblclick(box.x + 560, box.y + 300);
    await expect(page.getByTestId("property-panel")).toBeVisible();
    // PR #2344 (B2291792) rebuilt the road Properties panel: the junction params now live in an "Intersection" section that
    // starts COLLAPSED (it remembers the person's choice). Open it the way a person would, then edit the same field.
    const isec = page.getByTestId("property-panel").getByRole("button", { name: "Intersection", exact: true });
    if ((await isec.getAttribute("aria-expanded")) !== "true") await isec.click();
    const curbReturn = page.getByTestId("property-panel").locator('xpath=.//*[contains(text(),"Curb return")]/following::input[1]');
    await curbReturn.fill("45");
    await curbReturn.press("Enter");
    await page.waitForTimeout(200);

    const after = (await roadNetwork(page)).drives[0].R;
    expect(after).toBeGreaterThan(before);
  });
});
