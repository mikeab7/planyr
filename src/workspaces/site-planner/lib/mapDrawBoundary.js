/* lib/mapDrawBoundary.js — the Map's in-place "Draw" (owner ask 2026-12-16): the PURE rules.
 *
 * Michael: pressing Draw on the Map must work like Select parcels: "I get the same screen. I can just now click the
 * vertices." The view never moves; a "Drawing…" bar replaces the toolbar; each map click drops a corner; a "Show parcels"
 * box draws the county lot lines for REFERENCE ONLY (never clickable); finishing hands the outline to the SAME decide bar a
 * parcel selection gets ("Plan this site" / "Record info ▾"). This module holds every decision that does not need a map,
 * so `test/mapDrawBoundary.test.js` can pin it: when a click closes the shape, when a click is a duplicate, when the
 * outline can finish, how Escape / Backspace / Enter behave, and the selection record the decide bar receives.
 *
 * Points are `{ lat, lng }` (Leaflet's order); the selection record carries lon/lat rings exactly like a county lot's, so
 * `computeAssembly`, the acreage chip and "Plan this site" need no second path. `source: "drawn"` is the POSITIVE evidence
 * the planner's Parcels list needs to say "Drawn" (parcelOrigin.js — never a guess).
 */
import { SELECT_MIN_ZOOM } from "./selectParcelsHint.js";


/* A click this close (screen pixels) to the FIRST corner closes the outline, once it has three corners. */
export const CLOSE_SNAP_PX = 12;
/* A click this close to the LAST corner is the same corner again (a double-click's two clicks, a shaky tap): ignored. */
export const DUPLICATE_PX = 4;
export const MIN_CORNERS = 3;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** What a map click does while drawing. `pts` = corners so far ({lat,lng}); `px` = the click in container pixels;
 *  `toPx` projects a corner to container pixels (the map's own projection, so the answer follows the zoom).
 *  Returns "close" (finish the outline), "duplicate" (ignore), or "add". */
export function drawClickAction(pts, px, toPx) {
  if (!pts.length) return "add";
  const last = toPx(pts[pts.length - 1]);
  if (dist(last, px) <= DUPLICATE_PX) return "duplicate";
  if (pts.length >= MIN_CORNERS && dist(toPx(pts[0]), px) <= CLOSE_SNAP_PX) return "close";
  return "add";
}

/* Two segments cross (proper crossing; touching at a shared end is not a crossing). */
function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.lng - p.lng) * (r.lat - p.lat) - (q.lat - p.lat) * (r.lng - p.lng));
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
}

/** True when the CLOSED outline crosses itself (a bow-tie): its acreage would be wrong, so it may not finish. */
export function outlineCrossesItself(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue; // neighbours share a corner
      if (segmentsCross(a, b, pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Whether the outline can finish now, and if not, the one plain sentence that says why (null when it can). */
export function finishBlocker(pts) {
  if (pts.length < MIN_CORNERS) return `Click at least ${MIN_CORNERS} corners to make an outline.`;
  if (outlineCrossesItself(pts)) return "The outline crosses itself. Undo a point and go around the edge in order.";
  return null;
}

/** The selection record the decide bar receives: the same shape a county lot's has (MapFinder's `addParcelHit`), with no
 *  county record and `source: "drawn"`. `id` keeps two drawn outlines in one session distinct. */
export function drawnSelectionRecord(pts, id) {
  const ring = pts.map((p) => [p.lng, p.lat]);
  const first = ring[0], last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return {
    key: `drawn:${id}`,
    rings: [ring],
    latlngsList: [ring.map(([lon, lat]) => [lat, lon])],
    addr: null, acct: null, attrs: null, county: null,
    source: "drawn",
  };
}

/** True when a selection record is a hand-drawn outline (not a county lot). */
export const isDrawnRecord = (rec) => !!rec && rec.source === "drawn";

/** The decide bar's summary words for a selection: a drawn outline says so instead of "1 parcel". */
export function selectionSummary(selected, totalAc) {
  const ac = Number.isFinite(totalAc) ? `${totalAc.toFixed(2)} AC` : "…";
  if (selected.length === 1 && isDrawnRecord(selected[0])) return `Drawn outline · ${ac}`;
  return `${selected.length} parcel${selected.length > 1 ? "s" : ""} · ${ac}`;
}

/** The "Drawing…" bar's status words. */
export function drawStatusText(n) {
  if (n === 0) return "Drawing… click the first corner";
  return `Drawing… ${n} point${n === 1 ? "" : "s"}`;
}

/** The bottom tip's one line. A touch screen gets "Tap" words and points at Finish (no Enter key there). */
export function drawTipText(n, touch = false, far = false) {
  /* 2026-12-16 — same rule as Select parcels: from a whole-region view a click is no one corner (a "site" the size of a state).
   * The map never zooms for you (owner: never auto-zoom); the tip says to zoom in and the click is refused in the bar. */
  if (far) return "Zoom in to draw";
  if (n < MIN_CORNERS) return touch ? "Tap the map at each corner" : "Click the map at each corner";
  /* Owner 2026-12-16: no double-click — Enter or the first point finishes. */
  return touch ? "Tap the first point or Finish to close" : "Press Enter or click the first point to finish";
}

/** What a key press does while drawing, or null to leave the key alone. Never while typing in a field, never a key
 *  something else already handled, never when the map is not the visible screen.
 *    Escape            → "cancel"  (the bar's Cancel: the whole outline goes, the map stays where it is)
 *    Backspace/Delete, Ctrl/Cmd+Z → "undo" (the last corner only)
 *    Enter             → "finish" (same as the bar's Finish; refused with the blocker sentence if it cannot). There is no
 *    double-click finish (owner 2026-12-16). */
export function drawKeyAction({ key, ctrl = false, meta = false, shift = false, drawing = false, mapShown = false, typing = false, defaultPrevented = false }) {
  if (!drawing || !mapShown || typing || defaultPrevented) return null;
  if (key === "Escape") return "cancel";
  if (key === "Backspace" || key === "Delete") return "undo";
  if ((ctrl || meta) && !shift && (key === "z" || key === "Z")) return "undo";
  if (key === "Enter") return "finish";
  return null;
}

/** Whether county lot lines are drawn on the map right now: Select parcels always needs them (they are what you click);
 *  Draw shows them only while its "Show parcels" box is ticked, and then for reference only. */
export const parcelOutlinesWanted = ({ selectMode = false, drawMode = false, drawShowParcels = true }) =>
  !!selectMode || (!!drawMode && !!drawShowParcels);

/* "Show parcels" is remembered on this device between drawings (a reading preference, not shared data). */
export const SHOW_PARCELS_KEY = "planyr:mapDraw:showParcels";
export function readShowParcels(storage) {
  try { const v = storage && storage.getItem(SHOW_PARCELS_KEY); return v == null ? true : v !== "0"; } catch (_) { return true; }
}
export function writeShowParcels(storage, on) {
  try { storage && storage.setItem(SHOW_PARCELS_KEY, on ? "1" : "0"); } catch (_) { /* private mode: it just isn't remembered */ }
}

/** True when the map is too far out for a click to mean a corner (the same cutoff as Select parcels). */
export function drawTooFarOut(zoom, minZoom = SELECT_MIN_ZOOM) { return zoom != null && Number.isFinite(zoom) && zoom < minZoom; }

/** The bar's one sentence when a corner click is refused for being too far out. */
export const DRAW_ZOOM_NOTE = "Zoom in closer to draw a corner.";
