// Notes QA 2026-12-16 — (1) picking a callout tone closes the Insert menu like every other row; (2) a page name wider than the page shows an ellipsis.
// source-scan: wiring guards on React components with no node-side render harness; the behaviour is live-verified.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const toolbar = readFileSync("src/workspaces/notes/components/NoteToolbar.jsx", "utf8");
const editor = readFileSync("src/workspaces/notes/components/NoteEditor.jsx", "utf8");

describe("Insert menu callout row", () => {
  it("CalloutControl reports a pick so the menu can close", () => {
    const fn = toolbar.slice(toolbar.indexOf("function CalloutControl"), toolbar.indexOf("function CalloutControl") + 4200);
    expect(fn).toMatch(/onPicked/);
    expect(fn.match(/onPicked\?\.\(\)/g).length).toBeGreaterThanOrEqual(2);
  });
  it("the Insert menu closes itself when a tone is picked", () => {
    expect(toolbar).toMatch(/<CalloutControl[^>]*onPicked=\{\(\) => setOpen\(false\)\}/);
  });
});

describe("page title", () => {
  it("ellipsises a name wider than the page and offers the full name on hover", () => {
    const i = editor.indexOf('data-testid="note-title"');
    const block = editor.slice(i, i + 5000);
    expect(block).toMatch(/textOverflow: "ellipsis"/);
    expect(block).toMatch(/title=\{title && title\.length > 40/);
  });
});

describe("attachment chip", () => {
  it("keeps a readable stretch of the file name even in a narrow box", () => {
    const css = readFileSync("src/workspaces/notes/components/noteEditorCss.js", "utf8");
    expect(css).toMatch(/\.planyr-note-file-name \{ flex: 1 1 auto; min-width: 9em;/);
  });
});
