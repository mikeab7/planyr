/* Dissolved road-network surface — the road connection rendered as TOPOLOGY, not as a patch.
 *
 * Why this module exists (NEW-1 / NEW-2, superseding B945/B946/B949/B953/B964/B971/B989/B1005/B1006).
 * Every prior fix drew each road as its own strip and then painted a "cover" over the junction to hide
 * the place where two strips butt. That approach can never be right, because the artifacts are not
 * decoration — they are the geometry:
 *   • the side road's strip really does continue past the through road's curb line all the way to the
 *     through CENTERLINE, so its flat end cap and its two back-of-curb strokes really are sitting on the
 *     through road's pavement. That is the owner's "a rectangle intersecting a rectangle";
 *   • the through road's own back-of-curb stroke really does run straight across the mouth;
 *   • two semi-transparent strips really do double where they overlap, so the junction reads darker.
 * A patch can only ever hide those where the patch happens to land, which is why the defect came back
 * on every topology the patch wasn't tuned for (curved through-road, oblique road-to-road tee).
 *
 * The fix: DISSOLVE. A junction is a boolean UNION of the pavement pieces that meet there —
 *   [each road's back-of-curb strip ring] ∪ [each junction's additive curb-return wedges] ∪ [weld patches]
 * — computed with clipper-lib (already this repo's engine for robust polygon ops: pondOffset.js,
 * polyClip.js). The result is ONE region per connected cluster, so the renderer paints one fill at one
 * opacity and strokes one continuous curb line. There is no seam to hide, nothing to knock out of a
 * mask, and no fill stacking — at any angle, on straight or curved roads, road-to-road or road-to-drive.
 *
 * Pure: world feet in, world feet out. No React, no DOM. Unit-tested in test/roadNetwork.test.js.
 */
import ClipperLib from "clipper-lib";
import { pointInRing, ringArea, distToSegment as segDist } from "./ringMath.js";
import { DEFAULT_TESS_DEG } from "./roadGeometry.js";
import { boundedCache, pointsSignature } from "./pureCache.js";

const SCALE = 1000;           // feet → thousandths of a foot: on a hundredth-foot grid a small corner's arc came back as a few straight pieces (constraint #91)
const CLEAN_DELTA = SCALE * 0.001;

const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromPath = (path) => path.map((c) => ({ x: c.X / SCALE, y: c.Y / SCALE }));
const isRing = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
const isLine = (l) => Array.isArray(l) && l.length >= 2 && l.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

/* Morphological CLOSE (dilate by `d`, erode by `d`) of a set of paths, with MITER joins so a real
 * square corner comes back square and only sub-`d` junk is removed.
 *
 * Why the dissolve needs it: the pieces being unioned come from two different generators. A road strip
 * is a TESSELLATED buffer of the centerline; a curb-return wedge is solved analytically. Where they are
 * supposed to share an edge they can miss by a fraction of an inch (tessellation sagitta on a curve, the
 * flat end cap sitting a few hundredths past the corner, plain rounding onto clipper's centi-foot grid).
 * Union alone then leaves hair-thin SLIVERS inside the junction — 6–20 sf holes a few inches wide, which
 * stroke as exactly the kind of faint seam this whole change exists to kill — and occasionally leaves a
 * return floating as its own island because it only TOUCHED the strip instead of overlapping it. A close
 * at a fraction of a foot is far below anything real on a road (the narrowest true feature is a 6" curb)
 * and removes that entire class of numerical junk. */
const CLOSE_FT = 0.4;
function closePaths(paths, d) {
  if (!(d > 0)) return paths;
  const grow = new ClipperLib.ClipperOffset(10, CLEAN_DELTA);
  grow.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const bigger = new ClipperLib.Paths();
  grow.Execute(bigger, d * SCALE);
  const shrink = new ClipperLib.ClipperOffset(10, CLEAN_DELTA);
  shrink.AddPaths(bigger, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const back = new ClipperLib.Paths();
  shrink.Execute(back, -d * SCALE);
  return back && back.length ? back : paths;
}

/* B1611840 (NEW-1) — a dissolved junction ring can carry a spurious near-duplicate vertex right at
 * a curb-return tangent point. The pieces being unioned come from two different generators (a
 * tessellated strip, an analytically solved fillet wedge, occasionally a defensive convex-hull
 * fallback) that rarely land on exactly the same point, and the morphological close above (which
 * exists precisely to bridge that sub-inch gap) can itself leave a short "in and out" detour of a
 * few hundredths to a couple of feet where two pieces meet. Sub-inch, no enclosed unpaved area,
 * nothing visible today at working zoom — but the same species of numerical noise that has already
 * grown into a visible thin paved spike once, when a later geometry change nudged it into view. So
 * this cleans the ring rather than waiting for a repeat.
 *
 * A LEGITIMATE sharp turn in this geometry (a road's own flat end cap, ~90°; the mouth chord
 * between two curb returns meeting near-perpendicular, close to 180°) always rides a segment of
 * REAL length — the road's own half-width or more. Only a spurious point rides a SHORT one. So a
 * vertex is a spike only when BOTH the turn there exceeds a sane bound AND at least one of its
 * adjoining segments is short — and that LENGTH half is what already excludes every legitimate
 * sharp turn, since a flat end cap or a mouth chord never rides a short leg. The turn half exists
 * only to protect a smoothly tessellated arc from being mistaken for a spike.
 *
 * ⛔ (NEW-1, follow-up) — 100° was NOT that protection; it was slack the length guard didn't need.
 * Measured on the deployed B1611840 build: an oblique road-into-pad junction still carried two
 * spurious vertices 0.04–0.05 ft apart, turning ~82–88° each — comfortably UNDER the old 100°
 * bound, so `ringSpikes` never saw them (`test/roadJunctionRingCleanup.test.js`'s red-proof used
 * the SAME 100° bound as its own instrument and so couldn't see them either). The only real ceiling
 * a tessellated arc vertex can ever reach is `DEFAULT_TESS_DEG` (roadGeometry.js) itself: the arc
 * builder always spends `ceil(sweepDeg / DEFAULT_TESS_DEG)` steps, so no single step can ever turn
 * more than `DEFAULT_TESS_DEG` — never "however short its chords get," an exact bound, not a
 * hand-wave. Since every legitimate sharp turn is already excluded by LENGTH (above), the turn bound
 * only has to clear that one real ceiling, with margin for a small-radius arc's rounding — so it is
 * pinned well below the reported 82–88° defects instead of well above a 90° corner that was never
 * this guard's job to exclude. Swept over a fine-grained oblique angle sweep (every 0.1° from 0–89°,
 * both a rect pad and a road-to-road tee, two width/radius classes) confirms the new bound leaves no
 * ring — other than an already-triangular sliver, which no single-vertex removal can shrink further
 * — carrying a turn this sharp on a segment this short. */
export const RING_SPIKE_TURN_DEG = DEFAULT_TESS_DEG * 5;   // 30° — >5x the one real ceiling (see above); every
                                                            // legitimate sharp turn is excluded by LEN_FT instead
export const RING_SPIKE_LEN_FT = 2.0;     // above every measured spurious segment (see DRIFT below —
                                          // this LENGTH proxy is no longer the deciding condition)

/* ⛔ B<NEW-1>/B<NEW-2> (2026-09-18) — THE LENGTH PROXY ABOVE IS NOT A TEST OF "SPURIOUS", AND SEVEN
 * ROUNDS OF THE ACUTE-SIDE CURB-RETURN ITEM DIED ON THAT. Its own header (above) argues that every
 * legitimate sharp turn in this geometry rides a segment at least a couple of feet long. MEASURED,
 * that premise is FALSE, at both call sites, on REAL geometry:
 *   • road-into-PAD — a curb return's arc runs TANGENT into the pad edge, so the dissolved ring has a
 *     genuine ~177° CUSP there whose incoming leg is the arc's own last tessellation chord (1.52 ft).
 *     The cusp exists because the PAD is not part of this dissolve (roads paint at Z_LAYER 0, the pad
 *     at 1, so the pad covers it) — the shape is correct and invisible, and it is not junk.
 *   • road-to-ROAD tee near a through road's own END — the leftover sliver of that road's flat end cap
 *     between the return's clamped overshoot lip and the cap corner: a real 90° corner on a 1.11 ft leg.
 * Both were convicted, and — because `collapseRingSpikes` re-measures after each removal — removing one
 * exposed the NEXT arc vertex in the same cusp, so the pass CASCADED and ate the whole curb return one
 * ~1.5 ft chord at a time. Measured on the road-into-pad case: a complete, correctly tessellated 21-point
 * arc (fitted R 15.155, RMS 0.0002) entered the union intact and left it with 5 points and a straight
 * 18 ft chord across the corner. That is the "fold" / "truncated return" this family has been chasing
 * since B1645792 — the wedge builder was never wrong; the cleanup was eating its output.
 *
 * THE REAL TEST OF "SPURIOUS" IS NOT "a short segment" — it is "REMOVING IT BARELY MOVES THE BOUNDARY".
 * A numerical detour is redundant by definition: the union already traces essentially the same line
 * without it. A real corner is not, however short the segment it rides. So a vertex is only convicted
 * when its own DRIFT — its distance from the straight segment joining its two neighbours, i.e. exactly
 * how far the ring moves if it goes — is below `RING_SPIKE_DRIFT_FT`. This is strictly SUBTRACTIVE:
 * every condition that applied before still applies, so nothing that survived the old pass can now be
 * removed, and every artifact the old pass was built for is still removed (the B1611840 / B1690816 junk
 * measured 0.04–0.05 ft apart — drift ≤ 0.05 ft, an order of magnitude inside the cap).
 *
 * THE CAP IS CHOSEN FROM THE TWO MEASURED POPULATIONS, BEFORE LOOKING AT ANY OUTCOME (PERCEPTUAL-PARITY
 * §4): measured junk drift ≤ 0.05 ft; the shortest REAL segment adjoining a sharp corner measured here
 * is 1.11 ft. 0.25 ft sits 5× above the first and 4.4× below the second, and is itself half the
 * narrowest real feature this module ever draws (a 6 in curb). */
export const RING_SPIKE_DRIFT_FT = 0.25;

/* A BACKSTOP on the whole pass — a different question from the one above, with its own derivation.
 * `RING_SPIKE_DRIFT_FT` is the load-bearing guard and asks "is this ONE vertex redundant?"; it alone
 * is what stops the cascade, because every step of the cascade is itself a sharp turn on a full
 * tessellation chord and so fails that test on its own merits. This one asks the blunter question
 * "has the pass, in total, moved the drawn outline?" and exists so that no chain of individually
 * redundant removals can ever add up to an edit, whatever future geometry feeds this.
 * THE CEILING: the shortest REAL segment measured adjoining a sharp corner anywhere in this
 * geometry is 1.11 ft (a road's own flat end cap beside a return's clamped overshoot lip), so a
 * ceiling of 1 ft cannot walk over a genuine feature; and 1 ft of boundary on a site plan is far
 * below anything visible at working zoom. MEASURED, the largest legitimate cluster found in a
 * 7,200-case sweep is three tangent-point spurs totalling 0.68 ft, which clears it; the curb-return
 * cusp that started this item needs 1.5 ft on its FIRST step and is refused by the per-vertex rule
 * long before this one is consulted. A pass that hits this ceiling STOPS, leaving whatever it has
 * not yet cleaned — always the safe direction: an un-cleaned sub-inch spur is invisible, and eating
 * a curb return is not. */
export const RING_SPIKE_PASS_DRIFT_FT = 1.0;

/* A vertex-level spike rides on an otherwise-viable ring; `collapseRingSpikes` deliberately leaves a
 * ring alone once it is down to a triangle (removing a vertex from a triangle isn't a "collapse",
 * it's deleting the shape). But the SAME union that leaves a spurious detour on a real ring can also
 * emit a whole SEPARATE micro-polygon: a phantom disconnected fleck of pavement (its own tiny outer
 * region) or a phantom enclosed fleck of "unpaved" ground (a tiny hole) — found sweeping the
 * road-to-road tee case (a 1.3 sf triangular hole at a road-tee side angle nothing had swept before)
 * and the road-into-pad case (a 0.03 sf triangular island). Neither is a spike on a ring; both are the
 * ring. So this is a separate, AREA-based floor, applied to a whole emitted outer/hole ring after
 * `collapseRingSpikes` has already done what it can: below it, nothing this small can be a real
 * feature — the smallest real thing this module ever emits is a roundabout's own central island
 * (`ROUNDABOUT_MIN_D`/`circulatoryWidthFt`, roundabout.js: even at the smallest class band the
 * island clears ~130 sf) — so a micro-region this size is numerical noise, not geometry, and is
 * dropped outright rather than rendered as a fleck of paint or a fleck of bare ground. */
export const RING_MICRO_AREA_FLOOR_SQFT = 10;   // ~7.5x the largest measured noise fragment (1.33 sf),
                                                 // ~13x below the smallest legitimate feature (a
                                                 // roundabout island, ~130 sf at the smallest class band)

// Per-vertex signed turn angle (degrees, 0 = straight through, ±180 = a full reversal) between the
// incoming and outgoing edge, paired with both adjoining segment lengths.
export function ringTurnAngles(ring) {
  const n = ring && ring.length;
  if (!n || n < 3) return [];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
    const v1x = b.x - a.x, v1y = b.y - a.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const len1 = Math.hypot(v1x, v1y), len2 = Math.hypot(v2x, v2y);
    if (!(len1 > 1e-9) || !(len2 > 1e-9)) { out.push({ i, turnDeg: 0, len1, len2 }); continue; }
    const turnDeg = (Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y) * 180) / Math.PI;
    out.push({ i, turnDeg, len1, len2 });
  }
  return out;
}

// Distance from `p` to the straight segment a→b (ft). Used as a vertex's DRIFT: how far the ring
// would move if that vertex were removed and its two neighbours joined directly.

// The worst distance any point of `orig` sits from the polyline/ring `ring` (ft) — the one-sided
// Hausdorff distance used to bound how far a whole collapse pass may move the boundary from where
// the union actually put it. Measured against the ORIGINAL ring, never the previous step, so a chain
// of individually-tiny removals cannot accumulate into a visible edit (the same discipline
// `simplifyRoadVertices` already uses in roadGeometry.js, and for the same reason).
export function ringDrift(orig, ring) {
  if (!Array.isArray(orig) || !Array.isArray(ring) || ring.length < 2) return 0;
  let worst = 0;
  for (const p of orig) {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const d = segDist(p, ring[i], ring[(i + 1) % ring.length]);
      if (d < best) best = d;
      if (best <= worst) break;            // cannot raise the running worst — stop early
    }
    if (best > worst) worst = best;
  }
  return worst;
}

// Every vertex that reads as a spurious spike. THREE conditions, all necessary: a sharp turn, a short
// adjoining segment, AND a DRIFT below `RING_SPIKE_DRIFT_FT` — see the header above `RING_SPIKE_DRIFT_FT`
// for the measurements that make the third one load-bearing (without it this convicts a curb return's
// own tangential cusp and a road's own end cap, and then cascades along the arc).
export function ringSpikes(ring, opts = {}) {
  const turnDeg = Number.isFinite(opts.turnDeg) ? opts.turnDeg : RING_SPIKE_TURN_DEG;
  const lenFt = Number.isFinite(opts.lenFt) ? opts.lenFt : RING_SPIKE_LEN_FT;
  const driftFt = Number.isFinite(opts.driftFt) ? opts.driftFt : RING_SPIKE_DRIFT_FT;
  const n = ring && ring.length;
  if (!n || n < 3) return [];
  const out = [];
  for (let i = 0; i < n; i++) {                       // the cheap questions first: this is asked again after every removal
    const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
    const v1x = b.x - a.x, v1y = b.y - a.y, v2x = c.x - b.x, v2y = c.y - b.y;
    if (v1x * v1x + v1y * v1y >= lenFt * lenFt * 1.000001 && v2x * v2x + v2y * v2y >= lenFt * lenFt * 1.000001) continue;
    if (!(segDist(b, a, c) < driftFt)) continue;
    const len1 = Math.hypot(v1x, v1y), len2 = Math.hypot(v2x, v2y);
    if (!(len1 < lenFt || len2 < lenFt) || !(len1 > 1e-9) || !(len2 > 1e-9)) continue;
    const t = (Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y) * 180) / Math.PI;
    if (Math.abs(t) > turnDeg) out.push({ i, turnDeg: t, len1, len2 });
  }
  return out;
}

/* Collapse spurious spike vertices out of a closed ring before it is emitted. Iteratively removes
 * ONE vertex per pass (re-measuring afterward, since removing a vertex can expose a new short
 * segment between its former neighbours) until none remain or the ring would drop below a
 * triangle. This only ever REMOVES a vertex sitting on a short, sharply-turning detour, so the
 * covered area can only change by a small, bounded amount — never a visible edit at working zoom
 * (PERCEPTUAL-PARITY). A ring already at or below a triangle is returned unchanged. */
export function collapseRingSpikes(ring, opts = {}) {
  if (!Array.isArray(ring) || ring.length < 4) return ring;
  const passDriftFt = Number.isFinite(opts.passDriftFt) ? opts.passDriftFt : RING_SPIKE_PASS_DRIFT_FT;
  const orig = ring.map((p) => ({ x: p.x, y: p.y }));
  let pts = ring.slice();
  let guard = ring.length + 8; // one removal per pass — this can never run long
  /* ⛔ NEW-1 (B217540 ×3) — THE DRIFT BOUND IS MAINTAINED INCREMENTALLY, NOT RE-MEASURED FROM SCRATCH.
   * Every candidate removal used to be tested with `ringDrift(orig, next)`: for every ORIGINAL vertex, scan every segment of
   * the candidate ring — O(n·m) per candidate, per pass. On a dissolved road cluster that is thousands of vertices, and it
   * was the single largest self-time in a profile of dragging a drive-connected parking field on the owner's Richfield plan
   * (`yD`/segDist 4.9 s over 24 edits; tasks of 0.5-1.2 s, repeating once per pointer frame). It is the one-sided Hausdorff
   * distance, and removing ONE vertex changes only TWO segments: an original vertex whose nearest segment is neither of
   * them keeps exactly its distance (the segment is still there), and can only be pulled CLOSER by the one new segment. So
   * `best[i]` (distance to the current ring) and `owner[i]` (which segment is nearest — named by the id of its START vertex)
   * are carried across passes, and a candidate costs O(n) plus a full rescan for the few vertices whose owner was one of the
   * two removed segments. Same per-pair `segDist`, same max-of-min, so the numbers are IDENTICAL to `ringDrift`'s — asserted
   * against it, removal for removal, in test/ringDriftIncremental.test.js. */
  const n0 = orig.length;
  let ids = ring.map((_, i) => i);
  let best = new Float64Array(n0);                // every original vertex sits ON the starting ring
  let owner = new Int32Array(n0);
  for (let i = 0; i < n0; i++) owner[i] = i;
  while (guard-- > 0 && pts.length > 3) {
    const spikes = ringSpikes(pts, opts);
    if (!spikes.length) break;
    // ⛔ THE CUMULATIVE BOUND (B<NEW-1>/B<NEW-2>). Each removal is individually below `driftFt` by
    // construction (`ringSpikes` checks exactly that), but this loop re-measures after every removal,
    // so a chain of them can walk the boundary arbitrarily far from where the union put it — which is
    // how a complete curb-return arc was eaten one tessellation chord at a time. The bound is measured
    // against the ORIGINAL ring, so the whole pass can never move the boundary more than
    // `RING_SPIKE_PASS_DRIFT_FT`,
    // however many vertices come out. A candidate that would break it is skipped, not the whole pass:
    // an unrelated genuine spike elsewhere on the same ring still goes.
    let removed = false;
    for (const s of spikes) {
      if (pts.length - 1 < 3) continue;
      const m = pts.length, q = s.i, pi = (q - 1 + m) % m, ni = (q + 1) % m;
      const idA = ids[pi], idB = ids[q];            // the two segments that disappear: pi→q (start idA) and q→ni (start idB)
      const next = pts.slice(); next.splice(q, 1);
      const nb = new Float64Array(n0), no = new Int32Array(n0);
      const A = pts[pi], B = pts[ni];
      let worst = 0;
      for (let i = 0; i < n0; i++) {
        let b, o;
        if (owner[i] === idA || owner[i] === idB) {
          // its nearest segment is gone: the real question again, against the candidate ring
          b = Infinity; o = -1;
          const nm = next.length, nids = ids; // ids of `next` = ids without position q
          for (let j = 0; j < nm; j++) {
            const d = segDist(orig[i], next[j], next[(j + 1) % nm]);
            if (d < b) { b = d; o = j < q ? nids[j] : nids[j + 1]; }
          }
        } else {
          b = best[i]; o = owner[i];
          if (b > 0) {                               // …unless it sits on the ring already, as nearly every vertex does
            const d = segDist(orig[i], A, B);        // the one NEW segment can only pull it closer
            if (d < b) { b = d; o = idA; }
          }
        }
        nb[i] = b; no[i] = o;
        if (b > worst) worst = b;
      }
      if (worst > passDriftFt) continue;
      pts = next; best = nb; owner = no; ids = ids.slice(0, q).concat(ids.slice(q + 1));
      removed = true; break;
    }
    if (!removed) break;
  }
  return pts;
}

/* Union `rings` (world-feet closed polygons) into dissolved regions.
 * Returns [{ outer, holes: [ring…] }, …] — one entry per resulting region, holes separated so a caller
 * can emit an even-odd path. Returns [] for no valid input; on any clipper failure it degrades to the
 * input rings as separate regions (a visible but honest fallback — never a blank canvas). */
function* dissolveRingsUncachedSteps(rings, opts = {}) {
  const valid = (rings || []).filter(isRing);
  if (!valid.length) return [];
  if (valid.length === 1 && !(opts.subtract && opts.subtract.length)) return [{ outer: collapseRingSpikes(valid[0].map((p) => ({ x: p.x, y: p.y }))), holes: [] }];
  const spike = { driftFt: opts.spikeFt };   // (undefined = the usual)
  const close = Number.isFinite(opts.close) ? opts.close : CLOSE_FT;
  try {
    const clip = new ClipperLib.Clipper();
    for (const r of valid) {
      const path = ClipperLib.Clipper.CleanPolygon(toPath(r), CLEAN_DELTA);
      if (path.length < 3) continue;
      // NORMALISE ORIENTATION before unioning. The pieces come from different generators — a strip ring
      // from bufferPolyline, a curb-return wedge from teeGeometry — and nothing guarantees they wind the
      // same way. Under the non-zero fill rule two overlapping rings of OPPOSITE winding cancel to
      // nothing, so an oppositely-wound return wedge punches a HOLE in the pavement exactly where it was
      // meant to add some. (That is a silent, geometry-shaped bug: the union still "works", it just
      // subtracts. Cheap to prevent, expensive to chase.) Same guard pondOffset.js uses.
      if (ClipperLib.Clipper.Area(path) < 0) path.reverse();
      clip.AddPath(path, ClipperLib.PolyType.ptSubject, true);
    }
    const merged = new ClipperLib.Paths();
    clip.Execute(ClipperLib.ClipType.ctUnion, merged, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    yield;   // round 5 — a slice boundary for the plan-open warm-up (the sync driver ignores it)
    // Re-union the closed result so holes/outers come back as a proper PolyTree.
    const clip2 = new ClipperLib.Clipper();
    const closed = closePaths(merged, close);
    yield;
    clip2.AddPaths(closed, ClipperLib.PolyType.ptSubject, true);
    /* 2026-09-22 — `opts.subtract`: rings the pavement must END AT rather than run into. A road that
     * tees into a paving pad / truck court used to keep its strip (its overshoot past the face, its
     * flat end cap, the wedge's tangent cusp) and rely on the PAD painting over all of it — which
     * stopped being true the day elements began stacking in creation order (B1788912: a road drawn
     * after its court paints above it). The geometry is now made right on its own: the target's
     * polygon is subtracted after the union, so the road's pavement stops exactly at the court face
     * whatever paints on top. The curb returns are untouched (they lie outside the pad). */
    const subtract = (opts.subtract || []).filter(isRing);
    if (subtract.length) {
      for (const r of subtract) {
        const path = ClipperLib.Clipper.CleanPolygon(toPath(r), CLEAN_DELTA);
        if (path.length < 3) continue;
        if (ClipperLib.Clipper.Area(path) < 0) path.reverse();
        clip2.AddPath(path, ClipperLib.PolyType.ptClip, true);
      }
    }
    const tree = new ClipperLib.PolyTree();
    clip2.Execute(subtract.length ? ClipperLib.ClipType.ctDifference : ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    yield;
    const out = [];
    // Walk the PolyTree so holes stay attached to the region that owns them (a road loop encircling
    // an island is a real case: the pond loop road). Depth 0/2/4… are outers, 1/3/5… are holes.
    const walk = function* (node) {
      for (const child of node.Childs()) {
        if (child.IsHole()) continue;
        const outer = collapseRingSpikes(fromPath(child.Contour()), spike);
        yield;
        const holes = [];
        for (const h of child.Childs()) {
          if (!h.IsHole()) continue;
          const hr = collapseRingSpikes(fromPath(h.Contour()), spike);
          if (hr.length >= 3 && ringArea(hr) >= RING_MICRO_AREA_FLOOR_SQFT) holes.push(hr);
          yield;
          yield* walk(h); // an island inside the hole is its own region
        }
        if (outer.length >= 3 && ringArea(outer) >= RING_MICRO_AREA_FLOOR_SQFT) out.push({ outer, holes });
      }
    };
    yield* walk(tree);
    // An empty result is honest when a subtract was asked for (pavement wholly inside the pad);
    // otherwise it is a clipper failure and the inputs are shown as-is rather than a blank canvas.
    return out.length || subtract.length ? out : valid.map((r) => ({ outer: r, holes: [] }));
  } catch {
    return valid.map((r) => ({ outer: r.map((p) => ({ x: p.x, y: p.y })), holes: [] }));
  }
}

/* Trim an OPEN polyline to the part that lies OUTSIDE every ring in `rings`.
 * This is how a road's inner curb stripe stops at a junction instead of running through it: each road's
 * stripes are clipped against the OTHER pieces of the junction, so the stripe ends at the pavement it
 * runs into. Returns an array of surviving polyline segments (possibly empty). Falls back to the whole
 * line if clipper can't process it — a stripe that runs slightly long beats a stripe that vanishes. */

/* ⛔ NEW-1 (B217540, recurrence ×2 — the owner's 2026-10-06 "Something was slow just now"): THE DISSOLVE AND THE
 * STRIPE CLIP ARE PURE FUNCTIONS OF THEIR ARGUMENTS, AND THE PLANNER CALLS THEM AGAIN ON EVERY FRAME OF AN
 * UNRELATED DRAG. `roadNet` (SitePlanner.jsx) is keyed on `els`, so dragging a BUILDING re-runs the whole
 * dissolved road network — Clipper twice per cluster, then `collapseRingSpikes`' quadratic `ringDrift` scan per
 * spike candidate, then one clipper difference per curb stripe — although no road moved and every ring handed in
 * is value-for-value the one handed in on the previous frame. Measured on the owner's real plan (12 centreline
 * roads) the drag step cost ~100 ms per pointer-move and the CPU profile put ~2.8 s of an 11 s run in exactly
 * these functions (`nD`/`ringDrift` 1.6 s self, Clipper ~1 s) plus the garbage collector clearing what they
 * allocate. The honest fix is not a cleverer dissolve, it is not asking the question twice: the answer is keyed on
 * the exact ring VALUES (`pointsSignature`, a ten-thousandth of a foot — four orders finer than anything drawn, so
 * it cannot merge two different alignments), so a road that really moved, or a pad that really moved against a
 * road, is a different key and is recomputed. Returned arrays are SHARED and read-only, like every memo in this
 * tree (B236592); both consumers only measure them or map them to a path string. */
const ringsSig = (rs) => (Array.isArray(rs) ? rs.map(pointsSignature).join(";") : "-");
const dissolveCache = boundedCache(200);   // round 5: was 48 — a plan the size of Richfield dissolves ~2 entries per cluster, and a clear at the cap would throw a warm-up away
const clipCache = boundedCache(800);
export const roadNetworkStats = { dissolveCalls: 0, dissolveHits: 0, clipCalls: 0, clipHits: 0 };
export function resetRoadNetworkCaches() {
  dissolveCache.clear(); clipCache.clear(); surfaceRingCache.clear();
  roadNetworkStats.dissolveCalls = roadNetworkStats.dissolveHits = roadNetworkStats.clipCalls = roadNetworkStats.clipHits = 0;
}

/* B2233521 (round 5) — the dissolve as STEPS: the same body, with a `yield;` between its units of work (the union, the morphological close, the final tree, each ring's spike
 * collapse). `dissolveRings` below drives it to completion in one go, so every existing caller is byte-for-byte what it was; the plan-open warm-up drives it through
 * `yield*` in ~8 ms slices, so one cluster's dissolve (150 ms at 2× on Richfield) no longer has to be one task. */
export function* dissolveRingsSteps(rings, opts = {}) {
  roadNetworkStats.dissolveCalls++;
  const close = Number.isFinite(opts.close) ? opts.close : "d";
  const key = `${close}#${opts.spikeFt ?? ""}#${ringsSig(rings)}#${ringsSig(opts.subtract)}`;
  const hit = dissolveCache.get(key);
  if (hit) { roadNetworkStats.dissolveHits++; return hit; }
  return dissolveCache.set(key, yield* dissolveRingsUncachedSteps(rings, opts));
}
export function dissolveRings(rings, opts = {}) {
  const gen = dissolveRingsSteps(rings, opts);
  for (;;) { const r = gen.next(); if (r.done) return r.value; }
}

const NEAR_FT = 0.1;
/** does the ring's edge cross the line, or come within a tenth of a foot of it? (never says no when it does; may say yes to a near miss) */
function ringTouchesLine(r, line) {
  for (let k = 0; k + 1 < line.length; k++) {
    const a = line[k], b = line[k + 1], x0 = Math.min(a.x, b.x) - NEAR_FT, x1 = Math.max(a.x, b.x) + NEAR_FT, y0 = Math.min(a.y, b.y) - NEAR_FT, y1 = Math.max(a.y, b.y) + NEAR_FT;
    const dx = b.x - a.x, dy = b.y - a.y, m = NEAR_FT * Math.hypot(dx, dy);
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const p = r[j], q = r[i];
      if ((p.x < x0 && q.x < x0) || (p.x > x1 && q.x > x1) || (p.y < y0 && q.y < y0) || (p.y > y1 && q.y > y1)) continue;
      const c = dx * (p.y - a.y) - dy * (p.x - a.x), d = dx * (q.y - a.y) - dy * (q.x - a.x);
      if (!((c > m && d > m) || (c < -m && d < -m))) return true;
    }
  }
  return false;
}
export function clipPolylineOutside(line, rings) {
  if (!isLine(line)) return [];
  roadNetworkStats.clipCalls++;
  const whole = () => [line.map((p) => ({ x: p.x, y: p.y }))];
  const cutters = (rings || []).filter(isRing);
  if (!cutters.length) return whole();
  // Cheap bbox reject first — most stripes on a plan come nowhere near a junction, and clipper's
  // open-path difference returns NOTHING (rather than the untouched subject) when a clip is disjoint,
  // which would silently delete the stripe.
  const bb = (pts) => pts.reduce((a, p) => ({ x0: Math.min(a.x0, p.x), y0: Math.min(a.y0, p.y), x1: Math.max(a.x1, p.x), y1: Math.max(a.y1, p.y) }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const lb = bb(line);
  const near = cutters.filter((r) => { const c = bb(r); return !(c.x1 < lb.x0 || c.x0 > lb.x1 || c.y1 < lb.y0 || c.y0 > lb.y1); });
  if (!near.length) return whole();
  /* A line the pavement's edge never comes near is wholly outside it or wholly under it, and one look says which: a lot's outline and every stall row's asks this again
   * on each frame while the lot moves, and nearly all of them are nowhere near the drive (they only share its road's bounding box). */
  const cut = near.filter((r) => ringTouchesLine(r, line));
  if (near.some((r) => !cut.includes(r) && pointInRing(line[0], r))) return [];
  if (!cut.length) return whole();
  const key = `${pointsSignature(line)}#${ringsSig(cut)}`;   // NEW-1 (B217540) — see the note above `dissolveRings`
  const hit = clipCache.get(key);
  if (hit) { roadNetworkStats.clipHits++; return hit; }
  return clipCache.set(key, clipAgainst(line, cut, whole));
}

function clipAgainst(line, near, whole) {
  try {
    const clip = new ClipperLib.Clipper();
    clip.AddPath(toPath(line), ClipperLib.PolyType.ptSubject, false); // false = OPEN path
    for (const r of near) {
      const path = ClipperLib.Clipper.CleanPolygon(toPath(r), CLEAN_DELTA);
      if (path.length < 3) continue;
      if (ClipperLib.Clipper.Area(path) < 0) path.reverse();
      clip.AddPath(path, ClipperLib.PolyType.ptClip, true);
    }
    const tree = new ClipperLib.PolyTree();
    clip.Execute(ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const open = ClipperLib.Clipper.OpenPathsFromPolyTree(tree);
    const out = [];
    for (const p of open || []) { const seg = fromPath(p); if (seg.length >= 2) out.push(seg); }
    // Nothing came back AND no vertex of the line lies inside a cutter → clipper dropped a subject it
    // never actually clipped. Keep the stripe rather than silently erasing it.
    if (!out.length && !line.some((p) => near.some((r) => pointInRing(p, r)))) return whole();
    return out;
  } catch {
    return whole();
  }
}

/* Robust pavement-surface buffer of a road's CENTERLINE — the offset-polygon construction AT THE
 * JOIN (B1612608, item 1), not the centerline itself (which roadGeometry.js's arc/smooth/sharp
 * corner treatment already owns).
 *
 * `roadStripRing` (siteGeometry.js) used to build a road's pavement ring with
 * `metesAndBounds.bufferPolyline` — a per-vertex offset that mitres each side of the centerline
 * INDEPENDENTLY, with an ad hoc clamp (a flat ×3 scale, applied identically to the convex and the
 * concave side of a turn) and no awareness of the other side. At a tight interior angle that
 * construction is exactly what the owner's screenshot shows: the outside swells into a rounded
 * lobe well past the road's own width (the clamp still lets the miter run out to 3× the half-
 * width), and the inside overshoots PAST the opposite edge into a self-crossing "bowtie" (nothing
 * ever checks the inside offset against the outside one), which is the "pinches to a narrow
 * throat" symptom and the reason the drawn surface stops holding its stated width.
 *
 * This is the fix: ONE robust Clipper offset over the whole open centerline (both sides resolved
 * together, not independently), with a MITERED join capped at `ROAD_JOIN_MITER_LIMIT` that
 * automatically substitutes a flat BEVEL past the limit (Clipper's own jtMiter behaviour — the
 * "usual correct shape" the item asks for), plus Clipper's own self-intersection repair — so a
 * switchback whose two corners' influence zones overlap, or a segment shorter than the road's own
 * width, still comes back as one simple polygon instead of folding over itself. Flat end caps
 * (etOpenButt) match `bufferPolyline`'s documented cap behaviour, so an ordinary road's ends are
 * unchanged. Same SCALE / CLEAN_DELTA as the rest of this module (already this repo's engine for
 * robust road-surface polygon ops).
 *
 * Returns null on degenerate input (<2 usable points, non-positive width) or a result Clipper
 * pinches to nothing — `roadStripRing` falls back to the old buffer in that case (never a
 * silently dropped road surface). Pure: world feet in, world feet out. Unit-tested
 * (test/roadSurfaceJoin.test.js — the angle sweep + every adjacent case the item names). */
export const ROAD_JOIN_MITER_LIMIT = 2;    // matches this repo's existing ClipperOffset convention (pondOffset.js's MITER)
/* B2233521 (round 5) — BY-VALUE CACHE. The same road's ring was offset by clipper up to three times per render (the dissolved network's memo, `siteMetrics`' paved-area
 * pass, and the road's own ElNode) and once more per edit for every untouched road; on a plan this device has never drawn it is ~40 ms of the first render, ~90 ms on
 * Richfield. Keyed on the exact points (a ten-thousandth of a foot, `pointsSignature`) plus the width, so a road that really moved is a different key. The returned
 * ring is SHARED and read-only like every memo here (all callers measure it, path-string it or hand it to the dissolve). `null` results are cached too (a degenerate
 * road is degenerate every time). */
const surfaceRingCache = boundedCache(400);
export function roadSurfaceRing(pts, width) {
  const clean = (pts || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (clean.length < 2 || !(width > 0)) return null;
  const key = `${width}#${pointsSignature(clean)}`;
  const hit = surfaceRingCache.get(key);
  if (hit !== undefined) return hit;
  return surfaceRingCache.set(key, roadSurfaceRingUncached(clean, width));
}
function roadSurfaceRingUncached(clean, width) {
  try {
    const path = toPath(clean);
    const co = new ClipperLib.ClipperOffset(ROAD_JOIN_MITER_LIMIT, CLEAN_DELTA);
    co.AddPath(path, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etOpenButt);
    const sol = new ClipperLib.Paths();
    co.Execute(sol, (width / 2) * SCALE);
    let best = null, bestA = -1;
    for (const p of sol) {
      if (!p || p.length < 3) continue;
      const a = Math.abs(ClipperLib.Clipper.Area(p));
      if (a > bestA) { bestA = a; best = p; }
    }
    if (!best) return null;
    const r = fromPath(ClipperLib.Clipper.Area(best) < 0 ? best.slice().reverse() : best);
    return r.length >= 3 ? r : null;
  } catch {
    return null;
  }
}

/* NEW-1 (junction outline-cut rotation) — the INTERRUPTED outline of a RECT element a drive tees into.
 *
 * A road that tees into a parking field / truck court / paving pad is not pavement the field can
 * dissolve with (the field has its own fill), so instead of merging we INTERRUPT the field's own
 * outline where the drive's pavement crosses it — the entrance then reads as one continuous curb
 * instead of a line ruled across the mouth.
 *
 * ⚠ FRAME: the returned polylines are in WORLD feet with `el.rot` ALREADY BAKED IN (the corners are
 * built by rotating the local half-extents about the element centre). The canvas draws a rect element
 * inside a `rotate(el.rot, c)` group, so a consumer MUST counter-rotate these polylines by `-el.rot`
 * — exactly like the pond baseline ghost and the stage contours already do. Skipping that applies the
 * rotation twice: at rot 90/270 the doubled 540° ≡ 180° draws a w×h footprint as h×w about the same
 * centre, throwing element-coloured lines far outside the true footprint. That was the bug.
 *
 * `cutters` are the dissolved pavement rings of the drive; with none, the full (uninterrupted) outline
 * comes back. Pure: world feet in, world feet out. */
export function rectOutlineCutSegments(el, cutters, mouths, edges) {   // `edges` [top, right, bottom, left] as rectBandOutlineCutPolylines; omitted = all four
  if (!el || el.points || !(el.w > 0) || !(el.h > 0) || typeof el.cx !== "number" || typeof el.cy !== "number") return [];
  const cs = rectCornersWorld(el, 0, 0, el.w, el.h);
  const out = [];
  for (let e = 0; e < 4; e++) {
    if (edges && !edges[e]) continue;
    for (const seg of edgeInkPieces([cs[e], cs[(e + 1) % 4]], cutters, mouths)) if (seg.length >= 2) out.push(seg);
  }
  return out;
}
/* NEW-1 (B1783376 ×3) — THE INK OF ONE EDGE of a field a drive tees into, with the drive's mouth taken out of it.
 *
 * The edge that is the field's FACE (collinear with a mouth) is cut by the mouth's own two tangent points, EXACTLY — never by polygon clipping. The face runs along the
 * curb-return arcs' tangent line, where a clip is ill-conditioned: a few thousandths of a foot of rounding in the subject line (a pad outline and a stall row's outline
 * are the same line, built from different end points) moved the crossing by feet, so on a rotated pad the two disagreed and one of them was left drawing a stub of the
 * face across the mouth. Every other edge keeps the clip against the dissolved pavement, minus anything lying ON the pavement's boundary. */
function edgeInkPieces(edge, cutters, mouths) {
  const [a, b] = edge, L = Math.hypot(b.x - a.x, b.y - a.y);
  // a mouth is on this edge when both its ends lie on the edge's LINE (a face may be several collinear edges — a digitizing vertex mid-face) and its span overlaps the edge
  const onLine = (p) => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / L < FACE_COLLINEAR_FT;
  const along = (p) => ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L);
  const faceMouths = L > 1e-9 && Array.isArray(mouths)
    ? mouths.filter((m) => m && m.a && m.b && onLine(m.a) && onLine(m.b) && Math.max(along(m.a), along(m.b)) > 1e-9 && Math.min(along(m.a), along(m.b)) < 1 - 1e-9)
    : [];
  if (!faceMouths.length) return dropCoincident(clipPolylineOutside(edge, cutters), cutters);
  let pieces = [[{ x: a.x, y: a.y }, { x: b.x, y: b.y }]];
  for (const m of faceMouths) {
    const tA = ((m.a.x - a.x) * (b.x - a.x) + (m.a.y - a.y) * (b.y - a.y)) / (L * L), tB = ((m.b.x - a.x) * (b.x - a.x) + (m.b.y - a.y) * (b.y - a.y)) / (L * L);
    const lo = Math.min(tA, tB), hi = Math.max(tA, tB), at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const next = [];
    for (const pc of pieces) {
      const t0 = ((pc[0].x - a.x) * (b.x - a.x) + (pc[0].y - a.y) * (b.y - a.y)) / (L * L), t1 = ((pc[1].x - a.x) * (b.x - a.x) + (pc[1].y - a.y) * (b.y - a.y)) / (L * L);
      if (t0 < lo - 1e-9) next.push([pc[0], at(Math.min(t1, lo))]);
      if (t1 > hi + 1e-9) next.push([at(Math.max(t0, hi)), pc[1]]);
    }
    pieces = next.filter((pc) => Math.hypot(pc[1].x - pc[0].x, pc[1].y - pc[0].y) > 1e-6);
  }
  return pieces;
}
const FACE_COLLINEAR_FT = 0.05;
/* The pieces of a field's DERIVED CURB band (the thin band drawn along a paving edge that abuts nothing — `nb.curbEdges`, `axis`/`sign` as the renderer reads them: axis "y" = a
 * top (sign < 0) / bottom (sign > 0) edge, axis "x" = a left / right edge) that remain once a drive's mouth is cut out of it — a CURB CUT. Without this the band's stroke ran
 * straight across the drive mouth (the faint line "where the drive meets the pad"; it is the only thing drawn there when the pad and the drive share a fill). Returns
 * `[from, to]` ranges in feet ALONG the edge, from the field's top-left corner in its own frame; the whole edge when no mouth opens on it. */
export function curbBandPieces(el, mouths, axis, sign) {
  if (!el) return [];
  const len = axis === "y" ? el.w : el.h;
  if (!(len > 0) || !Array.isArray(mouths) || !mouths.length) return [[0, len]];
  const rad = (-(el.rot || 0) * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  const local = (p) => { const dx = p.x - el.cx, dy = p.y - el.cy; return { x: dx * c - dy * s + el.w / 2, y: dx * s + dy * c + el.h / 2 }; };
  const face = axis === "y" ? (sign > 0 ? el.h : 0) : (sign > 0 ? el.w : 0);
  const gaps = [];
  for (const m of mouths) {
    if (!m || !m.a || !m.b) continue;
    const a = local(m.a), b = local(m.b), perp = (p) => (axis === "y" ? p.y : p.x), along = (p) => (axis === "y" ? p.x : p.y);
    if (Math.abs(perp(a) - face) > FACE_COLLINEAR_FT || Math.abs(perp(b) - face) > FACE_COLLINEAR_FT) continue;
    gaps.push([Math.min(along(a), along(b)), Math.max(along(a), along(b))]);
  }
  gaps.sort((x, y) => x[0] - y[0]);
  const out = [];
  let at = 0;
  for (const [g0, g1] of gaps) { if (g0 > at + 1e-9) out.push([at, Math.min(g0, len)]); at = Math.max(at, g1); }
  if (at < len - 1e-9) out.push([at, len]);
  return out.filter(([x, y]) => y - x > 1e-6);
}
/* The four corners, in WORLD feet with the element's rotation baked in, of the sub-rectangle `x,y,w,h` (feet, measured from the element's top-left corner in its
 * own unrotated frame — `x,y,w,h` = `0,0,el.w,el.h` is the whole footprint). */
function rectCornersWorld(el, x, y, w, h) {
  const rad = ((el.rot || 0) * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  const corner = (lx, ly) => ({ x: el.cx + (lx * c - ly * s), y: el.cy + (lx * s + ly * c) });
  const x0 = -el.w / 2 + x, y0 = -el.h / 2 + y;
  return [corner(x0, y0), corner(x0 + w, y0), corner(x0 + w, y0 + h), corner(x0, y0 + h)];
}
/* NEW-1 (B1783376 ×3) — DETERMINISTIC at the pad face. Where a drive meets a field the field's edge runs EXACTLY along the dissolved pavement's own boundary
 * (the curb-return wedges' closing edge, then the drive's mouth), and what `clipPolylineOutside` keeps of a segment lying ON a cutter's boundary is whatever the
 * clipper's rounding happens to decide — so a pad-face run could come back as a line across the mouth. A piece that lies ON the boundary of a cutter (both ends
 * and its middle within `tol`) is never ink: the drive and the field read as one surface there. */
const COINCIDENT_FT = 0.1;
function dropCoincident(segs, cutters, tol = COINCIDENT_FT) {
  const rings = (cutters || []).filter(isRing);
  if (!rings.length) return segs;
  const far = (p, a, b) => (a.x < p.x - tol && b.x < p.x - tol) || (a.x > p.x + tol && b.x > p.x + tol) || (a.y < p.y - tol && b.y < p.y - tol) || (a.y > p.y + tol && b.y > p.y + tol);
  const onBoundary = (p) => rings.some((r) => { for (let i = 0; i < r.length; i++) if (!far(p, r[i], r[(i + 1) % r.length]) && segDist(p, r[i], r[(i + 1) % r.length]) <= tol) return true; return pointInRing(p, r); });
  return segs.filter((seg) => {
    if (seg.length < 2) return true;
    const a = seg[0], b = seg[seg.length - 1];
    return !(onBoundary(a) && onBoundary(b) && onBoundary({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
  });
}
/* The INTERRUPTED outline of one stall-row band of a parking / truck-court field a drive tees into (NEW-1, B1783376 ×3). A band's outline rect starts exactly at
 * the field's face, so the row nearest the entrance drew its top edge straight across the drive's mouth — the faint line "where the drive meets the pad". Same
 * frame and contract as `rectOutlineCutSegments` (WORLD feet, rotation baked in — counter-rotate by `-el.rot` to draw), with `band` = `{ x, y, w, h }` in feet from
 * the field's top-left corner, and the pieces that meet end to end CHAINED into one polyline so the corners join instead of notching. */
/* `edges` (optional, [top, right, bottom, left] in the band's local frame) leaves an edge out entirely: a car stall run has no line across its aisle mouth and no
 * end stripe against an island (owner, 2026-12-18, constraint #72), and that must hold on a field a road touches too. Omitted = all four, as before. */
export function rectBandOutlineCutPolylines(el, band, cutters, mouths, edges) {
  if (!el || el.points || !(el.w > 0) || !(el.h > 0) || typeof el.cx !== "number" || typeof el.cy !== "number" || !band || !(band.w > 0) || !(band.h > 0)) return [];
  const cs = rectCornersWorld(el, band.x, band.y, band.w, band.h);
  const pieces = [];
  for (let e = 0; e < 4; e++) {
    if (edges && !edges[e]) continue;
    for (const seg of edgeInkPieces([cs[e], cs[(e + 1) % 4]], cutters, mouths)) if (seg.length >= 2) pieces.push(seg);
  }
  const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.02;
  const chains = [];
  for (const seg of pieces) {
    const last = chains[chains.length - 1];
    if (last && same(last[last.length - 1], seg[0])) last.push(...seg.slice(1)); else chains.push(seg.map((p) => ({ x: p.x, y: p.y })));
  }
  if (chains.length > 1 && same(chains[chains.length - 1][chains[chains.length - 1].length - 1], chains[0][0])) {   // the last chain runs on into the first
    const tail = chains.pop();
    chains[0] = [...tail, ...chains[0].slice(1)];
  }
  return chains;
}

/* B1613152 — the INTERRUPTED outline of a POLYGON (freehand-drawn) element a drive tees into.
 *
 * `rectOutlineCutSegments` above covers only rect-shaped paving/parking targets (`el.cx/cy/w/h`);
 * a polygon target (`el.points`, an irregular click-traced pad boundary) had NO equivalent, so its
 * own outline always drew full and uninterrupted straight across every drive-junction wedge that
 * crossed it — the exact "line ruled across the opening" `rectOutlineCutSegments`'s own header
 * describes, one target shape over. On an oblique connection the curb-return wedge's tangent point
 * sits many feet from the drive's connect point along the pad edge (a reach-capped fillet's tangent
 * run can approach the return radius itself), so the pad's own un-cut edge line crosses well INSIDE
 * the wedge's own curved boundary rather than merely grazing it — reading as the curve being
 * abandoned partway and closed off with a straight bevel, even though the underlying wedge geometry
 * (`teeGeometry`'s fillet) is a complete, correctly-tessellated arc the whole way through.
 *
 * Same contract as `rectOutlineCutSegments`: world feet in, world feet out, pure. No rotation to
 * counter — a polygon element's `points` are already world-frame (no separate cx/cy/w/h/rot box). */
export function polygonOutlineCutSegments(el, cutters, mouths) {
  if (!el || !Array.isArray(el.points) || el.points.length < 3) return [];
  const pts = el.points;
  const n = pts.length;
  const out = [];
  for (let e = 0; e < n; e++) for (const seg of edgeInkPieces([pts[e], pts[(e + 1) % n]], cutters, mouths)) if (seg.length >= 2) out.push(seg);
  return out;
}

/* Connected-cluster labelling over a set of ids and the pairs that connect them (a tee, a weld, a
 * shared drive junction). Returns Map<id, clusterIndex>. Ids with no pair still get their own cluster,
 * so a lone road is simply a one-member cluster and takes the identical render path. */
export function clusterIds(ids, pairs) {
  const parent = new Map((ids || []).map((id) => [id, id]));
  const find = (a) => { let r = a; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(a) !== r) { const n = parent.get(a); parent.set(a, r); a = n; } return r; };
  for (const [a, b] of pairs || []) {
    if (!parent.has(a) || !parent.has(b)) continue;
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const index = new Map();
  const order = new Map();
  for (const id of ids || []) {
    const root = find(id);
    if (!order.has(root)) order.set(root, order.size);
    index.set(id, order.get(root));
  }
  return index;
}

/* 2026-09-22 — the region's OUTLINE as open polylines, with every segment that lies ALONG one of
 * `cutters` (the pads the region was subtracted by) left out. After the subtraction above, the road's
 * boundary runs along the court face between the two curb-return tangent points; stroking that
 * segment would rule a curb line straight across the entrance — the exact defect `rectOutlineCutSegments`
 * exists to prevent from the pad's side. A segment is "on" a cutter when both its ends and its
 * midpoint sit within `tol` of that cutter's boundary. */
export function regionEdgeSegments(region, cutters, tol = 0.15) {
  if (!region || !isRing(region.outer)) return [];
  const cut = (cutters || []).filter(isRing);
  const onBoundary = (p) => cut.some((r) => { for (let i = 0; i < r.length; i++) if (segDist(p, r[i], r[(i + 1) % r.length]) <= tol) return true; return pointInRing(p, r); });
  const out = [];
  const walk = (ring) => {
    const n = ring.length;
    if (!cut.length) { out.push([...ring.map((p) => ({ x: p.x, y: p.y })), { x: ring[0].x, y: ring[0].y }]); return; }
    const keep = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      keep[i] = !(onBoundary(a) && onBoundary(b) && onBoundary(m));
    }
    if (keep.every(Boolean)) { out.push([...ring.map((p) => ({ x: p.x, y: p.y })), { x: ring[0].x, y: ring[0].y }]); return; }
    // Start at a dropped segment so every kept run is contiguous and never wraps.
    let s = keep.findIndex((k) => !k);
    let cur = null;
    for (let k = 1; k <= n; k++) {
      const i = (s + k) % n;
      if (keep[i]) {
        const a = ring[i], b = ring[(i + 1) % n];
        if (!cur) cur = [{ x: a.x, y: a.y }];
        cur.push({ x: b.x, y: b.y });
      } else if (cur) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
  };
  walk(region.outer);
  for (const h of region.holes || []) if (isRing(h)) walk(h);
  return out;
}

/* SVG path data for open polylines (world feet → screen via `f2p`). */
export function polylinesPathD(lines, f2p) {
  const parts = [];
  for (const l of lines || []) {
    if (!isLine(l)) continue;
    parts.push(l.map((p, i) => { const q = f2p(p); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join(" "));
  }
  return parts.length ? parts.join(" ") : null;
}

/* SVG path data (world feet → screen via `f2p`) for a dissolved region, holes punched with even-odd. */
export function regionPathD(region, f2p) {
  if (!region || !isRing(region.outer)) return null;
  const ringD = (r) => r.map((p, i) => { const q = f2p(p); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join(" ") + "Z";
  return [ringD(region.outer), ...(region.holes || []).filter(isRing).map(ringD)].join(" ");
}
