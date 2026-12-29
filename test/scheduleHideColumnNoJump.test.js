import { describe, it, expect } from "vitest";
import fs from "node:fs";
// source-scan: the scroll behaviour itself is measured by the ui-audit probes named below; this only pins the wiring and the shipped bundle.
// Hiding a column must not scroll the Schedule grid sideways (Grand Port, 2026-12-22), while Undo/Redo,
// edits and keyboard moves still bring the selected cell's column into view. Behaviour was measured with
// ui-audit probes (old code: hiding Cost jumped the view; fixed build: it holds); this guards the wiring.
const src = fs.readFileSync("src/workspaces/scheduler/page/grid/GridView.jsx", "utf8");
describe("Schedule grid: hiding a column leaves the horizontal view alone", () => {
  it("skips the column reveal on a column-set change or a hide-forced snap, but not otherwise", () => {
    expect(src).toMatch(/const colsChanged = chasedColsRef\.current !== null && chasedColsRef\.current !== colsKey/);
    expect(src).toMatch(/const snappedByHide = selMoved && prevSel\.id === selectedId && !colMasterIdxs\.includes\(prevSel\.col\)/);
    expect(src).toMatch(/if \(!colsChanged && !snappedByHide\) revealColKey\(allCols\[selectedColIdx\]\?\.k\)/);
    expect(src).not.toMatch(/\n    revealColKey\(allCols\[selectedColIdx\]\?\.k\);\n  \}, \[selectedId, selectedColIdx, tasks\]\)/);
  });
  it("keeps the shipped bundle in step with the source", () => {
    expect(fs.readFileSync("public/sequence/page.js", "utf8")).toMatch(/colsChanged/);
  });
});
