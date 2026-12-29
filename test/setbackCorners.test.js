import { describe, it, expect } from "vitest";
import { offsetPolygon, setbackRingArea } from "../src/workspaces/site-planner/lib/parcelOffset.js";
import { setbackChipRuns } from "../src/workspaces/site-planner/lib/setbackChips.js";
import { edgeRuns } from "../src/workspaces/site-planner/lib/edgeRuns.js";

/* B2671480 — setback lines collide at corners (Goose Creek "PIII - Walmart", Parcel 2 · A, 2026-12-29).
 * The north line ran 25 ft past the east line because the ring carried a repeated corner point: a
 * zero-length edge has no direction, so that corner fell back to the two raw offset end points
 * instead of one mitered point. */
const P = (a) => a.map(([x, y]) => ({ x, y }));
const round = (r) => r.map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
const RECT = [[0, 0], [600, 0], [600, 226], [0, 226]];
const CLEAN = [[25, 25], [575, 25], [575, 201], [25, 201]];
const sameRing = (a, b) => { const A = round(a), B = b; return A.length === B.length && B.every((q) => A.some((p) => p[0] === q[0] && p[1] === q[1])); };

describe("setback ring corners (B2671480)", () => {
  it("a repeated corner point leaves the SAME ring as the clean parcel (the NE-corner overshoot)", () => {
    for (const pts of [
      [[600, 226], [600, 226], [0, 226], [0, 0], [600, 0]],      // duplicate at the first corner
      [[0, 0], [600, 0], [600, 0], [600, 226], [0, 226]],        // duplicate mid-ring
      [[0, 0], [600, 0], [600, 226], [0, 226], [0, 0]],          // ring that repeats its first point
      [[0, 0], [600, 0], [600, 226], [0.001, 226], [0, 226]],    // a sliver of an edge
    ]) expect(sameRing(offsetPolygon(P(pts), 25), CLEAN)).toBe(true);
  });

  it("a duplicate point does not change the buildable area", () => {
    const clean = setbackRingArea(P(RECT), 25);
    expect(setbackRingArea(P([[0, 0], [600, 0], [600, 226], [600, 226], [0, 226]]), 25)).toBeCloseTo(clean, 6);
  });

  it("a straight side split into short pieces, same setback, is one line with no hook", () => {
    const side = Array.from({ length: 11 }, (_, i) => [600 + Math.sin((i / 10) * Math.PI) * 0.3, i * 22.6]);
    const o = offsetPolygon(P([...side, [0, 226], [0, 0]]), 25);
    // every ring corner on the bottom/top lines sits at the setback, and nothing doubles back below it
    expect(Math.min(...o.map((p) => p.y))).toBeCloseTo(25, 6);
    expect(Math.max(...o.map((p) => p.y))).toBeCloseTo(201, 6);
    expect(o.length).toBe(11);
  });

  it("different setbacks on neighbouring sides still meet at one point per corner", () => {
    const o = offsetPolygon(P(RECT), [25, 10, 50, 0]);
    expect(sameRing(o, [[0, 25], [590, 25], [590, 176], [0, 176]])).toBe(true);
  });

  it("a repeated point never splits a side into several chips or dimension runs", () => {
    const pts = P([[600, 226], [600, 226], [0, 226], [0, 0], [600, 0]]);
    expect(setbackChipRuns(pts, pts.map(() => 25)).length).toBe(4);
    expect(edgeRuns(pts).length).toBe(4);
  });

  /* The REAL case: Goose Creek "PIII - Walmart", Parcel 2 · A, the 16-point ring. Its NE corner has a
   * 0.14 ft jog (not a zero-length edge), and the old ring ran the north setback 25 ft past the east one. */
  it("the real Parcel 2 · A: the north line stops where it meets the east line", () => {
    const pts = P([[-643.2997, -1470.5517], [-38.6522, -1483.6636], [-38.5136, -1483.6677], [-34.8825, -1257.9145], [1013.8909, -1277.7159], [1014.3616, -1095.8365], [1014.4147, -749.8167], [1017.874, -214.01], [-471.9297, -184.897], [-1665.1792, -142.4190], [-1732.7091, -2352.3187], [-1741.8771, -2352.6551], [-1743.9581, -2502.265], [-1735.0136, -2502.3418], [-1738.9643, -2752.2982], [-655.9717, -2780.4464]]);
    const sb = [25, 25, 25, 10, 50, 50, 50, 25, 25, 25, 25, 25, 25, 25, 25, 25];
    const o = offsetPolygon(pts, sb);
    // The east side's setback line sits ~25 ft inside the east edge (x ≈ -35 → about -60); nothing may reach past it toward the edge.
    const eastLineX = Math.max(...o.filter((p) => p.y < -1400).map((p) => p.x));
    expect(eastLineX).toBeLessThan(-55);
    // and no ring edge runs backwards along a parcel edge (the hook): the ring never revisits the same x twice at the top.
    const top = o.filter((p) => p.y < -1440 && p.y > -1500);
    expect(top.length).toBeLessThanOrEqual(2);
  });
});
