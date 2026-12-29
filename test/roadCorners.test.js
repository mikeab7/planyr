/* Constraint #91 (owner, 2026-12-29: "go back to the drawing board on how you draw these") — how a pavement corner is rounded, how its one curb line finishes at a lot, and how
 * heavy that line is. The sweeps through the real pipeline are test/driveEntry.test.js and test/junctionLinework.test.js; these are the pieces on their own. */
import { describe, it, expect } from "vitest";
import { cornerPatches, finishCurbs, growRing } from "../src/workspaces/site-planner/lib/roadCorners.js";
import { curbLine } from "../src/workspaces/site-planner/lib/exportStyle.js";
import { clipPolylineOutside, resetRoadNetworkCaches } from "../src/workspaces/site-planner/lib/roadNetwork.js";

const P = (x, y) => ({ x, y });
const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
const through = [P(-200, 0), P(200, 0), P(200, 30), P(-200, 30)], side = [P(-12, -200), P(12, -200), P(12, 5), P(-12, 5)];

describe("cornerPatches", () => {
  it("fills a square corner with the true circle: tangent to both edges, the right area", () => {
    const [ring] = cornerPatches([through, side], [{ at: P(12, 0), R: 20, reach: 20 }]);
    const arc = ring.filter((p) => Math.abs(Math.hypot(p.x - 32, p.y + 20) - 20) < 0.02);
    expect(arc.length).toBeGreaterThan(12);
    expect(Math.min(...arc.map((p) => p.x))).toBeLessThan(12.6); expect(Math.max(...arc.map((p) => p.y))).toBeGreaterThan(-0.6);
    const outside = ring.filter((p) => p.x > 12.001 && p.y < -0.001);
    expect(outside.every((p) => Math.hypot(p.x - 32, p.y + 20) > 19.97)).toBe(true);        // never past the circle, so nothing sticks out
  });
  it("only the corner asked for, and nothing for a radius of nothing or a corner that is not there", () => {
    expect(cornerPatches([through, side], [{ at: P(12, 0), R: 0, reach: 20 }])).toEqual([]);
    expect(cornerPatches([through], [{ at: P(12, 0), R: 20, reach: 20 }])).toEqual([]);
    expect(cornerPatches([], [{ at: P(0, 0), R: 5, reach: 5 }])).toEqual([]);
    const both = cornerPatches([through, side], [{ at: P(12, 0), R: 20, reach: 20 }, { at: P(-12, 0), R: 10, reach: 10 }]);
    expect(area(both[0])).toBeGreaterThan(area(both[1]));
  });
  it("growRing moves a lot's outline out to the middle of its own curb, square corners kept", () => {
    expect(area(growRing(through, 0.25))).toBeCloseTo(400.5 * 30.5, 1);
    expect(growRing(through, 0)).toBe(through);
  });
});

describe("finishCurbs — the end of a heavy curb line at a lot", () => {
  // the lot is above y = 0 (its edge is y = 0); the mouth is x −12…12
  const seam = [{ a: P(-32, 0), b: P(12, 0) }];
  const straight = [P(12, 0), P(12, -60)], round = [...Array.from({ length: 37 }, (_, k) => { const a = (k * 2.5 * Math.PI) / 180; return P(-32 + 20 * Math.sin(a), -20 + 20 * Math.cos(a)); }), P(-12, -60)];
  for (const hw of [0.25, 1, 2.5]) it(`half-width ${hw} ft: nothing is drawn inside the lot, and the line stops clear of it`, () => {
    const { lines, ends } = finishCurbs([straight, round], seam, hw);
    expect(ends.length).toBe(2);
    for (const r of ends) for (const p of r) expect(p.y).toBeLessThan(1e-6);
    for (const l of lines) expect(-l[0].y).toBeGreaterThan(hw);                             // the round cap of the stroke stays outside too
    expect(Math.min(...ends[0].map((p) => Math.abs(p.y)))).toBeLessThan(1e-6);              // and the shape reaches the lot
  });
  it("a curb arriving along the edge tapers to the lot's own curb; one arriving square keeps its width", () => {
    const { ends } = finishCurbs([straight, round], seam, 2);
    const nearTip = ends[1].filter((p) => p.x < -31), square = ends[0].filter((p) => p.y > -0.01).map((p) => p.x);
    expect(Math.max(...nearTip.map((p) => -p.y))).toBeLessThan(0.7);
    expect(Math.max(...square) - Math.min(...square)).toBeCloseTo(4, 1);
  });
  it("both ends of one line, a line drawn the other way round, and a line that is not at a lot", () => {
    expect(finishCurbs([straight.slice().reverse()], seam, 1).ends.length).toBe(1);
    expect(finishCurbs([[P(12, 0), P(12, -60), P(12, -120)]], [...seam, { a: P(12, -120), b: P(40, -120) }], 1).ends.length).toBe(2);
    const away = [[P(100, -10), P(100, -60)]];
    expect(finishCurbs(away, seam, 1)).toEqual({ lines: away, ends: [] });
    expect(finishCurbs(away, [], 1)).toEqual({ lines: away, ends: [] });
  });
});

describe("curbLine — one weight, screen and paper", () => {
  it("on screen: true width, with a floor", () => {
    expect(curbLine(0.5, 10, null)).toEqual({ w: 5, ft: 0.5 });
    expect(curbLine(0.5, 0.5, { ppf: 0.5, k: 1, sheet: false }).w).toBe(0.75);
  });
  it("on paper: the same whatever zoom the plan was exported at", () => {
    const at = (view) => curbLine(0.5, view, { ppf: 0.4, k: view / 0.4, sheet: true });
    expect(at(0.3)).toEqual(at(8));
    expect(at(1).ft).toBeCloseTo(0.75 / 0.4, 6);        // the screen's own look: three quarters of a px at the sheet's scale
    expect(curbLine(0.5, 1, { ppf: 0.4, k: 1, sheet: true }, 2).w).toBe(2);
  });
});

/* Dragging a lot asked Clipper about every stall row against the whole road network's outline, each frame; a line the pavement never comes near is answered by one look. */
describe("clipPolylineOutside answers the easy lines without a clip, and the same", () => {
  const ring = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 40 }, { x: 0, y: 40 }];
  const total = (ls) => ls.reduce((t, l) => t + l.slice(1).reduce((u, p, i) => u + Math.hypot(p.x - l[i].x, p.y - l[i].y), 0), 0);
  const ask = (a, b) => { resetRoadNetworkCaches(); return total(clipPolylineOutside([{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }], [ring])); };
  it("in the notch: whole · under the pavement: gone · crossing: cut · both sides of the notch", () => {
    expect(ask([10, 60], [50, 90])).toBeCloseTo(50, 3);
    expect(ask([10, 10], [90, 30])).toBe(0);
    expect(ask([80, 50], [80, 130])).toBeCloseTo(30, 1);
    expect(ask([-20, 20], [120, 20])).toBeCloseTo(40, 1);
    expect(ask([20, 70], [130, 70])).toBeCloseTo(70, 1);
  });
});
