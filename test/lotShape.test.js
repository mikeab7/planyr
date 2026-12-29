/* A car lot shaped by its own points (owner pick B, 2026-12-29: "Drag points, rows stay square"; constraint #90). lib/lotShape.js, lotShapeEdge.js, lotReshape.js. */
import { describe, it, expect } from "vitest";
import { shapeOk, withLotShape, withStartShape, withoutLotShape, lotShapeOf, slantOf, editRing, lotRing, lotAreaOf, groundRing, isShapePiece, squareUp, toLocal, toWorld, lotFromRing } from "../src/workspaces/site-planner/lib/lotShape.js";
import { ringArea } from "../src/workspaces/site-planner/lib/ringMath.js";
import { pavedEdgeOf } from "../src/workspaces/site-planner/lib/lotShapeEdge.js";
import { heldToHost, hostLine, joinLot, roadsToOutline, roadsToPavement, touchesHost } from "../src/workspaces/site-planner/lib/lotReshape.js";
import { driveJunctionsOf } from "../src/workspaces/site-planner/lib/roadJunctions.js";
import { splitPiecesOf, joinSplitFields } from "../src/workspaces/site-planner/lib/parkStack.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { fieldInsidesOf } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { elRingFeet } from "../src/workspaces/site-planner/lib/planStyle.js";
import { ringOf, elCorners, rot2 } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { describeHistoryStep } from "../src/workspaces/site-planner/lib/historyLabel.js";
import { DEFAULT_SETTINGS } from "../src/workspaces/site-planner/lib/plannerConstants.js";

const S = DEFAULT_SETTINGS;
const P = (...a) => a.map(([x, y]) => ({ x, y }));
const lot = (more) => ({ id: "lot", type: "parking", cx: 0, cy: 0, w: 600, h: 300, rot: 0, cfg: { connect: { ends: "drive", every: 400 } }, ...more });
const stalls = (els) => siteMetrics(els, [], [], S).stalls;
const TRAP = P([0, 0], [600, 0], [600, 150], [0, 300]);

describe("the outline", () => {
  it("is refitted: the rectangle always hugs it, in place on the plan, whatever the rotation", () => {
    for (const rot of [0, 37, 88.5, 200]) {
      const l = lot({ rot, cx: 40, cy: -20 }), pts = P([-50, 0], [600, 20], [500, 380], [0, 300]), s = withLotShape(l, pts), world = pts.map((p) => toWorld(l, p));
      expect([s.w, s.h]).toEqual([650, 380]);
      editRing(s).forEach((q, i) => { expect(q.x).toBeCloseTo(world[i].x, 1); expect(q.y).toBeCloseTo(world[i].y, 1); });
      expect(toLocal(s, toWorld(s, { x: 12, y: 34 })).x).toBeCloseTo(12, 6);
    }
  });
  it("four square corners are a plain rectangle again; Reset drops the shape and nothing else", () => {
    const s = withLotShape(lot(), TRAP);
    expect(withLotShape(s, P([0, 0], [600, 0], [600, 300], [0, 300])).cfg.shape).toBeUndefined();
    expect(withoutLotShape(s)).toEqual(lot());
  });
  it("a resize, a longer lot or one more row carries it in proportion", () => {
    const s = withLotShape(lot(), TRAP);
    expect(lotShapeOf({ ...s, w: 1200, h: 150 })).toEqual(P([0, 0], [1200, 0], [1200, 75], [0, 150]));
    expect(lotAreaOf(s)).toBeCloseTo(600 * 225, 6);
  });
  it("crossed, doubled-back and flat outlines are refused; a point resting on a straight side is fine", () => {
    expect(shapeOk(TRAP)).toBe(true);
    expect(shapeOk(P([0, 0], [300, 0], [600, 0], [600, 300], [0, 300]))).toBe(true);
    expect(shapeOk(P([0, 0], [600, 0], [0, 300], [600, 300]))).toBe(false);
    expect(shapeOk(P([0, 0], [600, 0], [300, 0], [300, 300]))).toBe(false);
    expect(shapeOk(P([0, 0], [600, 0]))).toBe(false);
    expect(shapeOk(P([0, 0], [600, 0], [300, 0.01]))).toBe(false);
  });
  it("a dragged point squares up to its neighbours only when it is nearly there", () => {
    const q = squareUp({ x: 596, y: 180 }, TRAP, 2, 8);
    expect(q).toEqual({ x: 600, y: 180 });
    expect(squareUp({ x: 560, y: 180 }, TRAP, 2, 8)).toEqual({ x: 560, y: 180 });
  });
  it("undo names it", () => expect(describeHistoryStep({ els: [lot()] }, { els: [withLotShape(lot(), P([0, 0], [600, 0], [600, 150], [0, 400]))] })).toMatch(/^Reshaped /));
});

describe("what it does to the stalls", () => {
  it("⛔ a lot nobody reshaped, or one whose points still sit on its corners, counts exactly as before", () => {
    for (const cfg of [undefined, { connect: { ends: "drive", every: 400 } }, { islands: { kind: "spacing", value: 12, ends: true } }]) {
      const l = lot({ cfg });
      expect(slantOf(withStartShape(l))).toBe(null);
      expect(stalls([withStartShape(l)])).toBe(stalls([l]));
    }
  });
  it("a slanted side loses the stalls outside it, never adds one, and keeps every stall whole inside the outline", () => {
    const full = stalls([lot()]), s = withLotShape(lot(), TRAP), n = stalls([s]);
    expect(n).toBeLessThan(full); expect(n).toBeGreaterThan(full * 0.5);
    expect(stalls([withLotShape(lot(), P([0, 0], [600, 0], [600, 220], [0, 300]))])).toBeGreaterThan(n);
  });
  it("turning or moving the lot changes no stall", () => {
    const s = withLotShape(lot(), TRAP), n = stalls([s]);
    for (const m of [{ rot: 88.54 }, { rot: 211, cx: 900, cy: -400 }]) expect(stalls([{ ...s, ...m }])).toBe(n);
  });
  it("islands and the ends of the rows follow the slant with the lot's own settings", () => {
    const s = withLotShape(lot({ cfg: { connect: { ends: "drive", every: 400 }, islands: { kind: "spacing", value: 10, ends: true } } }), TRAP);
    const tr = fieldInsidesOf({ els: [s], settings: S, junctions: [], roads: [], stripOf: () => null, halfOf: () => 0, isHidden: () => false, rowOf: () => null }).get("lot");
    expect(tr.trim.islands.length).toBeGreaterThan(10);
    expect(tr.trim.pavedArea).toBeLessThan(lotAreaOf(s) + 1);
  });
});

/** the split action, as SitePlanner.splitParkingRows does it */
const split = (el) => {
  let y = -el.h / 2; const out = [];
  splitPiecesOf(el, S).forEach((p, i) => { const o = rot2(0, y + p.depth / 2, el.rot || 0); out.push({ id: `p${i}`, type: p.kind === "aisle" || p.kind === "sliver" ? "paving" : "parking", cx: el.cx + o.x, cy: el.cy + o.y, w: el.w, h: p.depth, rot: el.rot || 0, sideParkPiece: i, ...(p.cfg ? { cfg: p.cfg } : {}) }); y += p.depth; });
  return out;
};
describe("split rows", () => {
  it("splitting changes no stall, a piece carries the whole outline, and Reshape on any piece makes one lot of it again", () => {
    const s = withLotShape(lot(), TRAP), rows = split(s), n = stalls([s]);
    expect(rows.length).toBeGreaterThan(4);
    expect(stalls(rows)).toBe(n);
    expect(rows.filter((r) => r.type === "parking").every(isShapePiece)).toBe(true);
    const road = { id: "r", type: "road", pts: P([-500, 0], [-300, 0]), travelW: 24, driveTee: { targetId: rows[2].id, kind: "parking" } };
    for (const at of [rows[0], rows[rows.length - 1], rows.find((r) => r.type === "paving")]) {
      const J = joinLot([...rows, road], at.id, S), one = J.els.find((e) => e.id === J.id);
      expect(J.els.length).toBe(2);
      expect(J.dropped.length).toBe(rows.length - 1);
      expect(J.els[1].driveTee.targetId).toBe(J.id);
      expect([one.w, one.h, one.sideParkPiece]).toEqual([600, 300, undefined]);
      lotShapeOf(one).forEach((p, i) => { expect(p.x).toBeCloseTo(TRAP[i].x, 1); expect(p.y).toBeCloseTo(TRAP[i].y, 1); });
      expect(stalls([one])).toBe(n);
    }
  });
  it("a plain split lot comes back as the plain lot, rows facing the way they did", () => {
    for (const flipDepth of [false, true]) {
      const l = lot({ cfg: { connect: { ends: "drive", every: 400 }, flipDepth }, h: 124 }), J = joinLot(split(l), "p0", S);
      expect(!!J.els[0].cfg.flipDepth).toBe(flipDepth);
      expect(stalls(J.els)).toBe(stalls([l]));
    }
  });
  it("a lot that is one element is handed back untouched", () => { const a = [lot()]; expect(joinLot(a, "lot", S)).toMatchObject({ joined: false, id: "lot" }); expect(joinLot(a, "lot", S).els).toBe(a); });
  it("each piece covers its own strip of the outline, the pieces together no more than the outline", () => {
    const rows = split(withLotShape(lot(), TRAP)).filter((r) => r.type === "parking");
    const got = rows.reduce((t, r) => { const g = groundRing(r); return t + (g ? ringArea(g) : 0); }, 0);
    expect(got).toBeLessThan(ringArea(TRAP)); expect(joinSplitFields(rows, S)).toBeTruthy();
  });
});

describe("the other readers of a lot's ground", () => {
  it("Google Earth, the map and the grading read the outline; a plain lot still reads its four corners", () => {
    const s = withLotShape(lot({ rot: 20 }), TRAP);
    expect(ringOf(s)).toEqual(lotRing(s)); expect(elRingFeet(s)).toEqual(lotRing(s));
    expect(ringOf(lot())).toEqual(elCorners(lot())); expect(ringOf(withStartShape(lot()))).toEqual(elCorners(lot()));
  });
});

describe("the building it is attached to", () => {
  const clamp = { host: { cx: 0, cy: 350, w: 600, h: 400, rot: 0 }, axis: "y", sign: -1, gap: 0 };
  it("a point never crosses the wall, and one always stays on it", () => {
    const l = lot(), pts = P([0, 0], [600, 0], [600, 300], [0, 300]), line = hostLine(l, clamp, pts);
    expect(heldToHost({ x: 300, y: 340 }, line).y).toBeCloseTo(300, 6);
    expect(heldToHost({ x: 300, y: 200 }, line)).toEqual({ x: 300, y: 200 });
    expect(touchesHost(P([0, 0], [600, 0], [600, 300], [0, 200]), line)).toBe(true);
    expect(touchesHost(P([0, 0], [600, 0], [600, 250], [0, 200]), line)).toBe(false);
    expect(hostLine(l, null, pts)).toBe(null); expect(heldToHost({ x: 1, y: 999 }, null)).toEqual({ x: 1, y: 999 });
  });
});

describe("a road that comes in to it", () => {
  const road = (pts, more) => ({ id: "r", type: "road", pts, travelW: 24, curb: 0.5, vtx: pts.map(() => ({})), driveTee: { targetId: "lot", kind: "parking" }, ...more });
  const go = (r, before, after) => roadsToOutline([before, r], [after, r], "lot", S).find((e) => e.id === "r");
  const wide = withLotShape(lot(), P([0, 0], [600, 0], [600, 300], [-200, 300]));      // the left side runs out to the left as it goes down
  it("runs on to an edge that moved away, and is cut back by one that grew over it, along its own last leg", () => {
    const back = go(road(P([-800, 60], [-300, 60])), lot(), withLotShape(lot(), P([60, 0], [600, 0], [600, 300], [0, 300])));
    expect(back.pts[1].y).toBeCloseTo(60, 6); expect(back.pts[1].x).toBeGreaterThan(-300);
    const cut = go(road(P([-800, 100], [-300, 100])), lot(), wide);
    expect(cut.pts[1].y).toBeCloseTo(100, 6); expect(cut.pts[1].x).toBeLessThan(-400);
  });
  it("either end, and a bend the lot swallowed goes with it (the corner list stays in step)", () => {
    const r = go(road(P([-300, 60], [-380, 100], [-800, 100])), lot(), wide);
    expect(r.pts.length).toBe(2); expect(r.vtx.length).toBe(2); expect(r.pts[1]).toEqual({ x: -800, y: 100 }); expect(r.pts[0].x).toBeLessThan(-400);
  });
  it("an edge that moved far away lets the road go; a pinned road and a road of another lot never move", () => {
    const far = withLotShape(lot(), P([300, 0], [600, 0], [600, 300], [300, 300])), pts = P([-800, 60], [-300, 60]);
    const r = go(road(pts), lot(), far);
    expect(r.pts).toEqual(pts); expect(r.driveTee).toBeUndefined();
    for (const more of [{ locked: true }, { driveTee: { targetId: "x" } }]) { const o = road(pts, more); expect(go(o, lot(), wide)).toBe(o); }
  });
  it("the pavement it joins is held back from a street beside the lot, not the outline", () => {
    const street = { id: "st", type: "road", pts: P([-420, -600], [-420, 600]), travelW: 60, curb: 0.5, vtx: [{}, {}] }, s = withLotShape(lot({ cfg: { parkSetbackFt: 40 } }), P([-150, 0], [600, 0], [600, 300], [0, 300]));
    const e = pavedEdgeOf(s, [s, street], S), left = Math.min(...e.map((p) => p.x));
    expect(left).toBeGreaterThan(-420 + 30 + 39); expect(pavedEdgeOf(lot(), [street], S)).toBe(null);
  });
  it("Reset to rectangle leaves the way in ON the pavement a street holds back, and the entrance is drawn there (live find, 2026-12-29)", () => {
    const st = { id: "st", type: "road", pts: P([-520, -600], [-520, 600]), travelW: 60, curb: 0.5, vtx: [{}, {}] };
    const shaped = withLotShape(lot({ cfg: { parkSetbackFt: 70 } }), P([-150, 0], [600, 0], [600, 300], [-20, 300])), plain = withoutLotShape(shaped);
    const drive = road(P([-520, 0], [-380, 0]));
    const els = roadsToOutline([shaped, st, drive], [plain, st, drive], "lot", S), r = els.find((e) => e.id === "r"), end = r.pts[1];
    const paved = Math.min(...pavedEdgeOf(plain, els, S, true).map((p) => p.x)), outline = plain.cx - plain.w / 2;
    expect(paved).toBeGreaterThan(outline + 5);                       // the fixture really is held back
    expect(end.x).toBeCloseTo(paved, 0);
    const [j] = driveJunctionsOf(els, S).filter((q) => q.sideId === "r" && q.targetId === "lot");
    expect(j.junctionPt.x).toBeCloseTo(paved, 0);
    expect(pavedEdgeOf(plain, [plain, r], S, true)).toBe(null);       // no street beside it: the rectangle is its own edge
  });
  it("a rectangle resized toward a street, or given another setback, keeps its driveway on the pavement; with no street nothing is touched", () => {
    const st = { id: "st", type: "road", pts: P([-420, -600], [-420, 600]), travelW: 60, curb: 0.5, vtx: [{}, {}] }, drive = road(P([-420, 0], [-300, 0]));
    const at = (ft) => lot({ cfg: { parkSetbackFt: ft } }), endOf = (els) => els.find((e) => e.id === "r").pts[1].x;
    const edge = (els) => Math.min(...(pavedEdgeOf(els[0], els, S, true) || elCorners(els[0])).map((p) => p.x));
    const a = [at(5), st, drive]; expect(roadsToPavement(a, a, ["lot"], S)).toBe(a);
    const b = [at(120), st, drive], more = roadsToPavement(a, b, ["lot"], S); expect(endOf(more)).toBeCloseTo(edge(b), 0); expect(endOf(more)).toBeGreaterThan(-300 + 5);
    const less = roadsToPavement(more, [at(110), st, more[2]], ["lot"], S); expect(endOf(less)).toBeCloseTo(edge(less), 0); expect(endOf(less)).toBeLessThan(endOf(more) - 5);
    const wide = [{ ...at(40), w: 650, cx: -25 }, st, road(P([-420, 0], [-350, 0]))], met = roadsToPavement(wide, wide, ["lot"], S); expect(endOf(met)).toBeCloseTo(edge(wide), 0); expect(met[1]).toBe(st);
  });
});

describe("a free-drawn lot", () => {
  it("gets real rows along its longest side, top up, over the same ground", () => {
    const ring = P([0, 0], [500, -50], [560, 230], [300, 450], [20, 370]);
    for (const r of [ring, [...ring].reverse()]) {
      const l = lotFromRing(r, { id: "x", cfg: { connect: { ends: "drive", every: 400 } } });
      expect(l.points).toBeUndefined(); expect(l.rot).toBeCloseTo(354.29, 1);
      expect(lotAreaOf(l)).toBeCloseTo(ringArea(ring), -1);
      expect(stalls([l])).toBeGreaterThan(300);
    }
  });
});
