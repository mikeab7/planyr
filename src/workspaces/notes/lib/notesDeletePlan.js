/* What happens when someone picks Delete on a Notes page (owner constraint #65, 2026-11-30).
 *
 * Owner pick "D — ask only when subpages go": a page on its own is deleted at once and the Undo
 * toast is the way back; a page that would take subpages with it first shows, in the list, every
 * page that would go. This file is the PURE half of that rule — which pages a delete takes, whether
 * it asks, which branches the list must open so every doomed page is visible, and the words.
 *
 * Every delete still goes to the Bin with its full cascade (`deleteNode`, TOMBSTONE-DELETES); this
 * file decides nothing about storage. */
import { findPage, subtreePageIds, displayTitle } from "./notesModel.js";

/** The plan for deleting `pageId` from `tree`.
 *  - `ids`: every page the delete takes, the page itself first (its whole subtree, every depth).
 *  - `ask`: true only when more than the page itself would go.
 *  - `open`: the ids of pages in the doomed branch that have children — the list opens exactly
 *    these so every doomed row is on screen while the question is up.
 *  Unknown page → `null` (nothing to delete). */
export function deletePlan(tree, pageId) {
  const hit = findPage(tree, pageId);
  if (!hit?.page) return null;
  const ids = subtreePageIds(hit.page);
  const open = [];
  const walk = (p) => { if ((p.pages || []).length) { open.push(p.id); p.pages.forEach(walk); } };
  walk(hit.page);
  return { pageId, title: displayTitle(hit.page.title), ids, count: ids.length, ask: ids.length > 1, open };
}

/** The strip's question, e.g. "These 3 pages go to the Bin". Only asked for 2+ pages. */
export const deleteQuestion = (count) => `These ${count} pages go to the Bin`;

/** The red button, e.g. "Delete 3 pages". */
export const deleteButtonLabel = (count) => (count === 1 ? "Delete page" : `Delete ${count} pages`);

/** The Undo toast's words after a delete. `count` includes the page itself. */
export function deletedToastText(title, count) {
  const name = `“${displayTitle(title)}”`;
  const others = count - 1;
  if (others <= 0) return `Deleted ${name}. It is in the Bin for 30 days.`;
  return `Deleted ${name} and ${others === 1 ? "1 subpage" : `${others} subpages`}. They are in the Bin for 30 days.`;
}

/** Which branches the question opened that the person had not opened themselves — closed again on
 *  Keep, so asking never leaves the list rearranged (a branch the person opened stays open). */
export function branchesToClose(openedForQuestion, expandedBefore) {
  const before = expandedBefore instanceof Set ? expandedBefore : new Set(expandedBefore || []);
  return (openedForQuestion || []).filter((id) => !before.has(id));
}
