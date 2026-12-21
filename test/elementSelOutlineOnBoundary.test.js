/* B2671407 — a selected SITE ELEMENT is outlined on its own boundary, never on a ring grown outward
 * (the owner's "second rectangle"). The outward gap (B848720) is for MARKUPS only. The geometric
 * proof (outline vertices = corner-grip centres, every type, rotated, after grow/shrink/undo) is
 * e2e/selection-outline-on-boundary.spec.js; this pins the source so the gap can't creep back. */
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";

const src = plannerSource();
const body = (name) => {
  const at = src.indexOf(`const ${name} = (() => {`);
  expect(at, name).toBeGreaterThan(0);
  return src.slice(at, src.indexOf("})();", at));
};

describe("selection outline on the element's own boundary (B2671407)", () => {
  it("elSelOutline never grows the ring outward", () => {
    const b = body("elSelOutline");
    expect(b).not.toMatch(/outsetPolygon|outlineRing|SEL_OUTLINE_GAP_PX/);
    expect(b).toMatch(/elCorners\(el\)/);
  });
  it("the element grips sit on the same elCorners the outline uses", () => {
    expect(body("handleNodes")).toMatch(/const corners = elCorners\(el\)\.map\(f2p\)/);
  });
  it("markups keep the B848720 gap (their own user-coloured outline)", () => {
    expect(body("markupHandles")).toMatch(/SEL_OUTLINE_GAP_PX/);
  });
});

describe("paint order (B2671407)", () => {
  it("the element outline paints before (under) the element grips", () => {
    const o = src.indexOf("{elSelOutline}"), h = src.indexOf("{handleNodes}");
    expect(o).toBeGreaterThan(0);
    expect(o).toBeLessThan(h);
  });
});

describe("callouts and the outline weight (B2671407, owner 2026-12-16)", () => {
  it("the callout outline is its own box, not one grown around it", () => {
    const b = body("calloutHandles");
    expect(b).toMatch(/data-sel-outline="callout" x=\{bp\.x - w \/ 2\} y=\{bp\.y - h \/ 2\} width=\{w\} height=\{h\}/);
  });
  it("element and callout outlines use the one SEL_OUTLINE_W weight", () => {
    expect(body("elSelOutline")).toMatch(/strokeWidth=\{SEL_OUTLINE_W\}/);
    expect(body("elSelOutline")).not.toMatch(/strokeWidth=\{1(\.\d+)?\}/);
  });
});

