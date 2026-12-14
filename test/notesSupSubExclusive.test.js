// source-scan: the toolbar buttons need a live Tiptap editor in a browser; the fix is two chained commands
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/* QA 2026-12-14: Superscript and Subscript were both applicable to the same text in the body (the title path already
 * cleared the other). Turning one on must turn the other off, like Word. */
const src = readFileSync("src/workspaces/notes/components/NoteToolbar.jsx", "utf8");

describe("Superscript and Subscript are mutually exclusive in the body", () => {
  it("each button clears the other mark first", () => {
    expect(src).toContain("chain().unsetSubscript().toggleSuperscript().run()");
    expect(src).toContain("chain().unsetSuperscript().toggleSubscript().run()");
  });
});
