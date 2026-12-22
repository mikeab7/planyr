/* ═══════════════════════════════════════════════════════════════════════════════════════════════
 * jurisdictionShare — HOW MUCH OF THIS SITE IS IN THAT JURISDICTION, BY AREA.
 *
 * ⛔ NEW-2 — A JURISDICTION SHARE IS AN AREA FRACTION ON THE REAL RING. VERTEX / POINT SAMPLING
 * IS NOT A SHARE, AND THE TWO DISAGREE BY ENOUGH TO CHANGE THE ANSWER.
 *
 * Measured on the owner's own sites (re-measured here 2026-08-12 against the published boundaries,
 * which is why this module exists rather than a comment):
 *   • Goose Creek, southern parcel `e1454746tcmstb` — **13 of 24 vertices (54%)** land inside
 *     Baytown's full-purpose polygons; the parcel is **96.7% inside them BY AREA**.
 *   • Grand Port, parcel `e1454605dvngtd` — **32 of 46 vertices (70%)** inside Baytown's
 *     limited-purpose annexation; **99.1% BY AREA**.
 * A vertex census measures how the SURVEYOR distributed vertices; it does not measure land. On a
 * ring whose vertices cluster along one basin edge it is not even a biased estimate — it is a
 * different quantity.
 *
 * THREE RULES THIS MODULE ENFORCES, all of them from the same 2026-08-12 measurement:
 *
 *  1. **HOLES ARE PART OF THE POLYGON.** Baytown's main body (OID 1368) carries **18 interior
 *     rings** — unincorporated islands inside the city. A containment test that reads only the
 *     outer ring reports land as in-city that is not. `esriPolygons` splits ESRI's flat `rings`
 *     array into outer/hole by orientation (ESRI publishes outers clockwise, holes
 *     counter-clockwise) and nests each hole under the outer that contains it; every area and
 *     every point test below subtracts them.
 *
 *  2. **THE TOLERANCE TRAVELS WITH THE ANSWER.** A share computed from geometry the server
 *     generalised is a claim about a smoothed boundary, not about the boundary. Every result
 *     carries the `toleranceM` it was computed at, and `shareConfidence` REFUSES to state a share
 *     once the smear could move it by more than `SHARE_MAX_UNCERTAINTY` — a bound computed from
 *     the geometry itself (see that function; the test is on the SHARE, not on a distance, and the
 *     first draft got that wrong in a way that refused exactly the split sites this item is about).
 *     The app asks for the boundary AS PUBLISHED, so in practice `toleranceM` is 0 and the guard is
 *     the thing that keeps a future generalised source honest.
 *
 *  3. **THE SUBJECT IS DISSOLVED FIRST.** The owner's Goose Creek plan carries seventeen active
 *     parcel records over the same ground — historic splits and duplicates that overlap. A share
 *     summed parcel by parcel double-counts that overlap: those records total **717.3 acres** and
 *     dissolve to **296.4 acres** of real land (Grand Port: five records, 414.8 acres, dissolving
 *     to 107.2). The whole-site share is therefore computed against the UNION of the active rings,
 *     the same dissolved footprint `siteAnalysis` screens against; per-parcel shares are reported
 *     separately and are never summed into it.
 *
 * Pure: no network, no DOM, no Leaflet. Geometry in lon/lat, projected to local metres about a
 * stated reference point (a site is a few km across, so a local equirectangular projection is
 * exact to well under the tolerances anything here reports).
 * ═══════════════════════════════════════════════════════════════════════════════════════════════ */

import ClipperLib from "clipper-lib";

import { pointInPairRing, distToSegmentXY } from "./ringMath.js";
/* Clipper is an INTEGER engine. Metres × 1000 = millimetres, which is four orders of magnitude
 * finer than any published boundary and still far inside the 2^53 integer range for a site. */
const SCALE = 1000;
export const SQM_PER_ACRE = 4046.8564224;

/* WGS84 metres per degree at a latitude (Snyder's series). Used only to project a few km of
 * ground into a local plane — never for a coordinate transform anything is stored in. */
export function metresPerDegree(lat) {
  const p = (lat * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p),
    lon: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p),
  };
}

/* Project a lon/lat ring into local metres about `ref` ([lon, lat]). */
export function toLocal(ring, ref) {
  const m = metresPerDegree(ref[1]);
  return ring.map(([lon, lat]) => [(lon - ref[0]) * m.lon, (lat - ref[1]) * m.lat]);
}

// Signed shoelace area of a ring, in the ring's own units. Positive = counter-clockwise.
export function signedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

// Even-odd point-in-ring. `ring` is [[x, y], …] in any consistent frame.
export const pointInRing = ([px, py], ring) => pointInPairRing(ring, px, py);

/* ⛔ RULE 1 — ESRI's `rings` is a FLAT array of outers AND holes, distinguished only by winding.
 * Returns [{ outer, holes: [] }, …]. A hole whose containing outer cannot be identified is kept
 * against the largest outer that contains its first vertex; one that is inside nothing is dropped
 * (a malformed publish) rather than silently promoted to land. */
export function esriPolygons(geometry) {
  const rings = (geometry && geometry.rings) || [];
  const outers = [], holes = [];
  for (const r of rings) {
    if (!r || r.length < 3) continue;
    (signedArea(r) < 0 ? outers : holes).push(r);
  }
  const polys = outers.map((outer) => ({ outer, holes: [] }));
  /* ⛔ Each outer's bbox and area are computed ONCE. The nesting below asks, for every hole, which outer contains it, and used to
   * run a full point-in-ring walk of every outer (and re-derive its area) per hole — H × O × V on a city like Baytown (18 holes,
   * thousands of vertices), the largest single step left in the share pass after the window clip (~25 ms in Node, ~46 ms in
   * Chrome). A bbox miss cannot contain the point, so skipping it changes no answer; the choice among containing outers is
   * still the smallest area, first one winning a tie, exactly as before. */
  const info = polys.map((p) => {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const [x, y] of p.outer) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
    return { minx, miny, maxx, maxy, area: Math.abs(signedArea(p.outer)) };
  });
  for (const h of holes) {
    let best = null, bestArea = Infinity;
    const [hx, hy] = h[0];
    for (let i = 0; i < polys.length; i++) {
      const b = info[i];
      if (hx < b.minx || hx > b.maxx || hy < b.miny || hy > b.maxy) continue;
      if (!pointInRing(h[0], polys[i].outer)) continue;
      if (b.area < bestArea) { best = polys[i]; bestArea = b.area; }
    }
    if (best) best.holes.push(h);
  }
  /* A layer that publishes everything counter-clockwise (no outer found at all) would otherwise
   * report zero area for every feature. Treat the rings as outers rather than as holes — a
   * silent zero is the one answer that reads as a confident "not in this jurisdiction". */
  if (!polys.length && holes.length) return holes.map((outer) => ({ outer, holes: [] }));
  return polys;
}

// A ring list (the app's own parcels) → the same polygon shape, each ring its own outer.
export const ringsAsPolygons = (rings) => (rings || []).filter((r) => r && r.length >= 3).map((outer) => ({ outer, holes: [] }));

/* Area of a polygon set in square metres, holes subtracted. `ref` anchors the projection. */
export function polygonAreaSqM(polys, ref) {
  let a = 0;
  for (const p of polys || []) {
    a += Math.abs(signedArea(toLocal(p.outer, ref)));
    for (const h of p.holes || []) a -= Math.abs(signedArea(toLocal(h, ref)));
  }
  return Math.max(0, a);
}

// ---- clipper plumbing -------------------------------------------------------------------------
const toPath = (ring, ref) => toLocal(ring, ref).map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const pathsArea = (paths) => {
  let a = 0;
  for (const path of paths) a += ClipperLib.Clipper.Area(path);
  return Math.abs(a) / (SCALE * SCALE);
};

/* ⛔ EACH POLYGON IS RESOLVED ON ITS OWN BEFORE ANY UNION, and the fill rules are not
 * interchangeable. A polygon's own holes are an EVEN-ODD fact (outer minus holes); a set of
 * polygons that OVERLAP is a NON-ZERO one. Resolving the whole set even-odd is the trap: the
 * owner's Grand Port plan carries the same 100-acre parcel THREE times (historic duplicates), and
 * even-odd cancels an odd overlap to nothing — it measured his 207-acre site at 0.0 acres. So:
 * per-polygon difference (even-odd) first, then one non-zero union of the results, whose
 * orientation clipper itself has already made consistent. */
export function normalizePolys(polys, ref) {
  const parts = [];
  for (const p of polys || []) {
    if (!p || !p.outer || p.outer.length < 3) continue;
    if (!(p.holes || []).length) { parts.push([toPath(p.outer, ref)]); continue; }
    const c = new ClipperLib.Clipper();
    c.AddPath(toPath(p.outer, ref), ClipperLib.PolyType.ptSubject, true);
    for (const h of p.holes) c.AddPath(toPath(h, ref), ClipperLib.PolyType.ptClip, true);
    const out = new ClipperLib.Paths();
    c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
    parts.push(out);
  }
  if (!parts.length) return new ClipperLib.Paths();
  const u = new ClipperLib.Clipper();
  for (const set of parts) u.AddPaths(set, ClipperLib.PolyType.ptSubject, true);
  const merged = new ClipperLib.Paths();
  u.Execute(ClipperLib.ClipType.ctUnion, merged, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return merged;
}

/* The UNION of a polygon set, as an area in square metres. This is the dissolved-footprint
 * primitive rule 3 needs — a site whose parcel records overlap must not be measured by summing
 * them. */
export function unionAreaSqM(polys, ref) {
  if (!polys || !polys.length) return 0;
  return pathsArea(normalizePolys(polys, ref));
}

/* `a` minus `b`, both already dissolved by `normalizePolys` (so they share one ref and one SCALE). Returns clipper paths in the same
 * form `normalizePolys` does, so the result drops straight into `areaShare`'s `clipNorm`. This is how an ETJ is NETTED against the
 * city limits that sit on top of it: an extraterritorial jurisdiction is, by definition, the ground OUTSIDE every city's limits
 * (Local Gov't Code ch. 42), so whatever part of a published ETJ polygon lies under a city's limits is not ETJ — it is the
 * publishers' two layers disagreeing, and the limits win. */
export function subtractNorm(a, b) {
  if (!a || !a.length) return new ClipperLib.Paths();
  if (!b || !b.length) return a;
  const c = new ClipperLib.Clipper();
  c.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/* ═══ B2472945 — THE SAME NETTING, RETURNED AS DRAWABLE RINGS ═══════════════════════════════════════════════════
 * `subtractNorm` answers an AREA question (the header's share pass). The drawn ETJ layer needs the GEOMETRY of "this ETJ polygon
 * minus every city's limits" back in lon/lat ESRI form, so the map and the header apply one rule to the same two layers.
 *
 * ⛔ SLIVERS ARE EXPECTED AND ARE REMOVED, NOT HIDDEN. An ETJ's edge IS a city's limit line, and the two layers are generalised
 * independently at the zoom tier (the server snaps each to `offsetDeg`), so after the subtraction a thin ribbon of "ETJ" remains
 * along every shared border — a long dashed line the data never contained. `minWidthM` opens the result (shrink by w/2, grow by
 * w/2): any part narrower than `minWidthM` goes, everything wider keeps its shape. Pass the tier's own generalisation distance.
 * Pure. */
export function netPolysToEsriRings(subjectPolys, clipPolys, ref, { minWidthM = 0 } = {}) {
  const subject = normalizePolys(subjectPolys, ref);
  if (!subject.length) return [];
  let diff = (clipPolys && clipPolys.length) ? subtractNorm(subject, normalizePolys(clipPolys, ref)) : subject;
  if (diff.length && minWidthM > 0) {
    const half = (minWidthM / 2) * SCALE;
    const shrunk = new ClipperLib.Paths();
    const o1 = new ClipperLib.ClipperOffset(2, SCALE / 20);
    o1.AddPaths(diff, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
    o1.Execute(shrunk, -half);
    diff = new ClipperLib.Paths();
    if (shrunk.length) {
      const o2 = new ClipperLib.ClipperOffset(2, SCALE / 20);
      o2.AddPaths(shrunk, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
      o2.Execute(diff, half);
    }
  }
  const m = metresPerDegree(ref[1]);
  const rings = [];
  for (const path of diff) {
    if (!path || path.length < 3) continue;
    const ring = path.map((pt) => [ref[0] + pt.X / SCALE / m.lon, ref[1] + pt.Y / SCALE / m.lat]);
    // ESRI: outer rings clockwise (negative signed area), holes counter-clockwise. Clipper's outers are CCW in its y-up frame.
    const isOuter = ClipperLib.Clipper.Orientation(path);
    const a = signedArea(ring);
    if (isOuter ? a > 0 : a < 0) ring.reverse();
    ring.push(ring[0].slice());
    rings.push(ring);
  }
  return rings;
}

/* Area (m²) of subject ∩ clip. Both sides are dissolved first, so overlapping subject parcels and
 * a jurisdiction published as several adjacent polygons both measure once. */
export function intersectionAreaSqM(subject, clipPolys, ref, clipNorm) {
  if (!subject || !subject.length || !clipPolys || !clipPolys.length) return 0;
  const clip = new ClipperLib.Clipper();
  clip.AddPaths(normalizePolys(subject, ref), ClipperLib.PolyType.ptSubject, true);
  /* `clipNorm` is `normalizePolys(clipPolys, ref)` computed ONCE by a caller that intersects the same jurisdiction with several
   * subjects (the whole site, then each parcel). Dissolving a city boundary is the expensive half of this call and its result
   * does not depend on the subject — doing it again per parcel was most of the cost of a share. */
  clip.AddPaths(clipNorm || normalizePolys(clipPolys, ref), ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  clip.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return pathsArea(out);
}

/* ═══ WINDOW CLIP — measure against the part of a jurisdiction that can matter, not the whole published polygon ═══
 *
 * ⛔ WHY (slow report 55807aa9). A city boundary is published whole — TxGIO's Baytown feature is 335 KB — and a share only ever
 * asks about the ground under the site. Dissolving the whole polygon (clipper's cost is in its vertex count) for every parcel
 * of every city on every plan open held the main thread for ~1 s. Cutting each ring to a window around the site first leaves
 * every area UNCHANGED (the site lies strictly inside the window, so nothing it touches is removed) and makes the polygon a
 * small fraction of its published size.
 *
 * The cut is Sutherland–Hodgman against an axis-aligned lon/lat rectangle. That is exact here because `toLocal` is linear in
 * lon/lat (a straight source edge stays straight), and rings are cut INDEPENDENTLY — outer and holes — which is correct for a
 * region defined as outer minus holes (the clip of a difference is the difference of the clips). A ring wholly outside is
 * dropped; one that swallows the window becomes the window. The artificial edges the cut creates lie ON the window boundary,
 * at least `padM` from the site, which is what keeps `distanceToBoundaryM` exact whenever it answers below `padM`. */
export function siteWindow(rings, padM) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const r of rings || []) for (const [x, y] of r || []) {
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
  }
  if (!Number.isFinite(minx)) return null;
  const m = metresPerDegree((miny + maxy) / 2);
  // 5% slack on the metre pad, and the longitude pad taken at the window's own latitude edge (cos shrinks poleward).
  const worst = metresPerDegree(Math.max(Math.abs(miny), Math.abs(maxy)));
  const padLat = (padM * 1.05) / m.lat, padLon = (padM * 1.05) / Math.min(m.lon, worst.lon);
  return { minx: minx - padLon, miny: miny - padLat, maxx: maxx + padLon, maxy: maxy + padLat, padM };
}

function clipRingEdge(pts, inside, cross) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) out.push(cross(a, b));
  }
  return out;
}
export function clipRingToWindow(ring, w) {
  let pts = ring;
  const atX = (x) => (a, b) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const atY = (y) => (a, b) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  pts = clipRingEdge(pts, (p) => p[0] >= w.minx, atX(w.minx)); if (pts.length < 3) return null;
  pts = clipRingEdge(pts, (p) => p[0] <= w.maxx, atX(w.maxx)); if (pts.length < 3) return null;
  pts = clipRingEdge(pts, (p) => p[1] >= w.miny, atY(w.miny)); if (pts.length < 3) return null;
  pts = clipRingEdge(pts, (p) => p[1] <= w.maxy, atY(w.maxy));
  return pts.length >= 3 ? pts : null;
}
/* A ring entirely inside the window is returned AS IS (same array), so a small jurisdiction costs nothing. */
const ringInside = (r, w) => { for (const [x, y] of r) if (x < w.minx || x > w.maxx || y < w.miny || y > w.maxy) return false; return true; };
export function clipPolysToWindow(polys, w) {
  if (!w) return polys;
  const out = [];
  for (const p of polys || []) {
    if (!p || !p.outer) continue;
    const outer = ringInside(p.outer, w) ? p.outer : clipRingToWindow(p.outer, w);
    if (!outer) continue;
    const holes = [];
    for (const h of p.holes || []) {
      const c = ringInside(h, w) ? h : clipRingToWindow(h, w);
      if (c) holes.push(c);
    }
    out.push({ outer, holes });
  }
  return out;
}

/* Shortest distance (metres) from any subject vertex to any boundary segment of the clip set.
 * This is the quantity rule 2 weighs the tolerance against: a smear of ±T can only change the
 * answer where the boundary is within T of the land being measured. */
const segsOf = (polys, ref) => {
  const segs = [];
  for (const p of polys || []) for (const r of [p.outer, ...(p.holes || [])]) {
    if (!r || r.length < 2) continue;
    const l = toLocal(r, ref);
    for (let i = 0; i < l.length; i++) segs.push([l[i], l[(i + 1) % l.length]]);
  }
  return segs;
};
const ptSegDist = (v, a, b) => distToSegmentXY(v[0], v[1], a[0], a[1], b[0], b[1]);
/* ⛔ SEGMENT TO SEGMENT, NOT VERTEX TO SEGMENT. A vertex-only sweep is not a distance between two
 * boundaries: where the OTHER side's vertex is the nearest point (a boundary corner poking at a
 * long straight lot line — exactly the shape of a strip annexation beside a rectangular tract) it
 * reports a distance that can be several times the real one. A fixture asserting "the nearest
 * limited-purpose polygon is ~37 m away, and does NOT touch" is only a fixture if that number is
 * the real gap, so both directions are swept. */
const segSegDist = (p1, p2, q1, q2) =>
  Math.min(ptSegDist(p1, q1, q2), ptSegDist(p2, q1, q2), ptSegDist(q1, p1, p2), ptSegDist(q2, p1, p2));

/* ⛔ SQUARED DISTANCES THROUGH THE INNER LOOP. This sweep is O(subject segments × boundary segments) and ran `Math.hypot` four times
 * per surviving pair (plus once per bbox reject); comparing squares and taking ONE square root at the end returns the same number to
 * floating-point rounding and is the difference between ~25 ms and a few ms on a windowed boundary (slow report 55807aa9). */
const ptSegDist2 = (v, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = v[0] - (a[0] + t * dx), ey = v[1] - (a[1] + t * dy);
  return ex * ex + ey * ey;
};
const segSegDist2 = (p1, p2, q1, q2) =>
  Math.min(ptSegDist2(p1, q1, q2), ptSegDist2(p2, q1, q2), ptSegDist2(q1, p1, p2), ptSegDist2(q2, p1, p2));

export function distanceToBoundaryM(subject, clipPolys, ref) {
  const A = segsOf(subject, ref), B = segsOf(clipPolys, ref);
  if (!A.length || !B.length) return Infinity;
  let best2 = Infinity;
  for (const [a1, a2] of A) {
    const axmin = Math.min(a1[0], a2[0]), axmax = Math.max(a1[0], a2[0]);
    const aymin = Math.min(a1[1], a2[1]), aymax = Math.max(a1[1], a2[1]);
    for (const [b1, b2] of B) {
      // bbox reject: if the boxes are already further apart than the best, the segments are too
      const dx = Math.max(0, Math.max(axmin - Math.max(b1[0], b2[0]), Math.min(b1[0], b2[0]) - axmax));
      const dy = Math.max(0, Math.max(aymin - Math.max(b1[1], b2[1]), Math.min(b1[1], b2[1]) - aymax));
      if (dx * dx + dy * dy >= best2) continue;
      const d2 = segSegDist2(a1, a2, b1, b2);
      if (d2 < best2) best2 = d2;
    }
  }
  return Math.sqrt(best2);
}

/* Total length (m) of clip boundary running within `band` metres of the subject — the only part
 * of the boundary a generalisation of that size could move across the land being measured. */
export function boundaryLengthNearM(subject, clipPolys, ref, band) {
  const A = segsOf(subject, ref), B = segsOf(clipPolys, ref);
  if (!A.length || !B.length) return 0;
  let len = 0;
  for (const [b1, b2] of B) {
    const l = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
    if (!l) continue;
    let near = false;
    for (const [a1, a2] of A) { if (segSegDist(a1, a2, b1, b2) <= band) { near = true; break; } }
    if (near) len += l;
  }
  return len;
}

/* ⛔ RULE 2 — WHEN A SHARE MAY BE STATED, and the test is on the SHARE, not on a distance.
 *
 * `toleranceM` is what the geometry was generalised at (0 = as published). The first draft of this
 * refused whenever the tolerance was a tenth of the DISTANCE to the boundary, which is wrong in
 * the commonest case of all: a boundary that runs THROUGH the site has distance zero, so that rule
 * refused every split site — the ones this whole item is about — while passing sites nowhere near
 * a line, where a share is trivially 0 or 1 and nobody needed a guard.
 *
 * The honest bound is the one the geometry gives: a smear of ±T can only move the boundary across
 * a band of area T × L, where L is the length of that boundary running near the land. So the share
 * is uncertain by at most T·L / A, and that is what is compared against — a number in the same
 * units as the answer it qualifies. Exact geometry (T = 0) is always confident, by construction. */
export const SHARE_MAX_UNCERTAINTY = 0.02;
export function shareConfidence(toleranceM, boundaryLenM, areaSqM, max = SHARE_MAX_UNCERTAINTY) {
  const t = Number(toleranceM) || 0;
  if (t <= 0) return { confident: true, uncertainty: 0, reason: null };
  if (!(areaSqM > 0)) return { confident: true, uncertainty: 0, reason: null };
  const u = (t * (Number(boundaryLenM) || 0)) / areaSqM;
  if (u > max) {
    return {
      confident: false,
      uncertainty: u,
      reason: `boundary generalised to ${t} m; across the ${Math.round(boundaryLenM)} m of it that runs by this land that is ±${(u * 100).toFixed(1)}% of the share — more than the ${(max * 100).toFixed(0)}% this may be stated to`,
    };
  }
  return { confident: true, uncertainty: u, reason: null };
}

/* ═══ A SLIVER OF MISALIGNED BOUNDARY IS NOT A SECOND JURISDICTION (owner, 2026-12-22) ═══════════════════════════════════════
 * Grand Port read "limited-purpose annexation (99% by area)" because the City's annexation line sits ~13 ft inside the county
 * parcel's north edge for the whole width of the lot (0.94 ac of 100): two agencies digitised one line twice. "Most of it is in X"
 * and "all of it is in X" are the same answer for permitting; a stray ribbon along the edge must not turn one into the other.
 *
 * ⛔ WIDTH AND POSITION DECIDE, NOT PERCENT ALONE (1% of a big tract is several real acres): the minority side is a SLIVER only when
 * (1) it is THIN — an opening by `SLIVER_MAX_WIDTH_M` leaves none of it (a real 1-acre block survives that opening, a 13-ft ribbon
 * does not), (2) it HUGS the site's edge — nothing of it lies deeper than that width inside the site (a thin corridor through the
 * middle is a real different strip), and (3) it is under `SLIVER_MAX_SHARE` of the site (a belt, not a half). All three, or the raw
 * share stands. The raw share is always kept (`rawShare`), and `sliverSnapped` says which way it was snapped, so nothing is hidden. */
export const SLIVER_MAX_WIDTH_M = 6;      // ≈ 20 ft: wider than any digitising offset measured, narrower than a road right-of-way
export const SLIVER_MAX_SHARE = 0.03;
const offsetPaths = (paths, deltaM) => {
  const out = new ClipperLib.Paths();
  if (!paths || !paths.length) return out;
  const o = new ClipperLib.ClipperOffset(2, SCALE / 20);
  o.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  o.Execute(out, deltaM * SCALE);
  return out;
};
const intersectNorm = (a, b) => {
  const c = new ClipperLib.Clipper();
  c.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
};
/* Is this piece (clipper paths, ⊂ the site) a thin ribbon along the site's edge? */
export function isEdgeSliver(piece, siteNorm, totalSqM, widthM = SLIVER_MAX_WIDTH_M) {
  if (!piece || !piece.length || !(totalSqM > 0)) return false;
  const eps = totalSqM * 1e-4;
  if (pathsArea(offsetPaths(piece, -widthM / 2)) > eps) return false;               // a wide part survives the opening: real
  const deep = intersectNorm(piece, offsetPaths(siteNorm, -widthM));                 // the part more than `widthM` inside the site
  return pathsArea(deep) <= eps;                                                      // nothing deep inside: it hugs the edge
}
/* Snap a share across a sliver. Returns { share, snapped } where snapped is "in" (a thin inside strip dropped), "out" (a thin outside
 * strip filled) or null. Cheap guard first: only a near-0 / near-1 share is ever examined. */
export function snapSliverShare(subject, clipPolys, ref, clipNorm, share, totalSqM, widthM = SLIVER_MAX_WIDTH_M) {
  if (!(share > 0 && share < 1) || Math.min(share, 1 - share) > SLIVER_MAX_SHARE) return { share, snapped: null };
  const siteNorm = normalizePolys(subject, ref);
  const clip = clipNorm || normalizePolys(clipPolys, ref);
  const inside = share < 0.5;
  const piece = inside ? intersectNorm(siteNorm, clip) : subtractNorm(siteNorm, clip);
  if (!isEdgeSliver(piece, siteNorm, totalSqM, widthM)) return { share, snapped: null };
  return inside ? { share: 0, snapped: "in" } : { share: 1, snapped: "out" };
}

/* THE ANSWER. `subject` and `clipPolys` are polygon sets ({outer, holes}); `ref` is the lon/lat
 * the projection is anchored at (the site origin). Returns the share plus every fact behind it,
 * so nothing downstream has to re-derive one — including the refusal, which is a state, never a
 * silent zero. */
export function areaShare(subject, clipPolys, ref, opts = {}) {
  const toleranceM = Number(opts.toleranceM) || 0;
  const totalSqM = opts.totalSqM != null ? opts.totalSqM : unionAreaSqM(subject, ref);
  const insideSqM = intersectionAreaSqM(subject, clipPolys, ref, opts.clipNorm);
  const distanceM = opts.skipDistance ? Infinity : distanceToBoundaryM(subject, clipPolys, ref);
  const nearLenM = toleranceM > 0 ? boundaryLengthNearM(subject, clipPolys, ref, Math.max(toleranceM, 1)) : 0;
  const conf = shareConfidence(toleranceM, nearLenM, totalSqM, opts.maxUncertainty);
  const rawShare = totalSqM > 0 ? Math.min(1, insideSqM / totalSqM) : 0;
  const sl = opts.noSliver ? { share: rawShare, snapped: null } : snapSliverShare(subject, clipPolys, ref, opts.clipNorm, rawShare, totalSqM);
  const share = sl.share;
  return {
    share: conf.confident ? share : null,
    rawShare,
    sliverSnapped: sl.snapped,
    insideSqM, totalSqM,
    insideAcres: insideSqM / SQM_PER_ACRE,
    totalAcres: totalSqM / SQM_PER_ACRE,
    toleranceM, distanceM, nearLenM,
    uncertainty: conf.uncertainty,
    confident: conf.confident,
    refusedReason: conf.reason,
  };
}

/* Point containment against a polygon set, holes honoured — the fixture case rule 1 exists for
 * (a point inside one of Baytown's 18 interior rings is NOT in the city). */
export function pointInPolygons(pt, polys) {
  for (const p of polys || []) {
    if (!pointInRing(pt, p.outer)) continue;
    if ((p.holes || []).some((h) => pointInRing(pt, h))) continue;
    return true;
  }
  return false;
}

/* ⛔ THE Y-SIGN, TAKEN FROM THE DATA RATHER THAN FROM AN ASSUMPTION. The planner's feet frame is
 * SCREEN-DOWN-POSITIVE (`mapLock.feetToLatLngPair` subtracts y from the reference Mercator
 * ordinate), so a LARGER y is further SOUTH. Getting this backwards silently mirrors every site
 * north-to-south and therefore flips every jurisdiction answer on it, with no error anywhere. It
 * is asserted from a real conversion rather than restated as a comment: `southIsLargerY` converts
 * two points through the app's own projection and reports which way round it came out. */
export function southIsLargerY(project) {
  const north = project({ x: 0, y: -1000 });
  const south = project({ x: 0, y: 1000 });
  return { southIsLargerY: south[0] < north[0], latAtLargeY: south[0], latAtSmallY: north[0] };
}
