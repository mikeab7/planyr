/* Goose Creek (2026-12-22) — the boulevard's dashed right-of-way line must stop at a side road's curb RETURN, not run on across the return's pavement. */
import { it, expect } from "vitest";
import { roadRowGeometry } from "../src/workspaces/site-planner/lib/roadRowBand.js";
import { makeXSection } from "../src/workspaces/site-planner/lib/roadCrossSection.js";

const blvd = { id: "B", type: "road", travelW: 64, xsection: makeXSection([{ type: "travel", w: 64 }], 100) };
const dense = Array.from({ length: 81 }, (_, i) => ({ x: 0, y: -200 + i * 5 }));   // ROW lines at x = ±50
const wedge = [{ x: 44, y: -10 }, { x: 56, y: -10 }, { x: 56, y: 10 }, { x: 44, y: 10 }];   // a return's pavement straddling the right line
const spans = (g) => g.get("B").linesL.concat(g.get("B").linesR).map((l) => l.map((p) => p.y));
const covered = (g) => g.get("B").linesL.concat(g.get("B").linesR).some((l) => l.some((p) => Math.abs(p.x - 50) < 1 && Math.abs(p.y) < 8));

it("without the return's pavement the line runs straight through the mouth (the old stray dash)", () => {
  const g = roadRowGeometry({ roads: [blvd, { id: "S", type: "road" }], denseOf: () => dense, pavingOf: () => null });
  expect(covered(g)).toBe(true);
});
it("with the return's pavement as a cutter the line stops at it", () => {
  const g = roadRowGeometry({ roads: [blvd, { id: "S", type: "road" }], denseOf: (r) => (r.id === "B" ? dense : null), pavingOf: () => null, wedgesOf: (r) => (r.id === "S" ? [wedge] : null) });
  expect(covered(g)).toBe(false);
  expect(spans(g).length).toBeGreaterThan(0);
});
