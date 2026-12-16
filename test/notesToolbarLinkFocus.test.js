// B2671393 — the toolbar link field must take focus once the popover is placed (it is hidden until measured).
// source-scan: wiring guard on a React component with no node-side render harness; the behaviour is live-verified.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/workspaces/notes/components/NoteToolbar.jsx", "utf8");

describe("toolbar link field focus", () => {
  it("usePopoverAnchor reports when the popover is placed", () => {
    expect(src).toMatch(/return \{ popRef, anchorStyle, placed: !!anchor \}/);
  });
  it("LinkControl focuses its input only after placement", () => {
    expect(src).toMatch(/open && placed && inputRef\.current\) inputRef\.current\.focus\(\); \}, \[open, placed\]/);
  });
});
