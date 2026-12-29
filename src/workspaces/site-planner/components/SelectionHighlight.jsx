/* SelectionHighlight — how anything selected looks (constraint #84: owner 2026-12-22 "Ship blue tint", 2026-12-29 "Points only"):
 * small white squares with a blue edge on its corners and along its long sides, a light blue tint if it has an inside, and
 * NO outline. Locked things: grey squares, no tint, and they stay put.
 *
 * The shapes come from lib/selectionHighlight.js in plan FEET, so a pan or a zoom only changes the group's transform. While a
 * group is being dragged the shapes are HELD as they were at the press and slid along with the pointer, then rebuilt once on
 * release (NO-PER-MOVE-WORK).
 *
 * The squares are MARKS, not grips: a single selection's real drag points paint above them. Chrome only: `data-export="skip"`,
 * never catches a press. Tests: test/selectionHighlight.test.js, e2e/selection-highlight.spec.js.
 */
import { memo, useMemo, useRef } from "react";
import { siteShapes, siteOutline, outlineLoops, itemShapes, itemTint, selectionPoints, paintSignature } from "../lib/selectionHighlight.js";
import { SEL_BLUE, SEL_HANDLE_FILL, SEL_HELD, SEL_HELD_FILL, SEL_TINT, SEL_TINT_LOT } from "../lib/plannerConstants.js";

const POINT_W = 8.6, POINT_INNER_W = 5.4;

/* Every square at once: each is a zero-length line with square ends, whose width is a screen size (non-scaling), so the
 * squares keep their size at every zoom without being rebuilt. */
function Points({ at, held }) {
  if (!at.length) return null;
  const common = { d: at.map((p) => `M${+p.x.toFixed(2)} ${+p.y.toFixed(2)}h0`).join(""), fill: "none", strokeLinecap: "square", vectorEffect: "non-scaling-stroke" };
  return (
    <g data-sel-part="points" data-n={at.length}>
      <path {...common} stroke={held ? SEL_HELD : SEL_BLUE} strokeWidth={POINT_W} />
      <path {...common} stroke={held ? SEL_HELD_FILL : SEL_HANDLE_FILL} strokeWidth={POINT_INNER_W} />
    </g>
  );
}

/** @param show "tint" or "points" draws only that half (a measurement's tint goes under its number, its points above). */
function SelectionHighlight({ refs, alone, model, roadCtx, isHidden, ppf, ox, oy, tags, drag, within, show }) {
  const held = useRef(null);
  const now = { refs, alone, model, roadCtx, isHidden, tags, within };
  if (!drag || !held.current) held.current = now;
  const s = held.current;
  const { els, markups, measures, callouts, parcels, settings } = s.model;

  const site = useMemo(() => {
    const { live, held: still } = siteShapes(s.refs, { els, settings, ...s.roadCtx, isHidden: s.isHidden, alone: s.alone });
    const d = siteOutline(live);
    return { d, live: outlineLoops(d), held: outlineLoops(siteOutline(still)) };
  }, [s.refs, s.alone, s.roadCtx, s.isHidden, els, settings]);
  // Text, numbers and line weights have a size on screen, so these follow the zoom.
  const tagKey = [...(s.tags || [])].map(([id, t]) => `${id}:${t.x.toFixed(1)},${t.y.toFixed(1)},${t.w.toFixed(0)},${t.h.toFixed(0)}`).join(";");
  const items = useMemo(() => {
    const out = { tint: "", lot: "", live: [], held: [] };
    for (const it of itemShapes(s.refs, { markups, measures, callouts, parcels, ppf, tags: s.tags })) {
      out[it.kind === "parcel" ? "lot" : "tint"] += itemTint(it, ppf);
      out[it.held ? "held" : "live"].push(...it.lines);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tags` is rebuilt every render; tagKey is what it says
  }, [s.refs, markups, measures, callouts, parcels, ppf, tagKey]);
  const points = useMemo(() => ({
    live: selectionPoints([...site.live, ...items.live], ppf, s.within), held: selectionPoints([...site.held, ...items.held], ppf, s.within),
  }), [site, items, ppf, s.within]);

  const paint = useMemo(() => paintSignature(s.refs, s.model), [s.refs, els, markups, measures, callouts, parcels]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = s.refs.map((r) => `${r.kind}:${r.id}`).join("|");
  const first = useRef({ who: null, paint: "" });
  if (first.current.who !== who) first.current = { who, paint };
  const tint = first.current.paint === paint ? SEL_TINT : 0;

  const at = (dx, dy) => `matrix(${ppf} 0 0 ${ppf} ${ox + dx * ppf} ${oy + dy * ppf})`;
  return (
    <g data-export="skip" pointerEvents="none" data-testid={s.alone ? "selection-highlight" : "selection-ring"} data-tint={tint ? "1" : "0"}>
      {show !== "tint" && points.held.length > 0 && <g data-sel-held="1" transform={at(0, 0)}><Points at={points.held} held /></g>}
      <g data-sel-live="1" transform={at(drag ? drag.dx : 0, drag ? drag.dy : 0)}>
        {show !== "points" && tint > 0 && site.d && <path data-sel-part="site-tint" d={site.d} fill={SEL_BLUE} fillOpacity={tint} fillRule="evenodd" />}
        {show !== "points" && tint > 0 && items.tint && <path data-sel-part="items-tint" d={items.tint} fill={SEL_BLUE} fillOpacity={tint} />}
        {show !== "points" && tint > 0 && items.lot && <path d={items.lot} fill={SEL_BLUE} fillOpacity={SEL_TINT_LOT} />}
        {show !== "tint" && <Points at={points.live} />}
      </g>
    </g>
  );
}

export default memo(SelectionHighlight);
