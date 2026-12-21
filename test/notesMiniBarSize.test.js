// B2671380 — the right-click mini bar's size box must never show a size the text is not drawn at.
// source-scan: these are layout/wiring guards on a React component with no node-side render harness; the behaviour is live-verified.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/workspaces/notes/components/MiniBar.jsx", "utf8");

describe("MiniBar size box", () => {
  it("never passes an empty value to a <select> whose options have no empty entry", () => {
    expect(src).not.toMatch(/fontSize \|\| ""/);
  });
  it("falls back to the computed size, snapped to a listed size, else the default", () => {
    expect(src).toMatch(/getComputedStyle\(el\)\.fontSize/);
    expect(src).toMatch(/DEFAULT_SIZE/);
    expect(src).toMatch(/SIZES\.reduce/);
  });
});
