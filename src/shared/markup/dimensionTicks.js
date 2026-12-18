/* dimensionTicks — THE ONE answer for how the END of a measurement is marked, everywhere in Planyr.
 *
 * Owner decision (2026-12-18, constraint #76): "make the ticks for measurements diagonal instead of
 * … in line parallel … this goes for all measurements … so you can clearly see what the boundary
 * is." Every measurement end — the Measure tool's lengths (canvas AND sheet), the red width/depth
 * dimension on a building, paving, truck court or road, and Review's distance / dimension markups —
 * is terminated by the ARCHITECTURAL SLASH: a short stroke set at 45° to the run and centred on the
 * end point. A perpendicular bar can vanish into a parallel neighbour (a dock wall, a curb, a stall
 * stripe); a slash reads as "the measurement stops HERE" at any orientation.
 *
 * Both ends lean the SAME way (end A is set against A→B, end B against B→A; rotating opposite
 * directions by the same +45° gives the same line through each end), which is how a drafted
 * dimension looks.
 *
 * Pure. Tests: test/dimensionTicks.test.js (and test/measureSheet.test.js for the sheet use).
 */

/** Half-length of an element dimension's end slash (building / paving / truck court / road width), in
 *  LABEL px — multiply by the dimension's zoom→font scale `k`, exactly as its number is sized. */
export const DIM_SLASH_HALF = 5;

/** The slash at end point `p`, set against the run direction toward its inboard neighbour `q`.
 *  Returns {x1,y1,x2,y2} or null when the two points coincide (no direction to set it against). */
export function slashTickAt(p, q, halfPx) {
  if (!p || !q || !(halfPx > 0)) return null;
  const dx = q.x - p.x, dy = q.y - p.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  const ux = dx / len, uy = dy / len;
  const c = Math.SQRT1_2; // rotate the run direction by 45°
  const tx = ux * c - uy * c, ty = ux * c + uy * c;
  return { x1: p.x - tx * halfPx, y1: p.y - ty * halfPx, x2: p.x + tx * halfPx, y2: p.y + ty * halfPx };
}

/**
 * The two slashes that terminate an open run (its first and last points only — an interior vertex
 * of a multi-segment length is not an end).
 *
 * @param pts     the run's points, in order (>= 2)
 * @param halfPx  half the slash's length, in the same units as `pts`
 * @returns [{x1,y1,x2,y2}, …] — 0, 1 or 2 ticks (a degenerate end contributes none)
 */
export function endSlashTicks(pts, halfPx) {
  if (!Array.isArray(pts) || pts.length < 2 || !(halfPx > 0)) return [];
  const n = pts.length;
  const out = [];
  for (const [p, q] of [[pts[0], pts[1]], [pts[n - 1], pts[n - 2]]]) {
    const t = slashTickAt(p, q, halfPx);
    if (t) out.push(t);
  }
  return out;
}
