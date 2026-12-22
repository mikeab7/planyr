// Streets that HOLD their curves while editing (owner pick "A · Stops at the limit", 2026-12-21,
// Goose Creek boulevard). lib/roadCurveHold.js + the street classes in lib/roadClasses.js.
import { describe, it, expect } from "vitest";
import {
  curveRuleOf, holdCurveVtx, curveShortfalls, curveConflicts,
  fenceRoadVertex, fenceDraftPoint, removeHoldsCurves,
} from "../src/workspaces/site-planner/lib/roadCurveHold.js";
import { ROAD_CLASS_SEEDS, roadClassOf, roadClassesOf } from "../src/workspaces/site-planner/lib/roadClasses.js";
import { roadCornerRadii } from "../src/workspaces/site-planner/lib/roadGeometry.js";

const RULE = { minRadius: 800, reverseTangent: 100 };
const deg = (d) => (d * Math.PI) / 180;
// A road from the origin heading +x, turning `d` degrees at (L, 0), running another L.
const bend = (d, L = 1000) => [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L + L * Math.cos(deg(d)), y: L * Math.sin(deg(d)) }];
const arcVtx = (n, r = 25) => Array.from({ length: n }, (_, i) => (i === 0 || i === n - 1 ? {} : { treatment: "arc", radius: r }));

describe("street classes", () => {
  it("local / collector / arterial hold their curves with Baytown 109-76(c) radii and a 100 ft S-bend straight", () => {
    const by = Object.fromEntries(ROAD_CLASS_SEEDS.map((c) => [c.key, c]));
    expect(curveRuleOf(by.street_local)).toEqual({ minRadius: 300, reverseTangent: 100 });
    expect(curveRuleOf(by.street_collector)).toEqual({ minRadius: 800, reverseTangent: 100 });
    expect(curveRuleOf(by.street_arterial)).toEqual({ minRadius: 2000, reverseTangent: 100 });
  });
  it("parking aisles, truck drives, fire lanes, public and custom stay free", () => {
    for (const k of ["aisle", "truck", "fire", "public", "custom"]) expect(curveRuleOf(roadClassOf({}, k)), k).toBeNull();
  });
  it("a plan that customised its classes before the street classes existed still offers them, its own values kept", () => {
    const list = roadClassesOf({ roadClasses: [{ key: "aisle", label: "Aisle", defaultRadius: 30, minRadius: 20 }] });
    expect(list[0].defaultRadius).toBe(30);
    expect(list.map((c) => c.key)).toContain("street_collector");
    expect(roadClassesOf({ roadClasses: [{ key: "street_collector", label: "Blvd", minRadius: 1039, holdCurves: true }] }).filter((c) => c.key === "street_collector")).toHaveLength(1);
  });
});

describe("holdCurveVtx", () => {
  it("raises every bend to the minimum, keeps a larger one and leaves the ends alone", () => {
    const v = holdCurveVtx([{}, {}, {}, {}].map((_, i) => ({ x: i * 100, y: 0 })), [{}, { treatment: "arc", radius: 25 }, { treatment: "arc", radius: 1200 }, {}], 800);
    expect(v[0]).toEqual({});
    expect(v[1].radius).toBe(800);
    expect(v[2].radius).toBe(1200);
    expect(v[3]).toEqual({});
  });
});

describe("curveShortfalls", () => {
  it("reads the renderer's own radius: a 20° bend with 1000 ft legs holds 800 ft", () => {
    const P = bend(20);
    const rows = roadCornerRadii(P, holdCurveVtx(P, arcVtx(3), 800), { defaultRadius: 800 });
    expect(rows[0].rendered).toBeCloseTo(800, 3);
    expect(curveConflicts(P, arcVtx(3), RULE)).toEqual([]);
  });
  it("a 90° corner with 300 ft legs cannot hold 800 ft and is reported short", () => {
    const P = bend(90, 300);
    const c = curveConflicts(P, arcVtx(3), RULE);
    expect(c).toHaveLength(1);
    expect(c[0].rShort).toBeGreaterThan(400);
  });
  it("an S-bend needs 100 ft of straight between its two curves", () => {
    // right then left, 10° each, legs of 200 ft: each curve's tangent ≈ 70 ft, straight ≈ 60 ft.
    const P = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 600, y: 200 * Math.tan(deg(10)) }, { x: 1000, y: 200 * Math.tan(deg(10)) }];
    const rows = curveShortfalls(P, arcVtx(4), RULE);
    expect(rows[0].sign).not.toBe(rows[1].sign);
    expect(rows[0].tShort).toBeGreaterThan(0);
    // the same two bends turning the SAME way need no straight
    const Q = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 600, y: 35 }, { x: 900, y: 140 }];
    const r2 = curveShortfalls(Q, arcVtx(4), RULE);
    expect(r2[0].sign).toBe(r2[1].sign);
    expect(r2[0].tShort).toBe(0);
  });
  it("a junction vertex (another road tees in) is not a bend", () => {
    const P = bend(90, 300);
    expect(curveConflicts(P, arcVtx(3), RULE, { sharpAt: new Set([1]) })).toEqual([]);
  });
});

describe("fenceRoadVertex — stops at the limit", () => {
  const P = bend(10);
  it("goes where the pointer goes while every bend holds", () => {
    const f = fenceRoadVertex(P, arcVtx(3), 2, { x: 1950, y: 300 }, RULE);
    expect(f.stopped).toBe(false);
    expect(f.pt).toEqual({ x: 1950, y: 300 });
  });
  it("stops at the furthest point that still holds, and that point holds", () => {
    const target = { x: 1000, y: 200 }; // a sharp hairpin with a short leg
    const f = fenceRoadVertex(P, arcVtx(3), 2, target, RULE);
    expect(f.stopped).toBe(true);
    const Q = P.map((p, i) => (i === 2 ? f.pt : p));
    expect(curveConflicts(Q, arcVtx(3), RULE)).toEqual([]);
    // …and it is on the straight line from the start toward the target
    const t = (f.pt.x - P[2].x) / (target.x - P[2].x);
    expect(f.pt.y).toBeCloseTo(P[2].y + (target.y - P[2].y) * t, 6);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
  });
  it("dragging the MIDDLE point sideways is fenced too", () => {
    const f = fenceRoadVertex(bend(0, 300), arcVtx(3), 1, { x: 300, y: 400 }, RULE);
    expect(f.stopped).toBe(true);
    const Q = bend(0, 300).map((p, i) => (i === 1 ? f.pt : p));
    expect(curveConflicts(Q, arcVtx(3), RULE)).toEqual([]);
  });
  it("a road that already falls short may get better, never worse, and is never moved on its own", () => {
    const bad = bend(90, 300); // short already
    const before = curveShortfalls(bad, arcVtx(3), RULE)[0].rShort;
    // moving the end further out lengthens the leg → better → allowed in full
    const out = fenceRoadVertex(bad, arcVtx(3), 2, { x: 300, y: 900 }, RULE);
    expect(out.stopped).toBe(false);
    // pulling it closer (worse) stops at once
    const inn = fenceRoadVertex(bad, arcVtx(3), 2, { x: 300, y: 100 }, RULE);
    expect(inn.stopped).toBe(true);
    const Q = bad.map((p, i) => (i === 2 ? inn.pt : p));
    expect(curveShortfalls(Q, arcVtx(3), RULE)[0].rShort).toBeLessThanOrEqual(before + 0.5);
  });
  it("no rule → nothing is fenced", () => {
    expect(fenceRoadVertex(P, arcVtx(3), 2, { x: 1000, y: 200 }, null)).toEqual({ pt: { x: 1000, y: 200 }, stopped: false });
  });
});

describe("fenceDraftPoint — drawing a street", () => {
  it("swings a too-sharp next point back toward straight-ahead, keeping its distance, and the bend then holds", () => {
    const placed = [{ x: 0, y: 0 }, { x: 1000, y: 0 }];
    const f = fenceDraftPoint(placed, { x: 1000, y: 300 }, RULE);
    expect(f.stopped).toBe(true);
    expect(Math.hypot(f.pt.x - 1000, f.pt.y)).toBeCloseTo(300, 6);
    expect(f.pt.y).toBeGreaterThan(0); // still turns the way the person aimed
    const Q = [...placed, f.pt];
    expect(curveConflicts(Q, arcVtx(3), RULE)).toEqual([]);
  });
  it("a gentle next point is left alone", () => {
    expect(fenceDraftPoint([{ x: 0, y: 0 }, { x: 1000, y: 0 }], { x: 2000, y: 50 }, RULE).stopped).toBe(false);
  });
});

describe("removeHoldsCurves — delete", () => {
  it("refuses a delete that would leave a bend short", () => {
    // a curve built of 10° bends 150 ft apart: each holds 800 ft exactly as drawn, but dropping any one
    // leaves a 15°+ bend sharing a 150 ft leg with its neighbour, which cannot hold 800 ft
    const P = [{ x: 0, y: 0 }, { x: 500, y: 0 }];
    let a = 0;
    for (const L of [150, 150, 150, 150, 500]) { a += deg(10); const q = P[P.length - 1]; P.push({ x: q.x + L * Math.cos(a), y: q.y + L * Math.sin(a) }); }
    const rule = { minRadius: 800, reverseTangent: 0 };
    expect(curveConflicts(P, arcVtx(P.length), rule)).toEqual([]);
    for (let i = 1; i < P.length - 1; i++) expect(removeHoldsCurves(P, arcVtx(P.length), i, rule).ok, `point ${i}`).toBe(false);
  });
  it("allows a delete that keeps every bend", () => {
    const P = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 2000, y: 0 }, { x: 3000, y: 100 }];
    expect(removeHoldsCurves(P, arcVtx(4), 1, RULE).ok).toBe(true);
  });
  it("no rule → always allowed", () => {
    expect(removeHoldsCurves(bend(90, 100), arcVtx(3), 1, null).ok).toBe(true);
  });
});
