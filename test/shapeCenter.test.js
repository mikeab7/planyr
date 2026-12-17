import { describe, it, expect } from "vitest";
import { shapeCenter, geoJsonCenterLatLon, anchorDisplayLatLon, anchorOutlineLatLngs, MARGIN_FRACTION } from "../src/workspaces/site-planner/lib/shapeCenter.js";
import { polylabel, signedDist } from "../src/workspaces/site-planner/lib/polylabel.js";
import { lngLatToFeet, feetToLatLngPair } from "../src/workspaces/site-planner/lib/mapLock.js";

const P = (...xy) => xy.map(([x, y]) => ({ x, y }));
const centroid = (r) => { let a = 0, cx = 0, cy = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const f = r[j].x * r[i].y - r[i].x * r[j].y; a += f; cx += (r[j].x + r[i].x) * f; cy += (r[j].y + r[i].y) * f; } return { x: cx / (3 * a), y: cy / (3 * a) }; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const scale = (ring, k) => ring.map((p) => ({ x: p.x * k, y: p.y * k }));
// Wide top + a long tail down the east side: the area centroid falls in the empty notch.
const L = P([0, 0], [1000, 0], [1000, 1600], [800, 1600], [800, 300], [0, 300]);
// A triangle-ish wedge with a long thin arm (the bbox centre is outside it).
const WEDGE = P([0, 0], [2000, 0], [2000, 120], [300, 900], [0, 900]);

describe("shapeCenter — the icon sits as centred as it can, inside, with a size-scaled margin", () => {
  it("RED-PROOF premise: the L's centroid is OUTSIDE the land", () => {
    expect(signedDist(centroid(L), L)).toBeLessThan(0);
  });
  it("a convex lot answers its centroid exactly (the icon does not move)", () => {
    const r = P([0, 0], [400, 0], [400, 200], [0, 200]);
    const c = shapeCenter([r]);
    expect(c.x).toBeCloseTo(200, 6); expect(c.y).toBeCloseTo(100, 6);
  });
  it("odd shapes: inside, at least the margin from every edge, and nearer the centroid than the plain pole", () => {
    for (const ring of [L, WEDGE]) {
      const c = shapeCenter([ring]);
      const pole = polylabel(ring);
      const need = MARGIN_FRACTION * signedDist(pole, ring);
      expect(signedDist(c, ring)).toBeGreaterThanOrEqual(need * 0.98);
      expect(dist(c, centroid(ring))).toBeLessThanOrEqual(dist(pole, centroid(ring)) + 1e-6);
    }
  });
  it("the margin scales with the land: a tiny lot and a huge tract answer the same relative spot", () => {
    const small = shapeCenter([scale(L, 0.01)]);   // 10 ft wide
    const big = shapeCenter([scale(L, 50)]);       // ~9 miles wide
    const mid = shapeCenter([L]);
    expect(small.x / 0.01).toBeCloseTo(mid.x, -1); expect(small.y / 0.01).toBeCloseTo(mid.y, -1);
    expect(big.x / 50).toBeCloseTo(mid.x, -1); expect(big.y / 50).toBeCloseTo(mid.y, -1);
    expect(signedDist(small, scale(L, 0.01))).toBeGreaterThan(0);
    expect(signedDist(big, scale(L, 50))).toBeGreaterThan(0);
  });
  it("two touching lots: the icon sits next to the assembly's middle, inside ONE lot, clear of the shared line", () => {
    const west = P([0, 0], [500, 0], [500, 400], [0, 400]);
    const east = P([500, 0], [1000, 0], [1000, 400], [500, 400]);
    const c = shapeCenter([west, east]);
    const margin = MARGIN_FRACTION * 200;                    // each lot's pole clears 200 ft
    expect(Math.abs(c.x - 500)).toBeGreaterThanOrEqual(margin * 0.98);
    expect(Math.abs(c.x - 500)).toBeLessThanOrEqual(margin * 1.05); // as near the middle as the margin allows
    expect(c.y).toBeCloseTo(200, 0);
  });
  it("two lots far apart: the icon lands inside one of them with a margin, never in the gap", () => {
    const a = P([0, 0], [400, 0], [400, 400], [0, 400]);
    const b = P([3000, 0], [3300, 0], [3300, 300], [3000, 300]);
    const c = shapeCenter([a, b]);
    const inA = signedDist(c, a), inB = signedDist(c, b);
    expect(Math.max(inA, inB)).toBeGreaterThan(50);
  });
  it("never lands in a save-and-except hole", () => {
    const outer = P([0, 0], [400, 0], [400, 400], [0, 400]);
    const hole = P([50, 50], [350, 50], [350, 350], [50, 350]);
    const c = shapeCenter([{ outer, holes: [hole] }]);
    expect(signedDist(c, outer)).toBeGreaterThan(0);
    expect(signedDist(c, hole)).toBeLessThan(-10);
  });
  it("a thin sliver stays inside", () => {
    const s = P([0, 0], [2000, 30], [2000, 45], [0, 15]);
    expect(signedDist(shapeCenter([s]), s)).toBeGreaterThan(0);
  });
  it("nothing usable → null; memoised by content", () => {
    expect(shapeCenter([])).toBeNull();
    expect(shapeCenter([P([0, 0], [1, 1])])).toBeNull();
    expect(shapeCenter([L.map((p) => ({ ...p }))])).toBe(shapeCenter([L.map((p) => ({ ...p }))]));
  });
  it("a big, many-vertex parcel is quick", () => {
    const ring = []; for (let i = 0; i < 800; i++) { const t = (i / 800) * 2 * Math.PI; const r = 3000 + 900 * Math.sin(5 * t); ring.push({ x: r * Math.cos(t), y: r * Math.sin(t) }); }
    const t0 = performance.now(); shapeCenter([ring]); expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe("geoJsonCenterLatLon / anchorDisplayLatLon — a parcel-anchored comp or map note", () => {
  const lon0 = -95.9, lat0 = 29.8;
  const ftToLL = (ring) => ring.map((p) => { const [la, ln] = feetToLatLngPair(p, lat0, lon0); return [ln, la]; });
  const geomL = { type: "Polygon", coordinates: [ftToLL(L)] };
  it("the drawn point is inside the lot with a margin, not the stored bbox centre", () => {
    const c = geoJsonCenterLatLon(geomL);
    const back = lngLatToFeet(c.lon, c.lat, lon0, lat0);
    expect(signedDist(back, L)).toBeGreaterThan(50);
    // the stored anchor (bbox centre of the selection) is where the bug drew it
    const [sLat, sLon] = feetToLatLngPair({ x: 500, y: 800 }, lat0, lon0);
    const stored = { kind: "parcel", lat: sLat, lon: sLon, parcelGeom: geomL };
    expect(signedDist(lngLatToFeet(stored.lon, stored.lat, lon0, lat0), L)).toBeLessThan(0);
    const d = anchorDisplayLatLon(stored);
    expect(d.lat).toBeCloseTo(c.lat, 9); expect(d.lon).toBeCloseTo(c.lon, 9);
  });
  it("MultiPolygon: one icon for the assembly, inside a lot beside the middle; outlines come back per part as [lat, lng]", () => {
    const west = P([0, 0], [500, 0], [500, 400], [0, 400]), east = P([500, 0], [1000, 0], [1000, 400], [500, 400]);
    const g = { type: "MultiPolygon", coordinates: [[ftToLL(west)], [ftToLL(east)]] };
    const c = geoJsonCenterLatLon(g);
    const back = lngLatToFeet(c.lon, c.lat, lon0, lat0);
    expect(Math.abs(back.x - 500)).toBeGreaterThan(100); expect(Math.abs(back.x - 500)).toBeLessThan(130); expect(back.y).toBeCloseTo(200, 0);
    const o = anchorOutlineLatLngs({ kind: "parcel", parcelGeom: g });
    expect(o).toHaveLength(2); expect(o[0][0][0][0]).toBeCloseTo(lat0, 9); expect(o[0][0][0][1]).toBeCloseTo(lon0, 9);
  });
  it("a dropped pin, or a parcel anchor with no shape, draws at its stored point and has no outline", () => {
    expect(anchorDisplayLatLon({ kind: "pin", lat: 30, lon: -95 })).toEqual({ lat: 30, lon: -95 });
    expect(anchorDisplayLatLon({ kind: "parcel", lat: 30, lon: -95, parcelApn: "123" })).toEqual({ lat: 30, lon: -95 });
    expect(anchorOutlineLatLngs({ kind: "pin", lat: 30, lon: -95 })).toEqual([]);
    expect(anchorDisplayLatLon(null)).toBeNull();
  });
});
