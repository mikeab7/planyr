/* Owner 2026-12-22: a bump-out "should match the rest of the building in terms of its outline, and it should look more seamless. I don't know why it's
 * casting a shadow on the building." 2026-12-29: "you've even eliminated the column line", so the column line across each opening is counted too. The building and its bump-outs are ONE drawn outline; adding, resizing the building, undoing and deleting keep it so,
 * and the bump-out is still its own thing to click. Pixels, zooms and both PDF kinds: ui-audit/verify-bump-out-seamless.mjs.
 * Run: BASE_URL=http://localhost:4173 npx playwright test e2e/bump-out-seamless.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  return (map[Object.keys(map)[0]] || {}).els || [];
});
const drawn = (page) => page.evaluate(() => {
  const u = [...document.querySelectorAll('[data-testid="building-union"]')], b = [...document.querySelectorAll("[data-bump-paint]")];
  return { corners: u.map((p) => p.getAttribute("d").split("L").length), bumps: b.length, columnLines: document.querySelectorAll('[data-testid="bump-seam-line"]').length,
    ownInk: b.filter((r) => r.getAttribute("fill") !== "none" || r.getAttribute("stroke") !== "none" || r.closest("[data-el-id]").hasAttribute("filter")).length };
});

for (const deg of [0, 33, 270]) test(`rot ${deg} · a building and its bump-outs are one outline through add, resize, undo and delete`, async ({ page }) => {
  test.setTimeout(90_000);
  await armPlannerHooks(page);
  await startBlank(page);
  await page.getByRole("button", { name: "Building", exact: true }).click();
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 200, box.y + 260); await page.mouse.down();
  await page.mouse.move(box.x + 620, box.y + 400, { steps: 12 }); await page.mouse.up();
  await expect.poll(async () => (await plan(page)).length).toBe(1);
  const b = (await plan(page))[0];
  await page.mouse.dblclick(box.x + 410, box.y + 330);
  await expect(page.getByTestId("building-header")).toBeVisible();
  if (deg) { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); }
  expect(await drawn(page)).toEqual({ corners: [], bumps: 0, columnLines: 0, ownInk: 0 });
  // every corner in turn: one more notch in the ONE outline each time
  const n = await page.getByTestId("picker-corner-add").count();
  expect(n).toBeGreaterThan(1);
  const want = [];
  for (let i = 0; i < n; i++) {
    await page.getByTestId("picker-corner-add").first().click({ force: true });
    await expect.poll(async () => (await drawn(page)).bumps).toBe(i + 1);
    want.push(await drawn(page));
    expect(want[i].corners).toEqual([4 + 2 * (i + 1)]);
    expect(want[i].columnLines, "the column line stays where each bump-out joins the building").toBe(i + 1);
    expect(want[i].ownInk, "a bump-out draws no outline, fill or shadow of its own").toBe(0);
  }
  const len = page.getByLabel(/^Length/).first();
  for (const k of [1.3, 0.8]) {   // grow, then shrink
    await len.fill(String(Math.round(Math.max(b.w, b.h) * k))); await len.press("Enter");
    await page.waitForTimeout(300);
    expect(await drawn(page)).toEqual(want[n - 1]);
  }
  // still its own thing to click, and deleting it closes the outline; undo brings it back
  await page.waitForTimeout(1500);   // the last edit's save is deferred
  const e = (await plan(page)).find((x) => x.dogEar);
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 1.5), [e.cx, e.cy]);
  await page.waitForTimeout(300);
  const now = await canvas(page).boundingBox();   // the panel has opened since
  await page.mouse.click(now.x + now.width / 2, now.y + now.height / 2);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await drawn(page)).bumps).toBe(n - 1);
  expect((await drawn(page)).corners).toEqual(n > 1 ? [4 + 2 * (n - 1)] : []);
  await page.keyboard.press("Control+z");
  await expect.poll(() => drawn(page)).toEqual(want[n - 1]);
});
