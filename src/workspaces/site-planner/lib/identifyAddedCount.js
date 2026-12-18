// A lot counts as "added this session" only while at least one of its parcels is still in the plan —
// Undo / a list delete / Redo move the plan without touching the session map, so the count is DERIVED.
export function countLiveAdded(addedMap, parcels) {
  const live = new Set((parcels || []).map((p) => p.id));
  let n = 0;
  for (const ids of addedMap.values()) if (ids.some((id) => live.has(id))) n++;
  return n;
}
