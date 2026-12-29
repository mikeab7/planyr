/* lib/truckTurn.js — a TRUCK TURNAROUND at the end of a truck court (owner 2026-12-22, "round 3": "drag the circle anywhere, and paving follows").
 *
 * Owner, verbatim: "I want to be able to add this truck turn to my truck courts … when you click on the truck court itself, a plus shows up kind of how it
 * does now for the building." Then: "I should be able to click and drag it … it should be able to go into the trailer parking … if I drag it too far past the
 * current parking, then it should just extend the paving so that really it looks like a semicircle and then a rectangle … it should kind of track along the
 * vertical line and even the horizontal line." And on the label: "We just need the 130-foot truck turn label" (no WB-67 line).
 *
 * WHAT THIS DECIDES, so nobody re-derives it:
 *   • STORED: only `court.turns = [{ end, du, vw, d }]` on the truck court itself (paving with `truckCourt`). `end` is −1 / +1 (which end of the court along
 *     its length), `du` the circle centre's distance PAST that end (negative = back over the court), `vw` its distance OUT from the court's wall-side edge,
 *     `d` the truck circle's diameter in feet (default 130). Being on the court, it moves, rotates, saves, syncs and undoes with the court; tied to an END, a
 *     stretched court carries it out with that end.
 *   • DERIVED (never stored): the paving it adds. The truck circle plus TURN_CLEAR_FT of paving all round; when the centre is past the court's end, a rectangle
 *     runs straight back along the court to it (as wide as the paved circle); when it is out past the run's outer edge (court + its trailer rows), a rectangle
 *     runs straight back to that edge. So the new paving reads as a semicircle on a rectangle. Inside the court / trailer rows it adds nothing (the trailer
 *     stalls under it are dropped: `stallsCoveredByTurns`). Paving never covers a building or its bump-out (cut out here, as lib/pavingCarve.js does).
 *   • Conflicts are FLAGGED, never fixed for the person: the truck circle crossing a building, the paving crossing the property line, a paving setback, or
 *     another element (road, pond, parking). `turnConflicts`.
 * Pure, world feet, clipper-lib on the centi-foot grid pavingCarve.js uses.
 */
import ClipperLib from "clipper-lib";
import { rectCorners } from "./buildingOutline.js";
import { identityCache } from "./pureCache.js";
import { pointInRing } from "./ringMath.js";
import { roadStripRing, isCenterlineRoad } from "./siteGeometry.js";

export const TURN_DEFAULT_D = 130;     // owner 2026-12-22: the civil drawing's "130' TRUCK SPIN"
export const TURN_MIN_D = 60;
export const TURN_MAX_D = 300;
export const TURN_CLEAR_FT = 5;        // paving beyond the truck circle, all round
export const TURN_JOIN_FT = 2;
export const TURN_SEAM_FT = 1.5;      // the fill overlaps the court's edge by this much, hiding the court's end line under the turn         // the connecting rectangle reaches this far back over the court, so the seam is covered and no curb is drawn across it
const SCALE = 100;
const CIRCLE_SEGS = 96;
const finite = (v) => Number.isFinite(v);

export const isTruckCourt = (el) => !!el && el.type === "paving" && !!(el.truckCourt || el.wallCourt) && !el.points && finite(el.w) && finite(el.h) && el.w > 0 && el.h > 0;
export const turnsOf = (el) => (isTruckCourt(el) && Array.isArray(el.turns) ? el.turns.filter(validTurn) : []);
export function validTurn(t) { return !!t && (t.end === 1 || t.end === -1) && finite(t.du) && finite(t.vw) && finite(t.d) && t.d > 0; }
export const clampTurnD = (d) => Math.max(TURN_MIN_D, Math.min(TURN_MAX_D, Math.round(Number(d) || TURN_DEFAULT_D)));

const rot2 = (x, y, deg) => { const r = ((deg || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };
const toPath = (ring) => { const p = ring.map((q) => ({ X: Math.round(q.x * SCALE), Y: Math.round(q.y * SCALE) })); if (ClipperLib.Clipper.Area(p) < 0) p.reverse(); return p; };
const fromPath = (p) => p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE }));
const pathArea = (paths) => paths.reduce((a, p) => a + ClipperLib.Clipper.Area(p), 0) / (SCALE * SCALE);
const ringOfEl = (e, settings) => (isCenterlineRoad(e) ? safeStrip(e, settings) : Array.isArray(e.points) && e.points.length >= 3 ? e.points : (finite(e.cx) && finite(e.w) && e.w > 0 && e.h > 0 ? rectCorners(e) : []));
function safeStrip(e, settings) { try { return roadStripRing(e, settings || {}) || []; } catch { return []; } }
const bbox = (ring) => ring.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const overlaps = (a, b) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1);

function clip(type, subj, clips) {
  const c = new ClipperLib.Clipper();
  subj.forEach((r) => c.AddPath(toPath(r), ClipperLib.PolyType.ptSubject, true));
  clips.forEach((r) => c.AddPath(toPath(r), ClipperLib.PolyType.ptClip, true));
  const out = new ClipperLib.Paths();
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}
const unionRings = (rings) => clip(ClipperLib.ClipType.ctUnion, rings, []);

/** The building the court sits against (the main footprint whose box touches it; never a bump-out). */
function hostBuilding(court, els) {
  const own = court.attachedTo && (els || []).find((x) => x && x.id === court.attachedTo && x.type === "building" && !x.points && finite(x.cx));
  if (own) return own;
  const cb = bbox(rectCorners(court));
  let best = null, bestD = Infinity;
  for (const x of els || []) {
    if (!x || x.type !== "building" || x.dogEar || x.points || !finite(x.cx)) continue;
    const b = bbox(rectCorners(x));
    const grow = { x0: b.x0 - 3, y0: b.y0 - 3, x1: b.x1 + 3, y1: b.y1 + 3 };
    if (!overlaps(cb, grow)) continue;
    const d = Math.hypot(x.cx - court.cx, x.cy - court.cy);
    if (d < bestD) { bestD = d; best = x; }
  }
  return best;
}

/** The court's frame: `at(a, v)` maps (a = feet past the given end along the court, v = feet out from the wall-side edge) to world feet, and back.
 *  `run` = how deep the paved run is (court + the trailer rows that belong to it), measured out from the wall-side edge. */
export function courtFrame(court, els) {
  const deg = court.rot || 0;
  const toLocal = (p) => rot2(p.x - court.cx, p.y - court.cy, -deg);
  const host = hostBuilding(court, els);
  // Which local axis runs ALONG the wall: a dock-wall court is long in local x (w along, h deep); an end-wall court (`wallCourt`) is stored w deep, h along.
  let ax = "x";
  if (host) { const hl = toLocal({ x: host.cx, y: host.cy }); if (Math.abs(hl.x) - court.w / 2 > Math.abs(hl.y) - court.h / 2) ax = "y"; }
  else if (court.wallCourt && court.h > court.w) ax = "y";
  const len = ax === "x" ? court.w : court.h, depth = ax === "x" ? court.h : court.w;
  const A = (l) => (ax === "x" ? l.x : l.y), Dp = (l) => (ax === "x" ? l.y : l.x);
  const mk = (along, dep) => (ax === "x" ? { x: along, y: dep } : { x: dep, y: along });
  // outward: away from the building; with no building found, toward the court's own trailer row; else +depth
  const myTrailers = (els || []).filter((x) => x && x.type === "trailer" && !x.points && finite(x.cx)
    && (x.forCourt === court.id || (court.wallCourt && x.wallTrailer && x.attachedTo === court.attachedTo && x.stackSide === court.stackSide)));
  let s = 1;
  if (host) s = Dp(toLocal({ x: host.cx, y: host.cy })) > 0 ? -1 : 1;
  else if (myTrailers.length) s = Dp(toLocal({ x: myTrailers[0].cx, y: myTrailers[0].cy })) < 0 ? -1 : 1;
  const dWall = -s * depth / 2;
  let run = depth;
  for (const x of myTrailers) {
    const vs = rectCorners(x).map((p) => s * (Dp(toLocal(p)) - dWall));
    const far = Math.max(...vs);
    const near = Math.min(...vs);
    if (near >= depth - 2 && near <= run + 2 && far > run && far - near <= 150) run = far;   // a row lying across the run (stale or odd data) never deepens it
  }
  const frame = (end) => ({
    at: (a, v) => { const l = mk(end * (len / 2 + a), dWall + s * v); const o = rot2(l.x, l.y, deg); return { x: court.cx + o.x, y: court.cy + o.y }; },
    of: (p) => { const l = toLocal(p); return { a: end * A(l) - len / 2, v: s * (Dp(l) - dWall) }; },
  });
  return { s, run, len, depth, host, frame, trailers: myTrailers };
}

const circleRing = (at, cu, cv, r) => Array.from({ length: CIRCLE_SEGS }, (_, i) => { const t = (i / CIRCLE_SEGS) * Math.PI * 2; return at(cu + r * Math.cos(t), cv + r * Math.sin(t)); });

const geomCache = identityCache(16);

/** Everything one turnaround draws and counts, in world feet:
 *  { center, r (truck circle radius), R (paved radius), pave: rings of the paving it lays (buildings cut out; includes the part over the court),
 *    added: sq ft of NEW paving (outside the court + trailer rows, less buildings), runRing (the court + trailer rows, for masking the curb), diam: [a, b] the
 *    label's diameter line }. null for an invalid turn. Memoised per (els, court, index) so a pan or zoom recomputes nothing (VIEW-INDEPENDENT-ONCE). */
export function turnGeometry(court, idx, els) {
  const t = isTruckCourt(court) && Array.isArray(court.turns) ? court.turns[idx] : null;
  if (!validTurn(t)) return null;
  const key = `${court.id}#${idx}`;
  const memo = geomCache.get(els, key);
  if (memo && memo.court === court) return memo.out;
  const out = computeGeometry(court, t, els);
  geomCache.set(els, key, { court, out });
  return out;
}

function computeGeometry(court, t, els) {
  try {
    const F = courtFrame(court, els), { at, of } = F.frame(t.end);
    const r = t.d / 2, R = r + TURN_CLEAR_FT, cu = t.du, cv = t.vw;
    const parts = [circleRing(at, cu, cv, R)];
    if (cu > 0) parts.push([at(-TURN_JOIN_FT, cv - R), at(cu, cv - R), at(cu, cv + R), at(-TURN_JOIN_FT, cv + R)]);
    if (cv > F.run) parts.push([at(cu - R, F.run - TURN_JOIN_FT), at(cu + R, F.run - TURN_JOIN_FT), at(cu + R, cv), at(cu - R, cv)]);
    const ext = unionRings(parts);
    const bldgs = (els || []).filter((x) => x && x.type === "building" && x.id !== court.id && !x.hidden).map((x) => ringOfEl(x)).filter((r2) => r2.length >= 3);
    const eb = bbox(parts[0].concat(...parts.slice(1)));
    const near = bldgs.filter((r2) => overlaps(bbox(r2), eb));
    const paveP = near.length ? clip(ClipperLib.ClipType.ctDifference, ext.map(fromPath), near) : ext;
    const runRing = [at(-F.len, 0), at(0, 0), at(0, F.run), at(-F.len, F.run)];
    const addedP = clip(ClipperLib.ClipType.ctDifference, paveP.map(fromPath), [runRing]);
    const pave = paveP.map(fromPath);
    // the fill stops just inside the court's edge, so the court's own end line under the new paving is covered (one paved surface, no seam)
    const inset = { ...court, w: Math.max(0.1, court.w - 2 * TURN_SEAM_FT), h: Math.max(0.1, court.h - 2 * TURN_SEAM_FT) };
    const fillRings = clip(ClipperLib.ClipType.ctDifference, pave, [rectCorners(inset)]).map(fromPath);
    const curbs = curbRuns(pave, [runRing, ...near]);
    const center = at(cu, cv);
    // the label's diameter line: tilted against the court like the civil drawing's "130' TRUCK SPIN"
    const tilt = -0.36;
    const k = 1 / Math.hypot(1, tilt);
    const diam = [at(cu - r * k, cv - r * k * tilt), at(cu + r * k, cv + r * k * tilt)];
    const truckRing = circleRing(at, cu, cv, r);
    return { center, r, R, pave, fillRings, curbs, added: Math.max(0, pathArea(addedP)), runRing, diam, truckRing, end: t.end, frame: F, of };
  } catch (e) {
    console.error("truckTurn: turnaround geometry failed — not drawn", e);   // LOUD-FAILURE
    return null;
  }
}

/* The CURB: the turnaround's paved edge where it meets open ground, as polylines in world feet. An edge lying inside (or along) the court + trailer
 * run or a building is not curbed (the paving carries straight on there). Long edges are cut into short pieces first so an edge that runs out of the
 * run is curbed only where it is outside it. Plain lines, so the print and the editable PDF draw it exactly as the screen does (no SVG mask). */
const CURB_PIECE_FT = 2, ON_EDGE_FT = 0.6;
function distToRing(p, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}
function curbRuns(rings, blockers) {
  const open = (p) => !blockers.some((r) => pointInRing(p, r) || distToRing(p, r) < ON_EDGE_FT);
  const out = [];
  for (const ring of rings) {
    const pts = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / CURB_PIECE_FT));
      for (let k = 0; k < n; k++) pts.push({ a: { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, b: { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n } });
    });
    const keep = pts.map((sg) => open({ x: (sg.a.x + sg.b.x) / 2, y: (sg.a.y + sg.b.y) / 2 }));
    if (keep.every(Boolean)) { out.push([...ring, ring[0]]); continue; }
    const start = keep.indexOf(false);   // walk from a dropped piece so a run never wraps across the ring's first point
    let cur = null;
    for (let j = 1; j <= pts.length; j++) {
      const i = (start + j) % pts.length;
      if (keep[i]) { if (!cur) cur = [pts[i].a]; cur.push(pts[i].b); }
      else if (cur) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
  }
  return out.map(simplifyRun);
}
// collapse the 2-ft pieces back into one point per real corner (collinear points dropped)
function simplifyRun(run) {
  if (run.length < 3) return run;
  const out = [run[0]];
  for (let i = 1; i < run.length - 1; i++) {
    const a = out[out.length - 1], b = run[i], c = run[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 1e-6 * Math.max(1, Math.hypot(c.x - a.x, c.y - a.y) ** 2)) out.push(b);
  }
  out.push(run[run.length - 1]);
  return out;
}

/** All turnarounds of every court in `els`: [{ court, idx, g }]. */
export function allTurns(els) {
  const out = [];
  for (const el of els || []) {
    if (!isTruckCourt(el) || !Array.isArray(el.turns) || el.hidden) continue;
    el.turns.forEach((_, i) => { const g = turnGeometry(el, i, els); if (g) out.push({ court: el, idx: i, g }); });
  }
  return out;
}

/** New paving the turnarounds add across the plan, in sq ft (Yield). */
export function turnPavingArea(els) { return allTurns(els).reduce((a, x) => a + x.g.added, 0); }
/** …and for one court (its Properties area readout). */
export function courtTurnArea(court, els) { return turnsOf(court).length ? court.turns.reduce((a, _, i) => a + ((turnGeometry(court, i, els) || { added: 0 }).added), 0) : 0; }

/** Is this end of the court open (nothing paved or built right past it)? A probe a few feet past the end, across the court's depth. */
export function endIsOpen(court, end, els, settings) {
  if (!isTruckCourt(court)) return false;
  if (turnsOf(court).some((t) => t.end === end)) return false;
  const F = courtFrame(court, els), { at } = F.frame(end);
  const probes = [0.25, 0.5, 0.75].map((f) => at(4, F.depth * f));
  for (const x of els || []) {
    if (!x || x.id === court.id || x.hidden || F.trailers.includes(x)) continue;
    if (!["paving", "trailer", "road", "building", "parking"].includes(x.type)) continue;
    if (x.type === "building" && x.dogEar) continue;   // a corner bump-out sits beside the end, not across it
    const ring = ringOfEl(x, settings);
    if (ring.length < 3) continue;
    if (probes.filter((p) => pointInRing(p, ring)).length >= 2) return false;
  }
  return true;
}

/** The turnaround a "+" at `end` drops in: TURN_DEFAULT_D, flush with the run's outer edge, mostly past the end; lifted outward until the truck circle clears
 *  any building / bump-out (so a corner bump-out never sits inside the circle). */
export function defaultTurn(court, end, els, d = TURN_DEFAULT_D) {
  const F = courtFrame(court, els), { at } = F.frame(end);
  const r = d / 2, R = r + TURN_CLEAR_FT;
  const du = R - 25;
  let vw = F.run - R;
  const bldgs = (els || []).filter((x) => x && x.type === "building" && !x.hidden).map((x) => ringOfEl(x)).filter((r2) => r2.length >= 3);
  const hits = (v) => { const ring = circleRing(at, du, v, r); return bldgs.some((b) => pathArea(clip(ClipperLib.ClipType.ctIntersection, [ring], [b])) > 1); };
  for (let k = 0; k < 200 && hits(vw); k++) vw += 1;
  if (hits(vw)) vw = F.run - R;
  return { end, du: Math.round(du * 10) / 10, vw: Math.round(vw * 10) / 10, d };
}

/** How many trailer stalls of a row the turnarounds cover (a stall more than 2% under the turnaround's paving is dropped). `stalls` is the row's stall
 *  rectangles in world feet ([[p,p,p,p], …]); the planner hands them over so this file needs no stall layout of its own. */
export function stallsCoveredBy(stallRings, paveRings, pbIn) {
  if (!stallRings.length || !paveRings.length) return 0;
  const pb = pbIn || paveRings.map(bbox);
  let n = 0;
  for (const s of stallRings) {
    const sb = bbox(s);
    if (!pb.some((b) => overlaps(b, sb))) continue;
    const a = Math.abs(pathArea([toPath(s)]));
    const hit = pathArea(clip(ClipperLib.ClipType.ctIntersection, [s], paveRings));
    if (a > 0 && hit / a > 0.02) n++;
  }
  return n;
}

/** The paving rings of every turnaround on `trailer`'s own court (the only turnarounds that drop its stalls). */
export function turnPaveForTrailer(trailer, els) {
  if (!trailer || trailer.type !== "trailer") return [];
  const out = [];
  for (const court of els || []) {
    if (!isTruckCourt(court) || !Array.isArray(court.turns) || !court.turns.length || court.hidden) continue;
    if (trailer.forCourt ? trailer.forCourt !== court.id : !(court.wallCourt && trailer.wallTrailer && trailer.attachedTo === court.attachedTo && trailer.stackSide === court.stackSide)) continue;
    court.turns.forEach((_, i) => { const g = turnGeometry(court, i, els); if (g) out.push(...g.pave); });
  }
  return out;
}

/** What a turnaround runs into, as plain words for its tag: [{ what }]. `ringOf(el)` gives any element's ring (centerline roads included); `parcels` are the
 *  plan's parcels (active ones bound the site; `pavingRing(pc)` gives a paving setback line when the parcel has one). */
const conflictCache = identityCache(16);
export function turnConflicts(court, idx, els, { parcels = [], settings, pavingRingOf = () => null } = {}) {
  const g = turnGeometry(court, idx, els);
  if (!g) return [];
  const key = `${court.id}#${idx}`;
  const memo = conflictCache.get(els, key);
  if (memo && memo.g === g && memo.parcels === parcels && memo.settings === settings) return memo.out;
  const out = conflictsOf(court, g, els, parcels, settings, pavingRingOf);
  conflictCache.set(els, key, { g, parcels, settings, out });
  return out;
}
function conflictsOf(court, g, els, parcels, settings, pavingRingOf) {
  const mine = g.frame.trailers;
  const out = [];
  const inter = (a, b) => { try { return pathArea(clip(ClipperLib.ClipType.ctIntersection, a, [b])); } catch { return 0; } };
  const pb = bbox(g.pave.flat());
  for (const x of els || []) {
    if (!x || x.id === court.id || x.hidden || mine.includes(x)) continue;
    const ring = ringOfEl(x, settings);
    if (!ring || ring.length < 3 || !overlaps(bbox(ring), pb)) continue;
    if (x.type === "building") { if (inter([g.truckRing], ring) > 1) out.push({ what: "Runs into the building" }); continue; }
    const name = x.type === "pond" ? "a pond" : x.type === "road" ? "a road" : x.type === "parking" ? "parking" : x.type === "trailer" ? "trailer parking" : x.type === "paving" ? "other paving" : null;
    if (name && inter(g.pave, ring) > 1) out.push({ what: `Runs into ${name}` });
  }
  const active = (parcels || []).filter((p) => p && p.active !== false && Array.isArray(p.points) && p.points.length >= 3);
  if (active.length) {
    const pts = g.pave.flat();
    if (pts.some((p) => !active.some((pc) => pointInRing(p, pc.points)))) out.push({ what: "Crosses the property line" });
    else {
      const lines = active.map((pc) => pavingRingOf(pc)).filter((r2) => Array.isArray(r2) && r2.length >= 3);
      if (lines.length && pts.some((p) => !lines.some((r2) => pointInRing(p, r2)))) out.push({ what: "Crosses the paving setback" });
    }
  }
  const seen = new Set();
  return out.filter((c) => (seen.has(c.what) ? false : (seen.add(c.what), true)));
}

/** Move a turn to a world point (its new centre), kept as (du, vw) on its end. */
export function turnAtPoint(court, turn, p, els) {
  const F = courtFrame(court, els), { of } = F.frame(turn.end);
  const q = of(p);
  return { ...turn, du: Math.round(q.a * 10) / 10, vw: Math.round(q.v * 10) / 10 };
}

const coveredCache = identityCache(64);
/** The trailer stalls a turnaround on `trailer`'s own court covers, as the same "band:k" keys a road trim uses (they drop out of every count: label, panel, Yield,
 *  AND out of the drawing: a covered stall keeps no stripes, on screen or in a PDF). `layout` is the row's `trailerStalls(...)` answer; `skip` an optional Set of
 *  keys already removed (a road trim), so nothing is taken off twice. Empty when no turn. (2026-12-29: the count dropped them but the canvas still drew their stripes.) */
export function trailerStallsUnderTurnSet(trailer, els, layout, skip) {
  const none = new Set();
  if (!trailer || trailer.points || !layout || !Array.isArray(layout.bands) || !(layout.tw > 0)) return none;
  const sig = `${layout.tw}|${layout.x0 || 0}|${layout.bands.map((b) => `${b.y}:${b.depth}:${b.n}`).join(",")}|${skip ? [...skip].sort().join(",") : ""}`;
  const memo = coveredCache.get(els, trailer.id);
  if (memo && memo.trailer === trailer && memo.sig === sig) return memo.set;
  const pave = turnPaveForTrailer(trailer, els);
  const set = new Set();
  if (pave.length) {
    const at = (lx, ly) => { const o = rot2(lx - trailer.w / 2, ly - trailer.h / 2, trailer.rot); return { x: trailer.cx + o.x, y: trailer.cy + o.y }; };
    const pb = pave.map(bbox);
    layout.bands.forEach((b, i) => {
      for (let k = 0; k < b.n; k++) {
        if (skip && skip.has(`${i}:${k}`)) continue;
        const x0 = (layout.x0 || 0) + k * layout.tw, x1 = x0 + layout.tw;
        if (stallsCoveredBy([[at(x0, b.y), at(x1, b.y), at(x1, b.y + b.depth), at(x0, b.y + b.depth)]], pave, pb)) set.add(`${i}:${k}`);
      }
    });
  }
  coveredCache.set(els, trailer.id, { trailer, sig, set });
  return set;
}
/** How many of `trailer`'s stalls a turnaround covers (see trailerStallsUnderTurnSet). */
export const trailerStallsUnderTurns = (trailer, els, layout, skip) => trailerStallsUnderTurnSet(trailer, els, layout, skip).size;

/** The on-canvas label size (px) for a truck circle of radius `rpx` px; below `TURN_LABEL_MIN_PX` (screen) it is hidden. */
export const TURN_LABEL_MIN_PX = 6.5;
export function turnLabelPx(rpx, sheet = false, lfK = 1) { return Math.min(13 * (sheet ? lfK : 1), rpx * 0.15); }
/**
 * Where the selected turn's move dot sits below the centre, in SCREEN px (straight down on screen, so rotation never matters):
 * just under the label so it never covers a letter, never further out than 60% of the circle. 0 when the label is hidden.
 * Dot radius 6 + a 4 px gap under the label's half-height.
 */
export function turnMoveDotDy(rpx) {
  const fs = turnLabelPx(rpx);
  if (fs < TURN_LABEL_MIN_PX) return 0;
  return Math.min(fs * 0.5 + 10, rpx * 0.6);
}
/** Below this paved radius on screen (px) a selected turn shows no grips, drag dot or "−" (they would pile onto one speck). */
export const TURN_HANDLES_MIN_PX = 20;
/**
 * The rings a turn's fill paints (owner 2026-12-29: no line through the turn). An opaque court colour paints the WHOLE paved turn, so the court's
 * own end edge, the trailer row's edge and the row/court seam under it are covered at every zoom; a see-through colour (fill opacity < 1) keeps
 * the cut that stops just inside the court, so the overlap never paints darker than the court.
 */
export function turnFillRings(g, st) {
  if (!g) return [];
  const op = st && Number.isFinite(+st.fillOpacity) ? +st.fillOpacity : 1;
  return op >= 0.999 ? g.pave : g.fillRings;
}
