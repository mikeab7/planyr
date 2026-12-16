// source-scan: wiring pin only — the drainage panel is a large JSX file with no render harness; this pins the Ohio gate on every FFE administrator block.
import { describe, it, expect } from "vitest";
import { srcRead } from "./helpers/srcRead.js";

// Planyr has no Ohio floodplain rules, so the Texas-style administrator notes
// ("Two floodplain rules… City of Turtle Creek Township", "FFE rule not settled",
// "Rule applied") must never render on an Ohio site. Every FFE administrator block in the
// drainage panel is gated on siteStateId !== "OH".
const src = srcRead("src/workspaces/site-planner/components/YieldDrainagePanels.jsx");

describe("Ohio floodplain administrator notes", () => {
  it("every FFE administrator block is Ohio-gated", () => {
    const lines = src.split("\n").filter((l) => /v\.key === "ffe" && drainage\.administrator/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const l of lines) expect(l).toMatch(/!isOtherState\(drainage\.siteStateId\)/);
  });
});
