// A repeat trailer row (added from "Docks & walls": bonded by prevZone only, no forCourt) must KEEP a shrink/grow the
// owner drags — the first row always did; the second reverted on the next relayout (Michael, 2026-12-16, Goose Creek).
import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS as S } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import * as ops from "../src/workspaces/site-planner/lib/assemblyOps.js";
import { planTrailerRowAdd } from "../src/workspaces/site-planner/lib/wallRows.js";

const bldg = { id: "B", type: "building", cx: 0, cy: 0, w: 400, h: 200, rot: 0, dock: "single", dockAxis: "x", dockSide: "top" };
const world = () => {
  let arr = [bldg];
  for (let i = 0; i < 2; i++) { const z = ops.buildNextZoneIn(arr, bldg, "top", S); if (z) arr = [...arr, z]; }
  const t1 = ops.findTrailerIn(arr, ops.findCourtIn(arr, bldg, "top"));
  const add = planTrailerRowAdd(ops.dockChainOnSide(arr, bldg, "top"), { standardDepth: 50, trailerW: 10, side: "top", ctx: ops.wallExtentCtx(arr, bldg, "top") });
  arr = ops.relayoutSideIn([...arr, { id: "R2", attachedTo: "B", ...add.fields, cx: t1.cx, cy: t1.cy - 50, w: t1.w, h: 50, rot: t1.rot }], bldg, "top", S);
  return { arr, t1 };
};
const drag = (arr, id, factor) => {
  const r = arr.find((x) => x.id === id);
  const nb = { cx: r.cx - (r.w * (1 - factor)) / 2, cy: r.cy, w: r.w * factor, h: r.h, rot: r.rot };   // left edge held
  return ops.refitChildrenIn(arr, id, nb, [], { userResize: true, dragAxis: { w: true, h: false } }, S);
};
const wOf = (arr, id) => arr.find((x) => x.id === id).w;

describe("repeat trailer row resize persists", () => {
  it("shrink keeps its length through a relayout, for the first and the repeat row", () => {
    const { arr, t1 } = world();
    for (const id of ["R2", t1.id]) {
      const out = drag(arr, id, 0.5);
      expect(wOf(out, id)).toBeCloseTo(200, 0);
      expect(wOf(ops.relayoutSideIn(out, bldg, "top", S), id)).toBeCloseTo(200, 0);
    }
  });
  it("grow back (reverse direction) restores the full span", () => {
    const { arr } = world();
    const shrunk = ops.relayoutSideIn(drag(arr, "R2", 0.5), bldg, "top", S);
    const grown = ops.relayoutSideIn(drag(shrunk, "R2", 2), bldg, "top", S);
    expect(wOf(grown, "R2")).toBeCloseTo(400, 0);
  });
  it("shrinking one row leaves its neighbours' lengths alone", () => {
    const { arr, t1 } = world();
    const out = ops.relayoutSideIn(drag(arr, "R2", 0.5), bldg, "top", S);
    expect(wOf(out, t1.id)).toBeCloseTo(wOf(arr, t1.id), 0);
  });
  it("a depth-only drag pins no length", () => {
    const { arr } = world();
    const r = arr.find((x) => x.id === "R2");
    const out = ops.refitChildrenIn(arr, "R2", { cx: r.cx, cy: r.cy - 5, w: r.w, h: r.h + 10, rot: r.rot }, [], { userResize: true, dragAxis: { w: false, h: true } }, S);
    expect(out.find((x) => x.id === "R2").alongLen).toBeUndefined();
  });
});
