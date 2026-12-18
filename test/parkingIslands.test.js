/* Parking islands (owner, 2026-12-16): MANUAL only — a field has islands only when its own `cfg.islands` says so. lib/parkingIslands.js + carStalls.
 * Adjacent cases: none/each kind, the ends switch, width, bigger and smaller fields, every rotation, the count/Yield/area agree, a road trim keeps them. */
import { describe, it, expect } from "vitest";
import { makeField, SETTINGS, netOf } from "./helpers/driveMatrix.js";
import { islandSpec, islandStarts, islandSlotSet, islandSpans, islandAreaOf } from "../src/workspaces/site-planner/lib/parkingIslands.js";
import { carStalls } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { stallFieldLayout } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";

const S = { stallW: 10, stallDepth: 20, aisle: 24, parkAngle: 90 };
const runsBetween = (n, slots) => { const out = []; let run = 0; for (let k = 0; k < n; k++) { if (slots.has(k)) { if (run) out.push(run); run = 0; } else run++; } if (run) out.push(run); return out; };

describe("islandSpec — nothing unless the field asks", () => {
  it("absent, unknown kind or a bad value ⇒ none", () => {
    expect(islandSpec({})).toBe(null);
    expect(islandSpec({ islands: null })).toBe(null);
    expect(islandSpec({ islands: { kind: "auto", value: 7 } })).toBe(null);
    expect(islandSpec({ islands: { kind: "spacing", value: "x" } })).toBe(null);
  });
  it("cleans width to 1..3 and ends defaults on", () => {
    expect(islandSpec({ islands: { kind: "spacing", value: 10, width: 9 } })).toEqual({ kind: "spacing", value: 10, ends: true, width: 3 });
    expect(islandSpec({ islands: { kind: "spacing", value: 10, ends: false } }).ends).toBe(false);
  });
});

describe("islandStarts", () => {
  it("spacing: no run between islands is longer than the box says, ends closed", () => {
    for (const n of [20, 37, 70, 71, 140]) for (const v of [5, 8, 12, 20]) {
      const slots = islandSlotSet(n, islandSpec({ islands: { kind: "spacing", value: v } }));
      expect(slots.has(0) && slots.has(n - 1)).toBe(true);
      for (const r of runsBetween(n, slots)) expect(r).toBeLessThanOrEqual(v);
    }
  });
  it("spacing without ends: no end islands, runs still capped", () => {
    const slots = islandSlotSet(70, islandSpec({ islands: { kind: "spacing", value: 12, ends: false } }));
    expect(slots.has(0) || slots.has(69)).toBe(false);
    for (const r of runsBetween(70, slots)) expect(r).toBeLessThanOrEqual(12);
  });
  it("perRow: exactly that many islands per row (ends included), evenly spaced", () => {
    const st = islandStarts(70, islandSpec({ islands: { kind: "perRow", value: 5 } }));
    expect(st.length).toBe(5);
    const runs = runsBetween(70, new Set(st));
    expect(Math.max(...runs) - Math.min(...runs)).toBeLessThanOrEqual(1);
  });
  it("never eats a whole row: every run keeps a stall, even for silly values", () => {
    for (const n of [1, 2, 3, 5, 9]) {
      const slots = islandSlotSet(n, islandSpec({ islands: { kind: "perRow", value: 50, width: 2 } }));
      expect(slots.size).toBeLessThan(n);
    }
  });
  it("width 2 makes two-stall islands; spans merge touching slots", () => {
    const slots = islandSlotSet(40, islandSpec({ islands: { kind: "spacing", value: 10, width: 2 } }));
    for (const sp of islandSpans(slots)) expect(sp.k1 - sp.k0 + 1).toBe(2);
  });
});

describe("carStalls applies the islands — the count, the area and the Yield read one answer", () => {
  it("no islands ⇒ byte-for-byte the old layout", () => {
    const a = carStalls(700, 236, S);
    expect(a.islands).toBeUndefined();
    expect(a.bands.every((b) => b.islands === undefined)).toBe(true);
    expect(a.count).toBe(490);
  });
  it("Goose Creek field, percent 3.5: islands ≥ 3.5% of the footprint and the count drops by exactly the island slots", () => {
    const L = carStalls(700, 236, { ...S, islands: { kind: "percent", value: 3.5 } });
    expect(islandAreaOf(L) / (700 * 236)).toBeGreaterThanOrEqual(0.035);
    expect(L.count).toBe(490 - L.islands.size * L.bands.length);
    expect(L.bands.every((b) => b.islands === L.islands)).toBe(true);
  });
  it("percent grows the island count as the field grows, shrinks it as it shrinks", () => {
    const n = (w) => carStalls(w, 236, { ...S, islands: { kind: "percent", value: 7 } }).islands.size;
    expect(n(1000)).toBeGreaterThan(n(700));
    expect(n(400)).toBeLessThan(n(700));
  });
  it("siteMetrics: stalls match carStalls and the parking paved area drops by the island area", () => {
    const base = makeField({ w: 700, h: 236, cx: 350, cy: 118 });
    const withI = { ...base, cfg: { islands: { kind: "spacing", value: 10 } } };
    const m0 = siteMetrics([base], [], [], S), m1 = siteMetrics([withI], [], [], S);
    const L = carStalls(700, 236, { ...S, ...withI.cfg });
    expect(m1.stalls).toBe(L.count);
    expect(m0.parkArea - m1.parkArea).toBeCloseTo(islandAreaOf(L), 6);
  });
  it("every rotation keeps the same count (the layout is in the field's own frame)", () => {
    const counts = [0, 45, 90, 200].map((rot) => siteMetrics([{ ...makeField({ w: 500, h: 120, cx: 250, cy: 60, rot }), cfg: { islands: { kind: "spacing", value: 8 } } }], [], [], SETTINGS).stalls);
    expect(new Set(counts).size).toBe(1);
  });
  it("angled stalls get islands too", () => {
    const L = carStalls(500, 130, { ...S, parkAngle: 60, islands: { kind: "spacing", value: 8 } });
    expect(L.islands.size).toBeGreaterThan(0);
  });
  it("removing the setting gives the full field back", () => {
    expect(carStalls(700, 236, { ...S, islands: undefined }).count).toBe(490);
  });
});

describe("a road-trimmed field keeps the owner's islands", () => {
  it("islands are planted, never counted as road-removed stalls, and the count agrees", async () => {
    const f = { ...makeField({ w: 470, h: 120, cx: 235, cy: 60 }), cfg: { islands: { kind: "spacing", value: 8 } } };
    const lay = stallFieldLayout(f, SETTINGS);
    expect(lay.cells.filter((c) => c.island).length).toBeGreaterThan(0);
    const { net } = await netOf([f]);
    expect(siteMetrics([f], [], [], SETTINGS).stalls).toBe(lay.count);
    expect(net.stallClips.get && net.stallClips.get("F")).toBeFalsy();
  });
});

describe("islandBlocks — back-to-back rows share one island", () => {
  it("a 7-row field (3 back-to-back pairs + 1 single row) draws 4 island bands per column, not 7", async () => {
    const { islandBlocks } = await import("../src/workspaces/site-planner/lib/parkingIslands.js");
    const L = carStalls(700, 236, { ...S, islands: { kind: "perRow", value: 3, ends: false } });
    expect(L.bands.length).toBe(7);
    const blocks = islandBlocks(L);
    expect(blocks.length).toBe(4 * 3);
    expect(blocks.filter((b) => b.rows === 2).length).toBe(3 * 3);
    for (const b of blocks.filter((b) => b.rows === 2)) expect(b.y1 - b.y0).toBeCloseTo(40, 6);
  });
  it("the aisle-first flip still pairs the back-to-back rows", async () => {
    const { islandBlocks } = await import("../src/workspaces/site-planner/lib/parkingIslands.js");
    const L = carStalls(700, 236, { ...S, flipDepth: true, islands: { kind: "perRow", value: 3, ends: false } });
    expect(islandBlocks(L).filter((b) => b.rows === 2).length).toBe(9);
  });
  it("no islands ⇒ no blocks", async () => {
    const { islandBlocks } = await import("../src/workspaces/site-planner/lib/parkingIslands.js");
    expect(islandBlocks(carStalls(700, 236, S))).toEqual([]);
  });
});
