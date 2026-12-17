/* Dock-door wall marks — the drawn look of dock doors and dock-wall stairs.
 *
 * Owner picks: "A · Wall marks" (2026-12-16, constraint #70), then round 2 "A · Fine lines" (2026-12-17: the marks looked far too
 * long when zoomed out, "see how long they look when i zoom out, doesnt make sense"; artifact
 * https://claude.ai/artifact/U7MjJHNK8ZqzZGQS8utLTB). Every mark is drawn at TRUE SCALE — nothing is held at a minimum screen size
 * any more (the old `DOCK_SEAL_MIN_PX` floor is what turned a whole-site view into a heavy dashed band):
 *   - a door is a thin open BRACKET on the wall face (the dock seal drawn in pen), `BRACKET_FT` deep;
 *   - a stair runs STRAIGHT OUT from the wall (perpendicular to it): a small landing at the man door, then the flight down into
 *     the truck court; treads and a down arrow appear once close enough to read. Owner, 2026-12-17: the first cut ran the stair
 *     ALONG the wall, "and that's not how dock stairs on industrial buildings work because you would lose more space than you
 *     need to" — a perpendicular stair uses only its own width of wall (5 ft of the 12 ft door module), not the whole module;
 *   - FAR out (one door module < `DOCK_MARK_FAR_PX` across) the doors fold into ONE fine line along the wall that BREAKS at each
 *     stair, so the stair spacing still reads from the whole-site view.
 *
 * Pure geometry, in WALL coordinates: `u` = feet along the wall (the axis `dockDoorRun` measures door centres on), `v` = feet
 * OUTWARD from the wall face. The renderer maps (u, v) to the screen or the sheet; nothing here reads the view except the one
 * scalar `ppf`, which picks the tier.
 */

/** Near tier: stair treads and the down arrow appear, brackets draw at full weight, once one door module is this many px across. */
export const DOCK_MARK_DETAIL_PX = 14;
/** Far tier: below this many px per door module the doors fold into one fine line broken at each stair. */
export const DOCK_MARK_FAR_PX = 5;

const BRACKET_FT = 2.5;     // door bracket depth outside the wall (also the far line's offset)
const FAR_GAP_FT = 4;       // the far line stops this far either side of a stair centre
// A stair PERPENDICULAR to the wall, centred on its door slot (owner 2026-12-17): a 5 ft x 5 ft landing at the man door, then a
// 4 ft wide flight running 7 ft straight out (about 7 risers down from dock height). Wall used: the landing's 5 ft only.
// [u0, u1, v0, v1] relative to the stair centre.
export const DOCK_STAIR = { landing: [-2.5, 2.5, 0, 5], flight: [-2, 2, 5, 12], treads: 6 };
const STAIR = DOCK_STAIR;

/** "far" | "mid" | "near" for a door spacing (ft) at `ppf` px per foot. */
export function dockMarkTier(doorOC, ppf) {
  const mod = Math.max(2, Number(doorOC) || 12) * ppf;
  return mod >= DOCK_MARK_DETAIL_PX ? "near" : mod >= DOCK_MARK_FAR_PX ? "mid" : "far";
}

/**
 * @param {{doors:number[], stairs?:number[], doorWidth:number, doorOC:number}} run  door / stair centres along the wall (ft)
 * @param {number} ppf  px per foot of the surface being drawn (screen or sheet)
 * @returns {{ tier:string, detail:boolean, brackets:number[][][], line:number[][][], stairs:number[][][], treads:number[][][], arrows:number[][][] }}
 *   brackets / line / treads / arrows are open polylines, stairs closed outlines, each [[u, v], …] in wall feet
 */
export function dockMarkShapes(run, ppf) {
  const out = { tier: "far", detail: false, brackets: [], line: [], stairs: [], treads: [], arrows: [] };
  if (!run || !(ppf > 0)) return out;
  const leaf = Math.max(1, Number(run.doorWidth) || 9);
  const oc = Math.max(2, Number(run.doorOC) || 12);
  const doors = run.doors || [], stairs = [...(run.stairs || [])].sort((a, b) => a - b);
  if (!doors.length && !stairs.length) return out;
  const tier = dockMarkTier(oc, ppf);
  out.tier = tier;
  out.detail = tier === "near";
  if (tier === "far") {
    const all = [...doors, ...stairs];
    const u0 = Math.min(...all) - oc / 2, u1 = Math.max(...all) + oc / 2;
    let a = u0;
    for (const c of stairs) { if (c - FAR_GAP_FT > a) out.line.push([[a, BRACKET_FT], [c - FAR_GAP_FT, BRACKET_FT]]); a = c + FAR_GAP_FT; }
    if (u1 > a) out.line.push([[a, BRACKET_FT], [u1, BRACKET_FT]]);
    return out;
  }
  for (const c of doors) {
    const a = c - leaf / 2, b = c + leaf / 2;
    out.brackets.push([[a, 0], [a, BRACKET_FT], [b, BRACKET_FT], [b, 0]]);
  }
  const rect = (c, [u0, u1, v0, v1]) => [[c + u0, v0], [c + u1, v0], [c + u1, v1], [c + u0, v1]];
  for (const c of stairs) {
    out.stairs.push(rect(c, STAIR.landing), rect(c, STAIR.flight));
    if (tier !== "near") continue;
    const [f0, f1, v0, v1] = STAIR.flight, step = (v1 - v0) / STAIR.treads;
    for (let k = 1; k < STAIR.treads; k++) out.treads.push([[c + f0, v0 + k * step], [c + f1, v0 + k * step]]);
    // "down" arrow from the landing straight out along the flight
    out.arrows.push([[c, 2.5], [c, v1 - 1]], [[c - 1.2, v1 - 2.4], [c, v1 - 1], [c + 1.2, v1 - 2.4]]);
  }
  return out;
}
