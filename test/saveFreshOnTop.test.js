/* NEW-1 (2026-12-13) — a freshly drawn element that reaches a SAVE before the canvas guard has stamped its `z` must be saved ON TOP
 * (constraint 10 / B1788912, "whatever I draw is on top"), not sorted to the bottom as z 0. Measured live (e2e
 * road-connect-eval-fixes NEW-1): two roads at z 0 / 1024, a building dragged over their junction was saved as z 1024 with the
 * second road re-stamped to 2048 — and that saved order was adopted back onto the canvas, painting the junction over the building. */
import { describe, it, expect } from "vitest";
import { READ_NORMALIZE, createSiteModel } from "../src/workspaces/site-planner/lib/siteModel.js";
import { ensureZ, sortByZ, Z_GAP } from "../src/workspaces/site-planner/lib/zOrder.js";

const ids = (list) => sortByZ(list).map((e) => e.id);
const zOf = (list, id) => list.find((e) => e.id === id).z;

describe("READ_NORMALIZE.els — a z-less element in a stamped plan is the newest, so it lands on top", () => {
  const state = [{ id: "e1", type: "road", z: 0 }, { id: "e2", type: "road", z: Z_GAP }, { id: "e3", type: "building" }];

  it("the exact measured case: the building lands above BOTH roads and neither road is re-stamped", () => {
    const out = READ_NORMALIZE.els(state);
    expect(ids(out)).toEqual(["e1", "e2", "e3"]);
    expect(zOf(out, "e1")).toBe(0);
    expect(zOf(out, "e2")).toBe(Z_GAP);
    expect(zOf(out, "e3")).toBeGreaterThan(Z_GAP);
  });

  it("MUTATION CHECK — ensureZ alone is what sank it (sorted as 0, under the second road)", () => {
    expect(ids(ensureZ(state))).toEqual(["e1", "e3", "e2"]);
  });

  it("through createSiteModel too (the save / cross-tab path)", () => {
    const m = createSiteModel({ id: "s1", els: state });
    expect(ids(m.els)).toEqual(["e1", "e2", "e3"]);
  });

  it("several fresh elements keep their own creation (array) order, all above the stamped ones", () => {
    const out = READ_NORMALIZE.els([{ id: "b", z: 5000 }, { id: "y" }, { id: "a", z: 10 }, { id: "x" }]);
    expect(ids(out)).toEqual(["a", "b", "y", "x"]);
  });

  it("a plan with NO z anywhere (pre-B671) still migrates exactly as ensureZ always did", () => {
    const legacy = [{ id: "c" }, { id: "a" }, { id: "b" }];
    expect(READ_NORMALIZE.els(legacy).map((e) => [e.id, e.z])).toEqual(ensureZ(legacy).map((e) => [e.id, e.z]));
  });

  it("an already-clean list comes back as the SAME reference (no churn, no save)", () => {
    const clean = [{ id: "a", z: 0 }, { id: "b", z: Z_GAP }];
    expect(READ_NORMALIZE.els(clean)).toBe(clean);
  });
});
