/* THE one <input type="color"> in the app. Every native colour picker goes through it so the OS panel's numbers are
 * translated to the page's colour space in ONE place (`nativeColor.js` says why: Chrome on a wide-colour Mac hands the
 * page the screen's P3 numbers, so a colour picked off an overlay painted visibly off). Guard: repo-root `test/`
 * **nativeColorInput** fails on a raw `type="color"` anywhere else in `src/`.
 *
 * It takes the STORED (sRGB) colour as `value` / `defaultValue` and every handler receives an event whose
 * `target.value` is the STORED (sRGB) colour too, so a caller reads `e.target.value` exactly as before. The input's own
 * swatch is painted from the stored colour (`--native-swatch`, index.css), so the chip shows what the plan paints even
 * though the input itself holds the panel's numbers. MODULE-SCOPE-COMPONENTS.
 */
import { forwardRef } from "react";
import { toNative, fromNative } from "./nativeColor.js";

// The caller's handler sees the stored colour; everything else about the event (preventDefault, currentTarget, …)
// is the real event's. A value the input still holds unchanged maps back to the stored colour EXACTLY: P3 numbers are
// 8-bit too, so a saturated colour can drift a few units on a round trip, and a blur must never rewrite a colour
// nobody picked.
const translated = (e, stored) => {
  const raw = e && e.target ? String(e.target.value || "") : "";
  const value = stored && raw.toLowerCase() === String(toNative(stored)).toLowerCase() ? stored : fromNative(raw);
  return Object.create(e, { target: { value: { value }, enumerable: true } });
};
const wrap = (fn, stored) => (typeof fn === "function" ? (e) => fn(translated(e, stored)) : undefined);

const NativeColorInput = forwardRef(function NativeColorInput(
  { value, defaultValue, onInput, onChange, onBlur, onFocus, style, ...rest }, ref,
) {
  const shown = value !== undefined ? value : defaultValue;
  const valueProps = value !== undefined ? { value: toNative(value) } : defaultValue !== undefined ? { defaultValue: toNative(defaultValue) } : {};
  return (
    <input ref={ref} type="color" data-native-color={shown ? "1" : undefined} {...rest} {...valueProps}
      onInput={wrap(onInput, shown)} onChange={wrap(onChange, shown) || (value !== undefined ? () => {} : undefined)} onBlur={wrap(onBlur, shown)} onFocus={wrap(onFocus, shown)}
      style={{ ...(style || {}), ...(shown ? { "--native-swatch": shown } : null) }} />
  );
});

export default NativeColorInput;
