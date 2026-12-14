// source-scan: reads the Schedule page source files (dialogs, Task Report, history panel) for hard-coded light-theme colours; the page is a standalone bundle that cannot run in node.
// source-scan (QA 2026-12-14, B2671369): the Schedule page's surfaces follow the theme, so text drawn on them may not use the
// light theme's hard-coded ink (#1f2328). In dark mode that ink is invisible: the Task Report "Task" column, the completion
// toast, and the completed-task / confirm / move-to dialogs all printed dark-on-dark.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const files = [
  "../src/workspaces/scheduler/page/dialogs/taskDialogs.jsx",
  "../src/workspaces/scheduler/page/taskReport/TaskReport.jsx",
  "../src/workspaces/scheduler/page/panels/ContactsHistory.jsx",
];
describe("Schedule text colours read the theme", () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    it(`${f.split("/").pop()} has no hard-coded light-theme ink or light-only panel fills`, () => {
      expect(src).not.toMatch(/color:\s*['"]?#1f2328/i);
      expect(src).not.toMatch(/background:\s*['"]#f9fafb['"]/i);
      expect(src).not.toMatch(/background:\s*['"]#fafbfc['"]/i);
    });
  }
  it("the Task Report project link uses the theme link colour", () => {
    const src = readFileSync(new URL(files[1], import.meta.url), "utf8");
    expect(src).toMatch(/color:"var\(--blue\)",fontSize:11\}\}>\{t\.projLabel/);
  });
});
