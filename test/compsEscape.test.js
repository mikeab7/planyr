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
  it("the filter panel closes on Escape, stops the key, and hands focus back to Filters", () => {
    const panel = bar.slice(bar.indexOf('id="comps-filter-panel"'), bar.indexOf('id="comps-filter-panel"') + 600);
    expect(panel).toMatch(/e\.key !== "Escape"/);
    expect(panel).toMatch(/e\.stopPropagation\(\)/);
    expect(panel).toMatch(/onClose\(\)/);
    expect(panel).toMatch(/aria-controls="comps-filter-panel"/);
  });
});
