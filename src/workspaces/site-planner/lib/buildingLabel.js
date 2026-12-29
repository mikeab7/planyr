/* The building label (owner pick "A · Name leads", 2026-12-22, constraint #85: "building itself should just be capitalized,
 * all caps. And then maybe bigger than the other text beside it … consistent with all buildings on a plan").
 *
 *   BUILDING 1            bold, capitals, the largest line
 *   417,337 SF            the facts: smaller and lighter in WEIGHT, never faded
 *   934′ × 407′           (+ " · 36′ CLEAR" when the plan asks for clear height, off by default)
 *   FFE 790.3             graded plans only (lib/buildingFfeLabel.js), the first line to go
 *
 * The rules this module owns:
 *   - ONE letter size for every building on a plan. The size comes from the zoom (or the sheet) alone, never from the
 *     building, so a small building never gets smaller letters: it drops lines from the bottom, and when even its name does
 *     not fit the whole label moves outside with a short line back.
 *   - The capitals are DRAW-ONLY. The name comes in as the one shared name; nothing here is stored or handed to the
 *     buildings table, the Yield panel or the KMZ.
 *   - A tilted building's label stays level while it fits inside, otherwise it runs along the building, kept upright.
 *   - The letters are edged in the fill the building really paints, so grid and bay lines stop short of them.
 *
 * Pure (no React, no DOM) — test/buildingLabel.test.js. Placement stays with the shared engine (lib/labelLayout.js);
 * components/BuildingLabel.jsx paints the result, on screen and on the PDF/PNG sheet alike. */
import { parseColor } from "./trailerLabelHalo.js";
import { AERIAL_LABEL_FILL, AERIAL_LABEL_HALO, PAPER_LABEL_HALO } from "./labelHalo.js";

const NAME_MIN = 9, NAME_MAX = 19;
/** The smallest a building's name may print: a sheet framed far out keeps its names readable. */
export const SHEET_NAME_MIN = 13.3;
/** Facts are this share of the name's size. */
export const FACT_K = 0.64;
/** Under this name size (zoomed far out) the facts would be too small to read, so only the name shows. */
const FACTS_FROM = 10;
/** Far-out zoom where a name that does not fit its building is left out instead of being pulled outside. */
export const FAR_PPF = 0.1;
export const LINE_GAP = 1.32;
export const NAME_WEIGHT = 700, FACT_WEIGHT = 500, LETTER_SPACING = 0.02;
/** Halo widths as a share of the line's own font size: in the building's fill inside, a thin casing outside. */
export const HALO_INSIDE_K = 0.36, HALO_OUTSIDE_K = 0.2;
/** Share of the building a label may fill. */
const FIT = 0.92;
/** A building tilted less than this keeps a level label. */
const LEVEL_DEG = 8;
/** A fill fainter than this shows what is under it, so the label is inked for the map instead. */
const SOLID_FILL = 0.4;

const DARK_INK = "#1a1a1a", LIGHT_INK = "#ffffff"; // design-exempt: label ink picked against the building's own fill, not themed

/** The plan's one label size, from the zoom (px per foot) or the sheet. Label units; the caller's `k` maps to canvas. */
export function buildingLabelSizes(ppf, sheet) {
  const z = Math.max(NAME_MIN, Math.min(NAME_MAX, 24 * (Number(ppf) || 0) + 8));
  const name = sheet ? Math.max(SHEET_NAME_MIN, z) : z;
  return { name, fact: name * FACT_K, showFacts: !!sheet || name > FACTS_FROM };
}

/** The label's lines, most important first. `size` is "934′ × 407′" (or acres for an irregular building). A clear height
 * rides on the size line; `split` puts it on its own line for a building too narrow for both. */
export function buildingLabelRows({ name, sqft, size, clear, ffe, showFacts = true, split = false }) {
  const rows = [{ t: String(name || "Building").toUpperCase(), kind: "name" }];
  if (!showFacts) return rows;
  if (sqft) rows.push({ t: sqft, kind: "sqft" });
  const clearText = Number.isFinite(clear) && clear > 0 ? `${Math.round(clear * 10) / 10}′ CLEAR` : null;
  if (size && clearText && !split) rows.push({ t: `${size} · ${clearText}`, kind: "size" });
  else {
    if (size) rows.push({ t: size, kind: "size" });
    if (clearText) rows.push({ t: clearText, kind: "clear" });
  }
  if (ffe) rows.push({ t: ffe, kind: "ffe" });
  return rows;
}

export const rowsHeight = (rows) => rows.reduce((h, r) => h + r.fs * LINE_GAP, 0);
const rowsWidth = (rows) => Math.max(...rows.map((r) => r.w));

/** Where the line back to the building meets an outside label: the middle of the side that faces it, clear of the letters. */
export function leaderEnd({ x, y, w, h, leader, gap }) {
  const dx = leader.x - x, dy = leader.y - y;
  return Math.abs(dy) >= h / 2 + gap
    ? { x, y: y + Math.sign(dy) * (h / 2 + gap) }
    : { x: x + Math.sign(dx || 1) * (w / 2 + gap), y };
}

/** The building's long axis as an upright text angle in (-90, 90]. */
export function longAxisDeg(el) {
  let a = (el.rot || 0) + (el.w >= el.h ? 0 : 90);
  a = ((a % 180) + 180) % 180;
  return a > 90 ? a - 180 : a;
}

/** A rotated rectangle's level bounding box, feet. */
export function rotatedExtent(el) {
  const q = ((el.rot || 0) * Math.PI) / 180, c = Math.abs(Math.cos(q)), z = Math.abs(Math.sin(q));
  return { w: el.w * c + el.h * z, h: el.w * z + el.h * c };
}

/**
 * Size and orient one building's label.
 * @param {object} o
 *   el: the building; text: the buildingLabelRows inputs; ppf/sheet: the label frame; k: label units → canvas px;
 *   pxPerFt: canvas px per foot; measure(text, fs, isName): width in canvas px.
 * @returns {{ rows, lines, lineHs, textW, fs, lh, charW, rot, outside, slide, far }} for the shared layout engine. An irregular
 *   building (el.points) is left to the engine, which measures against its real outline.
 */
export function buildingLabelSpec({ el, text, ppf, sheet, k = 1, pxPerFt, measure }) {
  const s = buildingLabelSizes(ppf, sheet);
  const build = (split) => buildingLabelRows({ ...text, showFacts: s.showFacts, split }).map((r) => {
    const fs = (r.kind === "name" ? s.name : s.fact) * k;
    return { ...r, fs, w: measure(r.t, fs, r.kind === "name") };
  });
  const full = build(false);
  let rows = full, rot = 0, outside = false, slide = null;
  if (!el.points) {
    const long = Math.max(el.w, el.h) * pxPerFt, short = Math.min(el.w, el.h) * pxPerFt;
    const a = longAxisDeg(el), q = (a * Math.PI) / 180, c = Math.abs(Math.cos(q)), z = Math.abs(Math.sin(q));
    // the clear height moves to its own line before anything is dropped for width
    const narrow = (rs, w) => (rowsWidth(rs) > w ? build(true) : rs);
    const fitsLevel = (rs) => { const w = rowsWidth(rs), h = rowsHeight(rs); return w * c + h * z <= long * FIT && w * z + h * c <= short * FIT; };
    const level = Math.abs(a) <= LEVEL_DEG ? null : [full, build(true)].find(fitsLevel);
    if (level) rows = level;
    else {
      if (Math.abs(a) > LEVEL_DEG) rot = a;
      rows = narrow(full, long * FIT).filter((r) => r.kind === "name" || r.w <= long * FIT);
      while (rows.length > 1 && rowsHeight(rows) > short * FIT) rows = rows.slice(0, -1);
      if (rows[0].w > long * FIT || rowsHeight(rows) > short) { outside = true; rot = 0; rows = full; }
    }
    slide = { long: long * FIT, short: short * FIT, deg: a };
  }
  const textW = {};
  for (const r of rows) textW[r.t] = el.points ? r.w / FIT : r.w; // the engine fits an irregular outline to the hair: keep the same margin
  return {
    rows, lines: rows.map((r) => r.t), lineHs: rows.map((r) => r.fs * LINE_GAP), textW,
    fs: rows[0].fs, lh: rowsHeight(rows) / rows.length, charW: rows[0].fs * 0.6, rot, outside, slide, far: !sheet && ppf < FAR_PPF,
  };
}

const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Dark or white ink, whichever really reads better on this fill. */
export function bestInk(rgb) {
  return contrast(parseColor(DARK_INK), rgb) >= contrast(parseColor(LIGHT_INK), rgb) ? DARK_INK : LIGHT_INK;
}

/** True when light ink reads better on this canvas colour. */
export const isDarkGround = (hex) => { const rgb = parseColor(hex); return !!rgb && bestInk(rgb) === LIGHT_INK; };

/** Ink and edging for the label: `{ ink, halo, haloOpacity, haloK }`. Inside a solidly filled building the edge is that
 * fill; outside it (or in a building with no fill to speak of) it is the map label's casing. */
export function buildingLabelPaint({ fill, opacity = 1, outside = false, onAerial = false }) {
  const rgb = outside || !(opacity >= SOLID_FILL) ? null : parseColor(fill);
  if (rgb) return { ink: bestInk(rgb), halo: fill, haloOpacity: opacity, haloK: HALO_INSIDE_K };
  return onAerial
    ? { ink: AERIAL_LABEL_FILL, halo: AERIAL_LABEL_HALO, haloOpacity: 1, haloK: HALO_OUTSIDE_K }
    : { ink: DARK_INK, halo: PAPER_LABEL_HALO, haloOpacity: 1, haloK: HALO_OUTSIDE_K };
}
