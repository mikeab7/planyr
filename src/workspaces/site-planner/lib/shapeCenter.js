/* shapeCenter — the ONE answer to "where does a map icon sit on a piece of land" (owner ask 2026-12-16).
 *
 * Michael, on a map note sitting off its own lot: "the icon should be centered in like the center mass … it needs to
 * stay within the boundaries of the parcel and then also have a healthy margin away from the edges. And that margin
 * should probably be calculated based on the overall size of the parcel … it should be centered as much as it can
 * with those caveats."
 *
 * So the rule, for one parcel or several (an assembly), with save-and-except holes:
 *   1. the MARGIN scales with the land: MARGIN_FRACTION × the clearance of the pole of inaccessibility (the radius of
 *      the biggest circle that fits inside). A big fat tract gets a big margin, a skinny strip a small one, and the
 *      margin can always be met (the pole itself meets it).
 *   2. the TARGET is the area centroid ("center of mass") of all the land.
 *   3. the answer is the point CLOSEST to the centroid whose clearance from every edge is at least the margin. A
 *      convex lot answers its centroid exactly; an L, a notch or a bent strip answers the nearest well-inside spot
 *      instead of the notch, the neighbour's lot or an edge.
 * Several parcels (an assembly): the target is the WHOLE assembly's centroid, and the icon lands inside one of its lots
 * with the margin, never on the line between two lots (each lot's outline is drawn, so that would read as on an edge).
 *
 * Pure (no DOM/Leaflet), deterministic, memoised by content. Inputs are planner feet ({x,y}); `geoJsonCenterLatLon`
 * wraps it for a stored GeoJSON parcel geometry (a comp's or a map note's `parcelGeom`, lon/lat).
 * Unit-tested in test/shapeCenter.test.js.
 */
import { polylabel, polylabelWithHoles } from "./polylabel.js";
import { lngLatToFeet, feetToLatLngPair } from "./mapLock.js";
import { pointInRing as inRing, ringArea, distToSegment } from "./ringMath.js";

/** The icon keeps at least this fraction of the land's best possible clearance from every edge. */
export const MARGIN_FRACTION = 0.6;
const GRID = 48;            // coarse search grid along the long side of the bounding box
const CACHE_MAX = 512;
const cache = new Map();

function ringMoment(r) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j].x * r[i].y - r[i].x * r[j].y; a += f; cx += (r[j].x + r[i].x) * f; cy += (r[j].y + r[i].y) * f;
  }
  return { a: a / 2, mx: cx / 6, my: cy / 6 };
}
const okRing = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

/** Normalise input: an array of `{ outer, holes }` (or bare rings). Drops anything unusable. */
function normalise(polys) {
  const out = [];
  for (const p of polys || []) {
    const outer = Array.isArray(p) ? p : p && p.outer;
    if (!okRing(outer) || !(ringArea(outer) > 0)) continue;
    const holes = (Array.isArray(p) ? [] : (p.holes || [])).filter(okRing);
    out.push({ outer, holes });
  }
  return out;
}

const keyOf = (polys) => polys.map((p) => [p.outer, ...p.holes].map((r) => r.map((q) => `${q.x},${q.y}`).join(";")).join("/")).join("|");

/** The point (planner feet) an icon sits at on this land, or null when there is no usable ring. */
export function shapeCenter(polysIn) {
  const polys = normalise(polysIn);
  if (!polys.length) return null;
  const key = keyOf(polys);
  const hit = cache.get(key);
  if (hit) return hit;
  const out = compute(polys);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

function compute(polys) {
  const inside = (p) => polys.some((pl) => inRing(p, pl.outer) && !pl.holes.some((h) => inRing(p, h)));

  // Every lot line counts as an edge, including a line two lots of one assembly share: the map draws each lot's
  // outline, so an icon sitting on a shared line would read as sitting ON an edge, not inside the land.
  const edges = [];
  for (const pl of polys) for (const r of [pl.outer, ...pl.holes]) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[j].x !== r[i].x || r[j].y !== r[i].y) edges.push([r[j], r[i]]);
  }
  const clearance = (p) => {
    let d = Infinity; for (const [a, b] of edges) { const e = distToSegment(p, a, b); if (e < d) d = e; }
    return inside(p) ? d : -d;
  };

  // Target: the whole land's area centroid.
  let A = 0, MX = 0, MY = 0;
  for (const pl of polys) for (const [k, r] of [pl.outer, ...pl.holes].entries()) {
    const m = ringMoment(r); const s = Math.sign(m.a) * (k === 0 ? 1 : -1);
    A += Math.abs(m.a) * (k === 0 ? 1 : -1); MX += s * m.mx; MY += s * m.my;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pl of polys) for (const q of pl.outer) { if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x; if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y; }
  const c = A > 0 ? { x: MX / A, y: MY / A } : { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };

  // Best possible clearance: each parcel's pole, plus a coarse grid over the whole (seeds for the search below).
  const cand = [];
  for (const pl of polys) {
    const pole = pl.holes.length ? polylabelWithHoles(pl.outer, pl.holes) : polylabel(pl.outer);
    if (pole && Number.isFinite(pole.x)) cand.push({ x: pole.x, y: pole.y });
  }
  const w = maxX - minX, h = maxY - minY; const step = Math.max(w, h) / GRID;
  if (step > 0) for (let gx = minX + step / 2; gx < maxX; gx += step) for (let gy = minY + step / 2; gy < maxY; gy += step) cand.push({ x: gx, y: gy });
  const scored = cand.map((p) => ({ p, d: clearance(p) }));
  const best = scored.reduce((m, s) => (s.d > m.d ? s : m), { p: null, d: -Infinity });
  if (!best.p || !(best.d > 0)) return c;
  const margin = MARGIN_FRACTION * best.d;
  if (clearance(c) >= margin) return c;

  // Closest point to the centroid that keeps the margin: nearest feasible seed, then a shrinking-step descent.
  const d2 = (p) => (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
  let cur = null;
  for (const s of scored) if (s.d >= margin && (!cur || d2(s.p) < d2(cur))) cur = s.p;
  let st = step || best.d;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let it = 0; it < 200 && st > Math.max(0.05, best.d * 1e-3); it++) {
    let moved = false;
    // Try a straight step toward the centroid first, then the eight compass steps.
    const tx = c.x - cur.x, ty = c.y - cur.y, tl = Math.hypot(tx, ty);
    const tries = tl > 0 ? [[tx / tl, ty / tl], ...dirs] : dirs;
    for (const [ux, uy] of tries) {
      const n = { x: cur.x + ux * st, y: cur.y + uy * st };
      if (d2(n) < d2(cur) && clearance(n) >= margin) { cur = n; moved = true; break; }
    }
    if (!moved) st /= 2;
  }
  return { x: cur.x, y: cur.y };
}

/** GeoJSON Polygon / MultiPolygon (lon/lat) → `{lat, lon}` the icon sits at, or null when it carries no usable ring.
 * A GeoJSON polygon's first ring is its outline, the rest are holes. Memoised per geometry object. */
const geoCache = new WeakMap();
export function geoJsonCenterLatLon(geom) {
  if (!geom || typeof geom !== "object") return null;
  if (geoCache.has(geom)) return geoCache.get(geom);
  const polysLL = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : null;
  let out = null;
  if (Array.isArray(polysLL)) {
    let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
    for (const poly of polysLL) for (const ring of poly || []) for (const pt of ring || []) {
      const [lon, lat] = pt || [];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (lon < lonMin) lonMin = lon; if (lon > lonMax) lonMax = lon; if (lat < latMin) latMin = lat; if (lat > latMax) latMax = lat;
    }
    if (Number.isFinite(lonMin)) {
      const lon0 = (lonMin + lonMax) / 2, lat0 = (latMin + latMax) / 2;
      const toFt = (ring) => (ring || []).filter((pt) => Number.isFinite(pt?.[0]) && Number.isFinite(pt?.[1])).map(([lon, lat]) => lngLatToFeet(lon, lat, lon0, lat0));
      const polys = polysLL.map((poly) => ({ outer: toFt(poly?.[0]), holes: (poly || []).slice(1).map(toFt) }));
      const f = shapeCenter(polys);
      if (f) {
        const [lat, lon] = feetToLatLngPair(f, lat0, lon0);
        if (Number.isFinite(lat) && Number.isFinite(lon)) out = { lat, lon };
      }
    }
  }
  geoCache.set(geom, out);
  return out;
}

/** The point a parcel-anchored record (a comp or a map note) is DRAWN at: the land's center (above) when the anchor
 * carries the parcel's shape, otherwise the stored point. The stored lat/lon is never rewritten. */
export function anchorDisplayLatLon(anchor) {
  if (!anchor || typeof anchor.lat !== "number" || typeof anchor.lon !== "number") return null;
  if (anchor.kind === "parcel" && anchor.parcelGeom) {
    const c = geoJsonCenterLatLon(anchor.parcelGeom);
    if (c) return c;
  }
  return { lat: anchor.lat, lon: anchor.lon };
}

/** Leaflet-ready outlines for a parcel-anchored record: an array of polygons, each `[outer, ...holes]` as [lat, lng]
 * pairs. [] when the anchor carries no shape. */
export function anchorOutlineLatLngs(anchor) {
  const g = anchor && anchor.kind === "parcel" ? anchor.parcelGeom : null;
  const polys = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
  return (polys || []).map((poly) => (poly || []).map((ring) => (ring || []).filter((pt) => Number.isFinite(pt?.[0]) && Number.isFinite(pt?.[1])).map(([lon, lat]) => [lat, lon])).filter((r) => r.length >= 3))
    .filter((p) => p.length);
}
