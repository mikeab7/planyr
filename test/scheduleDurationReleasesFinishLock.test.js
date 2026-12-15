import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as E from "./helpers/schedulerEngine.js";

// A typed duration on a finish-locked row releases the lock (Michael, 2026-12-15: shortening a pushed task
// did not pull its successors — a board meeting — back). Mirrors the relevant lines of updateTask.
const body = { id: "mb1", name: "Board", recurrence: [{ positions: [3], weekday: 2, months: "all", anchor: null }], agendaLead: { type: "offset", n: 10, unit: "business" }, blackoutDates: [], extraDates: [] };
const mk = o => ({ health: "gray", status: "", predecessors: [], durUnit: "d", parentId: null, ...o });
const FS = id => [{ id, type: "FS", lag: 0 }];
const edit = (tasks, id, patch) => E.recomputeSchedule(tasks.map(t => {
  if (t.id !== id) return t;
  const u = { ...t, ...patch };
  if (!("end" in patch) && !("pinnedEnd" in patch) && u.pinnedEnd && u.end) u.pinnedEnd = false;
  if (!(u.pinnedEnd && u.end)) { const r = E.resolveDuration(u.start, u.durValue, u.durUnit); u.end = r.end; u.duration = r.duration; }
  return u;
}), [body]);
const base = () => E.recomputeSchedule([
  mk({ id: 1, name: "Easement", start: "2026-12-16", durValue: 5, duration: 5, pinnedStart: true }),
  mk({ id: 2, name: "SPH", start: "2026-12-23", end: "2027-01-27", durValue: 23, duration: 23, predecessors: FS(1), pinnedEnd: true }),
  mk({ id: 3, name: "Board", durValue: 0, duration: 0, meetingBound: true, meetingBodyId: "mb1", predecessors: FS(2) }),
], [body]);
const at = (ts, id) => ts.find(t => t.id === id);

describe("typed duration on a finish-locked row", () => {
  it("shortening moves the finish, releases the lock, and pulls the board meeting back; growing pushes it out again", () => {
    let ts = base();
    expect(at(ts, 3).start).toBe("2027-02-16");
    ts = edit(ts, 2, { durValue: 5, duration: 5 });
    expect(at(ts, 2).pinnedEnd).toBe(false);
    expect(at(ts, 2).end < "2027-01-27").toBe(true);
    expect(at(ts, 3).start).toBe("2027-01-19");
    ts = edit(ts, 2, { durValue: 23, duration: 23 });
    expect(at(ts, 3).start).toBe("2027-02-16");
  });
  it("source guards: both edit paths release the lock", () => {
    for (const f of ["src/workspaces/scheduler/page/main.jsx", "src/workspaces/scheduler/page/suggestions/SuggestionsView.jsx"]) {
      expect(readFileSync(f, "utf8")).toMatch(/durEdited && !\('end' in (updates|patch)\) && !\('pinnedEnd' in (updates|patch)\) && u\.pinnedEnd && u\.end/);
    }
  });
});
