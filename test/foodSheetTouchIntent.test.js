import { describe, it, expect } from "vitest";
import { stillATap, slopFor, CONTENT_SLOP_PX, GRAB_SLOP_PX } from "../src/workspaces/food/lib/sheetTouchIntent.js";
import { readFileSync } from "node:fs";

describe("sheet touch intent (#3136)", () => {
  it("a finger drift typical of a tap over the list is still a tap", () => {
    expect(stillATap(3, 9, false)).toBe(true);
    expect(stillATap(0, -10, false)).toBe(true);
  });
  it("a deliberate move over the list is not a tap", () => {
    expect(stillATap(0, CONTENT_SLOP_PX, false)).toBe(false);
  });
  it("the header / handle grab zone keeps the tight threshold", () => {
    expect(slopFor(true)).toBe(GRAB_SLOP_PX);
    expect(stillATap(0, 8, true)).toBe(false);
  });
  it("BottomSheet decides intent through it, not a literal slop", () => {
    const src = readFileSync("src/workspaces/food/components/BottomSheet.jsx", "utf8");
    expect(src).toMatch(/stillATap\(dx, dy, t\.grab\)/);
    expect(src).not.toMatch(/const SLOP = 6/);
  });
});
