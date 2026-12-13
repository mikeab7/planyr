// SCRATCH DIAGNOSTIC (triage branch only, never in a PR)
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks } from "./helpers.js";
const canvas = (p) => p.getByTestId("planner-canvas");
const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/tsakiris-concept-a-live.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-branch-label";
const LOOP = "e38duuwgj";
async function loadPlan(page, tweak) {
  await armPlannerHooks(page);
  const site = { id: SITE_ID, groupId: SITE_ID, site: "Tsakiris", name: "Concept A", origin: null, county: "waller",
    parcels: [], els: FIXTURE.els.map(tweak), measures: [], callouts: [], markups: [], settings: {}, underlay: null, parcelDrawings: [], updatedAt: Date.now() };
  await page.addInitScript(([id, rec]) => { localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec })); localStorage.setItem("planarfit:currentSite:v1", id); }, [SITE_ID, site]);
  await page.goto("/");
  await expect(canvas(page)).toBeVisible();
  await page.waitForFunction(() => !!window.__plannerView, null, { timeout: 20_000 });
}
const snap = (page, tag) => page.evaluate((tag) => {
  const svg = document.querySelector('[data-testid="planner-canvas"]');
  const r = svg.getBoundingClientRect();
  const v = window.__plannerView && window.__plannerView.get();
  const t = [...svg.querySelectorAll("text")].filter((x) => x.textContent === "BAUER HOCKLEY").map((x) => [Math.round(+x.getAttribute("x")), Math.round(+x.getAttribute("y"))]);
  const stored = JSON.parse((globalThis.__planyrSitesRaw||((k)=>localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  const loop = (Object.values(stored)[0]?.els || []).find((e) => e.id === "e38duuwgj");
  return `${tag} t=${Math.round(performance.now())} reveal=${svg.getAttribute("data-planner-reveal")} rect=${Math.round(r.width)}x${Math.round(r.height)} view=${v ? [v.ppf, Math.round(v.offX), Math.round(v.offY), v.w, v.h].join(",") : "none"} place=${loop && loop.labelPlace} n=${t.length} ${JSON.stringify(t)}`;
}, tag);
test("diag label placement", async ({ page }) => {
  test.setTimeout(150_000);
  for (const place of ["center", "off", "inside"]) {
    await loadPlan(page, (e) => (e.id === LOOP ? { ...e, inlineLabel: "BAUER HOCKLEY", labelSpacing: 600, labelPlace: place, labelInside: place === "inside" } : e));
    console.log("DIAG", await snap(page, `${place}:loaded`));
    await page.evaluate(() => window.__plannerView.centerOn(1645, 50, 0.6));
    console.log("DIAG", await snap(page, `${place}:+0`));
    await page.waitForTimeout(400);
    console.log("DIAG", await snap(page, `${place}:+400`));
    await page.waitForTimeout(2000);
    console.log("DIAG", await snap(page, `${place}:+2400`));
  }
});
