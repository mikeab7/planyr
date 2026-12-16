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

const SCALE = 100;
export const CARVE_MIN_SQFT = 0.5;   // an overlap smaller than this is float dust where two flush edges meet, never a carve
export const CARVE_MIN_THICK_FT = 0.1; // …and so is a long hair-thin overlap: a rotated flush edge rounds to a sliver (measured: 4 sq ft over 1,145 ft at 315°)
const finite = (v) => Number.isFinite(v);
const finiteBox = (e) => !!e && finite(e.cx) && finite(e.cy) && finite(e.w) && finite(e.h) && e.w > 0 && e.h > 0;
const ringOfEl = (e) => (Array.isArray(e.points) && e.points.length >= 3 ? e.points.map((p) => ({ x: p.x, y: p.y })) : finiteBox(e) ? rectCorners(e) : []);
const bbox = (ring) => ring.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const toPath = (ring) => { const p = ring.map((q) => ({ X: Math.round(q.x * SCALE), Y: Math.round(q.y * SCALE) })); if (ClipperLib.Clipper.Area(p) < 0) p.reverse(); return p; };

/** The ground a PAVING element shares with the buildings: { rings (world feet, one per overlapped piece), area (sq ft, union) }.
 *  `null` when it shares none (the overwhelmingly common case, so a plan with no overlap pays one bounding-box test per building). */
export function pavingCarveOf(el, els) {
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
  if (!clips.length) return null;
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
