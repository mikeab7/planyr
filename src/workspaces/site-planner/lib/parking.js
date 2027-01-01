import { STALL_FIT_EPS } from "./stallFit.js";
// Pure parking-layout math (no React/DOM) — unit-tested in test/parking.test.js.
//
// A drive aisle is "double-loaded" when it has a stall row on BOTH sides, so a
// field of n stall rows stacks as depth(n) = n·stallDepth + ⌈n/2⌉·aisle (one
// aisle shared per pair of rows). The "+"/"−" stepping adds exactly one row at a
// time: a single-loaded bay (1 row + 1 aisle) becomes double-loaded (2 rows,
// sharing the same aisle) before a new aisle is inserted.

export function parkDepthForRows(n, sd, ai) {
  n = Math.max(1, Math.round(n));
  return n * sd + Math.ceil(n / 2) * ai;
}

export function parkRowsForDepth(h, sd, ai) {
  const mod = 2 * sd + ai;
  if (mod <= 0) return 1;                                     // a double-loaded module
  const m = Math.floor((h + STALL_FIT_EPS) / mod), rem = h - m * mod;  // full modules + leftover
  return Math.max(1, 2 * m + (rem >= sd - STALL_FIT_EPS ? 1 : 0));     // a leftover row is single-loaded
}

// B1790017 (NEW-2) — whether flipping cfg.flipDepth (mirroring the field's bands across its own
// depth, `bands.forEach(b => b.y = h - b.y - b.depth)` in siteGeometry.js's carStalls) would move
// any band. A field tiled by an EXACT whole number of double-loaded modules (row|aisle|row,
// depth 2·sd+ai) is symmetric about its own midpoint — mirroring just relabels which end each row
// sits at — so flipping paints byte-identical pavement. Any leftover depth (a lone single-loaded
// row, or dead space short of one) breaks that symmetry and flipping visibly moves the layout.
export function parkFlipIsNoOp(h, sd, ai) {
  const mod = 2 * sd + ai;
  if (!(mod > 0) || !(h > 0)) return false;
  const m = Math.floor((h + 1e-6) / mod);
  return Math.abs(h - m * mod) < 1e-6;
}

// Split a parking field of total depth `h` into independent pieces, each a
// DOUBLE-LOADED module (two stall rows sharing one drive aisle, depth 2·sd+ai),
// plus at most ONE trailing single-loaded row for a remainder that can't pair
// (B130). Never one row + a full aisle per row. The returned depths always sum to
// `h`, so splitting preserves the field's pavement and stall count exactly.
// Returns fewer than 2 pieces when there's nothing meaningful to split (≤ one
// module), so callers can no-op.
export function splitParkingPieces(h, sd, ai) {
  const mod = 2 * sd + ai;                                    // a double-loaded module
  if (!(mod > 0) || !(h > 0)) return [];
  const nFull = Math.floor((h + 1e-6) / mod);
  if (nFull < 1) return [];                                   // not even one full module → don't split
  const pieces = [];
  for (let i = 0; i < nFull; i++) pieces.push(mod);
  const rem = h - nFull * mod;
  if (rem >= sd - 1e-6) pieces.push(rem);                     // leftover ≥ a stall row → a single-loaded row
  else if (rem > 1e-6) pieces[pieces.length - 1] += rem;      // tiny remainder folds into the last module (keep total depth)
  return pieces;
}

// EXPLODE a parking field of total depth `h` into its individual constituent
// bands — every STALL ROW and every DRIVE AISLE as its OWN piece (B472 / NEW-1).
// This is the fine-grained inverse of the parking generator (the one level below
// splitParkingPieces, which stops at whole modules): a double-loaded module
// (two stall rows sharing one aisle) explodes into THREE pieces (row, aisle, row);
// a single-loaded bay (one row + its aisle) into TWO — never collapsing the aisle
// into a row, never a forced 2-element module result. Rows pair into double-loaded
// modules exactly as the field was built (parkDepthForRows), so aisles = ⌈rows/2⌉.
// The piece depths always sum to `h`, so exploding preserves the field's pavement
// and stall count exactly (aisles carry no stalls). Each piece is
// `{ kind: "row" | "aisle", depth }`, in near→far depth order. Returns fewer than 2
// pieces ONLY for a degenerate/empty field, so callers can no-op + surface it loudly.
export function explodeParkingBands(h, sd, ai) {
  if (!(sd > 0) || !(h > 0)) return [];                       // degenerate config → nothing to explode
  const mod = 2 * sd + ai;                                    // a double-loaded module: row | aisle | row
  if (!(mod > 0)) return [];
  const pieces = [];
  let used = 0;
  while (h - used >= mod - 1e-6) {                            // tile every full double-loaded module
    pieces.push({ kind: "row", depth: sd });
    pieces.push({ kind: "aisle", depth: ai });
    pieces.push({ kind: "row", depth: sd });
    used += mod;
  }
  // A trailing single-loaded bay (one more row + its drive aisle) for the remainder —
  // but ONLY when there's room for a whole extra row beyond what's already placed, so a
  // bare one-row band (depth ≈ sd, nothing to separate) correctly explodes to NOTHING.
  let rem = h - used;
  if (rem >= sd - 1e-6) {
    pieces.push({ kind: "row", depth: sd });
    rem -= sd;
    if (rem > 1e-6) pieces.push({ kind: "aisle", depth: rem });   // the leftover IS the bay's drive aisle
  } else if (rem > 1e-6 && pieces.length) {
    pieces[pieces.length - 1].depth += rem;                  // a sub-row remainder folds into the last band (keep total depth)
  }
  return pieces.length >= 2 ? pieces : [];                    // <2 ⇒ nothing meaningful to separate → caller no-ops
}

/* ----------------------- curb adjacency (B130) -------------------- */
// Paved element types whose presence against an edge means "pavement meets
// pavement" — a drive-aisle opening, or continuous paving / an internal seam
// between abutting pads — so NO curb belongs on that edge.
export const PAVED_NEIGHBOR_TYPES = ["parking", "paving", "road", "trailer"];

function rotPt(x, y, deg) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}
// Point inside a rectangle element (cx,cy,w,h,rot), small tolerance.
function pointInRectEl(px, py, el) {
  const d = rotPt(px - el.cx, py - el.cy, -(el.rot || 0));
  return Math.abs(d.x) <= el.w / 2 + 1e-6 && Math.abs(d.y) <= el.h / 2 + 1e-6;
}
// Does element A's LOCAL edge (axis 'x'|'y', sign ±1) sit flush against a paved
// neighbour? Samples a few points just OUTSIDE the edge and tests whether any land
// inside a paved rectangle. True ⇒ the edge meets pavement (opening / seam) ⇒ no
// curb. False ⇒ it meets non-paving (dirt, landscape, a dead-end) ⇒ curb it.
/* a road drawn on a centre line (`pts`) is not a rectangle: its w × h is only its bounding box, which took a lot's whole curb away because a road passed diagonally nearby.
 * Where such a road opens into the lot the curb is cut at its mouth instead (roadNetBuild `mouths`). */
export function edgeAbutsPaving(A, axis, sign, neighbors, eps = 1.5) {
  const paved = (neighbors || []).filter(
    (b) => b && b.id !== A.id && !b.points && !b.pts && PAVED_NEIGHBOR_TYPES.includes(b.type),
  );
  if (!paved.length) return false;
  const pts = [];
  for (const t of [-0.35, 0, 0.35]) {
    const lx = axis === "y" ? t * A.w : sign * (A.w / 2 + eps);
    const ly = axis === "y" ? sign * (A.h / 2 + eps) : t * A.h;
    const wpt = rotPt(lx, ly, A.rot || 0);
    pts.push({ x: A.cx + wpt.x, y: A.cy + wpt.y });
  }
  return paved.some((b) => pts.some((p) => pointInRectEl(p.x, p.y, b)));
}

/* ----------------------- freestanding split-stack membership (NEW-1) -------------------- */
// B1625728 fixed "Split rows/aisles" → "+" for a WALL-BONDED field by grouping siblings via the
// host + side (`sideParkPadsOn`, dogEar.js `sideParkStack`) and flagged the freestanding case as
// unfixed: "a freestanding stack has no shared host/side to group siblings by". There is nothing
// to group by because there is no host — but `explodeParkingBands` still lays every piece out
// CONTIGUOUSLY along one local depth axis with an exact (zero-gap) fit, so that geometry IS a
// reliable identity: same width, same rotation, touching. This mirrors the standing rule right
// above `sideParkPadsOn` in SitePlanner.jsx — "what is on this wall is answered by GEOMETRY, with
// the tag as a fast path" — applied where there is no wall to test against. `sideParkPiece`
// (already stamped by the explode) orders the result when present; it is never REQUIRED for
// membership, so a plan where the tag went missing degrades to a correctly-ordered geometric read
// rather than an invisible stack.
const PAVED_STACK_TYPES = new Set(["parking", "paving"]);
const angleClose = (a, b, tolDeg = 0.5) => Math.abs((((a - b + 180) % 360 + 360) % 360) - 180) < tolDeg;

/**
 * The freestanding (non-wall-bonded) split stack `el` belongs to: the contiguous run of
 * parking/paving pieces sharing `el`'s width and rotation, touching end to end along that shared
 * axis, walked outward from `el` in both directions (so `el` may be any piece in the stack, not
 * just an end). Ordered from the field's original near end to its far end. A lone, un-split field
 * (or a bonded one — this never groups an `attachedTo` element) returns `[el]`.
 */
export function freeParkStack(el, all, eps = 0.5) {
  if (!el || el.attachedTo || el.points || !PAVED_STACK_TYPES.has(el.type)) return el ? [el] : [];
  const rot = ((el.rot || 0) % 360 + 360) % 360;
  const rad = (-rot * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const toLocal = (dx, dy) => ({ x: dx * cs - dy * sn, y: dx * sn + dy * cs });
  const rows = (all || [])
    .filter((x) => x && !x.attachedTo && !x.points && PAVED_STACK_TYPES.has(x.type)
      && Math.abs((x.w || 0) - (el.w || 0)) < eps && angleClose(x.rot || 0, rot))
    .map((x) => {
      const l = toLocal(x.cx - el.cx, x.cy - el.cy);
      return { el: x, lx: l.x, lo: l.y - x.h / 2, hi: l.y + x.h / 2 };
    })
    .filter((r) => Math.abs(r.lx) < eps); // on the SAME stacking line, not merely alongside it

  const seed = rows.find((r) => r.el.id === el.id);
  if (!seed) return [el];
  let lo = seed.lo, hi = seed.hi;
  const chain = [seed];
  const remaining = rows.filter((r) => r !== seed);
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = remaining.length - 1; i >= 0; i--) {
      const r = remaining[i];
      if (r.lo <= hi + eps && r.hi >= lo - eps) {         // touches (or overlaps) the covered range
        lo = Math.min(lo, r.lo); hi = Math.max(hi, r.hi);
        chain.push(r); remaining.splice(i, 1); grew = true;
      }
    }
  }
  chain.sort((a, b) => (Number.isFinite(a.el.sideParkPiece) && Number.isFinite(b.el.sideParkPiece))
    ? a.el.sideParkPiece - b.el.sideParkPiece : a.lo - b.lo);
  return chain.map((r) => r.el);
}

/* NEW-1 (B1749152 dispatch) — A DIRECT CANVAS RESIZE of one piece of a FREESTANDING split stack
 * never moved its siblings, so growing/shrinking one row overlapped the next one instead of
 * pushing it — the exact "resizing ONE piece of a bonded stack in place doesn't move its
 * siblings" root cause `freeParkStack`'s own header describes, except that fix (B1625728,
 * growFreeParkStack) only reached the "+"/"−" ladder, never a direct edge/corner drag on the
 * canvas. `refitChildren` already re-lays a WALL-BONDED stack on every resize frame
 * (relayoutWallKids); this closes the gap the freestanding remainder left open.
 *
 * The resized piece's own box (whichever edge the drag actually grabbed — a plain edge drag keeps
 * the OPPOSITE edge fixed, a corner drag both axes at once) is trusted as-is; it is never
 * re-derived from an assumed "always grows from this one fixed end" rule the way the wall-bonded
 * case can (there, `wallKidBox`'s `gap` always measures from the WALL, so it doesn't matter which
 * edge the user dragged — every resize reads as "grow away from the wall"). A freestanding stack
 * has no such absolute reference, so the fix instead PROPAGATES: whichever of the resized piece's
 * two neighbours (in `sideParkPiece` order) no longer touches it cleanly gets the whole chain on
 * its side shifted by exactly the gap/overlap that opened, so contiguity is restored on BOTH sides
 * independently — the side whose edge stayed put shows a zero gap and is left untouched, the side
 * that moved gets shifted to meet it. `resizedId` names which piece in `stack` is the pivot;
 * omitted, `stack[0]` is used (a caller relaying without a specific gesture in mind). Depth is
 * each piece's own extent along the stack's shared axis (`h`, since every piece — split or
 * appended — is built with its depth on the local-Y axis at a shared `rot`, per
 * `splitParkingRows`/`growFreeParkStack`); `stack[0].rot` is assumed shared by every member,
 * exactly as `freeParkStack`'s own width/angle membership test already requires.
 * Identity-preserving (both the array and any untouched member) when nothing needs to move.
 */
export function relayoutFreeStack(stack, resizedId) {
  if (!Array.isArray(stack) || stack.length < 2) return stack;
  const idx = resizedId != null ? stack.findIndex((p) => p && p.id === resizedId) : 0;
  const k = idx >= 0 ? idx : 0;
  const rot = (stack[k] && stack[k].rot) || 0;
  const u = rotPt(0, 1, rot);                                   // shared stacking axis, local +y in world
  const along = (x, y) => x * u.x + y * u.y;                     // scalar coordinate along the stacking axis
  const edgeAt = (p, sign) => along(p.cx + u.x * sign * p.h / 2, p.cy + u.y * sign * p.h / 2);
  const shift = (arr, from, to, step, delta) => {
    for (let i = from; i !== to; i += step) arr[i] = { ...arr[i], cx: arr[i].cx + u.x * delta, cy: arr[i].cy + u.y * delta };
  };
  const out = stack.slice();
  let changed = false;
  if (k > 0) {                                                  // close a gap/overlap toward the near (-u) side
    const delta = edgeAt(out[k], -1) - edgeAt(out[k - 1], 1);
    if (Math.abs(delta) > 1e-6) { shift(out, k - 1, -1, -1, delta); changed = true; }
  }
  if (k < out.length - 1) {                                     // close a gap/overlap toward the far (+u) side
    const delta = edgeAt(out[k], 1) - edgeAt(out[k + 1], -1);
    if (Math.abs(delta) > 1e-6) { shift(out, k + 1, out.length, 1, delta); changed = true; }
  }
  return changed ? out : stack;
}
