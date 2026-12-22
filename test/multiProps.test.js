import { describe, it, expect } from "vitest";
import { selectionKinds, readShared, fieldsFor, applyBulk, stallTotals } from "../src/workspaces/site-planner/lib/multiProps.js";

const bldg = (id, over = {}) => ({ id, type: "building", cx: 0, cy: 0, w: 200, h: 100, rot: 0, ...over });
const park = (id, over = {}) => ({ id, type: "parking", cx: 0, cy: 0, w: 100, h: 60, rot: 0, ...over });
const ctx = { cfgOf: (el) => ({ stallDepth: 18, aisle: 24, trailerL: 55, trailerW: 10, trailerAisle: 60, ...(el.cfg || {}) }), roadTravel: (el) => el.travelW || 0 };
const field = (type, id) => fieldsFor(type).find((f) => f.id === id);
const refs = (...ids) => ids.map((id) => ({ kind: "el", id }));

describe("selectionKinds", () => {
  it("one type → type + members; bump-outs are not members; several types → type null", () => {
    const els = [bldg("a"), bldg("b"), bldg("bump", { dogEar: true }), park("p")];
    expect(selectionKinds(refs("a", "b", "bump"), els).type).toBe("building");
    expect(selectionKinds(refs("a", "b", "bump"), els).members.map((m) => m.id)).toEqual(["a", "b"]);
    const mixed = selectionKinds(refs("a", "p"), els);
    expect(mixed.type).toBeNull();
    expect(mixed.mixedTypes).toBe(true);
  });
  it("markups in the set are noted but not counted as element members", () => {
    const k = selectionKinds([...refs("a"), { kind: "markup", id: "m" }], [bldg("a")]);
    expect(k.onlyEls).toBe(false);
    expect(k.members).toHaveLength(1);
  });
});

describe("readShared — value vs Mixed", () => {
  it("agreeing members show the value, disagreeing ones are mixed", () => {
    const f = field("building", "length");
    expect(readShared([bldg("a"), bldg("b")], f, ctx)).toMatchObject({ mixed: false, value: 200, n: 2 });
    expect(readShared([bldg("a"), bldg("b", { w: 300 })], f, ctx).mixed).toBe(true);
  });
  it("an unset override (auto) on every member is uniform-and-empty, one set among unset is mixed", () => {
    const f = field("building", "clearHeight");
    expect(readShared([bldg("a"), bldg("b")], f, ctx)).toMatchObject({ mixed: false, value: undefined });
    expect(readShared([bldg("a"), bldg("b", { clearHeightOverride: 36 })], f, ctx).mixed).toBe(true);
  });
  it("irregular (points) footprints are skipped for size fields; none applicable → n 0", () => {
    const f = field("building", "length");
    expect(readShared([bldg("a", { points: [] })], f, ctx).n).toBe(0);
  });
  it("stall spec reads through cfgOf (own cfg overrides the plan value)", () => {
    const f = field("parking", "stallDepth");
    expect(readShared([park("a"), park("b", { cfg: { stallDepth: 20 } })], f, ctx).mixed).toBe(true);
    expect(readShared([park("a"), park("b")], f, ctx).value).toBe(18);
  });
});

describe("applyBulk — every unlocked member, same writers as the single panel", () => {
  const log = () => { const calls = []; return { calls, ops: {
    resizeTo: (el, ax, v) => calls.push(["resize", el.id, ax, v]), rotateTo: (el, v) => calls.push(["rot", el.id, v]),
    patch: (el, p) => calls.push(["patch", el.id, p]), setRoadTravel: (el, v) => calls.push(["road", el.id, v]),
    setParkCfg: (el, p) => calls.push(["park", el.id, p]), setTrailerSpec: (id, k, v) => calls.push(["trailer", id, k, v]),
    toggleLabel: (id) => calls.push(["label", id]) } }; };
  it("a typed building length goes through resize on the length axis of EACH building", () => {
    const { calls, ops } = log();
    const r = applyBulk([bldg("a"), bldg("b", { rot: 90 })], field("building", "length"), 400, ops);
    expect(r.done).toBe(2);
    expect(calls.map((c) => c[0])).toEqual(["resize", "resize"]);
    expect(calls.every((c) => c[3] === 400)).toBe(true);
  });
  it("locked members are left alone and counted", () => {
    const { calls, ops } = log();
    const r = applyBulk([bldg("a"), bldg("b", { locked: true })], field("building", "rotation"), 45, ops);
    expect(r).toEqual({ done: 1, skippedLocked: 1 });
    expect(calls).toEqual([["rot", "a", 45]]);
  });
  it("parking stall depth and trailer spec route to their own writers; label toggle only flips members that differ", () => {
    const { calls, ops } = log();
    applyBulk([park("p")], field("parking", "stallDepth"), 19, ops);
    applyBulk([{ id: "t", type: "trailer" }], field("trailer", "trailerW"), 12, ops);
    expect(calls).toEqual([["park", "p", { stallDepth: 19 }], ["trailer", "t", "trailerW", 12]]);
    const l = log();
    applyBulk([{ id: "t1", type: "trailer" }, { id: "t2", type: "trailer", labelHidden: true }], field("trailer", "labelShown"), false, l.ops);
    expect(l.calls).toEqual([["label", "t1"]]);
  });
  it("trailer Rows / Stall depth / Drive lane go through setTrailerShape on EVERY selected row (owner 2026-12-16: edit all their rows at once)", () => {
    const calls = [];
    const ops = { setTrailerShape: (el, ch) => calls.push(["shape", el.id, ch]), setTrailerSpec: (id, k, v) => calls.push(["trailer", id, k, v]) };
    const rows = [{ id: "t1", type: "trailer", w: 600, h: 50 }, { id: "t2", type: "trailer", w: 900, h: 166 }];
    applyBulk(rows, field("trailer", "trailerRows"), 2, ops);
    applyBulk(rows, field("trailer", "trailerL"), 50, ops);
    applyBulk(rows, field("trailer", "trailerAisle"), 70, ops);
    expect(calls).toEqual([
      ["shape", "t1", { rows: 2 }], ["shape", "t2", { rows: 2 }],
      ["shape", "t1", { stallDepth: 50 }], ["shape", "t2", { stallDepth: 50 }],
      ["shape", "t1", { lane: 70 }], ["shape", "t2", { lane: 70 }],
    ]);
    // a drawn-outline row has no rows: its stall depth still goes to the spec writer, and Rows does not apply to it
    const poly = { id: "tp", type: "trailer", points: [[0, 0], [1, 0], [1, 1]] };
    calls.length = 0;
    applyBulk([poly], field("trailer", "trailerL"), 50, ops);
    expect(calls).toEqual([["trailer", "tp", "trailerL", 50]]);
    expect(field("trailer", "trailerRows").applies(poly)).toBe(false);
  });
  it("trailer Rows reads Mixed when the selected rows differ", () => {
    const c2 = { ...ctx, trailerShape: (el) => ({ rows: el.h > 100 ? 2 : 1, stallDepth: 50, lane: 60 }) };
    const rs = readShared([{ id: "a", type: "trailer", w: 1, h: 50 }, { id: "b", type: "trailer", w: 1, h: 166 }], field("trailer", "trailerRows"), c2);
    expect(rs.mixed).toBe(true);
  });
  it("rotation turns each bonded assembly ONCE (two fields on one building, or a building + its own field)", () => {
    const { calls, ops } = log();
    const r = applyBulk([park("p1", { attachedTo: "B" }), park("p2", { attachedTo: "B" }), park("p3")], field("parking", "rotation"), 90, ops);
    expect(calls).toEqual([["rot", "p1", 90], ["rot", "p3", 90]]);
    expect(r.done).toBe(2);
    const m = log();
    applyBulk([bldg("B"), park("p1", { attachedTo: "B" })], fieldsFor(null)[0], 45, m.ops);
    expect(m.calls).toEqual([["rot", "B", 45]]);
  });
  it("a non-rotation field still writes every member of a shared assembly", () => {
    const { calls, ops } = log();
    applyBulk([park("p1", { attachedTo: "B" }), park("p2", { attachedTo: "B" })], field("parking", "stallDepth"), 19, ops);
    expect(calls.length).toBe(2);
  });
  it("mixed-type selection offers only Rotation", () => {
    expect(fieldsFor(null).map((f) => f.id)).toEqual(["rotation"]);
    expect(fieldsFor("pond")).toEqual([]);
  });
});

describe("stallTotals — total stalls across a multi-selection", () => {
  const tr = (id, over = {}) => ({ id, type: "trailer", cx: 0, cy: 0, w: 100, h: 60, rot: 0, ...over });
  const c = { carCount: (el) => ({ count: el.n || 0, est: !!el.points }), trailerCount: (el) => ({ count: el.t || 0 }) };
  it("sums car fields and trailer rows separately; mixed with a building shows both, building ignored", () => {
    const els = [park("a", { n: 40 }), park("b", { n: 25 }), tr("t1", { t: 10 }), tr("t2", { t: 6 }), bldg("x")];
    expect(stallTotals(els, c)).toEqual({ car: { count: 65, n: 2, est: false }, trailer: { count: 16, n: 2, est: false } });
  });
  it("null for a kind that is not selected; est flag when any member is an estimate; bump-outs skipped; add/remove changes the sum", () => {
    expect(stallTotals([park("a", { n: 5 })], c)).toEqual({ car: { count: 5, n: 1, est: false }, trailer: null });
    expect(stallTotals([park("a", { n: 5 }), park("b", { n: 7, points: [] })], c).car).toEqual({ count: 12, n: 2, est: true });
    expect(stallTotals([bldg("x"), park("a", { n: 3, dogEar: true })], c)).toEqual({ car: null, trailer: null });
    const three = [park("a", { n: 5 }), park("b", { n: 7 }), park("c", { n: 9 })];
    expect(stallTotals(three, c).car.count).toBe(21);
    expect(stallTotals(three.slice(1), c).car.count).toBe(16);
    expect(stallTotals([], c)).toEqual({ car: null, trailer: null });
  });
  it("sums area and rows when the counter gives them; one polygon makes rows unknown (null), never a short sum", () => {
    const ca = { carCount: (el) => (el.points ? { count: 4, est: true, area: 1000, rows: null } : { count: el.n, area: el.w * el.h, rows: el.r }), trailerCount: () => ({ count: 0 }) };
    const a = park("a", { n: 10, w: 100, h: 60, r: 2 }), b = park("b", { n: 20, w: 200, h: 60, r: 2 });
    expect(stallTotals([a, b], ca).car).toEqual({ count: 30, n: 2, est: false, areaSf: 18000, rows: 4 });
    expect(stallTotals([a, b, park("p", { points: [] })], ca).car).toEqual({ count: 34, n: 3, est: true, areaSf: 19000, rows: null });
    expect(stallTotals([park("p", { points: [] }), a], ca).car.rows).toBe(null);
  });
});
