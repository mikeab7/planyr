import { beforeAll, describe, expect, it } from "vitest";

// The Schedule page reads React off the window (it is a plain script, not the app bundle).
let choose;
beforeAll(async () => {
  globalThis.React ??= (await import("react")).default;
  ({ chooseTodayFlag: choose } = await import("../src/workspaces/scheduler/page/gantt/todayFlag.js"));
});

const rowH = 24, size = { w: 34, h: 12 }, lineX = 500;
const view = { x0: 200, y0: 0, x1: 900, y1: 480 };          // 20 rows on screen
const row = (r, x0, x1) => ({ x0, x1, y0: r * rowH + 2, y1: r * rowH + 22 });
const ask = (boxes, o = {}) => choose({ lineX, size, rowH, view, boxes, ...o });
const rowOf = s => Math.floor(s.top / rowH);
const touches = (s, boxes) => {
  const x0 = s.side === "right" ? lineX : lineX + 2 - size.w, x1 = x0 + size.w;
  return boxes.some(b => b.x1 > x0 && b.x0 < x1 && b.y1 > s.top && b.y0 < s.top + size.h);
};

describe("TODAY tag placement", () => {
  it("stays on the first row when nothing is there", () => {
    expect(ask([])).toMatchObject({ side: "right" });
    expect(rowOf(ask([]))).toBe(0);
  });

  it("slides below a crowded top to the first row with open rows around it", () => {
    const busy = [...Array(8).keys()].map(r => row(r, 300, 540));
    const s = ask(busy);
    expect(touches(s, busy)).toBe(false);
    expect(rowOf(s)).toBe(9);                                // row 8 is clear but hugs row 7
  });

  it("uses the left of the line when only the left is open", () => {
    const busy = [...Array(20).keys()].map(r => row(r, 505, 800));
    const s = ask(busy);
    expect(s.side).toBe("left");
    expect(touches(s, busy)).toBe(false);
  });

  it("takes a single clear row when there is no open space", () => {
    const busy = [...Array(20).keys()].filter(r => r !== 13).map(r => row(r, 300, 800));
    const s = ask(busy);
    expect(rowOf(s)).toBe(13);
    expect(touches(s, busy)).toBe(false);
  });

  it("takes the least covered spot when every row is full, and never disappears", () => {
    const busy = [...Array(20).keys()].map(r => row(r, 300, r === 6 ? 505 : 800));
    expect(rowOf(ask(busy))).toBe(6);
  });

  it("is always wholly inside the visible area, wherever the chart is scrolled", () => {
    for (let y0 = 0; y0 < 300; y0 += 7) {
      const s = ask([], { view: { ...view, y0, y1: y0 + 200 } });
      expect(s.top).toBeGreaterThanOrEqual(y0);
      expect(s.top + size.h).toBeLessThanOrEqual(y0 + 200);
    }
  });

  it("flips left when the line is at the right edge of the pane", () => {
    expect(ask([], { view: { ...view, x1: 515 } }).side).toBe("left");
  });

  it("keeps its spot while that spot is still good, and leaves when it is not", () => {
    const prev = ask([row(0, 400, 600)]);
    expect(rowOf(prev)).toBeGreaterThan(0);
    expect(ask([], { prev })).toBe(prev);                                                   // row 0 freed up: no hop
    expect(rowOf(ask([row(rowOf(prev), 400, 600)], { prev }))).not.toBe(rowOf(prev));      // a bar moved onto it
    expect(ask([], { prev, view: { ...view, y0: 240, y1: 480 } }).top).toBeGreaterThan(240); // scrolled away
    expect(ask([], { prev, rowH: 30 }).rowH).toBe(30);                                      // rows resized
  });

  it("keeps the last spot when no row fits in view", () => {
    const prev = { top: 6, side: "right", rowH, tier: 0 };
    expect(ask([], { prev, view: { ...view, y1: 4 } })).toBe(prev);
  });
});
