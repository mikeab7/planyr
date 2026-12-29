/* NEW-1 (B1783376 ×3, owner report 2026-10-15) — the LINEWORK at a drive entering a pad: ONE continuous curb line per side, no tick into the pad, nothing across the mouth,
 * and an outline whose weight / colour matches the stripes it sits beside.
 *
 * Pure half (the browser half is e2e/road-junction-linework.spec.js, which asks the app's own geometry through `__plannerRoadNet` and reads rendered pixels):
 *   • `roadNetSteps` — the curb is the finished pavement's own edge, drawn once (constraint #91): at a drive and at a tee ONE line runs from the straight edge round the
 *     curve and on, nowhere kinking; no second line beside it; a drive's curbs end on the lot's edge and nothing is inside the lot; swept over the owner's real plans too;
 *   • `rectOutlineCutSegments` / `rectBandOutlineCutPolylines` — the field's own ink is cut by the mouth's two tangent points EXACTLY, at every rotation (the clipper was
 *     ill-conditioned there: a few thousandths of a foot moved the cut by feet, and a stall row's outline was left drawing a stub of the face across the mouth);
 *   • `splitEdgeByOwner` — a cluster's outline is stroked per OWNING road.
 * Runs the real functions — no hand-copied math. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { roadNetInputs, roadNetSteps, driveSteps } from "../src/workspaces/site-planner/lib/roadNetBuild.js";
import { roadDenseCenterline } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { rectFrame } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { migrateRoads } from "../src/workspaces/site-planner/lib/siteModel.js";
import { rectEdges } from "../src/workspaces/site-planner/lib/roadGeometry.js";
import { rectOutlineCutSegments, rectBandOutlineCutPolylines, polygonOutlineCutSegments, curbBandPieces } from "../src/workspaces/site-planner/lib/roadNetwork.js";
import { splitEdgeByOwner } from "../src/workspaces/site-planner/lib/roadDeco.js";
import { cornerCurb, doubledCurb, padFaceCheck, turnDeg } from "../ui-audit/lib/junctionLineworkProbe.mjs";

const P = (x, y) => ({ x, y });
const road = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 34, curb: 0.5, roadClass: "local", ...o });
const PAD = (o = {}) => ({ id: "PAD", type: "parking", z: 0, cx: 0, cy: 100, w: 400, h: 200, rot: 0, ...o });
const rad = (d) => (d * Math.PI) / 180;
const rotated = (deg) => {
  const up = { x: Math.sin(rad(deg)), y: -Math.cos(rad(deg)) }, face = { x: up.x * 100, y: 100 + up.y * 100 };
  return [PAD({ rot: deg }), road("S", [P(face.x + up.x * 300, face.y + up.y * 300), P(face.x - up.x * 10, face.y - up.y * 10)])];
};
const padRing = (T) => (T.points || rectEdges(T.cx, T.cy, T.w, T.h, T.rot || 0).map((e) => e.a));

/** the `__plannerRoadNet`-shaped view of the real build (the same fields the e2e probe reads) */
async function netOf(els, settings = {}) {
  const inp = await roadNetInputs(els, settings);
  const n = driveSteps(roadNetSteps(inp));
  return {
    inp, n,
    net: {
      curbs: n.regions.map((r) => ({ ids: r.ids, lines: r.edge })),
      pads: inp.driveJunctions.map((d) => { const T = els.find((e) => e.id === d.targetId); const cut = T && n.parkTrims.get(T.id); return T ? { targetId: T.id, ring: cut ? cut.lot[0].map(rectFrame(T).toWorld) : padRing(T) } : null; }).filter(Boolean),
      drives: inp.driveJunctions.map((d) => ({ sideId: d.sideId, targetId: d.targetId, sideTangents: d.geom.sideTangents, throughTangents: d.geom.throughTangents, R: d.geom.R })),
    },
  };
}

/** the sharpest turn a curb may take, read at half-foot steps: a couple of the return's own steps (≤ 2.5° each) and a little arithmetic. A jog, notch or hook is tens of degrees. */
const SMOOTH = 9;
const smoothCorners = (net, junction, label = "") => { for (const c of cornerCurb(net, junction)) { expect(c.lines, `${label}: one continuous line around return ${c.k}`).toBe(1); expect(c.turn, `${label}: return ${c.k} kinks`).toBeLessThan(SMOOTH); } };

describe("a drive's curbs: one line per side, smooth, ending on the pad's edge", () => {
  // a PAVED pad: a car lot's entrance rounds no corner beside a row of stalls (constraint #91) and has its own sweep in test/driveEntry.test.js
  const LOT = (o = {}) => PAD({ type: "paving", ...o }), turned = (deg) => rotated(deg).map((e) => (e.id === "PAD" ? { ...e, type: "paving" } : e));
  const SCENES = {
    "perpendicular": () => [LOT(), road("S", [P(0, -300), P(0, 10)])],
    "oblique 35°": () => [LOT(), road("S", [P(-172, -235), P(0, 10)])],
    "oblique 60°": () => [LOT(), road("S", [P(-260, -150), P(0, 10)])],
    "pad rotated 20°": () => turned(20),
    "pad rotated 135°": () => turned(135),
    "bigger pad": () => [LOT({ w: 600 }), road("S", [P(0, -300), P(0, 10)])],
    "polygon pad": () => [{ id: "PAD", type: "paving", z: 0, points: [P(-200, 0), P(200, 0), P(200, 200), P(-200, 200)] }, road("S", [P(0, -300), P(0, 10)])],
    "narrow 24 ft drive": () => [LOT(), road("S", [P(0, -300), P(0, 10)], { travelW: 24 })],
    "wide 48 ft drive": () => [LOT(), road("S", [P(0, -300), P(0, 10)], { travelW: 48 })],
  };
  for (const [name, mk] of Object.entries(SCENES)) {
    it(name, async () => {
      const { net } = await netOf(mk());
      const drive = net.drives[0];
      expect(drive.R, "a real curb return").toBeGreaterThan(0);
      smoothCorners(net, drive, name);
      expect(doubledCurb(net), "a second line runs beside a curb").toBe(0);
      expect(net.curbs.flatMap((c) => c.lines).length, "one line per side of the road, or one line right round its far end").toBe(1);
      const pf = padFaceCheck(net, drive);
      expect(pf.ends.length).toBe(2);
      for (const e of pf.ends) expect(e).toBeLessThan(0.3);        // the middle of the lot's own 6 in curb
      expect(pf.deepest).toBeLessThan(0.05);
    });
  }
});

describe("a tee's curbs: one line per side, from the side road round the curve onto the through road", () => {
  const teeOf = (inp) => { const t = inp.teeJunctions[0], gs = t.geom.gaps.filter((g) => g.a === 2 || g.b === 2); return { sideTangents: gs.map((g) => (g.a === 2 ? g.tanA : g.tanB)), throughTangents: gs.map((g) => (g.a === 2 ? g.tanB : g.tanA)) }; };
  const at = (deg, len = 260) => { const a = (deg * Math.PI) / 180; return road("S", [P(-Math.cos(a) * len, -Math.sin(a) * len), P(0, 0)]); };
  for (const deg of [90, 75, 60, 45, 120, 135]) it(`${deg}°, onto a straight road`, async () => {
    const { net, inp } = await netOf([road("G", [P(-300, 0), P(0, 0), P(300, 0)]), at(deg)]);
    smoothCorners(net, teeOf(inp), `${deg}°`);
    expect(doubledCurb(net)).toBe(0);
  });
  /* the owner's south-east corner (2026-12-29): the boulevard bends there, so a corner built on its straight tangent missed its real curb and left a notch */
  for (const deg of [90, 65, 115]) for (const bend of [120, -120]) it(`${deg}°, onto a road curving ${bend > 0 ? "away" : "toward"} — the curve lands on the road's real edge`, async () => {
    const G = road("G", [P(-500, bend), P(0, 0), P(500, bend)], { travelW: 80, vtx: [{}, { treatment: "arc", radius: 350 }, {}] });
    const dense = roadDenseCenterline(G, {}, new Set(), undefined), T = dense.reduce((b, p) => (Math.abs(p.x - 42) < Math.abs(b.x - 42) ? p : b)), a = (deg * Math.PI) / 180;
    const { net, n, inp } = await netOf([G, road("S", [P(T.x - Math.cos(a) * 300, T.y - Math.sin(a) * 300), T])]);
    expect(inp.teeJunctions.length).toBe(1); expect(n.regions.length).toBe(1);
    const N = inp.teeJunctions[0].T;
    let corners = 0;
    for (const l of net.curbs[0].lines) {
      const q = [];
      for (const p of l) if (!q.length || Math.hypot(p.x - q[q.length - 1].x, p.y - q[q.length - 1].y) >= 0.5) q.push(p);
      for (let i = 1; i + 1 < q.length; i++) if (Math.hypot(q[i].x - N.x, q[i].y - N.y) < 110) { expect(turnDeg(q[i - 1], q[i], q[i + 1]), `a notch at (${q[i].x.toFixed(1)}, ${q[i].y.toFixed(1)})`).toBeLessThan(SMOOTH); corners++; }
    }
    expect(corners).toBeGreaterThan(40);
  });
});

describe("a drive's mouth is cut out of the field's own ink EXACTLY, at every rotation", () => {
  const faceOf = (deg) => {
    const els = rotated(deg);
    return { pad: els[0], els };
  };
  for (const deg of [0, 5, 13, 20, 37, 45, 62, 90, 111, 135, 180, 200, 247, 270, 301, 355]) {
    it(`pad rotated ${deg}°: the outline and the first stall row stop at the two tangent points, and nothing lies between them`, async () => {
      const { pad, els } = faceOf(deg);
      const { n } = await netOf(els);
      const cutters = n.outlineCuts.get("PAD"), mouths = n.mouths.get("PAD");
      expect(mouths.length).toBe(1);
      const { a, b } = mouths[0], L = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      const along = (p) => (p.x - a.x) * u.x + (p.y - a.y) * u.y, across = (p) => Math.abs((p.x - a.x) * u.y - (p.y - a.y) * u.x);
      // every straight run of ink (a segment of a piece / chain) that lies ON the face line
      const faceRuns = (pcs) => pcs.flatMap((s) => s.slice(1).map((q, i) => [s[i], q])).filter(([p, q]) => across(p) < 0.05 && across(q) < 0.05);
      const inkOf = (kind) => (kind === "outline" ? rectOutlineCutSegments(pad, cutters, mouths) : rectBandOutlineCutPolylines(pad, { x: 0, y: 0, w: 396, h: 18 }, cutters, mouths));
      for (const kind of ["outline", "band"]) {
        const runs = faceRuns(inkOf(kind));
        expect(runs.length, `${kind}: the face still carries ink outside the mouth`).toBeGreaterThan(0);
        for (const [p, q] of runs) {
          // no run of face ink overlaps the open mouth span
          const lo = Math.min(along(p), along(q)), hi = Math.max(along(p), along(q)), mlo = Math.min(0, L), mhi = Math.max(0, L);
          expect(Math.min(hi, mhi) - Math.max(lo, mlo), `${kind}: ink runs across the mouth`).toBeLessThan(1e-6);
        }
        // and the ink reaches each tangent point exactly (no stub left short, no tail beyond)
        const ends = runs.flatMap(([p, q]) => [p, q]).filter((p) => Math.min(Math.hypot(p.x - a.x, p.y - a.y), Math.hypot(p.x - b.x, p.y - b.y)) < 1e-6);
        expect(ends.length, `${kind}: the face ink does not end at the tangent points`).toBeGreaterThanOrEqual(2);
      }
    });
  }
  it("without mouths it is the old behaviour (the clip + the coincident drop): the legacy two-argument call still works", async () => {
    const { pad, els } = faceOf(0);
    const { n } = await netOf(els);
    const legacy = rectOutlineCutSegments(pad, n.outlineCuts.get("PAD"));
    expect(legacy.length).toBeGreaterThanOrEqual(5);
    expect(rectOutlineCutSegments(pad, [])).toHaveLength(4);
  });
  it("a face made of two collinear polygon edges (a digitizing vertex mid-face) is cut across the vertex", async () => {
    const poly = { id: "PAD", type: "paving", z: 0, points: [P(-200, 0), P(-10, 0), P(200, 0), P(200, 200), P(-200, 200)] };
    const { n } = await netOf([poly, road("S", [P(0, -300), P(0, 10)])]);
    const { a, b } = n.mouths.get("PAD")[0], lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    expect(lo).toBeLessThan(-10); expect(hi).toBeGreaterThan(-10);          // the mouth straddles the vertex
    const segs = polygonOutlineCutSegments(poly, n.outlineCuts.get("PAD"), n.mouths.get("PAD"));
    for (const s of segs) for (let i = 0; i + 1 < s.length; i++) {
      const p = s[i], q = s[i + 1];
      if (Math.abs(p.y) < 0.05 && Math.abs(q.y) < 0.05) expect(Math.min(Math.max(p.x, q.x), hi) - Math.max(Math.min(p.x, q.x), lo), "ink across the mouth").toBeLessThan(1e-6);
    }
    expect(segs.some((s) => s.some((p) => Math.abs(p.y) < 0.05 && Math.abs(p.x - lo) < 1e-6)), "ink reaches the near tangent").toBe(true);
    expect(segs.some((s) => s.some((p) => Math.abs(p.y) < 0.05 && Math.abs(p.x - hi) < 1e-6)), "ink reaches the far tangent").toBe(true);
  });
  it("a polygon pad is cut by the same span", async () => {
    const poly = { id: "PAD", type: "paving", z: 0, points: [P(-200, 0), P(200, 0), P(200, 200), P(-200, 200)] };
    const { n } = await netOf([poly, road("S", [P(0, -300), P(0, 10)])]);
    const segs = polygonOutlineCutSegments(poly, n.outlineCuts.get("PAD"), n.mouths.get("PAD"));
    const { a, b } = n.mouths.get("PAD")[0];
    for (const s of segs) for (const p of s) expect(Math.abs(p.y) < 0.05 && p.x > Math.min(a.x, b.x) + 1e-6 && p.x < Math.max(a.x, b.x) - 1e-6, "ink inside the mouth").toBe(false);
  });
});

describe("curbBandPieces — a drive's mouth is a CURB CUT in the field's derived curb band", () => {
  for (const deg of [0, 20, 90, 200, 301]) {
    it(`pad rotated ${deg}°: the band along the entered face loses exactly the mouth's span; every other edge keeps its whole band`, async () => {
      const els = rotated(deg), pad = els[0];
      const { n } = await netOf(els);
      const mouths = n.mouths.get("PAD"), { a, b } = mouths[0], L = Math.hypot(b.x - a.x, b.y - a.y);
      // the face the drive enters: the one edge whose band is shortened
      const edges = [["y", -1, pad.w], ["y", 1, pad.w], ["x", -1, pad.h], ["x", 1, pad.h]];
      const cut = edges.filter(([ax, sg, len]) => { const pcs = curbBandPieces(pad, mouths, ax, sg); return pcs.reduce((s, [x, y]) => s + (y - x), 0) < len - 1e-6; });
      expect(cut.length, "exactly one edge is cut").toBe(1);
      const [ax, sg, len] = cut[0], pcs = curbBandPieces(pad, mouths, ax, sg);
      expect(pcs.reduce((s, [x, y]) => s + (y - x), 0)).toBeCloseTo(len - L, 6);
      expect(pcs.length).toBe(2);
      for (const [ax2, sg2, len2] of edges.filter((e) => e !== cut[0])) expect(curbBandPieces(pad, mouths, ax2, sg2)).toEqual([[0, len2]]);
    });
  }
  it("no mouth (or no element) leaves the whole band", () => {
    expect(curbBandPieces(PAD(), undefined, "y", -1)).toEqual([[0, 400]]);
    expect(curbBandPieces(PAD(), [], "x", 1)).toEqual([[0, 200]]);
    expect(curbBandPieces(null, [{ a: P(0, 0), b: P(1, 0) }], "y", -1)).toEqual([]);
  });
});

describe("splitEdgeByOwner — the outline is stroked per owning road", () => {
  it("a drive narrower than the trunk it tees onto: the drive's straight edges and its returns are the DRIVE's, the trunk's edges the TRUNK's", async () => {
    const els = [PAD(), road("T", [P(-300, -150), P(0, -150), P(300, -150)], { travelW: 40 }), road("S", [P(0, -150), P(0, 10)], { travelW: 24 })];
    const { n } = await netOf(els);
    const r = n.regions[0];
    expect(r.ids.sort()).toEqual(["S", "T"]);
    expect(r.members.map((m) => m.id).sort()).toEqual(["S", "T"]);
    const byOwner = splitEdgeByOwner(r.edge, r.ownerRings);
    const owned = (id) => (byOwner.get(id) || []);
    const near = (id, f) => owned(id).some((l) => l.some(f));
    expect(near("S", (p) => Math.abs(Math.abs(p.x) - 12.5) < 0.05 && p.y > -120 && p.y < -30), "the drive's straight edge").toBe(true);
    expect(near("T", (p) => Math.abs(p.y + 170.5 - 0) < 0.05 || Math.abs(p.y + 129.5) < 0.05), "the trunk's edge").toBe(true);
    expect(near("T", (p) => Math.abs(Math.abs(p.x) - 12.5) < 0.05 && p.y > -120 && p.y < -30), "the trunk must not own the drive's edge").toBe(false);
    expect(near("S", (p) => Math.abs(p.y + 170.5) < 0.05), "the drive must not own the trunk's edge").toBe(false);
  });
  it("one owner keeps ONE polyline per run (a closed ring is not cut open); no rings, no edge = nothing", () => {
    const sq = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)];
    const m = splitEdgeByOwner([[...sq, sq[0]]], new Map([["A", { strip: sq, extra: [] }]]));
    expect(m.get("A").length).toBe(1);
    expect(splitEdgeByOwner(null, new Map())).toEqual(new Map());
    expect(splitEdgeByOwner([], new Map([["A", { strip: sq, extra: [] }]])).size).toBe(0);
  });
});

describe("real plans — the owner's own junctions", () => {
  const fixtures = readdirSync(new URL("../ui-audit/fixtures/", import.meta.url)).filter((f) => f.endsWith(".json"));
  it.each(fixtures)("%s: a drive's curbs never run on inside the lot it enters", async (f) => {
    let j;
    try { j = JSON.parse(readFileSync(new URL(`../ui-audit/fixtures/${f}`, import.meta.url), "utf8")); } catch { return; }
    if (!j || !Array.isArray(j.els)) return;
    const els = migrateRoads(j.els);
    const { net } = await netOf(els, j.settings || {});
    for (const drive of net.drives) {
      const pf = padFaceCheck(net, drive);
      expect(pf.deepest, `${f} ${drive.sideId}: a curb runs into its pad`).toBeLessThan(0.05);
    }
  });
});

describe("rectBandOutlineCutPolylines leaves out the edges a car stall run does not paint (constraint #72, 2026-12-18)", () => {
  const pad = { id: "P", type: "parking", cx: 100, cy: 50, w: 200, h: 100, rot: 30 };
  const band = { x: 0, y: 0, w: 90, h: 18 };
  const len = (chains) => chains.reduce((s, ch) => s + ch.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - ch[i].x, q.y - ch[i].y), 0), 0);
  it("all four edges by default, as before", () => {
    expect(len(rectBandOutlineCutPolylines(pad, band, []))).toBeCloseTo(2 * (90 + 18), 6);
  });
  it("no aisle-mouth line: dropping the bottom edge drops exactly its length", () => {
    expect(len(rectBandOutlineCutPolylines(pad, band, [], undefined, [true, true, false, true]))).toBeCloseTo(90 + 2 * 18, 6);
  });
  it("no end stripe at an island: dropping the right end drops exactly its length", () => {
    expect(len(rectBandOutlineCutPolylines(pad, band, [], undefined, [true, false, false, true]))).toBeCloseTo(90 + 18, 6);
  });
  it("nothing left draws nothing", () => {
    expect(rectBandOutlineCutPolylines(pad, band, [], undefined, [false, false, false, false])).toEqual([]);
  });
});
