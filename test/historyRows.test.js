import { describe, it, expect } from "vitest";
import { scheduleIdOfKey, sortNewestFirst, mergePage, docForSnapshot, previewProjects } from "../src/workspaces/scheduler/lib/historyRows.js";

const r = (id, iso, key = "schedule:2") => ({ id, key, created_at: iso });

describe("historyRows — Version History lists every key, newest first", () => {
  it("reads the schedule id from a per-schedule key only", () => {
    expect(scheduleIdOfKey("schedule:195")).toBe("195");
    expect(scheduleIdOfKey("hs-v1")).toBeNull();
  });
  it("puts a new per-schedule save above 83-day-old whole-account rows", () => {
    const rows = [r(1, "2026-09-22T14:09:01Z", "hs-v1"), r(9, "2026-12-14T21:22:29Z"), r(5, "2026-12-14T14:42:13Z")];
    expect(sortNewestFirst(rows).map((x) => x.id)).toEqual([9, 5, 1]);
  });
  it("breaks identical timestamps by id and does not mutate the input", () => {
    const rows = [r(1, "2026-12-14T00:00:00Z"), r(2, "2026-12-14T00:00:00Z")];
    expect(sortNewestFirst(rows).map((x) => x.id)).toEqual([2, 1]);
    expect(rows[0].id).toBe(1);
  });
  it("paging appends older rows without duplicates, and a new save lands on top", () => {
    const p1 = [r(9, "2026-12-14T10:00:00Z"), r(8, "2026-12-14T09:00:00Z")];
    const p2 = [r(8, "2026-12-14T09:00:00Z"), r(7, "2026-12-13T09:00:00Z")];
    expect(mergePage(p1, p2).map((x) => x.id)).toEqual([9, 8, 7]);
    expect(mergePage([r(10, "2026-12-14T11:00:00Z"), ...p1], p2)[0].id).toBe(10);
  });
  it("restoring a per-schedule snapshot replaces only that schedule", () => {
    const cur = { settings: { a: 1 }, projects: { 2: { id: 2, name: "new" }, 3: { id: 3, name: "other" } } };
    const out = docForSnapshot(r(1, "x", "schedule:2"), { id: 2, name: "old" }, cur);
    expect(out.projects[2].name).toBe("old");
    expect(out.projects[3]).toBe(cur.projects[3]);
    expect(out.settings).toBe(cur.settings);
    expect(cur.projects[2].name).toBe("new");
  });
  it("a whole-account snapshot is applied as-is, and previews list the right projects", () => {
    const snap = { projects: { 1: { name: "A" } } };
    expect(docForSnapshot(r(1, "x", "hs-v1"), snap, {})).toBe(snap);
    expect(previewProjects(r(1, "x", "hs-v1"), snap)).toEqual([["1", { name: "A" }]]);
    expect(previewProjects(r(1, "x", "schedule:7"), { name: "S" })).toEqual([["7", { name: "S" }]]);
  });
});
