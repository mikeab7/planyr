/* lib/roadCorners.js — HOW A PAVEMENT CORNER IS ROUNDED, and the one curb line around it (constraint #91; owner, 2026-12-29: "you might need to go back to the
 * drawing board on how you draw these").
 *
 * A curb return used to be a patch worked out on its own, against STRAIGHT lines laid along the two edges at the junction, and then unioned in. The moment either
 * edge bends or curves near the corner (a road turning square into a lot, an 800′ boulevard) the patch missed the real curb: steps, notches, a spike past the lot's
 * corner. And because the face of curb was a SECOND line, offset and joined by hand at every return, every curb was drawn twice, slightly apart.
 *
 * Here the corner is taken from the pavement itself. A circle of the corner's radius is rolled along the outside of the real shapes (dilate, then erode: a
 * morphological closing); whatever it cannot reach is the rounded corner. The arc is therefore tangent to the curbs as they are really drawn, whatever they do
 * nearby, and stops at the lot's own corner when the lot runs out. The curb is then simply the outline of the finished pavement (roadNetwork `regionEdgeSegments`),
 * drawn once.
 *
 * Only corners a junction asks for are rounded, each at the radius its junction decided (roadJunctions): the other places the circle would fill are ignored.
 * Pure, world feet. By-value cached: an untouched junction is not re-solved while something else is dragged. */
import ClipperLib from "clipper-lib";
import { boundedCache, pointsSignature } from "./pureCache.js";

const SC = 1000;                 // a thousandth of a foot, around each corner's own origin
const ARC_TOL_FT = 0.012;        // how far a drawn arc may stray from the true circle
const GROW_TOL_FT = 0.05;
const TUCK_FT = 0.5;             // how far a corner's patch runs under the pavement it joins, so the two overlap instead of touching
const MIN_AREA = 0.05;
const { ClipType: CT, PolyType: PT, PolyFillType: PF, JoinType: JT, EndType: ET } = ClipperLib;

const offset = (paths, d, tol = ARC_TOL_FT) => {
  const co = new ClipperLib.ClipperOffset(2, tol * SC), out = new ClipperLib.Paths();
  co.AddPaths(paths, JT.jtRound, ET.etClosedPolygon);
  co.Execute(out, d * SC);
  return out;
};
const bool = (type, subj, clip) => {
  const c = new ClipperLib.Clipper(), out = new ClipperLib.Paths();
  c.AddPaths(subj, PT.ptSubject, true);
  if (clip) c.AddPaths(clip, PT.ptClip, true);
  c.Execute(type, out, PF.pftNonZero, PF.pftNonZero);
  return out;
};
const segD = (p, a, b) => {
  const dx = b.X - a.X, dy = b.Y - a.Y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.X - a.X) * dx + (p.Y - a.Y) * dy) / l)) : 0;
  return Math.hypot(p.X - a.X - dx * t, p.Y - a.Y - dy * t);
};
const distTo = (p, path) => (ClipperLib.Clipper.PointInPolygon(p, path) ? 0 : path.reduce((m, a, i) => Math.min(m, segD(p, a, path[(i + 1) % path.length])), Infinity));

/** One corner. `solids` = the paved shapes that meet there (road strips, and the lot itself), `at` = about where their edges cross, `R` = its radius, `reach` = how far
 *  along either edge the arc may start. Returns the rounded corner as a ring that overlaps the solids, or null when there is nothing there to round. */
function solve(solids, { at, R, reach }) {
  const O = { X: 0, Y: 0 }, h = (2 * reach + 2 * R + 20) * SC;
  const local = [];
  for (const r of solids) {
    const q = r.map((p) => ({ X: Math.round((p.x - at.x) * SC), Y: Math.round((p.y - at.y) * SC) }));
    if (q.every((p) => p.X > h) || q.every((p) => p.X < -h) || q.every((p) => p.Y > h) || q.every((p) => p.Y < -h)) continue;
    local.push(ClipperLib.Clipper.Orientation(q) ? q : q.reverse());
  }
  if (!local.length) return null;
  const box = [[{ X: -h, Y: -h }, { X: h, Y: -h }, { X: h, Y: h }, { X: -h, Y: h }]];
  const base = bool(CT.ctIntersection, local, box);
  const closed = offset(offset(base, R, GROW_TOL_FT), -R);   // the way out only finds the arc's centre, where two edges' offsets cross; the way back in draws it
  let best = null;
  for (const p of bool(CT.ctDifference, closed, base)) {
    if (!ClipperLib.Clipper.Orientation(p) || ClipperLib.Clipper.Area(p) < MIN_AREA * SC * SC) continue;
    const d = distTo(O, p);
    if (!best || d < best.d) best = { d, p };
  }
  if (!best || best.d > (R * 0.6 + 6) * SC) return null;
  const ring = bool(CT.ctIntersection, offset([best.p], TUCK_FT), closed).reduce((a, b) => (!a || Math.abs(ClipperLib.Clipper.Area(b)) > Math.abs(ClipperLib.Clipper.Area(a)) ? b : a), null);
  return ring && ring.length >= 3 ? ring.map((p) => ({ x: at.x + p.X / SC, y: at.y + p.Y / SC })) : null;
}

const cache = boundedCache(400);
/** The rounded corners of one junction, as rings to union into its pavement. */
export function cornerPatches(solids, corners) {
  const rings = (solids || []).filter((r) => r && r.length >= 3), out = [];
  if (!rings.length) return out;
  const sig = rings.map(pointsSignature).join(";");
  for (const c of corners || []) {
    if (!c || !c.at || !(c.R > 0.25)) continue;
    const key = `${c.at.x},${c.at.y},${c.R},${c.reach}#${sig}`;
    let hit = cache.get(key);
    if (hit === undefined) hit = cache.set(key, solve(rings, c));
    if (hit) out.push(hit);
  }
  return out;
}

/** A lot's outline moved out by `d` (square corners kept): a lot's own curb is drawn just OUTSIDE its edge, so a road's curb has to meet the middle of that, not the edge. */
export function growRing(ring, d) {
  if (!(d > 0) || !ring || ring.length < 3) return ring;
  const O = ring[0], q = ring.map((p) => ({ X: Math.round((p.x - O.x) * SC), Y: Math.round((p.y - O.y) * SC) }));
  const co = new ClipperLib.ClipperOffset(3), out = new ClipperLib.Paths();
  co.AddPath(ClipperLib.Clipper.Orientation(q) ? q : q.reverse(), JT.jtMiter, ET.etClosedPolygon);
  co.Execute(out, d * SC);
  return out.length === 1 ? out[0].map((p) => ({ x: O.x + p.X / SC, y: O.y + p.Y / SC })) : ring;
}

const hyp = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** The corners a road-to-road junction rounds (roadJunctions `teeJunctionsOf`). */
export const teeCorners = (tj) => ((tj.geom && tj.geom.gaps) || []).filter((g) => g.R > 0)
  .map((g) => ({ at: g.corner, R: g.R, reach: Math.max(hyp(g.corner, g.tanA), hyp(g.corner, g.tanB)) }));
/** …and those a road entering a lot rounds. A truck drive's flared throat is a larger radius, not a second shape. */
export const driveCorners = (dj) => ((dj.geom && dj.geom.corners) || []).map((at, k) => {
  const R = (dj.geom.radii || [])[k] || 0, a = dj.geom.throughTangents[k], b = dj.geom.sideTangents[k];
  return { at, R: R > 0 ? R + (dj.geom.flare || 0) : 0, reach: Math.max(hyp(at, a), hyp(at, b)) + (dj.geom.flare || 0) };
});
/** A road that meets a lot at an angle ends on a square cap; this carries its last stretch on into the lot, so the pavement reaches the lot's edge across its whole width
 *  (the lot itself is cut out of it afterwards). */
export function driveRunIn(dj) {
  if (!dj.geom || dj.geom.skim || !dj.sideU || !dj.geom.nTee) return null;
  const u = dj.sideU, n = { x: -u.y, y: u.x }, sin = Math.abs(u.x * dj.geom.nTee.x + u.y * dj.geom.nTee.y), hw = dj.halfS || 0;
  const back = (hw * Math.sqrt(Math.max(0, 1 - sin * sin))) / Math.max(sin, 0.17) + 1, P = dj.junctionPt;
  const c = (a, b) => ({ x: P.x + u.x * a + n.x * b, y: P.y + u.y * a + n.y * b });
  return [c(1, hw), c(-back, hw), c(-back, -hw), c(1, -hw)];
}

const LEVEL_IN = 0.75;           // how near a curb line's end must be to a mouth's corner to be that corner's
/** How each curb FINISHES at a lot, for a line `hw` feet either side of the curb. A curb rounding into a lot arrives running along the lot's edge, so a plain stroke lays
 *  half its width over the lot and stops in a knob: nothing to see at true scale, a hook on a print or a zoomed-out plan, where the line is much heavier than a real curb.
 *  The last stretch is drawn as a shape instead: cut off along the lot's edge, and tapering into the lot's own curb line when it arrives along it.
 *  `lines` = the curb lines (roadNetBuild `edge`), `seams` = the mouths [{ a, b }]. Returns { lines, ends }: the lines stopped short, and the finishing shapes (rings). */
export function finishCurbs(lines, seams, hw) {
  const ends = [];
  if (!(hw > 0) || !(seams || []).length) return { lines: lines || [], ends };
  const out = (lines || []).map((line) => {
    let l = line;
    for (const tail of [false, true]) {
      if (l.length < 2) break;
      const q = tail ? l.slice().reverse() : l, E = q[0];
      const sm = seams.find((s) => hyp(E, s.a) < LEVEL_IN || hyp(E, s.b) < LEVEL_IN);
      const f = sm && finishEnd(q, sm, hw);
      if (!f) continue;
      ends.push(f.ring);
      l = tail ? f.rest.reverse() : f.rest;
    }
    return l;
  });
  return { lines: out, ends };
}
function finishEnd(q, { a, b }, hw) {
  const L = hyp(a, b);
  if (!(L > 0.5)) return null;
  const t = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, raw = (p) => (p.x - a.x) * -t.y + (p.y - a.y) * t.x;
  let far = 0;
  for (let i = 0, run = 0; i + 1 < q.length && run < 30; i++) { run += hyp(q[i], q[i + 1]); const d = raw(q[i + 1]); if (Math.abs(d) > Math.abs(far)) far = d; }
  const off = (p) => raw(p) * Math.sign(far || 1);                                       // feet outside the lot's edge
  // back along the curb to where the whole width of the line is clear of the lot
  const step = Math.max(0.05, hw / 4), pts = [q[0]];
  let i = 0, p = q[0], run = 0;
  while (off(p) < hw * 1.05 || run < hw * 3) {
    const n = q[i + 1];
    if (!n || run > 60) return null;
    const d = hyp(p, n);
    if (d <= step) { p = n; i++; run += d; if (d > 1e-6) pts.push(p); } else { p = { x: p.x + ((n.x - p.x) * step) / d, y: p.y + ((n.y - p.y) * step) / d }; run += step; pts.push(p); }
  }
  const rest = [p, ...q.slice(i + 1)];
  if (pts.length < 2 || rest.length < 2) return null;
  const dir = (k) => { const u = pts[Math.max(0, k - 1)], v = pts[Math.min(pts.length - 1, k + 1)], d = hyp(u, v) || 1; return { x: (v.x - u.x) / d, y: (v.y - u.y) / d }; };
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, last = dir(pts.length - 1), side = Math.sign(last.x * (m.y - p.y) - last.y * (m.x - p.x)) || 1;   // which side the pavement is on
  const d0 = dir(0), along = Math.abs(d0.x * t.x + d0.y * t.y), thin = along > 0.75 ? Math.min(hw, 0.25) : hw, inner = [], outer = [];
  pts.forEach((c, k) => {
    const u = dir(k), n = { x: -u.y * side, y: u.x * side }, s = k / (pts.length - 1), w = thin + (hw - thin) * s * (2 - s);
    inner.push({ x: c.x + n.x * hw, y: c.y + n.y * hw }); outer.push({ x: c.x - n.x * w, y: c.y - n.y * w });
  });
  const ring = [], poly = [...outer, ...inner.reverse()];
  poly.forEach((c, k) => {                                                                // keep what is outside the lot
    const n = poly[(k + 1) % poly.length], dc = off(c), dn = off(n);
    if (dc >= 0) ring.push(c);
    if (dc >= 0 !== dn >= 0) { const s = dc / (dc - dn); ring.push({ x: c.x + (n.x - c.x) * s, y: c.y + (n.y - c.y) * s }); }
  });
  return ring.length >= 3 ? { ring, rest } : null;
}
