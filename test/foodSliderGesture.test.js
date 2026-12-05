/* foodSliderGesture — the rating slider never clears or moves a rating on a vertical swipe (owner 2026-12-05: "I slide it and it
 * removes my rating"). Pure rules in lib/sliderGesture.js; the component commits nothing until the touch is known. */
// source-scan: guards that RatingSlider never regrows the revert-to-before touch path (a behaviour test needs a real touch pipeline: ui-audit/verify-food-slider-touch-stick.mjs).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { classifyTouch, grabOffset, valueForPointer, GESTURE_SLOP_PX } from "../src/workspaces/food/lib/sliderGesture.js";

const rect = { left: 0, width: 324 }; // 300 of travel + the 24-wide thumb
describe("classifyTouch", () => {
  it("waits inside the slop, then calls it by the dominant axis", () => {
    expect(classifyTouch(0, 0)).toBe("pending");
    expect(classifyTouch(GESTURE_SLOP_PX, GESTURE_SLOP_PX)).toBe("pending");
    expect(classifyTouch(30, 4)).toBe("drag");
    expect(classifyTouch(3, 40)).toBe("scroll");
    expect(classifyTouch(-40, 40)).toBe("drag");
  });
});
describe("grabOffset / valueForPointer", () => {
  it("a press on the thumb keeps it where it is; a press elsewhere jumps to the finger", () => {
    const centre = 12 + (5 - 1) / 9 * 300;
    expect(valueForPointer(centre + 6, rect, grabOffset(centre + 6, rect, 5))).toBe(5);
    expect(grabOffset(20, rect, 9)).toBe(0);
    expect(grabOffset(100, rect, null)).toBe(0);
    expect(valueForPointer(12, rect, 0)).toBe(1);
    expect(valueForPointer(312, rect, 0)).toBe(10);
  });
});
describe("RatingSlider commits only from a known gesture", () => {
  const src = readFileSync("src/workspaces/food/components/RatingSlider.jsx", "utf8");
  it("no revert-to-before path and no native-touch hooks", () => {
    expect(src).not.toMatch(/useScrollSafeSlider|onTouchStart|s\.before/);
    expect(src).toMatch(/onPointerCancel/);
  });
});
