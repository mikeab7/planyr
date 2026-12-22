/* Parking islands (owner, 2026-12-16; constraint #72) — the car-parking Properties panel's manual Islands dropdown (layout B). Off by default; picking a kind
 * draws planted islands in place of stalls, drops the Stalls count by exactly the island slots, undoes in one step, survives a reload, follows a resize and a
 * rotation, and None gives the full field back. Plain canvas/panel UI, logged out. Verify: sandbox + live. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");
const SITE_KEY = "planarfit:sites:v1";
const readEls = (page) => page.evaluate((key) => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))(key) || "{}");
  const site = map[Object.keys(map)[0]] || {};
  return site.els || [];
}, SITE_KEY);

async function startBlank(page) {
  await armPlannerHooks(page);
  await page.goto("/");
  await page.getByTestId("map-toolbar-draw").click(); await page.getByTestId("map-draw-start-blank").click();
  await expect(canvas(page)).toBeVisible();
}
async function drawField(page) {
  const box = await canvas(page).boundingBox();
  await page.getByRole("button", { name: "Parking", exact: true }).click();
  await page.mouse.move(box.x + 200, box.y + 220);
  await page.mouse.down();
  await page.mouse.move(box.x + 450, box.y + 320, { steps: 5 });
  await page.mouse.move(box.x + 700, box.y + 420, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
}
async function openProps(page, id, center = false) {
  const b = await page.locator(`[data-el-id="${id}"]`).first().boundingBox();
  const x = center ? b.x + b.width / 2 : b.x + Math.min(8, b.width / 2), y = center ? b.y + b.height / 2 : b.y + Math.min(4, b.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down(); await page.mouse.up();
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(200);
}
const stallsShown = async (page) => Number((await page.evaluate(() => {
  const k = [...document.querySelectorAll("div")].find((d) => d.textContent === "Stalls" && d.nextElementSibling);
  return k ? k.nextElementSibling.textContent : "";
})).replace(/,/g, ""));
async function setRow(page, label, value) {
  const i = await page.evaluate((l) => [...document.querySelectorAll('div[data-field-group="1"]')].findIndex((d) => d.querySelector("span")?.textContent === l), label);
  expect(i).toBeGreaterThan(-1);
  const input = page.locator('div[data-field-group="1"]').nth(i).locator("input").first();
  await input.fill(String(value)); await input.press("Enter"); await page.waitForTimeout(150);
}

test("islands: off by default, a kind adds them, the count agrees, undo, resize, rotate, reload, None removes them", async ({ page }) => {
  await startBlank(page);
  await drawField(page);
  const id = (await readEls(page)).find((e) => e.type === "parking").id;
  await openProps(page, id);
  // Constraint #83 (2026-12-22): a NEW lot now joins its aisles (end drives, cross aisles, planted corners) and draws its islands inside the
  // joined layout's planted rings. This spec covers the islands themselves, so it puts the lot back on plain rows first.
  await page.getByTestId("park-row-ends").selectOption("none");
  await page.getByTestId("park-cross-aisles-off").click();
  await page.waitForTimeout(150);

  const kind = page.getByTestId("park-islands-kind");
  await expect(kind).toHaveValue("none");
  await expect(page.getByTestId("park-island")).toHaveCount(0);
  const full = await stallsShown(page);
  expect(full).toBeGreaterThan(20);

  await kind.selectOption("spacing");
  await expect(page.getByTestId("park-island")).toHaveCount(1);
  let el = (await readEls(page)).find((e) => e.id === id);
  expect(el.cfg.islands).toMatchObject({ kind: "spacing", value: 12, ends: true });
  const withIsl = await stallsShown(page);
  expect(withIsl).toBeLessThan(full);
  const rects = await page.locator('[data-testid="park-island"] rect').count();
  expect(rects).toBeGreaterThan(0);
  await expect(page.getByTestId("park-islands-readout")).toContainText("of lot");
  // the look (constraint #72): every island edge is the grey curb, and at least one tree per island
  const curbs = await page.locator('[data-testid="park-island"] rect').evaluateAll((rs) => rs.map((r) => r.getAttribute("stroke")));
  expect(new Set(curbs)).toEqual(new Set(["#8e949a"]));
  expect(await page.locator('[data-testid="park-island-tree"]').count()).toBeGreaterThanOrEqual(rects);

  // a smaller run ⇒ more islands
  await page.getByTestId("park-islands-value").fill("5"); await page.getByTestId("park-islands-value").press("Enter");
  await page.waitForTimeout(150);
  expect(await page.locator('[data-testid="park-island"] rect').count()).toBeGreaterThan(rects);
  // and back up
  await page.getByTestId("park-islands-value").fill("12"); await page.getByTestId("park-islands-value").press("Enter");
  await page.waitForTimeout(150);
  expect(await page.locator('[data-testid="park-island"] rect').count()).toBe(rects);

  // ends off ⇒ fewer islands
  await page.getByTestId("park-islands-ends").uncheck();
  expect(await page.locator('[data-testid="park-island"] rect').count()).toBeLessThan(rects);
  // one undo brings the ends back
  await canvas(page).click({ position: { x: 5, y: 5 }, trial: true }).catch(() => {});
  await page.keyboard.press("Control+z"); await page.waitForTimeout(200);
  el = (await readEls(page)).find((e) => e.id === id);
  expect(el.cfg.islands.ends).toBe(true);

  // wider field ⇒ more islands; narrower ⇒ fewer
  await openProps(page, id);
  const w0 = el.w;
  await setRow(page, "Length", Math.round(w0 * 1.5));
  const wide = await page.locator('[data-testid="park-island"] rect').count();
  expect(wide).toBeGreaterThan(rects);
  await setRow(page, "Length", Math.round(w0 * 0.6));
  expect(await page.locator('[data-testid="park-island"] rect').count()).toBeLessThan(rects);
  await setRow(page, "Length", Math.round(w0));

  // rotation keeps the same count
  const before = await stallsShown(page);
  await setRow(page, "Rotation", 37);
  expect(await stallsShown(page)).toBe(before);

  // reload keeps it
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  el = (await readEls(page)).find((e) => e.id === id);
  expect(el.cfg.islands.kind).toBe("spacing");
  await expect(page.getByTestId("park-island")).toHaveCount(1);

  // None gives the full field back (the field is rotated now, so press its middle)
  await openProps(page, id, true);
  await page.getByTestId("park-islands-kind").selectOption("none");
  await expect(page.getByTestId("park-island")).toHaveCount(0);
  el = (await readEls(page)).find((e) => e.id === id);
  expect(el.cfg && el.cfg.islands).toBeFalsy();
});
