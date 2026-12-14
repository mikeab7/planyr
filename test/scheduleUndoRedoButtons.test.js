// Schedule header Undo / Redo buttons: one history stack shared with Ctrl+Z / Ctrl+Y, bridged to the shell.
import { describe, it, expect } from "vitest";
import fs from "node:fs";

const main = fs.readFileSync("src/workspaces/scheduler/page/main.jsx", "utf8");
const bar = fs.readFileSync("src/workspaces/scheduler/components/ScheduleToolbar.jsx", "utf8");
const panel = fs.readFileSync("src/workspaces/scheduler/page/panels/ContactsHistory.jsx", "utf8");
const bundle = fs.readFileSync("public/sequence/page.js", "utf8");

describe("Schedule Undo / Redo buttons", () => {
  it("keyboard and buttons share undoNow / redoNow (one implementation)", () => {
    expect(main).toMatch(/const undoNow = \(\) =>/);
    expect(main).toMatch(/const redoNow = \(\) =>/);
    expect(main).toMatch(/case "planar:undo": undoNow\(\)/);
    expect(main).toMatch(/case "planar:redo": redoNow\(\)/);
    expect((main.match(/undoNow\(\);/g) || []).length).toBeGreaterThanOrEqual(2); // key handler + bridge
  });
  it("reports canUndo / canRedo up the bridge and the header disables with them", () => {
    expect(main).toMatch(/canUndo: history\.current\.length > 0, canRedo: future\.current\.length > 0/);
    expect(bar).toMatch(/title="Undo \(Ctrl\+Z\)"/);
    expect(bar).toMatch(/title="Redo \(Ctrl\+Y\)"/);
    expect(bar).toMatch(/disabled=\{!canUndo\}/);
    expect(bar).toMatch(/disabled=\{!canRedo\}/);
  });
  it("the committed page bundle is rebuilt with it", () => {
    expect(bundle).toContain('case "planar:undo"');
  });
});

describe("Version history lists per-schedule snapshots", () => {
  it("merges schedule:<id> rows with hs-v1 rows, newest first", () => {
    expect(main).toMatch(/like\("key", "schedule:%"\)/);
    expect(panel).toMatch(/scheduleIdOf/);
  });
});
