import { useEffect, useState } from "react";
/* One answer to "is the primary input a finger?" (NEW-1). A panel or dialog that merely OPENS must
 * not take text focus on such a device — the on-screen keyboard would cover it. Fields the user
 * deliberately tapped to edit (rename, cell editors) are exempt and keep their own focus. */
export const isCoarsePointer = () => {
  try { return !!(typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches); } catch (_) { return false; }
};

/* B2671348 (2026-11-28) — the REACTIVE twin: "should controls be finger-sized?" is a question
 * about the INPUT, never about the window's width. A laptop at 150% display scaling plus a browser
 * zoom has a phone-width window and a MOUSE; keying 44px tap targets on width alone gave it giant,
 * stretched buttons (owner photo, Goose Creek › Notes). Updates live when a tablet docks a mouse. */
export const COARSE_POINTER_QUERY = "(pointer: coarse)";
export function useCoarsePointer() {
  const [coarse, setCoarse] = useState(isCoarsePointer);
  useEffect(() => {
    let mq; try { mq = window.matchMedia(COARSE_POINTER_QUERY); } catch (_) { return undefined; }
    const on = () => setCoarse(!!mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return coarse;
}

/* dismissKeyboard — put the on-screen keyboard away at the moment typing is clearly FINISHED
 * (picked a search result, pressed Search/Done, saved or cancelled a form, started dragging the map).
 *
 * TOUCH DEVICES ONLY (`(pointer: coarse)`): with a mouse and a physical keyboard there is no
 * on-screen keyboard to close, and dropping focus would break keyboard-only use (Tab/Enter flow,
 * "pick a result and keep typing"). Only blurs a field that actually opens a keyboard; a focused
 * rating slider, button or the map itself is never touched. Do NOT call it where someone is still
 * typing (adding several dishes in a row). iOS closes the keyboard when the focused field blurs. */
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
