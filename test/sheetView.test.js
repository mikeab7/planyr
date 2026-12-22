/* The print screen's sheet zoom (owner 2026-12-21, "zoom in and out like I can in Bluebeam"). */
import { describe, it, expect } from "vitest";
import { pagePx, presetView, resizeView, settleView, sheetLimits, sheetPad, sheetWheelFactor, zoomSheet, SHEET_MAX_SCALE } from "../src/workspaces/site-planner/lib/sheetView.js";
import { panBy, screenToWorld } from "../src/shared/viewport/viewportTransform.js";

const PAGES = { letter: pagePx(11, 8.5), portrait: pagePx(8.5, 11), full: pagePx(36, 24) };
const BOXES = { laptop: { w: 1100, h: 760 }, short: { w: 1000, h: 400 }, phone: { w: 390, h: 330 } };
const cases = Object.entries(PAGES).flatMap(([p, page]) => Object.entries(BOXES).map(([b, box]) => [`${p} on ${b}`, page, box]));

describe.each(cases)("%s", (_, page, box) => {
  it("Fit page shows the whole sheet, centred", () => {
    const v = presetView("page", page, box), pad = sheetPad(box) - 1e-6;
    expect(v.tx).toBeGreaterThanOrEqual(pad); expect(v.ty).toBeGreaterThanOrEqual(pad);
    expect(v.tx * 2 + page.w * v.scale).toBeCloseTo(box.w); expect(v.ty * 2 + page.h * v.scale).toBeCloseTo(box.h);
  });
  it("zooming in from Fit page keeps the point under the cursor still, anywhere on the sheet", () => {
    for (const fx of [0, 0.3, 1]) for (const fy of [0, 0.7, 1]) {
      let v = presetView("page", page, box);
      const at = { x: v.tx + fx * page.w * v.scale, y: v.ty + fy * page.h * v.scale };
      for (let i = 0; i < 12; i++) v = zoomSheet(v, 1.12, at.x, at.y, page, box);
      const w = screenToWorld(v, at);
      expect(w.x).toBeCloseTo(fx * page.w, 3); expect(w.y).toBeCloseTo(fy * page.h, 3);
    }
  });
  it("zooming back out lands centred, with no jump on the last step", () => {
    const { fit } = sheetLimits(page, box);
    let v = zoomSheet(presetView("page", page, box), 3, 10, 10, page, box);
    v = settleView(panBy(v, 5000, -5000), page, box);
    let prev;
    while (v.scale > fit * 1.0001) { prev = v; v = zoomSheet(v, Math.max(1 / 1.02, fit / v.scale), box.w / 2, box.h / 2, page, box); }
    const home = presetView("page", page, box);
    expect(v.tx).toBeCloseTo(home.tx, 3); expect(v.ty).toBeCloseTo(home.ty, 3);
    expect(Math.abs(prev.tx - v.tx)).toBeLessThan(box.w * 0.05);
  });
  it("every edge can be reached and the sheet can never be lost", () => {
    const v = zoomSheet(presetView("page", page, box), 3, box.w / 2, box.h / 2, page, box);
    const a = settleView(panBy(v, 1e6, 1e6), page, box), z = settleView(panBy(v, -1e6, -1e6), page, box);
    expect(a.tx).toBeGreaterThanOrEqual(0); expect(a.ty).toBeGreaterThanOrEqual(0);
    expect(a.tx).toBeLessThan(box.w); expect(a.ty).toBeLessThan(box.h);
    expect(z.tx + page.w * z.scale).toBeLessThanOrEqual(box.w); expect(z.ty + page.h * z.scale).toBeLessThanOrEqual(box.h);
    expect(z.tx + page.w * z.scale).toBeGreaterThan(0);
  });
  it("limits hold; Fit width fills the width from the top edge; Actual size is true size", () => {
    expect(zoomSheet(presetView("page", page, box), 1e9, 0, 0, page, box).scale).toBe(SHEET_MAX_SCALE);
    expect(zoomSheet(presetView("page", page, box), 1e-9, 0, 0, page, box).scale).toBeCloseTo(sheetLimits(page, box).min);
    const w = presetView("width", page, box);
    expect(page.w * w.scale).toBeCloseTo(box.w - 2 * sheetPad(box), 3); expect(w.ty).toBeGreaterThanOrEqual(0);
    expect(presetView("actual", page, box).scale).toBe(1);
  });
});

it("a window resize keeps the same spot in the middle", () => {
  const from = BOXES.laptop, to = { w: 800, h: 500 }, page = PAGES.full;
  const v = zoomSheet(presetView("page", page, from), 4, 500, 300, page, from);
  const a = screenToWorld(v, { x: from.w / 2, y: from.h / 2 }), b = screenToWorld(resizeView(v, page, from, to), { x: to.w / 2, y: to.h / 2 });
  expect(b.x).toBeCloseTo(a.x, 3); expect(b.y).toBeCloseTo(a.y, 3);
});

it("a mouse notch is the planner's own step, a trackpad pinch is not swallowed, and direction is right", () => {
  expect(sheetWheelFactor({ deltaY: -100 })).toBe(1.12);
  expect(sheetWheelFactor({ deltaY: -100, ctrlKey: true })).toBe(1.12);
  expect(sheetWheelFactor({ deltaY: -10, ctrlKey: true })).toBeCloseTo(1.105, 2);
  expect(sheetWheelFactor({ deltaY: 10, ctrlKey: true })).toBeLessThan(1);
  expect(sheetWheelFactor({ deltaY: 0, deltaX: 40 })).toBe(1);
});
