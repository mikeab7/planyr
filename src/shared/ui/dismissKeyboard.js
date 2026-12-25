/* dismissKeyboard — put the on-screen keyboard away at the moment typing is clearly FINISHED
 * (picked a search result, pressed Search/Done, saved or cancelled a form, started dragging the map).
 *
 * TOUCH DEVICES ONLY (`(pointer: coarse)`): with a mouse and a physical keyboard there is no
 * on-screen keyboard to close, and dropping focus would break keyboard-only use (Tab/Enter flow,
 * "pick a result and keep typing"). Only blurs a field that actually opens a keyboard; a focused
 * rating slider, button or the map itself is never touched. Do NOT call it where someone is still
 * typing (adding several dishes in a row). iOS closes the keyboard when the focused field blurs. */
import { isCoarsePointer } from "./coarsePointer.js";

const NO_KEYBOARD = /^(range|button|submit|checkbox|radio|reset|file|color|image|hidden)$/i;

/** PURE — does focusing this element put a keyboard on screen? */
export function opensKeyboardEl(el) {
  if (!el || !el.tagName) return false;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") return !NO_KEYBOARD.test(el.type || "text");
  return !!el.isContentEditable;
}

/** Blur the focused text field on a touch device. Returns true when it blurred something. */
export function dismissKeyboard(doc = typeof document !== "undefined" ? document : undefined) {
  if (!doc || !isCoarsePointer()) return false;
  const el = doc.activeElement;
  if (!opensKeyboardEl(el) || typeof el.blur !== "function") return false;
  el.blur();
  return true;
}
