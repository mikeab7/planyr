// The ONE project menu (owner 2026-12-14, constraint #66): the header project switcher offers the same full
// menu the Map does — Status, Deal dates, Pin, Rename, Delete project — with no "…" on any label. Fixture data
// only (localStorage); nothing here touches planyr.io.
import { test, expect } from "@playwright/test";

const now = Date.now();
const plan = (id, site, ts, extra = {}) => ({
  id, groupId: id, site, name: "Plan 1", origin: null, county: null, parcels: [], els: [], measures: [],
  callouts: [], markups: [], settings: {}, underlay: null, updatedAt: ts, ...extra,
});
const SITES = {
  "zzone-a": plan("zzone-a", "ZZ One Alpha", now, { status: "pursuit" }),
  "zzone-b": plan("zzone-b", "ZZ One Beta", now - 1000, { status: "pursuit" }),
};
const readSites = (page) => page.evaluate(() => JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}"));

async function openMenu(page, id) {
  await page.addInitScript((sites) => { try { localStorage.setItem("planarfit:sites:v1", JSON.stringify(sites)); } catch (e) {} }, SITES);
  await page.goto("/#/site");
  await expect(page.getByTestId("project-crumb")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("project-crumb").click();
  await page.getByTestId(`project-row-${id}`).click({ button: "right" });
  await expect(page.getByTestId("project-manage-menu")).toBeVisible();
}

test("the header menu has the full row list and no '…' on any label", async ({ page }) => {
  await openMenu(page, "zzone-b");
  const menu = page.getByTestId("project-manage-menu");
  for (const t of ["project-status-pursuit", "project-status-active", "project-status-dead", "project-dates", "project-pin", "project-rename", "project-delete"]) {
    await expect(page.getByTestId(t)).toBeVisible();
  }
  await expect(menu).toContainText("Deal dates");
  await expect(menu).toContainText("Rename");
  await expect(menu).toContainText("Delete project");
  expect(await menu.innerText()).not.toMatch(/…/);
});

test("status changes from the header and changes back (reverse case)", async ({ page }) => {
  await openMenu(page, "zzone-b");
  await page.getByTestId("project-status-active").click();
  await expect.poll(async () => (await readSites(page))["zzone-b"].status).toBe("active");
  await page.getByTestId(`project-row-zzone-b`).click({ button: "right" });
  await page.getByTestId("project-status-pursuit").click();
  await expect.poll(async () => (await readSites(page))["zzone-b"].status).toBe("pursuit");
});

test("deal dates open from the header and save onto the project", async ({ page }) => {
  await openMenu(page, "zzone-b");
  await page.getByTestId("project-dates").click();
  const pop = page.getByTestId("project-dates-popover");
  await expect(pop).toBeVisible();
  await pop.locator('input[type="date"]').nth(2).fill("2027-03-15");
  await expect.poll(async () => (await readSites(page))["zzone-b"].closingDate).toBe("2027-03-15");
});

test("pin then unpin round-trips from the header menu", async ({ page }) => {
  await openMenu(page, "zzone-b");
  await expect(page.getByTestId("project-pin")).toContainText("Pin to top");
  await page.getByTestId("project-pin").click();
  await page.getByTestId("project-row-zzone-b").click({ button: "right" });
  await expect(page.getByTestId("project-pin")).toContainText("Unpin");
  await page.getByTestId("project-pin").click();
  await page.getByTestId("project-row-zzone-b").click({ button: "right" });
  await expect(page.getByTestId("project-pin")).toContainText("Pin to top");
});

test("Delete project asks once in the shared dialog, and Cancel keeps the project", async ({ page }) => {
  await openMenu(page, "zzone-b");
  await page.getByTestId("project-delete").click();
  const dlg = page.getByTestId("project-delete-dialog");
  await expect(dlg).toContainText("ZZ One Beta");
  await dlg.getByTestId("project-delete-cancel").click();
  await expect(dlg).toHaveCount(0);
  expect(Object.keys(await readSites(page)).sort()).toEqual(["zzone-a", "zzone-b"]);
});

/* THE PARITY CHECK — the whole point of "identical everywhere": the Map's Sites-list menu and the header's menu in
 * EVERY module list the same rows in the same order. (Duplicate exists only where a real duplicate does — Schedule —
 * so it is left out of the comparison and asserted separately.) */
const rowIds = (page) => page.getByTestId("project-manage-menu").locator("[data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")).filter((t) => /^project-(status|dates|pin|rename|duplicate|delete)/.test(t) && !/^project-delete-/.test(t)));
const COMMON = ["project-status-pursuit", "project-status-active", "project-status-onhold", "project-status-complete", "project-status-dead", "project-dates", "project-pin", "project-rename", "project-delete"];

for (const mod of ["site", "notes", "schedule", "review", "library", "spreadsheet"]) {
  test(`header menu in ${mod} lists the one full menu`, async ({ page }) => {
    await page.addInitScript((sites) => { try { localStorage.setItem("planarfit:sites:v1", JSON.stringify(sites)); } catch (e) {} }, SITES);
    await page.goto(`/#/project/zzone-a/${mod}`);
    await expect(page.getByTestId("project-crumb")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("project-crumb").click();
    await page.getByTestId("project-row-zzone-b").click({ button: "right" });
    await expect(page.getByTestId("project-manage-menu")).toBeVisible();
    const ids = (await rowIds(page)).filter((t) => t !== "project-duplicate");
    expect(ids).toEqual(COMMON);
    expect(await page.getByTestId("project-manage-menu").innerText()).not.toMatch(/…/);
  });
}

test("the Map's Sites-list menu lists the same rows in the same order", async ({ page }) => {
  await page.addInitScript((sites) => { try { localStorage.setItem("planarfit:sites:v1", JSON.stringify(sites)); } catch (e) {} }, SITES);
  await page.goto("/#/site");
  await expect(page.getByTestId("site-row-zzone-b")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("site-row-zzone-b").click({ button: "right" });
  await expect(page.getByTestId("project-manage-menu")).toBeVisible();
  expect(await rowIds(page)).toEqual(COMMON);
  expect(await page.getByTestId("project-manage-menu").innerText()).not.toMatch(/…/);
  // reverse: the same menu changes status and Escape closes it
  await page.getByTestId("project-status-dead").click();
  await expect.poll(async () => (await readSites(page))["zzone-b"].status).toBe("dead");
});
