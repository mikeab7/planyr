// 2026-12-29 — a length a hair short of a whole stall (float dust from a drag, a typed size or a derived span) still holds that stall; a real partial stall never counts.
import { describe, it, expect } from "vitest";
import { trailerStalls, carStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { rowsForDepth } from "../src/workspaces/site-planner/lib/trailerPanel.js";
import { parkRowsForDepth } from "../src/workspaces/site-planner/lib/parking.js";
import { STALL_FIT_EPS } from "../src/workspaces/site-planner/lib/stallFit.js";

const T = { trailerW: 12, trailerL: 50, trailerAisle: 0, single: true };
const M = { trailerW: 12, trailerL: 50, trailerAisle: 30 };
const C = { stallW: 9, stallDepth: 18, aisle: 24, parkAngle: 90 };

describe("trailer rows: whole stalls only, with float dust forgiven", () => {
  it.each([
    [144, 12], [143.999999, 12], [143.995, 12], [143.99, 11], [143, 11], [144.4, 12], [155.99, 12], [156, 13], [11.99, 0], [12, 1], [0, 0],
  ])("a single row %f ft long holds %i stalls", (w, n) => { expect(trailerStalls(w, 50, T).count).toBe(n); });
  it("a real partial stall (4 ft left over) is never counted, and the drawn bands match the count", () => {
    const L = trailerStalls(100, 50, T);
    expect(L.count).toBe(8); expect(L.bands[0].n).toBe(8);
  });
  it("an attached row with a phase counts only whole stalls after it", () => {
    expect(trailerStalls(867, 50, { ...T, colPhase: 4 }).count).toBe(71);
    expect(trailerStalls(867, 50, T).count).toBe(72);
    expect(trailerStalls(875.999, 50, { ...T, colPhase: 4 }).count).toBe(72);
  });
  it("multi-row field depth: 129.999999 ft deep holds the same rows as 130", () => {
    expect(trailerStalls(120, 129.999999, M).count).toBe(trailerStalls(120, 130, M).count);
    expect(trailerStalls(120, 130, M).count).toBe(20);
    expect(trailerStalls(120, 129, M).count).toBe(10);       // 49 ft for the third row: not a stall, not counted
    expect(trailerStalls(120, 80, M).count).toBe(10 + 0);    // one row + 30 lane + 0 (30 < 50): one row
  });
  it("the Rows counter and the drawn rows agree across a sweep of depths", () => {
    for (let h = 50; h < 300; h += 0.37) {
      const L = trailerStalls(120, h, M), rows = rowsForDepth(h, 50, 30);
      expect(L.count / 10, `h=${h}`).toBe(rows);
    }
    for (const h of [129.999999, 130.004, 159.9999]) expect(trailerStalls(120, h, M).count / 10).toBe(rowsForDepth(h, 50, 30));
  });
});

describe("car parking has the same tolerance", () => {
  it("107.999999 ft of 9 ft stalls holds twelve, 107.98 eleven", () => {
    expect(carStalls(107.999999, 60, C).bands[0].n).toBe(12);
    expect(carStalls(107.98, 60, C).bands[0].n).toBe(11);
  });
  it("the Rows counter allows the same dust", () => {
    expect(parkRowsForDepth(59.999999, 18, 24)).toBe(parkRowsForDepth(60, 18, 24));
    expect(STALL_FIT_EPS).toBeGreaterThan(1e-6);
  });
});
