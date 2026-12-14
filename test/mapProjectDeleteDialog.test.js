// source-scan: JSX wiring (focus, key handler, z-order, which primitive renders) cannot run in node; this repo has no component-render environment. Live check on planyr.io covers behaviour.
// B2671372 — the Map › Sites-row "Delete project…" confirmation goes through the shared Dialog
// primitive (Escape, focus trap, role=dialog), is titled like the row that opens it, and puts
// focus on Cancel so Enter can never delete.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");
const block = src.slice(src.indexOf("{confirmDel && ("), src.indexOf("</Dialog>", src.indexOf("{confirmDel && (")));

describe("Map project delete confirmation (B2671372)", () => {
  it("uses the shared Dialog primitive", () => {
    expect(src).toMatch(/import \{[^}]*\bDialog\b[^}]*\} from "\.\.\/\.\.\/shared\/ui\/controls\.jsx"/);
    expect(block).toMatch(/<Dialog onClose=\{\(\) => setConfirmDel\(null\)\}/);
  });
  it("says project, not site", () => {
    expect(block).toContain("Delete this project?");
    expect(src).not.toContain("Delete this site?");
  });
  it("focuses Cancel, never Delete, and uses the danger button", () => {
    expect(block).toMatch(/variant="secondary" autoFocus onClick=\{\(\) => setConfirmDel\(null\)\}>Cancel</);
    expect(block).not.toMatch(/variant="danger"[^>]*autoFocus/);
    expect(block).toMatch(/variant="danger"/);
    expect(block).not.toMatch(/#b91c1c/i);
  });
});
