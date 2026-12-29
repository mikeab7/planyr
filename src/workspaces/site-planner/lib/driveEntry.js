/* lib/driveEntry.js — HOW A ROAD ENTERS A CAR LOT (constraint #91; owner 2026-12-21/29, Goose Creek: "its throat is bigger than even the drive islands, which obviously
 * doesn't make a ton of sense … it needs to account for all the angles that it could come in at, and different drive aisle widths"; "it just doesn't look smooth"; "you zoom
 * into its attachment at the parking, it doesn't make any sense").
 *
 * The rule, read off a real civil set (Grand Port, sheet C-12): the road bends OUTSIDE the lot, arrives square to it, and narrows to the width of the lot's aisle inside
 * that turn. What it lines up with decides where the opening sits:
 *   · a drive that already runs across the lot there (the loop along its end, a cross aisle) → the opening carries that drive straight on;
 *   · the lot's end, where the aisles open → the nearest aisle, or the end drive when there is room to round both corners;
 *   · a row of stalls → whole stalls give way, with an island each side of the opening;
 *   · a slanted side of a lot shaped by its own points (#90) → square to that side, where the road was drawn; the lot opens its own way in to the first drive;
 *   · within an island's width of the lot's corner → the road's outer curb runs on in line with the lot's own curb, round the corner and all. It never passes the corner.
 * A corner is rounded only where there is pavement to turn into. Everything is DERIVED at read time from the stored road and lot (nothing is saved), so undo, a drag and a
 * saved plan all just follow. `roadShapesOf` is the one door: the drawing (roadNetBuild), the Yield total (siteMetrics) and the PDF read the same answer.
 *
 * A road too short, too flat, or tied to another road too close to the lot to bend keeps its plain end (roadJunctions.js), stopped at the lot's own corner.
 * Tests: test/driveEntry.test.js. */
import { driveJunctionsOf, teeNodeIndicesOf } from "./roadJunctions.js";
import { rectFrame, stallLayoutOf, aislesOf, isRectParking } from "./parkingApproach.js";
import { roadTrimOf, connectTrimOf, rowRingOf } from "./parkingRoadTrim.js";
import { slotX0, slotX1 } from "./parkingConnect.js";
import { joinSplitFields } from "./parkStack.js";
import { slantOf, edgeAt } from "./lotShape.js";
import { roadCornerRadii } from "./roadGeometry.js";
import { entryEnds } from "./driveEntryShape.js";
import { elHidden } from "./contentVisibility.js";
import { curbWidthOf, isCenterlineRoad, roadCurbWidth, roadDefaultRadius, roadDenseCenterline, roadJunctionVerticesOf, roadStripRing, roundaboutsForSite } from "./siteGeometry.js";

export const MIN_ISLAND_FT = 8;            // the narrowest island beside an opening
export const CORNER_R_FT = 15;             // a rounded corner, when the road carries no curb return of its own
const CORNER_R_MIN = 6;
export const SHIFT_TO_DRIVE = 1.5;         // an opening this many aisle widths or less from a drive across the lot lines up with it
const STRAIGHT_IN_FT = 6;                  // least straight curb at the lot before the turn may start
const TURN_MIN = 0.14;                     // rad: a flatter turn is eased over a long run instead of drawn as an arc
const EASE_MAX = 0.3;                      // …unless the road is too short to turn: up to this it eases instead
const SQUARE_DEG = 5;                      // already this close to square: keep the road's own bend
const INSIDE_R = 45, INSIDE_R_MIN = 14;    // the inside curb's radius, as large as fits
const DRAWN_R_MIN = 8, DRAWN_STRAIGHT_FT = 2, DRAWN_OUT_FT = 6;   // …unless they drew a tighter corner right at the lot: theirs is kept rather than the road moved, and a road that would have to stand more than DRAWN_OUT_FT further off the lot keeps its plain end
const S_BEND_FT = 12;                      // …and a bend that would make an S with the turn is run straight past when that moves the road no more than this
const RUN_PER_FT = 30;                     // a straight-in road narrows this many feet of length for each foot a curb moves

const hyp = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const inRings = (rings, p) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* ---------------- what the lot looks like where the road lands ---------------- */

/** The lot as drawn, before any opening: which slots are stalls, and where there is open pavement. Local feet. */
function lotView(T, settings, trim) {
  const L = stallLayoutOf(T, settings);
  if (!L) return null;
  const gone = new Set(((trim && trim.removed) || []).map((r) => `${r.band}:${r.k}`)), back = new Set((trim && trim.restored) || []);
  const isStall = (bi, k) => { const b = L.bands[bi], id = `${bi}:${k}`; return k >= 0 && k < b.n && !gone.has(id) && !(b.cross && b.cross.has(k)) && (back.has(id) || !(b.islands && b.islands.has(k))); };
  const stalls = L.bands.map((b, bi) => Array.from({ length: b.n || 0 }, (_, k) => k).filter((k) => isStall(bi, k)).map((k) => ({ k, x0: slotX0(b, k), x1: slotX1(b, k) })));
  const lot = trim ? trim.lot : [[{ x: 0, y: 0 }, { x: T.w, y: 0 }, { x: T.w, y: T.h }, { x: 0, y: T.h }]];
  const onLot = (p) => inRings(lot, p);
  const bandAt = (y) => L.bands.findIndex((b) => b.n > 0 && y > b.y && y < b.y + b.depth);
  // open pavement: paved, and not a stall
  const open = (p) => {
    if (!(trim ? inRings(trim.paved, p) : onLot(p))) return false;
    const bi = bandAt(p.y);
    if (bi < 0) return true;
    if (!trim && L.bands[bi].islands && [...L.bands[bi].islands].some((k) => p.x > slotX0(L.bands[bi], k) && p.x < slotX1(L.bands[bi], k))) return false;
    return !stalls[bi].some((s) => p.x > s.x0 && p.x < s.x1);
  };
  return { L, trim, shaped: !!slantOf(T), stalls, onLot, open, bandAt, aisles: aislesOf(L, T.h) };
}

/** one side of the lot as a line you can walk: `at(s, d)` = the local point `s` along the face and `d` feet inside it */
function faceOf(T, J) {
  const d = { x0: Math.abs(J.x), x1: Math.abs(J.x - T.w), y0: Math.abs(J.y), y1: Math.abs(J.y - T.h) };
  const name = Object.keys(d).reduce((a, b) => (d[b] < d[a] ? b : a));
  if (d[name] > 1) return null;
  const end = name[0] === "x", far = name[1] === "1";
  return {
    name, end, far, len: end ? T.h : T.w, s: end ? J.y : J.x,
    at: (s, dd) => (end ? { x: far ? T.w - dd : dd, y: s } : { x: s, y: far ? T.h - dd : dd }),
    out: end ? { x: far ? 1 : -1, y: 0 } : { x: 0, y: far ? 1 : -1 }, u: end ? { x: 0, y: 1 } : { x: 1, y: 0 },
  };
}
/** where a road lands: the side, and how far the lot's drawn edge runs along it → { F, run } or null. A lot shaped by its own points answers with its own side, slanted or not. */
function landing(T, V, J) {
  if (!V.shaped) { const F = faceOf(T, J), run = F && edgeRun(V, F, F.s); return run ? { F, run } : null; }
  const E = edgeAt(V.trim && V.trim.lot, J); if (!E) return null;
  const flat = Math.abs(E.u.x) > 0.9999 || Math.abs(E.u.y) > 0.9999, F = flat ? faceOf(T, J) : null;
  if (F && Math.abs(F.u.x * E.u.x + F.u.y * E.u.y) > 0.9999) { const q = [E.a, E.b].map((p) => (F.end ? p.y : p.x)); return { F, run: { lo: Math.min(...q), hi: Math.max(...q) } }; }
  return { F: { name: "slant", slant: true, end: false, far: false, len: E.len, s: E.s, u: E.u, out: E.out, at: (s, d) => ({ x: E.a.x + E.u.x * s - E.out.x * d, y: E.a.y + E.u.y * s - E.out.y * d }) }, run: { lo: 0, hi: E.len } };
}

/** the stretch of the face that is really the lot's edge around `s` (a road-traced lot stops short of its rectangle); null = the lot is not there */
function edgeRun(V, F, s) {
  const on = (q) => q > 0 && q < F.len && V.onLot(F.at(q, 1));
  let c = clamp(s, 0.5, F.len - 0.5);
  if (!on(c)) { let hit = null; for (let d = 1; d <= 60 && hit == null; d++) for (const q of [c - d, c + d]) if (hit == null && on(q)) hit = q; if (hit == null) return null; c = hit; }
  const walk = (dir) => { let a = c, b = c + dir; while (on(b)) { a = b; b += dir * 4; } for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (on(m)) a = m; else b = m; } return clamp((a + b) / 2, 0, F.len); };
  return { lo: walk(-1), hi: walk(1) };
}

/** open stretches along local x at depth line `y`, between lo and hi */
function openRuns(V, y, lo, hi) {
  const out = []; let from = null;
  for (let x = lo + 0.25; ; x += 0.5) { const o = x < hi && V.open({ x, y }); if (o && from == null) from = x - 0.25; if (!o && from != null) { out.push([from, x - 0.25]); from = null; } if (x >= hi) break; }
  return out;
}

/** WHERE the opening sits and how wide it is: { s, hwIn, rLo, rHi, row } — `row` = the row it passes through and the slots it and its islands take there (null on open
 * pavement). The lot is then laid out again AROUND those slots (its islands spread evenly on each side), and `rowOpening` reads what is really beside the opening. */
function placeOpening(T, V, F, run, { aisleW, hwRoad, flare, cornerR, lip }) {
  let hwIn = Math.min(aisleW / 2 + flare, Math.max(hwRoad, aisleW / 2)), s = F.s;
  if (run.hi - run.lo < 2 * hwIn) { hwIn = (run.hi - run.lo) / 2; if (hwIn < 5) return null; }
  const flush = (v) => { const a = run.lo + hwIn, b = run.hi - hwIn, q = clamp(v, a, b); return q - a < MIN_ISLAND_FT ? a - lip : b - q < MIN_ISLAND_FT ? b + lip : q; };   // `lip`: the lot's curb stands outside its edge, so the road's outer curb runs on in line with it
  const band = F.end || F.slant ? -1 : V.bandAt(F.at(0, 1).y);
  if (band < 0) {
    const clear = (v) => v > run.lo && v < run.hi && V.open(F.at(v, 3)) && V.open(F.at(v, 14));
    const roomy = [-1, -0.5, 0, 0.5, 1].every((k) => clear(s + k * (hwIn + (F.end ? cornerR : 0))));
    if (F.end) {
      const mouths = V.aisles.map((a) => (a.y0 + a.y1) / 2).filter((m) => m > run.lo && m < run.hi && V.open(F.at(m, 3)));
      const near = mouths.reduce((b, m) => (b == null || Math.abs(m - s) < Math.abs(b - s) ? m : b), null);
      if (near == null && !roomy && !V.shaped) return null;
      if (near != null && !(roomy && Math.abs(near - s) > aisleW / 2 + 6)) s = near;
    }
    s = flush(s);
    const r = (sg) => { for (let q = cornerR; q >= CORNER_R_MIN; q--) if (clear(s + sg * (hwIn + 6)) && clear(s + sg * (hwIn + q))) return q; return 0; };   // near the lot's corner, as much of a curve as there is edge for
    return { s, hwIn, rLo: r(-1), rHi: r(1), row: null };
  }
  /* a row of stalls stands between the road and the first aisle */
  const B = V.L.bands[band], inner = F.far ? Math.max(-1, ...V.L.bands.filter((b) => b.n > 0 && b.y + b.depth < B.y - 1).map((b) => b.y)) : Math.min(1e9, ...V.L.bands.filter((b) => b.n > 0 && b.y > B.y + B.depth + 1).map((b) => b.y));
  const next = V.L.bands.find((b) => b.n > 0 && b.y === inner);
  const drives = openRuns(V, (next || B).y + (next || B).depth / 2, run.lo, run.hi).filter(([a, b]) => b - a >= aisleW - 3);
  const lined = drives.map(([a, b]) => (b - a >= 2 * hwIn ? clamp(s, a + hwIn, b - hwIn) : (a + b) / 2)).reduce((q, v) => (q == null || Math.abs(v - s) < Math.abs(q - s) ? v : q), null);
  if (lined != null && Math.abs(lined - s) <= SHIFT_TO_DRIVE * aisleW) s = flush(lined);
  else {
    const slots = Array.from({ length: B.n }, (_, k) => [slotX0(B, k), slotX1(B, k)]), need = 2 * hwIn + 2 * MIN_ISLAND_FT;
    let best = null;
    for (let i = 0; i < slots.length; i++) {                                 // the opening sits centred on whole stalls, so its two islands come out equal
      let j = i; while (j + 1 < slots.length && slots[j][1] - slots[i][0] < need - 0.01 && Math.abs(slots[j + 1][0] - slots[j][1]) < 0.01) j++;
      if (slots[j][1] - slots[i][0] < need - 0.01 || slots[i][0] < run.lo - 0.5 || slots[j][1] > run.hi + 0.5) continue;
      const m = (slots[i][0] + slots[j][1]) / 2;
      if (best == null || Math.abs(m - s) < Math.abs(best - s)) best = m;
    }
    s = flush(best != null && Math.abs(best - s) <= need / 2 ? best : s);
  }
  const took = Array.from({ length: B.n }, (_, k) => k).filter((k) => !(B.cross && B.cross.has(k)) && slotX1(B, k) > s - hwIn - MIN_ISLAND_FT + 0.01 && slotX0(B, k) < s + hwIn + MIN_ISLAND_FT - 0.01);
  const x0 = Math.min(s - hwIn - 1, ...took.map((k) => slotX0(B, k))), x1 = Math.max(s + hwIn + 1, ...took.map((k) => slotX1(B, k)));
  return { s, hwIn, rLo: 0, rHi: 0, row: { band, cornerR, slots: [Math.min(s, ...took.map((k) => slotX0(B, k))), Math.max(s, ...took.map((k) => slotX1(B, k)))], taken: [{ x: x0, y: B.y }, { x: x1, y: B.y }, { x: x1, y: B.y + B.depth }, { x: x0, y: B.y + B.depth }] } };
}

/** what a row gives up to an opening through it: { removed, open: ring, islands: [ring], trees: [cell] }, local feet */
function rowOpening(V, band, F, run, s, hwIn, cornerR, slots) {
  const B = V.L.bands[band], y0 = B.y, y1 = B.y + B.depth, c0 = s - hwIn, c1 = s + hwIn, live = V.stalls[band].slice(), removed = [];
  const drop = (q) => { live.splice(live.indexOf(q), 1); removed.push({ band, k: q.k }); };
  live.filter((q) => q.x1 > c0 - MIN_ISLAND_FT + 0.01 && q.x0 < c1 + MIN_ISLAND_FT - 0.01).forEach(drop);
  // a lone stall left between the opening's island and the next island is planted too
  const nextTo = (sg) => live.filter((q) => (sg < 0 ? q.x1 <= c0 : q.x0 >= c1)).sort((a, b) => sg * (a.x0 - b.x0))[0];
  for (const sg of [-1, 1]) { const q = nextTo(sg); if (q && !live.some((o) => Math.abs(sg < 0 ? o.x1 - q.x0 : o.x0 - q.x1) < 0.01)) drop(q); }
  const mid = (y0 + y1) / 2, islands = [], trees = [], ya = F.far ? y0 : y1, yo = F.far ? y1 : y0, up = F.far ? 1 : -1;   // ya = the aisle side, yo = the lot's edge
  const nose = (x, r, sx) => Array.from({ length: 9 }, (_, i) => { const t = (Math.PI * i) / 16; return { x: x - sx * r + sx * r * Math.cos(t), y: ya + up * r - up * r * Math.sin(t) }; });
  let openLo = c0, openHi = c1;
  for (const sg of [-1, 1]) {
    const edge = sg < 0 ? c0 : c1, lim = sg < 0 ? run.lo : run.hi, q = nextTo(sg);
    let far = q ? (sg < 0 ? q.x1 : q.x0) : lim, onDrive = false;
    for (let x = edge + sg * 0.5; sg * (far - x) > 0; x += sg * 0.5)   // read just past each step, never on the line between two slots
      if (Math.abs(x - edge) > MIN_ISLAND_FT / 2 && (x < slots[0] || x > slots[1]) && V.open({ x: x + sg * 0.13, y: mid })) { far = x; onDrive = true; break; }
    const w = sg * (far - edge);                                          // negative: the lot's own rounded corner stops short of the opening
    if (w < 2) { if (sg < 0) openLo = Math.min(edge, far) - 1; else openHi = Math.max(edge, far) + 1; continue; }   // the opening runs along the lot's own edge
    const rIn = Math.min(cornerR * 0.67, w * 0.55), rOut = onDrive ? rIn * 0.8 : !q ? 0.01 : Math.min(3, w * 0.3);
    islands.push([{ x: edge, y: yo }, ...nose(edge, rIn, -sg), ...nose(far, rOut, sg).reverse(), { x: far, y: yo }]);
    if (w >= 7) for (const f of w < 22 ? [0.5] : [0.27, 0.73]) { const m = edge + sg * w * f, h = Math.min(5, w / 2); trees.push({ x0: m - h, x1: m + h, y0, y1 }); }
  }
  return { removed, open: [{ x: openLo, y: y0 - 1 }, { x: openHi, y: y0 - 1 }, { x: openHi, y: y1 + 1 }, { x: openLo, y: y1 + 1 }], islands, trees };
}

/* ---------------- the road's own end ---------------- */

/** Re-aim one end at the opening: { pts, vtx, idx, bend } or null when it cannot be done. `pts` etc. run from the lot outward; `nodes` = indices of points other roads join. */
function aimEnd(S, { pts, vtx, idx }, W, N, hwIn, straight, nodes, settings, easeOnly) {
  const hwRoad = S.travelW / 2 + roadCurbWidth(S), last = pts.length - 1, depth = (p) => (p.x - W.x) * N.x + (p.y - W.y) * N.y;
  const angle = (v) => Math.acos(clamp((v.x * N.x + v.y * N.y) / (Math.hypot(v.x, v.y) || 1), -1, 1)), vec = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
  const insetOf = (th) => Math.abs(hwRoad - hwIn * Math.cos(th)) / Math.sin(Math.max(th, 1e-3));   // how much nearer the lot one curb's corner sits than the centre line's (the inside curb, or the outside one of a road narrower than the aisle)
  const tied = (i) => i >= last || nodes.has(idx[i]);
  const slide = hyp(W, pts[0]) >= 1.5, d1 = depth(pts[1]);
  let np = null, nv = null, ni = null, st = straight, ease = false;
  if (d1 >= 45 && (angle(vec(pts[0], pts[1])) * 180) / Math.PI < SQUARE_DEG && (!slide || !tied(1))) {   // it arrives square already: keep its bend, slide the last leg over
    np = [W, slide ? { x: W.x + N.x * d1, y: W.y + N.y * d1 } : pts[1], ...pts.slice(2)]; nv = vtx.slice(); ni = idx.slice();
  } else {
    /* It turns to face the lot near where the person drew the road: the leg it hangs from starts as close to the lot as it can, and a corner they drew there keeps
     * its distance from the lot (a road that hugs a building and turns in at its end was swung 40 ft off its line). */
    let near = 1, run = hyp(W, pts[1]); while (!tied(near) && run < 75) { run += hyp(pts[near], pts[near + 1]); near++; }
    /* A bend they drew that turns the other way from the turn into the lot would leave an S: the road runs straight past it when that moves it only a little. */
    const V0 = { x: W.x + N.x * 40, y: W.y + N.y * 40 }, turn = (u, v) => Math.sign(u.x * v.y - u.y * v.x);
    while (!tied(near) && run < 150) {
      const in_ = vec(V0, pts[near]), on = vec(pts[near], pts[near + 1]), all = vec(V0, pts[near + 1]);
      if (turn(in_, on) !== -turn(N, in_) || Math.abs(in_.x * all.y - in_.y * all.x) / Math.hypot(all.x, all.y) > S_BEND_FT) break;
      run += hyp(pts[near], pts[near + 1]); near++;
    }
    let last2 = near; while (!tied(last2) && depth(pts[last2]) < 75) last2++;
    for (let k = near; k <= last2 && !np && !easeOnly; k++) {
      const far = pts[k], drawn = k > 1 ? Math.max(...pts.slice(1, k).map(depth)) : Infinity;
      if (angle(vec(W, far)) <= TURN_MIN) { np = [W, ...pts.slice(k)]; nv = [{}, ...vtx.slice(k)]; ni = [idx[0], ...idx.slice(k)]; break; }
      let fits = false;
      const turnAt = (Rin, st0) => {                              // far enough out that BOTH curbs turn on one full arc, even when the road is much wider than the aisle
        let D = 30, th = 0, V = null;
        for (let i = 0; i < 40 && D < 400; i++) { V = { x: W.x + N.x * D, y: W.y + N.y * D }; th = angle(vec(V, far)); D += 0.6 * ((th > TURN_MIN ? st0 + insetOf(th) + Rin * Math.tan(th / 2) : 45) - D); }
        const tn = Math.tan(th / 2), out = th > TURN_MIN ? D + insetOf(th) - st0 + hwRoad * tn : 45;
        if (th > 1.9 || !(D < 400) || !(hyp(V, far) > out + (st0 < straight ? 8 : 15)) || D > drawn + DRAWN_OUT_FT) return;
        np = [W, V, ...pts.slice(k)]; nv = [{}, { treatment: "arc", radius: th > TURN_MIN ? (D - st0) / tn : 40 / Math.max(tn, 0.01) }, ...vtx.slice(k)]; ni = [idx[0], -1, ...idx.slice(k)]; st = st0;
        fits = D <= drawn + 1;                                    // no further out than their own corner
      };
      for (let Rin = INSIDE_R; Rin >= INSIDE_R_MIN && !fits; Rin -= 1) turnAt(Rin, straight);
      for (let q = straight - 1; q >= STRAIGHT_IN_FT && !np; q -= 1) turnAt(INSIDE_R_MIN, q);   // short of room: a smaller corner at the lot before a tighter turn
      if (!fits) for (let Rin = INSIDE_R_MIN; Rin >= DRAWN_R_MIN && !fits; Rin -= 1) turnAt(Rin, DRAWN_STRAIGHT_FT);
    }
    /* too short to turn, but nearly straight in: ease it over like a straight road, rather than leave it to spread out against the lot */
    if (!np && angle(vec(W, pts[near])) <= EASE_MAX) { np = [W, ...pts.slice(near)]; nv = [{}, ...vtx.slice(near)]; ni = [idx[0], ...idx.slice(near)]; ease = true; }
    if (!np) return null;
  }
  /* where it narrows: through its turn when it has one, else over as long a straight as there is */
  const rows = roadCornerRadii(np, nv, { defaultRadius: roadDefaultRadius(S, settings), sharpAt: new Set(ni.flatMap((q, i) => (nodes.has(q) ? [i] : []))) });
  const tangent = (i) => { const r = rows.find((q) => q.i === i); return r && Number.isFinite(r.rendered) ? r.rendered * r.tanHalf : 0; };
  if (np.length > 2) {
    const V = np[1], l = hyp(np[2], V), U = { x: (np[2].x - V.x) / l, y: (np[2].y - V.y) / l }, th = angle(U), D = hyp(V, W);
    if (th > TURN_MIN && !ease) { const tn = Math.tan(th / 2), in_ = insetOf(th), r0 = tangent(1) / tn; return { pts: np, vtx: nv, idx: ni, st, bend: { W, N, V, U, th, d0: Math.max(st, Math.min(D - in_ - INSIDE_R_MIN * tn, D - in_ - Math.max(INSIDE_R, r0 - hwRoad) * tn)) } }; }
  }
  const l = hyp(np[0], np[1]), U = { x: (np[1].x - W.x) / l, y: (np[1].y - W.y) / l }, delta = Math.abs(hwRoad - hwIn), th = angle(U);
  if (delta < 0.05 && th < 0.01) return { pts: np, vtx: nv, idx: ni, bend: null };
  const room = l - tangent(1) - (np.length > 2 ? 3 : Math.min(75, l / 2));
  return room < 12 ? null : { pts: np, vtx: nv, idx: ni, bend: { W, N, V: W, U, th, run: Math.min(room, Math.max(60, RUN_PER_FT * delta)) } };
}

/** The entry of one junction: { fieldId, face, hwIn, RA, RB, inside, bend } plus the road's re-aimed line, or null (the end keeps its plain shape). */
function entryFor(S, line, dj, T, view, settings, nodes, easeOnly) {
  const f = rectFrame(T), on = landing(T, view, f.toLocal(dj.junctionPt));
  if (!on) return null;
  const { F, run } = on;
  const rec = [S.driveTee, S.driveTee2].find((r) => r && (r.targetId === dj.targetId || r.targetId === T.id));
  const aisleW = +(T.cfg && T.cfg.aisle) || +settings.aisle || 24, hwRoad = S.travelW / 2, cornerR = rec && rec.returnR > 0 ? rec.returnR : CORNER_R_FT;
  const at = placeOpening(T, view, F, run, { aisleW, hwRoad, flare: rec && rec.flare > 0 ? rec.flare : 0, cornerR, lip: F.slant ? 0 : curbWidthOf(T) / 2 });
  if (!at) return null;
  const pl = F.at(at.s, 0), W = f.toWorld(pl), o = f.toWorld({ x: pl.x + F.out.x, y: pl.y + F.out.y }), N = { x: o.x - W.x, y: o.y - W.y };
  const aimed = aimEnd(S, line, W, N, at.hwIn, Math.max(STRAIGHT_IN_FT, at.rLo + 2, at.rHi + 2), nodes, settings, easeOnly);
  if (!aimed) return null;
  const nl = f.dirToLocal({ x: -N.y, y: N.x }), aHi = nl.x * F.u.x + nl.y * F.u.y > 0;      // teeGeometry's corner A is on the +normal side of the road's outward direction
  const cut = (r) => { const q = aimed.st == null ? r : Math.min(r, aimed.st - 2); return q < 4 ? 0 : q; };   // a corner is no longer than the straight curb it rounds into
  return { line: aimed, end: { fieldId: T.id, face: F.name, hwIn: at.hwIn, RA: cut(aHi ? at.rHi : at.rLo), RB: cut(aHi ? at.rLo : at.rHi), inside: null, bend: aimed.bend }, row: at.row && { ...at.row, F, s: at.s, hwIn: at.hwIn } };
}

/* ---------------- the one door ---------------- */

const memo = new WeakMap();
/** Everything the plan's road geometry is drawn from: `roundaboutsForSite` with each road's `trims` entry carrying `entry` = { pts, vtx, idx, s?, e? } where it enters a
 *  lot, `els` = the plan with those roads on their re-aimed lines (what tee and weld junctions are measured on), and `driveJunctions`. Same (els, settings) → same object. */
export function roadShapesOf(els, settings) {
  const key = Array.isArray(els) ? memo.get(els) : null;
  if (key && key.settings === settings) return key.out;
  const out = compute(els, settings);
  if (Array.isArray(els)) memo.set(els, { settings, out });
  return out;
}
function compute(els, settings) {
  const rb = roundaboutsForSite(els, settings), hidden = settings && settings.hidden;
  const roads = (els || []).filter((x) => isCenterlineRoad(x) && !x.attachedTo && !elHidden(hidden, x));
  const plain = { ...rb, els, driveJunctions: null };
  if (!roads.length || !(els || []).some(isRectParking)) return { ...plain, driveJunctions: driveJunctionsOf(els, settings) };
  const J = joinSplitFields(els, settings), fields = new Map(J.els.filter(isRectParking).map((T) => [T.id, T]));
  const sharp = roadJunctionVerticesOf(els), trimOf = (r) => rb.trims.get(r.id), views = new Map(), byId = new Map(roads.map((r) => [r.id, r]));
  const trimmed = (T, openings) => roadTrimOf(T, settings, roads, (r) => roadStripRing(r, settings, sharp.get(r.id), trimOf(r)), (r) => rowRingOf(r, settings, sharp.get(r.id), trimOf(r)), openings) || (T.cfg && T.cfg.connect ? connectTrimOf(T, settings, openings) : null);
  const viewOf = (T) => {
    if (!views.has(T.id)) views.set(T.id, lotView(T, settings, trimmed(T, [])));
    return views.get(T.id);
  };
  const faceRuns = (lot, pt, dir) => {
    const T = fields.get(lot.id), view = T ? viewOf(T) : null, f = view && view.trim ? rectFrame(T) : null, on = f && landing(T, view, f.toLocal(pt));
    if (!on) return null;
    const { F, run } = on, d = f.dirToLocal(dir), up = d.x * F.u.x + d.y * F.u.y > 0, hi = Math.max(0, run.hi - F.s), lo = Math.max(0, F.s - run.lo);
    return up ? { pos: hi, neg: lo } : { pos: lo, neg: hi };
  };
  const base = driveJunctionsOf(els, settings, { faceRuns }), entries = new Map(), nodes = teeNodeIndicesOf(els), none = new Set(), rows = new Map();
  for (const dj of base) {
    const S = byId.get(dj.sideId), T = fields.get(dj.fieldId || dj.targetId);
    if (!S || !T || !(S.travelW > 0) || dj.geom.skim) continue;
    const trim = trimOf(S), atStart = dj.endIdx === 0;
    if (trim && (atStart ? trim.start : trim.end) > 0) continue;                        // a roundabout owns this end
    if (trim && trim.taper && trim.taper[atStart ? "s" : "e"]) continue;
    const view = viewOf(T); if (!view) continue;
    const cur = entries.get(S.id) || { pts: S.pts, vtx: S.pts.map((_, i) => (S.vtx && S.vtx[i]) || {}), idx: S.pts.map((_, i) => i) };
    const turn = (l) => (atStart ? l : { pts: l.pts.slice().reverse(), vtx: l.vtx.slice().reverse(), idx: l.idx.slice().reverse() });
    let next = null, got = null;
    for (const easeOnly of [false, true]) {                                              // a road too short to carry its turn may still be long enough to ease over
      got = entryFor(S, turn(cur), dj, T, view, settings, nodes.get(S.id) || none, easeOnly);
      if (!got) continue;
      const cand = { ...cur, ...turn({ pts: got.line.pts, vtx: got.line.vtx, idx: got.line.idx }), [atStart ? "s" : "e"]: got.end };
      const dense = roadDenseCenterline(S, settings, sharp.get(S.id), { ...trim, entry: cand }), hw = S.travelW / 2, shaped = [cand.s, cand.e].some((e) => e && e.bend);
      if (!shaped || entryEnds(dense, cand, hw, roadCurbWidth(S))) { next = cand; break; }
    }
    if (!next) continue;
    entries.set(S.id, next);
    if (got.row) rows.set(T.id, [...(rows.get(T.id) || []), { end: got.end, ...got.row }]);
  }
  for (const [id, list] of rows) {
    const T = fields.get(id), f = rectFrame(T);
    for (const q of list) q.end.taken = q.taken.map(f.toWorld);
    const V = lotView(T, settings, trimmed(T, list.map((q) => q.end.taken)));
    for (const { end, band, F, s, hwIn, cornerR, slots } of list) end.inside = rowOpening(V, band, F, edgeRun(V, F, s), s, hwIn, cornerR, slots);
  }
  if (!entries.size) return { ...plain, driveJunctions: base };
  const trims = new Map(rb.trims);
  for (const [id, entry] of entries) trims.set(id, { start: 0, end: 0, ...trims.get(id), entry });
  const shapedEls = els.map((e) => { const q = entries.get(e.id); return q ? { ...e, pts: q.pts, vtx: q.vtx } : e; });
  return { ...rb, trims, els: shapedEls, driveJunctions: driveJunctionsOf(shapedEls, settings, { entries, faceRuns }) };
}

/** the entries that open onto lot `T`: Map<roadId, end> */
export function entriesInto(T, roads, trimOf) {
  const out = new Map();
  for (const r of roads || []) { const t = trimOf && trimOf(r), en = t && t.entry; if (en) for (const e of [en.s, en.e]) if (e && e.fieldId === T.id) out.set(r.id, e); }
  return out;
}
