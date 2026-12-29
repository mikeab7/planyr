/* lib/driveEntryShape.js — the drawn SHAPE of a road's end where it enters a car lot (constraint #89; what decides it is lib/driveEntry.js).
 *
 * The way a civil dimension plan draws an entrance (Grand Port sheet C-12): the road bends outside the lot, arrives square to it, and each curb is a straight, ONE
 * arc, a straight. The two straights are already the opening's width apart at the lot and the road's width apart on the road, so all of the narrowing happens inside
 * the turn and no curb wiggles. A road that comes in (nearly) straight has no turn to hide it in; each curb is then one easy curve over a long run.
 *
 * Pure, world feet. An end's shape (`ent`, see driveEntry.js) carries `hwIn` = half the opening's travel width and `bend` = { W, N, V, U, th, d0 } | { …, run }:
 *   W the middle of the opening on the lot's face, N the unit normal out of the lot, V the corner of the centre line, U the unit direction on along the road,
 *   th the turn between N and U, d0 the least straight curb at the lot before an arc may start. `bend: null` = the road already fits: nothing to shape. */
import ClipperLib from "clipper-lib";

const hyp = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const EASE_STEPS = 32;

/** One end, `dense` = the centre line starting AT the lot, `hw` = the road's own half width, `extra` = added to both (a curb width, or 0 for the face of curb).
 *  Returns { left, right, body } — the two edges from the lot outward (left = the +normal side of outward travel) and the rest of the centre line — or null when
 *  the road is too short for it. `body` starts one foot inside the shaped part so the two pieces overlap. */
function bendEnd(ent, dense, hw, extra) {
  const { W, N, V, U, th, d0, run } = ent.bend;
  const nN = { x: -N.y, y: N.x }, nU = { x: -U.y, y: U.x }, at = (k) => ({ x: V.x + U.x * k, y: V.y + U.y * k });
  const along = (p) => (p.x - V.x) * U.x + (p.y - V.y) * U.y;
  const lotPt = (sg) => ({ x: W.x + sg * nN.x * (ent.hwIn + extra), y: W.y + sg * nN.y * (ent.hwIn + extra) });
  if (run) {
    const curb = (sg) => {
      const e = at(run), p = lotPt(sg), q = { x: e.x + sg * nU.x * (hw + extra), y: e.y + sg * nU.y * (hw + extra) }, h = run * 0.45;
      const b = { x: p.x + N.x * h, y: p.y + N.y * h }, c = { x: q.x - U.x * h, y: q.y - U.y * h };
      const out = Array.from({ length: EASE_STEPS + 1 }, (_, i) => {
        const t = i / EASE_STEPS, m = 1 - t, k = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
        return { x: k[0] * p.x + k[1] * b.x + k[2] * c.x + k[3] * q.x, y: k[0] * p.y + k[1] * b.y + k[2] * c.y + k[3] * q.y };
      });
      out.push({ x: q.x + U.x, y: q.y + U.y });
      return out;
    };
    const rest = dense.filter((p) => along(p) > run + 1.5);
    return rest.length ? { left: curb(1), right: curb(-1), body: [at(run), at(run + 1), ...rest] } : null;
  }
  const tn = Math.tan(th / 2), cr = N.x * U.y - N.y * U.x, z = Math.sign(cr);
  const side = (sg) => {
    const p = lotPt(sg), q = { x: V.x + sg * nU.x * (hw + extra), y: V.y + sg * nU.y * (hw + extra) };
    const t = ((q.x - p.x) * U.y - (q.y - p.y) * U.x) / cr, C = { x: p.x + N.x * t, y: p.y + N.y * t }, T = t - d0;   // C = where this curb's two straights cross
    if (!(T > 1)) return null;
    const R = T / tn, o = { x: C.x - N.x * T + z * nN.x * R, y: C.y - N.y * T + z * nN.y * R }, n = Math.max(8, Math.ceil((th * 90) / Math.PI));
    const pts = [p], vx = -z * nN.x * R, vy = -z * nN.y * R;
    for (let i = 0; i <= n; i++) { const f = (z * th * i) / n, c = Math.cos(f), s = Math.sin(f); pts.push({ x: o.x + vx * c - vy * s, y: o.y + vx * s + vy * c }); }
    return { pts, q, end: along(C) + T };
  };
  const A = side(1), B = side(-1);
  if (!A || !B) return null;
  const e = Math.max(A.end, B.end) + 1;
  for (const k of [A, B]) k.pts.push({ x: k.q.x + U.x * e, y: k.q.y + U.y * e });
  const rest = dense.filter((p) => along(p) > e + 0.5 && hyp(p, W) > 1);
  return rest.length ? { left: A.pts, right: B.pts, body: [at(e - 1), at(e), ...rest] } : null;
}

/** Both ends of a road. `entry` = { s?, e? } (lib/driveEntry.js); `dense` = its centre line, first point to last. Returns { ends: { s?, e? }, body } with `body` running
 *  the road's own way, or null when nothing is shaped (or a shape does not fit the line it is given: the road then draws plain). */
export function entryEnds(dense, entry, hw, extra) {
  if (!entry || !Array.isArray(dense) || dense.length < 2) return null;
  const ends = {};
  let body = dense;
  if (entry.s && entry.s.bend) { const q = bendEnd(entry.s, body, hw, extra); if (!q) return null; ends.s = q; body = q.body; }
  if (entry.e && entry.e.bend) { const q = bendEnd(entry.e, body.slice().reverse(), hw, extra); if (!q) return null; ends.e = q; body = q.body.slice().reverse(); }
  return ends.s || ends.e ? { ends, body } : null;
}

const SC = 100;
const toPath = (ring) => { const q = ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) })); return ClipperLib.Clipper.Orientation(q) ? q : q.reverse(); };
/** the outer ring of the union of `rings` (they overlap: one shape) */
export function unionOuter(rings) {
  const c = new ClipperLib.Clipper(), s = new ClipperLib.Paths();
  c.AddPaths(rings.filter((r) => r && r.length >= 3).map(toPath), ClipperLib.PolyType.ptSubject, true);
  c.Execute(ClipperLib.ClipType.ctUnion, s, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  if (!s.length) return null;
  const big = s.reduce((a, b) => (Math.abs(ClipperLib.Clipper.Area(b)) > Math.abs(ClipperLib.Clipper.Area(a)) ? b : a));
  return big.map((q) => ({ x: q.X / SC, y: q.Y / SC }));
}

const quad = (e) => (e ? [...e.left, ...e.right.slice().reverse()] : null);
/** the pavement of each end that NARROWS, as rings: a median and lane lines drawn at the road's full width stop short of it, or the lanes beside them are squeezed */
export function narrowedRings(dense, entry, hw, extra) {
  const q = entryEnds(dense, entry, hw, extra);
  return q ? ["s", "e"].flatMap((k) => (q.ends[k] && entry[k].hwIn < hw - 0.5 ? [quad(q.ends[k])] : [])) : [];
}

/** the pavement ring of a shaped road; `ringOf(body)` = the plain strip of its middle */
export function entryStripRing(q, ringOf) {
  return unionOuter([quad(q.ends.s), ringOf(q.body), quad(q.ends.e)]);
}

/** one curb line of a shaped road, first end to last. `sign` +1 = left of the road's own direction; `offsetOf(body, sign)` = the plain offset of its middle */
export function entryCurbLine(q, sign, offsetOf) {
  const { s, e } = q.ends;
  const mid = offsetOf(q.body.slice(s ? 1 : 0, e ? -1 : undefined), sign) || [];   // the shaped edges end exactly where the overlap foot does
  const head = s ? (sign > 0 ? s.left : s.right) : [];
  const tail = e ? (sign > 0 ? e.right : e.left).slice().reverse() : [];           // the far end's sides are named from ITS lot outward
  return [...head, ...mid, ...tail];
}
