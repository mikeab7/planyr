/* sliderGesture — pure gesture rules for the rating slider (RatingSlider.jsx). No React, no DOM.
 *
 * WHY THIS REPLACED the old scroll-guard hook (2026-12-05, owner: "I slide it and it doesn't stick, sometimes it removes my rating"):
 * the old guard let the NATIVE range input commit a value the instant a finger landed, then — if the finger's first real movement was
 * vertical (always true of a thumb drifting while it presses) — "put back" the value from before the touch. For an unrated slider
 * that value is null, so the rating was CLEARED; for a rated one the drag was undone. The fix is not to commit until the gesture is
 * known: a touch is PENDING until it either goes sideways (the slider's: commit and keep it for good), lifts without moving (a tap:
 * commit where it landed) or goes vertical (the card's: the browser sends pointercancel, nothing was ever committed, so there is
 * nothing to revert). A mouse or pen has no scroll to disambiguate and commits at once. */
import { THUMB_PX, ratingFraction, ratingFromClientX } from "./ratingScale.js";

export const GESTURE_SLOP_PX = 8;

/** What a still-pending touch has become, from where it landed: "drag" (sideways: the slider's), "scroll" (vertical: the card's), or "pending". */
export function classifyTouch(dx, dy, slop = GESTURE_SLOP_PX) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax <= slop && ay <= slop) return "pending";
  return ax >= ay ? "drag" : "scroll";
}

/** Press that lands ON the thumb should grab it where it is (no jump); anywhere else the thumb jumps to the finger.
 *  Returns the px to add to the pointer's x so the thumb keeps its offset from the finger. */
export function grabOffset(downX, rect, value) {
  if (value == null) return 0;
  const centre = rect.left + THUMB_PX / 2 + ratingFraction(value) * Math.max(1, rect.width - THUMB_PX);
  return Math.abs(downX - centre) <= THUMB_PX ? centre - downX : 0;
}

/** The rating for a pointer at `x` for a gesture that started with `offset`. */
export function valueForPointer(x, rect, offset = 0) {
  return ratingFromClientX(x + offset, rect);
}
