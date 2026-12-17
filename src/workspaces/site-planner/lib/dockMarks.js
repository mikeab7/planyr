/* Dock-door wall marks — the drawn look of dock doors and dock-wall stairs (owner pick "A · Wall marks", 2026-12-16, constraint #70).
 *
 * Broker and civil site plans draw a dock door as a short dark mark on the OUTSIDE of the wall (the dock seal), with two small
 * bumper blocks and a dashed overhead-door line inside the wall once you are close enough to read them; from far out the marks merge
 * into a dashed "door line" along the wall. The truck court in front is left blank (no striping — owner, 2026-12-16: "scratch that").
 * Each dock-wall exit stair (lib/dockStairs.js) takes a door slot and draws as a small landing with a flight down to the court.
 *
 * Pure geometry, in WALL coordinates: `u` = feet along the wall (the same axis `dockDoorRun` measures door centres on), `v` = feet
 * OUTWARD from the wall face (negative = inside the building). The renderer maps (u, v) to the screen or the sheet; nothing here
 * reads the view except the one scalar `ppf` that decides the detail tier and keeps the seal visible when 2 ft goes sub-pixel.
 */

/** Detail tier: bumpers, the overhead-door line and stair treads appear once one door module is this many px across. */
export const DOCK_MARK_DETAIL_PX = 16;
/** The seal is never thinner than this many px, so a door line stays visible at whole-site zoom. */
export const DOCK_SEAL_MIN_PX = 3;

const SEAL_FT = 2;          // dock seal / shelter depth outside the wall
const SEAL_LIP_FT = 0.5;    // the seal reaches this far past each jamb
const BUMPER_W_FT = 1.1, BUMPER_D_FT = 1.4;
const OVERHEAD_IN_FT = 1.5; // the overhead door's dashed line, inside the wall
const STAIR = { landingHalf: 3, landingD: 5, flightHalf: 2, flightD: 5, treads: 3 };

/**
 * @param {{doors:number[], stairs?:number[], doorWidth:number, doorOC:number}} run  door / stair centres along the wall (ft)
 * @param {number} ppf  px per foot of the surface being drawn (screen or sheet)
 * @returns {{ seals:number[][][], bumpers:number[][][], overhead:number[][][], stairs:number[][][], treads:number[][][], detail:boolean }}
 *   each entry a polygon / polyline as [[u, v], …] in wall feet
 */
export function dockMarkShapes(run, ppf) {
  const out = { seals: [], bumpers: [], overhead: [], stairs: [], treads: [], detail: false };
  if (!run || !(ppf > 0)) return out;
  const leaf = Math.max(1, Number(run.doorWidth) || 9);
  const oc = Math.max(2, Number(run.doorOC) || 12);
  const detail = oc * ppf >= DOCK_MARK_DETAIL_PX;
  out.detail = detail;
  const sealD = Math.max(SEAL_FT, DOCK_SEAL_MIN_PX / ppf);
  const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (const c of run.doors || []) {
    const a = c - leaf / 2, b = c + leaf / 2;
    out.seals.push(rect(a - SEAL_LIP_FT, b + SEAL_LIP_FT, 0, sealD));
    if (detail) {
      out.bumpers.push(rect(a - SEAL_LIP_FT, a - SEAL_LIP_FT + BUMPER_W_FT, sealD, sealD + BUMPER_D_FT));
      out.bumpers.push(rect(b + SEAL_LIP_FT - BUMPER_W_FT, b + SEAL_LIP_FT, sealD, sealD + BUMPER_D_FT));
      out.overhead.push([[a, -OVERHEAD_IN_FT], [b, -OVERHEAD_IN_FT]]);
    }
  }
  for (const c of run.stairs || []) {
    const L = STAIR.landingHalf, F = STAIR.flightHalf, d0 = STAIR.landingD, d1 = STAIR.landingD + STAIR.flightD;
    // one outline: the landing against the wall, then the narrower flight out to the court
    out.stairs.push([[c - L, 0], [c + L, 0], [c + L, d0], [c + F, d0], [c + F, d1], [c - F, d1], [c - F, d0], [c - L, d0]]);
    if (detail) for (let k = 1; k <= STAIR.treads; k++) {
      const v = d0 + (STAIR.flightD * k) / (STAIR.treads + 1);
      out.treads.push([[c - F, v], [c + F, v]]);
    }
  }
  return out;
}
