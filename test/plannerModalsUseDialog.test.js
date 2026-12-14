/* QA 2026-12-14 — "Version history" and the "Title reader & metes-and-bounds plotter" were hand-rolled
 * overlays: no role="dialog", no focus trap, and Escape did nothing (the only way out was Close or a
 * backdrop click). Every modal in the app goes through the shared <Dialog> (shared/ui/controls.jsx):
 * Escape closes, focus is trapped and restored, role="dialog" aria-modal. Source-scan guard. */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";

describe("planner modals use the shared Dialog", () => {
  const src = plannerSource();
  it("Version history is a Dialog with a label", () => {
    expect(src).toMatch(/<Dialog onClose=\{\(\) => setVersionsOpen\(false\)\} label="Version history"/);
  });
  it("Title reader is a Dialog with a label", () => {
    expect(src).toMatch(/<Dialog onClose=\{\(\) => setTitleOpen\(false\)\} label="Title reader/);
  });
  it("neither modal is a bare fixed-inset div any more", () => {
    expect(src).not.toMatch(/<div onClick=\{\(\) => set(Versions|Title)Open\(false\)\} style=\{\{ position: "fixed"/);
  });
});
