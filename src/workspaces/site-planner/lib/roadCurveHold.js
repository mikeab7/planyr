/* lib/roadCurveHold.js — a road class that HOLDS its curves while you edit (owner pick "A · Stops at the
 * limit", 2026-12-21, Goose Creek boulevard).
 *
 * The ask: "when I go to edit it again, … not let me place it in a way that it won't curve correctly."
 * A class may carry `holdCurves: true` with a `minRadius` (centerline radius, ft) and a `reverseTangent`
 * (ft of straight road required between two bends that turn opposite ways). For such a road:
 *
 *   · every interior bend is ASKED for at least `minRadius` (holdCurveVtx — run when the class is set);
 *   · a dragged control point goes where the pointer goes until a bend near it would fall short, then
 *     STOPS at the limit (fenceRoadVertex). It is never snapped back after release (owner, 2026-11-10:
 *     "a road control point he drags must stay where he drops it");
 *   · a new point while drawing a branch of such a road stops turning at the limit (fenceDraftPoint);
 *   · deleting a point that would leave a bend short is refused (removeHoldsCurves);
 *   · a road that ALREADY falls short is never changed on open. A move may make a short bend better,
 *     never worse ("not worse than it was, and not worse than the rule").
 *
 * The bend arithmetic is the renderer's own (roadCornerRadii: the same leg-sharing rule arcCorner uses),
 * so "holds 800 ft" here means the drawn pavement really is an 800 ft curve. Pure; unit-tested in
 * test/roadCurveHold.test.js. Sources for the boulevard numbers: Baytown Code Sec. 109-76(c) (collector:
 * 800 ft centerline radius; reverse curves separated by a 100 ft tangent). */
import { roadCornerRadii } from "./roadGeometry.js";

const EPS_FT = 0.5; // tolerance: half a foot of radius / tangent is "the same"

/* The rule a class carries, or null when the class does not hold curves. */
export function curveRuleOf(cls) {
  if (!cls || !cls.holdCurves) return null;
  const minRadius = +cls.minRadius || 0;
  if (!(minRadius > 0)) return null;
  return { minRadius, reverseTangent: Math.max(0, +cls.reverseTangent || 0) };
}

/* Every interior bend asks for at least the rule's radius (a larger stored radius is kept). Endpoints
 * stay `{}`. Returns a fresh vtx array the same length as pts. */
export function holdCurveVtx(pts, vtx, minRadius) {
  const n = Array.isArray(pts) ? pts.length : 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = (vtx && vtx[i]) || {};
    if (i === 0 || i === n - 1) { out.push({ ...v }); continue; }
    const r = Number.isFinite(+v.radius) && +v.radius > 0 ? +v.radius : 0;
    out.push({ ...v, treatment: "arc", radius: Math.max(r, minRadius) });
  }
  return out;
}

function turnSign(P, i) {
  const a = P[i - 1], b = P[i], c = P[i + 1];
  return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
}

/* Per interior bend: how far it falls short of the rule.
 *   rShort — ft of radius missing (the drawn curve is smaller than minRadius);
 *   tShort — ft of straight missing before the NEXT bend, when that bend turns the other way.
 * A junction vertex in `sharpAt` (another road tees in there) is not a bend: it passes straight through. */
export function curveShortfalls(pts, vtx, rule, opts = {}) {
  const P = Array.isArray(pts) ? pts : [];
  if (!rule || P.length < 3) return [];
  const sharp = opts.sharpAt instanceof Set ? opts.sharpAt : new Set(Array.isArray(opts.sharpAt) ? opts.sharpAt : []);
  const V = holdCurveVtx(P, vtx, rule.minRadius);
  const rows = roadCornerRadii(P, V, { defaultRadius: rule.minRadius, sharpAt: sharp });
  const out = rows.map((r) => {
    const bend = r.treatment === "arc" && Number.isFinite(r.rendered) && r.tanHalf > 1e-6;
    return {
      i: r.i,
      bend,
      rendered: bend ? r.rendered : Infinity,
      T: bend ? r.rendered * r.tanHalf : 0,
      sign: bend ? turnSign(P, r.i) : 0,
      rShort: bend ? Math.max(0, rule.minRadius - r.rendered) : 0,
      tShort: 0,
      straightAfter: null,
    };
  });
  for (let k = 0; k < out.length - 1; k++) {
    const a = out[k], b = out[k + 1];
    if (!a.bend || !b.bend || b.i !== a.i + 1) continue;
    const L = Math.hypot(P[b.i].x - P[a.i].x, P[b.i].y - P[a.i].y);
    a.straightAfter = L - a.T - b.T;
    if (rule.reverseTangent > 0 && a.sign && b.sign && a.sign !== b.sign) a.tShort = Math.max(0, rule.reverseTangent - a.straightAfter);
  }
  return out;
}

/* The bends that fall short (tests and future readers; nothing on the canvas flags them). */
export function curveConflicts(pts, vtx, rule, opts = {}) {
  return curveShortfalls(pts, vtx, rule, opts)
    .filter((b) => b.rShort > EPS_FT || b.tShort > EPS_FT)
    .map((b) => ({ ...b, pt: pts[b.i] }));
}

/* Is `after` acceptable given `before`? No bend may end up shorter than BOTH the rule and what it was. */
function notWorse(before, after) {
  const byI = new Map(before.map((b) => [b.i, b]));
  for (const a of after) {
    const b = byI.get(a.i) || { rShort: 0, tShort: 0 };
    if (a.rShort > Math.max(EPS_FT, b.rShort + EPS_FT)) return false;
    if (a.tShort > Math.max(EPS_FT, b.tShort + EPS_FT)) return false;
  }
  return true;
}

const withPt = (P, i, p) => P.map((q, k) => (k === i ? { x: p.x, y: p.y } : { x: q.x, y: q.y }));

/* Drag control point `idx` of a road from where it STARTED (`pts0`) toward `target`. Returns
 * { pt, stopped }: the target itself when every bend still holds, else the furthest point along the
 * straight line from the start toward the target that does (binary search on the renderer's own
 * arithmetic). A bend that was already short may get better, never worse. */
export function fenceRoadVertex(pts0, vtx, idx, target, rule, opts = {}) {
  const P = Array.isArray(pts0) ? pts0 : [];
  if (!rule || P.length < 3 || idx < 0 || idx >= P.length || !target) return { pt: target, stopped: false };
  const base = curveShortfalls(P, vtx, rule, opts);
  const ok = (p) => notWorse(base, curveShortfalls(withPt(P, idx, p), vtx, rule, opts));
  if (ok(target)) return { pt: { x: target.x, y: target.y }, stopped: false };
  const from = P[idx];
  let lo = 0, hi = 1;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (ok({ x: from.x + (target.x - from.x) * m, y: from.y + (target.y - from.y) * m })) lo = m; else hi = m;
  }
  return { pt: { x: from.x + (target.x - from.x) * lo, y: from.y + (target.y - from.y) * lo }, stopped: true };
}

/* Drawing: the next point of a road whose placed points are `placed` (the last one becomes a bend once
 * `target` is added). When that bend would fall short, the new point keeps its distance from the last
 * point but swings back toward straight-ahead until the bend holds. Returns { pt, stopped }. */
export function fenceDraftPoint(placed, target, rule) {
  const P = Array.isArray(placed) ? placed : [];
  if (!rule || P.length < 2 || !target) return { pt: target, stopped: false };
  const vtxFor = (n) => Array.from({ length: n }, (_, i) => (i === 0 || i === n - 1 ? {} : { treatment: "arc", radius: rule.minRadius }));
  const base = curveShortfalls(P, vtxFor(P.length), rule);
  const ok = (p) => { const Q = [...P, p]; return notWorse(base, curveShortfalls(Q, vtxFor(Q.length), rule)); };
  if (ok(target)) return { pt: { x: target.x, y: target.y }, stopped: false };
  const a = P[P.length - 2], b = P[P.length - 1];
  const dist = Math.hypot(target.x - b.x, target.y - b.y);
  if (!(dist > 1e-6)) return { pt: { x: target.x, y: target.y }, stopped: false };
  const ahead = Math.atan2(b.y - a.y, b.x - a.x);
  let want = Math.atan2(target.y - b.y, target.x - b.x) - ahead;
  while (want > Math.PI) want -= 2 * Math.PI;
  while (want < -Math.PI) want += 2 * Math.PI;
  const at = (f) => ({ x: b.x + Math.cos(ahead + want * f) * dist, y: b.y + Math.sin(ahead + want * f) * dist });
  if (!ok(at(0))) return { pt: at(0), stopped: true }; // even straight-ahead can't help (an earlier bend is the limit)
  let lo = 0, hi = 1;
  for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (ok(at(m))) lo = m; else hi = m; }
  return { pt: at(lo), stopped: true };
}

/* Deleting control point `idx`: allowed unless it would leave a bend shorter than both the rule and
 * what it was. Returns { ok, worst } where `worst` names the bend that would break (for the message). */
export function removeHoldsCurves(pts, vtx, idx, rule, opts = {}) {
  const P = Array.isArray(pts) ? pts : [];
  if (!rule || P.length <= 2 || idx < 0 || idx >= P.length) return { ok: true, worst: null };
  const base = curveShortfalls(P, vtx, rule, opts);
  const Q = P.filter((_, k) => k !== idx);
  const V = (vtx || []).filter((_, k) => k !== idx);
  const sharp = opts.sharpAt instanceof Set ? opts.sharpAt : new Set(Array.isArray(opts.sharpAt) ? opts.sharpAt : []);
  const shifted = new Set([...sharp].filter((k) => k !== idx).map((k) => (k > idx ? k - 1 : k)));
  const after = curveShortfalls(Q, V, rule, { sharpAt: shifted });
  // Compare bend by bend on the SAME road positions: map old indexes past `idx` down by one.
  const remapped = base.filter((b) => b.i !== idx).map((b) => ({ ...b, i: b.i > idx ? b.i - 1 : b.i }));
  if (notWorse(remapped, after)) return { ok: true, worst: null };
  const worst = after.reduce((w, b) => (b.rShort + b.tShort > (w ? w.rShort + w.tShort : 0) ? b : w), null);
  return { ok: false, worst };
}
