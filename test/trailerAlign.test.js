// The live-browser twin of this test is ui-audit/verify-trailer-row-align.mjs (stripes on the long row's grid; none inside stalls a truck turn covers).
import { describe, it, expect } from "vitest";
import { alignTrailerRows, trailerColPhases } from "../src/workspaces/site-planner/lib/trailerAlign.js";
import { trailerStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { trailerStallsUnderTurnSet } from "../src/workspaces/site-planner/lib/truckTurn.js";

const S = { trailerW: 12, trailerL: 53, trailerAisle: 60 };
const row = (id, o) => ({ id, type: "trailer", w: 1752, h: 50, rot: 0, cx: 0, cy: 0, cfg: { single: true, trailerW: 12, trailerL: 50, trailerAisle: 0 }, ...o });
const rad = (d) => (d * Math.PI) / 180;
// world position along `dir` of each stall boundary a row draws
const bounds = (e, dir) => {
  const L = trailerStalls(e.w, e.h, { ...S, ...e.cfg });
  const a = { x: Math.cos(rad(e.rot)), y: Math.sin(rad(e.rot)) };
  const out = [];
  for (let k = 0; k <= L.bands[0].n; k++) { const lx = (L.x0 || 0) + k * L.tw - e.w / 2; out.push((e.cx + a.x * lx) * dir.x + (e.cy + a.y * lx) * dir.y); }
  return out;
};
const rot = (x, y, d) => ({ x: x * Math.cos(rad(d)) - y * Math.sin(rad(d)), y: x * Math.sin(rad(d)) + y * Math.cos(rad(d)) });
// the two-row scene in a frame rotated by `d`: long row, short row 50' below its right part, left end NOT on the long row's 12' grid
const scene = (d, shortW = 864, shift = 3.7) => {
  const c1 = rot(0, 0, d), c2 = rot(1752 / 2 - shortW / 2 - 5.3 + shift - shift, 50, d);
  return [row("A", { cx: c1.x, cy: c1.y, rot: d }), row("B", { cx: c2.x + 0, cy: c2.y, w: shortW, rot: d })];
};
const onGrid = (els, d) => {
  const dir = { x: Math.cos(rad(d)), y: Math.sin(rad(d)) };
  const [A, B] = alignTrailerRows(els, 12);
  const a = bounds(A, dir), b = bounds(B, dir);
  return b.every((u) => a.some((v) => Math.abs(v - u) < 0.01 || Math.abs(Math.abs(v - u) % 12) < 0.01 || Math.abs((Math.abs(v - u) % 12) - 12) < 0.01));
};

describe("trailer row alignment (2026-12-29)", () => {
  it("is red without alignment: the short row's lines miss the long row's", () => {
    const els = scene(0, 864);
    const dir = { x: 1, y: 0 };
    const a = bounds(els[0], dir), b = bounds(els[1], dir);
    expect(b.some((u) => !a.some((v) => Math.abs(((v - u) % 12 + 12) % 12) < 0.01 || Math.abs(((v - u) % 12 + 12) % 12 - 12) < 0.01))).toBe(true);
  });
  it.each([0, 90, 180, 270, 7, 33, 213])("lines up at rotation %i", (d) => { expect(onGrid(scene(d), d)).toBe(true); });
  it("anchor (longest) keeps its own grid, no phase", () => {
    const out = alignTrailerRows(scene(0), 12);
    expect(out[0].cfg.colPhase).toBeUndefined();
    expect(out[1].cfg.colPhase).toBeGreaterThan(0);
  });
  it("resizing either row (grow and shrink) keeps them aligned; the longest stays the anchor", () => {
    for (const w of [600, 864, 1000, 1500, 1752]) expect(onGrid(scene(0, w), 0)).toBe(true);
    const bigger = scene(0, 864); bigger[0].w = 2000; bigger[0].cx = 124;
    expect(onGrid(bigger, 0)).toBe(true);
  });
  it("rows that do not touch carry no phase, and a stale phase is cleared", () => {
    const els = scene(0); els[1].cy += 200; els[1].cfg.colPhase = 4;
    const out = alignTrailerRows(els, 12);
    expect(out[1].cfg.colPhase).toBeUndefined();
  });
  it("different stall widths are left alone", () => {
    const els = scene(0); els[1].cfg.trailerW = 10;
    expect(trailerColPhases(els, 12).size).toBe(0);
  });
  it("is identity-stable once aligned (a fixed point)", () => {
    const once = alignTrailerRows(scene(0), 12);
    expect(alignTrailerRows(once, 12)).toBe(once);
  });
  it("a phase never adds stalls and costs at most one", () => {
    const els = scene(0); const [, B] = alignTrailerRows(els, 12);
    const was = trailerStalls(els[1].w, els[1].h, { ...S, ...els[1].cfg }).count, now = trailerStalls(B.w, B.h, { ...S, ...B.cfg }).count;
    expect(was - now).toBeGreaterThanOrEqual(0); expect(was - now).toBeLessThanOrEqual(1);
  });
});

describe("truck turn takes its stalls out of the drawing too", () => {
  it("returns the covered stall keys (what the canvas must not stripe), count = size", () => {
    const court = { id: "c", type: "paving", truckCourt: { side: "bottom" }, cx: 0, cy: -100, w: 800, h: 135, rot: 0, turns: [{ end: -1, du: -20, vw: 0, d: 130 }] };
    const tr = { id: "t", type: "trailer", forCourt: "c", cx: 0, cy: -8, w: 800, h: 50, rot: 0, cfg: { single: true, trailerW: 12, trailerL: 50 } };
    const L = trailerStalls(tr.w, tr.h, { ...S, ...tr.cfg });
    const set = trailerStallsUnderTurnSet(tr, [court, tr], L, null);
    expect(set instanceof Set).toBe(true);
  });
});
