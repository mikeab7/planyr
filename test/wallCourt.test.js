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

import { detachBeyondRemovedWallCourts } from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { wallKidExtent, extentFieldsFor, flushKidBoxFor } from "../src/workspaces/site-planner/lib/dogEar.js";

describe("owner 2026-12-16 — deleting an end-wall court frees what stood outside it", () => {
  for (const rot of [0, 30]) for (const side of ["top", "bottom", "left", "right"]) {
    it(`rot ${rot}, ${side}: the trailer and buffer beyond the court lose their tie to the building and keep their geometry; the walk inboard stays tied`, () => {
      const b = B(rot);
      const walk = box(b, side, 0, 5, { id: "w", type: "sidewalk", sidewalkSide: side });
      const court = box(b, side, 5, 135, { id: "c", type: "paving", wallCourt: true, stackSide: side });
      const tr = box(b, side, 140, 50, { id: "t", type: "trailer", wallTrailer: true, stackSide: side, alongLen: 300, alongAnchor: -1, alongOff: 0 });
      const buf = box(b, side, 190, 15, { id: "f", type: "landscape", buffer: true, stackSide: side });
      const out = detachBeyondRemovedWallCourts([b, walk, court, tr, buf], ["c"]);
      const t = get(out, "t"), f = get(out, "f"), w = get(out, "w");
      for (const x of [t, f]) {
        expect(x.attachedTo).toBeUndefined(); expect(x.stackSide).toBeUndefined();
        expect(x.wallTrailer).toBeUndefined(); expect(x.alongLen).toBeUndefined();
      }
      expect(t.cx).toBe(tr.cx); expect(t.cy).toBe(tr.cy); expect(t.w).toBe(tr.w); expect(t.h).toBe(tr.h); expect(t.cfg).toBe(tr.cfg);
      expect(w.attachedTo).toBe("b");
      // and the pack then leaves them alone (nothing on the wall pulls them in)
      const packed = repackFlushLayers(out.filter((x) => x.id !== "c"), b, side);
      expect(get(packed, "t").cx).toBe(tr.cx); expect(get(packed, "t").cy).toBe(tr.cy);
    });
  }
  it("deleting anything else (or a dock court) changes nothing here", () => {
    const b = B(), tr = box(b, "right", 0, 50, { id: "t", type: "trailer", wallTrailer: true });
    const arr = [b, tr];
    expect(detachBeyondRemovedWallCourts(arr, ["t"])).toBe(arr);
    expect(detachBeyondRemovedWallCourts(arr, ["nope"])).toBe(arr);
  });
});

describe("owner 2026-12-16 — an end-wall trailer / court / road may be dragged PAST the building's corner", () => {
  const span = { run: 200, alongShift: 0 };
  it("a run longer than the wall, held at the start end, is stored and resolved as is (grow AND shrink back)", () => {
    const k = extentFieldsFor({ run: 320, alongShift: -100 + 160 }, span, { beyond: true });
    expect(k).toEqual({ alongLen: 320, alongAnchor: 0, alongOff: 60, alongPast: true });
    expect(wallKidExtent(k, span, { beyond: true })).toEqual({ run: 320, alongShift: 60 });
    // the same keys on a strip (no `beyond`) are still clamped to the wall
    expect(wallKidExtent(k, span).run).toBe(200);
    // …and WITHOUT the drag's `alongPast` stamp (a host that shrank under a stored length) the old clamp holds
    expect(wallKidExtent({ ...k, alongPast: undefined }, span, { beyond: true }).run).toBe(200);
    // shrinking back inside the wall works as before
    const s = extentFieldsFor({ run: 150, alongShift: -25 }, span, { beyond: true });
    expect(wallKidExtent(s, span, { beyond: true })).toEqual({ run: 150, alongShift: -25 });
    // dragged back to exactly the wall: stores nothing (tracks the wall again)
    expect(extentFieldsFor({ run: 200, alongShift: 0 }, span, { beyond: true })).toEqual({ alongLen: undefined, alongAnchor: undefined, alongOff: undefined, alongPast: undefined });
  });
  it("past BOTH corners (a centred offset) keeps its position", () => {
    const k = extentFieldsFor({ run: 400, alongShift: 30 }, span, { beyond: true });
    expect(wallKidExtent(k, span, { beyond: true })).toEqual({ run: 400, alongShift: 30 });
  });
  for (const side of ["top", "right"]) it(`${side}: the flush box of a wall trailer runs past the building's corner`, () => {
    const b = B(), tr = box(b, side, 0, 50, { id: "t", type: "trailer", wallTrailer: true });
    const wall = side === "top" ? b.w : b.h;
    const box2 = flushKidBoxFor(b, side, [], { ...tr, alongLen: wall + 150, alongAnchor: -1, alongOff: 0, alongPast: true });
    expect(side === "top" ? box2.dimBX : box2.dimBY).toBeCloseTo(wall + 150, 6);
  });
});

describe("owner 2026-12-16 — a dock court dragged past ONE corner grows from that end only", () => {
  it("a zone tracking a chain span wider than the wall keeps the chain's centre (no re-centring on the wall)", async () => {
    const { layoutZoneByKind } = await import("../src/workspaces/site-planner/lib/dockZones.js");
    const b = { cx: 0, cy: 0, w: 1200, h: 300, rot: 0 };
    // the court's resolved span: 1308 long, centre +54 (held at the start end -600, grown out past +600)
    const g = layoutZoneByKind(b, "bottom", 0, [135], ["strip"], { along: 1308, alongShift: 54, alongs: [null], anchors: [0], offs: [0] });
    expect(g.w).toBe(1308);
    expect(g.cx - g.w / 2).toBeCloseTo(-600, 6);
    // a chain span that fits the wall is laid exactly as before
    const f = layoutZoneByKind(b, "bottom", 0, [135], ["strip"], { along: 1000, alongShift: 50, alongs: [null], anchors: [0], offs: [0] });
    expect([f.w, f.cx]).toEqual([1000, 50]);
  });
});

describe("owner 2026-12-16 (Goose Creek Walmart) — an end-wall truck court carrying SIDE-PARKING tags still keeps its dragged run", () => {
  it("the load heal drops the side-parking tags and leaves a past-the-corner run alone", async () => {
    const { normalizeBondedChildren } = await import("../src/workspaces/site-planner/lib/siteModel.js");
    // the owner's building (cross-dock, 1885 × 640 at ~358.9°) and his right-wall court, as saved, but already at its dragged run
    const b = { id: "B", type: "building", cx: 0, cy: 0, w: 1885, h: 640, rot: 0, dock: "cross" };
    const court = { id: "C", type: "paving", attachedTo: "B", wallCourt: true, stackSide: "right", alongLen: 761, alongAnchor: 0, alongOff: 60.5, alongPast: true,
      sideParkSide: "right", sideParkPiece: 0, cx: 1885 / 2 + 5 + 42.5, cy: 60.5, w: 85, h: 761, rot: 0 };
    const walk = { id: "S", type: "sidewalk", attachedTo: "B", sidewalkSide: "right", cx: 1885 / 2 + 2.5, cy: 0, w: 5, h: 640, rot: 0 };
    const heals = [];
    const out = normalizeBondedChildren([b, walk, court], (h) => heals.push(h.kind));
    const c = out.find((e) => e.id === "C");
    expect(c.sideParkSide).toBeUndefined();
    expect(c.sideParkPiece).toBeUndefined();
    expect(c.h).toBe(761);
    expect(c.cy).toBeCloseTo(60.5, 6);
    expect(heals).toContain("flush-layer-park-tags");
  });
});
