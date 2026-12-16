// source-scan: JSX wiring (focus, key handler, z-order, which primitive renders) cannot run in node; this repo has no component-render environment. Live check on planyr.io covers behaviour.
// B2671372 — the "Delete project" confirmation goes through the shared Dialog primitive (Escape, focus
// trap, role=dialog), is titled like the row that opens it, and puts focus on Cancel so Enter can never
// delete. 2026-12-14: the Map and the header now share ONE menu and ONE confirmation (ProjectMenu.jsx),
// so this guard reads that file.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/shared/ui/ProjectMenu.jsx", import.meta.url), "utf8");
const block = src.slice(src.indexOf("<Dialog onClose={onCancel}"), src.indexOf("</Dialog>"));
const map = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");

describe("project delete confirmation (B2671372, one shared dialog since 2026-12-14)", () => {
  it("uses the shared Dialog primitive, and the Map no longer hand-rolls one", () => {
    expect(src).toMatch(/import \{[^}]*\bDialog\b[^}]*\} from "\.\/controls\.jsx"/);
    expect(block).toMatch(/<Dialog onClose=\{onCancel\}/);
    expect(map).not.toMatch(/<Dialog\b/);
  });
  it("says project, not site", () => {
    expect(block).toContain("Delete this project?");
    expect(src).not.toContain("Delete this site?");
  });
  it("focuses Cancel, never Delete, and uses the danger button", () => {
    expect(block).toMatch(/variant="secondary" autoFocus onClick=\{onCancel\}/);
    expect(block).not.toMatch(/variant="danger"[^>]*autoFocus/);
    expect(block).toMatch(/variant="danger"/);
    expect(block).not.toMatch(/#b91c1c/i);
  });
});
