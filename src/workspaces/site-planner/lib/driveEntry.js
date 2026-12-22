/* PROTOTYPE (mockup only, never merged): how a road ENTERS a car lot, the way a civil dimension plan draws it.
 * deriveEntries(els, settings, mode) returns els with each road that ends on a car field re-shaped at that end; nothing is stored in the app. */
import { driveJunctionsOf } from "./roadJunctions.js";
import { rectFrame, stallLayoutOf, aislesOf } from "./parkingApproach.js";
import { roadCornerRadii } from "./roadGeometry.js";
import { roadDefaultRadius } from "./siteGeometry.js";
import ClipperLib from "clipper-lib";

const HOLD = 6, R_TARGET = 45, SKEW_OK = 5, CORNER = 15, NOSE = 10, MIN_ISL = 8;
const hyp = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const curbOf = (r) => (Number.isFinite(r.curb) ? r.curb : 0.5);

/** the width profile: travel half-width at distance s from the lot's face */
export function halfAt(a, hw, s) {
  if (!a) return hw;
  const t = (s - a.hold) / a.len, w = Math.min(0.3, 9 / a.len);                       // a straight taper with its two ends eased
  const G = (x) => (x <= 0 ? 0 : x >= 1 ? x - 0.5 : (x * x) / 2), k = (G(t + w) - G(t - w)) / (2 * w);
  return a.hwIn + (hw - a.hwIn) * k;
}
function resample(dense, L, step = 1.5) {        // points from the START of dense out to arc length L, with averaged headings
  const out = []; let acc = 0;
  for (let i = 0; i + 1 < dense.length && acc < L; i++) {
    const a = dense[i], b = dense[i + 1], d = hyp(a, b); if (d < 1e-6) continue;
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 0; k < n; k++) { const s = acc + (d * k) / n; if (s > L) break; out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, s }); }
    acc += d;
  }
  out.forEach((p, i) => { const q0 = out[Math.max(0, i - 1)], q1 = out[Math.min(out.length - 1, i + 1)], l = hyp(q0, q1) || 1; p.nx = -(q1.y - q0.y) / l; p.ny = (q1.x - q0.x) / l; });
  return out;
}
// the app's curves are short chords; average them out so the curb reads as one curve (both ends stay put)
function smooth(p, m = 9) {
  const q = p.map((c, i) => { const k = Math.min(m, i, p.length - 1 - i); let x = 0, y = 0; for (let j = i - k; j <= i + k; j++) { x += p[j].x; y += p[j].y; } return { x: x / (2 * k + 1), y: y / (2 * k + 1), s: c.s }; });
  q.forEach((c, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = hyp(a, b) || 1; c.nx = -(b.y - a.y) / l; c.ny = (b.x - a.x) / l; });
  return q;
}
/** both edges (left,right of travel from the lot outward) of the tapered end + the rest of the centreline */
export function entryEnd(denseIn, el, extra) {
  const a = el._entry; if (!a) return null;
  const dense = a.end === "s" ? denseIn : denseIn.slice().reverse();
  const hw = (+el.travelW || 0) / 2, tot = dense.reduce((q, p, i) => q + (i ? hyp(p, dense[i - 1]) : 0), 0), L = Math.max(a.hold + a.len + 3, tot - 80), pts = smooth(resample(dense, L));
  if (pts.length < 3) return null;
  const edge = (sg) => pts.map((p) => { const h = halfAt(a, hw, p.s) + extra; return { x: p.x + sg * p.nx * h, y: p.y + sg * p.ny * h }; });
  let acc = 0; const rest = [];
  const last = pts[pts.length - 1];
  for (let i = 0; i < dense.length; i++) { if (i) acc += hyp(dense[i], dense[i - 1]); if (acc > last.s + 0.05) rest.push(dense[i]); }
  return { left: edge(1), right: edge(-1), body: [{ x: pts[pts.length - 2].x, y: pts[pts.length - 2].y }, { x: last.x, y: last.y }, ...rest], flip: a.end !== "s" };
}
const SC = 100, P = (r) => { const q = r.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) })); return ClipperLib.Clipper.Orientation(q) ? q : q.reverse(); };
export function unionRing(rings) {
  const c = new ClipperLib.Clipper(); c.AddPaths(rings.map(P), ClipperLib.PolyType.ptSubject, true);
  const s = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, s, 1, 1);
  const b = s.sort((x, y) => Math.abs(ClipperLib.Clipper.Area(y)) - Math.abs(ClipperLib.Clipper.Area(x)))[0];
  return b.map((q) => ({ x: q.X / SC, y: q.Y / SC }));
}

/** the shape of ONE end. mode: "aisle" (narrow to the aisle) | "road" (keep the road's width) */
function shapeEnd(S, dj, T, settings, trim, mode, els0 = true) {
  const f = rectFrame(T), L = stallLayoutOf(T, settings), aisles = aislesOf(L, T.h);
  const aisleW = +(T.cfg && T.cfg.aisle) || +settings.aisle || 24;
  const hwRoad = S.travelW / 2; let hwIn = mode === "aisle" ? aisleW / 2 : hwRoad;
  const J = f.toLocal(dj.junctionPt);
  const face = Math.abs(J.x) < 1 ? "x0" : Math.abs(J.x - T.w) < 1 ? "x1" : Math.abs(J.y) < 1 ? "y0" : "y1";
  const endFace = face[0] === "x";
  const n = face === "x0" ? { x: -1, y: 0 } : face === "x1" ? { x: 1, y: 0 } : face === "y0" ? { x: 0, y: -1 } : { x: 0, y: 1 };
  const onPave = (p) => { let c = false; for (const r of (trim ? trim.paved : [])) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  const inX = face === "x0" ? 3 : T.w - 3, inX2 = face === "x0" ? 14 : T.w - 14;
  // is the strip just inside the lot at height y open pavement that is NOT a stall (a cross aisle)?
  const cross = (y) => endFace && !!trim && onPave({ x: inX, y }) && onPave({ x: inX2, y }) && !L.bands.some((b, bi) => y > b.y && y < b.y + b.depth && !(trim.removed || []).some((r) => r.band === bi && inX2 > r.k * b.pitch && inX2 < (r.k + 1) * b.pitch));
  let at = { ...J }, aisle = null;
  if (endFace) {
    let best = null; aisles.forEach((a) => { const m = (a.y0 + a.y1) / 2, d = Math.abs(m - J.y); if (!best || d < best.d) best = { d, m, a }; });
    const free = [-1, 0, 1].every((k) => cross(J.y + k * (hwIn + CORNER)));      // lands on the cross aisle with room for both corners: stays put
    if (best && !(free && best.d > aisleW / 2 + 6)) { at.y = best.m; aisle = best.a; }
    if (mode === "road" && aisle && hwIn > aisleW / 2 && !(cross(aisle.y0 - 8) || cross(aisle.y1 + 8))) hwIn = aisleW / 2;   // rows on both sides of the aisle: nothing to spill into
    if (mode === "road" && aisle && hwIn > aisleW / 2) {                          // wider than the aisle: hold the curb on the island side, spill toward the cross aisle
      const lo = cross(aisle.y0 - 8), hi = cross(aisle.y1 + 8);
      if (lo && !hi) at.y = aisle.y1 - hwIn; else if (hi && !lo) at.y = aisle.y0 + hwIn;
    }
  } else {                                                                           // on a row: the opening sits centred on whole stalls, so both islands come out equal
    const b = L.bands.find((q) => (face === "y0" ? Math.abs(q.y) < 1 : Math.abs(q.y + q.depth - T.h) < 1)), pt = b ? b.pitch : 9;
    const K = Math.ceil((2 * hwIn + 2 * MIN_ISL) / pt - 1e-6), kL = Math.max(0, Math.min(Math.floor(T.w / pt) - K, Math.round(J.x / pt - K / 2)));
    at.x = (kL + K / 2) * pt;
  }
  const W = f.toWorld(at), o = f.toWorld({ x: at.x + n.x, y: at.y + n.y }), N = { x: o.x - W.x, y: o.y - W.y };
  // round only where there is pavement to turn into
  const turnR0 = (sgn) => { if (!endFace) return 0; const y = at.y + sgn * (hwIn + 6); return cross(y) && cross(at.y + sgn * (hwIn + CORNER)) ? CORNER : 0; };
  const loR = turnR0(-1), hiR = turnR0(1);
  const sq = loR || hiR ? CORNER + 2 : HOLD;                                            // a rounded corner needs its own length of straight curb first
  // re-aim: the last stretch runs square to the face, joined to the road's own line by one curve
  const atStart = dj.endIdx === 0, pts = atStart ? S.pts : S.pts.slice().reverse(), vtx = (S.vtx || []).slice(); if (!atStart) vtx.reverse();
  let k = 1; const depth = (p) => (p.x - W.x) * N.x + (p.y - W.y) * N.y;
  while (k < pts.length - 1 && depth(pts[k]) < 75) k++;
  const far = pts[k], v0 = { x: far.x - W.x, y: far.y - W.y }, l0 = Math.hypot(v0.x, v0.y);
  const skew = (Math.acos(Math.max(-1, Math.min(1, (v0.x * N.x + v0.y * N.y) / l0))) * 180) / Math.PI;
  let np, nv, turnR = null;
  const dW = { x: W.x - pts[0].x, y: W.y - pts[0].y }, slide = hyp(W, dj.junctionPt) >= 1.5;
  const sk0 = (() => { const v = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y }; return (Math.acos(Math.max(-1, Math.min(1, (v.x * N.x + v.y * N.y) / Math.hypot(v.x, v.y)))) * 180) / Math.PI; })();
  if (sk0 < SKEW_OK && (!slide || pts.length > 2)) { np = pts.slice(); np[0] = W; nv = vtx.slice(); if (slide) { const l = depth(pts[1]); np[1] = { x: W.x + N.x * l, y: W.y + N.y * l }; } }
  else {
    let R = Math.max(R_TARGET, hwRoad + 25), V = null, fit = null;
    for (; R >= hwRoad + 6; R -= 2) {
      let D = 30, th = 0;
      for (let i = 0; i < 30; i++) { V = { x: W.x + N.x * D, y: W.y + N.y * D }; const d = { x: far.x - V.x, y: far.y - V.y }, l = Math.hypot(d.x, d.y) || 1; th = Math.acos(Math.max(-1, Math.min(1, (d.x * N.x + d.y * N.y) / l))); D += 0.6 * (R * Math.tan(th / 2) + sq - D); if (!(D < 400)) break; }
      const T1 = R * Math.tan(th / 2);
      if (D < 400 && hyp(V, far) > T1 * (k < pts.length - 1 ? 1.15 : 1.0) + 2) { fit = { V, R, th }; break; }
    }
    if (!fit) return null;
    turnR = fit.R;
    np = [W, fit.V, ...pts.slice(k)]; nv = [{}, { treatment: "arc", radius: fit.R }, ...vtx.slice(k)];
  }
  // WHERE it narrows: on the first straight long enough for 6:1 (never round a bend); 10:1 where there is room
  const delta = Math.abs(hwRoad - hwIn), tp = { hold: 10, len: 20 };
  if (delta > 0.05) {
    const rows = roadCornerRadii(np, nv, { defaultRadius: roadDefaultRadius(S, settings) }), T_ = (i) => { const r = rows.find((q) => q.i === i); return r && Number.isFinite(r.rendered) ? r.rendered * r.tanHalf : 0; };
    let s0 = 0, best = null;
    for (let i = 0; i + 1 < np.length; i++) {
      const t0 = T_(i), t1 = i + 2 < np.length ? T_(i + 1) : (els0 && !S._free ? 75 : 0), len = hyp(np[i], np[i + 1]) - t0 - t1 - (i ? 3 : 10);
      const start = s0 + (i ? 3 : 10);
      if (len > 0 && (!best || (best.len < 6 * delta && len > best.len))) best = { hold: start, len };
      s0 += hyp(np[i], np[i + 1]) - t0 - t1 + (t1 && i + 2 < np.length ? (() => { const r = rows.find((q) => q.i === i + 1); return 2 * r.rendered * Math.atan(r.tanHalf); })() : 0);
    }
    if (best) { tp.hold = best.hold; tp.len = Math.max(8, Math.min(best.len, 10 * delta)); }
  }
  // which side is teeGeometry's corner A? the +leftNormal(d) edge, d = out of the lot
  const nw = { x: -N.y, y: N.x }, ln = f.dirToLocal(nw), aHi = endFace ? ln.y > 0 : ln.x > 0;
  const entry = { end: atStart ? "s" : "e", hwIn, hold: tp.hold, len: tp.len, RA: aHi ? hiR : loR, RB: aHi ? loR : hiR, face, at, turnR, targetId: T.id };
  return { ...S, pts: atStart ? np : np.reverse(), vtx: atStart ? nv : nv.reverse(), _entry: entry };
}
export function deriveEntries(els, settings, mode, trims) {
  const js = driveJunctionsOf(els, settings), byId = new Map(els.map((e) => [e.id, e])), out = new Map();
  for (const dj of js) { const T = byId.get(dj.targetId), S = byId.get(dj.sideId); if (!T || T.type !== "parking" || T.points || (dj.geom && dj.geom.none)) continue; const r = shapeEnd(S, dj, T, settings, trims && trims.get(T.id), mode); if (r) out.set(S.id, r); }
  return els.map((e) => out.get(e.id) || e);
}

/** the inside of the lot at a ROW-side entrance: an opening one drive wide, a planted island each side, rounded toward the aisle */
export function entryInside(T, settings, js, trim, roads) {
  const L = stallLayoutOf(T, settings); if (!L) return null;
  const aisles = aislesOf(L, T.h); const removed = [], isl = [], trees = [];
  const gone = new Set((trim ? trim.removed : []).map((r) => `${r.band}:${r.k}`));
  for (const j of js) {
    const S = roads.find((r) => r.id === j.sideId), e = S && S._entry; if (!e || e.face[0] === "x") continue;
    const top = e.face === "y0", c0 = e.at.x - e.hwIn, c1 = e.at.x + e.hwIn;
    const b = L.bands.findIndex((q) => (top ? Math.abs(q.y) < 1 : Math.abs(q.y + q.depth - T.h) < 1)); if (b < 0) continue;
    const B = L.bands[b], y0 = B.y, y1 = B.y + B.depth, manual = (k) => !!(B.islands && B.islands.has(k));
    let kL = Math.floor((c0 - MIN_ISL) / B.pitch + 1e-6), kR = Math.floor((c1 + MIN_ISL) / B.pitch) + (((c1 + MIN_ISL) % B.pitch) < 1e-6 ? -1 : 0);
    // a lone stall between the entrance and an island is planted too
    const lone = (k, d) => !manual(k) && k >= 0 && k < B.n && (manual(k + d) || k + d < 0 || k + d >= B.n);
    if (lone(kL - 1, -1)) kL--; if (lone(kR + 1, 1)) kR++;
    kL = Math.max(0, kL); kR = Math.min(B.n - 1, kR);
    for (let k = kL; k <= kR; k++) { if (!gone.has(`${b}:${k}`)) { gone.add(`${b}:${k}`); if (!manual(k)) removed.push({ band: b, k }); } }
    for (const [x0, x1, side] of [[manual(kL - 1) ? (kL - 1) * B.pitch : kL * B.pitch, c0, 1], [c1, manual(kR + 1) ? (kR + 2) * B.pitch : (kR + 1) * B.pitch, -1]]) {
      const w = x1 - x0, rc = Math.min(NOSE, w * 0.55), ro = Math.min(3, w * 0.3);   // big radius toward the drive, small on the stall side
      const ya = top ? y1 : y0, s = top ? -1 : 1, yo = top ? y0 : y1;               // ya = the aisle side
      const arc = (cx, cy, r, a0, a1) => Array.from({ length: 9 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / 8; return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }; });
      const xd = side === 1 ? x1 : x0, xo = side === 1 ? x0 : x1, H = Math.PI / 2;
      const corner = (x, r, sx) => { const cx = x - sx * r, cy = ya + s * r; const from = Math.atan2(0, sx), to = -s * H; const pts = arc(cx, cy, r, 0, H).map((_, i) => { const t = (H * i) / 8; return { x: cx + sx * r * Math.cos(t), y: cy - s * r * Math.sin(t) }; }); return pts; };
      isl.push([{ x: xd, y: yo }, ...corner(xd, rc, side), ...corner(xo, ro, -side).reverse(), { x: xo, y: yo }]);
      if (w >= 7) { const m = (x0 + x1) / 2; if (w < 15) { const q = Math.min(5, w / 2); trees.push({ x0: m - q, x1: m + q, y0, y1 }); } else for (const q of [0.27, 0.73]) trees.push({ x0: x0 + w * q - 5, x1: x0 + w * q + 5, y0, y1 }); }
    }
  }
  return { removed, islands: isl, islandTrees: trees, aisles };
}
