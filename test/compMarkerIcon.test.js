import { describe, it, expect } from "vitest";
import {
  compMarkerColor, compMarkerSvg, compMarkerSize, compPinState, compPinLabel, PIN, PIN_LEGEND, PARTIAL_FILL_BAND,
} from "../src/shared/comps/lib/compMarkerIcon.js";

const ALL_TYPES = ["land", "building_sale", "lease", "under_construction", "available"];

describe("compMarkerIcon", () => {
  it("one teal for every building record; a sale and land each keep their own colour", () => {
    expect(compMarkerColor("lease")).toBe(PIN.building);
    expect(compMarkerColor("under_construction")).toBe(PIN.building);
    expect(compMarkerColor("available")).toBe(PIN.building);
    expect(new Set(["land", "building_sale", "lease"].map(compMarkerColor)).size).toBe(3);
  });

  it("falls back to a neutral color for an unknown type", () => {
    expect(compMarkerColor("nonsense")).toBe("#6b6b6b");
    expect(compPinState("nonsense").kind).toBe("other");
    expect(compMarkerSvg("nonsense")).toContain("<svg");
  });

  it("renders valid, non-empty SVG markup for every type", () => {
    for (const t of ALL_TYPES) {
      const svg = compMarkerSvg(t);
      expect(svg).toContain("<svg");
      expect(svg).toContain("data-pin-keyline");
    }
  });

  it("grows the marker when selected, and the anchor stays centered", () => {
    const rest = compMarkerSize(false);
    const sel = compMarkerSize(true);
    expect(sel.size[0]).toBeGreaterThan(rest.size[0]);
    expect(sel.anchor).toEqual([sel.size[0] / 2, sel.size[1] / 2]);
    expect(rest.anchor).toEqual([rest.size[0] / 2, rest.size[1] / 2]);
  });

  // B850016 (NEW-14): a soft blurred white glow used to fade into the aerial. Never again, in any state.
  it("never carries a blur filter: the white border is crisp, not a glow", () => {
    for (const selected of [false, true]) {
      for (const row of PIN_LEGEND) {
        const svg = compMarkerSvg(null, { selected, state: row.state });
        expect(svg).not.toContain("filter");
        expect(svg).not.toContain("drop-shadow");
      }
    }
  });

  // Owner, 2026-12-21: "they should be the same size as today's pins". B1628912 set 14 / 17.
  it("keeps the pin the size it has always been: 14 resting, 17 selected, one drawing scaled", () => {
    expect(compMarkerSize(false).size).toEqual([14, 14]);
    expect(compMarkerSize(true).size).toEqual([17, 17]);
    for (const row of PIN_LEGEND) {
      const rest = compMarkerSvg(null, { state: row.state });
      const sel = compMarkerSvg(null, { selected: true, state: row.state });
      expect(rest).toContain('width="14" height="14" viewBox="0 0 14 14"');
      expect(sel).toContain('width="17" height="17" viewBox="0 0 14 14"');
      // nothing is drawn outside the 14-unit box: every coordinate of every path stays inside it
      const nums = [...rest.matchAll(/ d="([^"]+)"/g)].flatMap((m) => m[1].match(/-?\d+(\.\d+)?/g).map(Number));
      expect(Math.min(...nums)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...nums)).toBeLessThanOrEqual(14);
    }
  });

  it("draws a solid white keyline behind every pin", () => {
    for (const row of PIN_LEGEND) {
      const key = compMarkerSvg(null, { state: row.state }).match(/<path data-pin-keyline="1"[^>]*\/>/)[0];
      expect(key).toContain('fill="#fff"');
      expect(Number(key.match(/stroke-width="([\d.]+)"/)[1]) / 2).toBeGreaterThanOrEqual(1.2);
    }
  });
});

describe("compPinState: what a record's pin shows (constraint #79)", () => {
  it("maps each record to its stage", () => {
    expect(compPinState({ compType: "lease" })).toEqual({ kind: "leased", fill: 1 });
    expect(compPinState({ compType: "building_sale" })).toEqual({ kind: "sold", fill: 1 });
    expect(compPinState({ compType: "land" })).toEqual({ kind: "land", fill: 1 });
    expect(compPinState({ compType: "under_construction", ucStatus: "planned" }).kind).toBe("proposed");
    expect(compPinState({ compType: "under_construction", ucStatus: "under_construction" }).kind).toBe("building");
    expect(compPinState({ compType: "under_construction", ucStatus: null }).kind).toBe("building");
    expect(compPinState({ compType: "under_construction", ucStatus: "delivered" }).kind).toBe("available");
    expect(compPinState({ compType: "available" }).kind).toBe("available");
  });

  it("the fill is ONLY how leased or pre-leased the building is", () => {
    expect(compPinState({ compType: "under_construction", ucPreleasedPct: 50 }).fill).toBe(0.5);
    expect(compPinState({ compType: "under_construction", ucPreleasedPct: 100 }).fill).toBe(1);
    expect(compPinState({ compType: "under_construction", ucPreleasedPct: null }).fill).toBe(0);
    expect(compPinState({ compType: "under_construction", ucPreleasedPct: "" }).fill).toBe(0);
    expect(compPinState({ compType: "under_construction", ucPreleasedPct: 250 }).fill).toBe(1);
    expect(compPinState({ compType: "under_construction", ucStatus: "planned", ucPreleasedPct: 40 }).fill).toBe(0.4);
    // available space: the share of the building that is NOT on the market, when both sizes are known
    expect(compPinState({ compType: "available", bldgSizeSf: 200000, leaseSizeSf: 50000 }).fill).toBe(0.75);
    expect(compPinState({ compType: "available", bldgSizeSf: 200000, leaseSizeSf: 200000 }).fill).toBe(0);
    expect(compPinState({ compType: "available", leaseSizeSf: 50000 }).fill).toBe(0); // building size unknown: nothing claimed
    expect(compPinState({ compType: "available", bldgSizeSf: 100, leaseSizeSf: 500 }).fill).toBe(0); // nonsense sizes: nothing claimed
  });

  it("a building going up wears the barricade rim at every fill level, and nothing else does", () => {
    for (const fill of [0, 0.5, 1]) {
      const svg = compMarkerSvg({ compType: "under_construction", ucStatus: "under_construction", ucPreleasedPct: fill * 100 });
      expect(svg).toContain("data-pin-barricade");
      expect(svg).toContain(PIN.tape);
      expect(svg).not.toContain("data-pin-proposed");
    }
    for (const row of PIN_LEGEND.filter((r) => r.state.kind !== "building")) {
      const svg = compMarkerSvg(null, { state: row.state });
      expect(svg).not.toContain("data-pin-barricade");
      expect(svg).not.toContain(PIN.tape);
    }
  });

  it("proposed is a DASHED outline; an empty one carries no teal fill", () => {
    const svg = compMarkerSvg({ compType: "under_construction", ucStatus: "planned" });
    expect(svg).toContain("data-pin-proposed");
    expect(svg).toContain("stroke-dasharray");
    expect(svg).not.toContain(`fill="${PIN.building}"`);
  });

  it("empty, part and full look different, and a sliver never reads as empty or full", () => {
    const at = (pct) => compMarkerSvg({ compType: "under_construction", ucPreleasedPct: pct });
    expect(at(0)).not.toContain(`fill="${PIN.building}"`);
    expect(at(50)).toContain(`fill="${PIN.building}"`);
    expect(new Set([at(0), at(50), at(100)]).size).toBe(3);
    // 3% and 25% draw the same (the low end of the band); 97% and 75% too; neither equals empty / full
    expect(at(3)).toBe(at(PARTIAL_FILL_BAND[0] * 100));
    expect(at(97)).toBe(at(PARTIAL_FILL_BAND[1] * 100));
    expect(at(3)).not.toBe(at(0));
    expect(at(97)).not.toBe(at(100));
  });

  it("a sale is a plain navy square with no fill meaning; land is a triangle", () => {
    const sale = compMarkerSvg({ compType: "building_sale" });
    expect(sale).toContain(PIN.sold);
    expect(sale).not.toContain(PIN.building);
    expect(compMarkerSvg({ compType: "land" })).toContain(PIN.land);
  });

  it("the legend covers every stage once, with plain labels", () => {
    const kinds = new Set(PIN_LEGEND.map((r) => r.state.kind));
    for (const k of ["proposed", "building", "available", "leased", "sold", "land"]) expect(kinds.has(k)).toBe(true);
    expect(new Set(PIN_LEGEND.map((r) => r.label)).size).toBe(PIN_LEGEND.length);
    expect(compPinLabel({ kind: "building", fill: 0.5 })).toBe("Under construction, 50% pre-leased");
    expect(compPinLabel({ kind: "building", fill: 1 })).toBe("Under construction, fully pre-leased");
    expect(compPinLabel({ kind: "available", fill: 0.5 })).toBe("Available, 50% leased");
    expect(compPinLabel({ kind: "proposed", fill: 0 })).toBe("Proposed");
  });
});
