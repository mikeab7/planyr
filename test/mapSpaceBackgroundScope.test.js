import { describe, it, expect } from "vitest";
import fs from "node:fs";

// source-scan: CSS has no behaviour to run in vitest; the rule text is the contract.
// The dark "space" behind the Food globe must never leak onto the Site map's Leaflet-hosted MapLibre road-names layer
// (it painted the aerial near-black, 2026-12-14).
const css = fs.readFileSync("src/index.css", "utf8");
describe("maplibre map background scope", () => {
  it("no bare .maplibregl-map rule sets a background", () => {
    const bare = css.split("}").filter((b) => /(^|[\s,])\.maplibregl-map\s*\{/.test(b.trim() + "}") && /background/.test(b));
    expect(bare).toEqual([]);
  });
  it("space background is scoped to the Food globe host", () => {
    expect(css).toMatch(/\.food-globe-host\.maplibregl-map\s*\{\s*background:\s*var\(--map-space\)/);
  });
  it("Leaflet-hosted GL layer is forced transparent", () => {
    expect(css).toMatch(/\.leaflet-gl-layer\.maplibregl-map\s*\{\s*background:\s*transparent/);
  });
  it("Food map host carries the class", () => {
    expect(fs.readFileSync("src/workspaces/food/components/FoodMap.jsx", "utf8")).toMatch(/food-globe-host/);
  });
});
