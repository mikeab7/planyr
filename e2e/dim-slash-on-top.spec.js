/* B2671424 ×2 — "figure out what is wrong with the measurement indicators on screen" (owner, 2026-12-21, Goose Creek
 * PII-III). The red depth dimension's END SLASH (constraint #77) is centred on the edge it measures, so half of it lies on
 * the neighbour across that edge. It was drawn inside its own element's group, so a neighbour created LATER (a truck
 * court in front of the building, a trailer row behind the court) painted over that half and the end read as a hook.
 *
 * Fix: every rectangular element's dimension paints in its own pass above the whole paint stack (renderElDim).
 * This spec drives the real canvas, logged out, and asks the browser what is ON TOP at both tips of every end slash
 * (ink, not registrations): it must be the dimension itself. Building → truck court → trailer row, created in that
 * order, at several rotations, zoomed in and out, and after an undo of a move.
 */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, openModule } from "./helpers.js";

const SITE_ID = "e2e-dim-slash-on-top";
const rot2 = (x, y, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };

/* Building 1807 × 664 with a 135′ truck court on its TOP wall and a 50′ trailer row beyond the court — the owner's scene. */
function scene(rot) {
  const B = { id: "bldg", type: "building", cx: 5000, cy: 5000, w: 1807, h: 664, rot, dock: "single", dockSide: "top", z: 1000 };
  const kid = (id, type, depth, inner, extra) => {
    const o = rot2(0, -(B.h / 2 + inner + depth / 2), rot);
    return { id, type, attachedTo: B.id, rot, cx: B.cx + o.x, cy: B.cy + o.y, w: B.w, h: depth, ...extra };
  };
  const court = kid("court", "paving", 135, 0, { zd: 135, truckCourt: { side: "top" }, z: 2000 });
  const trailer = kid("trl", "trailer", 50, 135, { zd: 50, cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 }, forCourt: "court", prevZone: "court", noFit: true, z: 3000 });
  return [B, court, trailer];
}

/* For each end slash, which element is topmost a little in from each TIP (both halves of the slash). */
const slashTipHits = (page) => page.evaluate(() => {
  // An unselected dimension is pointer-transparent (clicks fall through to its element), so for the hit probe
  // only, make every dimension stroke hittable: elementFromPoint then answers "whose ink is on top here".
  const probe = document.createElement("style");
  probe.textContent = "[data-el-dim], [data-el-dim] * { pointer-events: visiblePainted !important; }";
  document.head.appendChild(probe);
  const out = [];
  const cv = document.querySelector('[data-testid="planner-canvas"]').getBoundingClientRect();
  for (const t of document.querySelectorAll('[data-testid="planner-canvas"] [data-el-dim] [data-dim-tick]')) {
    const m = t.getScreenCTM();
    const pt = (x, y) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
    const a = pt(+t.getAttribute("x1"), +t.getAttribute("y1")), b = pt(+t.getAttribute("x2"), +t.getAttribute("y2"));
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const owner = t.closest("[data-el-dim-pass]")?.getAttribute("data-el-dim-pass") || "?";
    for (const f of [0.7, -0.7]) {
      const x = cx + (b.x - cx) * f, y = cy + (b.y - cy) * f;
      if (x < cv.left + 2 || x > cv.right - 2 || y < cv.top + 2 || y > cv.bottom - 2) continue; // off the canvas: nothing to see
      const hit = document.elementFromPoint(x, y);
      out.push({ owner, onTop: !!(hit && hit.closest("[data-el-dim]")), hit: hit ? (hit.closest("[data-feature]")?.getAttribute("data-feature") || hit.tagName) : null });
    }
  }
  probe.remove();
  return out;
});

async function openScene(page, rot) {
  await armPlannerHooks(page);
  const site = {
    id: SITE_ID, groupId: SITE_ID, site: "Test", name: "Dim slash on top", origin: null, county: "harris",
    parcels: [], els: scene(rot), measures: [], callouts: [], markups: [],
    settings: {}, underlay: null, parcelDrawings: [], updatedAt: 1785500000000,
  };
  await page.addInitScript(([id, rec]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto("/");
  await openModule(page, "site-planner");
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 45000 });
  await expect.poll(() => page.locator('[data-el-id="trl"]').count(), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window.__plannerView ? 1 : 0)), { timeout: 20_000 }).toBe(1);
}

async function expectAllSlashesOnTop(page, label) {
  await expect.poll(() => page.locator('[data-testid="planner-canvas"] [data-el-dim] [data-dim-tick]').count(), { timeout: 10_000 }).toBeGreaterThanOrEqual(4);
  const hits = await slashTipHits(page);
  const covered = hits.filter((h) => !h.onTop);
  expect(covered, `${label}: every half of every end slash is on top (covered: ${JSON.stringify(covered)})`).toEqual([]);
  // the building's AND the truck court's dimensions both drew (the court is the one the trailer row used to cover)
  const owners = new Set(hits.map((h) => h.owner));
  expect(owners.has("bldg") && owners.has("court"), `${label}: building and truck court dimensions both drew (${[...owners]})`).toBe(true);
}

for (const rot of [0, -1, 30, 90, 180.5, 270]) {
  test(`end slashes are never covered by a later neighbour (rotation ${rot}°)`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await openScene(page, rot);
    const o = rot2(0, -400, rot);
    await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 0.5), [5000 + o.x, 5000 + o.y]);
    await page.waitForTimeout(250);
    await expectAllSlashesOnTop(page, `rot ${rot}, zoomed in`);
    await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 0.35), [5000, 5000]);
    await page.waitForTimeout(250);
    await expectAllSlashesOnTop(page, `rot ${rot}, zoomed out`);
    expect(errors).toEqual([]);
  });
}

test("the dimension still selects its element, follows a move, and comes back on undo", async ({ page }) => {
  await openScene(page, 0);
  await page.evaluate(() => window.__plannerView.centerOn(5000, 4700, 0.5));
  await page.waitForTimeout(250);
  // click the building's dimension NUMBER: it selects the building (B912), the dimension stays on top
  const num = page.locator('[data-el-dim-pass="bldg"] [data-testid="el-dim"]');
  await expect(num).toHaveCount(1);
  const nb = await num.boundingBox();
  await page.mouse.click(nb.x + nb.width / 2, nb.y + nb.height / 2);
  await expect(page.locator('[data-handle="edge"]').first()).toBeVisible({ timeout: 5_000 });
  const before = await num.boundingBox();
  // nudge the building with the arrow key (real key input), then undo
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await num.boundingBox()).x).not.toBeCloseTo(before.x, 1);
  await expectAllSlashesOnTop(page, "after a move");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await num.boundingBox()).x, { timeout: 5_000 }).toBeCloseTo(before.x, 0);
  await expectAllSlashesOnTop(page, "after undo");
});
