/* selectionHighlight — WHAT IS PICKED, AS SHAPES (constraint #84: owner 2026-12-22 "Ship blue tint", 2026-12-29 "Points only").
 *
 * Everything selected wears small square POINTS on its corners and along its long sides, and no outline. Anything with an
 * inside also turns light blue. This file answers the geometry half, in plan FEET; `components/SelectionHighlight.jsx` paints it.
 *
 *   · Site pieces (building, truck court, trailer rows, parking, road, pond, sidewalk…) that touch read as ONE shape: grow a
 *     hair, join, shrink back (`siteOutline`). A road is its real pavement edge, never its centreline (the "skeleton").
 *   · Lines, measurements, clouds, easements, text boxes keep their own shape (`itemShapes`). The points sit ON the item's own
 *     line, so how big a selection looks never depends on how heavy that line is or how far in the view is.
 *   · A building brings everything attached to it, because that is what moves. A court picked on its own is just the court.
 *   · A drawn shape with nothing inside it (no fill, no hatch) gets its points and no tint (`hollow`): tinting it reads as a
 *     fill nobody gave it (owner, 2026-12-22). Same "is there anything inside" answer as clicking it (constraint #61).
 *   · Locked things are kept apart (`held`), so they can be drawn as "stays put" (grey points) instead of "comes along".
 *
 * The site outline does not depend on the zoom, so a pan or a zoom never rebuilds it (VIEW-INDEPENDENT-ONCE). Only the points
 * (their spacing is a screen distance) and the items' tints (text and line weights have a screen size) follow the zoom.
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
import { deedTrace } from "./deedGap.js";
import { grabsWholeBody } from "./markupPick.js";
import { measureGrabsInterior } from "./measureHit.js";
import { cloudArcPx, cloudScallopRing } from "./cloudGeometry.js";
import { MK_BOX_KINDS, strokeZoom } from "./plannerConstants.js";

const SCALE = 100;            // clipper works in whole numbers: hundredths of a foot
const JOIN_FT = 1;            // two site pieces this close (each side) read as touching
const TAG_PAD_PX = 3;         // room between a measurement's number and the tint round it
const POINT_EVERY_PX = 140;   // a side longer than this on screen gets points along it
const POINT_MIN_PX = 26;      // two points of one shape never sit closer than this
const COUNT_HALF_PX = 12;     // the square round each number of a Count
const CORNER_TURN = 0.3;      // radians: a sharper turn than this is a corner, a gentler one is a curve
const { ClipType, PolyType, PolyFillType, JoinType, EndType, Clipper, ClipperOffset } = ClipperLib;

const okRing = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
const toPath = (r) => r.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const solid = (r) => { const p = toPath(r); if (!Clipper.Orientation(p)) p.reverse(); return p; };
const union = (paths) => {
  const c = new Clipper(), out = [];
  c.AddPaths(paths, PolyType.ptSubject, true);
  c.Execute(ClipType.ctUnion, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
};
const offset = (paths, ft, { join = JoinType.jtRound, arcFt = 0.25 } = {}) => {
  const o = new ClipperOffset(2, Math.max(1, arcFt * SCALE)), out = [];
  o.AddPaths(paths, join, EndType.etClosedPolygon);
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
const toD = (paths) => paths.map((p) => `M${p.map((q) => `${q.X / SCALE} ${q.Y / SCALE}`).join("L")}Z`).join("");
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

/** One path (feet) round all of `shapes`, with touching pieces joined. */
export function siteOutline(shapes) {
  const all = (shapes || []).flatMap(ringPaths);
  if (!all.length) return "";
  if (shapes.length === 1) return toD(union(all));
  const miter = { join: JoinType.jtMiter };
  return toD(offset(union(offset(union(all), JOIN_FT, miter)), -JOIN_FT, miter));
}

/** The loops of a `siteOutline` path, as closed lines for `selectionPoints`. */
export const outlineLoops = (d) => (d || "").split("Z").filter(Boolean)
  .map((s) => ({ closed: true, pts: s.slice(1).split("L").map((q) => { const [x, y] = q.split(" "); return { x: +x, y: +y }; }) }));

/* ---------- lines, measurements, text boxes, easements, clouds, lots ---------- */

const ellipseRing = (m) => Array.from({ length: 48 }, (_, i) => {
  const t = (i / 48) * 2 * Math.PI, o = rot2((m.w / 2) * Math.cos(t), (m.h / 2) * Math.sin(t), m.rot || 0);
  return { x: m.cx + o.x, y: m.cy + o.y };
});
const square = (c, hx, hy = hx) => [{ x: c.x - hx, y: c.y - hy }, { x: c.x + hx, y: c.y - hy }, { x: c.x + hx, y: c.y + hy }, { x: c.x - hx, y: c.y + hy }];

/* Each kind's shape is `{ lines, tint, grow? }`: `lines` = what the points sit on, `{ pts, closed, ends? }` (`ends`: corners
 * only, nothing along the sides); `tint` = the rings that turn blue, grown by `grow` feet to take in the item's own line. */
function markupShape(m, ppf) {
  const base = selectionRingFeet(m, "markup");
  if (!base) return null;
  const zk = ppf / 0.35, w = m.kind === "easement" ? 1.8 : m.weight ?? 2;
  const grow = strokeZoom(w, zk) / 2 / ppf;                // the line as it is really drawn at this zoom, not its typed weight
  // A deed's boundary and an easement are closed, though their style options are an open line's.
  if (m.kind === "encumbrance") { const { ring } = deedTrace(m); return { lines: [{ pts: ring, closed: true }], tint: [ring], grow }; }
  if (m.kind === "ellipse") { const r = ellipseRing(m); return { lines: [{ pts: r, closed: true }], tint: [r], grow }; }
  if (m.kind === "cloud") {                                 // scallops counted in screen size, exactly as the drawing counts them
    const px = cloudScallopRing(base.pts.map((p) => ({ x: p.x * ppf, y: p.y * ppf })), cloudArcPx(m.arcFt, ppf));
    return { lines: [{ pts: base.pts, closed: true }], tint: [px.map((p) => ({ x: p.x / ppf, y: p.y / ppf }))], grow };
  }
  const closed = base.closed || m.kind === "easement";
  return { lines: [{ pts: base.pts, closed }], tint: closed ? [base.pts] : [], grow, miter: true };
}

function calloutShape(c, ppf) {
  if (!c.box || !Number.isFinite(c.box.x) || !Number.isFinite(c.box.y)) return null;
  const { w: wPx, h: hPx } = calloutLayout(c, calloutStyle(c), ppf), w = wPx / ppf, h = hPx / ppf, rot = c.rot || 0;
  const at = (x, y) => { const o = rot2(x, y, rot); return { x: c.box.x + o.x, y: c.box.y + o.y }; };
  const tips = c.noLeader ? [] : Array.isArray(c.tips) ? c.tips : c.tip ? [c.tip] : [];
  const bends = Array.isArray(c.elbows) ? c.elbows : c.elbow ? [c.elbow] : [];
  const box = [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)];
  const arrows = tips.map((tp, i) => {
    const near = nearestRectPerimeterPoint({ x: -w / 2, y: -h / 2, w, h }, rot2(tp.x - c.box.x, tp.y - c.box.y, -rot));
    return { pts: [...(bends[i] ? [bends[i]] : [at(near.x, near.y)]), tp].reverse(), closed: false };   // the arrowhead first, so it always has its point
  });
  return { lines: [{ pts: box, closed: true }, ...arrows], tint: [box] };
}

function measureShape(m, tag, ppf) {
  const own = selectionRingFeet(m, "measure");
  const chip = tag ? [square(tag, (tag.w / 2 + TAG_PAD_PX) / ppf, (tag.h / 2 + TAG_PAD_PX) / ppf)] : [];
  if (!own) {                                               // a Count: four points round each number
    const boxes = (m.pts || []).map((p) => square(p, COUNT_HALF_PX / ppf));
    return { lines: boxes.map((pts) => ({ pts, closed: true, ends: true, min: COUNT_HALF_PX })), tint: [...boxes, ...chip] };
  }
  // Corners only: its side lengths are written along the sides.
  return { lines: [{ pts: own.pts, closed: own.closed, ends: true }], tint: [...(own.closed ? [own.pts] : []), ...chip] };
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
 * @returns [{ id, kind, held, hollow, lines, tint, grow?, miter? }] in feet
 */
export function itemShapes(refs, { markups, measures, callouts, parcels, ppf, tags }) {
  const index = (a) => new Map((a || []).map((o) => [o.id, o]));
  const maps = { markup: index(markups), measure: index(measures), callout: index(callouts), parcel: index(parcels) };
  const out = [];
  for (const ref of refs || []) {
    const o = ref && maps[ref.kind]?.get(ref.id);
    if (!o) continue;
    const s = ref.kind === "markup" ? markupShape(o, ppf) : ref.kind === "callout" ? calloutShape(o, ppf)
      : ref.kind === "measure" ? measureShape(o, tags?.get(o.id), ppf) : { lines: [{ pts: o.points, closed: true }], tint: [o.points] };
    if (s) out.push({ id: o.id, kind: ref.kind, held: !!o.locked, hollow: isHollow(o, ref.kind), ...s });
  }
  return out;
}

/** The path (feet) of one item that turns blue: "" for an open line, a locked thing, or a shape with nothing inside it. */
export function itemTint(s, ppf) {
  if (s.held || s.hollow) return "";
  let p = s.tint.filter(okRing).map(solid);
  if (!p.length) return "";
  p = union(p);
  return toD(s.grow > 0 ? offset(p, s.grow, s.miter ? { join: JoinType.jtMiter } : { arcFt: 0.2 / ppf }) : p);
}

/* ---------- the points ---------- */

const turnAt = (a, p, b) => { const t = Math.abs(Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x)); return Math.min(t, 2 * Math.PI - t); };

/**
 * Where the points of `lines` go, in feet: every corner and open end, then evenly along whatever lies between two corners
 * (a curve counts as one side). A side is halved, quartered…, so zooming in ADDS points between the ones already there and
 * never slides them. No two points of one line sit closer than POINT_MIN_PX, corners winning; every line gets at least one.
 * @param within optional `{ minX, minY, maxX, maxY }` (feet): points outside it are left out, so a deep zoom stays cheap.
 */
export function selectionPoints(lines, ppf, within = null) {
  const out = [];
  for (const line of lines || []) {
    const pts = (line.pts || []).filter((p, i, a) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && !(i && a[i - 1] && p.x === a[i - 1].x && p.y === a[i - 1].y));
    if (line.closed && pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts.pop();
    if (!pts.length) continue;
    const n = pts.length, min = (line.min ?? POINT_MIN_PX) / ppf, cells = new Map(), cell = (v) => Math.floor(v / min);
    const add = (p) => {
      if (within && (p.x < within.minX || p.x > within.maxX || p.y < within.minY || p.y > within.maxY)) return;
      const cx = cell(p.x), cy = cell(p.y);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of cells.get(`${cx + i},${cy + j}`) || []) if (Math.hypot(p.x - q.x, p.y - q.y) < min) return;
      const k = `${cx},${cy}`;
      cells.set(k, [...(cells.get(k) || []), p]); out.push(p);
    };
    const corner = pts.map((p, i) => (!line.closed && (i === 0 || i === n - 1)) || (n > 2 && turnAt(pts[(i + n - 1) % n], p, pts[(i + 1) % n]) >= CORNER_TURN));
    let stops = corner.flatMap((c, i) => (c ? [i] : []));
    const round = !stops.length;                            // a circle or an oval: no corners at all
    if (round) stops = [0];
    if (!line.closed) { add(pts[0]); add(pts[n - 1]); }     // both ends of a line before anything between them
    stops.forEach((i) => add(pts[i]));
    if (line.ends || n < 2) continue;
    stops.forEach((from, s) => {
      const last = s === stops.length - 1;
      if (last && !line.closed) return;
      const to = last ? stops[0] + n : stops[s + 1], run = [];
      for (let i = from; i <= to; i++) run.push(pts[i % n]);
      const at = [0];
      for (let i = 1; i < run.length; i++) at.push(at[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y));
      const total = at[at.length - 1];
      const parts = 2 ** Math.max(round ? 3 : 0, Math.ceil(Math.log2(Math.max(1e-9, (total * ppf) / POINT_EVERY_PX))));
      for (let k = 1, i = 1; k < parts; k++) {
        const d = (total * k) / parts;
        while (i < at.length - 1 && at[i] < d) i++;
        const f = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
        add({ x: run[i - 1].x + (run[i].x - run[i - 1].x) * f, y: run[i - 1].y + (run[i].y - run[i - 1].y) * f });
      }
    });
  }
  return out;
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
