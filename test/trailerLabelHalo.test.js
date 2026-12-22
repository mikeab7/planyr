/* 2026-12-22 — trailer row label "Paving halo" (owner pick A): the label is edged in the colour the row ACTUALLY paints,
 * whatever that colour is, so the stall lines stop short of the letters. Pure answer + a source check of the wiring.
 * // source-scan: the label render lives inside SitePlanner's frame; a rendered check needs the whole planner. */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";
import { trailerLabelHalo, trailerRowPaint, parseColor, inkFor, TRAILER_HALO_K } from "../src/workspaces/site-planner/lib/trailerLabelHalo.js";
import { trailerPrintLook } from "../src/workspaces/site-planner/lib/trailerPrintLook.js";
import { elStyle } from "../src/workspaces/site-planner/lib/planStyle.js";

const row = { id: "T", type: "trailer", cx: 0, cy: 0, w: 600, h: 50, rot: 0 };
const court = { id: "C", type: "paving", cx: 0, cy: -95, w: 600, h: 140, rot: 0 };

describe("trailerRowPaint — the same fill the canvas paints the row with", () => {
  it("a built-in row next to a court paints the court's fill (as renderElPx does)", () => {
    const nb = { courtSides: [{ side: "top", a: 0, b: 600, courtId: "C" }], courtEl: court };
    const want = trailerPrintLook(elStyle(row, {}), nb.courtSides, nb.courtEl, {}).st.fill;
    expect(trailerRowPaint(row, nb, {}).fill).toBe(want);
  });
  it("follows the court when the court's colour changes (\"if that changes ever, that should still work\")", () => {
    const dark = { ...court, fill: "#3a3f44" };
    const nb = { courtSides: [{ side: "top", a: 0, b: 600, courtId: "C" }], courtEl: dark };
    expect(trailerRowPaint(row, nb, {}).fill.toLowerCase()).toBe("#3a3f44");
    expect(trailerLabelHalo(trailerRowPaint(row, nb, {}), 10)).toMatchObject({ fill: "#ffffff", stroke: "#3a3f44" });
  });
  it("a fill the person chose on the row is the halo colour (constraint #71)", () => {
    const chosen = { ...row, fill: "#1e5a8c" };
    const p = trailerRowPaint(chosen, null, {});
    expect(p.fill.toLowerCase()).toBe("#1e5a8c");
    expect(trailerLabelHalo(p, 10).stroke.toLowerCase()).toBe("#1e5a8c");
  });
  it("a plan-wide trailer colour (settings.typeStyles) is followed too", () => {
    const p = trailerRowPaint(row, null, { typeStyles: { trailer: { fill: "#f2c14e" } } });
    expect(p.fill.toLowerCase()).toBe("#f2c14e");
    expect(trailerLabelHalo(p, 10).fill).toBe("#1a1a1a");
  });
});

describe("trailerLabelHalo — ink and edge picked against the row's fill", () => {
  it("light grey row → dark ink, grey edge, width a fraction of the font", () => {
    expect(trailerLabelHalo({ fill: "#d5d9de", opacity: 1 }, 12)).toEqual({ fill: "#1a1a1a", stroke: "#d5d9de", strokeWidth: 12 * TRAILER_HALO_K, strokeOpacity: 1 });
  });
  it("dark row → white ink, dark edge", () => {
    expect(trailerLabelHalo({ fill: "#222", opacity: 1 }, 12)).toMatchObject({ fill: "#ffffff", stroke: "#222" });
  });
  it("carries a faded fill's opacity onto the edge, so it never paints a solid box over a see-through row", () => {
    expect(trailerLabelHalo({ fill: "#d5d9de", opacity: 0.4 }, 12).strokeOpacity).toBe(0.4);
  });
  it("no solid fill → no halo (plain label)", () => {
    expect(trailerLabelHalo({ fill: "none", opacity: 1 }, 12)).toBeNull();
    expect(trailerLabelHalo({ fill: "#d5d9de", opacity: 0 }, 12)).toBeNull();
    expect(trailerLabelHalo({ fill: "url(#pat-trailer)", opacity: 1 }, 12)).toBeNull();
    expect(trailerLabelHalo(null, 12)).toBeNull();
    expect(trailerLabelHalo({ fill: "#d5d9de" }, 0)).toBeNull();
  });
  it("reads every colour format a fill can arrive in", () => {
    expect(parseColor("#abc")).toEqual([170, 187, 204]);
    expect(parseColor("#AABBCC")).toEqual([170, 187, 204]);
    expect(parseColor("#aabbcc80")).toEqual([170, 187, 204]);
    expect(parseColor("rgb(10, 20, 30)")).toEqual([10, 20, 30]);
    expect(parseColor("rgba(10,20,30,0.5)")).toEqual([10, 20, 30]);
    expect(parseColor("teal")).toBeNull();
    expect(inkFor([255, 255, 255])).toBe("#1a1a1a");
    expect(inkFor([0, 0, 0])).toBe("#ffffff");
  });
});

describe("wiring — the trailer label uses the halo on screen and on the sheet (one render)", () => {
  const src = plannerSource();
  it("the candidate carries the halo resolved from the row's neighbours", () => {
    expect(src).toMatch(/halo: trailerLabelHalo\(trailerRowPaint\(el, elNeighbors\.get\(el\.id\), settings\), font\.fs\)/);
    expect(src).toMatch(/trailerHalo: tHalo/);
  });
  it("the label text takes it, with the stroke painted under the letters", () => {
    expect(src).toMatch(/const hs = d\.trailerHalo \|\| labelHaloStyle\(/);
    expect(src).toMatch(/strokeOpacity=\{hs\.strokeOpacity\}/);
    expect(src).toMatch(/paintOrder=\{haloOn \? "stroke" : undefined\}/);
  });
});
