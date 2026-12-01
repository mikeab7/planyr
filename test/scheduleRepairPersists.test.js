/* Banner-every-load fix — the Schedule's load-time repairs (ancestor-predecessor strip, cascade drift)
 * must (1) be idempotent: running the repair on already-repaired tasks reports nothing, and (2) reach
 * storage: the load path saves when EITHER repair fired and keeps the raw diff baseline for the repaired
 * schedules (a reseed to the repaired doc made the save a no-op, so the banner returned on every open). */
import { describe, it, expect } from "vitest";
import { recascadeWithDrift } from "../src/shared/schedule/engine/cascade.js";
import { sequenceSource } from "./helpers/sequenceSource.js";

const mk = (id, over = {}) => ({ id, name: "T" + id, parentId: null, start: "2026-01-05", end: "2026-01-09", duration: 5, predecessors: [], ...over });

describe("schedule load repairs", () => {
  it("a repaired schedule reports nothing the second time", () => {
    const tasks = [
      mk(1, { start: "2026-01-05", end: "2026-02-27", duration: 40 }),
      mk(2, { parentId: 1, predecessors: [{ id: 1, type: "FS", lag: 0 }] }),   // names its own parent
      mk(3, { start: "2026-03-30", end: "2026-04-03" }),
      mk(4, { start: "2026-01-05", end: "2026-01-09", predecessors: [{ id: 3, type: "FS", lag: 0 }] }), // stale start
    ];
    const d1 = [], a1 = [];
    const once = recascadeWithDrift(tasks, "p", "P", d1, a1);
    expect(a1.length + d1.length).toBeGreaterThan(0);
    const d2 = [], a2 = [];
    recascadeWithDrift(once, "p", "P", d2, a2);
    expect(d2).toEqual([]);
    expect(a2).toEqual([]);
  });

  it("the load path saves for either repair and keeps the raw baseline for repaired schedules", () => {
    const src = sequenceSource();
    expect(src).toMatch(/repairedPids\.size\) attemptCloudSave\(d\)/);
    expect(src).toMatch(/reseedScheduleBaseline\(d, repairedPids\)/);
    expect(src).toMatch(/exceptPids\.has\(String\(s\.id\)\)/);
  });
});

import { stripCyclicPredecessors } from "../src/shared/schedule/engine/cascade.js";
describe("predecessor loops", () => {
  it("drops only the backward link of a two-row loop and the dates stop sliding", () => {
    const tasks = [
      mk(369, { start: "2026-08-24", end: "2026-09-02", duration: 8 }),
      mk(370, { start: "2027-06-24", end: "2027-06-28", duration: 3, predecessors: [{ id: 369, type: "FS", lag: 0 }, { id: 371, type: "FS", lag: 0 }] }),
      mk(371, { start: "2027-06-29", end: "2027-06-29", duration: 0, predecessors: [{ id: 370, type: "FS", lag: 0 }, { id: 369, type: "FS", lag: 0 }] }),
    ];
    const { tasks: fixed, removed } = stripCyclicPredecessors(tasks);
    expect(removed).toEqual([expect.objectContaining({ id: 370, droppedIds: [371] })]);
    expect(fixed[2].predecessors.map(p => p.id)).toEqual([370, 369]);
    const out = recascadeWithDrift(tasks, "p", "P", [], [], []);
    expect(out.find(t => t.id === 370).start < "2026-12-31").toBe(true);   // no longer pushed out to June 2027
    const c = []; recascadeWithDrift(out, "p", "P", [], [], c); expect(c).toEqual([]);
  });
});
