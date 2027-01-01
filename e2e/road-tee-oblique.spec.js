/* NEW-1/NEW-2 — the road-connection recurrence guard, driven against the OWNER'S REAL PLAN.
 *
 * Nine prior attempts (B945/B946/B949/B953/B964/B971/B989/B1005/B1006) shipped green and rendered
 * broken. They all shared one testing mistake: they built a MOCK — a straight drive onto a rectangular
 * Car Parking field — and asserted that cover/return ELEMENTS existed. Both halves were wrong.
 *   • The mock never contained the topologies that actually broke: a tee onto a CURVED through road,
 *     a ROAD-TO-ROAD oblique tee, or a through road carrying near-duplicate vertices left behind by
 *     earlier connect attempts (which collapsed the return's reach clamp to ~2 ft and squared off
 *     every corner on the real plan while the mock's clean geometry sailed through).
 *   • Counting elements proves the render path ran, not that the junction LOOKS right. A cover patch
 *     exists in every broken screenshot the owner sent.
 * So this spec seeds the owner's actual Tsakiris / Concept A element set (pulled from the production
 * site record; see ui-audit/fixtures/tsakiris-concept-a.json) and asserts the DISSOLVED geometry:
 * connected roads become ONE pavement region, sliver-free, with real rounded curb returns at every
 * junction — straight, oblique, curved, road-to-road and road-to-drive alike.
 *
 * Run: npx playwright test e2e/road-tee-oblique.spec.js
 */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { armPlannerHooks, roadNetwork, netSurfaces, netEdges, ringArea } from "./helpers.js";

const canvas = (p) => p.getByTestId("planner-canvas");

/* PR #1784 (B1788912, constraint 10, 2026-09-19): site elements stack in CREATION ORDER, newest on top, and the fixed
 * `road-network-layer` group that always painted first is gone. Each road cluster is now one `[data-road-cluster]` group in the
 * same z-sorted stack as every element, at its newest member's `z`. So "a building always wins" is retired: a building paints
 * over a junction exactly when it was drawn after that junction's roads. Read every building / road-cluster pair's real DOM
 * order against the stored `z` (on-disk truth), never a re-implementation of the sort. */
const paintOrder = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw||((k)=>localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  const all = (map[Object.keys(map)[0]] || {}).els || [];
  const z = new Map(all.map((e) => [e.id, Number.isFinite(e.z) ? e.z : 0]));
  const svg = document.querySelector('[data-testid="planner-canvas"]');
  if (!svg) return null;
  const blds = all.filter((e) => e.type === "building")
    .map((e) => ({ id: e.id, z: z.get(e.id), n: svg.querySelector(`g[data-el-id="${e.id}"][data-feature="el:${e.id}"]`) }))
    .filter((b) => b.n);
  const clusters = [...svg.querySelectorAll("[data-road-cluster]")].map((n) => {
    const ids = n.getAttribute("data-road-cluster").split(",");
    return { ids, z: Math.max(...ids.map((id) => z.get(id) ?? 0)), n };
  });
  const pairs = [];
  for (const b of blds) for (const c of clusters) {
    pairs.push({ b: b.id, roads: c.ids.join(","), bz: b.z, cz: c.z, buildingAfter: !!(c.n.compareDocumentPosition(b.n) & Node.DOCUMENT_POSITION_FOLLOWING) });
  }
  return { buildings: blds.length, clusters: clusters.length, pairs };
});
const FIXTURE = JSON.parse(readFileSync(new URL("../ui-audit/fixtures/tsakiris-concept-a.json", import.meta.url), "utf8"));
const SITE_ID = "e2e-tsakiris-concept-a";

// The junction ids under test, and what each one is (they are the three the owner screenshotted).
const STRAIGHT_TEE = { side: "e1454683splyoj", through: "e38duuwgj" };  // 40' aisle → 40' truck loop, ~90°
const OBLIQUE_TEE = { side: "e1454692rfhccx", through: "e1454683splyoj" }; // 36' aisle → 40' aisle, ~57°
const CURVED_TEE = { side: "e1454692rfhccx", through: "e38duuwgj" };   // 36' aisle → the loop, on its curve
const BIG_CLUSTER = ["e54duuwgj", "e38duuwgj", "e1454683splyoj", "e1454692rfhccx"];

async function loadOwnerPlan(page) {
  await armPlannerHooks(page);
  const site = {
    id: SITE_ID, groupId: SITE_ID, site: "Tsakiris", name: "Concept A", origin: null, county: "waller",
    parcels: [], els: FIXTURE.els, measures: [], callouts: [], markups: [], settings: {},
    underlay: null, parcelDrawings: [], updatedAt: Date.now(),
  };
  await page.addInitScript(([id, rec]) => {
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: rec }));
    localStorage.setItem("planarfit:currentSite:v1", id);
  }, [SITE_ID, site]);
  await page.goto("/");
  await expect(canvas(page)).toBeVisible();
  await expect.poll(async () => (await roadNetwork(page))?.regions.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
}

test.describe("NEW-1/NEW-2 — road connections on the owner's real plan", () => {
  test("every connected road dissolves into ONE pavement region with ONE outline", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);

    // The four connected roads (truck loop + aisle + skew aisle + welded stub) are ONE surface. Before
    // this change they rendered as four overlapping strips plus patches: the owner's "rectangle
    // intersecting a rectangle", and — because road fills are semi-transparent — a darker junction.
    const big = net.regions.filter((r) => BIG_CLUSTER.every((id) => r.ids.includes(id)));
    expect(big).toHaveLength(1);

    // One fill and one stroke per region: no second curb line anywhere in a junction.
    await expect(netSurfaces(page)).toHaveCount(net.regions.length);
    await expect(netEdges(page)).toHaveCount(net.regions.length);

    // The legacy patch render is gone for good — its presence is what let the seam survive.
    await expect(page.locator('[data-export="road-tee-cover"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="road-tee-return"]')).toHaveCount(0);
    await expect(page.locator("#tee-cover-knockout")).toHaveCount(0);
  });

  test("no sliver holes survive the dissolve — only real enclosed ground", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    for (const region of net.regions) {
      for (const hole of region.holes) {
        // A courtyard genuinely enclosed by roads is thousands of sf. A hole of a few sf is a numerical
        // sliver between a tessellated strip and an analytic wedge, and it strokes as a hairline seam.
        expect(ringArea(hole)).toBeGreaterThan(200);
      }
    }
  });

  test("all three real tee topologies solve a REAL rounded curb return", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    for (const j of [STRAIGHT_TEE, OBLIQUE_TEE, CURVED_TEE]) {
      const tee = net.tees.find((t) => t.sideId === j.side && t.throughId === j.through);
      expect(tee, `tee ${j.side}→${j.through} not detected`).toBeTruthy();
      expect(tee.wedges).toBe(2);                       // two additive curb-return wedges
      expect(tee.R).toBeGreaterThan(4);                 // a real radius, not a squared-off corner
      for (const n of tee.returns) expect(n).toBeGreaterThan(3);  // tessellated arcs, not 2-point chamfers
    }
  });

  test("vertex clutter on the through road no longer squares off the return (the real-plan trap)", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    // e38duuwgj shipped with a run of near-duplicate vertices (three identical, others 0.4–2 ft apart)
    // left by repeated connect attempts. The reach clamp used to read the ADJACENT vertex distance, so it
    // saw ~1.9 ft of road and clamped the return to nothing. A mock road never has this. Two layers now
    // defend the straight tee's radius (the canary): the render walk STEPS OVER sub-1.5 ft clutter, and
    // NEW-3's load migration (dedupeRoadVertices) COLLAPSES the stored clutter on open, so the seeded plan
    // is already clean here — either way the return must be a real radius, not a squared-off corner.
    const tee = net.tees.find((t) => t.sideId === STRAIGHT_TEE.side && t.throughId === STRAIGHT_TEE.through);
    expect(tee.R).toBeGreaterThan(15);
  });

  test("drive junctions onto a court / parking field stay inside the target edge", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    expect(net.drives.length).toBeGreaterThanOrEqual(1);
    const FIRE = "e1454682splyoj";
    for (const d of net.drives) {
      if (d.sideId === FIRE) continue;                         // it enters a car lot, pinned exactly below
      expect(d.wedges).toBe(2);
      expect(d.R).toBeGreaterThan(0);
    }
    // The fire lane meets its parking field a couple of feet from the field's END. A symmetric reach
    // clamp let that return sweep off the end of the field and hang in open ground (owner shot 1).
    // Since constraint #91 it enters the lot at the aisle's own width, flush with the lot's edge: no corner to round,
    // nothing past the field's end, and the road itself stays where it was drawn (it hugs the building).
    const fire = net.drives.find((d) => d.sideId === FIRE);
    expect(fire).toBeTruthy();
    expect(fire.R).toBe(0);
    expect(fire.wedges).toBe(0);
    const ys = net.curbs.filter((c) => c.ids.includes(FIRE)).flatMap((c) => c.lines.flat()).filter((p) => p.x > -900 && p.x < -300).map((p) => p.y);
    if (ys.length) expect(Math.max(...ys), "the long run beside the building did not move").toBeLessThan(458.96 + 12.5 + 3);
  });

  /* B1011 — the junction the owner reported AFTER the dissolve landed: the 36' aisle meets the truck
     loop AT A BEND. teeGeometry took one `throughDir`, so both returns were built against the bisector
     of two tangents the pavement never follows — one proud (a dart), one shy (a notch). The arms model
     measures each corner against its OWN arm, so both are real returns. */
  test("a tee landing ON A BEND solves a REAL return on BOTH sides, not one proud and one shy", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    const bendTees = net.tees.filter((t) => t.throughId === "e38duuwgj");
    expect(bendTees.length, "the pond-west and loop tees must both be detected").toBeGreaterThan(0);
    for (const t of bendTees) {
      expect(t.wedges, "both armpits contribute additive pavement").toBe(2);
      expect(t.R, "a real rounded return, not a collapsed corner").toBeGreaterThan(1);
      for (const arcLen of t.returns) expect(arcLen, "each return is a tessellated arc, not a chamfer").toBeGreaterThan(2);
    }
  });

  /* B1011 round 2 — the SAME family: a junction the owner drew was not recognised at all because the
     endpoint sat 0.86 ft from the through road's vertex against a flat 0.75 ft tolerance, so no returns
     were added and the two strips simply butted (a squared-off notch). The tolerance now scales with
     the narrower road's width. */
  test("a junction drawn with sub-foot slack is still recognised and gets its returns", async ({ page }) => {
    await loadOwnerPlan(page);
    const net = await roadNetwork(page);
    const slack = net.tees.find((t) => t.sideId === "e1454692rfhccx" && t.throughId === "e1454683splyoj");
    expect(slack, "the 36' aisle meets the 40' aisle 0.86 ft off its vertex — still a junction").toBeTruthy();
    expect(slack.wedges).toBe(2);
    expect(slack.R).toBeGreaterThan(1);
  });

  test("a building over a junction paints in creation order with the pavement (newest on top)", async ({ page }) => {
    await loadOwnerPlan(page);
    const po = await paintOrder(page);
    expect(po).toBeTruthy();
    expect(po.buildings, "positive control: the plan's buildings are on the canvas").toBeGreaterThan(0);
    expect(po.clusters, "positive control: its road clusters are on the canvas").toBeGreaterThan(0);
    // Newest on top, pair by pair: a building paints after (over) a road cluster exactly when it is the newer of the two.
    for (const p of po.pairs) expect(p.buildingAfter, `${p.b} (z ${p.bz}) vs roads ${p.roads} (z ${p.cz})`).toBe(p.bz > p.cz);
  });
});
