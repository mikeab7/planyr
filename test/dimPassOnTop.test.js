/* B2671424 ×2 — the red depth / width dimension paints in its OWN pass above every element, so a neighbour created later
 * (a truck court over the building, a trailer row past the court) can no longer cover half of an end slash.
 * B2671429 — a setback chip slides along its own edge off an element's name instead of covering it.
 * The live wiring (both halves of every slash on top, every rotation, zoom in/out, move + undo) is e2e dim-slash-on-top. */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ElNode, ElDimNode, resolveElNeighbors } from "../src/workspaces/site-planner/components/elementRender.jsx";
import { extractMarkupAnnotations } from "../src/workspaces/site-planner/lib/annotationExtract.js";
import { clearChipAnchor, CHIP_SLIDE_TS } from "../src/workspaces/site-planner/lib/setbackChips.js";
import { svgToFake } from "./fixtures/svgToFake.js";
import { plannerSource } from "./helpers/plannerSource.js";

const B = { id: "b1", type: "building", cx: 0, cy: 0, w: 600, h: 250, rot: 0, dock: "single", dockSide: "top" };
const C = { id: "c1", type: "paving", cx: 0, cy: -192.5, w: 600, h: 135, zd: 135, rot: 0, attachedTo: "b1", truckCourt: { side: "top" } };
const f2p = (p) => ({ x: p.x * 2 + 700, y: p.y * 2 + 400 });
const H = { startMoveEl() {}, onElDouble() {}, startDimMove() {}, onDimNumberDown() {}, onElContext() {} };
const settings = { showDims: true };
const node = (Comp, el, extra = {}) => {
  const nb = resolveElNeighbors([B, C], settings);
  return createElement(Comp, { el, f2p, isSel: false, tool: "select", settings, H, nb: nb.get(el.id), dimHidden: false, roadNet: null, lf: null, editingCorners: false, ...extra });
};
const svg = (...kids) => renderToStaticMarkup(createElement("svg", { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 1400 800" }, ...kids));

describe("the element dimension is its own pass", () => {
  it("the element's own group no longer carries its dimension; the pass does, with both end slashes", () => {
    const body = svg(node(ElNode, B));
    expect(body).not.toContain("data-el-dim");
    const dim = svg(node(ElDimNode, B));
    expect(dim).toContain('data-el-dim="1"');
    expect(dim).toContain('data-feature="el:b1"');
    expect((dim.match(/data-dim-tick/g) || []).length).toBe(2);
    expect(dim).toContain(">250′<");
  });

  it("rotates with its element and is gated exactly as before (Show dimensions off, suppressed, hand-drawn shape)", () => {
    expect(svg(node(ElDimNode, { ...B, rot: 30 }))).toContain("rotate(30 700 400)");
    expect(svg(node(ElDimNode, B, { settings: { showDims: false } }))).toBe(svg());
    expect(svg(node(ElDimNode, B, { dimHidden: true }))).toBe(svg());
    expect(svg(node(ElDimNode, { ...B, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }))).toBe(svg());
    expect(svg(node(ElDimNode, { ...B, noLabel: true }))).toBe(svg());
  });

  it("the editable PDF lifts each dimension on its own, above every element, and it never drags its element up the stack (B2671446)", () => {
    const clone = svgToFake(svg(node(ElNode, B), node(ElNode, C), node(ElDimNode, B), node(ElDimNode, C)));
    const r = extractMarkupAnnotations(clone, { markups: [], els: [B, C], f2p: (p) => p });
    const fams = r.descriptors.map((d) => `${d.family}:${d.id}`);
    expect(fams).toEqual(["building:b1", "element:c1", "dimension:b1", "dimension:c1"]);
    expect(r.descriptors.slice(2).map((d) => d.meta.subject)).toEqual(["Building dimension", "Truck court dimension"]);
    expect(r.flattened).toEqual([]);
  });

  it("a truck court with a dimension stays UNDER the trailer row drawn after it (B2671446), and the reverse order holds too", () => {
    const T = { id: "t1", type: "trailer", cx: 0, cy: -282.5, w: 600, h: 45, rot: 0, cfg: { trailerL: 45, trailerW: 12 } };
    const nb = resolveElNeighbors([B, C, T], settings);
    const n = (Comp, el) => createElement(Comp, { el, f2p, isSel: false, tool: "select", settings, H, nb: nb.get(el.id), dimHidden: false, roadNet: null, lf: null, editingCorners: false });
    const order = (...els) => extractMarkupAnnotations(svgToFake(svg(...els.map((e) => n(ElNode, e)), n(ElDimNode, B), n(ElDimNode, C))), { markups: [], els: [B, C, T], f2p: (p) => p }).descriptors.map((d) => `${d.family}:${d.id}`);
    expect(order(B, C, T)).toEqual(["building:b1", "element:c1", "element:t1", "dimension:b1", "dimension:c1"]);
    expect(order(T, C, B)).toEqual(["element:t1", "element:c1", "building:b1", "dimension:b1", "dimension:c1"]);
  });

  it("is mounted after the whole paint stack, lifted tier included", () => {
    const SP = plannerSource();
    const lifted = SP.indexOf("{elPaintItems.lifted.map(renderPaintItem)}");
    const pass = SP.indexOf("<ElDimNode key={`dim-${el.id}`}");
    expect(lifted).toBeGreaterThan(0);
    expect(pass).toBeGreaterThan(lifted);
  });
});

describe("a setback chip slides off an element's name", () => {
  const along = (t) => ({ x: 100 + 400 * t, y: 50 }); // a horizontal edge, 400 px long
  const W = 30, Hh = 16;
  it("stays at the middle of its edge when nothing is there", () => {
    expect(clearChipAnchor(along, W, Hh, [])).toEqual({ x: 300, y: 50 });
    expect(clearChipAnchor(along, W, Hh, [{ x: 0, y: 200, w: 50, h: 10 }])).toEqual({ x: 300, y: 50 });
  });
  it("moves along the edge to the nearest clear spot when a label covers the middle", () => {
    const label = { x: 230, y: 40, w: 100, h: 20 }; // "50′ Trailer Parking · 146 trailers" sitting on the middle
    const p = clearChipAnchor(along, W, Hh, [label]);
    expect(p.y).toBe(50);
    expect(p.x + W / 2 <= label.x || p.x - W / 2 >= label.x + label.w).toBe(true);
    expect(p.x).toBe(380); // the nearest clear slot (0.4, 0.6 and 0.3 still touch it), not the far end
  });
  it("stays at the middle when the whole edge is covered (never leaves its edge)", () => {
    expect(clearChipAnchor(along, W, Hh, [{ x: 0, y: 0, w: 1000, h: 100 }])).toEqual({ x: 300, y: 50 });
  });
  it("tries the middle first, then alternates outward", () => {
    expect(CHIP_SLIDE_TS[0]).toBe(0.5);
    for (let i = 1; i + 1 < CHIP_SLIDE_TS.length; i += 2) expect(CHIP_SLIDE_TS[i] + CHIP_SLIDE_TS[i + 1]).toBeCloseTo(1, 9);
  });
});
