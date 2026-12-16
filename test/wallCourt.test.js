/* 2026-12-16 — a TRUCK COURT on a rear / end wall (a non-dock wall): a flush paving layer tagged `wallCourt` that packs against the wall
 * (past any sidewalk / parking) and AHEAD of trailer parking / buffer / road, which move outward by its depth. Pure geometry, every wall
 * and a rotated building, grow AND shrink, remove. */
import { describe, it, expect } from "vitest";
import { repackFlushLayers } from "../src/workspaces/site-planner/lib/dogEar.js";
import { isWallCourt, isSideParkPad, ownedFlushKid, relayoutWallKids } from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { orphanWallPads } from "../src/workspaces/site-planner/lib/siteModel.js";
import { elementSubject } from "../src/workspaces/site-planner/lib/annotationExtract.js";

const SIDE_N = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const rot2 = (x, y, d) => { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };
const B = (rot = 0) => ({ id: "b", type: "building", cx: 500, cy: 400, w: 600, h: 200, rot });
// a box `depth` thick whose near face is `gap` from the wall, on `side` of b (host-aligned)
function box(b, side, gap, depth, extra) {
  const [nx, ny] = SIDE_N[side], isH = ny !== 0, half = (isH ? b.h : b.w) / 2, perp = half + gap + depth / 2;
  const off = rot2(nx * perp, ny * perp, b.rot);
  return { id: extra.id, attachedTo: b.id, cx: b.cx + off.x, cy: b.cy + off.y, w: isH ? 400 : depth, h: isH ? depth : 400, rot: b.rot, ...extra };
}
const perpOf = (b, side, x) => { const l = rot2(x.cx - b.cx, x.cy - b.cy, -b.rot), [nx, ny] = SIDE_N[side]; return ny !== 0 ? ny * l.y : nx * l.x; };
const get = (a, id) => a.find((x) => x.id === id);

for (const rot of [0, 30, 90]) for (const side of ["top", "bottom", "left", "right"]) {
  describe(`rot ${rot}, ${side} wall`, () => {
    const b = B(rot), half = (side === "top" || side === "bottom" ? b.h : b.w) / 2;
    // a court dropped at the wall face sorts first; trailer + buffer were already packed against the wall
    const stack = () => [
      b,
      box(b, side, 0, 50, { id: "t", type: "trailer", wallTrailer: true }),
      box(b, side, 50, 15, { id: "f", type: "landscape", buffer: true }),
      box(b, side, -135 / 2 + 0, 135, { id: "c", type: "paving", wallCourt: true }),   // centre at the wall face → ahead of all
    ];
    it("the court packs against the wall and the trailer and buffer move out by its depth, keeping their order", () => {
      const a = repackFlushLayers(stack(), b, side);
      expect(perpOf(b, side, get(a, "c"))).toBeCloseTo(half + 135 / 2, 4);
      expect(perpOf(b, side, get(a, "t"))).toBeCloseTo(half + 135 + 25, 4);
      expect(perpOf(b, side, get(a, "f"))).toBeCloseTo(half + 135 + 50 + 7.5, 4);
    });
    it("shrinking the court pulls everything outside it back in; growing pushes it out", () => {
      let a = repackFlushLayers(stack(), b, side);
      const resize = (d) => a.map((x) => (x.id !== "c" ? x : { ...x, ...(side === "top" || side === "bottom" ? { h: d } : { w: d }) }));
      a = repackFlushLayers(resize(100), b, side);
      expect(perpOf(b, side, get(a, "t"))).toBeCloseTo(half + 100 + 25, 4);
      a = repackFlushLayers(resize(200), b, side);
      expect(perpOf(b, side, get(a, "t"))).toBeCloseTo(half + 200 + 25, 4);
      expect(perpOf(b, side, get(a, "c"))).toBeCloseTo(half + 100, 4);
    });
    it("removing the court closes the gap (trailer back against the wall)", () => {
      const a = repackFlushLayers(repackFlushLayers(stack(), b, side).filter((x) => x.id !== "c"), b, side);
      expect(perpOf(b, side, get(a, "t"))).toBeCloseTo(half + 25, 4);
    });
  });
}

describe("a wall court is its own kind of thing", () => {
  const b = B(), c = { id: "c", type: "paving", wallCourt: true, attachedTo: "b", cx: 500, cy: 567.5, w: 400, h: 135, rot: 0 };
  it("is a wall court, an owned flush kid, never a side-parking pad, and never an orphan pad the load heal would retag as parking", () => {
    expect(isWallCourt(c)).toBe(true);
    expect(ownedFlushKid(c, b)).toBe(true);
    expect(isSideParkPad(c, b)).toBe(false);
    expect(orphanWallPads([b, c])).toEqual([]);
  });
  it("is named Truck court in the editable PDF, and a relayout of the wall leaves it where it is (nothing moves)", () => {
    expect(elementSubject(c)).toBe("Truck court");
    const out = relayoutWallKids([b, c], b);
    expect(out[1].cy).toBeCloseTo(c.cy, 6); expect(out[1].h).toBeCloseTo(135, 6);
  });
});
