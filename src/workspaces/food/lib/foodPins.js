/* foodPins — the Food map's pins as PURE data (no DOM, no maplibre import: unit-tested).
 *
 * The map draws every pin from ONE GeoJSON source through one circle layer (+ one symbol layer for the
 * always-on list names). This module turns "what pins exist and how they should look" into that source's
 * features, in the exact look the canvas markers had: size, white keyline, selected ring + soft halo, the
 * selected list's grow / ring / name, the hollow want-to-try ring on a soft white disc.
 *
 * Draw order is the sort key `o`: own places first, the quieter reference snapshot after (as before), each
 * pin's ring < halo < backing < the pin itself; the SELECTED pin and its decorations always sort on top.
 *
 * Fill colours are literals on purpose: a GL paint value has no CSS cascade to resolve `var(--x)` against. */

// Literal (not theme tokens) DELIBERATELY — see the header. `logged`/`manual` are the FALLBACK for a place he's visited but
// not yet rated — a RATED place uses colorForRating's 1-10 ramp instead (lib/ratingColor.js).
export const COLORS = {
  unlogged: "#8a8f98",
  logged: "#1D9E75",
  manual: "#E2572B",
  // "Want to try" (B669312) — a cool blue outside the warm 1-10 ramp, drawn HOLLOW, never filled.
  wishlist: "#3B7DDE",
};
// --accent-food, literal for the same reason — ties the selected pin's ring and halo to the panel's accent dot.
export const SELECTED_ACCENT = "#BE3B22";
// NEW-1 / B2088288 — a selected restaurant list: members grow by LIST_GROW, his other saved pins shrink by LIST_SHRINK.
export const LIST_GROW = 3;
export const LIST_SHRINK = 2;

export const PIN_SOURCE = "pins";
export const PIN_LAYER = "pins";
export const PIN_LABEL_LAYER = "pin-labels";
/* The kinds a tap can land on (decorations — ring, halo, backing — are never tappable). */
export const TAPPABLE_KINDS = ["dot", "hollow"];
export const EMPTY_PINS = Object.freeze({ type: "FeatureCollection", features: [] });

/* The MapLibre layers that draw the pins. `before` them go the basemap's vector roads/names. */
export function pinLayerSpecs() {
  return [
    {
      id: PIN_LAYER, type: "circle", source: PIN_SOURCE,
      layout: { "circle-sort-key": ["get", "o"] },
      paint: {
        "circle-radius": ["get", "r"], "circle-color": ["get", "c"], "circle-opacity": ["get", "fo"],
        "circle-stroke-width": ["get", "sw"], "circle-stroke-color": ["get", "sc"], "circle-stroke-opacity": 1,
        "circle-pitch-alignment": "viewport", "circle-pitch-scale": "viewport",
      },
    },
    {
      id: PIN_LABEL_LAYER, type: "symbol", source: PIN_SOURCE,
      filter: ["==", ["get", "perm"], 1],
      layout: {
        "text-field": ["get", "t"], "text-font": ["Noto Sans Medium"], "text-size": 12,
        "text-anchor": "left", "text-offset": [1.15, 0], "text-allow-overlap": true, "text-ignore-placement": true,
        "text-max-width": 14,
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "rgba(18, 26, 38, 0.8)", "text-halo-width": 1.4 },
    },
  ];
}

/* One pass over the data → the source's features + the tap index. `opts`: selectedKey, emphasisKeys (Set | null),
 * emphasisColor, strokeWeight. Call addPin / addHollowPin in DRAW ORDER, then finish(). */
export function createPinBuilder({ selectedKey = null, emphasisKeys = null, emphasisColor = null, strokeWeight = 3 } = {}) {
  const features = [];
  const index = [];      // tap targets: { lat, lon, radius, onClick } — a feature's `i` is its position here
  const emphasised = [];
  let seq = 0;
  let selectedDrawn = false;
  let selectedPos = null;

  const tierOf = (o) => {
    if (!emphasisKeys || !o.own) return "plain";
    return o.key != null && emphasisKeys.has(o.key) ? "on" : "off";
  };
  const radiusFor = (tier, base) => (tier === "on" ? base + LIST_GROW : tier === "off" ? Math.max(base - LIST_SHRINK, 3) : base);
  const push = (kind, lat, lon, props, o) => features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { kind, o, ...props } });

  function pin(hollow, lat, lon, color, title, onClick, opts) {
    const isSelected = opts.key != null && opts.key === selectedKey;
    if (isSelected) { selectedDrawn = true; selectedPos = [lat, lon]; }
    const tier = tierOf(opts);
    const base = radiusFor(tier, opts.radius ?? 7);
    const n = seq++;
    const key = (slot) => n * 4 + slot + (isSelected ? 1e8 : 0);
    if (tier === "on") {
      push("ring", lat, lon, { r: base + 4, sw: 3, sc: emphasisColor || SELECTED_ACCENT, c: "#000", fo: 0 }, key(0));
      emphasised.push(opts.key);
    }
    if (isSelected) push("halo", lat, lon, { r: base + 12, sw: 0, sc: "#000", c: SELECTED_ACCENT, fo: 0.22 }, key(1));
    const drawn = isSelected ? base + 5 : base;
    const common = { i: index.length, perm: tier === "on" ? 1 : 0 };
    if (hollow) {
      push("backing", lat, lon, { r: base, sw: 0, sc: "#fff", c: "#fff", fo: 0.35 }, key(2));
      push("hollow", lat, lon, { r: drawn, sw: isSelected ? 4 : strokeWeight + 1, sc: isSelected ? SELECTED_ACCENT : COLORS.wishlist, c: COLORS.wishlist, fo: 0, t: `${title} · want to try`, ...common }, key(3));
    } else {
      push("dot", lat, lon, { r: drawn, sw: isSelected ? 4 : strokeWeight, sc: isSelected ? SELECTED_ACCENT : "#fff", c: color, fo: opts.fillOpacity ?? 0.95, t: title, ...common }, key(3));
    }
    index.push({ lat, lon, radius: drawn, onClick });
  }

  return {
    addPin: (lat, lon, color, title, onClick, opts = {}) => pin(false, lat, lon, color, title, onClick, opts),
    addHollowPin: (lat, lon, title, onClick, opts = {}) => pin(true, lat, lon, null, title, onClick, opts),
    isSelectedDrawn: () => selectedDrawn,
    finish: () => ({ data: { type: "FeatureCollection", features }, index, selectedDrawn, selectedPos, emphasised }),
  };
}

/* Pure: which tap target a press hits. `projected` = [{ x, y, radius, onClick }] already in screen pixels. A touch
 * pointer resolves to the NEAREST centre within max(radius, minTapRadius) — never draw order (B668193); a mouse is exact
 * (the drawn radius plus a hair for the keyline). Returns the winning target or null. */
export function resolveTap(point, projected, { coarse = false, minTapRadius = 22 } = {}) {
  let best = null, bestDist = Infinity;
  for (const cand of projected) {
    const dist = Math.hypot(point.x - cand.x, point.y - cand.y);
    const limit = coarse ? Math.max(cand.radius, minTapRadius) : cand.radius + 1.5;
    if (dist <= limit && dist < bestDist) { bestDist = dist; best = cand; }
  }
  return best;
}
