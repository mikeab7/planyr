/* B2671417 (owner, 2026-12-17): setback dashes were "short and thick instead of long and thin" and "different size
 * dashes with two parcels that are next to each other". Pins the three causes:
 *   1. a DEFAULTED ring (no own setbacks, e.g. a split child) swapped to a short "2 5" dash beside its sibling;
 *   2. the dash length shrank with the line weight;
 *   3. on paper each stroke's dash was scaled by its own CLAMPED print-weight ratio, so a thin ring (clamped up to
 *      the print minimum) and its casing dashed out of step.
 */
import { describe, it, expect } from "vitest";
import { setbackDashArray } from "../src/workspaces/site-planner/lib/planStyle.js";
import { printDashScale, printStrokeWidth, PRINT_WEIGHTS, PT_PER_CENTI_INCH } from "../src/workspaces/site-planner/lib/exportStyle.js";
import { plannerSource } from "./helpers/plannerSource.js";

describe("setback dashes are uniform", () => {
  it("a defaulted ring and an explicit ring use the SAME dash (only opacity marks the defaulted one)", () => {
    const src = plannerSource();
    expect(src).toMatch(/const dash = sbs\.dash;/);
    expect(src).not.toMatch(/"2 5"; \/\/ a dash someone CHOSE/);
    // the casing and the ring read the one `dash`
    expect(src).toMatch(/data-testid="setback-casing"[^>]*strokeDasharray=\{dash\}/);
    expect(src).toMatch(/data-testid="setback-ring"[^>]*strokeDasharray=\{dash\}/);
  });

  it("neighbouring lots at any ordinary weight dash identically on screen", () => {
    const set = new Set([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((w) => setbackDashArray("dashed", w)));
    expect([...set]).toEqual(["12 6"]);
  });

  it("on paper every stroke's dash is scaled by ONE sheet-wide factor, whatever its clamped weight", () => {
    for (const s of [0.05, 0.3, 1, 4]) {
      const f = printDashScale(s);
      expect(f).toBeCloseTo(PRINT_WEIGHTS.objectPt / (PRINT_WEIGHTS.refSw * s * PT_PER_CENTI_INCH), 10);
      // the unclamped ratio equals printStrokeWidth's for a weight inside the clamp band …
      expect(printStrokeWidth(2, s) / 2).toBeCloseTo(f, 10);
      // … and differs for a thin ring that hits the print minimum: that per-stroke ratio was the old, drifting factor
      expect(printStrokeWidth(0.5, s) / 0.5).not.toBeCloseTo(f, 6);
    }
    expect(printDashScale(0)).toBe(1);
    expect(printDashScale(NaN)).toBe(1);
  });
  it("legacy line styles (dotted, dash-dot, long dash) also keep a floor, so a thin line never turns stubby", () => {
    for (const style of ["dotted", "dashdot", "longdash"]) {
      const thin = setbackDashArray(style, 0.25), base = setbackDashArray(style, 1.25);
      if (style === "dotted") { expect(thin.split(" ")[1]).toBe("3"); continue; }
      expect(thin).toBe(base); // thin weights share the default weight's pattern
    }
  });
});
