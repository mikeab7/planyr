/* SelectionHighlight — the blue tint over everything that is selected (owner, 2026-12-22: "Ship blue tint", constraint #84).
 *
 * The shapes come from lib/selectionHighlight.js in plan FEET, so a pan or a zoom only changes the group's transform. While a
 * group is being dragged the shapes are HELD as they were at the press and slid along with the pointer, then rebuilt once on
 * release (NO-PER-MOVE-WORK). A drawn shape with no fill gets the outline and no tint. Locked things keep out of the tint and out of the slide: grey dashes, staying put.
 *
 * Chrome only: `data-export="skip"`, never catches a press. Tests: test/selectionHighlight.test.js, e2e/selection-highlight.spec.js.
 */
import { memo, useMemo, useRef } from "react";
import { siteShapes, siteOutline, smallIds, itemShapes, itemOutline, paintSignature, LINE_PAD_PX } from "../lib/selectionHighlight.js";
import { SEL_BLUE, SEL_CASING, SEL_HELD, SEL_TINT, SEL_TINT_LOT, SEL_OUTLINE_W } from "../lib/plannerConstants.js";

const THIN_W = 1.5, ITEM_W = 2.2, CASING_EXTRA = 2.6;

/* A white line under the coloured one, so the highlight reads on any colour, its own blue included. */
function Edge({ d, color, w, dash, cased = CASING_EXTRA }) {
  const common = { d, fill: "none", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" };
  return (
    <>
      <path {...common} stroke={SEL_CASING} strokeOpacity={0.92} strokeWidth={w + cased} />
      <path {...common} stroke={color} strokeWidth={w} strokeDasharray={dash} />
    </>
  );
}

function SelectionHighlight({ refs, alone, model, roadCtx, isHidden, ppf, ox, oy, tags, drag, ownLine }) {
  const held = useRef(null);
  const now = { refs, alone, model, roadCtx, isHidden, tags };
  if (!drag || !held.current) held.current = now;
  const s = held.current;
  const { els, markups, measures, callouts, parcels, settings } = s.model;

  const site = useMemo(() => siteShapes(s.refs, { els, settings, ...s.roadCtx, isHidden: s.isHidden, alone: s.alone }),
    [s.refs, s.alone, s.roadCtx, s.isHidden, els, settings]);
  const tinyLive = smallIds(site.live, ppf), tinyHeld = smallIds(site.held, ppf);
  const padLive = tinyLive ? LINE_PAD_PX / ppf : 0, padHeld = tinyHeld ? LINE_PAD_PX / ppf : 0; // 0 unless something is too small to see
  const siteD = useMemo(() => siteOutline(site.live, { small: tinyLive, padFt: padLive }), [site, tinyLive, padLive]);
  const siteHeldD = useMemo(() => siteOutline(site.held, { small: tinyHeld, padFt: padHeld }), [site, tinyHeld, padHeld]);
  // Text, numbers and line weights have a size on screen, so these follow the zoom.
  const tagKey = [...(s.tags || [])].map(([id, t]) => `${id}:${t.x.toFixed(1)},${t.y.toFixed(1)},${t.w.toFixed(0)},${t.h.toFixed(0)}`).join(";");
  const items = useMemo(() => {
    const out = { wide: "", thin: "", lot: "", held: "", tint: "" };
    for (const it of itemShapes(s.refs, { markups, measures, callouts, parcels, ppf, tags: s.tags })) {
      const d = itemOutline(it, ppf), lot = it.kind === "parcel";
      out[it.held ? "held" : lot ? "lot" : it.thin ? "thin" : "wide"] += d;
      if (!it.held && !lot && !it.hollow) out.tint += d;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tags` is rebuilt every render; tagKey is what it says
  }, [s.refs, markups, measures, callouts, parcels, ppf, tagKey]);

  const paint = useMemo(() => paintSignature(s.refs, s.model), [s.refs, els, markups, measures, callouts, parcels]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = s.refs.map((r) => `${r.kind}:${r.id}`).join("|");
  const first = useRef({ who: null, paint: "" });
  if (first.current.who !== who) first.current = { who, paint };
  const tint = first.current.paint === paint ? SEL_TINT : 0;

  const at = (dx, dy) => `matrix(${ppf} 0 0 ${ppf} ${ox + dx * ppf} ${oy + dy * ppf})`;
  const heldD = siteHeldD + items.held;
  return (
    <g data-export="skip" pointerEvents="none" data-testid={s.alone ? "selection-highlight" : "selection-ring"} data-tint={tint ? "1" : "0"}>
      {heldD && <g data-sel-held="1" transform={at(0, 0)}><Edge d={heldD} color={SEL_HELD} w={ITEM_W} dash="6 5" cased={2.4} /></g>}
      <g data-sel-live="1" transform={at(drag ? drag.dx : 0, drag ? drag.dy : 0)}>
        {tint > 0 && siteD && <path data-sel-part="site-tint" d={siteD} fill={SEL_BLUE} fillOpacity={tint} fillRule="evenodd" />}
        {tint > 0 && items.tint && <path data-sel-part="items-tint" d={items.tint} fill={SEL_BLUE} fillOpacity={tint} />}
        {tint > 0 && items.lot && <path d={items.lot} fill={SEL_BLUE} fillOpacity={SEL_TINT_LOT} />}
        {siteD && <g data-sel-part="site"><Edge d={siteD} color={ownLine ? "none" : SEL_BLUE} w={SEL_OUTLINE_W} /></g>}
        {items.wide + items.lot && <g data-sel-part="items"><Edge d={items.wide + items.lot} color={SEL_BLUE} w={ITEM_W} /></g>}
        {items.thin && <g data-sel-part="lines"><Edge d={items.thin} color={SEL_BLUE} w={THIN_W} /></g>}
      </g>
    </g>
  );
}

export default memo(SelectionHighlight);
