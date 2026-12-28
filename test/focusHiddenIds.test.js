import { describe, it, expect, beforeAll } from "vitest";
import { focusHiddenIds, focusHideStatus } from "../src/shared/schedule/engine/health.js";
import { setNOW } from "./helpers/schedulerEngine.js";

/* What Focus hides is ONE rule, read by the grid (flatTasks) and by the print screen. The live half is
 * ui-audit/verify-schedule-print-open-state.mjs. */
beforeAll(() => setNOW("2026-12-28"));

const t = (id, parentId, health, more = {}) => ({ id, _sid: "s" + id, parentId, health, start: "2031-01-06", end: "2031-01-10", percentComplete: 0, predecessors: [], ...more });
const tasks = on => [
  t(1, null, "gray", { focused: on }), t(2, 1, "green"), t(3, 1, "yellow"), t(4, 1, "gray"), t(5, 1, "paused"),
  t(6, 1, "gray"), t(7, 6, "green"), t(8, 6, "green"),      // a finished sub-group
  t(9, 1, "gray"), t(10, 9, "green"), t(11, 9, "gray"),     // a mixed sub-group stays
];

describe("focusHiddenIds", () => {
  it("hides finished, not-started and paused children, and whole sub-groups that are all one of those", () => {
    expect(focusHiddenIds(tasks(true), {})).toEqual([2, 4, 5, 6]);
  });
  it("hides nothing when Focus is off", () => {
    expect(focusHiddenIds(tasks(false), {})).toEqual([]);
    expect(focusHiddenIds(undefined, {})).toEqual([]);
  });
  it("keeps a row the grid pinned visible after an insert", () => {
    expect(focusHiddenIds(tasks(true), {}, new Set(["s4"]))).toEqual([2, 5, 6]);
  });
  it("says why each is hideable", () => {
    const why = focusHideStatus(tasks(true), {});
    expect([2, 3, 4, 5, 6, 9].map(why)).toEqual(["done", null, "upcoming", "paused", "done", null]);
  });
});
