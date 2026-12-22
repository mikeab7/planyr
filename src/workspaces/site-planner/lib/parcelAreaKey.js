/* parcelAreaKey — the part of the parcels the SITE-AREA math reads, as one comparable string. (Michael 2026-12-22: the
 * setback colour wheel "moves super slow".)
 *
 * ⛔ THE RULE. `overlappingParcelPairs` and `dissolvedParcelSqft` (and through them `siteMetrics`, which re-runs the
 * whole road-trim / parking-field geometry: Clipper booleans over every road and field) read exactly four things of a
 * parcel: its id, whether it is active, its outline and its save-and-except holes. A colour, a weight, a dash, a
 * label size, a name, an opacity change none of them, yet the memo was keyed on the `parcels` ARRAY, so every
 * input event of a colour wheel re-ran the plan's geometry (measured ~16 of 24 ms per event on the Goose Creek
 * fixture; far worse on a plan with big car lots). Key the memo on this string instead: same string, same answer.
 * Add a field here the moment the area math starts reading it. Pure, no React. */
export function parcelAreaKey(parcels) {
  const list = Array.isArray(parcels) ? parcels : [];
  return JSON.stringify(list.map((p) => (p ? [p.id, p.active !== false, p.points || null, p.exceptions || null] : null)));
}
