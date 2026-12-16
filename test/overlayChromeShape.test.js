import { describe, it, expect } from "vitest";
import { visibleChromePx } from "../src/shared/overlay/overlayPlacement.js";

describe("visibleChromePx — selection chrome follows the crop's real edges", () => {
  const base = { imgW: 1000, imgH: 800 };
  it("no crop / rect crop / switched-off poly: the box corners, knob above the top-edge midpoint", () => {
    expect(visibleChromePx(base).ring).toEqual([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }]);
    const r = visibleChromePx({ ...base, crop: { kind: "rect", x: 100, y: 50, w: 200, h: 100 } });
    expect(r.grips).toEqual(r.ring); expect(r.top).toEqual({ x: 200, y: 50 });
    const off = visibleChromePx({ ...base, crop: { kind: "poly", pts: [[0, 0], [10, 0], [5, 9]], off: true } });
    expect(off.ring).toHaveLength(4);
  });
  it("poly crop: ring is the polygon; grips are its vertices nearest the box corners; knob on the top vertex", () => {
    const pts = [[300, 100], [700, 160], [650, 500], [400, 700], [250, 450]];
    const c = visibleChromePx({ ...base, crop: { kind: "poly", pts } });
    expect(c.ring.map((p) => [p.x, p.y])).toEqual(pts);
    for (const g of c.grips) expect(pts.some(([x, y]) => x === g.x && y === g.y)).toBe(true);
    expect(c.top).toEqual({ x: 300, y: 100 });
  });
});
