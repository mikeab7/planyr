// source-scan: which renderer draws a measurement's end marks is JSX wiring across five surfaces with no lightweight mount path here; the geometry itself is tested directly above them.
/* Constraint #77 (2026-12-18): every measurement END is the 45° architectural slash — the Measure
 * tool's lengths (canvas and sheet), the red element dimensions (building / paving / truck court /
 * road width) and Review's distance / dimension markups. A perpendicular bar across the line is gone. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { plannerSource } from "./helpers/plannerSource.js";
import { slashTickAt, endSlashTicks, DIM_SLASH_HALF } from "../src/shared/markup/dimensionTicks.js";

const read = (p) => readFileSync(resolve(__dirname, p), "utf8");
const angleDeg = (t, dir) => {
  const tx = t.x2 - t.x1, ty = t.y2 - t.y1;
  const c = (tx * dir.x + ty * dir.y) / (Math.hypot(tx, ty) * Math.hypot(dir.x, dir.y));
  return (Math.acos(Math.abs(c)) * 180) / Math.PI;
};

describe("the end slash geometry", () => {
  it("sits at 45° to the run, centred on the end point, for every orientation", () => {
    for (const deg of [0, 30, 45, 90, 135, 200, 270, 333]) {
      const r = (deg * Math.PI) / 180, b = { x: 100 * Math.cos(r), y: 100 * Math.sin(r) };
      const ticks = endSlashTicks([{ x: 0, y: 0 }, b], 5);
      expect(ticks).toHaveLength(2);
      for (const t of ticks) {
        expect(angleDeg(t, b)).toBeCloseTo(45, 6);
        expect(Math.hypot(t.x2 - t.x1, t.y2 - t.y1)).toBeCloseTo(10, 6);
      }
      expect((ticks[0].x1 + ticks[0].x2) / 2).toBeCloseTo(0, 9);
      expect((ticks[1].x1 + ticks[1].x2) / 2).toBeCloseTo(b.x, 9);
      expect((ticks[1].y1 + ticks[1].y2) / 2).toBeCloseTo(b.y, 9);
    }
  });

  it("is NEVER perpendicular to the run (the old bar) nor along it", () => {
    const [t] = endSlashTicks([{ x: 0, y: 0 }, { x: 0, y: 50 }], 4);
    expect(angleDeg(t, { x: 0, y: 1 })).not.toBeCloseTo(90, 1);
    expect(angleDeg(t, { x: 0, y: 1 })).not.toBeCloseTo(0, 1);
  });

  it("both ends lean the same way (parallel slashes, as drafted)", () => {
    const [a, b] = endSlashTicks([{ x: 0, y: 0 }, { x: 80, y: 0 }], 5);
    const cross = (a.x2 - a.x1) * (b.y2 - b.y1) - (a.y2 - a.y1) * (b.x2 - b.x1);
    expect(cross).toBeCloseTo(0, 9);
  });

  it("marks only the two ENDS of a multi-segment length, set against each end's own segment", () => {
    const pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }];
    const ticks = endSlashTicks(pts, 5);
    expect(ticks).toHaveLength(2);
    expect((ticks[1].x1 + ticks[1].x2) / 2).toBeCloseTo(50, 9);
    expect((ticks[1].y1 + ticks[1].y2) / 2).toBeCloseTo(40, 9);
    expect(angleDeg(ticks[1], { x: 0, y: 1 })).toBeCloseTo(45, 6);
  });

  it("degenerate input gives no slash rather than a NaN line", () => {
    expect(endSlashTicks(null, 5)).toEqual([]);
    expect(endSlashTicks([{ x: 1, y: 1 }], 5)).toEqual([]);
    expect(endSlashTicks([{ x: 1, y: 1 }, { x: 1, y: 1 }], 5)).toEqual([]);
    expect(endSlashTicks([{ x: 0, y: 0 }, { x: 1, y: 0 }], 0)).toEqual([]);
    expect(slashTickAt({ x: 0, y: 0 }, null, 5)).toBeNull();
    expect(DIM_SLASH_HALF).toBeGreaterThan(0);
  });
});

describe("every measurement surface uses the ONE slash (no perpendicular bar left)", () => {
  const ER = read("../src/workspaces/site-planner/components/elementRender.jsx");
  const MR = read("../src/shared/markup/MarkupRenderer.jsx");
  const SP = plannerSource();
  const ST = read("../src/workspaces/doc-review/Stitcher.jsx");
  const PA = read("../src/workspaces/site-planner/lib/pdfAnnotations.js");

  it("element dimensions (building, paving, truck court, road width) end in slashes", () => {
    expect((ER.match(/endSlashTicks\(/g) || []).length).toBeGreaterThanOrEqual(3);
    // the old perpendicular bars: key t0/t1 lines built from ±tick
    expect(ER).not.toMatch(/key="t0" x1=\{X - tick\}/);
    expect(ER).not.toMatch(/key="t0" x1=\{X0\} y1=\{Y - tick\}/);
    expect(ER).not.toMatch(/key="t0" x1=\{A\.x - dir\.x \* tick\}/);
  });

  it("the Measure tool's lengths wear the slash on the canvas too, not only on paper", () => {
    expect(SP).toMatch(/const termTicks = terminatedMode\(mode\)/);
  });

  it("Review's distance, path length and dimension markups end in slashes", () => {
    expect((MR.match(/endSlashTicks\(/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(MR).not.toMatch(/a\.x - uy \* tick/);
    expect(ST).toMatch(/endSlashTicks\(\[a, b\]/);
  });

  it("the editable PDF's length measurements carry /LE /Slash so a viewer that rebuilds them keeps the slash", () => {
    expect(PA).toMatch(/MEASURE_LINE_ENDS = \["Slash", "Slash"\]/);
    expect(PA).not.toMatch(/LE: \["None", "None"\], cap, IT: measureDict/);
  });
});
