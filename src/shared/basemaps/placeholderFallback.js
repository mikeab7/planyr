/* Aerial tiles that say "Map data not yet available" — never shown, replaced by the parent tile (overzoom).
 *
 * WHY. Esri World Imagery (and USGS) answer a tile they do not have with a flat grey picture reading
 * "Map data not yet available" and HTTP 200 — not a 404 — so Leaflet's `maxNativeZoom` (a single
 * global ceiling, z19 for Esri) cannot know that a remote area (Tahiti, open ocean, small islands)
 * only has imagery to z15 or so, and the tile error path never fires. Owner (2026-12-05): "I go to
 * someplace new and it just says imagery not available, and then it loads it … figure out how
 * professional software handles that."
 *
 * HOW PROFESSIONAL CLIENTS DO IT (Google/Apple/Mapbox GL/Esri's own SDKs): a tile that is missing at
 * the wanted level is drawn from the nearest ancestor that exists, cropped and scaled up (soft, but
 * never a placeholder, never a hole). We do the same: every freshly loaded tile is checked for the
 * placeholder's signature (a uniform neutral grey); if it is one, the tile is replaced by the
 * matching quarter/eighth/… of the nearest real ancestor tile. Nothing is painted until the
 * replacement is ready (Leaflet only reveals a tile when its `done` fires), so the placeholder is
 * never visible even for a frame. If no ancestor within MAX_LEVELS_UP exists, the tile is left
 * TRANSPARENT (the dark aerial backdrop shows) rather than showing the placeholder text.
 *
 * Needs `crossOrigin: true` on the layer (Esri/USGS send CORS headers) so pixels can be read; if the
 * canvas is tainted anyway the tile is treated as real and shown as-is (LOUD-FAILURE: console.warn once).
 *
 * Pure helpers (`isPlaceholderPixels`, `parentOf`) are unit-tested without a browser. */

export const MAX_LEVELS_UP = 6;
const SAMPLE = 64; // the tile is shrunk to SAMPLE x SAMPLE before it is judged
const CACHE_MAX = 48;

/** RGBA pixel array (length 4*n) → true when it looks like the provider's "no data" tile:
 *  the great majority of pixels (>= 88%) are one light neutral grey (median luma 170..245, channel
 *  spread <= 8, within 8 of the median). The placeholder's own text and tile-corner specks are PURE
 *  WHITE and sit outside that band, and on iPhone Safari the 256 → 64 shrink samples them sparsely, so
 *  one stray white pixel must not rescue the tile (the 2026-12-08 Bora Bora recurrence: the old
 *  every-pixel test failed on any pixel brighter than 245). Real imagery, even fog or open ocean,
 *  carries colour or texture across far more than 12% of the tile. */
export function isPlaceholderPixels(data) {
  const n = Math.floor(data.length / 4);
  if (n < 4) return false;
  const lumas = new Array(n);
  let opaque = 0;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] >= 250) opaque++;
    lumas[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
  }
  if (opaque < n * 0.95) return false; // transparent: not the provider's opaque grey
  const m = [...lumas].sort((a, b) => a - b)[n >> 1];
  if (m < 170 || m > 245) return false;
  let near = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 8 && Math.abs(lumas[i] - m) <= 8) near++;
  }
  return near >= n * 0.88;
}

/** The ancestor tile k levels up, and the sub-square of it that covers tile (x, y).
 *  Returns { x, y, z, sx, sy, size } with sx/sy/size as FRACTIONS of the parent (0..1). */
export function parentOf(z, x, y, k) {
  const f = 2 ** k;
  return { z: z - k, x: Math.floor(x / f), y: Math.floor(y / f), sx: (x % f) / f, sy: (y % f) / f, size: 1 / f };
}

const fill = (tpl, x, y, z) => String(tpl).replace("{x}", x).replace("{y}", y).replace("{z}", z).replace("{r}", "");

const cache = new Map(); // url -> Promise<{ canvas } | null> (null = placeholder / missing)
function remember(url, p) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(url, p);
  return p;
}

function judge(img) {
  const c = document.createElement("canvas");
  c.width = c.height = SAMPLE;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
  return isPlaceholderPixels(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data); // throws if tainted
}

let warnedTaint = false;
function safeJudge(img) {
  try { return judge(img); } catch (e) {
    if (!warnedTaint) { warnedTaint = true; console.warn("placeholderFallback: tile pixels unreadable (CORS); showing tiles as-is", e); }
    return false;
  }
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/* A real (non-placeholder) ancestor tile, as an image, or null. Cached so the four children of one
 * parent, and a pan back over the same ground, share one download. */
function realTile(url) {
  const hit = cache.get(url);
  if (hit) return hit;
  return remember(url, loadImage(url).then((img) => (img && !safeJudge(img) ? img : null)));
}

/** Build the replacement picture for tile (x, y, z): the nearest real ancestor, cropped and scaled
 *  to 256. Resolves to a canvas, or null when no ancestor within MAX_LEVELS_UP exists. */
export async function overzoomCanvas(template, z, x, y) {
  for (let k = 1; k <= MAX_LEVELS_UP && z - k >= 0; k++) {
    const p = parentOf(z, x, y, k);
    const img = await realTile(fill(template, p.x, p.y, p.z));
    if (!img) continue;
    const w = img.naturalWidth || 256, h = img.naturalHeight || 256;
    const out = document.createElement("canvas");
    out.width = out.height = 256;
    const ctx = out.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, p.sx * w, p.sy * h, p.size * w, p.size * h, 0, 0, 256, 256);
    return out;
  }
  return null;
}

const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Patch one Leaflet TileLayer (instance, before it is added to a map). Idempotent; returns the layer.
 *  The layer must be created with `crossOrigin: true`. */
export function withPlaceholderFallback(layer) {
  if (!layer || layer.__placeholderFallback) return layer;
  layer.__placeholderFallback = true;
  const baseCreate = layer.createTile;
  layer.createTile = function (coords, done) {
    const tpl = this._url, z = this._getZoomForUrl();
    const tile = baseCreate.call(this, coords, (err, img) => {
      if (err || !img || img.__fallbackApplied || !safeJudge(img)) { done(err, img); return; }
      img.__fallbackApplied = true;
      overzoomCanvas(tpl, z, coords.x, coords.y).then((canvas) => {
        // Re-point the SAME <img> at the replacement; its next `load` is what reveals it.
        img.onload = () => done(null, img);
        img.onerror = () => done(null, img);
        img.src = canvas ? canvas.toDataURL("image/png") : BLANK;
      }, () => done(null, img));
    });
    return tile;
  };
  return layer;
}

/** True when a decoded picture (`<img>`, canvas or ImageBitmap) is the provider's "no data" tile.
 *  Shared with the globe map's tile protocol (`aerialProtocol.js`). Unreadable pixels count as real. */
export function imageIsPlaceholder(img) { return safeJudge(img); }
