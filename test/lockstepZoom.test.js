import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mapFinderSource } from "./helpers/mapFinderSource.js";
import { readFileSync } from "node:fs";
import { cubicBezier, LEAFLET_ZOOM_EASE, parseTransform, tween, formatTransform, sameKind, lockstepZoomAnimation } from "../src/shared/map/lockstepZoom.js";

/* B2426464 ×3 — every layer of the Map view moves together through a zoom animation (one rAF loop), instead of each layer's CSS transition
 * starting whenever the compositor has rasterised it. Measured: a level revealed just before a fast trackpad zoom-out started late and was
 * drawn at its old size beside the rest of the map (ui-audit/measure-parcel-zoom-slide.mjs). These pin the maths and the hand-over to Leaflet. */

describe("the easing is the stylesheet's own", () => {
  it("cubic-bezier(0,0,0.25,1): ends pinned, monotonic, ease-out", () => {
    expect(LEAFLET_ZOOM_EASE(0)).toBe(0);
    expect(LEAFLET_ZOOM_EASE(1)).toBe(1);
    let prev = 0;
    for (let p = 0.05; p <= 1; p += 0.05) { const e = LEAFLET_ZOOM_EASE(p); expect(e).toBeGreaterThanOrEqual(prev); prev = e; }
    expect(LEAFLET_ZOOM_EASE(0.5)).toBeGreaterThan(0.75); // front-loaded, like the CSS curve
  });
  it("linear bezier is the identity", () => {
    const lin = cubicBezier(0.25, 0.25, 0.75, 0.75);
    for (const p of [0.1, 0.33, 0.8]) expect(lin(p)).toBeCloseTo(p, 4);
  });
});

describe("transforms", () => {
  it("parses Leaflet's translate3d + scale, and the browser's normalised read-back", () => {
    expect(parseTransform("translate3d(10px,-20.5px,0) scale(0.5)")).toEqual({ x: 10, y: -20.5, s: 0.5 });
    expect(parseTransform("translate3d(10px, -20.5px, 0px) scale(0.5)")).toEqual({ x: 10, y: -20.5, s: 0.5 });
    expect(parseTransform("translate3d(3px, 4px, 0px)")).toEqual({ x: 3, y: 4, s: 1 });
    expect(parseTransform("")).toEqual({ x: 0, y: 0, s: 1 });
  });
  it("tween is translate and scale each linear in the eased time", () => {
    expect(tween({ x: 0, y: 0, s: 1 }, { x: 100, y: -50, s: 0.5 }, 0.5)).toEqual({ x: 50, y: -25, s: 0.75 });
    expect(formatTransform({ x: 1, y: 2, s: 3 })).toBe("translate3d(1px,2px,0) scale(3)");
  });
});

describe("B2671395 ×2 — a matrix() layer (the Map's site-plan overlay) is tweened as a matrix, never as 'translate 0, scale 1'", () => {
  it("parses the plan's matrix, in its written and browser-normalised forms", () => {
    expect(parseTransform("matrix(0.354642,0.0410959,-0.0290771,0.5,120.5,-33)")).toEqual({ m: [0.354642, 0.0410959, -0.0290771, 0.5, 120.5, -33] });
    expect(parseTransform("matrix(0.354642, 0.0410959, -0.0290771, 0.5, 120.5, -33)")).toEqual({ m: [0.354642, 0.0410959, -0.0290771, 0.5, 120.5, -33] });
    expect(parseTransform("matrix(1e-5, 0, 0, 2.5e+1, 0, 0)").m).toEqual([1e-5, 0, 0, 25, 0, 0]);
  });
  it("the bug: a matrix must not read as the identity translate/scale", () => {
    const t = parseTransform("matrix(0.7, 0.08, -0.06, 0.7, 400, 300)");
    expect(t.x).toBeUndefined();
    expect(formatTransform(tween(t, parseTransform("matrix(1.4, 0.16, -0.12, 1.4, 500, 200)"), 0))).toBe("matrix(0.7,0.08,-0.06,0.7,400,300)");
  });
  it("tweens all six numbers linearly, ends pinned", () => {
    const a = parseTransform("matrix(1,0,0,1,0,0)"), b = parseTransform("matrix(2,0.2,-0.2,2,100,-50)");
    expect(tween(a, b, 0.5).m).toEqual([1.5, 0.1, -0.1, 1.5, 50, -25]);
    expect(tween(a, b, 1).m).toEqual(b.m);
  });
  it("a plan corner moves on the same straight line as a translate/scale level through a zoom (k·p + o)", () => {
    const k = 2, o = { x: 37, y: -11 };
    const A = [0.5, 0.1, -0.1, 0.5, 200, 120]; // plan at rest
    const B = [A[0] * k, A[1] * k, A[2] * k, A[3] * k, A[4] * k + o.x, A[5] * k + o.y]; // same plan, zoom target
    const L0 = { x: 10, y: 20, s: 1 }, L1 = { x: 10 * k + o.x, y: 20 * k + o.y, s: k }; // a tile level, same zoom
    for (const e of [0.2, 0.6, 0.9]) {
      const m = tween({ m: A }, { m: B }, e).m, l = tween(L0, L1, e);
      // the layer point p = (300, 150): through the plan (local q solved at rest) and through the level must land on the same screen spot
      const q = { x: 100, y: 50 }; const p0 = { x: A[0] * q.x + A[2] * q.y + A[4], y: A[1] * q.x + A[3] * q.y + A[5] };
      const viaPlan = { x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5] };
      const viaLevel = { x: l.x + l.s * ((p0.x - L0.x) / L0.s), y: l.y + l.s * ((p0.y - L0.y) / L0.s) };
      expect(viaPlan.x).toBeCloseTo(viaLevel.x, 6);
      expect(viaPlan.y).toBeCloseTo(viaLevel.y, 6);
    }
  });
  it("never tweens across kinds", () => {
    expect(sameKind(parseTransform("matrix(1,0,0,1,0,0)"), parseTransform("translate3d(1px,2px,0)"))).toBe(false);
    expect(sameKind(parseTransform("matrix(1,0,0,1,0,0)"), parseTransform("matrix(2,0,0,2,0,0)"))).toBe(true);
  });
});

describe("lockstepZoomAnimation — one loop moves every animated element; Leaflet gets them at their targets", () => {
  let rafs;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
    rafs = [];
    globalThis.requestAnimationFrame = (fn) => { rafs.push(fn); return rafs.length; };
    globalThis.cancelAnimationFrame = () => {};
  });
  afterEach(() => { vi.useRealTimers(); delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; });
  const frame = (ms) => { vi.advanceTimersByTime(ms); rafs.splice(0).forEach((f) => f()); };

  function fakeMap() {
    const mk = (t) => ({ style: { transform: t }, isConnected: true });
    const a = mk("translate3d(0px, 0px, 0px)"), b = mk("translate3d(10px, 10px, 0px) scale(2)");
    const doc = { getElementById: () => null, createElement: () => ({}), head: { appendChild() {} } };
    const container = { ownerDocument: doc, classList: { add() {}, remove() {} } };
    const map = {
      els: [a, b], ends: 0, seenAtEnd: null,
      _mapPane: { querySelectorAll: () => map.els },
      _layers: {}, getCenter: () => ({}), getZoom: () => 17,
      getContainer: () => container,
      _animateZoom(c, z, startAnim) { if (startAnim) { a.style.transform = "translate3d(-100px, -100px, 0px) scale(2)"; b.style.transform = "translate3d(-80px, -80px, 0px) scale(4)"; } },
      _onZoomTransitionEnd() { this.ends++; this.seenAtEnd = [a.style.transform, b.style.transform]; },
    };
    return { map, a, b };
  }

  it("holds each element where it was, then walks it to Leaflet's target with the eased curve", () => {
    const { map, a } = fakeMap();
    lockstepZoomAnimation(map);
    map._animateZoom(null, 18, true);
    expect(parseTransform(a.style.transform)).toEqual({ x: 0, y: 0, s: 1 }); // the frame before the animation
    frame(125);
    const mid = parseTransform(a.style.transform), e = LEAFLET_ZOOM_EASE(0.5);
    expect(mid.x).toBeCloseTo(-100 * e, 6);
    expect(mid.s).toBeCloseTo(1 + e, 6);
  });
  it("every element is at its target before Leaflet's end-of-zoom reset runs", () => {
    const { map } = fakeMap();
    lockstepZoomAnimation(map);
    map._animateZoom(null, 18, true);
    frame(60);
    map._onZoomTransitionEnd();
    expect(map.seenAtEnd).toEqual(["translate3d(-100px, -100px, 0px) scale(2)", "translate3d(-80px, -80px, 0px) scale(4)"]);
  });
  it("a tile LEVEL built inside 'zoomanim' starts where it would be at the zoom being left — never parked at its landing spot", () => {
    const { map } = fakeMap();
    const lvEl = { style: { transform: "" }, isConnected: true };
    const layer = {
      _levels: {},
      _setZoomTransform(level, c, z) { level.el.style.transform = z === 17 ? "translate3d(50px, 50px, 0px) scale(0.5)" : "translate3d(0px, 0px, 0px) scale(1)"; },
    };
    map._layers = { 1: layer };
    map.getCenter = () => ({}); map.zoomNow = 17; map.getZoom = () => map.zoomNow;
    const base = map._animateZoom;
    map._animateZoom = function (c, z, start) { base.call(this, c, z, start); layer._levels[18] = { el: lvEl, zoom: 18 }; map.els = [...map.els, lvEl]; layer._setZoomTransform(layer._levels[18], c, 18); map.zoomNow = 18; };
    lockstepZoomAnimation(map);
    map._animateZoom(null, 18, true);
    expect(parseTransform(lvEl.style.transform)).toEqual({ x: 50, y: 50, s: 0.5 }); // its start
    frame(125);
    const e = LEAFLET_ZOOM_EASE(0.5), mid = parseTransform(lvEl.style.transform);
    expect(mid.x).toBeCloseTo(50 - 50 * e, 6);
    expect(mid.s).toBeCloseTo(0.5 + 0.5 * e, 6);
    map._onZoomTransitionEnd();
    expect(lvEl.style.transform).toBe("translate3d(0px, 0px, 0px) scale(1)");
  });
  it("an element someone else repositions mid-zoom is theirs — the loop stops writing it", () => {
    const { map, a } = fakeMap();
    lockstepZoomAnimation(map);
    map._animateZoom(null, 18, true);
    frame(30);
    a.style.transform = "translate3d(5px, 5px, 0px)";
    frame(60);
    expect(a.style.transform).toBe("translate3d(5px, 5px, 0px)");
  });
  it("a pinch frame (no startAnim) passes straight through", () => {
    const { map, a } = fakeMap();
    lockstepZoomAnimation(map);
    map._animateZoom(null, 18, false);
    expect(a.style.transform).toBe("translate3d(0px, 0px, 0px)");
    expect(rafs.length).toBe(0);
  });
  it("detach restores Leaflet's own methods", () => {
    const { map } = fakeMap();
    const base = map._animateZoom;
    const off = lockstepZoomAnimation(map);
    expect(map._animateZoom).not.toBe(base);
    off();
    expect(map._animateZoom).toBe(base);
  });
  it("the Map view installs it", () => {
    expect(mapFinderSource()).toMatch(/lockstepZoomAnimation\(map\)/);
  });
});
