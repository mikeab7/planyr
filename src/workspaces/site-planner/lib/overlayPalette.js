/* The flat colours of a placed overlay, for the screen-colour snap (`shared/ui/screenColor.js`): when Michael picks a
 * colour off the architect's site plan, the pick lands on the plan's REAL colour even though his screen handed the
 * eyedropper a slightly different one (2026-12-17, Goose Creek).
 *
 * One decode per image source, cached; the image is drawn small with smoothing OFF so a flat fill keeps its exact
 * colour (a smoothed downscale would invent in-between shades at every edge). Runs once per overlay source, never per
 * view change (VIEW-INDEPENDENT-ONCE). A source the browser will not let us read (a cross-origin image with no CORS)
 * gives an empty palette, never an error.
 */
import { paletteFromPixels } from "../../../shared/ui/screenColor.js";

const MAX_SIDE = 400;
const cache = new Map(); // src → string[] (ready) | Promise

export function overlayPaletteNow(src) {
  const v = cache.get(src);
  return Array.isArray(v) ? v : null;
}

export function loadOverlayPalette(src) {
  if (!src || typeof document === "undefined") return Promise.resolve([]);
  const have = cache.get(src);
  if (have) return Array.isArray(have) ? Promise.resolve(have) : have;
  const p = new Promise((resolve) => {
    const img = new Image();
    if (!/^(blob:|data:)/.test(src)) img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * k)), h = Math.max(1, Math.round((img.naturalHeight || 1) * k));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, w, h);
        resolve(paletteFromPixels(ctx.getImageData(0, 0, w, h).data));
      } catch (_) { resolve([]); }
    };
    img.onerror = () => resolve([]);
    img.src = src;
  }).then((pal) => { cache.set(src, pal); return pal; });
  cache.set(src, p);
  return p;
}

/* Which overlays are actually drawn: shown, not the stored map snapshot (that is the aerial, not a drawing). */
const drawn = (overlays) => (overlays || []).filter((o) => o && o.src && o.visible !== false && !o.fromMap);

/** Start decoding every drawn overlay's palette (each source once). */
export function warmOverlayPalettes(overlays) {
  for (const o of drawn(overlays)) loadOverlayPalette(o.src);
}

/** The colours on screen right now, best first: each drawn overlay's flat colours, then the fills the person chose
 * (so matching one element to another's colour lands exactly too). Pure over the cache. */
export function plannerScreenColors({ overlays, els, parcels, markups } = {}) {
  const out = [];
  for (const o of drawn(overlays)) out.push(...(overlayPaletteNow(o.src) || []));
  for (const list of [els, parcels, markups]) for (const x of list || []) if (x && typeof x.fill === "string") out.push(x.fill);
  return out;
}
