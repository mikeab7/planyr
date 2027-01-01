/* Schedule version-history retention (B2671488).
 *
 * Keeps the newest `keep` snapshots of one history key and deletes the rest. The delete asks
 * for the rows it removed back (`.select("id")`): under RLS a blocked delete is NOT an error,
 * it just matches 0 rows, which is how retention silently never ran. Here a delete that
 * removed nothing while a row past the limit exists is reported (LOUD-FAILURE), once per key.
 * Pure of the page: takes the supabase client and a `report(kind, message, extra)` sink. */
export const KEEP_SNAPSHOTS = 120;

export async function pruneHistoryKey(sb, table, key, { keep = KEEP_SNAPSHOTS, report, warned } = {}) {
  const say = (kind, message, extra) => {
    const sig = kind + "|" + key;
    if (warned) { if (warned.has(sig)) return; warned.add(sig); }
    try { console.warn(message, extra || ""); } catch { /* console unavailable */ }
    try { report && report(kind, message, { key, ...(extra || {}) }); } catch { /* sink never throws into a save */ }
  };
  try {
    // The (keep+1)th-newest snapshot: it and everything older goes. None -> nothing to prune.
    const { data, error } = await sb.from(table).select("created_at").eq("key", key)
      .order("created_at", { ascending: false }).range(keep, keep);
    if (error) { say("history-prune-failed", "history prune could not list snapshots: " + (error.message || error), {}); return { ok: false, deleted: 0 }; }
    if (!data || !data.length) return { ok: true, deleted: 0 };
    const del = await sb.from(table).delete().eq("key", key).lte("created_at", data[0].created_at).select("id");
    if (del.error) { say("history-prune-failed", "history prune delete failed: " + (del.error.message || del.error), {}); return { ok: false, deleted: 0 }; }
    const deleted = Array.isArray(del.data) ? del.data.length : 0;
    if (deleted === 0) {
      say("history-prune-blocked", "history prune removed 0 rows although snapshots exist past the limit (delete blocked by RLS?)", { keep });
      return { ok: false, deleted: 0 };
    }
    return { ok: true, deleted };
  } catch (e) {
    say("history-prune-failed", "history prune threw: " + (e?.message || e), {});
    return { ok: false, deleted: 0 };
  }
}
