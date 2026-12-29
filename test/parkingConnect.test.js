/* lib/parkingConnect.js — how a car lot's aisles connect (owner, 2026-12-22, constraint #83): "we should put a loop road because we don't want dead ends"; corner stalls "you
 * normally wouldn't design … there"; cross aisles "defaults to 400 and then you can set it to 300 or something". */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { carStalls, roadStripRing, rot2 } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { connectSpec, newLotConnect, connectNote, CONNECT_DEFAULT, CROSS_EVERY_DEFAULT_FT, withCrossAisles, withRowEnds, connectOffer, BACKOUT_FT, SHORT_LOT_FT } from "../src/workspaces/site-planner/lib/parkingConnect.js";
import { connectTrimOf, roadTrimOf } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";
import { fieldInsidesOf } from "../src/workspaces/site-planner/lib/parkingApproach.js";
import { joinSplitFields, splitPiecesOf, pieceLook } from "../src/workspaces/site-planner/lib/parkStack.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { ParkConnectRows } from "../src/workspaces/site-planner/components/ParkConnectRows.jsx";

const S = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90 };
const drive = (every = 400) => ({ ends: "drive", every });
const lot = (over = {}, cfg = {}) => ({ id: "p1", type: "parking", cx: 100, cy: -40, w: 720, h: 300, rot: 0, cfg, ...over });
const lay = (w, h_, cfg) => carStalls(w, h_, { ...S, ...cfg });
const stalls = (els) => siteMetrics(els, [], [], S).stalls;
const split = (el) => { let y = -el.h / 2; return splitPiecesOf(el, S).map((p, i) => { const o = rot2(0, y + p.depth / 2, el.rot || 0); y += p.depth; return { ...pieceLook(el), id: `s${i}`, type: p.kind === "aisle" ? "paving" : "parking", cx: el.cx + o.x, cy: el.cy + o.y, w: el.w, h: p.depth, rot: el.rot, ...(p.cfg ? { cfg: p.cfg } : {}), sideParkPiece: i }; }); };
const nudge = (els, i, dx, dy, dw = 0) => els.map((e, k) => { if (k !== i) return e; const o = rot2(dx, dy, e.rot || 0); return { ...e, cx: e.cx + o.x, cy: e.cy + o.y, w: e.w + dw }; });
/** where a drive crosses the rows: the gaps between consecutive drives, ft */
const gaps = (L) => L.connect.crosses.slice(1).map((c, i) => c.x0 - L.connect.crosses[i].x1);

describe("a saved lot never changes on its own", () => {
  it("a lot with no `connect` lays out, counts and paints exactly as before, whatever the plan's standard says", () => {
    const plain = lay(720, 300, {});
    expect(plain.connect).toBeUndefined();
    expect(lay(720, 300, { parkConnect: drive() })).toEqual(plain);
    expect(connectTrimOf(lot(), { ...S, parkConnect: drive() })).toBe(null);
    expect(plain.bands.every((b) => !b.slots && b.n === 80)).toBe(true);
  });
  it("the plan's standard only reaches a lot drawn from now on; with none saved it is end drives and 400 ft", () => {
    expect(newLotConnect(S)).toEqual({ ends: "drive", every: CROSS_EVERY_DEFAULT_FT });
    expect(newLotConnect({ ...S, parkConnect: { ends: "backout", every: 300 } })).toEqual({ ends: "backout", every: 300 });
    expect(newLotConnect(S)).not.toBe(CONNECT_DEFAULT);
    expect(connectSpec({})).toBe(null);
  });
});

describe("end drives and cross aisles", () => {
  it("a drive one aisle wide crosses both ends, from the first aisle to the last", () => {
    const L = lay(720, 300, { connect: drive(0) });
    const [a, b] = L.connect.crosses;
    expect(L.connect.crosses).toHaveLength(2);
    expect([a.x0, b.x1]).toEqual([0, 720]);
    for (const c of [a, b]) expect(c.x1 - c.x0).toBeGreaterThanOrEqual(24);
  });
  it.each([[400, 1], [300, 2], [200, 3]])("no row runs longer than %i ft, and the aisles are spaced evenly", (every, mids) => {
    const L = lay(720, 300, { connect: drive(every) }), g = gaps(L);
    expect(g).toHaveLength(mids + 1);
    expect(Math.max(...g)).toBeLessThanOrEqual(every + 0.01);
    expect(Math.max(...g) - Math.min(...g)).toBeLessThanOrEqual(S.stallW + 0.01);
  });
  it("0 turns cross aisles off", () => { expect(gaps(lay(1500, 300, { connect: drive(0) }))).toHaveLength(1); });
  it("no stall sits in a lot corner, and no stall overlaps a drive", () => {
    const L = lay(720, 300, { connect: drive() });
    const first = L.bands[0], last = L.bands[L.bands.length - 1];
    expect(first.slots[0].kind).toBe("island");
    expect(first.slots[first.slots.length - 1].kind).toBe("island");
    if (last.y > L.connect.crosses[0].y1 - 1) expect(last.slots[0].kind).toBe("island");
    for (const b of L.bands) for (const q of b.slots) if (q.kind === "stall") for (const c of L.connect.crosses) if (b.y < c.y1 - 1 && b.y + b.depth > c.y0 + 1) expect(q.x1 <= c.x0 + 0.01 || q.x0 >= c.x1 - 0.01).toBe(true);
  });
  it("the drawing pavement agrees with the count: nothing counted is taken away again", () => {
    const L = lay(720, 300, { connect: drive() }), t = connectTrimOf(lot({}, { connect: drive() }), S);
    expect(t.removed).toEqual([]);
    expect(stalls([lot({}, { connect: drive() })])).toBe(L.count);
  });
});

describe("where a drive does not fit, the last car still gets room to back out", () => {
  it("a short lot, a one-aisle lot and the back-out setting leave at least 5 ft of aisle past the last stall", () => {
    for (const [w, h_, connect] of [[SHORT_LOT_FT, 300, drive()], [400, 60, drive(0)], [720, 300, { ends: "backout", every: 0 }]]) {
      const L = lay(w, h_, { connect });
      expect(L.connect.ends).toBe("backout");
      for (const b of L.bands) { const s = b.slots.filter((q) => q.kind === "stall"); expect(s[0].x0).toBeGreaterThanOrEqual(BACKOUT_FT - 0.01); expect(w - s[s.length - 1].x1).toBeGreaterThanOrEqual(BACKOUT_FT - 0.01); }
      expect(L.connect.crosses.filter((c) => c.end != null)).toEqual([]);
    }
  });
  it("a strip along a building with a lane beside it is a drive with parking on it: unchanged", () => { expect(lay(400, 42, { connect: drive() })).toEqual(lay(400, 42, {})); });
  it("the panel says why when a lot cannot take what was picked", () => {
    const c = { ...S, connect: drive() };
    expect(connectNote(c, lay(720, 300, c), 720)).toBe("");
    expect(connectNote(c, lay(120, 300, c), 120)).toMatch(/Short lot/);
    expect(connectNote({ ...c, parkAngle: 60 }, lay(720, 300, { ...c, parkAngle: 60 }), 720)).toMatch(/Angled/);
  });
});

describe("a split lot connects as the one lot it was", () => {
  const el = lot({ rot: 88.5 }, { connect: drive(), islands: { kind: "spacing", value: 12, ends: true } });
  const pieces = split(el), whole = stalls([el]);
  it("same stalls, one run", () => {
    expect(stalls(pieces)).toBe(whole);
    expect(joinSplitFields(pieces, S).runs.size).toBe(1);
  });
  it("a row nudged a foot or slid ten stays in the lot, and putting it back restores it exactly", () => {
    for (const [dx, dy] of [[0, 1], [0, -1], [10, 0], [-10, 0]]) expect(joinSplitFields(nudge(pieces, 2, dx, dy), S).runs.size).toBe(1);
    expect(stalls(nudge(nudge(pieces, 2, 10, 0), 2, -10, 0))).toBe(whole);
  });
  it("a row or an aisle shortened keeps the lot whole and only loses the stalls it can no longer serve", () => {
    for (const i of [0, 1, 2]) {
      const cut = nudge(pieces, i, -50, 0, -100);
      expect(joinSplitFields(cut, S).runs.size).toBe(1);
      expect(stalls(cut)).toBeLessThan(whole);
      expect(stalls(cut)).toBeGreaterThan(whole - 40);
    }
  });
  it("a row pulled away leaves two lots", () => { expect(joinSplitFields(nudge(pieces, 2, 0, -400), S).runs.size).toBe(2); });
  it("an unconnected split lot keeps the old rule: a slid row leaves the run", () => {
    const old = split(lot({}, {}));
    expect(joinSplitFields(old, S).runs.size).toBe(1);
    expect(joinSplitFields(nudge(old, 2, 10, 0), S).runs.size).toBe(2);
  });
});

describe("a row a drive cuts ends in an island, never a stall (owner, 2026-12-22: \"there should just always be islands instead of parking spots\")", () => {
  const isls = { none: undefined, spacing: { kind: "spacing", value: 12, ends: false }, perRow: { kind: "perRow", value: 4, ends: false }, percent: { kind: "percent", value: 7, ends: false }, ends: { kind: "spacing", value: 12, ends: true } };
  it.each(Object.entries(isls).flatMap(([k, islands]) => [drive(400), drive(300), drive(0), { ends: "none", every: 300, open: true }, { ends: "backout", every: 300 }].flatMap((connect) => [180, 240, 300].map((d) => [k, connect, d, islands]))))("islands %s, %o, %i ft deep", (_k, connect, d, islands) => {
    const L = lay(720, d, { stallW: 10, islands, connect });
    let cut = 0;
    for (const b of L.bands) b.slots.forEach((q, i) => { if (q.kind !== "cross") return; for (const n of [b.slots[i - 1], b.slots[i + 1]]) if (n) { cut++; expect(n.kind).toBe("island"); } });
    expect(cut).toBeGreaterThan(0);
    expect(L.count).toBe(L.bands.reduce((t, b) => t + b.slots.filter((q) => q.kind === "stall").length, 0));
  });
  it("those islands count toward the lot's own island setting, so ticking row ends or not lays a looped lot out the same", () => {
    for (const k of ["spacing", "perRow", "percent"]) {
      const at = (ends) => lay(720, 300, { stallW: 10, connect: drive(), islands: { ...isls[k], ends } }).bands.map((b) => b.slots.map((q) => q.kind));
      expect(at(false)).toEqual(at(true));
    }
  });
});

describe("switching cross aisles on (owner, 2026-12-22: \"I thought it was supposed to loop up top\")", () => {
  const base = { stallW: 10, islands: { ends: true, kind: "spacing", value: 12 } };
  it("a saved lot joins at BOTH ends, not only in the middle", () => {
    const connect = withCrossAisles(null, true, S);
    expect(connect).toEqual({ ends: "drive", every: 400 });
    const c = lay(723.64, 240, { ...base, connect }).connect.crosses;
    expect(c.map((d) => d.end)).toEqual([0, null, 1]);
    expect([c[0].x0, c[2].x1]).toEqual([0, 723.64]);
  });
  it("uses the plan's standard, but never a standard that leaves the ends open", () => {
    expect(withCrossAisles(null, true, { parkConnect: { ends: "backout", every: 300 } })).toEqual({ ends: "backout", every: 300 });
    expect(withCrossAisles(null, true, { parkConnect: { ends: "none", every: 300 } })).toEqual({ ends: "drive", every: 300 });
  });
  it("a lot with a setting keeps the row ends it has, on and off", () => {
    expect(withCrossAisles({ ends: "none", every: 0, open: true }, true, S)).toEqual({ ends: "none", every: 400, open: true });
    expect(withCrossAisles({ ends: "none", every: 0 }, true, S)).toEqual({ ends: "drive", every: 400 });
    expect(withCrossAisles({ ends: "backout", every: 300 }, false, S)).toEqual({ ends: "backout", every: 0 });
    expect(withCrossAisles(null, false, S)).toEqual({ ends: "none", every: 0 });
  });
  it("a lot left with cross aisles but open ends is offered the end drives at its own distance; a joined or edge-only one is not", () => {
    expect(connectOffer({ ends: "none", every: 300, open: true })).toEqual({ ends: "drive", every: 300 });
    expect(connectOffer(null)).toEqual({ ...CONNECT_DEFAULT });
    for (const c of [{ ends: "drive", every: 400 }, { ends: "backout", every: 400 }, { ends: "none", every: 0 }]) expect(connectOffer(c)).toBe(null);
  });
});

/* Owner, 2026-12-29: "why did we lose the loop right at the north … What keeps happening?" A lot stored { none, 400 } looked looped only while a road's setback cut its end. */
describe("a lot with cross aisles keeps its loop whatever is edited around it", () => {
  const W = 723.64, SAVED = { ends: "none", every: 400 }, LOOP = { ends: "drive", every: 400 };
  const road = (x, set) => ({ id: "R", type: "road", cx: 0, cy: 0, w: 9, h: 9, rot: 0, pts: [{ x, y: -400 }, { x, y: 400 }], vtx: [{}, {}], curb: 0.5, travelW: 40, roadClass: "aisle", parkSetbackFt: set });
  const poly = (...a) => ({ pts: a.map(([x, y]) => ({ x, y })) });
  const shapes = { square: () => undefined, slanted: (h) => poly([0, 0], [W, 0], [W, h], [140, h]), bent: (h) => poly([0, 0], [W, 0], [W, h], [90, h], [60, h / 2]), "far end cut": (h) => poly([0, 0], [W, 0], [W, h / 3], [W - 380, h], [0, h]) };
  const see = (connect, h, shape, roads, set) => {
    const el = { id: "F", type: "parking", cx: 0, cy: 0, w: W, h, rot: 0, cfg: { connect, islands: { kind: "spacing", value: 12, ends: true }, parkSetbackFt: set, ...(shape ? { shape } : {}) } };
    const ins = fieldInsidesOf({ els: [el, ...roads], settings: S, junctions: [], roads, stripOf: (r) => roadStripRing(r, S), halfOf: () => 20.5, isHidden: () => false, rowOf: () => null }).get("F");
    return JSON.stringify([ins && ins.clip && ins.clip.count, ins && ins.trim && ins.trim.drives, ins && ins.trim && ins.trim.islandTrees]);
  };
  it.each(Object.keys(shapes))("%s: every depth, setback and road position lays out as a looped lot", (k) => {
    for (const h of [180, 240, 364, 402]) for (const set of [0, 20, 70]) for (const at of [null, -W / 2 - 25, -W / 2 - 60, -W / 2 - 300, W / 2 + 40]) {
      const roads = at == null ? [] : [road(at, set)], got = see(SAVED, h, shapes[k](h), roads, set);
      expect(got, `${h} deep, ${set} ft setback, road at ${at}`).toBe(see(LOOP, h, shapes[k](h), roads, set));
    }
  });
  it("both ends are there, and only a deliberate pick opens them", () => {
    const ends = (connect) => ((lay(W, 364, { connect }).connect || {}).crosses || []).map((d) => d.end);
    expect(ends(SAVED)).toEqual([0, null, 1]);
    expect(ends({ ...SAVED, open: true })).toEqual([null]);
    expect(withRowEnds(connectSpec({ connect: SAVED }), "none")).toEqual({ ends: "none", every: 400, open: true });
  });
  it("the pick sticks through a new distance and cross aisles off and on, and any other pick clears it", () => {
    const open = withRowEnds({ ends: "drive", every: 400 }, "none");
    expect(connectSpec({ connect: { ...open, every: 250 } })).toEqual({ ends: "none", every: 250, open: true });
    expect(withCrossAisles(withCrossAisles(open, false, S), true, S)).toEqual({ ends: "none", every: 400, open: true });
    expect(withRowEnds(open, "backout")).toEqual({ ends: "backout", every: 400 });
    expect(withRowEnds(open, "drive")).toEqual({ ends: "drive", every: 400 });
  });
  it("rows with no cross aisles are left alone", () => {
    expect(connectSpec({ connect: { ends: "none", every: 0 } })).toEqual({ ends: "none", every: 0 });
    expect(connectSpec({})).toBe(null);
  });
});

describe("a road that only clips a joined lot's own drive (Goose Creek PIII, 2026-12-22)", () => {
  const W = 700, H = 300, HALF = 20;
  const strip = (r) => { const [a, b] = r.pts, L = Math.hypot(b.x - a.x, b.y - a.y), nx = (-(b.y - a.y) / L) * HALF, ny = ((b.x - a.x) / L) * HALF; return [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]; };
  /* a road cutting corner (cx, cy) at `deg`, its near edge `into` ft inside the corner; → { trim, inRoad(p, slack): is a point of the lot's local frame under the road } */
  const clip = (cx, cy, deg, into, back) => {
    const el = { ...lot({ cx: 0, cy: 0, w: W, h: H }, { stallW: 10, stallDepth: 20, connect: drive(300), parkSetbackFt: back }) };
    const t = (deg * Math.PI) / 180, n = { x: -cx * Math.sin(t), y: -cy * Math.cos(t) }, c = { x: (cx * W) / 2 + n.x * (into - HALF), y: (cy * H) / 2 + n.y * (into - HALF) };
    const road = { id: "r", type: "road", travelW: 39, pts: [{ x: c.x + n.y * 2000, y: c.y - n.x * 2000 }, { x: c.x - n.y * 2000, y: c.y + n.x * 2000 }] };
    const edge = (p) => (p.x - W / 2 - c.x) * n.x + (p.y - H / 2 - c.y) * n.y - HALF;                       // ft past the road's near edge, into the lot
    return { trim: roadTrimOf(el, S, [road], strip, () => null, []), edge };
  };
  it("the lot stops at the road (plus its setback) at every corner, though no stall is touched", () => {
    for (const cx of [-1, 1]) for (const cy of [-1, 1]) for (const deg of [30, 45, 60]) for (const back of [0, 5]) {
      const { trim, edge } = clip(cx, cy, deg, 15, back);
      expect(trim, `${cx},${cy} at ${deg}`).toBeTruthy();
      expect(Math.min(...trim.lot.flat().map(edge))).toBeGreaterThan(back - 0.1);
    }
  });
  it("a road clear of the lot and its setback changes nothing", () => { for (const cx of [-1, 1]) for (const cy of [-1, 1]) expect(clip(cx, cy, 45, -6, 5).trim).toBe(null); });
});

describe("the panel rows", () => {
  const noop = () => {}, render = (p) => renderToStaticMarkup(h(ParkConnectRows, { ends: "drive", every: 400, disabled: false, note: "", offer: null, onEnds: noop, onCross: noop, onEvery: noop, ...p }));
  it("the distance box shows only while cross aisles are on", () => {
    expect(render({})).toContain("park-cross-aisle-every");
    expect(render({ every: 0 })).not.toContain("park-cross-aisle-every");
  });
});
