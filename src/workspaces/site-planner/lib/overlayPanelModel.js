/* Pure rules behind the Overlays panel (NEW-1 redesign). Browser-free so the "what does this
 * overlay show" decisions are unit-tested rather than living in JSX.
 *
 * KINDS. The scale ratio (1" = N ft) only means something for a PDF: its imgW/imgH are PDF
 * points, so ftPerPx = S/72 (overlayScale.js). A raster image has no paper inch, a DXF has
 * drawing units, a map capture is already true to the map. Never fake a ratio for the others.
 *
 * "NOT SCALED". Additive field `unscaled: true`, written only when an overlay is born from the
 * size-to-fit fallback (or after "Size to view"); every trace / match / typed scale writes
 * `unscaled: false`. An overlay with NO such field — every overlay that exists today — reads as
 * scaled. Nothing is migrated or rewritten. (A DXF is the one kind with its own pre-existing
 * "I guessed" flag, `unitsAssumed`, which reads as not-scaled too.) */
import { scaleForFtPerPoint, matchScalePreset } from "../../../shared/overlay/overlayScale.js";

export const OV_KIND = { PDF: "pdf", IMAGE: "image", DXF: "dxf", MAP: "map" };

export function overlayKind(o) {
  if (!o) return OV_KIND.IMAGE;
  if (o.fromMap) return OV_KIND.MAP;
  if (o.kind === "dxf") return OV_KIND.DXF;
  if (o.sheet || (o.pageCount || 1) > 1 || /\.pdf$/i.test(o.storageKey || "")) return OV_KIND.PDF;
  return OV_KIND.IMAGE;
}

export function isOverlayScaled(o) {
  const k = overlayKind(o);
  if (k === OV_KIND.MAP) return true;
  if (k === OV_KIND.DXF && o.unitsAssumed) return false;
  return o.unscaled !== true;
}

const trim = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");

/** `1" = 200'` for feet-per-inch 200 (an architectural scale shows its own label). */
export function formatScaleRatio(feetPerInch) {
  if (!(feetPerInch > 0)) return "";
  const p = matchScalePreset(feetPerInch);
  if (p) return p.label;
  return `1" = ${trim(feetPerInch)}'`;
}

/** The row's second line: { text, warn }; `text` is "" when there is nothing to say (a single-page PDF). `warn` is always
 *  false now: 2026-12-21 (owner, constraint #78) "just get rid of any notes on whether it's scaled or not … Nothing."
 *  An unscaled overlay says NOTHING about its scale; it only drops the facts a guess would make up (a DXF's assumed units). */
export function overlaySubline(o) {
  const k = overlayKind(o);
  const page = (o.pageCount || 1) > 1 ? ` · p. ${o.page || 1}` : "";
  if (k === OV_KIND.MAP) return { text: "Aerial from the map", warn: false };
  // 2026-12-16 (owner): the scale is NOT repeated on the row; it shows in Placement once the overlay is open.
  // ⛔ 2026-12-21 (constraint #78): no "not scaled" line, no amber, in any state.
  if (k === OV_KIND.PDF) return { text: page ? `p. ${o.page || 1}` : "", warn: false };
  if (k === OV_KIND.DXF) return { text: isOverlayScaled(o) ? "Drawing units" + (o.unitsLabel ? ` · ${o.unitsLabel}` : "") : page.replace(/^ · /, ""), warn: false };
  return { text: "Image" + page, warn: false };
}

/** Which Placement controls an overlay gets. */
export function placementPlan(o) {
  const k = overlayKind(o);
  const scaled = isOverlayScaled(o);
  return {
    kind: k,
    // ⛔ constraint #78 (2026-12-21): there is NO "not scaled" box any more. An unscaled sheet simply shows no ratio
    // (its ftPerPx is a guess, never shown as a fact) and the same scale buttons as a scaled one.
    showRatio: k === OV_KIND.PDF && scaled,           // the "Scale 1" = 200'" line
    showUnits: k === OV_KIND.DXF && scaled,           // "Drawing units" instead of a ratio
    scaleButtons: k === OV_KIND.MAP ? [] : k === OV_KIND.PDF ? ["set", "trace", "match"] : ["trace", "match"],
    rotate: k !== OV_KIND.MAP,
    crop: k !== OV_KIND.MAP,
    knockout: k === OV_KIND.PDF,
    pageChange: k === OV_KIND.PDF && (o.pageCount || 1) > 1,
  };
}

/** The patch a calibration writes: marks the overlay scaled (and a DXF's guess confirmed). */
export function scaledPatch(o) {
  return overlayKind(o) === OV_KIND.DXF ? { unscaled: false, unitsAssumed: false } : { unscaled: false };
}

/* Set scale: which segment (Preset | Custom) opens first, and what the Preset dropdown shows. Preset when the current scale
 * matches a preset (or is the sheet's own suggested read) or there is no scale yet; Custom when the scale came from Trace /
 * Match / typing and matches no preset. `selected` is a SCALE_PRESETS id, "sheet", or "" (the "Choose a scale" placeholder —
 * the dropdown never flips to Custom by itself). */
export function scaleEntryPlan(o) {
  const cur = scaleForFtPerPoint(o.ftPerPx);
  const matched = matchScalePreset(cur);
  const detected = o.detectedScale > 0 ? o.detectedScale : null;
  const isSheet = !!detected && Math.abs(detected - cur) < 1e-6;
  const hasScale = o.unscaled !== true && cur > 0;
  const selected = matched ? matched.id : (isSheet ? "sheet" : "");
  const mode = !hasScale || selected ? "preset" : "custom";
  return { mode, selected, curFpi: cur, detected };
}
