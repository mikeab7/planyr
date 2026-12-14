// Version History helpers (pure). Snapshots live in planar_history under TWO key shapes:
//   "hs-v1"          — a whole-account document (written before the 2026-09-22 authority flip)
//   "schedule:<id>"  — ONE schedule's project object (written since the flip)
// The dialog used to read only "hs-v1", so after the flip it showed nothing newer than 2026-09-22.

export const HISTORY_PAGE_SIZE = 50;

/** "schedule:12" -> "12"; anything else (whole-account rows) -> null. */
export function scheduleIdOfKey(key) {
  return typeof key === "string" && key.startsWith("schedule:") ? key.slice("schedule:".length) : null;
}

/** Newest first; ties broken by id (bigger = later). Pure, never mutates the input. */
export function sortNewestFirst(rows) {
  return [...(rows || [])].sort((a, b) => {
    const d = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    return d !== 0 ? d : Number(b.id) - Number(a.id);
  });
}

/** Append a freshly fetched page, dropping rows already held (by id), and keep newest-first. */
export function mergePage(existing, page) {
  const seen = new Set((existing || []).map((r) => r.id));
  return sortNewestFirst([...(existing || []), ...(page || []).filter((r) => !seen.has(r.id))]);
}

/** Turn a stored snapshot into the whole document restore/preview should apply.
 *  A per-schedule snapshot replaces ONLY that schedule inside the current document. */
export function docForSnapshot(row, snapshot, currentDoc) {
  const sid = scheduleIdOfKey(row && row.key);
  if (sid == null) return snapshot;
  const base = currentDoc && typeof currentDoc === "object" ? currentDoc : {};
  return { ...base, projects: { ...(base.projects || {}), [sid]: { ...snapshot, id: snapshot && snapshot.id != null ? snapshot.id : sid } } };
}

/** The project rows a preview lists: the whole document's, or the one schedule's. */
export function previewProjects(row, snapshot) {
  const sid = scheduleIdOfKey(row && row.key);
  if (sid == null) return Object.entries((snapshot && snapshot.projects) || {});
  return [[sid, snapshot]];
}
