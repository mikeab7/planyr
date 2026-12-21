/* THE ONE PLACEMENT ENGINE for a site-plan overlay — both surfaces call this file (NEW-1,
 * one-overlay-engine; owner rule 2026-09-23, "the same FEATURE must not be written twice").
 *   • GEO half   — placement {centerLat, centerLon, ftPerPx, rotationDeg} ↔ lat/lon (State Plane,
 *                  convergence-aware). Used by the Map/Comps surface (Leaflet, `site_plan_overlays`).
 *   • CANVAS half — overlay record {x, y, imgW, imgH, ftPerPx[, ftPerPxY], rotation} in the Site
 *                  planner's own feet frame (the SVG canvas, `sheetOverlays`). Used by SitePlanner.jsx.
 * Storage stays split by owner decision; only the MATH is shared, and the two halves bottom out in
 * the SAME helpers below (`rotateOffset`, `normalizeDeg`, and shared/geometry/similarityTransform.js
 * for every fit) — there is no second copy of rotate / scale / fit anywhere. This file merges the former
 * `shared/sitePlans/lib/overlayGeoref.js` (geo) and `site-planner/lib/overlayAlign.js` (canvas).
 *
 * ---- former overlayGeoref.js header ----
 * Pure georeferencing math for an uploaded site-plan overlay (B848496 NEW-2 — the owner
 * rejected the original 2-point control-point wizard: "just mimic the way it works on the
 * site planner module for references" — i.e. the Site Planner's own on-canvas reference-image
 * tool (SitePlanner.jsx `sheetOverlays` + its move/scale/rotate handles), which places an
 * image by DIRECT MANIPULATION rather than by fitting a transform from two clicked point
 * pairs.
 *
 * A placement is {centerLat, centerLon, ftPerPx, rotationDeg} — a real-world anchor point, a
 * uniform scale (feet per source-image pixel), and a rotation in degrees. This is built
 * DIRECTLY, never solved: the two-control-point least-squares fit this replaces was
 * under-constrained (a similarity transform fit from two point pairs cannot distinguish a
 * correct placement from its mirror image without a third point) and it shipped a real
 * production defect — a plan placed upside down, every letter of its title block inverted.
 * A direct rotation can never produce that: it is a proper rotation matrix applied to a known
 * center, not a fit that can flip.
 *
 * `shared/coordinates/statePlane.js` is the app's one real-world coordinate spine: every NAD83 State Plane zone in all 50 states.
 *
 * ⛔ NEW-1 (STATE-PLANE-AUDIT) — THE PROJECTION IS RESOLVED FROM WHERE THE ANCHOR IS, AND NEVER DEFAULTS TO TEXAS. A site plan is
 * never placed in a Web Mercator pixel frame; it is placed in real State Plane feet the whole way through. Until this change the
 * resolver knew three zones (TX South Central, CO North/Central) and everything else fell back to the hardcoded EPSG:2278 grid —
 * a Tennessee site's placement AND its grid convergence ran on Texas South Central (a Dallas one was measurably wrong too: Texas
 * has five zones). Now `placementZone` resolves any zone in any state from the anchor point (county-less: `statePlane.zoneForPoint`
 * answers by the COUNTY the point is in once the county polygons are resident — B2494336 — and by the coarse boxes only before that),
 * and where nothing resolves it uses an explicit site-local frame
 * (`localFrameZone`, `zone.local === true`) so a surface can say "zone unknown". Texas South Central and Colorado placements are
 * byte-identical to before (the statePlane suite pins that). International-foot / metre zones are rescaled to US survey feet
 * (`unitInUsFt`), the unit the overlay math has always spoken.
 */
// The LEAN core, not statePlane.js: a placement has only a point, so it never needs the 2,600-name county table (budget — the table
// stays off the Site route's boot path; see statePlaneCore.js).
import { zoneForPoint, projectToZone, zoneToProject, gridConvergenceDegIn, localFrameZone, unitInUsFt } from "../coordinates/statePlaneCore.js";
import { solveSimilarityLSQ, similarityFromTwoPoints } from "../geometry/similarityTransform.js";
import { effectiveCropRect, activeCrop, cropKind } from "./overlayCrop.js";

/** Degrees folded into [0, 360) — the ONE rotation normaliser (a drag, an align and a re-anchor all
 * land on the same stored range). */
export function normalizeDeg(deg) { return ((deg % 360) + 360) % 360; }

/** The zone a placement anchored at (lat, lon) is placed in: the resolved State Plane zone when one resolves (every NAD83 zone
 * in all 50 states — statePlane.js), else an explicit SITE-LOCAL transverse Mercator centred on the anchor. NEVER the Texas grid:
 * until NEW-1 (STATE-PLANE-AUDIT) anything outside TX/CO silently fell back to EPSG:2278, so a Tennessee or Georgia overlay was
 * placed — and its grid convergence computed — on Texas South Central. `zone.local === true` tells a surface the zone is unknown
 * (show "zone unknown"), it is never a state plane answer. */
export function placementZone(lat, lon) {
  return zoneForPoint(lat, lon) || localFrameZone(lat, lon);
}

/** The projector pair to use for a placement anchored at (lat, lon). The overlay math works in US SURVEY feet whatever the zone's
 * own unit is (an international-foot or metre zone is rescaled by `unitInUsFt`, exactly 1 for the original ftUS zones). */
function projectorsFor(lat, lon) {
  const zone = placementZone(lat, lon);
  const k = unitInUsFt(zone);
  if (k === 1) return { toGrid: (la, lo) => projectToZone(zone, la, lo), toProject: (xy) => zoneToProject(zone, xy), zoneId: zone.id, zone };
  return {
    toGrid: (la, lo) => { const p = projectToZone(zone, la, lo); return { x: p.x * k, y: p.y * k }; },
    toProject: (xy) => zoneToProject(zone, { x: xy.x / k, y: xy.y / k }),
    zoneId: zone.id, zone,
  };
}

/* B1134752 — THE ROTATION APPLIED IN GRID SPACE IS NOT THE ROTATION THE USER SEES ON A
 * TRUE-NORTH-UP MAP, and that gap is the "it seemed to automatically angle it when it placed it"
 * defect: a freshly placed overlay at `rotationDeg: 0` rendered visibly tilted even though the
 * stored value really was 0.
 *
 * Every function below builds a box axis-aligned in STATE PLANE GRID coordinates (grid-x/grid-y)
 * and only THEN converts each corner back to lat/lon. State Plane grid north equals TRUE north
 * only exactly on the zone's central meridian (EPSG:2278's is 99°W, through the Texas Hill
 * Country); anywhere east or west of it the two differ by the grid CONVERGENCE angle — a real,
 * already-modeled geodetic fact this codebase computes elsewhere for exactly this reason
 * (`gridConvergenceDeg`, moved here from the deed-alignment tool alongside this fix — see that
 * module's own header: "~1.5° in the Houston/Katy area", enough to drift a flyer ~1.5° off the
 * aerial's own road grid at rest, no drag involved). A user-facing `rotationDeg` of 0 has to mean
 * "this overlay's top points at TRUE north on screen" — that's what the rotate handle's own
 * screen-pixel angle already assumes (overlayPlacementHandles.js) — so the GRID-space rotation
 * actually fed into `rotateOffset` has to be `rotationDeg` compensated by the local convergence,
 * not `rotationDeg` verbatim. Applied identically in the forward direction (this function,
 * `imagePointToLatLon`) and inverted the same way the user's own `rotationDeg` already was
 * (`latLonToImagePoint`), so a round trip through all three still agrees exactly.
 *
 * No state/county hint is threaded through here — an overlay's placement carries only its own
 * anchor point, so this resolves the zone from the coarse point envelope
 * (`resolveZone`/`gridConvergenceDeg` with no state/county), which `statePlane.js` documents as
 * the correct fallback for exactly this "no county identified" case and is exact for Texas (one
 * zone, no interleaving) — the only imprecision it inherits is Colorado's Front Range county
 * interleave, already a documented, accepted limit of the coarse envelope itself. Outside every
 * modeled zone `gridConvergenceDeg` returns null and this falls back to 0 — UNCHANGED behavior
 * (verbatim grid rotation), matching every other zone-aware fallback in this module. */
function gridRotationDeg(placement) {
  const rot = placement.rotationDeg || 0;
  const conv = gridConvergenceDegIn(placement.centerLat, placement.centerLon, placementZone(placement.centerLat, placement.centerLon));
  return conv == null ? rot : rot - conv;
}

/** True if `p` is a usable placement. */
export function validPlacement(p) {
  return !!p && Number.isFinite(p.centerLat) && Number.isFinite(p.centerLon) &&
    Number.isFinite(p.ftPerPx) && p.ftPerPx > 0;
}

// Image-pixel space is y-DOWN (raster/canvas/screen convention); the project grid (and
// lat/lon) is y-UP (north-positive). `at()` below takes an offset from center in that y-down
// "image-local" frame — the SAME frame a screen-pixel drag naturally lives in, which is what
// lets the interactive handles feed their raw screen-pixel deltas straight into this module
// with no sign-flip of their own (see lib/overlayPlacementDrag.js). A positive `rotationDeg`
// rotates CLOCKWISE as drawn on screen — exactly how the Site Planner's SVG `rotate(deg)` on
// its own reference-image handle already behaves, so a user familiar with that control feels
// the same rotation sense here.
export function rotateOffset(dx, dy, rotationDeg) {
  const rad = ((rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return { rx: dx * cos - dy * sin, ry: dx * sin + dy * cos };
}

/** The four image corners' real-world {lat,lon} under `placement` — what a map renderer needs
 * to place the rotated image. Null if the placement or the image size isn't usable. */
export function overlayCornersFromPlacement(placement, imgW, imgH) {
  if (!validPlacement(placement) || !(imgW > 0) || !(imgH > 0)) return null;
  const { toGrid, toProject } = projectorsFor(placement.centerLat, placement.centerLon);
  const center = toGrid(placement.centerLat, placement.centerLon);
  const halfW = (imgW * placement.ftPerPx) / 2, halfH = (imgH * placement.ftPerPx) / 2;
  const rotDeg = gridRotationDeg(placement);
  const at = (dx, dy) => {
    const { rx, ry } = rotateOffset(dx, dy, rotDeg);
    // grid y is north-positive; a "down" (+y) image-local offset is south, so flip it going in.
    return toProject({ x: center.x + rx, y: center.y - ry });
  };
  return {
    topLeft: at(-halfW, -halfH), topRight: at(halfW, -halfH),
    bottomLeft: at(-halfW, halfH), bottomRight: at(halfW, halfH),
  };
}

/** Real-world {lat,lon} -> the image-pixel point it corresponds to under `placement` — the
 * inverse of the per-corner mapping `overlayCornersFromPlacement` uses. Used once, at PIN
 * CREATION time, to snapshot where on the plan the user actually clicked (`site_plan_point`) —
 * that snapshot, not the comp's lat/lon, is the SOURCE OF TRUTH from then on (see comps.js
 * `validAnchor`'s B972512-HARDENING item 2 writeup); lat/lon is a derived cache that
 * `imagePointToLatLon` below (this function's own inverse) re-derives from it every time the
 * placement changes. Null if the placement or image size isn't usable. */
export function latLonToImagePoint(placement, imgW, imgH, lat, lon) {
  if (!validPlacement(placement) || !(imgW > 0) || !(imgH > 0)) return null;
  const { toGrid } = projectorsFor(placement.centerLat, placement.centerLon);
  const center = toGrid(placement.centerLat, placement.centerLon);
  const p = toGrid(lat, lon);
  const rx = p.x - center.x, ry = -(p.y - center.y); // grid offset -> image-local (y-down) rotated frame
  // Invert the rotation: [dx,dy] = R(-gridRotationDeg) * [rx,ry].
  const { rx: dx, ry: dy } = rotateOffset(rx, ry, -gridRotationDeg(placement));
  const halfW = (imgW * placement.ftPerPx) / 2, halfH = (imgH * placement.ftPerPx) / 2;
  return { x: (dx + halfW) / placement.ftPerPx, y: (dy + halfH) / placement.ftPerPx };
}

/** The image-pixel point (x, y) -> its real-world {lat,lon} under `placement` — the true
 * inverse of `latLonToImagePoint`, and the forward direction `overlayCornersFromPlacement`
 * uses internally for a corner. Exists so a comp's `lat`/`lon` (the authoritative, derived
 * cache — see B972512-HARDENING NEW-1/NEW-2) can be RECOMPUTED from its stored `site_plan_point`
 * (the plan-space source of truth) whenever the placement transform itself changes — dragging,
 * scaling, rotating, or Re-anchoring an overlay must never leave a pinned comp's map position
 * stale. Null if the placement or image size isn't usable. */
export function imagePointToLatLon(placement, imgW, imgH, x, y) {
  if (!validPlacement(placement) || !(imgW > 0) || !(imgH > 0)) return null;
  const { toGrid, toProject } = projectorsFor(placement.centerLat, placement.centerLon);
  const center = toGrid(placement.centerLat, placement.centerLon);
  const halfW = (imgW * placement.ftPerPx) / 2, halfH = (imgH * placement.ftPerPx) / 2;
  const dx = x * placement.ftPerPx - halfW, dy = y * placement.ftPerPx - halfH;
  const { rx, ry } = rotateOffset(dx, dy, gridRotationDeg(placement));
  return toProject({ x: center.x + rx, y: center.y - ry });
}

/** Ground distance in feet between two lat/lon points, through the zone resolved for the FIRST
 * point (matches how a placement's own anchor picks its zone elsewhere in this file) — falls
 * back to the legacy hardcoded projection outside every modeled zone, same as everything else
 * here. Lets a caller (e.g. sizing a freshly placed overlay to the current map view) reuse the
 * same zone-aware math instead of duplicating a raw `projectToGrid` call. */
export function feetBetween(lat1, lon1, lat2, lon2) {
  const { toGrid } = projectorsFor(lat1, lon1);
  const a = toGrid(lat1, lon1), b = toGrid(lat2, lon2);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// A site plan or broker flyer is realistically a couple hundred to a few thousand feet across —
// never a sliver of a foot, and never tens of miles. `suggestFtPerPx` used to size the overlay
// PURELY off the live map viewport (`viewWidthFt * fraction`, with no floor or ceiling), so
// opening the upload flow while the map sat at a wide zoom — the default landing view for an
// account with no located sites yet is the whole continental US, or simply wherever the map was
// last left — produced a placement the owner measured at "622,346 x 466,759 ft": 118 x 88 MILES
// for an ordinary 800x600 image (B850432/NEW-2). These bounds clamp the suggested width into a
// plausible range regardless of the current viewport, so a fresh placement always reads sane on
// sight — "Move / resize" still lets the user scale it to whatever the real plan needs.
export const OVERLAY_SUGGEST_MIN_WIDTH_FT = 150;
export const OVERLAY_SUGGEST_MAX_WIDTH_FT = 3000;

/** A sensible starting size for a freshly placed overlay: `ftPerPx` so the image renders at
 * `fraction` (default 0.6, matching the Site Planner reference-image panel's own "Size to
 * view" button) of the given real-world view width, clamped to
 * [OVERLAY_SUGGEST_MIN_WIDTH_FT, OVERLAY_SUGGEST_MAX_WIDTH_FT] so an extreme viewport (zoomed
 * to a metro, a state, or a single parcel) can never produce an implausible size. Pure sizing
 * math only — the caller supplies the current view width in feet (from the live map) and picks
 * the center. */
export function suggestFtPerPx(viewWidthFt, imgW, fraction = 0.6) {
  if (!(imgW > 0)) return 1;
  const rawWidthFt = viewWidthFt > 0 ? viewWidthFt * fraction : OVERLAY_SUGGEST_MIN_WIDTH_FT;
  const widthFt = Math.min(OVERLAY_SUGGEST_MAX_WIDTH_FT, Math.max(OVERLAY_SUGGEST_MIN_WIDTH_FT, rawWidthFt));
  return Math.max(0.0001, widthFt / imgW);
}

/** Corner-handle drag: uniform scale about the FIXED center. `ratio` is (current pointer
 * distance from center) / (distance at grab) — unitless, so it's correct whether measured in
 * screen pixels or feet, as long as both used the SAME units and the map zoom didn't change
 * mid-drag. Mirrors the Site Planner's own `ovScale` handler exactly. */
export function scalePlacement(placement, ratio) {
  return { ...placement, ftPerPx: Math.max(0.0001, placement.ftPerPx * ratio) };
}

/** Rotate-handle drag: `rot0` is rotationDeg at grab, `deltaDeg` is the change in screen-pixel
 * angle (atan2, degrees) from grab to now. Mirrors the Site Planner's own `ovRotate` handler
 * exactly. */
export function rotatePlacement(placement, rot0, deltaDeg) {
  return { ...placement, rotationDeg: normalizeDeg(rot0 + deltaDeg) };
}

/* =====================================================================================
 * CANVAS half — the Site planner's own feet frame (formerly overlayAlign.js, B73 fallbacks).
 * Pure + browser-free. All points are world feet {x,y}. The overlay's image→world placement
 * (mirrored from the SVG render) is: translate an image point by ftPerPx out of the top-left
 * (x,y), then rotate the whole sheet about its center by `rotation`°. `imagePointToWorld`
 * reproduces that exactly so the alignment can be checked end-to-end.
 * ===================================================================================== */

// B848736 — an overlay's Y-axis scale is USUALLY the same as its X (ftPerPx); a map-captured
// reference is the one case it isn't (aerialPlacement's ftPerPxY — Web Mercator's non-square
// pixels at scale). Every caller here falls back to ftPerPx when ftPerPxY is absent.
const scaleY = (o) => o.ftPerPxY || o.ftPerPx;
const centerOf = (o) => ({ x: o.x + (o.imgW * o.ftPerPx) / 2, y: o.y + (o.imgH * scaleY(o)) / 2 });
// Top-left {x,y} that puts the sheet's center at C (given size + ftPerPx/ftPerPxY).
const tlFromCenter = (C, imgW, imgH, ftPerPx, ftPerPxY = ftPerPx) => ({ x: C.x - (imgW * ftPerPx) / 2, y: C.y - (imgH * ftPerPxY) / 2 });

/* Map an image-space point (px, in [0..imgW]×[0..imgH]) to world feet under the
 * overlay's current placement. */
export function imagePointToWorld(o, ix, iy) {
  const C = centerOf(o);
  const pre = { x: o.x + ix * o.ftPerPx, y: o.y + iy * scaleY(o) };
  const { rx, ry } = rotateOffset(pre.x - C.x, pre.y - C.y, o.rotation);
  return { x: C.x + rx, y: C.y + ry };
}

/* Uniform-scale an overlay by factor k about a fixed world point p0 (rotation kept) —
 * the trace-a-known-dimension result. Returns changed fields {ftPerPx,x,y} or null. */
export function scaleOverlayAbout(o, p0, k) {
  if (!(k > 0) || !isFinite(k)) return null;
  const ftPerPx = o.ftPerPx * k;
  const C = centerOf(o);
  const C2 = { x: p0.x + (C.x - p0.x) * k, y: p0.y + (C.y - p0.y) * k };
  return { ftPerPx, ...tlFromCenter(C2, o.imgW, o.imgH, ftPerPx) };
}

/* The similarity fits are shared/geometry/similarityTransform.js — surfaced here under the names
 * both overlay surfaces have always imported. (Aliases of the ONE implementation, not copies.) */
export { solveSimilarityLSQ };
export const similarityTransform = similarityFromTwoPoints;

/* Apply a similarity transform S (from similarityTransform / solveSimilarityLSQ) to an
 * overlay: scales ftPerPx, adds rotation, repositions via the center. Returns changed
 * fields {ftPerPx,rotation,x,y} or null. */
export function applySimilarityToOverlay(o, S) {
  if (!S) return null;
  const ftPerPx = o.ftPerPx * S.scale;
  const C2 = S.apply(centerOf(o));
  return {
    ftPerPx,
    rotation: normalizeDeg((o.rotation || 0) + S.rotDeg),
    ...tlFromCenter(C2, o.imgW, o.imgH, ftPerPx),
  };
}

/* 2-point alignment: lands the two drawing points (p1,p2) on the two map points (q1,q2). */
export function alignOverlaySimilarity(o, p1, p2, q1, q2) {
  return applySimilarityToOverlay(o, similarityFromTwoPoints(p1, p2, q1, q2));
}


/* =====================================================================================
 * VISIBLE EXTENT (NEW-2, B2163345) — the selection chrome of a CROPPED overlay fits what the user
 * can SEE (the crop rect, or a polygon crop's bounding box; the full image when uncropped), and
 * resize / rotate pivot about that visible region's centre. ONE implementation for both surfaces.
 *
 * Nothing stored changes meaning: `ftPerPx`, `imgW/imgH`, `crop` are untouched; a gesture still
 * scales/rotates the overlay AS A WHOLE, so the crop never drifts relative to the image. Only the
 * pivot moves: after changing ftPerPx / rotation about the image centre, the placement is
 * translated so the visible centre is exactly where it was at grab (`anchorVisibleCentre`).
 * ===================================================================================== */

/** The visible region in IMAGE PIXELS {x,y,w,h} — the crop (rect, or poly bbox) or the whole image. */
export function visibleFrame(o) { const { x, y, w, h } = effectiveCropRect(o); return { x, y, w, h }; }

/** Centre of the visible region, in image pixels. */
export function visibleCenterPx(o) { const f = visibleFrame(o); return { x: f.x + f.w / 2, y: f.y + f.h / 2 }; }

/** The visible region's four corners in image px, order [tl, tr, br, bl]. */
export function visibleCornersPx(o) {
  const f = visibleFrame(o);
  return [{ x: f.x, y: f.y }, { x: f.x + f.w, y: f.y }, { x: f.x + f.w, y: f.y + f.h }, { x: f.x, y: f.y + f.h }];
}

/** The selection chrome's geometry in IMAGE PIXELS, following the crop's REAL edges (owner 2026-12-16:
 * "aligned with the edges of the overlay, as opposed to some reduced square"). A polygon crop traced at a slant to
 * the image axes has a loose axis-aligned bounding box, so the dashed outline AND the click area are the polygon
 * itself; the four scale grips sit on the polygon's own vertices nearest each corner of its box (scale/rotate still
 * pivot about the box centre, so the maths is unchanged); the rotate knob hangs off the topmost vertex. A rect crop
 * (or no crop) answers exactly what it always did: its four corners, and a knob above the top-edge midpoint.
 * `ring` = outline + hit area, `grips` = [tl,tr,br,bl], `top` = rotate stem start. */
export function visibleChromePx(o) {
  const crop = activeCrop(o);
  const corners = visibleCornersPx(o);
  if (crop && cropKind(crop) === "poly" && Array.isArray(crop.pts) && crop.pts.length >= 3) {
    const ring = crop.pts.map(([x, y]) => ({ x, y }));
    const nearest = (c) => ring.reduce((b, p) => (Math.hypot(p.x - c.x, p.y - c.y) < Math.hypot(b.x - c.x, b.y - c.y) ? p : b), ring[0]);
    const ctr = visibleCenterPx(o);
    const top = ring.reduce((b, p) => (p.y < b.y - 1e-6 || (Math.abs(p.y - b.y) <= 1e-6 && Math.abs(p.x - ctr.x) < Math.abs(b.x - ctr.x)) ? p : b), ring[0]);
    return { ring, grips: corners.map(nearest), top };
  }
  return { ring: corners, grips: corners, top: { x: (corners[0].x + corners[1].x) / 2, y: corners[0].y } };
}

/** CANVAS half — the visible centre in world feet under the overlay's current placement. */
export function visibleCenterWorld(o) { const c = visibleCenterPx(o); return imagePointToWorld(o, c.x, c.y); }

/** CANVAS half — apply `patch` (any of ftPerPx / rotation) to `o0`, then translate (x,y) so the
 * VISIBLE centre stays exactly where it was in `o0`. Returns the changed fields {…patch, x, y}. */
export function anchorVisibleCentre(o0, patch) {
  const before = visibleCenterWorld(o0);
  const o1 = { ...o0, ...patch };
  const after = visibleCenterWorld(o1);
  return { ...patch, x: o1.x + (before.x - after.x), y: o1.y + (before.y - after.y) };
}

/** GEO half — apply `patch` (ftPerPx / rotationDeg) to placement-bearing overlay `o0`, then move the
 * anchor (centerLat/centerLon) so the image point (px, py) keeps its lat/lon. Returns the full next
 * overlay. The pivot generalisation of `anchorVisibleCentreGeo` (NEW-7: a traced length scales about the
 * traced segment's midpoint, so what the person measured stays put on the map). */
export function anchorImagePointGeo(o0, px, py, patch) {
  const before = imagePointToLatLon(o0, o0.imgW, o0.imgH, px, py);
  let o1 = { ...o0, ...patch };
  if (!before) return o1;
  // Two passes: grid convergence depends (very slightly) on the anchor, which the first pass moves.
  for (let i = 0; i < 2; i++) {
    const after = imagePointToLatLon(o1, o1.imgW, o1.imgH, px, py);
    if (!after) return o1;
    o1 = { ...o1, centerLat: o1.centerLat + (before.lat - after.lat), centerLon: o1.centerLon + (before.lon - after.lon) };
  }
  return o1;
}

/** GEO half — apply `patch` to `o0`, then move the anchor so the VISIBLE centre keeps its lat/lon. */
export function anchorVisibleCentreGeo(o0, patch) {
  const c = visibleCenterPx(o0);
  return anchorImagePointGeo(o0, c.x, c.y, patch);
}

/** GEO half (NEW-7, "Match 2 points") — fit the placement so each drawing point lands on its map spot.
 * `pairs` = [{ img: {x, y} (image px), ll: {lat, lon} }], 2 or more. Solved as a similarity (uniform scale +
 * rotation + shift, never a flip) in the placement's own State Plane frame, exactly the frame
 * `imagePointToLatLon` maps through, so the result round-trips: feeding the returned placement back through
 * `imagePointToLatLon` lands each img point on its ll (exactly for 2 pairs, best-fit for more).
 * Returns { centerLat, centerLon, ftPerPx, rotationDeg, residualFt } or null (fewer than 2 distinct points). */
export function alignOverlayGeo(o, pairs) {
  if (!validPlacement(o) || !(o.imgW > 0) || !(o.imgH > 0) || !Array.isArray(pairs) || pairs.length < 2) return null;
  const { toGrid, toProject, zone } = projectorsFor(o.centerLat, o.centerLon);
  const fit = solveSimilarityLSQ(pairs.map(({ img, ll }) => {
    const g = toGrid(ll.lat, ll.lon);
    return { from: { x: img.x - o.imgW / 2, y: img.y - o.imgH / 2 }, to: { x: g.x, y: -g.y } }; // both y-down
  }));
  if (!fit || !(fit.scale > 0)) return null;
  const T = fit.apply({ x: 0, y: 0 });                      // the image centre, in the y-down grid frame
  const centre = toProject({ x: T.x, y: -T.y });
  const conv = gridConvergenceDegIn(centre.lat, centre.lon, zone);  // same zone as the fit; rotationDeg = gridRotation + convergence
  return {
    centerLat: centre.lat, centerLon: centre.lon, ftPerPx: fit.scale,
    rotationDeg: normalizeDeg(fit.rotDeg + (conv == null ? 0 : conv)), residualFt: fit.residual,
  };
}
