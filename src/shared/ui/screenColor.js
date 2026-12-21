/* A colour picked off the screen lands on the colour that is REALLY there (Michael, 2026-12-17/18, Goose Creek:
 * "I did a color match to the fill color of the architect's site plan … it doesn't match correctly"; "I would just
 * pick the color on the screen").
 *
 * The OS / Chrome eyedropper copies the screen's raw pixel, which is the page's colour only on a plain sRGB screen
 * (`colorSpace.js` says why). So the pick flow is unchanged, and the value it returns is checked against the colours
 * the app knows are drawn right now (the flat colours of each visible overlay, and the fills the person chose): when
 * the pick is within `SNAP_LIMIT` of one of them, or of how a wide-colour screen writes it, the pick IS that colour.
 * Anything further away is a deliberately different colour and is kept exactly as picked.
 *
 * The host (the Site Planner) registers what is on screen with `setScreenColorSource`; `NativeColorInput.jsx` asks.
 */
import { rgbOf, hexOf, srgbToP3Hex, deltaE } from "./colorSpace.js";

/* Michael's pick sat 1.2 from the overlay green's wide-colour form (3.9 from the green itself); an exact pixel on a
 * plain screen sits under 1. A darker green 4.7 away is plainly a different colour side by side, so the snap stays
 * inside 3: close enough to be the same paint, never close enough to swallow a colour chosen on purpose. */
export const SNAP_LIMIT = 3;

/** The candidate a picked colour snaps to, or null. `candidates`: hex strings, best (most area) first. Pure. */
export function snapTarget(picked, candidates, limit = SNAP_LIMIT) {
  const p = rgbOf(picked);
  if (!p || !candidates || !candidates.length) return null;
  let best = null, bestD = Infinity;
  for (const c of candidates) {
    const rgb = rgbOf(c);
    if (!rgb) continue;
    const d = Math.min(deltaE(p, rgb), deltaE(p, rgbOf(srgbToP3Hex(hexOf(rgb)))));
    if (d < bestD - 1e-9) { best = hexOf(rgb); bestD = d; }
  }
  return best && bestD <= limit ? best : null;
}

/** The colour to store for a picked one: the on-screen colour it was picked from, else the pick unchanged. Pure. */
export function snapPicked(picked, candidates, limit = SNAP_LIMIT) {
  const t = snapTarget(picked, candidates, limit);
  return t && t.toLowerCase() !== String(picked).toLowerCase() ? t : picked;
}

/** The flat colours of an image: every colour covering at least `minShare` of its pixels, most area first. Pure.
 * `data` is RGBA bytes (ImageData.data); transparent pixels are ignored. */
export function paletteFromPixels(data, { minShare = 0.002, max = 64 } = {}) {
  const counts = new Map();
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    counts.set(k, (counts.get(k) || 0) + 1);
    total++;
  }
  if (!total) return [];
  const floor = Math.max(1, total * minShare);
  return [...counts.entries()].filter(([, n]) => n >= floor).sort((a, b) => b[1] - a[1]).slice(0, max)
    .map(([k]) => "#" + k.toString(16).padStart(6, "0"));
}

/* ---- the one registry: what is drawn on screen right now ---- */
let source = null;
/** The host registers a function returning on-screen colours (hex, best first); returns an unregister. */
export function setScreenColorSource(fn) {
  source = fn;
  return () => { if (source === fn) source = null; };
}
/** The colours currently on screen (empty when no host registered or it fails). */
export function screenColors() {
  try { return (source && source()) || []; } catch (_) { return []; }
}
/** What a native colour input's pick should store. */
export const storedPick = (picked) => snapPicked(picked, screenColors());
