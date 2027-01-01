/* lib/roadJunctions.js — road → paving/parking DRIVE junctions (B955/NEW-1, extracted B1703666).
 *
 * `driveJunctionsOf` used to live only inside `SitePlanner.jsx`, which meant every test that wanted
 * "the geometry the renderer actually produces" had to hand-copy its math (test/roadDriveJunctionFillet
 * .test.js's own `driveJunctionScenario`) — and that re-implementation is exactly how three rounds
 * (B1645792 and its two amendments) shipped a fully green suite while the deployed build stayed
 * broken: the test was never running the function the app runs. Pulling it out here, pure and
 * exported, means SitePlanner.jsx and the test suite call the IDENTICAL function — a drift between
 * "what the test checks" and "what the app does" can no longer exist for this code path.
 *
 * Pure: world feet in, world feet out. No React, no DOM. Depends only on roadGeometry.js (teeGeometry
 * + the rect/polygon edge primitives), siteGeometry.js (isCenterlineRoad, roadCurbWidth) and
 * roadClasses.js (roadClassOf, classReturnRadius) — the same pure tier SitePlanner.jsx already pulls
 * these from.
 *
 * ⛔ B1703665 NEW-2 — GEOMETRIC DETECTION, NOT JUST A STORED FLAG. The road-to-ROAD tee family
 * (`teeJunctionsOf`/`teeTargetOf`, siteGeometry.js) has never needed a stored flag to recognise a
 * junction — a side road's endpoint coincident with another road's interior vertex IS a tee, full
 * stop. The road-to-PAD family required `el.driveTee` to be stamped at connect time, and NOTHING
 * upgrades a road that already overlaps a pad's edge into a junction if that stamp is missing or
 * stale (an older connect predating this feature, a road nudged after connecting, one imported/
 * migrated, or simply drawn overlapping the pad without the snap gesture). Measured on the owner's
 * real plan: seven of eleven road-to-pad contacts were PLAIN BUTT JOINTS WITH NO RETURN ANYWHERE —
 * `driveJunctionsOf`'s very first line (`if (!S.driveTee) continue`) skipped every one of them before
 * any geometry was ever asked. The fix mirrors `teeTargetOf` exactly: when a road's own stored
 * `driveTee` doesn't resolve (or is absent), fall back to a GEOMETRIC search over every Paving/
 * Parking-typed element on the plan, using the SAME proximity test (`dist <= DRIVE_TEE_SNAP_FT` or
 * literal containment) the connect gesture itself already uses to decide "this endpoint is on that
 * pad's edge." An explicit stored `driveTee` still WINS when present (it carries a user's kind /
 * return-radius override) — this only widens WHICH targets are considered when nothing was stored,
 * and it can only ever ADD a junction, never remove the explicit-connect path. */
import {
  teeGeometry, rectEdges, nearestRectEdge, polygonEdges, polygonContainsPoint, polygonDepthBehind,
  roadEdgeCrossing, polygonEdgeRunFrom, nodeJunction, roadCornerRadii,
} from "./roadGeometry.js";
import { isCenterlineRoad, roadCurbWidth, teeTargetPointOf, roadDefaultRadius, roadDenseCenterline } from "./siteGeometry.js";
import { roadClassOf, classReturnRadius } from "./roadClasses.js";
import { joinSplitFields, memberAt } from "./parkStack.js";
import { pavedEdgeOf } from "./lotShapeEdge.js";

import { DRIVE_TEE_SNAP_FT, driveTargetKindOf, drivePaveTargets, targetEdges, bestHitAgainst } from "./driveTarget.js";
export { DRIVE_TEE_SNAP_FT, driveTargetKindOf };

const roadOuterHalf = (el) => Math.max(0, (+el.travelW || 0) / 2) + roadCurbWidth(el); // centerline → back-of-curb

// How far a road RUNS from vertex `i` in direction `step` (+1/-1) along its own polyline, and the
// first point far enough away to give an honest tangent (skips sub-tolerance vertex clutter — see
// SitePlanner.jsx's own history of this exact function for why: a run of near-duplicate connect-drag
// vertices used to starve the curb-return reach clamp to a couple of feet).
export const VERTEX_NOISE_FT = 1.5;
const RUN_CAP_FT = 1000;
export function roadRunFrom(pts, i, step, noiseFt = VERTEX_NOISE_FT) {
  const noise = noiseFt > 0 ? noiseFt : VERTEX_NOISE_FT;
  let dist = 0, far = null;
  for (let k = i + step; k >= 0 && k < pts.length; k += step) {
    const prev = pts[k - step], cur = pts[k];
    dist += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    if (!far && Math.hypot(cur.x - pts[i].x, cur.y - pts[i].y) > noise) far = cur;
    if (dist >= RUN_CAP_FT) break;
  }
  return { dist, far: far || pts[i + step] || pts[i] };
}
// The tangent-read scale for a road: half its travel width, floored at the bare noise tolerance.
export const roadTangentNoise = (el) => Math.max(VERTEX_NOISE_FT, (+(el && el.travelW) || 0) / 2);

/* 2026-09-22 — how far a junction arm is STRAIGHT, not how far it is to the next vertex.
 *
 * Every junction here (a tee's through arms and side arm, a drive's side arm) used `roadRunFrom`'s
 * polyline distance as the run a curb return may reach along. But a road's own corner starts
 * curving a tangent length T = R·tan(θ/2) BEFORE its vertex, so a return built against a straight
 * tangent for the whole leg runs out past where the pavement has already turned away. On the
 * owner's Goose Creek Phase II plan: a 57° bend 26 ft from a tee node; the tee's return assumed 24 ft
 * of straight arm, the bend began at ~12 ft, and the wedge left a spike of pavement outside the
 * road. The arm's honest straight run ends at the neighbouring corner's arc ENTRY. `sharpAt` are
 * this road's own junction nodes (rendered as hard corners, so they take no tangent). */
export const STRAIGHT_THROUGH_DEG = 3;   // a vertex that turns the road less than this renders NO corner — the arm runs on through it
export const SOFT_BEND_DEG = 15;         // a bend up to this is MILD: the arm's HARD run stops at it, its SOFT run (the fallback reach) runs on past it
export function armStraightRun(el, i, step, settings, sharpAt) {
  const pts = el.pts || [];
  const run = roadRunFrom(pts, i, step, roadTangentNoise(el));
  const j = i + step;
  if (j <= 0 || j >= pts.length - 1) return { ...run, soft: run.dist };   // the leg runs to a road END
  const rows = roadCornerRadii(pts, el.vtx, { defaultRadius: roadDefaultRadius(el, settings), sharpAt });
  /* ⛔ NEW-2 (2026-10-15) — the arm is straight until a vertex that RENDERS A CORNER, not until the next vertex.
   * The cap used to be `leg − T` for the IMMEDIATELY adjacent interior vertex, so a collinear vertex or a
   * leftover connect vertex a few feet from the tee node (T = 0, nothing drawn there) capped the run at that
   * few feet: shorter than the side road's half-width, `nodeJunction`'s `tMax` hit 0 on that one corner and the
   * tee got a curb return on one side and a SQUARE corner on the other. Walk on through every vertex that turns
   * the road by under `STRAIGHT_THROUGH_DEG` (that includes another road's tee node on a straight trunk — it
   * renders no corner of its own); stop at a real bend (its arc entry, as before).
   *   `dist`  — the HARD run: stops at the first bend. What a return may ordinarily reach along.
   *   `soft`  — the run past MILD bends (≤ SOFT_BEND_DEG): `nodeJunction`'s fallback so a short stub before a mild bend shrinks
   *             the return instead of deleting it. A sharp bend (the 57° Goose Creek spike) ends both. */
  let acc = 0, hard = null, soft = null;
  for (let k = j; ; k += step) {
    acc += Math.hypot(pts[k].x - pts[k - step].x, pts[k].y - pts[k - step].y);
    if (k <= 0 || k >= pts.length - 1) { if (hard == null) hard = run.dist; soft = run.dist; break; }   // ran to the road's end
    const d1 = { x: pts[k].x - pts[k - step].x, y: pts[k].y - pts[k - step].y };
    const d2 = { x: pts[k + step].x - pts[k].x, y: pts[k + step].y - pts[k].y };
    const l1 = Math.hypot(d1.x, d1.y), l2 = Math.hypot(d2.x, d2.y);
    const turnDeg = l1 > 1e-9 && l2 > 1e-9 ? (Math.acos(Math.max(-1, Math.min(1, (d1.x * d2.x + d1.y * d2.y) / (l1 * l2)))) * 180) / Math.PI : 0;
    if (turnDeg < STRAIGHT_THROUGH_DEG) continue;
    const row = rows.find((r) => r.i === k);
    const T = row && Number.isFinite(row.rendered) && row.tanHalf > 0 ? row.rendered * row.tanHalf : 0;
    /* a LONG arc (a boulevard's 800 ft bend) stays within about 1.5 ft of its tangent for sqrt(2·R·1.5 ft) past its entry (~50 ft on an 800 ft arc): a return may reach that far onto it, so a tee
     * sitting a few feet before the arc starts is not left a few feet of "straight" (the lopsided mouth, 2026-12-22). Tight corners keep their old hard stop. */
    const reachOn = row && row.rendered >= 100 ? Math.sqrt(2 * row.rendered * 1.5) : 0;
    const cand = Math.max(0, Math.min(run.dist, acc - T + reachOn, acc));
    if (hard == null) hard = cand;
    if (turnDeg > SOFT_BEND_DEG) { soft = cand; break; }
  }
  return { ...run, dist: hard, soft: Math.max(hard, soft) };
}

export const DRIVE_RETURN_SEED = { parking: 15, truckcourt: 24 }; // B1005 — tidy default; teeGeometry caps the return REACH to R itself, so a small seed reads as a rounded corner. Editable up per-junction for a real WB-62 turn.
// How far a junction's curb return may run along the through edge before it would reach a BUILDING.
export const BUILDING_CLEAR_FT = 2; // stop this far short, so the curb line never kisses the wall
export function buildingRunLimit(els, P, u, nOpen, reach) {
  let pos = Infinity, neg = Infinity;
  for (const b of els || []) {
    if (!b || b.type !== "building" || b.points || !(b.w > 0) || !(b.h > 0) || typeof b.cx !== "number") continue;
    const rad = ((b.rot || 0) * Math.PI) / 180, c = Math.cos(rad), sn = Math.sin(rad);
    let sMin = Infinity, sMax = -Infinity, tMax = -Infinity, tMin = Infinity;
    for (const [lx, ly] of [[-b.w / 2, -b.h / 2], [b.w / 2, -b.h / 2], [b.w / 2, b.h / 2], [-b.w / 2, b.h / 2]]) {
      const dx = b.cx + (lx * c - ly * sn) - P.x, dy = b.cy + (lx * sn + ly * c) - P.y;
      const sa = dx * u.x + dy * u.y, ta = dx * nOpen.x + dy * nOpen.y;
      if (sa < sMin) sMin = sa; if (sa > sMax) sMax = sa;
      if (ta < tMin) tMin = ta; if (ta > tMax) tMax = ta;
    }
    if (tMax <= 0 || tMin > reach) continue;                 // behind the edge, or clear of the return's depth
    if (sMax > 0) pos = Math.min(pos, sMin > 0 ? sMin : 0);  // straddles the junction → no room at all
    if (sMin < 0) neg = Math.min(neg, sMax < 0 ? -sMax : 0);
  }
  return { pos: Math.max(0, pos - BUILDING_CLEAR_FT), neg: Math.max(0, neg - BUILDING_CLEAR_FT) };
}

/* ⛔ NEW-1 (road → parking) / B1756546 — A DRIVE THAT SKIMS A FIELD'S EDGE BUILDS NO CURB RETURN.
 *
 * The fillet's corner is where the drive's own edge LINE meets the field's face line, and as the approach flattens that point
 * runs away without bound (a 26 ft drive at 85° off perpendicular puts it 155 ft along the face; at 89°, 780 ft). The reach
 * clamp then either degrades to a SHARP wedge from the junction out to that far corner or builds a full return out there:
 * pavement hundreds of feet from where the drive actually touches the field. A return is a rounding of a corner between two
 * surfaces that MEET; a drive within `SKIM_MAX_PHI_DEG` of the face is not meeting it, it is running alongside it.
 * PRODUCT CALL (B1756546's open question, decided here and recorded on that item): below 10° between the drive and the face
 * there is NO return — the pavement simply lies against the field for the stretch it really lies against it, and the field's
 * outline is open exactly there (the "mouth" is that stretch). 10° is where the corner is still within ~6 drive half-widths of
 * the junction (hw / sin 10° = 5.8·hw), which is the farthest a return can sit and still read as part of the junction. */
export const SKIM_MAX_PHI_DEG = 10;
const SKIM_SIN = Math.sin((SKIM_MAX_PHI_DEG * Math.PI) / 180);
function skimGeometry({ junctionPt: J, edge, sideU, halfS, run, runNeg, runPos }) {
  const along = sideU.x * edge.dir.x + sideU.y * edge.dir.y;                 // which way along the face the drive lies
  const dirToward = { x: edge.dir.x * (along >= 0 ? 1 : -1), y: edge.dir.y * (along >= 0 ? 1 : -1) };
  const sinPhi = Math.abs(sideU.x * edge.dir.y - sideU.y * edge.dir.x);
  const cosPhi = Math.abs(along);
  const reach = Math.max(1, Math.min(halfS / Math.max(sinPhi, 1e-6), (run || Infinity) * Math.max(cosPhi, 1e-6) , along >= 0 ? runPos : runNeg));
  const back = Math.min(along >= 0 ? runNeg : runPos, halfS * sinPhi + 0.5);   // the cap's other corner sits a hair behind the junction
  const a = { x: J.x - dirToward.x * back, y: J.y - dirToward.y * back };
  const b = { x: J.x + dirToward.x * reach, y: J.y + dirToward.y * reach };
  return { R: 0, throatWidth: Math.hypot(b.x - a.x, b.y - a.y), corners: [], throughTangents: [a, b], sideTangents: [], returns: [], wedges: [], coverPolys: [], cover: [], throatMid: { x: J.x, y: J.y }, nTee: { x: edge.outN.x, y: edge.outN.y }, skim: true };
}

const entryAt = (entries, S, ei) => { const e = entries && entries.get(S.id); return (e && (ei === 0 ? e.s : e.e)) || null; };

/* B955/NEW-1 — road → parking-drive / truck-court junctions for the clean-intersection render. Reads
 * el.driveTee when present (kind + any per-junction returnR/flare override survive); otherwise finds
 * the connect GEOMETRICALLY, the same way a road-to-road tee always has (B1703665 NEW-2 — see this
 * module's header). Returns [{ sideId, targetId, kind, geom }]. Pure over (els, settings). */
/* `shape` (optional, constraint #91; lib/driveEntry.js `roadShapesOf` supplies it): `entries` = Map<roadId, { s?, e? }>, with `planEls` already carrying those roads'
 * re-aimed points: that end meets the lot at the entry's own width and rounds each corner by the entry's own radius. `faceRuns(T, pt, dir)` = how far the lot's DRAWN edge
 * runs each way from `pt` (a road-traced lot stops short of its rectangle), so no curb return is built past the lot's corner. */
export function driveJunctionsOf(planEls, settings, shape) {
  const entries = shape && shape.entries;
  const out = [];
  /* A split parking field takes a drive as the ONE field it reads as (lib/parkStack.js): the entrance, its curb returns and the stalls it takes are the unsplit
   * field's. `targetId` still names a real piece; `fieldId` names the joined field. */
  const J = joinSplitFields(planEls, settings);
  /* A lot shaped by its own points (lib/lotShape.js) takes a road anywhere on the edge of its pavement: here it is that outline, like a free-drawn pad. */
  const els = (J.els || []).some((e) => e && e.type === "parking" && e.cfg && e.cfg.shape) ? J.els.map((e) => { const ring = e && e.type === "parking" ? pavedEdgeOf(e, J.els, settings) : null; return ring ? { ...e, points: ring } : e; }) : J.els;
  const byId = new Map((els || []).map((e) => [e.id, e]));
  const paveTargets = drivePaveTargets(els);
  const nodes = teeNodeIndicesOf(els);
  /* A road that stops INSIDE a rectangular car lot, right on the edge of its pavement (a street holds the pavement back from the outline — where "Reset to rectangle"
   * leaves it), meets that pavement and not the bare outline in front of it. Any other road end reads the rectangle, as always. */
  const touch = (S, cand, idx) => {
    const hit = bestHitAgainst(S, cand, idx);
    if (!hit || hit.isPoly || cand.type !== "parking" || hit.hit.dist < 0.5) return { hit, cand };
    const ring = pavedEdgeOf(cand, J.els, settings, true), face = ring && { ...cand, points: ring }, on = face && bestHitAgainst(S, face, idx);
    return on && on.hit.dist < 0.5 ? { hit: on, cand: face } : { hit, cand };
  };
  for (const S of els || []) {
    if (!isCenterlineRoad(S) || S.attachedTo) continue;
    /* NEW-1 (road → parking) — EACH END of a road finds its own target. A road used to get at most ONE junction (the nearer end's), so a drive linking two
     * parking fields — or a road tee'd to a road at one end and parked at the other — connected only one of them. The stored records are `driveTee` (the
     * historic one) and `driveTee2` (the other end's, when it names a different target); both are only the user's kind / radius choice — geometry decides
     * which end meets which field, exactly as before. If both ends meet the SAME target only the nearer one is kept (the old, single-junction behaviour). */
    const records = [S.driveTee, S.driveTee2].filter((r) => r && r.targetId != null).map((r) => (J.fieldOf.has(r.targetId) ? { ...r, targetId: J.fieldOf.get(r.targetId), pieceId: r.targetId } : r));
    const ends = S.pts.length >= 2 ? [0, S.pts.length - 1] : [];
    const picks = [];
    for (const idx of ends) {
      let T = null, found = null, rec = null;
      const ent = entryAt(entries, S, idx);
      if (ent && byId.has(ent.fieldId)) { const t = touch(S, byId.get(ent.fieldId), idx); found = t.hit; T = t.cand; rec = records.find((r) => r.targetId === ent.fieldId) || null; }
      if (!found) for (const r of records) {
        const { hit, cand } = byId.has(r.targetId) ? touch(S, byId.get(r.targetId), idx) : {};
        if (hit && (!found || hit.hit.dist < found.hit.dist)) { found = hit; T = cand; rec = r; }
      }
      if (!found) {
        // Stored target missing/stale, or no driveTee at all — search every paving/parking element on the plan geometrically, exactly as teeTargetOf does for a
        // road-to-road tee. The nearest valid hit across every candidate wins.
        for (const t of paveTargets) {
          if (records.some((r) => r.targetId === t.id)) continue; // already tried above
          const { hit, cand } = touch(S, t, idx);
          if (hit && (!found || hit.hit.dist < found.hit.dist)) { found = hit; T = cand; rec = null; }
        }
      }
      if (T && found) picks.push({ T, found, rec });
    }
    const kept = picks.length === 2 && picks[0].T.id === picks[1].T.id
      ? [picks[0].found.hit.dist < picks[1].found.hit.dist ? picks[0] : picks[1]]
      : picks;
    for (const { T, found, rec: stored } of kept) {
    const { ei, hit, edges, isPoly } = found;
    const P = S.pts[ei];                                            // the road's welded endpoint
    // NEW-1 — run ALONG the drive's polyline (skipping sub-tolerance vertex clutter) rather than
    // trusting the adjacent vertex; see roadRunFrom.
    const sideRun = armStraightRun(S, ei, ei === 0 ? 1 : -1, settings, nodes.get(S.id));
    const sideDir = { x: sideRun.far.x - P.x, y: sideRun.far.y - P.y };
    // B1611841 (NEW-2) — resolve the junction at the pad FACE the road actually crosses, never at
    // the raw endpoint (see roadGeometry.js's roadEdgeCrossing for why).
    const crossing = roadEdgeCrossing(sideRun.far, P, edges);
    const junctionEdge = crossing ? crossing.edge : hit.edge;
    const junctionPt = crossing ? crossing.pt : P;
    const insideRunFt = Math.hypot(P.x - junctionPt.x, P.y - junctionPt.y);
    // An explicit stored driveTee's `kind` always wins (matches the pre-extraction contract exactly:
    // "truckcourt" only on an exact match, "parking" otherwise) — it is the user's own connect-time
    // choice. Only when nothing was stored for THIS target does the target's own type decide.
    const rec = stored && stored.targetId === T.id ? stored : null;
    const kind = rec
      ? (rec.kind === "truckcourt" ? "truckcourt" : "parking")
      : (T.type === "paving" ? "truckcourt" : "parking");
    const clsDrive = roadClassOf(settings, S.roadClass);
    const Rclass = classReturnRadius(clsDrive);
    const storedReturnR = rec ? rec.returnR : 0;
    const Rseed = storedReturnR > 0
      ? storedReturnR
      : (kind === "truckcourt" ? Math.max(Rclass, DRIVE_RETURN_SEED.truckcourt) : Rclass);
    const flare = rec && rec.flare > 0 ? rec.flare : 0;
    const en = entryAt(entries, S, ei), ent = en && en.fieldId === T.id ? en : null;
    const hS = ent ? ent.hwIn : roadOuterHalf(S);
    const perpDepth = isPoly
      ? polygonDepthBehind(T.points, junctionPt, { x: -junctionEdge.outN.x, y: -junctionEdge.outN.y })
      : (junctionEdge.axis === "y" ? T.h : T.w);
    // NEW-1 (this round) — walk PAST any digitizing vertex the target's own boundary is still
    // effectively straight through, rather than stopping the reach clamp dead at every one (see
    // polygonEdgeRunFrom's own header). A no-op on a rect target (4 real 90° corners). Falls back to
    // the plain direct-projection formula if `junctionEdge` can't be located in its own `edges`
    // array (defensive only — every caller of this function draws `junctionEdge` from `edges` itself).
    const junctionEdgeIdx = edges.indexOf(junctionEdge);
    const edgeRunPos = junctionEdgeIdx >= 0
      ? polygonEdgeRunFrom(edges, junctionEdgeIdx, junctionPt, 1)
      : (junctionEdge.b.x - junctionPt.x) * junctionEdge.dir.x + (junctionEdge.b.y - junctionPt.y) * junctionEdge.dir.y;
    const edgeRunNeg = junctionEdgeIdx >= 0
      ? polygonEdgeRunFrom(edges, junctionEdgeIdx, junctionPt, -1)
      : (junctionPt.x - junctionEdge.a.x) * junctionEdge.dir.x + (junctionPt.y - junctionEdge.a.y) * junctionEdge.dir.y;
    const obstacle = buildingRunLimit(els, junctionPt, junctionEdge.dir, junctionEdge.outN, Rseed);   // NEW-4 — never under a building
    const drawn = shape && shape.faceRuns && (!isPoly || T.type === "parking") ? shape.faceRuns(T, junctionPt, junctionEdge.dir) : null;
    if (drawn) { obstacle.pos = Math.min(obstacle.pos, drawn.pos); obstacle.neg = Math.min(obstacle.neg, drawn.neg); }
    const sideLenU = Math.hypot(sideDir.x, sideDir.y) || 1;
    const phiSin = Math.abs((sideDir.x / sideLenU) * junctionEdge.dir.y - (sideDir.y / sideLenU) * junctionEdge.dir.x);
    /* …or when the corner lies BEYOND THE DRIVE'S OWN FAR END (`hw / sin φ` > the run the drive has): a return built there is pavement past where the drive stops —
     * B1756546's "351 ft along the edge, 50 ft past the drive's own far end". A short drive at a moderate angle still gets its returns; a long thin skim does not. */
    const driveRun = Math.max(0, sideRun.dist - insideRunFt);
    const cornerFt = hS / Math.max(phiSin, 1e-6);
    const geom = phiSin < SKIM_SIN || cornerFt > Math.max(driveRun, 2 * hS) ? skimGeometry({
      junctionPt, edge: junctionEdge, sideU: { x: sideDir.x / sideLenU, y: sideDir.y / sideLenU }, halfS: hS,
      run: Math.max(0, sideRun.dist - insideRunFt), runNeg: Math.max(0, Math.min(edgeRunNeg, obstacle.neg)), runPos: Math.max(0, Math.min(edgeRunPos, obstacle.pos)),
    }) : teeGeometry({
      T: { x: junctionPt.x, y: junctionPt.y }, throughDir: junctionEdge.dir, sideDir,
      phT: 0, phS: hS,
      R: Math.min(Rseed, Math.max(1, perpDepth)), ...(ent ? { RA: ent.RA, RB: ent.RB } : {}), flare: ent ? 0 : flare, curbT: 0.5, curbS: roadCurbWidth(S),
      throughAvailPos: Math.max(0, Math.min(edgeRunPos, obstacle.pos)),
      throughAvailNeg: Math.max(0, Math.min(edgeRunNeg, obstacle.neg)),
      sideAvail: Math.max(0, sideRun.dist - insideRunFt),
    });
    if (geom) {
      const sL = Math.hypot(sideDir.x, sideDir.y) || 1;
      /* NEW-1 (road → parking) — the KEEP-OUT behind the face: the road's pavement ends at the field's face, so nothing of it may run on past the face PLANE beside the field.
       * The pad subtraction alone only removes what lies inside the field's own footprint; a drive wider than the face it enters, or an endpoint dropped inside it near a
       * corner, left a tongue of pavement hanging off the field's side (the lopsided entrance on the owner's Tsakiris plan: a 24 ft drive into a 24 ft lane that sits 7.6 ft
       * off-centre). Skipped for a skim (that drive lies ALONGSIDE the face by definition). World ring: a quad on the field's side of the face, wide enough to cover the strip
       * at any approach and deep enough to cover the road's cap inside. */
      let keepOut = null;
      if (!geom.skim) {
        const hwS = hS, lat = 3 * hwS + 8, depth = insideRunFt + hwS + 2, inN = { x: -junctionEdge.outN.x, y: -junctionEdge.outN.y }, u = junctionEdge.dir;
        const c = (a, b) => ({ x: junctionPt.x + u.x * a + inN.x * b, y: junctionPt.y + u.y * a + inN.y * b });
        keepOut = [c(-lat, 0), c(lat, 0), c(lat, depth), c(-lat, depth)];
      }
      const run = J.runs.get(T.id);
      out.push({ sideId: S.id, targetId: run ? (rec && rec.pieceId) || memberAt(run, junctionPt).id : T.id, ...(run ? { fieldId: T.id } : {}), kind, geom, junctionPt: { x: junctionPt.x, y: junctionPt.y }, sideU: { x: sideDir.x / sL, y: sideDir.y / sL }, halfS: hS, endIdx: ei, keepOut });
    }
    }
  }
  return out;
}

/* B953/NEW-1, extracted B1717616 — road → ROAD tee junctions for the clean-intersection render (as
 * opposed to `driveJunctionsOf`'s road → pad/parking family, above). A tee = a centerline road's
 * ENDPOINT coincident with an INTERIOR vertex of another centerline road (a real one, or the
 * B1713104 geometric fallback `teeTargetPointOf` synthesises when none is stored). Returns
 * [{ sideId, throughId, T, geom }]. Pure over (els, settings) — this used to live only inside
 * SitePlanner.jsx, which is exactly the "test hand-copies the app's math" trap `driveJunctionsOf`'s
 * own header above describes (three B1645792 rounds shipped green while broken because of it); moving
 * this one out the same way means a test can drive the identical function the renderer calls. */
/* Every road's own tee-node vertex indices (the vertices other roads tee onto) — rendered as hard
 * corners, so `armStraightRun` must not charge them a tangent. Map<roadId, Set<index>>. */
export function teeNodeIndicesOf(els) {
  const roads = (els || []).filter((x) => isCenterlineRoad(x) && !x.attachedTo);
  const nodes = new Map();
  for (const S of roads) {
    for (const ei of [0, S.pts.length - 1]) {
      const hit = teeTargetPointOf(roads, S, S.pts[ei]);
      if (!hit) continue;
      /* ⛔ NEW-2 — REAL vertices only. A virtual tee (`teeTargetPointOf` splicing the projected point into a LOCAL copy)
       * reports `gvi` in the SPLICED copy's index space; recorded here it named whatever real vertex happened to sit at
       * that number, so an unrelated bend was treated as a hard node (no tangent charged) — and `roadJunctionVerticesOf`
       * (vertex-only `teeTargetOf`) never flattens a virtual node anyway, so the two maps disagreed. */
      if (hit.pts !== hit.G.pts) continue;
      if (!nodes.has(hit.G.id)) nodes.set(hit.G.id, new Set());
      nodes.get(hit.G.id).add(hit.gvi);
    }
  }
  return nodes;
}

const CURVE_REACH_FT = 48;   // a square junction's reach: over this a drawn arc stays within about 1.5 ft of its tangent
const CURVE_REACH_MAX = 150;
/** How far a drawn line goes on from its point nearest P, toward its start (`st` -1) or its end (+1), before it ends or turns a corner; and how much it bends on the way
 *  over a return's reach (radians). */
function smoothRun(dense, P, st) {
  let k = 0, run = 0, turn = 0;
  dense.forEach((p, i) => { if (Math.hypot(p.x - P.x, p.y - P.y) < Math.hypot(dense[k].x - P.x, dense[k].y - P.y)) k = i; });
  for (let i = k; run < CURVE_REACH_MAX; i += st) {
    const a = dense[i - 1], b = dense[i], c = dense[i + 1];
    if (a && b && c) {
      const t = Math.abs(Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
      if (t > 0.12) return { run, turn };
      if (run < CURVE_REACH_FT) turn += t;
    }
    const n = dense[i + st];
    if (!n) return { run, turn };
    run += Math.hypot(n.x - b.x, n.y - b.y);
  }
  return { run, turn };
}

/** A tee whose node lies where the through road's DRAWN line (arcs at its bends) is off its stored polyline by several feet: where the side road's own axis
 *  (from `far` through the stored node P, direction `sideDir` = P → far) meets the drawn line, with the drawn line's unit tangent there and `along` = how far
 *  that point is from P measured toward the side road's body (negative = beyond P). null when the drawn line passes (nearly) through P: every straight case.
 *  `tight` (constraint #91): the through road has almost no STRAIGHT run here; if that is because P is on a long gentle curve it has all the room in the world, and the
 *  corners must not shrink to nothing for want of a straight edge (they are rounded on the curve itself, roadCorners.js). */
export function drawnTeeNode(G, P, sideDir, settings, sharpAt, tight = false) {
  const L0 = Math.hypot(sideDir.x, sideDir.y);
  if (!(L0 > 1e-6)) return null;
  const u = { x: sideDir.x / L0, y: sideDir.y / L0 };
  const dense = roadDenseCenterline(G, settings, sharpAt);
  if (!Array.isArray(dense) || dense.length < 2) return null;
  let nearest = Infinity;
  for (let i = 0; i + 1 < dense.length; i++) {
    const a = dense[i], b = dense[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    if (!(l2 > 1e-9)) continue;
    const t = Math.max(0, Math.min(1, ((P.x - a.x) * dx + (P.y - a.y) * dy) / l2));
    nearest = Math.min(nearest, Math.hypot(P.x - (a.x + dx * t), P.y - (a.y + dy * t)));
  }
  const back = smoothRun(dense, P, -1), fwd = smoothRun(dense, P, 1);
  if (!(nearest > 3) && !(tight && back.run >= CURVE_REACH_FT && fwd.run >= CURVE_REACH_FT && back.turn + fwd.turn < 0.8)) return null;   // a few feet off is an ordinary aisle fillet the junction already copes with; the boulevard arcs are tens of feet
  let best = null;
  for (let i = 0; i + 1 < dense.length; i++) {
    const a = dense[i], b = dense[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    const den = u.x * dy - u.y * dx;
    if (Math.abs(den) < 1e-9) continue;
    const s = ((a.x - P.x) * dy - (a.y - P.y) * dx) / den;     // along u from P
    const t = ((a.x - P.x) * u.y - (a.y - P.y) * u.x) / den;   // along a→b
    if (t < 0 || t > 1) continue;
    if (!best || Math.abs(s) < Math.abs(best.s)) { const l = Math.hypot(dx, dy); best = { s, node: { x: P.x + u.x * s, y: P.y + u.y * s }, t: { x: dx / l, y: dy / l } }; }
  }
  if (!best || Math.abs(best.s) > 150) return null;
  return { node: best.node, t: best.t, along: best.s, back: back.run, fwd: fwd.run };
}

export function teeJunctionsOf(els, settings) {
  const roads = (els || []).filter((x) => isCenterlineRoad(x) && !x.attachedTo);
  const out = [];
  const nodes = teeNodeIndicesOf(els);
  for (const S of roads) {
    for (const ei of [0, S.pts.length - 1]) {
      const P = S.pts[ei];
      const hit = teeTargetPointOf(roads, S, P);
      if (!hit) continue;
      const { G, gvi, pts: gPts } = hit;
      const sideRun = armStraightRun(S, ei, ei === 0 ? 1 : -1, settings, nodes.get(S.id));   // into the side road's body
      let sideDir = { x: sideRun.far.x - P.x, y: sideRun.far.y - P.y };
      /* 2026-12-22 (Goose Creek) — a tee landing inside a long ARC of the through road (a boulevard's 800 ft bends): the drawn line is no longer the stored
       * polyline there (up to ~40 ft off), so a junction built at the stored point missed the pavement's edges (no returns, no opening). Build it on the DRAWN
       * line instead: where the side road's own axis meets it, with the drawn line's tangent there. The side road keeps its own direction. */
      const Gel = gPts === G.pts ? G : { ...G, pts: gPts };
      // the node set is in REAL-vertex index space; a virtual splice at `gvi` shifts every real vertex from `gvi` on by one
      const gSharp = nodes.get(G.id) && gPts !== G.pts ? new Set([...nodes.get(G.id)].map((k) => (k >= gvi ? k + 1 : k))) : nodes.get(G.id);
      const backRun = armStraightRun(Gel, gvi, -1, settings, gSharp), fwdRun = armStraightRun(Gel, gvi, 1, settings, gSharp);
      const curved = drawnTeeNode(G, P, sideDir, settings, nodes.get(G.id), Math.min(backRun.dist, fwdRun.dist) < CURVE_REACH_FT);
      let a = backRun.far, b = fwdRun.far;
      let Pn = P, sideAvail = sideRun, backAvail = backRun, fwdAvail = fwdRun;
      if (curved) {
        Pn = curved.node;
        const L = CURVE_REACH_FT, sl = Math.hypot(sideDir.x, sideDir.y), cos = Math.abs(sideDir.x * curved.t.x + sideDir.y * curved.t.y) / sl, sin = Math.max(0.35, Math.sqrt(Math.max(0, 1 - cos * cos)));
        // a side road arriving on a slant puts its far corner well along the through road: its arc still needs its own length beyond that, where the road really has it
        const need = (roadOuterHalf(S) + roadOuterHalf(G) * cos) / sin + 30, reach = (run) => Math.max(L, Math.min(need, run));
        a = { x: Pn.x - curved.t.x * L, y: Pn.y - curved.t.y * L }; b = { x: Pn.x + curved.t.x * L, y: Pn.y + curved.t.y * L };
        backAvail = { dist: reach(curved.back), soft: reach(curved.back), far: a }; fwdAvail = { dist: reach(curved.fwd), soft: reach(curved.fwd), far: b };
        sideAvail = { ...sideRun, dist: Math.max(0, sideRun.dist - curved.along), soft: Math.max(0, sideRun.soft - curved.along) };
        sideDir = { x: sideRun.far.x - Pn.x, y: sideRun.far.y - Pn.y };
      }
      const din = { x: Pn.x - a.x, y: Pn.y - a.y }, dout = { x: b.x - Pn.x, y: b.y - Pn.y };  // through tangents at the vertex
      const li = Math.hypot(din.x, din.y) || 1, lo = Math.hypot(dout.x, dout.y) || 1;
      // The BISECTOR is kept ONLY for the frame the building clamp and the stripe cut work in — see
      // roadGeometry.js's nodeJunction header (B1011) for why the returns themselves are built per-arm.
      const throughDir = { x: din.x / li + dout.x / lo, y: din.y / li + dout.y / lo };
      const uT = { x: throughDir.x, y: throughDir.y };
      const uTl = Math.hypot(uT.x, uT.y) || 1; uT.x /= uTl; uT.y /= uTl;
      const nrmT = { x: -uT.y, y: uT.x };
      const openSign = Math.sign(sideDir.x * nrmT.x + sideDir.y * nrmT.y) || 1;
      const nOpenT = { x: nrmT.x * openSign, y: nrmT.y * openSign };
      const clsS = roadClassOf(settings, S.roadClass);
      const teeOverride = S.tee && S.tee.throughId === G.id ? S.tee : null;
      const R = teeOverride && teeOverride.returnR > 0 ? teeOverride.returnR : classReturnRadius(clsS);
      const flare = teeOverride && teeOverride.flare > 0 ? teeOverride.flare : 0;
      const teeObstacle = buildingRunLimit(els, Pn, uT, nOpenT, R);
      const halfG = roadOuterHalf(G), halfS = roadOuterHalf(S);
      const buildNode = (Rv, sideAv) => nodeJunction({
        // The through road's own corner at this node is FLATTENED (roadJunctionVerticesOf →
        // roadDenseCenterline's `sharpAt`) so its centerline passes through the node the branch is
        // welded to — the junction has to round that corner too, so `roundOwnCorner` is always on here.
        node: { x: Pn.x, y: Pn.y }, R: Rv, flatDeg: 178, roundOwnCorner: true,
        arms: [
          { dir: { x: a.x - Pn.x, y: a.y - Pn.y }, half: halfG, avail: Math.min(backAvail.dist, teeObstacle.neg), soft: Math.min(backAvail.soft, teeObstacle.neg), road: G.id, deep: halfG > 0.01 ? Math.min(halfG * 0.5, 12) : 0 },
          { dir: { x: b.x - Pn.x, y: b.y - Pn.y }, half: halfG, avail: Math.min(fwdAvail.dist, teeObstacle.pos), soft: Math.min(fwdAvail.soft, teeObstacle.pos), road: G.id, deep: halfG > 0.01 ? Math.min(halfG * 0.5, 12) : 0 },
          { dir: sideDir, half: halfS + Math.max(0, flare), avail: sideAv.dist, soft: sideAv.soft, road: S.id, deep: Math.max(1, Math.min(halfS * 0.5, 12)) },
        ],
      });
      let nj = buildNode(R, sideAvail);
      /* 2026-12-22 (Goose Creek) — the two corners of the side road's mouth must match. A slanted mouth puts the far corner out along the side road, so a bend a
       * little further on left that corner little straight run: it shrank toward square while the near one kept its full radius, and the result moved with
       * the control point. Each corner's fraction of what its width and angle call for (`R / ideal`) is compared:
       *   1. if they differ, let the side road's run reach past a MILD bend (the bend gives up the room);
       *   2. if they still differ (a sharp bend, or a point too close), scale the radius so BOTH corners take the same fraction — never one full, one square. */
      const sideSpread = (j) => {
        const f = j ? j.gaps.filter((g) => (g.a === 2 || g.b === 2) && g.ideal > 0).map((g) => g.R / g.ideal) : [];
        return f.length === 2 ? { lo: Math.min(...f), hi: Math.max(...f) } : null;
      };
      let sp = sideSpread(nj);
      if (nj && sp && sp.hi - sp.lo > 0.04) {
        const alt = buildNode(R, { ...sideAvail, dist: Math.max(sideAvail.dist, sideAvail.soft) });
        const sa = sideSpread(alt);
        if (sa && sa.hi - sa.lo < sp.hi - sp.lo) { nj = alt; sp = sa; }
        for (let it = 0, Rv = R; it < 6 && sp && sp.hi - sp.lo > 0.04; it++) {
          Rv *= Math.max(0.05, sp.lo / Math.max(sp.hi, 1e-6) < 0.05 ? 0.5 : sp.lo / sp.hi * 0.999);
          const eq = buildNode(Rv, nj === alt ? { ...sideAvail, dist: Math.max(sideAvail.dist, sideAvail.soft) } : sideAvail);
          const se = sideSpread(eq);
          if (!eq || !se) break;
          nj = eq; sp = se;
        }
      }
      if (!nj) continue;
      // The THROAT on the through road — the span its near curb stripe must be interrupted across — is
      // between the tangent points the two side-arm corners left on the two THROUGH arms.
      const sideGaps = nj.gaps.filter((g) => g.a === 2 || g.b === 2);
      const throughTangents = sideGaps.map((g) => (g.a === 2 ? g.tanB : g.tanA));
      const geom = {
        R: nj.R, wedges: nj.wedges, returns: nj.gaps.map((g) => g.arc), corners: nj.corners,
        throughTangents, nTee: nOpenT, gaps: nj.gaps,
        // NEW-1 (2026-10-15) — what `roadDeco.junctionMouthCuts` needs to end a road's band fills where the returns begin
        sideU: (() => { const L = Math.hypot(sideDir.x, sideDir.y) || 1; return { x: sideDir.x / L, y: sideDir.y / L }; })(), halfG, halfS,
        throatWidth: throughTangents.length === 2 ? Math.hypot(throughTangents[0].x - throughTangents[1].x, throughTangents[0].y - throughTangents[1].y) : 0,
      };
      out.push({ sideId: S.id, throughId: G.id, T: { x: Pn.x, y: Pn.y }, geom });
    }
  }
  return out;
}
