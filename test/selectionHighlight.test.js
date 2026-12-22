/* The shapes behind the blue selection highlight (constraint #84). Drawn result: e2e/selection-highlight.spec.js. */
// source-scan: "never exported, never catches a press" are attributes on the drawn group; e2e covers the behaviour
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { siteShapes, siteOutline, smallIds, itemShapes, itemOutline, paintSignature, selectionCountText } from "../src/workspaces/site-planner/lib/selectionHighlight.js";
import { cloudScallopRing, cloudScallopPath } from "../src/workspaces/site-planner/lib/cloudGeometry.js";

const loops = (d) => d.split("Z").filter(Boolean).map((s) => s.slice(1).split("L").map((p) => p.trim().split(" ").map(Number)));
const area = (r) => Math.abs(r.reduce((t, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return t + x * v - u * y; }, 0) / 2);
const box = (d) => { const p = loops(d).flat(), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n)); };
const rect = (id, type, cx, cy, w, h, more = {}) => ({ id, type, cx, cy, w, h, rot: 0, ...more });
const el = (id) => ({ kind: "el", id });
const EMPTY = { markups: [], measures: [], callouts: [], parcels: [], ppf: 1 };
const one = (kind, o, ppf = 1, more = {}) => itemShapes([{ kind, id: o.id }], { ...EMPTY, [`${kind}s`]: [o], ppf, ...more })[0];

const b = rect("b", "building", 0, 0, 200, 100), court = rect("c", "paving", 0, 80, 200, 60, { attachedTo: "b" });
const far = rect("f", "parking", 400, 0, 100, 60);
const els = [b, court, far];

describe("site pieces", () => {
  it("a building and its court read as one shape; a separate lot is its own", () => {
    const { live } = siteShapes([el("b"), el("f")], { els });
    expect(live.map((s) => s.id).sort()).toEqual(["b", "c", "f"]);
    const l = loops(siteOutline(live));
    expect(l.length).toBe(2);
    expect(l.map(area).map(Math.round).sort((x, y) => x - y)).toEqual([6000, 200 * 160]);
  });
  it("one thing selected is that thing only, on its exact corners", () => {
    const { live } = siteShapes([el("b")], { els, alone: true });
    expect(box(siteOutline(live))).toEqual([-100, -50, 100, 50]);
    expect(siteShapes([el("c")], { els }).live.map((s) => s.id)).toEqual(["c"]);
  });
  it("turned pieces still join, and pieces further apart than a sliver do not", () => {
    const turn = (x, y, a) => ({ cx: x * Math.cos(a) - y * Math.sin(a), cy: x * Math.sin(a) + y * Math.cos(a) });
    for (const deg of [30, 135, 315]) {
      const a = (deg * Math.PI) / 180, t = els.slice(0, 2).map((e) => ({ ...e, ...turn(e.cx, e.cy, a), rot: deg }));
      const l = loops(siteOutline(siteShapes([el("b")], { els: t }).live));
      expect(l.length).toBe(1);
      expect(Math.abs(area(l[0]) - 32000)).toBeLessThan(20);
    }
    const apart = [b, { ...court, cy: 90 }];
    expect(loops(siteOutline(siteShapes([el("b")], { els: apart }).live)).length).toBe(2);
  });
  it("a lock on the building holds all of it; a locked court still goes with an unlocked building", () => {
    const lockedB = siteShapes([el("b")], { els: [{ ...b, locked: true }, court, far] });
    expect([lockedB.live.length, lockedB.held.map((s) => s.id)]).toEqual([0, ["b", "c"]]);
    const lockedC = siteShapes([el("b")], { els: [b, { ...court, locked: true }, far] });
    expect([lockedC.live.map((s) => s.id), lockedC.held.length]).toEqual([["b", "c"], 0]);
  });
  it("a hidden piece is never highlighted", () => {
    expect(siteShapes([el("b")], { els, isHidden: (e) => e.type === "paving" }).live.map((s) => s.id)).toEqual(["b"]);
  });
  it("a road is its pavement, never its centreline; the green inside a loop stays clear unless something picked is there", () => {
    const road = { id: "r", type: "road", pts: [{ x: 0, y: 0 }, { x: 300, y: 0 }], travelW: 40 };
    const [s] = siteShapes([el("r")], { els: [road], settings: {} }).live;
    const bb = box(siteOutline([s]));
    expect(bb[3] - bb[1]).toBeGreaterThanOrEqual(40);
    const sq = (r) => [{ x: -r, y: -r }, { x: r, y: -r }, { x: r, y: r }, { x: -r, y: r }];
    const roadNet = { rows: new Map(), regions: [{ ids: ["r"], region: { outer: sq(100), holes: [sq(60)] } }] };
    const loop = siteShapes([el("r")], { els: [road], settings: {}, roadNet }).live;
    expect(loops(siteOutline(loop)).length).toBe(2);
    const lot = rect("lot", "parking", 0, 0, 40, 40);
    const both = siteShapes([el("r"), el("lot")], { els: [road, lot], settings: {}, roadNet }).live;
    expect(loops(siteOutline(both)).length).toBe(3);
  });
  it("only something tiny on screen depends on the zoom", () => {
    const shapes = siteShapes([el("b"), el("f")], { els }).live;
    expect(smallIds(shapes, 0.5)).toBe("");
    expect(smallIds(shapes, 0.06)).toBe("b,c,f");
    expect(area(loops(siteOutline(shapes, { small: "f", padFt: 40 }))[1])).toBeGreaterThan(6000 * 2);
  });
});

describe("lines, measurements, text, clouds", () => {
  const line = { id: "l", kind: "line", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, weight: 2 };
  it("a line becomes a capsule that is the same width on screen at every zoom", () => {
    for (const ppf of [0.1, 1, 4]) {
      const [, y0, , y1] = loops(itemOutline(one("markup", line, ppf), ppf)).flat().reduce(([a, c, d, e], [x, y]) => [Math.min(a, x), Math.min(c, y), Math.max(d, x), Math.max(e, y)], [1e9, 1e9, -1e9, -1e9]);
      expect((y1 - y0) * ppf).toBeCloseTo(10, 0);
    }
  });
  it("a rectangle or ellipse is traced just outside its own line", () => {
    const r = { id: "r", kind: "rect", cx: 0, cy: 0, w: 100, h: 60, weight: 2 };
    expect(box(itemOutline(one("markup", r), 1))).toEqual([-54, -34, 54, 34]);
    const e = area(loops(itemOutline(one("markup", { ...r, kind: "ellipse" }), 1))[0]);
    expect(e).toBeGreaterThan(Math.PI * 50 * 30); expect(e).toBeLessThan(110 * 70 * 0.85);
  });
  it("a measurement takes in its number; a count takes in every numbered dot", () => {
    const m = { id: "m", mode: "line", pts: [{ x: 0, y: 0 }, { x: 200, y: 0 }] };
    const tags = new Map([["m", { x: 100, y: 0, w: 60, h: 24 }]]);
    const l = loops(itemOutline(one("measure", m, 1, { tags }), 1));
    expect(l.length).toBe(1);
    expect(box(itemOutline(one("measure", m, 1, { tags }), 1)).slice(1)).toEqual([-15, 205, 15]);
    expect(loops(itemOutline(one("measure", { id: "m", mode: "count", pts: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 0, y: 90 }] }), 1)).length).toBe(3);
  });
  it("a callout takes in its arrow, bend and all", () => {
    const c = { id: "c", text: "Hi", box: { x: 0, y: 0 }, tip: { x: 300, y: 200 }, elbow: { x: 300, y: 0 } };
    const d = itemOutline(one("callout", c), 1);
    expect(loops(d).length).toBe(1);
    expect(box(d)[2]).toBeGreaterThanOrEqual(300); expect(box(d)[3]).toBeGreaterThanOrEqual(200);
    expect(box(itemOutline(one("callout", { ...c, noLeader: true }), 1))[3]).toBeLessThan(100);
  });
  it("a cloud's ring follows the very scallops the cloud draws", () => {
    for (const pts of [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }], [{ x: 0, y: 60 }, { x: 100, y: 60 }, { x: 100, y: 0 }, { x: 0, y: 0 }]]) {
      const ring = cloudScallopRing(pts, 10), ys = ring.map((p) => p.y), xs = ring.map((p) => p.x);
      expect(Math.min(...ys)).toBeCloseTo(-10, 0); expect(Math.max(...xs)).toBeCloseTo(110, 0);   // outward, whichever way it was drawn
      const ends = [...cloudScallopPath(pts, 10).matchAll(/A \S+ \S+ 0 0 \d (\S+) (\S+)/g)].length;
      expect(ring.length).toBe(ends * 8);
    }
  });
  it("a shape with nothing inside it is outline only; any fill or hatch, however faint, is not", () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }], dims = { cx: 0, cy: 0, w: 100, h: 60, pts };
    for (const kind of ["cloud", "polygon", "rect", "ellipse"]) {
      const h = (more) => one("markup", { id: "x", kind, ...dims, fill: "#2563eb", ...more }).hollow;
      expect([h({}), h({ fillOpacity: 0 }), h({ fillOpacity: 0, hatch: "none" }), h({ fillOpacity: 0, rot: 30 })], kind).toEqual([true, true, true, true]);
      expect([h({ fillOpacity: 0.05 }), h({ fillOpacity: 0, hatch: "diagonal" })], kind).toEqual([false, false]);
    }
    const ease = (more) => one("markup", { id: "e", kind: "easement", type: "utility", pts, ...more }).hollow;
    expect([ease({}), ease({ hatch: "none", fillOpacity: 0 })]).toEqual([false, true]);
    const m = (more) => one("measure", { id: "m", mode: "area", pts, ...more }).hollow;
    expect([m({}), m({ fillOpacity: 0 })]).toEqual([false, true]);
    expect([one("markup", line).hollow, one("callout", { id: "t", text: "Hi", box: { x: 0, y: 0 }, noLeader: true }).hollow]).toEqual([false, false]);
  });
  it("a locked thing is marked as staying put", () => {
    expect(one("markup", { ...line, locked: true }).held).toBe(true);
    expect(one("markup", line).held).toBe(false);
  });
});

describe("the count and the tint", () => {
  const plan = { els: [{ ...b, locked: true }, court, far], markups: [{ id: "l", locked: true, fill: "#fff" }], measures: [], callouts: [], parcels: [] };
  it("says how many, and how many of those are locked", () => {
    expect(selectionCountText([el("f"), el("b"), { kind: "markup", id: "l" }], plan)).toBe("3 selected · 2 locked");
    expect(selectionCountText([el("f"), el("f")], plan)).toBe("2 selected");
  });
  it("notices a colour change, and nothing else", () => {
    const refs = [el("f")], sig = (f) => paintSignature(refs, { ...plan, els: [f] });
    expect(sig({ ...far, cx: 900 })).toBe(sig(far));
    expect(sig({ ...far, fill: "#ff0000" })).not.toBe(sig(far));
  });
});

it("the highlight is chrome: never exported, never catches a press, and slides during a group drag", () => {
  const src = readFileSync(new URL("../src/workspaces/site-planner/components/SelectionHighlight.jsx", import.meta.url), "utf8");
  expect(src).toMatch(/<g data-export="skip" pointerEvents="none"/);
  expect(src).toMatch(/if \(!drag \|\| !held\.current\) held\.current = now;/);
});
