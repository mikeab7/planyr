/* Trailer parking Properties panel, option A "Rows counter" (owner 2026-12-16: "we have depth and then stall depth.
 * Like those are two of the same things"). The panel asks for ONE depth (Stall depth) and a row count; the overall
 * depth is worked out from them. These are the pure rules behind it (lib/trailerPanel.js). */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";
import { trailerShape, freeTrailerPatch, chainTrailerPatch, rowsForDepth, depthForRows, trailerStallDepthOf, isChainTrailer, depthSumText } from "../src/workspaces/site-planner/lib/trailerPanel.js";
import { trailerStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { trailerSpec, applyZonePatch } from "../src/workspaces/site-planner/lib/wallRows.js";

const STD = { trailerL: 53, trailerW: 12, trailerAisle: 60 };
const cfgOf = (el) => ({ ...STD, ...(el.cfg || {}) });

describe("rowsForDepth / depthForRows agree with what trailerStalls draws", () => {
  for (const [h, rows] of [[53, 1], [100, 1], [166, 2], [200, 2], [219, 3], [332, 4], [385, 5]]) {
    it(`${h} ft deep at 53/60 is ${rows} row(s)`, () => {
      expect(rowsForDepth(h, 53, 60)).toBe(rows);
      expect(trailerStalls(120, h, STD).bands.length).toBe(rows);
    });
  }
  it("depthForRows is rows × stall + a lane per facing pair", () => {
    expect(depthForRows(1, 53, 60)).toBe(53);
    expect(depthForRows(2, 53, 60)).toBe(166);
    expect(depthForRows(3, 53, 60)).toBe(219);
    expect(depthForRows(4, 53, 60)).toBe(332);
  });
  it("a too-shallow or zero field still reads one row, never zero", () => {
    expect(rowsForDepth(20, 53, 60)).toBe(1);
    expect(rowsForDepth(0, 53, 60)).toBe(1);
    expect(rowsForDepth(100, 0, 60)).toBe(1);
  });
});

describe("the owner's screenshot: a single row 45 ft deep whose stored stall depth says 50", () => {
  const el = { id: "r", type: "trailer", w: 640, h: 45, rot: 90, cfg: { trailerL: 50, single: true } };
  it("the Stall depth box and the label read the row's real depth, 45", () => {
    expect(trailerShape(el, cfgOf(el), 60)).toMatchObject({ rows: 1, stallDepth: 45, depth: 45, spare: 0, chain: false });
    expect(trailerStallDepthOf(el, cfgOf(el))).toBe(45);
  });
  it("typing 50 makes the row 50 deep (one depth, both stored values agree)", () => {
    const p = freeTrailerPatch(el, cfgOf(el), { stallDepth: 50 }, 60);
    expect(p.h).toBe(50); expect(p.cfg).toMatchObject({ trailerL: 50, single: true });
  });
  it("one row → two rows becomes a double-loaded field with the plan's drive lane", () => {
    const p = freeTrailerPatch(el, cfgOf(el), { rows: 2 }, 60);
    expect(p.h).toBe(45 + 60 + 45); expect(p.cfg).toMatchObject({ trailerL: 45, trailerAisle: 60, single: false });
    const after = { ...el, ...p };
    expect(trailerShape(after, cfgOf(after), 60)).toMatchObject({ rows: 2, stallDepth: 45, lane: 60, spare: 0 });
    expect(trailerStalls(after.w, after.h, cfgOf(after)).count).toBe(2 * Math.floor(640 / 12));
  });
  it("…and back to one row (the reverse direction) restores a 45 ft single row", () => {
    const two = { ...el, ...freeTrailerPatch(el, cfgOf(el), { rows: 2 }, 60) };
    const back = freeTrailerPatch(two, cfgOf(two), { rows: 1 }, 60);
    expect(back.h).toBe(45); expect(back.cfg).toMatchObject({ trailerL: 45, single: true });
  });
  it("a stall depth under the sanity floor is refused (null), never clamped quietly", () => {
    expect(freeTrailerPatch(el, cfgOf(el), { stallDepth: 2 }, 60)).toBeNull();
  });
});

describe("a free two-row field", () => {
  const el = { id: "d", type: "trailer", w: 900, h: 166, rot: 0 };
  it("reads 2 rows, 53 ft stalls, 60 ft lane, no spare", () => {
    expect(trailerShape(el, cfgOf(el), 60)).toMatchObject({ rows: 2, stallDepth: 53, lane: 60, depth: 166, used: 166, spare: 0 });
    expect(depthSumText(trailerShape(el, cfgOf(el), 60))).toBe("53 + 60 + 53");
  });
  it("a drag that left spare depth is reported as spare", () => {
    const deep = { ...el, h: 200 };
    expect(trailerShape(deep, cfgOf(deep), 60)).toMatchObject({ rows: 2, used: 166, spare: 34 });
  });
  it("grow AND shrink: 2 → 3 → 2 rows round-trips the depth", () => {
    const three = { ...el, ...freeTrailerPatch(el, cfgOf(el), { rows: 3 }, 60) };
    expect(three.h).toBe(219);
    expect(trailerStalls(three.w, three.h, cfgOf(three)).bands.length).toBe(3);
    const two = freeTrailerPatch(three, cfgOf(three), { rows: 2 }, 60);
    expect(two.h).toBe(166);
  });
  it("changing the drive lane or stall depth keeps the row count", () => {
    const lane = { ...el, ...freeTrailerPatch(el, cfgOf(el), { lane: 70 }, 60) };
    expect(lane.h).toBe(53 + 70 + 53); expect(trailerShape(lane, cfgOf(lane), 60).rows).toBe(2);
    const sd = { ...el, ...freeTrailerPatch(el, cfgOf(el), { stallDepth: 48 }, 60) };
    expect(sd.h).toBe(48 + 60 + 48); expect(trailerShape(sd, cfgOf(sd), 60).rows).toBe(2);
  });
  it("only the row's own cfg is rewritten (stall width stays a Standards default)", () => {
    const p = freeTrailerPatch(el, cfgOf(el), { rows: 3 }, 60);
    expect(p.cfg.trailerW).toBeUndefined();
  });
});

describe("dock-chain rows (a truck court's trailer parking, a repeat row on a dock wall)", () => {
  const first = { id: "t1", type: "trailer", w: 1504, h: 50, zd: 50, noFit: true, forCourt: "c", prevZone: "c", attachedTo: "b", cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 } };
  const repeat = { id: "t2", type: "trailer", w: 1504, h: 50, zd: 50, noFit: true, prevZone: "t1", stackSide: "bottom", attachedTo: "b", cfg: { single: true, trailerL: 50, trailerW: 12, trailerAisle: 0 } };
  const wall = { id: "w", type: "trailer", wallTrailer: true, w: 640, h: 50, attachedTo: "b", stackSide: "right", cfg: { single: true, trailerL: 50 } };
  it("both chain kinds are recognised; a rear / end wall row and a free row are not", () => {
    expect(isChainTrailer(first)).toBe(true);
    expect(isChainTrailer(repeat)).toBe(true);
    expect(isChainTrailer(wall)).toBe(false);
    expect(isChainTrailer({ type: "trailer", w: 1, h: 1 })).toBe(false);
  });
  it("reads its rows from the zone fields", () => {
    expect(trailerShape(first, cfgOf(first), 60)).toMatchObject({ chain: true, rows: 1, stallDepth: 50, maxRows: 4 });
  });
  it("rows 1 → 2 → 1 through the zone patch", () => {
    const two = applyZonePatch(first, chainTrailerPatch(first, { rows: 2 }, 60));
    expect(trailerSpec(two, 60)).toMatchObject({ rows: 2, rowDepth: 50, aisle: 60, total: 160 });
    const one = applyZonePatch(two, chainTrailerPatch(two, { rows: 1 }, 60));
    expect(trailerSpec(one, 60)).toMatchObject({ rows: 1, total: 50 });
  });
  it("typing one stall depth sets every row, including rows that had their own depths", () => {
    const mixed = { ...first, trailerRows: 2, trailerAisleFt: 60, trailerRowDepths: [53, 45], zd: 158 };
    expect(trailerShape(mixed, cfgOf(mixed), 60)).toMatchObject({ rows: 2, stallDepth: null, mixedDepth: true });
    const p = chainTrailerPatch(mixed, { stallDepth: 50 }, 60);
    const after = applyZonePatch(mixed, p);
    expect(after.trailerRowDepths).toBeUndefined();
    expect(trailerSpec(after, 60)).toMatchObject({ rows: 2, rowDepth: 50, total: 160 });
  });
  it("the drive lane patch keeps the rows", () => {
    const two = applyZonePatch(first, chainTrailerPatch(first, { rows: 2 }, 60));
    const lane = applyZonePatch(two, chainTrailerPatch(two, { lane: 70 }, 60));
    expect(trailerSpec(lane, 60)).toMatchObject({ rows: 2, aisle: 70, total: 170 });
  });
  it("a stall depth under the floor is refused", () => {
    expect(chainTrailerPatch(first, { stallDepth: 3 }, 60)).toBeNull();
  });
});

// Live 2026-12-16 (Grand Port copy, east-wall trailer row): the panel's Length read the row's h (its stall depth, 50)
// because the court rule "side wall → h" was reused. A trailer zone always carries its wall length in w
// (dockZones.layoutZoneByKind rotates it +90° on a side wall), so the panel must read w for every side.
describe("trailer panel length on a side wall", () => {
  it("reads the row's w, never the side-dependent h", async () => {
    // source-scan: the panel's Length is computed inline in SitePlanner's JSX branch; no pure seam to call.
    const src = plannerSource();
    const at = src.indexOf("<TrailerPanel");
    const block = src.slice(src.lastIndexOf("const chain = isChainTrailer(selEl);", at), at);
    expect(block).toMatch(/const curLen = Math\.round\(selEl\.w\);/);
    expect(block).not.toMatch(/const curLen = [^;]*selEl\.h/);
  });
  it("dock zone geometry: a trailer on a side wall keeps w = along, h = depth", async () => {
    const { layoutZoneByKind } = await import("../src/workspaces/site-planner/lib/dockZones.js");
    const b = { cx: 0, cy: 0, w: 600, h: 1500, rot: 0 };
    for (const side of ["left", "right", "top", "bottom"]) {
      const g = layoutZoneByKind(b, side, 1, [130, 50], ["court", "trailer"], {});
      expect(Math.round(g.h)).toBe(50);
      expect(g.w).toBeGreaterThan(g.h);
    }
  });
});
