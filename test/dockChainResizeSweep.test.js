// Every layer of a dock wall's outward chain (court, trailer, a REPEAT trailer row, buffer, sidewalk, road) keeps a dragged
// length (shrink 50% / 20%) through a relayout, a no-op host refit and the load-time heals, on all 4 walls and 3 rotations.
// Guard for "I shrink the top trailer row and it goes back" (Michael, 2026-12-16).
import { it, expect } from "vitest";
import { DEFAULT_SETTINGS as S } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import * as ops from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { planTrailerRowAdd } from "../src/workspaces/site-planner/lib/wallRows.js";
import { normalizeBondedChildren, normalizeZoneAlongLen, normalizeHostRuns } from "../src/workspaces/site-planner/lib/siteModel.js";
const rot2 = (x, y, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };
const isV = (s) => s === "left" || s === "right";
const turnedOf = (b, k) => Math.abs((((k.rot - b.rot) % 180) + 180) % 180 - 90) < 1;
const alongIsW = (b, k, s) => (isV(s) ? turnedOf(b, k) : !turnedOf(b, k));
const alongOf = (b, k, s) => (alongIsW(b, k, s) ? k.w : k.h);
it("dock chain layers keep a dragged length", () => {
  const rows = [];
  for (const side of ["top", "bottom", "left", "right"]) for (const rot of [0, 17.5, 90]) for (const f of [0.5, 0.8]) {
    const dockSide = side;
    const b = { id: "B", type: "building", cx: 1000, cy: -400, w: 600, h: 400, rot, dock: "single", dockAxis: isV(side) ? "y" : "x", dockSide };
    let arr = [b];
    for (let i = 0; i < 2; i++) { const z = ops.buildNextZoneIn(arr, b, side, S); if (z) arr = [...arr, z]; }
    const addRow = () => { const chain = ops.dockChainOnSide(arr, b, side); const add = planTrailerRowAdd(chain, { standardDepth: 50, trailerW: 10, side, ctx: ops.wallExtentCtx(arr, b, side) }); const outer = chain[chain.length - 1]; arr = ops.relayoutSideIn([...arr, { id: "R2", attachedTo: "B", ...add.fields, cx: outer.cx, cy: outer.cy, w: outer.w, h: 50, rot: outer.rot }], b, side, S); };
    addRow();
    for (const key of ["buffer", "sidewalk", "road"]) { const chain = ops.dockChainOnSide(arr, b, side); const z = ops.makeChainZoneIn(b, side, key, chain[chain.length - 1], S); z.id = "C_" + key; arr = ops.relayoutSideIn([...arr, z], b, side, S); }
    const chain = ops.dockChainOnSide(arr, b, side);
    for (const target of chain) {
      const k0 = arr.find((x) => x.id === target.id);
      const aw = alongIsW(b, k0, side), a0 = alongOf(b, k0, side);
      const want = a0 * f, dl = want - a0;
      const [ux, uy] = isV(side) ? [0, 1] : [1, 0];
      const sh = rot2(ux * dl / 2, uy * dl / 2, b.rot);
      const nb = { cx: k0.cx + sh.x, cy: k0.cy + sh.y, w: aw ? k0.w + dl : k0.w, h: aw ? k0.h : k0.h + dl, rot: k0.rot };
      const tag = `${target.id.slice(0, 4)}(${target.truckCourt ? "court" : target.type}${target.prevZone ? "/prev" : ""})`;
      let out;
      try { out = ops.refitChildrenIn(arr, target.id, nb, [], { userResize: true, dragAxis: { w: aw, h: !aw } }, S); } catch (e) { rows.push(`${tag} ERR ${e.message}`); continue; }
      const A = (a, label) => alongOf(b, a.find((x) => x.id === target.id), side);
      const a1 = A(out);
      const steps = {
        relayoutSide: ops.relayoutSideIn(out, b, side, S),
        relayoutAll: ops.relayoutAllSidesIn(out, b, S),
        hostNoop: ops.refitChildrenIn(out, "B", { cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }, [], {}, S),
        reloadHeal: normalizeZoneAlongLen(normalizeHostRuns(normalizeBondedChildren(out))),
      };
      const bits = [];
      if (Math.abs(a1 - want) > 1.5) bits.push(`DRAG ${a0.toFixed(0)}->${a1.toFixed(1)} want ${want.toFixed(0)}`);
      for (const [n, arr2] of Object.entries(steps)) { const a = A(arr2); if (Math.abs(a - a1) > 1.5) bits.push(`${n} ${a1.toFixed(0)}->${a.toFixed(0)}`); }
      if (bits.length) rows.push(`${side} rot${rot} f${f} ${tag}: ${bits.join("; ")}`);
    }
  }
  expect(rows).toEqual([]);
});
