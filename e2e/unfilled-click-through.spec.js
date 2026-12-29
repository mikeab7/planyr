/* 2026-12-22 (owner, Grand Port): an encumbrance at 0% fill with no hatch blanketed the whole site, so a press,
 * drag or double-click in its empty inside hit IT instead of what is beneath. Constraint #61 already said so for
 * markups/measures; encumbrances and easements had been left out. One rule (`grabsWholeBody`): no fill and no
 * hatch → its line only; any fill or hatch → its body.
 *
 * Vacuity guard: the FILLED twin of every shape below MUST grab its inside, and the unfilled one MUST still grab
 * its line, or the spec reports PASS on a dead implementation.
 * Run: npx playwright test e2e/unfilled-click-through.spec.js
 */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");
const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/goose-creek-plan1copy.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-unfilled-click-through";
const BLDG = "e1454729ykduhm";

function ringAround(b, pad) {
  const x0 = b.cx - b.w / 2 - pad, x1 = b.cx + b.w / 2 + pad, y0 = b.cy - b.h / 2 - pad, y1 = b.cy + b.h / 2 + pad;
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}
/* One shape per plan (they would hide each other), in four fill states. */
const LOOKS = {
  flat: { fillOpacity: 0, hatch: "none", grabs: false },
  faint: { fillOpacity: 0.02, hatch: "none", grabs: true },
  hatched: { fillOpacity: 0, hatch: "diagonal", grabs: true },
  filled: { fillOpacity: 0.3, hatch: "none", grabs: true },
};
function seed(kind, look) {
  const b = FIXTURE.els.find((e) => e.id === BLDG);
  const base = { id: "mkT", stroke: "#7c3aed", weight: 3, z: 1000, fill: "#7c3aed", ...LOOKS[look], grabs: undefined };
  return kind === "encumbrance"
    ? { ...base, kind, label: "T", pts: ringAround(b, 1200) }
    : { ...base, kind, easeType: "utility", mode: "boundary", pts: ringAround(b, 1200) };
}

async function loadPlan(page, kind, look) {
  await armPlannerHooks(page);
  const site = {
    id: SITE_ID, groupId: SITE_ID, site: "Goose Creek", name: "ZZ unfilled click-through",
    origin: null, county: "harris",
    parcels: FIXTURE.parcels, els: FIXTURE.els, measures: [], callouts: [], markups: kind === "none" ? [] : [seed(kind, look)],
    settings: FIXTURE.settings || {}, underlay: null, parcelDrawings: [], updatedAt: Date.now(),
  };
  await page.addInitScript(([id, rec]) => {
    if (localStorage.getItem("planarfit:currentSite:v1") === id) return;
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto("/");
  await expect(canvas(page)).toBeVisible();
  await expect.poll(async () => page.locator("[data-el-id]").count(), { timeout: 20_000 }).toBeGreaterThan(10); // el-tier: readiness gate waits for the building band to be drawn
  await expect(page.locator('[data-feature="markup:mkT"]')).toHaveCount(kind === "none" ? 0 : 1);
  await page.waitForTimeout(3000);
}

/* What the browser says is topmost at a point: the same hit-test a press uses. */
const topAt = (page, x, y) => page.evaluate(({ x, y }) => {
  for (const n of document.elementsFromPoint(x, y)) {
    if (n.closest("[data-handle-layer], [data-chrome]")) continue;
    const f = n.closest("[data-feature]");
    if (f) return f.getAttribute("data-feature");
  }
  return null;
}, { x, y });

for (const kind of ["encumbrance", "easement"]) {
  for (const look of Object.keys(LOOKS)) {
    test(`${kind} ${look}: ${LOOKS[look].grabs ? "grabs its inside" : "passes its inside through"}; its line always grabs`, async ({ page }) => {
      await loadPlan(page, kind, look);
      const r = await page.evaluate(() => {
        const q = document.querySelector('[data-feature="markup:mkT"] polygon').getBoundingClientRect();
        return { l: q.left, t: q.top, w: q.width, h: q.height };
      });
      const inside = { x: Math.round(r.l + r.w * 0.5), y: Math.round(r.t + r.h * 0.04 + 14) }; // empty ground near the top edge
      const onLine = { x: Math.round(r.l + r.w * 0.5), y: Math.round(r.t) };
      expect(await topAt(page, onLine.x, onLine.y)).toBe("markup:mkT");
      const top = await topAt(page, inside.x, inside.y);
      if (LOOKS[look].grabs) expect(top).toBe("markup:mkT");
      else expect(top).not.toBe("markup:mkT");
    });
  }
}

/* The press point is chosen on a plan WITH the shape; the SAME press on a plan WITHOUT it is the baseline for
 * "what the empty ground does" (pan or marquee, whatever the tool does). The unfilled shape must behave identically. */
async function dragFrom(page, x, y) {
  const bldg = () => page.evaluate((id) => { const q = document.querySelector(`[data-el-id="${id}"]`).getBoundingClientRect(); return { l: q.left, t: q.top }; }, BLDG);
  const b0 = await bldg();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const b1 = await bldg();
  return { dx: Math.round(b1.l - b0.l), dy: Math.round(b1.t - b0.t) };
}

for (const kind of ["encumbrance", "easement"]) {
  test(`${kind} flat: a drag from its empty inside pans the plan like empty ground, and never moves the shape`, async ({ browser }) => {
    const withShape = await (await browser.newContext()).newPage(); // (own pages so each plan seeds fresh)
    await loadPlan(withShape, kind, "flat");
    const r0 = await withShape.evaluate(() => { const q = document.querySelector('[data-feature="markup:mkT"] polygon').getBoundingClientRect(); return { l: q.left, t: q.top, w: q.width, h: q.height }; });
    const x = Math.round(r0.l + r0.w * 0.04 + 12), y = Math.round(r0.t + r0.h * 0.5); // empty ground in the strip beside the building
    expect(await topAt(withShape, x, y)).not.toBe("markup:mkT");
    const got = await dragFrom(withShape, x, y);
    const r1 = await withShape.evaluate(() => { const q = document.querySelector('[data-feature="markup:mkT"] polygon').getBoundingClientRect(); return { l: q.left, t: q.top }; });
    // the shape never moved relative to the view: it shifted only by whatever the view shifted
    expect(Math.abs(r1.l - r0.l - got.dx)).toBeLessThan(2);
    expect(Math.abs(r1.t - r0.t - got.dy)).toBeLessThan(2);
    const bare = await (await browser.newContext()).newPage();
    await loadPlan(bare, "none", "flat");
    const base = await dragFrom(bare, x, y);
    expect(Math.abs(base.dx) + Math.abs(base.dy)).toBeGreaterThan(30); // vacuity guard: empty ground really pans
    expect(got).toEqual(base);
    await withShape.close(); await bare.close();
  });
}
