// SCRATCH DIAGNOSTIC (triage branch only, never in a PR)
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks } from "./helpers.js";
const canvas = (p) => p.getByTestId("planner-canvas");
const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/tsakiris-concept-a-live.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-branch-label";
const LOOP = "e38duuwgj";
async function loadPlan(page, tweak, SITE_ID) {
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
  const cur = localStorage.getItem("planarfit:currentSite:v1"); const loop = ((stored[cur] || {}).els || []).find((e) => e.id === "e38duuwgj");
  return `${tag} t=${Math.round(performance.now())} reveal=${svg.getAttribute("data-planner-reveal")} rect=${Math.round(r.width)}x${Math.round(r.height)} view=${v ? [v.ppf, Math.round(v.offX), Math.round(v.offY), v.w, v.h].join(",") : "none"} place=${loop && loop.labelPlace} n=${t.length} ${JSON.stringify(t)}`;
}, tag);
test("diag z of a building drawn last", async ({ page }) => {
  await armPlannerHooks(page);
  await page.addInitScript(() => localStorage.setItem("planarfit:startHintDismissed", "1"));
  await page.goto("/");
  await page.getByTestId("map-toolbar-draw").click();
  await expect(canvas(page)).toBeVisible();
  await canvas(page).click({ position: { x: 20, y: 20 } });
  const box = await canvas(page).boundingBox();
  const dump = (tag) => page.evaluate((tag) => {
    const m = JSON.parse((globalThis.__planyrSitesRaw||((k)=>localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
    const els = (m[localStorage.getItem("planarfit:currentSite:v1")] || Object.values(m)[0] || {}).els || [];
    const svg = document.querySelector('[data-testid="planner-canvas"]');
    const order = [...svg.querySelectorAll("[data-road-cluster], g[data-feature^='el:']")].filter((n) => n.matches("[data-road-cluster]") || n.getAttribute("data-el-id")).map((n) => n.getAttribute("data-road-cluster") ? "C(" + n.getAttribute("data-road-cluster") + ")" : n.getAttribute("data-el-id"));
    const all = [...svg.querySelectorAll("[data-road-cluster], g[data-el-id]")].map((n) => (n.getAttribute("data-road-cluster") ? "C" : n.getAttribute("data-el-id")) + "<" + (n.parentElement && (n.parentElement.getAttribute("data-el-id") || n.parentElement.getAttribute("data-testid") || n.parentElement.tagName)) + ">");
    const panel = [...document.querySelectorAll('[data-testid]')].map((n) => n.getAttribute("data-testid")).filter((t) => /prop|inspector|sel|handle/i.test(t)).slice(0, 12).join("|");
    return `${tag} panel=${panel} all=${JSON.stringify(all.slice(0, 40))} els=${JSON.stringify(els.map((e) => [e.type, e.id, e.z]))} dom=${JSON.stringify(order)} keys=${Object.keys(m).length}`;
  }, tag);
  const pickRoad = async () => { await page.getByRole("button", { name: "Road", exact: true }).click(); await page.getByRole("button", { name: "Road presets" }).click(); await page.getByRole("button", { name: /^\d+′$/ }).first().click(); };
  await pickRoad();
  await page.mouse.click(box.x + 260, box.y + 340); await page.mouse.click(box.x + 720, box.y + 340); await page.keyboard.press("Enter");
  await page.waitForTimeout(900); console.log("DIAGZ", await dump("road1"));
  await pickRoad();
  await page.mouse.click(box.x + 490, box.y + 160); await page.mouse.click(box.x + 490, box.y + 340); await page.keyboard.press("Enter"); await page.keyboard.press("Escape");
  await page.waitForTimeout(900); console.log("DIAGZ", await dump("road2"));
  await page.getByRole("button", { name: "Building", exact: true }).click();
  await page.mouse.move(box.x + 430, box.y + 300); await page.mouse.down();
  await page.mouse.move(box.x + 560, box.y + 300, { steps: 4 }); await page.mouse.move(box.x + 560, box.y + 420, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(100); console.log("DIAGZ", await dump("bldg+100"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(900); console.log("DIAGZ", await dump("bldg+1000"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600); console.log("DIAGZ", await dump("esc2"));
  await page.reload(); await expect(canvas(page)).toBeVisible(); await page.waitForTimeout(1500);
  console.log("DIAGZ", await dump("reload"));
});
