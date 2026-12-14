/* searchEscape.js — whose Escape is it? (QA 2026-12-14, owner: "the first Escape in the search box should only clear or close the search,
 * not the place card".)
 *
 * The place card closes on a WINDOW-level Escape (VisitPanel). The header search box is an <input type="search">: Escape there clears
 * its text (browser default) and closes its suggestion list — and the card used to close in the same press, two layers on one key.
 * The first Escape belongs to the search box whenever it still has something to give up (text in it, or an open suggestion list);
 * once it is empty and closed, the next Escape reaches the card as before. Pure: takes the event target, reads nothing else. */
export const SEARCH_BOX_TESTID = "food-search-box";

export function escapeBelongsToSearch(target) {
  if (!target || typeof target.getAttribute !== "function") return false;
  if (target.getAttribute("data-testid") !== SEARCH_BOX_TESTID) return false;
  const hasText = typeof target.value === "string" && target.value.length > 0;
  const listOpen = target.getAttribute("aria-expanded") === "true";
  return hasText || listOpen;
}
