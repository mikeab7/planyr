// Schedule header Undo / Redo buttons: one history stack shared with Ctrl+Z / Ctrl+Y, bridged to the shell.
// source-scan: the Undo/Redo bridge is wiring between the iframe page and the shell header; a real-browser check drives the behaviour after deploy.
import { describe, it, expect } from "vitest";
import fs from "node:fs";

const main = fs.readFileSync("src/workspaces/scheduler/page/main.jsx", "utf8");
const bar = fs.readFileSync("src/workspaces/scheduler/components/ScheduleToolbar.jsx", "utf8");
const shell = fs.readFileSync("src/workspaces/scheduler/Scheduler.jsx", "utf8");
const bundle = fs.readFileSync("public/sequence/page.js", "utf8");

describe("Schedule Undo / Redo buttons", () => {
  it("Undo falls back to the saved versions once this visit's steps run out", () => {
    expect(main).toMatch(/history\.current\.length === 0\) \{ undoFromTrail\(\); return; \}/);
    expect(main).toMatch(/snapshotNow\(d1, "pre-undo"/);
    expect(main).toMatch(/trailAvailable\(\)/);
  });
  it("a view-state-only change (switching schedule / Grid-Gantt) is not an undo step", () => {
    expect(main).toMatch(/!coreChanged\(prevData\.current, data\)\) \{ prevData\.current = data; return; \}/);
  });
  it("keyboard and buttons share undoNow / redoNow (one implementation)", () => {
    expect(main).toMatch(/const undoNow = \(\) =>/);
    expect(main).toMatch(/const redoNow = \(\) =>/);
    expect(main).toMatch(/case "planar:undo": undoNow\(\)/);
    expect(main).toMatch(/case "planar:redo": redoNow\(\)/);
    expect((main.match(/undoNow\(\);/g) || []).length).toBeGreaterThanOrEqual(2); // key handler + bridge
  });
  it("reports canUndo / canRedo up the bridge and the header disables with them", () => {
    expect(main).toMatch(/canUndo: history\.current\.length > 0 \|\| trailAvailable\(\), canRedo: future\.current\.length > 0/);
    expect(bar).toMatch(/title="Undo \(Ctrl\+Z\)"/);
    expect(bar).toMatch(/title="Redo \(Ctrl\+Y\)"/);
    expect(bar).toMatch(/disabled=\{!canUndo\}/);
    expect(bar).toMatch(/disabled=\{!canRedo\}/);
  });
  it("the shell copies canUndo / canRedo out of the toolbar-state report (it whitelists fields)", () => {
    expect(shell).toMatch(/canUndo: !!m\.canUndo, canRedo: !!m\.canRedo/);
  });
  it("the committed page bundle is rebuilt with it", () => {
    expect(bundle).toContain('case "planar:undo"');
  });
});
