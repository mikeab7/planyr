/* Trailer rows stacked back to back (owner chat 2026-12-16).
 *
 *   NEW-1  two stacked rows whose centres are closer than a label is tall used to lose one label to a
 *          collision ("two rows, one name"). `trailerStackGroups` finds the stack; the canvas names it once
 *          with the TOTAL and "N rows" whenever it cannot name every row.
 *   NEW-2  a thin zoomed-out row shows the whole message on ONE line ("45′ Trailer Parking · 149 trailers");
 *          two lines whenever there is room for two.
 */
import { describe, it, expect } from "vitest";
import { layoutLabelsSolve } from "../src/workspaces/site-planner/lib/labelLayout.js";
import { trailerRowLabel, trailerStackGroups, trailerStackLabel } from "../src/workspaces/site-planner/lib/trailerRows.js";

const row = (id, cx, cy, w, h, rot = 0) => ({ id, type: "trailer", cx, cy, w, h, rot });

describe("NEW-2 — the one-line form", () => {
  it("trailerRowLabel carries the stack AND the same message on one line", () => {
    const l = trailerRowLabel({ depthFt: 45, count: 149 });
    expect(l.lines).toEqual(["45′ Trailer Parking", "149 trailers"]);
    expect(l.oneLine).toBe("45′ Trailer Parking · 149 trailers");
  });
  const item = (halfH, over = {}) => ({
    id: "a", cx: 100, cy: 50, lines: ["45′ Trailer Parking", "149 trailers"], oneLine: "45′ Trailer Parking · 149 trailers",
    lh: 8, charW: 4, halfW: 300, halfH, noLeader: true, keepLine: 1, importance: 1, ...over,
  });
  it("two lines when the row has room for two", () => {
    expect([...layoutLabelsSolve([item(10)]).get("a").lines]).toEqual(["45′ Trailer Parking", "149 trailers"]);
  });
  it("one full line when the row only has room for one", () => {
    const p = layoutLabelsSolve([item(5)]).get("a");
    expect(p.lines).toEqual(["45′ Trailer Parking · 149 trailers"]);
    expect(p.rung).toBe("oneline");
  });
  it("falls back to the count alone when even one line will not fit across the strip", () => {
    const p = layoutLabelsSolve([item(5, { halfW: 30 })]).get("a");
    expect(p.lines).toEqual(["149 trailers"]);
  });
  it("is unchanged for a label that sends no oneLine", () => {
    const p = layoutLabelsSolve([item(5, { oneLine: undefined })]).get("a");
    expect(p.lines).toEqual(["149 trailers"]);
  });
});

describe("NEW-1 — stacked rows are found", () => {
  it("two touching rows of the same length are one stack", () => {
    const g = trailerStackGroups([row("a", 0, 0, 1400, 45), row("b", 0, 45, 1400, 45)]);
    expect(g.get("a")).toEqual(["a", "b"]);
    expect(g.get("b")).toEqual(["a", "b"]);
  });
  it("rows 45 ft apart with a drive lane between are two separate fields", () => {
    expect(trailerStackGroups([row("a", 0, 0, 1400, 45), row("b", 0, 200, 1400, 45)]).size).toBe(0);
  });
  it("side by side along the length is not a stack", () => {
    expect(trailerStackGroups([row("a", 0, 0, 700, 45), row("b", 750, 0, 700, 45)]).size).toBe(0);
  });
  it("a rotated pair is still found", () => {
    const rad = (20 * Math.PI) / 180, nx = -Math.sin(rad) * 45, ny = Math.cos(rad) * 45;
    expect(trailerStackGroups([row("a", 0, 0, 1400, 45, 20), row("b", nx, ny, 1400, 45, 20)]).size).toBe(2);
  });
  it("rows at different angles, or one vertical and one horizontal, are not", () => {
    expect(trailerStackGroups([row("a", 0, 0, 1400, 45, 0), row("b", 0, 45, 1400, 45, 10)]).size).toBe(0);
    expect(trailerStackGroups([row("a", 0, 0, 1400, 45), row("b", 0, 45, 45, 1400)]).size).toBe(0);
  });
  it("a vertical pair is found", () => {
    expect(trailerStackGroups([row("a", 0, 0, 45, 1400), row("b", 45, 0, 45, 1400)]).size).toBe(2);
  });
  it("a polygon row and a lone row are ignored", () => {
    expect(trailerStackGroups([{ id: "p", type: "trailer", points: [{ x: 0, y: 0 }], cx: 0, cy: 0, w: 5, h: 5 }, row("a", 0, 0, 100, 45)]).size).toBe(0);
  });
});

describe("NEW-1 — the label for the whole stack", () => {
  it("carries the total and the row count", () => {
    const l = trailerStackLabel({ depths: [45], count: 238, rows: 2 });
    expect(l.lines).toEqual(["45′ Trailer Parking", "238 trailers · 2 rows"]);
    expect(l.oneLine).toBe("45′ Trailer Parking · 238 trailers · 2 rows");
  });
  it("names mixed depths", () => {
    expect(trailerStackLabel({ depths: [45, 53], count: 100, rows: 2 }).lines[0]).toBe("45/53′ Trailer Parking");
  });
});

describe("NEW-1 — the collision the owner saw", () => {
  it("two rows closer than a label is tall: the engine places one, the stack fold exists to name both", () => {
    const mk = (id, cy) => ({ id, cx: 100, cy, lines: ["45′ Trailer Parking", "149 trailers"], oneLine: "45′ Trailer Parking · 149 trailers", lh: 8, charW: 4, halfW: 300, halfH: 3, noLeader: true, keepLine: 1, importance: 1 });
    const out = layoutLabelsSolve([mk("a", 50), mk("b", 56)]);
    expect(out.size).toBe(1); // one row's label lost the spot: SitePlanner folds the pair into one combined label
  });
});
