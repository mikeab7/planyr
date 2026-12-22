/* Trailer row label halo (owner pick "A · Paving halo", 2026-12-22: the "50′ Trailer Parking · 150 trailers" label "kind of
 * just blends in with the trailer parking … because there's gray lines dividing it").
 *
 * The label keeps its look; each letter gets a thin edge in the row's OWN paving colour, so the stall lines stop just short
 * of the letters. "The halo works for whatever the background color … if that changes ever, that should still work": the
 * halo is never a fixed colour. It is the fill the row ACTUALLY paints, resolved the same way the canvas draws the row
 * (`trailerPrintLook` over `elStyle`: the touching truck court's grey, the plan default paving, or a fill the person chose,
 * constraint #71), and the ink is picked against that same fill. A row with no solid fill (none / fully transparent /
 * unreadable colour) gets no paving halo and falls back to the plain label, so a halo can never paint a box of the wrong
 * colour. Same answer on screen and on the PDF/PNG sheet (the export renders this same code).
 * Pure — unit-tested in test/trailerLabelHalo.test.js. */
import { elStyle } from "./planStyle.js";
import { trailerPrintLook } from "./trailerPrintLook.js";

/** Halo width as a fraction of the label's font size (the stroke straddles the glyph edge, so half shows outside). */
export const TRAILER_HALO_K = 0.5;

/** The fill a trailer row paints and its opacity — the same resolution elementRender's renderElPx uses. */
export function trailerRowPaint(el, nb, settings) {
  const st0 = elStyle(el, settings);
  const tpl = trailerPrintLook(st0, nb && nb.courtSides, nb && nb.courtEl, settings);
  const st = tpl ? tpl.st : st0;
  return { fill: st.fill, opacity: st.fillOpacity ?? 1 };
}

/** "#abc" / "#aabbcc" / "#aabbccdd" / "rgb(a, b, c)" / "rgba(…)" → [r, g, b] 0–255, else null. */
export function parseColor(c) {
  if (typeof c !== "string") return null;
  const s = c.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return m[1].split("").map((h) => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(s);
  if (m) return [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(+v))));
  return null;
}

/** Dark or white ink for a fill (same split as plannerConstants.labelInk, for any colour format parseColor reads). */
export function inkFor(rgb) {
  const [r, g, b] = rgb.map((v) => v / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.6 ? "#1a1a1a" : "#ffffff";
}

/**
 * The trailer label's text style over the row's painted fill, or null (fall back to the plain label).
 * @param {{ fill: string, opacity?: number }} paint  from trailerRowPaint
 * @param {number} fs  the label's font size (same units as the stroke width)
 * @returns {{ fill: string, stroke: string, strokeWidth: number, strokeOpacity: number } | null}
 */
export function trailerLabelHalo(paint, fs) {
  if (!paint || !(Number(fs) > 0)) return null;
  const op = Number.isFinite(paint.opacity) ? Math.max(0, Math.min(1, paint.opacity)) : 1;
  if (op <= 0) return null;
  const rgb = parseColor(paint.fill);
  if (!rgb) return null;
  return { fill: inkFor(rgb), stroke: paint.fill, strokeWidth: Math.round(fs * TRAILER_HALO_K * 1000) / 1000, strokeOpacity: op };
}
