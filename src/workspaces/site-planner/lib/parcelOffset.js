/* The SETBACK RING geometry — the inward offset a parcel's buildable envelope is measured from.
 *
 * Lifted verbatim out of `SitePlanner.jsx` (NEW-1) so it can be exercised without a browser. It
 * had lived as a private function in a 20,000-line component, which meant the one geometric
 * statement this app cannot get wrong — "these points and these per-edge setbacks produce THIS
 * envelope" — was only ever provable by rendering. The NON-NEGOTIABLE on the setback role layer
 * ("no site's computed buildable area may change") needs to be checked against the real
 * production function, against a real production parcel, in a unit test; that is why this moved.
 *
 * Pure. Behaviour is unchanged from the shipped version — this is a move, not a rewrite.
 * Planar feet, the app's usual open-ring convention: edge i is pts[i] → pts[i+1].
 */

/* Shoelace area magnitude, point-in-ring and nearest-point-on-segment — the shared ones in
 * `ringMath.js` (B50008–B50011's dedup: the same three loops otherwise get re-typed per module,
 * charging the Site route's download budget once per copy — see that module's own header). The
 * component keeps its own `polyArea` for its ~30 other callers; the two rings compared here are
 * already validated (n ≥ 3), so the shared guard never fires on this path. */
import { ringArea, pointInRing, projectOntoSegment } from "./ringMath.js";
import { identityCache } from "./pureCache.js";

/* Intersection of the infinite lines through (x1,y1)→(x2,y2) and (x3,y3)→(x4,y4), or null when
 * they are parallel (within 1e-9). */
export function lineIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d;
  return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
}

const MIN_EDGE_FT = 0.05; // an edge shorter than ~half an inch has no direction worth offsetting (B2671480)

/* Per-edge normal-offset construction shared by offsetPolygon (inward) and outsetPolygon
 * (outward, B848720). Offsets each edge by its left normal × sign × d, then miter-joins
 * adjacent offset edges; where they don't intersect cleanly (concave spikes) it falls back
 * to a beveled corner instead of bailing on the whole ring. `d` is a scalar OR a per-edge
 * array (one value per edge i = segment pts[i]→pts[i+1]). Returns null when the ring
 * collapses to fewer than 3 usable vertices. */
function buildOffsetRing(pts, d, sign) {
  const n = pts.length;
  const dist = (i) => (Array.isArray(d) ? (d[i] ?? 0) : d);
  const off = [];
  /* B2671480 — a ZERO-LENGTH (or sub-inch) edge has no direction, so it can't be offset: it used to
   * make the corner it sits on fall back to the two raw offset ENDPOINTS, which draws the neighbouring
   * setback line straight past the cross line (a duplicated corner point, a split parcel's seam, a
   * ring that repeats its first point). Such an edge is simply skipped: the corner is mitered between
   * the two REAL edges on either side of it. Its own setback number is ignored (it has no length). */
  const real = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    let ex = -(b.y - a.y), ey = b.x - a.x; // left normal of edge a→b
    const len = Math.hypot(ex, ey);
    if (len < MIN_EDGE_FT) { off.push(null); continue; }
    const k = (sign * dist(i)) / len;
    off.push({ ax: a.x + ex * k, ay: a.y + ey * k, bx: b.x + ex * k, by: b.y + ey * k, ux: ey / len, uy: -ex / len });
    real.push(i);
  }
  if (real.length < 3) return null;
  const out = [], dirs = [];
  let maxD = 0;
  for (let k = 0; k < real.length; k++) {
    const i1 = real[(k - 1 + real.length) % real.length], i2 = real[k];
    const e1 = off[i1], e2 = off[i2];
    const d1 = dist(i1), d2 = dist(i2);
    maxD = Math.max(maxD, Math.abs(d1), Math.abs(d2));
    const dir2 = { x: e2.ux, y: e2.uy };
    /* Two edges running the same way (a straight joint split into short pieces) with the same
     * setback are ONE line: no corner, no bevel, no double point. */
    const cross = e1.ux * e2.uy - e1.uy * e2.ux, dot = e1.ux * e2.ux + e1.uy * e2.uy;
    if (Math.abs(cross) < 1e-4 && dot > 0 && Math.abs(d1 - d2) < 1e-9) { out.push({ x: (e1.bx + e2.ax) / 2, y: (e1.by + e2.ay) / 2 }); dirs.push(dir2); continue; }
    const p = lineIntersect(e1.ax, e1.ay, e1.bx, e1.by, e2.ax, e2.ay, e2.bx, e2.by);
    // Parallel / failed miter → bevel: use the two offset endpoints at this corner.
    if (!p) { out.push({ x: e1.bx, y: e1.by }, { x: e2.ax, y: e2.ay }); dirs.push(null, dir2); continue; }
    // Reject a runaway spike (miter way past a sane bevel); bevel instead.
    const lim = Math.max(Math.abs(d1), Math.abs(d2)) * 6 + 1;
    if (Math.hypot(p.x - e1.bx, p.y - e1.by) > lim) { out.push({ x: e1.bx, y: e1.by }, { x: e2.ax, y: e2.ay }); dirs.push(null, dir2); }
    else { out.push(p); dirs.push(dir2); }
  }
  return out.length >= 3 ? dropInvertedEdges(out, dirs, maxD * 6 + 1) : null;
}

/* B2671480 — an edge SHORTER than the setback (the Goose Creek parcel has a 0.14 ft jog at its NE
 * corner; a straight side split into short pieces) has its offset copy pushed past its own ends, so
 * the ring runs BACKWARDS along it: the neighbouring setback line overshoots the cross line by the
 * full setback and hooks back. The tell is exact: the ring edge now points the opposite way to the
 * parcel edge it came from. Such an edge is replaced by the point where the two lines either side of
 * it really meet. `dirs[j]` is the parcel edge direction of ring edge j → j+1 (null for the bevel
 * step between two different setbacks, which is deliberately not along any edge). Pure; a ring with
 * no inverted edge is returned untouched. */
function dropInvertedEdges(ring, dirs, maxMiter) {
  let r = ring, u = dirs;
  for (let pass = 0; pass < 12 && r.length > 3; pass++) {
    let hit = -1;
    for (let j = 0; j < r.length; j++) {
      const d = u[j];
      if (!d) continue;
      const a = r[j], b = r[(j + 1) % r.length];
      if ((b.x - a.x) * d.x + (b.y - a.y) * d.y < -1e-6) { hit = j; break; }
    }
    if (hit < 0) break;
    const n = r.length, a = r[(hit - 1 + n) % n], b = r[hit], c = r[(hit + 1) % n], d = r[(hit + 2) % n];
    const x = lineIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
    // Collapse the two end points to one: the real corner when the neighbours meet at a sane place,
    // else their mid point (a knife-thin sliver, nothing sensible to mitre).
    const pt = x && Math.hypot(x.x - b.x, x.y - b.y) <= maxMiter ? x : { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const rot = r.slice(hit).concat(r.slice(0, hit)), rotU = u.slice(hit).concat(u.slice(0, hit));
    r = [pt].concat(rot.slice(2));
    u = [rotU[1]].concat(rotU.slice(2));
  }
  return r;
}

/* Inward offset of a polygon. Robust: offsets each edge by its left normal × sign; where
 * adjacent offset edges don't intersect cleanly (concave spikes) it falls back to a beveled
 * corner instead of bailing on the whole ring. Never returns null for a valid lot.
 * Self-checks the sign by shrink (area) test. */
export function offsetPolygon(pts, d) {
  const n = pts.length;
  if (n < 3) return null;
  const a1 = buildOffsetRing(pts, d, 1);
  const chosen = !a1 ? buildOffsetRing(pts, d, -1) : (ringArea(a1) <= ringArea(pts) ? a1 : (buildOffsetRing(pts, d, -1) || a1));
  // B966627 — CLAMP a vertex that lands OUTSIDE the source ring. Confirmed on the owner's real
  // Bain data (parcel `e1455090gmiinz`, a 12-vertex notch piece born from a multi-segment cut):
  // this per-edge miter/bevel construction can push a corner PAST the source boundary when the
  // offset distance is large relative to a short edge (here, a 25 ft setback against a 4.7 ft
  // edge) — measured 2 of 12 vertices outside, which is exactly what put his setback dashes
  // "outside the solid boundary" on screen. An INWARD offset must never step outward; when a
  // vertex does, the nearest point on the source boundary is the correct bound (the true inset at
  // that corner is somewhere between the miter point and the boundary, and the boundary itself is
  // never wrong to draw at — it's the parcel's own edge). A vertex already inside is untouched.
  return chosen ? chosen.map((p) => (pointInRing(p, pts) ? p : nearestPointOnBoundary(p, pts))) : chosen;
}

/* Outward offset of a polygon (B848720) — the mirror-image self-check of offsetPolygon: it
 * picks whichever sign GROWS the ring instead of shrinking it, and never clamps a vertex back
 * to the source boundary (growing past it is the entire point). Written for the
 * B848720 selection outline; a selection has no outline any more (constraint #84). */
export function outsetPolygon(pts, d) {
  const n = pts.length;
  if (n < 3) return null;
  const a1 = buildOffsetRing(pts, d, 1);
  return !a1 ? buildOffsetRing(pts, d, -1) : (ringArea(a1) >= ringArea(pts) ? a1 : (buildOffsetRing(pts, d, -1) || a1));
}

/* Nearest point on the polygon's BOUNDARY (walks every edge via `ringMath.projectOntoSegment`,
 * keeps the closest) — `pointInRing`'s even-odd test doesn't need re-deriving here (a vertex
 * clamped onto the boundary reads as "outside" by that test's own convention on some edges, which
 * is harmless: clamping an already-boundary point to itself, nearest distance ~0, is a no-op). */
function nearestPointOnBoundary(p, poly) {
  let best = null, bestD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const q = projectOntoSegment(poly[i], poly[(i + 1) % poly.length], p);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) { bestD = d; best = q; }
  }
  return best || p;
}

/* Area of the buildable envelope a parcel's per-edge setbacks leave behind, in square feet.
 * This is what "the computed buildable area" means for a lot; 0 when the setbacks consume it. */
export function setbackRingArea(points, setbacks) {
  const ring = offsetPolygon(points || [], setbacks);
  return ring ? ringArea(ring) : 0;
}

/* NEW-1 (loud failure) — does the setback envelope still HAVE a buildable area?
 *
 * `offsetPolygon` never returns null for a valid lot and CLAMPS any vertex that lands outside the
 * source back onto the boundary (B966627), so a setback larger than the lot is wide hands back a
 * plausible-looking ring hugging the boundary — silent nonsense, not "nothing". This answers the
 * question independently of that construction: a point is buildable when it is inside the parcel
 * and at least edge i's setback away from every edge i. Sampled on a grid (envelopes thinner than
 * one cell, ~1/70 of the lot's longer side, are not a place anything gets built). Pure.
 *
 * Returns { collapsed, reason, areaSqFt } — `reason` is "empty" (no buildable point), "degenerate"
 * (the offset ring is missing or has no area) or null. Zero setbacks never collapse a valid lot. */
const _envCache = identityCache();
export function setbackEnvelope(points, setbacks) {
  const key = Array.isArray(setbacks) ? setbacks.join(",") : String(setbacks);
  const hit = _envCache.get(points, key);
  if (hit) return hit;
  return _envCache.set(points, key, computeSetbackEnvelope(points, setbacks));
}
function computeSetbackEnvelope(points, setbacks) {
  const n = (points || []).length;
  if (n < 3) return { collapsed: false, reason: null, areaSqFt: 0 };
  const sb = (i) => (Array.isArray(setbacks) ? (Number(setbacks[i]) || 0) : (Number(setbacks) || 0));
  let maxSb = 0;
  for (let i = 0; i < n; i++) maxSb = Math.max(maxSb, sb(i));
  if (!(maxSb > 0)) return { collapsed: false, reason: null, areaSqFt: ringArea(points) };
  const ring = offsetPolygon(points, Array.isArray(setbacks) ? setbacks : sb(0));
  const areaSqFt = ring ? ringArea(ring) : 0;
  if (!ring || areaSqFt < 1) return { collapsed: true, reason: "degenerate", areaSqFt: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const N = 70, dx = (maxX - minX) / N, dy = (maxY - minY) / N;
  for (let gx = 0; gx <= N; gx++) {
    for (let gy = 0; gy <= N; gy++) {
      const p = { x: minX + gx * dx, y: minY + gy * dy };
      if (!pointInRing(p, points)) continue;
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const q = projectOntoSegment(points[i], points[(i + 1) % n], p);
        if (Math.hypot(p.x - q.x, p.y - q.y) < sb(i) - 1e-9) ok = false;
      }
      if (ok) return { collapsed: false, reason: null, areaSqFt };
    }
  }
  return { collapsed: true, reason: "empty", areaSqFt };
}
