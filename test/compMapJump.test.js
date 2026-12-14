import { describe, it, expect } from "vitest";
import { drawnCompsFor, compJumpNote, compJumpZoom } from "../src/shared/comps/lib/compMapJump.js";
import { compSelectedRingHtml, compMarkerSvg, compMarkerSize } from "../src/shared/comps/lib/compMarkerIcon.js";

const a = { id: "a", anchor: { lat: 29.7, lon: -95.1 } };
const b = { id: "b", anchor: { lat: 29.8, lon: -95.2 } };
const noPoint = { id: "n", anchor: null };

describe("drawnCompsFor", () => {
  it("draws the filtered list when nothing was jumped to", () => {
    expect(drawnCompsFor({ showCompsLayer: true, mapComps: [a], comps: [a, b], shownCompId: null })).toEqual([a]);
  });
  it("draws nothing with the layer off and no jump", () => {
    expect(drawnCompsFor({ showCompsLayer: false, mapComps: [a], comps: [a, b], shownCompId: null })).toEqual([]);
  });
  it("adds the jumped-to comp when a filter hides it", () => {
    expect(drawnCompsFor({ showCompsLayer: true, mapComps: [a], comps: [a, b], shownCompId: "b" })).toEqual([a, b]);
  });
  it("draws ONLY the jumped-to comp when the layer is off", () => {
    expect(drawnCompsFor({ showCompsLayer: false, mapComps: [a, b], comps: [a, b], shownCompId: "b" })).toEqual([b]);
  });
  it("never duplicates a comp that already shows", () => {
    expect(drawnCompsFor({ showCompsLayer: true, mapComps: [a, b], comps: [a, b], shownCompId: "a" })).toEqual([a, b]);
  });
  it("draws nothing extra for a comp with no point or an unknown id", () => {
    expect(drawnCompsFor({ showCompsLayer: false, mapComps: [], comps: [noPoint], shownCompId: "n" })).toEqual([]);
    expect(drawnCompsFor({ showCompsLayer: true, mapComps: [a], comps: [a], shownCompId: "zzz" })).toEqual([a]);
  });
});

describe("compJumpNote", () => {
  it("says nothing when the comp shows anyway, or nothing was jumped to", () => {
    expect(compJumpNote({ showCompsLayer: true, mapComps: [a], shownCompId: "a" })).toBe(null);
    expect(compJumpNote({ showCompsLayer: false, mapComps: [], shownCompId: null })).toBe(null);
  });
  it("names the layer when Comps are off (even if a filter would also hide it)", () => {
    expect(compJumpNote({ showCompsLayer: false, mapComps: [], shownCompId: "a" })).toBe("layer");
  });
  it("names the filter when the layer is on but the list leaves it out", () => {
    expect(compJumpNote({ showCompsLayer: true, mapComps: [b], shownCompId: "a" })).toBe("filter");
  });
});

describe("compJumpZoom", () => {
  it("zooms in to building level but never zooms back out", () => {
    expect(compJumpZoom(9)).toBe(17);
    expect(compJumpZoom(19)).toBe(19);
    expect(compJumpZoom(undefined)).toBe(17);
  });
});

describe("selected comp pin", () => {
  it("is the bigger marker, and its ring is centred on it", () => {
    expect(compMarkerSize(true).size).toEqual([17, 17]);
    expect(compMarkerSvg("lease", { selected: true })).toContain('width="17"');
    const html = compSelectedRingHtml(17);
    expect(html).toContain("data-comp-selected-ring");
    // 30px ring centred on an 17px marker: left = 8.5 - 15
    expect(html).toContain("left:-6.5px");
    expect(html).toContain("map-comp-ring-pulse");
  });
});

// V2671321 live check (2026-12-14): on a phone the open Layers panel hid the comp's pin after the
// jump. The phone branch now folds Layers too, as a TEMPORARY yield (never persisted), and
// "Back to record" restores it.
// source-scan: MapFinder pulls in Leaflet and has no component-render environment here; the live check V2671321 covers behaviour.
import { srcRead } from "./helpers/srcRead.js";
describe("phone jump folds the Layers panel without changing the saved setting", () => {
  const mf = srcRead("src/workspaces/site-planner/MapFinder.jsx");
  const start = mf.indexOf("const showCompOnMap = (comp) => {");
  const body = mf.slice(start, mf.indexOf("m.flyTo(", start));
  it("the narrow branch folds Layers through setLayersPanelOpen, not toggleLayersPanel", () => {
    expect(body).toMatch(/if \(narrow\) \{[\s\S]*setLayersPanelOpen\(/);
    expect(body).not.toMatch(/toggleLayersPanel\(|localStorage\.setItem/);
  });
  it("Back to record restores the Layers panel", () => {
    expect(mf).toMatch(/onClick=\{\(\) => \{ restoreLayersAfterCompJump\(\); setPanelTab\("comp"\); setSitesPanelOpen\(true\); \}\}/);
  });
});
