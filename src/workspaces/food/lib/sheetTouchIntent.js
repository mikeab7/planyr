/* sheetTouchIntent — when does a finger on the place sheet's CONTENT stop being a tap?
 *
 * Issue #3136: on the owner's iPhone, taps on dish rows, "+ Add a dish", "✕ No" / "~ Maybe" and the
 * Skip toggle never became clicks (`had no matching click`, ~35 presses, all #/food). A tap is never
 * perfectly still: a finger drifts a few points. The sheet's content touch handler treated ANY drift
 * past 6 points as the start of a sheet pull (and cancelled the touch so no click follows); with the
 * sheet below its tallest stop an upward wobble is "the sheet rises", so the tapped row was also
 * somewhere else 900 ms later (the diagnostic's `moved: true`). iOS itself tolerates roughly 10 points
 * before a touch stops being a tap, so over the CONTENT the sheet now waits for a deliberate move.
 * The header / handle zone (a pure grab area, nothing there to tap) keeps the tight threshold.
 */
export const GRAB_SLOP_PX = 6;
export const CONTENT_SLOP_PX = 14;

/** Movement (px) a touch must exceed before its intent (sheet / scroll / sideways) is decided. */
export function slopFor(grab) {
  return grab ? GRAB_SLOP_PX : CONTENT_SLOP_PX;
}

/** True while the finger has not yet moved far enough to be anything but a tap. */
export function stillATap(dx, dy, grab) {
  return Math.max(Math.abs(dx), Math.abs(dy)) < slopFor(grab);
}
