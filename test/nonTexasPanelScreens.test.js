// source-scan: wiring pin only — the chip and the tier/regime rows live inside a 1,700-line block builder with no render harness.
import { describe, it, expect } from "vitest";
import { srcRead } from "./helpers/srcRead.js";

// Colorado's "N/A · CO" chip and Texas's analysis tier / hydraulic regime rows must never show on an Ohio (or any other) site.
const src = srcRead("src/workspaces/site-planner/components/drainageBlocks.jsx");
describe("state-gated drainage screens", () => {
  it("the unavailable detention chip says CO only on a Colorado site", () => {
    expect(src).toMatch(/coSite \? "N\/A · CO" : "N\/A"/);
  });
  it("analysis tier and hydraulic regime rows render only for Texas (or an unknown state)", () => {
    expect(src).toMatch(/if \(d\.tier && texasScreens\)/);
    expect(src).toMatch(/if \(d\.regime && texasScreens\)/);
  });
});
