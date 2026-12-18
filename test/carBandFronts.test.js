/* constraint #72 (owner 2026-12-18): a car stall has no painted line across its open front, on a single row as well as a double row. carBandFronts is the one
 * answer the stall striping and the field outline both read. */
import { describe, it, expect } from "vitest";
import { carStalls, carBandFronts } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { rectOutlineCutSegments } from "../src/workspaces/site-planner/lib/roadNetwork.js";

const S = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90 };
const at = (h, o = {}) => { const s = { ...S, ...o }; const cs = carStalls(300, h, s); return { cs, fr: carBandFronts(cs, s.flipDepth) }; };

describe("carBandFronts", () => {
  it("a double-loaded module: both rows front on the aisle between them", () => {
    expect(at(60).fr).toEqual(["bottom", "top"]);
  });
  it("a single-row field fronts on the drive side (bottom), or the top when flipped to hug a building", () => {
    expect(at(18).fr).toEqual(["bottom"]);
    expect(at(18, { flipDepth: true }).fr).toEqual(["top"]);
  });
  it("the leftover row past a module backs onto the module's last row and fronts out of the field", () => {
    const { cs, fr } = at(78);
    expect(cs.bands).toHaveLength(3);
    expect(fr).toEqual(["bottom", "top", "bottom"]);
    expect(cs.bands[2].y + cs.bands[2].depth).toBeCloseTo(78, 6);
  });
  it("flipped, the leftover row is at the top and fronts up", () => {
    const { cs, fr } = at(78, { flipDepth: true });
    const lone = cs.bands.findIndex((b) => Math.abs(b.y) < 1e-6);
    expect(fr[lone]).toBe("top");
    expect(fr.filter((f) => f === "top").length + fr.filter((f) => f === "bottom").length).toBe(3);
  });
  it("angled stalls follow the same rule", () => {
    expect(at(18, { parkAngle: 60 }).fr).toEqual(["bottom"]);
    expect(at(80, { parkAngle: 45 }).fr.slice(0, 2)).toEqual(["bottom", "top"]);
  });
  it("two modules: every row fronts on its own aisle", () => {
    expect(at(120).fr).toEqual(["bottom", "top", "bottom", "top"]);
  });
});

describe("rectOutlineCutSegments edges mask", () => {
  const el = { cx: 50, cy: 20, w: 100, h: 18, rot: 17 };
  const len = (segs) => segs.reduce((s, sg) => s + sg.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - sg[i].x, q.y - sg[i].y), 0), 0);
  it("all four by default; an open front drops exactly that edge", () => {
    expect(len(rectOutlineCutSegments(el, []))).toBeCloseTo(2 * (100 + 18), 6);
    expect(len(rectOutlineCutSegments(el, [], undefined, [true, true, false, true]))).toBeCloseTo(100 + 2 * 18, 6);
  });
});
