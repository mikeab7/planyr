/* Owner 2026-12-21 ("the question mark can just go to the left a little bit"): on Review's short window the floating
 * help ? sat on the tool rail's "Page" button. `cornerClearanceFromRight` steps it left of a right-docked rail
 * (`data-corner-right`), and leaves every other route's corner alone. Node env, faked DOM (same shape as
 * cornerClearance.test.js). */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cornerClearanceFromRight } from "../src/shared/ui/cornerClearance.js";

const rect = (l, t, r, b) => ({ getBoundingClientRect: () => ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }) });
function install(els, w = 1600, h = 465) {
  global.window = { innerWidth: w, innerHeight: h, getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }) };
  global.document = { querySelectorAll: (sel) => (sel === "[data-corner-right]" ? els : []) };
}
afterEach(() => { delete global.window; delete global.document; });

describe("help ? steps left of a right-docked tool rail", () => {
  it("moves just left of a rail that covers the corner", () => {
    install([rect(1536, 60, 1600, 450)]);
    const right = cornerClearanceFromRight({ right: 14, size: 36, bottom: 14 });
    expect(right).toBeGreaterThan(64);          // clear of the rail's left edge
    expect(right).toBeLessThan(64 + 20);        // only "a little bit" left
  });
  it("stays in the corner when nothing is marked", () => {
    install([]);
    expect(cornerClearanceFromRight({ right: 14, size: 36, bottom: 14 })).toBe(14);
  });
  it("ignores a rail that ends above the button's row (taller windows where the rail stops short)", () => {
    install([rect(1536, 60, 1600, 300)]);
    expect(cornerClearanceFromRight({ right: 14, size: 36, bottom: 14 })).toBe(14);
  });
  it("ignores a marked element away from the right edge", () => {
    install([rect(200, 60, 264, 450)]);
    expect(cornerClearanceFromRight({ right: 14, size: 36, bottom: 14 })).toBe(14);
  });
  it("Review's rail opts in and the help control uses it", () => {
    // source-scan: the wiring is a prop + an import; a render test would need the whole Review workspace.
    const review = readFileSync("src/workspaces/doc-review/DocReview.jsx", "utf8");
    expect(review).toMatch(/<ToolRail[^>]*\bcornerRight\b[^>]*data-testid="markup-rail"/);
    const help = readFileSync("src/app/HelpReportControl.jsx", "utf8");
    expect(help).toMatch(/cornerClearanceFromRight\(/);
  });
});
