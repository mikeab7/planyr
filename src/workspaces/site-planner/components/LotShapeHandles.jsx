import { useEffect, useRef, useState } from "react";
import { SEL_BLUE, SEL_HANDLE_FILL } from "../lib/plannerConstants.js";
import { shapeOk, squareUp, toLocal, toWorld } from "../lib/lotShape.js";
import { heldToHost, touchesHost } from "../lib/lotReshape.js";

/* LotShapeHandles — the points of a reshaped car lot (owner pick B, 2026-12-29: "Drag points, rows stay square"; lib/lotShape.js).
 *
 * Drag a point; press the outline to add one there (and keep dragging it); right-click a point to remove it, Shift-click or right-click an edge to add one (those two
 * are the canvas's own control-point gestures, SitePlanner editablePathOf "lotShape").
 * ⛔ NO-PER-MOVE-WORK: a drag lives in THIS component's state only. The plan (and its stalls, roads and Yield) is asked once, on release, so a move costs one dashed outline.
 * An outline that would cross itself is never committed: the point holds at its last good place and `onHold` says so. Escape puts it back.
 * `pts` are in the lot's own feet; `line` is the wall an attached lot must keep touching (lib/lotReshape.js hostLine). */

const HIT = 20, DRAW = 9, EDGE_HIT = 12, SLOP = 4, SQUARE_PX = 7;

export function LotShapeHandles({ el, pts, line, f2p, p2f, snapPt, ppf, selected, onSelect, onDragging, onCommit, onHold }) {
  const [live, setLive] = useState(null);            // { pts, i } while a point is on the move
  const drag = useRef(null);
  const stop = () => { drag.current?.unkey(); drag.current = null; setLive(null); onDragging(false); };
  const cancelRef = useRef(stop); cancelRef.current = stop;
  useEffect(() => () => drag.current?.unkey(), []);
  const begin = (e, base, i, added) => {
    if (e.button !== 0 || e.shiftKey) return;         // Shift-click belongs to the canvas (insert a control point)
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* a synthetic pointer has nothing to capture; the drag still works while over the handle */ }
    // Escape is taken from the press itself, not from an effect: an effect can run after a quick Escape, which would then close the Properties panel instead
    const onKey = (k) => { if (k.key !== "Escape") return; k.preventDefault(); k.stopImmediatePropagation(); cancelRef.current(); };
    window.addEventListener("keydown", onKey, true);
    drag.current = { base, i, added, x: e.clientX, y: e.clientY, armed: false, good: base, pid: e.pointerId, unkey: () => window.removeEventListener("keydown", onKey, true) };
    onDragging(true);
    if (!added) onSelect(i);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pid) return;
    e.stopPropagation();
    if (!d.armed && Math.hypot(e.clientX - d.x, e.clientY - d.y) < SLOP) return;
    d.armed = true;
    const at = p2f(e.clientX, e.clientY);
    let p = toLocal(el, e.altKey ? at : snapPt(at));
    if (!e.altKey) p = squareUp(p, d.base, d.i, SQUARE_PX / ppf);
    p = heldToHost(p, line);
    const next = d.base.map((q, k) => (k === d.i ? p : q));
    const why = !shapeOk(next) ? "cross" : !touchesHost(next, line) ? "wall" : null;
    if (why) { if (d.held !== why) { d.held = why; onHold(why); setLive({ pts: d.good, i: d.i }); } return; }
    d.held = null; d.good = next;
    setLive({ pts: next, i: d.i });
  };
  const up = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pid) return;
    e.stopPropagation();
    stop();
    if (d.armed ? d.good !== d.base || d.added : d.added) onCommit(d.good, d.i);
  };
  const on = { onPointerMove: move, onPointerUp: up, onPointerCancel: () => stop() };
  const shown = live ? live.pts : pts, px = shown.map((p) => f2p(toWorld(el, p)));
  const edgePress = (e, i) => {
    const a = pts[i], b = pts[(i + 1) % pts.length], q = toLocal(el, p2f(e.clientX, e.clientY)), dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0.02, Math.min(0.98, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const base = [...pts.slice(0, i + 1), { x: a.x + dx * t, y: a.y + dy * t }, ...pts.slice(i + 1)];
    begin(e, base, i + 1, true);
  };
  return (
    <g data-export="skip" data-testid="lot-shape-handles">
      {live && <polygon data-testid="lot-shape-live" points={px.map((p) => `${p.x},${p.y}`).join(" ")} fill={SEL_BLUE} fillOpacity={0.08} stroke={SEL_BLUE} strokeWidth={1.75} strokeDasharray="7 4" pointerEvents="none" />}
      {/* the outline is something to press (it adds a point) and the pavement stops short of it at a road, so it has to be seen: a thin dashed guide */}
      {!live && <polygon data-testid="lot-shape-guide" points={px.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={SEL_BLUE} strokeWidth={1} strokeDasharray="5 4" pointerEvents="none" />}
      {/* the edges and points keep the keys they had when the press began, so the one that holds the pointer is never unmounted mid-drag */}
      {pts.map((p, i) => { const a = f2p(toWorld(el, p)), b = f2p(toWorld(el, pts[(i + 1) % pts.length])); return (
        <line key={`e${i}`} data-testid={`lot-shape-edge-${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={EDGE_HIT} pointerEvents="stroke" style={{ cursor: "copy" }}
          onPointerDown={(e) => edgePress(e, i)} {...on}><title>Click to add a point here, or press and drag</title></line>
      ); })}
      {px.map((c, i) => { const sel = live ? live.i === i : selected === i; return (
        <g key={`p${i}`}>
          {i < pts.length && <rect data-testid={`lot-shape-pt-${i}`} x={c.x - HIT / 2} y={c.y - HIT / 2} width={HIT} height={HIT} fill="transparent" style={{ cursor: "move" }} onPointerDown={(e) => begin(e, pts, i, false)} {...on}><title>Drag to shape the lot · right-click to remove</title></rect>}
          <rect x={c.x - DRAW / 2} y={c.y - DRAW / 2} width={DRAW} height={DRAW} rx={1.5} fill={sel ? SEL_BLUE : SEL_HANDLE_FILL} stroke={sel ? SEL_HANDLE_FILL : SEL_BLUE} strokeWidth={sel ? 1.75 : 1.25} pointerEvents="none" />
        </g>
      ); })}
    </g>
  );
}
