// What a box select / Ctrl+A picks, and what a group drag / arrow nudge moves (lib/planSelection.js).
import { describe, it, expect } from "vitest";
import { selectableRefs, movableSet, calloutBoxBounds, unionBox } from "../src/workspaces/site-planner/lib/planSelection.js";
import { resolveKeyEntry, keyScopeVerdict } from "../src/workspaces/site-planner/lib/keyContract.js";
import { SCOPE } from "../src/shared/keyboard/keyScope.js";

const plan = () => ({
  els: [
    { id: "b1", type: "building", cx: 0, cy: 0, w: 100, h: 100 },
    { id: "tc1", type: "paving", cx: 0, cy: 80, w: 100, h: 60, attachedTo: "b1" },
    { id: "b2", type: "building", cx: 500, cy: 0, w: 100, h: 100 },
    { id: "tc2", type: "paving", cx: 500, cy: 80, w: 100, h: 60, attachedTo: "b2" },
    { id: "pond", type: "pond", cx: 0, cy: 500, w: 50, h: 50 },
  ],
  markups: [{ id: "m1", kind: "line", a: { x: 0, y: 200 }, b: { x: 50, y: 200 } }, { id: "e1", kind: "easement", parcelId: "pOff", pts: [{ x: 0, y: 0 }, { x: 5, y: 5 }] }],
  measures: [{ mode: "line", pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, { id: "d1", pts: [{ x: 0, y: 300 }, { x: 50, y: 300 }] }],
  callouts: [{ id: "t1", noLeader: true, box: { x: 0, y: 400 } }, { id: "c1", box: { x: 900, y: 400 }, tip: { x: 800, y: 300 } }, { id: "bad", x: 1, y: 2 }],
  parcels: [{ id: "pOff", active: false, points: [] }, { id: "pOn", points: [] }],
});
const bboxOf = (o) => {
  const pts = o.pts || (o.a ? [o.a, o.b] : [{ x: o.cx - o.w / 2, y: o.cy - o.h / 2 }, { x: o.cx + o.w / 2, y: o.cy + o.h / 2 }]);
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
};
const calloutBox = (c) => calloutBoxBounds(c, { w: 60, h: 20 });
const ids = (refs) => refs.map((r) => `${r.kind}:${r.id}`).sort();
const opts = { bboxOf, calloutBox };

describe("selectableRefs", () => {
  it("Ctrl+A: every kind on the drawing, text boxes included; no attached pieces, parcels, undrawn easements or broken callouts", () => {
    expect(ids(selectableRefs(plan(), opts))).toEqual(["callout:c1", "callout:t1", "el:b1", "el:b2", "el:pond", "markup:m1", "measure:d1"]);
  });
  it("a box over everything catches exactly what Ctrl+A does", () => {
    const box = { x0: -5000, y0: -5000, x1: 5000, y1: 5000 };
    expect(ids(selectableRefs(plan(), { ...opts, box }))).toEqual(ids(selectableRefs(plan(), opts)));
  });
  it("a box touching only the edge of a text box picks it, one just clear of it does not", () => {
    expect(ids(selectableRefs(plan(), { ...opts, box: { x0: 28, y0: 395, x1: 40, y1: 405 } }))).toEqual(["callout:t1"]);
    expect(selectableRefs(plan(), { ...opts, box: { x0: 31, y0: 395, x1: 40, y1: 405 } })).toEqual([]);
  });
  it("anything hidden in the View menu is never picked", () => {
    const h = (k) => ids(selectableRefs(plan(), { ...opts, hidden: { [k]: true } })).join();
    expect(h("callouts")).not.toMatch(/callout/);
    expect(h("markups")).not.toMatch(/markup/);
    expect(h("measures")).not.toMatch(/measure/);
    expect(h("el:building")).not.toMatch(/el:b/);
  });
  it("an empty plan picks nothing", () => { expect(selectableRefs({}, opts)).toEqual([]); });
});

describe("text box bounds", () => {
  it("follow the box's turn, and are null for a callout that has no box", () => {
    const b = calloutBoxBounds({ box: { x: 10, y: 10 }, rot: 90 }, { w: 60, h: 20 });
    expect(b.x1 - b.x0).toBeCloseTo(20); expect(b.y1 - b.y0).toBeCloseTo(60);
    expect(calloutBoxBounds({ x: 1 }, { w: 1, h: 1 })).toBeNull();
    expect(unionBox(null, b)).toBe(b);
    expect(unionBox({ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: -1, y0: 2, x1: 0, y1: 3 })).toEqual({ x0: -1, y0: 0, x1: 1, y1: 3 });
  });
});

describe("movableSet", () => {
  const all = (p) => selectableRefs(p, opts);
  const lock = (p, field, id) => { p[field] = p[field].map((x) => (x.id === id ? { ...x, locked: true } : x)); return p; };
  it("nothing locked: everything moves, each building with its court", () => {
    const p = plan(), go = movableSet(all(p), p);
    expect([...go.els].sort()).toEqual(["b1", "b2", "pond", "tc1", "tc2"]);
    expect([[...go.markups], [...go.measures], [...go.callouts].sort()]).toEqual([["m1"], ["d1"], ["c1", "t1"]]);
    expect([go.count, go.locked]).toEqual([7, 0]);
  });
  it("a locked building stays put with everything bonded to it; its neighbours still move", () => {
    const p = lock(plan(), "els", "b2"), go = movableSet(all(p), p);
    expect([...go.els].sort()).toEqual(["b1", "pond", "tc1"]);
    expect([go.count, go.locked]).toEqual([6, 1]);
  });
  it.each([["markups", "m1"], ["measures", "d1"], ["callouts", "t1"], ["els", "pond"]])("a locked item in %s stays put", (field, id) => {
    const p = lock(plan(), field, id), go = movableSet(all(p), p);
    expect(go[field].has(id)).toBe(false);
    expect([go.count, go.locked]).toEqual([6, 1]);
  });
  it("a locked court travels with its unlocked building, but holds when it is the thing picked", () => {
    const p = lock(plan(), "els", "tc1");
    expect(movableSet([{ kind: "el", id: "b1" }], p).els.has("tc1")).toBe(true);
    expect(movableSet([{ kind: "el", id: "tc1" }], p)).toMatchObject({ count: 0, locked: 1 });
  });
  it("a court picked on a locked building does not drag the building", () => {
    const p = lock(plan(), "els", "b1");
    expect(movableSet([{ kind: "el", id: "tc1" }], p)).toMatchObject({ count: 0, locked: 1 });
  });
  it("parcels obey their lock too, and a reference to something gone is ignored", () => {
    const p = lock(plan(), "parcels", "pOff");
    const go = movableSet([{ kind: "parcel", id: "pOff" }, { kind: "parcel", id: "pOn" }, { kind: "el", id: "gone" }, { kind: "callout", id: "gone" }], p);
    expect([[...go.parcels], go.count, go.locked]).toEqual([["pOn"], 1, 1]);
  });
});

describe("Ctrl+A scope", () => {
  const entry = resolveKeyEntry({ key: "a", ctrlKey: true });
  it("is a declared shortcut", () => { expect(entry?.id).toBe("select-all"); });
  it("belongs to the text while a text field has focus, and to the plan otherwise", () => {
    expect(keyScopeVerdict({ entry, scope: SCOPE.FIELD }).allow).toBe(false);
    for (const scope of [SCOPE.CANVAS, SCOPE.CHROME, SCOPE.PICKER, SCOPE.SLIDER]) expect(keyScopeVerdict({ entry, scope }).allow, scope).toBe(true);
  });
});
