/* selectionHighlight — WHAT IS PICKED, AS SHAPES (owner, 2026-12-22, constraint #84: "Ship blue tint").
 *
 * Everything selected turns light blue inside a blue line with a white edge. This file answers the geometry half, in plan
 * FEET; `components/SelectionHighlight.jsx` paints it.
 *
 *   · Site pieces (building, truck court, trailer rows, parking, road, pond, sidewalk…) that touch read as ONE shape: grow a
 *     hair, join, shrink back (`siteOutline`). A road is its real pavement edge, never its centreline (the "skeleton").
 *   · Lines, measurements, clouds, easements, text boxes keep their own shape (`itemOutline`): a line becomes a capsule
 *     round itself, a measurement takes in its number, a text box takes in its arrows, a cloud keeps its scallops.
 *   · A building brings everything attached to it, because that is what moves. A court picked on its own is just the court.
 *   · A drawn shape with nothing inside it (no fill, no hatch) gets the outline only (`hollow`): tinting it reads as a fill
 *     nobody gave it (owner, 2026-12-22). Same "is there anything inside" answer as clicking it (constraint #61).
 *   · Locked things are kept apart (`held`), so they can be drawn as "stays put" instead of "comes along".
 *
 * Only `itemShapes` / `itemOutline` and the "too small to see" padding depend on the zoom (text and line weights have a
 * screen size); the site outline does not, so a pan or a zoom never rebuilds it (VIEW-INDEPENDENT-ONCE).
 * Pure: no React, no DOM. Tests: test/selectionHighlight.test.js.
 */
import ClipperLib from "clipper-lib";
import { nearestRectPerimeterPoint } from "../../../shared/markup/geometry.js";
import { rot2, elCorners, isCenterlineRoad, roadStripRing } from "./siteGeometry.js";
import { pavingOutlineOf } from "./pavingCarve.js";
import { elHeld } from "./planSelection.js";
import { selectionRingFeet } from "./multiStyle.js";
import { calloutLayout } from "./calloutLayout.js";
import { calloutStyle } from "./calloutStyle.js";
import { easementStyle, encumbranceStyle } from "./easements.js";
import { grabsWholeBody } from "./markupPick.js";
import { measureGrabsInterior } from "./measureHit.js";
import { cloudArcPx, cloudScallopRing } from "./cloudGeometry.js";
import { MK_BOX_KINDS, SEL_OUTLINE_GAP_PX } from "./plannerConstants.js";

const SCALE = 100;            // clipper works in whole numbers: hundredths of a foot
const JOIN_FT = 1;            // two site pieces this close (each side) read as touching
export const LINE_PAD_PX = 4; // clear space between a line and the highlight round it
const TAG_PAD_PX = 3;         // …and between a measurement's number and it
export const SMALL_PX = 14;   // anything smaller than this on screen gets a little extra room
const { ClipType, PolyType, PolyFillType, JoinType, EndType, Clipper, ClipperOffset } = ClipperLib;

const okRing = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
const okLine = (r) => Array.isArray(r) && r.length >= 2 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
const toPath = (r) => r.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const solid = (r) => { const p = toPath(r); if (!Clipper.Orientation(p)) p.reverse(); return p; };
const union = (paths) => {
  const c = new Clipper(), out = [];
  c.AddPaths(paths, PolyType.ptSubject, true);
  c.Execute(ClipType.ctUnion, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
};
const offset = (paths, ft, { join = JoinType.jtRound, end = EndType.etClosedPolygon, arcFt = 0.25 } = {}) => {
  const o = new ClipperOffset(2, Math.max(1, arcFt * SCALE)), out = [];
  o.AddPaths(paths, join, end);
  o.Execute(out, ft * SCALE);
  return out;
};
const minus = (rings, holes) => {
  const c = new Clipper(), out = [];
  c.AddPaths(rings, PolyType.ptSubject, true);
  c.AddPaths(holes, PolyType.ptClip, true);
  c.Execute(ClipType.ctDifference, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
};
const fromPath = (p) => p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE }));
const toD = (paths) => paths.map((p) => `M${p.map((q) => `${q.X / SCALE} ${q.Y / SCALE}`).join("L")}Z`).join("");
const spanFt = (paths) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const q of p) { x0 = Math.min(x0, q.X); y0 = Math.min(y0, q.Y); x1 = Math.max(x1, q.X); y1 = Math.max(y1, q.Y); }
  return Math.max(x1 - x0, y1 - y0) / SCALE;
};
const ringPaths = (shape) => {
  const rings = shape.rings.filter(okRing).map(solid), holes = (shape.holes || []).filter(okRing).map(solid);
  return holes.length ? [...minus(rings.slice(0, 1), holes), ...rings.slice(1)] : rings;
};

/** One empty selection, so "nothing selected" never looks like a change. */
export const NO_REFS = Object.freeze([]);

/* ---------- the site pieces ---------- */

/** One element's shape: `{ id, rings, holes? }` in feet (`holes` are cut from the FIRST ring only: the green inside a loop road). A road alone is its own strip; when its whole joined
 *  network is picked (`wholeNet`), it is the network's real edge, corner returns and all. */
function elShape(e, { els, settings, roadNet, sharpFor, trimFor }, ids) {
  if (isCenterlineRoad(e)) {
    const row = roadNet?.rows?.get(e.id);
    const net = (roadNet?.regions || []).find((r) => r.ids.includes(e.id));
    const whole = net && net.region && okRing(net.region.outer) && net.ids.every((id) => ids.has(id));
    const strip = whole ? net.region.outer : roadStripRing(e, settings, sharpFor?.(e), trimFor?.(e));
    return { id: e.id, rings: [strip, ...(row?.band ? [row.band] : [])], ...(whole ? { holes: net.region.holes } : {}) };
  }
  const lot = roadNet?.parkTrims?.get(e.id)?.lot;   // a parking field that traces a road is highlighted on that traced edge
  if (Array.isArray(lot) && lot.length && !e.points) {
    return { id: e.id, rings: lot.map((r) => r.map((q) => { const o = rot2(q.x - e.w / 2, q.y - e.h / 2, e.rot || 0); return { x: e.cx + o.x, y: e.cy + o.y }; })) };
  }
  const cut = pavingOutlineOf(e, els);              // paving is traced AROUND a bump-out (constraint #69)
  return { id: e.id, rings: cut ? cut.rings : [e.points || elCorners(e)] };
}

/**
 * The site pieces behind a selection: `{ live, held }`, each a list of shapes.
 * @param refs   the selection, `{ kind, id }`; non-elements are ignored
 * @param ctx    { els, settings, roadNet, sharpFor, trimFor, isHidden(el), alone } — `alone` (one thing selected) keeps the
 *               highlight on that one piece, because its drag points sit on its own corners.
 */
export function siteShapes(refs, ctx) {
  const els = ctx.els || [], byId = new Map(els.map((e) => [e.id, e])), kids = new Map();
  for (const e of els) if (e.attachedTo) kids.set(e.attachedTo, [...(kids.get(e.attachedTo) || []), e]);
  const live = new Map(), held = new Map();
  for (const ref of refs || []) {
    const el = ref && ref.kind === "el" ? byId.get(ref.id) : null;
    if (!el) continue;
    const into = elHeld(el, byId) ? held : live;
    for (const e of ctx.alone ? [el] : [el, ...(kids.get(el.id) || [])]) if (!ctx.isHidden?.(e)) into.set(e.id, e);
  }
  for (const id of live.keys()) held.delete(id);
  const ids = new Set([...live.keys(), ...held.keys()]);
  const build = (m) => [...m.values()].map((e) => elShape(e, ctx, ids)).filter((s) => s.rings.some(okRing));
  return { live: build(live), held: build(held) };
}

/** The ids of the pieces too small to see at this zoom — the ONLY thing about the site outline the zoom can change, so a
 *  caller keys on this short string, never on the zoom itself. */
export const smallIds = (shapes, ppf) => (shapes || []).filter((s) => spanFt(s.rings.filter(okRing).map(toPath)) * ppf < SMALL_PX).map((s) => s.id).join(",");

/** One path (feet) round all of `shapes`, with touching pieces joined. `padFt` is added round the ids in `small`. */
export function siteOutline(shapes, { small = "", padFt = 0 } = {}) {
  const tiny = new Set(small ? small.split(",") : []);
  const all = (shapes || []).flatMap((s) => { const p = ringPaths(s); return tiny.has(String(s.id)) && padFt > 0 ? offset(union(p), padFt) : p; });
  if (!all.length) return "";
  if (shapes.length === 1) return toD(union(all));
  const miter = { join: JoinType.jtMiter };
  return toD(offset(union(offset(union(all), JOIN_FT, miter)), -JOIN_FT, miter));
}

/* ---------- lines, measurements, text boxes, easements, clouds, lots ---------- */

const ellipseRing = (m) => Array.from({ length: 48 }, (_, i) => {
  const t = (i / 48) * 2 * Math.PI, o = rot2((m.w / 2) * Math.cos(t), (m.h / 2) * Math.sin(t), m.rot || 0);
  return { x: m.cx + o.x, y: m.cy + o.y };
});
const circle = (c, r) => Array.from({ length: 24 }, (_, i) => ({ x: c.x + r * Math.cos((i / 12) * Math.PI), y: c.y + r * Math.sin((i / 12) * Math.PI) }));

function markupShape(m, ppf) {
  const base = selectionRingFeet(m, "markup");
  if (!base) return null;
  const gap = ((m.weight || 2) / 2 + SEL_OUTLINE_GAP_PX) / ppf;   // just outside its own coloured line, so that line stays visible (B848720)
  if (m.kind === "cloud") return { rings: [cloudScallopRing(base.pts, cloudArcPx(m.arcFt, ppf) / ppf)], grow: gap };
  if (m.kind === "ellipse") return { rings: [ellipseRing(m)], grow: gap };
  if (MK_BOX_KINDS.includes(m.kind)) return { rings: [base.pts], grow: SEL_OUTLINE_GAP_PX / ppf, square: true };
  if (m.kind === "easement") return { rings: [base.pts] };
  return base.closed ? { rings: [base.pts], grow: gap } : { lines: [base.pts], halfPx: (m.weight || 2) / 2 };
}

function calloutShape(c, ppf) {
  if (!c.box || !Number.isFinite(c.box.x) || !Number.isFinite(c.box.y)) return null;
  const { w: wPx, h: hPx } = calloutLayout(c, calloutStyle(c), ppf), w = wPx / ppf, h = hPx / ppf, rot = c.rot || 0;
  const at = (x, y) => { const o = rot2(x, y, rot); return { x: c.box.x + o.x, y: c.box.y + o.y }; };
  const tips = c.noLeader ? [] : Array.isArray(c.tips) ? c.tips : c.tip ? [c.tip] : [];
  const bends = Array.isArray(c.elbows) ? c.elbows : c.elbow ? [c.elbow] : [];
  const lines = tips.map((tp, i) => {
    const near = nearestRectPerimeterPoint({ x: -w / 2, y: -h / 2, w, h }, rot2(tp.x - c.box.x, tp.y - c.box.y, -rot));
    return [at(near.x, near.y), ...(bends[i] ? [bends[i]] : []), tp];
  });
  return { rings: [[at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)]], lines, halfPx: 0.75 };
}

function measureShape(m, tag, ppf) {
  const own = selectionRingFeet(m, "measure");
  const chip = tag ? (() => { const w = (tag.w / 2 + TAG_PAD_PX) / ppf, h = (tag.h / 2 + TAG_PAD_PX) / ppf, { x, y } = tag; return [{ x: x - w, y: y - h }, { x: x + w, y: y - h }, { x: x + w, y: y + h }, { x: x - w, y: y + h }]; })() : null;
  if (!own) return { rings: [...(m.pts || []).map((p) => circle(p, 11 / ppf)), ...(chip ? [chip] : [])] };   // a Count: a ring round each number
  // Its own line and number are painted ABOVE the highlight, so the highlight stands just clear of them.
  const area = own.closed ? offset([solid(own.pts)], SEL_OUTLINE_GAP_PX / ppf, { join: JoinType.jtMiter }).map(fromPath) : [];
  return { rings: [...area, ...(chip ? [chip] : [])], lines: own.closed ? [] : [own.pts], halfPx: 1 };
}

/** A closed drawn shape, an easement or an area measurement with no visible fill and no hatch. */
const isHollow = (o, kind) => {
  if (kind === "measure") return o.mode === "area" && !measureGrabsInterior(o);
  if (kind !== "markup") return false;
  if (o.kind === "easement") return !grabsWholeBody(easementStyle(o));
  if (o.kind === "encumbrance") return !grabsWholeBody(encumbranceStyle(o));
  return ["cloud", "polygon", ...MK_BOX_KINDS].includes(o.kind) && !grabsWholeBody(o);
};

/**
 * Everything in the selection that is not a site piece, at one zoom.
 * @param ctx  { markups, measures, callouts, parcels, ppf, tags } — `tags` maps a measurement id to its drawn number's box,
 *             `{ x, y (feet, centre), w, h (screen) }`.
 * @returns [{ id, kind, held, thin, hollow, rings?, lines?, halfPx?, grow?, square? }] in feet
 */
export function itemShapes(refs, { markups, measures, callouts, parcels, ppf, tags }) {
  const index = (a) => new Map((a || []).map((o) => [o.id, o]));
  const maps = { markup: index(markups), measure: index(measures), callout: index(callouts), parcel: index(parcels) };
  const out = [];
  for (const ref of refs || []) {
    const o = ref && maps[ref.kind]?.get(ref.id);
    if (!o) continue;
    const s = ref.kind === "markup" ? markupShape(o, ppf) : ref.kind === "callout" ? calloutShape(o, ppf)
      : ref.kind === "measure" ? measureShape(o, tags?.get(o.id), ppf) : { rings: [o.points] };
    if (s) out.push({ id: o.id, kind: ref.kind, held: !!o.locked, thin: !!(s.lines && s.lines.length), hollow: isHollow(o, ref.kind), ...s });
  }
  return out;
}

/** One item's path (feet) at `ppf`. */
export function itemOutline(s, ppf) {
  const arc = { arcFt: 0.2 / ppf };
  let p = (s.rings || []).filter(okRing).map(solid);
  if (s.grow > 0 && p.length) p = offset(union(p), s.grow, s.square ? { join: JoinType.jtMiter } : arc);
  const lines = (s.lines || []).filter(okLine).map(toPath);
  if (lines.length) p = p.concat(offset(lines, ((s.halfPx || 1) + LINE_PAD_PX) / ppf, { ...arc, end: EndType.etOpenRound }));
  if (!p.length) return "";
  p = union(p);
  return toD(!lines.length && spanFt(p) * ppf < SMALL_PX ? offset(p, LINE_PAD_PX / ppf, arc) : p);
}

/* ---------- the tint steps aside while a colour is being changed ---------- */
const PAINT = ["fill", "stroke", "color", "fillOpacity", "strokeOpacity", "opacity", "style", "hatch", "pattern"];

/** A signature of the picked things' own colours. When it changes under an unchanged selection, someone is recolouring
 *  them, and the blue tint must not sit on top of the colour being chosen (constraint #71). */
export function paintSignature(refs, { els, markups, measures, callouts, parcels }) {
  const maps = Object.fromEntries(Object.entries({ el: els, markup: markups, measure: measures, callout: callouts, parcel: parcels }).map(([k, a]) => [k, new Map((a || []).map((o) => [o.id, o]))]));
  return (refs || []).map((r) => { const o = maps[r.kind]?.get(r.id); return o ? JSON.stringify(PAINT.map((k) => o[k] ?? null)) : ""; }).join("|");
}

/** "12 selected", "12 selected · 3 locked". */
export function selectionCountText(refs, { els, markups, measures, callouts, parcels }) {
  const byId = new Map((els || []).map((e) => [e.id, e]));
  const locked = new Set([...(markups || []), ...(measures || []), ...(callouts || []), ...(parcels || [])].filter((o) => o.locked).map((o) => o.id));
  const n = (refs || []).length, k = (refs || []).filter((r) => (r.kind === "el" ? elHeld(byId.get(r.id), byId) : locked.has(r.id))).length;
  return `${n} selected${k ? ` · ${k} locked` : ""}`;
}
