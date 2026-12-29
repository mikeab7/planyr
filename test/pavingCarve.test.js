import { describe, it, expect } from "vitest";
import { pavingCarveOf, pavingOutlineOf } from "../src/workspaces/site-planner/lib/pavingCarve.js";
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

/* Owner 2026-12-22: the selection outline traces AROUND the bump-out "all the way back to the edge", the court's own corner still shows. */
describe("pavingOutlineOf — the selection outline of a court over a bump-out", () => {
  const rotP = (p, d) => { const r = (d * Math.PI) / 180; return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) }; };
  const ringArea = (r) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p.x * q.y - q.x * p.y; }, 0) / 2);
  // host 400×200; a 140-deep court on `side`, `past` ft beyond both building corners, plus bump-outs at `signs`
  const scene = (side, signs, rot = 0, past = 0, dims = {}) => {
    const host = { ...bldg, rot }, horiz = side === "top" || side === "bottom", out = side === "top" || side === "left" ? -1 : 1;
    const loc = horiz ? { x: 0, y: out * 170 } : { x: out * 270, y: 0 }, c = rotP(loc, rot), len = (horiz ? 400 : 200) + 2 * past;
    const ct = { id: "c", type: "paving", cx: c.x, cy: c.y, rot, w: horiz ? len : 140, h: horiz ? 140 : len };
    const bumps = signs.map((sign) => ({ id: `d${sign}`, type: "building", attachedTo: "b", rot, dogEar: { side, sign }, ...dogEarGeom(host, { side, sign, ...dims }) }));
    return { ct, els: [host, ...bumps, ct] };
  };
  const SIDES = ["top", "bottom", "left", "right"], ROTS = [0, 1.7, 33, 90, 180, 271.3, 315];

  it("a flush corner bump-out adds exactly three points, on every wall, end and rotation", () => {
    for (const side of SIDES) for (const sign of [-1, 1]) for (const rot of ROTS) {
      const { ct, els } = scene(side, [sign], rot), o = pavingOutlineOf(ct, els), at = `${side} ${sign} ${rot}`;
      expect(o, at).not.toBeNull();
      expect(o.rings.length, at).toBe(1);
      expect(o.rings[0].length, at).toBe(6);
      expect(o.turns.length, at).toBe(3);
      expect(ringArea(o.rings[0]) / (ct.w * ct.h - 55 * 60), at).toBeCloseTo(1, 3);
    }
  });
  it("bump-outs at both ends trace both; a court reaching past the bump-out goes down its outside too", () => {
    for (const side of SIDES) for (const rot of ROTS) {
      expect(pavingOutlineOf(...Object.values(scene(side, [-1, 1], rot))).turns.length).toBe(6);
      const past = pavingOutlineOf(...Object.values(scene(side, [-1], rot, 80)));
      expect(past.rings[0].length).toBe(8);
      expect(past.turns.length).toBe(4);
    }
  });
  it("a court end a hair off the bump-out's face never traces a sliver", () => {
    for (const past of [-1, -0.3, 0.02, 0.3, 1.5]) for (const rot of ROTS) expect(pavingOutlineOf(...Object.values(scene("top", [-1], rot, past))).rings[0].length).toBe(6);
  });
  it("a court end only a foot over the bump-out's inner face is still traced (a shallow overlap is real)", () => {
    const { ct, els } = scene("top", [-1], 0, -54);
    expect(pavingOutlineOf(ct, els).turns.length).toBe(3);
  });
  it("mid-wall bump, full-depth bump and a building standing inside the paving", () => {
    const { ct, els } = scene("top", []);
    const mid = { id: "m", type: "building", cx: 10, cy: -130, w: 60, h: 60, rot: 0 };
    expect(pavingOutlineOf(ct, [...els, mid]).turns.length).toBe(4);
    expect(pavingOutlineOf(ct, [...els, { ...mid, cy: -170, h: 140 }]).rings.length).toBe(2);   // splits the court in two
    expect(pavingOutlineOf(ct, [...els, { ...mid, cy: -170 }]).rings.length).toBe(2);           // outer edge + the hole
    expect(pavingOutlineOf(ct, [...els, { ...mid, cy: -170, w: 900, h: 400 }])).toBeNull();     // all of it covered: keep the plain outline
  });
  it("the side grip rides the part of the side that still shows", () => {
    const { ct, els } = scene("top", [-1]);
    const m = pavingOutlineOf(ct, els).edgeMid(-1, 0);
    expect(m.x).toBeCloseTo(-200, 1);
    expect(m.y).toBeCloseTo((-240 + -160) / 2, 1);
    expect(pavingOutlineOf(ct, els).edgeMid(1, 0).y).toBeCloseTo(-170, 1);
  });
  it("follows the bump-out growing, shrinking, going and coming back (nothing stored)", () => {
    for (const [along, proj] of [[100, 90], [20, 10]]) {
      const { ct, els } = scene("top", [1], 33, 0, { along, proj });
      expect(ringArea(pavingOutlineOf(ct, els).rings[0]) / (ct.w * ct.h - along * proj)).toBeCloseTo(1, 3);
    }
    const { ct, els } = scene("top", [1]);
    expect(pavingOutlineOf(ct, els.filter((e) => !e.dogEar))).toBeNull();
    expect(pavingOutlineOf(ct, els)).not.toBeNull();
    expect(pavingOutlineOf(ct, els)).toBe(pavingOutlineOf(ct, els));   // a pan or zoom reuses the answer
  });
  it("is null with no bump-out in the way, and for anything that is not paving", () => {
    const { ct, els } = scene("top", []);
    expect(pavingOutlineOf(ct, els)).toBeNull();
    expect(pavingOutlineOf({ ...ct, type: "trailer" }, scene("top", [1]).els)).toBeNull();
  });
});
