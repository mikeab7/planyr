/* Constraint #85 — the building label: capitals name over smaller facts, one letter size for every building on the plan, on
 * screen and on the exported sheet; a too-small building's label sits outside with a line back; clear height is an opt-in.
 * Logged out, no cloud, no GIS. Run: npx playwright test e2e/building-label.spec.js */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const SITE_ID = "e2e-building-label";
const els = [
  { id: "big", type: "building", cx: -500, cy: 0, w: 900, h: 420, rot: 0, dock: "cross", dockSide: "bottom", z: 0 },
  { id: "tilt", type: "building", cx: 500, cy: -100, w: 620, h: 200, rot: 35, dock: "single", dockSide: "bottom", z: 1 },
  { id: "tiny", type: "building", cx: 300, cy: 420, w: 80, h: 50, rot: 0, dock: "none", z: 2 },
];

async function load(page) {
  await armPlannerHooks(page);
  const site = {
    id: SITE_ID, groupId: SITE_ID, site: "Building label", name: "plan", origin: null, county: "harris",
    parcels: [], els, measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now(),
  };
  await page.addInitScript(([id, rec]) => {
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto(`/#/project/${SITE_ID}/site`, { waitUntil: "load" });
  await expect(page.getByTestId("planner-canvas")).toBeVisible();
  await expect(page.locator('[data-label-for="big"]')).toHaveCount(1, { timeout: 20_000 });
  await page.evaluate(() => window.__plannerView.centerOn(0, 100, 0.4));
  await expect.poll(async () => Number(await line(page, "big", "name").getAttribute("font-size"))).toBeGreaterThan(17);
}
const line = (page, id, kind) => page.locator(`[data-label-for="${id}"] [data-label-line="${kind}"]`);
const read = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-label-for]")].map((g) => [g.getAttribute("data-label-for"), {
  leader: g.getAttribute("data-label-leader"),
  lines: [...g.querySelectorAll("text")].map((t) => ({ t: t.textContent, fs: +t.getAttribute("font-size"), w: +getComputedStyle(t).fontWeight, halo: t.getAttribute("data-halo-em") })),
}])));

test("capitals name leads, one letter size on every building, outside label for the tiny one", async ({ page }) => {
  await load(page);
  const got = await read(page);
  expect(got.big.lines.map((l) => l.t)).toEqual(["BUILDING 1", "378,000 SF", "900′ × 420′"]);
  for (const id of ["big", "tilt", "tiny"]) {
    const [name, ...facts] = got[id].lines;
    expect(name.fs, `${id}: one name size`).toBeCloseTo(got.big.lines[0].fs, 3);
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) { expect(f.fs).toBeCloseTo(got.big.lines[1].fs, 3); expect(f.fs).toBeLessThan(name.fs); expect(f.w).toBeLessThan(name.w); }
    for (const l of got[id].lines) expect(Number(l.halo)).toBeGreaterThan(0.1);
  }
  expect([got.big.leader, got.tilt.leader, got.tiny.leader]).toEqual(["0", "0", "1"]);
  // the capitals are drawn only: nothing in the saved plan says BUILDING
  expect(await page.evaluate(() => (globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1"))).not.toContain("BUILDING");
});

test("the exported sheet carries the same label, with one size per plan", async ({ page }) => {
  await load(page);
  const names = await page.evaluate(async () => {
    const doc = new DOMParser().parseFromString(await window.__plannerExportSvg(), "image/svg+xml");
    return [...doc.querySelectorAll('[data-label-line="name"]')].map((t) => {
      const fs = +t.getAttribute("font-size");
      return { t: t.textContent, fs, halo: +t.getAttribute("stroke-width") / fs, em: +t.getAttribute("data-halo-em") };
    });
  });
  expect(names.map((n) => n.t).sort()).toEqual(["BUILDING 1", "BUILDING 2", "BUILDING 3"]);
  for (const n of names) { expect(n.fs).toBeCloseTo(names[0].fs, 2); expect(n.halo).toBeCloseTo(n.em, 2); }
});

test("View ▾ Building clear height adds it, off again removes it", async ({ page }) => {
  await load(page);
  await expect(line(page, "big", "size")).toHaveText("900′ × 420′");
  await page.getByRole("button", { name: /^View/ }).first().click();
  const box = page.getByTestId("view-clear-height");
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(line(page, "big", "size")).toHaveText(/^900′ × 420′ · \d+′ CLEAR$/);
  await box.uncheck();
  await expect(line(page, "big", "size")).toHaveText("900′ × 420′");
});
