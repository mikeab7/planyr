/* roadNetBuild — the DISSOLVED ROAD NETWORK of a plan, as a pure function of (els, settings), in two shapes: run to completion (the render's `roadNet` memo) or run in slices
 * (the plan-open warm-up). Moved out of SitePlanner.jsx (B2233521, round 5) so the equivalence of the two — and that a warm-up primes exactly what the render asks for —
 * can be unit-tested against the owner's real plans. Nothing here reads component state.
 */
import { elHidden } from "./contentVisibility.js";
import { weldCoverPolygon, rectEdges } from "./roadGeometry.js";
import {
  roadNetworkStats, dissolveRingsSteps, clipPolylineOutside, clusterIds, regionEdgeSegments, rectOutlineCutSegments, polygonOutlineCutSegments,
} from "./roadNetwork.js";
import { teeJunctionsOf, driveJunctionsOf } from "./roadJunctions.js";
import { roadTapersOf, taperJointCover } from "./roadTaper.js";
import { fieldInsidesOf } from "./parkingApproach.js";
import { trailerStallsUnderTurnSet } from "./truckTurn.js";
import { trailerStalls } from "./siteGeometry.js";
import { sliceLines } from "./parkStack.js";
import { rowRingOf, ringMinusTrim, fieldFrame } from "./parkingRoadTrim.js";
import { junctionMouthCuts, stripeRunsNearOutline, trimPolylineOutsideRings, snapPieceEnd } from "./roadDeco.js";
import { roadRowGeometry } from "./roadRowBand.js";
import {
  isCenterlineRoad, roadCurbWidth, roadStripRing, roadCurbLines, roadDenseCenterline, TEE_COINCIDE_FT, roadJunctionVerticesOf, roundaboutsForSite, driveJunctionCurbStripes, teeJunctionCurbStripes,
} from "./siteGeometry.js";

/* how far from a return's tangent point a straight stripe's end may lie and still be the one that return continues (the wedge's backing can clip a stripe ~20 ft short of an acute approach's tangent) */
const STRIPE_JOIN_REACH_FT = 80;
// B960/NEW-2 — road↔road END-TO-END weld junctions for the seamless-weld render. A weld = one
// road's ENDPOINT coincident with ANOTHER road's ENDPOINT (a plain weld or the two ends of a loop),
// as opposed to a tee (endpoint on an interior vertex, handled by teeJunctionsOf). Each such join
// otherwise shows a seam — two flat end caps butting, each drawing its back-of-curb edge stroke
// across the join. Returns [{ ids, P, cover }] with an opaque cover patch (weldCoverPolygon) that
// unifies the pavement. Pure over (els); memoized at the call site.
export const roadOuterHalf = (el) => Math.max(0, (+el.travelW || 0) / 2) + roadCurbWidth(el); // centerline → back-of-curb
export function weldJunctionsOf(els) {
  const roads = (els || []).filter((x) => isCenterlineRoad(x) && !x.attachedTo);
  /* NEW-1 (2026-11-10) — a weld between two roads of DIFFERENT widths is a TAPER (lib/roadTaper.js): the wider road's end already
   * narrows to the narrow road's width, so the cover for that joint is only the outside-corner wedge at that width (a hull at the
   * wide road's width would bulge back over the taper). Keyed by the same sorted member list this function dedupes on. */
  const taperJoints = new Map(roadTapersOf(els, TEE_COINCIDE_FT).joints.map((j) => [j.key, j]));
  const armAt = (R, ei) => {                                         // road R's endpoint ei → { dir(neighbor→P), halfW }
    const P = R.pts[ei];
    const nb = R.pts[ei === 0 ? 1 : R.pts.length - 2];
    return { dir: { x: P.x - nb.x, y: P.y - nb.y }, halfW: roadOuterHalf(R) };
  };
  const out = [];
  const seen = new Set();
  for (let a = 0; a < roads.length; a++) {
    const A = roads[a];
    for (const aei of [0, A.pts.length - 1]) {
      const PA = A.pts[aei];
      // gather every OTHER endpoint (incl. A's own other end for a loop close) coincident with PA
      const arms = [armAt(A, aei)];
      const members = [`${A.id}:${aei}`];
      for (let b = 0; b < roads.length; b++) {
        const B = roads[b];
        for (const bei of [0, B.pts.length - 1]) {
          if (B.id === A.id && bei === aei) continue;
          if (Math.hypot(B.pts[bei].x - PA.x, B.pts[bei].y - PA.y) <= TEE_COINCIDE_FT) {
            arms.push(armAt(B, bei));
            members.push(`${B.id}:${bei}`);
          }
        }
      }
      if (arms.length < 2) continue;
      const key = [...members].sort().join("|");                    // dedupe: found once per member endpoint
      if (seen.has(key)) continue;
      seen.add(key);
      const tj = taperJoints.get(key);
      const cover = tj ? taperJointCover(tj.P, tj.dirWide, tj.dirNarrow, tj.halfW) : weldCoverPolygon({ x: PA.x, y: PA.y }, arms);
      if (cover) out.push({ ids: members.map((m) => m.split(":")[0]), P: { x: PA.x, y: PA.y }, cover });
    }
  }
  return out;
}
/* B2233521 (NEW-1, round 5) — THE DISSOLVED ROAD NETWORK, as steps. This is the body of SitePlanner's `roadNet` memo moved here VERBATIM (indent aside)
 * plus `yield;` between its units of work (one road's strip ring, one cluster's dissolve, one road's curb stripes). Two drivers, one body: the render's memo drives
 * it to completion in one go (`driveSteps`), and the plan-open seed drives it in ~8 ms MessageChannel slices BEFORE the seed renders (`warmRoadNet`), so the
 * clipper work — ~130 ms of the first render of a plan this device has never drawn, ~330 of Richfield's — is already in the by-value caches
 * (`dissolveRings` / `clipPolylineOutside` / `roadSurfaceRing`) when the render asks. A warm that disagrees with the render only misses the cache; it can never
 * change an answer. Pure: nothing here reads component state. */
/* read-only diagnostic: the by-value road caches' hit/miss counters (the plan-open harness reads them to prove the warm-up primed what the render asks) */
if (typeof window !== "undefined") window.__roadNetStats = () => ({ ...roadNetworkStats });
export function* roadNetSteps(inp) {
  const { els, settings, hiddenGroups, teeJunctions, driveJunctions, weldJunctions, sharpFor, roadJunctionVerts, roundabouts } = inp;
  /* ⛔ B1788912 (NEW-1) — THE COMPOSITE'S ORDERING RULE, stated per NO-ONE-OWNS-A-COMPOSITE
     (/CLAUDE.md): a dissolved road network is ONE painted region built from several roads that
     may each carry a DIFFERENT creation-order `z` now that elements stack Bluebeam-style instead
     of by type. One region needs one paint position, so a single scalar has to stand in for the
     whole cluster — see `zKey` below for which one and why. (The old `bandForceOf` exclusion —
     a road forced out of its type band painted its own strip instead of joining the dissolve —
     is gone with the type-band rule itself; every centerline road is a network member again,
     even a lone one, exactly as it was before that escape hatch existed.) */
  /* ⛔ NEW-1 — HIDDEN ROADS LEAVE THE DISSOLVED NETWORK, AND THIS ONE FILTER IS THE WHOLE DEFECT.
   *
   * The owner unchecked Roads in the View panel, the banner said "6 groups hidden", and the roads
   * were still on the drawing as grey ribbons. `drawEls` was filtered correctly — every road's own
   * `[data-el-id]` node left the canvas — but a road's PAVEMENT is not drawn by the road. It is
   * drawn ONCE per connected cluster, here, from a memo over `els` that no visibility filter ever
   * reached. Hiding removed the hit target and the label and left the ink.
   *
   * ⚠ THIS IS NOT THE CULL, AND IT MUST NOT BECOME THE CULL. `roadNet` reads `els` rather than
   * `drawEls` on purpose (see `elNeighbors` above): a road scrolled off screen still shapes the
   * curb return of one that is on screen, so culling here would change the drawn geometry. HIDING
   * is a different statement — a hidden road contributes nothing at all, including its junctions —
   * so it is filtered, and the two filters stay distinct. */
  const roads = (els || []).filter((x) => isCenterlineRoad(x) && !x.attachedTo && !elHidden(hiddenGroups, x));
  if (!roads.length) {
    const parkTrims = new Map();                                           // a lot whose aisles connect (lib/parkingConnect.js) is painted from its rings with or without a road on the plan
    const stallClips = new Map();
    if ((els || []).some((el) => el && el.type === "parking" && el.cfg && (el.cfg.connect || el.cfg.shape))) {
      for (const [id, r] of fieldInsidesOf({ els, settings, junctions: [], roads: [], stripOf: () => null, halfOf: () => 0, isHidden: (T) => elHidden(hiddenGroups, T) })) { if (r.trim) parkTrims.set(id, r.trim); if (r.clip) stallClips.set(id, r.clip); }
    }
    return { rows: new Map(), regions: [], stripes: new Map(), outlineCuts: new Map(), bandCuts: new Map(), stallClips, turnClips: turnClipsOf(els, settings, stallClips), parkTrims, mouths: new Map(), seams: [], memberIds: new Set(), decoDomains: new Map(), junctionVerts: roadJunctionVerts, trims: roundabouts.trims, roundabouts: roundabouts.geoms };
  }
  const byId = new Map(roads.map((r) => [r.id, r]));
  /* NEW-1 (2026-11-10) — a taper narrows INTO the road it meets; a partner that is hidden is not on the drawing, so that end keeps its width. */
  const trimFor = (r) => {
    const t = roundabouts.trims.get(r.id);
    if (!t || !t.taper) return t;
    const tp = {};
    for (const k of ["s", "e"]) if (t.taper[k] && byId.has(t.taper[k].otherId)) tp[k] = t.taper[k];
    if (Object.keys(tp).length === Object.keys(t.taper).length) return t;
    return { ...t, taper: Object.keys(tp).length ? tp : undefined };
  };
  const strip = new Map();
  for (const r of roads) { strip.set(r.id, roadStripRing(r, settings, sharpFor(r), trimFor(r))); yield; }
  /* NEW-1 (road → parking) — what each car field does about the roads around it (lib/parkingApproach.js): the stalls a drive takes, a road through the field, a
   * drive running ALONG its aisle-mouth face. Decided once here (VIEW-INDEPENDENT-ONCE); `stallClips` / the outline cuts / the mouths below are read from it. */
  const inside = fieldInsidesOf({ els, settings, junctions: driveJunctions.filter((dj) => byId.has(dj.sideId)), roads, stripOf: (r) => strip.get(r.id), halfOf: roadOuterHalf, isHidden: (T) => elHidden(hiddenGroups, T), rowOf: (r) => rowRingOf(r, settings, sharpFor(r), trimFor(r)) });
  // Extra pavement contributed by each junction, indexed by the road that owns the junction.
  const extra = new Map(roads.map((r) => [r.id, []]));
  // Stripe-only cutters: regions that must INTERRUPT a curb stripe without adding pavement. The one
  // case is the through road's near face-of-curb stripe, which otherwise draws a curb line straight
  // across the throat between the two returns — the strip of the side road only covers the middle of
  // that span, so clipping against pavement alone leaves a stub under each return.
  const stripeCut = [];
  const pairs = [];
  const addExtra = (id, polys) => { const a = extra.get(id); if (a) for (const p of polys || []) if (p && p.length >= 3) a.push(p); };
  /* The curb-return wedges each SIDE road's own junctions add. A wedge's thick backing reaches back along the side road's own edge past its tangent point (a drive's
   * is a hull out to the road's end-cap corner — up to ~20 ft on an acute approach), so clipping the road's OWN face-of-curb stripe against its OWN wedges ended
   * that stripe well short of the tangent its return continues from. They still clip every OTHER road's stripes; the road's own end at its tangent is made exact by
   * the per-tangent cut (roadDeco) and the join (below). */
  const ownWedges = new Map(roads.map((r) => [r.id, new Set()]));
  for (const tj of teeJunctions) {
    /* A junction between two roads is only a junction while BOTH are on the drawing. `addExtra`
     * already no-ops for a hidden side road (it has no `extra` entry), but `stripeCut` below is
     * unconditional — leave it in and a visible road's curb stripe is interrupted by a road that
     * is not there, which reads as a gap in the kerb for no visible reason. */
    if (!byId.has(tj.sideId) || !byId.has(tj.throughId)) continue;
    addExtra(tj.sideId, tj.geom.wedges);
    for (const w of tj.geom.wedges || []) ownWedges.get(tj.sideId).add(w);
    pairs.push([tj.sideId, tj.throughId]);
    const G = byId.get(tj.throughId), n = tj.geom.nTee, [t1, t2] = tj.geom.throughTangents || [];
    const depth = G ? roadOuterHalf(G) : 0;                 // back-of-curb → centerline: near stripe only
    if (t1 && t2 && n && depth > 0) stripeCut.push([t1, t2, { x: t2.x - n.x * depth, y: t2.y - n.y * depth }, { x: t1.x - n.x * depth, y: t1.y - n.y * depth }]);
  }
  for (const dj of driveJunctions) {
    addExtra(dj.sideId, dj.geom.wedges);   // target is a rect element, not a road
    for (const w of dj.geom.wedges || []) if (ownWedges.has(dj.sideId)) ownWedges.get(dj.sideId).add(w);
  }
  /* 2026-09-22 — the pad a road tees into is SUBTRACTED from that road's cluster (see
     dissolveRings' `subtract`): the road's pavement ends at the court face instead of running
     under (now: over) the court. Map<roadId, [pad rings]>, pad rings in world feet. */
  const padRingOf = (T) => {
    if (!T) return null;
    if (Array.isArray(T.points) && T.points.length >= 3) return T.points;
    if (typeof T.cx === "number" && T.w > 0 && T.h > 0) return rectEdges(T.cx, T.cy, T.w, T.h, T.rot || 0).map((e) => e.a);
    return null;
  };
  const padCut = new Map(), faceCut = new Map();   // faceCut: the whole keep-out strips, for the outline only (below)
  /* The rest of a drive that bends before it enters the field, so a leg that passes alongside the field is not taken for the end that runs on past the face. Only when
   * that bend is clear of the face by the drive's half width: a shorter last leg could carry its own overrun. */
  const otherLegs = (dj) => {
    const S = byId.get(dj.sideId), n = S ? S.pts.length : 0, k = dj.keepOut;
    if (n < 3) return null;
    const at0 = dj.endIdx === 0, b = S.pts[at0 ? 1 : n - 2], dx = k[2].x - k[1].x, dy = k[2].y - k[1].y, L = Math.hypot(dx, dy) || 1;
    if (((k[0].x - b.x) * dx + (k[0].y - b.y) * dy) / L < roadOuterHalf(S)) return null;
    const cut = (a) => (Array.isArray(a) ? (at0 ? a.slice(1) : a.slice(0, -1)) : a);
    return roadStripRing({ ...S, pts: cut(S.pts), vtx: cut(S.vtx) }, settings);
  };
  for (const dj of driveJunctions) {
    const run = dj.fieldId ? inside.runs.get(dj.fieldId) : null;             // a split field is cut as the one field it reads as (lib/parkStack.js)
    const tEl = run ? run.field : (els || []).find((e) => e.id === dj.targetId);
    const ring = padRingOf(tEl);
    if (!ring) continue;
    if (!padCut.has(dj.sideId)) padCut.set(dj.sideId, []);
    /* A road-traced field is its rectangle MINUS the road's keep-out: cutting the cluster by the FULL rectangle (which reaches under the boulevard / the road beside it)
     * ate their pavement (cream patch, a missing sliver) the moment a drive connected. Cut by the field's real outline instead. */
    const pieces = [];
    const tr = (run || inside.get(dj.targetId) || {}).trim;
    if (tr && tEl && typeof tEl.cx === "number" && tEl.w > 0 && tEl.h > 0) {
      const F = fieldFrame(tEl);
      const local = [{ x: 0, y: 0 }, { x: tEl.w, y: 0 }, { x: tEl.w, y: tEl.h }, { x: 0, y: tEl.h }];
      for (const piece of ringMinusTrim(local, tr)) if (piece.length >= 3) pieces.push(piece.map(F.toWorld));
    } else pieces.push(ring);
    /* …and never the paving of any OTHER road the field's rectangle merely overlaps (a road along its edge that does not trim it): the pad is cut from the drive's
     * cluster, and that cluster includes the road the drive tees into. Their strips come out of the cutter. */
    const others = roads.filter((r) => r.id !== dj.sideId).map((r) => strip.get(r.id)).filter((q) => q && q.length >= 3);
    for (const piece of pieces) {
      if (!others.length) { padCut.get(dj.sideId).push(piece); continue; }
      const left = yield* dissolveRingsSteps([piece], { subtract: others });
      for (const reg of left) if (reg.outer && reg.outer.length >= 3) padCut.get(dj.sideId).push(reg.outer);
    }
    /* NEW-1 — and nothing of the drive runs on past the face plane beside the field (roadJunctions `keepOut`). That strip reaches well past the field's corner, and the
     * cut is taken from the drive's whole cluster, so whatever ELSE is paved there stays: the other roads, their curb returns, the drive's own earlier legs. Without
     * this it bit a green box out of the road running past the lot (Goose Creek, 2026-12-29). */
    if (dj.keepOut) {
      const keep = [...others, ...roads.filter((r) => r.id !== dj.sideId).flatMap((r) => extra.get(r.id) || []), otherLegs(dj)].filter((q) => q && q.length >= 3);
      const left = keep.length ? yield* dissolveRingsSteps([dj.keepOut], { subtract: keep }) : [{ outer: dj.keepOut }];
      for (const reg of left) if (reg.outer && reg.outer.length >= 3) padCut.get(dj.sideId).push(reg.outer);
      faceCut.set(dj.sideId, [...(faceCut.get(dj.sideId) || []), { whole: dj.keepOut, cut: left.map((r) => r.outer) }]);
    }
  }
  /* NEW-1 — a drive running ALONG a field's aisle-mouth face is cut against that field exactly like a drive that ends at one: its pavement stops at the face, and its
   * outline / curb stripe is not ruled along it. At each aisle's opening the near curb stripe is also taken out (a curb CUT), so the aisle opens onto the drive. */
  for (const [fid, r] of [...inside, ...inside.runs]) {
    const ring = padRingOf(r.field || (els || []).find((e) => e.id === fid));
    for (const m of r.perimeter) {
      if (ring) { if (!padCut.has(m.roadId)) padCut.set(m.roadId, []); if (!padCut.get(m.roadId).includes(ring)) padCut.get(m.roadId).push(ring); }
      const depth = (m.half || 0) + 0.5, n = m.outN;
      stripeCut.push([m.a, m.b, { x: m.b.x + n.x * depth, y: m.b.y + n.y * depth }, { x: m.a.x + n.x * depth, y: m.a.y + n.y * depth }]);
    }
  }
  /* NEW-1 (2026-10-15) — where each road's decoration ENDS at a junction (roadDeco.js). Computed here because the stripes below honour the side-road cuts too. */
  const mouth = junctionMouthCuts({ teeJunctions: teeJunctions.filter((tj) => byId.has(tj.sideId) && byId.has(tj.throughId)), driveJunctions, weldJunctions, halfOf: roadOuterHalf, byId });
  // NEW-5 — a roundabout's circulatory sectors + its curb returns are ADDITIVE pavement in exactly
  // the same sense a tee's wedges are, so they go through the SAME union: one region, one
  // continuous curb outline, and the central island falls out as a genuine PolyTree hole.
  for (const [rid, polys] of roundabouts.extraById) addExtra(rid, polys);
  for (const p of roundabouts.pairs) pairs.push(p);   // every leg clusters with its circle
  for (const wj of weldJunctions) {
    addExtra(wj.ids[0], [wj.cover]);
    for (let i = 1; i < wj.ids.length; i++) pairs.push([wj.ids[0], wj.ids[i]]);
  }
  /* A pair naming a road that is hidden is not a connection any more — drop it rather than let it
   * chain two visible clusters together through something nobody can see. */
  const cluster = clusterIds(roads.map((r) => r.id), pairs.filter(([a, b]) => byId.has(a) && byId.has(b)));
  const groups = new Map();
  for (const r of roads) {
    const k = cluster.get(r.id);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r.id);
  }
  const regions = [];
  const fullRegions = [];
  const stripes = new Map();
  for (const ids of groups.values()) {
    const parts = [];
    for (const id of ids) { const s = strip.get(id); if (s && s.length >= 3) parts.push(s); parts.push(...extra.get(id)); }
    // Style from the WIDEST member (its surface reads as the merged pavement) — the same rule the
    // weld cover already used.
    const styleEl = ids.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => roadOuterHalf(b) - roadOuterHalf(a))[0];
    /* ⛔ B1788912 (NEW-1) — THE COMPOSITE'S ORDERING RULE: a cluster paints at its NEWEST member's
       `z` — the MAX, not the min. Stated and chosen, not incidental (a MIN reading was harmless
       before this, since every road shared one type-band tier regardless of `zKey`; it stopped
       being harmless the moment `zKey` became the cluster's actual paint position among every
       other element). MAX matches the rest of the feature: "whatever you draw — or connect —
       last is on top." Connecting a new road segment to an older one is itself a fresh act, and
       the fused pavement should read as current with it, not sink to whichever member happens to
       be oldest. The trade, named rather than hidden: welding a brand-new road onto an old one
       can pull that old segment's ink up above something drawn in between (a network is one
       region, so it cannot paint "part new, part old") — the general cost NO-ONE-OWNS-A-COMPOSITE
       warns every composite carries, and no scalar choice here removes it. */
    const zKey = Math.max(...ids.map((id) => byId.get(id)?.z ?? 0));
    // The cluster's pads (drive targets of any member) are cut out of the painted region; the
    // UNCUT dissolve is kept only to interrupt the pad's own outline across the mouth (below).
    const subtract = ids.flatMap((id) => padCut.get(id) || []);
    /* The outline skips what lies along a cutter. A trimmed keep-out runs along the roads it was trimmed by, and their curb must still be drawn: read the whole strip. */
    const faces = ids.flatMap((id) => faceCut.get(id) || []), trimmed = new Set(faces.flatMap((f) => f.cut));
    const edgeCutters = [...subtract.filter((r) => !trimmed.has(r)), ...faces.map((f) => f.whole)];
    const full = yield* dissolveRingsSteps(parts);
    const painted = subtract.length ? yield* dissolveRingsSteps(parts, { subtract }) : full;
    /* The roads of this cluster and the rings each owns (its strip + the wedges its junctions add): what a render needs to stroke each piece of the outline in the
     * style of the road it belongs to — only ever asked for when the members' edge styles differ (`splitEdgeByOwner`). References, nothing copied. */
    const members = ids.map((id) => byId.get(id)).filter(Boolean);
    const ownerRings = new Map(ids.map((id) => [id, { strip: strip.get(id) && strip.get(id).length >= 3 ? strip.get(id) : null, extra: extra.get(id) || [] }]));
    for (const region of painted) regions.push({ region, styleEl, zKey, ids, members, ownerRings, edge: regionEdgeSegments(region, edgeCutters) });
    for (const region of full) fullRegions.push({ region, ids });
    // A road's inner curb stripes are trimmed against the OTHER pavement in its cluster, so a stripe
    // ends where it runs into the junction instead of drawing a curb straight through the intersection.
    const pieces = new Map();    // road id → its straight face-of-curb pieces
    const arcJobs = [];          // the curb-return stripes, joined to those pieces once every road of the cluster has its own (below)
    const fullRings = full.flatMap((q) => [q.outer, ...q.holes]);
    for (const id of ids) {
      const others = [];
      for (const oid of ids) { if (oid === id) continue; const s = strip.get(oid); if (s && s.length >= 3) others.push(s); }
      for (const oid of ids) others.push(...(oid === id ? extra.get(oid).filter((w) => !ownWedges.get(id).has(w)) : extra.get(oid)));
      others.push(...stripeCut);
      others.push(...(padCut.get(id) || []));   // a curb stripe stops at the court face too
      /* NEW-1 — and a SIDE road's own face-of-curb stripes end where THEIR OWN return leaves the edge (the per-tangent throat cut). Left to run on, the straight
       * stripe carried along the strip edge THROUGH the interior of the merged pavement beside the fillet — a line between the road's body and its curve. The
       * return's own stripe (below) takes over from that point. (A through road's far stripe is NOT in this set — it runs on across the mouth.) */
      others.push(...(mouth.side.get(id) || []));
      pieces.set(id, roadCurbLines(byId.get(id), settings, sharpFor(byId.get(id)), trimFor(byId.get(id))).flatMap((cl) => clipPolylineOutside(cl, others)));
      /* NEW-1 (B1783376 ×3) — the face of curb CONTINUES around every curb return (`siteGeometry.driveJunctionCurbStripes` / `teeJunctionCurbStripes`, see their
       * header): a true-circle arc a curb-width inside the pavement, oriented side-road end first. A DRIVE's arc is cut exactly at the pad face (it used to run on
       * one curb-width INTO the pad — the tick at the top of each arc); then, either way, only the runs a curb-width inside the pavement's OUTLINE are kept
       * (see stripeRunsNearOutline). The joins to the straight stripes are made below, once every road of the cluster has its pieces. */
      const cwId = roadCurbWidth(byId.get(id));
      const pads = padCut.get(id) || [];
      for (const arc of driveJunctionCurbStripes(driveJunctions.filter((dj) => dj.sideId === id), cwId)) {
        arcJobs.push({ id, throughId: null, start: arc[0], end: arc[arc.length - 1], runs: trimPolylineOutsideRings(arc, pads).flatMap((r) => stripeRunsNearOutline(r, fullRings, cwId)) });
      }
      for (const tj of teeJunctions) {
        if (tj.sideId !== id || !byId.has(tj.throughId)) continue;
        for (const arc of teeJunctionCurbStripes([tj], cwId)) arcJobs.push({ id, throughId: tj.throughId, start: arc[0], end: arc[arc.length - 1], runs: stripeRunsNearOutline(arc, fullRings, cwId) });
      }
      yield;
    }
    /* THE JOIN. Each return's stripe starts EXACTLY on its side road's straight stripe (at the tangent point's own along-position) and — on a tee — ends exactly
     * on the through road's. Bring each straight piece's end onto that point (trim what overshoots it, lengthen what stops short — whatever clipped it, a through
     * road's throat cut or another road's wedge, stopped it somewhere near the tangent, not on it) and make the side road's piece + the arc ONE polyline, so a side of
     * the curb is one line whose heading turns smoothly instead of a stripe, an arc and a hand-tuned overlap. The through road's piece is only snapped — it belongs to
     * another road, with its own style. */
    const nearestEnd = (list, pt) => {
      let best = null;
      list.forEach((pc, i) => [true, false].forEach((atStart) => {
        const e = atStart ? pc[0] : pc[pc.length - 1], d = Math.hypot(e.x - pt.x, e.y - pt.y);
        if (d <= STRIPE_JOIN_REACH_FT && (!best || d < best.d)) { const snapped = snapPieceEnd(pc, atStart, pt); if (snapped) best = { d, i, atStart, snapped }; }
      }));
      return best;
    };
    const lonely = new Map(ids.map((id) => [id, []]));   // arc runs that joined nothing
    for (const job of arcJobs) {
      const own = pieces.get(job.id), runs = job.runs;
      const lastRun = runs[runs.length - 1];
      const reachesFar = !!lastRun && Math.hypot(lastRun[lastRun.length - 1].x - job.end.x, lastRun[lastRun.length - 1].y - job.end.y) < 1e-6;
      if (runs.length && Math.hypot(runs[0][0].x - job.start.x, runs[0][0].y - job.start.y) < 1e-6) {
        const hit = nearestEnd(own, job.start);
        if (hit) {
          const straight = hit.atStart ? hit.snapped.slice().reverse() : hit.snapped;      // far from the junction → the tangent point
          own[hit.i] = [...straight, ...runs[0].slice(1)];
          runs.shift();
        }
      }
      if (job.throughId && reachesFar) {
        const thr = pieces.get(job.throughId), hit = thr && nearestEnd(thr, job.end);
        if (hit) thr[hit.i] = hit.snapped;
      }
      lonely.get(job.id).push(...runs);
    }
    for (const id of ids) stripes.set(id, [...pieces.get(id), ...lonely.get(id)]);
  }
  regions.sort((a, b) => a.zKey - b.zKey);
  /* NEW-1 (2026-10-15) — WHERE EACH ROAD'S DECORATION MAY PAINT (see roadDeco.js): the road's own strip with the junction throats (and any pad it ends at)
   * taken out. Only roads that actually have a cut or a pad get an entry; every other road keeps its plain strip ring. Rings in world feet, evenodd. */
  const decoDomains = new Map();
  for (const r of roads) {
    const s = strip.get(r.id);
    const cut = [...(mouth.all.get(r.id) || []), ...(padCut.get(r.id) || [])];
    if (!cut.length || !s || s.length < 3) continue;
    const dom = yield* dissolveRingsSteps([s], { subtract: cut });
    decoDomains.set(r.id, dom.flatMap((d) => [d.outer, ...d.holes]));
  }
  // NEW-4 — a road that TEES INTO A RECT (a parking field, a truck court) leaves that rect's own
  // outline drawn straight across the drive opening: the owner's screenshot, and the same defect the
  // road↔road case already fixed, one layer out. A junction reads as one continuous curb around the
  // entrance, never a line ruled across it. Road↔road dissolves because both sides are pavement; a
  // court is a different element with its own fill, so instead of merging we INTERRUPT the target's
  // outline where the drive's pavement crosses it. Map<targetId, cutter rings>.
  const outlineCuts = new Map();
  const piecesOf = (dj) => { const run = dj.fieldId ? inside.runs.get(dj.fieldId) : null; return run ? run.members.map((m) => m.id) : [dj.targetId]; };   // a drive's mouth can span several pieces of a split field
  for (const dj of driveJunctions) {
    const cutters = fullRegions.filter((r) => r.ids.includes(dj.sideId)).map((r) => r.region.outer).filter(Boolean);
    if (!cutters.length) continue;
    for (const id of piecesOf(dj)) outlineCuts.set(id, [...(outlineCuts.get(id) || []), ...cutters]);
  }
  /* NEW-1 (road → parking) — the cutters for the field's STALL-ROW band outlines are the PAINTED pavement (pad already subtracted), not the uncut dissolve above.
   * The uncut region carries the road strip's flat end cap, which at an OBLIQUE approach reaches a few feet INTO the field past its face; a band outline inside
   * the field was clipped by that invisible triangle and began feet from the face as a floating stub ("a stall row's outline ruled across the mouth" at 60°).
   * Only edges collinear with the face need the uncut region (that is what `mouths` is for); every other band edge lies inside the field, where no painted
   * pavement ever is. Map<targetId, cutter rings>. */
  const bandCuts = new Map();
  for (const dj of driveJunctions) {
    const cutters = regions.filter((r) => r.ids.includes(dj.sideId)).map((r) => r.region.outer).filter(Boolean);
    if (!cutters.length) continue;
    for (const id of piecesOf(dj)) bandCuts.set(id, [...(bandCuts.get(id) || []), ...cutters]);
  }
  /* NEW-1 (B1783376 ×3) — the pad-face run each drive's pavement opens on the field it enters: between the two curb-return tangent points, which lie ON the field's edge.
   * The field's own ink (its outline and its stall rows' outlines) is cut by exactly this span (roadNetwork's `edgeInkPieces`), not by a polygon clip. Map<targetId, [{a,b}]>. */
  const mouths = new Map(), seams = [];
  for (const dj of driveJunctions) {
    const [a, b] = (dj.geom && dj.geom.throughTangents) || [];
    if (!a || !b || !byId.has(dj.sideId)) continue;
    for (const id of piecesOf(dj)) {
      if (!mouths.has(id)) mouths.set(id, []);
      mouths.get(id).push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
    }
    seams.push({ sideId: dj.sideId, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
  }
  /* NEW-1 (road → parking) — THE FIELD'S OWN INSIDE (lib/parkingApproach.js): the stalls a drive takes, the field's outline where a road crosses it or runs along
   * its aisle-mouth face. All of it is a function of (els, settings) — decided here, ONCE per model change, never per frame (VIEW-INDEPENDENT-ONCE).
   * `stallClips` Map<fieldId, { base, count, removed, set, corridors }> — what `renderElPx` skips when it draws the stalls and what the Yield total subtracts. */
  const stallClips = new Map(), parkTrims = new Map();
  for (const [fid, r] of inside) {
    if (r.clip) stallClips.set(fid, r.clip);
    if (r.trim) parkTrims.set(fid, r.trim);   // NEW-1 (2026-11-24) — the field's road-traced edge, islands and the drive along the road (lib/parkingRoadTrim.js)
  }
  for (const [rid, r] of [...inside, ...inside.runs]) for (const fid of r.members ? r.members.map((m) => m.id) : [rid]) {
    if (r.through.length) {
      const cutters = fullRegions.filter((reg) => r.through.some((t) => reg.ids.includes(t.roadId))).map((reg) => reg.region.outer).filter(Boolean);
      outlineCuts.set(fid, [...(outlineCuts.get(fid) || []), ...cutters]);
    }
    if (r.perimeter.length) {
      if (!outlineCuts.has(fid)) outlineCuts.set(fid, []);          // an (empty) cut list still routes the field through the interrupted-outline render
      mouths.set(fid, [...(mouths.get(fid) || []), ...r.perimeter.map(({ a, b }) => ({ a, b }))]);
    }
  }
  /* A split field a road trims: the lot's outline is worked out once for the whole field (its mouths cut out) and each piece draws the part that passes it. */
  for (const r of inside.runs.values()) {
    if (!r.trim) continue;
    const F = fieldFrame(r.field), first = r.members[0].id, cuts = outlineCuts.get(first), ms = mouths.get(first);
    if (!cuts && !(ms && ms.length)) continue;
    const segs = r.trim.lot.flatMap((ring) => polygonOutlineCutSegments({ points: ring.map(F.toWorld) }, cuts || [], ms)).map((s) => s.map(F.toLocal));
    for (const m of r.members) { const t = parkTrims.get(m.id); if (t) parkTrims.set(m.id, { ...t, outline: sliceLines(segs, m) }); }
  }
  /* Owner, 2026-11-24 — each road's RIGHT-OF-WAY (lib/roadRowBand.js): its two lines (an uneven ROW keeps each side's own distance), the band between them the
   * planner paints as the ground under every road, and where ROWs meet each line stopped at the other road's band or pavement. Model + settings only. */
  const rows = roadRowGeometry({
    roads,
    denseOf: (r) => roadDenseCenterline(r, settings, sharpFor(r), trimFor(r)),
    taperOf: (r) => { const t = trimFor(r); return t ? t.taper : undefined; },
    pavingOf: (r) => strip.get(r.id),
    wedgesOf: (r) => extra.get(r.id),
  });
  yield;
  return { rows, regions, stripes, outlineCuts, bandCuts, stallClips, turnClips: turnClipsOf(els, settings, stallClips), parkTrims, mouths, seams, memberIds: new Set(roads.map((r) => r.id)), decoDomains, junctionVerts: roadJunctionVerts, trims: roundabouts.trims, roundabouts: roundabouts.geoms };
}
/** Trailer id → Set of "band:k" stalls a truck turnaround on its court covers; the canvas draws no stripes for them (2026-12-29) and the counts already drop them. */
export function turnClipsOf(els, settings, stallClips) {
  const out = new Map();
  for (const e of els || []) {
    if (!e || e.type !== "trailer" || e.points || !Number.isFinite(e.w) || !Number.isFinite(e.h)) continue;
    const L = trailerStalls(e.w, e.h, e.cfg ? { ...settings, ...e.cfg } : settings);
    const set = trailerStallsUnderTurnSet(e, els, L, stallClips && stallClips.get(e.id) ? stallClips.get(e.id).set : null);
    if (set.size) out.set(e.id, set);
  }
  return out;
}
export const driveSteps = (gen) => { for (;;) { const r = gen.next(); if (r.done) return r.value; } };

/** The inputs `roadNetSteps` needs, derived from (els, settings) by the same pure functions SitePlanner's own memos use (teeJunctions, driveJunctions, weldJunctions,
 *  roadJunctionVerts, sharpFor, roundabouts). `tick` (optional) is awaited between the derivations so a caller can slice them. */
export async function roadNetInputs(els, settings, tick = async () => {}) {
  const roadJunctionVerts = roadJunctionVerticesOf(els);
  const sharpFor = (el) => (el && el.id != null ? roadJunctionVerts.get(el.id) : undefined);
  const teeJunctions = teeJunctionsOf(els, settings); await tick();
  const driveJunctions = driveJunctionsOf(els, settings); await tick();
  const weldJunctions = weldJunctionsOf(els);
  const roundabouts = roundaboutsForSite(els, settings); await tick();
  return { els, settings, hiddenGroups: settings.hidden, teeJunctions, driveJunctions, weldJunctions, sharpFor, roadJunctionVerts, roundabouts };
}

/** Prime the by-value road caches for a plan, `tick()` (a macrotask yield) between units of work. A warm-up that disagrees with the render only misses the cache. */
export async function warmRoadNetFromEls(els, settings, tick) {
  const gen = roadNetSteps(await roadNetInputs(els, settings, tick));
  let net;
  for (;;) { const r = gen.next(); if (r.done) { net = r.value; break; } await tick(); }
  /* the drive-junction targets' interrupted outlines (an ElNode asks for them per rect / polygon pad — ~80 ms of Richfield's render at 2×) */
  if (net && net.outlineCuts) {
    const byId = new Map(els.map((e) => [e.id, e]));
    for (const [id, cutters] of net.outlineCuts) {
      const el = byId.get(id);
      if (!el) continue;
      const mouths = net.mouths && net.mouths.get(id);
      if (el.points) polygonOutlineCutSegments(el, cutters, mouths); else rectOutlineCutSegments(el, cutters, mouths);
      await tick();
    }
  }
}