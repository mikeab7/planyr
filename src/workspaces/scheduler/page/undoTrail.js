// Undo that reaches back through the SAVED versions of one schedule (the "schedule:<id>" rows the app already
// writes to planar_history on every save). The in-memory step list covers this visit; once it is empty, Undo
// walks these saved versions, newest first, so it still works after a reload and across devices.

export const TRAIL_DAYS = 7;
export const TRAIL_LIMIT = 200;
// Conflict artefacts, not states the person was ever looking at.
const SKIP_LABELS = new Set(["stale-block", "safety-block"]);

// Sorted-key JSON: the database stores snapshots as jsonb, which reorders keys, so two identical schedules
// stringify differently unless the keys are sorted first.
export function canon(v) {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

// Keep the rows inside the window and drop conflict artefacts; newest first.
export function trailRows(rows, now = Date.now()) {
  if (!Array.isArray(rows)) return [];
  const cutoff = now - TRAIL_DAYS * 86400000;
  return rows
    .filter(r => r && !SKIP_LABELS.has(r.label) && new Date(r.created_at).getTime() >= cutoff)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

// From `idx`, find the first saved version that differs from the current schedule. `fetchValue(row)` returns the
// snapshot JSON text (or null on a failed read). Returns { idx: nextIdx, parsed } | { idx, none: true } | { idx, failed: true }.
export async function nextDifferent(rows, idx, currentCanon, fetchValue) {
  let i = idx;
  while (i < rows.length) {
    const row = rows[i];
    const text = await fetchValue(row);
    if (text == null) return { idx: i, failed: true };
    let parsed;
    try { parsed = JSON.parse(text); } catch { i++; continue; }
    i++;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.tasks)) continue;
    if (canon(parsed) === currentCanon) continue;
    return { idx: i, parsed, row };
  }
  return { idx: i, none: true };
}
