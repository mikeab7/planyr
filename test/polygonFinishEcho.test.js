// source-scan: the double-click finish is wiring inside a 24k-line component; the live check on planyr.io drives every polygon tool.
// B2671374 — finishing a polygon with a double-click must not store the echo point (the second press
// of the double-click lands ON the first). Enter and click-first-point have no echo and keep every point.
import { describe, it, expect } from "vitest";
import fs from "node:fs";

const src = fs.readFileSync("src/workspaces/site-planner/SitePlanner.jsx", "utf8");

describe("polygon finish echo", () => {
  it("only the double-click path trims the echo", () => {
    expect(src).toMatch(/const finishActiveDrawing = \(fromDoubleClick = false\)/);
    expect(src).toMatch(/if \(finishActiveDrawing\(true\)\) return;/);
    expect(src).toMatch(/if \(e\.key === "Enter" && finishActiveDrawing\(\)\)/);
  });
  it("every polygon-ish finisher takes the trimmed points", () => {
    for (const fn of ["closeElPoly", "closePoly", "finishRoad", "finishEaseDraft"]) {
      expect(src).toMatch(new RegExp(`const ${fn} = \\(ptsOverride\\)`));
    }
    expect(src).toMatch(/closeElPoly\(pts\)/);
    expect(src).toMatch(/closePoly\(pts\)/);
    expect(src).toMatch(/finishRoad\(pts\)/);
    expect(src).toMatch(/finishEaseDraft\(pts\)/);
    expect(src).toMatch(/finishMkPoly\(pts\)/);
  });
  it("the Finish button does not pass its click event as points", () => {
    expect(src).toMatch(/onClick=\{\(\) => closePoly\(\)\}/);
  });
});
