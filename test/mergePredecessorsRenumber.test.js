import { describe, it, expect } from "vitest";
import { mergeCloudDoc } from "../src/shared/schedule/engine/merge.js";

// Grand Port, 2026-12-01: a row insert renumbered every task, a stale tab's write was merged back in,
// and predecessor lists (positional ids) were merged element-by-id: [2] (renumbered) + [1] (stale) = [2, 1].
// The stale id 1 now named an unrelated row (a summary ending months later) and the cascade pushed
// the permitting chain into 2027. Predecessor lists are merged as one unit, in permanent-`_sid` terms.
const P = (id, lag = 0) => ({ id, lag, type: "FS" });
const mk = (id, sid, predecessors, extra = {}) => ({ id, _sid: sid, name: sid, start: "2026-01-01", predecessors, ...extra });
const base = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1)])];
const afterInsert = [mk(1, "X", []), mk(2, "A", []), mk(3, "B", []), mk(4, "C", [P(2)])];   // X inserted on top
const preds = (m, sid) => m.tasks.find(t => t._sid === sid).predecessors;
const idOf = (m, sid) => m.tasks.find(t => t._sid === sid).id;
const targetsOf = (m, sid) => preds(m, sid).map(p => m.tasks.find(t => t.id === p.id)._sid);

describe("mergeCloudDoc: predecessor lists across a renumber", () => {
  it("renumbered side + stale side with a different-shaped base: no stale duplicate", () => {
    const baseOld = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [{ id: 1 }])];
    const stale = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1)], { name: "C2" })];
    const m = mergeCloudDoc({ tasks: baseOld }, { tasks: afterInsert }, { tasks: stale });
    expect(targetsOf(m, "C")).toEqual(["A"]);
  });
  it("both sides touched the list: still one link, to the right task, in the merged numbering", () => {
    const stale = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1, 2)])];
    const m = mergeCloudDoc({ tasks: base }, { tasks: afterInsert }, { tasks: stale });
    expect(targetsOf(m, "C")).toEqual(["A"]);
    expect(preds(m, "C")).toHaveLength(1);
  });
  it("the stale side edits a lag only: the lag survives, pointing at the renumbered target", () => {
    const stale = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1, 5)])];
    const m = mergeCloudDoc({ tasks: base }, { tasks: afterInsert }, { tasks: stale });
    expect(targetsOf(m, "C")).toEqual(["A"]);
    expect(preds(m, "C")[0].lag).toBe(5);
  });
  it("reverse roles (stale tab is 'ours'): same answer", () => {
    const stale = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1)], { name: "C2" })];
    const m = mergeCloudDoc({ tasks: base }, { tasks: stale }, { tasks: afterInsert });
    expect(targetsOf(m, "C")).toEqual(["A"]);
  });
  it("a link added on one side and a deleted task on the other: no dangling id", () => {
    const ours = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1), P(2)])];
    const theirs = [mk(1, "A", []), mk(2, "C", [P(1)], { name: "C2" })];   // B deleted
    const m = mergeCloudDoc({ tasks: base }, { tasks: ours }, { tasks: theirs });
    for (const t of m.tasks) for (const p of t.predecessors) expect(m.tasks.some(x => x.id === p.id)).toBe(true);
  });
  it("unrelated edits and a plain add/remove of a predecessor still merge", () => {
    const ours = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1), P(2)])];
    const theirs = [mk(1, "A", []), mk(2, "B", []), mk(3, "C", [P(1)], { name: "C2" })];
    const m = mergeCloudDoc({ tasks: base }, { tasks: ours }, { tasks: theirs });
    expect(targetsOf(m, "C").sort()).toEqual(["A", "B"]);
    expect(m.tasks.find(t => t._sid === "C").name).toBe("C2");
    expect(idOf(m, "A")).toBe(1);
  });
});
