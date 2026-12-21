// Wall-hugging kids (sidewalk, side parking, buffer, rear/end-wall Road and Trailer row), with and without a stored extent:
// a dragged length AND depth survive a no-op host refit, a host grow+shrink and the load-time heals. A grow past the wall span
// is refused by design (sidewalk / buffer), so only the shrink is asserted for those.
import { it, expect } from "vitest";
import { DEFAULT_SETTINGS as S } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import { normalizeBondedChildren, normalizeHostRuns, normalizeOrphanWallPads } from "../src/workspaces/site-planner/lib/siteModel.js";
import * as ops from "../src/workspaces/site-planner/lib/assemblyOps.js";
const N = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const rot2 = (x, y, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };
const isV = (s) => s === "left" || s === "right";
const wallFace = (b, side) => (isV(side) ? b.w : b.h) / 2;
const kidOn = (b, side, id, type, d, inner, extra = {}) => {
  const [nx, ny] = N[side];
  const perp = inner + d / 2, run = isV(side) ? b.h : b.w;
  const l = isV(side) ? { x: nx * perp, y: 0 } : { x: 0, y: ny * perp };
  const o = rot2(l.x, l.y, b.rot);
  return { id, type, attachedTo: b.id, rot: b.rot, cx: b.cx + o.x, cy: b.cy + o.y, w: isV(side) ? d : run, h: isV(side) ? run : d, ...extra };
};
const KINDS = {
  sidewalk: (b, s) => kidOn(b, s, "K", "sidewalk", 5, wallFace(b, s), { sidewalkSide: s }),
  parking: (b, s) => kidOn(b, s, "K", "parking", 64, wallFace(b, s), { sideParkSide: s }),
  buffer: (b, s) => kidOn(b, s, "K", "landscape", 10, wallFace(b, s)),
  road: (b, s) => kidOn(b, s, "K", "road", 26, wallFace(b, s), { travelW: 20, curb: 3 }),
  wallTrailer: (b, s) => { const k = kidOn(b, s, "K", "trailer", 50, wallFace(b, s), { wallTrailer: true, cfg: { trailerW: 10, trailerL: 50, trailerAisle: 0, single: true } }); const v = isV(s); return { ...k, w: v ? k.h : k.w, h: 50, rot: ((b.rot + (v ? 90 : 0)) % 360 + 360) % 360 }; },
};
// along-wall length of the element in the host frame
const alongOf = (b, k, s) => { const rel = ((k.rot - b.rot) % 180 + 180) % 180; const turned = Math.abs(rel - 90) < 1; const wIsAlong = isV(s) ? turned : !turned; return wIsAlong ? k.w : k.h; };
it("wall kids keep a dragged length and depth", () => {
  const rows = []; const EXT = [false, true];
  for (const withExt of [false, true]) for (const kind of Object.keys(KINDS)) for (const side of ["top", "left"]) for (const rot of [0, 17.5, 90]) for (const f of [0.5, 1.25]) {
    const b = { id: "B", type: "building", cx: 1000, cy: -400, w: 400, h: 220, rot, dock: "single", dockAxis: "x", dockSide: side === "top" || side === "bottom" ? "bottom" : "right" };
    // for non-dock walls pick dock on the opposite axis
    const dockSide = isV(side) ? "bottom" : "right"; b.dockSide = dockSide; b.dockAxis = isV(dockSide) ? "y" : "x";
    let arr = [b, { ...KINDS[kind](b, side), ...(withExt ? { alongLen: (isV(side) ? b.h : b.w) * 0.8, alongAnchor: 0, alongOff: 0 } : {}) }];
    try { arr = ops.relayoutWallKids(arr, b); } catch (e) { rows.push([kind, side, rot, f, "ERR setup " + e.message]); continue; }
    const k0 = arr.find((x) => x.id === "K"); const a0 = alongOf(b, k0, side);
    // user drag along: hold the start edge
    const [ux, uy] = isV(side) ? [0, 1] : [1, 0]; // along unit in host frame
    const wIsAlong = Math.abs(alongOf(b, k0, side) - k0.w) < 1e-6 && (kind !== "road" || true);
    const target = a0 * f; const dl = target - a0;
    const shift = rot2(ux * dl / 2, uy * dl / 2, b.rot);
    const wAlong = ((k0.rot - b.rot) % 180 + 180) % 180 < 1 ? !isV(side) : isV(side);
    const nb = { cx: k0.cx + shift.x, cy: k0.cy + shift.y, w: wAlong ? k0.w + dl : k0.w, h: wAlong ? k0.h : k0.h + dl, rot: k0.rot };
    // careful: for turned elements w is along (wallTrailer vertical)
    const turned = Math.abs((((k0.rot - b.rot) % 180) + 180) % 180 - 90) < 1;
    const along_is_w = isV(side) ? turned : !turned;
    nb.w = along_is_w ? k0.w + dl : k0.w; nb.h = along_is_w ? k0.h : k0.h + dl;
    let out = ops.refitChildrenIn(arr.map((x) => (x.id === "K" ? { ...x } : x)), "K", nb, [], { userResize: true, dragAxis: { w: along_is_w, h: !along_is_w } }, S);
    const a1 = alongOf(b, out.find((x) => x.id === "K"), side);
    // follow-ups: host no-op refit, host grow+shrink, relayout all sides, wallkids
    const hostNoop = ops.refitChildrenIn(out, "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S);
    const a2 = alongOf(b, hostNoop.find((x) => x.id === "K"), side);
    const bg = { ...b, w: b.w + 40 };
    const g = ops.refitChildrenIn(out.map((x) => (x.id === "B" ? bg : x)), "B", { cx: bg.cx, cy: bg.cy, w: bg.w, h: bg.h, rot: bg.rot }, [], {}, S);
    const g2 = ops.refitChildrenIn(g.map((x) => (x.id === "B" ? b : x)), "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S);
    const a3 = alongOf(b, g2.find((x) => x.id === "K"), side);
    const ok = Math.abs(a1 - target) < 1.5 ? "drag-ok" : `DRAG ${a0}->${a1.toFixed(1)} want ${target}`;
    const keep = Math.abs(a2 - a1) < 1.5 ? "" : ` NOOP-REFIT ${a1.toFixed(1)}->${a2.toFixed(1)}`;
    const keep2 = Math.abs(a3 - a1) < 1.5 ? "" : ` GROW/SHRINK-HOST ${a1.toFixed(1)}->${a3.toFixed(1)}`;

    const heal = normalizeOrphanWallPads(normalizeHostRuns(normalizeBondedChildren(out)));
    const a4 = alongOf(b, heal.find((x) => x.id === "K"), side);
    const keep3 = Math.abs(a4 - a1) < 1.5 ? "" : ` RELOAD-HEAL ${a1.toFixed(1)}->${a4.toFixed(1)}`;
    // depth drag
    const dOf = (k) => (along_is_w ? k.h : k.w);
    const d0 = dOf(k0), want_d = d0 * (f < 1 ? 0.6 : 1.5), dd = want_d - d0;
    const [px, py] = isV(side) ? [N[side][0], 0] : [0, N[side][1]];
    const dsh = rot2(px * dd / 2, py * dd / 2, b.rot);
    const nbd = { cx: k0.cx + dsh.x, cy: k0.cy + dsh.y, w: along_is_w ? k0.w : k0.w + dd, h: along_is_w ? k0.h + dd : k0.h, rot: k0.rot };
    const od = ops.refitChildrenIn(arr, "K", nbd, [], { userResize: true, dragAxis: { w: !along_is_w, h: along_is_w } }, S);
    const d1 = dOf(od.find((x) => x.id === "K"));
    const od2 = ops.refitChildrenIn(od, "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S);
    const d2 = dOf(od2.find((x) => x.id === "K"));
    const od3 = normalizeOrphanWallPads(normalizeHostRuns(normalizeBondedChildren(od2)));
    const d3 = dOf(od3.find((x) => x.id === "K"));
    const kd = (Math.abs(d1 - want_d) > 1.5 ? ` DEPTH-DRAG ${d0}->${d1.toFixed(1)} want ${want_d.toFixed(0)}` : "") + (Math.abs(d2 - d1) > 1.5 ? ` DEPTH-REFIT ${d1.toFixed(0)}->${d2.toFixed(0)}` : "") + (Math.abs(d3 - d1) > 1.5 ? ` DEPTH-HEAL ${d1.toFixed(0)}->${d3.toFixed(0)}` : "");
    if (ok !== "drag-ok" || keep || keep2 || keep3 || kd) rows.push([kind, side, rot, f, ok + keep + keep2 + keep3 + kd].join(" | "));
  }
  expect(rows.filter((r) => !(/^(sidewalk|buffer) .*\| 1\.25 \| DRAG /.test(r)))).toEqual([]);
});
