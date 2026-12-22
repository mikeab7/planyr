/* SheetPreview — the print screen's sheet, zoomed and panned like Bluebeam (owner 2026-12-21: "I should be able to zoom in and out a bit …
 * like I can in Bluebeam … you're already zoomed out of the page, so it kind of makes it hard to tell what they're gonna see").
 *
 *   wheel / trackpad pinch ....... zoom toward the cursor          left or middle drag ... pan
 *   middle double-click .......... whole page                      two fingers / one finger ... pinch / pan
 *   + and − ...................... zoom                            Ctrl+9 / Ctrl+0 / Ctrl+8 ... Fit page / Fit width / Actual size (Bluebeam's keys)
 *
 * WHAT IS SHOWN is still the one `buildComposedSheet` SVG the PDF is made from (PDF-PARITY); this file only moves it. It never reads or
 * writes the print box or the print scale.
 *
 * SHARP AT ANY ZOOM, SMOOTH WHILE MOVING: mid-gesture the already-painted sheet is moved by a compositor transform (no repaint of the
 * drawing, NO-PER-MOVE-WORK); once the gesture settles the sheet is laid out at the new size, which redraws its vectors crisply. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import PriorityToolbar from "../../../shared/ui/PriorityToolbar.jsx";
import { Button, IconButton } from "../../../shared/ui/controls.jsx";
import { FONT_SIZE, SPACE } from "../../../shared/ui/designTokens.js";
import { distance, midpoint, panBy, pinchZoom } from "../../../shared/viewport/viewportTransform.js";
import { ZOOM_SETTLE_MS } from "../../../shared/viewport/viewAnchor.js";
import { BUTTON_STEP, pagePx, presetView, resizeView, settleView, sheetLimits, sheetWheelFactor, zoomSheet } from "../lib/sheetView.js";

const DOUBLE_PRESS_MS = 400;
const ARROW_PAN = 80;
const typingIn = (t) => !!(t && t.closest && t.closest('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]'));

const icon = (children) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const MinusIcon = icon(<path d="M3 8h10" />);
const PlusIcon = icon(<path d="M3 8h10M8 3v10" />);
const PRESETS = [
  { id: "page", label: "Fit page", keys: "Ctrl+9", icon: icon(<><rect x="4" y="2" width="8" height="12" rx="1" /><path d="M8 4.5v7M6.6 6 8 4.5 9.4 6M6.6 10 8 11.5 9.4 10" /></>) },
  { id: "width", label: "Fit width", keys: "Ctrl+0", icon: icon(<><path d="M2 3v10M14 3v10M4.5 8h7M6 6.5 4.5 8 6 9.5M10 6.5 11.5 8 10 9.5" /></>) },
  { id: "actual", label: "Actual size", keys: "Ctrl+8", icon: icon(<><path d="M3.5 4.5 5 3.5v9M11 4.5l1.5-1v9M8 6.5v.1M8 10v.1" /></>) },
];

export default function SheetPreview({ title, subtitle, warning, src, loading, pageWIn, pageHIn }) {
  const boxRef = useRef(null);
  const [box, setBox] = useState(null);       // the preview pane, px
  const [mode, setMode] = useState("page");   // "page" | "width" | "actual" | "free"
  const [view, setView] = useState(null);     // { scale, tx, ty }
  const [laidOut, setLaidOut] = useState(1);  // the scale the sheet is painted at; view.scale / laidOut is the live transform
  const [panning, setPanning] = useState(false);
  const page = pagePx(pageWIn, pageHIn);
  const live = useRef({});
  Object.assign(live.current, { page, box }); // one object for the component's life, so gesture code never holds a stale copy
  const settleTimer = useRef(0);
  const frame = useRef(0);

  // every gesture goes through here: at most one React commit per frame, then one crisp repaint when it settles
  const apply = useCallback((next, nextMode = "free") => {
    const s = live.current;
    s.view = next; s.nextMode = nextMode;
    if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; setView(s.view); setMode(s.nextMode); });
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => setLaidOut(s.view.scale), ZOOM_SETTLE_MS);
  }, []);
  const change = useCallback((fn, nextMode) => {
    const s = live.current;
    if (s.box && s.view) apply(fn(s.view, s.page, s.box), nextMode);
  }, [apply]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); clearTimeout(settleTimer.current); }, []);

  /* ---- the pane's own size, and the page's ---- */
  useLayoutEffect(() => {
    const el = boxRef.current;
    const read = () => setBox((b) => (b && b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const placed = useRef(null);
  useLayoutEffect(() => {
    if (!box || !box.w || !box.h) return;
    const was = placed.current, s = live.current;
    placed.current = { box, w: page.w, h: page.h };
    const samePage = was && was.w === page.w && was.h === page.h;
    const zoomed = samePage && s.view && (s.nextMode === "free" || s.nextMode === "actual");
    const next = zoomed ? resizeView(s.view, page, was.box, box) : presetView(samePage && s.nextMode === "width" ? "width" : "page", page, box);
    if (!zoomed && !(samePage && s.nextMode === "width")) s.nextMode = "page"; // another paper size or orientation starts from the whole page
    s.view = next;
    setView(next); setMode(s.nextMode); setLaidOut(next.scale);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `page` is rebuilt each render; its two numbers are the dependency
  }, [box, page.w, page.h]);

  const preset = useCallback((m) => change((_, p, b) => presetView(m, p, b), m), [change]);
  const zoomBy = useCallback((f) => change((v, p, b) => zoomSheet(v, f, b.w / 2, b.h / 2, p, b)), [change]);

  /* ---- wheel + touch: native listeners. Wheel must be non-passive (else the browser zooms the whole page on a pinch), and touches must
     not reach the planner canvas this screen sits inside, whose own pinch would zoom the hidden drawing. ---- */
  useEffect(() => {
    const el = boxRef.current;
    const at = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const onWheel = (e) => {
      e.preventDefault();
      const f = sheetWheelFactor(e), p = at(e);
      if (f !== 1) change((v, pg, b) => zoomSheet(v, f, p.x, p.y, pg, b));
    };
    let base = null; // { mid, dist } — dist 0 for one finger
    const fingers = (e) => {
      const t = [...e.touches].slice(0, 2).map(at);
      return t.length === 0 ? null : t.length === 1 ? { mid: t[0], dist: 0 } : { mid: midpoint(t[0], t[1]), dist: Math.max(1, distance(t[0], t[1])) };
    };
    const onTouchEdge = (e) => { e.stopPropagation(); base = fingers(e); }; // a finger landing or lifting re-anchors, never jumps
    const onTouchMove = (e) => {
      e.stopPropagation(); e.preventDefault();
      const now = fingers(e), was = base;
      base = now;
      if (!now || !was) return;
      change((v, pg, b) => {
        const { min, max } = sheetLimits(pg, b);
        return settleView(now.dist && was.dist ? pinchZoom(v, was.mid, now.mid, now.dist / was.dist, min, max) : panBy(v, now.mid.x - was.mid.x, now.mid.y - was.mid.y), pg, b);
      });
    };
    const opts = { passive: false };
    const on = [["wheel", onWheel], ["touchstart", onTouchEdge], ["touchmove", onTouchMove], ["touchend", onTouchEdge], ["touchcancel", onTouchEdge]];
    on.forEach(([n, h]) => el.addEventListener(n, h, opts));
    return () => on.forEach(([n, h]) => el.removeEventListener(n, h, opts));
  }, [change]);

  /* ---- mouse / pen drag ---- */
  const drag = useRef(null);
  const lastMiddle = useRef(0);
  const onPointerDown = (e) => {
    if (e.pointerType === "touch" || (e.button !== 0 && e.button !== 1)) return;
    if (e.button === 1) {
      const again = e.timeStamp - lastMiddle.current < DOUBLE_PRESS_MS;
      lastMiddle.current = again ? 0 : e.timeStamp;
      if (again) { preset("page"); return; }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
    setPanning(true);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || (e.clientX === d.x && e.clientY === d.y)) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    drag.current = { x: e.clientX, y: e.clientY };
    change((v, p, b) => settleView(panBy(v, dx, dy), p, b), live.current.nextMode === "page" ? "page" : "free");
  };
  const endDrag = () => { drag.current = null; setPanning(false); };

  /* ---- keys ---- */
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey) return;
      let act = null;
      if (e.ctrlKey || e.metaKey) act = { 9: () => preset("page"), 0: () => preset("width"), 8: () => preset("actual") }[e.key];
      else if (!typingIn(e.target)) act = { "+": () => zoomBy(BUTTON_STEP), "=": () => zoomBy(BUTTON_STEP), "-": () => zoomBy(1 / BUTTON_STEP) }[e.key];
      if (!act) return;
      e.preventDefault(); e.stopPropagation();
      act();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [preset, zoomBy]);
  const onArrow = (e) => {
    const d = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    change((v, p, b) => settleView(panBy(v, d[0] * ARROW_PAN, d[1] * ARROW_PAN), p, b));
  };

  const limits = view && box ? sheetLimits(page, box) : null;
  const atMin = !limits || view.scale <= limits.min * 1.001, atMax = !limits || view.scale >= limits.max * 0.999;
  const items = [
    { id: "zoom-out", label: "Zoom out", priority: 90, collapsible: false,
      render: () => <IconButton size={26} disabled={atMin} style={atMin ? { opacity: 0.5 } : undefined} onClick={() => zoomBy(1 / BUTTON_STEP)} title="Zoom out (−)" aria-label="Zoom out">{MinusIcon}</IconButton> },
    { id: "zoom-level", label: "Zoom level", priority: 80, collapsible: false,
      render: () => <span data-testid="sheet-zoom-level" title="How big the page is on your screen. This never changes the PDF." style={{ width: 44, textAlign: "center", fontSize: FONT_SIZE.control, fontVariantNumeric: "tabular-nums", color: "var(--text-primary)" }}>{view ? `${Math.round(view.scale * 100)}%` : ""}</span> },
    { id: "zoom-in", label: "Zoom in", priority: 90, collapsible: false,
      render: () => <IconButton size={26} disabled={atMax} style={atMax ? { opacity: 0.5 } : undefined} onClick={() => zoomBy(BUTTON_STEP)} title="Zoom in (+)" aria-label="Zoom in">{PlusIcon}</IconButton> },
    ...PRESETS.map((p, i) => ({
      id: p.id, label: p.label, priority: 70 - i * 10, active: mode === p.id, onSelect: () => preset(p.id),
      render: ({ iconOnly }) => (
        <Button variant="ghost" size="sm" active={mode === p.id} aria-pressed={mode === p.id} aria-label={p.label} title={`${p.label} (${p.keys})`} onClick={() => preset(p.id)}
          style={{ height: 26, display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }}>{iconOnly ? p.icon : p.label}</Button>
      ),
    })),
  ];

  return (
    <>
      <div style={{ flex: "none", display: "flex", alignItems: "center", boxSizing: "border-box", minHeight: 50, gap: SPACE.xl, padding: `${SPACE.md}px ${SPACE.xxl}px`, borderBottom: "1px solid var(--border-default)", background: "var(--surface-raised)" }}>
        <div style={{ flex: "0 1 auto", maxWidth: "45%", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={subtitle}>
          <span style={{ fontSize: FONT_SIZE.emphasis, fontWeight: 700, color: "var(--text-primary)" }}>{title}</span>
          <span style={{ marginLeft: SPACE.lg, fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>{subtitle}</span>
        </div>
        <div style={{ flex: "1 1 0", minWidth: 0, display: "flex", justifyContent: "flex-end" }}>
          <PriorityToolbar name="sheet-zoom" items={items} moreLabel="More zoom choices" />
        </div>
      </div>
      {warning && (
        <div role="alert" style={{ flex: "none", background: "var(--warn-text)", color: "var(--surface-raised)", padding: `${SPACE.md}px ${SPACE.xxl}px`, fontSize: FONT_SIZE.control, fontWeight: 600, textAlign: "center" }}>{warning}</div>
      )}
      <div ref={boxRef} data-testid="sheet-viewport" tabIndex={0} role="group" aria-label="Sheet preview. Scroll to zoom, drag to move."
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); /* no browser autoscroll puck */ }} onKeyDown={onArrow}
        style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden", touchAction: "none", userSelect: "none", cursor: panning ? "grabbing" : "grab" }}>
        {view && (
          <div data-testid="sheet-page" style={{
            position: "absolute", left: 0, top: 0, width: page.w * laidOut, height: page.h * laidOut, background: "#fff" /* design-exempt: the printed paper itself, white in both themes */,
            boxShadow: "0 6px 24px rgba(0,0,0,0.28)", transformOrigin: "0 0", willChange: "transform", pointerEvents: "none",
            transform: view.scale === laidOut ? `translate(${Math.round(view.tx)}px, ${Math.round(view.ty)}px)` : `translate(${view.tx}px, ${view.ty}px) scale(${view.scale / laidOut})`,
          }}>
            {src && <img src={src} alt="Sheet preview" draggable={false} style={{ width: "100%", height: "100%", display: "block", objectFit: "contain", opacity: loading ? 0.4 : 1 }} />}
          </div>
        )}
        {(loading || !src) && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
            <span style={{ width: 22, height: 22, border: "3px solid rgba(0,0,0,0.12)", borderTopColor: "var(--accent)", borderRadius: "50%", display: "inline-block", animation: "spin 0.7s linear infinite" }} />
          </div>
        )}
      </div>
    </>
  );
}
