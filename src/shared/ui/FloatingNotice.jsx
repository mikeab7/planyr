/* FloatingNotice — the ONE place that owns position for every floating, app-level notification
 * (NEW-1, B1000400, 2026-09-01, owner report with a screenshot: the "+ Select parcels" guidance
 * box sat oversized at the top-left of the map, covering the aerial and the zoom controls — see
 * docs/DESIGN.md's "Floating notifications" rule this component is the implementation of).
 *
 * Before this, three surfaces each invented their own fixed position for the same job — a top-
 * left stack in MapFinder.jsx, `top:84` pairs in AppHeader.jsx/ProjectBreadcrumb.jsx (at THREE
 * different z-indexes: 5999/6500/9000) — while Toast.jsx already had the right shape (bottom:18,
 * left:50%, translateX(-50%)). This promotes Toast's shape into the shared primitive every
 * floating banner now renders through, so there is exactly one place a future banner can get
 * this wrong.
 *
 * WHAT IT OWNS: position (fixed, bottom-center), stacking (every mounted FloatingNotice is a
 * flex child of ONE shared host, so the browser's own layout — never manual pixel math — keeps
 * simultaneous notices from landing on the same pixels), the max-width clamp, and clearing a
 * mobile bottom sheet (`bottomSheetTracker.js`) rather than sitting under or over it.
 * WHAT IT DOES NOT OWN: visual style. Each caller keeps its own border/background/color/content
 * layout — an amber warning and a blue info notice still read differently; only WHERE they sit
 * is shared.
 *
 * BOUNDARY (docs/DESIGN.md): this is for FLOATING, APP-LEVEL notifications only — something that
 * overlays content to say what happened or how the user can proceed. An inline message that
 * belongs to one panel, row, or form field stays exactly where it is; `role="status"`/`"alert"`
 * is never the test, floating-and-app-level is.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBottomSheetHeight } from "./bottomSheetTracker.js";

// Promoted from Toast.jsx's existing dominant values (docs/DESIGN.md — "promote it, don't invent
// a new one"). NOTICE_Z replaces the 5999/6500/9000 spread with the one z-index every floating
// app-level notice now shares.
// Owner 2026-12-16: a bottom banner sat ON the map's live coordinates/elevation chip (bottom 8, ~22 tall) and hid it.
// 40 = that chip's top edge + a gap, so every floating notice clears it on every surface.
export const NOTICE_BOTTOM = 40;
export const NOTICE_GAP = 8;
export const NOTICE_Z = 6500;
export const NOTICE_MAX_WIDTH = "min(560px, calc(100vw - 16px))";

// Pure: how far off the viewport bottom the shared host sits, given the open bottom sheet's
// current height (0 when none is open). Split out so the arithmetic is unit-testable without a
// DOM — see test/floatingNotice.test.js.
export function noticeBottomOffset(sheetHeight) {
  return NOTICE_BOTTOM + (sheetHeight > 0 ? sheetHeight + NOTICE_GAP : 0);
}

let hostEl = null;
function getHost() {
  if (typeof document === "undefined") return null;
  if (hostEl && document.body.contains(hostEl)) return hostEl;
  hostEl = document.createElement("div");
  hostEl.setAttribute("data-floating-notice-host", "1");
  // Static shape, set once: fixed, bottom-center stack, newest-mounted nearest the bottom edge
  // (flex column + justifyContent:"flex-end" packs items against the container's bottom edge in
  // DOM order). `bottom` itself is dynamic (clears an open mobile bottom sheet) and is kept in
  // sync by every mounted FloatingNotice below — idempotent, so any number of callers writing the
  // same computed value is harmless.
  Object.assign(hostEl.style, {
    position: "fixed", left: "50%", transform: "translateX(-50%)", zIndex: String(NOTICE_Z),
    bottom: `${NOTICE_BOTTOM}px`, display: "flex", flexDirection: "column",
    justifyContent: "flex-end", alignItems: "center", gap: `${NOTICE_GAP}px`,
    pointerEvents: "none", maxWidth: "calc(100vw - 16px)",
  });
  document.body.appendChild(hostEl);
  return hostEl;
}

/* ⛔ CENTRED ON THE MAP, NOT THE WINDOW (owner, 2026-11-30: "align the banner centered on the map").
 * The host used to sit at the window's centre. In the Site Planner the canvas sits BETWEEN the left panel and the
 * tool list, so with a panel open the banner hung off to one side of the drawing and a wide panel made it overlap
 * the panel's edge. A map surface now registers itself (`useNoticeAnchor(ref)`); the host centres on the visible
 * anchor and is never wider than it. With no visible anchor (Schedule, Notes, Library…) it centres on the window,
 * as before. The pure decision is `noticeCenter` (unit-tested). */
const anchors = new Set();
let ro = null;
let raf = 0;
function anchorRects() {
  const out = [];
  for (const el of anchors) {
    if (!el || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    out.push({ left: r.left, width: r.width, height: r.height });
  }
  return out;
}
// Pure: where the host's centre goes and how wide it may be. The LAST registered anchor that is actually on screen
// wins (a hidden, kept-alive workspace measures 0 × 0). `hostWidth` is the host's current width, so the centre is
// clamped to keep the whole banner inside the window.
export function noticeCenter(rects, viewportWidth, hostWidth = 0) {
  let pick = null;
  for (const r of rects || []) if (r && r.width > 0 && r.height > 0) pick = r;
  if (!pick) return { x: viewportWidth / 2, maxWidth: viewportWidth - 16, anchored: false };
  const maxWidth = Math.max(0, Math.min(pick.width, viewportWidth) - 16);
  const half = Math.min(hostWidth, maxWidth) / 2;
  const x = Math.min(Math.max(pick.left + pick.width / 2, 8 + half), viewportWidth - 8 - half);
  return { x, maxWidth, anchored: true };
}
function placeHost() {
  raf = 0;
  if (!hostEl || typeof window === "undefined") return;
  const c = noticeCenter(anchorRects(), window.innerWidth, hostEl.offsetWidth);
  hostEl.style.left = `${c.x}px`;
  hostEl.style.maxWidth = `${c.maxWidth}px`;
  hostEl.setAttribute("data-notice-anchored", c.anchored ? "map" : "window");
}
function schedulePlace() {
  if (typeof window === "undefined") return;
  if (!raf) raf = window.requestAnimationFrame(placeHost);
}
function addAnchor(el) {
  anchors.add(el);
  if (typeof ResizeObserver !== "undefined") { if (!ro) ro = new ResizeObserver(schedulePlace); ro.observe(el); }
  schedulePlace();
}
function dropAnchor(el) {
  anchors.delete(el);
  if (ro) ro.unobserve(el);
  schedulePlace();
}
/** A map surface calls this with a ref to its element so floating banners centre on it. The element may mount
 *  after the component does (a canvas behind a loading state), so the ref is re-read after every commit —
 *  a reference compare, no layout read. */
export function useNoticeAnchor(ref) {
  const held = useRef(null);
  useEffect(() => {
    const el = (ref && ref.current) || null;
    if (el === held.current) return;
    if (held.current) dropAnchor(held.current);
    held.current = el;
    if (el) addAnchor(el);
  });
  useEffect(() => () => { if (held.current) { dropAnchor(held.current); held.current = null; } }, []);
}
if (typeof window !== "undefined") window.addEventListener("resize", schedulePlace);

/** One floating, app-level notice. Renders `children` bottom-centered and stacked with any other
 *  mounted FloatingNotice. `testId` becomes the wrapper's `data-testid` (existing testids on the
 *  content itself keep working unchanged — this only wraps them). `pointerEvents` defaults to
 *  `"auto"` (the ordinary case: one filled banner box that should be clickable/dismissible) —
 *  pass `"none"` when the content manages its own per-child pointer-events instead (Toast's own
 *  multi-item stack, where empty space around a narrower item must stay click-through to the map
 *  beneath it). */
export default function FloatingNotice({ children, maxWidth = NOTICE_MAX_WIDTH, testId, pointerEvents = "auto" }) {
  const [host, setHost] = useState(null);
  const sheetHeight = useBottomSheetHeight();
  useLayoutEffect(() => { setHost(getHost()); }, []);
  // Centre when a notice mounts (a panel may have moved the map since the last banner showed); the host's own
  // size changes (a wider banner feeds the edge clamp) arrive through the same ResizeObserver as the anchors'.
  useLayoutEffect(() => {
    if (!host) return;
    if (typeof ResizeObserver !== "undefined") { if (!ro) ro = new ResizeObserver(schedulePlace); ro.observe(host); }
    placeHost();
  }, [host]);
  useLayoutEffect(() => {
    if (!host) return;
    host.style.bottom = `${noticeBottomOffset(sheetHeight)}px`;
  }, [host, sheetHeight]);
  if (!host) return null;
  return createPortal(
    <div data-testid={testId} data-floating-notice="1" style={{ maxWidth, pointerEvents }}>
      {children}
    </div>,
    host,
  );
}
