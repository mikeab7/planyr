import { describe, it, expect } from "vitest";
import { isPlaceholderPixels, parentOf, MAX_LEVELS_UP } from "../src/shared/basemaps/placeholderFallback.js";

const flat = (r, g, b, n = 256, a = 255) => { const d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) d.set([r, g, b, a], i * 4); return d; };

describe("isPlaceholderPixels", () => {
  it("flags the flat neutral-grey 'Map data not yet available' tile", () => {
    expect(isPlaceholderPixels(flat(203, 203, 203))).toBe(true);
    const withText = flat(203, 203, 203); withText.set([240, 240, 240, 255], 40); // a few lighter text pixels
    expect(isPlaceholderPixels(withText)).toBe(true);
  });
  it("still flags it when the white text and corner specks (pure white) are in the sample (Bora Bora, iPhone)", () => {
    const d = flat(203, 203, 203, 4096);
    for (let i = 0; i < 4096; i += 14) d.set([255, 255, 255, 255], i * 4); // ~7% pure-white pixels
    d.set([255, 255, 255, 255], 0);
    expect(isPlaceholderPixels(d)).toBe(true);
  });
  it("does not flag grey with a big textured share (cloud/fog-like)", () => {
    const d = flat(203, 203, 203, 4096);
    for (let i = 0; i < 4096; i += 5) d.set([150, 150, 150, 255], i * 4); // 20% darker
    expect(isPlaceholderPixels(d)).toBe(false);
  });
  it("does not flag real imagery: ocean blue, vegetation, dark, snow-white, textured grey, transparent", () => {
    expect(isPlaceholderPixels(flat(20, 60, 110))).toBe(false);
    expect(isPlaceholderPixels(flat(70, 100, 50))).toBe(false);
    expect(isPlaceholderPixels(flat(40, 40, 40))).toBe(false);
    expect(isPlaceholderPixels(flat(252, 252, 252))).toBe(false);
    expect(isPlaceholderPixels(flat(203, 203, 203, 256, 0))).toBe(false);
    const tex = flat(200, 200, 200); for (let i = 0; i < 256; i += 2) tex.set([160, 160, 160, 255], i * 4);
    expect(isPlaceholderPixels(tex)).toBe(false);
  });
});

describe("parentOf", () => {
  it("maps a tile to the covering ancestor and its sub-square", () => {
    expect(parentOf(17, 5, 6, 1)).toEqual({ z: 16, x: 2, y: 3, sx: 0.5, sy: 0, size: 0.5 });
    expect(parentOf(17, 4, 7, 2)).toEqual({ z: 15, x: 1, y: 1, sx: 0, sy: 0.75, size: 0.25 });
  });
  it("is stable for a whole-number reach", () => { expect(MAX_LEVELS_UP).toBeGreaterThanOrEqual(4); });
});
