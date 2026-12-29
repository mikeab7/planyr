/* lib/parkingRoadTrim.js — a car or trailer parking field that a ROAD cuts into is TRIMMED to the road like a designed lot (NEW-1, owner 2026-11-24).
 *
 * Owner, verbatim: "I like where the parking expansion feature goes, where it just doesn't populate over an existing road. However … I'd like it to kind of curve
 * off and trace the road … to where it just becomes like a proper design." And: "there needs to be a connecting road. If the main road is blocking it off, it's not
 * going to connect to that main road … we would have the aisles connecting to each other."
 *
 * Before this, a road crossing a field removed the stalls it covered more than 15% of (parkingApproach.throughDrivesOf) and nothing else: the field still painted
 * its full rectangle of pavement under the road, and the dropped stalls read as a jagged staircase. Approved mockup: mockups/parking-trace-road-v3.png (+ the 14-layout sheet parking-trace-road-v3-scenarios.png).
 *
 * WHAT THIS DECIDES, so nobody re-derives it:
 *   • WHICH ROADS TRIM. A centerline road whose ends are both away from the field (an end on / in the field is a drive JUNCTION — parkingApproach's corridors
 *     own that, and a driveway into the lot is its way in, never trimmed against) and whose KEEP-OUT reaches a stall. The keep-out is the road's pavement,
 *     joined with its right-of-way band when one is designated, grown by the lot's PARKING SETBACK (`parkSetbackFor`, below). A road with a setback trims
 *     any field whose stalls fall inside it, even one it only runs alongside ("parking should never really be like right against the roads"). A road with
 *     none (an internal auto drive aisle) trims only when it really CUTS the field — covers more than TRIM_CUT_FRACTION (15%, the old through-road rule)
 *     of a stall — and a skim leaves the field byte-for-byte what it was.
 *   • THE RIGHT-OF-WAY (owner, 2026-11-24: "make sure it accounts for the road's right of way, not just the road itself"). A designated ROW
 *     (`designatedRowFt(road.xsection)`, the same number the ROW lines and the road panel read — so editing it re-trims the parking) is part of the keep-out,
 *     and the setback is measured from the ROW line. An invalid ROW (`rowMarginFt` null — the canvas draws no ROW line either) is ignored.
 *   • WHICH STALLS GO. Every stall the keep-out covers more than TRIM_TOUCH_FRACTION (2%) of is dropped: whole stalls stay, partial ones go.
 *   • THE EDGE. The field's outline follows the road: the rectangle minus the keep-out, plus any kept stall.
 *   • ISLANDS. Inside that outline, the cells of dropped stalls are landscape islands (corners rounded to ISLAND_NOSE_FT, a curb nose); everything else
 *     (aisles, kept stalls) is pavement. A row the trim breaks keeps only runs of MIN_RUN_CAR (3) stalls or more — no orphan stall or two; an aisle is paved
 *     only from its way in to the last stall it serves; a scrap the road strands across itself with under SPLIT_PIECE_SHARE of the main piece is dropped.
 *   • THE DRIVE ALONG THE ROAD (owner 2026-12-21, "It should be B"; replaces the square connecting aisle below and the stair-step of planted strips with bare
 *     pavement between them that Michael said "looks funny along the ROW"). When the road cuts across the drive aisles of a field with two or more of them, a
 *     drive aisle runs along the road's keep-out edge, parallel to the road, across the whole field depth; every aisle runs into it, every row stops at it, and
 *     the corner left between a row's last stall and the drive is a small curbed island. `driveTrimOf`, below. Options A (steps per bay), C (B plus a row of
 *     stalls along the road) and D (square end) were NOT chosen. A field with one aisle, or a road that only skims a side, keeps the rules below.
 *   • THE CONNECTING AISLE (2026-11-24; now only reached when no drive is laid, which in practice is never, since both need an aisle cut off in a
 *     field with two or more aisles: kept as the fallback if the drive cannot be built). When the trim cuts off at least one drive aisle of a field with two or more aisles, a cross aisle (one aisle width, snapped out to
 *     whole stalls) runs straight across the field, square to the aisles, just inside where the first aisle is cut — so every aisle meets it and traffic
 *     loops instead of dead-ending at the planting strip. It spans the outermost aisles only (never a stub over the outer rows). A road through the middle
 *     makes one on each side. The stalls it crosses are dropped (paved, not islands).
 *   • EVERY STALL KEPT CAN BE DRIVEN TO (owner, 2026-11-24: "there's no way to get into two of those spots"). A stall is kept only if the aisle it faces is
 *     open (not in the keep-out) across the stall's whole width AND that stretch of aisle connects to a way in: a field end it runs out to, or the
 *     connecting aisle when that itself reaches a field end through some aisle. A stall with no aisle facing it (an outer single row served from outside the
 *     field, a single trailer row against a wall) is not judged. An unreachable stall becomes a landscape island, never pavement nobody can use.
 *   • NOTHING IS STORED. The field stays one rectangle the person moves and resizes as always; this is DERIVED from (els, settings) once per model change in
 *     roadNetBuild / siteMetrics (VIEW-INDEPENDENT-ONCE), so moving the road or the field recomputes it, undo restores it, and the drawing, the count and the
 *     paved area all read the one answer.
 *
 * Pure: field-LOCAL feet out (origin = the field's top-left corner, x along `w`, y along `h` — the frame carStalls / trailerStalls lay their bands in).
 */
import ClipperLib from "clipper-lib";
import { boundedCache } from "./pureCache.js";
import { islandsForRun, sharedEvenStarts } from "./parkingIslands.js";
import { carStalls, trailerStalls, roadDenseCenterline } from "./siteGeometry.js";
import { roadSurfaceRing } from "./roadNetwork.js";
import { designatedRowFt, rowMarginFt } from "./roadCrossSection.js";
import { slantOf, freeSides, distOutside } from "./lotShape.js";
import { sideDrives } from "./lotShapeDrive.js";

export const TRIM_CUT_FRACTION = 0.15;    // a road "cuts" a field once it covers more than this of some stall (the old through-road removal rule)
export const TRIM_TOUCH_FRACTION = 0.02;  // once it cuts, a stall it covers more than this of is dropped (whole stalls only)
export const DRIVE_TOUCH_SQFT = 0.01;     // under the drive along the road, a stall reaching into the drive's clear zone by more than this (a rounding sliver) is dropped
export const DRIVE_LOOP = true;           // the drive loops into the outer aisle / a cross aisle instead of running off the field (owner 2026-12-22)
export const DRIVE_CLEAR_FT = 0;          // a clear zone beyond the drive (tried 3 ft 2026-12-22; the owner rejected the stalls it cost)
export const DRIVE_MIN_RUN = 1;           // under the drive trim a group of whole, reachable stalls is kept however short
export const MIN_AISLE_GAP_FT = 10;       // a stretch of the field's depth no stall row covers, at least this deep, is a drive aisle (as parkingApproach.aislesOf)
export const MIN_RUN_CAR = 3;             // a trim-broken car row keeps a run only of at least this many stalls
export const MIN_RUN_TRAILER = 2;         // …a trailer row, this many trailers
export const ISLAND_NOSE_FT = 3;
export const ISLAND_JOIN_FT = 6;          // a notch narrower than twice this between planted pieces at a row end closes up          // corner radius of a planted island's nose
export const SPLIT_PIECE_SHARE = 0.25;    // a piece the road cuts off stays only with at least this share of the biggest piece's stalls
const END_SNAP_FT = 6;                    // a road end within this of the field is a junction, not a crossing (as throughDrivesOf)
const SC = 100;                           // Clipper integer scale: 0.01 ft

const rad = (d) => (d * Math.PI) / 180;

/* PARKING SETBACK FROM A ROAD (owner, 2026-11-24: "parking should never really be like right against the roads … you would have overhang";
 * 2026-11-25: "we don't even need multiple road types. We can just say keep parking 5 feet off of roads … a plan-wide setting. I don't want to
 * introduce too much complexity"). ONE plan-wide number, `settings.parkSetbackFt` (Standards → Parking, "Setback from roads"), default 5 ft,
 * the same for every road: the planted strip between a road (its ROW line when one is set, else its back of curb) and the first stall. 0 = stalls may
 * come right up to the curb. No per-road or per-class value (both were built 2026-11-24 and retired the next day at his word).
 * A LOT may carry its own number (owner, 2026-12-22: "I should be able to edit that more. And it should be like an input"): `el.cfg.parkSetbackFt`, typed in
 * the lot's own panel. Absent = the lot follows the plan's number. It is the lot's answer to every road beside it, never one road's. */
export const PARK_SETBACK_DEFAULT_FT = 5;
export const PARK_SETBACK_MAX_FT = 500;
const setbackIn = (o) => { const v = o && o.parkSetbackFt != null && o.parkSetbackFt !== "" ? +o.parkSetbackFt : NaN; return Number.isFinite(v) && v >= 0 ? v : null; };
/** the lot's own number, or null when it follows the plan's */
export const ownParkSetback = (el) => setbackIn(el && el.cfg);
export function parkSetbackFor(el, settings) {
  return ownParkSetback(el) ?? setbackIn(settings) ?? PARK_SETBACK_DEFAULT_FT;
}
/** `els` with the lots in `ids` given their own setback; `ft` null = back to the plan's number (the key goes away) */
export function withParkSetback(els, ids, ft) {
  return els.map((x) => {
    if (!ids.has(x.id) || (x.type !== "parking" && x.type !== "trailer")) return x;
    const { parkSetbackFt: _own, ...cfg } = x.cfg || {};
    return { ...x, cfg: ft == null ? cfg : { ...cfg, parkSetbackFt: ft } };
  });
}

/** a rect car-parking or trailer-parking field (a free-drawn ring has no stall layout) */
export const isRectStallField = (el) => !!el && (el.type === "parking" || el.type === "trailer") && !el.points
  && typeof el.cx === "number" && typeof el.cy === "number" && el.w > 0 && el.h > 0;

/** the field's local frame (same as parkingApproach.rectFrame — duplicated here only to keep this leaf free of an import cycle) */
export function fieldFrame(el) {
  const r = rad(el.rot || 0), c = Math.cos(r), s = Math.sin(r);
  return {
    toLocal: (p) => { const dx = p.x - el.cx, dy = p.y - el.cy; return { x: c * dx + s * dy + el.w / 2, y: -s * dx + c * dy + el.h / 2 }; },
    toWorld: (l) => { const dx = l.x - el.w / 2, dy = l.y - el.h / 2; return { x: el.cx + dx * c - dy * s, y: el.cy + dx * s + dy * c }; },
  };
}

/** The ROW band of a centerline road with a designated right-of-way (world ring), or null when none is designated. Same centerline the pavement is built from. */
export function rowRingOf(road, settings, sharpAt, trim) {
  const ft = designatedRowFt(road && road.xsection);
  if (rowMarginFt(road && road.xsection) == null) return null;   // not designated, or bands reach past the ROW line (invalid — the canvas draws no ROW either)
  if (!(ft > 0) || !road || !Array.isArray(road.pts) || road.pts.length < 2) return null;
  const dense = roadDenseCenterline(road, settings, sharpAt, trim);
  return roadSurfaceRing(dense, ft) || null;
}

/** The field's stall layout as CELLS: { kind, count, pitch, aisleW, cells:[{band,k,x0,x1,y0,y1}], aisles:[{y0,y1}] } | null.
 *  The layout is the renderer's own (carStalls / trailerStalls), so a dropped cell is exactly a stall the canvas would have drawn. */
export function stallFieldLayout(el, settings) {
  if (!isRectStallField(el)) return null;
  const s = el.cfg ? { ...settings, ...el.cfg } : settings || {};
  const car = el.type === "parking";
  const L = car ? carStalls(el.w, el.h, s) : trailerStalls(el.w, el.h, s);
  const pitch = car ? L.pitch : L.tw, x0p = car ? 0 : (L.x0 || 0);   // a trailer row's grid may start part-way along (lib/trailerAlign.js)
  if (!(pitch > 0)) return null;
  const cells = [];
  L.bands.forEach((b, band) => {
    // a manual parking island's slot (lib/parkingIslands.js) is a cell too, flagged `island`: the trim plants it and never counts it as a stall
    // a connected lot's slot (lib/parkingConnect.js) carries its own x; where a drive passes through a row there is no cell at all
    for (let k = 0; k < (b.n || 0); k++) {
      if (b.cross && b.cross.has(k)) continue;
      const q = b.slots ? b.slots[k] : null;
      cells.push({ band, k, x0: q ? q.x0 : x0p + k * pitch, x1: q ? q.x1 : x0p + (k + 1) * pitch, y0: b.y, y1: b.y + b.depth, ...(b.islands && b.islands.has(k) ? { island: true } : {}), ...(q && (q.pad || (q.corner && !L.connect.planted)) ? { bare: true } : {}) });
    }
  });
  const spans = L.bands.filter((b) => b.n > 0).map((b) => [b.y, b.y + b.depth]).sort((a, b) => a[0] - b[0]);
  const aisles = [];
  let at = 0;
  for (const [y0, y1] of spans) { if (y0 - at >= MIN_AISLE_GAP_FT) aisles.push({ y0: at, y1: y0 }); at = Math.max(at, y1); }
  if (el.h - at >= MIN_AISLE_GAP_FT) aisles.push({ y0: at, y1: el.h });
  const aisleW = car ? (+s.aisle || 24) : (+s.trailerAisle || 0) || 60;
  return { kind: car ? "car" : "trailer", count: L.count, pitch, aisleW, cells, aisles, ...(L.islandSpec ? { islandSpec: L.islandSpec } : {}), ...(L.connect ? { connect: L.connect } : {}), ...(L.connect && s.splitParts ? { parts: s.splitParts } : {}) };
}

/* ---------------- Clipper plumbing (local feet ↔ integer paths) ---------------- */
const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
const fromPath = (path) => path.map((q) => ({ x: q.X / SC, y: q.Y / SC }));
const rectRing = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
function boolOp(type, subj, clip) {
  const c = new ClipperLib.Clipper();
  if (subj.length) c.AddPaths(subj, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}
const union = (a, b = []) => boolOp(ClipperLib.ClipType.ctUnion, a, b);
const minus = (a, b) => (b.length ? boolOp(ClipperLib.ClipType.ctDifference, a, b) : a);
const meet = (a, b) => boolOp(ClipperLib.ClipType.ctIntersection, a, b);
const areaOf = (paths) => paths.reduce((s, p) => s + ClipperLib.Clipper.Area(p), 0) / (SC * SC);   // holes are negative → net area
function grow(paths, ft) {
  const co = new ClipperLib.ClipperOffset(2, 0.25 * SC);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  co.Execute(out, ft * SC);
  return out;
}

/* ⛔ B2671462 (the 2026-12-22 22:20Z "slow" report, PII - Walmart): every stall asked Clipper "how much of me is inside this keep-out?" — ~2,000 clips per trim,
 * 2+ trims per pointer-move while a building (and the lot attached to it) was dragged: ~0.3 s a frame. A stall is an axis-aligned rectangle, and almost all of
 * them sit plainly inside or plainly outside the region; only those a region EDGE passes through need the real clip. `coverer(paths)` is the same answer as
 * `areaOf(meet([rect], paths))`, to the last bit: the rectangle is rounded to the same integer grid, an edge touching it (even along a side) goes to Clipper,
 * and a rectangle no edge touches is wholly in or wholly out by the nonzero winding of its centre (exactly Clipper's fill rule here). */
export function coverer(paths) {
  if (!paths.length) return () => 0;
  const segs = [];
  let mnX = Infinity, mnY = Infinity, mxX = -Infinity, mxY = -Infinity;
  for (const p of paths) {
    for (let i = 0, n = p.length; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n];
      segs.push(a.X, a.Y, b.X, b.Y);
      if (a.X < mnX) mnX = a.X; if (a.X > mxX) mxX = a.X; if (a.Y < mnY) mnY = a.Y; if (a.Y > mxY) mxY = a.Y;
    }
  }
  const N = segs.length;
  return (x0, y0, x1, y1) => {
    const X0 = Math.round(x0 * SC), Y0 = Math.round(y0 * SC), X1 = Math.round(x1 * SC), Y1 = Math.round(y1 * SC);
    const lx = Math.min(X0, X1), hx = Math.max(X0, X1), ly = Math.min(Y0, Y1), hy = Math.max(Y0, Y1);
    const slow = () => areaOf(meet([toPath(rectRing(x0, y0, x1, y1))], paths));
    if (hx <= lx || hy <= ly) return 0;
    if (hx < mnX || lx > mxX || hy < mnY || ly > mxY) return 0;
    let wind = 0;
    const cx = (lx + hx) / 2, cy = (ly + hy) / 2;
    for (let i = 0; i < N; i += 4) {
      const ax = segs[i], ay = segs[i + 1], bx = segs[i + 2], by = segs[i + 3];
      // does the closed segment touch the closed rectangle? (bounding boxes overlap, and the rectangle's corners are not all strictly on one side of the segment's line)
      if (!((ax < lx && bx < lx) || (ax > hx && bx > hx) || (ay < ly && by < ly) || (ay > hy && by > hy))) {
        const dx = bx - ax, dy = by - ay;
        const c1 = dx * (ly - ay) - dy * (lx - ax), c2 = dx * (ly - ay) - dy * (hx - ax), c3 = dx * (hy - ay) - dy * (lx - ax), c4 = dx * (hy - ay) - dy * (hx - ax);
        if (!((c1 > 0 && c2 > 0 && c3 > 0 && c4 > 0) || (c1 < 0 && c2 < 0 && c3 < 0 && c4 < 0))) return slow();
      }
      // nonzero winding of the centre: the rectangle is not touched by any edge, so the centre stands for all of it
      if (ay <= cy) { if (by > cy && (bx - ax) * (cy - ay) - (cx - ax) * (by - ay) > 0) wind++; }
      else if (by <= cy && (bx - ax) * (cy - ay) - (cx - ax) * (by - ay) < 0) wind--;
    }
    return wind !== 0 ? ((hx - lx) * (hy - ly)) / (SC * SC) : 0;
  };
}
const clean = (paths) => paths.filter((p) => p.length >= 3 && Math.abs(ClipperLib.Clipper.Area(p)) > 0.25 * SC * SC);

/** even-odd point-in-paths (paths in local feet) */
function insideRings(p, rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}
/** the pieces of segment a→b inside `rings` (even-odd), each [{x,y},{x,y}] */
export function clipSegmentToRings(a, b, rings) {
  const ts = [0, 1];
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const p = r[j], q = r[i], ex = q.x - p.x, ey = q.y - p.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den, u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  const at = (t) => ({ x: a.x + dx * t, y: a.y + dy * t });
  const out = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    if (ts[i + 1] - ts[i] < 1e-6) continue;
    if (insideRings(at((ts[i] + ts[i + 1]) / 2), rings)) {
      const last = out[out.length - 1];
      if (last && Math.abs(last.t1 - ts[i]) < 1e-9) last.t1 = ts[i + 1]; else out.push({ t0: ts[i], t1: ts[i + 1] });
    }
  }
  return out.filter((s) => (s.t1 - s.t0) * Math.hypot(dx, dy) > 0.5).map((s) => [at(s.t0), at(s.t1)]);
}

/** The pieces of a (local-feet) ring that survive the trim's road buffer — for the curb bands drawn outside the field's faces. */
export function ringMinusTrim(ring, trim) {
  if (!trim || !trim.bufferPaths || !trim.bufferPaths.length) return [ring];
  return clean(minus([toPath(ring)], trim.bufferPaths)).map(fromPath);
}

/* Where the drive aisles dead-end against the keep-out, and the connecting aisles that rejoin them → [{ x0, x1 }] (local, along w).
 * Each blocked stretch of an aisle leaves a dead end on each side of it that does not run out of the field: the runs to its LEFT dead-end at its start, the runs
 * to its RIGHT at its finish. One connecting aisle serves every left-facing dead end (just before the EARLIEST of them, so every aisle reaches it), one every
 * right-facing dead end (just after the LATEST). A road cutting one end of the field makes one; a road crossing the middle makes one on each side of it. */
function connectingAislesOf(lay, w, openRings) {
  if (!lay.aisles || lay.aisles.length < 2) return [];
  const step = Math.max(0.5, Math.min(2, w / 400));
  const deadL = [], deadR = [];                                    // x where a run heading +x stops / a run heading −x stops
  for (const a of lay.aisles) {
    const yc = (a.y0 + a.y1) / 2;
    let blk = null;
    const close = (xEnd) => {
      if (blk.x0 > step) deadL.push(blk.x0);                       // something open before this block runs into it
      if (xEnd < w - step) deadR.push(xEnd);                       // …and something open after it
      blk = null;
    };
    for (let x = step / 2; x < w; x += step) {
      const open = insideRings({ x, y: yc }, openRings);
      if (!open && !blk) blk = { x0: x - step / 2 };
      if (open && blk) close(x - step / 2);
    }
    if (blk) close(w);
  }
  const span = Math.ceil(lay.aisleW / lay.pitch - 1e-6) * lay.pitch;
  const out = [];
  if (deadL.length) {
    const edge = Math.min(...deadL);
    const x0 = Math.floor((edge - lay.aisleW) / lay.pitch + 1e-6) * lay.pitch;
    if (x0 >= -1e-6 && x0 + span <= w + 1e-6) out.push({ x0, x1: x0 + span });
  }
  if (deadR.length) {
    const edge = Math.max(...deadR);
    const x1 = Math.ceil((edge + lay.aisleW) / lay.pitch - 1e-6) * lay.pitch;
    if (x1 - span >= -1e-6 && x1 <= w + 1e-6 && !out.some((c) => c.x0 < x1 && c.x1 > x1 - span)) out.push({ x0: x1 - span, x1 });
  }
  return out;
}

/* The outer rings of `paths` (with any holes inside them) that contain at least one kept stall's centre. Clipper returns outers and holes flat; a hole is
 * assigned to the outer that contains its first point. */
function keepPiecesWith(paths, kept, atLeast = 1, shareOfLargest = 0) {
  const rings = paths.map((p) => ({ p, r: fromPath(p), outer: ClipperLib.Clipper.Orientation(p) }));
  const outers = rings.filter((x) => x.outer), holes = rings.filter((x) => !x.outer);
  const counted = outers.map((o) => ({ o, n: kept.filter((c) => insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, [o.r])).length }));
  const most = Math.max(0, ...counted.map((x) => x.n));
  const out = [];
  for (const { o, n } of counted) {
    if (n < atLeast || n < shareOfLargest * most) continue;
    out.push(o.p);
    for (const hl of holes) if (insideRings(hl.r[0], [o.r])) out.push(hl.p);
  }
  return out;
}

/* The open runs [xa, xb] of each aisle's centreline through `openRings`, and which of them connect to a way in (a field end, or the connecting aisle once
 * that reaches a field end through some aisle). → [{ aisle, runs:[{xa, xb, ok}] }] */
function aisleRunsOf(lay, w, openRings, crosses) {
  const step = Math.max(0.5, Math.min(2, w / 400));
  const out = lay.aisles.map((a) => {
    const yc = (a.y0 + a.y1) / 2, runs = [];
    let start = null;
    for (let x = 0; x <= w + 1e-9; x += step) {
      const xx = Math.min(Math.max(x, 0.01), w - 0.01);
      const open = insideRings({ x: xx, y: yc }, openRings);
      if (open && start == null) start = x;
      if (!open && start != null) { runs.push({ xa: start, xb: x - step }); start = null; }
    }
    if (start != null) runs.push({ xa: start, xb: w });
    return { aisle: a, runs };
  });
  const atEnd = (r) => r.xa <= step + 1e-6 || r.xb >= w - step - 1e-6;
  const meets = (r, c) => r.xa <= c.x1 + 1e-6 && r.xb >= c.x0 - 1e-6;
  const live = crosses.filter((c) => out.some((o) => o.runs.some((r) => atEnd(r) && meets(r, c))));
  for (const o of out) for (const r of o.runs) r.ok = atEnd(r) || live.some((c) => meets(r, c));
  return { list: out, step };
}

/**
 * ⛔ THE ONE ANSWER to "how does this field trim to the roads that cut it?" — read by roadNetBuild (the drawing) and siteMetrics (the count and paved area).
 *   `roads` — visible centerline roads; `stripOf(road)` — the road's pavement ring (world feet), the same strip the renderer paints;
 *   `rowOf(road)` — its designated-ROW band (world ring) or null (`rowRingOf`).
 * Returns null when no road cuts the field (the field is untouched), else
 *   { roadIds, removed:[{band,k}], crosses:[{x0,x1}], lot:[ring], paved:[ring], islands:[ring], lines:[[a,b]], bufferPaths, pavedArea, lotArea } — rings in LOCAL feet.
 */
export function roadTrimOf(el, settings, roads, stripOf, rowOf, openings, entries) {
  /* ⛔ B2671462 — ASKED TWICE PER EDIT, ANSWERED ONCE. The drawing (roadNetBuild) and the Yield count (siteMetrics) both read this, each with its own closures, and
   * while a building (and the lot attached to it) was dragged each paid the whole ~100 ms trim every pointer move. The answer is a function of the field, the settings
   * and the road RINGS the trim actually looks at; so it is remembered per field object (the planner replaces objects wholesale, never mutates them) and per
   * settings object, keyed on a hash of those rings, so a neighbour road that moved, or any value that changed, is a new question, never a stale answer. */
  if (!el || typeof el !== "object" || !stripOf) return roadTrimCompute(el, settings, roads, stripOf, rowOf, openings, entries);
  const sMemo = new Map(), rMemo = new Map();
  const so = (r) => { if (!sMemo.has(r)) sMemo.set(r, stripOf(r)); return sMemo.get(r); };
  const ro = rowOf ? (r) => { if (!rMemo.has(r)) rMemo.set(r, rowOf(r)); return rMemo.get(r); } : rowOf;
  const f = fieldFrame(el), nearEnd = nearLot(el);
  const parts = [];
  for (const r of roads || []) {                                            // the same roads the trim itself considers (see roadTrimCompute)
    if (!r || r.type !== "road" || !Array.isArray(r.pts) || r.pts.length < 2 || r.attachedTo) continue;
    const a = f.toLocal(r.pts[0]), b = f.toLocal(r.pts[r.pts.length - 1]);
    if (nearEnd(a) || nearEnd(b)) continue;
    parts.push(r.id, ringsSig(so(r)), ro ? ringsSig(ro(r)) : "-", r.parkSetbackFt == null ? "" : r.parkSetbackFt);
  }
  parts.push(ringsSig(openings && openings.length ? openings.flat() : []), openings ? openings.length : 0, entries && entries.length ? JSON.stringify(entries) : "");
  const sig = parts.join("|");
  let slot = trimMemo.get(el);
  if (!slot || slot.settings !== settings) { slot = { settings, byRoads: new Map() }; trimMemo.set(el, slot); }
  if (slot.byRoads.has(sig)) return slot.byRoads.get(sig);
  const out = roadTrimCompute(el, settings, roads, so, ro, openings, entries);
  if (slot.byRoads.size >= 4) slot.byRoads.clear();
  slot.byRoads.set(sig, out);
  return out;
}
const trimMemo = new WeakMap();
/** a fast structural hash of ring coordinates at the trim's own 0.01 ft grid (two independent 32-bit sums + the count: a different ring is a different question) */
function ringsSig(rings) {
  if (!rings || !rings.length) return "0";
  let a = 0x811c9dc5, b = 0x1b873593, n = 0;
  const walk = (ring) => { for (let i = 0; i < ring.length; i++) { const q = ring[i], x = Math.round(q.x * SC) | 0, y = Math.round(q.y * SC) | 0; a = Math.imul(a ^ x, 16777619); a = Math.imul(a ^ y, 16777619); b = Math.imul(b + x, 0x85ebca6b) ^ (b >>> 13); b = Math.imul(b + y, 0xc2b2ae35) ^ (b >>> 15); n++; } a = Math.imul(a ^ 0x9e37, 16777619); };
  if (Array.isArray(rings[0])) for (const ring of rings) walk(ring); else walk(rings);
  return `${n}:${a >>> 0}:${b >>> 0}`;
}
/** is a point (the lot's own feet) on the lot or within a road end's snap of it? A shaped lot answers by its outline, not by the rectangle round it. */
function nearLot(el) {
  const shape = slantOf(el), w = el.w, h = el.h, E = END_SNAP_FT;
  return (l) => l.x > -E && l.x < w + E && l.y > -E && l.y < h + E && (!shape || distOutside(l, shape) < E);
}
/* THE LOT'S OWN SHAPE AS KEEP-OUT (owner pick B, 2026-12-29; lib/lotShape.js). Everything beyond a slanted side is closed ground, exactly as if a road ran there, so
 * the drive along the edge, the islands and the reachability rules below apply to it unchanged. A side that lies on the lot's rectangle closes nothing: the rows and
 * drives there are the rectangle's own. Each free side gives a deep quad outward (run on past a corner it shares with a side on the rectangle), and the wedge
 * outside a corner between two free sides. */
export function shapeKeepOut(el) {
  const whole = slantOf(el), w = el.w, h = el.h;
  if (!whole) return [];
  const solid = (r) => { const q = toPath(r); if (!ClipperLib.Clipper.Orientation(q)) q.reverse(); return q; };
  const parts = clean(meet([solid(whole)], [toPath(rectRing(0, 0, w, h))]));   // a split lot's piece carries the whole lot's outline: only its own part counts
  if (!parts.length) return [toPath(rectRing(-SHAPE_FAR_FT, -SHAPE_FAR_FT, w + SHAPE_FAR_FT, h + SHAPE_FAR_FT))];
  const quads = [];
  for (const path of parts) {
    const pts = fromPath(path), n = pts.length, free = freeSides(pts, w, h), F = SHAPE_FAR_FT;
    let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
    const sg = area > 0 ? 1 : -1, out = (u) => ({ x: u.y * sg, y: -u.x * sg });
    for (let i = 0; i < n; i++) {
      if (!free[i]) continue;
      const a = pts[i], b = pts[(i + 1) % n], c = pts[(i + 2) % n], u = unit(b.x - a.x, b.y - a.y), o = out(u);
      const pa = free[(i - 1 + n) % n] ? a : { x: a.x - u.x * F, y: a.y - u.y * F }, pb = free[(i + 1) % n] ? b : { x: b.x + u.x * F, y: b.y + u.y * F };
      quads.push(solid([pa, pb, { x: pb.x + o.x * F, y: pb.y + o.y * F }, { x: pa.x + o.x * F, y: pa.y + o.y * F }]));
      if (!free[(i + 1) % n]) continue;
      const v = unit(c.x - b.x, c.y - b.y), m = out(v);
      if ((u.x * v.y - u.y * v.x) * sg <= 0) continue;                                     // an inside corner has no wedge
      quads.push(solid([b, { x: b.x + o.x * F, y: b.y + o.y * F }, { x: b.x + (o.x + m.x) * F, y: b.y + (o.y + m.y) * F }, { x: b.x + m.x * F, y: b.y + m.y * F }]));
    }
  }
  return quads.length ? clean(minus(union(quads), parts)) : [];
}
const SHAPE_FAR_FT = 3000;

/* THE WAY IN (a road that ends on a shaped lot's edge). It is paved, road-wide, from the edge through anything planted to the first drive or aisle; a stall it
 * touches goes, and what is left of that stall is planted beside it. `entries` = [{ p, d, hw }] in the lot's own feet (d = unit, into the lot). */
const ENTRY_REACH_FT = 140;
function openEntries(res, entries, lay, ground) {
  if (!entries || !entries.length || !res.lot.length) return res;
  const P = (rings) => rings.map(toPath), aisles = lay.aisles.length ? meet(lay.aisles.map((a) => toPath(rectRing(-1e4, a.y0, 1e4, a.y1))), P(res.paved)) : [];
  const goal = union(aisles, P(res.drives || [])).map(fromPath), strips = [], behind = [];
  if (!goal.length) return res;
  const straightOn = (p, d, hw) => { for (let t = 0.5; t <= ENTRY_REACH_FT + hw; t += 0.5) if (insideRings({ x: p.x + d.x * t, y: p.y + d.y * t }, goal)) return true; return false; };
  for (const { p, d: d0, hw } of entries) {
    // a road that comes in at a slant and would miss every drive turns square to the rows at the edge
    const d = straightOn(p, d0, hw) ? d0 : [{ x: 0, y: Math.sign(d0.y) || 1 }, { x: Math.sign(d0.x) || 1, y: 0 }].find((q) => straightOn(p, q, hw)) || d0;
    const n = { x: -d.y, y: d.x }, hitAt = (s) => { for (let t = 0.5; t <= ENTRY_REACH_FT + hw; t += 0.5) if (insideRings({ x: p.x + n.x * s + d.x * t, y: p.y + n.y * s + d.y * t }, goal)) return t; return null; };
    const reach = [-hw + 0.5, 0, hw - 0.5].map(hitAt), mid = reach[1];
    if (mid == null || (mid <= 0.5 && reach[0] === 0.5 && reach[2] === 0.5)) continue;          // it already arrives on a drive
    const L = Math.max(mid, ...reach.filter((t) => t != null && t < mid + 2 * hw)) + 1, at = (s, t) => ({ x: p.x + n.x * s + d.x * t, y: p.y + n.y * s + d.y * t });
    const slack = 2 * hw * Math.abs(d.x * d0.y - d.y * d0.x);          // a slanted end leaves a wedge behind its middle; a square one leaves none, and the road itself lies there
    strips.push(solidPath([at(-hw, -slack), at(hw, -slack), at(hw, L), at(-hw, L)])); behind.push(solidPath([at(-hw, -2 * hw), at(hw, -2 * hw), at(hw, 1), at(-hw, 1)]));
  }
  if (!strips.length) return res;
  const strip = clean(union(meet(strips, ground || P(res.lot)), meet(behind, P(res.lot)))), lot0 = clean(union(P(res.lot), strip));   // it crosses the lawn a shaped lot leaves inside its outline
  if (!strip.length) return res;
  const cover = coverer(strip), gone = new Set(res.removed.map((r) => `${r.band}:${r.k}`)), back = new Set(res.restored || []), removed = [...res.removed], cut = [], lost = new Set();
  for (const c of lay.cells) {
    const k = `${c.band}:${c.k}`;
    if (gone.has(k) || (c.island && !back.has(k)) || cover(c.x0, c.y0, c.x1, c.y1) <= DRIVE_TOUCH_SQFT) continue;
    cut.push(toPath(rectRing(c.x0, c.y0, c.x1, c.y1)));
    if (c.island) lost.add(k); else removed.push({ band: c.band, k: c.k });
  }
  const outside = minus([toPath(rectRing(-1e4, -1e4, 1e4, 1e4))], lot0);
  const planted = ClipperLib.Clipper.CleanPolygons(union(minus(union(P(res.islands), cut), strip), outside), 0.03 * SC);
  const stay = lay.cells.filter((c) => { const k = `${c.band}:${c.k}`; return c.island ? back.has(k) && !lost.has(k) : !removed.some((r) => r.band === c.band && r.k === c.k); }).map((c) => toPath(rectRing(c.x0, c.y0, c.x1, c.y1)));
  const islandsP = wholeIslands(meet(minus(grow(grow(planted, -ISLAND_NOSE_FT), ISLAND_NOSE_FT), strip), lot0), stay, strip, lot0, lay.pitch * (lay.cells[0].y1 - lay.cells[0].y0)), pavedP = clean(minus(lot0, islandsP));
  const islands = islandsP.map(fromPath);
  return {
    ...res, removed, islands, lot: lot0.map(fromPath), edge: res.lot, lotArea: areaOf(lot0), paved: pavedP.map(fromPath), pavedArea: areaOf(pavedP),
    ...(res.restored ? { restored: res.restored.filter((k) => !lost.has(k)) } : {}),
    islandTrees: (res.islandTrees || []).filter((c) => insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, islands)),
  };
}
/** a shaped lot no stall fits in is still paved ground, not a hole */
function bareShape(shape, bufferPaths, removed) {
  const q = toPath(shape); if (!ClipperLib.Clipper.Orientation(q)) q.reverse();
  const lotP = clean(minus([q], bufferPaths)), rings = lotP.map(fromPath);
  return { removed, restored: [], crosses: [], drives: [], lot: rings, paved: rings, islands: [], lines: [], islandTrees: [], planting: { count: 0, sf: 0 }, pavedArea: areaOf(lotP), lotArea: areaOf(lotP) };
}
const allRemoved = (lay) => lay.cells.filter((c) => !c.island).map((c) => ({ band: c.band, k: c.k }));

/** the answer for a shaped lot with no road round it (null for a plain rectangle); same rings, same memo */
export const shapeTrimOf = (el, settings) => (slantOf(el) ? roadTrimOf(el, settings, [], () => null) : null);

function roadTrimCompute(el, settings, roads, stripOf, rowOf, openings, entries) {
  const shape = slantOf(el);
  const lay = snugLayout(stallFieldLayout(el, settings), shape, el.w, el.h);
  if (!lay || !lay.cells.length) return shape ? { roadIds: [], bufferPaths: [], ...bareShape(shape, [], []) } : null;
  const f = fieldFrame(el), w = el.w, h = el.h;
  const near = nearLot(el);
  const cellPath = (c) => toPath(rectRing(c.x0, c.y0, c.x1, c.y1));
  const cellArea = (c) => (c.x1 - c.x0) * (c.y1 - c.y0) || 1;

  const keepOuts = [], back = parkSetbackFor(el, settings);
  /* A connected lot's own end drives and cross aisles hold no stall cells, so a road that only reaches one of them (Goose Creek PIII: the angled drive clips the
   * looped lot's corner) must be looked for there too; otherwise the lot is painted straight under the road. Measured against one stall's area, like a stall. */
  const drivesP = lay.connect ? lay.connect.crosses.map((c) => toPath(rectRing(c.x0, c.y0, c.x1, c.y1))) : [];
  const touched = new Set();
  for (const r of roads || []) {
    if (!r || r.type !== "road" || !Array.isArray(r.pts) || r.pts.length < 2 || r.attachedTo) continue;
    if (near(f.toLocal(r.pts[0])) || near(f.toLocal(r.pts[r.pts.length - 1]))) continue;   // a drive junction, not a crossing
    const strip = stripOf ? stripOf(r) : null;
    if (!strip || strip.length < 3) continue;
    const row = rowOf ? rowOf(r) : null;
    const rings = [strip, ...(row && row.length >= 3 ? [row] : [])].map((ring) => ring.map((p) => f.toLocal(p)));
    const xs = rings.flat().map((p) => p.x), ys = rings.flat().map((p) => p.y);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    if (bx1 + back <= 0 || bx0 - back >= w || by1 + back <= 0 || by0 - back >= h) continue;
    const kp0 = union(rings.map(toPath));
    const kp = back > 0 ? grow(kp0, back) : kp0;                   // the keep-out: pavement (+ ROW) + the road's parking setback
    let cuts = false;
    const hits = [];
    const kpCover = coverer(kp);
    for (const c of lay.cells) {
      if (c.x1 <= bx0 - back || c.x0 >= bx1 + back || c.y1 <= by0 - back || c.y0 >= by1 + back) continue;
      const fr = kpCover(c.x0, c.y0, c.x1, c.y1) / cellArea(c);
      /* With a setback, a stall inside it is a stall against the road — the road trims the field even if it only runs alongside. With none (an internal
       * drive aisle), only a road that really CUTS the field (covers > TRIM_CUT_FRACTION of a stall) trims; a skim leaves it exactly as it was. */
      if (fr > (back > 0 ? TRIM_TOUCH_FRACTION : TRIM_CUT_FRACTION)) cuts = true;
      if (fr > TRIM_TOUCH_FRACTION) hits.push(`${c.band}:${c.k}`);
    }
    if (!cuts && drivesP.length && areaOf(meet(drivesP, kp)) > (back > 0 ? TRIM_TOUCH_FRACTION : TRIM_CUT_FRACTION) * cellArea(lay.cells[0])) cuts = true;
    if (!cuts) continue;
    keepOuts.push({ roadId: r.id, paths: kp });
    hits.forEach((k) => touched.add(k));
  }
  const closed = shape ? shapeKeepOut(el) : [];
  if (closed.length) {
    keepOuts.push({ roadId: null, paths: closed });
    const cover = coverer(closed);
    for (const c of lay.cells) if (cover(c.x0, c.y0, c.x1, c.y1) / cellArea(c) > TRIM_TOUCH_FRACTION) touched.add(`${c.band}:${c.k}`);
  }
  if (!keepOuts.length) return null;
  const roadIds = keepOuts.map((k) => k.roadId).filter((id) => id != null);
  const rectP = groundOf(lay, w, h);
  if (!closed.length) return layTrim({ lay, el, w, h, roadIds, rectP, bufferPaths: union(keepOuts.flatMap((k) => k.paths)), touched, closed, shape, openings, entries });

  /* A SHAPED LOT. Its edge is one smooth line first (the outline and a street's setback meet at an angle that no drive would be built to), then the outer drive is laid
   * each way lib/lotShapeDrive.js offers and the way with the most stalls wins (see `score`). */
  const raw = union(keepOuts.flatMap((k) => k.paths)), open0 = clean(minus(rectP, raw));
  const bends = softCornerCaps(open0.filter((q) => ClipperLib.Clipper.Orientation(q)).map(fromPath), () => true, (turn) => (turn < EASY_BEND ? Math.min(EASY_BEND_R, EASY_BEND_CUT / (1 / Math.cos(turn / 2) - 1)) : 0));
  const bufferPaths = bends.length ? union(raw, bends) : raw, ground = clean(minus(rectP, bufferPaths)), openRings = ground.map(fromPath);
  const at = (extra, bandFrom, gaps = [], draft = true) => layTrim({ draft, gaps, lay, el, w, h, roadIds, rectP, bufferPaths: extra ? union(bufferPaths, meet(extra, rectP)) : bufferPaths, bandFrom: bandFrom || bufferPaths, touched: extra ? touching(lay, extra, touched) : touched, closed, shape, openings, entries, ground });
  const sides = freeEnds(shape, w, h);
  const total = lay.cells.filter((c) => !c.island).length, stalls = (r) => total - r.removed.length + (r.restored || []).length;
  /* Planted ground with no stall on it counts against a way (WASTE_SQFT of it is worth one stall), so a drive that leaves a row-long strip in the middle of the lot loses
   * to one that runs against the row for a stall or two less. */
  const score = (r) => stalls(r) - r.planted / WASTE_SQFT;
  let best = at(null), n = score(best), pick = [null, null, []];                    // each way is only counted here; the winner alone is drawn
  for (const way of lay.kind === "car" ? sideDrives({ lay, w, h, openRings, sides }) : []) {
    const beyond = union(way.flatMap((q) => q.closed.map(solidPath))), rows = new Set(way.flatMap((q) => q.rows)), cover = coverer(bufferPaths);
    const fits = longRuns(lay.cells.filter((c) => rows.has(c.band) && cover(c.x0, c.y0, c.x1, c.y1) / cellArea(c) <= TRIM_TOUCH_FRACTION));
    /* the drive no longer runs outside this row, so a cross aisle has nothing to reach through it: its slot is one island with the row ends beside it, not a bite out of the edge */
    const gaps = ((lay.connect && lay.connect.crosses) || []).filter((c) => c.end == null).flatMap((x) => [...rows].map((b) => { const m = fits.filter((c) => c.band === b); return m.some((c) => Math.abs(c.x1 - x.x0) < 0.5) && m.some((c) => Math.abs(c.x0 - x.x1) < 0.5) ? toPath(rectRing(x.x0, m[0].y0, x.x1, m[0].y1)) : null; })).filter(Boolean);
    const stay = [...fits.map(cellPath), ...gaps], mine = [stay.length ? clean(minus(beyond, stay)) : beyond, union(bufferPaths, beyond), gaps], r = at(...mine), k = score(r) - way.reduce((t, q) => t + q.shifts, 0) * SHIFT_STALLS;
    if (k > n + 0.02 || (k > n - 0.02 && r.ground < best.ground - 1)) { best = r; n = k; pick = mine; }
  }
  return at(...pick, false);
}
const WASTE_SQFT = 500, SHIFT_STALLS = 3;          // …and every time the drive moves over counts against it too: straight is better
/** the cells that stand in a run of at least MIN_RUN_CAR stalls, the islands inside it with them */
function longRuns(cells) {
  const out = [], sorted = [...cells].sort((p, q) => p.band - q.band || p.k - q.k);
  let run = [];
  const flush = () => { if (run.filter((c) => !c.island).length >= MIN_RUN_CAR) out.push(...run); run = []; };
  for (const c of sorted) { const p = run[run.length - 1]; if (p && (p.band !== c.band || p.k + 1 !== c.k)) flush(); run.push(c); }
  flush();
  return out;
}
const EASY_BEND = (50 * Math.PI) / 180, EASY_BEND_R = 120, EASY_BEND_CUT = 1.5;      // a shaped lot's edge turns a bend gentler than this on a wide curve that takes next to no ground
const solidPath = (r) => { const q = toPath(r); if (!ClipperLib.Clipper.Orientation(q)) q.reverse(); return q; };
/** does a free side of the outline face the y = 0 side of the lot, the y = h side, or both? */
function freeEnds(shape, w, h) {
  const spin = Math.sign(shape.reduce((t, a, i) => { const b = shape[(i + 1) % shape.length]; return t + a.x * b.y - b.x * a.y; }, 0)), out = { top: false, bottom: false };
  freeSides(shape, w, h).forEach((f, i) => { const d = Math.sign(Math.round(shape[(i + 1) % shape.length].x * 10) - Math.round(shape[i].x * 10)); if (f && d) out[d === spin ? "top" : "bottom"] = true; });
  return out;
}
function touching(lay, paths, was) {
  const cover = coverer(paths), out = new Set(was);
  for (const c of lay.cells) if (cover(c.x0, c.y0, c.x1, c.y1) > TRIM_TOUCH_FRACTION * (c.x1 - c.x0) * (c.y1 - c.y0)) out.add(`${c.band}:${c.k}`);
  return out;
}
/** a shaped lot's edge aisle is one aisle wide: the lot's spare depth is lawn beyond it, never a wider drive that the edge then eats into */
function snugLayout(lay, shape, w, h) {
  if (!lay || !shape || !lay.aisles.length || !(lay.aisleW > 0)) return lay;
  const A = lay.aisleW, { top, bottom } = freeEnds(shape, w, h);
  // spare depth outside the last row that is too narrow for a drive is no aisle: that row faces the one behind it
  const real = lay.aisles.filter((a) => !((top && a.y0 < 0.01) || (bottom && a.y1 > h - 0.01)) || a.y1 - a.y0 >= A - 0.01 || lay.aisles.length < 2);
  const aisles = real.map((a) => ({ y0: top && a.y0 < 0.01 ? Math.max(0, a.y1 - A) : a.y0, y1: bottom && a.y1 > h - 0.01 ? Math.min(h, a.y0 + A) : a.y1 }));
  const y0 = Math.min(...aisles.map((a) => a.y0)), y1 = Math.max(...aisles.map((a) => a.y1));
  return { ...lay, aisles, ...(lay.connect ? { connect: { ...lay.connect, crosses: lay.connect.crosses.map((c) => ({ ...c, y0: Math.max(c.y0, y0), y1: Math.min(c.y1, y1) })) } } : {}) };
}

/* the lot laid out round one keep-out. `bandFrom` = what the drive follows, when that is not all of the keep-out (a row outside the drive keeps its stalls) */
function layTrim({ draft = false, gaps = [], lay, el, w, h, roadIds, rectP, bufferPaths, bandFrom = bufferPaths, touched, closed, shape, openings, entries, ground = null }) {
  const cellPath = (c) => toPath(rectRing(c.x0, c.y0, c.x1, c.y1));
  /* a shaped lot's last word: its entry roads opened up, and paved ground where no stall fits */
  const finish = (r) => (closed.length ? openEntries(r.lot.length ? r : { ...r, ...bareShape(shape, bufferPaths, allRemoved(lay)) }, entries, lay, ground) : r);

  /* A piece of the field the road cuts off is part of the lot only if it is a real parking area of its own: at least a short row of whole stalls AND at
   * least SPLIT_PIECE_SHARE of the biggest piece's. A pocket of a few stalls stranded across the road (reached only past the field's end) is dropped — a civil
   * plan would not stripe it, and it would otherwise earn a connecting aisle of its own. A road straight through the middle leaves two real halves: both stay. */
  const minRunAll = lay.kind === "car" ? MIN_RUN_CAR : MIN_RUN_TRAILER;
  const untouched = lay.cells.filter((c) => !c.island && !touched.has(`${c.band}:${c.k}`));
  const openP = keepPiecesWith(clean(minus(rectP, bufferPaths)), untouched, minRunAll, SPLIT_PIECE_SHARE);
  const openRings = openP.map(fromPath);

  /* A road that cuts across the drive aisles of a field with two or more of them gets a DRIVE ALONG THE ROAD (owner 2026-12-21, option B): see driveTrimOf. */
  const cut = aisleCutBy(lay, w, openRings);
  if (cut || lay.connect) {
    const dt = driveTrimOf({ draft, gaps, lay, w, h, bufferPaths, bandFrom, openP, openRings, touched, along: cut, open: openingPaths(el, openings), shaped: closed.length > 0 });
    if (dt) return draft ? dt : finish({ roadIds, bufferPaths, ...dt });
  }

  const crosses = connectingAislesOf(lay, w, openRings);
  /* A connecting aisle runs between the OUTERMOST aisles only — it links aisles; carried on over the outer rows to the field's edge it would be a stub serving
   * nothing, and those outer rows keep their stalls (they face an aisle that is still open there). */
  const ay0 = Math.min(...lay.aisles.map((a) => a.y0)), ay1 = Math.max(...lay.aisles.map((a) => a.y1));
  for (const x of crosses) { x.y0 = ay0; x.y1 = ay1; }
  const inCross = (c) => crosses.some((x) => c.x1 > x.x0 + 1e-6 && c.x0 < x.x1 - 1e-6 && c.y1 > x.y0 + 1e-6 && c.y0 < x.y1 - 1e-6);
  const { list: aisleRuns, step: aisleStep } = aisleRunsOf(lay, w, openRings, crosses);
  if (closed.length) for (const o of aisleRuns) for (const r of o.runs) r.ok = true;   // a shaped lot is entered wherever its road arrives, not only at the rectangle's ends
  const reachable = (c) => {
    const facing = aisleRuns.filter((o) => Math.abs(o.aisle.y0 - c.y1) < 0.01 || Math.abs(o.aisle.y1 - c.y0) < 0.01);
    if (!facing.length) return true;                              // served from outside the field — not judged here
    return facing.some((o) => o.runs.some((r) => r.ok && r.xa <= c.x0 + 0.01 && r.xb >= c.x1 - 0.01));
  };
  const state = new Map();                                        // "band:k" → "keep" | "island" | "cross"
  for (const c of lay.cells) {
    const key = `${c.band}:${c.k}`;
    const onLot = insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings);   // not on a dropped scrap across the road
    state.set(key, c.island ? "manual" : touched.has(key) || !onLot ? "island" : inCross(c) ? "cross" : !reachable(c) ? "island" : "keep");
  }
  /* A row the trim breaks up keeps only runs worth parking in: a run of fewer than MIN_RUN stalls left between the road, a connecting aisle or an island is
   * planted (a civil plan ends a row on a landscape island, it does not leave one or two orphan stalls). A band no road touched is never judged. */
  const minRun = lay.kind === "car" ? MIN_RUN_CAR : MIN_RUN_TRAILER;
  const byBand = new Map();
  for (const c of lay.cells) { if (!byBand.has(c.band)) byBand.set(c.band, []); byBand.get(c.band).push(c); }
  for (const cells of byBand.values()) {
    cells.sort((p, q) => p.k - q.k);
    if (cells.every((c) => state.get(`${c.band}:${c.k}`) === "keep" || c.island)) continue;   // a band only the owner's own islands break is not judged
    let run = [];
    const flush = () => { if (run.length && run.length < minRun) run.forEach((c) => state.set(`${c.band}:${c.k}`, "island")); run = []; };
    for (const c of cells) { if (state.get(`${c.band}:${c.k}`) === "keep") run.push(c); else flush(); }
    flush();
  }
  // the person's islands are spread again over whatever the road left of a row, as under a drive (owner 2026-12-29)
  const keyOf = (c) => `${c.band}:${c.k}`, onLotAt = (c) => insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings);
  if (lay.kind === "car" && lay.islandSpec) {
    const segs = stretchesOf({ lay, byBand, state, key: keyOf, usable: (c) => (c.island ? !touched.has(keyOf(c)) && !inCross(c) && onLotAt(c) && reachable(c) : state.get(keyOf(c)) === "keep"), opened: () => false });
    spreadIslands({ lay, segs, state, key: keyOf });
  }
  const removed = [], restored = [], islandCells = [], keptCells = [], kept = [], manualKept = [];
  for (const c of lay.cells) {
    const st = state.get(keyOf(c));
    if (st === "keep") { keptCells.push(cellPath(c)); kept.push(c); if (c.island) restored.push(keyOf(c)); continue; }
    if (st === "placed") removed.push({ band: c.band, k: c.k });
    if (st === "manual" || st === "placed") {                                         // the owner's island: the layout already left it out of the count, so it is never `removed`
      if (!touched.has(`${c.band}:${c.k}`) && insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings)) { keptCells.push(cellPath(c)); islandCells.push(cellPath(c)); manualKept.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }); }
      continue;
    }
    removed.push({ band: c.band, k: c.k });
    if (st === "island") islandCells.push(cellPath(c));
  }
  if (draft) { const ground = areaOf(openP); return { removed, restored, ground, planted: Math.max(0, ground - areaOf(keptCells) - aisleRuns.reduce((t, o) => t + o.runs.reduce((q, r) => q + (r.ok ? (r.xb - r.xa) * (o.aisle.y1 - o.aisle.y0) : 0), 0), 0)) }; }
  /* An aisle is paved only as far as it does something: from its way in (a field end, the connecting aisle) to the farthest stall it serves. A stretch past that
   * — a stub dead-ending at the planting strip — is planted. */
  for (const o of aisleRuns) {
    const serves = kept.filter((c) => Math.abs(o.aisle.y0 - c.y1) < 0.01 || Math.abs(o.aisle.y1 - c.y0) < 0.01);
    for (const r of o.runs) {
      if (!r.ok) { islandCells.push(toPath(rectRing(r.xa, o.aisle.y0, r.xb, o.aisle.y1))); continue; }
      const left = r.xa <= aisleStep + 1e-6, right = r.xb >= w - aisleStep - 1e-6;
      if (left && right) continue;
      const mine = serves.filter((c) => c.x0 >= r.xa - 0.01 && c.x1 <= r.xb + 0.01);
      const xsNeed = [...mine.flatMap((c) => [c.x0, c.x1]), ...crosses.filter((x) => r.xa <= x.x1 + 1e-6 && r.xb >= x.x0 - 1e-6).flatMap((x) => [x.x0, x.x1])];
      const lo = left ? r.xa : Math.min(...xsNeed, r.xb), hi = right ? r.xb : Math.max(...xsNeed, r.xa);
      if (lo > r.xa + 0.01) islandCells.push(toPath(rectRing(r.xa, o.aisle.y0, lo, o.aisle.y1)));
      if (hi < r.xb - 0.01) islandCells.push(toPath(rectRing(hi, o.aisle.y0, r.xb, o.aisle.y1)));
    }
  }
  const crossP = crosses.map((x) => toPath(rectRing(x.x0, x.y0, x.x1, x.y1)));
  /* The lot is the part of the field on THIS side of the road: a piece the road cuts off with no stall left on it is not part of the lot at all. */
  const lotAll = clean(union(openP, keptCells));
  const lotP = keepPiecesWith(lotAll, kept);
  /* Planted area = the island cells and dead aisle, never a connecting aisle; its corners are rounded (an island nose is a curb radius, not a square corner).
   * The world outside the lot joins it before the rounding so an island's edge ON the lot edge stays straight. */
  const outsideP = minus([toPath(rectRing(-1e4, -1e4, w + 1e4, h + 1e4))], lotP);
  const plantedRaw = union(minus(union(islandCells), crossP), outsideP);
  const planted = minus(grow(grow(plantedRaw, -ISLAND_NOSE_FT), ISLAND_NOSE_FT), crossP);
  const pavedP = clean(minus(lotP, planted));
  const islandsP = clean(meet(lotP, planted));
  const paved = pavedP.map(fromPath);
  const lines = [];
  for (const a of lay.aisles) { const yc = (a.y0 + a.y1) / 2; lines.push(...clipSegmentToRings({ x: 0, y: yc }, { x: w, y: yc }, paved)); }
  for (const x of crosses) { const xc = (x.x0 + x.x1) / 2; lines.push(...clipSegmentToRings({ x: xc, y: x.y0 }, { x: xc, y: x.y1 }, paved)); }
  return finish({
    roadIds, removed, restored, planting: plantedTally(manualKept, [], lay.islandSpec ? lay.islandSpec.width : 1), crosses: crosses.map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 })),
    lot: lotP.map(fromPath), paved, islands: islandsP.map(fromPath), lines,
    islandTrees: manualKept.filter((c) => insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, islandsP.map(fromPath))),   // the owner's island cells that survive as planting (a connecting aisle or a cut-off piece can take one): the canvas plants one tree in each (constraint #72)
    bufferPaths, pavedArea: areaOf(pavedP), lotArea: areaOf(lotP),
  });
}

/* Does the trim cut across a drive aisle of a field that has two or more of them? (A field with one aisle has nothing to connect.) */
function aisleCutBy(lay, w, openRings) {
  if (!lay.aisles || lay.aisles.length < 2) return false;
  const step = Math.max(0.5, Math.min(2, w / 400));
  return lay.aisles.some((a) => {
    const yc = (a.y0 + a.y1) / 2;
    for (let x = step / 2; x < w; x += step) if (!insideRings({ x, y: yc }, openRings)) return true;
    return false;
  });
}

/* THE DRIVE ALONG THE ROAD (owner 2026-12-21: "It should be B", picked from four looks rendered on the Goose Creek plan, replacing the stair-step edge and the
 * square connecting aisle of 2026-11-24). Where a road cuts across a field's drive aisles:
 *   • a drive aisle (one aisle width, `lay.aisleW`) runs ALONG the road's keep-out edge, parallel to the road, across the whole field depth, and every
 *     drive aisle runs into it, so traffic loops instead of dead-ending (it is the connecting aisle, laid along the road instead of square across the lot);
 *   • every row stops where the drive begins: whole stalls only, a stall the keep-out or the drive covers more than TRIM_TOUCH_FRACTION of is dropped;
 *   • the leftover corner between a row's last stall and the drive is a small curbed landscape island (rounded nose, ISLAND_NOSE_FT), never bare pavement;
 *   • the edge along the road is one straight (or curving, with the road) curb;
 *   • the same reachability, min-run and scrap rules as before: a kept stall faces an aisle that reaches a field end or a drive that does.
 * Derived at read time like everything else here; nothing is stored. Returns the roadTrimOf fields (minus roadIds / bufferPaths) or null. */
/* The loop's turns are SOFTENED (owner 2026-12-22: "it literally hits … at hard ass angles … soften those. A little bit."): where the drive turns into an
 * aisle or the cross aisle, the dashed centre line turns on a curve of radius LOOP_TURN_R and the paving's outer edge on one of LOOP_TURN_R plus half
 * an aisle (the same curve, offset). A quadratic curve through the corner, tangent to both legs. */
export const LOOP_TURN_R = 15;
const MIN_SOFT_TURN = (8 * Math.PI) / 180;               // a kink of less than this reads as straight
const quadPts = (a, v, b, n = 10) => Array.from({ length: n - 1 }, (_, i) => { const t = (i + 1) / n, u = 1 - t; return { x: u * u * a.x + 2 * u * t * v.x + t * t * b.x, y: u * u * a.y + 2 * u * t * v.y + t * t * b.y }; });
const stepsFor = (turn) => Math.max(6, Math.ceil(turn / ((3 * Math.PI) / 180)));   // about 3° per step, so the curve reads smooth
const unit = (dx, dy) => { const L = Math.hypot(dx, dy) || 1; return { x: dx / L, y: dy / L }; };
const turnOf = (u1, u2) => Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
// the point `d` along a ring from vertex i, walking backward (dir -1) or forward (+1)
function alongRing(ring, i, dir, d) {
  const n = ring.length;
  let cur = ring[i], left = d;
  for (let k = 1; k < n; k++) {
    const nx = ring[(i + dir * k + n * 4) % n], L = Math.hypot(nx.x - cur.x, nx.y - cur.y);
    if (L >= left) return { x: cur.x + ((nx.x - cur.x) * left) / L, y: cur.y + ((nx.y - cur.y) * left) / L };
    left -= L; cur = nx;
  }
  return cur;
}
/** Caps to cut off the CONVEX corners of `rings` that `want(v, inward)` picks, so each corner becomes a curve of radius `r`. Paths (clipper units). */
function softCornerCaps(rings, want, radius) {
  const caps = [];
  for (const ring of rings) {
    const n = ring.length;
    if (n < 3) continue;
    let area = 0;
    for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
    for (let i = 0; i < n; i++) {
      const v = ring[i], pv = ring[(i - 1 + n) % n], nv = ring[(i + 1) % n];
      const u1 = unit(v.x - pv.x, v.y - pv.y), u2 = unit(nv.x - v.x, nv.y - v.y);
      const cross = u1.x * u2.y - u1.y * u2.x;
      if (cross * area <= 0) continue;                                    // concave (or straight): not a corner to cut
      const turn = turnOf(u1, u2);
      if (turn < MIN_SOFT_TURN) continue;
      const r = typeof radius === "function" ? radius(turn) : radius, bis = unit(u2.x - u1.x, u2.y - u1.y);
      if (!want(v, { x: v.x + bis.x * 2, y: v.y + bis.y * 2 })) continue;
      // never cut past half the leg to the next corner either way (a short leg or a sharp tip keeps its shape instead of being torn)
      const leg = (dir) => { let L = 0; for (let k = 1; k < n; k++) { const p0 = ring[(i + dir * (k - 1) + n * 4) % n], p1 = ring[(i + dir * k + n * 4) % n], p2 = ring[(i + dir * (k + 1) + n * 4) % n];
        L += Math.hypot(p1.x - p0.x, p1.y - p0.y); if (turnOf(unit(p1.x - p0.x, p1.y - p0.y), unit(p2.x - p1.x, p2.y - p1.y)) >= MIN_SOFT_TURN) break; } return L; };
      const t = Math.min(r * Math.tan(turn / 2), 0.45 * leg(-1), 0.45 * leg(1));
      if (t < 0.5) continue;
      const a = alongRing(ring, i, -1, t), b = alongRing(ring, i, 1, t);
      caps.push(toPath([a, v, b, ...quadPts(a, v, b, stepsFor(turn)).reverse()]));
    }
  }
  return caps;
}
/** Segments that meet end to end at a turn get the turn rounded: each is cut back and a curve of radius `r` joins them. */
function softLineTurns(lines, r) {
  const segs = lines.map(([a, b]) => [{ ...a }, { ...b }]);
  const same = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.05;
  const extra = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    for (const ei of [0, 1]) for (const ej of [0, 1]) {
      const s1 = segs[i], s2 = segs[j];
      if (!same(s1[ei], s2[ej])) continue;
      const v = s1[ei], o1 = s1[1 - ei], o2 = s2[1 - ej];
      const u1 = unit(v.x - o1.x, v.y - o1.y), u2 = unit(o2.x - v.x, o2.y - v.y);
      const turn = turnOf(u1, u2);
      if (turn < MIN_SOFT_TURN) continue;
      const L1 = Math.hypot(v.x - o1.x, v.y - o1.y), L2 = Math.hypot(o2.x - v.x, o2.y - v.y);
      const t = Math.min(r * Math.tan(turn / 2), 0.45 * L1, 0.45 * L2);
      const a = { x: v.x - u1.x * t, y: v.y - u1.y * t }, b = { x: v.x + u2.x * t, y: v.y + u2.y * t };
      const pts = [a, ...quadPts(a, { ...v }, b, stepsFor(turn)), b];
      for (let k = 0; k + 1 < pts.length; k++) extra.push([pts[k], pts[k + 1]]);
      s1[ei] = a; s2[ej] = b;
    }
  }
  return [...segs, ...extra].filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 0.05);
}

/* THE LOT'S OWN CONNECTIONS (owner 2026-12-22; lib/parkingConnect.js): its end drives and cross aisles are pavement like the drive along a road, its corners and
 * row-end caps are planted, and the dashed lines join them. `connectTrimOf` is the answer for a lot no road trims; cached on the lot's own shape and setting, so
 * moving the lot (or anything else on the plan) costs nothing. */
const connectCache = boundedCache(64);
const CONNECT_KEYS = ["stallW", "stallDepth", "aisle", "parkAngle", "flipDepth", "islands", "connect", "splitBands", "splitAisles", "splitIslandSpec", "splitParts"];
export function connectTrimOf(el, settings, openings) {
  if (!isRectStallField(el) || el.type !== "parking") return null;
  const s = el.cfg ? { ...settings, ...el.cfg } : settings || {};
  if (!s.connect) return null;
  const open = openingPaths(el, openings);
  const key = JSON.stringify([el.w, el.h, CONNECT_KEYS.map((k) => s[k]), open]);
  if (connectCache.has(key)) return connectCache.get(key);
  const lay = stallFieldLayout(el, settings), w = el.w, h = el.h;
  if (!lay || !lay.connect) return connectCache.set(key, null);
  const openP = groundOf(lay, w, h);
  const t = driveTrimOf({ lay, w, h, bufferPaths: [], openP, openRings: openP.map(fromPath), touched: new Set(), along: false, open });
  return connectCache.set(key, t ? { roadIds: [], bufferPaths: [], ...t } : null);
}
/** the ground a lot covers: its rectangle, or — for a split lot with a piece slid or shortened — its pieces, plus the lot's own drives, which pass a short piece's end */
function groundOf(lay, w, h) {
  const box = (r) => toPath(rectRing(r.x0, r.y0, r.x1, r.y1));
  return lay.parts ? clean(union([...lay.parts, ...lay.connect.crosses].map(box))) : [box({ x0: 0, y0: 0, x1: w, y1: h })];
}
/** the strips (world rings) a drive cuts from the lot's edge to its aisle, as local paths */
function openingPaths(el, openings) {
  if (!openings || !openings.length) return [];
  const f = fieldFrame(el);
  return union(openings.map((r) => { const p = toPath(r.map((q) => f.toLocal(q))); if (!ClipperLib.Clipper.Orientation(p)) p.reverse(); return p; }));
}
/* An island in a connected lot has a round nose at each end that faces an aisle, and turns a bigger radius on the side a drive passes (the Grand Port civil set
 * details these at R10). The square corners outside those curves go back to pavement. */
export const DRIVE_NOSE_FT = 8;
function noseCuts(lay, planted) {
  const at = (a, b) => Math.abs(a - b) < 0.01, cuts = [];
  const cut = (x, y, sx, sy, R) => {
    const ring = [{ x, y }, { x: x + sx * R, y }];
    for (let i = 1; i < 12; i++) { const t = (Math.PI / 2) * (i / 12); ring.push({ x: x + sx * R * (1 - Math.sin(t)), y: y + sy * R * (1 - Math.cos(t)) }); }
    ring.push({ x, y: y + sy * R });
    const p = toPath(ring); if (!ClipperLib.Clipper.Orientation(p)) p.reverse();
    cuts.push(p);
  };
  for (const c of planted) {
    const onDrive = (x) => lay.connect.crosses.some((d) => c.y0 >= d.y0 - 0.01 && c.y1 <= d.y1 + 0.01 && (at(d.x1, x) || at(d.x0, x)));
    const l = onDrive(c.x0), r = onDrive(c.x1), W = c.x1 - c.x0;
    const big = Math.min(DRIVE_NOSE_FT, W * 0.75), RL = l ? big : r ? Math.min(ISLAND_NOSE_FT, W - big) : Math.min(DRIVE_NOSE_FT, W / 2), RR = r ? big : l ? Math.min(ISLAND_NOSE_FT, W - big) : Math.min(DRIVE_NOSE_FT, W / 2);
    for (const [y, sy] of [[c.y0, 1], [c.y1, -1]]) {
      if (!lay.aisles.some((a) => at(a.y0, y) || at(a.y1, y))) continue;
      if (c.x0 > 0.01 && !planted.some((o) => o.band === c.band && at(o.x1, c.x0))) cut(c.x0, y, 1, sy, RL);
      if (c.x1 < lay.w - 0.01 && !planted.some((o) => o.band === c.band && at(o.x0, c.x1))) cut(c.x1, y, -1, sy, RR);
    }
  }
  return cuts;
}

/* ROW ENDS AT THE LOOP (owner 2026-12-22, Goose Creek PII: "against the loop road, there should just always be islands instead of parking spots. And obviously
 * that should get factored into the island requirement and reduce it."), AND WHAT GOES BETWEEN THEM (owner 2026-12-29: "why do those north islands take up 2
 * spaces? … it should just be, you know, split evenly, with the ends being like the control for … the parking islands").
 *   • a stall row never ENDS in a stall against the road's drive (or its cross aisle, or the road's keep-out). The end island is ONE stall deep: when the ground
 *     left between the last whole stall and the drive is already island-sized (END_ISLAND_SHARE of a stall) that ground IS the island and the stall stays;
 *     otherwise the last stall is planted and, where the drive runs square to the row, the sliver beside it is paved with the drive. Where the road is at an angle
 *     the leftover corner stays planted and joins the island, and back-to-back rows' end islands read as one;
 *   • no stall whose back-out (the aisle in front of it) runs into the road's keep-out ("a truck backing up into it … would overhang into the street");
 *   • with the ends settled, the lot's island setting is laid out again for every stretch a road or a drive in cut (`spreadIslands`). This REPLACES 2026-12-22's
 *     "the person's columns never move".
 * Mutates `state`; returns { endIslands: [rect], squares: [rect] (free-standing end islands, rounded like any island), slivers: [rect] (paved with the drive) }. */
export const END_ISLAND_SHARE = 0.6;
function rowEndIslands({ lay, byBand, state, key, usable, opened, blocked, loopReach, bufferPaths, reachPaths }) {
  const loopCover = coverer(loopReach), bufferCover = coverer(bufferPaths);
  const hitsLoop = (c) => blocked.has(key(c)) && loopCover(c.x0, c.y0, c.x1, c.y1) > DRIVE_TOUCH_SQFT;
  const plant = (c) => state.set(key(c), c.island ? "manual" : "island");
  const segs = stretchesOf({ lay, byBand, state, key, usable, opened });
  const endIslands = [], squares = [], slivers = [];
  for (const g of segs) {
    for (const [side, nb] of [["l", g.nl], ["r", g.nr]]) {
      if (!nb || !g.cells.length) continue;
      const c = side === "r" ? g.cells[g.cells.length - 1] : g.cells[0];
      // an outer row's end stall with the loop turning in front of it is a corner stall: a car there would back into the turn
      const inTurn = g.outer && blocked.has(key(nb)) && lay.aisles.some((a) => (Math.abs(a.y0 - c.y1) <= 0.01 || Math.abs(a.y1 - c.y0) <= 0.01) && loopCover(c.x0, a.y0, c.x1, a.y1) > DRIVE_TOUCH_SQFT);
      if (!hitsLoop(nb) && !inTurn) continue;
      const edge = side === "r" ? c.x1 : c.x0, dir = side === "r" ? 1 : -1;
      const reach = meet([toPath(rectRing(nb.x0, nb.y0, nb.x1, nb.y1))], reachPaths), xs = reach.flatMap(fromPath).map((q) => (q.x - edge) * dir);
      const pitch = nb.x1 - nb.x0, left = xs.length ? Math.max(0, Math.min(...xs)) : 0;
      const square = Math.abs(areaOf(reach) - (pitch - left) * (c.y1 - c.y0)) < 0.02 * pitch * (c.y1 - c.y0);
      const rect = (x0, x1) => ({ band: c.band, x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: c.y0, y1: c.y1 });
      if (left >= END_ISLAND_SHARE * lay.pitch - 0.05) {
        const bed = rect(edge, edge + dir * left);
        endIslands.push(bed); if (square) squares.push(bed);
      } else {
        plant(c); endIslands.push(c); g.planted.add(c);
        if (square) { squares.push(c); if (left > 0.05) slivers.push(rect(edge, edge + dir * left)); }
      }
      g.ended = g.ended || {}; g.ended[side] = true;
      // a stub of stalls squeezed between a row-end island and the next island is planted too, so the two read as one island (owner 2026-12-22: "that could all
      // just be one island")
      const free = g.cells.filter((q) => state.get(key(q)) === "keep");
      if (free.length && free.length < MIN_RUN_CAR && (g.nl || g.hasL) && (g.nr || g.hasR)) free.forEach(plant);
    }
  }
  const backs = lay.cells.filter((c) => state.get(key(c)) === "keep" && lay.aisles.some((a) => (Math.abs(a.y0 - c.y1) <= 0.01 || Math.abs(a.y1 - c.y0) <= 0.01) && bufferCover(c.x0, a.y0, c.x1, a.y1) > DRIVE_TOUCH_SQFT));
  backs.forEach(plant);                                                  // the back-out swing: the aisle across the stall's mouth must stay clear of the street
  const endArea = endIslands.filter((c) => c.k == null).reduce((t, c) => t + (c.x1 - c.x0) * (c.y1 - c.y0), 0);
  spreadIslands({ lay, segs, state, key, endArea });
  return { endIslands, squares, slivers };
}

/* The stretches a car lot's rows are cut into: consecutive stalls and islands of one row, broken where a road or its drive takes the ground, where a drive comes in
 * through the row, and at the lot's own drives. A stretch something cut (`cut`) is laid out again: the person's islands inside it go back to stalls, all but the one
 * that closes the stretch at an end nothing cut, and `spreadIslands` places them afresh. A row back to back with a cut one is laid out with it, so the two line up. */
function stretchesOf({ lay, byBand, state, key, usable, opened }) {
  const segs = [], W = lay.islandSpec ? lay.islandSpec.width : 1;
  for (const cells of byBand.values()) {
    const sorted = [...cells].sort((p, q) => p.k - q.k);
    const outer = sorted.length > 0 && sorted[sorted.length - 1].k - sorted[0].k + 1 === sorted.length;   // no drive of the lot's own passes through this row
    let g = null, prev = null;
    for (const c of sorted) {
      const ok = usable(c) && !opened(c), next = prev && prev.k + 1 === c.k;
      if (!ok) { if (g && next) g.nr = c; g = null; }
      else {
        if (!g || !next) { g = { band: c.band, outer, y0: c.y0, y1: c.y1, cells: [], nl: next && !g ? prev : null, nr: null, planted: new Set() }; segs.push(g); }
        g.cells.push(c);
      }
      prev = c;
    }
  }
  for (const g of segs) { g.k0 = g.cells[0].k; g.k1 = g.cells[g.cells.length - 1].k; g.cut = !!(g.nl || g.nr); }
  const backs = (p, q) => Math.abs(p.y1 - q.y0) < 0.01 || Math.abs(q.y1 - p.y0) < 0.01;
  for (const g of segs) g.mates = segs.filter((q) => q !== g && backs(g, q) && q.k0 <= g.k1 && q.k1 >= g.k0);
  for (const g of segs) g.relay = g.cut || g.mates.some((q) => q.cut);
  for (const g of segs) {
    g.had = g.cells.filter((c) => c.island).length / W;
    const bed = (from, dir) => { const out = []; for (let i = from; g.cells[i] && g.cells[i].island && (out.length < W || g.cells[i].bare); i += dir) out.push(g.cells[i]); return out; };
    const l = g.nl ? [] : bed(0, 1), r = g.nr ? [] : bed(g.cells.length - 1, -1);
    g.hasL = l.length > 0; g.hasR = r.length > 0;
    if (!g.relay || !lay.islandSpec) continue;
    const fixed = new Set([...l, ...r]);
    for (const c of g.cells) if (c.island && !fixed.has(c)) state.set(key(c), "keep");
  }
  return segs;
}

/* Every stretch that was cut gets the islands the setting asks for, spread evenly between its ends (lib/parkingIslands.js `sharedEvenStarts`).
 *   spacing — the fewest that keep every run within the number; per row — the row's own number, the ends counted; percent — the stretch keeps the islands it had,
 *   less those the end islands and planted corners made spare for the lot as a whole. A run is never cut below MIN_RUN_CAR stalls by the last two.
 * A stall that becomes an island is marked "placed" (it leaves the count); an island that becomes a stall reads "keep" (it comes back). */
function spreadIslands({ lay, segs, state, key, endArea = 0 }) {
  const spec = lay.islandSpec;
  if (!spec) return;
  const W = spec.width, groups = lay.connect ? lay.connect.groups.length : 1;
  const runs = [];
  for (const g of segs) {
    if (!g.relay) continue;
    let run = null;
    for (const c of g.cells) {
      if (state.get(key(c)) !== "keep") { run = null; continue; }
      if (!run) { run = { seg: g, y0: g.y0, y1: g.y1, lo: c.k, hi: c.k, at: new Map() }; runs.push(run); }
      run.hi = c.k; run.at.set(c.k, c);
    }
  }
  const len = (r) => r.hi - r.lo + 1, room = (r) => Math.max(0, Math.floor((len(r) - MIN_RUN_CAR) / (MIN_RUN_CAR + W)));
  for (const r of runs) {
    const g = r.seg, ends = (g.hasL || g.nl ? 1 : 0) + (g.hasR || g.nr ? 1 : 0);
    if (spec.kind === "spacing") r.need = Math.min(islandsForRun(len(r), spec), Math.floor((len(r) - 1) / (W + 1)));
    else if (spec.kind === "perRow") r.need = Math.min(room(r), Math.max(0, (g.outer ? Math.round(spec.value) : Math.round(spec.value / groups)) - ends));
    else r.need = Math.min(room(r), Math.max(0, Math.round(g.had) - (g.hasL ? 1 : 0) - (g.hasR ? 1 : 0)));
  }
  const pairs = [], done = new Set();                                    // a stretch and the one it backs onto share their columns
  for (const r of runs) {
    if (done.has(r)) continue;
    const mate = runs.find((q) => q !== r && !done.has(q) && r.seg.mates.includes(q.seg) && q.lo <= r.hi && q.hi >= r.lo), g = mate ? [r, mate] : [r];
    g.forEach((q) => done.add(q)); pairs.push(g);
  }
  const tight = (g) => Math.min(...g.filter((r) => r.need > 0).map((r) => len(r) / r.need));
  if (spec.kind === "percent") {
    const area = (c) => (c.x1 - c.x0) * (c.y1 - c.y0), lotW = Math.max(...lay.cells.map((c) => c.x1)), lotH = Math.max(...lay.cells.map((c) => c.y1));
    const one = W * lay.pitch * (lay.cells[0].y1 - lay.cells[0].y0), want = (spec.value / 100) * lotW * lotH - 1e-6;
    const onLot = new Set(segs.flatMap((g) => g.cells));
    let have = endArea + lay.cells.reduce((t, c) => { const st = state.get(key(c)); return t + (onLot.has(c) && (st === "manual" || st === "island") ? area(c) : 0); }, 0) + runs.reduce((t, r) => t + r.need * one, 0);
    for (;;) {                                                          // the rows that can best spare one give it up first, two rows back to back together
      const g = pairs.filter((q) => q.some((r) => r.need > 0)).sort((p, q) => tight(p) - tight(q) || p[0].lo - q[0].lo)[0];
      if (!g || have - g.filter((r) => r.need > 0).length * one < want) break;
      for (const r of g) if (r.need > 0) { r.need--; have -= one; }
    }
  }
  const most = spec.kind === "spacing" ? Math.max(1, Math.floor(spec.value)) : Infinity;
  for (const group of pairs) {
    sharedEvenStarts(group, W, most).forEach((starts, i) => starts.forEach((k0) => { for (let j = 0; j < W; j++) { const c = group[i].at.get(k0 + j); if (c) state.set(key(c), c.island ? "manual" : "placed"); } }));
  }
}

/* A shaped lot's islands without the leavings of cutting them: a hairline nick closes up, and a scrap too small to plant (or a sliver along a curb) is paving. */
const NICK_FT = 1.2, SCRAP_SHARE = 0.65;
function wholeIslands(paths, stalls, drives, openP, stallSqft) {
  // one island at a time, its hair-short edges dropped first: offsetting a whole lot of them together took most of the time a layout does
  const few = (list) => clean(ClipperLib.Clipper.CleanPolygons(list, 0.06 * SC)), each = (list, ft) => list.flatMap((p) => few(grow([p], ft)));
  const holes = paths.some((p) => !ClipperLib.Clipper.Orientation(p)), go = holes ? (list, ft) => few(grow(few(list), ft)) : each;
  const shut = minus(union(go(go(few(paths), NICK_FT), -NICK_FT)), union(stalls, drives)), thin = go(go(few(shut), -NICK_FT), NICK_FT);
  return clean(meet(thin, openP)).filter((p) => !ClipperLib.Clipper.Orientation(p) || Math.abs(ClipperLib.Clipper.Area(p)) > SCRAP_SHARE * stallSqft * SC * SC);
}

function driveTrimOf({ draft = false, gaps = [], lay, w, h, bufferPaths, bandFrom = bufferPaths, openP, openRings, touched, along = true, open = [], shaped = false }) {
  const A = lay.aisleW;
  if (!(A > 0)) return null;
  const key = (c) => `${c.band}:${c.k}`;
  const cellPath = (c) => toPath(rectRing(c.x0, c.y0, c.x1, c.y1));
  const driveBand = along ? clean(meet(minus(grow(bandFrom, A), bandFrom), openP)) : [];   // the drive band, on this side of the road only
  /* LOOP (owner 2026-12-22): the drive is the lot's own circulation, so it never runs off into a dead end. Where it reaches a SIDE of the field (parallel
   * to the aisles) it turns into the outermost aisle there and stops at that aisle's outer edge; where it reaches an END of the field (across the aisles)
   * it turns along that end as a cross aisle through to the last aisle. */
  const dpts = driveBand.flatMap((q) => fromPath(q));
  const ays = lay.aisles.map((a) => [a.y0, a.y1]);
  const yMinA = Math.min(...ays.map((a) => a[0])), yMaxA = Math.max(...ays.map((a) => a[1]));
  let driveCut = driveBand;
  const crossP = [];
  const ac = (a) => (a.y0 + a.y1) / 2;
  const aLo = lay.aisles.find((a) => a.y0 === yMinA), aHi = lay.aisles.find((a) => a.y1 === yMaxA);
  // where the striping turns a corner: the drive's centre line meets the merged aisle's / the cross aisle's centre line at one point (owner 2026-12-22:
  // "the striping should join")
  const corners = { aisles: new Set(), driveClip: [toPath(rectRing(-1e4, -1e4, w + 1e4, h + 1e4))], cross: [] };
  if (DRIVE_LOOP && ays.length) {
    if (dpts.some((q) => q.y < 0.5)) { driveCut = meet(driveCut, [toPath(rectRing(-1e4, yMinA, w + 1e4, h + 1e4))]); corners.aisles.add(aLo); corners.driveClip = meet(corners.driveClip, [toPath(rectRing(-1e4, ac(aLo), w + 1e4, h + 1e4))]); }
    if (dpts.some((q) => q.y > h - 0.5)) { driveCut = meet(driveCut, [toPath(rectRing(-1e4, -1e4, w + 1e4, yMaxA))]); corners.aisles.add(aHi); corners.driveClip = meet(corners.driveClip, [toPath(rectRing(-1e4, -1e4, w + 1e4, ac(aHi)))]); }
    // the END the drive reaches is read after the side cut, so a sliver of drive running along a side never counts as reaching an end
    const cutPts = clean(driveCut).flatMap((q) => fromPath(q));
    for (const [end, x0, x1] of [[(q) => q.x < 0.5, 0, A], [(q) => q.x > w - 0.5, w - A, w]]) {
      const at = cutPts.filter(end);
      if (!at.length || at.some((q) => q.y < 0.5 || q.y > h - 0.5)) continue;
      // …and on a shaped lot a drive that comes to the end in an aisle's own place is that aisle: a corner moved by a foot does not add a cross aisle
      if (shaped && lay.aisles.some((a) => Math.abs(ac(a) - at.reduce((t, q) => t + q.y, 0) / at.length) < A / 2)) continue;   // it reaches the end AT a corner: the side merge already joins it
      const cy0 = Math.min(...at.map((q) => q.y)), cy1 = Math.max(...at.map((q) => q.y));
      // its inner edge snaps out to the stall grid, so no sliver of planting is left between the last whole stall and the cross aisle
      const hit = lay.cells.filter((c) => c.x1 > x0 + 0.01 && c.x0 < x1 - 0.01);
      const a0 = x0 === 0 ? 0 : Math.min(x0, ...hit.map((c) => c.x0)), a1 = x0 === 0 ? Math.max(x1, ...hit.map((c) => c.x1)) : w;
      // it runs from the drive TOWARD THE STALLS (the side the road is not on), through to the last aisle there
      const open = (y0, y1) => (y1 - y0 > 0.5 ? areaOf(meet(minus([toPath(rectRing(a0, y0, a1, y1))], union(bufferPaths, driveBand)), openP)) : 0);
      const toHi = open(cy1, yMaxA) >= open(yMinA, cy0);
      const far = toHi ? aHi : aLo, ylo = toHi ? cy0 : yMinA, yhi = toHi ? yMaxA : cy1;
      if (open(ylo, yhi) < A * A) continue;                              // nothing on that side to serve
      crossP.push(toPath(rectRing(a0, ylo, a1, yhi)));
      const xm = (a0 + a1) / 2;
      corners.aisles.add(far);
      corners.cross.push({ xm, far, y0: toHi ? ylo : ac(far), y1: toHi ? ac(far) : yhi, keep: x0 === 0 ? [toPath(rectRing(xm, -1e4, w + 1e4, h + 1e4))] : [toPath(rectRing(-1e4, -1e4, xm, h + 1e4))] });
      corners.driveClip = meet(corners.driveClip, corners.cross[corners.cross.length - 1].keep);
    }
  }
  const loopP = clean(meet(minus(union(clean(driveCut), crossP), bufferPaths), openP));
  /* the lot's own drives join the loop; one the road's drive already runs along is not laid twice */
  const own = ((lay.connect && lay.connect.crosses) || []).map((c) => ({ ...c, path: clean(meet(minus([toPath(rectRing(c.x0, c.y0, c.x1, c.y1))], gaps.length ? union(bufferPaths, gaps) : bufferPaths), openP)) }))
    .filter((c) => c.path.length && !(loopP.length && areaOf(meet(c.path, loopP)) > 0.6 * areaOf(c.path)));
  const driveAll = own.length ? clean(union(loopP, own.flatMap((c) => c.path))) : loopP;
  const reachP = union(bufferPaths, driveAll);                           // the keep-out plus the drive (and its cross aisle)
  const clearP = DRIVE_CLEAR_FT > 0 ? grow(reachP, DRIVE_CLEAR_FT) : reachP;   // the drive's clear zone: no stall may reach into it
  const reachRings = clearP.map(fromPath);
  const rx = reachRings.flat().map((p) => p.x), ry = reachRings.flat().map((p) => p.y);
  const bx0 = Math.min(...rx), bx1 = Math.max(...rx), by0 = Math.min(...ry), by1 = Math.max(...ry);
  const blocked = new Set(touched);
  const clearCover = coverer(clearP);
  for (const c of lay.cells) {
    if (blocked.has(key(c)) || c.x1 <= bx0 || c.x0 >= bx1 || c.y1 <= by0 || c.y0 >= by1) continue;
    // ANY reach into the drive (or the keep-out) drops the stall: a stall whose striping runs into the collector drive is not a stall (owner 2026-12-21,
    // Goose Creek: "2 of the last parking spots shouldn't be parking spots … striping basically abutting … the collector aisle drive")
    // Follow-up (owner 2026-12-22, "I still see this one"): a stall whose corner stops just short of the drive still leaves its stripe ending at the drive
    // with a sliver of curb, so the clear zone is the drive plus DRIVE_CLEAR_FT; a run this leaves short is then planted by the min-run rule below.
    if (clearCover(c.x0, c.y0, c.x1, c.y1) > DRIVE_TOUCH_SQFT) blocked.add(key(c));
  }
  // which drive pieces connect to a way in (an aisle run that reaches a field end), and which aisle runs reach a way in
  const { list: runs, step } = aisleRunsOf(lay, w, openRings, []);
  const atEnd = (r) => r.xa <= step + 1e-6 || r.xb >= w - step - 1e-6;
  const drivePieces = driveAll.filter((p) => ClipperLib.Clipper.Orientation(p)).map((p) => grow([p], 1.5).map(fromPath));
  const touchesPiece = (o, r, piece) => { const yc = (o.aisle.y0 + o.aisle.y1) / 2; return insideRings({ x: r.xa, y: yc }, piece) || insideRings({ x: r.xb, y: yc }, piece); };
  const live = drivePieces.filter((piece) => runs.some((o) => o.runs.some((r) => (shaped || atEnd(r)) && touchesPiece(o, r, piece))));   // a shaped lot may reach neither end of its rectangle: its edge drive is the way in
  for (const o of runs) for (const r of o.runs) r.ok = atEnd(r) || live.some((piece) => touchesPiece(o, r, piece));
  const driveAllRings = driveAll.map(fromPath);
  const reachable = (c) => {
    const facing = runs.filter((o) => Math.abs(o.aisle.y0 - c.y1) < 0.01 || Math.abs(o.aisle.y1 - c.y0) < 0.01);
    if (!facing.length) return true;                                   // served from outside the field — not judged here
    // a stall whose aisle-side edge opens straight onto the drive is reached from the drive (where the drive turns into the aisle)
    const ontoDrive = (o) => { const y = o.aisle.y0 === c.y1 || Math.abs(o.aisle.y0 - c.y1) < 0.01 ? c.y1 + 0.5 : c.y0 - 0.5; return [c.x0 + 0.5, (c.x0 + c.x1) / 2, c.x1 - 0.5].every((x) => insideRings({ x, y }, driveAllRings)); };
    return facing.some((o) => ontoDrive(o) || o.runs.some((r) => r.ok && r.xa <= c.x0 + 0.01 && r.xb >= c.x1 - 0.01));
  };
  const state = new Map();
  for (const c of lay.cells) {
    const onLot = insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings);
    state.set(key(c), c.island ? "manual" : blocked.has(key(c)) || !onLot || !reachable(c) ? "island" : "keep");
  }
  const minRun = DRIVE_MIN_RUN;                                         // under the drive every whole, reachable stall counts (owner 2026-12-22: "you're not being cost efficient")
  const byBand = new Map();
  for (const c of lay.cells) { if (!byBand.has(c.band)) byBand.set(c.band, []); byBand.get(c.band).push(c); }
  for (const cells of byBand.values()) {
    cells.sort((p, q) => p.k - q.k);
    if (cells.every((c) => state.get(key(c)) === "keep" || c.island)) continue;
    let run = [];
    const flush = () => { if (run.length && run.length < minRun) run.forEach((c) => state.set(key(c), "island")); run = []; };
    for (const c of cells) { if (state.get(key(c)) === "keep") run.push(c); else flush(); }
    flush();
  }
  const openCover = coverer(open), inOpening = (c) => open.length > 0 && openCover(c.x0, c.y0, c.x1, c.y1) > TRIM_CUT_FRACTION * (c.x1 - c.x0) * (c.y1 - c.y0);   // a drive comes in through it
  const usable = (c) => !blocked.has(key(c)) && insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings) && reachable(c);
  const { endIslands, squares, slivers } = lay.kind === "car" ? rowEndIslands({ lay, byBand, state, key, usable, opened: inOpening, blocked, loopReach: loopP, bufferPaths, reachPaths: reachP }) : { endIslands: [], squares: [], slivers: [] };
  const removed = [], restored = [], kept = [], manualCells = [], manualKept = [...endIslands], opened = [], noses = lay.connect ? [...squares] : [];
  for (const c of lay.cells) {
    const st = state.get(key(c));
    if (st === "keep") { kept.push(c); if (c.island) restored.push(key(c)); continue; }
    if (st === "placed") removed.push({ band: c.band, k: c.k });        // a stall that is now one of the evenly spread islands
    if (st === "manual" || st === "placed") {                           // the owner's island: never counted, never `removed`; planted when it stays on the lot
      if (inOpening(c)) { opened.push(cellPath(c)); continue; }
      if (squares.includes(c)) { manualCells.push(cellPath(c)); continue; }
      if (!blocked.has(key(c)) && insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, openRings)) { manualCells.push(cellPath(c)); if (lay.connect) noses.push(c); if (!c.bare) manualKept.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }); }
      continue;
    }
    removed.push({ band: c.band, k: c.k });
  }
  if (draft) { const used = union([...kept.map(cellPath), ...runs.flatMap((o) => o.runs.filter((r) => r.ok).map((r) => toPath(rectRing(r.xa, o.aisle.y0, r.xb, o.aisle.y1)))), ...driveAll]); const ground = areaOf(openP); return { removed, restored, ground, planted: ground - areaOf(meet(used, openP)) }; }
  // paved: the kept stalls, every live aisle run (from its way in to the drive), and the live drive pieces
  const aisleP = [];
  for (const o of runs) for (const r of o.runs) if (r.ok) aisleP.push(toPath(rectRing(r.xa, o.aisle.y0, r.xb, o.aisle.y1)));
  for (const q of lay.parts || []) if (!q.row) for (const [x0, x1] of [[q.x0, 0], [w, q.x1]]) if (x1 - x0 > 0.5) aisleP.push(toPath(rectRing(x0, q.y0, x1, q.y1)));   // an aisle reaching past the lot's end is paved all the way
  const driveLive = driveAll.filter((p) => !ClipperLib.Clipper.Orientation(p) || live.some((piece) => insideRings(fromPath(p)[0], piece)));
  const driveP = own.length ? clean(union(driveLive, own.flatMap((c) => c.path))) : driveLive;
  const lotRaw = clean(meet(union([...kept.map(cellPath), ...opened, ...slivers.map(cellPath), ...aisleP, ...driveP]), openP));
  /* Everything else on this side of the road is planted: the corner between a row's end and the drive, and anything stranded. The world outside the lot joins
   * it before the rounding so an island's edge ON the field edge stays straight; a manual island the person placed stays planted. */
  const outsideP = minus([toPath(rectRing(-1e4, -1e4, w + 1e4, h + 1e4))], openP);
  const plantedRaw = union(union(minus(openP, lotRaw), manualCells), outsideP);
  // a row-end island meeting the leftover corner or its neighbour's island reads as ONE island: its inside notches close up (owner 2026-12-22: "a little funky
  // of a joint … that could all just be one island"), never over a kept stall or the drive
  const plantedJoined = endIslands.length ? union(plantedRaw, minus(grow(grow(plantedRaw, ISLAND_JOIN_FT), -ISLAND_JOIN_FT), union([...kept, ...slivers].map(cellPath), driveAll))) : plantedRaw;
  const plantedSoft = meet(grow(grow(plantedJoined, -ISLAND_NOSE_FT), ISLAND_NOSE_FT), openP);
  const planted = noses.length ? minus(plantedSoft, noseCuts({ ...lay, w }, noses)) : plantedSoft;
  // the paving's outer corners where the drive turns (its edge meeting the field edge or an aisle's edge) are softened; the cut-off sliver is planted
  const driveNear = driveAll.map(fromPath);
  const pavedHard = clean(minus(openP, planted));
  const caps = softCornerCaps(pavedHard.filter((q) => ClipperLib.Clipper.Orientation(q)).map(fromPath), (v, inward) => insideRings(inward, driveNear), LOOP_TURN_R + A / 2);
  let pavedP = caps.length ? clean(minus(pavedHard, caps)) : pavedHard;
  let islandsP = clean(meet(openP, caps.length ? union(planted, caps) : planted));
  let lawn = [];
  if (shaped) { islandsP = wholeIslands(islandsP, [...kept, ...slivers].map(cellPath), driveAll, openP, lay.pitch * (lay.cells[0].y1 - lay.cells[0].y0)); pavedP = clean(minus(openP, islandsP));
    // ground left along the edge that no stall stands against is lawn outside the lot, not an island of it
    const row = union(kept.map(cellPath)), touches = (p, q) => areaOf(meet(grow([p], 0.5), q)) > 1, outer = minus([toPath(rectRing(-50, -50, w + 50, h + 50))], openP);
    lawn = islandsP.filter((p) => ClipperLib.Clipper.Orientation(p) && touches(p, outer) && !touches(p, row)); if (lawn.length) islandsP = clean(minus(islandsP, lawn)); }
  const paved = pavedP.map(fromPath), islands = islandsP.map(fromPath);
  const lotP = keepPiecesWith(clean(union(pavedP, islandsP)), kept);
  /* An aisle's centre line STOPS at the drive's NEAR EDGE (owner 2026-12-21: the dashed lines "intersect each other and go too far", then: the diagonal
   * drive "is effectively the collector … the striping shouldn't go all the way into the collector"): it is clipped to the pavement minus the keep-out
   * grown by a whole aisle (the keep-out plus the drive), so no aisle line enters the drive at all. */
  const aisleLineRings = clean(minus(pavedP, reachP)).map(fromPath);
  const lines = [];
  /* …except where the drive TURNS INTO an aisle (the outermost aisle it merges with, and the last aisle the cross aisle reaches): there the lines are one
   * road, so the aisle's line runs on to the drive's centre line / the cross aisle's centre line and they meet in a corner. */
  const halfP = grow(bandFrom, A / 2);
  const cornerRings = (a) => {
    let r = minus(pavedP, halfP);
    for (const c of corners.cross) if (c.far === a) r = meet(r, c.keep);
    return clean(r).map(fromPath);
  };
  const mid = (c) => (c.x0 + c.x1) / 2, e0 = own.find((c) => c.end === 0), e1 = own.find((c) => c.end === 1);
  const offLoop = own.length ? clean(minus(pavedP, union(bufferPaths, loopP))).map(fromPath) : null;   // the paving less the road's own drive
  for (const a of lay.aisles) {
    const yc = ac(a), edge = own.length > 0 && (a === aLo || a === aHi);                               // the lot's outer aisles are the loop: they turn into its end drives
    lines.push(...clipSegmentToRings({ x: edge && e0 ? mid(e0) : 0, y: yc }, { x: edge && e1 ? mid(e1) : w, y: yc }, corners.aisles.has(a) ? cornerRings(a) : edge ? offLoop : aisleLineRings));
  }
  for (const c of own) lines.push(...clipSegmentToRings({ x: mid(c), y: c.end == null ? aLo.y1 : ac(aLo) }, { x: mid(c), y: c.end == null ? aHi.y0 : ac(aHi) }, offLoop));
  // the drive's centre line: the keep-out grown by half an aisle, kept only where it runs over the paved drive, up to its corners
  const driveRings = driveP.map(fromPath);
  const bendRings = clean(meet(driveP, corners.driveClip)).map(fromPath);
  for (const r of halfP.map(fromPath)) {
    for (let i = 0; i < r.length; i++) {
      for (const [a, b] of clipSegmentToRings(r[i], r[(i + 1) % r.length], bendRings)) lines.push(...clipSegmentToRings(a, b, paved));
    }
  }
  for (const c of corners.cross) {                                      // the cross aisle's centre line, from the drive's centre line to the last aisle's
    lines.push(...clipSegmentToRings({ x: c.xm, y: c.y0 }, { x: c.xm, y: c.y1 }, clean(minus(pavedP, halfP)).map(fromPath)));
  }
  return {
    removed, restored, crosses: [], drives: driveRings, planting: plantedTally(manualKept, endIslands, lay.islandSpec ? lay.islandSpec.width : 1),
    lot: lotP.map(fromPath), paved, islands, lines: softLineTurns(lines, LOOP_TURN_R),
    islandTrees: manualKept.filter((c) => insideRings({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, islands)),
    pavedArea: areaOf(pavedP), lotArea: areaOf(lotP),
  };
}

/** the panel's island readout for a trimmed or connected lot: islands really planted, one per row (a two-stall-wide island is one), and the ground they take */
function plantedTally(beds, endIslands, width = 1) {
  const ends = new Set(endIslands), own = beds.filter((c) => !ends.has(c)), sf = (c) => (c.x1 - c.x0) * (c.y1 - c.y0);
  return { count: endIslands.length + Math.round(own.length / width), sf: beds.reduce((t, c) => t + sf(c), 0) };
}

/** a trim's ring list as one SVG path `d`, mapping local feet → px with `toPx` */
export const ringsPathD = (rings, toPx) => (rings || []).map((r) => r.map((p, i) => { const q = toPx(p); return `${i ? "L" : "M"}${q.x.toFixed(2)},${q.y.toFixed(2)}`; }).join("") + "Z").join("");
