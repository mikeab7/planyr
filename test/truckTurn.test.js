import { describe, it, expect } from "vitest";
import { courtFrame, defaultTurn, turnGeometry, endIsOpen, turnConflicts, turnPaveForTrailer, stallsCoveredBy, turnPavingArea, turnAtPoint, clampTurnD, TURN_DEFAULT_D, TURN_CLEAR_FT } from "../src/workspaces/site-planner/lib/truckTurn.js";
import { trailerStallsUnderTurns, TURN_SEAM_FT } from "../src/workspaces/site-planner/lib/truckTurn.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { pavingOutlineOf } from "../src/workspaces/site-planner/lib/pavingCarve.js";
import { trailerStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { dogEarGeom } from "../src/workspaces/site-planner/lib/dogEar.js";

const rotP = (p, deg) => { const r = (deg * Math.PI) / 180; return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) }; };
// a 600 x 300 building, a 135' court on its top wall and a 50' trailer row beyond it, optionally a top-left bump-out; whole scene rotated by `rot`
function scene(rot = 0, { bump = false } = {}) {
  const bldg = { id: "b", type: "building", cx: 0, cy: 0, w: 600, h: 300, rot };
  const at = (x, y) => rotP({ x, y }, rot);
  const c = at(0, -150 - 67.5), t = at(0, -150 - 135 - 25);
  const court = { id: "c", type: "paving", truckCourt: { side: "top" }, attachedTo: "b", cx: c.x, cy: c.y, w: 600, h: 135, rot };
  const trailer = { id: "t", type: "trailer", forCourt: "c", attachedTo: "b", cx: t.x, cy: t.y, w: 600, h: 50, rot };
  const els = [bldg, court, trailer];
  if (bump) els.push({ id: "d", type: "building", attachedTo: "b", dogEar: { side: "top", sign: -1 }, ...dogEarGeom(bldg, { side: "top", sign: -1 }), rot });
  return { els, court, bldg, trailer };
}
const withTurn = (sc, t) => { const court = { ...sc.court, turns: [t] }; const els = sc.els.map((e) => (e.id === "c" ? court : e)); return { court, els }; };

describe("truckTurn", () => {
  it("frames the run as court + its trailer row, outward away from the building, at every rotation", () => {
    for (const rot of [0, 33, 90, 180, 271.5]) {
      const sc = scene(rot);
      const F = courtFrame(sc.court, sc.els);
      expect(F.run).toBeCloseTo(185, 3);
      expect(F.len).toBe(600);
      const { at } = F.frame(1);
      const wallMid = at(-300, 0), out = at(-300, 185);
      expect(Math.hypot(wallMid.x - rotP({ x: 0, y: -150 }, rot).x, wallMid.y - rotP({ x: 0, y: -150 }, rot).y)).toBeLessThan(1e-6);
      expect(Math.hypot(out.x - rotP({ x: 0, y: -335 }, rot).x, out.y - rotP({ x: 0, y: -335 }, rot).y)).toBeLessThan(1e-6);
    }
  });
  it("adds NO paving when the circle sits inside the court + trailer row", () => {
    const sc = scene();
    const { court, els } = withTurn(sc, { end: 1, du: -100, vw: 100, d: 130 });
    const g = turnGeometry(court, 0, els);
    expect(g.added).toBeLessThan(1);
    expect(g.r).toBe(65);
    expect(g.R).toBe(65 + TURN_CLEAR_FT);
  });
  it("past the end: a semicircle on a rectangle back to the court (area exact)", () => {
    const sc = scene();
    const R = 70, du = 100, vw = 100;   // centre 100' past the end, inside the run's depth (100+70 = 170 < 185, 100-70 = 30 > 0)
    const { court, els } = withTurn(sc, { end: 1, du, vw, d: 130 });
    const g = turnGeometry(court, 0, els);
    const expected = du * 2 * R + (Math.PI * R * R) / 2;   // rectangle from the end to the centre + the far half circle
    expect(Math.abs(g.added - expected) / expected).toBeLessThan(0.01);
  });
  it("out past the trailer row: a rectangle back to the row + the far half circle", () => {
    const sc = scene();
    const R = 70, vw = 185 + 60;   // centre 60' beyond the row's outer edge, along the court's middle
    const { court, els } = withTurn(sc, { end: 1, du: -300, vw, d: 130 });
    const g = turnGeometry(court, 0, els);
    const expected = 60 * 2 * R + (Math.PI * R * R) / 2;
    expect(Math.abs(g.added - expected) / expected).toBeLessThan(0.01);
  });
  it("both ends work and are mirror images", () => {
    const sc = scene();
    const a = withTurn(sc, { end: 1, du: 80, vw: 110, d: 130 }), b = withTurn(sc, { end: -1, du: 80, vw: 110, d: 130 });
    const ga = turnGeometry(a.court, 0, a.els), gb = turnGeometry(b.court, 0, b.els);
    expect(ga.added).toBeCloseTo(gb.added, 0);
    expect(ga.center.x).toBeCloseTo(-gb.center.x, 6);
    expect(ga.center.y).toBeCloseTo(gb.center.y, 6);
  });
  it("never paves over a building or bump-out, and the default lifts the circle clear of the bump-out", () => {
    const sc = scene(0, { bump: true });
    const t = defaultTurn(sc.court, -1, sc.els);
    expect(t.d).toBe(TURN_DEFAULT_D);
    const g0 = turnGeometry({ ...sc.court, turns: [t] }, 0, sc.els.map((e) => (e.id === "c" ? { ...sc.court, turns: [t] } : e)));
    const bumpEl = sc.els.find((e) => e.dogEar);
    const near = (p) => Math.hypot(Math.max(bumpEl.cx - 27.5 - p.x, 0, p.x - bumpEl.cx - 27.5), Math.max(bumpEl.cy - 30 - p.y, 0, p.y - bumpEl.cy - 30));
    expect(near(g0.center)).toBeGreaterThanOrEqual(65 - 0.5);   // the truck circle clears the bump-out
    const big = defaultTurn(sc.court, -1, sc.els, 170);         // a bigger circle would hit it, so it is lifted outward
    expect(big.vw).toBeGreaterThan(185 - 90);
    const gb = turnGeometry({ ...sc.court, turns: [big] }, 0, sc.els.map((e) => (e.id === "c" ? { ...sc.court, turns: [big] } : e)));
    expect(near(gb.center)).toBeGreaterThanOrEqual(85 - 0.5);
    const plain = defaultTurn(scene().court, -1, scene().els);
    expect(plain.vw).toBeCloseTo(185 - 70, 3);            // no bump-out: flush with the run's outer edge
    // a turn dragged over the bump-out: the paving has a hole there and the truck circle is flagged
    const { court, els } = withTurn(sc, { end: -1, du: -20, vw: 60, d: 130 });
    const g = turnGeometry(court, 0, els);
    expect(turnConflicts(court, 0, els).map((c) => c.what)).toContain("Runs into the building");
    const inBump = { x: -300 + 20, y: -150 - 30 };
    const { pointInRing } = awaitRing();
    expect(g.pave.some((r) => pointInRing(inBump, r))).toBe(false);
  });
  it("follows the court: stretched, its end carries the turn out; rotated, it rotates", () => {
    const sc = scene();
    const t = { end: 1, du: 50, vw: 100, d: 130 };
    const a = withTurn(sc, t);
    const ga = turnGeometry(a.court, 0, a.els);
    const longer = { ...a.court, w: 700, cx: a.court.cx + 50 };
    const gb = turnGeometry(longer, 0, a.els.map((e) => (e.id === "c" ? longer : e)));
    expect(gb.center.x - ga.center.x).toBeCloseTo(100, 6);
  });
  it("open ends: an end with paving or a road right past it shows no +; an end that already has a turn shows none", () => {
    const sc = scene();
    expect(endIsOpen(sc.court, 1, sc.els)).toBe(true);
    expect(endIsOpen(sc.court, -1, sc.els)).toBe(true);
    const road = { id: "r", type: "road", cx: 320, cy: -217.5, w: 40, h: 300, rot: 0 };
    expect(endIsOpen(sc.court, 1, [...sc.els, road])).toBe(false);
    const { court, els } = withTurn(sc, { end: 1, du: 50, vw: 100, d: 130 });
    expect(endIsOpen(court, 1, els)).toBe(false);
    expect(endIsOpen(court, -1, els)).toBe(true);
  });
  it("trailer stalls under the turn drop out; ones outside stay", () => {
    const sc = scene();
    const { court, els } = withTurn(sc, { end: 1, du: -40, vw: 150, d: 130 });
    const pave = turnPaveForTrailer(sc.trailer, els);
    expect(pave.length).toBeGreaterThan(0);
    const stalls = Array.from({ length: 50 }, (_, i) => { const x0 = -300 + i * 12; return [{ x: x0, y: -335 }, { x: x0 + 12, y: -335 }, { x: x0 + 12, y: -285 }, { x: x0, y: -285 }]; });
    const n = stallsCoveredBy(stalls, pave);
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThan(14);   // circle ~140' wide at most
    expect(stallsCoveredBy(stalls, [])).toBe(0);
    expect(turnPaveForTrailer({ ...sc.trailer, forCourt: "other" }, els)).toEqual([]);
  });
  it("flags the property line and the paving setback", () => {
    const sc = scene();
    const { court, els } = withTurn(sc, { end: 1, du: 200, vw: 100, d: 130 });
    const parcel = { id: "p", active: true, points: [{ x: -500, y: -500 }, { x: 450, y: -500 }, { x: 450, y: 300 }, { x: -500, y: 300 }] };
    expect(turnConflicts(court, 0, els, { parcels: [parcel] }).map((c) => c.what)).toEqual(["Crosses the property line"]);
    const big = { ...parcel, points: [{ x: -900, y: -900 }, { x: 900, y: -900 }, { x: 900, y: 900 }, { x: -900, y: 900 }] };
    const sb = [{ x: -500, y: -500 }, { x: 450, y: -500 }, { x: 450, y: 300 }, { x: -500, y: 300 }];
    expect(turnConflicts(court, 0, els, { parcels: [big], pavingRingOf: () => sb }).map((c) => c.what)).toEqual(["Crosses the paving setback"]);
    expect(turnConflicts(court, 0, els, { parcels: [big] })).toEqual([]);
  });
  it("round-trips a dragged point and clamps typed sizes", () => {
    const sc = scene(33);
    const t = { end: -1, du: 12, vw: 140, d: 130 };
    const { court, els } = withTurn(sc, t);
    const g = turnGeometry(court, 0, els);
    const back = turnAtPoint(court, t, g.center, els);
    expect(back.du).toBeCloseTo(12, 1);
    expect(back.vw).toBeCloseTo(140, 1);
    expect(clampTurnD("abc")).toBe(130);
    expect(clampTurnD(10)).toBeGreaterThanOrEqual(60);
    expect(clampTurnD(1000)).toBeLessThanOrEqual(300);
  });
  it("sums the new paving across the plan; invalid turns are ignored", () => {
    const sc = scene();
    const { els } = withTurn(sc, { end: 1, du: 100, vw: 100, d: 130 });
    expect(turnPavingArea(els)).toBeGreaterThan(20000);
    const bad = withTurn(sc, { end: 3, du: 1, vw: 1, d: 130 });
    expect(turnPavingArea(bad.els)).toBe(0);
  });
});

import * as ringMath from "../src/workspaces/site-planner/lib/ringMath.js";
function awaitRing() { return ringMath; }

describe("truckTurn — other walls, counts, outline", () => {
  it("a court on a SIDE wall (stored w = depth, h = along) frames along its long side", () => {
    const bldg = { id: "b", type: "building", cx: 0, cy: 0, w: 300, h: 600, rot: 0 };
    const court = { id: "c", type: "paving", truckCourt: { side: "right" }, attachedTo: "b", cx: 150 + 67.5, cy: 0, w: 135, h: 600, rot: 0 };
    const F = courtFrame(court, [bldg, court]);
    expect(F.len).toBe(600);
    expect(F.run).toBe(135);
    const { at } = F.frame(1);
    const p = at(0, 135);   // the far corner of the +end, out at the run's edge
    expect(p.x).toBeCloseTo(285, 6);
    expect(Math.abs(p.y)).toBeCloseTo(300, 6);
  });
  it("an end-wall court (wallCourt) works too", () => {
    const bldg = { id: "b", type: "building", cx: 0, cy: 0, w: 600, h: 300, rot: 0 };
    const court = { id: "w", type: "paving", wallCourt: true, stackSide: "right", attachedTo: "b", cx: 300 + 42.5, cy: 0, w: 85, h: 300, rot: 0 };
    const t = defaultTurn(court, 1, [bldg, court]);
    const c2 = { ...court, turns: [t] };
    const g = turnGeometry(c2, 0, [bldg, c2]);
    expect(g).not.toBeNull();
    expect(g.added).toBeGreaterThan(5000);
    expect(endIsOpen(c2, -1, [bldg, c2])).toBe(true);
  });
  it("Yield: the new paving is added, the trailer stalls under the turn leave the count, and a court without turns is unchanged", () => {
    const sc = scene();
    const settings = { trailerL: 50, trailerW: 12, trailerAisle: 0, stallW: 9, stallDepth: 18, aisle: 24 };
    const tr = { ...sc.trailer, cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 } };
    const base = sc.els.map((e) => (e.id === "t" ? tr : e));
    const m0 = siteMetrics(base, [], [], settings);
    const court = { ...sc.court, turns: [{ end: 1, du: -40, vw: 150, d: 130 }] };
    const els = base.map((e) => (e.id === "c" ? court : e));
    const m1 = siteMetrics(els, [], [], settings);
    const cut = trailerStallsUnderTurns(tr, els, trailerStalls(tr.w, tr.h, { ...settings, ...tr.cfg }));
    expect(cut).toBeGreaterThan(5);
    expect(m1.trailers).toBe(m0.trailers - cut);
    expect(m1.turnCovered.get("t")).toBe(cut);
    expect(m1.paving).toBeGreaterThan(m0.paving);
    expect(siteMetrics(base, [], [], settings).turnCovered.size).toBe(0);
  });
  it("the selected court is outlined round the court AND its turn as one shape (constraint #69)", () => {
    const sc = scene();
    const { court, els } = withTurn(sc, { end: 1, du: 100, vw: 100, d: 130 });
    const o = pavingOutlineOf(court, els);
    expect(o).not.toBeNull();
    expect(o.rings.length).toBe(1);
    const xs = o.rings[0].map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(300 + 100 + 70, 0);   // out to the far side of the paved circle
    expect(pavingOutlineOf(sc.court, sc.els)).toBeNull();      // no turn, no bump-out: the plain rectangle
  });
  it("the fill tucks just under the court's edge (no seam line) and the curb skips the court + trailer run", () => {
    const sc = scene();
    const { court, els } = withTurn(sc, { end: 1, du: 100, vw: 100, d: 130 });
    const g = turnGeometry(court, 0, els);
    expect(Math.min(...g.fillRings.flat().map((p) => p.x))).toBeLessThanOrEqual(300 - TURN_SEAM_FT + 1e-6);
    for (const run of g.curbs) for (const p of run) expect(p.x).toBeGreaterThanOrEqual(300 - 0.01);
  });
});


describe("move dot clears the label (2026-12-22)", () => {
  it("sits under the label, inside the circle, at every size the label shows", async () => {
    const { turnMoveDotDy, turnLabelPx, TURN_LABEL_MIN_PX } = await import("../src/workspaces/site-planner/lib/truckTurn.js");
    for (const rpx of [44, 60, 90, 150, 400, 1200]) {
      const fs = turnLabelPx(rpx), dy = turnMoveDotDy(rpx);
      if (fs < TURN_LABEL_MIN_PX) { expect(dy).toBe(0); continue; }
      expect(dy - 6).toBeGreaterThanOrEqual(fs * 0.5 + 3);   // the dot's top edge is below the letters
      expect(dy + 6).toBeLessThan(rpx);                     // and the dot stays inside the circle
    }
    expect(turnMoveDotDy(20)).toBe(0);                      // label hidden: dot back at the centre
  });
});

describe("no line through the turn (owner 2026-12-29)", () => {
  it("an opaque court colour fills the whole paved turn; a see-through one keeps the cut inside the court", async () => {
    const { turnFillRings } = await import("../src/workspaces/site-planner/lib/truckTurn.js");
    const g = { pave: [["P"]], fillRings: [["F"]] };
    expect(turnFillRings(g, { fillOpacity: 1 })).toBe(g.pave);
    expect(turnFillRings(g, {})).toBe(g.pave);
    expect(turnFillRings(g, { fillOpacity: 0.6 })).toBe(g.fillRings);
    expect(turnFillRings(null, {})).toEqual([]);
  });
});
