/* localStorage-backed key/value store.
 *
 * The original prototype was written for Claude's artifact `window.storage`
 * sandbox API (async list/get/set/delete). This shim keeps the exact same
 * surface so the component code is unchanged, but persists to the browser's
 * localStorage instead — so scenarios survive reloads on your own machine.
 *
 * Site records are persisted as the canonical Site Model (see lib/siteModel.js):
 * loadSite migrates on read, saveSite normalizes on write.
 */
import { PROJECT_RENAME_TEXT, isAuthExpiredError } from "./renameSyncNotice.js";
import * as planStore from "./planStore.js";
import { plainCopy } from "./planStore.js";
import { elsProven, recordElsProof } from "./elsProof.js";
import { createSiteModel, migrate, mergeSiteContent, contentCount, isBuilding, toMs, countJunkEntries,
  shareMirrorOf, withShareMirror, normRole } from "./siteModel.js";
import { cloudUpsert, cloudDelete, cloudDeleteGroup, cloudHardDelete, cloudRowsPresent, cloudPurgeManifest, cloudPurgeOnePlan, cloudRestore, cloudDeletedRows, cloudCheckDeleted, cloudList, clearSiteVersions, keepaliveCloudPush, fetchSiteForReconcile, refreshHeaderFromCloud } from "./cloudSync.js";
import { headerSlice } from "./headerMerge.js";
import { reconcileGroupNames, resolveNameFor, groupKeyOf, maxStampOf, nameAuthority, renameStamp } from "./projectName.js";
import { idbGet, idbPut, idbPutVerified, idbAvailable, idbDelete, idbDeleteByPrefix } from "./localDb.js";
import { idbKeysReleasableOnPlanDelete, idbKeysHeldByOtherPlans } from "./sharedAssetRefs.js";
import { reportClientEvent } from "../../../shared/telemetry/clientErrors.js";
import { buildPurgeEvent } from "./projectPurgeRecord.js";
import { DELETED_RETENTION_DAYS, wasProjectFreshlyMinted } from "../../../shared/projects/projectModel.js";
// B927105 — WHICH ACCOUNT the store is bound to is now a leaf module (activeUser.js) that a
// caller who only needs to read/set it (the shell, the project breadcrumb) can import WITHOUT
// pulling in the rest of this file's heavy siteModel/cloudSync graph. Re-exported here so every
// existing importer of storage.js (SitePlanner.jsx, SitePlannerApp.jsx, …) is unaffected.
import { setActiveUser, isCloudActive, activeUid, cloudSitesKey } from "./activeUser.js";

/* B2 audit item 3 — planStore.writeMap/writeOne RETURN false (they do not throw) when the device refuses a
 * write, and every `try { planStore.write…() } catch (_) {}` below swallowed that. Check the result and
 * report it (telemetry — never a silent no-op). These are cache stagings, so the user-visible banner is raised by
 * planStore.refuseWrite itself; this names WHICH seam lost the write. */
/** The refresh that follows a write failed: say so (telemetry) instead of swallowing it. */
export const reportPullFailed = (e) => reportClientEvent("cloud-read-failed", "post-write cloud pull failed", { error: (e && e.message) || "" });

function checkedDeviceWrite(label, fn) {
  let ok = false, err = "";
  try { ok = fn() !== false; } catch (e) { ok = false; err = (e && e.message) || "threw"; }
  if (!ok) reportClientEvent("device-write-refused", `${label}: the device refused a plan-cache write`, { seam: label, error: err });
  return ok;
}

export { setActiveUser, isCloudActive, activeUid };
const cloudKey = cloudSitesKey;

// B757 — DURABLE, per-user record-delete tombstones ({ id: ts }). The in-memory `recentlyDeleted`
// set below (B372) is per-tab and cleared on reload, and it only guards `saveSite` — it does NOT
// stop `pullCloud` → `mergePulledSites` from RE-ADDING a cloud row whose delete never landed
// (offline / transient failure). So a deliberately-deleted PLAN resurrects on the next reload or
// sign-in. These tombstones survive reload; on every pull they (a) SUPPRESS an owned cloud row that
// is still pending removal, and (b) drive a delete RETRY until the cloud confirms it's gone. A row
// whose cloud copy is genuinely NEWER than our delete (updatedAt > ts) means it was legitimately
// edited on another device AFTER we deleted here — the delete is stale, so we drop the tombstone and
// keep the row (cross-device safety). Only used signed-in (logged-out has no cloud to resurrect from).
const tombKey = (uid) => "planarfit:sites:deltomb:v1:" + uid;
const MAX_SITE_TOMBS = 300; // bound the list; an old tombstone whose row is long gone is harmless to drop
// NEW-1 — how long a durable tombstone is KEPT after the cloud confirms the row is gone. The old
// code pruned it the instant the cloud stopped listing the row, which disarmed the deleting client
// at exactly the wrong moment: a second client's heal-the-split re-push lands moments later, and
// with the tombstone already gone this client happily adopted the resurrected row. The window
// matches the 30-day Recently-deleted retention, so a tombstone outlives every path that could
// re-offer the row and only expires once the server has permanently purged it anyway.
export const SITE_TOMB_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
function readSiteTombs(uid) {
  if (!uid) return {};
  try { return JSON.parse(localStorage.getItem(tombKey(uid))) || {}; } catch (_) { return {}; }
}
function writeSiteTombs(uid, obj) {
  if (!uid) return;
  try {
    let entries = Object.entries(obj || {});
    if (entries.length > MAX_SITE_TOMBS) entries = entries.sort((a, b) => toMs(b[1]) - toMs(a[1])).slice(0, MAX_SITE_TOMBS);
    localStorage.setItem(tombKey(uid), JSON.stringify(Object.fromEntries(entries)));
  } catch (_) {}
}
export function recordSiteTombstone(uid, id, ts) {
  if (!uid || !id) return;
  const t = readSiteTombs(uid); t[id] = ts || Date.now(); writeSiteTombs(uid, t);
}
export function clearSiteTombstone(uid, id) {
  if (!uid || !id) return;
  const t = readSiteTombs(uid);
  if (id in t) { delete t[id]; writeSiteTombs(uid, t); }
}
export const _readSiteTombs = readSiteTombs; // test seam

// Session tombstone (per-tab): ids deleted in THIS tab. The bug it kills (B372): when you delete
// a site from the map, the planner that's still MOUNTED (hidden) for that site unmounts, and its
// persist-on-leave / beforeunload / debounced-autosave flush fires AFTER the delete — re-writing
// the row we just removed (it "reappears", and then pullCloud's heal-the-split re-pushes it to the
// cloud, so it survives a reload too). Every one of those resurrection paths funnels through
// saveSite, so we block at that single chokepoint: saveSite refuses to RE-CREATE a deleted,
// now-absent row. A normal edit-save (the record still exists) and a brand-new site (its id was
// never deleted) are unaffected. Module scope = naturally per-tab; cleared on reload (by then the
// delete has settled), or explicitly when a same-id record is deliberately re-created (re-import).
const recentlyDeleted = new Set();
export const _recentlyDeleted = recentlyDeleted; // test seam
export function clearRecentlyDeleted(id) {
  if (id == null) recentlyDeleted.clear(); else recentlyDeleted.delete(id);
  // A deliberate re-create / re-import of a same-id record cancels the durable tombstone too (B757),
  // so the resurrected-by-the-user record isn't suppressed on the next pull.
  if (activeUid() && id != null) clearSiteTombstone(activeUid(), id);
}
// Pure merge of the local cache with the cloud's records (exported for tests).
// CRITICAL (B124/B126 data-loss fix): build from the LOCAL cache first (so a site the
// cloud didn't return is PRESERVED, never dropped — B124), and reconcile a site present
// in BOTH copies with a CONTENT MERGE (mergeSiteContent), not whole-record newer-wins.
// The old newer-wins let a thinner copy silently erase a fuller one — a building added
// in one copy vanished when a copy with fewer buildings happened to be saved last (a
// stale tab, a second device, a hiccup mid-load). The union keeps every building present
// in EITHER copy; scalar/meta come from the newer side. (B126)
// `toPush` = ids the cloud is missing, has an OLDER copy of, or now has LESS content than
// the merged result — re-push so a building kept from the local side actually reaches the
// cloud instead of being stranded on one device.
// (Delete handling: mergeSiteContent now honors per-item tombstones (`deletedIds`, B276), so a
// deliberate delete that recorded a tombstone — e.g. removing a placed overlay — stays deleted
// across this merge instead of being resurrected. Collections not yet wired to record a tombstone
// keep the old recoverable "a delete can reappear once" trade-off; never silent data loss, and
// the local version history makes any surprise recoverable meanwhile — see BACKLOG B126/B276.)
// B460 — a stable content signature: the drawn collections (each sorted by id) + tombstones, as JSON.
// Two models with the SAME drawn work hash-equal even if their updatedAt differs, so the boot re-push
// (toPush) can fire on a real content change but NOT on a no-op re-open whose only difference is a
// fresher timestamp. Both sides are createSiteModel-normalized, so identical content → identical JSON.
const sigArr = (x) => (Array.isArray(x) ? x : []);
const sigById = (a, b) => String(a && a.id).localeCompare(String(b && b.id));
// B672 — a cloud row marked `elementsInRows` is a SLIM HEADER: its element collections live as
// site_elements rows (per-element sync), so comparing/merging its (empty) element arrays against a
// full local model would misread "in rows" as "deleted" and perma-re-push. For a slim row both the
// signature and the boot re-push compare HEADER content only (overlays/drawings — the collections
// still riding the blob); a full pre-cutover row keeps the original full-content compare, so the
// first post-cutover push (full local vs full cloud sig mismatch is fine either way) writes the slim
// header exactly once and the comparison converges.
function contentSig(m, headerOnly) {
  return JSON.stringify([
    ...(headerOnly ? [] : [
      sigArr(m && m.els).slice().sort(sigById),
      sigArr(m && m.markups).slice().sort(sigById),
      sigArr(m && m.measures).slice().sort(sigById),
      sigArr(m && m.callouts).slice().sort(sigById),
      sigArr(m && m.parcels).slice().sort(sigById),
      sigArr(m && m.deletedIds).slice().sort(),
    ]),
    sigArr(m && m.sheetOverlays).slice().sort(sigById),
    sigArr(m && m.parcelDrawings).slice().sort(sigById),
    // NEW-1 (Overlays redesign) — an overlay list's ARRAY ORDER is its draw order (lib/overlayOrder.js), so a
    // REORDER-ONLY change is a real content change. The id-sorted copies above cannot see it (a drag reorder
    // moves no field), which would let the boot re-push skip a reorder the cloud never received. Ids only:
    // cheap, and the fields themselves are already in the sorted copy.
    sigArr(m && m.sheetOverlays).map((o) => (o && o.id) ?? null),
  ]);
}
// NEW-1 — `opts` carries the server's view of deletion, which is what makes a delete stick across
// CLIENTS rather than just across reloads of the one browser that performed it:
//   serverDeleted — ids the cloud reports as soft-deleted (`sites.deleted_at`). These are dropped
//                   from the merged map and can never enter `toPush`, so "the cloud is missing this
//                   row" (heal it) stops being confused with "the cloud says this row is deleted"
//                   (honour it). Without this, client B — which never even opened the site — rebuilt
//                   the merged map from its LOCAL cache (the B124 never-drop-local-work guarantee),
//                   hit `!(id in cloudAt)`, and cloudUpsert'd the deleted row straight back.
//   healAbsent    — false when the deleted-id fetch FAILED. We then can't tell "never landed" from
//                   "deleted", so the cloud-absent half of heal-the-split is suspended for this pull
//                   (a fail-safe: nothing local is dropped, the heal just waits for the next pull).
//   now           — injectable clock for the tombstone grace window (tests).
//
// NEW-1 — DANGEROUS-MEANS-UNOBSERVABLE instrument (see /CLAUDE.md): a group's plan count silently
// diverging between "what the cloud fetch returned" and "what survived the merge" was previously
// unobservable anywhere in this app — a real report ("the DB has 5 plans, I see fewer") could only
// be chased by re-deriving the whole pipeline by hand. Pure per-group row-count comparison, called
// from mergePulledSites (below) and independently unit-testable. A SERVER-DELETED row is the only
// legitimate shrink (a soft-deleted plan is meant to disappear) and is excluded before comparing —
// anything else that shrinks a group's count is exactly the class of bug this exists to catch.
export function groupCountDivergence(cloudModels, mergedMap, serverDeletedIds) {
  const dead = new Set(serverDeletedIds || []);
  const cloudByGroup = new Map();
  for (const m of (cloudModels || [])) {
    if (!m || m.id == null || dead.has(m.id)) continue;
    const g = m.groupId || m.id;
    cloudByGroup.set(g, (cloudByGroup.get(g) || 0) + 1);
  }
  const mergedByGroup = new Map();
  for (const m of Object.values(mergedMap || {})) {
    const g = m && (m.groupId || m.id);
    if (g == null) continue;
    mergedByGroup.set(g, (mergedByGroup.get(g) || 0) + 1);
  }
  const out = [];
  for (const [g, cloudCount] of cloudByGroup) {
    const mergedCount = mergedByGroup.get(g) || 0;
    if (mergedCount < cloudCount) out.push({ groupId: g, cloudCount, mergedCount });
  }
  return out;
}
export function mergePulledSites(existing, cloudModels, selfUid, tombstones, opts) {
  const { serverDeleted, healAbsent = true, now = Date.now() } = opts || {};
  const serverDead = new Set(serverDeleted || []);
  const tombs = tombstones || {};
  const map = {};
  for (const rec of Object.values(existing || {})) { const n = createSiteModel(rec); if (n.id) map[n.id] = n; }
  const cloudAt = {};
  const cloudSig = {};
  const cloudSlim = {};
  const cloudIds = new Set();
  // NEW-1 — DANGEROUS-MEANS-UNOBSERVABLE instrument: `map` (below) is keyed by id, so two
  // DIFFERENT cloud rows that happen to carry the same id can only ever leave ONE survivor —
  // there is no way for this data shape to keep both. cloudSync.cloudList now corrects the
  // usual cause of that (a jsonb id that drifted from its own row's real primary key), but this
  // detector is the belt-and-suspenders net: if two rows in ONE pull still collide on id — from
  // that fix missing an edge case, a pre-migration DB, or a cause nobody has found yet — it is
  // named here rather than silently dropping a plan with no trace anywhere. Reported by the
  // caller (pullCloud), which is where telemetry side-effects belong; this stays pure.
  const seenThisPull = new Set();
  const idCollisions = [];
  for (const m of (cloudModels || [])) {
    const slim = !!(m && m.elementsInRows);
    const n = createSiteModel(m); if (!n.id) continue;
    if (seenThisPull.has(n.id)) idCollisions.push({ id: n.id, groupId: n.groupId }); else seenThisPull.add(n.id);
    cloudIds.add(n.id);
    cloudAt[n.id] = n.updatedAt || 0;
    cloudSlim[n.id] = slim;
    cloudSig[n.id] = contentSig(n, slim);
    const local = map[n.id];
    // Content-union — never drop drawn work. A slim row's empty element collections union to the
    // local side; its deletedIds are EXCLUDED from the union (element-deletion truth lives in the
    // site_elements tombstone rows now — a stale header tombstone must never drop an element the
    // rows have restored). A full pre-cutover row merges exactly as before.
    const forMerge = slim ? { ...n, deletedIds: [] } : n;
    /* NEW-2 — the SHARING POINTER IS RE-STAMPED FROM THE CLOUD COLUMN AFTER THE MERGE, because the
     * merge is exactly where it was being lost. `mergeSiteContent` resolves scalars by taking the
     * copy with the newer `updatedAt`, and B458's immediate mirror write makes the LOCAL copy newer
     * on any project that has been edited since its last push — so a stale local `teamId: null`
     * outvoted `sites.team_id` on every pull, and the share icon, the share menu's checked state and
     * TeamPanel's shared-projects count all went blank together. The column is the authority
     * (siteModel.js → SHARE_MIRROR_FIELDS), so it is copied, never voted on. A pre-migration row
     * reports no mirror and is left exactly as it was. */
    const merged = local ? mergeSiteContent(local, forMerge) : n;
    map[n.id] = withShareMirror(merged, shareMirrorOf(m));
  }
  // TEAM: only re-push rows THIS user owns. A teammate's shared row (ownerId set to someone else)
  // is read-through only — re-pushing it from your device would churn versions / risk a false
  // conflict on the real owner's edits. A row with no ownerId (legacy local-only) or no selfUid
  // (older callers / tests) is treated as ours, preserving the prior heal behavior.
  const mine = (m) => !selfUid || !m.ownerId || m.ownerId === selfUid;
  // B757 — honor durable record-delete tombstones so a deliberately-deleted PLAN can't resurrect via
  // the pull. For each pending-delete id:
  //   • cloud no longer has the row → the delete landed → prune the tombstone (tombClear).
  //   • cloud still has it, it's OURS, and it is NOT newer than our delete → the delete didn't land
  //     (offline / failed): SUPPRESS it (drop from the merge — never resurrect) and RETRY the delete.
  //   • cloud row is genuinely NEWER than our delete → a real later edit on another device: the delete
  //     is stale — keep the row and drop the tombstone (cross-device safety, mirrors the B18/B511 rule).
  //   • not ours (a teammate's shared row we can't delete) → let it show; drop the tombstone.
  // NEW-1 (hole 1) — the server's own tombstones outrank every local cache. A row the cloud reports
  // as soft-deleted is removed from the merge on EVERY client, whether or not that client has a
  // local tombstone for it, and a local tombstone is recorded (tombAdd) so this browser's `saveSite`
  // gate also refuses to re-create it from a still-mounted planner's late flush.
  const tombAdd = [];
  for (const id of serverDead) {
    if (id in map) { delete map[id]; if (!(id in tombs)) tombAdd.push(id); }
  }
  const deleteRetry = [];
  const tombClear = [];
  for (const id of Object.keys(tombs)) {
    if (cloudIds.has(id)) {
      const row = map[id];
      if (row && mine(row) && toMs(cloudAt[id]) <= toMs(tombs[id])) { delete map[id]; deleteRetry.push(id); }
      else tombClear.push(id); // a genuinely newer cross-device edit, or a teammate's row we can't delete
      continue;
    }
    // The cloud isn't listing it: it's server-tombstoned, hard-deleted (pre-migration DB), or was
    // never pushed. NEW-1 (hole 2): the old code cleared the tombstone right here — the instant the
    // cloud confirmed the removal — which is precisely when another client's re-push is still in
    // flight. Keep the tombstone through the grace window instead, and suppress our own stale cache
    // copy meanwhile, so even a pre-migration peer's resurrection gets re-killed rather than adopted.
    // (B124 is intact: a genuinely local-only, never-pushed site carries NO tombstone, so it isn't
    // in this loop at all and still heals.)
    delete map[id];
    if (now - toMs(tombs[id]) > SITE_TOMB_GRACE_MS) tombClear.push(id);
  }
  // B460 — re-push ONLY when the merge actually changed the cloud's CONTENT (an add/move/delete the
  // cloud lacks), or the row is cloud-absent. The old rule also re-pushed on a merely-newer updatedAt
  // — which B458's immediate mirror write makes routine (every edit advances the local timestamp while
  // the cloud push lags), so every reload re-pushed identical content, bumped `version`, and tripped a
  // SPURIOUS "changed in another session" conflict in any OTHER open tab. map[id] is the union (⊇ cloud),
  // so this can never push a thinner row; an identical re-open now pushes nothing (no version churn).
  const toPush = Object.keys(map).filter((id) =>
    mine(map[id]) && (!(id in cloudAt) ? healAbsent : contentSig(map[id], cloudSlim[id]) !== cloudSig[id]));
  // NEW-1 — the general form of the same instrument: not just "did two cloud rows collide on
  // id this pull" but "did any GROUP lose rows between what cloudList() fetched and what
  // actually survived into the merged map" — catching a cause the id-collision detector above
  // can't see (e.g. a LOCAL cache entry colliding with a cloud one under a shared id). See
  // groupCountDivergence's own comment for what counts as a legitimate shrink.
  const groupDivergence = groupCountDivergence(cloudModels, map, serverDead);
  return { map, toPush, deleteRetry, tombClear, tombAdd, idCollisions, groupDivergence };
}

// Pull the signed-in user's sites from the cloud into their local cache. Returns
// { ok, count, error }; on a failed fetch it returns { ok:false } WITHOUT touching the
// cache, so a transient/offline error can't wipe the user's last-known sites (B54). On
// success it MERGES (see mergePulledSites): local-only work is kept + re-pushed, never
// dropped (B124); cloud edits overlay newer-wins.
export async function pullCloud(uid) {
  let models;
  try {
    models = await cloudList(uid);
  } catch (e) {
    return { ok: false, count: 0, error: (e && e.message) || "couldn't reach the cloud" };
  }
  // NEW-1 — ask the cloud which rows it considers DELETED, not just which rows it still has. The
  // merge needs both: absence alone was read as "a push that didn't land" and re-pushed (the
  // cross-client resurrection). A failed fetch here is LOUD and fail-safe — heal-the-split's
  // cloud-absent half is suspended for this pull rather than risking a resurrection.
  let dead = { ok: true, supported: false, rows: [] };
  try { dead = await cloudDeletedRows(uid); } catch (e) { dead = { ok: false, supported: true, rows: [], error: (e && e.message) || "" }; }
  if (!dead.ok) reportClientEvent("cloud-read-failed", "deleted-id fetch failed (sites) — suppressing absent-row heal this pull", { error: dead.error || "" });
  let existing = {};
  /* B2236000 (round 6) — the local side of the merge is the list read's remembered MODEL of each plan (built once per stored text, from a private
   * copy), not a fresh private copy of every plan re-modelled from scratch: `mergePulledSites` re-creates both copies anyway, and on a model
   * whose element list is already proven clean that re-creation is cheap. The merge never mutates its inputs (it builds new objects). */
  try { for (const [id, rec] of Object.entries(planStore.readShared(cloudKey(uid)))) existing[id] = listModelOf(rec).model; } catch (_) { try { existing = planStore.readFresh(cloudKey(uid)); } catch (_2) {} }
  const { map, toPush, deleteRetry, tombClear, tombAdd, idCollisions, groupDivergence } = mergePulledSites(existing, models, uid, readSiteTombs(uid), {
    serverDeleted: dead.ok ? dead.rows.map((r) => r && r.id).filter(Boolean) : [],
    healAbsent: dead.ok,
  });
  // NEW-1 — LOUD-FAILURE: either of these means a plan the cloud fetch returned did NOT survive
  // into the local store the plan switcher reads from — the exact shape of "the database has N
  // plans, the app shows fewer." Report every occurrence by name (never just a count), so the
  // next time this is reported the divergence is a query against telemetry, not a re-investigation.
  for (const c of (idCollisions || []))
    reportClientEvent("cloud-id-collision", "two cloud rows shared one id in the same pull — the second overwrote the first in the merge", { id: c.id, groupId: c.groupId });
  for (const d of (groupDivergence || []))
    reportClientEvent("cloud-group-count-diverged", "a project's plan count shrank between the cloud fetch and the merged store", { groupId: d.groupId, cloudCount: d.cloudCount, mergedCount: d.mergedCount });
  checkedDeviceWrite("pull-merge-cache", () => planStore.writeMap(cloudKey(uid), map));
  // B1525088 (NEW-1) — a pull can rewrite names/statuses this device never wrote itself (another
  // device's edit landing here for the first time — restoreDeletedProject's own pull included), so
  // announce it on the same shared channel an identity-changing saveSite/delete already uses.
  notifySitesListChanged();
  // A row the SERVER says is deleted gets a local tombstone too, so this browser's saveSite gate
  // (and a still-mounted planner's late flush) can't re-create it before the next pull.
  for (const id of (tombAdd || [])) recordSiteTombstone(uid, id, Date.now());
  pruneMigratedLegacy(map); // B473 — free the ~MB of dead logged-out duplicates now safely in the cloud
  // B757 — prune tombstones the cloud has already honored (or a not-ours / newer-edit row), then
  // RETRY the cloud delete for a plan whose removal never landed, so a deliberate delete STICKS
  // instead of resurrecting on the next pull. Clear the tombstone only on a confirmed removal.
  for (const id of (tombClear || [])) clearSiteTombstone(uid, id);
  // NEW-1 — a confirmed removal no longer clears the tombstone: it now expires on the grace window
  // in mergePulledSites, so this client stays armed against another client's late re-push.
  // NEW-1 audit: these two are LAZY-RETRY writes, not one-shot user actions — a failure here is
  // retried automatically on the next pull/save, so it is deliberately left non-blocking rather
  // than banner'd (a banner for every background retry would be noise). Telemetry only, so a
  // recurring failure is still visible rather than perfectly silent.
  for (const id of (deleteRetry || [])) cloudDelete(uid, id).catch((e) => reportClientEvent("cloud-write-failed", "delete-retry didn't land (retried on next pull)", { id, error: (e && e.message) || "" }));
  // Heal the split: re-push anything the cloud is missing / older on, so a push that didn't
  // land doesn't strand work on this device (fire-and-forget; the next autosave would too).
  for (const id of toPush) cloudUpsert(uid, map[id]).catch((e) => reportClientEvent("cloud-write-failed", "split-heal push didn't land (retried on next pull/save)", { id, error: (e && e.message) || "" }));
  // NEW-3 — the pull is exactly when a group can arrive split (a plan this device has never seen
  // showing up still carrying a pre-rename name), so converge it here as well as at boot.
  // Idempotent: a coherent store writes and pushes nothing.
  try { repairSplitProjectNames(); } catch (_) {}
  return { ok: true, count: models.length };
}
export function clearCloudCache(uid) { try { if (uid) planStore.clearStore(cloudKey(uid)); } catch (_) {} }
// B473 — the logged-out store (planarfit:sites:v1) is dead weight once signed in: every id there that
// is ALSO in the signed-in cloud cache is a pure duplicate crowding the ~5MB localStorage cap (the very
// pressure that made writeSites fail → new-site data loss). Drop ONLY ids confirmed present in the cloud
// map; an un-migrated legacy site (not in the cloud) is KEPT untouched. Runs after a SUCCESSFUL pullCloud
// (the cloud copy is authoritative). Never throws.
export function pruneMigratedLegacy(cloudMap) {
  try {
    if (!cloudMap) return;
    const legacy = planStore.readFresh(SITES_KEY);
    if (!Object.keys(legacy).length) return;
    let dropped = 0;
    // B511: prune a migrated legacy site ONLY when the cloud copy is same-or-newer than the
    // on-device copy. Pruning by id-exists alone silently dropped a NEWER logged-out edit
    // (edit while signed out → sign back in → the older cloud row exists → the newer local
    // work was deleted before the migration modal could ever surface it). Mirror the inverse
    // of pendingLegacyCount's predicate so reclaimed duplicates still get cleaned up.
    for (const id of Object.keys(legacy)) {
      if (cloudMap[id] && toMs(cloudMap[id].updatedAt) >= toMs(legacy[id] && legacy[id].updatedAt)) { delete legacy[id]; dropped++; } // B559: type-safe ts compare (ISO string vs ms)
    }
    if (dropped) checkedDeviceWrite("legacy-prune", () => planStore.writeMap(SITES_KEY, legacy));
  } catch (_) {}
}

// Read the on-device (logged-out / "legacy") store DIRECTLY, regardless of who's
// signed in. Read-only. Used to surface "you have sites saved on this device that
// aren't in your account yet" and to copy them up. Normalized Site Models, newest
// first. (The signed-in store is the per-user cloud cache; these two never auto-merge,
// which is why local-only work can look "missing" once you sign in.)
export function legacySitesList() {
  let obj = {};
  try { obj = planStore.readFresh(SITES_KEY); } catch (_) {}
  return Object.values(obj).map(migrate).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

// One-time, NON-DESTRUCTIVE consolidation: copy every on-device (legacy) site into the
// signed-in user's cloud store (local cache + Supabase). The originals are KEPT in the
// legacy store — nothing is moved or deleted — so a partial failure can never lose work.
// A site already in the cloud is overwritten only when the local copy is strictly newer
// (the same newer-wins rule pullCloud uses). Each site is staged into the cloud cache so
// it shows immediately; a failed push is reported (count) and re-pushes on the next edit.
// Returns { copied, skipped, failed }.
export async function importLegacyIntoCloud(uid) {
  if (!uid) return { copied: 0, skipped: 0, failed: 0, error: "not signed in" };
  let legacy = {};
  try { legacy = planStore.readFresh(SITES_KEY); } catch (_) {}
  const ids = Object.keys(legacy);
  if (!ids.length) return { copied: 0, skipped: 0, failed: 0 };
  let cloud = {};
  try { cloud = planStore.readFresh(cloudKey(uid)); } catch (_) {}
  let copied = 0, skipped = 0, failed = 0;
  for (const id of ids) {
    const local = createSiteModel(legacy[id]);
    if (!local.id) { skipped++; continue; }
    const existing = cloud[local.id];
    if (existing && toMs(existing.updatedAt) >= toMs(local.updatedAt)) { skipped++; continue; } // cloud already same/newer (B562: toMs so an ISO-string updatedAt can't NaN the compare and copy an older local over a newer cloud)
    cloud[local.id] = local;                  // stage into the cloud cache so it's visible right away
    const r = await cloudUpsert(uid, local);  // and persist to Supabase
    if (r && r.ok) copied++; else failed++;   // failed pushes stay cached and re-push on the next edit
  }
  checkedDeviceWrite("legacy-import-cache", () => planStore.writeMap(cloudKey(uid), cloud));
  return { copied, skipped, failed };
}

// How many on-device (legacy) sites are NOT yet represented in the signed-in user's
// cloud cache — i.e. would be brought in by importLegacyIntoCloud. 0 when logged out.
export function pendingLegacyCount(uid) {
  if (!uid) return 0;
  // B552: delegate to pendingLegacySites so the COUNT can't disagree with the LIST or with what
  // importLegacyIntoCloud actually copies. The old raw-key loop counted records with a missing/
  // falsy normalized id (which import skips), so the badge could read "3 pending" while only 2
  // imported (the B128 symptom). pendingLegacySites already normalizes (migrate) + drops !id.
  return pendingLegacySites(uid).length;
}

// Returns the list of on-device (legacy) sites that are not yet in (or are newer than)
// the signed-in user's cloud cache — the set pendingLegacyCount counts.
export function pendingLegacySites(uid) {
  if (!uid) return legacySitesList();
  let legacy = {}, cloud = {};
  try { legacy = planStore.readFresh(SITES_KEY); } catch (_) {}
  try { cloud = planStore.readShared(cloudKey(uid)); } catch (_) {}
  return Object.values(legacy)
    .map(migrate)
    .filter((rec) => {
      if (!rec.id) return false;
      const cur = cloud[rec.id];
      return !cur || (cur.updatedAt || 0) < (rec.updatedAt || 0);
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

// localStorage is the INTENTIONAL PRIMARY store. When signed in, active store =
// planarfit:sites:cloud:<uid> (local cache pulled from Supabase on login). Supabase is
// a fire-and-forget mirror — not a fallback, not a gate. Writing always succeeds locally
// first; the cloud write follows asynchronously. The "legacy" store (planarfit:sites:v1)
// is the pre-login store; the migration flow bridges it to the cloud cache.

// Stage a legacy site into the signed-in user's cloud cache WITHOUT pushing to Supabase.
// Used when the user clicks "Open" in the migration modal so the planner can load the
// site normally. The user then decides (Save = push; Discard = remove from both stores).
// Non-destructive: the original legacy copy is kept.
export function stageLegacySite(uid, siteId) {
  if (!uid || !siteId) return null;
  let legacy = {};
  try { legacy = planStore.readShared(SITES_KEY); } catch (_) {}
  const rec = legacy[siteId];
  if (!rec) return null;
  const local = createSiteModel(plainCopy(rec));
  if (!local.id) return null;
  recentlyDeleted.delete(local.id); // a deliberate re-create lifts the delete tombstone (B372)
  checkedDeviceWrite("legacy-adopt-cache", () => planStore.writeOne(cloudKey(uid), local.id, local));
  return local;
}

// Remove a site from both the legacy store and the signed-in user's cloud cache.
// Used for an explicit Discard in the migration flow — the user wants to erase this
// on-device copy entirely, not save it to their account.
export function discardLegacySite(uid, siteId) {
  try { planStore.removeOne(SITES_KEY, siteId); } catch (_) {}
  if (uid) { try { planStore.removeOne(cloudKey(uid), siteId); } catch (_) {} }
}

// True when a site has no meaningful content — nothing drawn, no parcels, no references
// (B848736 — a captured aerial is a bottom-pinned `sheetOverlays` record, not a separate field,
// so checking that array is what keeps an aerial-only plan from reading as empty).
// Used to decide whether to offer Save (nothing to keep) vs. only Discard.
export function isEmptySite(model) {
  if (!model) return true;
  return !(
    (model.parcels || []).length ||
    (model.els || []).length ||
    (model.markups || []).length ||
    (model.measures || []).length ||
    (model.sheetOverlays || []).length
  );
}

// Import a SINGLE legacy site into the cloud for uid. Non-destructive — original stays
// in the legacy store. Returns { ok } (same shape as cloudUpsert).
export async function importOneSiteToCloud(uid, siteId) {
  if (!uid || !siteId) return { ok: false, error: "missing args" };
  let legacy = {};
  try { legacy = planStore.readShared(SITES_KEY); } catch (_) {}
  const rec = legacy[siteId];
  if (!rec) return { ok: false, error: "not found" };
  const local = createSiteModel(plainCopy(rec));
  if (!local.id) return { ok: false, error: "invalid record" };
  recentlyDeleted.delete(local.id); // a deliberate re-create lifts the delete tombstone (B372)
  checkedDeviceWrite("legacy-import-one-cache", () => planStore.writeOne(cloudKey(uid), local.id, local)); // stage in cache so it shows immediately
  return cloudUpsert(uid, local);
}

// Push one site (by id) to the cloud; resolves { ok }. No-op (ok:true) when logged
// out, so the save badge can await it unconditionally.
export async function pushSiteToCloud(id) {
  if (!activeUid()) return { ok: true, skipped: true };
  const m = loadSite(id);
  if (!m) return { ok: false, error: "missing" };
  const r = await cloudUpsert(activeUid(), m);
  // B1953797 (H1) — the stale-CAS heal merged another writer's header changes into what it pushed.
  // The local mirror still holds the pre-merge header, and a mirror that disagrees with what the
  // server now holds would read as a LOCAL edit at the next push (silently undoing the adoption), so
  // patch it here. The caller (the planner) gets `r.adopted` to update its live canvas state.
  if (r && r.ok && r.adopted && r.merged) adoptHeaderIntoMirror(id, r.merged);
  // NEW-1 (2026-09-08) / A-B1953794 - refresh the Dashboard's cached plan thumbnail after every
  // successful save, INCLUDING `skipped` ones: cloudUpsert's header signature excludes elements,
  // so an element-only edit is reported skipped although the drawing changed. The refresher is
  // debounced and only writes when the rendered picture differs (siteThumbnail.js), so a no-op
  // save costs one cheap render. Fire-and-forget; failures are reported there (LOUD-FAILURE), never
  // added to the save's own latency. Dynamically imported to stay off storage.js's graph.
  if (r && r.ok) {
    import("./siteThumbnail.js").then(({ scheduleThumbnailRefresh }) => scheduleThumbnailRefresh(m))
      .catch((e) => reportClientEvent("thumbnail-refresh-failed", "thumbnail module failed to load", { id, error: (e && e.message) || String(e) }));
  }
  return r;
}

/* B1165441 (NEW-2/NEW-3, adversarial review of B1156864/PR 1424) — "Nothing in the app ever
 * creates a site for a comp; the migration was a snapshot, not a mechanism." The one-time backfill
 * (db/site_role_unify_backfill_20260905.sql) attached the three comps that existed the day it ran
 * and stopped there — every comp saved afterward with no site picked landed with `project_id: null`,
 * right back in the pre-migration state. This is the runtime mechanism: called whenever a comp is
 * saved with no owning site, it either attaches to an existing plausible site (NEW-3's dedupe — see
 * shared/comps/lib/compSiteMatch.js for the matching rule, the SAME 0.5mi radius the backfill used)
 * or mints a new "tracked" site from the comp's own title/location, exactly mirroring the backfill's
 * per-comp shape (role: "tracked", name: "Market record", site: the comp's title). The owner must
 * never have to create a site before recording a deal.
 *
 * Matching runs against loadSitesList() — EVERY role, not just "pursuit" — so a second deal on a
 * property that's currently only "tracked" (market intel from an earlier comp) attaches to that
 * same site instead of minting a duplicate (the Airtex Building A/B case NEW-3 names explicitly).
 *
 * ⛔ B1165441-HARDENING (NEW-3, adversarial review of PR 1431) — a failed background push used to
 * be swallowed and the function still handed back `{ groupId: id, created: true }` as though the
 * site were real everywhere. comps.project_id references public.sites(id) with a NOT DEFERRABLE
 * foreign key, so a comp insert naming a site that only exists in this browser's localStorage
 * fails at the DATABASE with a raw `comps_project_id_fkey` constraint violation — surfaced to the
 * owner verbatim, and (via insertComps' atomic multi-row VALUES list) capable of taking a whole
 * pasted batch down over ONE row's site. A site that didn't reach the cloud must never be handed
 * out as a project_id: on push failure this now returns `groupId: null` (mirroring the
 * pre-PR-1431 baseline — the comp saves unattached, fixable via the now-working Site dropdown once
 * the site itself syncs) rather than a promise the database can't keep. The local tracked-site row
 * is left in place either way (it still mirrors on the next edit/reload/autosave, same as every
 * other site write) so nothing already-typed is lost — only the COMP's link to it is withheld
 * until it's provably real.
 *
 * ⛔ A CANDIDATE FOURTH FIX WAS PROPOSED AND REJECTED, deliberately, for the record: pre-warming/
 * reconciling this device's site cache against the cloud before matching, on the premise that the
 * owner's cache was "missing 5 of his 63 real cloud sites." Re-measured with the correct RLS scope
 * (user_id/team_id — the SAME account this comp is being saved for): those 5 rows belong to a
 * DIFFERENT user_id and a different team_id — the original 63 was an un-scoped count against the
 * whole `public.sites` table (every account's data), not this account's own rows. His own
 * account's cache genuinely holds all 56 sites it should; there was no gap to reconcile. Do not
 * re-add a pull here on the strength of a bare row-count comparison against `public.sites` — any
 * count against it must be scoped to the caller's own `user_id`/`team_id` or it proves nothing.
 * (Also, separately: a reconcile here must never widen what this device's cache can hold beyond
 * this account's own RLS-scoped rows — pulling sites the signed-in user doesn't own would be a
 * cross-account leak into localStorage, not merely a correctness bug.)
 *
 * Returns { groupId, created, matched, matchedName?, matchedBy?, error? }. `groupId: null` with
 * `error` set means "couldn't resolve a site — save the comp unattached", never a thrown error;
 * `groupId` is what the caller writes into `comps.project_id`. */
export async function resolveOrCreateTrackedSiteForComp({ title, lat, lon, county } = {}) {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { groupId: null, created: false, matched: false };
  }
  const { findMatchingSite } = await import("../../../shared/comps/lib/compSiteMatch.js");
  const all = loadSitesList(); // every role, every stage — see the matching-scope note above
  const match = findMatchingSite({ lat, lon, title }, all);
  if (match) return { groupId: match.groupId, created: false, matched: true, matchedName: match.name, matchedBy: match.matchedBy };

  const id = "trk" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const name = (title && String(title).trim()) || "Tracked property";
  saveSite({ id, groupId: id, site: name, name: "Market record", role: "tracked", origin: { lat, lon }, county: county || null, els: [], measures: [], settings: {} });
  const r = await pushSiteToCloud(id).catch((e) => ({ ok: false, error: (e && e.message) || "" }));
  if (r && r.ok === false) {
    reportClientEvent("cloud-push-failed", "tracked site created for a comp didn't reach the cloud — comp will save unattached", { id });
    return { groupId: null, created: false, matched: false, error: "Couldn't create a site to attach this to — saved without one. Pick a site from the dropdown once you're back online." };
  }
  return { groupId: id, created: true, matched: false };
}

/* B1167712 (NEW-1, owner correction 2026-09-07) — the overlay counterpart of
 * resolveOrCreateTrackedSiteForComp, immediately above. A site plan is matched by a DIFFERENT
 * rule than a comp — shared/sitePlans/lib/overlaySiteMatch.js's findMatchingSiteForOverlay, whose
 * own header explains why compSiteMatch.js's comp-calibrated radius does not transfer to a
 * drawing that covers area — but it MINTS exactly the same way: a "tracked" (market-record) site
 * when nothing plausible matches, never leaving a placed plan with no home at all. Never sticks
 * silently: the SitePlansSection.jsx caller writes the returned `groupId` as `project_id` and
 * shows + lets the owner change/detach it on the plan itself, every time — see that module's
 * "Site" control and `site_link_declined` (site_plan_overlays_site_link.sql). */
export async function resolveOrCreateTrackedSiteForOverlay(overlay) {
  if (!overlay || typeof overlay.centerLat !== "number" || typeof overlay.centerLon !== "number" ||
      !Number.isFinite(overlay.centerLat) || !Number.isFinite(overlay.centerLon)) {
    return { groupId: null, created: false, matched: false };
  }
  const { findMatchingSiteForOverlay } = await import("../../../shared/sitePlans/lib/overlaySiteMatch.js");
  const all = loadSitesList(); // every role, every stage — same matching scope the comp path uses
  const match = findMatchingSiteForOverlay(overlay, all);
  if (match) return { groupId: match.groupId, created: false, matched: true, matchedName: match.name, matchedBy: match.matchedBy };

  const id = "trk" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const name = (overlay.docTitle && String(overlay.docTitle).trim()) || "Tracked property";
  saveSite({ id, groupId: id, site: name, name: "Market record", role: "tracked", origin: { lat: overlay.centerLat, lon: overlay.centerLon }, county: null, els: [], measures: [], settings: {} });
  const r = await pushSiteToCloud(id).catch((e) => ({ ok: false, error: (e && e.message) || "" }));
  if (r && r.ok === false) {
    reportClientEvent("cloud-push-failed", "tracked site created for a site plan didn't reach the cloud — plan will save unattached", { id });
    return { groupId: null, created: false, matched: false, error: "Couldn't create a site to attach this to — try again once you're back online." };
  }
  return { groupId: id, created: true, matched: false };
}

/* NEW-5 (adversarial review of PR 1431) — a "tracked" (market-record) site auto-minted for a comp
 * is otherwise permanent and invisible: it's filtered out of the Sites list by design (role !==
 * "pursuit"), so once its last comp is gone the only place it's still reachable at all is the comp
 * editor's own "(market record)" dropdown, listing a site that belongs to nothing. Paste ten
 * comps at ten new locations, delete them all, and ten permanent invisible sites remain.
 *
 * DECIDED: bin it at comp PURGE, never at an ordinary comp delete. A comp delete is soft and
 * restorable for 30 days (comps_soft_delete.sql) — binning the site the moment the comp is merely
 * deleted would leave a later Restore with nothing to reattach to, the same reasoning NEW-1 uses
 * to keep a binned SITE's project_id on its comps rather than detaching immediately. Only when the
 * comp is genuinely gone for good (CompsPanel.jsx's purgeForever, out of Recently deleted) is it
 * safe to also let its site go.
 *
 * Scoped deliberately tight, so this can never remove something the owner actually wants: the
 * site's role must STILL be "tracked" (flip it to "pursuit" — the same one-way door NEW-1's role
 * flip already offers — and it opts out of this by construction) and it must still be genuinely
 * EMPTY (nothing drawn — a market record that quietly grew into a real concept is never binned out
 * from under someone). The caller (purgeForever) is responsible for confirming no other LIVE comp
 * still references this site before calling this — this function does not re-check that itself,
 * since "the last comp" is a fact about the comps table, which this module deliberately does not
 * import (comps already imports storage.js one-way; the reverse would be a cycle).
 *
 * Best-effort tidy-up, not a correctness-critical path: reads the LOCAL cache (this device may
 * never have hydrated a tracked site created elsewhere, in which case this quietly no-ops rather
 * than reaching for a network read this module doesn't otherwise need). */
export async function binOrphanedTrackedSite(id) {
  if (!activeUid() || !id) return { ok: false, skipped: true };
  const m = loadSite(id);
  if (!m || normRole(m.role, null) !== "tracked" || !isEmptySite(m)) return { ok: false, skipped: true };
  return cloudDelete(activeUid(), id);
}

// NEW-1 (instant cross-tab sync) — the per-TAB header merge base, readable/advanceable by the open
// planner's same-browser fold (SitePlanner.jsx) so it can merge ANOTHER tab's header per leaf with the
// SAME mergeHeader the cloud refresh uses. `advanceHeaderBase` is the "I have now seen this header" step.
export function headerBaseOf(id) { return lastSeenHeader[id] || null; }
export function advanceHeaderBase(id, slice) { if (id && slice) lastSeenHeader[id] = slice; }
// B1953797 (H1) — write an adopted (merged) header slice into the local mirror. Only the governed
// header keys are touched; everything else in the stored record is left exactly as it is.
function adoptHeaderIntoMirror(id, slice) {
  try { saveSite({ id, ...slice }); } catch (e) { reportClientEvent("header-adopt-mirror-failed", "an adopted header could not be written to the on-device copy", { id, error: (e && e.message) || "" }); }
}
// B1953797 (H1) — the INBOUND path for plan-header state. Ask the cloud whether ANOTHER writer changed
// this plan's header (settings, origin, layerOverrides, layerAbove) since this tab last synced; if so,
// merge it against this tab's local copy per leaf and patch the mirror. Resolves the cloud result
// ({ ok, changed, adopted:[{path,value}], merged, dirty }) so the open planner can apply `adopted` to
// its live state. No-op (unchanged) logged out; never pushes.
export async function refreshPlanHeaderFromCloud(id) {
  if (!activeUid() || !id) return { ok: true, skipped: true, changed: false };
  const live = loadSite(id);
  if (!live) return { ok: false, error: "missing", changed: false };
  const r = await refreshHeaderFromCloud(activeUid(), id, live);
  if (r && r.ok && r.changed && r.merged) adoptHeaderIntoMirror(id, r.merged);
  return r;
}

// B473 — push a LIVE in-memory model to the cloud, NOT by id. Used when the on-device write FAILED
// (full localStorage): pushSiteToCloud→loadSite would re-read the failed store and ship a stale,
// pre-edit copy — losing the very edit in the cloud too. The cloud has no ~5MB cap, so pushing the
// live payload keeps the work safe in the account and a reload restores it. No-op logged out.
export async function pushModelToCloud(model) {
  if (!activeUid()) return { ok: true, skipped: true };
  if (!model || !model.id) return { ok: false, error: "missing" };
  return cloudUpsert(activeUid(), createSiteModel(model));
}
// B480 — refresh THIS site's cloud version token + fetch the latest copy so "Take over editing here" can
// reconcile a conflict IN PLACE (union the other session's content, then push at the fresh version) instead
// of reloading (which bounced to the map + re-entered the version race → the take-over loop). No-op (null)
// when logged out. Returns the cloud's stored model, or null.
export async function reconcileSiteFromCloud(id) {
  if (!activeUid() || !id) return null;
  return fetchSiteForReconcile(activeUid(), id);
}
// B556 — re-export so the planner can tell the thin-clobber baseline "this deliberately-restored
// (possibly thinner) content is authoritative" after an undo/redo/version-restore, so the next push
// isn't falsely rejected as a cross-session conflict. Per-tab + cloud-independent (safe logged out).
// Synchronous best-effort cloud push for a forced reload (B452): a guarded keepalive
// write that survives the navigation. Reads the freshly-saved local copy so the cloud
// gets the very latest. No-op when logged out. Returns true if a request was dispatched.
export function keepaliveFlushSite(id) {
  if (!activeUid() || !id) return false;
  const m = loadSite(id);
  if (!m) return false;
  return keepaliveCloudPush(activeUid(), m);
}
// Single-slot autosave of the live working canvas (separate from named scenarios).
export const AUTOSAVE_KEY = "planarfit:autosave:v1";

export function loadAutosave() {
  try {
    const v = localStorage.getItem(AUTOSAVE_KEY);
    return v ? JSON.parse(v) : null;
  } catch (_) {
    return null;
  }
}


/* ---- Local version history (automatic backups) ---------------------------
 * Every save snapshots the PRIOR stored version of a site into a small, local-only ring
 * buffer, so a bad/thin overwrite is always recoverable — the data-loss safety net
 * (B126). Snapshots are slimmed (big inline rasters dropped — geometry is what we
 * protect; images re-drop) and capped per site. Never pushed to the cloud. */
const HISTORY_KEY = "planarfit:sites:history:v1";
const HISTORY_PER_SITE = 15;
const isDataUrl = (s) => typeof s === "string" && s.startsWith("data:");
// Drop big inline image rasters from a record (keep placement + every bit of geometry); the rasters
// re-hydrate from cloud/Storage on load (strippedForCloud). Shared by the version ring AND the
// over-quota retry in writeSites (B473) — both must shed the SAME three raster homes (underlay /
// sheetOverlays / parcelDrawings) or a raster-bloated record fails to persist outright instead of
// degrading to "geometry survives on-device, rasters re-fetch".
function stripDataUrls(m) {
  let s = m;
  if (s.underlay && isDataUrl(s.underlay.src)) s = { ...s, underlay: { ...s.underlay, src: null, strippedForCloud: true } };
  if (Array.isArray(s.sheetOverlays) && s.sheetOverlays.some((o) => o && isDataUrl(o.src)))
    s = { ...s, sheetOverlays: s.sheetOverlays.map((o) => (o && isDataUrl(o.src) ? { ...o, src: null, strippedForCloud: true } : o)) };
  if (Array.isArray(s.parcelDrawings) && s.parcelDrawings.some((d) => d && isDataUrl(d.src)))
    s = { ...s, parcelDrawings: s.parcelDrawings.map((d) => (d && isDataUrl(d.src) ? { ...d, src: null, strippedForCloud: true } : d)) };
  return s;
}
// B474 — the version ring lives in an in-memory cache `historyMem` backed by IndexedDB (gigabytes, no
// ~5MB localStorage cap → undo depth is no longer byte-throttled and survives in a store that can't fill).
// `historyAll` is the synchronous source of truth: it seeds from localStorage on first access (so the very
// first snapshot is never empty — race-safe before async IndexedDB hydration), then initHistoryStore()
// merges in the fuller IndexedDB copy. It re-seeds if the localStorage instance itself changes (test
// isolation — beforeEach swaps the mock; in the real app the reference is stable so the ring persists for
// the session). All reads/writes stay synchronous; the IndexedDB write is fire-and-forget.
let historyMem = null;
let historyHydrated = false;
let historyLS = null; // the localStorage instance historyMem was seeded from (detects a test swap)
const historyAll = () => {
  const ls = (typeof localStorage !== "undefined") ? localStorage : null;
  if (!historyMem || historyLS !== ls) {
    historyLS = ls; historyHydrated = false;
    try { historyMem = JSON.parse(localStorage.getItem(HISTORY_KEY)) || {}; } catch (_) { historyMem = {}; }
  }
  return historyMem;
};
// Reset hook for tests that drive the IndexedDB path (mirrors `_recentlyDeleted`). Not used by the app.
export function _resetHistoryForTest() { historyMem = null; historyHydrated = false; historyLS = null; historyIdbFailed = false; pendingHistoryIdb = null; }
// B473 — bound the version ring by BYTES, not just HISTORY_PER_SITE, so it can't creep back to ~MB
// and crowd the ~5MB localStorage cap (the pressure that made saves fail). Thins uniformly (newest
// kept) by halving the per-site keep count until under budget; at most ~log2(15) re-serializes, and
// only when actually over budget.
const HISTORY_BYTE_BUDGET = 700 * 1024;
/* B2236000 (round 6) — EACH SNAPSHOT IS SERIALISED ONCE IN ITS LIFE. A snapshot object is never changed after it is made (`snapshotVersion`
 * builds a fresh one; the ring only re-orders and drops references), so its JSON text is remembered against it and the ring's text is built
 * by concatenation — byte-identical to `JSON.stringify` of the same plain data. Before, every snapshot write re-serialised the WHOLE ring
 * (an owner-sized ring is ~3.5 MB) once, and the localStorage byte cap re-serialised it again per halving step: ~280 ms at 2× CPU per
 * snapshot (a paste, a delete, any count change, and the save on leaving a page), measured on an owner-sized store. */
const snapJson = new WeakMap();
const snapText = (v) => {
  if (v && typeof v === "object") { let t = snapJson.get(v); if (t === undefined) { t = JSON.stringify(v); if (t !== undefined) snapJson.set(v, t); } return t; }
  return JSON.stringify(v);
};
export function historyRingJson(h, keep = Infinity) {
  const parts = [];
  for (const [id, list] of Object.entries(h || {})) {
    if (list === undefined || typeof list === "function") continue;
    if (!Array.isArray(list)) { parts.push(JSON.stringify(id) + ":" + JSON.stringify(list)); continue; }
    const l = keep === Infinity ? list : list.slice(0, keep);
    parts.push(JSON.stringify(id) + ":[" + l.map((x) => { const t = snapText(x); return t === undefined ? "null" : t; }).join(",") + "]");
  }
  return "{" + parts.join(",") + "}";
}
/* The ring's text as PARTS (each snapshot's remembered text), so a byte cap can be decided by arithmetic and only the text that is actually
 * written is ever assembled. `ringText(parts, keep)` === `historyRingJson(h, keep)`, byte for byte. */
function ringParts(h) {
  const out = [];
  for (const [id, list] of Object.entries(h || {})) {
    if (list === undefined || typeof list === "function") continue;
    const key = JSON.stringify(id) + ":";
    if (!Array.isArray(list)) { out.push({ key, fixed: JSON.stringify(list) }); continue; }
    out.push({ key, items: list.map((x) => { const t = snapText(x); return t === undefined ? "null" : t; }) });
  }
  return out;
}
function ringLen(parts, keep) {
  let n = 2 + Math.max(0, parts.length - 1);
  for (const p of parts) {
    n += p.key.length;
    if (p.fixed !== undefined) { n += p.fixed.length; continue; }
    const k = Math.min(keep, p.items.length);
    n += 2 + Math.max(0, k - 1);
    for (let i = 0; i < k; i++) n += p.items[i].length;
  }
  return n;
}
const ringText = (parts, keep) => "{" + parts.map((p) => p.key + (p.fixed !== undefined ? p.fixed : "[" + (keep >= p.items.length ? p.items : p.items.slice(0, keep)).join(",") + "]")).join(",") + "}";
/** The per-site keep count the localStorage mirror is cut to (Infinity = uncut). Same rule as before: halve from HISTORY_PER_SITE until the text fits. */
function historyKeepFor(parts) {
  let keep = HISTORY_PER_SITE, len = ringLen(parts, Infinity);
  if (len <= HISTORY_BYTE_BUDGET) return Infinity;
  while (keep > 1 && len > HISTORY_BYTE_BUDGET) { keep = Math.floor(keep / 2); len = ringLen(parts, keep); }
  return keep;
}
/* B2200385 — HISTORY LIVES IN INDEXEDDB ONLY, ON A DEVICE THAT NEEDS THE ROOM. The localStorage copy of the ring (up to HISTORY_BYTE_BUDGET, ~0.7M
 * characters) duplicates what IndexedDB already holds, and on a device already near the browser's cap it is the room the per-plan split needs.
 * `relocateHistoryToIdb` drops it ONLY after the IndexedDB copy is written, read back and compared entry for entry, and only then sets this flag
 * (a tiny localStorage key, so every tab and every reload agrees). While the flag is set AND IndexedDB is healthy the ring is not mirrored to
 * localStorage; the moment IndexedDB is unavailable or a write to it fails, the mirror resumes (the B126 net never has fewer copies than before).
 * Reverting to an older build is safe: it seeds from an empty localStorage ring and then merges the full ring out of the same IndexedDB key. */
const HISTORY_IDB_ONLY_KEY = "planarfit:sites:history:idbonly";
let historyIdbFailed = false;           // an IndexedDB write failed this page load → fall back to the localStorage mirror until a write succeeds
export const historyIdbOnly = () => { try { return localStorage.getItem(HISTORY_IDB_ONLY_KEY) === "1"; } catch (_) { return false; } };
const historyIdbOnlyActive = () => historyIdbOnly() && idbAvailable() && !historyIdbFailed;
function writeHistoryAll(h) {
  historyMem = h;                                   // in-memory ring = the synchronous source of truth (uncapped depth)
  if (historyIdbOnlyActive()) {
    /* No localStorage mirror. The durable copy is the (verified-on-failure) IndexedDB write; a snapshot taken before hydration waits for it
     * (flushHistoryIdb hydrates first, so the fuller stored ring is merged in before anything is written over it). Returns true only for
     * the claim that is true: the snapshot is in the in-memory ring and its IndexedDB write is queued — callers that GATE a destructive action
     * on a backup (Restore) use `backupNowVerified`, which waits for a committed, read-back copy. */
    queueHistoryIdbWrite();
    return true;
  }
  let lsOk = false;
  /* NEW-1 (B217540 ×2) / B2236000 (round 6) — each snapshot is serialised once in its life (`snapText`); the localStorage mirror's byte cap is
   * decided on lengths, and only the CAPPED text is assembled here, in the caller's task. The uncapped text for IndexedDB is assembled when it
   * is written, in an idle moment (`queueHistoryIdbWrite`). Same bytes in both stores as before. */
  const parts = ringParts(h);
  const keep = historyKeepFor(parts);   // localStorage keeps a BYTE-CAPPED mirror (the no-IndexedDB fallback)
  try { localStorage.setItem(HISTORY_KEY, ringText(parts, keep)); lsOk = true; }
  catch (_) { // over quota — keep only the newest few per site and retry
    try { localStorage.setItem(HISTORY_KEY, ringText(parts, Math.min(keep, 4))); lsOk = true; } catch (_2) {}
  }
  // Durable, UNCAPPED copy in IndexedDB — gated until hydration so a pre-hydration partial ring can't
  // clobber the fuller stored one (initHistoryStore merges, then persists). Fire-and-forget.
  if (historyHydrated && idbAvailable() && !historyIdbFailed) queueHistoryIdbWrite();
  // Return ONLY the synchronously-VERIFIED localStorage result (B474 review #14). The idb write above is
  // fire-and-forget — idbAvailable() means "the API exists", not "the write committed" — so counting it
  // here let backupNow() (the Restore safety gate) report a backup that may not exist when localStorage is
  // full AND the idb put silently fails, and Restore would then wipe the canvas with no real backup. In
  // the normal case the byte-capped localStorage write succeeds, so backupNow stays true; only a 100%-full
  // localStorage now returns false → Restore is blocked honestly rather than destroying work. (Durability
  // of the deep history is unchanged — it still lands in IndexedDB; this only governs what we CLAIM.)
  return lsOk;
}
/* B2236000 (round 6) — the durable IndexedDB copy is written in an IDLE moment, never inside the click that took the snapshot: `put` of an
 * owner-sized ring (~3.5 MB) clones it on the main thread (~40 ms at 2× CPU), and it was already fire-and-forget. Coalesced (only the newest
 * text is written), flushed at once on `pagehide` / tab hidden so a closing tab still writes it, and the synchronous, VERIFIED localStorage
 * mirror above is unchanged — it is what `backupNow` reports. */
let pendingHistoryIdb = null, historyIdbTimer = null, historyIdbHooked = false;
function flushHistoryIdb() {
  if (historyIdbTimer) { try { (typeof cancelIdleCallback === "function" && historyIdbTimer.idle) ? cancelIdleCallback(historyIdbTimer.id) : clearTimeout(historyIdbTimer.id); } catch (_) {} historyIdbTimer = null; }
  const due = pendingHistoryIdb; pendingHistoryIdb = null;
  if (due && historyMem && historyIdbOnly() && !historyHydrated) {           // idb-only before hydration: merge the stored ring FIRST, then write
    initHistoryStore().then(() => { pendingHistoryIdb = true; flushHistoryIdb(); });
    return;
  }
  if (due && historyMem) {
    const text = historyRingJson(historyMem);                                // the ring as it is NOW (coalesced: the newest state wins)
    if (!historyIdbOnly()) { idbPut(HISTORY_KEY, text); return; }
    idbPut(HISTORY_KEY, text).then((ok) => {
      if (ok) { historyIdbFailed = false; return; }
      historyIdbFailed = true;                                               // fall back to the localStorage mirror NOW, loudly
      reportClientEvent("history-idb-write-failed", "the version-history copy in IndexedDB could not be written — the localStorage mirror resumes", { ringChars: text.length });
      try { writeHistoryAll(historyMem); } catch (_) {}
    });
  }
}
function queueHistoryIdbWrite() {
  pendingHistoryIdb = true;
  if (!historyIdbHooked && typeof window !== "undefined") {
    historyIdbHooked = true;
    try { window.addEventListener("pagehide", flushHistoryIdb); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushHistoryIdb(); }); } catch (_) {}
  }
  if (historyIdbTimer) return;
  try {
    if (typeof requestIdleCallback === "function") { historyIdbTimer = { idle: true, id: requestIdleCallback(() => { historyIdbTimer = null; flushHistoryIdb(); }, { timeout: 2000 }) }; return; }
  } catch (_) {}
  historyIdbTimer = { idle: false, id: setTimeout(() => { historyIdbTimer = null; flushHistoryIdb(); }, 0) };
}
/** Tests: write any pending IndexedDB copy now. */
export function _flushHistoryIdbForTest() { flushHistoryIdb(); }
/* B2236000 (round 6) — after hydration, serialise every snapshot ONCE in idle slices (`snapText` remembers it), so the first snapshot taken
 * after a page load builds the ring's text by concatenation instead of serialising every snapshot read back from IndexedDB inside the click. */
function warmHistoryText(budgetMs = 8) {
  const all = []; for (const list of Object.values(historyMem || {})) for (const v of list || []) if (v && typeof v === "object") all.push(v);
  let i = 0;
  const step = (deadline) => {
    const t0 = Date.now();
    while (i < all.length) {
      snapText(all[i++]);
      if (deadline && typeof deadline.timeRemaining === "function" ? deadline.timeRemaining() < 1 : Date.now() - t0 > budgetMs) break;
    }
    if (i < all.length) schedule();
  };
  const schedule = () => { try { if (typeof requestIdleCallback === "function") { requestIdleCallback(step, { timeout: 3000 }); return; } } catch (_) {} setTimeout(step, 0); };
  if (all.length) schedule();
}
// Union two history maps per site by snapshot timestamp (`at`), newest-first, keep HISTORY_PER_SITE.
function mergeHistory(a, b) {
  const out = {};
  const ids = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const id of ids) {
    const seen = new Set(), list = [];
    for (const v of [...((a && a[id]) || []), ...((b && b[id]) || [])]) {
      if (!v || seen.has(v.at)) continue; seen.add(v.at); list.push(v);
    }
    list.sort((x, y) => (y.at || 0) - (x.at || 0));
    out[id] = list.slice(0, HISTORY_PER_SITE);
  }
  return out;
}
// B474 — hydrate the version ring from IndexedDB at boot (called once from SitePlannerApp). Merges the
// synchronous localStorage seed with the fuller IndexedDB copy, marks hydrated (so writes now persist to
// IndexedDB), and persists the merge — one-time migrating the localStorage ring into IndexedDB. Resolves
// even when IndexedDB is unavailable (then the ring just stays localStorage-backed = current behavior).
export async function initHistoryStore() {
  if (historyHydrated) return;
  historyAll(); // ensure mem is seeded from localStorage (sync)
  if (!idbAvailable()) { historyHydrated = true; return; }
  try {
    const raw = await idbGet(HISTORY_KEY);
    let fromIdb = {};
    if (raw) { try { fromIdb = JSON.parse(raw) || {}; } catch (_) {} }
    const seed = historyMem || {};
    historyMem = mergeHistory(seed, fromIdb);
    historyHydrated = true;
    /* B2236000 (round 6) — persist the merge ONLY when the localStorage seed brought something IndexedDB lacks. It used to re-serialise and
     * re-write the WHOLE ring on every page load (an owner-sized ring is ~3.5 MB: a parse, a stringify and a 3.5 MB put, ~190 ms at 2× CPU in
     * one task) although on every load after the first the merge is exactly what IndexedDB already holds. */
    if (raw == null || historySeedAddsTo(seed, fromIdb)) idbPut(HISTORY_KEY, historyRingJson(historyMem)); // persist merge + migrate localStorage → IndexedDB
    warmHistoryText();
  } catch (_) { historyHydrated = true; }
}
/** Does the localStorage seed hold a snapshot (an `at` per site) the IndexedDB ring lacks? Then the merge is new and must be persisted. Pure. */
export function historySeedAddsTo(seed, fromIdb) {
  for (const [id, list] of Object.entries(seed || {})) {
    const have = new Set(((fromIdb && fromIdb[id]) || []).map((v) => v && v.at));
    for (const v of list || []) if (v && !have.has(v.at)) return true;
  }
  return false;
}
/** B2236000 (round 6) — hydrate the ring OFF the boot path: after the page has gone quiet (an idle callback, with a ceiling), never at module
 *  load. Safe by the ring's own design: until hydration completes, writes go to the synchronous localStorage mirror only and IndexedDB is never
 *  written (`historyHydrated` gates it), and hydration UNIONS the two — the same race-safety a slow IndexedDB open always needed. A reader that
 *  needs the full ring NOW (the version-history panel) awaits `initHistoryStore()` itself. */
export function scheduleHistoryHydration({ timeoutMs = 8000 } = {}) {
  if (historyHydrated) return;
  const run = () => { initHistoryStore(); };
  try {
    if (typeof requestIdleCallback === "function") { requestIdleCallback(run, { timeout: timeoutMs }); return; }
  } catch (_) {}
  setTimeout(run, Math.min(timeoutMs, 3000));
}
// Shape signature — counts of each drawn collection. A content DROP always changes it
// (fewer items), so the pre-drop version is always captured; an identical-shape save
// (e.g. a pure move) is de-duped so the ring stays meaningful.
const sigOf = (m) => [m.els, m.markups, m.measures, m.callouts, m.parcels, m.sheetOverlays, m.parcelDrawings]
  .map((a) => (a && a.length) || 0).join("/");
const mainBuildingCount = (m) =>
  (Array.isArray(m.els) ? m.els : []).filter((e) => e && e.type === "building" && !e.attachedTo && !e.dogEar).length;
// Snapshot a version (the record about to be overwritten) into the ring buffer. Returns TRUE iff a
// snapshot was actually written to localStorage — so a caller (Restore, B467/NEW-4) can VERIFY the
// backup persisted instead of assuming it. `force` bypasses the same-shape dedup: a Restore can
// replace a state that shares its shape (collection counts) with the newest snapshot but differs in
// content, so the pre-restore backup must be taken even when sigOf matches.
export function snapshotVersion(model, { force = false } = {}) {
  if (!model || !model.id) return false;
  const m = createSiteModel(model);
  if (!contentCount(m)) return false; // never snapshot an empty record (contentCount includes sheetOverlays, so a folded aerial counts)
  const all = historyAll();
  const list = all[m.id] || [];
  const sig = sigOf(m);
  if (!force && list[0] && list[0].sig === sig) return false; // same shape as the newest snapshot → skip churn
  list.unshift({ at: m.updatedAt || Date.now(), sig, buildings: mainBuildingCount(m), name: m.name || null, site: m.site || null, model: stripDataUrls(m) });
  all[m.id] = list.slice(0, HISTORY_PER_SITE);
  return writeHistoryAll(all); // false only on a hard quota failure even after slimming
}
// B467/NEW-4 — force a backup of a site's CURRENT stored state and report whether it's safe to
// proceed with a Restore. Returns TRUE when there's nothing at risk (no record, or an empty one) OR
// when a backup snapshot actually persisted; FALSE only when real content exists AND the snapshot
// could NOT be written. Restore calls this BEFORE replacing the canvas so the dialog's "your current
// version is backed up too, so a restore can be undone" promise is verified, never silently broken.
export function backupNow(id) {
  if (!id) return false;
  const cur = loadSite(id);
  if (!cur) return true;                                  // nothing stored to overwrite
  if (!contentCount(cur)) return true;                    // current state is empty → nothing to protect
  return snapshotVersion(cur, { force: true }) === true;  // real content → require a persisted backup
}
// Human content summary of a snapshot for the version-history list (B456/NEW-8). Computed
// from the stored full model so it's correct even for OLD snapshots, and counts REAL
// buildings (isBuilding excludes only dog-ear sub-pieces) — the old label used
// mainBuildingCount, which ALSO excludes attached additions and so read a misleading
// "0 buildings" on plans whose buildings were all attached. Lists the other drawn
// collections too, so rows saved seconds apart are distinguishable. Pure; unit-tested.
export function summarizeVersion(model) {
  const m = createSiteModel(model || {});
  const buildings = (m.els || []).filter(isBuilding).length;
  const roads = (m.els || []).filter((e) => e && e.type === "road").length;
  const parts = [];
  if ((m.parcels || []).length) parts.push(`${m.parcels.length} parcel${m.parcels.length === 1 ? "" : "s"}`);
  if (roads) parts.push(`${roads} road${roads === 1 ? "" : "s"}`);
  parts.push(`${buildings} building${buildings === 1 ? "" : "s"}`);
  const notes = (m.measures || []).length + (m.markups || []).length + (m.callouts || []).length;
  if (notes) parts.push(`${notes} markup${notes === 1 ? "" : "s"}`);
  return { buildings, summary: parts.join(" · ") };
}
// Versions available to restore for a site (newest first). Each row carries a real content
// summary + true building count (B456/NEW-8), and adjacent rows that collapse to the same
// second AND the same shape are de-duped so the list isn't a wall of identical-looking rows.
export function listVersions(id) {
  const out = [];
  let lastKey = null;
  for (const v of (historyAll()[id] || [])) {
    const sec = Math.floor((v.at || 0) / 1000);
    const key = `${sec}|${v.sig}`;
    if (key === lastKey) continue; // same second + same shape as the row just above → drop the dupe
    lastKey = key;
    const { buildings, summary } = summarizeVersion(v.model);
    out.push({ at: v.at, buildings, summary, sig: v.sig });
  }
  return out;
}
// The full saved snapshot for one version (normalized Site Model), or null.
export function getVersion(id, at) {
  const v = (historyAll()[id] || []).find((x) => x.at === at);
  return v ? createSiteModel(v.model) : null;
}
export function clearHistory(id) { const all = historyAll(); if (id && id in all) { delete all[id]; writeHistoryAll(all); } }

/* ---- B2200385 — move the history ring's localStorage copy into IndexedDB, PROVEN, to make room for the per-plan split ---------------------------
 * Resolves { ok, freedChars, reason? }. Nothing is removed unless: IndexedDB is available · the merged ring (localStorage seed ∪ stored IndexedDB
 * copy) was WRITTEN, COMMITTED and READ BACK byte-for-byte · every snapshot the localStorage copy holds is present, identical, in the IndexedDB
 * copy (or has legitimately aged out of a full per-site list) · the idb-only flag was written. Any failure keeps the localStorage copy exactly as it
 * was and says why. */
export async function relocateHistoryToIdb() {
  const fail = (reason, extra) => { reportClientEvent("history-relocate-skipped", "the version-history copy in localStorage was kept (" + reason + ")", { reason, ...(extra || {}) }); return { ok: false, freedChars: 0, reason }; };
  if (!idbAvailable()) return fail("no-idb");
  let lsRaw = null; try { lsRaw = localStorage.getItem(HISTORY_KEY); } catch (_) { return fail("ls-unreadable"); }
  if (lsRaw == null) {                               // nothing duplicated to drop; make sure the mode is recorded only if IndexedDB can hold the ring
    return { ok: true, freedChars: 0, reason: "no-ls-copy" };
  }
  let lsRing; try { lsRing = JSON.parse(lsRaw) || {}; } catch (_) { return fail("ls-copy-unreadable"); }
  await initHistoryStore();
  if (!historyHydrated || historyIdbFailed) return fail("hydrate");
  try { const cur = await idbGet(HISTORY_KEY); if (cur) historyMem = mergeHistory(historyMem, JSON.parse(cur) || {}); }   // another tab may have added snapshots since hydration: never write over them
  catch (_) { return fail("idb-unparseable"); }
  const text = historyRingJson(historyMem);
  const w = await idbPutVerified(HISTORY_KEY, text);
  if (!w.ok) return fail("idb-" + w.reason);
  let stored; try { stored = JSON.parse(await idbGet(HISTORY_KEY)) || {}; } catch (_) { return fail("idb-unparseable"); }
  for (const [id, list] of Object.entries(lsRing)) {
    const there = Array.isArray(stored[id]) ? stored[id] : [];
    const byAt = new Map(there.map((v) => [v && v.at, v]));
    const oldest = there.length ? Math.min(...there.map((v) => (v && v.at) || 0)) : Infinity;
    for (const v of Array.isArray(list) ? list : []) {
      if (!v) continue;
      const twin = byAt.get(v.at);
      if (twin) { if (JSON.stringify(twin) !== JSON.stringify(v)) return fail("entry-differs", { id }); continue; }
      if (there.length >= HISTORY_PER_SITE && (v.at || 0) < oldest) continue;   // aged out of a full per-site list by newer snapshots — the ring's own cap
      return fail("entry-missing", { id });
    }
  }
  try { localStorage.setItem(HISTORY_IDB_ONLY_KEY, "1"); } catch (_) { return fail("flag-unwritable"); }
  try { localStorage.removeItem(HISTORY_KEY); } catch (_) { try { localStorage.removeItem(HISTORY_IDB_ONLY_KEY); } catch (_2) {} return fail("ls-remove"); }
  historyIdbFailed = false;
  return { ok: true, freedChars: HISTORY_KEY.length + lsRaw.length };
}
/** The Restore gate in a verified form: the backup is written to the durable store and READ BACK before it is claimed. Same answers as `backupNow`
 *  on a device that still mirrors the ring in localStorage; on an idb-only device it waits for the committed, compared copy (it never claims one
 *  it has not seen). */
export async function backupNowVerified(id) {
  if (!id) return false;
  if (!historyIdbOnly()) return backupNow(id);
  const cur = loadSite(id);
  if (!cur) return true;
  if (!contentCount(cur)) return true;
  if (!idbAvailable() || historyIdbFailed) return snapshotVersion(cur, { force: true }) === true;   // degraded: the localStorage mirror resumed
  await initHistoryStore();
  if (snapshotVersion(cur, { force: true }) !== true) return false;
  if (pendingHistoryIdb) { pendingHistoryIdb = null; if (historyIdbTimer) { try { (typeof cancelIdleCallback === "function" && historyIdbTimer.idle) ? cancelIdleCallback(historyIdbTimer.id) : clearTimeout(historyIdbTimer.id); } catch (_) {} historyIdbTimer = null; } }
  const text = historyRingJson(historyMem);
  const w = await idbPutVerified(HISTORY_KEY, text);
  if (w.ok) return true;
  historyIdbFailed = true;
  reportClientEvent("history-idb-write-failed", "the pre-restore backup could not be verified in IndexedDB — the localStorage mirror resumes", { reason: w.reason });
  try { return writeHistoryAll(historyMem) === true; } catch (_) { return false; }
}
/** planStore's make-room hook (B2200385): free localStorage that is PROVEN safe to free, in order, only as far as needed. Resolves { freedChars, steps }. */
export async function makeRoomForPlanStore({ base, reason, shortBy } = {}) {
  const steps = []; let freed = 0;
  /* B2200384 — FIRST: the whole-library entry, if one is still on the device and every plan in it verifies as its own entry. It is by far the biggest thing
   * that can be freed and the only one that is a duplicate of what the entries already hold. */
  if (base) {
    try { const r = planStore.retireLegacy(base); steps.push("legacy:" + r.reason + ":" + r.freedChars); freed += r.freedChars || 0; }
    catch (e) { steps.push("legacy:error"); }
  }
  if (freed >= (shortBy || 0) && freed > 0) {
    reportClientEvent("plan-store-room-made", "freed localStorage that is safely duplicated or re-fetchable, to make room for the per-plan move", { reason, shortByBefore: shortBy, freedChars: freed, enough: true, steps: steps.join(" · ") });
    return { freedChars: freed, steps };
  }
  const h = await relocateHistoryToIdb();
  steps.push("history:" + (h.ok ? "moved" : h.reason) + ":" + h.freedChars); freed += h.freedChars || 0;
  if (freed < (shortBy || 0)) {                       // still short → re-fetchable caches (rebuild source declared in the storage census)
    try {
      const { reclaimLocalStorage } = await import("../../../shared/storage/storageReclaim.js");
      const r = reclaimLocalStorage(localStorage, { limitBytes: Math.max(0, (shortBy || 0) - freed) });
      steps.push("mapdata:" + r.removedKeys + ":" + r.freedBytes); freed += r.freedBytes;
    } catch (e) { steps.push("mapdata:error"); }
  }
  reportClientEvent("plan-store-room-made", "freed localStorage that is safely duplicated or re-fetchable, to make room for the per-plan split", { reason, shortByBefore: shortBy, freedChars: freed, enough: freed >= (shortBy || 0), steps: steps.join(" · ") });
  return { freedChars: freed, steps };
}

export const storage = {
  async list(prefix = "") {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    return { keys };
  },
  async get(key) {
    const value = localStorage.getItem(key);
    return value == null ? null : { value };
  },
  async set(key, value) {
    localStorage.setItem(key, value);
    return { ok: true };
  },
  async delete(key) {
    localStorage.removeItem(key);
    return { ok: true };
  },
};

/* -------------------------------------------------------------------------
 * Multi-site store. Every record is one PLAN (a layout). Plans that share the
 * same physical location (parcel) are grouped into a SITE via `groupId`:
 *   - `site`    = the location name (shared across every plan in the group)
 *   - `name`    = the plan name (e.g. "Cross-dock + pond", "Single-load")
 *   - `groupId` = links every plan of one site together
 * Each record also carries a geographic `origin` (so the map can show it).
 *   plan = { id, groupId, site, name, origin:{lat,lon}|null, updatedAt,
 *            parcels, els, measures, settings, sheetOverlays }
 * ----------------------------------------------------------------------- */
const SITES_KEY = "planarfit:sites:v1"; // legacy / logged-out store
const CURRENT_KEY = "planarfit:currentSite:v1";
// Active store key: the per-user cloud cache when signed in, else the legacy store.
const sitesKey = () => (activeUid() ? cloudKey(activeUid()) : SITES_KEY);

function readSites() { return planStore.readFresh(sitesKey()); }   // B2165120: PRIVATE copies (a caller may mutate them); the hot paths use readSharedStore
// B474 — drop ONLY the rasters that are safely stashed in IndexedDB (have an `idbKey`), so the PERSISTED
// record shrinks off the ~5MB cap while staying recoverable (a reload re-hydrates from IndexedDB). A
// raster with no idbKey keeps its src (safe fallback). Mirrors stripDataUrls' three raster homes. NO-OP
// for records without idbKey (e.g. every existing test) → behavior unchanged there.
function dropIdbBackedSrc(m) {
  let s = m;
  if (s.underlay && s.underlay.idbKey && isDataUrl(s.underlay.src)) s = { ...s, underlay: { ...s.underlay, src: null } };
  if (Array.isArray(s.sheetOverlays) && s.sheetOverlays.some((o) => o && o.idbKey && isDataUrl(o.src)))
    s = { ...s, sheetOverlays: s.sheetOverlays.map((o) => (o && o.idbKey && isDataUrl(o.src) ? { ...o, src: null } : o)) };
  if (Array.isArray(s.parcelDrawings) && s.parcelDrawings.some((d) => d && d.idbKey && isDataUrl(d.src)))
    s = { ...s, parcelDrawings: s.parcelDrawings.map((d) => (d && d.idbKey && isDataUrl(d.src) ? { ...d, src: null } : d)) };
  return s;
}
/* ⛔ B2165120 — THE DEVICE STORE IS ONE ENTRY PER PLAN (lib/planStore.js; read its header first). Everything below is a thin façade
 * over it, keeping the names the rest of the app already calls:
 *   • `readSharedStore()`  — the plans as SHARED objects, READ-ONLY by contract (take `plainCopy` of a record you will change).
 *   • `siteExistsLocally`  — "is there a record for this id?" — one key lookup.
 *   • `readBackSite`       — the persistence verifier's read: the plan's REAL stored entry, parsed from disk.
 *   • `sitesWriteStamp` / `sitesWriteStillCurrent` — the settle tick's "the mirror already wrote exactly this" proof.
 *   • `writeSite(id, rec)` / `removeSite(id)` / `writeSites(map)` — persist one plan / drop one / make the store equal a map.
 * An edit writes the edited plan's entry and a ~60-byte index; the cost no longer follows the size of the library.
 * The B473/B592 verify-the-write contract is unchanged (and stronger: the read-back is the entry on disk, never a cache).
 * B217540's byte-exact whole-store snapshot still serves a store that could not be split (planStore "blob" mode). */
/** Does this device hold a record for `id`? Identical truthiness to `!!loadSite(id)`, without the parse and the heal. */
export function siteExistsLocally(id) { return planStore.has(sitesKey(), id); }
/** Why the device last refused to store plan `id` ({ reason: "quota" | <error name> | "unavailable", … }), or null. NEW-1 (2026-11-03). */
export function lastSaveRefusal(id) { return planStore.lastRefusal(id); }
/** Make room in this device's plan storage ONCE per page load (shared with the automatic attempt); `force` = an explicit user Retry. */
export function requestPlanStoreRoom({ force = false } = {}) { return planStore.requestRoom({ base: sitesKey(), reason: "quota", force }); }
/** The stored record for `id` as the persistence verifier needs it (its drawn collections). */
export function readBackSite(id) { return planStore.readBack(sitesKey(), id) || loadSite(id); }
function readSharedStore() { return planStore.readShared(sitesKey()); }
export function sitesWriteStamp() { return planStore.writeStamp(sitesKey()); }
export function sitesWriteStillCurrent(stamp) { return planStore.writeStillCurrent(sitesKey(), stamp); }
const writeSites = (map) => planStore.writeMap(sitesKey(), map);
const writeSite = (id, rec) => planStore.writeOne(sitesKey(), id, rec);
const removeSite = (id) => planStore.removeOne(sitesKey(), id);
/** A durable tombstone (signed-in stores) says this plan was deleted on this device — a legacy whole-library entry may never resurrect it (B2200384). */
function planStoreIsDeleted(base, id) {
  const pre = "planarfit:sites:cloud:";
  if (!base || !base.startsWith(pre)) return false;
  return id in readSiteTombs(base.slice(pre.length));
}
planStore.configure({
  makeRoom: (a) => makeRoomForPlanStore(a),
  isDeleted: planStoreIsDeleted,
  persistForm: dropIdbBackedSrc,
  slim: stripDataUrls,
  merge: (mine, theirs) => {
    /* LOUD-FAILURE: a foreign (older-build) write is the one way a torn assembly can still arrive from disk, and the merge below would heal it silently.
     * Read it through the same detector a plain load uses first, so the tear is REPORTED (assembly-tear-detected …) before the merge repairs it. */
    try { const w = bondedHealWatch(theirs && theirs.id); migrate(plainCopy(theirs), { onHeal: w.onHeal }); w.flush(); } catch (_) { /* telemetry never blocks the merge */ }
    return mergeSiteContent(createSiteModel(mine), theirs);
  },
  onForeignMerge: () => { notifySitesListChanged(); },
});

// One-time migration of the legacy single-slot autosave into a site record.
export function migrateOldAutosave() {
  if (Object.keys(readSharedStore()).length) return;
  const old = loadAutosave();
  if (old && ((old.parcels && old.parcels.length) || (old.els && old.els.length) || old.underlay)) {
    const id = "s" + Date.now().toString(36);
    const sites = { [id]: { id, name: "My site", origin: old.origin || null, parcels: old.parcels || [], els: old.els || [], measures: old.measures || [], settings: old.settings || {}, underlay: old.underlay || null, updatedAt: Date.now() } };
    if (writeSites(sites)) { setCurrentSiteId(id); try { localStorage.removeItem(AUTOSAVE_KEY); } catch (_) {} }
  }
}

// One-time migration: give every legacy record a site group. A pre-grouping
// record's `name` was the location, so it becomes the `site` and its layout is
// re-labelled "Plan 1". Idempotent — runs harmlessly once everything's grouped.
export function migrateSiteGroups() {
  if (!Object.values(readSharedStore()).some((s) => s && !s.groupId)) return;   // B2165120: the common case reads nothing mutable
  const sites = readSites();
  let changed = false;
  for (const [id, s] of Object.entries(sites)) {
    if (!s.groupId) {
      s.groupId = id;
      s.site = s.site || s.name || "Untitled site";
      s.name = "Plan 1";
      changed = true;
    }
  }
  if (changed) writeSites(sites);
}

// One-time: fold any legacy named scenarios (scenario:NAME keys) into Plans under
// a single "Imported scenarios" site, then clear the old keys.
export function migrateScenarios() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("scenario:")) keys.push(k); }
  if (!keys.length) return;
  const group = "simport" + Date.now().toString(36);
  keys.forEach((k, i) => {
    let d; try { d = JSON.parse(localStorage.getItem(k)); } catch (_) { d = null; }
    if (d) {
      const id = "s" + Date.now().toString(36) + i + Math.random().toString(36).slice(2, 5);
      saveSite({ id, groupId: group, site: "Imported scenarios", name: k.slice("scenario:".length) || `Scenario ${i + 1}`,
        origin: d.origin || null, parcels: d.parcels || [], els: d.els || [], measures: d.measures || [], callouts: d.callouts || [], markups: d.markups || [], settings: d.settings || {}, underlay: d.underlay || null });
    }
    localStorage.removeItem(k);
  });
}

// The site (location) a record belongs to, falling back to its own id/name for
// any record that predates grouping.
export const groupOf = (s) => (s && (s.groupId || s.id)) || null;
export const siteNameOf = (s) => (s && (s.site || s.name)) || "Untitled site";

/* ⛔ B2236000 (round 6) — THE LIST READ REMEMBERS EACH PLAN'S MODEL UNTIL THAT PLAN'S STORED COPY CHANGES.
 * Measured on an owner-sized device store (76 plans, 30 with their full drawing, ~1.6 MB): `loadSitesList()` took a private copy of
 * EVERY plan (`readFresh`) and ran the full Site Model + bonded heal over each, and a cold load calls it five times (the sites state,
 * the boot route's resume target twice, the sign-in refresh, the cloud-pull refresh) — ~1.4 s of the 2.6 s of stalls at 2× CPU, in
 * tasks of 200–600 ms. The owner's own Chrome read 1.5–2.2 s of stalls on a fresh load. The answer is a pure function of the record,
 * and the store already keeps ONE shared object per plan for as long as that plan's stored text is unchanged (planStore `loadPlans`;
 * blob mode: the byte-exact snapshot), so the model is cached against THAT object (a WeakMap — an edit, a cloud pull or another tab's
 * write gives the plan a new object, which simply misses).
 * What is NOT changed, deliberately: (1) every call still returns a FRESH ARRAY of FRESH top-level objects (a shallow copy per plan), so
 * `refreshSites()`'s fresh-array identity — which the route effect's retry-then-"missing" verdict re-runs on — and any caller that
 * assigns a field on a returned plan behave exactly as before; (2) the name-authority pass and the sort run on every call; (3) the model
 * is built from a PRIVATE copy of the stored record, so it never aliases the store's shared object. What a caller must NOT do (true of
 * every reader here already, audited: they read, or patch through `saveSite({ id, … })`) is mutate a plan's NESTED arrays/objects in
 * place — under test the cached models are deep-frozen so a caller that does fails loudly (`test/sitesListCache.test.js`). */
const listModelCache = new WeakMap();   // the store's shared record object → { model, junk }
const freezeListModels = () => { try { const pr = globalThis.process; return !!(pr && pr.env && (pr.env.VITEST || pr.env.PLANYR_FREEZE_LIST)); } catch (_) { return false; } };
function deepFreeze(o) { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; }
function listModelOf(shared, liveIds) {
  let c = shared && typeof shared === "object" ? listModelCache.get(shared) : undefined;
  if (c) return c;
  /* B2236000 — across a reload, the same build modelling the same stored text gives the same answer: lib/elsProof.js remembers which plans'
   * element lists came back from the heal untouched, keyed by build + the exact entry text, so a reload does not re-prove them. */
  /* the stored entry's own text; on a device that could not be split (one whole-library entry) there is no per-plan text, so the plan's own JSON is used —
   * a deterministic function of its content, and `plainCopy` below reuses it rather than serialising the plan a second time */
  const text = planStore.textOf(shared) ?? (shared && typeof shared === "object" ? planStore.jsonOf(shared) : undefined), pid = shared && shared.id;
  const proven = !!text && elsProven(pid, text);
  const r = plainCopy(shared);
  const rawEls = r && (Array.isArray(r.els) ? r.els : r.elements);
  let junk = 0; try { junk = countJunkEntries(r); } catch (_) {}
  // NEW-2 — the list read normalizes every record too, and on a cold boot it is usually the FIRST
  // thing to run the bonded heal. Report from here as well, or the plan-open report below is
  // reached only after the repair has already happened somewhere else.
  const watch = bondedHealWatch(r && r.id);
  const model = migrate(r, { onHeal: watch.onHeal, provenCleanEls: proven });
  watch.flush();
  if (!proven && text && Array.isArray(rawEls) && model.els === rawEls) recordElsProof(pid, text, liveIds);
  if (freezeListModels()) deepFreeze(model);
  c = { model, junk };
  if (shared && typeof shared === "object") listModelCache.set(shared, c);
  return c;
}
export function loadSitesList() {
  // Normalize every record to the Site Model so the whole app (site list, map
  // markers, plan switcher) reads consistent model objects from one source.
  const store = readSharedStore(), shared = Object.values(store);
  let fresh = 0, junk = 0, liveIds = null;
  const models = shared.map((r) => { const hit = r && typeof r === "object" && listModelCache.has(r); const c = listModelOf(r, hit ? null : (liveIds || (liveIds = new Set(Object.keys(store))))); if (!hit) { fresh++; junk += c.junk; } return c.model; });
  // LOUD-FAILURE: migrate() silently drops malformed entries (nulls / points-less husk parcels —
  // the class that error-boundaried the planner on every load). Surface that a stored record
  // needed sanitizing as a telemetry event so corruption is a visible signal, not a quiet edit.
  // (reportClientEvent dedups/rate-caps; reported when a record is first normalized, not on every re-read of the same bytes.)
  try { if (junk > 0) reportClientEvent("model-sanitized", "dropped malformed collection entries on load", { junk, records: fresh }); } catch (_) {}
  // NEW-1 — a project's name is a DERIVED MIRROR of its group's one authoritative value, so the
  // list read resolves it. This is what stops a group that is split on disk (the Silvestri /
  // Sylvestri case) from ever REACHING the map list as two entries: even before the repair pass
  // has written anything back, every reader sees the group's real name. Pure + identity-preserving
  // on a coherent store, so a healthy list allocates nothing new. `repairSplitProjectNames()` is
  // the persisting half — a read must not write (this runs inside render paths).
  return applyNameAuthority(models.map((m) => ({ ...m }))).models.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

// NEW-1 (first-time landing, src/app/firstLanding.js) — a cheap "does the ACTIVE local store
// (the legacy store when signed out, this device's cloud cache when signed in) hold ANY
// record" existence check. Kept separate from loadSitesList() on purpose: that function also
// runs the full Site Model migration + bonded heal + name-authority pass over every record,
// which is unnecessary work just to answer "is this empty" — and this needs to be cheap because
// it runs on every route-less boot.
export function hasAnyLocalSites() {
  try { return Object.keys(readSharedStore()).length > 0; } catch (_) { return false; }
}

/* Resolve every group's authoritative name across a set of models, reporting any group with no
 * honest winner instead of guessing at one (LOUD-FAILURE). Shared by the list read and the repair
 * pass so both run exactly one rule. Returns { models, changes }. */
function applyNameAuthority(models) {
  const { models: out, changes, ambiguous } = reconcileGroupNames(models);
  for (const a of ambiguous) {
    try {
      reportClientEvent("project-name-ambiguous", "a project's plans disagree on its name and there is no majority — left unchanged", {
        groupId: a.groupId, names: (a.names || []).join(" | "), plans: a.plans,
      });
    } catch (_) {}
  }
  return { models: out, changes };
}
// Every plan belonging to one site (group), newest first.
export function loadPlansOfGroup(groupId) {
  return loadSitesList().filter((s) => groupOf(s) === groupId);
}
// Rename a whole site (location) — updates `site` on every plan in the group. The id may arrive
// as the group id OR as any plan id within it: the map's site list passes a *representative*
// plan's id, which for a multi-plan site is often NOT the group's anchor plan. Resolve to the
// group first — otherwise loadPlansOfGroup(planId) matches nothing, no plan is saved, and the
// rename silently no-ops, reading as the name "reverting" to the old one. (rename-revert)
/* ⛔ NEW-1/NEW-2 — THE ONE RENAME. Every rename entry point (the map list's right-click, the
 * header project dropdown) goes through here, so there is one implementation and not a second to
 * drift.
 *
 * What changed, and why: this used to iterate `loadPlansOfGroup(groupId)` — the LOCAL store — and
 * write each hydrated plan. Any plan not in this browser's localStorage at rename time was never
 * touched, kept the old name in the cloud, and RE-PUBLISHED it the next time it saved. Now the
 * rename is TWO writes with completely different jobs:
 *   • LOCAL, synchronously — stamp `site` + `siteRenamedAt` on the hydrated plans so the UI updates
 *     in the same tick. `saveSite` mirrors the stamp across the rest of the group as they hydrate.
 *   • CLOUD, as ONE statement over the GROUP (`cloudRenameGroup`) — never an enumeration of what
 *     this browser happens to have cached, so it reaches plans this device has never loaded, and
 *     it cannot half-land.
 *
 * Returns a PROMISE of { ok, groupId, name, at, plans, cloud } so the caller can AWAIT the write
 * before refreshing its list and can surface an honest failure. The old function returned nothing
 * and failed silently — which is why the owner only found out by noticing the name had reverted. */
export function renameSiteGroup(idOrGroup, site, _afterMaterialize = false) {
  const name = typeof site === "string" ? site.trim() : "";
  const rec = loadSite(idOrGroup);
  const groupId = rec ? groupOf(rec) : idOrGroup;
  if (!groupId || !name) return Promise.resolve({ ok: false, groupId, name, error: "A project needs a name." });
  // ONE stamp for the whole rename — every plan the local write and the cloud write touch carries
  // the SAME `siteRenamedAt`, so the group has a single unambiguous "when" and no reader has to
  // fall back to the legacy majority rule again. STRICTLY MONOTONIC rather than a bare Date.now():
  // a second rename inside the same millisecond, or a device whose clock runs slow, would otherwise
  // stamp a genuinely later rename with a number that doesn't beat the one already on the group.
  const localPlans = loadPlansOfGroup(groupId);
  /* NEW-2 (B1991041) — A RENAME IS A REAL WRITE, SO IT MATERIALISES A NEVER-DRAWN PROJECT.
   * Project creation is deliberately lazy (owner constraint 5): "+ New project" saves nothing until
   * the first real write, so a brand-new project has no local plan and no `sites` row. The cloud
   * rename RPC then matched zero rows and answered "didn't match any project in your account" —
   * the failure this closes. Naming a project IS the first real write, so it creates the row here
   * (the same idempotent, deleted-refusing `ensureProjectRow` every non-planner write uses), then
   * falls through to the ordinary rename below. A project the cloud already has but this device
   * hasn't pulled is left untouched by it (created:false) and renamed by the RPC as before. */
  if (!localPlans.length && !_afterMaterialize && wasProjectFreshlyMinted(groupId)) {
    // ONLY a project this device just minted through the lazy "New project" flow (the cross-reload
    // `freshProjects` hint) — an id nobody minted stays the harmless no-op it always was.
    //
    // ⛔ LOCAL FIRST, THEN THE CLOUD (B1991041 follow-up, measured live 2026-10-08 on a slow network). The first
    // version went through `ensureProjectRow`, which makes a network round trip (the deleted-project check)
    // BEFORE it saves anything — so for the several seconds that trip took, the new name existed only on
    // screen, and a reload or closed tab in that window lost the project and the name SILENTLY (2 of 7 live
    // runs: the cloud row never landed and a reload said "this account doesn't have that project"). The local
    // record is now written synchronously, in the same tick as the typed name — durable before any network —
    // and the cloud push follows. A freshly minted project cannot be soft-deleted, so the deletion check
    // `ensureProjectRow` exists for is not needed here.
    const saved = saveSite({ id: groupId, groupId, site: name, name: "Concept A", origin: null, county: null, parcels: [], els: [], measures: [], settings: {} });
    if (!saved) return Promise.resolve({ ok: false, groupId, name, error: "Couldn't save the new name on this device — try again in a moment." });
    if (!activeUid()) return Promise.resolve({ ok: true, groupId, name, plans: 1, materialized: true, cloud: { skipped: true } });
    return pushSiteToCloud(groupId).then((r) => {
      if (r && r.ok === false) {
        reportClientEvent("cloud-push-failed", "a renamed never-drawn project's row failed to reach the cloud (kept on this device)", { id: groupId, error: r.error || "" });
        return { ok: false, groupId, name, plans: 1, materialized: true, error: PROJECT_RENAME_TEXT, rawError: r.error || "", authExpired: isAuthExpiredError(r.error) };
      }
      return renameSiteGroup(groupId, name, true); // once only — the row exists now, so the group rename can match it
    }).catch((e) => ({ ok: false, groupId, name, plans: 1, materialized: true, error: PROJECT_RENAME_TEXT, rawError: (e && e.message) || "rename failed", authExpired: isAuthExpiredError(e) }));
  }
  const at = Math.max(Date.now(), maxStampOf(localPlans) + 1);
  localPlans.forEach((s) => saveSite({ id: s.id, site: name, siteRenamedAt: at }));
  if (!activeUid()) return Promise.resolve({ ok: true, groupId, name, at, plans: localPlans.length, cloud: { skipped: true } });
  // LOADED ON DEMAND — see lib/cloudRename.js. A rename is rare and user-initiated, so its cloud
  // path (an RPC plus the whole un-migrated-DB degrade) stays off the chunk every page load pays for.
  return import("./cloudRename.js").then((m) => m.cloudRenameGroup(activeUid(), groupId, name, at))
    .then((cloud) => ({ ok: !!(cloud && cloud.ok), groupId, name, at, plans: localPlans.length, cloud, error: cloud && cloud.error, authExpired: !!(cloud && cloud.authExpired) }))
    .catch((e) => ({ ok: false, groupId, name, at, plans: localPlans.length, error: PROJECT_RENAME_TEXT, rawError: (e && e.message) || "rename failed", authExpired: isAuthExpiredError(e) }));
}

/* B843792 (NEW-1) — THE ONE ROLE FLIP, mirroring renameSiteGroup's exact shape above (LOCAL
 * synchronously + CLOUD as one statement over the whole group). "A site can be flipped from
 * tracked to pursuit later without re-entering anything" is a required NEW-1 outcome — this is
 * the write path that makes it real. No UI calls this yet (that's NEW-2's site-centric view); it
 * exists now so the capability is genuinely provable, not merely designed. */
export function setSiteGroupRole(idOrGroup, role) {
  const r = normRole(role, null);
  const rec = loadSite(idOrGroup);
  const groupId = rec ? groupOf(rec) : idOrGroup;
  if (!groupId || !r) return Promise.resolve({ ok: false, groupId, role: r, error: "Not a valid role." });
  const localPlans = loadPlansOfGroup(groupId);
  localPlans.forEach((s) => saveSite({ id: s.id, role: r }));
  if (!activeUid()) return Promise.resolve({ ok: true, groupId, role: r, plans: localPlans.length, cloud: { skipped: true } });
  // LOADED ON DEMAND — see lib/cloudRole.js.
  return import("./cloudRole.js").then((m) => m.cloudSetSiteRole(activeUid(), groupId, r))
    .then((cloud) => ({ ok: !!(cloud && cloud.ok), groupId, role: r, plans: localPlans.length, cloud, error: cloud && cloud.error }))
    .catch((e) => ({ ok: false, groupId, role: r, plans: localPlans.length, error: (e && e.message) || "role flip failed" }));
}

/* NEW-3 — REPAIR the projects already split by the old rename, and keep them repaired.
 *
 * Idempotent, same contract as the other repair passes here: it converges every group whose plans
 * disagree onto the group's authoritative name, writes the correction back to the on-device store,
 * and re-pushes the corrected plans so the CLOUD stops carrying the contradiction too (otherwise
 * the stale row is still there to re-publish on its next save). A group with no honest winner —
 * legacy, unstamped, and no majority — is reported and LEFT ALONE rather than guessed at.
 *
 * Runs at boot and after every successful pull. A second run changes nothing: after the first pass
 * every plan already matches its group's authority, so `reconcileGroupNames` produces no changes,
 * nothing is written and nothing is pushed. */
export function repairSplitProjectNames() {
  let raw;
  try { raw = Object.values(readSharedStore()); } catch (_) { return { ok: false, changed: 0 }; }   // B2165120: read-only (the authority pass is pure and identity-preserving)
  if (!raw.length) return { ok: true, changed: 0 };
  // Deliberately reasons over the RAW stored records, not migrated models: the name authority reads
  // only id / groupId / site / siteRenamedAt / updatedAt, all of which a stored record already has,
  // and running the full `migrate()` (which carries the bonded-assembly heal) on every record would
  // make a pass that fires at boot and after every pull needlessly expensive.
  const { models, changes } = applyNameAuthority(raw);
  if (!changes.length) return { ok: true, changed: 0 };
  const byId = new Map(models.map((m) => [m.id, m]));
  for (const c of changes) {
    const m = byId.get(c.id);
    if (!m) continue;
    // skipHistory — a name correction is not a content edit; it should not burn a version snapshot.
    saveSite({ id: m.id, site: m.site, siteRenamedAt: m.siteRenamedAt }, { skipHistory: true });
    reportClientEvent("project-name-reconciled", "a plan's project name disagreed with its project and was converged", {
      id: c.id, groupId: c.groupId, from: c.from, to: c.to, basis: c.basis,
    });
  }
  // Push the corrections so the cloud copy stops contradicting the group as well. Fire-and-forget:
  // the local repair already stands, and the next ordinary save would carry it up regardless.
  // NEW-1 audit: same shape as the two retries above — the local repair already stands and the
  // next ordinary save re-pushes it regardless, so this is telemetry-only, not banner'd.
  if (activeUid()) for (const c of changes) pushSiteToCloud(c.id).catch((e) => reportClientEvent("cloud-write-failed", "name-reconcile push didn't land (retried on next save)", { id: c.id, error: (e && e.message) || "" }));
  return { ok: true, changed: changes.length, groups: [...new Set(changes.map((c) => c.groupId))].length };
}
// Mirror the cross-module schedule link onto a site group (schema v9). The canonical pairing
// lives on the Schedule record (its `linkedSiteId`); this writes the lightweight HINT
// (scheduleProjectId/Name) onto every plan in the group so the Site Planner can show "has a
// schedule" without booting the Schedule iframe. Pass `{ scheduleProjectId: null }` to clear it.
// Goes through saveSite, so it persists locally + syncs to the cloud like any other edit.
export function setScheduleLink(groupId, { scheduleProjectId = null, name = null } = {}) {
  if (!groupId) return;
  const id = scheduleProjectId != null ? scheduleProjectId : null;
  loadPlansOfGroup(groupId).forEach((s) => {
    // No-op if the hint already matches — avoids a needless save + cloud write on every visit.
    if ((s.scheduleProjectId ?? null) === id && (s.scheduleProjectName ?? null) === (name ?? null)) return;
    saveSite({ id: s.id, scheduleProjectId: id, scheduleProjectName: id != null ? name : null });
  });
}
// The schedule link recorded on a site group (reads the first plan; the hint is mirrored
// identically across every plan in the group). Returns { scheduleProjectId, name } | null.
//
// NEW-1 (B1793504, 2026-09-20) — `name` is DERIVED from the group's own current name, never
// read off the stored `scheduleProjectName` snapshot. B1768080 traced that snapshot to a
// write-once copy of the SITE's own name taken at link time (`Shell.jsx`'s `scheduleLinkChanged`,
// fed by the embedded schedule app's `siteName`) — it was never the linked schedule's own,
// separately-editable name. `rename_site_group()` writes `site`/`data.site`/`siteRenamedAt` only,
// so that copy goes stale the moment the site is renamed afterward (confirmed live in a rolled-
// back transaction, 2026-09-20). The fix here needs no fallback and no new field on
// `rename_site_group`: `plans` above already came through `loadSitesList()`'s name-authority
// reconciliation, so `s.site`/`s.name` IS the group's live, current name at zero extra cost — the
// same "derive, don't re-mirror" pattern `sites_mirror_site_column` uses for the site/jsonb pair.
// (The MCP connector's OWN reads went through a different, legitimate fix — see
// `functions/api/mcp/_tools.js`'s `liveScheduleNameMap` — because a server-side caller can reach
// the SCHEDULE's own live name via `planar_data`; this client-side accessor never could, and never
// needed to, once it stopped trusting the frozen snapshot for the one name it always already had.)
export function scheduleLinkOf(groupId) {
  const plans = loadPlansOfGroup(groupId);
  for (const s of plans) {
    if (s.scheduleProjectId != null) return { scheduleProjectId: s.scheduleProjectId, name: s.site || s.name || null };
  }
  return null;
}
// Delete a whole site (group) — every plan in it, locally (instant/optimistic) AND from the
// cloud when signed in. Returns a promise resolving { ok, removed, error? } aggregated across
// the group's plans, so a caller can AWAIT it and surface a LOUD error if any cloud removal
// actually failed or matched zero rows (B439 honesty rule: a silent survivor reappears on the
// next pull — never report a false "deleted"). Logged out, every plan resolves ok (nothing
// server-side to remove). An empty/unknown group is a no-op success.
export function deleteSiteGroup(groupId) {
  /* ⛔ LOUD-FAILURE, B1358128 — A MISSING GROUP ID IS A CALLER DEFECT, NOT A CLEAN NO-OP, and
   * conflating the two is what let a broken project delete look like a successful one for weeks.
   * `deleteSiteGroup(undefined)` used to fall straight through: `loadPlansOfGroup(undefined)`
   * matches nothing, the empty-cache fallback below then refuses to ask the cloud (there is no
   * group to ask about), and the whole call resolved `{ ok: true, removed: 0 }` — no network, no
   * error, nothing thrown. Its caller (the switcher's confirmation, whose target had been erased
   * mid-gesture) treated that as "deleted", moved the notes out, dropped the project from this
   * device's cache and routed the user home, while `public.sites.deleted_at` was never written.
   * `removed: 0` is a legitimate answer for a REAL id that names nothing; it is never the right
   * answer for no id at all. */
  if (!groupId) {
    reportClientEvent("delete-no-group-id", "deleteSiteGroup was called with no project id", {});
    return Promise.resolve({ ok: false, removed: 0, error: "No project was named, so nothing was deleted." });
  }
  const plans = loadPlansOfGroup(groupId);
  // ⛔ B1303824 (OWNER-BLOCKING, 2026-09-07) — an empty local plan list is NOT proof there is
  // nothing to delete. A project can be shown in the switcher (the light summary reader, or a
  // `withCurrentProject` placeholder for the project the user is literally standing in) while THIS
  // device's cache has never actually cached a single plan for it — created on another
  // device/session, or a cloud pull that hasn't landed here yet. The old code took the empty local
  // list at face value and reported a clean `{ok:true, removed:0}` with ZERO network traffic: a
  // real, live cloud project read as "deleted" and never actually moved. Ask the cloud directly by
  // group before giving up — never let this device's cache alone decide there is nothing to delete.
  if (!plans.length) {
    if (!activeUid() || !groupId) return Promise.resolve({ ok: true, removed: 0 });
    return cloudDeleteGroup(activeUid(), groupId);
  }
  // deleteSite removes locally right away and returns the cloud-delete promise; run them all.
  return Promise.all(plans.map((s) => deleteSite(s.id))).then((results) => {
    const failed = results.find((r) => r && r.ok === false);
    // signed-in delete that matched zero rows = an ownership/RLS mismatch the row survived (the
    // cloud call "succeeded" but removed nothing) — treat it as a real failure, not a clean delete.
    /* B1361683 — `serverHadNoRow` is the one honest zero: `deleteSite` asked the server and it
     * confirmed there is no such row (a plan that only ever lived on this device). That is a
     * completed delete, not an ownership mismatch, and must not be reported as a failure. */
    const zeroMatch = results.find((r) => r && r.ok && !r.skipped && !r.serverHadNoRow && r.removed === 0);
    const removed = results.filter((r) => r && r.ok !== false).length;
    if (failed) return { ok: false, error: failed.error || "Cloud delete failed", removed };
    if (zeroMatch) return { ok: false, error: "The cloud copy could not be removed (it may belong to another account). It may reappear when you reload.", removed };
    return { ok: true, removed: plans.length };
  });
}
/* ── Recently deleted (NEW-1) ───────────────────────────────────────────────────────────────────
 * A deleted project now goes to a restorable bin for 30 days instead of being destroyed. Because
 * the delete is a soft delete, the `site_elements` cascade never fires — so a restore returns the
 * project WHOLE (every building back), not the gutted slim header the old resurrection produced.
 *
 * The unit here is the PROJECT (a site group), matching how delete is offered in the UI: deleting
 * a project bins every plan in its group, and restoring it brings the whole group back.
 *
 * B927105 — the retention NUMBER is canonical in projectModel.js (pure, dependency-free) and
 * re-exported here, so the breadcrumb's confirmation copy never has to import this engine just
 * to say "30 days". */
export { DELETED_RETENTION_DAYS };

/* NEW-2 (B848833) — the ROUTE GATE's own question: is the project id this deep link/route names
 * still live, soft-deleted, or nonexistent — asked BEFORE a workspace mounts for it, never after.
 * Thin wrapper over the single-row cloud check (see its own header for the return contract);
 * signed-out/offline answers `{ ok:false }` so the caller fails OPEN rather than blocking a route
 * on an inconclusive read (there is no soft-delete concept at all for a local-only, signed-out plan).
 *
 * ⛔ B1482000 (follow-on to B1469872, owner report 2026-09-10) — a deep link to a soft-deleted PLAN's
 * own id (not its project's anchor/group id) used to always read as "this project was deleted",
 * named with the PROJECT's name — even when the plan's real group still has other live plans.
 * `cloudCheckDeleted(uid, id)` only ever gathers rows named by `id` itself OR whose `group_id`
 * equals `id`; a non-anchor plan's siblings live under a DIFFERENT group_id, so the query above
 * genuinely can't see them and correctly-but-incompletely reports "every row found is gone." When
 * that happens (`res.groupId` disagrees with the `id` we asked about) this asks the real group
 * whether it's still alive elsewhere — the same `groupStillHasLivePlans` helper the account-wide
 * bin (`listDeletedProjects`) and the 30-day purge already use, so all three can't disagree on what
 * "still live" means. If it is, this reports the PLAN as deleted (never the project), using the
 * plan's own name. */
export async function checkProjectDeletionStatus(id) {
  if (!activeUid() || !id) return { ok: false, exists: false, deleted: false };
  const res = await cloudCheckDeleted(activeUid(), id);
  if (res && res.ok && res.deleted && res.groupId && res.groupId !== id) {
    const projectStillLive = await groupStillHasLivePlans(res.groupId).catch(() => true);
    if (projectStillLive) return { ...res, scope: "plan", name: res.planName || res.name };
  }
  return res;
}

/* B1160480 — follow-on to B1202176. A project minted with no located origin
 * (`newBlankSite`/`newSiteFromMap` above, when `opts.origin` is absent) has NO local record and
 * NO `public.sites` row until its first drawing save — `saveSite` is never even called until
 * then. That's fine for the planner itself (B1202176's `freshlyCreated` rescue covers the gap for
 * the SAME session), but a non-planner surface (first: the Library) can write something that
 * OUTLIVES the tab — a filed drawing, a `file_facts` row, bytes in Drive — keyed to that project
 * id while the id still names no row anywhere. A hard reload then hits Shell's route gate cold
 * (no `freshlyCreated` context survives a reload) and reports "This project doesn't exist",
 * stranding the just-filed file with nothing to reopen it from. Measured live: two production
 * projects (pre-dating this fix) were orphaned exactly this way — see
 * db/library_upload_orphan_backfill_20260905.sql for the one-time repair.
 *
 * This is the one materialization point any such surface calls before writing something durable
 * into a project id it did not itself just create in this tab. Idempotent and non-destructive:
 * a project that already has a local record or a live cloud row is left completely untouched
 * (never overwritten — this must never clobber a project someone else has mid-edit), and a
 * genuinely soft-deleted project is refused rather than silently resurrected. Signed-out plans
 * have no cloud-row concept at all, so there's nothing to ensure. */
/* B1227984 — ids this function has locally materialized but has NOT yet confirmed reached the
 * cloud. The `readSites()[id]` fast path a few lines down exists so an ALREADY-established
 * project (the overwhelming common case) never pays a network round trip on every child-module
 * save — but that fast path is unsafe for an id THIS FUNCTION itself just wrote locally moments
 * ago while its OWN cloud push failed (a dropped connection, a deploy blip, a momentary 5xx): the
 * local row now exists, so every later call would short-circuit "already real" and never retry
 * the push, permanently orphaning the project from the cloud even once the connection returns —
 * exactly the "warning cleared, edit landed, still nothing in the database" report this closes.
 * Consulted ONLY to force the retry path back open for an id this function itself left
 * unconfirmed; an id it never touched (or already confirmed) is never in here. In-memory by
 * design — it only needs to survive the current tab; a fresh load re-checks once via
 * `checkProjectDeletionStatus`, which is cheap and correct either way. */
const unconfirmedProjectPush = new Set();

/* B1235168 — `confirmLive` opts a caller OUT of the fast path below. Without it, a device that
 * still holds a STALE local `sites` row (the project was binned from another tab/device/session
 * this device never re-pulled) reads "already real" and returns ok:true without ever asking the
 * cloud whether the project still exists — so a caller that treats ok:true as license to create a
 * durable EXTERNAL side effect (a Google Drive folder tree, in library/lib/folders.js's
 * `ensureSeeded`) does so for a project that is soft-deleted server-side. Measured on production:
 * three binned projects (smqhghfljd99, smtjb0lrexb3, zzclaudetmp1) each grew a full 133-folder
 * Drive tree one to two days AFTER being binned. `confirmLive` forces the real cloud check every
 * time — never the fast path — for exactly the callers that mint something outside this app's own
 * storage. Ordinary in-app saves (Model/Notes/Scheduler/Doc Review content) do NOT pass it: they
 * have nothing to protect a deleted project FROM, and the fast path's whole purpose is sparing
 * them a network round trip on every write. */
export async function ensureProjectRow(id, { name = "Untitled site", confirmLive = false } = {}) {
  if (!id) return { ok: false, created: false, error: "no id" };
  const retryingPush = unconfirmedProjectPush.has(id);
  if (siteExistsLocally(id) && !retryingPush && !confirmLive) return { ok: true, created: false }; // already real on this device
  if (!activeUid()) return { ok: true, created: false }; // signed-out — no cloud row to ensure
  const status = await checkProjectDeletionStatus(id).catch(() => ({ ok: false }));
  if (status && status.ok && status.deleted) {
    unconfirmedProjectPush.delete(id);
    return { ok: false, created: false, deleted: true, error: "This project has been deleted." };
  }
  if (status && status.ok && status.exists) { // cloud already has it, just not pulled to this device yet
    unconfirmedProjectPush.delete(id);
    return { ok: true, created: false };
  }
  // The deletion check itself failed (offline, a blip) — a `confirmLive` caller must refuse rather
  // than fall through to the plain-path behaviour below, which would happily create/push a row (or
  // trust an already-real local one) without ever having confirmed it isn't deleted.
  if (confirmLive && !(status && status.ok)) {
    return { ok: false, created: false, error: "Couldn't confirm this project with the cloud, so its folders weren't created." };
  }
  if (!siteExistsLocally(id)) {
    // B1227984 — don't trust this blindly: a blocked local write (e.g. a stale delete-tombstone
    // for this id) must be reported as the failure it is, never mistaken for cloud confirmation.
    const saved = saveSite({ id, groupId: id, site: name || "Untitled site", name: "Concept A", origin: null, county: null, parcels: [], els: [], measures: [], settings: {} });
    if (!saved) {
      reportClientEvent("cloud-write-failed", "a project's local row couldn't be created while materializing it for a non-planner write", { id });
      return { ok: false, created: false, error: "Couldn't create this project — try again in a moment." };
    }
  }
  const r = await pushSiteToCloud(id).catch((e) => ({ ok: false, error: (e && e.message) || "" }));
  if (r && r.ok === false) {
    unconfirmedProjectPush.add(id);
    reportClientEvent("cloud-push-failed", "a project's row failed to reach the cloud while materializing it for a non-planner write", { id });
    return { ok: false, created: true, error: r.error || "couldn't reach the cloud" };
  }
  unconfirmedProjectPush.delete(id);
  return { ok: true, created: true };
}

// Group the cloud's soft-deleted rows into projects. Returns { ok, supported, projects }:
// supported:false = db/sites_soft_delete.sql hasn't run on this DB (there is no bin — deletes are
// still immediate + permanent there), so the caller hides the section rather than showing it empty.
//
// ⛔ B1336576 (found auditing B1164192/B1164193 — "Richfield reads as deleted" recurrence check,
// 2026-09-08) — a GROUP is not a deleted PROJECT just because one of its plans is soft-deleted.
// This used to group every soft-deleted row by group_id with no notion of whether that group also
// has live siblings, so Richfield and Woods Road — both real, live, actively-worked projects whose
// only soft-deleted row is a discarded duplicate-and-rename original — showed up as entries in
// "Recently deleted" in the project switcher, offering a Restore that would resurrect a plan the
// owner deliberately discarded, and a "Delete forever" aimed at a project that was never actually
// in the bin. `cloudCheckDeleted`'s own rule ("a project is deleted only when EVERY plan row it has
// is soft-deleted") was applied to the route gate in B1164192 but never to this listing — a second,
// independent implementation of the same question that drifted. Filtered here with the same
// `groupStillHasLivePlans` helper B1164193 already uses to guard the folder purge, and the same
// fail-safe direction: an inconclusive check keeps a group OUT of the bin rather than risk telling
// the owner a live project is trash.
//
// ⛔ B1469872 (owner report, 2026-09-10) — CORRECTION: the line that used to sit here ("the
// individual dead sibling plan keeps aging toward its normal 30-day auto-purge either way —
// purgeExpiredDeletedProjects, unaffected by this filter") was WRONG, and it described a real,
// live data-loss path. A plan filtered OUT of this list by the guard above is not just excluded
// from ONE surface's read — `purgeExpiredDeletedProjects` used to run the exact same 30-day sweep
// with NO such filter, so a plan this function correctly hid (because its project is still live
// and in use) was silently HARD-DELETED — `site_elements` cascade included — the next time the
// project switcher dropdown opened past 30 days, with no restore ever having been possible.
// Measured on production: 16 rows in exactly this shape, the nearest scheduled to be destroyed
// less than 24 hours after this was found. `purgeExpiredDeletedProjects` now applies the SAME
// `groupStillHasLivePlans` guard before hard-deleting any one row — the two functions must always
// agree on what "still live" means, because disagreeing between "hidden from the bin" and "safe to
// destroy" is exactly this bug. A plan exempted this way is not orphaned: `listDeletedPlansInGroup`
// (below) is the real, reachable surface for it — the site-planner workspace's plan menu, which can
// only be open while a LIVE sibling in this very group is the current plan, lists it there with
// Restore / Delete forever, so retention is no longer a window nothing can reach.
export async function listDeletedProjects() {
  if (!activeUid()) return { ok: true, supported: false, projects: [] };
  let r;
  try { r = await cloudDeletedRows(activeUid()); } catch (e) { r = { ok: false, supported: true, rows: [], error: (e && e.message) || "" }; }
  if (!r.ok || !r.supported) return { ok: r.ok, supported: !!r.supported, projects: [], error: r.error };
  const by = new Map();
  for (const row of (r.rows || [])) {
    if (!row || !row.id) continue;
    const gid = row.group_id || row.id;
    const e = by.get(gid) || { id: gid, name: null, county: null, ids: [], deletedAt: 0 };
    e.ids.push(row.id);
    if (!e.name) e.name = row.site || row.name || null;
    if (!e.county) e.county = row.county || null;
    const ts = toMs(row.deleted_at);
    if (ts > e.deletedAt) e.deletedAt = ts; // the group's most recent binning drives its position + expiry
    by.set(gid, e);
  }
  const entries = [...by.values()];
  const stillLive = await Promise.all(entries.map((e) => groupStillHasLivePlans(e.id)));
  const projects = entries
    .filter((_, i) => !stillLive[i])
    .map((p) => ({ ...p, name: p.name || "Untitled project", expiresAt: p.deletedAt + DELETED_RETENTION_DAYS * 86400000 }))
    .sort((a, b) => b.deletedAt - a.deletedAt);
  return { ok: true, supported: true, projects };
}

// B1469872 — the per-PROJECT plan trash. The account-wide bin above deliberately EXCLUDES any
// group that still has a live plan (B1336576) — correctly, because a project you're actively
// working in is not "deleted". But a plan you discarded FROM that live project (delete one plan
// from the plan menu, keep the rest — a "duplicate and rename" cleanup is the common real case)
// still needs a place to be seen and restored from; without this it was invisible everywhere and,
// before the fix beside `purgeExpiredDeletedProjects` below, eventually hard-deleted with nobody
// ever having had a chance to say no. Scoped to ONE group (never the whole-account scan a caller
// doesn't need) because the only place this is rendered — the site-planner workspace's plan menu —
// is only reachable while a live plan in this exact group is open.
//
// ⛔ B1482000 (follow-on to B1469872, owner report 2026-09-10) — every row this returned was named with
// `row.site` FIRST, which is the PROJECT's name (e.g. "Bain", "Woods Road"), not the PLAN's own
// name. Every row of a project's plan trash therefore rendered the SAME label — the one thing the
// list exists to tell apart — and on Woods Road two of three deleted plans additionally share a
// real plan name ("Concept A PRINT"), so the label alone still can't fully disambiguate; the
// caller (SitePlanner.jsx's plan menu) renders each row's `deletedAt` alongside the name for that
// reason. `row.name` is the plan name (the SAME column the live "Plans in this site" rows above
// this list read); a plan saved with no name of its own still gets a name here, never a blank row.
export async function listDeletedPlansInGroup(groupId) {
  if (!activeUid() || !groupId) return { ok: true, supported: false, plans: [] };
  let r;
  try { r = await cloudDeletedRows(activeUid()); } catch (e) { r = { ok: false, supported: true, rows: [], error: (e && e.message) || "" }; }
  if (!r.ok || !r.supported) return { ok: r.ok, supported: !!r.supported, plans: [], error: r.error };
  const plans = (r.rows || [])
    .filter((row) => row && row.id && (row.group_id || row.id) === groupId)
    .map((row) => ({ id: row.id, name: row.name || "Untitled plan", deletedAt: toMs(row.deleted_at) }))
    .sort((a, b) => b.deletedAt - a.deletedAt);
  return { ok: true, supported: true, plans };
}

// Restore a binned project (every plan in its group). Lifts the local tombstones too — otherwise
// the very guards that keep a delete stuck would suppress the restored rows on the next pull — then
// re-pulls so the project reappears in the list/map immediately. Honest about a partial failure.
export async function restoreDeletedProject(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!activeUid() || !list.length) return { ok: false, restored: 0, error: "not signed in" };
  const results = await Promise.all(list.map((id) => cloudRestore(activeUid(), id).catch((e) => ({ ok: false, restored: 0, error: (e && e.message) || "restore threw" }))));
  const restored = results.reduce((n, r) => n + ((r && r.restored) || 0), 0);
  for (const id of list) clearRecentlyDeleted(id); // lifts BOTH the per-tab set and the durable tombstone
  await pullCloud(activeUid()).catch(reportPullFailed);
  const failed = results.find((r) => r && r.ok === false);
  if (restored === 0) return { ok: false, restored: 0, error: (failed && failed.error) || "Nothing was restored — it may already have been permanently removed." };
  return { ok: !failed, restored, error: failed ? failed.error : null };
}

/* B1235169 — a purge (either path below) must also remove the project's `project_folders` index
 * rows and trash its Google Drive folder tree; neither `cloudHardDelete` nor anything else in this
 * file ever touched `project_folders` (grep confirms the string doesn't appear elsewhere here), so
 * "Delete forever" and the 30-day expiry purge were destroying the `sites` row and abandoning its
 * folder tree — permanently and untraceably, since once the row is gone nothing points at the
 * orphaned Drive folders any more. Measured on production: 15 abandoned trees, 1,995 real Drive
 * folders, none with a surviving `sites` or `project_folders` row.
 *
 * A project is a site GROUP (`project_folders.project_id` = `sites.group_id`), not a single plan,
 * so this runs ONCE PER GROUP, not once per purged plan id. Dynamically imported (never a static
 * import of Library code into this workspace's boot bundle — see this file's own bundle-budget
 * notes) and best-effort: a Drive/index failure here must never block the `sites` purge that
 * already happened, but it must never be silent either (LOUD-FAILURE).
 */
/* B1164193 (found while investigating B1164192, "Richfield reads as deleted") — a purge must
 * never destroy a project's shared Drive folder tree while the project still has LIVE plans
 * hanging off the same group. Both callers below purge only the SPECIFIC plan row(s) named in
 * `ids`/`row.id` — a plan discarded after a "duplicate and rename," or one that individually aged
 * past retention — but `project_folders`/the Drive root are keyed on the whole GROUP, shared by
 * every plan in it. Two of the owner's real projects ("Richfield", "Woods Road") carry exactly
 * this shape today: one soft-deleted plan sharing a group with several live ones. This guard is
 * NEW as of this fix, and it closes a live, ticking risk: `purgeProjectFoldersFor` itself (the
 * function below) only started running at all yesterday (B1235169, pull request 1481) — before that,
 * neither purge path touched Drive/`project_folders` at all, so this exact danger could not yet
 * fire. Without this guard, either purge path hard-deleting that one plan would cascade
 * `purgeProjectFoldersFor` into trashing the WHOLE project's folder tree/Drive root out from under
 * the plans that are still open and in use — "Woods Road"'s anchor was binned 2026-08-13, so it
 * had single-digit days left before the 30-day expiry sweep (`purgeExpiredDeletedProjects`, fired
 * from `ProjectBreadcrumb.jsx` every time the project switcher dropdown opens) would have done
 * exactly that with no user action at all.
 *
 * Fails SAFE: an inconclusive check (`ok:false` — offline, RLS, a thrown error) is treated as
 * "still live" and the folder purge is skipped rather than risked on a maybe — a destructive,
 * irreversible action needs a POSITIVE fact that the project is genuinely gone, never the absence
 * of one.
 *
 * ⛔ Also used by `listDeletedProjects` (declared earlier in this file, calls this via ordinary
 * function hoisting) for the SAME reason from the other direction — never SHOW a live project as
 * deleted, not just never DESTROY one — so the two callers must keep agreeing on what "still live"
 * means.
 *
 * ⛔ B1469872 (owner report, 2026-09-10) — "Woods Road's anchor … had single-digit days left before
 * the 30-day expiry sweep … would have done exactly that" was not a near-miss this fix closed — it
 * was a description of `purgeExpiredDeletedProjects` (below) as it actually shipped: THIS function
 * only ever protected the shared Drive/`project_folders` cascade, never the plain `sites` row hard
 * delete that runs right before it. `purgeExpiredDeletedProjects` now calls this SAME helper per
 * row, before `cloudHardDelete`, so a plan whose group is still live is never destroyed by the
 * timer at all — it is left soft-deleted and offered back through `listDeletedPlansInGroup` (this
 * file) via the plan menu instead. The three call sites (this one, `listDeletedProjects`, and now
 * `purgeExpiredDeletedProjects`) must never drift apart on what "still live" means again. */
async function groupStillHasLivePlans(groupId) {
  if (!groupId) return false;
  const status = await cloudCheckDeleted(activeUid(), groupId).catch(() => null);
  if (!status || status.ok === false) return true;
  return !!(status.exists && !status.deleted);
}

async function purgeProjectFoldersFor(groupId) {
  if (!groupId) return;
  if (await groupStillHasLivePlans(groupId)) {
    reportClientEvent("project-folder-purge-skipped", "a purged plan's project still has live plans in its group — its shared folder tree/Drive root was left alone", { groupId });
    return;
  }
  try {
    const { purgeProjectFolders } = await import("../../library/lib/folders.js");
    const r = await purgeProjectFolders(groupId);
    if (r && r.ok === false) {
      reportClientEvent("project-folder-purge-failed", "a purged project's folder tree/Drive root couldn't be fully cleaned up", { groupId, error: r.error || "" });
    }
  } catch (e) {
    reportClientEvent("project-folder-purge-failed", "folder purge threw while permanently deleting a project", { groupId, error: (e && e.message) || "" });
  }
  // B1340368 — the SAME confirmed-fully-gone fact this function already established above
  // is what makes it safe to clear any Doc Review documents still filed under this group
  // (doc_reviews.project_id → null, "Unfiled"): a document that survives a fully-purged
  // project must not stay pointed at a group id nothing can ever resolve live again, or
  // every surface that offers it (the Dashboard's Last-document card, Library Home's Recent
  // list) has to keep re-discovering the same dead reference. See reviewStore.js's own
  // header for why this is NOT a foreign key and NOT run on an individual plan's delete.
  try {
    const { unfileReviewsForDeletedProject } = await import("../../doc-review/lib/reviewStore.js");
    const r2 = await unfileReviewsForDeletedProject(groupId);
    if (r2 && r2.ok === false) {
      reportClientEvent("doc-review-unfile-failed", "documents filed under a permanently purged project couldn't be unfiled", { groupId, error: r2.error || "" });
    }
  } catch (e) {
    reportClientEvent("doc-review-unfile-failed", "unfiling threw while permanently deleting a project", { groupId, error: (e && e.message) || "" });
  }
}

// NEW-4 (data-risk 2026-10-29) — a permanently deleted project leaves a client_errors row saying which one, who
// owned it, when it was trashed and what went with it. Observability ONLY: it runs after the purge is proven,
// never changes the result, and can never throw into the purge (reportClientEvent is fire-and-forget).
async function snapshotForPurge(ids, groupId) {
  try { return await cloudPurgeManifest(activeUid(), ids, groupId); } catch (_) { return null; } // never blocks or fails a purge
}
function recordProjectPurge(manifest, outcome) {
  try {
    const ev = buildPurgeEvent(manifest, outcome);
    if (ev) reportClientEvent("project-purged", "a project was permanently deleted", ev);
  } catch (_) { /* observability must never affect the purge */ }
}

// "Delete forever" — the only user-facing HARD delete. The site_elements cascade firing here is
// correct: this is the point at which permanent destruction was actually asked for. `groupId`
// (the project id `project_folders` is keyed on) defaults to the first purged plan id — true for
// every brand-new project (its group anchors on its own first plan's id, per `ensureProjectRow`)
// and the caller (ProjectBreadcrumb's "Delete forever") passes the real group id explicitly anyway.
export async function purgeDeletedProject(ids, groupId) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!activeUid() || !list.length) return { ok: false, purged: 0, error: "not signed in" };
  const manifest = await snapshotForPurge(list, groupId || list[0]); // NEW-4 — read-only, before the rows are gone
  const v = await hardDeleteVerified(list);
  recordProjectPurge(manifest, v);
  if (v.confirmedGone) await purgeProjectFoldersFor(groupId || list[0]);
  return { ok: v.ok, purged: v.gone.length, error: v.error };
}

// NEW-1 — a hard delete is only a fact once a FRESH READ can no longer find the rows. This used to
// read only `ok` off each DELETE, and `cloudHardDelete` answers `{ ok: true, removed: 0 }` for a
// DELETE that matched nothing — so a purge the database never performed reported success: the row
// vanished from the list with no message, came back on reload, and the folder/Drive teardown below
// it had already run against a project that still existed. Now: every DELETE's own error is kept,
// then ONE read asks the table which of these ids it still holds. Any that remain is a LOUD
// failure that says so; the folder cascade runs only when every row is proven gone (or — read
// itself failing — every DELETE positively reported a removed row, never on a zero-row answer).
async function hardDeleteVerified(list) {
  const uid = activeUid();
  const results = await Promise.all(list.map((id) => cloudHardDelete(uid, id).catch((e) => ({ ok: false, error: (e && e.message) || "purge threw" }))));
  const failed = results.find((r) => r && r.ok === false);
  const reportedRemoved = results.every((r) => r && r.ok !== false && r.removed > 0);
  const chk = await cloudRowsPresent(uid, list).catch((e) => ({ ok: false, present: [], error: (e && e.message) || "read threw" }));
  const readable = !!(chk && chk.ok !== false);
  const present = readable ? (chk.present || []) : [];
  const gone = list.filter((id, i) => results[i] && results[i].ok !== false && (readable ? !present.includes(id) : results[i].removed > 0));
  let error = failed ? failed.error : null;
  if (!error && present.length) {
    error = list.length === 1 || present.length === list.length
      ? "It is still in your account — the permanent delete didn't take effect, so nothing was removed."
      : `${present.length} of its ${list.length} plans are still in your account — the permanent delete only partly took effect.`;
    reportClientEvent("purge-not-effective", "a hard delete reported no error but the rows are still in the database", { ids: present });
  }
  if (!error && !readable) {
    error = "Couldn't confirm the permanent delete went through — reopen Recently deleted to check.";
    reportClientEvent("purge-unverified", "hard delete could not be verified by a fresh read", { ids: list, error: (chk && chk.error) || "" });
  }
  const confirmedGone = !failed && (readable ? !present.length : reportedRemoved);
  return { ok: !error, gone, error, confirmedGone };
}

// B1767168 (NEW-1) — permanently purge exactly ONE dead plan out of an otherwise-LIVE project: the
// plan menu's per-project "Recently deleted" ✕ (`SitePlanner.jsx`'s `handlePurgeDeletedPlan`),
// reachable ONLY while a live sibling in this exact group is the open plan. `purgeDeletedProject`
// above always gets refused here — `sites_block_delete_live_group`'s BEFORE DELETE trigger
// (B1517888) is unconditional for a row whose group still has a live sibling — see that file's own
// header: "a distinct, deliberate follow-up feature — not built here." This is that feature.
//
// Deliberately NOT `purgeDeletedProject` with a flag: that function always runs
// `purgeProjectFoldersFor(groupId)` once anything purges, and that cascade's whole job — tearing
// down a project's shared Drive folder tree, its `project_folders` rows, and unfiling its Doc
// Review documents — is correct only once the WHOLE group is gone. This path purges one dead
// sibling out of a project that is, by construction, still open and in use, so none of that may
// run; the folder tree, Drive root and filed documents belong to the live plans that are staying.
//
// The write itself goes through `cloudPurgeOnePlan` → the `purge_one_deleted_plan` RPC
// (db/purge_one_deleted_plan.sql), which independently re-proves ownership, that the row is really
// in the trash, and that a live sibling survives the delete, before signalling
// `sites_block_delete_live_group` to stand down for this one row. A pre-migration DB has no such
// function and degrades to the ordinary `cloudHardDelete` inside `cloudPurgeOnePlan` — i.e. the
// SAME refusal this purge already gets today — so nothing regresses.
export async function purgeOnePlanFromLiveGroup(id) {
  if (!activeUid() || !id) return { ok: false, purged: 0, error: "not signed in" };
  const res = await cloudPurgeOnePlan(activeUid(), id).catch((e) => ({ ok: false, error: (e && e.message) || "purge threw" }));
  return { ok: !!(res && res.ok), purged: (res && res.ok) ? 1 : 0, error: (res && res.error) || null };
}

// Lazy 30-day purge — runs when the bin is listed. Anything that has sat past the retention window
// is hard-deleted for real. Returns { ok, purged, failed, skipped } so the caller can surface a
// failure.
//
// ⛔ B1469872 (owner report, 2026-09-10) — this used to hard-delete EVERY row past `days` with no
// notion of whether that row's project is still live, which disagreed with `listDeletedProjects`
// (above) — the account-wide bin already refuses to SHOW such a row as deleted, on the theory that
// a live project isn't trash, but this function still DESTROYED it on schedule, `site_elements`
// cascade included, with no restore ever having been offered anywhere. Measured on production: 16
// rows in exactly this shape, the nearest scheduled for destruction under 24 hours after this was
// found. Guarded with the SAME `groupStillHasLivePlans` this file already uses to protect the
// shared Drive/folder cascade (`purgeProjectFoldersFor`) — a row whose group still has a live plan
// is left soft-deleted indefinitely rather than aged out blind; `listDeletedPlansInGroup` is its
// real, reachable surface (the plan menu's own "Recently deleted", Restore + Delete forever). Once
// every plan in a group is eventually gone, `groupStillHasLivePlans` answers false and the row
// purges exactly as before — this changes WHEN a row may be auto-purged, never whether a genuinely
// dead project's rows eventually are.
/* A sweep is the project dropdown's background housekeeping, and on a big account it is NOT cheap: every
 * expired soft-deleted plan cost two liveness reads, one per plan even when many share a group, and
 * the dropdown fired the sweep on each open. Measured 2026-12-29 17:24 UTC (Michael's account): ~330
 * identical `sites` reads in one minute from one tab, up to 17 s each, which stalled the page's own
 * sign-in pull ("Loading your sites…") behind them, plus one telemetry row per skipped plan.
 * So: ONE sweep in flight per tab (callers share it), at most one per SWEEP_MIN_GAP_MS, one liveness
 * read per GROUP per sweep, and one summary event instead of a row per plan. Nothing is purged later
 * or less safely: the expiry window is 30 days, so a sweep ten minutes ago has already caught it. */
const SWEEP_MIN_GAP_MS = 10 * 60 * 1000;
let sweepInFlight = null;
let sweepLastAt = 0;
let sweepLastResult = { ok: true, purged: 0, failed: 0, skipped: 0 };
export function _resetPurgeSweepForTests() { sweepInFlight = null; sweepLastAt = 0; sweepLastResult = { ok: true, purged: 0, failed: 0, skipped: 0 }; }

export function purgeExpiredDeletedProjects(opts = {}) {
  if (sweepInFlight) return sweepInFlight;
  if (Date.now() - sweepLastAt < SWEEP_MIN_GAP_MS && sweepLastAt > 0 && !opts.force) return Promise.resolve(sweepLastResult);
  sweepInFlight = purgeExpiredDeletedProjectsOnce(opts)
    .then((r) => { if (r && r.ok !== false) { sweepLastAt = Date.now(); sweepLastResult = { ...r, purged: 0, skipped: r.skipped || 0 }; } return r; })
    .finally(() => { sweepInFlight = null; });
  return sweepInFlight;
}

async function purgeExpiredDeletedProjectsOnce({ days = DELETED_RETENTION_DAYS } = {}) {
  if (!activeUid()) return { ok: true, purged: 0, failed: 0, skipped: 0 };
  let r;
  try { r = await cloudDeletedRows(activeUid()); } catch (_) { return { ok: false, purged: 0, failed: 0, skipped: 0 }; }
  if (!r.ok) return { ok: false, purged: 0, failed: 0, skipped: 0, error: r.error };
  if (!r.supported) return { ok: true, purged: 0, failed: 0, skipped: 0 };
  const cutoff = Date.now() - days * 86400000;
  const expired = (r.rows || []).filter((row) => row && row.id && toMs(row.deleted_at) < cutoff);
  let purged = 0, failed = 0, skipped = 0;
  const purgedGroups = new Set(); // one folder purge per group, even when several of its plans expire together
  const liveByGroup = new Map();  // one liveness read per group per sweep (plans of one group share the answer)
  const skippedGroups = new Set();
  for (const row of expired) {
    const gid = row.group_id || row.id;
    if (!liveByGroup.has(gid)) liveByGroup.set(gid, await groupStillHasLivePlans(gid));
    if (liveByGroup.get(gid)) {
      skipped += 1;
      skippedGroups.add(gid);
      continue;
    }
    const manifest = await snapshotForPurge([row.id], gid); // NEW-4 — read-only, before the row is gone
    const out = await hardDeleteVerified([row.id]).catch(() => ({ ok: false }));
    recordProjectPurge(manifest, out);
    if (out && out.ok) {
      purged += 1;
      liveByGroup.delete(gid); // the group changed; ask again if another of its plans expires in this sweep
      if (!purgedGroups.has(gid)) { purgedGroups.add(gid); await purgeProjectFoldersFor(gid); }
    } else failed += 1;
  }
  if (skipped > 0) {
    reportClientEvent("plan-purge-skipped-live-group", "soft-deleted plans whose project still has live plans were left in place instead of being auto-purged (never offered back through the account-wide bin)", { plans: skipped, groups: skippedGroups.size });
  }
  return { ok: failed === 0, purged, failed, skipped };
}

// loadSite returns the canonical Site Model (migrated/normalized); saveSite merges
// the partial onto the existing record and normalizes it back through the schema,
// so storage is a thin persistence layer over the model.
// Per-TAB memory of the updatedAt this tab last loaded/wrote per site. Lets saveSite tell
// "I'm the current writer" (replace — so deletes stick) from "another tab advanced the store
// since I last synced" (fold my change in — so a stale tab can't thin it, B127). Each browser
// tab is its own JS module instance, so this map is naturally per-tab.
const lastSeenAt = {};
// B1953797 (H1) — the per-TAB merge BASE for the whole-object header keys (settings, origin,
// layerOverrides, layerAbove): the header this tab last OPENED or WROTE. It is what lets the cross-tab
// fold below merge per leaf ("which settings did THIS tab change?") instead of taking the whole
// `settings` object from whichever copy has the newer `updatedAt`. Only a plan OPEN (`persistHeal`) and
// this tab's own saves advance it — an incidental `loadSite` (a route probe, the cloud push) must not,
// or a stale planner would inherit another tab's header as "its own base" and read it as a local edit.
const lastSeenHeader = {};
// ⛔ B662048 — `updatedAt` MUST be MONOTONIC WITHIN A TAB, or "newest plan" resolution silently
// picks the OLDER one. `Date.now()` is millisecond-resolution, and `duplicatePlan`'s real call
// order (`handleDuplicate`: `flushSite()` on the SOURCE plan, immediately followed by
// `saveSite()` on the fresh COPY, both synchronous, no `await` between them) lands in the SAME
// millisecond far more often than not — measured deterministically with the real storage
// functions, not assumed. `loadPlansOfGroup`'s "newest first" sort is `(b.updatedAt||0) -
// (a.updatedAt||0)`, which returns 0 on that tie, and `Array.prototype.sort` is STABLE (ES2019),
// so a tie preserves INSERTION order — the SOURCE plan, already present in the store, sorts
// BEFORE the just-created copy. Every "which plan do I open" fallback that reads `plans[0]` when
// it has no more specific pointer to trust (`pickResumeTarget`'s boot/sign-in resume,
// `openProjectGroup`'s route reconciliation) then resolves to the ORIGINAL plan instead of the
// copy — on a reload, a fresh tab/device, or a sign-in resume shortly after duplicating, silently
// switching the user back onto the plan they meant to leave. This is the mechanism behind B662048
// (a teammate's 57 elements deleted from the owner's original plan after he had already made his
// own copy). `nextUpdatedAt()` guarantees each successive LOCAL write in this tab strictly
// advances past the one before it, so two saves a fraction of a millisecond apart can never tie —
// the real wall clock is still the basis (it only nudges forward when a genuine collision would
// occur), so cross-device comparisons elsewhere in this file are unaffected.
let lastStamp = 0;
function nextUpdatedAt() {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;
  return lastStamp;
}
/* ---- The LOAD seam of the bonded-assembly invariant, made LOUD (NEW-2) ---------------------
 * `createSiteModel` has re-derived torn bonded children on EVERY read since B1097, and it has done
 * it in SILENCE. That silence is a named cause of this bug family shipping as fixed eight times:
 * the tear happened, the owner saw it, the next open quietly repaired it, and any check that
 * reloaded before it measured saw a clean plan ("looks like it just fixed itself somehow again").
 *
 * So listen to the repair that already runs, rather than re-deriving to look for one — no extra
 * work, and no chance of a detector that disagrees with the healer. It lives HERE, in the storage
 * layer, deliberately: a read at the ROUTE level (the plan list, a group lookup) normalizes the
 * record before the planner ever mounts, so a detector inside the planner can be — and was,
 * measured — outrun by the very repair it exists to report. */
const HEAL_TEAR_TOL_FT = 1;   // mirrors assemblyIntegrity.ASSEMBLY_TEAR_TOL_FT (kept local: this
                              // module must not import a consumer of itself)
/* How far a single repair moved a child, in feet — POSITION or SPAN, whichever is larger (NEW-2).
 * The span half matters because the run repairs (`host-run-side-parking`, `zone-along-len`) report
 * a `run`, not a centre, so a field re-derived from 205 ft to the 260 ft wall it hugs would
 * otherwise be a repair the load seam could not see and therefore could not report. */
const healMoveFt = (h) => {
  const f = h && h.from, t = h && h.to;
  if (!f || !t) return 0;
  const moved = Number.isFinite(f.cx) && Number.isFinite(t.cx)
    ? Math.hypot(t.cx - f.cx, (Number(t.cy) || 0) - (Number(f.cy) || 0)) : 0;
  const ran = Number.isFinite(f.run) && Number.isFinite(t.run) ? Math.abs(t.run - f.run) : 0;
  return Math.max(moved, ran);
};
/* NEW-3 — REPAIRS THAT MOVE NOTHING STILL HAVE TO BE WRITTEN BACK, and the distance test above
 * cannot see them. It was built for a child in the wrong PLACE, where "how far" is both the
 * severity and the proof. The orphaned-wall-pad repair is the other kind: restoring a bonded pad's
 * `sideParkSide` changes its IDENTITY and not one coordinate, and minting the deleted 5 ft sidewalk
 * back into the void ADDS an element that has no previous position to be measured against. Both
 * scored 0 ft, so `wasTorn` came back false and `saveSite` was never called — the repair rendered
 * correctly on the canvas and the stored record kept its wreckage, which is the exact failure mode
 * the comment in `loadSite` below was written about. Measured in a headless check before it shipped,
 * not guessed. So severity here is STRUCTURAL, not metric: these kinds always persist. */
const STRUCTURAL_HEAL_KINDS = new Set(["orphan-pad-retagged", "orphan-pad-strip-restored"]);
const isStructuralHeal = (h) => !!(h && STRUCTURAL_HEAL_KINDS.has(h.kind));
function bondedHealWatch(id) {
  const heals = [];
  return {
    onHeal: (h) => { if (h) heals.push(h); },
    /* Reports what was repaired and RETURNS whether it was a real tear, so the caller can decide to
     * persist the repair. */
    flush() {
      try {
        if (!heals.length) return false;
        const torn = heals.filter((h) => healMoveFt(h) > HEAL_TEAR_TOL_FT);
        // NEW-3 — reported SEPARATELY from the displaced ones, because "N children up to X ft off
        // their host" is simply untrue of a repair that moved nothing, and a message that overstates
        // what happened is how a real signal stops being read.
        const structural = heals.filter(isStructuralHeal);
        if (!torn.length && !structural.length) return false;   // sub-foot drift is housekeeping
        if (torn.length) {
          const items = torn.slice(0, 20).map((h) => ({ id: h.id, host: h.host, type: h.type, kind: h.kind, dist: Math.round(healMoveFt(h) * 1000) / 1000 }));
          const worst = torn.reduce((m, h) => Math.max(m, healMoveFt(h)), 0);
          reportClientEvent("assembly-tear-detected",
            `the stored plan opened with ${torn.length} bonded child(ren) up to ${Math.round(worst)} ft off their host (load)`,
            { id, seam: "load", count: torn.length, worstFt: Math.round(worst * 1000) / 1000, items });
        }
        if (structural.length) {
          const restored = structural.filter((h) => h.kind === "orphan-pad-strip-restored").length;
          reportClientEvent("assembly-orphan-pad-repaired",
            `the stored plan opened with ${structural.length - restored} bonded pad(s) carrying no wall role`
            + (restored ? `; ${restored} deleted sidewalk(s) restored into the void left behind` : "") + " (load)",
            { id, seam: "load", count: structural.length, restored,
              items: structural.slice(0, 20).map((h) => ({ id: h.id, host: h.host, type: h.type, kind: h.kind, side: h.side })) });
        }
        return true;
      } catch (_) { return false; /* telemetry never blocks a read */ }
    },
  };
}
export function loadSite(id, { persistHeal = false } = {}) {
  const all = id ? readSharedStore() : null;      // NEW-1 (B217540 ×3): SHARED objects — read-only; the one record handed on is copied
  const rec = all && all[id] ? plainCopy(all[id]) : null;
  if (!rec) return null;
  const watch = bondedHealWatch(id);
  let m = migrate(rec, { onHeal: watch.onHeal });
  const wasTorn = watch.flush();
  // NEW-1 — the single-record read resolves the group's authoritative name too. `pushSiteToCloud`
  // reads through here, so this is what stops a stale on-disk copy being shipped to the cloud with
  // the old name even before the repair pass has written the correction back.
  const authority = resolveNameFor(m, Object.values(all).filter((s) => s && s.id !== id && groupKeyOf(s) === groupKeyOf(m)));
  if (authority) m = { ...m, ...authority };
  lastSeenAt[id] = m.updatedAt || 0; // we are now in sync with the stored copy
  if (persistHeal || !lastSeenHeader[id]) lastSeenHeader[id] = headerSlice(m); // B1953797 — see lastSeenHeader
  /* NEW-2 — PERSIST the repair when the plan is actually being OPENED.
   * A heal that lives only in memory is precisely why the owner's plan kept "fixing itself" on
   * screen while the STORED copy stayed torn: the canvas is initialised from the already-repaired
   * model, so from React's point of view nothing changed, no autosave fires, and the next reader —
   * another device, the export path, the yield math, the cloud push — reads the wreckage again.
   * Measured in the headless repro: a planted tear rendered correctly and was still on disk, byte
   * for byte, four seconds later.
   * Opt-in, because `loadSite` is also the cheap existence probe behind a dozen route lookups and
   * none of those may write; and gated on a real TEAR, so a healthy plan's `updatedAt` never churns. */
  if (persistHeal && wasTorn) {
    try { saveSite(m); reportClientEvent("assembly-tear-persisted", "the repaired plan was written back to storage", { id }); } catch (_) { /* the in-memory repair still stands */ }
  }
  return m;
}
// spreadsheet-live-data-refs — a cross-workspace "this site's CONTENT changed" notification,
// mirroring `shared/projects/projects.js`'s own `onProjectsChanged`/`notifyProjectsChanged`
// EXACTLY (a plain `window` `StorageEvent("storage", …)` re-dispatch — the deliberate workaround
// for same-tab localStorage writes firing no native `storage` event at all; see that file's own
// header). Nothing in this repo previously fired on an ordinary geometry/building/acreage edit —
// `onProjectsChanged` only fires on a project-NAME/list change — so the Model workspace's
// project-derived names (lib/projectRefs.js: `Site.Acres`, `Plan.<building>.SF`, …) had no way to
// hear about a live edit made in the (still-mounted-but-hidden) Site Planner tab. `saveSite`
// below is the ONE funnel every content save goes through ("every local write lands here" — see
// its own header), which is what makes this call site sufficient rather than one of many.
const SITE_CONTENT_EVENT_KEY = "planarfit:siteContent:v1";
export function notifySiteModelChanged(id) {
  try { window.dispatchEvent(new StorageEvent("storage", { key: `${SITE_CONTENT_EVENT_KEY}:${id || ""}` })); } catch (_) {}
}
export function onSiteModelChanged(cb) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e) => { if (!e.key || e.key.startsWith(SITE_CONTENT_EVENT_KEY)) cb(); };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

// B1525088 (NEW-1) — a NAME/STATUS/ROLE/GROUP write is identity-relevant (it changes what the
// map pin, the Sites panel and the header project switcher DISPLAY for this record), so it must
// reach every other already-mounted reader of the sites cache, not just this write's own caller.
// Fires the SAME literal event key `shared/projects/projects.js`'s `notifyProjectsChanged()` and
// `ProjectBreadcrumb.jsx`'s `notifyStoreChange()` already use (a plain synthetic `storage` event
// — the standing workaround in this codebase for same-tab localStorage writes firing no native
// `storage` event at all) so SitePlannerApp's own "Cross-tab freshness" listener and every other
// `e.key.startsWith("planarfit:sites")` subscriber pick it up for free, with no new mechanism.
// Deliberately its OWN thin dispatcher rather than a cross-import of projects.js's — the same
// choice `notifySiteModelChanged` above already made, and for the same reason (projects.js is
// kept a light leaf on purpose, see its own B927105 header).
const SITES_LIST_EVENT_KEY = "planarfit:sites:v1";
export function notifySitesListChanged() {
  try { window.dispatchEvent(new StorageEvent("storage", { key: SITES_LIST_EVENT_KEY })); } catch (_) {}
}
// `skipHistory` writes the local mirror WITHOUT taking a version-history snapshot. Used by the
// immediate per-edit local write (B458): the device mirror must be current within ~50ms so a reload
// can never lose the edit, but snapshotting on every drag frame would spam the ring — the debounced
// settle-tick save (no flag) is the single, natural history-snapshot point. (doc-review already
// splits immediate-mirror from debounced-cloud this way; this brings the Site Planner to parity.)
export function saveSite(partial, { skipHistory = false, planRename = false } = {}) {
  if (!partial || !partial.id) return false;
  const sites = readSharedStore();     // NEW-1 (B217540 ×3): shared objects, READ-ONLY — only `existing` is ever changed, and it is a private copy
  const existing = sites[partial.id] ? plainCopy(sites[partial.id]) : sites[partial.id];
  // Resurrection guard (B372): once a site is deleted in this tab, a late flush from the
  // unmounting planner (persist-on-leave / beforeunload) or an already-queued debounced autosave
  // must NOT re-insert it. Block ONLY a re-create of a deleted, currently-absent row — a normal
  // edit-save (existing present) and a brand-new site (id never deleted) both pass through.
  // NEW-1 (hole 3) — the guard also consults the DURABLE tombstone, not just this tab's in-memory
  // set. `recentlyDeleted` is per-tab and cleared on reload, so a SECOND tab in the same browser —
  // or the same tab after a reload — could re-create a deleted row locally, which the next pull
  // then healed straight back into the cloud. A deliberate re-create / re-import still works:
  // clearRecentlyDeleted() lifts both tombstones together.
  if (!existing && (recentlyDeleted.has(partial.id) || (activeUid() && partial.id in readSiteTombs(activeUid())))) return false;
  let merged = { ...(existing || {}), ...partial };
  // Cross-tab guard (B127): if the stored record is NEWER than what THIS tab last saw, another
  // tab wrote in between — fold our change ON TOP of the store's content (union) instead of a
  // blind overwrite, so a stale tab can't drop the other tab's work. A single-tab writer always
  // matches (no fold → plain replace → deletes still stick).
  if (existing && (existing.updatedAt || 0) > (lastSeenAt[partial.id] || 0)) {
    merged = mergeSiteContent(createSiteModel(merged), existing, { headerBase: lastSeenHeader[partial.id] }); // our scalars + union of content; B1953797 — header keys per leaf
  }
  if (existing && !skipHistory) snapshotVersion(existing); // back up the prior version before overwriting (rollback safety net, B126); the immediate per-edit write skips this (B458)
  let model = { ...createSiteModel(merged), updatedAt: nextUpdatedAt() };
  /* ⛔ NEW-1 (B2671215) — A CONTENT SAVE MAY NEVER MOVE A PLAN'S NAME. Only a deliberate rename (`planRename: true`, the plan menu's one rename
   * through `renamePlan`) may change the `name` of a record that already exists. The planner's autosave sends `...metaRef.current`, and
   * `metaRef.current.name` is a COPY of the plan's name taken at render time — so an autosave whose payload was built before a rename (the
   * 50 ms mirror write, the 400 ms settle tick, a flush on leaving) wrote the OLD name straight back over the new one, in storage and then,
   * through the push, in the cloud. Measured on a seeded plan: "Scheme Z" saved, then "Concept A" again 50-200 ms later in 3 of 8 runs
   * (2 of 8 even before the instant-display fix above) — a rename silently undone. The same shape as the project-name split below, one
   * level down: a copy of a name written back over the source of truth. For a record the store already holds, the store's name stands;
   * a brand-new record (no `existing`) still takes the name it is born with. */
  if (existing && !planRename && typeof existing.name === "string" && existing.name.trim() && model.name !== existing.name) {
    reportClientEvent("plan-name-write-corrected", "a save tried to move a plan's name without being a rename — corrected before it could reach the cloud", { id: model.id, attempted: model.name, kept: existing.name });
    model = { ...model, name: existing.name };
  }
  /* ⛔ NEW-1 — THE WRITE CHOKE POINT. A plan may never be written carrying a name that contradicts
   * its own project. Every local write lands here, so enforcing the group's authority at this one
   * spot is what makes "a stale plan hydrating later READS the project name, never re-publishes its
   * own copy over it" true at the STORE — not merely at the reader. It matters because
   * `pushSiteToCloud` reads straight back out of this store: without it, a tab holding a pre-rename
   * model (a CAS conflict self-heal, a late autosave, a second device catching up) writes the old
   * name locally and then ships it to the cloud, undoing a completed rename. That is the exact move
   * that split the owner's project.
   *
   * The record being written VOTES: a genuine rename stamps `siteRenamedAt: Date.now()`, the newest
   * stamp in the group, so it wins and applies. Anything without a newer stamp is corrected.
   *
   * ⛔ NEW-1 — THE RECORD'S OWN PRIOR STATE IS A VOICE TOO, not just its siblings in the same
   * group. `resolveNameFor` was only ever handed OTHER plans in the group — for a SOLO-PLAN project
   * (no siblings to out-vote a stale write) that meant this choke point provided ZERO protection:
   * whatever `site`/`siteRenamedAt` an incoming write claimed was accepted outright, however stale.
   * Measured live against `planyr_production` (a throwaway row, rolled back): a real `rename_site_group`
   * RPC call followed by a second, unstamped "ordinary document save" (exactly what a planner
   * autosave sends when its in-memory canvas still holds a pre-rename copy — the rename went to
   * localStorage via `saveSite`, which the open canvas's own React state never sees) reverted a
   * TWICE-renamed project's name and stamp straight back to the first rename's values — the
   * `sites_preserve_rename_stamp` guard (db/sites_rename_stamp_guard.sql) reverted it, correctly,
   * because that is exactly the write it exists to refuse. The guard was never wrong; this store had
   * no defense against ever SENDING that write in the first place.
   *
   * ⛔ A FIRST ATTEMPT AT THIS — folding `existing` into `resolveNameFor`'s sibling list unconditionally
   * — looked right and was WRONG, caught by this file's own test suite, not by reasoning: when the
   * caller's `partial` doesn't touch `siteRenamedAt` at all (the exact "ordinary document save" shape),
   * the merge above INHERITS `existing`'s own stamp untouched, so `model` and `existing` end up carrying
   * the IDENTICAL stamp with DIFFERENT names — a tie `nameAuthority`'s own tie-break resolves by
   * `updatedAt`, which is ALWAYS this write (it was just stamped a few lines up), handing the win right
   * back to the stale name. `nameAuthority`'s tie-break is correct for what it was built for (two
   * siblings of ONE coordinated rename, which never disagree on the name at a shared stamp) and wrong
   * for this one — a write that never asserted a NEWER stamp must not win a name disagreement merely by
   * inheriting an old one.
   *
   * So this write is decided directly, without leaning on `nameAuthority`'s tie-break, whenever the
   * group already has a real stamp on record (`priorAt > 0`): a write claiming a stamp that is not
   * STRICTLY NEWER may only keep the name the existing stamped record(s) already agree on — resolved
   * by `nameAuthority` over the PRIOR candidates ALONE (never including `model`, so its freshness can't
   * leak back in). A write with a genuinely newer stamp still wins outright, unconditionally — this
   * fixes nothing for a real rename. Only once NO candidate has a real stamp yet (a pure legacy group)
   * does the ordinary vote-based `resolveNameFor` govern, with `existing` folded in as one more voice —
   * proven algebraically, not just tested, that this can never skew a legacy majority repair
   * (`repairSplitProjectNames`): `existing` merely re-asserts the vote this very plan already
   * contributed to the ORIGINAL tally that produced the correction being applied, so the margin that
   * made it a majority in the first place can never flip. */
  const authorityVoices = [
    ...(existing ? [existing] : []),
    ...Object.values(sites).filter((s) => s && s.id !== model.id && groupKeyOf(s) === groupKeyOf(model)),
  ];
  const priorAt = maxStampOf(authorityVoices);
  const incomingAt = renameStamp(model.siteRenamedAt) || 0;
  let authority;
  if (priorAt > 0 && incomingAt <= priorAt) {
    const prior = nameAuthority(authorityVoices); // model itself never votes here
    authority = prior.name != null && (prior.name !== model.site || prior.at !== incomingAt)
      ? { site: prior.name, ...(prior.at != null ? { siteRenamedAt: prior.at } : {}) }
      : null;
  } else {
    authority = resolveNameFor(model, authorityVoices);
  }
  if (authority) {
    // LOUD-FAILURE — a write that tried to move a project's name/stamp backward was corrected here
    // rather than silently accepted (the silence is exactly why this bug survived three prior fix
    // attempts aimed at the trigger/RPC layer instead of this choke point).
    if (authority.site !== undefined && authority.site !== model.site)
      reportClientEvent("project-name-write-corrected", "a save tried to move a project's name away from its own recorded rename — corrected before it could reach the cloud", {
        id: model.id, attempted: model.site, corrected: authority.site,
      });
    model = { ...model, ...authority };
  }
  /* NEW-2 — A CONTENT SAVE MAY NEVER MOVE THE SHARING POINTER, and this is the local half of the
   * rule `siteRowFor` already enforces on the wire (B714). Same reasoning, same failure: the planner
   * holds a model loaded BEFORE a share happened, so its `partial` carries `teamId: null` EXPLICITLY
   * — and an explicit key wins a spread, so an ordinary autosave (or a keepalive flush, or a late
   * debounced write) blanked the mirror the pull had just stamped, putting the indicator back to
   * private seconds after it appeared. So for a record that ALREADY EXISTS the share fields come
   * from the store, never from the caller.
   *
   * A BRAND-NEW record is the deliberate exception, and it is the one legitimate local writer: a new
   * plan is born carrying its team (SitePlannerApp's `defaultShareTeam` / `resolveNewPlanTeam`,
   * B326416), mirroring the INSERT path the Postgres guard leaves open on purpose. Nothing else may
   * set it: the explicit share path writes the COLUMN and the value comes back on the next pull. */
  if (existing) {
    model = withShareMirror(model, {
      teamId: existing.teamId === undefined ? model.teamId : existing.teamId,
      ownerId: existing.ownerId === undefined ? model.ownerId : existing.ownerId,
      shareLocked: existing.shareLocked === undefined ? model.shareLocked : existing.shareLocked,
    });
  }
  lastSeenAt[partial.id] = model.updatedAt;
  lastSeenHeader[partial.id] = headerSlice(model); // B1953797 — this tab's own write is its new base
  const ok = writeSite(partial.id, model);          // B2165120: this plan's entry only — never the library
  if (!ok) {
    /* ⛔ NEW-1 (2026-11-03) — A REFUSED DEVICE WRITE IS NEVER SILENT. `planStore` already reported WHY (`plan-store-write-refused`: reason, sizes, the cap
     * inventory); this is the plan-level twin so a caller that ignores the boolean still leaves a trace naming the plan. Callers on a path the user
     * watches (the three plan mints, rename, status/dates) read the boolean and say so — see lib/planMint.js. */
    const why = planStore.lastRefusal(partial.id);
    reportClientEvent("site-save-refused", "the device refused to store this plan — nothing was saved to this device", { id: partial.id, reason: (why && why.reason) || "unknown", existing: !!existing });
  }
  if (ok) {
    notifySiteModelChanged(partial.id);
    // B1525088 (NEW-1) — announce an identity change (name/status/role/which group) on the
    // shared "planarfit:sites" channel too, so a still-mounted map/Sites panel, project switcher
    // or Notes/Model project list refreshes without a reload. A plain content edit (geometry,
    // dates, …) leaves neither of those fields different from `existing` and stays quiet.
    //
    // ⛔ NEW-1 (B2671215, owner 2026-11-10: "I renamed it and it took a second for it to go into effect") — A PLAN'S OWN
    // `name` IS IDENTITY TOO. This condition named the project's `site` and not the plan's `name`, so a plan rename wrote
    // the device copy and announced NOTHING: the names store (`usePlanName` → the crumb and the plan menu's current row)
    // keeps a 2 s id→name index that only this signal clears, so the old name stayed on screen until the cache expired AND
    // something else happened to re-render the planner. Measured on the owner's Quiddity plan: the new name was in storage
    // at once and still absent from the DOM 9 s later. Do not narrow this back to `site`.
    if (!existing || existing.site !== model.site || existing.name !== model.name || existing.status !== model.status ||
        existing.role !== model.role || groupKeyOf(existing) !== groupKeyOf(model))
      notifySitesListChanged();
  }
  return ok;
}

// Remove a site locally (instant/optimistic) AND from the cloud when signed in. Returns the
// cloud-delete promise ({ ok, error?, removed? }) so the caller can AWAIT it and surface a loud
// error if the cloud removal actually failed (the row would otherwise silently survive and
// reappear on reload — B372). Logged out, it resolves ok (nothing to remove server-side).
//
// ⛔ B1202176 (amendment) — `tombstone` (default true) is false ONLY for `persistOrDrop`'s
// abandoned-blank-draft cleanup. A tombstone here is a permanent "do not resurrect" fact meant to
// stop a stale flush from undoing a REAL delete (B372) — but a blank, unlocated project that was
// never realized (no local record ever written for it: nothing to protect, nothing pushed to the
// cloud to soft-delete) is not a delete at all, it's the lazy-creation design forgetting a draft
// nobody used. Tombstoning it anyway permanently poisoned `saveSite`'s resurrection guard for that
// id, so the FIRST later attempt by any other module (Notes/Model/Library/Review) to materialize
// the SAME still-open project id via `ensureProjectRow` was silently refused forever — reproduced
// live: a brand-new project, opened straight into Notes (never touched in Site Planner), got its
// `public.sites` row poisoned the instant the user switched away from the Site Planner tab, before
// Notes ever tried to create anything. See `persistOrDrop` in SitePlanner.jsx for the call site.
/* ⛔ B1361683 — THE LOCAL LIST DOES NOT DROP A PROJECT UNTIL THE SERVER HAS CONFIRMED THE DELETE.
 *
 * This used to remove the record and `writeSites()` FIRST, then fire the cloud delete and hand the
 * caller its promise. That ordering is a second, independent way to produce the exact lie
 * B1358128 (×2) produced by a different route, and it survives that fix completely: once the id
 * arrives the write goes out, but if the write is REJECTED — offline, an RLS/ownership mismatch, a
 * team member deleting a teammate's shared project, a 5xx — the project is already gone from
 * `planarfit:sites:cloud:<uid>`. It then stays gone across a full reload (the picker reads that
 * cache), while the row is untouched in Postgres, so it comes back days later on another device or
 * after a cache clear. That is the frightening half of the report, and it is a data-integrity
 * property, not a latency preference: a delete that never reached the cloud is not a delete, and
 * must not be shown as one.
 *
 * So the order is now: tombstone → ask the server → remove locally ONLY on a confirmed removal.
 *   • THE TOMBSTONE STILL GOES FIRST, and that is deliberate — it is what stops an in-flight
 *     autosave from resurrecting the row during the round trip (B372/B757), and it has to be armed
 *     before the network call, not after it.
 *   • BUT IT IS ROLLED BACK ON A FAILED DELETE. A project that is still on screen because its
 *     delete failed must still be editable and savable; leaving a tombstone on it would poison
 *     `saveSite`'s resurrection guard for that id — exactly the permanent poisoning B1202176
 *     recorded from the other direction. A failed delete must leave NOTHING behind.
 *   • The raster eviction moved inside the confirmed path too: a delete that did not happen must
 *     not throw away that plan's cached images.
 *   • The logged-out / `tombstone:false` paths are UNCHANGED and still remove synchronously —
 *     there is no server there to confirm anything, and nothing was ever pushed to it.
 *
 * Callers are unaffected by the reordering: every one of them (`deletePlan` and `deleteSiteGroup`
 * in SitePlannerApp.jsx, `deleteSiteGroup` below) already awaits this promise before calling
 * `refreshSites()`, so the list they rebuild still reflects the settled outcome.
 * Guard: `test/deleteConfirmedBeforeLocal.test.js` (mutation-proven both ways).
 */
export function deleteSite(id, { tombstone = true } = {}) {
  const all = Object.values(readSharedStore());   // read the WHOLE list before the plan leaves it (below) — read-only
  /* The local half, run only once the outcome is known (or immediately when there is no server to
   * ask). Re-reads the store rather than closing over `sites`, so a write that landed during the
   * round trip is not clobbered by a stale snapshot. */
  const removeLocally = () => {
    removeSite(id);                                  // B2165120: drop this plan's entry; the rest of the store is not rewritten
    // B1525088 (NEW-1) — a delete is identity-relevant (the site should vanish from the map/Sites
    // panel/switcher everywhere it's mounted), so it rides the same shared channel saveSite's
    // identity-writes use.
    notifySitesListChanged();
    /* ⛔ NEW-1 — EVICT BY REFERENCE, NEVER BY PREFIX. This evicted `raster:${id}:*` blindly, and a
     * duplicate carries the SOURCE plan's `idbKey` (⧉ Duplicate plan copies the overlay record
     * wholesale) — so deleting the source plan wiped the device copy for every plan copied from it.
     * Same defect as the overlay delete, one tier down and with a bigger blast radius. Ask which of
     * this plan's rasters no SURVIVING plan still names, and keep the rest. `all` still contains the
     * plan being deleted, which is required: its own keys are what we are deciding about, and its
     * reference is excluded BY ID inside the rule rather than by being absent from the list. */
    if (id) {
      let keep = new Set();
      try {
        keep = idbKeysHeldByOtherPlans(all, id);
        const kept = idbKeysReleasableOnPlanDelete(all, id).kept;
        if (kept.length) // LOUD-FAILURE: say that a cached image was KEPT for a sibling plan
          reportClientEvent("plan-delete-raster-retained", "kept cached images a sibling plan still references", {
            id, kept: kept.map((k) => ({ key: k.key, heldBy: k.heldBy })),
          });
      } catch (_) { /* never let cache bookkeeping change what gets swept */ }
      // Sweep this plan's raster namespace (evicting genuine orphans, B474 #13/#24) while SPARING
      // every key a surviving plan still names — a duplicate carries the source plan's idbKey.
      idbDeleteByPrefix(`raster:${id}:`, { keep });
    }
    if (getCurrentSiteId() === id) setCurrentSiteId(null);
  };
  if (tombstone) {
    recentlyDeleted.add(id); // in-tab tombstone so no in-flight flush can resurrect it this session (B372)
    if (activeUid() && id) recordSiteTombstone(activeUid(), id, Date.now()); // B757 — DURABLE tombstone: survives reload so a failed/offline cloud delete can't resurrect the plan on the next pull
  }
  // A never-tombstoned drop never pushed anything to the cloud either (that's the whole premise —
  // nothing to protect against resurrection means nothing to soft-delete), and a signed-out plan
  // has no cloud copy at all: both remove immediately, exactly as before.
  if (!tombstone || !activeUid()) {
    removeLocally();
    return Promise.resolve({ ok: true, skipped: true });
  }
  // Return the cloud-removal result so the caller can report an honest failure / no-op (B372).
  // TEAM: cloudDelete scopes by id and lets RLS decide (owner or team-admin) — a regular member
  // can't delete a teammate's shared project; that surfaces as removed:0, and the project now STAYS
  // VISIBLE rather than vanishing locally while the row lives on server-side.
  return cloudDelete(activeUid(), id).then(async (res) => {
    if (res && res.ok !== false && (res.skipped || (res.removed || 0) > 0)) { removeLocally(); return res; }
    /* ⛔ ZERO ROWS IS TWO DIFFERENT ANSWERS AND THEY MUST NOT BE CONFLATED, or this fix trades one
     * data lie for a worse bug. `removed: 0` means the UPDATE matched nothing, which is EITHER
     * "the server refused / cannot see this row" (RLS or ownership — a real failure, the row lives
     * on, keep it) OR "the server has no such row at all" (a plan that only ever existed on this
     * device and was never pushed — nothing to confirm, and refusing to delete it would strand it
     * on screen permanently, undeletable). Ask which, on this rare path only: an already-binned row
     * still MATCHES `.eq("id", …)` and so still counts as removed, so this branch is genuinely
     * uncommon and never costs an ordinary delete a second round trip. An INCONCLUSIVE check
     * (offline, a blip) keeps the project — the safe direction is always to keep. */
    if (res && res.ok !== false && (res.removed || 0) === 0) {
      const status = await cloudCheckDeleted(activeUid(), id).catch(() => ({ ok: false }));
      if (status && status.ok && !status.exists) { removeLocally(); return { ...res, ok: true, serverHadNoRow: true }; }
    }
    /* NOT CONFIRMED — leave the project exactly where it was, and leave nothing behind that would
     * stop the user working on it or trying again. The caller surfaces the failure (LOUD-FAILURE);
     * silently keeping it on screen with no message would be its own lie. */
    recentlyDeleted.delete(id);
    if (activeUid() && id) clearSiteTombstone(activeUid(), id);
    reportClientEvent("delete-not-confirmed", "a delete was not confirmed by the server — the project was KEPT locally", { id, removed: (res && res.removed) ?? null, error: (res && res.error) || "" });
    if (res && res.ok !== false)
      return { ...res, ok: false, error: res.error || "The cloud copy could not be removed (it may belong to another account), so this project is still here." };
    return res;
  });
}
export function getCurrentSiteId() { try { return localStorage.getItem(CURRENT_KEY) || null; } catch (_) { return null; } }
export function setCurrentSiteId(id) { try { id ? localStorage.setItem(CURRENT_KEY, id) : localStorage.removeItem(CURRENT_KEY); } catch (_) {} }
