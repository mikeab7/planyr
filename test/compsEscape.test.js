// source-scan: JSX wiring (focus, key handler, z-order, which primitive renders) cannot run in node; this repo has no component-render environment. Live check on planyr.io covers behaviour.
// B2671373 — Escape closes the Paste comps sheet and the Records filter panel without first
// clicking inside them.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const grid = readFileSync(new URL("../src/shared/comps/components/CompEntryGrid.jsx", import.meta.url), "utf8");
const bar = readFileSync(new URL("../src/shared/comps/components/CompsQueryBar.jsx", import.meta.url), "utf8");

describe("comps Escape (B2671373)", () => {
  it("the paste box takes focus on desktop so the sheet's Escape handler is reachable", () => {
    const ta = grid.slice(grid.indexOf("const pasteBoxNode = ("), grid.indexOf("placeholder=\"Paste a broker email"));
    expect(ta).toMatch(/autoFocus=\{!isMobile\}/);
  });
  it("Escape closes the filter panel from the whole query bar, including the Filters button that keeps focus after the click", () => {
    // The first fix put the handler on the panel only; live on planyr.io focus stays on the Filters
    // button (outside the panel) after it is clicked, so Escape still did nothing. The handler must sit
    // on the query-bar wrapper that CONTAINS the toggle.
    const start = bar.indexOf('data-testid="comps-query-bar"');
    expect(start).toBeGreaterThan(-1);
    const wrapperOpen = bar.slice(start, bar.indexOf("<input", start));
    expect(wrapperOpen).toMatch(/onKeyDown=/);
    expect(wrapperOpen).toMatch(/!panelOpen \|\| e\.key !== "Escape"/);
    expect(wrapperOpen).toMatch(/e\.stopPropagation\(\)/);
    expect(wrapperOpen).toMatch(/setPanelOpen\(false\)/);
    expect(wrapperOpen).toMatch(/aria-controls="comps-filter-panel"/);
    const toggleAt = bar.indexOf('aria-controls="comps-filter-panel" onClick');
    expect(toggleAt).toBeGreaterThan(start); // the toggle is inside the wrapper that listens
  });
});
