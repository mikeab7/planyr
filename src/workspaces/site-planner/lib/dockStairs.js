/* Dock-wall exit stairs (owner, 2026-12-16): "we also need to account for like the stairs … about 1 every 100 feet. So we lose a
 * dock door every once in a while."
 *
 * A dock wall carries a man door with a stair down to the truck court at a regular spacing (Grand Port's civil set: about one
 * every 110 ft). The building code does not set that spacing (IBC 1017.2 / 1017.2.2 cap exit-access travel distance, 250 ft or
 * 400 ft for a one-story sprinklered S-1/F-1 with ≥ 24 ft clear); the ~100 ft spacing is the design habit, so it is a plan-wide
 * Standard (`settings.dockStairEvery`, feet, 0 = none).
 *
 * ONE answer for where the stairs go, read by the canvas, the panel door count, the yield count and the KMZ export (all through
 * `dockDoorRun` / the KMZ door run): each stair TAKES the door slot nearest its target, so the door count drops by one per stair.
 * Pure — no view, no DOM.
 */

export const DOCK_STAIR_EVERY_DEFAULT = 100;

/** The plan's stair spacing in feet (0 = no stairs). A missing / non-numeric value reads as the default, so a plan saved before
 *  this setting existed still gets stairs; an explicit 0 or a negative turns them off. */
export function dockStairEveryOf(settings) {
  const v = settings ? Number(settings.dockStairEvery) : NaN;
  if (!Number.isFinite(v)) return DOCK_STAIR_EVERY_DEFAULT;
  return v > 0 ? v : 0;
}

/**
 * Pick the door slots that become stairs on one dock-wall run.
 * `slots` = door centre offsets (ft, along the wall) as placed BEFORE anything else takes them; [startF, endF] = the run.
 * The run gets floor(length / every) stairs, their targets spread evenly ((k + ½) · length / n from the start, so none lands at a
 * corner, where the building already has exits); each takes the nearest slot not already taken. Returns the taken slots, sorted.
 */
export function pickDockStairs(slots, startF, endF, every) {
  const len = (Number(endF) || 0) - (Number(startF) || 0);
  if (!(every > 0) || !(len > 0) || !Array.isArray(slots) || !slots.length) return [];
  const n = Math.min(Math.floor(len / every + 1e-9), slots.length);
  if (n < 1) return [];
  const taken = new Set();
  for (let k = 0; k < n; k++) {
    const target = startF + ((k + 0.5) * len) / n;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < slots.length; i++) {
      if (taken.has(i)) continue;
      const d = Math.abs(slots[i] - target);
      if (d < bestD - 1e-9) { bestD = d; best = i; }
    }
    if (best >= 0) taken.add(best);
  }
  return [...taken].map((i) => slots[i]).sort((a, b) => a - b);
}

/** Split a run's slots into { doors, stairs }: the stairs are `pickDockStairs`' slots, the doors everything else. */
export function splitDockStairs(slots, startF, endF, every) {
  const stairs = pickDockStairs(slots, startF, endF, every);
  if (!stairs.length) return { doors: slots || [], stairs };
  const s = new Set(stairs);
  return { doors: slots.filter((c) => !s.has(c)), stairs };
}
