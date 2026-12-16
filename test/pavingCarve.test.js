import { describe, it, expect } from "vitest";
import { pavingCarveOf } from "../src/workspaces/site-planner/lib/pavingCarve.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { dogEarGeom } from "../src/workspaces/site-planner/lib/dogEar.js";

const bldg = { id: "b", type: "building", cx: 0, cy: 0, w: 400, h: 200, rot: 0 };
const bump = (rot = 0) => ({ id: "d", type: "building", attachedTo: "b", dogEar: { side: "top", sign: -1 }, ...dogEarGeom({ ...bldg, rot }, { side: "top", sign: -1 }) });
// a court on the top wall dragged 100 ft past the left corner, over the 55x60 bump
const court = { id: "c", type: "paving", wallCourt: { side: "top" }, cx: -50, cy: -100 - 70, w: 500, h: 140, rot: 0 };

describe("pavingCarve", () => {
  it("cuts the bump-out footprint out of a court reaching over it", () => {
    const cv = pavingCarveOf(court, [bldg, bump(), court]);
    expect(cv).not.toBeNull();
    expect(cv.area).toBeCloseTo(55 * 60, 0);
  });
  it("is null when the court only touches the host wall", () => {
    expect(pavingCarveOf({ ...court, cx: 0, w: 400 }, [bldg, { ...court, id: "x" }])).toBeNull();
  });
  it("follows the bump-out when it grows or shrinks (derived, not stored)", () => {
    const big = { ...bump(), ...dogEarGeom(bldg, { side: "top", sign: -1, along: 100, proj: 90 }) };
    expect(pavingCarveOf(court, [bldg, big]).area).toBeCloseTo(100 * 90, 0);
    expect(pavingCarveOf(court, [bldg])).toBeNull();
  });
  it("works at every rotation", () => {
    for (const rot of [0, 33, 90, 180, 270]) {
      const h = { ...bldg, rot }, d = { ...bump(rot), ...dogEarGeom(h, { side: "top", sign: -1 }), rot };
      const r = (rot * Math.PI) / 180, loc = { x: -50, y: -170 };
      const cc = { ...court, cx: loc.x * Math.cos(r) - loc.y * Math.sin(r), cy: loc.x * Math.sin(r) + loc.y * Math.cos(r), rot };
      expect(pavingCarveOf(cc, [h, d]).area).toBeCloseTo(55 * 60, 0);
    }
  });
  it("two bump-outs are both cut", () => {
    const d2 = { ...bump(), id: "d2", dogEar: { side: "top", sign: 1 }, ...dogEarGeom(bldg, { side: "top", sign: 1 }) };
    const wide = { ...court, cx: 0, w: 600 };
    expect(pavingCarveOf(wide, [bldg, bump(), d2]).area).toBeCloseTo(2 * 55 * 60, 0);
  });
  it("the Yield counts the court less the bump-out, bump-out once as building", () => {
    const withB = siteMetrics([bldg, bump(), court], [], [], {});
    const without = siteMetrics([bldg, { ...bump(), x: 1, cx: 9999 }, court], [], [], {});
    expect(without.paving - withB.paving).toBeCloseTo(55 * 60, 0);
  });
});

describe("pavingCarve slivers", () => {
  it("a flush court beside a bump-out at 315° (rounding sliver) is not a carve", () => {
    const els = [{ id: "e1", type: "building", cx: -557.14, cy: -227.14, w: 1200, h: 400, rot: 315 }, { id: "e2", type: "paving", cx: -348.54349954996854, cy: -57.43437251522862, w: 1145, h: 135, rot: 315 }, { id: "e3", type: "building", cx: -799.3240725563925, cy: 340.3131919022045, w: 55, h: 60, rot: 315 }];
    expect(pavingCarveOf(els[1], els)).toBeNull();
  });
});
