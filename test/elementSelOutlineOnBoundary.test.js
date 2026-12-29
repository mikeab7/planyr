/* A selected thing wears POINTS and no outline (constraint #84, owner 2026-12-29 "Points only"), and they sit on its own
 * boundary, never on a second shape grown around it (constraint #69, B2671407). Where the points really land, for every
 * type, turned, after grow / shrink / undo: e2e/selection-outline-on-boundary.spec.js. This pins the source so an outline
 * cannot creep back in one of the places that used to draw its own. */
// source-scan: "no handle group draws an outline" is about code that must stay absent
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";

const src = plannerSource();
const body = (name) => {
  const at = src.indexOf(`const ${name} = (() => {`);
  expect(at, name).toBeGreaterThan(0);
  return src.slice(at, src.indexOf("})();", at));
};

describe("a selection has no outline", () => {
  it("no handle group draws a hollow blue shape", () => {
    for (const name of ["handleNodes", "markupHandles", "calloutHandles", "elPolyHandles"]) {
      expect(body(name), name).not.toMatch(/<(polygon|rect|path)\b[^>]*fill="none" stroke=\{SEL_BLUE\}/);
      expect(body(name), name).not.toMatch(/data-sel-outline/);
    }
    expect(src).not.toMatch(/elSelOutline|SEL_OUTLINE_GAP_PX|SEL_OUTLINE_W/);
  });
  it("selecting a drawn shape never thickens or re-traces its own line", () => {
    expect(src).not.toMatch(/strokeZoom\(isSel/);
    expect(src).not.toMatch(/isSel && <polygon points=\{ring\}/);
  });
  it("the element grips sit on the element's own corners", () => {
    expect(body("handleNodes")).toMatch(/const corners = elCorners\(el\)\.map\(f2p\)/);
  });
  it("the points paint under the real drag points, and a measurement's tint under its number", () => {
    const t = src.indexOf('{selHighlight("measure", "points")}'), h = src.indexOf("{handleNodes}"), n = src.indexOf('{selHighlight("measure", "tint")}');
    expect([n, t, h].every((i) => i > 0)).toBe(true);
    expect(n).toBeLessThan(t);
    expect(t).toBeLessThan(h);
  });
});
