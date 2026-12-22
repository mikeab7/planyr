// Constraint #85 (owner pick "A · Name leads", 2026-12-22): capitals name over smaller facts, one letter size per plan, a small
// building drops lines and then moves its label outside, never onto another building; clear height is an opt-in.
import { describe, it, expect } from "vitest";
import { buildingLabelSizes, buildingLabelRows, buildingLabelSpec, buildingLabelPaint, bestInk, isDarkGround, longAxisDeg, rotatedExtent, leaderEnd, rowsHeight, FACT_K } from "../src/workspaces/site-planner/lib/buildingLabel.js";
import { layoutLabels, boxHitsRing, boxesOverlap } from "../src/workspaces/site-planner/lib/labelLayout.js";
import { DEFAULT_SETTINGS } from "../src/workspaces/site-planner/lib/plannerConstants.js";
import { parseColor } from "../src/workspaces/site-planner/lib/trailerLabelHalo.js";

const measure = (t, fs) => t.length * fs * 0.62;
const text = (over) => ({ name: "Building 1", sqft: "360,000 SF", size: "900′ × 400′", ...over });
const spec = (el, over = {}) => buildingLabelSpec({ el, text: text(over.text), ppf: over.ppf ?? 0.45, sheet: over.sheet, k: over.k, pxPerFt: over.pxPerFt ?? over.ppf ?? 0.45, measure });
const corners = (el, ppf) => {
  const q = ((el.rot || 0) * Math.PI) / 180, c = Math.cos(q), s = Math.sin(q);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = (i * el.w) / 2, y = (j * el.h) / 2; return { x: (el.cx + x * c - y * s) * ppf, y: (el.cy + x * s + y * c) * ppf }; });
};
const place = (els, { ppf = 0.45, obstacles = [], text: t } = {}) => {
  const items = els.map((el, i) => { const s = spec(el, { ppf, text: { name: `Building ${i + 1}`, ...t } }), b = rotatedExtent(el); return { id: el.id, cx: el.cx * ppf, cy: el.cy * ppf, ...s, halfW: (b.w / 2) * ppf, halfH: (b.h / 2) * ppf, importance: el.w * el.h, noLeader: s.far, hideOverflow: s.far, tidyOutside: true }; });
  return layoutLabels(items, { obstacles, bodies: els.map((el) => ({ id: el.id, ring: corners(el, ppf) })) });
};
const B = (id, cx, cy, w, h, rot = 0) => ({ id, cx, cy, w, h, rot });

describe("lines", () => {
  it("name in capitals, then square feet, then size; the name handed in is untouched", () => {
    const t = text();
    expect(buildingLabelRows(t).map((r) => r.t)).toEqual(["BUILDING 1", "360,000 SF", "900′ × 400′"]);
    expect(t.name).toBe("Building 1");
  });
  it("clear height is off by default, and rides on the size line when asked for", () => {
    expect(DEFAULT_SETTINGS.showClearHeight).toBe(false);
    expect(buildingLabelRows(text({ clear: null })).at(-1).t).toBe("900′ × 400′");
    expect(buildingLabelRows(text({ clear: 36 })).at(-1).t).toBe("900′ × 400′ · 36′ CLEAR");
    expect(buildingLabelRows(text({ clear: 36, split: true })).map((r) => r.t).slice(-2)).toEqual(["900′ × 400′", "36′ CLEAR"]);
    for (const clear of [NaN, 0, undefined]) expect(buildingLabelRows(text({ clear })).at(-1).t).toBe("900′ × 400′");
  });
  it("areas off drops the square feet; the floor elevation is the last line, so the first to go", () => {
    expect(buildingLabelRows(text({ sqft: null, ffe: "FFE 790.3" })).map((r) => r.t)).toEqual(["BUILDING 1", "900′ × 400′", "FFE 790.3"]);
  });
});

describe("one letter size per plan", () => {
  it("depends on the zoom only: a huge and a tiny building get the same letters", () => {
    for (const ppf of [0.12, 0.3, 0.6, 2]) {
      const sizes = [B("a", 0, 0, 1800, 900), B("b", 0, 0, 60, 40), B("c", 0, 0, 500, 120, 60)].map((el) => spec(el, { ppf }).rows);
      expect(new Set(sizes.map((r) => r[0].fs)).size).toBe(1);
      expect(new Set(sizes.flatMap((r) => r.slice(1).map((x) => x.fs))).size).toBeLessThanOrEqual(1);
    }
  });
  it("facts are smaller than the name, and a sheet framed far out keeps a readable name with its facts", () => {
    const s = buildingLabelSizes(0.02, true);
    expect(s.name).toBeGreaterThan(13);
    expect(s.showFacts).toBe(true);
    expect(s.fact).toBeCloseTo(s.name * FACT_K);
    expect(buildingLabelSizes(0.02, false).showFacts).toBe(false);
  });
  it("`k` only maps to canvas units: the same decisions at any screen zoom during an export", () => {
    const el = B("a", 0, 0, 420, 150);
    const a = spec(el, { sheet: true, ppf: 0.4, k: 1, pxPerFt: 0.4 }), b = spec(el, { sheet: true, ppf: 0.4, k: 5, pxPerFt: 2 });
    expect(b.lines).toEqual(a.lines);
    expect(b.fs).toBeCloseTo(a.fs * 5);
  });
});

describe("small, narrow and tilted buildings", () => {
  it("shrinking a building drops the size, then the square feet, then moves the whole label outside; growing it brings them back", () => {
    const at = (h) => spec(B("a", 0, 0, 500, h));
    const seen = [200, 100, 62, 20].map((h) => (at(h).outside ? "outside" : at(h).lines.length));
    expect(seen).toEqual([3, 2, 1, "outside"]);
    expect(at(20).lines).toHaveLength(3);
    expect([20, 62, 100, 200].map((h) => (at(h).outside ? "outside" : at(h).lines.length))).toEqual(["outside", 1, 2, 3]);
  });
  it("a tilted building's label stays level while it fits, otherwise runs along it, always upright", () => {
    expect(spec(B("a", 0, 0, 900, 700, 30)).rot).toBe(0);
    for (const [rot, want] of [[30, 30], [60, 60], [120, -60], [150, -30], [210, 30], [-45, -45], [330, -30]]) expect(spec(B("a", 0, 0, 500, 150, rot)).rot).toBe(want);
    for (let r = -360; r <= 360; r += 7) { const a = longAxisDeg({ w: 10, h: 5, rot: r }); expect(a).toBeGreaterThan(-90); expect(a).toBeLessThanOrEqual(90); }
    expect(spec(B("a", 0, 0, 150, 600)).rot).toBe(90);   // tall and narrow, not turned
    expect(spec(B("a", 0, 0, 900, 400, 3)).rot).toBe(0);
  });
  it("too narrow for size and clear height together: the clear height takes its own line", () => {
    const s = spec(B("a", 0, 0, 260, 300), { text: { clear: 36 } });
    expect(s.lines.slice(-2)).toEqual(["900′ × 400′", "36′ CLEAR"]);
  });
});

describe("placement", () => {
  it("centred on the building when it fits", () => {
    const p = place([B("a", 0, 0, 900, 400)]).get("a");
    expect([p.x, p.y, p.leader, p.lines.length]).toEqual([0, 0, null, 3]);
  });
  it("an acreage tag at the centre: the label slides inside the building instead of leaving it", () => {
    for (const rot of [0, 90, 35]) {
      const tag = { x: -40, y: -8, w: 80, h: 16 }, el = B("a", 0, 0, 900, 500, rot);
      const p = place([el], { obstacles: [tag] }).get("a");
      expect(p.leader).toBeNull();
      expect(boxesOverlap(p.box, tag)).toBe(false);
      expect(p.lines).toHaveLength(3);
    }
  });
  it("an outside label is level, points back at its building and never sits on another one", () => {
    const els = [B("t", 0, 0, 90, 60, 40), B("n", 0, -160, 400, 200), B("e", 260, 0, 300, 100)];
    const p = place(els).get("t");
    expect(p.leader).toEqual({ x: 0, y: 0 });
    expect(p.rot).toBe(0);
    for (const o of els.slice(1)) expect(boxHitsRing(p.box, corners(o, 0.45))).toBe(false);
  });
  it("hemmed in on every side, it waits for a closer zoom rather than naming the wrong building", () => {
    const els = [B("t", 0, 0, 40, 40), ...[[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].map(([x, y], i) => B(`n${i}`, x * 930, y * 930, 900, 900)), ];
    els.push(B("l", -260, 0, 430, 60), B("r", 260, 0, 430, 60), B("u", 0, -250, 60, 420), B("d", 0, 250, 60, 420));
    expect(place(els, { ppf: 0.12 }).has("t")).toBe(false);
  });
  it("boxHitsRing: area, not bounding box", () => {
    const tri = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }];
    expect(boxHitsRing({ x: 80, y: 80, w: 15, h: 15 }, tri)).toBe(false);
    expect(boxHitsRing({ x: 10, y: 10, w: 5, h: 5 }, tri)).toBe(true);
    expect(boxHitsRing({ x: -10, y: 40, w: 200, h: 5 }, tri)).toBe(true);
    expect(boxHitsRing({ x: -50, y: -50, w: 400, h: 400 }, tri)).toBe(true);
  });
  it("the line back stops at the side of the label that faces the building", () => {
    const at = { x: 0, y: 0, w: 100, h: 40, gap: 3 };
    expect(leaderEnd({ ...at, leader: { x: 10, y: 90 } })).toEqual({ x: 0, y: 23 });
    expect(leaderEnd({ ...at, leader: { x: 10, y: -90 } })).toEqual({ x: 0, y: -23 });
    expect(leaderEnd({ ...at, leader: { x: -200, y: 5 } })).toEqual({ x: -53, y: 0 });
  });
});

describe("ink and edging", () => {
  it("letters are edged in the fill the building really paints, in whichever ink reads better", () => {
    expect(buildingLabelPaint({ fill: "#1F3A5F" })).toMatchObject({ ink: "#ffffff", halo: "#1F3A5F" });
    expect(buildingLabelPaint({ fill: "#f3ece1", opacity: 0.8 })).toMatchObject({ ink: "#1a1a1a", halo: "#f3ece1", haloOpacity: 0.8 });
    expect(bestInk(parseColor("#8f8f8f"))).toBe("#1a1a1a");   // the mid grey that used to get white
    expect(bestInk(parseColor("#a33a2a"))).toBe("#ffffff");
  });
  it("outside, or no fill to speak of: the map label's casing, reversed on imagery", () => {
    for (const o of [{ fill: "#f3ece1", outside: true }, { fill: "none" }, { fill: "#8a1c1c", opacity: 0.2 }, { fill: undefined }]) {
      expect(buildingLabelPaint({ ...o, onAerial: true }).ink).toBe("#FFFFFF");
      expect(buildingLabelPaint({ ...o, onAerial: false })).toMatchObject({ ink: "#1a1a1a", halo: "#FFFFFF" });
    }
  });
  it("a dark canvas counts as a dark ground, paper does not", () => {
    expect([isDarkGround("#0f1216"), isDarkGround("#ffffff"), isDarkGround("nope")]).toEqual([true, false, false]);
  });
  it("rowsHeight follows each line's own size", () => {
    expect(rowsHeight([{ fs: 10 }, { fs: 5 }])).toBeCloseTo(19.8);
  });
});
