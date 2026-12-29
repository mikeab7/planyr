/* The shapes and points behind a selection (constraint #84). Drawn result: e2e/selection-highlight.spec.js. */
// source-scan: "never exported, never catches a press" are attributes on the drawn group; e2e covers the behaviour
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { siteShapes, siteOutline, outlineLoops, itemShapes, itemTint, selectionPoints, paintSignature, selectionCountText } from "../src/workspaces/site-planner/lib/selectionHighlight.js";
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
});

describe("lines, measurements, text, clouds", () => {
  const line = { id: "l", kind: "line", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, weight: 2 };
  const dots = (s, ppf = 1, within) => selectionPoints(s.lines, ppf, within);
  const near = (list, x, y, by = 0.01) => list.some((p) => Math.hypot(p.x - x, p.y - y) <= by);
  it("a line has its points on its own two ends and no tint, whatever its weight", () => {
    for (const weight of [1, 12, 40]) for (const ppf of [0.4, 1, 1.3]) {
      const s = one("markup", { ...line, weight }, ppf), d = dots(s, ppf);
      expect(itemTint(s, ppf)).toBe("");
      expect([near(d, 0, 0), near(d, 100, 0), d.every((p) => p.y === 0)]).toEqual([true, true, true]);
    }
  });
  it("a filled shape's tint reaches the outside of its line as drawn at that zoom, never further", () => {
    const r = { id: "r", kind: "rect", cx: 0, cy: 0, w: 100, h: 60, weight: 12, fill: "#c00", fillOpacity: 1 };
    for (const [ppf, drawn] of [[0.07, 2.4], [0.35, 12], [0.7, 24], [3.5, 42]]) {    // the drawn weight: strokeZoom(12, ppf / 0.35)
      const [x0, y0, x1, y1] = box(itemTint(one("markup", r, ppf), ppf)), g = drawn / 2 / ppf;
      for (const [got, want] of [[x0, -50 - g], [y0, -30 - g], [x1, 50 + g], [y1, 30 + g]]) expect(Math.abs(got - want)).toBeLessThan(1);
    }
  });
  it("a deed's boundary and an easement are closed shapes: points on every side, the closing one too", () => {
    const pts = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }];
    for (const o of [{ id: "t", kind: "encumbrance", pts, weight: 12, fillOpacity: 0, hatch: "none" }, { id: "e", kind: "easement", type: "utility", pts, fillOpacity: 0, hatch: "none" }]) {
      const s = one("markup", o), d = dots(s);
      expect(s.hollow).toBe(true); expect(itemTint(s, 1)).toBe("");
      expect(d.filter((p) => p.x === 0 && p.y > 0 && p.y < 400).length, `${o.kind}: the side back to the start`).toBeGreaterThan(0);
      expect(d.every((p) => [0, 400].includes(p.x) || [0, 400].includes(p.y))).toBe(true);
    }
  });
  it("a measurement tints its number and has points on its corners only; a count has four round each number", () => {
    const m = { id: "m", mode: "line", pts: [{ x: 0, y: 0 }, { x: 900, y: 0 }] }, tags = new Map([["m", { x: 450, y: 0, w: 60, h: 24 }]]);
    const s = one("measure", m, 1, { tags });
    expect(box(itemTint(s, 1))).toEqual([417, -15, 483, 15]);
    expect(dots(s)).toEqual([{ x: 0, y: 0 }, { x: 900, y: 0 }]);
    const c = one("measure", { id: "m", mode: "count", pts: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 0, y: 90 }] });
    expect([dots(c).length, loops(itemTint(c, 1)).length]).toEqual([12, 3]);
  });
  it("a text box is tinted, its arrow is not, and the arrow has a point at its head and its bend", () => {
    const c = { id: "c", text: "Hi", box: { x: 0, y: 0 }, tip: { x: 300, y: 200 }, elbow: { x: 300, y: 0 } }, s = one("callout", c), d = dots(s);
    expect(box(itemTint(s, 1))[2]).toBeLessThan(150);
    expect([near(d, 300, 200), near(d, 300, 0)]).toEqual([true, true]);
    expect(dots(one("callout", { ...c, noLeader: true })).every((p) => p.x < 150)).toBe(true);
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
    const r = { id: "r", kind: "rect", cx: 0, cy: 0, w: 100, h: 60, fill: "#c00", fillOpacity: 1 };
    expect([itemTint(one("markup", r), 1) !== "", itemTint(one("markup", { ...r, locked: true }), 1)]).toEqual([true, ""]);
  });
});

describe("where the points go", () => {
  const sq = (r) => [{ x: 0, y: 0 }, { x: r, y: 0 }, { x: r, y: r }, { x: 0, y: r }];
  const at = (pts, ppf, more = {}, within) => selectionPoints([{ pts, closed: true, ...more }], ppf, within);
  it("corners always, and more along a side as it gets longer on screen", () => {
    expect(at(sq(100), 1).length).toBe(4);
    expect(at(sq(200), 1).length).toBe(8);
    expect(at(sq(500), 1).length).toBe(4 + 4 * 3);
    expect(at(sq(500), 1, { ends: true }).length).toBe(4);
  });
  it("zooming in adds points and never moves one", () => {
    let last = at(sq(500), 0.2);
    for (const ppf of [0.4, 0.8, 1.6, 3.2]) {
      const now = at(sq(500), ppf);
      expect(now.length).toBeGreaterThanOrEqual(last.length);
      for (const p of last) expect(now.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01)).toBe(true);
      last = now;
    }
  });
  it("never crowds: tiny on screen is one point, and two points of a shape keep their distance", () => {
    expect(at(sq(100), 0.05).length).toBe(1);
    const saw = Array.from({ length: 200 }, (_, i) => ({ x: i * 5, y: i % 2 ? 5 : 0 })), d = selectionPoints([{ pts: saw, closed: false }], 1);
    for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) expect(Math.hypot(d[i].x - d[j].x, d[i].y - d[j].y)).toBeGreaterThanOrEqual(26);
    expect(d.some((p) => p.x === 0) && d.some((p) => p.x === 995)).toBe(true);
  });
  it("a curve is one side, evenly spaced; an oval has eight", () => {
    const bend = Array.from({ length: 41 }, (_, i) => ({ x: 400 * Math.sin((i / 40) * 1.5), y: 400 * (1 - Math.cos((i / 40) * 1.5)) }));
    expect(selectionPoints([{ pts: bend, closed: false }], 1).length).toBe(2 + 7);
    const oval = Array.from({ length: 48 }, (_, i) => ({ x: 100 * Math.cos((i / 24) * Math.PI), y: 60 * Math.sin((i / 24) * Math.PI) }));
    expect(at(oval, 1).length).toBe(8);
  });
  it("a deep zoom only makes the points near the view", () => {
    const within = { minX: -100, minY: -100, maxX: 300, maxY: 300 }, all = at(sq(5000), 5), some = at(sq(5000), 5, {}, within);
    expect(all.length).toBeGreaterThan(500);
    expect(some.length).toBeGreaterThan(5); expect(some.length).toBeLessThan(60);
  });
  it("reads a site outline back, holes and all, and shrugs off nothing", () => {
    const ring = outlineLoops(siteOutline([{ id: "a", rings: [sq(100)], holes: [sq(50).map((p) => ({ x: p.x + 25, y: p.y + 25 }))] }]));
    expect(ring.map((l) => l.pts.length)).toEqual([4, 4]);
    expect([outlineLoops(""), selectionPoints([], 1), selectionPoints([{ pts: [] }], 1)]).toEqual([[], [], []]);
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
