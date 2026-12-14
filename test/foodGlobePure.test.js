import { describe, it, expect } from "vitest";
import { leafletToGl, glToLeaflet, globeMinZoom, imageryTileSize } from "../src/shared/basemaps/glBasemap.js";
import { parseAerialUrl } from "../src/shared/basemaps/aerialProtocol.js";
import { createPinBuilder, resolveTap, pinLayerSpecs, PIN_SOURCE } from "../src/workspaces/food/lib/foodPins.js";
import { accuracyRadiusExpression, fixBounds } from "../src/shared/map/locateControlGL.js";

describe("Food globe — pure pieces", () => {
  it("zoom conversion round-trips and is the one +1 offset", () => {
    expect(leafletToGl(16)).toBe(15);
    expect(glToLeaflet(leafletToGl(12.3))).toBeCloseTo(12.3, 9);
  });
  it("the globe minimum zoom fits a bigger container no lower than a smaller one", () => {
    expect(globeMinZoom(390, 700)).toBeLessThanOrEqual(globeMinZoom(1400, 900));
    expect(Number.isFinite(globeMinZoom(1, 1))).toBe(true);
  });
  it("retina screens ask for the smaller tile size", () => {
    expect(imageryTileSize(3)).toBe(128);
    expect(imageryTileSize(1)).toBe(256);
  });
  it("aerial protocol URLs parse and junk is refused", () => {
    const ok = parseAerialUrl("planyr-aerial://esri/5/10/12");
    expect(ok).toBeTruthy();
    expect(parseAerialUrl("https://x.test/1/2/3")).toBeFalsy();
  });
  it("pin layers exist and a tap on empty space resolves to nothing", () => {
    expect(PIN_SOURCE).toBeTruthy();
    expect(pinLayerSpecs().length).toBeGreaterThan(0);
    expect(typeof createPinBuilder).toBe("function");
    expect(resolveTap([], [10, 10], false)).toBeFalsy();
  });
  it("locate helpers give a usable box and radius expression", () => {
    expect(fixBounds(29.7, -95.4, 30)).toBeTruthy();
    expect(accuracyRadiusExpression(30, 29.7)).toBeTruthy();
  });
});
