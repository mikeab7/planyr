import { describe, it, expect } from "vitest";
import { countLiveAdded } from "../src/workspaces/site-planner/lib/identifyAddedCount.js";

describe("countLiveAdded (Adding lots — N added)", () => {
  const m = new Map([["a", ["p1"]], ["b", ["p2", "p3"]]]);
  it("counts every lot still in the plan", () => expect(countLiveAdded(m, [{ id: "p1" }, { id: "p2" }])).toBe(2));
  it("an undone lot no longer counts", () => expect(countLiveAdded(m, [{ id: "p2" }])).toBe(1));
  it("a multipart lot counts once, and while any part remains", () => expect(countLiveAdded(m, [{ id: "p1" }, { id: "p3" }])).toBe(2));
  it("redo restores the count; all gone is zero", () => {
    expect(countLiveAdded(m, [])).toBe(0);
    expect(countLiveAdded(m, [{ id: "p1" }, { id: "p2" }, { id: "p3" }])).toBe(2);
  });
  it("tolerates missing parcels", () => expect(countLiveAdded(m, undefined)).toBe(0));
});
