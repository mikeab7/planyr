/* B2671421 — trailer parking takes the truck court's paving colour (owner pick "A", then "L3 · barely there",
 * 2026-12-18: "ship barely there"). B2671422 (same day): "I actually want it to always be gray … how it shows on the map
 * view" — no longer export-only; the canvas, the print and (through the planStyle default) the Map all draw it:
 *   - the row's fill is the touching truck court's fill (else the plan's default paving fill),
 *   - its stall lines, band outlines, aisles and outer outline are the court's edge grey,
 *   - the diagonal trailer hatch is not drawn,
 *   - where the row MEETS a truck court, the dividing line is a faint hairline (DIVIDER_W_K × the row's outline weight,
 *     at DIVIDER_OPACITY): "I kind of like the line that differentiates the truck court from the trailer parking" but
 *     lighter; "by lighter i only meant the dividing line" (the stall lines keep A's weight and colour).
 * A trailer fill the person CHOSE (constraint #71, `fillIsChosen`) prints exactly as chosen: this look applies only to the
 * built-in trailer colour (`fillIsChosen` false).
 * Pure: geometry in, answer out. The neighbour search runs once per model change in `resolveElNeighbors`, never per frame. */
import { elCorners } from "./siteGeometry.js";
import { elStyle, fillIsChosen } from "./planStyle.js";

export const DIVIDER_W_K = 0.25;
export const DIVIDER_OPACITY = 0.3;
const TOL_FT = 0.75;       // how far a court edge may sit off the row's side and still be "the same line"
const MIN_SHARE_FT = 4;    // a touch shorter than this is a corner kiss, not a shared edge

const ringOf = (el) => (Array.isArray(el.points) && el.points.length >= 3 ? el.points : elCorners(el));

/* The parts of a rectangular trailer row's four sides that a truck court (a paving element) runs along, in the row's OWN
 * frame (feet from its top-left corner, before rotation; the same frame renderElPx draws a rect element in).
 * → [{ side: "top"|"bottom"|"left"|"right", a, b, courtId }] with a<b measured along that side. */
export function trailerCourtSides(trailer, els) {
  if (!trailer || trailer.type !== "trailer" || trailer.points || !(trailer.w > 0) || !(trailer.h > 0)) return [];
  const courts = (els || []).filter((x) => x && x.type === "paving" && x.id !== trailer.id);
  if (!courts.length) return [];
  const r = -((trailer.rot || 0) * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  const toLocal = (p) => { const dx = p.x - trailer.cx, dy = p.y - trailer.cy; return { x: dx * cs - dy * sn + trailer.w / 2, y: dx * sn + dy * cs + trailer.h / 2 }; };
  const W = trailer.w, H = trailer.h;
  const sides = [
    { side: "top", axis: "y", at: 0, len: W },
    { side: "bottom", axis: "y", at: H, len: W },
    { side: "left", axis: "x", at: 0, len: H },
    { side: "right", axis: "x", at: W, len: H },
  ];
  const out = [];
  for (const c of courts) {
    const ring = ringOf(c).map(toLocal);
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      for (const s of sides) {
        const off = s.axis === "y" ? "y" : "x", run = s.axis === "y" ? "x" : "y";
        if (Math.abs(p[off] - s.at) > TOL_FT || Math.abs(q[off] - s.at) > TOL_FT) continue;
        const a = Math.max(0, Math.min(p[run], q[run])), b = Math.min(s.len, Math.max(p[run], q[run]));
        if (b - a < MIN_SHARE_FT) continue;
        out.push({ side: s.side, a, b, courtId: c.id });
      }
    }
  }
  return out;
}

/* The print look for one trailer row, or null when it does not apply (a chosen trailer fill). A polygon zone, or a row that
 * touches no court, still takes the paving colours (from `courtEl`, else the plan's default paving style) with no hairline.
 * `st` is the row's resolved elStyle; `courtSides` / `courtEl` come from the neighbour record (`resolveElNeighbors`). */
export function trailerPrintLook(st, courtSides, courtEl, settings) {
  if (!st || fillIsChosen("trailer", st.fill)) return null;
  const court = elStyle(courtEl || { type: "paving" }, settings);
  return {
    st: { ...st, fill: court.fill, fillOpacity: court.fillOpacity ?? 1, stroke: court.stroke, strokeOpacity: court.strokeOpacity ?? 1, pattern: null, hatch: false },
    courtFill: court.fill,
    courtWeight: court.weight ?? court.strokeWidth ?? 1.25,
    sides: courtSides || [],
  };
}
