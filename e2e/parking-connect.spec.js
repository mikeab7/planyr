/* Constraint #83 (owner, 2026-12-22): a NEW car lot joins its aisles; the panel turns it off, sets the distance, and undo brings it back. A saved lot keeps its layout and is offered the change. */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const SITE = "zz-connect";
const lot = (cfg) => ({ id: "lot", type: "parking", cx: 0, cy: 0, w: 720, h: 300, rot: 0, ...(cfg ? { cfg } : {}) });
async function open(page, el) {
  await armPlannerHooks(page);
  await page.addInitScript(([id, e]) => {
    if (localStorage.getItem("planarfit:currentSite:v1")) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: { id, groupId: id, site: "Connect", name: "A", origin: { lat: 29.8, lon: -95 }, county: "harris", parcels: [], els: [e], measures: [], callouts: [], markups: [], settings: {}, updatedAt: Date.now() } }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE, el]);
  await page.goto("/");
  await page.getByTestId("module-tab-site-planner").filter({ visible: true }).click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible();
  await page.waitForFunction(() => !!window.__plannerView);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__plannerView.centerOn(0, 0, 0.8));
  await page.waitForTimeout(300);
  await page.locator('[data-el-id="lot"]').first().dblclick({ force: true });
  await expect(page.getByTestId("park-row-ends")).toBeVisible();
}
const count = async (page) => +(await page.getByTestId("park-stat-count").first().textContent()).replace(/\D/g, "");

test("a saved lot is unchanged and shows what joining would do; joining, the distance and undo", async ({ page }) => {
  await open(page, lot());
  await expect(page.getByTestId("park-row-ends")).toHaveValue("none");
  const before = await count(page);
  const offer = page.getByTestId("park-connect-offer");
  await expect(offer).toContainText(`${before} stalls now`);
  const promised = +(await offer.locator("b").textContent()).replace(/\D/g, "");
  await page.getByTestId("park-connect-apply").click();
  await expect(page.getByTestId("park-row-ends")).toHaveValue("drive");
  await expect.poll(() => count(page)).toBe(promised);
  await page.getByTestId("park-cross-aisles-off").click();
  await expect.poll(() => count(page)).toBeGreaterThan(promised);
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(promised);
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(before);
  await expect(page.getByTestId("park-row-ends")).toHaveValue("none");
});

/* Owner, 2026-12-22: "I don't understand what happened to our loop road … it was supposed to loop up top". Cross aisles On used to join the middle only. */
test("switching Cross aisles on for a saved lot joins both ends too, and one undo takes it back", async ({ page }) => {
  await open(page, lot());
  const before = await count(page);
  await page.getByTestId("park-cross-aisles-on").click();
  await expect(page.getByTestId("park-row-ends")).toHaveValue("drive");
  await expect.poll(() => count(page)).toBeLessThan(before);
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(before);
  await expect(page.getByTestId("park-row-ends")).toHaveValue("none");
});

/* Owner, 2026-12-29: "why did we lose the loop right at the north … What keeps happening?" Cross aisles on means the ends are joined, however the lot was saved. */
test("a lot saved with cross aisles has its loop; open ends are a deliberate pick that survives a reload and can be taken back", async ({ page }) => {
  await open(page, lot({ connect: { ends: "none", every: 300 } }));
  await expect(page.getByTestId("park-row-ends")).toHaveValue("drive");
  await expect(page.getByTestId("park-connect-offer")).toHaveCount(0);
  const looped = await count(page);
  await page.getByTestId("park-row-ends").selectOption("none");
  await expect.poll(() => count(page)).toBeGreaterThan(looped);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("park-row-ends")).toHaveValue("drive");
  await expect.poll(() => count(page)).toBe(looped);
  await page.getByTestId("park-row-ends").selectOption("none");
  await page.getByTestId("park-cross-aisles-off").click();
  await page.getByTestId("park-cross-aisles-on").click();
  await expect(page.getByTestId("park-row-ends")).toHaveValue("none");
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => !!window.__plannerView);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__plannerView.centerOn(0, 0, 0.8));
  await page.waitForTimeout(300);
  await page.locator('[data-el-id="lot"]').first().dblclick({ force: true });
  await expect(page.getByTestId("park-row-ends")).toHaveValue("none");
  const before = await count(page), offer = page.getByTestId("park-connect-offer");
  await expect(offer).toContainText(`${before} stalls now`);
  await expect(page.getByTestId("park-connect-apply")).toHaveText("Add end drive aisles");
  const promised = +(await offer.locator("b").textContent()).replace(/\D/g, "");
  await page.getByTestId("park-connect-apply").click();
  await expect(page.getByTestId("park-row-ends")).toHaveValue("drive");
  await expect.poll(() => count(page)).toBe(promised);
  await expect(offer).toHaveCount(0);
});
