/* projectMenuModel.js — the ONE row list of the project menu (owner decision 2026-12-14, option A:
 * "make them one full menu identical everywhere"). Pure: no React, no storage, no network.
 *
 * Two doors used to build two different menus for the same project (the Map's Sites list / marker
 * right-click, and the header project switcher in every other module). Both now render THIS list
 * through `ProjectMenu.jsx`, so the rows, their order and their words cannot drift apart:
 *
 *   header (project name)
 *   Status ×5                                   (`status`)
 *   Deal dates                                   (`dates`)
 *   Share with team — state, scope, a row per team, Make private   (`share`; owner only)
 *   Pin to top / Unpin                           (`pin`)
 *   Rename                                       (`rename`)
 *   Duplicate                                    (`duplicate`; only where a real duplicate exists)
 *   Delete project                               (`delete`)
 *
 * Owner words (2026-12-14): no "…" after Rename, Deal dates or Delete project, and no "Share" tag on a
 * team row — a team row is just the team's name, and a team the project is already shared with shows a
 * ✓. The "…" is a promise of a follow-up dialog; every one of these acts straight away or opens its own
 * obvious next step, so the label stays a plain word.
 */
import { STATUSES } from "../../workspaces/site-planner/lib/siteStatus.js";

/* ⛔ THE DELETE CONFIRMATION (owner pick "B", 2026-12-21). Deleting a project deletes EVERYTHING filed in it
 * by default, notes included ("the notes should get deleted too, honestly, but it should be clear that I'm
 * deleting the notes"), and the box says so as a TICKED LIST: Site plans (always, so its box is locked on)
 * and Notes (ticked; untick to keep them, which files them under "Not in a project" so nothing is left
 * under a dead project). Everything ticked goes to Recently deleted / the Notes bin together and comes back
 * together when the project is restored. Pure, so the words and the action can never disagree. Options A
 * (list + "Delete project and 3 notes"), C (type the name) and D (one sentence) were NOT chosen.
 *
 * `census` is the Notes census: null/"loading" | { state: "failed" } | { state: "ready", noteCount, pageCount }. */
export function deleteConfirmModel({ name, unsaved = false, census = null, keepNotes = false, days = 30 } = {}) {
  const who = name || "this project";
  if (unsaved) {
    return {
      intro: `“${who}” hasn't been saved yet — there's nothing on the server (or this device) to delete. Closing it just leaves it behind; it won't be in Recently deleted.`,
      rows: [], footer: null, notesUnknown: false, confirmLabel: "Close", opts: { notes: "leave" },
    };
  }
  const notes = census && census.state === "ready" ? census.noteCount || 0 : 0;
  const subpages = notes ? Math.max(0, (census.pageCount || 0) - notes) : 0;
  const notesUnknown = !!(census && census.state === "failed");
  if (!notes) {
    return {
      intro: `“${who}” and all of its plans move to Recently deleted. You can restore it from the project switcher for ${days} days.`,
      rows: [], footer: null, notesUnknown, confirmLabel: "Delete", opts: { notes: "leave" },
    };
  }
  /* NOTES, THEN SUBPAGES — never a total (a note with one page under it is one note). */
  const notesText = `${notes === 1 ? "1 note" : `${notes} notes`}${subpages ? `, ${subpages === 1 ? "1 subpage" : `${subpages} subpages`}` : ""}`;
  return {
    intro: `Everything ticked is deleted with “${who}”. Untick anything you want to keep.`,
    rows: [
      { key: "plans", label: "Site plans", detail: "All of its plans", checked: true, locked: true },
      { key: "notes", label: "Notes", detail: notesText, checked: !keepNotes, locked: false, count: notes },
    ],
    footer: `${keepNotes ? `The ${notes === 1 ? "note stays" : `${notes} notes stay`} in Notes, under “Not in a project”. ` : ""}Restore from Recently deleted for ${days} days.`,
    notesUnknown,
    confirmLabel: keepNotes ? "Delete project, keep notes" : "Delete everything",
    opts: { notes: keepNotes ? "move-out" : "delete" },
  };
}

/* The team ids a project is shared with. A project carries one `teamId` today; the model accepts a
 * single id so a second shape cannot appear without this file changing. */
const sharedWith = (teamId) => (teamId ? String(teamId) : null);

/** Is this project pinned? A pin may be stored under the project's GROUP id (the header switcher) or,
 *  on older pins made from the Map, under the representative plan's own id — both count. */
export function isProjectPinned(pinnedIds, project) {
  const ids = pinnedIds || [];
  if (!project) return false;
  const keys = [project.groupId, project.id].filter(Boolean);
  return keys.some((k) => ids.includes(k));
}

/** The pinned list after toggling this project's pin. ONE key per project (its group id, falling back
 *  to its own id); unpinning removes every key the project could have been stored under, so an old
 *  plan-id pin never lingers. Newest pin first. */
export function togglePinnedIds(pinnedIds, project) {
  const ids = pinnedIds || [];
  const key = project.groupId || project.id;
  if (isProjectPinned(ids, project)) {
    const drop = new Set([project.groupId, project.id].filter(Boolean));
    return ids.filter((x) => !drop.has(x));
  }
  return [key, ...ids];
}

/**
 * Build the menu. Returns { title, sections: [{ id, rows: [...] }] } — a section is a group between
 * two hairlines; a row is `{ kind, … }` (see `ProjectMenu.jsx` for how each kind renders).
 *
 * @param {object} p
 * @param {string} p.name           project name (the header line)
 * @param {string} [p.status]       current status key
 * @param {string|null} [p.teamId]  team the project is shared with, if any
 * @param {boolean} [p.owned]       the signed-in person owns it (only owners may share)
 * @param {Array<{id:string,name:string}>} [p.teams]  teams the person belongs to
 * @param {"loading"|"ready"|"failed"} [p.teamsStatus]  whether that list has been read yet. While it is
 *        loading (or the read failed) the share block SAYS so instead of disappearing — the first menu
 *        opened after a page load used to have no sharing rows at all (live check V2671322).
 * @param {boolean} [p.pinned]
 * @param {object} p.can            which rows exist here: status, dates, share, pin, rename, duplicate, delete
 */
export function buildProjectMenu({ name, status, teamId, owned = true, teams = [], teamsStatus = "ready", pinned = false, can = {} } = {}) {
  const sections = [];
  if (can.status) {
    sections.push({
      id: "status",
      rows: STATUSES.map((st) => ({ kind: "status", key: st, current: st === status })),
    });
  }
  if (can.dates) sections.push({ id: "dates", rows: [{ kind: "dates" }] });

  if (can.share && teamsStatus === "loading") {
    sections.push({ id: "share", rows: [{ kind: "note", text: "Loading your teams…", testId: "project-share-loading" }] });
  } else if (can.share && teamsStatus === "failed") {
    sections.push({ id: "share", rows: [{ kind: "note", text: "Couldn't load your teams — sharing isn't available right now. Open this menu again to retry.", testId: "project-share-failed" }] });
  } else if (can.share && teams.length > 0) {
    if (!owned) {
      sections.push({ id: "share", rows: [{ kind: "note", text: "Shared by a teammate" }] });
    } else {
      const on = sharedWith(teamId);
      const rows = [
        { kind: "shareState", shared: !!on, teamId: on },
        { kind: "shareScope" },
        ...teams.map((t) => ({ kind: "team", id: t.id, name: t.name, on: on === t.id })),
      ];
      if (on) rows.push({ kind: "makePrivate" });
      sections.push({ id: "share", rows });
    }
  }

  const manage = [];
  if (can.pin) manage.push({ kind: "pin", pinned: !!pinned, label: pinned ? "Unpin" : "Pin to top" });
  if (can.rename) manage.push({ kind: "rename", label: "Rename" });
  if (can.duplicate) manage.push({ kind: "duplicate", label: "Duplicate" });
  if (can.delete) manage.push({ kind: "delete", label: "Delete project" });
  if (manage.length) sections.push({ id: "manage", rows: manage });

  return { title: name || "Project", sections };
}

/** Every row's visible label that the model itself decides (statuses and team names come from their
 *  own sources). Used by the guard that no label ends in an ellipsis. */
export function modelLabels(menu) {
  const out = [];
  for (const s of menu.sections) for (const r of s.rows) {
    if (r.label) out.push(r.label);
    if (r.kind === "dates") out.push("Deal dates");
    if (r.kind === "makePrivate") out.push("Make private");
    if (r.kind === "team") out.push(r.name);
  }
  return out;
}
