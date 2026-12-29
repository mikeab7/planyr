/* Corner bump-out ("dog-ear") geometry (B362) + the wall-hugging-child span rule (B492 / NEW-2).
 *
 * A dog-ear is a building element flush at the END of a dock wall that projects out into the
 * truck court, taking that span out of dock use. It stores its corner (`side` = top/bottom/
 * left/right, `sign` = ±1 along the wall) and — once the user has resized it — its span ALONG
 * the dock wall plus its PROJECTION out from the dock face (`along`/`proj`). Absent → the
 * 55′×60′ default.
 *
 * The second half of this module is the WALL-KID placement rule (NEW-2 / NEW-3): an end-wall
 * sidewalk spans EXACTLY the extended side (building depth + the projection of any corner bump-out
 * that lengthens that wall) and every wall-hugging child sits FLUSH — no bare ground, no overlap.
 * Both are DERIVED placements, never a remembered box scaled by a ratio, which is what let the
 * strips drift on a host resize.
 *
 * Kept pure + framework-free (its own rot2 / SIDE_N, matching dockZones.js) so the
 * resize-survives-a-host-refit contract is unit-testable; SitePlanner + siteModel wire it in.
 */
import { anchoredAlongSpan } from "./dockZones.js";

export const DOGEAR_W = 55; // default span along the dock wall
export const DOGEAR_D = 60; // default projection out from the dock face

const SIDE_N = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
// True only for a real dock-wall side. The model layer guards on this before re-anchoring a
// dog-ear on load (NEW-6): a tampered/partial record with a missing or typo `side` must NOT
// reach dogEarGeom's `SIDE_N[side]` destructure (which would throw and blank the planner).
export const isDogEarSide = (s) => Object.prototype.hasOwnProperty.call(SIDE_N, s);
const rot2 = (x, y, deg) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
};

// Box geometry (centre, w/h, rot) of dog-ear `de` on building box `bx` ({cx,cy,w,h,rot}).
// The outer edge sits flush with the building corner (inset half its along-span) and it
// projects `proj` out past the dock face. The along-span is CLAMPED to the wall — never reset
// (so a host that shrinks past the corner pulls the bump in, but its stored size is preserved
// and springs back when the host grows again).
export function dogEarGeom(bx, de) {
  const { side, sign } = de;
  const [nx, ny] = SIDE_N[side];
  const alongIsX = ny !== 0; // horizontal (top/bottom) dock wall → corners spread along X
  const wallLen = alongIsX ? bx.w : bx.h;
  const along = Math.max(1, Math.min(de.along ?? DOGEAR_W, wallLen));
  const proj = Math.max(1, de.proj ?? DOGEAR_D);
  const w = alongIsX ? along : proj;
  const h = alongIsX ? proj : along;
  const lx = alongIsX ? sign * (bx.w / 2 - along / 2) : nx * (bx.w / 2 + proj / 2);
  const ly = alongIsX ? ny * (bx.h / 2 + proj / 2) : sign * (bx.h / 2 - along / 2);
  const off = rot2(lx, ly, bx.rot || 0);
  return { cx: bx.cx + off.x, cy: bx.cy + off.y, w, h, rot: ((((bx.rot || 0) % 360) + 360) % 360) };
}

// The along-wall span + outward projection of a dog-ear's BOX (w/h), resolved by which wall it
// hugs — the inverse of the w/h packing in dogEarGeom. Used to remember a user resize.
export const dogEarSize = (de, w, h) => (SIDE_N[de.side][1] !== 0 ? { along: w, proj: h } : { along: h, proj: w });

// Which perpendicular wall a corner bump-out lengthens (B492). A bump at the END of a dock wall
// projects out past the dock face, so it extends the building's PERPENDICULAR wall by its
// projection — and a sidewalk on that wall should span the full extended side. Shared with
// SitePlanner so the canvas + the geometry never disagree.
export function bumpSidewalkSide(side, sign) {
  const horiz = side === "top" || side === "bottom"; // dock wall runs along X
  return horiz ? (sign < 0 ? "left" : "right") : (sign < 0 ? "top" : "bottom");
}

// The full run (length along the wall) + along-axis centre shift of a sidewalk on `swSide` of
// building box `b`, once the corner bump-outs that lengthen that wall are folded in (B492). `bumps`
// is the building's dog-ears as [{side, sign, proj}] (proj = the bump's projection out from its dock
// face). Returns {run, alongShift} in building-LOCAL feet: alongShift is +X for a top/bottom strip,
// +Y for a left/right strip. PURE so the full-side span is unit-testable apart from the canvas.
export function sidewalkSpanForBumps(b, swSide, bumps = []) {
  const isVert = swSide === "left" || swSide === "right"; // run is along local Y
  const base = isVert ? b.h : b.w;
  let extNeg = 0, extPos = 0;                              // extension at the −axis / +axis ends
  bumps.forEach((bp) => {
    if (bumpSidewalkSide(bp.side, bp.sign) !== swSide) return;
    const endSign = SIDE_N[bp.side][isVert ? 1 : 0];       // bump dock-side normal along the run axis
    if (endSign < 0) extNeg += Math.max(0, bp.proj || 0);
    else extPos += Math.max(0, bp.proj || 0);
  });
  return { run: base + extNeg + extPos, alongShift: (extPos - extNeg) / 2 };
}

/* ---- Wall-hugging child placement (NEW-2 / NEW-3) ----------------------------------------
 * A "wall kid" is a bonded child that hugs one building side: a sidewalk / landscape strip, or a
 * side-parking row. Its geometry has TWO independent axes and they follow DIFFERENT rules:
 *
 *   • PERPENDICULAR (distance out from the wall) — ALWAYS derived, always flush: half the host
 *     side + whatever already sits between it and the wall (`gap`, e.g. a sidewalk's thickness)
 *     + half its own depth. Never a remembered gap: replaying a `perpGap` captured before the
 *     sidewalk changed is exactly what left the owner's west parking field stranded in bare
 *     ground while the east one stayed flush.
 *   • ALONG the wall (position + run) — the sidewalk span rule for strips (absolute); for side
 *     parking it is USER INTENT and the caller decides (see SitePlanner.relayoutWallKids).
 *
 * Everything here is in the host's LOCAL frame (host centre at the origin, host angle removed),
 * so the caller does one rotate back into world feet. */

// The perpendicular offset (host-local, signed) of a wall kid on `side` of host box `b`: flush
// past `gap` of intervening stuff, with `depth` = its own extent perpendicular to the wall.
export function wallKidPerp(b, side, depth, gap = 0) {
  const isVert = side === "left" || side === "right";
  const [nx, ny] = SIDE_N[side];
  return (isVert ? nx : ny) * ((isVert ? b.w : b.h) / 2 + Math.max(0, gap || 0) + depth / 2);
}

// The full host-local box of a wall kid: its centre {lx, ly} plus its extents on the HOST's two
// local axes {dimBX, dimBY}. `run`/`alongShift` are the along-wall length + centre shift the
// caller resolved (the span rule for a strip, stored intent for a pinned parking field).
export function wallKidBox(b, side, { depth, gap = 0, run, alongShift = 0 }) {
  const isVert = side === "left" || side === "right";
  const perp = wallKidPerp(b, side, depth, gap);
  return {
    lx: isVert ? perp : alongShift,
    ly: isVert ? alongShift : perp,
    dimBX: isVert ? depth : run,
    dimBY: isVert ? run : depth,
  };
}

// A wall STRIP (sidewalk / landscape) is fully derived: the span rule gives its run + centre
// shift, `gap` is 0 (a strip is always against the wall). Returns the host-local box plus the
// {run, alongShift} it came from, so a caller can assert the span rule directly.
export function wallStripBox(b, side, bumps = [], depth) {
  const span = sidewalkSpanForBumps(b, side, bumps);
  return { ...wallKidBox(b, side, { depth, gap: 0, ...span }), ...span };
}

/* ---- B2268801 — per-layer ALONG-WALL extent on a rear / end wall ------------------------------------------------
 * A dock-wall layer already carried `alongLen` + `alongAnchor` + `alongOff` (dockZones.anchoredAlongSpan). A rear / end
 * wall's layers (Walk, Buffer, Road, Trailer) take the SAME three keys, resolved against the wall's extended-side span
 * (`sidewalkSpanForBumps`: the wall plus any bump-out that lengthens it) — so one vocabulary, one resolver, on every wall.
 * A layer with no `alongLen` runs the whole span (every plan saved before this loads full-length, unchanged). Side
 * parking keeps its own stored run (`sideParkFit`, below); it is mapped to the same {run, alongShift} by the callers.
 * Everything here is in the host's LOCAL frame (alongShift is +X on a top/bottom wall, +Y on a left/right one). */
export const hasWallExtent = (k) => !!k && Number(k.alongLen) > 0;
/** A layer's resolved { run, alongShift } against the wall span `{ run, alongShift }`. */
export function wallKidExtent(kid, span, { beyond = false } = {}) {
  // `beyond` (owner 2026-12-16, every layer since 2026-12-29 "we don't need to have a largest allowed"): a layer the user dragged or
  // TYPED past the building's corner carries `alongPast` and keeps that run unclamped. Without the stamp the clamp window is
  // the extended wall, so a host that shrinks under a stored length still pulls it in.
  const e = anchoredAlongSpan({ stored: kid && kid.alongLen, anchor: kid && kid.alongAnchor, off: kid && kid.alongOff,
    chainAlong: span.run, chainShift: span.alongShift || 0, fullAlong: span.run,
    limitAlong: span.run, limitShift: span.alongShift || 0,   // the clamp window IS the extended wall, wherever its centre sits
    beyond: beyond && !!(kid && kid.alongPast) });
  return { run: e.along, alongShift: e.shift };
}
const EXT_TOL = 0.5;
/** The stored keys for a layer that should run `{ run, alongShift }` on a wall whose span is `span`. A layer on the span
 *  default stores NOTHING (it keeps tracking the wall); one flush with the wall's start / end stores that anchor, so it
 *  follows that end when a bump-out later lengthens the wall; anything else is a centre offset. `undefined` = drop key. */
export function extentFieldsFor(ext, span, { beyond = false } = {}) {
  const clear = { alongLen: undefined, alongAnchor: undefined, alongOff: undefined, alongPast: undefined };
  const sh = Number(ext.alongShift) || 0;
  // Owner 2026-12-16 — a drag that carries a flush layer PAST the wall's end is stored as dragged, stamped `alongPast`.
  const rawRun = Number(ext.run) || span.run;
  if (beyond && Math.abs(sh - (span.alongShift || 0)) + rawRun / 2 > span.run / 2 + EXT_TOL) {
    const q = (n) => Math.round(n * 100) / 100;
    return { alongLen: q(Math.max(1, rawRun)), alongAnchor: 0, alongOff: q(sh - (span.alongShift || 0)), alongPast: true };
  }
  const run = Math.max(1, Math.min(span.run, rawRun));
  const sStart = (span.alongShift || 0) - span.run / 2, sEnd = (span.alongShift || 0) + span.run / 2;
  if (Math.abs(run - span.run) <= EXT_TOL) return clear;
  const q = (n) => Math.round(n * 100) / 100;
  if (Math.abs(sh - run / 2 - sStart) <= EXT_TOL) return { alongLen: q(run), alongAnchor: -1, alongOff: 0, alongPast: undefined };
  if (Math.abs(sh + run / 2 - sEnd) <= EXT_TOL) return { alongLen: q(run), alongAnchor: 1, alongOff: 0, alongPast: undefined };
  return { alongLen: q(run), alongAnchor: 0, alongOff: q(sh - (span.alongShift || 0)), alongPast: undefined };
}
/** What the edit box shows for a layer running `ext` on `span`: its length, whether it is the full wall, and which end
 *  (if any) it is flush with — read off the GEOMETRY, so it is the same answer for strips, road, trailer and parking. */
export function layerAlignOf(ext, span) {
  const run = Number(ext.run) || 0, sh = Number(ext.alongShift) || 0, ss = Number(span.alongShift) || 0;
  const full = Math.abs(run - span.run) <= EXT_TOL;
  const start = Math.abs((sh - run / 2) - (ss - span.run / 2)) <= EXT_TOL, end = Math.abs((sh + run / 2) - (ss + span.run / 2)) <= EXT_TOL;
  return { len: run, max: span.run, full, start: !full && start, end: !full && end, centre: !full && Math.abs(sh - ss) <= EXT_TOL };
}
/** The { run, alongShift } a layer should have after an edit-box change (`{ len }` · `{ align: -1|0|1 }` · `{ full }`).
 *  A typed length keeps the end the layer is flush with (or its centre); Align moves the layer to that end of the wall. */
export function wallExtentAfter(cur, change, span) {
  const ss = Number(span.alongShift) || 0, sStart = ss - span.run / 2;
  if (change.full) return { run: span.run, alongShift: ss };
  const a = layerAlignOf(cur, span);
  // Owner 2026-12-29 — a TYPED length has no largest allowed: it may run past the wall (only an Align is held to it).
  const run = change.len == null ? Math.min(span.run, cur.run) : Math.max(1, Math.round(Number(change.len)));
  let sh;
  if (change.align != null) sh = change.align < 0 ? sStart + run / 2 : change.align > 0 ? ss + span.run / 2 - run / 2 : ss;
  else if (a.start) sh = sStart + run / 2;
  else if (a.end) sh = ss + span.run / 2 - run / 2;
  else sh = cur.alongShift;
  const wasPast = Math.abs(cur.alongShift - ss) + cur.run / 2 > span.run / 2 + EXT_TOL;
  if (change.align == null && (run > span.run || wasPast)) return { run, alongShift: sh };   // past the wall: held where it is, never slid back onto it
  const lim = Math.max(0, (span.run - run) / 2);
  return { run, alongShift: Math.min(ss + lim, Math.max(ss - lim, sh)) };
}
/** The box of a FLUSH road / wall-trailer layer with an along extent: its current perpendicular centre and depth kept,
 *  its length and position along the wall resolved from its keys (host-local, same shape as `wallKidBox`). */
export function flushKidBoxFor(b, side, bumps, kid) {
  const span = sidewalkSpanForBumps(b, side, bumps), e = wallKidExtent(kid, span, { beyond: true });
  const isVert = side === "left" || side === "right";
  const l = rot2(kid.cx - b.cx, kid.cy - b.cy, -(b.rot || 0));
  const { dimBX, dimBY } = hostAxisExtents(b, kid);
  const depth = isVert ? dimBX : dimBY;
  return isVert ? { lx: l.x, ly: e.alongShift, dimBX: depth, dimBY: e.run } : { lx: e.alongShift, ly: l.y, dimBX: e.run, dimBY: depth };
}

/* NEW-1 (wall layers) — a landscape BUFFER added to a wall through the Docks & walls strip is a FLUSH LAYER: it sits
 * beyond whatever is inboard of it (sidewalk, parking), so only its length ALONG the wall is derived. Treating it as
 * a wall strip snapped it flush to the wall, on top of the sidewalk — the panel listed Walk + Buffer, the canvas
 * drew only the buffer. A landscape strip that names its wall (`sidewalkSide`) is the legacy kind and stays derived. */
export const isFlushWallLayer = (x) => !!x && x.type === "landscape" && !x.sidewalkSide && !x.noFit;

/* The derived box of a wall strip. A flush layer keeps its CURRENT perpendicular position (the caller repacks it
 * beyond what is inboard); everything else is flush to the wall as before. */
export function wallStripBoxFor(b, side, bumps, depth, kid, minInner = 0) {
  let box = wallStripBox(b, side, bumps, depth);
  // B2268801 — a layer with its own along-wall extent (`alongLen`/`alongAnchor`/`alongOff`) runs THAT, resolved against
  // the extended-side span; a layer with none runs the whole span exactly as before.
  if (hasWallExtent(kid)) {
    const e = wallKidExtent(kid, box, { beyond: true });
    box = { ...wallKidBox(b, side, { depth, gap: 0, run: e.run, alongShift: e.alongShift }), run: e.run, alongShift: e.alongShift };
  }
  if (!isFlushWallLayer(kid) || !Number.isFinite(kid.cx) || !Number.isFinite(kid.cy)) return box;
  const l = rot2(kid.cx - b.cx, kid.cy - b.cy, -(b.rot || 0));
  const isVert = side === "left" || side === "right";
  const [nx, ny] = SIDE_N[side];
  const sg = isVert ? nx : ny;
  // `minInner` = how far from the host centre the layers inboard of it reach (the wall face at least): a
  // flush layer that sits inside that is pushed out to start there — never pulled in, never left on top of them.
  const want = sg * (isVert ? l.x : l.y), floor = (isVert ? b.w : b.h) / 2;
  const perp = Math.max(want, Math.max(floor, minInner) + depth / 2);
  return isVert ? { ...box, lx: sg * perp } : { ...box, ly: sg * perp };
}

/* How far from the host centre the DERIVED layers inboard of a flush layer reach on `side` (the wall face when
 * there are none). `others` = the bonded kids of the host the caller already knows are not flush layers. */
export function inboardReach(b, side, others) {
  const isVert = side === "left" || side === "right";
  const [nx, ny] = SIDE_N[side];
  const sg = isVert ? nx : ny;
  let reach = (isVert ? b.w : b.h) / 2;
  for (const k of others) {
    if (!k || k.points || !Number.isFinite(k.cx) || !Number.isFinite(k.cy)) continue;
    const l = rot2(k.cx - b.cx, k.cy - b.cy, -(b.rot || 0));
    const { dimBX, dimBY } = hostAxisExtents(b, k);
    reach = Math.max(reach, sg * (isVert ? l.x : l.y) + (isVert ? dimBX : dimBY) / 2);
  }
  return reach;
}

/* B2671304 (×2) — THE ONE PACK OF A WALL'S FLUSH LAYERS (buffer / road / wall trailer row).
 *
 * A flush layer is bonded to the EDGE of whatever is inboard of it (the wall face, a sidewalk, side parking), so its
 * perpendicular position is DERIVED, both ways: it starts exactly where the inboard layers end. The old rule
 * (`wallStripBoxFor`'s "pushed out … never pulled in") was one-directional, so growing a building or its parking
 * pushed the buffer out and shrinking it back left the buffer stranded where it had been pushed — the owner's
 * "expanding the building moves the buffer out, shrinking doesn't bring it back". Every refit (`relayoutWallKids`),
 * the load-time heal (`siteModel.normalizeWallKids`) and every panel edit (`SitePlanner.repackFlushBeyond`) now ends
 * here, so no path can leave a gap and an already-detached buffer snaps back on open.
 *
 * Several flush layers on one wall keep their outward ORDER (sorted by their current offset) and pack contiguously.
 * Only the perpendicular axis moves; length / position along the wall are resolved elsewhere. A wall that carries a
 * dock-chain member (court / trailer / chain buffer, laid out by `relayoutSide`) is left alone. `sideRef` is the box
 * used to infer an untagged child's side (the PRE-resize host during a resize). Returns the SAME array when nothing
 * moves. */
export const isFlushPackLayer = (x) => !!x && !x.points && !x.noFit
  && ((x.type === "landscape" && !x.sidewalkSide) || x.type === "road" || (x.type === "trailer" && !!x.wallTrailer) || (x.type === "paving" && !!x.wallCourt));
const isChainMember = (x) => !!(x.noFit || x.truckCourt || x.forCourt || x.forTrailer || x.prevZone);
export function repackFlushLayers(arr, b, side, sideRef = b) {
  if (!b || !SIDE_N[side] || !Array.isArray(arr)) return arr;
  const fin = (x) => ["cx", "cy", "w", "h"].every((k) => Number.isFinite(x[k]));
  const sideOf = (x) => x.sidewalkSide || x.sideParkSide || sideOfBondedBox(sideRef, x);
  const kids = arr.filter((x) => x && x.attachedTo === b.id && !x.points && !x.dogEar && x.type !== "driveInRamp" && fin(x) && sideOf(x) === side);
  const flush = kids.filter((x) => isFlushPackLayer(x));
  if (!flush.length || kids.some(isChainMember)) return arr;
  const isVert = side === "left" || side === "right";
  const [nx, ny] = SIDE_N[side];
  const sg = isVert ? nx : ny;
  const local = (x) => rot2(x.cx - b.cx, x.cy - b.cy, -(b.rot || 0));
  const perp = (x) => { const l = local(x); return sg * (isVert ? l.x : l.y); };
  const depth = (x) => { const e = hostAxisExtents(b, x); return isVert ? e.dimBX : e.dimBY; };
  let run = inboardReach(b, side, kids.filter((x) => !isFlushPackLayer(x)));
  const moves = new Map();
  flush.sort((p, q) => perp(p) - perp(q)).forEach((x) => {
    const d = depth(x), want = run + d / 2;
    if (Math.abs(perp(x) - want) > 1e-6) {
      const l = local(x);
      const off = rot2(isVert ? sg * want : l.x, isVert ? l.y : sg * want, b.rot || 0);
      moves.set(x.id, { cx: b.cx + off.x, cy: b.cy + off.y });
    }
    run += d;
  });
  return moves.size ? arr.map((x) => (x && moves.has(x.id) ? { ...x, ...moves.get(x.id) } : x)) : arr;
}
export const repackAllFlushLayers = (arr, b, sideRef = b) =>
  ["top", "bottom", "left", "right"].reduce((acc, s) => repackFlushLayers(acc, b, s, sideRef), arr);

/* ---- NEW-1/NEW-2: a wall's side parking is a STACK, not a single field ------------------------
 *
 * Exploding a parking field ("Split rows/aisles") replaces ONE 60 ft double-loaded module with
 * three pieces — stall row | drive aisle | stall row — each its own element, contiguous, stacked
 * outward from the wall. The owner does this to trim individual rows back around a fire lane, so
 * the pieces routinely carry DIFFERENT along-wall runs from each other (measured on the owner's
 * Silvestri plan: nine pieces running 679 → 486 ft in a taper). They are still ONE wall kid to the
 * host: their perpendicular positions are fully determined by the wall, the strip inboard of them,
 * and each other's depths.
 *
 * `sideParkStack` is the ONE derivation of that. It orders the pads inner→outer and gives each the
 * cumulative `gap` it must clear — the strip plus everything stacked inboard of it — so the canvas
 * refit, the load-time wall-kid heal and the host-run heal cannot answer "how far out does this
 * piece sit?" three different ways. With a single un-exploded field it returns exactly
 * `[{ el, depth, gap: stripDepth }]`, i.e. byte-for-byte what those three callers computed before.
 *
 * ORDER comes from `sideParkPiece` (stamped by the explode and by the load-time repair) when every
 * pad has one, and falls back to the pads' CURRENT perpendicular offsets otherwise — a fallback
 * that matters because every plan already on disk predates the stamp.
 */
export function sideParkStack(host, side, pads, stripDepth = 0) {
  const isVert = side === "left" || side === "right";
  const [nx, ny] = SIDE_N[side] || [0, 0];
  const sgn = isVert ? nx : ny;
  const rows = (pads || []).filter(Boolean).map((el) => {
    const { dimBX, dimBY } = hostAxisExtents(host, el);
    const l = rot2(el.cx - host.cx, el.cy - host.cy, -(host.rot || 0));
    return { el, depth: isVert ? dimBX : dimBY, perp: sgn * (isVert ? l.x : l.y) };
  });
  const idx = (r) => (Number.isFinite(r.el.sideParkPiece) ? r.el.sideParkPiece : null);
  const stamped = rows.every((r) => idx(r) !== null) && new Set(rows.map(idx)).size === rows.length;
  rows.sort((a, b) => (stamped ? idx(a) - idx(b) : a.perp - b.perp));
  let gap = Math.max(0, stripDepth || 0);
  return rows.map(({ el, depth }) => { const out = { el, depth, gap }; gap += depth; return out; });
}

// Which of the host's local axes a bonded box child's own w/h land on. A child may sit at a
// quarter turn from its host (a side-parking row runs ALONG a side wall), so its `w` is not
// necessarily the host's X extent. `cross` = the child is turned 90°/270° from the host.
export function hostAxisExtents(b, kid) {
  const rel = (((((kid.rot || 0) - (b.rot || 0)) % 360) + 360) % 360);
  const cross = Math.min(Math.abs(rel - 90), Math.abs(rel - 270)) < 45;
  return { cross, dimBX: cross ? kid.h : kid.w, dimBY: cross ? kid.w : kid.h };
}
// The inverse: host-axis extents back to the child's OWN w/h.
export const ownExtents = (cross, dimBX, dimBY) => (cross ? { w: dimBY, h: dimBX } : { w: dimBX, h: dimBY });

// The along-wall run + centre shift a bonded box child CURRENTLY has, in the host's local frame.
// Used to read a side-parking field's stored user intent off a legacy record (no schema change).
export function wallKidAlong(b, side, kid) {
  const isVert = side === "left" || side === "right";
  const { dimBX, dimBY } = hostAxisExtents(b, kid);
  const l = rot2(kid.cx - b.cx, kid.cy - b.cy, -(b.rot || 0));
  return { run: isVert ? dimBY : dimBX, alongShift: isVert ? l.y : l.x, depth: isVert ? dimBX : dimBY };
}

/* ---- NEW-1: WHEN a side-parking row's along-wall run counts as USER INTENT --------------------
 *
 * The along axis is "derive by default, preserve once touched": a field still sitting on the span
 * default tracks the host, and one the owner positioned himself is carried through every refit.
 * The bug was HOW "touched" was decided — from geometry alone, exactly the disease B1123 fixed for
 * a dock zone's `alongLen`:
 *
 *   `relayoutWallKids` runs on a host resize with the NEW host box but the OLD child boxes, so a
 *   field that was faithfully tracking the old span now measures different from the new one and is
 *   read as hand-positioned. Its run is clamped (so the plan LOOKS right) and the pre-resize run is
 *   stamped onto `sideParkFit` as "intent to spring back to". Nobody ever expressed that intent.
 *   The receipt is on the owner's Weld County plan: Building 2 is 577 ft long and its west field
 *   carries `sideParkFit: { run: 708.58 }` — 708.58 ft being the length of a DIFFERENT building,
 *   the one this one was duplicated from. Grow that host and the field springs out 131 ft past it.
 *
 * THE RULE, stated once and shared by the canvas refit AND the load-time heal so they cannot drift:
 *
 *   · A run LONGER than the wall it hugs is never intent — it is staleness. Every gesture that can
 *     set a run clamps it to the span, so a stored over-length run can only have come from a host
 *     that used to be longer (a resize, or a copy of a longer building). Such a field goes back to
 *     tracking the span, on BOTH axes: its along-CENTRE is stale by the same arithmetic (half the
 *     shrink), and keeping it would leave a correctly-sized field hanging off the end of the wall.
 *   · `pinAllowed` is the intent gate (B1123's `userResize`, by another name). Only a gesture aimed
 *     AT THIS FIELD may pin a run — the owner dragging its end is a real statement. A host refit, a
 *     duplicate, a relayout and the load-time heal all pass false and are structurally incapable of
 *     stamping.
 *
 * ⛔ NEW-2 (2026-07-31) — "PRESERVE ONCE TOUCHED" IS GONE, AND ITS REMOVAL IS THE POINT.
 * The rule above used to end with a third clause: a run SHORTER than the span, or a shifted centre,
 * was preserved exactly as it was found. That clause is what B1340 did not close and what the owner
 * reproduced on "Concept D — Sylvestri Retail" (`sms4zs8unbkg`) after a hard reload: building
 * `e1454731yyuqqs` had its DEPTH taken 220 → 200, its sidewalks correctly followed to 260 (200 + a
 * 60 ft bump projection), its truck court correctly followed — and its two end PARKING fields sat
 * at a run of 205 against that same 260 ft wall. On the building beside it, 80 ft of parking against
 * a 259 ft wall. Their PERPENDICULAR offsets were perfect, so B1340's position work was holding; it
 * was the SPAN that had gone stale, because an unstamped short run read as "the owner meant this"
 * forever and outlived the geometry it was measured against.
 *
 * A run is derivable from its host exactly like a position is, so it is DERIVED on the same
 * schedule and by the same rule:
 *   · NO STAMP → the run and the centre are the span default. An implicit difference is staleness,
 *     never intent, whichever direction it points.
 *   · A STAMP (`sideParkFit`) is the ONLY intent that counts. It is written ONLY by a gesture aimed
 *     at this field, it is EXPLICIT and per-element, and it is RE-CLAMPED to the host's span on
 *     every host change — so it can shrink with the wall and spring back when the wall grows, but it
 *     can never silently outlive the host it was measured against.
 *   · Dragging a field back onto the span default CLEARS the stamp: intent withdrawn is intent gone.
 * A deliberate resize therefore still survives every refit (it is recorded), and an accident no
 * longer does (it is not). Migration is deliberate and one-way: a plan carrying an unstamped short
 * run — nobody can tell an old accident from an old intent, and the owner has ruled that a field
 * matching its wall is the right default — is re-derived to its wall on the next open, LOUDLY
 * (`assembly-tear-detected`, span half).
 *
 * ⛔ NEW-3 (2026-09-22) — A GESTURE MAY NOW PIN A RUN *LONGER* THAN THE WALL TOO, AND THE RENDER
 * MUST STOP CLAMPING IT THE MOMENT IT DOES. The owner expands side parking past a corner bump-out
 * constantly — grab the end grip, pull past the wall, that's the whole gesture — and NEW-2's own
 * render still called `Math.min(curRun, spanRun)` even inside the `pinAllowed` branch, so the piece
 * visibly extended for exactly as long as the pointer was down and sprang back to the span the
 * instant `pinFrom` next read null (the very next non-gesture refit, including the reload heal).
 * `sideParkAlongRun` stopped being able to tell "the wall shrank under an old short stamp" (the
 * Weld defect NEW-2 exists to catch — still caught below) apart from "the owner just chose to run
 * past the CURRENT wall" (this one) — both present as `want.run > spanRun`.
 *
 * The fix is a marker, not a new rule: a stamp written by THIS gesture, when the drag itself went
 * past the span, carries `beyond: true`. From then on:
 *   · A `beyond` stamp is honoured EXACTLY as recorded, by every refit and by the load-time heal —
 *     the over-length branch never fires on it and it is never re-clamped to whatever span the wall
 *     happens to have now. Every host relayout named in the bug report (a sidewalk added/removed/
 *     resized, a bump-out added/removed/resized, the host itself resized) leaves it alone.
 *   · A stamp with NO `beyond` marker — every stamp on disk before this shipped, the Weld one
 *     included — is unaffected: it still re-clamps to the current span and drops the moment it goes
 *     over, exactly as NEW-2 left it. There is no way to retroactively "upgrade" an old stamp into a
 *     `beyond` one short of dragging that field's end again, which is the correct reading of it —
 *     an old stamp never expressed "run past the wall", so it never gets treated as though it had.
 *   · Dragging the field back onto the span default still withdraws the override completely,
 *     `beyond` included — there is only ever the one stamp per field, never a second field for "how
 *     far past".
 *
 * PURE, so the rule is unit-testable apart from the React canvas.
 */
export const SIDE_PARK_PIN_TOL_FT = 0.5; // below this a field still counts as sitting on the default

/**
 * @param cur    { run, alongShift } the field has NOW (wallKidAlong)
 * @param span   { run, alongShift } the span default for its side (sidewalkSpanForBumps)
 * @param stamp  its stored `sideParkFit` intent, or null
 * @param pinAllowed  true only for a gesture aimed at THIS field
 * @returns { run, alongShift, stamp, stale } — `stamp` is the `sideParkFit` to store (undefined =
 *          leave whatever is there, null = drop it); `stale` flags the over-length case for telemetry.
 */
export function sideParkAlongRun({ cur, span, stamp = null, pinAllowed = false, tol = SIDE_PARK_PIN_TOL_FT }) {
  const spanRun = Math.max(0, Number(span && span.run) || 0);
  const curRun = Math.max(0, Number(cur && cur.run) || 0);
  const curShift = Number(cur && cur.alongShift) || 0;
  const spanShift = Number(span && span.alongShift) || 0;
  const want = stamp && Number.isFinite(stamp.run) && stamp.run > 0 ? stamp : null;
  const offDefault = Math.abs(curRun - spanRun) > tol || Math.abs(curShift - spanShift) > tol;
  /* NEW-2 — a gesture aimed at THIS field is the only thing that can create intent, and it now
   * RECORDS that intent instead of leaving it implicit in the geometry. Recording is what makes the
   * override explicit, per-element and re-clampable; leaving it implicit is what made it sticky. */
  if (pinAllowed) {
    // Dragged back onto the span default → the override is withdrawn, not merely satisfied.
    if (!offDefault) return { run: spanRun, alongShift: spanShift, stamp: null, stale: false };
    /* NEW-3 — the render used to clamp here too (`Math.min(curRun, spanRun)`), which is the bug: a
     * gesture aimed at this field is a statement of exactly how long it should be, over-length
     * included, so it is honoured AS-IS. `beyond` marks a stamp that was deliberately pinned past
     * the wall's own span, so a LATER refit or the load-time heal (below) can tell it apart from an
     * old stamp that merely outlived a host that shrank under it — the Weld defect, which never set
     * this marker and must keep healing exactly as before. */
    const stampOut = { run: curRun, alongShift: curShift };
    if (curRun > spanRun + tol) stampOut.beyond = true;
    return { run: curRun, alongShift: curShift, stamp: stampOut, stale: false };
  }
  // NEW-3 — an explicit "run past the wall" stamp is honoured exactly as recorded, by every refit
  // and by the load-time heal: it is never treated as stale for being over-length, and it is never
  // re-clamped to whatever span the wall happens to have now.
  if (want && want.beyond) return { run: want.run, alongShift: Number(want.alongShift) || 0, stamp: undefined, stale: false };
  // Over-length, and not a recorded "beyond" override: the field, or the intent stored for it,
  // claims more wall than the host has, and every gesture that CAN set a run clamps it to the span
  // — so this can only be a longer host's number (the Weld defect).
  const overRun = (want ? want.run : curRun) > spanRun + tol;
  if (overRun) {
    // Stale on both axes → back onto the span default, and the impossible stamp goes with it.
    return { run: spanRun, alongShift: spanShift, stamp: want ? null : undefined, stale: true };
  }
  /* NEW-2 — no gesture, so the ONLY intent that counts is a RECORDED one. An unstamped divergence is
   * staleness in either direction (the Sylvestri case was SHORT, the Weld case was LONG) and goes
   * back onto the span. `stale` is what makes the load-time heal apply it and what makes it audible. */
  if (!want) return { run: spanRun, alongShift: spanShift, stamp: undefined, stale: offDefault };
  // A recorded override: honoured, but re-clamped to the wall the host currently has.
  return { run: Math.min(want.run, spanRun), alongShift: want.alongShift, stamp: undefined, stale: false };
}

// A host-local point back into world feet (rotate by the host angle, offset by its centre).
export const localToWorld = (b, lx, ly) => { const o = rot2(lx, ly, b.rot || 0); return { x: b.cx + o.x, y: b.cy + o.y }; };

// Which building side a bonded BOX child hugs, from its position alone (the tag-free fallback).
export function sideOfBondedBox(b, kid) {
  // A layer run well past the corner has its centre beyond that corner, where the position test below names the WRONG wall.
  if (kid.alongPast && SIDE_N[kid.stackSide]) return kid.stackSide;
  const l = rot2(kid.cx - b.cx, kid.cy - b.cy, -(b.rot || 0));
  const outX = Math.abs(l.x) - b.w / 2, outY = Math.abs(l.y) - b.h / 2;
  return outY >= outX ? (l.y >= 0 ? "bottom" : "top") : (l.x >= 0 ? "right" : "left");
}

// A dog-ear's {side, sign, along, proj} descriptor, recovering along/proj from its rendered box
// when the tag doesn't carry them. The ONE place that decision is made, so the sidewalk span, the
// re-anchor and the load-time heal can never read a bump's projection differently.
export const dogEarDesc = (el) =>
  (el.dogEar.along != null && el.dogEar.proj != null ? el.dogEar : { ...el.dogEar, ...dogEarSize(el.dogEar, el.w, el.h) });

// The bump descriptors sidewalkSpanForBumps wants, for every corner bump-out bonded to `b` in `arr`.
export const bumpsOfHost = (arr, b) =>
  arr.filter((x) => x && x.dogEar && x.attachedTo === b.id && isDogEarSide(x.dogEar.side)).map((x) => dogEarDesc(x));
