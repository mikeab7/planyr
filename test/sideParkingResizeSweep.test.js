// Two stacked side-parking rows (with and without a sidewalk): a dragged row length survives a host refit, host grow+shrink and the load heals; the other row never moves.
import { it, expect } from "vitest";
import { DEFAULT_SETTINGS as S } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import * as ops from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { normalizeBondedChildren, normalizeHostRuns, normalizeOrphanWallPads } from "../src/workspaces/site-planner/lib/siteModel.js";
const N = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const rot2 = (x, y, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };
const isV = (s) => s === "left" || s === "right";
const kidOn = (b, side, id, type, d, inner, extra = {}) => { const [nx, ny] = N[side]; const perp = inner + d / 2, run = isV(side) ? b.h : b.w; const l = isV(side) ? { x: nx * perp, y: 0 } : { x: 0, y: ny * perp }; const o = rot2(l.x, l.y, b.rot); return { id, type, attachedTo: b.id, rot: b.rot, cx: b.cx + o.x, cy: b.cy + o.y, w: isV(side) ? d : run, h: isV(side) ? run : d, ...extra }; };
it("side parking rows keep a dragged length", () => {
  const rows = [];
  for (const side of ["top", "left"]) for (const rot of [0, 17.5, 90]) for (const f of [0.5, 0.8]) for (const withSw of [false, true]) for (const target of ["P1", "P2"]) {
    const b = { id: "B", type: "building", cx: 1000, cy: -400, w: 600, h: 400, rot, dock: "single", dockAxis: isV(side) ? "x" : "y", dockSide: isV(side) ? "bottom" : "right" };
    const wf = (isV(side) ? b.w : b.h) / 2;
    let arr = [b]; let reach = wf;
    if (withSw) { arr.push(kidOn(b, side, "SW", "sidewalk", 5, reach, { sidewalkSide: side })); reach += 5; }
    arr.push(kidOn(b, side, "P1", "parking", 64, reach, { sideParkSide: side })); reach += 64;
    arr.push(kidOn(b, side, "P2", "parking", 64, reach, { sideParkSide: side }));
    arr = ops.relayoutWallKids(arr, b);
    const k0 = arr.find((x) => x.id === target);
    const aw = !isV(side); const a0 = aw ? k0.w : k0.h; const want = a0 * f, dl = want - a0;
    const sh = rot2((isV(side) ? 0 : dl / 2), (isV(side) ? dl / 2 : 0), b.rot);
    const nb = { cx: k0.cx + sh.x, cy: k0.cy + sh.y, w: aw ? k0.w + dl : k0.w, h: aw ? k0.h : k0.h + dl, rot: k0.rot };
    const kids = []; // as canvas
    const out = ops.refitChildrenIn(arr, target, nb, kids, { userResize: true, dragAxis: { w: aw, h: !aw } }, S);
    const A = (l) => { const k = l.find((x) => x.id === target); return aw ? k.w : k.h; };
    const a1 = A(out);
    const bits = [];
    if (Math.abs(a1 - want) > 1.5) bits.push(`DRAG ${a0}->${a1.toFixed(1)} want ${want}`);
    const st = { hostNoop: ops.refitChildrenIn(out, "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S), heal: normalizeOrphanWallPads(normalizeHostRuns(normalizeBondedChildren(out))) };
    const bg = { ...b, w: b.w + 40 }; const g = ops.refitChildrenIn(out.map((x) => (x.id === "B" ? bg : x)), "B", { cx: bg.cx, cy: bg.cy, w: bg.w, h: bg.h, rot: bg.rot }, [], {}, S);
    st.growHost = g;
    st.growShrinkHost = ops.refitChildrenIn(g.map((x) => (x.id === "B" ? b : x)), "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S);
    for (const [n, l] of Object.entries(st)) { const a = A(l); if (Math.abs(a - a1) > 1.5 && n !== "growHost") bits.push(`${n} ${a1.toFixed(0)}->${a.toFixed(0)}`); }
    // also sibling not disturbed
    const other = target === "P1" ? "P2" : "P1"; const o0 = arr.find((x) => x.id === other), o1 = out.find((x) => x.id === other);
    if (Math.abs((aw ? o0.w : o0.h) - (aw ? o1.w : o1.h)) > 1.5) bits.push("SIBLING-CHANGED");
    if (bits.length) rows.push(`${side} rot${rot} f${f} sw${withSw} ${target}: ${bits.join("; ")}`);
  }
  expect(rows).toEqual([]);
});
