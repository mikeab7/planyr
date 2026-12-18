/* The OS colour picker's numbers, translated to the page's colour space (Michael, 2026-12-17, Goose Creek:
 * "I did a color match to the fill color of the architect's site plan … whenever I match the color, it doesn't
 * match correctly").
 *
 * WHY. `<input type="color">` in Chrome / Edge on a Mac opens the macOS colour panel, and Chromium moves colours
 * across that boundary in DEVICE RGB, the display's own colour space, in BOTH directions:
 *   · in:  `color_panel_bridge.mm` `didChooseColor:` → `colorUsingColorSpace:deviceRGBColorSpace` →
 *          `skia::NSDeviceColorToSkColor` (no sRGB matching);
 *   · out: `Show` / `SetSelectedColor` → `skia::SkColorToDeviceNSColor`.
 * The page paints that value as sRGB. On a wide-colour Mac screen (Display P3: every MacBook Pro / Air since 2016,
 * Studio Display, iMac) the panel's magnifier samples the SCREEN pixel in P3 numbers, so a colour picked off the
 * overlay comes back more saturated than the thing it was picked from. Measured on his screenshot: overlay green
 * sRGB 125,149,94 (= P3 130,148,100), picked value 131,148,98. (Chrome's own EyeDropper API is NOT affected: it
 * matches to sRGB via `CGColorRefToSkColor`.)
 *
 * THE FIX. Only where that pairing exists (a Chromium browser on macOS, on a screen reporting the P3 gamut) the
 * native input is fed `toNative(stored)` (sRGB → P3 numbers, so the panel shows the colour the page paints) and its
 * result is read back through `fromNative(value)` (P3 numbers → sRGB). Everywhere else both are the identity.
 * Pure maths + one environment probe; `NativeColorInput.jsx` is the one place an <input type="color"> lives.
 */

const HEX = /^#?([0-9a-f]{6})$/i;

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const enc = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// Linear-light sRGB → linear Display P3 and back (both D65, both the sRGB transfer curve), from the CSS Color 4
// primaries. Rows sum to 1 so white / grey / black are untouched.
const SRGB_TO_P3 = [
  [0.8224621, 0.1775380, 0.0000000],
  [0.0331941, 0.9668058, 0.0000000],
  [0.0170827, 0.0723974, 0.9105199],
];
const P3_TO_SRGB = [
  [1.2249401, -0.2249404, 0.0000000],
  [-0.0420569, 1.0420571, 0.0000000],
  [-0.0196376, -0.0786361, 1.0982735],
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0")).join("");

function convert(hex, M) {
  const m = HEX.exec(String(hex || "").trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255));
  return toHex(M.map((row) => enc(clamp01(row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))));
}

/** sRGB hex → the same colour written in Display P3 numbers. */
export const srgbToP3Hex = (hex) => convert(hex, SRGB_TO_P3);
/** Display P3 numbers → the sRGB hex the page should store (out-of-gamut channels clip). */
export const p3ToSrgbHex = (hex) => convert(hex, P3_TO_SRGB);

/** Does this browser hand the OS picker's colours over in the display's P3 numbers? Pure over its inputs. */
export function nativePickerIsP3({ userAgent = "", brands = [], platform = "", maxTouchPoints = 0, p3 = false } = {}) {
  if (!p3) return false;
  const mac = /mac/i.test(platform) || /Macintosh/.test(userAgent);
  if (!mac || maxTouchPoints > 1) return false; // an iPad asking for the desktop site also says "Macintosh"
  const chromium = brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b && b.brand))
    || (/(Chrome|Chromium|Edg)\//.test(userAgent) && !/CriOS|EdgiOS/.test(userAgent));
  return chromium;
}

function probe() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  try {
    const p3 = !!(window.matchMedia && window.matchMedia("(color-gamut: p3)").matches);
    const uad = navigator.userAgentData;
    return nativePickerIsP3({
      userAgent: navigator.userAgent || "",
      brands: (uad && uad.brands) || [],
      platform: (uad && uad.platform) || navigator.platform || "",
      maxTouchPoints: navigator.maxTouchPoints || 0,
      p3,
    });
  } catch (_) { return false; }
}

/* Read at CALL time (the window can move to another screen), so nothing is cached. A test may pin it. */
let forced = null;
export const __setNativeP3ForTest = (v) => { forced = v; };
const active = () => (forced === null ? probe() : forced);

/** The value to give a native colour input for a stored (sRGB) colour. */
export const toNative = (hex) => (active() && HEX.test(String(hex || "").trim()) ? srgbToP3Hex(hex) : hex);
/** The stored (sRGB) colour for a value a native colour input reported. */
export const fromNative = (hex) => (active() && HEX.test(String(hex || "").trim()) ? p3ToSrgbHex(hex) : hex);
