/* Owner, 2026-12-18 — a divided road's MEDIAN rounds out at each end and is held by a curb line (lib/medianNose.js).
 * The shape is the median band cut to the road's decoration domain, opened by its half-width: half-circle noses whose tips sit on
 * the old square cut. Checked both ends, a junction opening (both pieces, both noses), a bent road, a reversed road, a road
 * running in every direction, a short piece, a taper, and an empty domain. */
import { describe, it, expect } from "vitest";
import { roundedMedianRings, roundedMedianRingsCached } from "../src/workspaces/site-planner/lib/medianNose.js";

const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x + r[i].x) * (r[j].y - r[i].y); return Math.abs(a / 2); };
const bbox = (r) => ({ minX: Math.min(...r.map((p) => p.x)), maxX: Math.max(...r.map((p) => p.x)), minY: Math.min(...r.map((p) => p.y)), maxY: Math.max(...r.map((p) => p.y)) });
const rot = (p, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }; };
// a straight 20 ft median from x=0 to x=200, edges at y=+10 and y=-10
const L = [{ x: 0, y: 10 }, { x: 200, y: 10 }], R = [{ x: 0, y: -10 }, { x: 200, y: -10 }];
const box = (x0, x1, y0 = -50, y1 = 50) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const NOSE_LOSS = (4 - Math.PI) * 10 * 10;   // two quarter-corner losses per end = one (2r)² − πr² per end… per end: 2·(r² − πr²/4)

describe("medianNose — round ends held by a curb", () => {
  it("rounds BOTH ends of a plain median, tips on the original ends, full width along the run", () => {
    const rings = roundedMedianRings(L, R, null, 10);
    expect(rings).toHaveLength(1);
    const b = bbox(rings[0]);
    expect(b.minX).toBeCloseTo(0, 0); expect(b.maxX).toBeCloseTo(200, 0);
    expect(b.minY).toBeCloseTo(-10, 0); expect(b.maxY).toBeCloseTo(10, 0);
    expect(area(rings[0])).toBeCloseTo(4000 - NOSE_LOSS, -1);
    // the corner is gone: no outline point near (200, 10) / (0, -10)
    expect(rings[0].some((p) => Math.hypot(p.x - 200, p.y - 10) < 2)).toBe(false);
    expect(rings[0].some((p) => Math.hypot(p.x - 0, p.y + 10) < 2)).toBe(false);
  });

  it("a junction opening leaves TWO pieces, each rounded on the side facing the opening", () => {
    // decoration domain = the strip with a throat 80..120 cut out (two rings, evenodd)
    const rings = roundedMedianRings(L, R, [box(0, 80), box(120, 200)], 10);
    expect(rings).toHaveLength(2);
    const bs = rings.map(bbox).sort((a, b) => a.minX - b.minX);
    expect(bs[0].maxX).toBeCloseTo(80, 0); expect(bs[1].minX).toBeCloseTo(120, 0);
    for (const r of rings) expect(r.some((p) => Math.abs(p.x - 80) < 2 && Math.abs(Math.abs(p.y) - 10) < 0.5)).toBe(false);
    for (const r of rings) expect(r.some((p) => Math.abs(p.x - 120) < 2 && Math.abs(Math.abs(p.y) - 10) < 0.5)).toBe(false);
  });

  it("the same shape for a road drawn the other way and in every direction", () => {
    const base = area(roundedMedianRings(L, R, null, 10)[0]);
    expect(area(roundedMedianRings(R.slice().reverse(), L.slice().reverse(), null, 10)[0])).toBeCloseTo(base, -1);
    for (const deg of [30, 90, 135, 180, 270, 333]) {
      const rings = roundedMedianRings(L.map((p) => rot(p, deg)), R.map((p) => rot(p, deg)), null, 10);
      expect(rings).toHaveLength(1);
      expect(area(rings[0])).toBeCloseTo(base, -1);
    }
  });

  it("follows a bent road without breaking", () => {
    const c = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 170, y: 70 }];
    const off = (d) => [{ x: 0, y: d }, { x: 100 - d * Math.tan(Math.PI / 8), y: d }, { x: 170 - d * Math.SQRT1_2, y: 70 + d * Math.SQRT1_2 }];
    const rings = roundedMedianRings(off(8), off(-8), null, 8);
    expect(rings).toHaveLength(1);
    expect(area(rings[0])).toBeGreaterThan(16 * 190);
    void c;
  });

  it("a piece shorter than the median is wide draws nothing (no stray blob)", () => {
    expect(roundedMedianRings(L, R, [box(0, 12)], 10)).toEqual([]);
  });

  it("a taper: the median ends where it is still full width", () => {
    // full 20 ft to x=150, then narrowing to 4 ft at x=200
    const Lt = [{ x: 0, y: 10 }, { x: 150, y: 10 }, { x: 200, y: 2 }], Rt = [{ x: 0, y: -10 }, { x: 150, y: -10 }, { x: 200, y: -2 }];
    const rings = roundedMedianRings(Lt, Rt, null, 10);
    expect(rings).toHaveLength(1);
    const b = bbox(rings[0]);
    expect(b.maxX).toBeLessThan(170); expect(b.maxX).toBeGreaterThan(150);
  });

  it("nothing to draw: an empty domain, a missing edge, a hairline median", () => {
    expect(roundedMedianRings(L, R, [], 10)).toEqual([]);
    expect(roundedMedianRings(null, R, null, 10)).toEqual([]);
    expect(roundedMedianRings(L, R, null, 0.2)).toEqual([]);
  });

  it("the cached call returns the same answer object for the same inputs (a pan never recomputes it)", () => {
    const a = roundedMedianRingsCached(L, R, null, 10), b = roundedMedianRingsCached(L, R, null, 10);
    expect(a).toBe(b);
    expect(roundedMedianRingsCached(L, R, null, 9)).not.toBe(a);
  });
});
