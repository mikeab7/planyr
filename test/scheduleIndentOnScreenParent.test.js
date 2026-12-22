import { describe, it, expect } from "vitest";
import { indentSelection, outdentSelection, sortByVisualOrder, renumberTasks } from "../src/shared/schedule/engine/tasks.js";

// Live, real-mouse counterpart: ui-audit/verify-schedule-indent-hidden-rows.mjs (Grid + Split, drag, cut/paste, Move to, undo/redo).
// Owner report (Grand Port, 2026-12-22): a row "just below Concrete" was indented and became a subtask of
// CMT, a row he could not see (Focus hides finished children). Rule: indenting makes the row a child of the
// nearest row above ON SCREEN at the same level, and no other row moves.
const T = (id, name, parentId = null, over = {}) => ({ id, name, parentId, isExpanded: true, predecessors: [], ...over });
// Testing Consultants > Concrete, CMT (hidden by Focus, has kids), Request, Roofing
const base = () => [
  T(1, "Testing"), T(2, "Concrete", 1), T(3, "CMT", 1), T(4, "Requested", 3), T(5, "Request proposal", 1), T(6, "Roofing", 1),
];
const shown = ids => ids; // ids visible on screen, in order
const parentOf = (ts, name) => { const t = ts.find(x => x.name === name); return ts.find(x => x.id === t.parentId)?.name ?? null; };
const order = ts => sortByVisualOrder(ts).map(t => t.name).join(",");

describe("indentSelection — parent is the nearest row above ON SCREEN", () => {
  it("skips a Focus-hidden sibling: indents under Concrete, not under hidden CMT", () => {
    const out = indentSelection(base(), [5], shown([1, 2, 5, 6]));
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(order(out)).toBe("Testing,Concrete,Request proposal,CMT,Requested,Roofing"); // hidden CMT keeps its place relative to the others
    expect(parentOf(out, "CMT")).toBe("Testing");
    expect(parentOf(out, "Roofing")).toBe("Testing");
  });
  it("the old behaviour (no visible list) is unchanged", () => {
    const out = indentSelection(base(), [5]);
    expect(parentOf(out, "Request proposal")).toBe("CMT");
  });
  it("an empty visible list falls back to the tree order, never to a no-op", () => {
    expect(indentSelection(base(), [5], [])).not.toBeNull();
  });
  it("first visible sibling cannot indent (hidden row above is not a parent)", () => {
    const ts = base();
    expect(indentSelection(ts, [2], [1, 2, 5, 6])).toBeNull();
  });
  it("several rows at once go under the same visible parent; hidden rows stay put", () => {
    const out = indentSelection(base(), [5, 6], [1, 2, 5, 6]);
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(parentOf(out, "Roofing")).toBe("Concrete");
    expect(parentOf(out, "CMT")).toBe("Testing");
  });
  it("under a collapsed visible parent still picks that parent", () => {
    const ts = base().map(t => t.id === 2 ? { ...t, isExpanded: false } : t);
    const out = indentSelection(ts, [5], [1, 2, 5, 6]);
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
  });
  it("indent then outdent round-trips: same parents and same order", () => {
    const ts = base();
    const ind = renumberTasks(sortByVisualOrder(indentSelection(ts, [5], [1, 2, 5, 6])));
    const id = ind.find(t => t.name === "Request proposal").id;
    const back = outdentSelection(ind, [id]);
    expect(parentOf(back, "Request proposal")).toBe("Testing");
    expect(order(back).split(",").filter(n => n !== "Request proposal").join(",")).toBe(order(ts).split(",").filter(n => n !== "Request proposal").join(","));
  });
});

// ── Adjacent cases: the same pipeline main.jsx runs (indent → sortByVisualOrder → renumberTasks).
import { moveSelectionToDestination } from "../src/shared/schedule/engine/tasks.js";
const pipe = ts => renumberTasks(sortByVisualOrder(ts));
const idOf = (ts, name) => ts.find(t => t.name === name).id;
const predNames = (ts, name) => (ts.find(t => t.name === name).predecessors || []).map(p => ts.find(t => t.id === p.id)?.name);
const withPreds = () => base().map(t => t.name === "Request proposal" ? { ...t, predecessors: [{ id: 4, lag: 0, type: "FS" }] } : t.name === "Roofing" ? { ...t, predecessors: [{ id: 5, lag: 2, type: "FS" }] } : t);

describe("indent with hidden rows — adjacent cases", () => {
  it("the key case: row ends inside Concrete's group and CMT stays its own task, after it, with its subtask", () => {
    const out = pipe(indentSelection(base(), [5], [1, 2, 5, 6]));
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(parentOf(out, "CMT")).toBe("Testing");
    expect(parentOf(out, "Requested")).toBe("CMT");
    expect(order(out)).toBe("Testing,Concrete,Request proposal,CMT,Requested,Roofing");
  });
  it("Focus OFF (everything visible): the row above is CMT's subtree, so it nests under CMT — the visible row", () => {
    const all = base().map(t => t.id);
    const out = indentSelection(base(), [5], all);
    expect(parentOf(out, "Request proposal")).toBe("CMT");
  });
  it("after a reload (renumbered ids) the same indent gives the same result", () => {
    const re = pipe(base());
    const vis = ["Testing", "Concrete", "Request proposal", "Roofing"].map(n => idOf(re, n));
    const out = pipe(indentSelection(re, [idOf(re, "Request proposal")], vis));
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(order(out)).toBe("Testing,Concrete,Request proposal,CMT,Requested,Roofing");
  });
  it("a row with its own subtasks brings them along", () => {
    const ts = [...base(), T(7, "Sub A", 5), T(8, "Sub B", 7)];
    const out = pipe(indentSelection(ts, [5], [1, 2, 5, 7, 8, 6]));
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(parentOf(out, "Sub A")).toBe("Request proposal");
    expect(parentOf(out, "Sub B")).toBe("Sub A");
  });
  it("predecessors still point at the same TASKS after indent (by name)", () => {
    const out = pipe(indentSelection(withPreds(), [5], [1, 2, 5, 6]));
    expect(predNames(out, "Request proposal")).toEqual(["Requested"]);
    expect(predNames(out, "Roofing")).toEqual(["Request proposal"]);
  });
  it("undo/redo: indent is a pure function of the prior list — applying it to the restored list repeats the result", () => {
    const before = base();
    const a = pipe(indentSelection(before, [5], [1, 2, 5, 6]));
    expect(before.find(t => t.id === 5).parentId).toBe(1);                    // input untouched → undo snapshot intact
    const b = pipe(indentSelection(before, [5], [1, 2, 5, 6]));
    expect(order(b)).toBe(order(a));
  });
  it("after a DRAG move (to just under Concrete) then indent", () => {
    const moved = pipe(moveSelectionToDestination(base(), [5], 1, 2));        // after Concrete
    const id = idOf(moved, "Request proposal");
    const vis = ["Testing", "Concrete", "Request proposal", "Roofing"].map(n => idOf(moved, n));
    const out = pipe(indentSelection(moved, [id], vis));
    expect(parentOf(out, "Request proposal")).toBe("Concrete");
    expect(parentOf(out, "CMT")).toBe("Testing");
  });
  it("after 'Move to…' (end of Testing) then indent", () => {
    const moved = pipe(moveSelectionToDestination(base(), [5], 1, "end"));
    const id = idOf(moved, "Request proposal");
    const vis = ["Testing", "Concrete", "Roofing", "Request proposal"].map(n => idOf(moved, n));
    const out = pipe(indentSelection(moved, [id], vis));
    expect(parentOf(out, "Request proposal")).toBe("Roofing");
    expect(parentOf(out, "CMT")).toBe("Testing");
  });
  it("outdent with a hidden row in between: lands right after its parent's group, hidden CMT keeps place; preds intact", () => {
    const ind = pipe(indentSelection(withPreds(), [5], [1, 2, 5, 6]));
    const out = pipe(outdentSelection(ind, [idOf(ind, "Request proposal")]));
    expect(parentOf(out, "Request proposal")).toBe("Testing");
    expect(order(out)).toBe("Testing,Concrete,Request proposal,CMT,Requested,Roofing");
    expect(predNames(out, "Request proposal")).toEqual(["Requested"]);
    expect(predNames(out, "Roofing")).toEqual(["Request proposal"]);
  });
});
