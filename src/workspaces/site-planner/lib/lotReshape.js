/* lib/lotReshape.js — what a RESHAPE of a car lot does to the plan around it (owner pick B, 2026-12-29; the shape itself is lib/lotShape.js).
 *
 *   • `joinLot` — a lot that is a stack of separate rows and aisles (split, or built with "+" on a wall) becomes ONE lot first, so there is one outline to drag.
 *   • `hostLine` / `heldToHost` — a lot attached to a building keeps to its own side of the wall, and keeps touching it: the along-the-wall heal reads the lot's
 *     rectangle, so an outline that left the wall would be pulled back to it on the next load.
 *   • `roadsToOutline` — the roads that end on the lot run on along their own last leg to the new pavement edge; further than the ordinary follow limit
 *     (lib/driveFollow.js) and the road is left as drawn and lets go. A road the lot has grown OVER is cut back to the new edge however far that is: the rest of
 *     it would lie under the stalls.
 * Pure: no React, no DOM. Tests: test/lotShape.test.js. */
import { carStalls, carBandFronts, elCorners, isCenterlineRoad, roadCurbWidth, roadJunctionVerticesOf, roadStripRing, rot2 } from "./siteGeometry.js";
import { DRIVE_FOLLOW_MAX_FT } from "./driveFollow.js";
import { joinSplitFields } from "./parkStack.js";
import { pavedEdgeOf, roadEndOnEdge } from "./lotShapeEdge.js";
import { distOutside, freeSides, lotRing, lotShapeOf, slantOf, toLocal, toWorld, withLotShape, withRowsAt } from "./lotShape.js";
import { fieldInsidesOf, effectiveStallCount } from "./parkingApproach.js";
import { driveJunctionsOf } from "./roadJunctions.js";
import { rowRingOf } from "./parkingRoadTrim.js";
import { distToSegment, pointInRing, ringArea } from "./ringMath.js";

const RECORDS = ["driveTee", "driveTee2"];

/** the lot `id` belongs to as one element → { els, id, dropped: [ids that are gone], joined } (`els` itself when it already is one) */
export function joinLot(els, id, settings) {
  const J = joinSplitFields(els, settings), run = J.runs.get(J.fieldOf.get(id));
  if (!run) return { els, id, dropped: [], joined: false };
  const lead = run.members.find((m) => m.bandN).el, F = run.field;
  const { sideParkPiece: _p, ...rest } = lead;
  const { splitBands, splitAisles: _a, splitIslands: _i, splitIslandSpec: _s, ...fcfg } = F.cfg;
  const cfg = { ...(lead.cfg || {}) };
  if (fcfg.shape) cfg.shape = fcfg.shape; else delete cfg.shape;
  const lot = { ...rest, cx: F.cx, cy: F.cy, w: F.w, h: F.h, rot: F.rot, cfg };
  // the rows keep facing the way they did: whichever way round puts the most stall rows back where they were
  const score = (flip) => { const s = { ...settings, ...cfg, flipDepth: flip }, L = carStalls(lot.w, lot.h, s), fr = carBandFronts(L, flip); return L.bands.reduce((n, b, i) => n + (splitBands.some((q) => Math.abs(q.y - b.y) < 1 && q.front === fr[i]) ? 1 : 0), 0); };
  const was = !!cfg.flipDepth;
  cfg.flipDepth = score(!was) > score(was) ? !was : was;
  if (!cfg.flipDepth) delete cfg.flipDepth;
  const gone = new Set(run.members.map((m) => m.id));
  const next = els.filter((e) => !gone.has(e.id) || e.id === lead.id).map((e) => {
    if (e.id === lead.id) return lot;
    let out = e;
    for (const k of RECORDS) if (e[k] && gone.has(e[k].targetId)) out = { ...out, [k]: { ...e[k], targetId: lead.id } };
    return out;
  });
  gone.delete(lead.id);
  return { els: next, id: lead.id, dropped: [...gone], joined: true };
}

/** the wall a lot sits against, seen from the lot: { depth(p) = how far a point (lot feet) stands off the wall's plane, out(p, d) = that point moved to stand off by d,
 *  floor = how close the lot comes now } | null. `clamp` is the planner's hostClampOf(el). */
export function hostLine(el, clamp, pts) {
  if (!clamp) return null;
  const { host: H, axis, sign } = clamp, half = axis === "x" ? H.w / 2 : H.h / 2;
  const inHost = (p) => { const q = toWorld(el, p); return rot2(q.x - H.cx, q.y - H.cy, -H.rot); };
  const depth = (p) => sign * inHost(p)[axis] - half;
  const out = (p, d) => { const c = inHost(p); c[axis] = sign * (half + d); const w = rot2(c.x, c.y, H.rot); return toLocal(el, { x: H.cx + w.x, y: H.cy + w.y }); };
  return { depth, out, floor: Math.min(...pts.map(depth)) };
}
const TOUCH = 0.6;
/** a dragged point kept on the lot's side of the wall */
export const heldToHost = (p, line) => (line && line.depth(p) < line.floor ? line.out(p, line.floor) : p);
export const touchesHost = (pts, line) => !line || pts.some((p) => line.depth(p) - line.floor < TOUCH);

/** a road whose end lies inside `ring`, cut back to where it comes in → the road | null (its end is not inside, or all of it is). `i` is the end's index. */
function cutBack(r, i, ring) {
  const pts = i === 0 ? [...r.pts].reverse() : r.pts, vtx = Array.isArray(r.vtx) ? (i === 0 ? [...r.vtx].reverse() : r.vtx) : null;
  let k = pts.length - 1;
  if (!pointInRing(pts[k], ring)) return null;
  while (k > 0 && pointInRing(pts[k], ring)) k--;
  if (pointInRing(pts[k], ring)) return null;
  let at = roadEndOnEdge([pts[k], pts[k + 1]], 1, ring);
  while (!at && k > 0) { k--; at = roadEndOnEdge([pts[k], pts[k + 1]], 1, ring); }      // the bend stands right on the edge: end there instead
  if (!at) return null;
  const np = [...pts.slice(0, k + 1), at], nv = vtx && [...vtx.slice(0, k + 1), {}];
  return { ...r, pts: i === 0 ? np.reverse() : np, ...(nv ? { vtx: i === 0 ? nv.reverse() : nv } : {}) };
}

/** `after` with every road that ended on lot `id` in `before` run to the lot's new edge */
export function roadsToOutline(before, after, id, settings, restrip = (r) => r) {
  const was = before.find((e) => e.id === id), now = after.find((e) => e.id === id);
  if (!was || !now) return after;
  const mine = (r) => isCenterlineRoad(r) && RECORDS.some((k) => r[k] && r[k].targetId === id);
  if (!after.some(mine)) return after;
  const others = after.filter((e) => !mine(e));                         // the way in is not a street to hold back from
  const oldRing = pavedEdgeOf(was, before, settings) || elCorners(was), ring = pavedEdgeOf(now, others, settings, true) || elCorners(now);
  const near = (p) => Math.min(...oldRing.map((a, i) => distToSegment(p, a, oldRing[(i + 1) % oldRing.length])));
  return after.map((r) => {
    if (!mine(r) || r.locked) return r;
    const i = near(r.pts[0]) <= near(r.pts[r.pts.length - 1]) ? 0 : r.pts.length - 1, P = r.pts[i];
    if (near(P) > 6 && distOutside(P, oldRing) > 6) return r;           // a stale record: it was not touching the lot
    const cut = cutBack(r, i, ring);
    if (cut) return restrip(cut);
    const np = roadEndOnEdge(r.pts, i, ring), d = np ? Math.hypot(np.x - P.x, np.y - P.y) : Infinity;
    if (d < 0.05) return r;
    if (d > DRIVE_FOLLOW_MAX_FT) { const out = { ...r }; for (const k of RECORDS) if (out[k] && out[k].targetId === id) delete out[k]; if (!out.driveTee && out.driveTee2) { out.driveTee = out.driveTee2; delete out.driveTee2; } return out; }
    return restrip({ ...r, pts: r.pts.map((p, k) => (k === i ? np : p)) });
  });
}

const sameEnds = (a, b) => a === b || !!(a.pts && b.pts && a.pts.length === b.pts.length && a.pts.every((p, k) => Math.hypot(p.x - b.pts[k].x, p.y - b.pts[k].y) < 0.1));
/** the same for a lot that was resized, or whose setback changed: only where a street holds its pavement back from the outline (an ordinary resize already carries the
 *  road's end with the face it sits on, lib/driveFollow.js). `after` itself when no road had to move. */
export function roadsToPavement(before, after, ids, settings, restrip) {
  let out = after;
  for (const id of ids) {
    const lot = out.find((e) => e.id === id);
    if (!lot || lot.type !== "parking" || !pavedEdgeOf(lot, out, settings, true)) continue;
    let next = roadsMeetLot(before, out, id, settings, restrip);
    if (slantOf(lot)) { next = next.map((e, i) => (sameEnds(e, out[i]) ? out[i] : e)); }
    if (next.some((e, i) => e !== out[i])) out = next;
  }
  return out;
}

/** A road into a shaped lot runs on over the lawn to the paving itself, when the lot's own layout stops short of the outline (lib/lotShapeDrive.js): straight on, or, where a
 *  slanted road would drift along the edge or miss it, from a bend at the outline square to the rows. `els` itself when every road already meets it. */
export function roadsOverLawn(els, id, settings, restrip = (r) => r, edge) {
  const lot = els.find((e) => e.id === id), S = lot && slantOf(lot);
  if (!S || !edge || !edge.length) return els;
  const ring = [...edge].sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0], c = Math.cos((lot.rot * Math.PI) / 180), s = Math.sin((lot.rot * Math.PI) / 180);
  let moved = false;
  const next = els.map((r) => {
    if (!isCenterlineRoad(r) || r.locked || !RECORDS.some((k) => r[k] && r[k].targetId === id)) return r;
    const far = (p) => Math.min(...ring.map((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]))), i = far(r.pts[0]) <= far(r.pts[r.pts.length - 1]) ? 0 : r.pts.length - 1, P = r.pts[i], hw = (+r.travelW || 24) / 2;
    if (pointInRing(P, ring) || far(P) < 1 || distOutside(P, lotRing(lot)) > 6) return r;
    const A = r.pts[i === 0 ? 1 : i - 1], L = Math.hypot(P.x - A.x, P.y - A.y) || 1, on = { x: (P.x - A.x) / L, y: (P.y - A.y) / L };
    const across = [{ x: -s, y: c }, { x: s, y: -c }, { x: c, y: s }, { x: -c, y: -s }].sort((a, b) => b.x * on.x + b.y * on.y - (a.x * on.x + a.y * on.y))[0];
    const reach = (d) => { const q = roadEndOnEdge([{ x: P.x - d.x, y: P.y - d.y }, P], 1, ring), t = q ? Math.hypot(q.x - P.x, q.y - P.y) : Infinity; return t <= DRIVE_FOLLOW_MAX_FT ? { q, t } : null; };
    const a = reach(on), b = reach(across), slip = a ? a.t * Math.abs(on.x * across.y - on.y * across.x) : Infinity, pick = slip <= hw / 2 ? a : b || a;
    if (!pick) return r;
    moved = true;
    if (pick === a) return restrip({ ...r, pts: r.pts.map((p, k) => (k === i ? a.q : p)) });
    const vtx = Array.isArray(r.vtx) ? r.vtx : null;
    return restrip({ ...r, pts: i === 0 ? [b.q, ...r.pts] : [...r.pts, b.q], ...(vtx ? { vtx: i === 0 ? [{}, ...vtx] : [...vtx, {}] } : {}) });
  });
  return moved ? next : els;
}

/** both steps: every road that ended on the lot meets its outline, then its paving */
export function roadsMeetLot(before, after, id, settings, restrip) {
  const next = roadsToOutline(before, after, id, settings, restrip), lot = next.find((e) => e.id === id);
  return lot && slantOf(lot) && next.some((r) => isCenterlineRoad(r) && RECORDS.some((k) => r[k] && r[k].targetId === id)) ? roadsOverLawn(next, id, settings, restrip, lotResult(next, id, settings).bare) : next;
}

/* ---------------- what an outline would give, before it is committed ---------------- */
/** lot `id` of `els` laid out among its roads → { count, edge: [world ring] } (the lot's own edge as the canvas will draw it, lawn left out; the outline itself for a plain rectangle) */
export function lotResult(els, id, settings) {
  const lot = els.find((e) => e.id === id), roads = els.filter((e) => isCenterlineRoad(e) && !e.attachedTo), few = [lot, ...roads], verts = roadJunctionVerticesOf(few), strips = new Map();
  const stripOf = (r) => { if (!strips.has(r)) strips.set(r, roadStripRing(r, settings, verts.get(r.id))); return strips.get(r); };
  const inside = fieldInsidesOf({ els: few, settings, junctions: driveJunctionsOf(few, settings), roads, stripOf, halfOf: (r) => Math.max(0, (+r.travelW || 0) / 2) + roadCurbWidth(r), rowOf: (r) => rowRingOf(r, settings, verts.get(r.id)) });
  const trim = inside.get(id) && inside.get(id).trim;
  return { count: effectiveStallCount(inside, lot, settings), edge: trim ? trim.lot.map((ring) => ring.map((p) => toWorld(lot, p))) : [elCorners(lot)], bare: trim ? (trim.edge || trim.lot).map((ring) => ring.map((p) => toWorld(lot, p))) : null };
}
/** Lot `id` given the outline `pts` (its own feet), its rows seated where they keep the most stalls → { lot, els, count, edge }.
 *  The rows stay where they were on the ground first; only when the outline no longer lets them does the lot try starting them right at its side or clear of a slanted first side. */
export function reshaped(els, id, pts, settings, restrip) {
  const was = els.find((e) => e.id === id), next = withLotShape(was, pts), S = slantOf(next);
  const put = (lot) => { const list = roadsToOutline(els, els.map((e) => (e.id === id ? lot : e)), id, settings, restrip); return { lot, els: list, ...lotResult(list, id, settings) }; };
  const ys = pts.map((p) => p.y), flip = !!((was.cfg && was.cfg.flipDepth) ?? settings.flipDepth), out = flip ? Math.max(...ys) - was.h : -Math.min(...ys);   // how far the side the rows hang from moved out
  const stay = Math.max(0, ((was.cfg && was.cfg.shape && was.cfg.shape.rows) || 0) + out), seats = new Set([Math.round(stay * 100) / 100]);
  if (S) {
    const free = freeSides(S, next.w, next.h), mid = next.h / 2, L = lotShapeOf(next).map((p) => ({ x: p.x, y: flip ? next.h - p.y : p.y }));
    seats.add(0);
    free.forEach((f, i) => { const a = L[i], b = L[(i + 1) % L.length], low = Math.max(a.y, b.y); if (f && low < mid && low <= SEAT_MAX_FT && Math.abs(b.y - a.y) <= 0.35 * Math.abs(b.x - a.x)) seats.add(Math.round(low * 100) / 100); });
  }
  let best = null;
  for (const ft of seats) { const r = put(withRowsAt(next, ft)); if (!best || r.count > best.count) best = r; }
  const list = roadsOverLawn(best.els, id, settings, restrip, best.bare);
  return list === best.els ? best : { ...best, els: list, ...lotResult(list, id, settings) };
}
const SEAT_MAX_FT = 60;
