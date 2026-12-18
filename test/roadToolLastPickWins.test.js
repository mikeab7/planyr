/* Michael 2026-12-16: picking a Road ▾ preset (or a typed custom width) while a designed cross-section
 * is active left the button saying the section's width. The last pick must win: every width pick in the
 * Road menu clears the tool's section, and the section pick (dialog Apply) replaces the plain width. */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";
// source-scan: the menu handlers live inside the planner component; no pure seam exists to call
const src = plannerSource();
describe("Road tool: last pick wins", () => {
  it("a preset click clears the active cross-section", () => {
    expect(src).toMatch(/onClick=\{\(\) => \{ setRoadWidth\(w\); setRoadXSectionTool\(null\);/);
  });
  it("a typed custom width clears the active cross-section", () => {
    expect(src).toMatch(/setRoadWidth\(String\(n\)\); setRoadXSectionTool\(null\);/);
  });
  it("the pill, preview and placement all read the section first (one answer)", () => {
    expect(src).toMatch(/roadPill\(\{ roadWidth, xsectionWidth: roadXSection \?/);
    expect((src.match(/roadDrawSpec\(/g) || []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("Road tool: remembered section reload", () => {
  it("restores rowDesignFt and rowShiftFt, not just the bands", () => {
    expect(src).toMatch(/makeXSection\(v\.bands, v\.rowDesignFt, v\.rowShiftFt\)/);
  });
});
