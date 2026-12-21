import { describe, it, expect } from "vitest";
import { looksStray } from "../src/workspaces/site-planner/lib/strayLabelProbe.js";
describe("strayLabelProbe.looksStray", () => {
  it("flags building / area labels", () => {
    expect(looksStray("Building B")).toBe(true);
    expect(looksStray("245,574,000 sq ft")).toBe(true);
    expect(looksStray("245,574 SF")).toBe(true);
  });
  it("ignores ordinary text", () => {
    expect(looksStray("Grand Port")).toBe(false);
    expect(looksStray("")).toBe(false);
    expect(looksStray("x".repeat(500) + " Building B")).toBe(false);
  });
});
