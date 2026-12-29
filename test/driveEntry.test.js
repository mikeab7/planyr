/* How a road enters a car lot (constraint #91, lib/driveEntry.js). A sweep, not an example: every side of the lot, angles, widths, a lot turned on the page, a road drawn either
 * way round, a plain lot, a joined lot (loop drives), a lot traced by another road, and landings dragged along and past both corners. Real pipeline throughout. */
import { describe, it, expect } from "vitest";
import { roadShapesOf, MIN_ISLAND_FT } from "../src/workspaces/site-planner/lib/driveEntry.js";
import { lotCurbsOf } from "../src/workspaces/site-planner/lib/roadNetBuild.js";
import { roadNetInputs, roadNetSteps, driveSteps } from "../src/workspaces/site-planner/lib/roadNetBuild.js";
import { rectFrame } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { curbLinesOf, doubledCurb, turnDeg } from "../ui-audit/lib/junctionLineworkProbe.mjs";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";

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
  // THE CURB (the owner's two close-ups, 2026-12-29): one line down each side of the road, smooth all the way, ending on the lot's own curb at the opening's two corners
  const n = driveSteps(roadNetSteps(await roadNetInputs(els, S))), net = { curbs: n.regions.filter((r) => r.ids.includes(id)).map((r) => ({ ids: r.ids, lines: r.edge })) }, here = curbLinesOf(net);
  const off = (p) => (face === "x0" ? -p.x : face === "x1" ? p.x - T.w : face === "y0" ? -p.y : p.y - T.h), run = (p) => (face[0] === "x" ? p.y : p.x);
  const ends = here.flatMap((c) => [c[0], c[c.length - 1]]).map((p) => fr.toLocal(p)).filter((p) => Math.abs(off(p)) < 1 && Math.abs(run(p) - along) < end.hwIn + 40);
  expect(ends.length, `${label}: one curb arrives on each side`).toBe(2);
  for (const e of ends) expect(Math.abs(off(e) - 0.25), `${label}: it stops within the lot's own 6 in curb, not short of it and not past it`).toBeLessThan(0.28);
  const [e0, e1] = ends.map(run).sort((a, b) => a - b);
  expect(e1 - e0, `${label}: the opening`).toBeGreaterThan(2 * end.hwIn - 0.2);
  if (!end.RA && !end.RB) expect(e1 - e0, `${label}: the opening`).toBeLessThan(2 * end.hwIn + 0.7);
  expect(doubledCurb(net), `${label}: a second line beside a curb`).toBe(0);
  for (const c of here) {
    const q = [];
    for (const p of c) if (!q.length || Math.hypot(p.x - q[q.length - 1].x, p.y - q[q.length - 1].y) >= 0.5) q.push(p);
    for (let i = 1; i + 1 < q.length; i++) if (Math.hypot(q[i].x - W.x, q[i].y - W.y) < 90) expect(turnDeg(q[i - 1], q[i], q[i + 1]), `${label}: smooth curb`).toBeLessThan(9);
  }
  const dir = fr.dirToLocal({ x: next.x - W.x, y: next.y - W.y }), out = Math.atan2(Math.abs(dir.x * F.n[1] - dir.y * F.n[0]), dir.x * F.n[0] + dir.y * F.n[1]);
  if (en.pts.length > R.pts.length) expect(out, `${label}: arrives square`).toBeLessThan(0.01);
  // nothing the road paves stands on the lot
  for (const p of roadStripRing(R, S, undefined, trim)) { const q = fr.toLocal(p); expect(q.x > 0.15 && q.x < T.w - 0.15 && q.y > 0.15 && q.y < T.h - 0.15, `${label}: road stays off the lot`).toBe(false); }
  // the picture, the count and the Yield agree, and the opening is open
  const lt = n.parkTrims.get("F"), clip = n.stallClips.get("F");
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
describe("a road entering a car lot (constraint #91)", () => {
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

/* A road hugging a building that turns in right at the lot (Tsakiris, Concept A: the fire lane) was swung 40 ft off its line to make room for a bigger turn. */
describe("a road that turns in close to the lot stays where it was drawn", () => {
  const seg = (p, a, b) => { const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)); return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)); };
  for (const travelW of [24, 30, 40]) it(`${travelW} ft road`, () => {
    let shaped = 0;
    for (const out of [15, 22, 30, 45, 60, 90]) for (const len of [80, 300, 900]) for (const face of ["x0", "x1", "y0", "y1"]) for (const side of [1, -1]) {
      const T = lot({ w: 400, h: 142 }), F = FACES[face], fr = rectFrame(T), s = F.len(T) / 2, [x, y] = F.at(T, s), at = (a, b) => fr.toWorld({ x: x + F.n[0] * a - F.n[1] * b * side, y: y + F.n[1] * a + F.n[0] * b * side });
      const R = { ...road(T, face, s, 0), travelW, pts: [at(0, 0), at(out, 0), at(out, len)], vtx: [{}, { treatment: "arc", radius: 28 }, {}] };
      const en = roadShapesOf([T, R], S).trims.get("R")?.entry; if (!en) continue;
      shaped++;
      const slid = Math.hypot(en.pts[0].x - R.pts[0].x, en.pts[0].y - R.pts[0].y);
      for (const p of en.pts.slice(1)) expect(Math.min(...R.pts.slice(1).map((b, i) => seg(p, R.pts[i], b))), `${face} ${out} ${len} ${side}`).toBeLessThan(7 + slid);
    }
    expect(shaped).toBeGreaterThan(60);
  });
});

describe("the lot's curb on from the road's own (constraint #91, lotCurbsOf)", () => {
  const lot = { id: "p", type: "parking", cx: 0, cy: 0, w: 200, h: 120, rot: 0 };
  const run = (el, ms, trims) => lotCurbsOf([el], [{ sideId: "r", ids: ["p"] }], new Map([["p", ms]]), trims || new Map());
  it("covers the side the road opens on, each way from the opening to the lot's corner, just outside the lot", () => {
    const { rings, sides } = run(lot, [{ a: { x: -100, y: -20 }, b: { x: -100, y: 20 } }]);
    expect([...sides]).toEqual(["p|x|-1"]);
    expect(rings.map((r) => [Math.min(...r.ring.map((p) => p.y)), Math.max(...r.ring.map((p) => p.y))])).toEqual([[-60, -20], [20, 60]]);
    for (const r of rings) { expect(r.sideId).toBe("r"); expect(Math.max(...r.ring.map((p) => p.x))).toBeCloseTo(-100, 6); expect(Math.min(...r.ring.map((p) => p.x))).toBeCloseTo(-100.5, 6); }
  });
  it("turns with the lot, and leaves a lot no road opens on alone", () => {
    const { rings } = run({ ...lot, rot: 90 }, [{ a: { x: -20, y: 100 }, b: { x: 20, y: 100 } }]);
    expect(rings).toHaveLength(2);
    for (const r of rings) expect(Math.max(...r.ring.map((p) => p.y))).toBeCloseTo(100.5, 6);
    expect(run(lot, []).sides.size).toBe(0);
  });
});

describe("a road entering a lot shaped by its own points (constraints #90 and #91)", () => {
  const SHAPES = {
    slant: [[90, 0], [320, 0], [320, 164], [0, 164]], point: [[70, 0], [320, 0], [320, 164], [40, 164], [0, 90]], cut: [[0, 0], [320, 0], [320, 80], [190, 164], [0, 164]],
  };
  const scene = (name, edge, t, ang, o = {}) => {
    const pts = SHAPES[name].map(([x, y]) => ({ x, y })), T = lot({ w: 320, h: 164, rot: o.rot || 0, cfg: { shape: { w: 320, h: 164, pts }, ...(o.joined ? { connect: { ends: "drive", every: 400 } } : {}) } });
    const a = pts[edge], b = pts[(edge + 1) % pts.length], L = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: u.y, y: -u.x }, q = (ang * Math.PI) / 180, fr = rectFrame(T);
    const p = { x: a.x + u.x * L * t, y: a.y + u.y * L * t }, d = { x: n.x * Math.cos(q) - n.y * Math.sin(q), y: n.x * Math.sin(q) + n.y * Math.cos(q) };
    return { T, a, u, n, L, fr, R: { ...road(lot(), "x0", 60, 0), travelW: o.w || 30, pts: [fr.toWorld(p), fr.toWorld({ x: p.x + d.x * 220, y: p.y + d.y * 220 })] } };
  };
  it("arrives square to its side at the aisle's width, stays between the side's two points, and has one curb each way", async () => {
    for (const [name, edges] of [["slant", [3, 2]], ["point", [3, 4]], ["cut", [2, 0]]]) for (const edge of edges) for (const joined of [false, true]) for (const rot of [0, 33]) for (const t of [0.04, 0.3, 0.5, 0.95]) for (const ang of [-45, 0, 40]) for (const w of [20, 40]) {
      const label = `${name}/${edge} joined=${joined} rot=${rot} t=${t} ang=${ang} w=${w}`, { T, R, a, u, n, L, fr } = scene(name, edge, t, ang, { joined, rot, w });
      const sh = roadShapesOf([T, R], S), end = endOf(sh);
      expect(end, label).toBeTruthy();
      const en = sh.trims.get("R").entry, W = fr.toLocal(en.pts[0]), s = (W.x - a.x) * u.x + (W.y - a.y) * u.y, off = (W.x - a.x) * n.x + (W.y - a.y) * n.y;
      expect(Math.abs(off), `${label}: on the side`).toBeLessThan(0.3);
      expect(end.hwIn, label).toBeLessThanOrEqual(12.01);
      expect(s - end.hwIn, `${label}: off the first point`).toBeGreaterThan(-0.6);
      expect(s + end.hwIn, `${label}: off the second point`).toBeLessThan(L + 0.6);
      if (end.bend) { const N = fr.dirToLocal(end.bend.N); expect(N.x * n.x + N.y * n.y, `${label}: square`).toBeGreaterThan(0.9999); }
      const net = driveSteps(roadNetSteps(await roadNetInputs([T, R], S))), lines = net.regions.filter((r) => r.ids.includes("R")).flatMap((r) => r.edge);
      const at = lines.flatMap((l) => [l[0], l[l.length - 1]]).map((p) => fr.toLocal(p)).filter((p) => Math.abs((p.x - a.x) * n.x + (p.y - a.y) * n.y) < 1);
      expect(at.length, `${label}: one curb arrives on each side`).toBe(2);
      expect(Math.max(...net.lotCurbs.rings.flatMap((r) => r.ring).map((p) => fr.toLocal(p)).map((p) => (p.x - a.x) * u.x + (p.y - a.y) * u.y), 0), `${label}: the lot's curb stops at its corner`).toBeLessThan(L + 1);
    }
  }, 60000);
});

describe("the road and the lot's own drive are one line of travel (constraint #91; owner 2026-12-29, PIII - Walmart: \"why can't you get the road entrance to coordinate with the entrance … into the employee parking?\")", () => {
  const cfg = { stallW: 10, stallDepth: 20, islands: { ends: true, kind: "spacing", value: 12 } }, SHAPE = [[0, 0], [420, 0], [420, 180], [300, 320], [0, 320]].map(([x, y]) => ({ x, y }));
  const scene = ({ shaped, joined = true, s, w, ang, rot = 0 }) => {
    const T = lot({ w: 420, h: 320, rot, cfg: { ...cfg, ...(joined ? { connect: { ends: "drive", every: 300 } } : {}), ...(shaped ? { shape: { w: 420, h: 320, pts: SHAPE } } : {}) } }), fr = rectFrame(T), q = (ang * Math.PI) / 180;
    return { T, fr, R: { ...road(lot(), "x0", 60, 0), travelW: w, pts: [fr.toWorld({ x: s, y: 320 }), fr.toWorld({ x: s + Math.sin(q) * 200, y: 320 + Math.cos(q) * 200 })] } };
  };
  const box = (r) => ({ x0: Math.min(...r.map((p) => p.x)), x1: Math.max(...r.map((p) => p.x)), y0: Math.min(...r.map((p) => p.y)), y1: Math.max(...r.map((p) => p.y)) });
  it("beside the lot's corner it carries the end drive straight on, with one planted island at the row's end and one curb round the corner", async () => {
    for (const shaped of [false, true]) for (const rot of [0, 88.9]) for (const s of [4, 12, 25, 33, 45]) for (const w of [20, 24, 32, 48]) for (const ang of [-30, 0, 30]) {
      const label = `shaped=${shaped} rot=${rot} s=${s} w=${w} ang=${ang}`, { T, R, fr } = scene({ shaped, s, w, ang, rot }), end = endOf(roadShapesOf([T, R], S));
      expect(end, label).toBeTruthy();
      const at = fr.toLocal(roadShapesOf([T, R], S).trims.get("R").entry.pts[0]);
      expect(at.x, `${label}: on the drive's centre line`).toBeCloseTo(12, 0); expect(end.hwIn, label).toBeCloseTo(12, 6);
      const net = driveSteps(roadNetSteps(await roadNetInputs([T, R], S))), tr = net.parkTrims.get("F"), near = tr.islands.map(box).filter((b) => b.y1 > 318 && b.x0 < 60);
      expect(near.length, `${label}: one island`).toBe(1);
      expect(near[0].x0, label).toBeCloseTo(24, 0); expect(near[0].x1 - near[0].x0, label).toBeGreaterThan(7.9);
      expect(box(tr.lot[0]).y1, label).toBeCloseTo(320, 1);
      expect(tr.lot[0].some((p) => Math.hypot(p.x, p.y - 320) < 0.1), `${label}: paved right out to the corner`).toBe(true);
      expect(net.lotCurbs.sides.has("F|x|-1"), `${label}: the curb carries on round the corner`).toBe(true);
    }
  }, 60000);
  it("anywhere along the row the islands beside the opening are whole: never a sliver, never two touching", async () => {
    for (const shaped of [false, true]) for (const joined of [true, false]) for (const w of [24, 40]) for (let s = 2; s < 300; s += 7) {
      const label = `shaped=${shaped} joined=${joined} s=${s} w=${w}`, { T, R } = scene({ shaped, joined, s, w, ang: 0 });
      const net = driveSteps(roadNetSteps(await roadNetInputs([T, R], S))), end = endOf(roadShapesOf([T, R], S)); if (!end || !end.inside) continue;
      const row = net.parkTrims.get("F").islands.map(box).filter((b) => b.y1 > 318 && b.x0 < s + 70 && b.x1 > s - 70).sort((a, b) => a.x0 - b.x0);
      for (const b of row) expect(b.x1 - b.x0, `${label}: width`).toBeGreaterThan(5);
      row.slice(1).forEach((b, i) => expect(b.x0 - row[i].x1, `${label}: gap`).toBeGreaterThan(5));
    }
  }, 60000);
});
