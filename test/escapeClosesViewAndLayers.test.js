// source-scan: the Escape handler lives inside the SitePlanner component and cannot be imported.
/* QA 2026-12-14 — Escape closes the on-canvas View menu and the Imagery & Layers panel, and the
 * element right-click menu shows the Copy / Delete shortcut hints like every other menu. */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";

const src = plannerSource();
describe("Escape closes View and Imagery & Layers", () => {
  it("the window Escape handler closes both and consumes the key", () => {
    expect(src).toMatch(/e\.key === "Escape" && \(viewMenuOpenRef\.current \|\| layersOpenRef\.current\)\) \{ e\.preventDefault\(\); setViewMenuOpen\(false\); setLayersOpen\(false\); return; \}/);
  });
  it("the element menu carries Copy and Delete hints", () => {
    expect(src).toMatch(/text: "Copy", hint: `\$\{MOD_LABEL\}C`, onClick: \(\) => \{ copyRef\(\{ kind: "el"/);
    expect(src).toMatch(/text: "Delete", hint: "Del", danger: true, onClick: \(\) => \{ deleteSel\(\{ kind: "el"/);
  });
});
