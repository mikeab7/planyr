// source-scan: the Insert menu renders only in a browser; the fix is a label prop
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/* QA 2026-12-14: the Insert menu's Callout row was icon-only while Divider/Quote/Code block/Toggle carry text. */
const src = readFileSync("src/workspaces/notes/components/NoteToolbar.jsx", "utf8");

describe("Insert menu Callout row", () => {
  it("shows a visible 'Callout' label", () => {
    expect(src).toMatch(/testid="nt-callout" label="Callout"/);
  });
});
