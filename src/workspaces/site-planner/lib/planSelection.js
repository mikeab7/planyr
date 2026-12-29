/* planSelection — the two questions every "act on several things at once" gesture asks, answered ONCE.
 *
 *   1. selectableRefs — WHAT CAN BE PICKED? Shared by the box select (Marquee) and Ctrl+A, so the two can
 *      never disagree: elements, markups, measurements and text boxes / callouts that are really on screen.
 *      A bonded piece (truck court, trailer parking, bump-out) comes in with its building, never on its own.
 *      Parcels keep their own merge interaction and reference images their own selection; neither is picked.
 *   2. movableSet — WHAT MAY MOVE? Shared by the group drag and the arrow-key nudge. A LOCKED item is never
 *      moved by either (locking guards against an accidental move; it never blocks Delete — lib/deletePlan.js).
 *
 * Pure: no React, no DOM. Tests: test/planSelection.test.js.
 */
import { pickInMarquee } from "../../../shared/markup/selection.js";
import { elHidden, isHidden } from "./contentVisibility.js";

const arr = (x) => (Array.isArray(x) ? x : []);

/** A callout only exists on the drawing once it has a placeable box (the render pass skips the rest). */
export const calloutPlaced = (c) => !!(c && c.box && Number.isFinite(c.box.x) && Number.isFinite(c.box.y));

/** Bounding box, in feet, of a text box as drawn: `size` is its laid-out { w, h } in feet, turned by `c.rot`. */
export function calloutBoxBounds(c, size) {
  if (!calloutPlaced(c)) return null;
  const a = ((c.rot || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const w = (size && size.w) || 0, h = (size && size.h) || 0;
  const hw = (w * cos + h * sin) / 2, hh = (w * sin + h * cos) / 2;
  return { x0: c.box.x - hw, y0: c.box.y - hh, x1: c.box.x + hw, y1: c.box.y + hh };
}

/** The box around two boxes; either may be missing. */
export const unionBox = (a, b) => (a && b ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : a || b || null);

/** Said when a group drag or an arrow key would move nothing because of a lock. */
export const GROUP_HELD_MSG = "Locked items stay put. Unlock to move.";

/**
 * Everything pickable, as `{ kind, id }` refs. With `box`, only what the box touches (the marquee); without,
 * the whole plan (Ctrl+A).
 * @param plan        { els, markups, measures, callouts, parcels }
 * @param hidden      the View menu's hidden groups: a hidden thing is never picked, or the next Delete would take it
 * @param bboxOf      (obj) => box, for elements, markups and measurements
 * @param calloutBox  (callout) => box, the drawn text box
 */
export function selectableRefs(plan, { box = null, hidden = null, bboxOf, calloutBox } = {}) {
  const { els, markups, measures, callouts, parcels } = plan || {};
  const pick = (items, kind, toBox, filter = () => true) => {
    const refOf = (o) => ({ kind, id: o.id });
    const ok = (o) => !!o && o.id != null && filter(o); // a selection names things by id
    return box ? pickInMarquee(arr(items), box, { bboxOf: toBox, refOf, filter: ok }) : arr(items).filter(ok).map(refOf);
  };
  // An easement on a parcel that is switched off is not drawn, so it cannot be picked either.
  const off = new Set(arr(parcels).filter((p) => p.active === false).map((p) => p.id));
  return [
    ...pick(els, "el", bboxOf, (e) => !e.attachedTo && !e.dogEar && !elHidden(hidden, e)),
    ...(isHidden(hidden, "markups") ? [] : pick(markups, "markup", bboxOf, (m) => !(m.kind === "easement" && m.parcelId && off.has(m.parcelId)))),
    ...(isHidden(hidden, "measures") ? [] : pick(measures, "measure", bboxOf)),
    ...(isHidden(hidden, "callouts") ? [] : pick(callouts, "callout", calloutBox, calloutPlaced)),
  ];
}

/** Does a lock hold this element? The BUILDING's lock speaks for everything attached to it. */
export const elHeld = (el, byId) => !!(el && (el.locked || (el.attachedTo && byId.get(el.attachedTo)?.locked)));

/**
 * The ids a move of `refs` really carries, per kind, with every locked item left where it is.
 *
 * An element brings its whole bonded assembly (a building and its courts, parking, bump-outs), and the BUILDING's
 * lock speaks for that assembly: a locked building holds all of it, and a locked court on an unlocked building
 * still travels with it, exactly as it does when that building is dragged on its own. Leaving the court behind
 * would tear the building apart.
 *
 * @returns { els, markups, measures, callouts, parcels: Set<id>, count, locked } — `count` is how many of the
 *          given refs move, `locked` how many are held.
 */
export function movableSet(refs, plan) {
  const { els, markups, measures, callouts, parcels } = plan || {};
  const out = { els: new Set(), markups: new Set(), measures: new Set(), callouts: new Set(), parcels: new Set(), count: 0, locked: 0 };
  const byId = new Map(arr(els).map((e) => [e.id, e]));
  const bonded = new Map(); // building id → its attached pieces (one pass, so a whole-plan selection stays cheap)
  for (const e of arr(els)) if (e.attachedTo) bonded.set(e.attachedTo, [...(bonded.get(e.attachedTo) || []), e.id]);
  const lists = { markup: ["markups", markups], measure: ["measures", measures], callout: ["callouts", callouts], parcel: ["parcels", parcels] };
  for (const ref of arr(refs)) {
    if (!ref) continue;
    if (ref.kind === "el") {
      const el = byId.get(ref.id);
      if (!el) continue;
      const root = (el.attachedTo && byId.get(el.attachedTo)) || el;
      if (elHeld(el, byId)) { out.locked++; continue; }
      out.count++;
      [root.id, ...(bonded.get(root.id) || [])].forEach((id) => out.els.add(id));
      continue;
    }
    const [field, list] = lists[ref.kind] || [];
    const item = field && arr(list).find((x) => x.id === ref.id);
    if (!item) continue;
    if (item.locked) { out.locked++; continue; }
    out.count++;
    out[field].add(item.id);
  }
  return out;
}
