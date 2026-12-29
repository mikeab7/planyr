/* Constraint #86, owner 2026-12-29: "I wanted to fix the formatting between the bump out and the rest of the building, but you've even eliminated the
 * column line." The seam has no wall and no shadow, but the column line stays, inked like every other interior column line. */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ElNode, bumpSeam, resolveElNeighbors } from "../src/workspaces/site-planner/components/elementRender.jsx";
import { dogEarGeom } from "../src/workspaces/site-planner/lib/dogEar.js";

const SIDES = ["top", "bottom", "left", "right"], ROTS = [0, 33, 90, 270, -1.5];
const host = (o = {}) => ({ id: "b", type: "building", z: 1, cx: 40, cy: -20, w: 600, h: 400, rot: 0, dock: "cross", noLabel: true, ...o });
const ear = (h, side, sign, z = 6) => { const de = { side, sign, along: 55, proj: 60 }; return { id: `${side}${sign}`, type: "building", z, dock: "none", noFit: true, noLabel: true, attachedTo: h.id, dogEar: de, ...dogEarGeom(h, de) }; };
const f2p = (p) => ({ x: p.x + 700, y: p.y + 500 });   // one pixel per foot
const draw = (els, settings = { showGrid: true, showDocks: false }) => {
  const nb = resolveElNeighbors(els, settings);
  return Object.fromEntries(els.map((el) => [el.id, renderToStaticMarkup(createElement("svg", null, createElement(ElNode, { el, f2p, isSel: false, tool: "select", settings, H: {}, nb: nb.get(el.id), dimHidden: true, roadNet: null, lf: null, editingCorners: false })))]));
};
const seams = (svg) => (svg.match(/<[^>]*data-testid="bump-seam-line"[^>]*>/g) || []);
const ink = (tag) => ["stroke", "stroke-width", "opacity"].map((k) => new RegExp(` ${k}="([^"]*)"`).exec(tag)[1]);

describe("bumpSeam", () => {
  it("runs along the building's own wall, exactly as wide as the opening, on every wall, corner and rotation", () => {
    for (const rot of ROTS) for (const side of SIDES) for (const sign of [-1, 1]) {
      const h = host({ rot }), [a, b] = bumpSeam(h, ear(h, side, sign)), flat = side === "top" || side === "bottom", len = flat ? 600 : 400;
      const at = { top: 0, left: 0, bottom: 400, right: 600 }[side], want = sign < 0 ? [0, 55] : [len - 55, len];
      expect(flat ? [a.y, b.y] : [a.x, b.x]).toEqual([at, at]);
      expect(flat ? a.x : a.y).toBeCloseTo(want[0], 6); expect(flat ? b.x : b.y).toBeCloseTo(want[1], 6);
    }
  });
  it("stays on the wall for a bump-out in mid-wall or hanging past the corner", () => {
    const h = host(), e = ear(h, "top", -1);
    expect(bumpSeam(h, { ...e, cx: h.cx })).toEqual([{ x: 272.5, y: 0 }, { x: 327.5, y: 0 }]);
    expect(bumpSeam(h, { ...e, cx: h.cx - 300 })[0].x).toBe(0);
    expect(bumpSeam(h, { ...e, cx: h.cx - 900 })).toBeNull();
  });
});

describe("the column line at a bump-out", () => {
  it("one for each bump-out, inked like the interior column lines", () => {
    const h = host(), els = [h, ...["top", "bottom"].flatMap((s) => [ear(h, s, -1), ear(h, s, 1)])], svg = draw(els), lines = seams(svg.b);
    expect(lines).toHaveLength(4);
    const others = svg.b.match(/<line[^>]*>/g).filter((t) => !t.includes("bump-seam-line") && !t.includes("dasharray"));
    expect(others.length).toBeGreaterThan(0);
    for (const t of lines) expect(ink(t)).toEqual(ink(others[0]));
    expect(svg["top-1"]).not.toContain("bump-seam-line");   // drawn once
  });
  it("a bump-out that repaints itself over something draws the line again", () => {
    const h = host(), e = ear(h, "top", -1), over = { id: "lot", type: "parking", z: 4, cx: e.cx, cy: e.cy, w: 40, h: 40, rot: 0, noLabel: true };
    const svg = draw([h, e, over]);
    expect(svg[e.id]).toContain('data-bump-paint="raised"');
    expect(seams(svg[e.id])).toHaveLength(1);
    expect(ink(seams(svg[e.id])[0])).toEqual(ink(seams(svg.b)[0]));
  });
  it("goes away with the grid, and a plain building has none", () => {
    const h = host(), e = ear(h, "top", -1), over = { id: "lot", type: "parking", z: 4, cx: e.cx, cy: e.cy, w: 40, h: 40, rot: 0, noLabel: true };
    for (const showDocks of [true, false]) expect(Object.values(draw([h, e, over], { showGrid: false, showDocks })).join("")).not.toContain("bump-seam-line");
    expect(draw([h]).b).not.toContain("bump-seam-line");
  });
});
