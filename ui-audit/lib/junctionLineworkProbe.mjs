/* junctionLineworkProbe — the junction-LINEWORK properties, as pure functions over `window.__plannerRoadNet()` and a screenshot. Shared by
 * e2e/road-junction-linework.spec.js (seeded, local) and ui-audit/verify-junction-linework-live.mjs (the deployed app, signed in), so the two cannot disagree
 * about what "one continuous curb line" means. Since constraint #91 a curb is drawn ONCE, along the edge of the finished pavement (`curbs`); there is no second line.
 *
 *   1. `cornerCurb`    — around a return ONE line runs from the side road's straight edge, round the curve, to the edge it lands on, and nowhere kinks.
 *   2. `doubledCurb`   — no two curb lines run side by side (the old pair of offset lines).
 *   3. `padFaceCheck`  — a drive's curbs END on the edge of the lot they enter, and no curb runs on inside it (the tick).
 *   4. `mouthDarkness` — rendered pixels: along the pad face between the two curb-return tangents there is no run darker than BOTH the drive's fill and the pad's
 *                        fill, nor lighter than both (a stroked line across the mouth). A blend of the two fills is not a line; `excess` is how far outside the two
 *                        fills' luminance range the face reads.
 * Pure: world feet / decoded-PNG in, numbers out. */
import { segDist, distToRings, inRing } from "./junctionDecoProbe.mjs";

export const turnDeg = (p, q, r) => {
  let d = (Math.atan2(r.y - q.y, r.x - q.x) - Math.atan2(q.y - p.y, q.x - p.x)) * 180 / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return Math.abs(d);
};
const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** distance from `p` to a polyline's nearest segment */
export const distToLine = (p, l) => Math.min(...l.slice(1).map((b, i) => segDist(p, l[i], b)));
export const curbLinesOf = (net) => (net.curbs || []).flatMap((c) => c.lines);

/** property 1 — for each return of a drive or a tee: `lines` = how many curb lines it takes to get from the side tangent to the through tangent (1 = one continuous line,
 *  0 = there is a gap), `turn` = the sharpest corner on it between the two, read at steps of half a foot or more (a shorter one has no visible heading). A curb landing on a LOT stops where the curve has
 *  come within a hair of the lot's own curb, a foot or so before the exact tangent point: hence the looser `tol` there. */
export function cornerCurb(net, junction, tol = 0.35) {
  return junction.sideTangents.map((st, k) => {
    const tt = junction.throughTangents[k], l = curbLinesOf(net).find((q) => distToLine(st, q) < tol && distToLine(tt, q) < tol + 1.4);
    if (!l) return { k, lines: 0, turn: null };
    const pts = []; for (const p of l) if (!pts.length || gap(p, pts[pts.length - 1]) >= 0.5) pts.push(p);
    const reach = gap(st, tt) / 2 + 2, mid = { x: (st.x + tt.x) / 2, y: (st.y + tt.y) / 2 };
    let turn = 0;
    for (let i = 1; i < pts.length - 1; i++) if (gap(pts[i], mid) < reach) turn = Math.max(turn, turnDeg(pts[i - 1], pts[i], pts[i + 1]));
    return { k, lines: 1, turn };
  });
}

/** property 2 — the length (ft) of curb that has ANOTHER stretch of curb running beside it within `near` ft: 0 when every curb is drawn once. */
export function doubledCurb(net, near = 1.5, step = 2) {
  const segs = curbLinesOf(net).flatMap((l, li) => {
    let s = 0;
    const out = l.slice(1).map((b, i) => { const a = l[i], o = { a, b, li, s, L: gap(a, b) }; s += o.L; return o; });
    return out.map((o) => ({ ...o, total: s, closed: gap(l[0], l[l.length - 1]) < 1e-6 }));
  });
  let bad = 0;
  for (const g of segs) for (let d = step; d < g.L; d += step) {
    const p = { x: g.a.x + ((g.b.x - g.a.x) * d) / g.L, y: g.a.y + ((g.b.y - g.a.y) * d) / g.L };
    const beside = segs.some((h) => {
      if (h.L < 0.5 || h === g || segDist(p, h.a, h.b) >= near) return false;
      const run = Math.abs(h.s + ((p.x - h.a.x) * (h.b.x - h.a.x) + (p.y - h.a.y) * (h.b.y - h.a.y)) / h.L - (g.s + d));
      return h.li !== g.li || (g.closed ? Math.min(run, g.total - run) : run) > 6;      // farther along the same line than the corner it is turning
    });
    if (beside) bad += step;
  }
  return bad;
}

/** property 3 — `ends` are the distances from the pad ring of every curb end lying within 3 ft of it (a drive has two: one per side); `deepest` is how far the
 *  most-inside point of any curb (sampled every 0.25 ft) sits inside the pad. */
export function padFaceCheck(net, drive) {
  const pad = (net.pads || []).find((p) => p.targetId === drive.targetId);
  if (!pad) return { ends: [], deepest: Infinity, noPad: true };
  const ring = pad.ring, ends = [];
  let deepest = 0;
  for (const l of (net.curbs || []).filter((c) => c.ids.includes(drive.sideId)).flatMap((c) => c.lines)) {
    for (const e of [l[0], l[l.length - 1]]) { const d = distToRings(e, [ring]); if (d <= 3) ends.push(d); }
    for (let i = 0; i + 1 < l.length; i++) {
      const a = l[i], b = l[i + 1], n = Math.max(1, Math.ceil(gap(a, b) / 0.25));
      for (let k = 0; k <= n; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
        if (inRing(p, ring)) deepest = Math.max(deepest, distToRings(p, [ring]));
      }
    }
  }
  return { ends, deepest };
}

const lum = (img, x, y) => {
  const xx = Math.max(0, Math.min(img.width - 1, Math.round(x))), yy = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  const i = (yy * img.width + xx) * img.channels;
  return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
};
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** property 5 — `img` is the decoded screenshot of the planner canvas, `view` is `__plannerView.get()` ({ppf, offX, offY}), `dpr` the device scale. The face runs between the
 *  drive's two through tangents; the profile is read ACROSS it (along the face normal, toward the drive on one side and the pad on the other) at columns spread over
 *  the middle 70% of the mouth. Returns the MEDIAN over columns of (the darkest / the lightest luminance within ±2 device px of the face), against the darker / lighter of
 *  the two fills' luminances, so a stall divider or a label on a few columns cannot move it: `dark` ≤ 0 means darker than both fills, `light` ≥ 0 lighter than both,
 *  and `excess` = max(−dark, light, 0) is the one number to bound. A stroked line reads ≈ 9–10 at 8 px/ft on a 2× display (it is 0.75 px wide whatever the zoom); a clean blend of the two fills reads 0. */
export function mouthDarkness(img, view, dpr, drive) {
  const [A, B] = drive.throughTangents;
  const L = Math.hypot(B.x - A.x, B.y - A.y), u = { x: (B.x - A.x) / L, y: (B.y - A.y) / L };
  const side = drive.sideTangents[0];
  let n = { x: -u.y, y: u.x };                                                    // toward the DRIVE: the side whose tangent is on it
  if ((side.x - A.x) * n.x + (side.y - A.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  const px = (p) => ({ x: (p.x * view.ppf + view.offX) * dpr, y: (p.y * view.ppf + view.offY) * dpr });
  const mins = [], maxs = [], roads = [], pads = [];
  const cols = 41;
  for (let c = 0; c < cols; c++) {
    const t = 0.15 + (0.7 * c) / (cols - 1), P = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }, s = px(P);
    const nd = { x: n.x, y: n.y };                                                // unit in screen axes too (the mapping is a uniform scale)
    let m = Infinity, mx = -Infinity;
    for (let k = -2; k <= 2; k += 0.5) { const v = lum(img, s.x + nd.x * k, s.y + nd.y * k); m = Math.min(m, v); mx = Math.max(mx, v); }
    mins.push(m); maxs.push(mx);
    roads.push(lum(img, s.x + nd.x * 9, s.y + nd.y * 9));
    pads.push(lum(img, s.x - nd.x * 9, s.y - nd.y * 9));
  }
  const lRoad = median(roads), lPad = median(pads), lMin = median(mins), lMax = median(maxs);
  const dark = lMin - Math.min(lRoad, lPad), light = lMax - Math.max(lRoad, lPad);
  return { lRoad, lPad, lMin, lMax, dark, light, excess: Math.max(-dark, light, 0), mins: mins.map((v) => Math.round(v)) };
}
