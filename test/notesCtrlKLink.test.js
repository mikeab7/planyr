// Ctrl/⌘+K with text selected opens the link field (Word/Docs); with nothing selected it still jumps to a note.
// source-scan: wiring guard on React components with no node-side render harness; the behaviour is live-verified on planyr.io.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { requestNoteLink, textSelectedInNote, NOTE_LINK_EVENT } from "../src/workspaces/notes/lib/notesQuickOpen.js";

describe("Ctrl+K link request", () => {
  it("with no window the helpers decline", () => {
    expect(textSelectedInNote()).toBe(false);
    expect(requestNoteLink()).toBe(false);
  });
  it("is wired: key handler asks first, toolbar answers", () => {
    const notes = readFileSync("src/workspaces/notes/Notes.jsx", "utf8");
    expect(notes).toMatch(/textSelectedInNote\(\) && requestNoteLink\(\)/);
    const tb = readFileSync("src/workspaces/notes/components/NoteToolbar.jsx", "utf8");
    expect(tb).toContain("addEventListener(NOTE_LINK_EVENT");
    expect(tb).toMatch(/e\.detail\.handled = true/);
    expect(NOTE_LINK_EVENT).toBe("planyr:notes-link");
  });
});
