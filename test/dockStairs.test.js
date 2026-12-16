import { describe, it, expect } from "vitest";
import { DOCK_STAIR_EVERY_DEFAULT, dockStairEveryOf, pickDockStairs, splitDockStairs } from "../src/workspaces/site-planner/lib/dockStairs.js";
import { dockMarkShapes, DOCK_MARK_DETAIL_PX, DOCK_SEAL_MIN_PX } from "../src/workspaces/site-planner/lib/dockMarks.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ElNode, DockMarksNode, resolveElNeighbors } from "../src/workspaces/site-planner/components/elementRender.jsx";
import { extractMarkupAnnotations } from "../src/workspaces/site-planner/lib/annotationExtract.js";
import { buildAnnotations } from "../src/workspaces/site-planner/lib/pdfAnnotations.js";
import { svgToFake } from "./fixtures/svgToFake.js";
import { M0, frame } from "./fixtures/pdfAnnotationsFixture.js";

// constraint #70 — dock stairs take door slots; doors draw as wall marks
const slotsFor = (len, oc = 12) => { const out = []; for (let c = oc / 2; c < len; c += oc) out.push(c); return out; };

describe("dockStairEveryOf", () => {
  it("defaults a missing or garbage setting to 100 ft", () => {
    expect(DOCK_STAIR_EVERY_DEFAULT).toBe(100);
    expect(dockStairEveryOf(undefined)).toBe(100);
    expect(dockStairEveryOf({})).toBe(100);
    expect(dockStairEveryOf({ dockStairEvery: "x" })).toBe(100);
  });
  it("0 or negative means no stairs; a number is kept", () => {
    expect(dockStairEveryOf({ dockStairEvery: 0 })).toBe(0);
    expect(dockStairEveryOf({ dockStairEvery: -5 })).toBe(0);
    expect(dockStairEveryOf({ dockStairEvery: 150 })).toBe(150);
  });
});

describe("pickDockStairs / splitDockStairs", () => {
  it("one stair per full 100 ft of wall, each taking one door slot", () => {
    const slots = slotsFor(600);
    const { doors, stairs } = splitDockStairs(slots, 0, 600, 100);
    expect(stairs).toHaveLength(6);
    expect(doors).toHaveLength(slots.length - 6);
    for (const s of stairs) expect(slots).toContain(s);
    for (const s of stairs) expect(doors).not.toContain(s);
  });
  it("spreads stairs evenly, none at a corner", () => {
    const stairs = pickDockStairs(slotsFor(400), 0, 400, 100);
    expect(stairs).toHaveLength(4);
    expect(stairs[0]).toBeGreaterThan(30);
    expect(stairs[3]).toBeLessThan(370);
    const gaps = stairs.slice(1).map((s, i) => s - stairs[i]);
    for (const g of gaps) expect(Math.abs(g - 100)).toBeLessThanOrEqual(12);
  });
  it("a wall shorter than the spacing gets none; 0 turns them off", () => {
    expect(pickDockStairs(slotsFor(90), 0, 90, 100)).toEqual([]);
    expect(splitDockStairs(slotsFor(600), 0, 600, 0).stairs).toEqual([]);
    expect(splitDockStairs(slotsFor(600), 0, 600, 0).doors).toHaveLength(slotsFor(600).length);
  });
  it("never takes more slots than exist and never the same slot twice", () => {
    const s = pickDockStairs([50, 62], 0, 1000, 100);
    expect(s).toEqual([50, 62]);
    expect(pickDockStairs([], 0, 1000, 100)).toEqual([]);
  });
  it("works on a run that does not start at zero", () => {
    const slots = slotsFor(300).map((c) => c + 50);
    const st = pickDockStairs(slots, 50, 350, 100);
    expect(st).toHaveLength(3);
    for (const c of st) expect(c).toBeGreaterThan(50);
  });
});

describe("dockMarkShapes", () => {
  const run = { doors: [6, 18], stairs: [30], doorWidth: 9, doorOC: 12 };
  it("far out: seals only, never thinner than the minimum", () => {
    const ppf = 0.1;
    const sh = dockMarkShapes(run, ppf);
    expect(sh.detail).toBe(false);
    expect(sh.seals).toHaveLength(2);
    expect(sh.bumpers).toHaveLength(0);
    expect(sh.overhead).toHaveLength(0);
    expect(sh.treads).toHaveLength(0);
    const depth = Math.max(...sh.seals[0].map((p) => p[1]));
    expect(depth * ppf).toBeGreaterThanOrEqual(DOCK_SEAL_MIN_PX - 1e-9);
    expect(sh.stairs).toHaveLength(1);
  });
  it("close in: bumpers, dashed overhead door inside the wall, stair treads", () => {
    const ppf = DOCK_MARK_DETAIL_PX / 12 + 0.1;
    const sh = dockMarkShapes(run, ppf);
    expect(sh.detail).toBe(true);
    expect(sh.bumpers).toHaveLength(4);
    expect(sh.overhead).toHaveLength(2);
    for (const l of sh.overhead) for (const [, v] of l) expect(v).toBeLessThan(0);
    expect(sh.treads.length).toBeGreaterThan(0);
  });
  it("the seal sits outside the wall and spans the door plus its lips", () => {
    const sh = dockMarkShapes(run, 2);
    const us = sh.seals[0].map((p) => p[0]), vs = sh.seals[0].map((p) => p[1]);
    expect(Math.min(...vs)).toBe(0);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(10);
  });
  it("the stair is one outline outside the wall", () => {
    const sh = dockMarkShapes(run, 2);
    for (const [, v] of sh.stairs[0]) expect(v).toBeGreaterThanOrEqual(0);
    expect(sh.stairs[0].length).toBe(8);
  });
  it("nothing for a bad view", () => {
    expect(dockMarkShapes(run, 0).seals).toEqual([]);
  });
});

/* The real renderer → the editable-PDF walker: a building and a truck court painted after it, then the dock marks pass. The marks
 * become ONE "Dock doors" Stamp per building, ordered after the court, and nothing is flattened into the page. */

describe("dock marks on the canvas and in the editable PDF", () => {
  const B = { id: "b1", type: "building", cx: 0, cy: 0, w: 600, h: 250, rot: 0, dock: "cross" };
  const f2p = (p) => ({ x: p.x * 2 + 700, y: p.y * 2 + 400 });
  const H = { startMoveEl() {}, onElDouble() {}, startDimMove() {}, onDimNumberDown() {}, onElContext() {} };
  const render = (settings) => {
    const nb = resolveElNeighbors([B], settings);
    return renderToStaticMarkup(createElement("svg", { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 1400 800" },
      createElement(ElNode, { el: B, f2p, isSel: false, tool: "select", settings, H, nb: nb.get("b1"), dimHidden: false, roadNet: null, lf: null, editingCorners: false }),
      createElement(DockMarksNode, { el: B, f2p, settings, nb: nb.get("b1"), lf: null })));
  };
  it("draws stairs on each dock wall at the default spacing, and none when the Standard is 0", () => {
    const on = render({ showDocks: true, showGrid: true });
    expect(on).toContain('data-dock-marks="b1"');
    expect((on.match(/data-dock-stairs/g) || []).length).toBe(2); // one stair path per dock wall
    const off = render({ showDocks: true, showGrid: true, dockStairEvery: 0 });
    expect(off).not.toContain("data-dock-stairs");
    expect(off).toContain("data-dock-seals");
  });
  it("draws nothing with docks hidden", () => {
    expect(render({ showDocks: false, showGrid: true })).not.toContain("data-dock-marks");
  });
  it("the stairs take door slots: the resolved runs lose one door per stair", () => {
    const nOn = resolveElNeighbors([B], { showDocks: true }).get("b1").dockPlan.runs;
    const nOff = resolveElNeighbors([B], { showDocks: true, dockStairEvery: 0 }).get("b1").dockPlan.runs;
    for (const s of Object.keys(nOn)) {
      expect(nOn[s].stairs.length).toBe(6);
      expect(nOff[s].doors.length - nOn[s].doors.length).toBe(nOn[s].stairs.length);
    }
  });
  it("becomes a 'Dock doors' Stamp, after the building, never flattening anything", () => {
    const clone = svgToFake(render({ showDocks: true, showGrid: true }));
    const r = extractMarkupAnnotations(clone, { markups: [], els: [B], f2p: (p) => p });
    const fams = r.descriptors.map((d) => `${d.family}:${d.id}`);
    expect(fams).toEqual(["building:b1", "dock-doors:b1"]);
    expect(r.flattened).toEqual([]);
    const ann = buildAnnotations(r.descriptors, { M0, frame, patterns: r.patterns });
    const list = ann.annots || ann.annotations || ann;
    const s = JSON.stringify(list);
    expect(s).toContain("Dock doors");
    expect(s).not.toContain("(unmapped)");
  });
});
