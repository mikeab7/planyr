/* siteAnchor — the ONE answer to "where does this site's map marker (and its name tag) sit" (B<NEW-1>).
 *
 * THE BUG: the Map's site pin was drawn at `site.origin` — the frame origin the plan was created
 * around (typically where the first parcel was clicked, or a centroid/bbox centre at creation).
 * That point says nothing about the parcel's shape, so on a big irregular parcel (Katz, Rankin Rd —
 * a wide rectangle with a long tail and a notch) it can sit in the notch, on the neighbour's lots.
 *
 * THE FIX: derive the display point from the geometry (shapeCenter.js, 2026-12-16): the point
 * nearest the land's area centroid that keeps a margin from every edge scaled to the land's size
 * (a fraction of the pole of inaccessibility's clearance). A convex parcel's pin sits at its centroid.
 *   · several parcels  → measured as ONE piece of land (shared lot lines are not edges)
 *   · save-and-except holes (`exceptions`) → never land in one
 *   · no usable parcel → the stored origin (nothing to derive from; callers can tell via `source`)
 * The stored origin is NEVER rewritten; this is computed at read time, memoised per geometry
 * (WeakMap on the ring array), so a pan/zoom re-render costs a lookup, not a search.
 *
 * Pure (no DOM/Leaflet). Unit-tested in test/siteAnchor.test.js.
 */
import { shapeCenter } from "./shapeCenter.js";
import { feetToLatLngPair as feetToLatLng } from "./mapLock.js";

// Same predicate as splitIntegrity.isLiveActive, inlined: that module pulls in clipper-lib.
const isLiveActive = (p) => !!(p && p.active !== false && !p.deletedAt && !p.deleted_at);

const cache = new WeakMap();

function holesOf(pc) {
  const ex = Array.isArray(pc && pc.exceptions) ? pc.exceptions : [];
  return ex.map((h) => (h && Array.isArray(h.pts) ? h.pts : Array.isArray(h) ? h : null)).filter((r) => r && r.length >= 3);
}

/** Feet-frame anchor for ONE polygon (outer ring + optional holes): inside, edge-clear, as near the centroid as the
 * margin allows (shapeCenter.js — the one rule every map icon on land uses, 2026-12-16). */
export function polygonAnchor(ring, holes = []) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  return shapeCenter([{ outer: ring, holes }]);
}

/** Feet-frame anchor for a site's drawable parcels, or null when none has a usable ring. Every live/active parcel
 * counts as ONE piece of land (2026-12-16: "centered in the center mass … within the boundaries of the parcel"),
 * so the icon of a two-lot assembly sits in the middle of the assembly, not in whichever lot is bigger. */
export function siteAnchorFeet(drawParcels) {
  const live = (drawParcels || []).filter((pc) => isLiveActive(pc) && Array.isArray(pc.points) && pc.points.length >= 3);
  if (!live.length) return null;
  const key = live.length === 1 ? live[0].points : null;
  if (key) { const hit = cache.get(key); if (hit && hit.ex === live[0].exceptions) return hit.out; }
  const out = shapeCenter(live.map((pc) => ({ outer: pc.points, holes: holesOf(pc) })));
  if (key) cache.set(key, { ex: live[0].exceptions, out });
  return out;
}

/** {lat, lon, source} for the marker. `source` is "geometry" when derived from a parcel, "origin"
 * when only the stored point was available (no parcel, or no origin frame to place feet in). */
export function siteAnchorLatLon(site, drawParcels) {
  const o = site && site.origin;
  if (!o || !Number.isFinite(o.lat) || !Number.isFinite(o.lon)) return null;
  const f = siteAnchorFeet(drawParcels);
  if (f) {
    const [lat, lon] = feetToLatLng(f, o.lat, o.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon, source: "geometry" };
  }
  return { lat: o.lat, lon: o.lon, source: "origin" };
}
