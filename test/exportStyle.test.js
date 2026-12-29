import { describe, it, expect } from "vitest";
import { printStrokeWidth, sheetFitScale, PT_PER_CENTI_INCH, PRINT_WEIGHTS, printDashScale, lanePrintStyle, LANE_LINE_PRINT, sheetPt } from "../src/workspaces/site-planner/lib/exportStyle.js";

// The printed point-weight a thinned stroke ends up at, given the sheet-fit scale.
const printedPt = (sw, sheetScale) => printStrokeWidth(sw, sheetScale) * sheetScale * PT_PER_CENTI_INCH;

describe("printStrokeWidth — retarget strokes to a physical print weight (NEW-2)", () => {
  it("an object line (authored weight 2) prints at the object point weight regardless of zoom", () => {
    for (const s of [0.3, 0.6, 1, 1.4, 2.2]) {
      expect(printedPt(PRINT_WEIGHTS.refSw, s)).toBeCloseTo(PRINT_WEIGHTS.objectPt, 6);
    }
  });

  it("is zoom-independent: same printed weight at very different sheet scales", () => {
    const a = printedPt(2, 0.4);
    const b = printedPt(2, 1.8);
    expect(a).toBeCloseTo(b, 6);
  });

  it("preserves the hierarchy — a heavier authored stroke prints heavier", () => {
    const s = 1.0;
    expect(printedPt(2, s)).toBeGreaterThan(printedPt(1.25, s));
    expect(printedPt(1.25, s)).toBeGreaterThanOrEqual(printedPt(0.75, s));
  });

  it("floors the thinnest striping so it never disappears (>= minPt)", () => {
    const s = 1.0;
    expect(printedPt(0.5, s)).toBeGreaterThanOrEqual(PRINT_WEIGHTS.minPt - 1e-6);
    expect(printedPt(0.5, s)).toBeCloseTo(PRINT_WEIGHTS.minPt, 6); // 0.5 maps below floor → clamped
  });

  it("caps a stray heavy stroke at maxPt", () => {
    const s = 1.0;
    expect(printedPt(20, s)).toBeCloseTo(PRINT_WEIGHTS.maxPt, 6);
  });

  it("brings a typical heavy clone down (2 px @ scale 1 thins below the authored width)", () => {
    // scale 1 ci/unit: printed object weight 0.6pt → width 0.6/0.72 ≈ 0.83 unit, < 2.
    expect(printStrokeWidth(2, 1)).toBeLessThan(2);
    expect(printStrokeWidth(2, 1)).toBeCloseTo(0.6 / 0.72, 5);
  });

  it("returns the input unchanged for non-positive inputs (defensive)", () => {
    expect(printStrokeWidth(0, 1)).toBe(0);
    expect(printStrokeWidth(2, 0)).toBe(2);
    expect(printStrokeWidth(NaN, 1)).toBeNaN();
  });
});

describe("sheetFitScale — centi-inches of paper per viewBox unit (preserveAspectRatio meet)", () => {
  it("uses the limiting dimension (min of the two axis scales)", () => {
    expect(sheetFitScale(1000, 800, 700, 646)).toBeCloseTo(Math.min(700 / 1000, 646 / 800), 6);
  });

  it("a viewBox matching the plan-box aspect scales uniformly", () => {
    // 1000x800 (aspect 1.25) into 750x600 (aspect 1.25) → 0.75 either way.
    expect(sheetFitScale(1000, 800, 750, 600)).toBeCloseTo(0.75, 6);
  });
});

describe("a road's painted lines on the sheet are physical", () => {
  it("prints the promised points at every sheet scale (the zoom never enters)", () => {
    for (const s of [0.05, 0.3, 1, 4]) {
      const { width, dash } = lanePrintStyle(0.35), toPt = s * PT_PER_CENTI_INCH, [on, off] = dash.split(" ").map(Number);
      expect(printStrokeWidth(width, s) * toPt).toBeCloseTo(LANE_LINE_PRINT.widthPt, 6);
      expect(on * printDashScale(s) * toPt).toBeCloseTo(LANE_LINE_PRINT.dashPt, 6);
      expect(off * printDashScale(s) * toPt).toBeCloseTo(LANE_LINE_PRINT.gapPt, 6);
    }
  });
  it("a close-in sheet never prints a dash shorter than a real 10 ft stripe", () => {
    const on = Number(lanePrintStyle(4.8).dash.split(" ")[0]);            // 1" = 20'
    expect(on / sheetPt(1)).toBeCloseTo(36, 6);
  });
  it("a line starts and ends on a whole dash whatever its length, and the gap never collapses", () => {
    for (const ppf of [0.2, 0.35, 0.9, 4.8]) for (let ft = 8; ft < 900; ft += 7.3) {
      const [on, off] = lanePrintStyle(ppf, ft).dash.split(" ").map((v) => Number(v) / sheetPt(1)), run = ft * ppf * 0.75;
      expect(off).toBeGreaterThan(0);
      if (run <= on * 1.5) continue;                                      // too short for two dashes: one dash, no repeat
      const n = Math.round((run - on) / (on + off));
      if (n >= 1) { expect(n * (on + off) + on).toBeCloseTo(run, 6); expect(off).toBeGreaterThanOrEqual(on * 0.375 - 1e-9); }
    }
  });
});
