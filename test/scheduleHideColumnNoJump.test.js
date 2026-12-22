import { describe, it, expect } from "vitest";
import fs from "node:fs";
// Hiding a column must not scroll the Schedule grid sideways (Grand Port, 2026-12-22).
const src = fs.readFileSync("src/workspaces/scheduler/page/grid/GridView.jsx", "utf8");
describe("Schedule grid: hiding a column leaves the horizontal view alone", () => {
  it("reveals the selected column only on a real selection move, never a hide-forced snap", () => {
    expect(src).toMatch(/const snappedByHide = selMoved && prevSel\.id === selectedId && !colMasterIdxs\.includes\(prevSel\.col\)/);
    expect(src).toMatch(/if \(selMoved && !snappedByHide\) revealColKey\(allCols\[selectedColIdx\]\?\.k\)/);
    expect(src).not.toMatch(/\n    revealColKey\(allCols\[selectedColIdx\]\?\.k\);\n  \}, \[selectedId, selectedColIdx, tasks\]\)/);
  });
});
