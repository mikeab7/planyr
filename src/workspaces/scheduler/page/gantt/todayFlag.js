/* todayFlag.js — where the red TODAY tag sits on the Gantt's today line.
 *
 * Owner (2026-12-22): the tag was pinned to the top of the chart, on top of whatever row 1 had there. "it knew to go to
 * a place where it's got some space". The tag now slides along its line to a clear spot in the part of the chart on
 * screen. The choice itself is pure (`chooseTodayFlag`, test/ganttTodayFlag.test.js); `useTodayFlag` feeds it what is
 * really painted (measured boxes, so there is no second copy of the bar/label placement rules) and re-asks only when the
 * chart changes or a scroll has stopped, never per scroll event. */
import { TL_H } from "../layout.js";

const { useState, useRef, useCallback, useEffect, useLayoutEffect } = React;

export const TODAY_LINE_W = 2;
const SETTLE_MS = 120;
const ROOMY = 0, TIGHT = 1, COVERED = 2;

const overlap = (b, x0, y0, x1, y1) =>
  Math.max(0, Math.min(b.x1, x1) - Math.max(b.x0, x0)) * Math.max(0, Math.min(b.y1, y1) - Math.max(b.y0, y0));

/** @param lineX left edge of the line   @param size measured {w, h} of the tag   @param rowH row height
 *  @param view  visible chart area {x0, y0, x1, y1}   @param boxes everything painted, [{x0, y0, x1, y1}]
 *  @param prev  the current spot; kept while it is on screen and as good as the best one, so the tag does not hop about
 *  @returns {top, side, rowH, tier} — side "right" | "left" of the line. Best first: open space around it (right, then
 *           left, topmost row first), then merely clear, then the least covered spot. null when no row is in view. */
export function chooseTodayFlag({ lineX, size, rowH, view, boxes, prev = null }) {
  const lineSeen = lineX + TODAY_LINE_W > view.x0 && lineX < view.x1;
  const span = side => side === "right" ? [lineX, lineX + size.w] : [lineX + TODAY_LINE_W - size.w, lineX + TODAY_LINE_W];
  const near = boxes.filter(b => b.x1 > lineX - size.w - 12 && b.x0 < lineX + size.w + 12);
  const hits = (x0, y0, x1, y1, px, py) => near.some(b => overlap(b, x0 - px, y0 - py, x1 + px, y1 + py) > 0);
  const inView = (top, side) => {
    const [x0, x1] = span(side);
    return top >= view.y0 && top + size.h <= view.y1 && (!lineSeen || (x0 >= view.x0 && x1 <= view.x1));
  };
  const tierOf = (top, side) => {
    const [x0, x1] = span(side), y1 = top + size.h;
    return !hits(x0, top, x1, y1, 10, rowH * 0.6) ? ROOMY : !hits(x0, top, x1, y1, 3, 0.5) ? TIGHT : COVERED;
  };

  const cands = [];
  for (const side of ["right", "left"])
    for (let r = Math.max(0, Math.floor(view.y0 / rowH)); r * rowH < view.y1; r++)
      for (const dy of [(rowH - size.h) / 2, 1]) {
        const top = r * rowH + dy;
        if (inView(top, side)) cands.push({ top, side, rowH, tier: tierOf(top, side) });
      }
  if (!cands.length) return prev;
  const tier = Math.min(...cands.map(c => c.tier));
  if (prev && prev.rowH === rowH && inView(prev.top, prev.side) && tierOf(prev.top, prev.side) === tier && tier !== COVERED)
    return prev.tier === tier ? prev : { ...prev, tier };
  if (tier !== COVERED) return cands.find(c => c.tier === tier);
  const covered = c => { const [x0, x1] = span(c.side); return near.reduce((s, b) => s + overlap(b, x0, c.top, x1, c.top + size.h), 0); };
  return cands.map(c => [covered(c), c]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** Points along a dependency curve near the line, as small boxes (its bounding box would claim far too much space).
 *  Worked out from the four points in its `d`: asking the browser for points along a path is slow on a big schedule. */
function curveBoxes(path, lineX, reach) {
  const n = (path.getAttribute("d").match(/-?[\d.]+/g) || []).map(Number);
  if (n.length !== 8) return [];
  const [ax, ay, bx, by, cx, cy, dx, dy] = n;
  if (Math.min(ax, bx, cx, dx) > lineX + reach || Math.max(ax, bx, cx, dx) < lineX - reach) return [];
  const len = Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by) + Math.hypot(dx - cx, dy - cy);
  const steps = Math.min(600, Math.max(1, Math.ceil(len / 3))), out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    const x = k0 * ax + k1 * bx + k2 * cx + k3 * dx, y = k0 * ay + k1 * by + k2 * cy + k3 * dy;
    if (Math.abs(x - lineX) <= reach) out.push({ x0: x - 1.5, y0: y - 1.5, x1: x + 1.5, y1: y + 1.5 });
  }
  return out;
}

/** @param paneRef the scrolling chart   @param width the chart body's own (unzoomed) width   @param deps what redraws it
 *  @returns {bodyRef, flagRef, spot} — attach the refs to the chart body and the tag; `spot` is null before the first look */
export function useTodayFlag({ paneRef, lineX, rowH, width, deps }) {
  const bodyRef = useRef(null), flagRef = useRef(null);
  const [spot, setSpot] = useState(null);
  const args = useRef(null);
  args.current = { lineX, rowH, width };

  const look = useCallback(() => {
    const pane = paneRef.current, body = bodyRef.current, flag = flagRef.current;
    if (!pane || !body || !flag) return;
    const { lineX, rowH, width } = args.current;
    const o = body.getBoundingClientRect(), p = pane.getBoundingClientRect(), z = o.width / width;   // z: the pane's CSS zoom
    if (!(z > 0) || !p.height) return;
    const local = r => ({ x0: (r.left - o.left) / z, y0: (r.top - o.top) / z, x1: (r.right - o.left) / z, y1: (r.bottom - o.top) / z });
    const v = local(p), f = flag.getBoundingClientRect(), size = { w: f.width / z, h: f.height / z };
    const view = { x0: v.x0, y0: v.y0 + TL_H, x1: v.x1 - (pane.offsetWidth - pane.clientWidth), y1: v.y1 - (pane.offsetHeight - pane.clientHeight) };
    const boxes = [...body.querySelectorAll("[data-gantt-row] *")].map(el => local(el.getBoundingClientRect()));
    body.querySelectorAll("[data-gantt-dep]").forEach(el => boxes.push(...curveBoxes(el, lineX, size.w + 12)));
    setSpot(prev => chooseTodayFlag({ lineX, size, rowH, view, boxes, prev }));
  }, [paneRef]);

  useLayoutEffect(look, [look, lineX, rowH, width, ...deps]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let timer = 0;
    const settle = () => { clearTimeout(timer); timer = setTimeout(look, SETTLE_MS); };
    pane.addEventListener("scroll", settle, { passive: true });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(settle) : null;
    if (ro) ro.observe(pane);
    document.fonts?.ready.then(settle);   // names are a different width once the app font arrives
    return () => { clearTimeout(timer); pane.removeEventListener("scroll", settle); if (ro) ro.disconnect(); };
  }, [look, paneRef]);

  return { bodyRef, flagRef, spot };
}
