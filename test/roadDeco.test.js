/* NEW-1 (2026-10-15) — a junction's paved surface has no line between the road body and its curve.
 *
 * Pure half (the browser half is e2e/road-junction-deco-seam.spec.js, which asks the app's own geometry through `__plannerRoadNet`):
 *   • `junctionMouthCuts` — where each road's decoration (band fills, lane seams, texture) must END at a junction: the side road at the throat (where its
 *     returns leave its edges), the through road across the throat span. Everything left is strip ∖ cuts, so its only edges are the pavement's own
 *     outline, lateral cuts and the road's end caps.
 *   • `roadNetSteps(...).decoDomains` — those cuts applied to the strip rings, through the real dissolve.
 * Runs the real functions (`teeJunctionsOf`, `driveJunctionsOf`, `roadNetSteps`) — no hand-copied math. */
import { describe, it, expect } from "vitest";
import { teeJunctionsOf, driveJunctionsOf } from "../src/workspaces/site-planner/lib/roadJunctions.js";
import { junctionMouthCuts, laneRunsInDomain } from "../src/workspaces/site-planner/lib/roadDeco.js";
import { roadNetInputs, roadNetSteps, driveSteps } from "../src/workspaces/site-planner/lib/roadNetBuild.js";

const road = (id, pts, w = 34) => ({ id, type: "road", pts, vtx: pts.map(() => ({})), travelW: w, curb: 0.5, roadClass: "local" });
const P = (x, y) => ({ x, y });
const pad = { id: "PAD", type: "parking", cx: 0, cy: 100, w: 400, h: 200, rot: 0 };
const net = async (els) => driveSteps(roadNetSteps(await roadNetInputs(els, {})));
const bbox = (ring) => ({ x0: Math.min(...ring.map((p) => p.x)), x1: Math.max(...ring.map((p) => p.x)), y0: Math.min(...ring.map((p) => p.y)), y1: Math.max(...ring.map((p) => p.y)) });

describe("junctionMouthCuts", () => {
  const els = [road("G", [P(-300, 0), P(0, 0), P(300, 0)]), road("S", [P(0, -250), P(0, 0)])];
  const tees = teeJunctionsOf(els, {});
  const cuts = junctionMouthCuts({ teeJunctions: tees, driveJunctions: [], byId: new Map(els.map((e) => [e.id, e])) });

  it("cuts the SIDE road's decoration at the throat: wider than the strip both ways, reaching the farther of its two tangents", () => {
    const tangentDist = tees[0].geom.gaps.filter((g) => g.a === 2 || g.b === 2).map((g) => Math.abs((g.a === 2 ? g.tanA : g.tanB).y));
    const [whole] = cuts.all.get("S");
    expect(bbox(whole).x0).toBeLessThan(-17.5); expect(bbox(whole).x1).toBeGreaterThan(17.5);
    expect(Math.abs(bbox(whole).y0)).toBeGreaterThanOrEqual(Math.max(...tangentDist) - 1e-6);
  });
  it("cuts the THROUGH road across the throat span only, full width", () => {
    const [cut] = cuts.all.get("G");
    const b = bbox(cut), [t1, t2] = tees[0].geom.throughTangents;
    expect(b.x0).toBeCloseTo(Math.min(t1.x, t2.x), 3); expect(b.x1).toBeCloseTo(Math.max(t1.x, t2.x), 3);
    expect(b.y1).toBeGreaterThan(17.5 - 1e-6); expect(b.y0).toBeLessThan(-17.5);   // from past the near edge to past the far edge
  });
  it("a drive cuts its road from the pad face to the return tangents", () => {
    const els2 = [pad, road("S", [P(0, -300), P(0, 10)])];
    const dj = driveJunctionsOf(els2, {});
    const c = junctionMouthCuts({ teeJunctions: [], driveJunctions: dj, byId: new Map(els2.map((e) => [e.id, e])) });
    const b = bbox(c.all.get("S")[0]);
    expect(b.y1).toBeGreaterThanOrEqual(0); expect(b.y0).toBeLessThanOrEqual(-24 + 1e-6);   // the return leaves the edge 24 ft up
  });
  it("ignores a junction whose road is not in the network (hidden)", () => {
    const c = junctionMouthCuts({ teeJunctions: tees, driveJunctions: [], byId: new Map([["G", els[0]]]) });
    expect(c.all.has("S")).toBe(false);
  });
});

describe("decoDomains — the cuts applied to the strip rings", () => {
  it("a tee gives BOTH roads a domain; the side road's ends at the throat, the through road's has a gap across the throat", async () => {
    const n = await net([road("G", [P(-300, 0), P(0, 0), P(300, 0)]), road("S", [P(0, -250), P(0, 0)])]);
    expect([...n.decoDomains.keys()].sort()).toEqual(["G", "S"]);
    const s = bbox(n.decoDomains.get("S")[0]);
    const tanY = Math.max(...teeJunctionsOf([road("G", [P(-300, 0), P(0, 0), P(300, 0)]), road("S", [P(0, -250), P(0, 0)])], {})[0].geom.gaps.filter((g) => g.a === 2 || g.b === 2).map((g) => Math.abs((g.a === 2 ? g.tanA : g.tanB).y)));
    expect(s.y1).toBeCloseTo(-tanY, 0);                                   // ends at the throat — where the returns leave its edges — nowhere near the node
    const g = n.decoDomains.get("G");
    expect(g.length).toBe(2);                                             // two pieces — the through road's decoration opens across the mouth
  });
  it("a drive's domain stops short of the pad; a road with no junction has none", async () => {
    const n = await net([{ ...pad, type: "paving" }, road("S", [P(0, -300), P(0, 10)]), road("L", [P(500, -300), P(500, -100)])]);
    expect(bbox(n.decoDomains.get("S")[0]).y1).toBeLessThan(-20);
    expect(n.decoDomains.has("L")).toBe(false);
  });
  it("a lone road and a weld have no throat to cut", async () => {
    const n = await net([road("A", [P(-300, 0), P(0, 0)]), road("B", [P(0, 0), P(300, 0)])]);
    expect(n.decoDomains.size).toBe(0);
  });
});

/* Owner, 2026-12-22 (his Goose Creek sheet): "the striping on streets gets too thin, or like too finely spaced … the striping collides".
 * Real PDFs of both kinds: ui-audit/verify-print-road-striping.mjs. */
describe("lane lines end at a junction as drawn geometry", () => {
  const box = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const line = () => [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  it("keeps only the runs inside the decoration domain, cut exactly at its edge", () => {
    expect(laneRunsInDomain(line(), [box(-5, -5, 40, 5), box(60, -5, 105, 5)])).toEqual([[{ x: 0, y: 0 }, { x: 40, y: 0 }], [{ x: 60, y: 0 }, { x: 100, y: 0 }]]);
  });
  it("no domain = the whole road, an empty one = nothing, a hole in the domain is a gap, a scrap is dropped", () => {
    const l = line();
    expect(laneRunsInDomain(l, undefined)).toEqual([l]);
    expect(laneRunsInDomain(line(), [])).toEqual([]);
    expect(laneRunsInDomain(line(), [box(-5, -5, 105, 5), box(40, -2, 60, 2)]).length).toBe(2);
    expect(laneRunsInDomain(line(), [box(-5, -5, 5, 5), box(60, -5, 105, 5)])).toEqual([[{ x: 60, y: 0 }, { x: 100, y: 0 }]]);
  });
  it("answers again when the same line gets a new domain (a side road added, then removed)", () => {
    const l = line();
    expect(laneRunsInDomain(l, [box(-5, -5, 40, 5)])).toHaveLength(1);
    expect(laneRunsInDomain(l, undefined)).toEqual([l]);
  });
  it("three road ends at one point: every arm stops at the paving of the arm it meets; two ends run on", () => {
    const road = (id, a) => ({ id, travelW: 30, pts: [a, { x: 0, y: 0 }] });
    const byId = new Map([road("L", { x: -200, y: 0 }), road("R", { x: 200, y: 0 }), road("S", { x: 0, y: 200 })].map((r) => [r.id, r]));
    const three = junctionMouthCuts({ weldJunctions: [{ ids: ["L", "R", "S"], P: { x: 0, y: 0 } }], halfOf: () => 15.5, byId }).all;
    expect(Math.min(...three.get("L")[0].map((p) => p.x))).toBeCloseTo(-15.5, 6);
    expect(Math.max(...three.get("S")[0].map((p) => p.y))).toBeCloseTo(15.5, 6);
    expect(junctionMouthCuts({ weldJunctions: [{ ids: ["L", "R"], P: { x: 0, y: 0 } }], halfOf: () => 15.5, byId }).all.size).toBe(0);
  });
  it("the cut reaches back to the side road's STORED end when the joint is drawn short of it (a tee on a long curve)", () => {
    const byId = new Map([["S", { id: "S", pts: [{ x: 300, y: 0 }, { x: -30, y: 0 }] }], ["G", { id: "G", pts: [{ x: 0, y: -100 }, { x: 0, y: 100 }] }]]);
    const cut = junctionMouthCuts({ teeJunctions: [{ sideId: "S", throughId: "G", T: { x: 0, y: 0 }, geom: { sideU: { x: 1, y: 0 }, halfG: 30, halfS: 15, gaps: [] } }], byId }).all.get("S")[0];
    expect(Math.min(...cut.map((p) => p.x))).toBeCloseTo(-32, 6);
    expect(Math.max(...cut.map((p) => p.x))).toBeCloseTo(30, 6);
  });
});
