/* medianNose — a divided road's median drawn the way it is built: ROUND NOSES at each end, held by a curb.
 *
 * Owner, 2026-12-18: "The median in a divided boulevard should round out at the end and then have a gray line to signify the
 * curved line that holds the median." Before this, a median band was a plain tinted strip (the band polygon clipped to the road's
 * decoration domain, roadDeco.js), so wherever it stopped (a junction throat where a side road crosses, the road's own end, a
 * taper) it ended on a SQUARE cut with no edge at all.
 *
 * The shape here is the median band, cut to where decoration may paint, then OPENED by its own half-width: shrunk inward by the
 * radius and grown back out with ROUND joins. Along the run nothing changes (shrink then grow returns the same straight edges);
 * every square end comes back as a half-circle whose tip sits exactly on the old cut, so a median opening at a junction keeps its
 * full width and the nose never pokes into the crossing. Where the band narrows (a taper into a narrower road) the median ends
 * where it is still full width, which is where a real median nose sits. A piece shorter than its own width disappears.
 *
 * Pure: world feet in, rings in world feet out (outer rings; a median has no holes). The caller strokes the outline in the
 * road's own curb colour. clipper-lib on the same thousandth-of-a-foot grid as roadNetwork.js / buildingOutline.js. */
import ClipperLib from "clipper-lib";

const SCALE = 1000;                // feet → thousandths of a foot
const ARC_TOL_FT = 0.005;          // a nose is a true half-circle; it was drawn as ten straight pieces (constraint #91)
const RADIUS_K = 0.995;            // a hair under the half-width, so rounding never erases a band that is exactly full width
const MIN_HALF_FT = 0.5;           // a median narrower than a foot has no nose to draw

const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromPath = (path) => path.map((c) => ({ x: c.X / SCALE, y: c.Y / SCALE }));

function offsetPaths(paths, deltaFt) {
  const co = new ClipperLib.ClipperOffset(2, ARC_TOL_FT * SCALE);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  co.Execute(out, deltaFt * SCALE);
  return out;
}

/** The rounded median's outline rings, in world feet.
 *  `left` / `right` — the band's two edges (open polylines along the road, same direction).
 *  `domain` — the rings the road's decoration may paint inside (evenodd), or null/undefined for "the whole band".
 *  `halfFt` — the median's half-width (the nose radius). */
export function roundedMedianRings(left, right, domain, halfFt) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length < 2 || right.length < 2) return [];
  if (!(halfFt >= MIN_HALF_FT)) return [];
  if (Array.isArray(domain) && !domain.length) return [];
  let band = [toPath([...left, ...right.slice().reverse()])];
  if (Array.isArray(domain)) {
    const clip = domain.filter((r) => Array.isArray(r) && r.length >= 3).map(toPath);
    if (!clip.length) return [];
    const c = new ClipperLib.Clipper();
    c.AddPaths(band, ClipperLib.PolyType.ptSubject, true);
    c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
    const cut = new ClipperLib.Paths();
    c.Execute(ClipperLib.ClipType.ctIntersection, cut, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftEvenOdd);
    band = cut;
  } else {
    // a self-touching band (a tight bend) is unioned first so the offset sees one clean shape
    const c = new ClipperLib.Clipper();
    c.AddPaths(band, ClipperLib.PolyType.ptSubject, true);
    const u = new ClipperLib.Paths();
    c.Execute(ClipperLib.ClipType.ctUnion, u, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    band = u;
  }
  if (!band.length) return [];
  const r = halfFt * RADIUS_K;
  const opened = offsetPaths(offsetPaths(band, -r), r);
  return opened.filter((p) => p.length >= 3 && ClipperLib.Clipper.Orientation(p)).map(fromPath);
}

/* Cached per band-edge array identity (the edges are rebuilt, never mutated, when the road changes), so a pan or zoom never
 * re-runs the clipper (VIEW-INDEPENDENT-ONCE). */
const _cache = new WeakMap();
export function roundedMedianRingsCached(left, right, domain, halfFt) {
  if (!left || typeof left !== "object") return roundedMedianRings(left, right, domain, halfFt);
  const hit = _cache.get(left);
  if (hit && hit.right === right && hit.domain === domain && hit.halfFt === halfFt) return hit.value;
  const value = roundedMedianRings(left, right, domain, halfFt);
  _cache.set(left, { right, domain, halfFt, value });
  return value;
}
