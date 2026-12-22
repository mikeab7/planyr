// A road's control-point dots sit ON the drawn centerline, and dragging a dot moves the stored corner so
// the drawn curve passes under the pointer (owner report 2026-12-22, Goose Creek boulevard: "they're
// like not in the center line of the road"). lib/roadHandlePoints.js.
import { describe, it, expect } from "vitest";
import { nearestOnPolyline, roadHandlePoint, roadHandlePoints, cornerForHandle } from "../src/workspaces/site-planner/lib/roadHandlePoints.js";
import { roadCenterline } from "../src/workspaces/site-planner/lib/roadGeometry.js";

const arc = (R) => (pts) => roadCenterline(pts, pts.map((_, i) => (i === 0 || i === pts.length - 1 ? {} : { treatment: "arc", radius: R })), { defaultRadius: R });
const deg = (d) => (d * Math.PI) / 180;
const bend = (d, L = 1000) => [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L + L * Math.cos(deg(d)), y: L * Math.sin(deg(d)) }];

describe("roadHandlePoint", () => {
  it("on an 800 ft curve the dot is the middle of the curve, inside the corner by R(sec(θ/2) − 1)", () => {
    const P = bend(30);
    const dense = arc(800)(P);
    const h = roadHandlePoint(P, 1, dense);
    const expectIn = 800 * (1 / Math.cos(deg(15)) - 1); // ≈ 28.2 ft
    expect(Math.hypot(h.x - P[1].x, h.y - P[1].y)).toBeGreaterThan(expectIn - 0.1);
    expect(Math.hypot(h.x - P[1].x, h.y - P[1].y)).toBeLessThan(expectIn + 1.5); // the drawn line is a fine polyline, a hair inside the true arc
    expect(nearestOnPolyline(dense, h).d).toBeLessThan(0.01); // it is ON the drawn line
  });
  it("a tight (25 ft) corner's dot is almost at the corner, and a straight-through point is exactly on it", () => {
    const P = bend(30);
    const h = roadHandlePoint(P, 1, arc(25)(P));
    expect(Math.hypot(h.x - P[1].x, h.y - P[1].y)).toBeLessThan(1);
    const S = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 1000, y: 0 }];
    expect(roadHandlePoint(S, 1, arc(800)(S))).toEqual({ x: 500, y: 0 });
  });
  it("end points stay where they are stored", () => {
    const P = bend(30);
    const all = roadHandlePoints(P, arc(800)(P));
    expect(all[0]).toEqual(P[0]);
    expect(all[2]).toEqual(P[2]);
  });
});

describe("cornerForHandle — drag the dot, the curve follows the pointer", () => {
  it("round trip: asking for the dot where it already is leaves the corner where it is (no jump)", () => {
    const P = bend(30);
    const dense = arc(800)(P);
    const h = roadHandlePoint(P, 1, dense);
    const V = cornerForHandle(P, 1, h, arc(800));
    expect(Math.hypot(V.x - P[1].x, V.y - P[1].y)).toBeLessThan(0.1);
  });
  it("after the drag the drawn curve passes through the drop point (tight, gentle and two close bends)", () => {
    const cases = [
      { P: bend(30), idx: 1, R: 800, drop: { x: 1010, y: 40 } },
      { P: bend(8), idx: 1, R: 800, drop: { x: 980, y: 25 } },
      { P: bend(60, 400), idx: 1, R: 25, drop: { x: 380, y: 30 } },
      { P: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 900, y: 60 }, { x: 1600, y: 300 }], idx: 2, R: 800, drop: { x: 905, y: 40 } },
    ];
    for (const c of cases) {
      const V = cornerForHandle(c.P, c.idx, c.drop, arc(c.R));
      const Q = c.P.map((p, i) => (i === c.idx ? V : p));
      const h = roadHandlePoint(Q, c.idx, arc(c.R)(Q));
      expect(Math.hypot(h.x - c.drop.x, h.y - c.drop.y), JSON.stringify(c.drop)).toBeLessThan(0.5);
    }
  });
  it("an end point goes exactly where it is dropped", () => {
    expect(cornerForHandle(bend(30), 2, { x: 5, y: 6 }, arc(800))).toEqual({ x: 5, y: 6 });
  });
});
