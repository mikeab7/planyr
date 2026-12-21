// source-scan: the layer drives a real Leaflet map and DOM, which cannot run in node; behaviour was measured in a browser harness (see PR #3090).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Ghost-on-zoom: an <img> with no transform/size paints at its natural pixel size at the pane origin
// (big, opaque, bottom-left, then gone). The layer must stay hidden until it has a finite placement.
// Behaviour was measured in a real Leaflet map (unsolved layer: visible 3000px-wide before, hidden after).
const src = readFileSync("src/workspaces/site-planner/lib/rotatedImageLayer.js", "utf8");

describe("rotatedImageLayer never paints an unplaced image", () => {
  it("starts hidden and un-eased", () => {
    expect(src).toMatch(/img\.style\.visibility = "hidden";\s*\n\s*img\.style\.transition = "none";/);
  });
  it("hides when there is no size or corners", () => {
    expect(src).toMatch(/if \(!corners \|\| !imgW \|\| !imgH\) \{ img\.style\.visibility = "hidden"; return; \}/);
  });
  it("every transform write goes through the finite-matrix guard", () => {
    expect(src).not.toMatch(/img\.style\.transform = matrixFor/);
    expect(src.match(/writeTransform\(matrixFor/g)).toHaveLength(2);
  });
});

describe("rotatedImageLayer stays with the ground through a zoom (2026-12-18)", () => {
  it("ignores move/zoom rewrites while a zoom animation is in flight, so only the gesture's target drives the ease", () => {
    expect(src).toMatch(/const onMove = \(\) => \{ if \(map\._animatingZoom\) return;/);
    expect(src).toMatch(/map\.on\("move zoom viewreset", onMove\)/);
    expect(src).toMatch(/map\.off\("move zoom viewreset", onMove\)/);
  });
  it("starts the ease explicitly from what is on screen (Web Animations), cancelled when the zoom ends", () => {
    expect(src).toMatch(/img\.animate\(\[\{ transform: from \}/);
    expect(src).toMatch(/zoomAnim\.cancel\(\)/);
  });
});

// Measured frame by frame on the Map's real zoom stack: ui-audit/verify-siteplan-overlay-lockstep-zoom.mjs (before: up to 29 bad frames,
// ~960 px off; after: 0). Run it after any change to this layer or to shared/map/lockstepZoom.js.
describe("B2671395 ×2 — on the Map (lockstep zoom) the plan is moved by the lockstep loop, not by its own animation", () => {
  it("returns right after writing the target when the map runs the lockstep zoom, before any img.animate", () => {
    const i = src.indexOf("if (map.__lockstepZoom) return;");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(src.indexOf("img.animate("));
    expect(src.lastIndexOf("writeTransform(matrixFor((ll) => map._latLngToNewLayerPoint", i)).toBeGreaterThan(0);
  });
  it("the Map installs the lockstep zoom, and lockstep tweens matrix() transforms", () => {
    expect(readFileSync("src/workspaces/site-planner/MapFinder.jsx", "utf8")).toMatch(/lockstepZoomAnimation\(map\)/);
    expect(readFileSync("src/shared/map/lockstepZoom.js", "utf8")).toMatch(/if \(mm\) return \{ m: /);
  });
});
