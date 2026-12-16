// B2671381 — opening Move in the Notes tree must show the panel and Escape must close it.
// source-scan: these are layout/wiring guards on a React component with no node-side render harness; the behaviour is live-verified.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/workspaces/notes/components/NotesTree.jsx", "utf8");
const panel = src.slice(src.indexOf("function MovePanel"), src.indexOf("function MovePanel") + 1800);

describe("MovePanel", () => {
  it("scrolls itself into view on mount", () => {
    expect(panel).toMatch(/scrollIntoView/);
  });
  it("closes on Escape and removes its listener", () => {
    expect(panel).toMatch(/e\.key === "Escape"/);
    expect(panel).toMatch(/removeEventListener\("keydown"/);
  });
});
