import { useEffect, useMemo, useRef, useState } from "react";
import { SEL_BLUE, SEL_HANDLE_FILL } from "../lib/plannerConstants.js";
import { idleEdges, lotShapeOf, shapeOk, squareUp, toLocal, toWorld } from "../lib/lotShape.js";
import { heldToHost, touchesHost } from "../lib/lotReshape.js";

/* LotShapeHandles — the points of a reshaped car lot (owner pick B, 2026-12-29: "Drag points, rows stay square"; lib/lotShape.js).
 *
 * Drag a point; press the outline to add one there (and keep dragging it); right-click a point to remove it, Shift-click or right-click an edge to add one (those two
 * are the canvas's own control-point gestures, SitePlanner editablePathOf "lotShape").
 * ⛔ NO-PER-MOVE-WORK: a drag lives in THIS component's state only. The plan (and its stalls, roads and Yield) is asked once, on release, so a move costs one dashed outline.
 * What the outline would GIVE (the stall count by the point, the paving's own edge) is worked out only when the pointer rests for a moment, never per move.
 * Where the paving stops short of the outline the outline is drawn faint, and a stretch a street's setback holds back says so.
 * An outline that would cross itself is never committed: the point holds at its last good place and `onHold` says so. Escape puts it back.
 * `pts` are in the lot's own feet; `line` is the wall an attached lot must keep touching (lib/lotReshape.js hostLine). */

const HIT = 20, DRAW = 9, EDGE_HIT = 12, SLOP = 4, SQUARE_PX = 7, ROW_PX = 4, PAUSE_MS = 90;

export function LotShapeHandles({ el, pts, line, f2p, p2f, snapPt, ppf, selected, onSelect, onDragging, onCommit, onHold, rows = [], now, held = null, preview }) {
  const [live, setLive] = useState(null);            // { pts, i } while a point is on the move
  const [ahead, setAhead] = useState(null);          // { pts, count, edge }: what the outline under the pointer would give, worked out when the pointer rests
  const drag = useRef(null), rest = useRef(null);
  const stop = () => { drag.current?.unkey(); drag.current = null; clearTimeout(rest.current); setLive(null); setAhead(null); onDragging(false); };
  const cancelRef = useRef(stop); cancelRef.current = stop;
  useEffect(() => () => { drag.current?.unkey(); clearTimeout(rest.current); }, []);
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
    if (!e.altKey) {
      const q = squareUp(p, d.base, d.i, SQUARE_PX / ppf), row = q.y === p.y && rows.find((y) => Math.abs(y - p.y) <= ROW_PX / ppf);
      p = row != null && row !== false ? { x: q.x, y: row } : q;                       // a row that nearly fits, fits
    }
    p = heldToHost(p, line);
    const next = d.base.map((q, k) => (k === d.i ? p : q));
    const why = !shapeOk(next) ? "cross" : !touchesHost(next, line) ? "wall" : null;
    if (why) { if (d.held !== why) { d.held = why; onHold(why); setLive({ pts: d.good, i: d.i }); } return; }
    d.held = null; d.good = next;
    setLive({ pts: next, i: d.i });
    clearTimeout(rest.current);
    if (preview) rest.current = setTimeout(() => { if (drag.current === d) setAhead({ pts: d.good, ...preview(d.good) }); }, PAUSE_MS);
  };
  const up = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pid) return;
    e.stopPropagation();
    stop();
    if (d.armed ? d.good !== d.base || d.added : d.added) onCommit(d.good, d.i);
  };
  const on = { onPointerMove: move, onPointerUp: up, onPointerCancel: () => stop() };
  const path = (ring, open) => ring.map((p, i) => { const q = f2p(p); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join("") + (open ? "" : "Z");
  const is = now ? now() : null, trim = is && is.trim;       // asked while drawing: the plan's layout is worked out after this component's own props are made
  const stands = useMemo(() => (trim ? idleEdges(lotShapeOf(el).map((p) => toWorld(el, p)), held, trim.lot.map((r) => r.map((p) => toWorld(el, p)))) : []), [el, trim, held]);
  const fresh = live && ahead ? ahead : null, idle = live ? [] : stands;
  const longest = idle.filter((r) => r.road).sort((a, b) => b.pts.length - a.pts.length)[0], note = longest && longest.pts.length > 12 ? f2p(longest.pts[Math.floor(longest.pts.length / 2)]) : null, mid = note && f2p({ x: el.cx, y: el.cy });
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
      {idle.map((r, i) => <path key={`i${i}`} data-testid={r.road ? "lot-shape-held" : "lot-shape-lawn"} d={path(r.pts, true)} fill="none" stroke={SEL_HANDLE_FILL} strokeWidth={2.5} strokeOpacity={0.75} pointerEvents="none" />)}
      {note && <LotNote x={note.x + Math.sign(note.x - mid.x) * 14} y={note.y + 4} anchor={note.x < mid.x ? "end" : "start"} text="Road setback holds the paving here" testid="lot-shape-held-note" />}
      {fresh && fresh.edge.map((r, i) => <path key={`a${i}`} data-testid="lot-shape-ahead" d={path(r)} fill="none" stroke={SEL_BLUE} strokeWidth={1.5} pointerEvents="none" />)}
      {live && px[live.i] && is && <LotNote x={px[live.i].x} y={px[live.i].y - 22} strong text={fresh ? countText(fresh.count, is.count) : `${is.count} stalls`} testid="lot-shape-count" />}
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

/** "493 stalls (18 fewer)" */
export const countText = (n, was) => `${n} stalls${n === was ? "" : ` (${Math.abs(n - was)} ${n > was ? "more" : "fewer"})`}`;
function LotNote({ x, y, text, strong, testid, anchor = "middle" }) {
  return <text data-testid={testid} x={x} y={y} textAnchor={anchor} fill={SEL_BLUE} stroke={SEL_HANDLE_FILL} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" fontSize={strong ? 14 : 12} fontWeight={700} pointerEvents="none">{text}</text>;
}
