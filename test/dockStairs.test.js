import { describe, it, expect } from "vitest";
import { DOCK_STAIR_EVERY_DEFAULT, dockStairEveryOf, pickDockStairs, splitDockStairs } from "../src/workspaces/site-planner/lib/dockStairs.js";
import { dockMarkShapes, dockMarkTier, DOCK_MARK_DETAIL_PX, DOCK_MARK_FAR_PX, DOCK_STAIR, DOCK_STAIR_OUT, SHEET_DEPTH_PT, SHEET_FAR_PT, SHEET_GAP_PT, sheetMarkDepthFt } from "../src/workspaces/site-planner/lib/dockMarks.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MARKER_DEPTH_FT, newRampRecord, rampParts } from "../src/workspaces/site-planner/lib/driveInRamp.js";
import { ElNode, ElDimNode, DockMarksNode, resolveElNeighbors } from "../src/workspaces/site-planner/components/elementRender.jsx";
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

describe("dockMarkShapes (A · Fine lines, true scale)", () => {
  const run = { doors: [6, 18, 42], stairs: [30], doorWidth: 9, doorOC: 12 };
  const nearPpf = DOCK_MARK_DETAIL_PX / 12 + 0.1, midPpf = (DOCK_MARK_FAR_PX + 1) / 12, farPpf = (DOCK_MARK_FAR_PX - 1) / 12;
  it("picks the tier from one door module's size on screen", () => {
    expect(dockMarkTier(12, nearPpf)).toBe("near");
    expect(dockMarkTier(12, midPpf)).toBe("mid");
    expect(dockMarkTier(12, farPpf)).toBe("far");
  });
  it("far out: no per-door marks, ONE fine line broken at each stair", () => {
    const sh = dockMarkShapes(run, farPpf);
    expect(sh.tier).toBe("far");
    expect(sh.brackets).toHaveLength(0);
    expect(sh.stairs).toHaveLength(0);
    expect(sh.line).toHaveLength(2); // split by the one stair
    expect(sh.line[0][1][0]).toBeLessThan(30);
    expect(sh.line[1][0][0]).toBeGreaterThan(30);
    expect(sh.line[0][0][0]).toBe(0);  // first door 6 - module/2
    expect(sh.line[1][1][0]).toBe(48); // last door 42 + module/2
  });
  it("nothing is held at a minimum screen size: marks are the same feet at every zoom", () => {
    const a = dockMarkShapes(run, midPpf), b = dockMarkShapes(run, nearPpf * 10);
    expect(a.brackets).toEqual(b.brackets);
    expect(a.stairs).toEqual(b.stairs);
  });
  it("a door is an open bracket outside the wall spanning the door leaf", () => {
    const sh = dockMarkShapes(run, midPpf);
    expect(sh.brackets).toHaveLength(3);
    const br = sh.brackets[0];
    expect(br).toHaveLength(4);
    expect(br[0][1]).toBe(0); expect(br[3][1]).toBe(0);
    expect(br[3][0] - br[0][0]).toBeCloseTo(9);
    for (const [, v] of br) expect(v).toBeGreaterThanOrEqual(0);
  });
  /* Owner 2026-12-29: "reference whatever architectural drawings you have and just copy those dock stairs" (Grand Port A203, Mesa A435-A), and
   * "remove the arrows". The flight still runs straight out from the wall (owner 2026-12-17: never along it). */
  const bigPpf = 8;
  it("a stair is the architect's L: a 5 ft deep landing at the wall with its spare side to one end, the flight straight out", () => {
    const { stairs } = dockMarkShapes(run, midPpf);
    expect(stairs).toHaveLength(1);
    const [s] = stairs, us = s.map((p) => p[0]), vs = s.map((p) => p[1]);
    expect(s).toHaveLength(6);
    expect(Math.min(...vs)).toBe(0);                                              // starts at the wall face
    expect(Math.max(...vs)).toBeCloseTo(11.4, 1);                                 // Mesa A435-A: 11'-6" to the bottom riser
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(DOCK_STAIR.width);
    expect((Math.max(...us) + Math.min(...us)) / 2).toBeCloseTo(30);              // centred on the door slot it takes
    const landing = s.filter((p) => p[1] === DOCK_STAIR.landing).map((p) => p[0]);
    expect(Math.max(...landing) - Math.min(...landing)).toBeCloseTo(4.9);         // the ~5 ft of landing beside the flight
    expect(DOCK_STAIR_OUT - DOCK_STAIR.landing).toBeGreaterThan(DOCK_STAIR.flight); // the flight is longer OUT than along the wall
  });
  it("treads run across the flight; door swing, handrails and bollards join close up; NO arrow at any zoom", () => {
    expect(dockMarkShapes(run, midPpf).treads).toHaveLength(0);
    const near = dockMarkShapes(run, bigPpf);
    expect(near.treads).toHaveLength(DOCK_STAIR.risers - 1);                      // the last riser is the outline's own edge
    for (const [a, b] of near.treads) expect(a[1]).toBe(b[1]);
    expect(near.fittings).toHaveLength(6);                                        // leaf, swing, two handrails, two bollards
    for (let ppf = 0.1; ppf < 60; ppf *= 1.4) for (const sheet of [false, true]) {
      const sh = dockMarkShapes(run, ppf, { sheet });
      expect(sh).not.toHaveProperty("arrows");
      for (const t of sh.treads) expect(t).toHaveLength(2);
    }
  });
  it("the landing narrows, never overlaps, when a door, a ramp, another stair or the end of the wall is close", () => {
    const span = (r) => dockMarkShapes({ doorWidth: 9, doorOC: 12, ...r }, 2).stairs.map((s) => [Math.min(...s.map((p) => p[0])), Math.max(...s.map((p) => p[0]))]);
    const [[a, b]] = span({ doors: [20, 38], stairs: [30], doorOC: 9 });           // doors leave 24.5 .. 33.5
    expect(a).toBeGreaterThan(24.5); expect(b).toBeLessThan(33.5);
    const [[c, d]] = span({ doors: [42], stairs: [30], ramps: [{ u0: 10, u1: 26 }] });
    expect(c).toBeGreaterThan(26); expect(d - c).toBeCloseTo(DOCK_STAIR.width);    // room on the other side, so it moves over whole
    const [[e]] = span({ doors: [], stairs: [6], startF: 3, endF: 60 });
    expect(e).toBeGreaterThan(3);
    const two = span({ doors: [], stairs: [30, 38] });
    expect(two[0][1]).toBeLessThan(two[1][0]);
  });
  it("the stair still sits inside its own door slot, clear of the neighbouring door brackets", () => {
    const sh = dockMarkShapes(run, nearPpf);
    const sU = sh.stairs.flat().map((p) => p[0]);
    for (const br of sh.brackets) {
      const bu = br.map((p) => p[0]);
      expect(Math.max(...bu) <= Math.min(...sU) || Math.min(...bu) >= Math.max(...sU)).toBe(true);
    }
  });
  it("no stairs: the far line is one unbroken run", () => {
    expect(dockMarkShapes({ ...run, stairs: [] }, farPpf).line).toHaveLength(1);
  });
  it("nothing for a bad view or an empty run", () => {
    expect(dockMarkShapes(run, 0).brackets).toEqual([]);
    expect(dockMarkShapes({ doors: [], stairs: [], doorWidth: 9, doorOC: 12 }, 2).line).toEqual([]);
  });
});

describe("dock marks on a PRINT (owner 2026-12-22: \"we're not showing doors on print\")", () => {
  const run = { doors: [6, 18, 42], stairs: [30], doorWidth: 9, doorOC: 12 };
  const ptPerFt = (ppf) => ppf * 0.75;
  const letterPpf = 0.3;                                   // a ~1,900 ft site on Letter: "far" on a monitor
  it("a whole-site Letter sheet keeps one mark per door where the screen would fold them into a line", () => {
    expect(dockMarkShapes(run, letterPpf).brackets).toHaveLength(0);
    const sh = dockMarkShapes(run, letterPpf, { sheet: true });
    expect(sh.brackets).toHaveLength(3);
    expect(sh.stairs.length).toBeGreaterThan(0);
    expect(sh.line).toHaveLength(0);
  });
  it("every mark stands clear of the wall line and of the next door, at any scale that draws single doors", () => {
    for (let ppf = SHEET_FAR_PT / 0.75 / 12; ppf < 4; ppf *= 1.15) {
      const { brackets } = dockMarkShapes(run, ppf, { sheet: true });
      expect(brackets).toHaveLength(3);
      expect(brackets[0][1][1] * ptPerFt(ppf)).toBeGreaterThanOrEqual(SHEET_DEPTH_PT - 1e-6);
      expect((brackets[1][0][0] - brackets[0][3][0]) * ptPerFt(ppf)).toBeGreaterThanOrEqual(Math.min(SHEET_GAP_PT, 3 * ptPerFt(ppf)) - 1e-6);
      expect(brackets[0][3][0] - brackets[0][0][0]).toBeGreaterThan(3);
    }
  });
  it("a big sheet prints the true-scale marks, identical to the screen's", () => {
    expect(dockMarkShapes(run, 6, { sheet: true })).toEqual(dockMarkShapes(run, 6));
  });
  it("too small for single doors: one line clear of the wall, broken at the stair", () => {
    const ppf = 0.15, sh = dockMarkShapes(run, ppf, { sheet: true });
    expect(sh.brackets).toHaveLength(0);
    expect(sh.line).toHaveLength(2);
    expect(sh.line[0][0][1] * ptPerFt(ppf)).toBeGreaterThanOrEqual(SHEET_DEPTH_PT - 1e-6);
  });
  it("a drive-in door marker uses the same floor, and is unchanged on screen", () => {
    expect(sheetMarkDepthFt(1.5, 4)).toBe(1.5);
    expect(sheetMarkDepthFt(1.5, letterPpf) * ptPerFt(letterPpf)).toBeCloseTo(SHEET_DEPTH_PT);
    const host = { id: "h", type: "building", cx: 0, cy: 0, w: 500, h: 250, rot: 0, dock: "cross" };
    const depthOf = (o) => { const xs = rampParts(host, newRampRecord("left", 100), { marker: true, ...o }).ring.map((p) => p.x); return Math.max(...xs) - Math.min(...xs); };
    expect(depthOf({})).toBeCloseTo(MARKER_DEPTH_FT);
    expect(depthOf({ markerDepthFt: 6 })).toBeCloseTo(6);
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
    expect(off).toContain("data-dock-doors");
  });
  it("a door is open on screen and pale-filled on a print, so it reads over an aerial (2026-12-22)", () => {
    const settings = { showDocks: true, showGrid: true }, nb = resolveElNeighbors([B], settings).get("b1");
    const door = (lf) => (renderToStaticMarkup(createElement("svg", null, createElement(DockMarksNode, { el: B, f2p, settings, nb, lf }))).match(/<path data-dock-doors[^>]*>/) || [""])[0];
    expect(door(null)).toContain('fill="none"');
    expect(door({ ppf: 0.3, k: 1, sheet: true, strokeZk: 1 })).toContain('fill="#eef1f4"');
  });
  /* 2026-12-22: the tree gate and the trunk's minimum read the screen's zoom, so an export from far out dropped every tree (or painted it trunk-brown). */
  it("island trees print the same whatever zoom the export was taken from", () => {
    const lot = { id: "k1", type: "parking", cx: 0, cy: 0, w: 400, h: 200, rot: 0, cfg: { islands: { kind: "spacing", value: 10, ends: true } } };
    const settings = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90 }, nb = resolveElNeighbors([lot], settings).get("k1");
    const trees = (vppf, sheetPpf) => {
      const f = (p) => ({ x: p.x * vppf + 700, y: p.y * vppf + 400 }), lf = sheetPpf ? { ppf: sheetPpf, k: vppf / sheetPpf, sheet: true, strokeZk: 1 } : null;
      const svg = renderToStaticMarkup(createElement("svg", null, createElement(ElNode, { el: lot, f2p: f, isSel: false, tool: "select", settings, H, nb, dimHidden: false, roadNet: null, lf, editingCorners: false })));
      return { n: (svg.match(/park-island-tree/g) || []).length, trunk: Math.max(0, ...[...svg.matchAll(/<circle[^>]* r="([\d.]+)" fill="#5e4b32"/g)].map((m) => +m[1] / vppf)) };
    };
    const near = trees(1.2, 0.2), far = trees(0.04, 0.2);
    expect(near.n).toBeGreaterThan(0);
    expect(far.n).toBe(near.n);
    expect(far.trunk).toBeCloseTo(near.trunk, 4);
    expect(far.trunk).toBeLessThan(3);           // feet: a trunk, not the whole canopy
    expect(trees(0.04, null).n).toBe(0);         // the screen still drops specks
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
  it("stays ABOVE the truck court when the red dimensions draw in their own late pass (owner 2026-12-22: the default PDF hid the doors, ramps and bump-outs)", () => {
    const C = { id: "c1", type: "paving", cx: 0, cy: 195, w: 600, h: 140, rot: 0 };
    const D = { id: "d1", type: "building", cx: -270, cy: 155, w: 60, h: 60, rot: 0, dock: "none", noLabel: true, attachedTo: "b1", dogEar: { side: "bottom", sign: -1, proj: 60, along: 60 } };
    const settings = { showDocks: true, showGrid: true, showDims: true }, els = [B, C, D], nb = resolveElNeighbors(els, settings);
    const svg = renderToStaticMarkup(createElement("svg", { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 1400 1000" },
      ...els.map((el) => createElement(ElNode, { key: el.id, el, f2p, isSel: false, tool: "select", settings, H, nb: nb.get(el.id), dimHidden: false, roadNet: null, lf: null, editingCorners: false })),
      createElement(DockMarksNode, { key: "dm", el: B, f2p, settings, nb: nb.get("b1"), lf: null }),
      ...els.map((el) => createElement(ElDimNode, { key: `dim-${el.id}`, el, f2p, isSel: false, tool: "select", settings, H, nb: nb.get(el.id), dimHidden: false, lf: null }))));
    expect(svg).toContain('data-el-dim-pass="c1"'); // precondition: the court really has a late dimension
    const r = extractMarkupAnnotations(svgToFake(svg), { markups: [], els, f2p: (p) => p });
    // The building paints first, as on screen: its bump-out is drawn by the building itself, so it no longer lifts the building over the court (B2671454).
    // The court cannot hide the bump-out, because it is clipped back around the building and its bump-outs.
    expect(r.descriptors.map((d) => `${d.family}:${d.id}`)).toEqual(["building:b1", "element:c1", "dock-doors:b1", "dimension:b1", "dimension:c1"]);
    expect(svg).toMatch(/data-feature="el:c1"[\s\S]*?clip-path="url\(#/);
    expect(r.flattened).toEqual([]);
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
