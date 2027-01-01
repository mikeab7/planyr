/* The outer drive of a shaped car lot along a side that runs with its rows (owner, 2026-12-29: "this shouldn't really happen … this is ridiculous", about a corner pulled a
 * little off square that planted half a double row and swung a drive round the outside of it). The two lots are his, by their points; the third is a turned copy. */
import { describe, it, expect } from "vitest";
import { carStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { ringMinusTrim, stallFieldLayout, roadTrimOf } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";
import { lotShapeOf, rowLines, idleEdges, toWorld, withLotShape } from "../src/workspaces/site-planner/lib/lotShape.js";
import { reshaped } from "../src/workspaces/site-planner/lib/lotReshape.js";
import { distToSegment, pointInRing, ringArea } from "../src/workspaces/site-planner/lib/ringMath.js";

const SET = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90, parkSetbackFt: 5 };
const P = (a) => a.map(([x, y]) => ({ x, y }));
const lotOf = (w, h, pts, cfg, rot = 0) => withLotShape({ id: "lot", type: "parking", cx: 0, cy: 0, w, h, rot, cfg: { stallW: 10, stallDepth: 20, islands: { ends: true, kind: "spacing", value: 12 }, ...cfg } }, P(pts));
const PII = (rot) => lotOf(723.64, 370.45, [[0, 0], [723.64, 0], [723.64, 125.29], [399.61, 364], [299.23, 370.45], [0, 370.45]], { connect: { ends: "drive", every: 400 } }, rot);
const PIII = (rot) => lotOf(683, 320, [[0, 0], [683, 0], [683, 174.08], [627.51, 272.96], [568.5, 320], [0, 320]], { connect: { ends: "drive", every: 300 } }, rot);
const move = (lot, ch) => { const pts = lotShapeOf(lot).map((p) => ({ ...p })); for (const [i, dx, dy] of ch) { pts[i].x += dx; pts[i].y += dy; } return reshaped([lot], "lot", pts, SET); };
const layOf = (lot) => ({ lay: stallFieldLayout(lot, SET), trim: roadTrimOf(lot, SET, [], () => null) });
const base = (lot) => move(lot, []).count;

describe("a small drag is a small change", () => {
  const one = [-6, -4, -2, -1, 1, 2, 4, 6];
  for (const rot of [0, 88.5]) {
    it(`PII, turned ${rot}: the west side (its outer aisle has room to spare) and the slant keep their rows`, () => {
      const lot = PII(rot), n = base(lot);
      for (const d of one) for (const [name, ch] of [["corner", [[5, 0, d]]], ["whole side", [[5, 0, d], [4, 0, d]]], ["middle point", [[4, 0, d]]], ["slant", [[3, 0, d]]], ["slant end", [[2, 0, d]]]]) {
        expect(Math.abs(move(lot, ch).count - n), `${name} ${d}`).toBeLessThanOrEqual(6);
      }
    });
    it(`PII, turned ${rot}: the first row's side keeps its row too, pulled out or in`, () => {
      const lot = PII(rot), n = base(lot);
      for (const d of [-6, -3, -1, 1, 3]) expect(Math.abs(move(lot, [[0, 0, d]]).count - n), `corner ${d}`).toBeLessThanOrEqual(6);
    });
  }
  it("other set-ups of the same lot: no loop, a back-out space, no islands, rows hung from the far side", () => {
    for (const cfg of [{ connect: undefined }, { connect: { ends: "backout", every: 0 } }, { islands: undefined }, { flipDepth: true }]) {
      const p = PII(0), lot = { ...p, cfg: { ...p.cfg, ...cfg } }, n = base(lot);
      for (const d of cfg.flipDepth ? [1, 3, 6] : [-6, -3, 3, 6]) expect(Math.abs(move(lot, [[5, 0, d]]).count - n), `${JSON.stringify(cfg)} ${d}`).toBeLessThanOrEqual(6);
    }
  });
  it("PIII: pulled out, a side that ends on a row keeps every stall of it", () => {
    const lot = PIII(0), n = base(lot);
    for (const d of [1, 2, 6, 12, 18]) for (const ch of [[[5, 0, d]], [[4, 0, d]], [[0, 0, -d]], [[1, 0, -d]]]) expect(move(lot, ch).count, `${JSON.stringify(ch)}`).toBeGreaterThanOrEqual(n - 2);
  });
});

describe("what it lays", () => {
  it("the curb band outside a row's own face stays (the lawn beyond the drive ends at the lot's rectangle)", () => {
    const { trim } = layOf(PIII(0)), band = ringMinusTrim(P([[0, 320], [683, 320], [683, 320.5], [0, 320.5]]), trim);
    expect(band.reduce((t, r) => t + Math.abs(ringArea(r)), 0)).toBeGreaterThan(0.5 * 500);
  });
  const cases = [["PII", PII(0), []], ["PII corner in", PII(0), [[5, 0, -18]]], ["PII corner far in", PII(0), [[5, 0, -50]]], ["PII middle in", PII(0), [[4, 0, -30]]], ["PII corner out", PII(0), [[5, 0, 8]]], ["PIII", PIII(0), []], ["PIII corner in", PIII(0), [[5, 0, -10]]], ["PIII slant in", PIII(0), [[3, -20, -20]]]];
  for (const [name, lot, ch] of cases) it(`${name}: no planted strip along a row, no scrap, every stall whole inside the outline`, () => {
    const { lot: now, count } = move(lot, ch), { lay, trim } = layOf(now), shape = lotShapeOf(now);
    for (const r of trim.islands) {
      const xs = r.map((p) => p.x), long = Math.max(...xs) - Math.min(...xs);
      expect(long, "an island never runs along the row").toBeLessThan(105);
      expect(ringArea(r)).toBeGreaterThan(60);
    }
    const gone = new Set(trim.removed.map((c) => `${c.band}:${c.k}`)), back = new Set(trim.restored);
    const kept = lay.cells.filter((c) => (c.island ? back.has(`${c.band}:${c.k}`) : !gone.has(`${c.band}:${c.k}`)));
    expect(kept.length).toBe(count);
    for (const c of kept) for (const [x, y] of [[c.x0 + 0.6, c.y0 + 0.6], [c.x1 - 0.6, c.y0 + 0.6], [c.x0 + 0.6, c.y1 - 0.6], [c.x1 - 0.6, c.y1 - 0.6]]) expect(pointInRing({ x, y }, shape)).toBe(true);
  });
  it("ground beyond the outer drive is lawn, not paving: a corner pulled out adds almost none", () => {
    const a = layOf(move(PII(0), []).lot).trim.pavedArea, b = layOf(move(PII(0), [[5, 0, 8]]).lot).trim.pavedArea;
    expect(Math.abs(a - b)).toBeLessThan(400);
  });
});

describe("rows that stay where they are", () => {
  it("a lot whose rows start part-way down lays out the same rows, moved", () => {
    const cfg = { ...SET, connect: { ends: "drive", every: 300 } }, a = carStalls(400, 300, cfg), b = carStalls(400, 310, { ...cfg, shape: { rows: 10 } });
    expect(b.count).toBe(a.count);
    expect(b.bands.map((q) => q.y)).toEqual(a.bands.map((q) => q.y + 10));
    expect(b.aisles).toEqual(a.aisles.map((q) => ({ y0: q.y0 + 10, y1: q.y1 + 10 })));
    expect(b.connect.crosses.map((c) => c.y0)).toEqual(a.connect.crosses.map((c) => c.y0 + 10));
  });
  it("a corner of the first side pulled out leaves every row on the same ground", () => {
    const lot = PII(30), was = toWorld(lot, { x: 0, y: 44 }), { lot: now } = move(lot, [[0, 0, -6]]), y = stallFieldLayout(now, SET).cells.find((c) => c.band === 1).y0, is = toWorld(now, { x: 0, y });
    expect(Math.hypot(was.x - is.x, was.y - is.y)).toBeLessThan(0.05);
  });
  it("a dragged point is offered the depths where a row just fits, from where the rows start", () => {
    const el = { w: 400, h: 100, cfg: { shape: { pts: [], rows: 3 } } };
    expect(rowLines(el, SET).slice(0, 5)).toEqual([3, 21, 45, 63, 81]);
    expect(rowLines(el, { ...SET, flipDepth: true }).slice(0, 5)).toEqual([97, 79, 55, 37, 19]);
  });
});

it("the outline says where the paving stops short of it, and which part a street holds back", () => {
  const ring = P([[0, 0], [100, 0], [100, 50], [0, 50]]), held = P([[0, 0], [90, 0], [90, 50], [0, 50]]), paved = P([[0, 0], [90, 0], [90, 40], [0, 40]]);
  const idle = idleEdges(ring, held, [paved]);
  expect(idle.some((r) => r.road && r.pts.every((p) => p.x > 90))).toBe(true);
  expect(idle.some((r) => !r.road && r.pts.some((p) => p.y === 50 && p.x < 80))).toBe(true);
  expect(idleEdges(ring, ring, [ring])).toEqual([]);
});

describe("a road into a lot whose paving moved in", () => {
  const road = (pts, over = {}) => ({ id: "in", type: "road", pts, vtx: pts.map(() => ({})), travelW: 40, curb: 0.5, driveTee: { kind: "parking", targetId: "lot" }, ...over });
  const lot = { id: "lot", type: "parking", cx: 0, cy: 0, w: 600, h: 300, rot: 0, cfg: { stallW: 10, stallDepth: 20, aisle: 24, connect: { ends: "drive", every: 400 }, shape: { w: 600, h: 300, pts: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 300 }, { x: 0, y: 300 }] } } };
  const S = { stallW: 10, stallDepth: 20, aisle: 24, parkSetbackFt: 5 };
  const pull = (els, y) => reshaped(els, "lot", [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y }, { x: 0, y }], S);
  const endOf = (r) => r.els.find((e) => e.id === "in").pts.at(-1), depth = (r) => { const l = r.els.find((e) => e.id === "lot"); return Math.max(...r.bare.flat().map((p) => p.y)) - endOf(r).y + (l.rot || 0); };

  it("runs straight on over the lawn to the paving, and comes back when the lot grows again", () => {
    const a = pull([lot, road([{ x: 0, y: 500 }, { x: 0, y: 150 }])], 290);
    expect(Math.abs(depth(a))).toBeLessThan(0.6);
    expect(a.els[1].pts).toHaveLength(2);
    const lawn = a.els.find((e) => e.id === "lot"), back = reshaped(a.els, "lot", [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 300 }, { x: 0, y: 300 }], S);
    expect(lawn.h).toBeCloseTo(290, 0);
    expect(endOf(back).y).toBeGreaterThan(endOf(a).y);
    expect(endOf(back).x).toBeCloseTo(0, 3);
  });
  it("turns a slanted road square to the rows, and leaves a locked one alone", () => {
    const slant = [{ x: -500, y: 400 }, { x: -200, y: 150 }], cut = (r) => reshaped([lot, r], "lot", [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 250 }, { x: 0, y: 290 }], S);
    const a = cut(road(slant)), p = a.els[1].pts, n = p.length;
    if (n > 2) expect(Math.abs(p[n - 1].x - p[n - 2].x)).toBeLessThan(0.01);
    const q = p[n - 1], ring = a.bare[0];
    expect(Math.min(...ring.map((v, i) => distToSegment(q, v, ring[(i + 1) % ring.length])))).toBeLessThan(0.6);   // right on the paving
    expect(cut(road(slant, { locked: true })).els[1].pts).toEqual(slant);
  });
});
