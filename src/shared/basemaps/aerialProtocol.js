/* aerialProtocol — the `planyr-aerial://<source>/{z}/{y}/{x}` tile protocol for the globe map.
 *
 * It does for MapLibre what `withPlaceholderFallback` does for Leaflet (PR 3119 / 3121): Esri (and USGS)
 * answer a tile they do not have with a flat grey "Map data not yet available" picture and HTTP 200, so
 * the map cannot tell. Here every tile is fetched, JUDGED (`isPlaceholderPixels`, the same test), and a
 * placeholder is replaced by the matching piece of the nearest real parent tile (`overzoomCanvas`); with
 * no usable ancestor it becomes a transparent tile (the dark backdrop shows) — the placeholder text is
 * never drawn. A good tile is passed through byte-for-byte.
 *
 * Registered once per page on the app's MapLibre (`registerAerialProtocol`). The handler runs on the main
 * thread (it needs canvas). LOUD-FAILURE: a network failure rejects, so MapLibre reports a tile error. */
import { BASEMAPS } from "./basemaps.js";
import { AERIAL_PROTOCOL } from "./glBasemap.js";
import { imageIsPlaceholder, overzoomCanvas } from "./placeholderFallback.js";

const fill = (tpl, z, y, x) => String(tpl).replace("{z}", z).replace("{y}", y).replace("{x}", x);

/* Pure: `planyr-aerial://esri/12/1700/1100` → { key, z, y, x } (or null). */
export function parseAerialUrl(url) {
  const m = new RegExp(`^${AERIAL_PROTOCOL}://([a-z0-9-]+)/(\\d+)/(\\d+)/(\\d+)`).exec(String(url));
  return m ? { key: m[1], z: Number(m[2]), y: Number(m[3]), x: Number(m[4]) } : null;
}

async function transparentTile() {
  const c = document.createElement("canvas"); c.width = c.height = 1;
  return createImageBitmap(c);
}

export async function loadAerialTile(params, abortController) {
  const t = parseAerialUrl(params.url);
  const src = t && BASEMAPS[t.key];
  if (!src) throw new Error(`aerial tile: unknown source in ${params.url}`);
  const res = await fetch(fill(src.tiles, t.z, t.y, t.x), { signal: abortController && abortController.signal, mode: "cors" });
  if (!res.ok) throw new Error(`aerial tile ${res.status}`);
  const buf = await res.arrayBuffer();
  let bitmap = null;
  try { bitmap = await createImageBitmap(new Blob([buf])); } catch (_) { return { data: buf }; } // undecodable here: let MapLibre decode (and report) it
  if (!imageIsPlaceholder(bitmap)) return { data: buf };
  const canvas = await overzoomCanvas(src.tiles, t.z, t.x, t.y);
  return { data: canvas ? await createImageBitmap(canvas) : await transparentTile() };
}

let registered = false;
export function registerAerialProtocol(maplibre) {
  if (registered) return;
  registered = true;
  maplibre.addProtocol(AERIAL_PROTOCOL, loadAerialTile);
}
