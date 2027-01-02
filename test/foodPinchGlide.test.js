/* The Food map's pinch feel: momentum after the lift, and a faster zoom-out far out. lib/pinchGlide.js. */
import { describe, it, expect } from "vitest";
import { BOOST, GLIDE, zoomOutRate, boostedTravel, releaseSpeed, planGlide, globeFloor } from "../src/workspaces/food/lib/pinchGlide.js";

describe("zoom-out boost", () => {
  it("is 1:1 at city scale and closer, grows steadily further out, and is capped", () => {
    expect(zoomOutRate(BOOST.near + 5)).toBe(1);
    expect(zoomOutRate(BOOST.near)).toBe(1);
    expect(zoomOutRate(BOOST.far)).toBeCloseTo(BOOST.max);
    expect(zoomOutRate(-3)).toBeCloseTo(BOOST.max);
    let prev = 1;
    for (let z = BOOST.near - 1; z >= BOOST.far; z--) { expect(zoomOutRate(z)).toBeGreaterThan(prev); prev = zoomOutRate(z); }
  });
  it("never touches zooming in, at any zoom", () => {
    for (const z of [0, 3, 8, 18]) for (const t of [0.1, 1, 2.5]) expect(boostedTravel(z, t)).toBe(t);
  });
  it("is unchanged near, larger far", () => {
    expect(boostedTravel(16, -1)).toBeCloseTo(-1);
    expect(boostedTravel(2, -1)).toBeCloseTo(-BOOST.max);
  });
  it("depends only on where the fingers are: closing then re-opening returns to the start, and it has no steps", () => {
    expect(boostedTravel(4, 0)).toBe(0);
    for (let t = -2; t < 0.5; t += 0.01) expect(Math.abs(boostedTravel(6, t + 0.01) - boostedTravel(6, t))).toBeLessThan(0.01 * BOOST.max + 1e-6);
  });
});

describe("speed at the lift", () => {
  const run = (speed, n = 12, dt = 8) => Array.from({ length: n }, (_, i) => ({ t: i * dt, z: speed * i * dt / 1000 }));
  it("measures a steady pinch both ways", () => {
    expect(releaseSpeed(run(6), 88)).toBeCloseTo(6);
    expect(releaseSpeed(run(-6), 88)).toBeCloseTo(-6);
  });
  it("a pause before the lift removes the speed", () => { expect(Math.abs(releaseSpeed(run(6), 88 + 400))).toBeLessThan(GLIDE.minSpeed); });
  it("one sample is no speed", () => { expect(releaseSpeed([{ t: 0, z: 0 }], 10)).toBe(0); });
});

describe("the glide", () => {
  const at = (speed, zoom = 8) => planGlide({ speed, zoom, minZoom: 1, maxZoom: 20 });
  it("a slow pinch does not glide; a fast one goes well over a level, the same both ways", () => {
    expect(at(0.5)).toBeNull(); expect(at(-0.5)).toBeNull(); expect(at(NaN)).toBeNull();
    expect(at(-8).zoom).toBeCloseTo(6); expect(at(8).zoom).toBeCloseTo(10);
  });
  it("is bounded however fast the fingers were", () => { expect(at(-500).zoom).toBeCloseTo(8 - GLIDE.maxSpeed * GLIDE.tau); });
  it("leaves at the speed of the fingers, only slows, and ends at rest", () => {
    const g = at(-6), pos = (ms) => 8 + (g.zoom - 8) * g.easing(ms / g.duration);
    expect((pos(1) - pos(0)) * 1000).toBeCloseTo(-6, 0);
    let prev = Infinity;
    for (let ms = 0; ms < g.duration - 20; ms += 20) { const step = Math.abs(pos(ms + 20) - pos(ms)); expect(step).toBeLessThan(prev); prev = step; }
    expect(g.easing(1)).toBe(1); expect(g.speedAt(g.duration)).toBeCloseTo(GLIDE.stopSpeed);
  });
  it("stops AT a limit, braking sooner, and does nothing when already there", () => {
    const g = at(-8, 1.5);
    expect(g.zoom).toBe(1); expect(g.duration).toBeLessThan(at(-8).duration);
    expect(((g.zoom - 1.5) * g.easing(1 / g.duration)) * 1000).toBeCloseTo(-8, 0);
    expect(at(-8, 1)).toBeNull(); expect(at(8, 20)).toBeNull();
  });
  it("never aims backwards when the map is already past the number it was given (the globe's floor drops with latitude)", () => {
    expect(at(-8, 0.8)).toBeNull(); expect(at(8, 20.5)).toBeNull();
    expect(at(8, 0.8).duration).toBeGreaterThan(0);
    expect(globeFloor(1, 0)).toBeCloseTo(1); expect(globeFloor(1, 60)).toBeCloseTo(0); expect(Number.isFinite(globeFloor(1, 90))).toBe(true);
  });
});
