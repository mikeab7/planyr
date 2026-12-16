// B2671392 — the right-click Link… row must open an address field, never be a dead row.
// source-scan: DocMenu is a React component with no node-side render harness; live-verified in the browser.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/workspaces/notes/components/DocMenu.jsx", "utf8");

describe("DocMenu Link row", () => {
  it("opens the inline field instead of only extending the mark", () => {
    expect(src).toMatch(/setLinkDraft\(""\)/);
    expect(src).toMatch(/data-testid="note-menu-link-input"/);
    expect(src).toMatch(/keepOpen: !editor\.isActive\("link"\)/);
  });
  it("no longer advertises Ctrl+K (that opens Go-to-a-note)", () => {
    expect(src).not.toMatch(/id: "link"[^\n]*accel/);
  });
});
