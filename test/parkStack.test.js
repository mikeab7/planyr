/* A split parking field reads, counts and meets roads as the one field it was (lib/parkStack.js; owner 2026-12-22). */
import { describe, it, expect } from "vitest";
import { joinSplitFields, splitPiecesOf, relinkDrive, pieceLook } from "../src/workspaces/site-planner/lib/parkStack.js";
import { carStalls, rot2, roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { roadNetInputs, roadNetSteps, driveSteps } from "../src/workspaces/site-planner/lib/roadNetBuild.js";
import { elStyle, TYPE } from "../src/workspaces/site-planner/lib/planStyle.js";
import { explodeParkingBands } from "../src/workspaces/site-planner/lib/parking.js";

const S = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90, parkSetbackFt: 5, trailerL: 53, trailerW: 12, trailerAisle: 60, hidden: {} };
const isl = { islands: { kind: "spacing", value: 12, ends: true } };
const field = (o = {}) => ({ id: "f", type: "parking", cx: 0, cy: 0, w: 460, h: 180, rot: 0, ...o });
/** what SitePlanner.splitParkingRows writes */
const split = (el, extra = {}) => {
  let y = -el.h / 2;
  return splitPiecesOf(el, S).map((p, i) => {
    const off = rot2(0, y + p.depth / 2, el.rot); y += p.depth;
    return { id: `p${i}`, type: p.kind === "aisle" ? "paving" : "parking", cx: el.cx + off.x, cy: el.cy + off.y, w: el.w, h: p.depth, rot: el.rot, ...(p.kind === "row" && p.cfg ? { cfg: p.cfg } : {}), sideParkPiece: i, ...extra };
  });
};
const road = (id, pts, o = {}) => ({ id, type: "road", cx: 0, cy: 0, w: 10, h: 10, rot: 0, pts, vtx: pts.map(() => ({})), curb: 0.5, travelW: 30, roadClass: "public", ...o });
const spin = (pts, deg) => pts.map((p) => rot2(p.x, p.y, deg));
const met = (els) => siteMetrics(els, [], [], S);
const net = async (els) => driveSteps(roadNetSteps(await roadNetInputs(els, S)));

const CFGS = { plain: {}, islands: { cfg: isl }, percent: { cfg: { islands: { kind: "percent", value: 6, ends: false } } }, percentEnds: { cfg: { islands: { kind: "percent", value: 7, ends: true, width: 2 } } }, flipped: { h: 138, cfg: { flipDepth: true, ...isl } }, single: { h: 42, cfg: { flipDepth: true } }, odd: { h: 138, cfg: isl }, a60: { cfg: { parkAngle: 60 } }, a45flip: { cfg: { parkAngle: 45, flipDepth: true, ...isl } } };

describe("splitting keeps every stall where it was", () => {
  for (const [name, o] of Object.entries(CFGS)) for (const rot of [0, 27, 90, 211]) it(`${name} @${rot}`, () => {
    const f = field({ ...o, rot, cx: 120, cy: -60 }), ps = split(f);
    expect(ps.reduce((s, p) => s + p.h, 0)).toBeCloseTo(f.h, 6);
    const whole = carStalls(f.w, f.h, { ...S, ...f.cfg });
    const J = joinSplitFields(ps, S);
    expect(J.runs.size).toBe(1);
    const run = [...J.runs.values()][0], L = carStalls(run.field.w, run.field.h, { ...S, ...run.field.cfg });
    expect([run.field.cx, run.field.cy, run.field.h].map((v) => +v.toFixed(4))).toEqual([120, -60, +f.h.toFixed(4)]);
    const key = (l) => l.bands.map((b) => `${b.y.toFixed(3)}/${b.depth.toFixed(3)}/${b.n}/${b.dir}`).sort();
    expect(key(L)).toEqual(key(whole));
    expect([...(L.islands || [])]).toEqual([...(whole.islands || [])]);
    expect(L.count).toBe(whole.count);
    expect(met(ps).stalls).toBe(whole.count);
  });
  it("matches the bands the split always made for a 90° field", () => {
    for (const h of [18, 36, 42, 60, 78, 102, 120, 300]) expect(splitPiecesOf(field({ h }), S).map((p) => [p.kind, p.depth])).toEqual(explodeParkingBands(h, 18, 24).map((p) => [p.kind, p.depth]));
  });
});

describe("a road meets a split field exactly as it met the whole one", () => {
  const cases = {
    cutsCorner: [road("r", [{ x: -420, y: -50 }, { x: -120, y: 170 }])],
    cutsAisles: [road("r", [{ x: -330, y: -200 }, { x: -60, y: 200 }])],
    through: [road("r", [{ x: 20, y: -260 }, { x: 60, y: 260 }])],
    drivesIntoRow: [road("r", [{ x: 40, y: -300 }, { x: 40, y: -90 }], { driveTee: { targetId: "f", kind: "parking", returnR: 15 } })],
    drivesIntoEnd: [road("r", [{ x: 500, y: 20 }, { x: 230, y: 0 }])],
  };
  for (const [name, roads] of Object.entries(cases)) for (const rot of [0, 33, 90]) for (const cfg of [{}, isl]) it(`${name} @${rot} ${cfg === isl ? "islands" : "plain"}`, async () => {
    const f = field({ rot, cfg }), rs = roads.map((r) => ({ ...r, pts: spin(r.pts, rot) })), ps = split(f);
    const rp = rs.map((r) => relinkDrive(r, f, ps));
    if (name === "drivesIntoRow") expect(rp[0].driveTee).toEqual({ targetId: "p0", kind: "parking", returnR: 15 });
    const a = met([f, ...rs]), b = met([...ps, ...rp]);
    expect(b.stalls).toBe(a.stalls);
    expect(Math.abs((b.paving + b.parkArea) - (a.paving + a.parkArea))).toBeLessThan(8);
    const A = await net([f, ...rs]), B = await net([...ps, ...rp]);
    const taken = (n) => [...n.stallClips.values()].reduce((s, c) => s + c.removed.length, 0);
    expect(taken(B)).toBe(taken(A));
    expect(A.regions.length).toBe(B.regions.length);
    expect(B.regions.map((r) => r.region.outer.map((p) => [p.x.toFixed(1), p.y.toFixed(1)]))).toEqual(A.regions.map((r) => r.region.outer.map((p) => [p.x.toFixed(1), p.y.toFixed(1)])));
    if (A.parkTrims.size) expect(B.parkTrims.size).toBe(ps.length);
  });
  it("the fixture really does something in every case", () => {
    for (const roads of Object.values(cases)) expect(roadStripRing(roads[0], S).length).toBeGreaterThan(3);
    expect(met([field(), ...cases.cutsAisles]).stalls).toBeLessThan(met([field()]).stalls);
  });
});

describe("which pieces belong together", () => {
  const f = field({ cfg: isl });
  it("a plan with no split field is handed back untouched", () => {
    const els = [f, { id: "court", type: "paving", cx: 0, cy: 160, w: 460, h: 130, rot: 0, truckCourt: { side: "top" } }];
    expect(joinSplitFields(els, S).els).toBe(els);
    expect(joinSplitFields(els, S).views.size).toBe(0);
  });
  it("a plain paving rect drawn against a parking field is not an aisle", () => {
    const els = [f, { id: "pad", type: "paving", cx: 0, cy: 115, w: 460, h: 50, rot: 0 }];
    expect(joinSplitFields(els, S).views.size).toBe(0);
    expect(elStyle(els[1], S).fill).toBe(TYPE.paving.fill);
  });
  it("a split saved before pieces were tagged still joins", () => {
    const old = split(f).map(({ sideParkPiece, ...e }) => e);
    expect([...joinSplitFields(old, S).runs.values()][0].members.length).toBe(old.length);
  });
  it("rows face their aisle and back-to-back rows share islands", () => {
    const v = split(f).map((p) => joinSplitFields(split(f), S).views.get(p.id));
    expect(v.map((x) => (x.kind === "aisle" ? "-" : x.layout.fronts[0]))).toEqual(["bottom", "-", "top", "bottom", "-", "top", "bottom", "-", "top"]);
    expect(v[2].joinBottom && v[3].joinTop).toBe(true);
    expect(v[0].edges).toEqual([true, true, false, true]);
    expect(v[1].edges).toEqual([false, true, false, true]);
  });
  it("a row moved away leaves the run, keeps facing its way and keeps its stalls", () => {
    const ps = split(f).map((p) => (p.id === "p2" ? { ...p, cx: 900 } : p));
    const J = joinSplitFields(ps, S);
    expect(J.fieldOf.has("p2")).toBe(false);
    expect(J.views.has("p2")).toBe(false);
    expect(carStalls(ps[2].w, ps[2].h, { ...S, ...ps[2].cfg }).fronts).toEqual(["top"]);
    expect(met(ps).stalls).toBe(met([f]).stalls);
  });
  it("a shortened row still faces its aisle; the aisle keeps an edge where it is bare", () => {
    const ps = split(f).map((p) => (p.id === "p0" ? { ...p, w: 300, cx: -80 } : p));
    const J = joinSplitFields(ps, S);
    expect(J.views.get("p0").layout.fronts).toEqual(["bottom"]);
    expect(J.views.get("p1").edgeSpans.top).toEqual([[300, 460]]);
  });
  it("one row with its own stall width still draws, and is counted by its own width", () => {
    const ps = split(f).map((p) => (p.id === "p4" ? p : p.id === "p3" ? { ...p, cfg: { ...p.cfg, stallW: 10 } } : p));
    expect(met(ps).stalls).toBe(ps.filter((p) => p.type === "parking").reduce((s, p) => s + carStalls(p.w, p.h, { ...S, ...p.cfg }).count, 0));
  });
  it("aisles take the parking colours; a colour the person picks wins", () => {
    const a = split(f)[1];
    expect(elStyle(a, S).fill).toBe(TYPE.parking.fill);
    expect(elStyle({ ...a, fill: "#123456" }, S).fill).toBe("#123456");
  });
  it("a leftover strip behind the last row keeps that row's back line", () => {
    const J = joinSplitFields(split(field({ cfg: { parkAngle: 60 } })), S), v = [...J.views.values()];
    expect(v[v.length - 1].kind).toBe("aisle");
    expect(v[v.length - 1].backs.map((b) => [b.y, b.band])).toEqual([[0, 0]]);
    expect(v[1].backs).toEqual([]);
  });
  it("relinkDrive leaves other roads alone and finds the piece at the far end; pieceLook copies only what was set", () => {
    const g = field(), ps = split(g), r = road("r", [{ x: 40, y: 90 }, { x: 40, y: 300 }], { driveTee: { targetId: "f", kind: "parking", returnR: 9 } });
    expect(relinkDrive(r, g, ps).driveTee).toEqual({ targetId: `p${ps.length - 1}`, kind: "parking", returnR: 9 });
    const o = road("o", [{ x: 0, y: 0 }, { x: 1, y: 0 }], { driveTee: { targetId: "zzz" } });
    expect(relinkDrive(o, g, ps)).toBe(o);
    expect(pieceLook({ ...g, fill: "#abcdef", z: 3 })).toEqual({ fill: "#abcdef", z: 3 });
  });
});
