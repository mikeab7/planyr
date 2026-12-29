/* Dock-door wall marks — the drawn look of dock doors and dock-wall stairs.
 *
 * Owner picks: "A · Wall marks" (2026-12-16, constraint #70), then round 2 "A · Fine lines" (2026-12-17: the marks looked far too
 * long when zoomed out, "see how long they look when i zoom out, doesnt make sense"; artifact
 * https://claude.ai/artifact/U7MjJHNK8ZqzZGQS8utLTB). Every mark is drawn at TRUE SCALE — nothing is held at a minimum screen size
 * any more (the old `DOCK_SEAL_MIN_PX` floor is what turned a whole-site view into a heavy dashed band):
 *   - a door is a thin open BRACKET on the wall face (the dock seal drawn in pen), `BRACKET_FT` deep;
 *   - a stair is the one architects draw (owner, 2026-12-29: "reference whatever architectural drawings you have and just copy those
 *     dock stairs"; copied from Grand Port sheet A203): an L. A 5 ft deep landing at the wall runs past the man door to ONE SIDE, and
 *     the flight still runs STRAIGHT OUT from the wall (owner, 2026-12-17: never along it). Treads, then the door swing, handrails and
 *     bollards appear as they become big enough to read. NO ARROW, ever;
 *   - FAR out (one door module < `DOCK_MARK_FAR_PX` across) the doors fold into ONE fine line along the wall that BREAKS at each
 *     stair, so the stair spacing still reads from the whole-site view.
 *
 * Pure geometry, in WALL coordinates: `u` = feet along the wall (the axis `dockDoorRun` measures door centres on), `v` = feet
 * OUTWARD from the wall face. The renderer maps (u, v) to the screen or the sheet; nothing here reads the view except the one
 * scalar `ppf`, which picks the tier.
 */

/** Near tier: brackets draw at full weight, once one door module is this many px across. */
export const DOCK_MARK_DETAIL_PX = 14;
/** Far tier: below this many px per door module the doors fold into one fine line broken at each stair. */
export const DOCK_MARK_FAR_PX = 5;

/* ON PAPER (owner, 2026-12-22: "we're not showing doors on print"). The screen tiers above are calibrated to a monitor, and a whole-site
 * Letter sheet puts a door module at ~3 "px", so every door folded into the far line — a hairline lying on the building's own outline: the
 * doors read as missing. Paper resolves far finer than a monitor, so a sheet keeps one mark per door until a module is under `SHEET_FAR_PT`.
 * Two small floors keep them READABLE there: a mark stands at least `SHEET_DEPTH_PT` off the wall (true scale would sit inside the wall
 * line) and leaves at least `SHEET_GAP_PT` to the next door (or a long wall would print as one solid band). Both are inactive once the
 * scale is large enough, so a big sheet prints the true-scale marks unchanged. The SCREEN never uses them. */
export const SHEET_FAR_PT = 1.9;
export const SHEET_DEPTH_PT = 1.4;
export const SHEET_GAP_PT = 0.95;
const PT_PER_PX = 0.75;     // the sheet's label frame is in 96-per-inch px (exportLabelScale); 72 pt per inch
/** Feet a door mark stands off the wall on a sheet at `ppf`: its true depth, or the paper floor where that would hide in the wall line. */
export const sheetMarkDepthFt = (trueFt, ppf) => (ppf > 0 ? Math.max(trueFt, SHEET_DEPTH_PT / (ppf * PT_PER_PX)) : trueFt);

const BRACKET_FT = 2.5;     // door bracket depth outside the wall (also the far line's offset)
const FAR_GAP_FT = 4;       // the far line stops this far either side of a stair centre
/* The dock stair, in feet, scaled off the 1/8 in plan (300 dpi render) of Grand Port Logistics sheet A203 (Powers Brown, 2026-06-23, stairs S105 / S113 /
 * S121) and agreeing with the dimensioned detail on Mesa sheet A435-A: 5'-0" landing depth, 4'-0" clear flight, 6 treads @ 11" = 5'-6",
 * 11'-6" from the wall to the bottom riser. The piece is centred on the door slot it takes; the landing's spare side is toward -u, which is the
 * same compass side on both long walls, as on Grand Port's overall floor plan (A101). */
export const DOCK_STAIR = {
  width: 9.4, landing: 5, flight: 4.5,      // along the wall; out from the wall; along the wall
  riser0: 5.9, tread: 11 / 12, risers: 7,   // first riser line out from the wall, tread depth, riser lines
  rail: 0.3, railPast: 11 / 12,             // handrail inset from the flight's edge, and how far it runs past the last riser
  door: 3, jamb: 0.3,                       // man door leaf, hinge inset from the landing's end
  bollard: 14.4, bollardR: 0.25,            // bollards out from the wall, one at each edge of the flight
};
const STAIR_CLEAR_FT = 0.25;                // kept between the landing and a door, ramp or wall end beside it
/** How far a stair stands out from the wall (bottom riser), ft. */
export const DOCK_STAIR_OUT = DOCK_STAIR.riser0 + (DOCK_STAIR.risers - 1) * DOCK_STAIR.tread;

/** Smallest gap between tread lines worth drawing, and the size at which the door swing, handrails and bollards read (px per tread). */
const TREAD_MIN_PX = 2.6, FITTINGS_MIN_PX = 4.5, SHEET_TREAD_MIN_PX = 1.6, SHEET_FITTINGS_MIN_PX = 2.4;

/** Where one stair sits along the wall: [u0, u1], centred on its slot, narrowed or nudged only when a door, a ramp or the end of the run is
 *  closer than the full landing needs. Never narrower than the flight. */
function stairSpan(c, run, leaf) {
  let lo = -Infinity, hi = Infinity;
  const block = (a, b) => { if ((a + b) / 2 < c) lo = Math.max(lo, b); else hi = Math.min(hi, a); };
  for (const d of run.doors || []) block(d - leaf / 2, d + leaf / 2);
  for (const r of run.ramps || []) block(r.u0, r.u1);
  for (const o of run.stairs || []) if (o !== c) block(o < c ? -Infinity : (o + c) / 2, o < c ? (o + c) / 2 : Infinity);
  if (Number.isFinite(run.startF)) lo = Math.max(lo, run.startF);
  if (Number.isFinite(run.endF)) hi = Math.min(hi, run.endF);
  lo += STAIR_CLEAR_FT; hi -= STAIR_CLEAR_FT;
  const w = Math.max(DOCK_STAIR.flight, Math.min(DOCK_STAIR.width, hi - lo));
  const u0 = hi - lo < w ? c - w / 2 : Math.max(lo, Math.min(hi - w, c - w / 2));
  return [u0, u0 + w];
}

/** "far" | "mid" | "near" for a door spacing (ft) at `ppf` px per foot. `sheet` = a print (its own far floor, see above). */
export function dockMarkTier(doorOC, ppf, sheet = false) {
  const mod = Math.max(2, Number(doorOC) || 12) * ppf;
  return mod >= DOCK_MARK_DETAIL_PX ? "near" : mod >= (sheet ? SHEET_FAR_PT / PT_PER_PX : DOCK_MARK_FAR_PX) ? "mid" : "far";
}

/**
 * @param {{doors:number[], stairs?:number[], ramps?:{u0:number,u1:number}[], startF?:number, endF?:number, doorWidth:number, doorOC:number}} run
 *   door / stair centres along the wall (ft); `ramps` / `startF` / `endF` = what a stair's landing may not run into
 * @param {number} ppf  px per foot of the surface being drawn (screen or sheet)
 * @param {{sheet?:boolean}} [opts]  `sheet` = this is a print
 * @returns {{ tier:string, detail:boolean, brackets:number[][][], line:number[][][], stairs:number[][][], treads:number[][][], fittings:number[][][] }}
 *   each [[u, v], …] in wall feet. `stairs` are closed outlines (one L per stair); the rest are open polylines: `treads` = riser lines,
 *   `fittings` = door leaf and swing, handrails, bollards
 */
export function dockMarkShapes(run, ppf, { sheet = false } = {}) {
  const out = { tier: "far", detail: false, brackets: [], line: [], stairs: [], treads: [], fittings: [] };
  if (!run || !(ppf > 0)) return out;
  const oc = Math.max(2, Number(run.doorOC) || 12);
  const ftPerPt = 1 / (ppf * PT_PER_PX);
  const trueLeaf = Math.max(1, Number(run.doorWidth) || 9);
  const leaf = sheet ? Math.min(trueLeaf, Math.max(oc / 3, oc - SHEET_GAP_PT * ftPerPt)) : trueLeaf;
  const depth = sheet ? sheetMarkDepthFt(BRACKET_FT, ppf) : BRACKET_FT;
  const doors = run.doors || [], stairs = [...(run.stairs || [])].sort((a, b) => a - b);
  if (!doors.length && !stairs.length) return out;
  const tier = dockMarkTier(oc, ppf, sheet);
  out.tier = tier;
  out.detail = tier === "near";
  if (tier === "far") {
    const all = [...doors, ...stairs];
    const u0 = Math.min(...all) - oc / 2, u1 = Math.max(...all) + oc / 2;
    let a = u0;
    for (const c of stairs) { if (c - FAR_GAP_FT > a) out.line.push([[a, depth], [c - FAR_GAP_FT, depth]]); a = c + FAR_GAP_FT; }
    if (u1 > a) out.line.push([[a, depth], [u1, depth]]);
    return out;
  }
  for (const c of doors) {
    const a = c - leaf / 2, b = c + leaf / 2;
    out.brackets.push([[a, 0], [a, depth], [b, depth], [b, 0]]);
  }
  const S = DOCK_STAIR, treadPx = S.tread * ppf;
  const step = treadPx >= (sheet ? SHEET_TREAD_MIN_PX : TREAD_MIN_PX) ? 1 : treadPx * 2 >= (sheet ? SHEET_TREAD_MIN_PX : TREAD_MIN_PX) ? 2 : 0;
  const fittings = treadPx >= (sheet ? SHEET_FITTINGS_MIN_PX : FITTINGS_MIN_PX);
  for (const c of stairs) {
    const [u0, u1] = stairSpan(c, run, trueLeaf), f0 = u1 - S.flight, v1 = DOCK_STAIR_OUT;
    out.stairs.push(f0 - u0 > 0.5 ? [[u0, 0], [u1, 0], [u1, v1], [f0, v1], [f0, S.landing], [u0, S.landing]] : [[f0, 0], [u1, 0], [u1, v1], [f0, v1]]);
    if (step) for (let k = 0; k < S.risers - 1; k += step) out.treads.push([[f0, S.riser0 + k * S.tread], [u1, S.riser0 + k * S.tread]]);
    if (!fittings) continue;
    const h = u1 - S.jamb, arc = [];
    for (let i = 0; i <= 8; i++) { const t = (i / 8) * (Math.PI / 2); arc.push([h - S.door * Math.sin(t), S.door * Math.cos(t)]); }
    out.fittings.push([[h, 0], [h, S.door]], arc);
    for (const u of [f0 + S.rail, u1 - S.rail]) out.fittings.push([[u, S.landing], [u, v1 + S.railPast]]);
    for (const u of [f0, u1]) { const ring = []; for (let i = 0; i <= 12; i++) { const t = (i / 12) * 2 * Math.PI; ring.push([u + S.bollardR * Math.cos(t), S.bollard + S.bollardR * Math.sin(t)]); } out.fittings.push(ring); }
  }
  return out;
}
