/* lib/lotShape.js — A CAR LOT SHAPED BY ITS OWN POINTS (owner pick B, 2026-12-29: "Drag points, rows stay square").
 *
 * The lot stays the rectangle it always was (cx, cy, w, h, rot): that is what the rows, the building it is attached to, resize, rotate, copy and every heal work on.
 * Its outline is an extra, `el.cfg.shape = { pts: [{x, y}], w, h }`: points in the lot's OWN feet (origin at its top-left corner, x along the rows), measured when
 * the lot was `w` × `h`. A lot whose size later changes (typed, dragged, the building it follows, one more row) carries its outline along in proportion, whatever
 * code changed the size. A shape with no `w` / `h` is one piece of a SPLIT lot (lib/parkStack.js): its points are the whole lot's, never stretched.
 *
 * No `cfg.shape` ⇒ nothing here runs and the lot is laid out exactly as before. What the outline does to the stalls is lib/parkingRoadTrim.js's: the ground outside
 * a slanted side is kept clear the way a road's is, so the drive along the edge, the islands, the setback, the count, the Yield and both PDFs need no second answer.
 * Pure leaf: no React, no DOM, no Clipper. Tests: test/lotShape.test.js. */
import { distToSegment, pointInRing, ringArea } from "./ringMath.js";

const TOL = 0.6;                       // a point this close to the rectangle's side is on it
const r2 = (v) => Math.round(v * 100) / 100;
const okPt = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const isLot = (el) => !!el && el.type === "parking" && !el.points && el.w > 0 && el.h > 0;


/** the lot's outline in its own feet, at its present size; null for a plain rectangle */
export function lotShapeOf(el) {
  const s = isLot(el) && el.cfg && el.cfg.shape;
  if (!s || !Array.isArray(s.pts) || s.pts.length < 3 || !s.pts.every(okPt)) return null;
  const kx = s.w > 0 ? el.w / s.w : 1, ky = s.h > 0 ? el.h / s.h : 1;
  return s.pts.map((p) => ({ x: p.x * kx, y: p.y * ky }));
}
/** is this one piece of a split lot, carrying the whole lot's outline? */
export const isShapePiece = (el) => { const s = el && el.cfg && el.cfg.shape; return !!s && !(s.w > 0); };

export const toWorld = (el, p) => { const r = ((el.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), x = p.x - el.w / 2, y = p.y - el.h / 2; return { x: el.cx + x * c - y * s, y: el.cy + x * s + y * c }; };
export const toLocal = (el, p) => { const r = ((el.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), x = p.x - el.cx, y = p.y - el.cy; return { x: c * x + s * y + el.w / 2, y: -s * x + c * y + el.h / 2 }; };
export const rectPts = (el) => [{ x: 0, y: 0 }, { x: el.w, y: 0 }, { x: el.w, y: el.h }, { x: 0, y: el.h }];
/** the outline when it really departs from the rectangle, else null: a lot whose points still sit on its four corners is laid out as the plain rectangle it is */
export const slantOf = (el) => { const s = lotShapeOf(el); return s && freeSides(s, el.w, el.h).some(Boolean) ? s : null; };
/** the outline on the plan (world feet): of a shaped lot (`lotRing`), or the points being edited even while they are still a rectangle (`editRing`) */
export const lotRing = (el) => { const s = slantOf(el); return s && s.map((p) => toWorld(el, p)); };
export const editRing = (el) => { const s = lotShapeOf(el); return s && s.map((p) => toWorld(el, p)); };
/** the ground a shaped lot covers (world feet), null for a plain rectangle: its outline, cut to its own rectangle when it is one piece of a split lot */
export function groundRing(el) {
  let s = slantOf(el);
  if (s && isShapePiece(el)) for (const [k, v, up] of [["x", 0, 1], ["x", el.w, -1], ["y", 0, 1], ["y", el.h, -1]]) {
    const out = [], inside = (p) => (p[k] - v) * up >= 0;
    s.forEach((a, i) => { const b = s[(i + 1) % s.length]; if (inside(a)) out.push(a); if (inside(a) !== inside(b)) { const t = (v - a[k]) / (b[k] - a[k]); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } });
    s = out;
  }
  return s && s.length >= 3 ? s.map((p) => toWorld(el, p)) : null;
}
/** ground inside the lot's outline, SF */
export const lotAreaOf = (el) => { const s = lotShapeOf(el); return s ? ringArea(s) : el.w * el.h; };

/** 0 inside, else the distance to the outline */
export const distOutside = (p, ring) => (pointInRing(p, ring) ? 0 : Math.min(...ring.map((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]))));

const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const segsTouch = (a, b, c, d) => {
  if (Math.min(distToSegment(a, c, d), distToSegment(b, c, d), distToSegment(c, a, b), distToSegment(d, a, b)) < 0.05) return true;
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
};
/** can this outline be a lot? (its edges never cross or touch, no point sits on its neighbour, and there is some ground in it) */
export function shapeOk(pts) {
  const n = pts ? pts.length : 0;
  if (n < 3 || !pts.every(okPt) || ringArea(pts) < 100) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], c = pts[(i + 2) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return false;
    if (n > 3 && distToSegment(c, a, b) < 0.05) return false;           // the next edge doubles straight back over this one
    for (let j = i + 2; j < n; j++) { if ((j + 1) % n === i) continue; if (segsTouch(a, b, pts[j], pts[(j + 1) % n])) return false; }
  }
  return true;
}

/** which sides of the outline are free, i.e. do not lie along a side of the w × h rectangle → [bool] per edge */
export function freeSides(pts, w, h) {
  const both = (a, b, k, v) => Math.abs(a[k] - v) < TOL && Math.abs(b[k] - v) < TOL;
  return pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return !(both(a, b, "x", 0) || both(a, b, "x", w) || both(a, b, "y", 0) || both(a, b, "y", h)); });
}

/** the lot with a new outline (own feet): its rectangle is refitted to it, and an outline that is just that rectangle again is no outline at all */
export function withLotShape(el, pts) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = r2(x1 - x0), h = r2(y1 - y0), c = toWorld(el, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  const moved = pts.map((p) => ({ x: r2(p.x - x0), y: r2(p.y - y0) }));
  const { shape: _old, ...cfg } = el.cfg || {};
  const same = Math.abs(x0) < 0.005 && Math.abs(y0) < 0.005 && Math.abs(w - el.w) < 0.005 && Math.abs(h - el.h) < 0.005;
  const box = same ? {} : { cx: c.x, cy: c.y, w, h };
  const plain = moved.length === 4 && !freeSides(moved, w, h).some(Boolean);
  return { ...el, ...box, cfg: plain ? cfg : { ...cfg, shape: { pts: moved, w: same ? el.w : w, h: same ? el.h : h } } };
}
/** the same outline with its rows starting `ft` in from the side they hang from (0 = right at it, as a plain lot's do) */
export function withRowsAt(el, ft) {
  if (!el.cfg || !el.cfg.shape) return el;
  const { rows: _r, ...shape } = el.cfg.shape;
  return { ...el, cfg: { ...el.cfg, shape: ft > 0.05 ? { ...shape, rows: r2(ft) } : shape } };
}
/** ready to edit: a plain rectangle gets its four corners as points */
export const withStartShape = (el) => (lotShapeOf(el) ? el : { ...el, cfg: { ...(el.cfg || {}), shape: { pts: rectPts(el), w: el.w, h: el.h } } });
export function withoutLotShape(el) {
  if (!el || !el.cfg || !el.cfg.shape) return el;
  const { shape: _s, ...cfg } = el.cfg;
  return { ...el, cfg };
}
/** the outline handed to one piece of a split lot, whose top-left corner sits at (dx, dy) in the whole lot's feet; and back again */
export const shapeForPiece = (pts, dx, dy) => ({ pts: pts.map((p) => ({ x: r2(p.x - dx), y: r2(p.y - dy) })) });

/** the way a dragged point lands: on the same line as a neighbour when it is nearly there, so a square corner stays square */
export function squareUp(p, pts, i, tol) {
  const n = pts.length, near = [pts[(i - 1 + n) % n], pts[(i + 1) % n]], q = { ...p };
  for (const k of ["x", "y"]) { const hit = near.map((a) => a[k]).filter((v) => Math.abs(v - p[k]) <= tol).sort((a, b) => Math.abs(a - p[k]) - Math.abs(b - p[k]))[0]; if (hit != null) q[k] = hit; }
  return q;
}

/** the depths (own feet) at which one more row, or the drive in front of it, just fits: a point dragged to about there lands exactly there, so a row is not lost to a few inches */
export function rowLines(el, s) {
  const d = +s.stallDepth, a = +s.aisle, at = (el.cfg && el.cfg.shape && el.cfg.shape.rows) || 0;
  if (!(d > 0) || !(a >= 0) || (+s.parkAngle || 90) !== 90) return [];
  const out = [at];
  for (let y = at; y < el.h + 2 * d + a; y += 2 * d + a) out.push(y + d, y + d + a, y + 2 * d + a);
  return s.flipDepth ? out.map((y) => el.h - y) : out;
}
/** where a reshaped lot's drawn outline is not the edge of its paving → [{ pts, road }]: stretches of `ring` that stand off `paved` (the laid-out lot's own edge, world rings), `road` = a street's setback holds it (`held` = the outline
 *  less the streets), otherwise ground no row needs */
export function idleEdges(ring, held, paved, step = 4, tol = 1.5) {
  const off = (p, rings) => Math.min(...rings.map((r) => Math.min(...r.map((a, i) => distToSegment(p, a, r[(i + 1) % r.length])))));
  const out = [], at = [];
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)); for (let k = 0; k < n; k++) at.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }); });
  let cur = null;
  for (const p of [...at, at[0]]) {
    const kind = held && off(p, [held]) > tol ? "road" : off(p, paved) > tol ? "lawn" : null;
    if (!kind) { cur = null; continue; }
    if (!cur || cur.kind !== kind) { const last = cur && cur.pts[cur.pts.length - 1]; out.push(cur = { kind, road: kind === "road", pts: last ? [last] : [] }); }
    cur.pts.push(p);
  }
  return out.filter((r) => r.pts.length > 2).map(({ pts, road }) => ({ pts, road }));
}

/** A free-drawn outline as a lot whose rows run along its longest side. `base` carries id, colours and cfg. */
export function lotFromRing(ring, base) {
  let best = 0, rot = 0;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], L = Math.hypot(b.x - a.x, b.y - a.y); if (L > best + 0.01) { best = L; rot = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI; } });
  rot = ((rot % 180) + 180) % 180;                                       // which way along the side it was drawn does not matter …
  rot = r2(rot > 90 ? rot + 180 : rot) % 360;                            // … and the lot's top stays up
  const { points: _p, ...rest } = base, seed = { ...rest, type: "parking", cx: 0, cy: 0, w: 1, h: 1, rot };
  return withLotShape(seed, ring.map((p) => toLocal(seed, p)));
}
