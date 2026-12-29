/* Owner 2026-12-29 (PII - Walmart, south trailer row): "it says largest allowed is [the wall] … We don't need to have a largest allowed. And the feet is
 * not centered on the 1907 like the rest of them are." Typed in the real panel, logged out: any length sticks (undo, reload), the row is labelled just
 * "Length", a slip (0, negative, blank) keeps the size it had, and the unit stays level with the number while a note shows.
 * Run: BASE_URL=http://localhost:4173 npx playwright test e2e/typed-wall-length.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, addWallLayer } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const find = async (page, pick) => (await plan(page)).find(pick);
const long = (e) => (e ? Math.round(Math.max(e.w, e.h)) : null);
const open = async (page, id) => {
  const box = await canvas(page).boundingBox();
  const e = (await plan(page)).find((x) => x.id === id);
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 1.5), [e.cx, e.cy]);
  await page.waitForTimeout(700);
  // off the middle, along the piece: the selected building's own "+" sits at the middle of each wall
  const alongX = (e.w >= e.h) === (Math.abs(Math.sin((e.rot * Math.PI) / 180)) < 0.5);
  await page.mouse.dblclick(box.x + box.width / 2 + (alongX ? 90 : 0), box.y + box.height / 2 + (alongX ? 0 : 90));
};
async function boot(page) {
  await startBlank(page);
  await page.getByRole("button", { name: "Building", exact: true }).click();
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 200, box.y + 260); await page.mouse.down();
  await page.mouse.move(box.x + 620, box.y + 400, { steps: 12 }); await page.mouse.up();
  const isB = (e) => e.type === "building" && !e.dogEar;
  await expect.poll(async () => !!(await find(page, isB))).toBe(true);
  const b = await find(page, isB);
  await open(page, b.id);
  await expect(page.getByTestId("building-header")).toBeVisible();
  return b;
}
const type = async (page, tid, v) => { await page.getByTestId(tid).fill(String(v)); await page.getByTestId(tid).press("Enter"); };
/** Vertical distance between the middle of the number and the middle of `sel` in the same row. */
const drift = (page, tid, sel) => page.getByTestId(tid).evaluate((i, s) => {
  const row = i.closest("[data-panel-row]"), mid = (n) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; };
  return Math.abs(mid(i) - mid(s === "unit" ? row.lastElementChild : row.firstElementChild));
}, sel);

test.beforeEach(async ({ page }) => { await armPlannerHooks(page); });

test("dock wall: the trailer row takes any typed length; count and area follow; undo, slips and a reload behave; the unit stays on the number", async ({ page }) => {
  test.setTimeout(90_000);
  const b = await boot(page);
  const row = page.locator('[data-testid="wall-row"][data-role="dock"]').first();
  await addWallLayer(row, "court"); await addWallLayer(row, "trailer");
  const isT = (e) => e.type === "trailer" && !!e.forCourt, wall = Math.round(Math.max(b.w, b.h));
  await expect.poll(async () => !!(await find(page, isT))).toBe(true);
  await open(page, (await find(page, isT)).id);
  const panel = page.getByTestId("trailer-panel"), lengthRow = panel.locator('[data-panel-row="length"]');
  await expect(panel).toBeVisible();
  await expect(lengthRow.locator("> span").first()).toHaveText("Length");
  const count = async () => Number((await page.getByTestId("trailer-stat-count").innerText()).replace(/\D/g, ""));
  const n0 = await count();
  for (const len of [wall + 90, 317, wall + 1500, wall + 4]) {
    await page.getByTestId("trailer-length").fill(String(len));
    await expect(panel.getByText(/allowed/)).toHaveCount(0);
    await page.getByTestId("trailer-length").press("Enter");
    await expect.poll(async () => long(await find(page, isT)), { message: `typed ${len}` }).toBe(len);
    await expect(page.getByTestId("trailer-length")).toHaveValue(String(len));
    await expect.poll(count).toBeGreaterThan(Math.floor(len / 12) - 2);
    expect(await count()).toBeLessThanOrEqual(Math.floor(len / 12));
  }
  await page.getByTestId("planner-canvas").focus().catch(() => {});
  await page.keyboard.press("Control+z");
  await expect.poll(async () => long(await find(page, isT)), { message: "one undo takes back one typed length" }).toBe(wall + 1500);
  // a slip keeps the row it had, and says so
  for (const bad of ["0", "-40"]) {
    await page.getByTestId("trailer-length").fill(bad);
    await expect(lengthRow.getByTestId("numinput-note")).toContainText("Smallest allowed");
    expect(await drift(page, "trailer-length", "unit"), "ft level with the number under a warning").toBeLessThan(2);
    expect(await drift(page, "trailer-length", "label")).toBeLessThan(2);
    await page.getByTestId("trailer-length").press("Enter");
    await expect(page.getByTestId("trailer-length")).toHaveValue(String(wall + 1500));
    await expect(lengthRow.getByTestId("numinput-note")).toContainText("Kept");
    expect(await drift(page, "trailer-length", "unit")).toBeLessThan(2);
    expect(long(await find(page, isT))).toBe(wall + 1500);
  }
  await type(page, "trailer-length", "");
  expect(long(await find(page, isT))).toBe(wall + 1500);
  expect(n0).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect.poll(async () => long(await find(page, isT)), { timeout: 20_000 }).toBe(wall + 1500);
});

test("the truck court takes any typed length and its trailer row follows", async ({ page }) => {
  const b = await boot(page);
  const row = page.locator('[data-testid="wall-row"][data-role="dock"]').first();
  await addWallLayer(row, "court"); await addWallLayer(row, "trailer");
  const isC = (e) => !!e.truckCourt, isT = (e) => e.type === "trailer" && !!e.forCourt, wall = Math.round(Math.max(b.w, b.h));
  await expect.poll(async () => !!(await find(page, isT))).toBe(true);
  await open(page, (await find(page, isC)).id);
  await expect(page.getByTestId("dock-layer-panel")).toBeVisible();
  for (const len of [wall + 90, 400, wall]) {
    await type(page, "dock-length", len);
    await expect.poll(async () => [long(await find(page, isC)), long(await find(page, isT))]).toEqual([len, len]);
    await expect(page.getByTestId("dock-layer-panel").getByText(/allowed|Full wall/)).toHaveCount(0);
  }
});

for (const [key, pick, label] of [
  ["trailer", (e) => !!e.wallTrailer, "Length"], ["buffer", (e) => e.type === "landscape", "Length"],
  ["sidewalk", (e) => e.type === "sidewalk", "Length"], ["road", (e) => e.type === "road" && !!e.attachedTo, "Road length"],
]) test(`end wall ${key}: a typed length sticks, longer and shorter than the wall, through the next edit on that wall`, async ({ page }) => {
  await boot(page);
  const row = page.locator('[data-testid="wall-row"][data-role="ends"]').first();
  await addWallLayer(row, key);
  await expect.poll(async () => !!(await find(page, pick))).toBe(true);
  const id = (await find(page, pick)).id, wall = long(await find(page, pick));
  await open(page, id);
  await expect(page.getByTestId("building-header"), "the layer's own panel is up, not the building's").toHaveCount(0);
  const box = page.getByTestId("property-panel").getByLabel(label, { exact: true });
  for (const len of [wall + 90, 150]) {
    await box.fill(String(len)); await box.press("Enter");
    await expect.poll(async () => long(await find(page, pick)), { message: `typed ${len}` }).toBe(len);
  }
  await box.fill(String(wall + 90)); await box.press("Enter");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect.poll(async () => long(await find(page, pick)), { timeout: 20_000 }).toBe(wall + 90);
});
