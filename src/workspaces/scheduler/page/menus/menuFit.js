/* menuFit.js — where a Schedule popup goes so that ALL of it is on screen. Pure (no DOM), unit-tested in
 * test/scheduleMenuFit.test.js.
 *
 * THE DEFECT (owner report, 2026-12-22): right-click a cell low in the grid and the row menu left its format bar on the
 * window's bottom edge, with the text-color and highlight palettes opening below the screen. Every Schedule popup was
 * placed from a GUESSED size (menu "460 tall", header menu "210") or from no size at all. Here every size is MEASURED.
 *
 * Two shapes: `fitPopup` hangs a popup off an anchor's rect; `placeMenuWithBar` opens the row menu and its format bar at
 * the pointer as one unit. Both return a `maxHeight` ONLY when the popup has to scroll to fit. */
import { placeContextMenu } from "../../../../shared/ui/contextMenuPlacement.js";

export const EDGE = 8;                       // min gap kept from every window edge
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

/** Below / above an anchor, whichever side has room; the taller side (scrolling) when neither does. */
function stackOn(r, h, vh, gap, belowTop = r.bottom + gap) {
  const below = vh - EDGE - belowTop, above = r.top - gap - EDGE;
  if (h <= below) return { top: belowTop, above: false };
  if (h <= above) return { top: r.top - gap - h, above: true };
  // Room for it in the window but on neither side of the anchor: lie over the anchor rather than scroll.
  if (h <= vh - 2 * EDGE) return { top: clamp(belowTop, EDGE, vh - EDGE - h), above: false };
  return { top: EDGE, above: false, maxHeight: Math.max(0, vh - 2 * EDGE) };
}

/** @param base the caller's own {left, top} (its preferred, below-the-anchor spot; other keys pass through)
 *  @param r    the anchor's rect   @param size measured {w, h}   @param view {w, h} of the window
 *  @param side "below" (a dropdown: flips above) or "beside" (a submenu: right, else left, else a dropdown) */
export function fitPopup({ base = {}, r, size, view, side = "below", gap = 4 }) {
  const maxLeft = view.w - EDGE - size.w;
  if (side === "beside") {
    const right = r.right, left = r.left - size.w;
    if (right <= maxLeft || left >= EDGE) {
      const tall = size.h > view.h - 2 * EDGE;
      return { ...base, left: right <= maxLeft ? right : left, above: false,
        top: tall ? EDGE : clamp(r.top - 4, EDGE, view.h - EDGE - size.h),
        maxHeight: tall ? Math.max(0, view.h - 2 * EDGE) : undefined };
    }
    return { ...base, left: Math.max(EDGE, Math.min(r.left, maxLeft)), maxHeight: undefined, ...stackOn(r, size.h, view.h, 0) };
  }
  return { ...base, left: Math.max(EDGE, Math.min(base.left ?? r.left, maxLeft)), maxHeight: undefined,
    ...stackOn(r, size.h, view.h, gap, base.top ?? r.bottom + gap) };
}

/** The row menu at the pointer with its format bar: bar above the menu, else below it, else the menu moves down to make
 *  room, else (a short window) the bar goes beside the menu, else the menu scrolls under the bar. They never overlap. */
export function placeMenuWithBar({ x, y, menu, bar, view, gap = 6 }) {
  const p = placeContextMenu({ cursorX: x, cursorY: y, menuW: menu.w, menuH: menu.h, viewportW: view.w, viewportH: view.h, margin: EDGE, gap: 0 });
  const full = view.h - 2 * EDGE;
  const barLeft = clamp(p.left, EDGE, Math.max(EDGE, view.w - EDGE - bar.w));
  const out = (menuBox, barBox) => ({ menu: { maxHeight: undefined, ...menuBox }, bar: barBox });
  if (menu.h + gap + bar.h <= full) {
    if (p.top - gap - bar.h >= EDGE) return out({ left: p.left, top: p.top }, { left: barLeft, top: p.top - gap - bar.h });
    if (p.top + menu.h + gap + bar.h <= view.h - EDGE) return out({ left: p.left, top: p.top }, { left: barLeft, top: p.top + menu.h + gap });
    const top = EDGE + bar.h + gap;
    return out({ left: p.left, top }, { left: barLeft, top: EDGE });
  }
  if (menu.w + gap + bar.w <= view.w - 2 * EDGE) {
    const tall = menu.h > full, top = tall ? EDGE : p.top;
    const onRight = p.left + menu.w + gap + bar.w <= view.w - EDGE;
    const left = onRight || p.left - gap - bar.w >= EDGE ? p.left : view.w - EDGE - bar.w - gap - menu.w;
    const barX = onRight || left !== p.left ? left + menu.w + gap : left - gap - bar.w;
    return out({ left, top, ...(tall ? { maxHeight: full } : {}) }, { left: barX, top: Math.min(top, view.h - EDGE - bar.h) });
  }
  const top = EDGE + bar.h + gap;
  return out({ left: p.left, top, maxHeight: Math.max(0, view.h - EDGE - top) }, { left: barLeft, top: EDGE });
}
