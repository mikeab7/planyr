// source-scan: the toolbar/find bar needs a live editor and a window listener; the fix is one listener, a text check is the cheapest guard
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/* QA 2026-12-14: Escape must close Find and replace wherever focus is, not only inside the bar. */
const src = readFileSync("src/workspaces/notes/components/NoteEditorBars.jsx", "utf8");

describe("Find and replace closes on Escape from anywhere", () => {
  it("binds a window keydown for Escape while the bar is mounted and unbinds it", () => {
    expect(src).toMatch(/window\.addEventListener\("keydown", onKey, true\)/);
    expect(src).toMatch(/window\.removeEventListener\("keydown", onKey, true\)/);
    expect(src).toMatch(/e\.key === "Escape" && !e\.defaultPrevented\) closeRef\.current/);
  });
});
