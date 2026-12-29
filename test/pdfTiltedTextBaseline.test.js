// 2026-12-22 (Michael, Chrome's PDF viewer at 100%): "the trailer parking label, like literally the letters aren't
// printed on the same horizontal line". Chrome's viewer (PDFium) snaps each FILLED glyph of tilted text to the pixel
// grid, so a label on a row a degree off level stepped letter to letter (reproduced with PDFium itself). Tilted text is
// now filled through its own outlines as a clip (7 Tr + a covering box), which every viewer paints as one shape.
import { describe, it, expect } from "vitest";
import { itemsToStream, textNeedsClipFill, textClipBox } from "../src/workspaces/site-planner/lib/pdfAnnotations.js";

const deg = (d) => (d * Math.PI) / 180;
const label = (ang, extra = {}) => ({
  t: "text", str: "50' Trailer Parking · 146 trailers", x: 100, y: 200, ang, size: 6.5, bold: true, italic: false,
  w: 120, helvW: 120, fill: { rgb: [0.1, 0.1, 0.1], a: 1 }, fillA: 1, halo: null, haloA: 1, ...extra,
});

describe("textNeedsClipFill", () => {
  it("tilted text (either way, slight or steep) fills through a clip", () => {
    for (const d of [0.5, 1.46, -1.46, -0.5, 45, -30, 88, 181.5, 359]) expect(textNeedsClipFill(deg(d))).toBe(true);
  });
  it("level and upright text keeps the plain fill", () => {
    for (const d of [0, 90, -90, 180, 270, 360]) expect(textNeedsClipFill(deg(d))).toBe(false);
    expect(textNeedsClipFill(NaN)).toBe(false);
    expect(textNeedsClipFill(undefined)).toBe(false);
  });
});

describe("textClipBox", () => {
  it("covers the run along its own angle, ascenders and descenders included", () => {
    const b = textClipBox(100, 200, deg(30), 120, 10);
    const c = Math.cos(deg(30)), s = Math.sin(deg(30));
    // the run's far baseline end and a cap-height point over its middle sit inside the box (in the text's own frame)
    const toLocal = ([px, py]) => [(px - 100) * c + (py - 200) * s, -(px - 100) * s + (py - 200) * c];
    const loc = b.map(toLocal), us = loc.map((q) => q[0]), vs = loc.map((q) => q[1]);
    expect(Math.min(...us)).toBeLessThan(0); expect(Math.max(...us)).toBeGreaterThan(120);
    expect(Math.min(...vs)).toBeLessThan(-0.25 * 10); expect(Math.max(...vs)).toBeGreaterThan(10);
  });
});

describe("itemsToStream", () => {
  it("a tilted label clips by its letters then fills the box; no glyph-by-glyph fill", () => {
    const { stream } = itemsToStream([label(deg(1.46))]);
    expect(stream).toMatch(/7 Tr/);
    expect(stream).not.toMatch(/\b0 Tr/);
    expect(stream).toMatch(/h f\n/);
    // clip lives inside its own q/Q so it cannot leak onto the next item
    const iq = stream.lastIndexOf("q\n", stream.indexOf("7 Tr")), iQ = stream.indexOf("\nQ", stream.indexOf("h f"));
    expect(iq).toBeGreaterThanOrEqual(0); expect(iQ).toBeGreaterThan(0);
  });
  it("a level or upright label keeps the plain fill", () => {
    for (const a of [0, deg(90)]) {
      const { stream } = itemsToStream([label(a)]);
      expect(stream).toMatch(/0 Tr/);
      expect(stream).not.toMatch(/7 Tr/);
    }
  });
  it("the halo still paints under the letters on a tilted label", () => {
    const { stream } = itemsToStream([label(deg(-1.46), { halo: { c: { rgb: [0.84, 0.85, 0.87], a: 1 }, w: 3.25, under: true } })]);
    expect(stream.indexOf("1 Tr")).toBeGreaterThan(-1);
    expect(stream.indexOf("1 Tr")).toBeLessThan(stream.indexOf("7 Tr"));
  });
});
