/* lib/pavingCarve.js — PAVING NEVER COVERS A BUILDING, so a truck court or paving pad that reaches over a building or a corner bump-out stops at its edge
 * and its paved area is LESS the part the building takes (owner, 2026-12-16: "when I extend the paving, and there's a bump out, it covers the bump out. So
 * obviously it shouldn't cover the bump out, but then also … the area is less than the bump out").
 *
 * Why it showed up now: a truck court dragged PAST the building's corner (constraint 68, `alongPast`) keeps that length, and the corner bump-out ("dog-ear",
 * lib/dogEar.js — its own `building` element) sits right where the court now reaches, so the court's fill painted over it and its area counted it twice
 * (once as building, once as paving).
 *
 * NOTHING IS STORED. The court stays the one rectangle the person drags and resizes; the cut is DERIVED from (els) — the drawing (elementRender `nb.carve`)
 * and the Yield (siteMetrics) both read `pavingCarveOf`, so they cannot disagree; moving or deleting the bump-out, resizing the court, or undo recomputes it.
 * Pure, feet, clipper-lib on the same centi-foot grid buildingOutline.js uses.
 */
import ClipperLib from "clipper-lib";
import { rectCorners } from "./buildingOutline.js";
import { identityCache } from "./pureCache.js";
import { turnsOf, turnGeometry } from "./truckTurn.js";

const SCALE = 100;
export const CARVE_MIN_SQFT = 0.5;   // an overlap smaller than this is float dust where two flush edges meet, never a carve
export const CARVE_MIN_THICK_FT = 0.1; // …and so is a long hair-thin overlap: a rotated flush edge rounds to a sliver (measured: 4 sq ft over 1,145 ft at 315°)
const finite = (v) => Number.isFinite(v);
const finiteBox = (e) => !!e && finite(e.cx) && finite(e.cy) && finite(e.w) && finite(e.h) && e.w > 0 && e.h > 0;
const ringOfEl = (e) => (Array.isArray(e.points) && e.points.length >= 3 ? e.points.map((p) => ({ x: p.x, y: p.y })) : finiteBox(e) ? rectCorners(e) : []);
const bbox = (ring) => ring.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const toPath = (ring) => { const p = ring.map((q) => ({ X: Math.round(q.x * SCALE), Y: Math.round(q.y * SCALE) })); if (ClipperLib.Clipper.Area(p) < 0) p.reverse(); return p; };

/** The paving's own ring and the rings of the buildings whose boxes touch it, or null when there are none. */
function buildingsOver(el, els) {
  if (!el || el.type !== "paving" || !Array.isArray(els)) return null;
  const own = ringOfEl(el);
  if (own.length < 3) return null;
  const bb = bbox(own);
  const clips = [];
  for (const x of els) {
    if (!x || x.type !== "building" || x.id === el.id || x.hidden) continue;
    const r = ringOfEl(x);
    if (r.length < 3) continue;
    const b = bbox(r);
    if (b.x1 < bb.x0 || b.x0 > bb.x1 || b.y1 < bb.y0 || b.y0 > bb.y1) continue;
    clips.push(r);
  }
  return clips.length ? { own, clips } : null;
}

/** The ground a PAVING element shares with the buildings: { rings (world feet, one per overlapped piece), area (sq ft, union) }.
 *  `null` when it shares none (the overwhelmingly common case, so a plan with no overlap pays one bounding-box test per building). */
export function pavingCarveOf(el, els) {
  const hit = buildingsOver(el, els);
  if (!hit) return null;
  const { own, clips } = hit;
  try {
    const c = new ClipperLib.Clipper();
    c.AddPath(toPath(own), ClipperLib.PolyType.ptSubject, true);
    clips.forEach((r) => c.AddPath(toPath(r), ClipperLib.PolyType.ptClip, true));
    const out = new ClipperLib.Paths();
    c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    let area = 0;
    const rings = [];
    for (const p of out) {
      const a = Math.abs(ClipperLib.Clipper.Area(p)) / (SCALE * SCALE);
      if (a < CARVE_MIN_SQFT) continue;
      const per = p.reduce((t, q, i) => { const n = p[(i + 1) % p.length]; return t + Math.hypot(n.X - q.X, n.Y - q.Y); }, 0) / SCALE;
      if (per > 0 && (2 * a) / per < CARVE_MIN_THICK_FT) continue;   // thickness ≈ 2·area / perimeter
      area += ClipperLib.Clipper.Area(p) / (SCALE * SCALE);   // holes (negative winding) would subtract, as they should
      if (ClipperLib.Clipper.Area(p) > 0) rings.push(p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE })));
    }
    return rings.length && area > CARVE_MIN_SQFT ? { rings, area } : null;
  } catch (e) {
    console.error("pavingCarveOf failed — paving drawn uncut", e);   // LOUD-FAILURE: never a silent skip
    return null;
  }
}

/* ---------- the OUTLINE of what is left (owner, 2026-12-22: the selection box should "look like the thing is tracing all the way
 * around the bump out", with extra points at the turns, while the court's own corner "should still show up"). ---------- */
export const OUTLINE_SNAP_FT = 0.5;    // a building edge this close to the paving's own edge IS that edge
export const OUTLINE_STRIP_FT = 2;     // …and a strip this thin left OUTSIDE a bump-out (a court end hand-dragged a foot past it) is not traced: it would read as a double line
const outlineCache = identityCache(16);   // keyed on the plan's `els` array (replaced on every edit, never mutated), so a pan or zoom recomputes nothing

/** The boundary of a PAVING element LESS the buildings / bump-outs it reaches over, in world feet:
 *  { rings (outer boundaries and any holes), turns (the points where the boundary turns that are not the element's own corners),
 *    edgeMid(nx, ny) (middle of the longest part of that side still showing, or null when none of it is) }.
 *  `null` when nothing is cut, so the caller keeps the plain outline. The stored rectangle and its corner grips are untouched. */
export function pavingOutlineOf(el, els) {
  if (!el || el.type !== "paving" || !Array.isArray(els)) return null;
  const memo = outlineCache.get(els, el.id);
  if (memo && memo.el === el) return memo.out;
  return outlineCache.set(els, el.id, { el, out: withTurns(el, els, traceOutline(el, els)) }).out;
}

/* 2026-12-22 (truck turnaround, lib/truckTurn.js): a truck court with a turnaround is outlined round the WHOLE paved shape, court and bulb as
 * one (constraint #69: the selection runs on the element's own boundary). The bump-out cut above stays; the turn's paving is already cut by buildings. */
function withTurns(el, els, base) {
  if (!turnsOf(el).length) return base;
  try {
    const pave = el.turns.flatMap((_, i) => (turnGeometry(el, i, els) || { pave: [] }).pave);
    if (!pave.length) return base;
    const own = base ? base.rings : [rectCorners(el)];
    const c = new ClipperLib.Clipper();
    [...own, ...pave].forEach((r) => { const p = toPath(r); if (ClipperLib.Clipper.Area(p) < 0) p.reverse(); c.AddPath(p, ClipperLib.PolyType.ptSubject, true); });
    const out = new ClipperLib.Paths();
    c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const rings = out.map((p) => p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE })));
    return rings.length ? { rings, turns: base ? base.turns : [], edgeMid: base ? base.edgeMid : () => null } : base;
  } catch (e) {
    console.error("pavingOutlineOf: turnaround outline failed — court outlined without it", e);   // LOUD-FAILURE
    return base;
  }
}

function traceOutline(el, els) {
  const hit = buildingsOver(el, els);
  if (!hit) return null;
  // A rectangle is cut in its OWN frame, where a flush bump-out's edges are exactly parallel to its own at any rotation.
  const poly = Array.isArray(el.points) && el.points.length >= 3;
  const th = poly ? 0 : ((el.rot || 0) * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th), ox = poly ? 0 : el.cx, oy = poly ? 0 : el.cy;
  const hw = poly ? 0 : el.w / 2, hh = poly ? 0 : el.h / 2;
  // lo / hi = this building's own reach on the axis: only its FAR side closes a strip, so a shallow real overlap is still traced
  const snap = (v, h, lo, hi) => (Math.abs(v - h) < (v > hi - 0.05 ? OUTLINE_STRIP_FT : OUTLINE_SNAP_FT) ? h
    : Math.abs(v + h) < (v < lo + 0.05 ? OUTLINE_STRIP_FT : OUTLINE_SNAP_FT) ? -h : v);
  const snapRing = (r) => { const q = r.map(toLocal), b = bbox(q); return q.map((p) => ({ x: snap(p.x, hw, b.x0, b.x1), y: snap(p.y, hh, b.y0, b.y1) })); };
  const toLocal = (p) => { const x = p.x - ox, y = p.y - oy; return { x: x * cs + y * sn, y: -x * sn + y * cs }; };
  const toWorld = (p) => ({ x: ox + p.x * cs - p.y * sn, y: oy + p.x * sn + p.y * cs });
  const own = poly ? hit.own : [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
  const clips = hit.clips.map((r) => (poly ? r : snapRing(r)));
  try {
    const run = (type) => {
      const c = new ClipperLib.Clipper();
      c.AddPath(toPath(own), ClipperLib.PolyType.ptSubject, true);
      clips.forEach((r) => c.AddPath(toPath(r), ClipperLib.PolyType.ptClip, true));
      const out = new ClipperLib.Paths();
      c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
      return out.filter((p) => {
        const a = Math.abs(ClipperLib.Clipper.Area(p)) / (SCALE * SCALE);
        const per = p.reduce((t, q, i) => { const n = p[(i + 1) % p.length]; return t + Math.hypot(n.X - q.X, n.Y - q.Y); }, 0) / SCALE;
        return a >= CARVE_MIN_SQFT && per > 0 && (2 * a) / per >= CARVE_MIN_THICK_FT;
      });
    };
    if (!run(ClipperLib.ClipType.ctIntersection).length) return null;   // only flush neighbours: nothing is cut
    const local = run(ClipperLib.ClipType.ctDifference).map((p) => p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE })));
    if (!local.length) return null;   // wholly under a building: keep the plain outline so the selection still shows
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
    const turns = local.flat().filter((p) => !own.some((q) => near(p, q))).map(toWorld);
    const edgeMid = (nx, ny) => {
      if (poly) return null;
      const on = (p) => (nx ? Math.abs(p.x - nx * hw) : Math.abs(p.y - ny * hh)) < 0.05;
      let best = null;
      for (const r of local) r.forEach((a, i) => {
        const b = r[(i + 1) % r.length];
        if (!on(a) || !on(b)) return;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (!best || len > best.len) best = { len, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      });
      return best ? toWorld(best) : null;
    };
    return { rings: local.map((r) => r.map(toWorld)), turns, edgeMid };
  } catch (e) {
    console.error("pavingOutlineOf failed — selection drawn as the plain rectangle", e);   // LOUD-FAILURE
    return null;
  }
}
