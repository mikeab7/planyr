/* sheetView — pure view math for the print screen's sheet preview (Bluebeam-style zoom / pan, owner request 2026-12-21).
 *
 * This is a VIEW of the finished sheet only. Nothing here knows about the print box (`printFrame`) or the print scale, so zooming the
 * preview can never change what prints. The zoom/pan arithmetic is the shared viewport engine's (`zoomAround`, `panBy`, `pinchZoom`).
 *
 * A view is { scale, tx, ty } over the page measured in CSS px at its actual size (96 per inch), so scale 1 = Actual size.
 *
 * `settleView` keeps the sheet findable: at Fit page (or smaller) it sits centred; as the zoom grows its centre may wander by exactly the
 * amount a cursor-anchored zoom from Fit can ask for, (size − fitted size) / 2. So the point under the cursor always stays put on the way
 * in, every edge of the sheet can always be reached, and zooming back out glides to centred with no snap at the end. */
import { clampNum, fitView, zoomAround } from "../../../shared/viewport/viewportTransform.js";
import { wheelZoomFactor } from "../../../shared/viewport/viewAnchor.js";

export const CSS_PX_PER_IN = 96;
export const SHEET_MAX_SCALE = 8;
export const BUTTON_STEP = 1.25;

export const pagePx = (wIn, hIn) => ({ w: wIn * CSS_PX_PER_IN, h: hIn * CSS_PX_PER_IN });

/* breathing room around a fitted sheet; tight on a short window so the sheet keeps the space */
export const sheetPad = (box) => Math.max(8, Math.min(28, Math.min(box.w, box.h) * 0.04));

const fitScale = (page, box, mode) => fitView(page.w, page.h, box.w, box.h, { pad: sheetPad(box), min: 0.01, max: SHEET_MAX_SCALE, mode }).scale;

export function sheetLimits(page, box) {
  const fit = fitScale(page, box, "page");
  return { fit, min: Math.min(fit, 1) / 2, max: SHEET_MAX_SCALE };
}

export function settleView(v, page, box) {
  const { fit, min, max } = sheetLimits(page, box);
  const scale = clampNum(v.scale, min, max);
  const axis = (t, size, room) => {
    const mid = (room - size * scale) / 2, slack = Math.max(0, (size * (scale - fit)) / 2);
    return clampNum(t, mid - slack, mid + slack);
  };
  return { scale, tx: axis(v.tx, page.w, box.w), ty: axis(v.ty, page.h, box.h) };
}

/* mode: "page" (whole sheet) | "width" (sheet fills the width, top edge showing) | "actual" (true paper size) */
export function presetView(mode, page, box) {
  const scale = mode === "actual" ? 1 : fitScale(page, box, mode);
  const tx = (box.w - page.w * scale) / 2;
  const over = page.h * scale > box.h;
  return settleView({ scale, tx, ty: mode === "width" && over ? sheetPad(box) : (box.h - page.h * scale) / 2 }, page, box);
}

export function zoomSheet(v, factor, x, y, page, box) {
  const { min, max } = sheetLimits(page, box);
  return settleView(zoomAround(v, factor, x, y, min, max), page, box);
}

/* The window (or the settings column) changed size while zoomed in: keep the same spot of the sheet in the middle. */
export function resizeView(v, page, from, to) {
  return settleView({ scale: v.scale, tx: v.tx + (to.w - from.w) / 2, ty: v.ty + (to.h - from.h) / 2 }, page, to);
}

/* One wheel event → zoom factor. A mouse detent is the planner canvas's own step. A trackpad PINCH arrives as Ctrl + a stream of tiny
 * deltas, which that step would turn into almost no zoom, so it gets the usual pinch response instead. */
export function sheetWheelFactor(e) {
  if (e.ctrlKey && !e.deltaMode && Math.abs(e.deltaY) < 50) return Math.exp(-e.deltaY / 100);
  return wheelZoomFactor(e);
}
