import { describe, it, expect } from "vitest";
import { EDGE, fitPopup, placeMenuWithBar } from "../src/workspaces/scheduler/page/menus/menuFit.js";

// Owner report 2026-12-22: the Schedule row menu's format bar sat on the window's bottom edge and its color palettes opened
// off screen. The rule under test: whatever the click point or window, every box is inside the window, the menu and its bar
// never overlap, and a maxHeight appears only when something truly has to scroll.
const inside = (b, view) => b.left >= EDGE - 0.01 && b.top >= EDGE - 0.01 && b.left + b.w <= view.w - EDGE + 0.01 && b.top + b.h <= view.h - EDGE + 0.01;
const overlap = (a, b) => a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h;

const VIEWS = [{ w: 1400, h: 820 }, { w: 1120, h: 700 }, { w: 1000, h: 520 }, { w: 900, h: 360 }, { w: 640, h: 300 }, { w: 390, h: 740 }, { w: 390, h: 420 }];

describe("placeMenuWithBar", () => {
  const menu = { w: 224, h: 462 }, bar = { w: 244, h: 54 };
  it("keeps menu and bar on screen and apart for every click point in every window", () => {
    for (const view of VIEWS) for (let x = 0; x <= view.w; x += 45) for (let y = 0; y <= view.h; y += 23) {
      const p = placeMenuWithBar({ x, y, menu, bar, view });
      const m = { ...p.menu, w: menu.w, h: Math.min(menu.h, p.menu.maxHeight ?? Infinity) }, b = { ...p.bar, ...bar };
      const at = `${view.w}x${view.h} @${x},${y} ${JSON.stringify(p)}`;
      expect(inside(m, view), "menu " + at).toBe(true);
      expect(inside(b, view), "bar " + at).toBe(true);
      expect(overlap(m, b), "overlap " + at).toBe(false);
      expect(m.h, at).toBeGreaterThan(150);
      if (menu.h + bar.h + 6 <= view.h - 16) expect(p.menu.maxHeight, at).toBeUndefined();
    }
  });
  it("opens at the pointer with the bar just above when there is room", () => {
    const p = placeMenuWithBar({ x: 300, y: 200, menu, bar, view: VIEWS[0] });
    expect(p.menu).toMatchObject({ left: 300, top: 200 });
    expect(p.bar).toEqual({ left: 300, top: 140 });
  });
});

describe("fitPopup", () => {
  const anchor = (x, y, w = 60, h = 20) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
  it("a dropdown or a submenu of any size is on screen for every anchor", () => {
    for (const view of VIEWS) for (const size of [{ w: 214, h: 50 }, { w: 60, h: 220 }, { w: 230, h: 320 }]) for (const side of ["below", "beside"])
      for (let x = 0; x <= view.w - 60; x += 47) for (let y = 0; y <= view.h - 20; y += 23) {
        const r = anchor(x, y), p = fitPopup({ base: { left: r.left, top: r.bottom + 4 }, r, size, view, side });
        expect(inside({ ...p, w: size.w, h: Math.min(size.h, p.maxHeight ?? Infinity) }, view), `${side} ${JSON.stringify({ view, size, x, y, p })}`).toBe(true);
      }
  });
  it("flips above its button near the bottom, without covering it", () => {
    const r = anchor(400, 760), p = fitPopup({ base: { left: 400, top: 784 }, r, size: { w: 214, h: 50 }, view: VIEWS[0] });
    expect(p).toMatchObject({ above: true, top: 706, left: 400 });
  });
  it("a submenu opens right, or left at the right edge, touching its row", () => {
    const view = VIEWS[0], size = { w: 220, h: 200 };
    expect(fitPopup({ r: anchor(300, 300, 220), size, view, side: "beside" }).left).toBe(520);
    expect(fitPopup({ r: anchor(1172, 300, 220), size, view, side: "beside" }).left).toBe(952);
  });
});
