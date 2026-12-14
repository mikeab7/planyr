// source-scan: the Find bar buttons need a live editor in a browser; the fix is a refocus call
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/* QA 2026-12-14: Replace / Replace all disable themselves when the last match is gone, which dropped focus to <body>
 * and made Ctrl+Z a no-op. Both buttons must hand focus back to the document. */
const src = readFileSync("src/workspaces/notes/components/NoteEditorBars.jsx", "utf8");

describe("Find and replace keeps Ctrl+Z reachable", () => {
  it("Replace all refocuses the document", () => {
    expect(src).toMatch(/const replaceAll = \(\) => \{[^}]*refocusDoc\(\)/);
  });
  it("the Replace button refocuses the document", () => {
    expect(src).toMatch(/data-testid="note-replace-one"[^>]*onClick=\{\(\) => \{ replaceOne\(\); refocusDoc\(\); \}\}/);
  });
});
