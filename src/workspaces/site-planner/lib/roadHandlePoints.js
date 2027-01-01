/* lib/roadHandlePoints.js — where a road's control-point dots SIT, and how a dragged dot maps back to
 * the stored point (owner report 2026-12-22, Goose Creek boulevard: "the control points it's now
 * showing are still off … they're like not in the center line of the road").
 *
 * A centerline road stores CORNER points: where two straight legs would meet. Each corner is drawn as
 * a curve that passes INSIDE it, and on a long curve (800 ft on a boulevard) that is far enough inside
 * that a dot drawn at the corner floats off the road. So:
 *   · a dot is drawn at the point of the DRAWN centerline nearest its corner (on a round corner that is
 *     the middle of the curve; on a sharp or tight corner it is the corner itself);
 *   · dragging a dot solves for the corner whose drawn curve passes through the pointer, so the road
 *     goes where the dot is dropped and nothing jumps when the drag starts. The stored data is still
 *     the corner, exactly as before: only the dot's position and the drag's mapping change.
 * Pure; `denseOf(pts)` is the caller's own renderer (roadDenseCenterline with its junction set), so the
 * dot sits on the very line that is drawn. test/roadHandlePoints.test.js. */

/* Nearest point on a polyline to p. Returns { pt, d }. */
export function nearestOnPolyline(line, p) {
  let best = null, bd = Infinity;
  if (!Array.isArray(line) || !p) return { pt: p, d: Infinity };
  if (line.length === 1) return { pt: { x: line[0].x, y: line[0].y }, d: Math.hypot(line[0].x - p.x, line[0].y - p.y) };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return { pt: best, d: bd };
}

/* The dot for control point `idx`: the drawn centerline's nearest point to that corner. An END point
 * is the road's own end and is returned as stored. */
export function roadHandlePoint(pts, idx, dense) {
  const P = Array.isArray(pts) ? pts : [];
  const v = P[idx];
  if (!v) return null;
  if (idx === 0 || idx === P.length - 1 || !Array.isArray(dense) || dense.length < 2) return { x: v.x, y: v.y };
  return nearestOnPolyline(dense, v).pt;
}

/* Every control point's dot, in order. `entry` = the road's shaped ends (lib/driveEntry.js): an end that lines up with a car lot's aisle is DRAWN there, so its dot is too. */
export function roadHandlePoints(pts, dense, entry) {
  const n = Array.isArray(pts) ? pts.length : 0, has = entry && Array.isArray(dense) && dense.length > 1;
  return (Array.isArray(pts) ? pts : []).map((_, i) => (has && i === 0 && entry.s ? { ...dense[0] } : has && i === n - 1 && entry.e ? { ...dense[dense.length - 1] } : roadHandlePoint(pts, i, dense)));
}

/* The corner that puts control point `idx`'s dot at `target`. Fixed-point iteration from the corner's
 * current position: move the corner by however far its dot misses, re-draw, repeat. Converges in a few
 * rounds because a corner and its dot move almost together (the dot is the corner pulled inward along
 * the bend's bisector). Returns the corner; an end point is the target itself. */
export function cornerForHandle(pts, idx, target, denseOf, opts = {}) {
  const P = Array.isArray(pts) ? pts : [];
  if (!target || !P[idx]) return target;
  if (idx === 0 || idx === P.length - 1 || typeof denseOf !== "function") return { x: target.x, y: target.y };
  const iters = opts.iters || 8, tol = opts.tol || 0.05;
  let V = { x: P[idx].x, y: P[idx].y };
  // first guess: keep the corner-to-dot offset the point has right now
  const d0 = roadHandlePoint(P, idx, denseOf(P));
  if (d0) V = { x: target.x + (V.x - d0.x), y: target.y + (V.y - d0.y) };
  for (let k = 0; k < iters; k++) {
    const Q = P.map((p, i) => (i === idx ? V : p));
    const D = roadHandlePoint(Q, idx, denseOf(Q));
    if (!D) break;
    const ex = target.x - D.x, ey = target.y - D.y;
    if (Math.hypot(ex, ey) <= tol) break;
    V = { x: V.x + ex, y: V.y + ey };
  }
  return V;
}
