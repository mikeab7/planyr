/* How a road enters a car lot (constraint #89, lib/driveEntry.js). A sweep, not an example: every side of the lot, angles, widths, a lot turned on the page, a road drawn either
 * way round, a plain lot, a joined lot (loop drives), a lot traced by another road, and landings dragged along and past both corners. Real pipeline throughout. */
import { describe, it, expect } from "vitest";
import { roadShapesOf, MIN_ISLAND_FT } from "../src/workspaces/site-planner/lib/driveEntry.js";
import { roadNetInputs, roadNetSteps, driveSteps } from "../src/workspaces/site-planner/lib/roadNetBuild.js";
import { rectFrame } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { roadCurbLines, roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";

const S = { stallW: 9, stallD: 18, aisle: 24 }, ISL = { ends: true, kind: "spacing", value: 12 };
const lot = (o = {}) => ({ id: "F", type: "parking", z: 1, cx: 0, cy: 0, w: 300, h: 120, rot: 0, ...o, cfg: { stallW: 9, stallDepth: 18, aisle: 24, islands: ISL, ...o.cfg } });
const FACES = { x0: { n: [-1, 0], at: (f, s) => [0, s], len: (f) => f.h }, x1: { n: [1, 0], at: (f, s) => [f.w, s], len: (f) => f.h }, y0: { n: [0, -1], at: (f, s) => [s, 0], len: (f) => f.w }, y1: { n: [0, 1], at: (f, s) => [s, f.h], len: (f) => f.w } };
const road = (f, face, s, ang, o = {}) => {
  const F = FACES[face], fr = rectFrame(f), a = (ang * Math.PI) / 180, [nx, ny] = F.n, [x, y] = F.at(f, s), d = { x: nx * Math.cos(a) - ny * Math.sin(a), y: nx * Math.sin(a) + ny * Math.cos(a) };
  const pts = [fr.toWorld({ x, y }), fr.toWorld({ x: x + d.x * 240, y: y + d.y * 240 })];
  if (o.flip) pts.reverse();
  return { id: o.id || "R", type: "road", z: 2, curb: 0.5, travelW: 30, roadClass: "public", vtx: [{}, {}], driveTee: { kind: "parking", flare: 0, returnR: 15, targetId: "F" }, pts, ...o };
};
const endOf = (sh, id = "R") => { const e = sh.trims.get(id)?.entry; return e && (e.s || e.e); };
const inRing = (r, p) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > p.y) !== (r[j].y > p.y) && p.x < ((r[j].x - r[i].x) * (p.y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c; return c; };
const inside = (rings, p) => rings.reduce((c, r) => c !== inRing(r, p), false);
/** sharpest turn along a line, in degrees, ignoring steps too short to have a heading */
const sharpest = (line) => { const q = line.filter((p, i) => !i || Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) > 0.05); let m = 0; for (let i = 1; i < q.length - 1; i++) { const a = Math.atan2(q[i].y - q[i - 1].y, q[i].x - q[i - 1].x), b = Math.atan2(q[i + 1].y - q[i].y, q[i + 1].x - q[i].x), t = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); m = Math.max(m, t); } return (m * 180) / Math.PI; };

/** every promise the entrance makes, checked on one scene; returns the entry */
async function check(els, label, { id = "R", face, aisle = 24, visible } = {}) {
  const T = els[0], R = els.find((e) => e.id === id), sh = roadShapesOf(els, S), end = endOf(sh, id);
  expect(end, `${label}: shaped`).toBeTruthy();
  expect(end.face, label).toBe(face);
  const trim = sh.trims.get(id), en = trim.entry, W = en.s ? en.pts[0] : en.pts[en.pts.length - 1], next = en.s ? en.pts[1] : en.pts[en.pts.length - 2], fr = rectFrame(T), l = fr.toLocal(W), F = FACES[face];
  const along = face[0] === "x" ? l.y : l.x, [lo, hi] = visible || [0, F.len(T)];
  expect(Math.abs(face[0] === "x" ? l.x - (face === "x1" ? T.w : 0) : l.y - (face === "y1" ? T.h : 0)), `${label}: ends on the lot`).toBeLessThan(0.01);
  expect(end.hwIn, `${label}: no wider than the aisle or, on a wider aisle, the road`).toBeLessThanOrEqual(Math.max(aisle, 0) / 2 + 0.01);
  expect(along - end.hwIn, `${label}: inside the lot's corner`).toBeGreaterThan(lo - 0.6);
  expect(along + end.hwIn, `${label}: inside the lot's corner`).toBeLessThan(hi + 0.6);
  for (const gap of [along - end.hwIn - lo, hi - along - end.hwIn]) expect(gap < 1.1 || gap > MIN_ISLAND_FT - 0.6, `${label}: no sliver at the corner (${gap})`).toBe(true);
  const lines = roadCurbLines(R, S, undefined, trim);
  expect(lines.length, label).toBe(2);
  for (const c of lines) {
    expect(sharpest(c), `${label}: smooth curb`).toBeLessThan(6);
    const e = [c[0], c[c.length - 1]].map((p) => fr.toLocal(p)).find((p) => Math.abs(face[0] === "x" ? p.x - (face === "x1" ? T.w : 0) : p.y - (face === "y1" ? T.h : 0)) < 1);
    expect(e, `${label}: each curb reaches the lot`).toBeTruthy();
  }
  const dir = fr.dirToLocal({ x: next.x - W.x, y: next.y - W.y }), out = Math.atan2(Math.abs(dir.x * F.n[1] - dir.y * F.n[0]), dir.x * F.n[0] + dir.y * F.n[1]);
  if (en.pts.length > R.pts.length) expect(out, `${label}: arrives square`).toBeLessThan(0.01);
  // nothing the road paves stands on the lot
  for (const p of roadStripRing(R, S, undefined, trim)) { const q = fr.toLocal(p); expect(q.x > 0.15 && q.x < T.w - 0.15 && q.y > 0.15 && q.y < T.h - 0.15, `${label}: road stays off the lot`).toBe(false); }
  // the picture, the count and the Yield agree, and the opening is open
  const n = driveSteps(roadNetSteps(await roadNetInputs(els, S))), lt = n.parkTrims.get("F"), clip = n.stallClips.get("F");
  const m = siteMetrics(els, [], [], S);
  if (clip) expect(m.stalls, `${label}: Yield = drawing`).toBe(clip.count);
  if (end.inside) {
    expect(lt, `${label}: islands drawn`).toBeTruthy();
    const depth = 9, q = face === "y1" ? T.h - depth : depth;
    for (const k of [-0.9, 0, 0.9]) expect(inside(lt.paved, { x: along + k * end.hwIn, y: q }), `${label}: opening is clear`).toBe(true);
    for (const r of end.inside.islands) { const w = Math.max(...r.map((p) => p.x)) - Math.min(...r.map((p) => p.x)); expect(w, `${label}: island width`).toBeGreaterThan(1.9); }
  }
  for (const d of sh.driveJunctions) if (d.sideId === id) for (const t of d.geom.throughTangents) { const q = fr.toLocal(t), s = face[0] === "x" ? q.y : q.x; expect(s, `${label}: no curb past the corner`).toBeGreaterThan(lo - 0.6); expect(s, `${label}: no curb past the corner`).toBeLessThan(hi + 0.6); }
  return { sh, end, along, m };
}

const widths = [20, 24, 30, 40, 48], angs = [-55, -30, -12, 0, 12, 30, 55];
describe("a road entering a car lot (constraint #89)", () => {
  for (const face of Object.keys(FACES)) for (const [kind, cfg] of [["plain", {}], ["joined", { connect: { ends: "drive", every: 400 } }]]) {
    it(`${face}, ${kind}: every angle and width narrows to the aisle, lands square and keeps off the corner`, async () => {
      const f = lot({ rot: face === "x0" ? 25 : 0, cfg }), mid = FACES[face].len(f) * 0.55;
      for (const travelW of widths) for (const a of angs) await check([f, road(f, face, mid, a, { travelW, flip: a > 0 })], `${travelW} ft at ${a}`, { face });
    });
    it(`${face}, ${kind}: dragged along the edge and past both corners`, async () => {
      const f = lot({ cfg }), len = FACES[face].len(f), step = face[0] === "x" ? 6 : 13;
      for (const a of [-40, 0, 40]) for (let s = 1; s < len; s += step) await check([f, road(f, face, s, a, { travelW: 40 })], `at ${s}, ${a}°`, { face });
    });
  }
  it("a wider aisle: a narrow road widens to it, never past it", async () => {
    const f = lot({ h: 132, cfg: { aisle: 30 } }), { end } = await check([f, road(f, "x0", 33, 30, { travelW: 20 })], "30 ft aisle", { face: "x0", aisle: 30 });
    expect(end.hwIn).toBeCloseTo(15, 6);
  });
  it("lines up with the loop drive when it lands beside it, on either end and either long side", async () => {
    const f = lot({ cfg: { connect: { ends: "drive", every: 400 } } });
    for (const face of ["y0", "y1"]) for (const s of [6, 28, f.w - 28, f.w - 6]) {
      const { along, end } = await check([f, road(f, face, s, 35, { travelW: 40 })], `${face} ${s}`, { face });
      expect(Math.min(along, f.w - along), "the road carries the loop straight on").toBeLessThan(16);
      expect(end.inside.islands.length, "only the row side needs an island").toBe(1);
    }
  });
  it("a lot another road cuts back (PII - Walmart): the entrance keeps off the corner you SEE, dragged along and past it, both ends", async () => {
    for (const connect of [undefined, { ends: "none", every: 400 }, { ends: "drive", every: 400 }]) for (const side of ["x0", "x1"]) {
      const f = lot({ w: 500, h: 240, cfg: { stallW: 10, connect } }), X = side === "x0" ? -250 : 250, across = { id: "N", type: "road", z: 3, curb: 0.5, travelW: 40, roadClass: "public", pts: [{ x: X, y: -400 }, { x: X, y: 400 }], vtx: [{}, {}] };
      const shown = driveSteps(roadNetSteps(await roadNetInputs([f, across], S))).parkTrims.get("F").lot.flat().map((p) => p.x), visible = [Math.min(...shown), Math.max(...shown)];
      expect(visible[1] - visible[0]).toBeLessThan(485);
      const corner = side === "x0" ? visible[0] : visible[1], sg = side === "x0" ? 1 : -1;
      for (const face of ["y0", "y1"]) for (const off of [-10, 0, 6, 15, 28, 40, 60, 90]) await check([f, across, road(f, face, corner + sg * off, sg * (face === "y1" ? -40 : 40), { travelW: 40 })], `${side} ${face} ${off}`, { face, visible });
    }
  });
  it("a corner is rounded only where there is pavement to turn into", async () => {
    const f = lot(), beside = await check([f, road(f, "x0", 30, 0)], "row end", { face: "x0" });
    expect([beside.end.RA, beside.end.RB]).toEqual([0, 0]);
  });
  it("both ends of one road, into two lots", async () => {
    const A = lot(), B = lot({ id: "G", cx: 700 }), r = { ...road(A, "x1", 30, 0), pts: [{ x: 150, y: -30 }, { x: 550, y: -30 }], driveTee2: { kind: "parking", flare: 0, returnR: 15, targetId: "G" } };
    const e = roadShapesOf([A, B, r], S).trims.get("R").entry;
    expect(e.s.fieldId).toBe("F"); expect(e.e.fieldId).toBe("G"); expect(e.s.hwIn).toBeCloseTo(12, 6); expect(e.e.hwIn).toBeCloseTo(12, 6);
  });
  it("the settings on the road still work: a flare widens the opening up to the road's own width", async () => {
    const f = lot(), w = (flare) => endOf(roadShapesOf([f, road(f, "y0", 150, 0, { travelW: 40, driveTee: { kind: "parking", flare, returnR: 15, targetId: "F" } })], S)).hwIn;
    expect([w(0), w(4), w(30)]).toEqual([12, 16, 20]);
  });
  it("nothing is stored: the road and the lot are untouched, and the same plan gives the same answer", () => {
    const f = lot(), r = road(f, "y1", 150, 40), els = [f, r], before = JSON.stringify(els), a = roadShapesOf(els, S);
    expect(JSON.stringify(els)).toBe(before); expect(roadShapesOf(els, S)).toBe(a); expect(roadShapesOf(JSON.parse(before), S).trims.get("R").entry).toEqual(a.trims.get("R").entry);
  });
  it("a road too short to bend, and a paved pad, keep their plain end", () => {
    const f = lot(), r = road(f, "y1", 150, 50), short = { ...r, pts: [r.pts[0], { x: r.pts[0].x + (r.pts[1].x - r.pts[0].x) / 12, y: r.pts[0].y + (r.pts[1].y - r.pts[0].y) / 12 }] };
    for (const els of [[f, short], [{ ...f, type: "paving" }, r]]) { const sh = roadShapesOf(els, S); expect(endOf(sh)).toBeFalsy(); expect(sh.els).toBe(els); }
  });
  it("another road joined to the drive keeps its junction", () => {
    const f = lot(), r = { ...road(f, "y1", 150, 0), pts: [{ x: 0, y: 60 }, { x: 40, y: 200 }, { x: 40, y: 400 }], vtx: [{}, {}, {}] };
    const side = { id: "T", type: "road", z: 3, curb: 0.5, travelW: 24, roadClass: "public", pts: [{ x: 40, y: 200 }, { x: 300, y: 200 }], vtx: [{}, {}] };
    const e = roadShapesOf([f, r, side], S).trims.get("R")?.entry;
    if (e) expect(e.pts.some((p) => Math.hypot(p.x - 40, p.y - 200) < 1e-6)).toBe(true);
  });
});
