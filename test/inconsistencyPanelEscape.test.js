// source-scan: wiring pin only — the panel must hold focus even with no flags (no search box) so Esc, handled on the dialog, closes it.
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
const src = readFileSync("src/workspaces/model/components/InconsistencyPanel.jsx", "utf8");
describe("Inconsistent Formulas panel: Esc closes it even with no flags", () => {
  it("the dialog is focusable and is focused when there is no search box", () => {
    expect(src).toMatch(/ref=\{dialogRef\}/);
    expect(src).toMatch(/tabIndex=\{-1\}/);
    expect(src).toMatch(/\(searchRef\.current \|\| dialogRef\.current\)\?\.focus\(\)/);
  });
  it("Escape on the dialog still closes it", () => {
    expect(src).toMatch(/e\.key === "Escape"[^}]*onClose\(\)/);
  });
});
