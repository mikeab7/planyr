// source-scan: wiring pin only — the visit form must not render a Cost input (price level lives on the place card and List).
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
const src = readFileSync("src/workspaces/food/components/VisitPanel.jsx", "utf8");
describe("retired per-visit Cost box", () => {
  it("renders no Cost input", () => {
    expect(src).not.toMatch(/data-testid="visit-cost-input"/);
    expect(src).not.toMatch(/>Cost<\/span>/);
  });
  it("still carries an old visit's stored cost through an edit", () => {
    expect(src).toMatch(/cost: cost === "" \? null : Number\(cost\)/);
  });
});
