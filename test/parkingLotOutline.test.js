import { describe, it, expect } from "vitest";
import { connectTrimOf, besideIsland } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";

/* 2026-12-29 (constraint #91): the outline of a lot with its own drives ran in along its islands and back out, so a blue line crossed the trees on screen and in print. */
const S = { stallW: 9, stallD: 18, aisle: 24 };
const lot = (h, stallW = 9) => ({ id: "F", type: "parking", z: 1, cx: 0, cy: 0, w: 683, h, rot: 0, cfg: { stallW, stallDepth: 20, connect: { ends: "drive", every: 300 }, islands: { ends: true, kind: "spacing", value: 12 } } });

describe("the outline of a car lot with drives and islands", () => {
  for (const h of [184, 320]) for (const w of [9, 10]) it(`is just the lot's own edge (${h} ft deep, ${w} ft stalls)`, () => {
    const t = connectTrimOf(lot(h, w), S);
    expect(t.islands.length).toBeGreaterThan(4);
    expect(t.lot).toHaveLength(1);
    expect(t.lot[0]).toHaveLength(4);
  });
  it("knows a spot inside a planted island from one on the paving", () => {
    const t = connectTrimOf(lot(320), S), c = t.islandTrees[0];
    expect(besideIsland(t, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2)).toBe(true);
    expect(besideIsland(t, -5, -5)).toBe(false);
    expect(besideIsland(null, 0, 0)).toBe(false);
  });
});
