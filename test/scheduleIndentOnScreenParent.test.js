import { describe, it, expect } from "vitest";
import { indentSelection, outdentSelection, sortByVisualOrder, renumberTasks } from "../src/shared/schedule/engine/tasks.js";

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
