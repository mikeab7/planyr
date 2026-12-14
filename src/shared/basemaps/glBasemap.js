/* glBasemap — the /food GLOBE map's style, as PURE data (no DOM, no maplibre import: unit-tested).
 *
 * WHY THIS EXISTS (owner, 2026-12-08: "go for the globe thing"). /food used to be a flat Leaflet map
 * with roads and names laid over it by a small MapLibre helper. Leaflet can only draw a flat world, so
 * zoomed all the way out it showed a rectangle with empty bands above and below. The map is now
 * MapLibre GL itself with its GLOBE projection: zoomed out you see a ball, and as you zoom in it
 * flattens smoothly into the ordinary street-level map. No tilt, no 3D terrain (owner: globe only).
 *
 * One style carries: a dark backdrop, the aerial photo (through the `planyr-aerial://` tile protocol,
 * which swaps the provider's "Map data not yet available" grey tile for the parent tile), and — for
 * Hybrid only — the shared vector roads / names / lines (the SAME layers the Site Plan map draws,
 * `vectorStyle.js`). The restaurant pins are added on top by FoodMap (a data layer, never baked in here).
 * Satellite = photo only; Hybrid = photo + roads + names (owner 2026-12-05: no "Names & lines" option).
 *
 * ZOOM NUMBERS. The app's constants (MIN_PIN_ZOOM 15, FLY_TO_ZOOM 16…) are in LEAFLET zoom — what the
 * owner has seen for months. MapLibre counts 512-px tiles, so its zoom is one lower for the same view
 * (`VECTOR_ZOOM_OFFSET`). `leafletToGl` / `glToLeaflet` are the only conversion. */
import { VECTOR_SOURCE, VECTOR_ZOOM_OFFSET, IMAGERY_GRADE } from "./basemaps.js";
import { buildVectorStyle, absoluteGlyphsUrl } from "./vectorStyle.js";

export const AERIAL_PROTOCOL = "planyr-aerial";
export const leafletToGl = (z) => z - VECTOR_ZOOM_OFFSET;
export const glToLeaflet = (z) => z + VECTOR_ZOOM_OFFSET;

/* The container colour shown where an aerial tile has not arrived (mirrors --aerial-gap-bg) and the
 * colour of empty space around the globe. */
export const BACKDROP = "#2a3324";
export const SPACE = "#0b1018";

/* The deepest zoom the aerial photo itself has (Leaflet numbering is what basemaps.js records). */
export function imageryMaxZoom(choice) { return choice.imagery.maxNative; }

/* Tile size to ask MapLibre for: on a high-density screen a 128-px size makes it request one level
 * deeper and draw each 256-px picture at half size — the same sharpness `detectRetina` gave Leaflet. The
 * source's own `maxzoom` stays the provider's ceiling, so the request can never land on the placeholder. */
export function imageryTileSize(dpr) { return Number(dpr) > 1 ? 128 : 256; }

/* The vector sub-style (roads/names/lines) a choice adds, or null for Satellite. */
export function vectorPart(choice, origin) {
  if (!choice) return null;
  /* Satellite stays the photo, plus ONLY country lines and country names (owner 2026-12-09). */
  if (!choice.vector) {
    if (!choice.countryOverlay) return null;
    const c = buildVectorStyle(choice.countryOverlay, absoluteGlyphsUrl(choice.countryOverlay, origin), { mode: "countries" });
    return { source: c.sources.vec, layers: c.layers };
  }
  const s = buildVectorStyle(choice.vector, absoluteGlyphsUrl(choice.vector, origin), { includePois: false, mode: "hybrid", boundaries: true });
  return { source: s.sources.vec, layers: s.layers };
}

/* Paint for the aerial layer: Hybrid is tone-graded (a touch darker, a touch less saturated), Satellite is raw. */
export function imageryPaint(choice) {
  return choice.graded
    ? { "raster-brightness-max": IMAGERY_GRADE.brightness, "raster-saturation": -(1 - IMAGERY_GRADE.saturate), "raster-fade-duration": 120 }
    : { "raster-brightness-max": 1, "raster-saturation": 0, "raster-fade-duration": 120 };
}

/* The whole starting style for a basemap choice. */
export function buildFoodStyle(choice, { origin = "", dpr = 1 } = {}) {
  const vec = vectorPart(choice, origin);
  const style = {
    version: 8,
    name: "planyr-food-globe",
    projection: { type: "globe" },
    glyphs: absoluteGlyphsUrl(VECTOR_SOURCE, origin),
    // A faint atmosphere rim while the globe is showing; gone by the time the map has flattened.
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.9, 5, 0.7, 8, 0] },
    sources: {
      imagery: {
        type: "raster",
        tiles: [`${AERIAL_PROTOCOL}://${choice.imageryKey}/{z}/{y}/{x}`],
        tileSize: imageryTileSize(dpr),
        maxzoom: imageryMaxZoom(choice),
      },
    },
    layers: [
      { id: "backdrop", type: "background", paint: { "background-color": BACKDROP } },
      { id: "imagery", type: "raster", source: "imagery", paint: imageryPaint(choice) },
    ],
  };
  if (vec) { style.sources.vec = vec.source; style.layers.push(...vec.layers); }
  return style;
}

/* The smallest zoom (MapLibre numbering) at which the whole globe fits the container: diameter of the
 * ball = 512·2^z / π CSS px. 0.9 leaves a little space round it. Never below 0.4. */
export function globeMinZoom(width, height) {
  const side = Math.min(width || 0, height || 0);
  if (!(side > 0)) return 1;
  return Math.max(0.4, Math.log2((0.9 * side * Math.PI) / 512));
}

/* Bounds safe to hand the database: lat clamped, lng wrapped into [-180, 180], never NaN. */
export function safeBounds({ south, north, west, east }) {
  const lat = (v) => Math.max(-85, Math.min(85, Number.isFinite(v) ? v : 0));
  const lng = (v) => Math.max(-180, Math.min(180, Number.isFinite(v) ? v : 0));
  const spans = Number.isFinite(west) && Number.isFinite(east) && east - west >= 360;
  return { south: lat(south), north: lat(north), west: spans ? -180 : lng(west), east: spans ? 180 : lng(east) };
}
