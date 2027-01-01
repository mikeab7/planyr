/* roadDeco — where a road's DECORATION (cross-section band fills, lane seams, texture) is allowed to paint, as a pure function of the junctions.
 *
 * NEW-1 (2026-10-15). The pavement is ONE dissolved shape per cluster, but each road's decoration used to be bounded by that road's OWN strip ring. At a
 * junction the strip's straight edge is exactly where the (untinted) curb-return wedge begins, so every tinted band stopped on a straight line running
 * along the pavement — a visible line between the road's body and the curve beside it (B1958144 had buried it under the fill; moving the deco above the
 * fill exposed it). The rule here: a road's decoration ENDS AT THE THROAT — a lateral cut across the road where the curb returns begin — and never runs
 * on along the strip past it. Side road: cut where its two returns leave its edges. Through road: cut across the throat span between the two tangent
 * points the side road's returns left on it (a median opens there). Whatever remains is `strip ∖ cuts ∖ pads`: its only edges are the pavement's own
 * outline, lateral end cuts, and the road's own end caps.
 *
 * Pure: world feet in / out. */
import { pointInRing } from "./ringMath.js";

const WELD_REACH_FT = 1.5; // two road ends this close are the same point
const MARGIN_FT = 4;     // lateral overshoot of a cut past the strip (the clipper difference only needs it to cover the strip's width)
const unit = (v) => { const L = Math.hypot(v.x, v.y) || 1; return { x: v.x / L, y: v.y / L }; };
const dot = (a, b) => a.x * b.x + a.y * b.y;

/** A rectangle: `from`→`from + u·len`, ±`half` either side of that axis. */
function bar(from, u, len, half) {
  const n = { x: -u.y, y: u.x };
  const c = (a, b) => ({ x: from.x + u.x * a + n.x * b, y: from.y + u.y * a + n.y * b });
  return [c(0, half), c(len, half), c(len, -half), c(0, -half)];
}

/** The regions each road's decoration must NOT paint, from the tee and drive junctions: `{ all }`, a Map<roadId, ring[]> of every cut (side-road end cuts + the
 *  through road's full-width throat cut) — what band fills, lane lines and texture honour. */
export function junctionMouthCuts({ teeJunctions = [], driveJunctions = [], weldJunctions = [], halfOf = () => 0, byId }) {
  const cuts = new Map();
  const add = (id, ring) => {
    if (!byId.has(id)) return;
    if (!cuts.has(id)) cuts.set(id, []);
    cuts.get(id).push(ring);
  };
  for (const tj of teeJunctions) {
    const g = tj.geom || {};
    if (!byId.has(tj.sideId) || !byId.has(tj.throughId)) continue;
    // SIDE road: from just behind the node out to where the farther of its two returns leaves its edge
    if (g.sideU) {
      let cut = 0;
      for (const gap of g.gaps || []) {
        if (!(gap.a === 2 || gap.b === 2)) continue;
        const tan = gap.a === 2 ? gap.tanA : gap.tanB;
        cut = Math.max(cut, dot({ x: tan.x - tj.T.x, y: tan.y - tj.T.y }, g.sideU));
      }
      cut = Math.max(cut, g.halfG || 0);
      /* The side road is STORED to its end point, but a joint on a long curve is built on the curve as DRAWN, up to tens of feet short of it: the cut starts behind
       * that stored end, or the last piece of centre line is left lying in the through road's lanes. */
      const ends = byId.get(tj.sideId).pts || [], back = 2 + (ends.length ? Math.min(...[ends[0], ends[ends.length - 1]].map((p) => Math.hypot(p.x - tj.T.x, p.y - tj.T.y))) : 0);
      add(tj.sideId, bar({ x: tj.T.x - g.sideU.x * back, y: tj.T.y - g.sideU.y * back }, g.sideU, cut + back, (g.halfS || 0) + MARGIN_FT));
    }
    // THROUGH road: the whole width across the throat span
    const [t1, t2] = g.throughTangents || [];
    if (t1 && t2 && g.nTee) {
      const span = Math.hypot(t2.x - t1.x, t2.y - t1.y);
      if (span > 1e-6) {
        const u = unit({ x: t2.x - t1.x, y: t2.y - t1.y });
        const n = g.nTee;                                   // unit, toward the side road
        const depth = 2 * (g.halfG || 0) + 2 * MARGIN_FT;
        // axis along `-n` from the near edge's outside, `bar` lateral = along u: build explicitly
        const o = { x: t1.x + n.x * MARGIN_FT, y: t1.y + n.y * MARGIN_FT };
        add(tj.throughId, [o, { x: o.x + u.x * span, y: o.y + u.y * span }, { x: o.x + u.x * span - n.x * depth, y: o.y + u.y * span - n.y * depth }, { x: o.x - n.x * depth, y: o.y - n.y * depth }]);
      }
    }
  }
  for (const dj of driveJunctions) {
    if (!byId.has(dj.sideId) || !dj.sideU || !dj.junctionPt) continue;
    let cut = 0;
    for (const tan of (dj.geom && dj.geom.sideTangents) || []) cut = Math.max(cut, dot({ x: tan.x - dj.junctionPt.x, y: tan.y - dj.junctionPt.y }, dj.sideU));
    add(dj.sideId, bar({ x: dj.junctionPt.x - dj.sideU.x * 2, y: dj.junctionPt.y - dj.sideU.y * 2 }, dj.sideU, cut + 2, (dj.halfS || 0) + MARGIN_FT));
  }
  /* 2026-12-22 — THREE OR MORE road ends meeting at one point are an intersection too: each arm's decoration ends where it reaches the paving of the arms
   * crossing it, so no lane line runs on into another's. (Two ends meeting is one road going on, and its lines run through.) */
  for (const wj of weldJunctions) {
    const arms = [];
    for (const id of new Set(wj.ids)) {
      const r = byId.get(id);
      if (!r) continue;
      for (const [i, j] of [[0, 1], [r.pts.length - 1, r.pts.length - 2]]) {
        if (Math.hypot(r.pts[i].x - wj.P.x, r.pts[i].y - wj.P.y) <= WELD_REACH_FT) arms.push({ id, half: halfOf(r), u: unit({ x: r.pts[j].x - r.pts[i].x, y: r.pts[j].y - r.pts[i].y }) });
      }
    }
    if (arms.length < 3) continue;
    for (const a of arms) {
      let cut = 0;
      for (const b of arms) {
        const sin = Math.abs(a.u.x * b.u.y - a.u.y * b.u.x);
        if (b !== a && sin > 0.3) cut = Math.max(cut, (b.half + a.half * Math.abs(dot(a.u, b.u))) / sin);
      }
      if (cut > 0) add(a.id, bar({ x: wj.P.x - a.u.x * 2, y: wj.P.y - a.u.y * 2 }, a.u, cut + 2, a.half + MARGIN_FT));
    }
  }
  return { all: cuts };
}

/** The distance from `p` to the nearest edge of any of `rings`. */
export function distToRings(p, rings) {
  let best = Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
      const d = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
      if (d < best) best = d;
    }
  }
  return best;
}

/** The shortest piece of a lane line worth painting (ft): a scrap between two openings reads as a stray tick, not a lane line. */
export const LANE_RUN_MIN_FT = 8;
/** The runs of a lane line that lie INSIDE the road's decoration domain (evenodd rings; undefined = the whole road, an empty list = nowhere), so the line itself
 *  ends at a junction throat. It used to be drawn end to end and only HIDDEN there by an SVG clip, which the editable PDF does not carry: every side road's centre
 *  line printed on across the boulevard, and the boulevard's lane lines ran through its own openings. Cached per line (VIEW-INDEPENDENT-ONCE). */
export function laneRunsInDomain(line, domain) {
  if (!Array.isArray(line) || line.length < 2) return [];
  if (!Array.isArray(domain)) return [line];
  const hit = laneRunCache.get(line);
  if (hit && hit.domain === domain) return hit.value;
  const rings = domain.filter((r) => Array.isArray(r) && r.length >= 3);
  const long = (r) => { let s = 0; for (let i = 1; i < r.length; i++) s += Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y); return s >= LANE_RUN_MIN_FT; };
  const value = rings.length ? polylineRuns(line, rings, (p) => rings.reduce((c, r) => (pointInRing(p, r) ? !c : c), false)).filter(long) : [];
  laneRunCache.set(line, { domain, value });
  return value;
}
const laneRunCache = new WeakMap();

/** Cut `line` at its exact crossings with `cut` and keep the pieces whose midpoint passes `keep`. */
function polylineRuns(line, cut, keep) {
  const runs = [];
  let cur = null;
  const add = (p) => { if (!cur) cur = [p]; else { const q = cur[cur.length - 1]; if (Math.hypot(p.x - q.x, p.y - q.y) > 1e-9) cur.push(p); } };
  const end = () => { if (cur && cur.length >= 2) runs.push(cur); cur = null; };
  for (let s = 0; s + 1 < line.length; s++) {
    const p = line[s], q = line[s + 1], dx = q.x - p.x, dy = q.y - p.y;
    const ts = [0, 1];
    for (const r of cut) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], ex = b.x - a.x, ey = b.y - a.y, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k], t1 = ts[k + 1];
      if (t1 - t0 < 1e-9) continue;
      const tm = (t0 + t1) / 2;
      if (!keep({ x: p.x + dx * tm, y: p.y + dy * tm })) { end(); continue; }
      if (t0 === 0) add({ x: p.x, y: p.y }); else add({ x: p.x + dx * t0, y: p.y + dy * t0 });
      add(t1 === 1 ? { x: q.x, y: q.y } : { x: p.x + dx * t1, y: p.y + dy * t1 });
    }
  }
  end();
  return runs;
}

/** Split the dissolved pavement's OUTLINE (`edge`: open polylines, a closed ring has its first point repeated) by the road that OWNS each piece, so a road's curbs can be
 *  stroked in that road's own style: a segment belongs to the road whose STRIP ring it lies on (within `tol` ft), and a curb-return arc — which lies on no strip —
 *  to the road whose junction wedge it bounds (the nearest). `ownerRings` is `Map<roadId, { strip: ring|null, extra: ring[] }>`. Returns `Map<roadId, polyline[]>`;
 *  consecutive segments of one owner stay ONE polyline (so a one-owner outline comes back as the same lines, and a closed ring is not cut open at its start). */
export function splitEdgeByOwner(edge, ownerRings, tol = 0.25) {
  const out = new Map();
  if (!Array.isArray(edge) || !ownerRings || !ownerRings.size) return out;
  const ids = [...ownerRings.keys()];
  const ownerOf = (m) => {
    let sid = null, sd = Infinity, aid = ids[0], ad = Infinity;
    for (const id of ids) {
      const o = ownerRings.get(id), ds = o.strip ? distToRings(m, [o.strip]) : Infinity;
      if (ds < sd) { sd = ds; sid = id; }
      const da = Math.min(ds, o.extra && o.extra.length ? distToRings(m, o.extra) : Infinity);
      if (da < ad) { ad = da; aid = id; }
    }
    return sd <= tol ? sid : aid;
  };
  const push = (id, run) => { if (run.length >= 2) { if (!out.has(id)) out.set(id, []); out.get(id).push(run); } };
  for (const line of edge) {
    if (!Array.isArray(line) || line.length < 2) continue;
    const closed = line.length > 3 && Math.hypot(line[0].x - line[line.length - 1].x, line[0].y - line[line.length - 1].y) < 1e-9;
    const runs = [];   // { id, pts }
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], id = ownerOf({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), last = runs[runs.length - 1];
      if (last && last.id === id) last.pts.push(b); else runs.push({ id, pts: [a, b] });
    }
    if (closed && runs.length > 1 && runs[0].id === runs[runs.length - 1].id) { const tail = runs.pop(); runs[0].pts = [...tail.pts, ...runs[0].pts.slice(1)]; }
    for (const r of runs) push(r.id, r.pts);
  }
  return out;
}
