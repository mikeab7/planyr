// source-scan: wiring pin only — the component wiring cannot run in node (no component-render environment); the behaviour is verified live on planyr.io after deploy.
// QA 2026-12-14 — the desktop Food rail runs to the bottom-right corner where the global Help "?" sits; the "?" lay on top of the
// right end of "Log a visit". The landscape card already told the Help button its width (bottomSheetTracker.publishSideDockWidth);
// the desktop rail must report through the SAME signal, measured from its own box.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/workspaces/food/components/VisitPanel.jsx", "utf8");

describe("Food desktop rail steps the Help button aside", () => {
  it("publishes its measured width through the side-dock signal and clears it on unmount", () => {
    expect(src).toContain('import { publishSideDockWidth } from "../../../shared/ui/bottomSheetTracker.js"');
    expect(src).toMatch(/publishSideDockWidth\(Math\.round\(el\.getBoundingClientRect\(\)\.width\)\)/);
    expect(src).toMatch(/publishSideDockWidth\(0\)/);
  });
  it("only reports for the desktop rail (the landscape card and the bottom sheet have their own paths)", () => {
    expect(src).toContain("const onDesktopRail = !landscape && !isMobile;");
    expect(src).toContain("<div ref={railRef} data-testid=\"food-visit-panel\"");
  });
});
