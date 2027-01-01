/* lib/lotShapeEdge.js — WHERE A SHAPED LOT'S PAVEMENT STOPS, for a road that comes in to it.
 *
 * A shaped lot (lib/lotShape.js) is often drawn out to a street, and its setback from that street then pulls the pavement back from the outline. A road joins the
 * pavement, not the outline: `pavedEdgeOf` is the outline less every road it is held back from, the same keep-out lib/parkingRoadTrim.js lays the stalls by.
 * Asked for shaped lots, and with `plainToo` for a rectangle a street holds back (its outline then runs past its pavement as well). Remembered per element list. Pure. Tests: test/lotShapeTrim.test.js. */
import ClipperLib from "clipper-lib";
import { elCorners, roadStripRing, roadJunctionVerticesOf, isCenterlineRoad } from "./siteGeometry.js";
import { rowRingOf, parkSetbackFor } from "./parkingRoadTrim.js";
import { lotRing, distOutside } from "./lotShape.js";
import { distToSegment, pointInRing, ringArea } from "./ringMath.js";

const SC = 100, END_SNAP_FT = 6, NEAR_FT = 200, STRAIGHT_FT = 0.35;
const solid = (r) => { const p = r.map((q) => ({ X: Math.round(q.x * SC), Y: Math.round(q.y * SC) })); if (!ClipperLib.Clipper.Orientation(p)) p.reverse(); return p; };

/** a ring without the points that add nothing (a clipped arc comes back as dozens of hair-short edges) */
function plain(ring) {
  const dp = (a) => {
    if (a.length < 3) return a;
    const p = a[0], q = a[a.length - 1], L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    let m = 0, k = 0;
    for (let i = 1; i < a.length - 1; i++) { const d = Math.abs((q.x - p.x) * (a[i].y - p.y) - (q.y - p.y) * (a[i].x - p.x)) / L; if (d > m) { m = d; k = i; } }
    return m > STRAIGHT_FT ? [...dp(a.slice(0, k + 1)).slice(0, -1), ...dp(a.slice(k))] : [p, q];
  };
  let far = 0, k = 0;
  ring.forEach((p, i) => { const d = Math.hypot(p.x - ring[0].x, p.y - ring[0].y); if (d > far) { far = d; k = i; } });
  return [...dp(ring.slice(0, k + 1)).slice(0, -1), ...dp([...ring.slice(k), ring[0]]).slice(0, -1)];
}

const memo = new WeakMap();
/** the shaped lot's paved outline (world feet), or null for a lot with no shape. `plainToo`: a rectangular car lot answers as well, null unless a street holds it back */
export function pavedEdgeOf(el, els, settings, plainToo = false) {
  const plainLot = plainToo && el && el.type === "parking" && !el.points && !lotRing(el);
  const ring = plainLot ? elCorners(el) : lotRing(el);
  if (!ring) return null;
  let slot = memo.get(els);
  if (!slot || slot.settings !== settings) memo.set(els, slot = { settings, rings: new Map(), verts: null });
  const hit = slot.rings.get(el.id);
  if (hit && hit.el === el) return hit.ring;
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y), back = parkSetbackFor(el, settings), far = NEAR_FT + back;
  const x0 = Math.min(...xs) - far, x1 = Math.max(...xs) + far, y0 = Math.min(...ys) - far, y1 = Math.max(...ys) + far, hold = [];
  for (const r of els) {
    if (!isCenterlineRoad(r) || r.attachedTo) continue;
    if (Math.max(...r.pts.map((p) => p.x)) < x0 || Math.min(...r.pts.map((p) => p.x)) > x1 || Math.max(...r.pts.map((p) => p.y)) < y0 || Math.min(...r.pts.map((p) => p.y)) > y1) continue;
    if (distOutside(r.pts[0], ring) < END_SNAP_FT || distOutside(r.pts[r.pts.length - 1], ring) < END_SNAP_FT) continue;   // it ends on this lot: a way in, not a street beside it
    slot.verts = slot.verts || roadJunctionVerticesOf(els);
    const strip = roadStripRing(r, settings, slot.verts.get(r.id)), row = rowRingOf(r, settings, slot.verts.get(r.id));
    if (strip && strip.length >= 3) hold.push(solid(strip));
    if (row && row.length >= 3) hold.push(solid(row));
  }
  let out = ring;
  if (hold.length) {
    const co = new ClipperLib.ClipperOffset(2, 0.25 * SC), grown = new ClipperLib.Paths(), c = new ClipperLib.Clipper(), left = new ClipperLib.Paths();
    co.AddPaths(hold, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon); co.Execute(grown, back * SC);
    c.AddPaths([solid(ring)], ClipperLib.PolyType.ptSubject, true); c.AddPaths(grown, ClipperLib.PolyType.ptClip, true);
    c.Execute(ClipperLib.ClipType.ctDifference, left, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const big = left.filter((p) => ClipperLib.Clipper.Orientation(p)).sort((a, b) => ClipperLib.Clipper.Area(b) - ClipperLib.Clipper.Area(a))[0];
    if (big) out = plain(big.map((q) => ({ x: q.X / SC, y: q.Y / SC })));
  }
  if (plainLot && (out === ring || ringArea(ring) - ringArea(out) < 1)) out = null;
  slot.rings.set(el.id, { el, ring: out });
  return out;
}

const metMemo = new WeakMap(), BESIDE_FT = 40;
/** `pavedEdgeOf` as the roads that end on the lot meet it: where the lot's own layout stops short of its outline, a road runs on over the lawn to the paving
 *  (lib/lotReshape.js roadsOverLawn), so the edge in front of that road is where the road ends. */
export function metEdgeOf(el, els, settings, plainToo = false) {
  const ring = pavedEdgeOf(el, els, settings, plainToo);
  if (!ring || !lotRing(el)) return ring;
  let slot = metMemo.get(els);
  if (!slot) metMemo.set(els, slot = new Map());
  const hit = slot.get(el.id);
  if (hit && hit.ring === ring) return hit.out;
  const c = Math.cos(((el.rot || 0) * Math.PI) / 180), s = Math.sin(((el.rot || 0) * Math.PI) / 180), cut = [];
  for (const r of els) {
    if (!isCenterlineRoad(r) || r.attachedTo || ![r.driveTee, r.driveTee2].some((t) => t && t.targetId === el.id)) continue;
    for (const [P, A] of [[r.pts[0], r.pts[1]], [r.pts[r.pts.length - 1], r.pts[r.pts.length - 2]]]) {
      if (!pointInRing(P, ring) || Math.min(...ring.map((a, i) => distToSegment(P, a, ring[(i + 1) % ring.length]))) < 1) continue;
      const o = [{ x: c, y: s }, { x: -c, y: -s }, { x: -s, y: c }, { x: s, y: -c }].sort((p, q) => q.x * (A.x - P.x) + q.y * (A.y - P.y) - (p.x * (A.x - P.x) + p.y * (A.y - P.y)))[0];   // straight out of the lot
      const b = (+r.travelW || 24) / 2 + BESIDE_FT, at = (u, v) => ({ x: P.x + o.x * u - o.y * v, y: P.y + o.y * u + o.x * v });
      cut.push(solid([at(0, -b), at(400, -b), at(400, b), at(0, b)]));
    }
  }
  let out = ring;
  if (cut.length) {
    const k = new ClipperLib.Clipper(), left = new ClipperLib.Paths();
    k.AddPaths([solid(ring)], ClipperLib.PolyType.ptSubject, true); k.AddPaths(cut, ClipperLib.PolyType.ptClip, true);
    k.Execute(ClipperLib.ClipType.ctDifference, left, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const big = left.filter((p) => ClipperLib.Clipper.Orientation(p)).sort((a, b) => ClipperLib.Clipper.Area(b) - ClipperLib.Clipper.Area(a))[0];
    if (big) out = big.map((q) => ({ x: q.X / SC, y: q.Y / SC }));
  }
  slot.set(el.id, { ring, out });
  return out;
}

/** A road that ended on the lot, after the lot's outline changed: its end run on (or cut back) along its own last leg to the new pavement edge.
 *  → the new end point, or null when that leg no longer meets the lot. */
export function roadEndOnEdge(pts, i, ring) {
  const P = pts[i], A = pts[i === 0 ? 1 : i - 1], L = Math.hypot(P.x - A.x, P.y - A.y);
  if (!(L > 0.5) || !ring) return null;
  const d = { x: (P.x - A.x) / L, y: (P.y - A.y) / L };
  let best = null;
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length], ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-9) return;
    const t = ((a.x - A.x) * ey - (a.y - A.y) * ex) / den, u = ((a.x - A.x) * d.y - (a.y - A.y) * d.x) / den;
    if (t > 1 && u >= 0 && u <= 1 && (best == null || t < best)) best = t;
  });
  return best == null ? null : { x: A.x + d.x * best, y: A.y + d.y * best };
}
