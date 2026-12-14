/* projectMetaWrite.js — the ONE writer of a project's STATUS and DEAL DATES (owner decision 2026-12-14:
 * one project menu everywhere, so status and dates must be settable from the header in every module,
 * not only from the Map).
 *
 * Both used to live inside SitePlannerApp, wired to its own banner and toast state, which is why only
 * the Map menu could set them. The write itself — every plan in the project's group, local first, then
 * one cloud push per plan, with the refused-write and failed-push paths named — is now here, and the
 * two callers (the Site Planner workspace and the header's project menu) differ only in HOW they say a
 * thing went wrong, which they pass in as `hooks`:
 *
 *   hooks.refused(message, redo)      a plan's device write was refused (store full, etc.): say so, offer redo
 *   hooks.pushFailed(message, retry)  a cloud push failed: the change is on this device, it will catch up
 *   hooks.changed()                   the local write landed (refresh whatever lists projects)
 *   hooks.statusChanged({label, prevStatus, status, undo})   a status really changed (offer Undo)
 *
 * LOUD-FAILURE: a refusal or a failed push is never swallowed. The failed push is also recorded in the
 * cloud-write failure log (so the shared "Retry" banner can replay it) and reported as telemetry.
 * Heavy: imports storage.js — reach it only through a dynamic import from chrome code (the header).
 */
import { loadSite, loadPlansOfGroup, saveSite, groupOf, lastSaveRefusal, pushSiteToCloud, notifySitesListChanged } from "./storage.js";
import { saveRefusedMessage } from "./planMint.js";
import { STATUS_META } from "./siteStatus.js";
import { reportClientEvent } from "../../../shared/telemetry/clientErrors.js";
import { recordCloudWriteFailure, WHAT_STATUS, WHAT_DATES } from "../../../shared/cloud/writeFailureLog.js";

const NOOP = () => {};

// Save `patch` onto every plan of the project that `id` belongs to, then push each plan once.
function writeGroupPatch(id, patch) {
  const rec = loadSite(id);
  if (!rec) return null;
  const groupId = groupOf(rec);
  const plans = loadPlansOfGroup(groupId);
  // filter, not find: every plan must still be attempted even after one refuses.
  const refusedPlan = plans.filter((s) => !saveSite({ id: s.id, ...patch }) && lastSaveRefusal(s.id))[0];
  const refusal = refusedPlan ? lastSaveRefusal(refusedPlan.id) : null;
  const pushed = Promise.all(plans.map((s) => pushSiteToCloud(s.id).then((r) => !(r && r.ok === false)).catch(() => false)))
    .then((oks) => oks.every(Boolean));
  return { rec, groupId, plans, refusal, pushed };
}

/** Set a project's status (every plan in its group). Returns true when the project was found. */
export function setProjectStatus(id, status, hooks = {}) {
  const h = { refused: NOOP, pushFailed: NOOP, changed: NOOP, statusChanged: NOOP, ...hooks };
  const w = writeGroupPatch(id, { status });
  if (!w) return false;
  const prevStatus = w.rec.status; // captured BEFORE the write, for the Undo
  if (w.refusal) h.refused(saveRefusedMessage("The status change", w.refusal.reason), () => setProjectStatus(id, status, hooks));
  w.pushed.then((ok) => {
    if (ok) return;
    // Record the GROUP, not one plan: this write touched every plan in it (a `siteId` entry replays against one row).
    recordCloudWriteFailure({ what: WHAT_STATUS, kind: "status", groupId: w.groupId, error: "background push failed (site status)" });
    h.pushFailed("The status change may not have fully synced to the cloud — it's saved on this device, and it'll catch up on your next edit or reload.",
      () => setProjectStatus(id, status, hooks));
    reportClientEvent("cloud-push-failed", "background push failed (site status)", { id });
  });
  notifySitesListChanged();
  h.changed();
  if (prevStatus && prevStatus !== status) {
    h.statusChanged({
      label: w.rec.site || w.rec.name || "This project",
      prevStatus, status,
      statusLabel: STATUS_META[status]?.label || status,
      undo: () => setProjectStatus(id, prevStatus, hooks),
    });
  }
  return true;
}

/** Set a project's deal dates; `patch` names only the field(s) that changed, e.g. {loiDate: "2026-09-12"}. */
export function setProjectDates(id, patch, hooks = {}) {
  const h = { refused: NOOP, pushFailed: NOOP, changed: NOOP, ...hooks };
  const w = writeGroupPatch(id, patch);
  if (!w) return false;
  if (w.refusal) h.refused(saveRefusedMessage("The deal-date change", w.refusal.reason), () => setProjectDates(id, patch, hooks));
  w.pushed.then((ok) => {
    if (ok) return;
    recordCloudWriteFailure({ what: WHAT_DATES, kind: "dates", groupId: w.groupId, error: "background push failed (site dates)" });
    h.pushFailed("The date change may not have fully synced to the cloud — it's saved on this device, and it'll catch up on your next edit or reload.",
      () => setProjectDates(id, patch, hooks));
    reportClientEvent("cloud-push-failed", "background push failed (site dates)", { id });
  });
  notifySitesListChanged();
  h.changed();
  return true;
}
