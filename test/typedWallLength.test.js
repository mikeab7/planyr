/* Owner 2026-12-29 (Goose Creek, PII - Walmart): "it says largest allowed is [the wall] … We don't need to have a largest allowed." A length typed for
 * ANY layer on ANY wall is taken as typed, longer or shorter than the wall, and it survives a relayout, the load / save heal and a building
 * resize. Before: every dock layer was cut back to the wall, an end wall's walk / buffer snapped back on the next relayout. */
import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS as S } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import * as ops from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { zoneAlongPlacement } from "../src/workspaces/site-planner/lib/dockZones.js";
import { planTrailerRowAdd } from "../src/workspaces/site-planner/lib/wallRows.js";
import { hostAxisExtents } from "../src/workspaces/site-planner/lib/dogEar.js";
import { rot2 } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { createSiteModel } from "../src/workspaces/site-planner/lib/siteModel.js";

const heal = (arr) => createSiteModel({ id: "s", els: arr }).els;
const get = (arr, id) => arr.find((x) => x.id === id);
const at = (arr, id, side) => { const p = zoneAlongPlacement(get(arr, id), get(arr, "B"), side); return { len: Math.round(p.len), min: Math.round(p.min) + 0, max: Math.round(p.max) + 0, c: Math.round(p.center) + 0 }; };
const CASES = [];
for (const rot of [0, 33, 90, 178.543]) for (const side of ["top", "bottom", "left", "right"]) CASES.push([rot, side]);

/* A dock wall: court → trailer → buffer, plus a repeat trailer row. */
function dock(rot, side, w = 600, h = 400) {
  const horiz = side === "top" || side === "bottom";
  const b = { id: "B", type: "building", cx: 500, cy: -300, w, h, rot, dock: "single", dockAxis: horiz ? "x" : "y", dockSide: side };
  let arr = [b];
  for (let i = 0; i < 2; i++) arr = [...arr, { ...ops.buildNextZoneIn(arr, b, side, S), id: ["court", "row1"][i] }].map((z) => (z.forCourt ? { ...z, forCourt: "court", prevZone: "court" } : z));
  const add = planTrailerRowAdd(ops.dockChainOnSide(arr, b, side), { standardDepth: 50, trailerW: 12, side, ctx: ops.wallExtentCtx(arr, b, side) });
  arr = [...arr, { id: "row2", attachedTo: "B", cx: 0, cy: 0, w: 1, h: 1, ...add.fields }];
  arr = [...arr, { ...ops.makeChainZoneIn(b, side, "buffer", get(arr, "row2"), S), id: "buf" }];
  return { b, arr: ops.relayoutSideIn(arr, b, side, S), wall: horiz ? w : h };
}
const typeDock = (arr, b, side, id, len) => ops.setDockLayerLengthIn(arr, get(arr, id), b, side, len, S);

describe("dock walls: a typed length is taken as typed", () => {
  it.each(CASES)("rot %s · %s wall: every layer, longer and shorter, through relayout and the load heal", (rot, side) => {
    for (const id of ["court", "row1", "row2", "buf"]) {
      const { b, arr, wall } = dock(rot, side);
      for (const len of [wall + 90, wall - 250, wall + 3, wall + 700, 1]) {
        const out = typeDock(arr, b, side, id, len);
        expect(at(out, id, side), `${id} ${len}`).toMatchObject({ len, c: 0 });
        expect(at(ops.relayoutSideIn(out, b, side, S), id, side).len).toBe(len);
        const healed = heal(out);
        expect(at(healed, id, side), `${id} ${len} after the load heal`).toMatchObject({ len, c: 0 });
        expect(at(heal(healed), id, side).len).toBe(len);
      }
      const back = typeDock(typeDock(arr, b, side, id, wall + 90), b, side, id, wall);      // its default length again
      expect(get(back, id).alongLen, `${id} tracks again`).toBeUndefined();
      expect(get(back, id).alongPast).toBeUndefined();
    }
  });
  it("the court's length carries every row that tracks it; a row's own length leaves its neighbours alone", () => {
    const { b, arr, wall } = dock(0, "bottom");
    const c = typeDock(arr, b, "bottom", "court", wall + 90);
    for (const id of ["row1", "row2", "buf"]) expect(at(c, id, "bottom").len).toBe(wall + 90);
    const r = typeDock(c, b, "bottom", "row1", 200);
    expect(at(r, "row1", "bottom").len).toBe(200);
    for (const id of ["court", "row2", "buf"]) expect(at(r, id, "bottom").len).toBe(wall + 90);
  });
  it("Michael's row: court dragged past one corner, the row tracks it; a typed length keeps the row centred on its court, never slid onto the wall", () => {
    const { b, arr } = dock(0, "bottom", 1817, 664);
    const dragged = ops.relayoutSideIn(arr.map((x) => (x.id === "court" ? { ...x, alongLen: 1907, alongAnchor: 1, alongOff: 0, alongPast: true } : x)), b, "bottom", S);
    expect(at(dragged, "row1", "bottom")).toMatchObject({ len: 1907, c: -45 });
    for (const len of [817, 1800, 2000, 1910]) expect(at(heal(typeDock(dragged, b, "bottom", "row1", len)), "row1", "bottom"), String(len)).toMatchObject({ len, c: -45 });
  });
  it("a row dragged from one end keeps that end when a length is typed", () => {
    const { b, arr, wall } = dock(33, "bottom");
    const pulled = ops.relayoutSideIn(arr.map((x) => (x.id === "row1" ? { ...x, alongLen: 300, alongAnchor: -1, alongOff: 0 } : x)), b, "bottom", S);
    for (const len of [120, wall + 200]) expect(at(typeDock(pulled, b, "bottom", "row1", len), "row1", "bottom")).toMatchObject({ len, min: -wall / 2 });
  });
  it("a corner bump-out no longer caps a typed court; an untyped one still sits on the clear face", () => {
    const { b, arr, wall } = dock(0, "bottom");
    const de = { ...ops.makeDogEar(b, "bottom", 1), id: "de" };
    const withBump = ops.relayoutSideIn([...arr, de], b, "bottom", S), face = at(withBump, "court", "bottom").len;
    expect(face).toBeLessThan(wall);
    for (const len of [face + 20, wall, wall + 100]) expect(at(heal(typeDock(withBump, b, "bottom", "court", len)), "court", "bottom").len).toBe(len);
  });
  it("a building resize leaves a length typed past the wall alone", () => {
    const { b, arr, wall } = dock(0, "bottom");
    const long = typeDock(arr, b, "bottom", "row1", wall + 90);
    for (const w of [500, 640, 900]) {
      const out = ops.refitChildrenIn(long, "B", { cx: b.cx, cy: b.cy, w, h: b.h, rot: b.rot }, [], {}, S);
      expect(at(heal(out), "row1", "bottom").len, `building ${w}`).toBe(wall + 90);
    }
  });
  it("a row added beyond one that runs past the wall takes the same length", () => {
    const { b, arr, wall } = dock(0, "bottom"), long = typeDock(arr.filter((x) => x.id !== "buf"), b, "bottom", "row2", wall + 90);
    const add = planTrailerRowAdd(ops.dockChainOnSide(long, b, "bottom"), { standardDepth: 50, trailerW: 12, side: "bottom", ctx: ops.wallExtentCtx(long, b, "bottom") });
    const out = ops.relayoutSideIn([...long, { id: "row3", attachedTo: "B", cx: 0, cy: 0, w: 1, h: 1, ...add.fields }], b, "bottom", S);
    expect(at(out, "row3", "bottom")).toMatchObject({ len: wall + 90, c: 0 });
  });
  it("with the court removed, the layer now against the wall still takes a typed length", () => {
    const { b, arr } = dock(0, "bottom");
    const alone = arr.filter((x) => x.id === "B" || x.id === "buf").map((x) => (x.id === "buf" ? { ...x, prevZone: null } : x));
    for (const len of [150, 900]) expect(at(typeDock(alone, b, "bottom", "buf", len), "buf", "bottom").len).toBe(len);
  });
});

/* A wall with no docks: walk, buffer, road, trailer parking, each alone on the wall. */
const KIDS = { walk: { type: "sidewalk", d: 5 }, buffer: { type: "landscape", d: 15, buffer: true }, road: { type: "road", d: 30 }, trailer: { type: "trailer", d: 50, wallTrailer: true } };
function endWall(rot, side, kind) {
  const horiz = side === "top" || side === "bottom", { d, ...tags } = KIDS[kind];
  const b = { id: "B", type: "building", cx: 500, cy: -300, w: 600, h: 200, rot, dock: "single", dockAxis: horiz ? "y" : "x", dockSide: horiz ? "left" : "top" };
  const [nx, ny] = ops.SIDE_N[side], perp = (horiz ? b.h : b.w) / 2 + d / 2, off = rot2(nx * perp, ny * perp, rot), wall = horiz ? 600 : 200;
  const quarter = kind === "trailer" && !horiz;
  const k = { id: "K", attachedTo: "B", ...(kind === "walk" ? { sidewalkSide: side } : { stackSide: side }), cx: b.cx + off.x, cy: b.cy + off.y, rot: (rot + (quarter ? 90 : 0)) % 360,
    w: horiz || quarter ? wall : d, h: horiz || quarter ? d : wall, ...tags };
  return { b, arr: [b, k], wall, perp };
}
describe("end walls: a typed length is taken as typed", () => {
  for (const kind of Object.keys(KIDS)) it.each(CASES)(`${kind} · rot %s · %s wall`, (rot, side) => {
    const { b, arr, wall } = endWall(rot, side, kind);
    const depth = (a) => { const e = hostAxisExtents(b, get(a, "K")); return side === "top" || side === "bottom" ? e.dimBY : e.dimBX; };
    for (const len of [wall + 90, wall - 120, wall + 900]) {
      const out = ops.setWallKidLengthIn(arr, get(arr, "K"), b, side, len);
      expect(at(out, "K", side), String(len)).toMatchObject({ len, c: 0 });
      expect(depth(out)).toBeCloseTo(KIDS[kind].d, 6);
      expect(at(ops.relayoutWallKids(out, b), "K", side)).toMatchObject({ len, c: 0 });      // snapped back to the wall before
      expect(at(heal(out), "K", side)).toMatchObject({ len, c: 0 });
      const back = ops.setWallKidLengthIn(out, get(out, "K"), b, side, wall);
      expect(at(back, "K", side)).toMatchObject({ len: wall, c: 0 });
      expect(get(back, "K").alongLen).toBeUndefined();
    }
  });
  it("held from one end and run far past the other corner, a buffer stays on ITS wall", () => {
    const { b, arr } = endWall(0, "left", "buffer");
    const start = ops.relayoutWallKids(arr.map((x) => (x.id === "K" ? { ...x, alongLen: 100, alongAnchor: -1, alongOff: 0 } : x)), b);
    const long = ops.setWallKidLengthIn(start, get(start, "K"), b, "left", 900);
    expect(at(long, "K", "left")).toMatchObject({ len: 900, min: -100 });
    const again = heal(ops.relayoutWallKids(long, b));
    expect(at(again, "K", "left")).toMatchObject({ len: 900, min: -100 });
    expect(ops.sideOfKid(b, get(again, "K"))).toBe("left");
  });
});
