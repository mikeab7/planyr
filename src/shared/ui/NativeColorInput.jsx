/* THE one <input type="color"> in the app. Every native colour picker goes through it, so a colour picked off the
 * screen is checked in ONE place against the colours really drawn there (`screenColor.js` says why: the eyedropper
 * copies the screen's raw pixel, which drifts from the page's colour on any screen that is not plain sRGB — Michael's
 * overlay match, 2026-12-17). Guard: repo-root `test/` **nativeColorInput** fails on a raw colour input elsewhere.
 *
 * Callers read `e.target.value` exactly as before; it is the colour to STORE. A value the input still holds unchanged
 * is handed back untouched, so a blur never rewrites a colour nobody picked. MODULE-SCOPE-COMPONENTS.
 */
import { forwardRef } from "react";
import { storedPick } from "./screenColor.js";

// The caller's handler sees the colour to store; everything else about the event (preventDefault, currentTarget, …)
// is the real event's.
const translated = (e, held) => {
  const raw = e && e.target ? String(e.target.value || "") : "";
  const value = held && raw.toLowerCase() === String(held).toLowerCase() ? held : storedPick(raw);
  return Object.create(e, { target: { value: { value }, enumerable: true } });
};
const wrap = (fn, held) => (typeof fn === "function" ? (e) => fn(translated(e, held)) : undefined);

const NativeColorInput = forwardRef(function NativeColorInput(
  { value, onInput, onChange, onBlur, onFocus, ...rest }, ref,
) {
  return (
    <input ref={ref} type="color" {...rest} {...(value !== undefined ? { value } : null)}
      onInput={wrap(onInput, value)} onChange={wrap(onChange, value) || (value !== undefined ? () => {} : undefined)}
      onBlur={wrap(onBlur, value)} onFocus={wrap(onFocus, value)} />
  );
});

export default NativeColorInput;
