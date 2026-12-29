/* "It should just be, you know, split evenly, with the ends being like the control for … the parking islands" and "why do those north islands take up 2 spaces?"
 * (owner, 2026-12-29, Goose Creek PII - Walmart). Every island setting, with and without a loop and cross aisles, whole and cut by roads square and at an angle,
 * whole and split into rows, at several rotations: read through `fieldInsidesOf`, the one answer the drawing, the Yield and the PDF share. */
import { describe, it, expect } from "vitest";
import { LINE_UP_SLACK, evenStarts, sharedEvenStarts, islandStarts } from "../src/workspaces/site-planner/lib/parkingIslands.js";
import { fieldInsidesOf } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { stallFieldLayout } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";
import { splitPiecesOf, pieceLook } from "../src/workspaces/site-planner/lib/parkStack.js";
import { roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";

const S = { stallW: 10, stallDepth: 18, aisle: 24, parkAngle: 90, parkSetbackFt: 5, trailerL: 53, trailerW: 12, trailerAisle: 60, hidden: {} };
const W = 724, H = 240;                                                      // four modules: rows back to back at y 60, 120, 180
const turn = (x, y, deg) => { const t = (deg * Math.PI) / 180; return { x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) }; };
const lot = (cfg, rot = 0) => ({ id: "F", type: "parking", cx: 0, cy: 0, w: W, h: H, rot, cfg });
/** a road through points given in the lot's own feet */
const road = (id, pts, rot, setback) => { const q = pts.map(([x, y]) => turn(x - W / 2, y - H / 2, rot)); return { id, type: "road", cx: 0, cy: 0, w: 9, h: 9, rot: 0, pts: q, vtx: q.map(() => ({})), curb: 0.5, travelW: 30, roadClass: "aisle", parkSetbackFt: setback }; };
const ROADS = {
  none: () => [],
  square: (rot) => [road("sq", [[-12, -200], [-12, 460]], rot, 0)],                     // runs across one end, square to the rows
  "square, off the grid": (rot) => [road("sq", [[-6.5, -200], [-6.5, 460]], rot, 0)],
  angled: (rot) => [road("an", [[430, 330], [860, 20]], rot, 5)],                          // cuts the far corner
  steep: (rot) => [road("st", [[520, 420], [820, -140]], rot, 5)],
  both: (rot) => [road("sq", [[-9, -200], [-9, 460]], rot, 0), road("an", [[430, 330], [860, 20]], rot, 5)],
};
const ISLANDS = {
  none: undefined,
  "12 a run": { kind: "spacing", value: 12, ends: true }, "12 a run, open ends": { kind: "spacing", value: 12, ends: false }, "7 a run": { kind: "spacing", value: 7, ends: true },
  "15 a run, two wide": { kind: "spacing", value: 15, ends: true, width: 2 }, "6 a row": { kind: "perRow", value: 6, ends: true }, "4 a row, open ends": { kind: "perRow", value: 4, ends: false }, "7%": { kind: "percent", value: 7, ends: true },
};
const CONNECT = { "never joined": undefined, "cross aisles only": { ends: "none", every: 300, open: true }, "looped with a cross aisle": { ends: "drive", every: 400 }, looped: { ends: "drive", every: 0 }, "back-out": { ends: "backout", every: 0 } };
const insides = (els) => fieldInsidesOf({ els, settings: S, junctions: [], roads: els.filter((e) => e.type === "road"), stripOf: (r) => roadStripRing(r, S), halfOf: (r) => r.travelW / 2 + 0.5, isHidden: () => false, rowOf: () => null });

/** every row of the lot as what stands in each slot: s stall · i island · x nothing (road, drive, corner) */
function rowsOf(el, els) {
  const lay = stallFieldLayout(el, S), ins = insides(els).get(el.id), trim = ins && ins.trim, gone = new Set(((ins && ins.clip && ins.clip.removed) || []).map((r) => `${r.band}:${r.k}`)), back = new Set((trim && trim.restored) || []);
  const rows = new Map();
  for (const c of lay.cells) {
    const key = `${c.band}:${c.k}`, placed = gone.has(key) && trim && trim.islandTrees.some((t) => Math.abs(t.x0 - c.x0) < 1e-6 && Math.abs(t.y0 - c.y0) < 1e-6);
    if (!rows.has(c.band)) rows.set(c.band, []);
    rows.get(c.band).push({ ...c, key, is: gone.has(key) ? (placed ? "i" : "x") : c.island && !back.has(key) ? "i" : "s" });
  }
  return { lay, trim, clip: ins && ins.clip, rows: [...rows.values()], back, gone };
}
/** [length of each run of stalls], broken into the stretches the lot's own drives and the road leave */
const stretches = (row) => { const out = []; let cur = null, last = null; for (const c of row) { if (last !== null && c.k !== last + 1) cur = null; last = c.k; if (c.is === "x") { cur = null; continue; } if (!cur) { cur = []; out.push(cur); } cur.push(c); } return out; };
const runsIn = (st) => { const out = []; let n = 0; for (const c of st) { if (c.is === "s") n++; else { if (n) out.push(n); n = 0; } } if (n) out.push(n); return out; };

describe("the spacing rule itself", () => {
  it("runs between the ends never differ by more than one stall", () => {
    for (let n = 3; n < 90; n++) for (const width of [1, 2, 3]) for (const value of [4, 7, 12]) for (const ends of [true, false]) {
      const starts = islandStarts(n, { kind: "spacing", value, ends, width }), runs = [];
      let at = 0;
      for (const p of [...starts, n]) { if (p > at) runs.push(p - at); at = p + width; }
      expect(Math.max(...runs) - Math.min(...runs), `${n} slots, ${value} a run`).toBeLessThanOrEqual(1);
      if (n > 2 * width + 1) expect(Math.max(...runs)).toBeLessThanOrEqual(value);
    }
  });
  it("one end can close without the other (a stretch that starts at a drive)", () => {
    expect(islandStarts(14, { kind: "spacing", value: 12, ends: false, width: 1 }, 0, 0, { l: true, r: false })).toEqual([0, 7]);
  });
  it("two rows back to back share their columns even when a road ends one sooner, and neither gets an island it doesn't need", () => {
    const [a, b] = sharedEvenStarts([{ lo: 1, hi: 26, need: 2 }, { lo: 1, hi: 19, need: 1 }], 1, 12);
    expect(a.length).toBe(2); expect(b.length).toBe(1);
    expect(a).toContain(b[0]);
    expect(sharedEvenStarts([{ lo: 1, hi: 26, need: 2 }], 1, 12)[0]).toEqual(evenStarts(1, 26, 2));
  });
});

for (const [cn, connect] of Object.entries(CONNECT)) for (const [rn, roads] of Object.entries(ROADS)) describe(`${cn}, road: ${rn}`, () => {
  for (const [iname, islands] of Object.entries(ISLANDS)) it(`islands: ${iname}`, () => {
    const seen = [];
    for (const rot of [0, 88.5]) {
      const el = lot({ ...(islands ? { islands } : {}), ...(connect ? { connect } : {}) }, rot), els = [el, ...roads(rot)];
      const R = rowsOf(el, els), tag = `rot ${rot}`;
      const counted = R.rows.flat().filter((c) => c.is === "s").length;
      expect(R.clip ? R.clip.count : R.lay.count, `${tag}: the count is the stalls drawn`).toBe(counted);
      expect(siteMetrics(els, [], [], S).stalls).toBe(counted);
      for (const k of R.back) { const [b, i] = k.split(":").map(Number); expect(R.rows.flat().find((c) => c.band === b && c.k === i).island, "only an island comes back as a stall").toBe(true); }
      for (const row of R.rows) for (const st of stretches(row)) {
        const runs = runsIn(st);
        if (!islands || !runs.length) continue;
        if (islands.kind === "spacing") expect(Math.max(...runs), `${tag} row ${st[0].band}: ${runs}`).toBeLessThanOrEqual(islands.value);
        // rows that share an island with the row behind them may give up a stall or two of evenness to line up; everything else is even
        expect(Math.max(...runs) - Math.min(...runs), `${tag} row ${st[0].band}: ${runs}`).toBeLessThanOrEqual(rn === "none" || rn.startsWith("square") ? 1 : LINE_UP_SLACK);
      }
      seen.push(counted);
    }
    expect(seen[1]).toBe(seen[0]);                                          // turning the lot changes nothing
  });
});

describe("an end island is one island deep", () => {
  for (const off of [-15, -13, -11, -9, -7, -5, -3, -1]) it(`a drive square across the row ends, ${off} ft`, () => {
    for (const connect of [{ ends: "none", every: 400, open: true }, { ends: "drive", every: 400 }]) {
      const el = lot({ islands: ISLANDS["12 a run"], connect }), els = [el, road("sq", [[off, -200], [off, 460]], 0, 0)], { trim } = rowsOf(el, els);
      if (!trim) continue;
      for (const y of [69, 78, 87, 129]) {                                   // through the rows between the aisles, along the first planted ground after the drive
        const ink = []; for (let x = 0; x < 120; x += 0.25) if (trim.islands.some((r) => inside({ x, y: y === 78 ? 51 : y }, r))) ink.push(x);
        const depths = []; for (const x of ink) { const d = depths[depths.length - 1]; if (d && x - d[1] < 0.3) d[1] = x; else depths.push([x, x]); }
        for (const [a, b] of depths) expect(b - a, `y ${y}: an island ${(b - a).toFixed(1)} ft deep`).toBeLessThan(1.35 * S.stallW);
      }
    }
  });
});
const inside = (p, r) => { let i = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) if ((r[a].y > p.y) !== (r[b].y > p.y) && p.x < ((r[b].x - r[a].x) * (p.y - r[a].y)) / (r[b].y - r[a].y) + r[a].x) i = !i; return i; };

describe("a lot split into rows keeps the same islands and the same count", () => {
  const split = (el) => { let y = -el.h / 2; return splitPiecesOf(el, S).map((p, i) => { const o = turn(0, y + p.depth / 2, el.rot); y += p.depth; return { ...pieceLook(el), id: `s${i}`, type: p.kind === "aisle" ? "paving" : "parking", cx: el.cx + o.x, cy: el.cy + o.y, w: el.w, h: p.depth, rot: el.rot, ...(p.cfg ? { cfg: p.cfg } : {}), sideParkPiece: i }; }); };
  for (const [rn, roads] of Object.entries(ROADS)) for (const [cn, connect] of Object.entries(CONNECT)) it(`${cn}, road: ${rn}`, () => {
    for (const name of ["none", "12 a run", "7 a run", "6 a row"]) {
      const el = lot({ ...(ISLANDS[name] ? { islands: ISLANDS[name] } : {}), ...(connect ? { connect } : {}) }), rs = roads(0), pieces = split(el);
      expect(siteMetrics([...pieces, ...rs], [], [], S).stalls, name).toBe(siteMetrics([el, ...rs], [], [], S).stalls);
    }
  });
});
