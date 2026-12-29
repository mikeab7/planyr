import { curbStrokePx } from "./roadGeometry.js";

// Export-time presentation tuning (NEW-2 / NEW-3, 2026-06-29).
//
// Why this exists: the live planner canvas authors element strokes in SCREEN pixels
// (a building/parcel outline at weight 2, surfaces 1.25, parking/dock hairlines
// 0.5–0.75). When the plan SVG is cloned and nested into the print sheet, those
// pixel weights are scaled by the sheet's "fit" transform — a factor that depends on
// the zoom the user happened to be at when they hit print. The result: line work that
// bakes in heavy and inconsistent, reading "cartoonish / unprofessional" on the PDF.
//
// The fix is to retarget every stroke to a real PHYSICAL drafting weight on paper,
// independent of zoom. `printStrokeWidth` is the pure core: given a stroke's authored
// width (in clone/viewBox units) and the sheet-fit scale (centi-inches of paper per
// viewBox unit), it returns the width that makes the stroke print at a target point
// weight — preserving the existing hierarchy (object lines heaviest, striping
// hairline) while bringing the whole drawing down to a crisp, professional weight.

// One centi-inch (1/100 in) is 0.72 pt (1 in = 72 pt). A stroke `sw` viewBox-units
// wide, scaled by `sheetScale` centi-inches/unit, prints at `sw·sheetScale·0.72` pt.
export const PT_PER_CENTI_INCH = 0.72;

// Target physical weights (points) for the print/PDF line work. `refSw` is the
// authored width that maps to `objectPt` (the building/parcel object line, weight 2);
// everything else scales proportionally and is clamped to [minPt, maxPt] so the
// thinnest striping never disappears and a stray heavy stroke never over-darkens.
export const PRINT_WEIGHTS = { objectPt: 0.6, refSw: 2, minPt: 0.32, maxPt: 1.5 };

// Compute the printed-stroke width (in clone/viewBox units) for an authored stroke.
// `sheetScale` = centi-inches of paper per one viewBox unit (the sheet-fit factor).
// Returns the input unchanged when either input is non-positive (defensive).
export function printStrokeWidth(sw, sheetScale, opts = {}) {
  const w = Number(sw), s = Number(sheetScale);
  if (!(w > 0) || !(s > 0)) return w;
  const { objectPt, refSw, minPt, maxPt } = { ...PRINT_WEIGHTS, ...opts };
  const desiredPt = Math.max(minPt, Math.min(maxPt, (w / refSw) * objectPt));
  return desiredPt / (s * PT_PER_CENTI_INCH);
}

// B2671417 (2026-12-17): the factor a DASH PATTERN is scaled by on paper, the same for every stroke on the sheet —
// the unclamped object-line ratio. Dashes follow the drawing, not each stroke's clamped print weight, so a line and
// its casing stay in step and two lots' setback rings dash identically whatever their weights.
export function printDashScale(sheetScale) {
  const s = Number(sheetScale);
  if (!(s > 0)) return 1;
  return PRINT_WEIGHTS.objectPt / (PRINT_WEIGHTS.refSw * s * PT_PER_CENTI_INCH);
}

/* 2026-12-22 (owner: "the striping on streets gets too thin, or like too finely spaced") — a ROAD's painted lines on the sheet.
 * The retarget in exportSheet multiplies every dash by `printDashScale` and every width by `printStrokeWidth`, i.e. one AUTHORED unit prints
 * `objectPt / refSw` points long whatever the zoom or paper. The road's lines were authored in label px × the label frame's `k`, which is itself
 * (live zoom ÷ sheet scale), so they were scaled for paper TWICE and shrank further the more the plan was zoomed out: dots, not dashes.
 * These author them so they print at a physical size: `sheetPt(pt)` is the number to author for `pt` points on paper. */
export const sheetPt = (pt) => (pt * PRINT_WEIGHTS.refSw) / PRINT_WEIGHTS.objectPt;
export const LANE_LINE_PRINT = { widthPt: 0.6, dashPt: 6, gapPt: 4.5, minDashFt: 10 };
/** A lane line's authored { width, dash } on the sheet. The dash is the screen's own (8 px on, 6 px off at 96 px/in = 6 and 4.5 pt), and on a close-in
 *  sheet it grows with the drawing so it is never shorter than a real 10 ft lane stripe. `ppf` = the sheet's px per foot (label frame). Given the line's
 *  length `runFt`, the gap gives or takes a little so the line STARTS AND ENDS on a whole dash, never on a leftover dot at the mouth of a junction. */
export function lanePrintStyle(ppf, runFt = 0) {
  const { widthPt, dashPt, gapPt, minDashFt } = LANE_LINE_PRINT;
  const on = Math.max(dashPt, Number(ppf) > 0 ? minDashFt * Number(ppf) * 0.75 : 0);
  let gap = on * (gapPt / dashPt);
  const runPt = runFt > 0 && Number(ppf) > 0 ? runFt * Number(ppf) * 0.75 : 0;
  if (runPt > 0) {
    const fit = (n) => (n > 0 ? (runPt - on) / n - on : runPt);        // n = gaps in the run; none = one dash
    const n = Math.max(0, Math.round((runPt - on) / (on + gap)));
    gap = fit(n) >= gap / 2 ? fit(n) : fit(n - 1);
  }
  return { width: sheetPt(widthPt), dash: `${sheetPt(on)} ${sheetPt(gap)}` };
}
/** B719 — a curb's line, drawn TO SCALE: its true width (6 in), never thinner than `CURB_LINE_MIN_PX`. On the sheet the floor is a physical size and the authored number is retargeted once
 *  (2026-12-29: it carried the live zoom as well, so the same plan printed its curbs three times heavier exported zoomed in). `lf` = the label frame, `ppf` = canvas px
 *  per foot, `set` = a line weight the person chose. Returns { w: the stroke-width to author, ft: how wide the line really comes out on the ground }. */
export const CURB_LINE_MIN_PX = 0.75;
export function curbLine(curbFt, ppf, lf, set = null) {
  const sheet = lf && lf.sheet && lf.ppf > 0 ? lf.ppf : 0;
  if (!sheet) { const w = set ?? curbStrokePx(curbFt, ppf, CURB_LINE_MIN_PX); return { w, ft: ppf > 0 ? w / ppf : 0 }; }
  const w = set ?? sheetPt(curbStrokePx(curbFt, sheet, CURB_LINE_MIN_PX) * 0.75);
  return { w, ft: printStrokeWidth(w, 1) * PT_PER_CENTI_INCH / (sheet * 0.75) };
}
/** Any other road line authored in screen px (the right-of-way line): the same dash, in points. */
export const sheetDash = (...px) => px.map((v) => sheetPt(v * 0.75)).join(" ");

// The sheet-fit scale (centi-inches per viewBox unit) a clone of viewBox `w×h` gets
// when nested into a plan box of `planW×planH` (centi-inches) with preserveAspectRatio
// "meet". `min` because "meet" fits the limiting dimension. Pure → testable, and the
// single source both export paths use so PNG and PDF thin identically.
export function sheetFitScale(viewW, viewH, planW, planH) {
  const sx = planW / viewW, sy = planH / viewH;
  return Math.min(sx, sy);
}

// GIS OVERLAY line work on the sheet (B2095745). The generic retarget above is tuned for the plan's own
// strokes (object line 0.6 pt) and was ALSO applied to the GIS layers drawn over the aerial, which print
// as thin ~0.6 pt lines at the layer's on-screen alpha (<= 0.55) — invisible over a dark aerial. An overlay
// is reference ink on a PHOTO, so it needs the opposite treatment: a firm weight, a pale casing under it,
// and an opacity floor. All numbers are physical (points on paper), independent of the zoom at print time.
export const OVERLAY_PRINT = { ptPerPx: 0.8, minPt: 1.0, maxPt: 2.4, casingExtraPt: 1.6, casingOpacity: 0.6, minOpacity: 0.85,
  pointPtPerPx: 0.8, pointMinPt: 2.4, pointMaxPt: 4.5, pointKeylinePt: 0.7 };

const unitsPerPt = (sheetScale) => 1 / (sheetScale * PT_PER_CENTI_INCH);

/* B2589346 — a GIS overlay LABEL (zone code, pipe size, county name) prints at a PHYSICAL size, like its lines. The label is authored at 11 clone units, and a clone unit is "one foot × the live
 * zoom", so on paper its size followed the zoom the sheet was framed at: measured live 2026-11-03 on a tight frame, a zone code "C-5" printed ~20% of the sheet's height. 7 pt text with a ~1.8 pt
 * white halo is what the legend-sized labels read as on paper at any frame. */
export const OVERLAY_LABEL_PT = 7, OVERLAY_LABEL_HALO_PT = 1.8;
export const overlayLabelFontSize = (sheetScale) => (Number(sheetScale) > 0 ? OVERLAY_LABEL_PT * unitsPerPt(Number(sheetScale)) : 11);
export const overlayLabelHalo = (sheetScale) => (Number(sheetScale) > 0 ? OVERLAY_LABEL_HALO_PT * unitsPerPt(Number(sheetScale)) : 3);

// Printed line weight (pt) for a GIS overlay stroke authored at `sw` screen px.
export function overlayLinePt(sw) {
  const w = Number(sw);
  const base = w > 0 ? w : 1.5;
  return Math.max(OVERLAY_PRINT.minPt, Math.min(OVERLAY_PRINT.maxPt, base * OVERLAY_PRINT.ptPerPx));
}
// Same, in clone/viewBox units, for a sheet scale. `casing` adds the pale underlay's extra width.
export function overlayStrokeWidth(sw, sheetScale, { casing = false } = {}) {
  const s = Number(sheetScale);
  if (!(s > 0)) return Number(sw);
  const pt = overlayLinePt(sw) + (casing ? OVERLAY_PRINT.casingExtraPt : 0);
  return pt * unitsPerPt(s);
}
// Printed point-marker radius (clone units) for a symbol authored at `r` screen px.
export function overlayPointRadius(r, sheetScale) {
  const s = Number(sheetScale), base = Number(r) > 0 ? Number(r) : 3.5;
  if (!(s > 0)) return base;
  const diaPt = Math.max(OVERLAY_PRINT.pointMinPt, Math.min(OVERLAY_PRINT.pointMaxPt, base * OVERLAY_PRINT.pointPtPerPx));
  return diaPt * unitsPerPt(s);
}
export const overlayKeylineWidth = (sheetScale) => (Number(sheetScale) > 0 ? OVERLAY_PRINT.pointKeylinePt * unitsPerPt(Number(sheetScale)) : 0.5);
export const overlayPrintOpacity = (op) => Math.max(OVERLAY_PRINT.minOpacity, Number.isFinite(Number(op)) ? Number(op) : 1);
