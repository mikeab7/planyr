/* Colour maths for matching a colour picked off the SCREEN (`screenColor.js`). Pure, no environment probing.
 *
 * Why P3: a colour picked off the screen can come back in the SCREEN's numbers rather than the page's. Michael,
 * 2026-12-17, Goose Creek: the overlay's green is sRGB 125,149,94 and his pick came back 131,148,98, which is that
 * green written in Display P3 numbers to within 2. Chrome's eyedropper copies raw screen pixels with no colour
 * management (components/eye_dropper/eye_dropper_view.cc), so on any screen that is not plain sRGB (a wide-colour
 * laptop panel, a monitor with its own colour profile) the pick drifts by that screen's offset.
 */

const HEX = /^#?([0-9a-f]{6})$/i;

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const enc = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** "#rrggbb" (or "rrggbb") → [r, g, b] 0–255, or null. */
export function rgbOf(hex) {
  const m = HEX.exec(String(hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const hexOf = (rgb) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

// Linear-light sRGB → linear Display P3 and back. Rows sum to 1, so greys are untouched.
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

function convert(hex, M) {
  const rgb = rgbOf(hex);
  if (!rgb) return hex;
  const c = rgb.map((v) => lin(v / 255));
  return hexOf(M.map((row) => enc(clamp01(row[0] * c[0] + row[1] * c[1] + row[2] * c[2])) * 255));
}

/** sRGB hex → the same colour written in Display P3 numbers (what a wide-colour screen holds for it). */
export const srgbToP3Hex = (hex) => convert(hex, SRGB_TO_P3);
/** Display P3 numbers → sRGB hex (out-of-gamut channels clip). */
export const p3ToSrgbHex = (hex) => convert(hex, P3_TO_SRGB);

/** CIELAB (D65) of an [r, g, b] 0–255 sRGB triple. */
export function labOf(rgb) {
  const [r, g, b] = rgb.map((v) => lin(v / 255));
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Perceived colour difference (CIE76 ΔE on Lab): about 1 is a just-noticeable difference side by side. */
export function deltaE(a, b) {
  const p = labOf(a), q = labOf(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
