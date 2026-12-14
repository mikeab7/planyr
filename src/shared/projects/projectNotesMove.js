/* projectNotesMove.js — "Move notes out & delete" (the one writer behind that button in the project menu's
 * delete confirmation, on every door). Notes filed under a project keep pointing at it after it is deleted;
 * this unfiles them FIRST ("Not in a project") so nothing is orphaned. The notes module is reached by a
 * dynamic import on purpose: it must not ride a route that never deletes a project.
 * `say(message, ms, kind)` is the door's own notice (a toast or banner) — a failure is said, never swallowed. */
import { activeUid } from "./projects.js";

export function moveProjectNotesOut(projectId, say) {
  const failed = () => say("Those notes couldn't be moved, so they are still filed under the deleted project.");
  return import("../../workspaces/notes/lib/notesProjectLink.js")
    .then((notes) => {
      const r = notes.moveNotesBetweenProjects(activeUid(), projectId, null);
      if (!r.ok) say(r.error || "Those notes couldn't be moved, so they are still filed under the deleted project.");
      else if (r.moved) say(`${r.moved === 1 ? "1 note" : `${r.moved} notes`} moved to “Not in a project”.`, 5000, "notice");
    })
    .catch(failed);
}
