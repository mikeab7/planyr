/* projectNotesMove.js — what happens to a project's NOTES when the project is deleted or restored, the one
 * writer behind the delete confirmation's Notes tick box on every door (owner pick "B", 2026-12-21):
 *   • ticked ("delete", the default) → `binProjectNotesWith`: after the project delete is CONFIRMED, every
 *     note filed under it goes to the Notes bin tagged as deleted with the project;
 *   • unticked ("move-out")          → `moveProjectNotesOut`: FIRST, before the delete, the notes are unfiled
 *     to "Not in a project", so nothing is left under a dead project;
 *   • restoring the project          → `restoreProjectNotesWith`: the tagged notes come back with it.
 * The notes module is reached by a dynamic import on purpose: it must not ride a route that never deletes a
 * project. `say(message, ms, kind)` is the door's own notice (a toast or banner) — a failure is said, never
 * swallowed (LOUD-FAILURE). Notes are keyed by the project's GROUP id; pass that, never a plan id. */
import { activeUid } from "./projects.js";

const link = () => import("../../workspaces/notes/lib/notesProjectLink.js");
const notesWord = (n) => (n === 1 ? "1 note" : `${n} notes`);

export function moveProjectNotesOut(projectId, say) {
  const failed = () => say("Those notes couldn't be moved, so they are still filed under the deleted project.");
  return link()
    .then((notes) => {
      const r = notes.moveNotesBetweenProjects(activeUid(), projectId, null);
      if (!r.ok) say(r.error || "Those notes couldn't be moved, so they are still filed under the deleted project.");
      else if (r.moved) say(`${notesWord(r.moved)} moved to “Not in a project”.`, 5000, "notice");
      return r;
    })
    .catch(() => { failed(); return { ok: false, moved: 0 }; });
}

/* ⛔ CALL ONLY AFTER THE PROJECT DELETE HAS SUCCEEDED. Binning first and then having the cloud refuse the
 * project delete would leave a live project with its notes in the bin. */
export function binProjectNotesWith(projectId, say) {
  const failed = () => say("The project was deleted, but its notes couldn't be — they are still in Notes under the deleted project.", 9000);
  return link()
    .then((notes) => {
      const r = notes.binNotesWithProject(activeUid(), projectId);
      if (!r.ok) say(r.error || "The project was deleted, but its notes couldn't be — they are still in Notes under the deleted project.", 9000);
      return r;
    })
    .catch(() => { failed(); return { ok: false, binned: 0 }; });
}

export function restoreProjectNotesWith(projectId, say) {
  const failed = () => say?.("The project is back, but its notes couldn't be restored with it — find them in the Notes bin.", 9000);
  return link()
    .then((notes) => {
      const r = notes.restoreNotesWithProject(activeUid(), projectId);
      if (!r.ok) say?.(r.error || "The project is back, but its notes couldn't be restored with it — find them in the Notes bin.", 9000);
      return r;
    })
    .catch(() => { failed(); return { ok: false, restored: 0 }; });
}

/** One entry for a door: apply the confirmation's Notes choice around its own delete.
 *  `runDelete()` performs the project delete and resolves `true` only when it really succeeded. */
export async function deleteProjectWithNotes(groupId, notesChoice, runDelete, say) {
  if (notesChoice === "move-out") await moveProjectNotesOut(groupId, say);
  const deleted = await runDelete();
  if (deleted && notesChoice === "delete") await binProjectNotesWith(groupId, say);
  return deleted;
}
