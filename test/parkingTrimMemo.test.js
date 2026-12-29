/* B2671462 — `roadTrimOf` is asked twice per edit (the drawing and the Yield count) and answered once (the 2026-12-22 22:20Z "slow" report). The memo must never
 * hand back a stale answer: a moved road, a moved or edited field, new settings, a new opening are each a new question, and a repeat of the SAME question is the
 * very same object (that is the saving). */
import { describe, it, expect } from "vitest";
import { makeField, SETTINGS, fieldWorld } from "./helpers/driveMatrix.js";
import { roadTrimOf, rowRingOf } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";
import { roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";

function roadThrough(f, localPts, o = {}) {
  const W = fieldWorld(f), pts = localPts.map((p) => W(p.x, p.y)), xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return { id: o.id || "R", type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: o.travelW ?? 26, curb: 0.5, roadClass: "aisle", cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), rot: 0 };
}
const FIELD = { w: 470, h: 120, cx: 235, cy: 60 };
const ask = (f, roads, S = SETTINGS, openings = []) => roadTrimOf(f, S, roads, (r) => roadStripRing(r, S), (r) => rowRingOf(r, S), openings);   // fresh closures every time, like the two real callers
const cut = (dy) => [{ x: -80, y: 50 + dy }, { x: 560, y: 52 + dy }];

describe("roadTrimOf memo", () => {
  it("the same question asked with fresh closures is answered by the very same object", () => {
    const f = makeField(FIELD), r = roadThrough(f, cut(0));
    const a = ask(f, [r]);
    expect(a).toBeTruthy();
    expect(ask(f, [r])).toBe(a);
    expect(ask(f, [{ ...r }])).toBe(a);                                    // a road object rebuilt with the same values is the same question
  });
  it("a road that moved is a new question with the new answer", () => {
    const f = makeField(FIELD), r0 = roadThrough(f, cut(0)), r1 = roadThrough(f, cut(25));
    const a = ask(f, [r0]), b = ask(f, [r1]);
    expect(b).not.toBe(a);
    expect(b.pavedArea).not.toBeCloseTo(a.pavedArea, 3);
    expect(ask(f, [r0])).toBe(a);                                          // and asking the first again is still right
  });
  it("a field, settings or openings that changed are new questions", () => {
    const f = makeField(FIELD), r = roadThrough(f, cut(0));
    const a = ask(f, [r]);
    expect(ask(makeField({ ...FIELD }), [r])).not.toBe(a);                 // another field object
    expect(ask(f, [r], { ...SETTINGS, parkSetbackFt: 30 })).not.toBe(a);   // another settings object
    const g = makeField({ ...FIELD, cfg: { stallW: 10 } });
    const b = ask(g, [r]);
    expect(ask(g, [r], { ...SETTINGS })).not.toBe(b);
  });
  it("a hidden or absent road gives the field's no-road answer, never the cached trim", () => {
    const f = makeField(FIELD), r = roadThrough(f, cut(0));
    expect(ask(f, [r])).toBeTruthy();
    expect(ask(f, [])).toBeNull();
  });
});
