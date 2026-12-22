/* toolRailModel.js — NEW-1 (right tool rail): the pure half of "show each tool's current size in the
 * rail without opening its menu". No React, no DOM — Node-testable.
 *
 * What lives here, and why it is not in the component:
 *   · the VALUE each ▾ pill shows (road width / parking stall) and the words around it — the hover
 *     tooltip and the screen-reader label say the same fact the pill shows, from one function, so the
 *     three can never disagree;
 *   · the dock-layout KIND the Building icon draws;
 *   · the HEADING spacing system. The owner's main complaint was that a heading floated midway between
 *     two groups. The rule is stated once, as numbers, and the browser harness measures the real DOM
 *     against them (ui-audit/verify-rail-values.mjs) — never the other way round.
 *
 * Values are read from the SAME fields the Standards panel edits (`settings.stallW/stallDepth`,
 * `settings.trailerW/trailerL`) and the same road state the Road menu writes (`roadWidth`,
 * `roadXSection`) — a second copy of any of them is the stale-copy defect the repo's
 * single-source-of-truth rule exists to prevent. Nothing here stores anything.
 */

const FT = "′"; // ′  the foot mark the rail already uses everywhere

/** 36 → "36′", 28.5 → "28.5′", 28.50 → "28.5′". Non-finite / non-positive → null (never "0′"). */
export function fmtFeet(n) {
  const v = +n;
  if (!Number.isFinite(v) || v <= 0) return null;
  const r = Math.round(v * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)}${FT}`;
}

const bare = (s) => s.slice(0, -1); // "36′" → "36"

/** "9′×18′" — a stall's width × depth, or null if either is missing (the pill then shows plain ▾). */
export function fmtStall(w, d) {
  const a = fmtFeet(w), b = fmtFeet(d);
  return a && b ? `${a}×${b}` : null;
}

/**
 * The Road row's pill. A typed cross-section wins over the plain width (that is what the tool will
 * actually draw), so its curb-to-curb number is what shows.
 *   → { text, title, aria } | null
 */
export function roadPill({ roadWidth, xsectionWidth } = {}) {
  const xs = fmtFeet(xsectionWidth);
  if (xs) return { text: xs, title: `Road width: ${xs} (cross-section) · ▾ to change`, aria: `Road presets, current width ${bare(xs)} feet, cross-section` };
  const w = fmtFeet(roadWidth);
  if (!w) return null;
  return { text: w, title: `Road width: ${w} · ▾ to change`, aria: `Road presets, current width ${bare(w)} feet` };
}

/**
 * What the Road tool will draw, from the tool's own settings: ONE answer shared by the live preview and
 * finishRoad, so the "N′ wide" text can never disagree with the road that gets placed. A designed
 * cross-section wins over the plain width (its curb-to-curb pavement), exactly as roadPill does.
 *   → { travelW, rowFt|null, fromSection } — `rowFt` is the DESIGNATED right-of-way only (never a guess).
 */
export function roadDrawSpec({ roadWidth, xsection, seed, curbToCurb, designatedRow } = {}) {
  if (seed && seed.xsection) xsection = seed.xsection;
  if (xsection) {
    const w = Math.max(1, +curbToCurb(xsection) || 0);
    const row = designatedRow ? designatedRow(xsection) : null;
    return { travelW: w, rowFt: row, fromSection: true };
  }
  const w = seed && +seed.travelW > 0 ? +seed.travelW : (roadWidth !== "free" && +roadWidth > 0 ? +roadWidth : 24);
  return { travelW: w, rowFt: null, fromSection: false };
}

/** "60′ wide · 100′ ROW · 125′ long" — says which width it means (pavement) and shows the ROW when designated. */
export function roadDrawLabel({ travelW, rowFt, lengthFt }) {
  const f = (n) => `${Math.round(n)}′`;
  return `${f(travelW)} wide${rowFt ? ` · ${f(rowFt)} ROW` : ""} · ${f(lengthFt)} long`;
}

/**
 * The Parking row's pill. Car parking shows the stall (W×D); with trailer parking remembered as the
 * row's kind it shows the trailer stall instead, because that is what a press of the row arms.
 */
export function parkingPill({ kind, stallW, stallDepth, trailerW, trailerL } = {}) {
  if (kind === "trailer") {
    const t = fmtStall(trailerW, trailerL);
    if (!t) return null;
    const [a, b] = [fmtFeet(trailerW), fmtFeet(trailerL)];
    return { text: t, title: `Trailer stall: ${a} × ${b} · ▾ to change`, aria: `Parking type, trailer stall ${bare(a)} by ${bare(b)} feet` };
  }
  const s = fmtStall(stallW, stallDepth);
  if (!s) return null;
  const [a, b] = [fmtFeet(stallW), fmtFeet(stallDepth)];
  return { text: s, title: `Parking stall: ${a} × ${b} · ▾ to change`, aria: `Parking type, stall ${bare(a)} by ${bare(b)} feet` };
}

/** Dock layout → the glyph the Building icon draws. Anything unknown draws the plain rectangle. */
export function dockGlyphKind(dock) {
  return dock === "cross" ? "cross" : dock === "single" ? "single" : "none";
}
export const DOCK_WORDS = { cross: "cross-dock, two sides", single: "single-load, one side", none: "no docks" };
/** The words after "Building": SL (single-load) / CD (cross-dock); no docks shows nothing (owner, 2026-11-30).
 *  The Dock layout menu rows carry the SAME token at their right end, so the rail's "Building SL"
 *  visibly comes from the "Single-load … SL" row (look I, 2026-12-18). */
export const DOCK_ABBR = { cross: "CD", single: "SL", none: null };
export function buildingPill(dock) {
  const k = dockGlyphKind(dock);
  return { kind: k, text: DOCK_ABBR[k], title: `Dock layout: ${DOCK_WORDS[k]} · ▾ to change`, aria: `Dock layout, current ${DOCK_WORDS[k]}` };
}

/* ── Heading spacing ───────────────────────────────────────────────────────────────────────────────
 * Everything is in CSS px and describes the DEFAULT 12px row. `ink` gaps are the visible white space
 * between the letters of two adjacent items, which is what the eye compares; box gaps are what CSS
 * sets. A text line's ink is shorter than its box, so both are modelled, and the browser harness
 * asserts the real boxes equal these (so the model cannot drift from the page).
 */
export const RAIL = Object.freeze({
  rowH: 27,          // a tool row's height — unchanged from before this item
  // Look I (owner, 2026-12-18, "ship I"): every tool is its own filled button, so the buttons need a
  // visible gap between them. The rail's column gap grew 3 → 9 and the heading margins shrank by the
  // same 6 (22 → 19 above minus the gap growth, 4 → 1 below) so a heading still sits where it did
  // relative to the tools around it.
  flexGap: 9,        // the rail's column gap between any two siblings
  rowCapH: 8.7,      // Inter 12px cap-height, rounded; the ink inside a row
  hdrH: 12,          // heading line box
  hdrCapH: 7.6,      // Inter 10.5px cap-height
  // Trimmed 19 → 10 (owner, 2026-12-22: "too much space below measure and markup"): once every tool became
  // a filled button, the empty strip above a heading read as wasted. Still clearly wider than flexGap.
  hdrMarginTop: 10,  // visible white space ABOVE a heading is this + flexGap (+ ink insets)
  hdrMarginBottom: 1,
  hdrFirstMarginTop: 4,
  padL: 5,           // rail padding, left of every row (pill edge sits padL + 1px border from the rail's outer edge)
  padR: 6,           // rail padding, right of every row (before the scrollbar strip)
  rowPadL: 6,        // a row's own left padding (icon sits padL + 1 + rowPadL from the border)
});

/** Ink-to-ink white space (px) around a heading, plus the tool-to-tool reference. */
export function headingInkGaps(r = RAIL) {
  const rowInset = (r.rowH - r.rowCapH) / 2;
  const hdrInset = (r.hdrH - r.hdrCapH) / 2;
  return {
    toolToTool: rowInset + r.flexGap + rowInset,
    above: rowInset + r.flexGap + r.hdrMarginTop + hdrInset,
    below: hdrInset + r.hdrMarginBottom + r.flexGap + rowInset,
  };
}
