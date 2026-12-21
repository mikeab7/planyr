/* compMarkerIcon — the map marker for a comp / supply record. Deliberately a DIFFERENT silhouette from
 * sitePinIcon (site-planner/MapFinder.jsx: one-size symbol circle, colored by status; NEW-1) so a
 * record can never be mistaken for a project pin on the same map: a small flat diamond (square for a
 * sale, triangle for land). Pure: no Leaflet import here, so this is unit-testable; the caller wraps
 * the returned spec in `L.divIcon`.
 */

/* ---- THE LIFECYCLE PIN (owner picks 2026-12-14 "B · Fill up" and 2026-12-21 "barricade rim", constraint #78) ----
 * One teal for every BUILDING record; what changes is the outline and how full the diamond is:
 *   proposed   dashed outline                      (under_construction + ucStatus "planned")
 *   building   yellow-and-black barricade rim      (under_construction, any other status but delivered)
 *   available  heavy solid outline                 (available space, or a delivered building)
 *   leased     solid diamond                       (lease)
 *   sold       plain navy SQUARE                   (building_sale: just a sale comp, no fill meaning)
 *   land       sand TRIANGLE                       (land)
 * THE FILL MEANS ONLY HOW LEASED / PRE-LEASED THE BUILDING IS, never construction progress (a striped
 * "being built" fill was tried and read as partly leased). The pin stays the size it has always been. */
export const PIN = {
  building: "#0E9AA7", // design-exempt: map-marker colour on a photograph, fixed across themes like the keyline
  line: "#0B7E89", // design-exempt: map-marker outline colour, a shade under the fill
  sold: "#1E3A8A", // design-exempt: map-marker colour, navy = a sale
  land: "#D9BC8C", // design-exempt: map-marker colour, sand = raw land
  landRim: "#8A6D3B", // design-exempt: map-marker outline colour for the sand triangle
  ink: "#1B2430", // design-exempt: the dark half of the barricade rim
  tape: "#FFC61A", // design-exempt: safety yellow, the light half of the barricade rim
  other: "#6b6b6b", // design-exempt: unknown record type, neutral
};
const WHITE = "#fff"; // design-exempt: map-marker keyline white on a photograph

const TYPE_COLOR = {
  land: PIN.landRim,
  building_sale: PIN.sold,
  lease: PIN.building,
  under_construction: PIN.building,
  available: PIN.building,
};

/** The colour that stands for a record TYPE off the pin (parcel outline, KML tint). Every building
 * record is the one teal now; a sale is navy; land is the triangle's brown rim. */
export function compMarkerColor(compType) {
  return TYPE_COLOR[compType] || PIN.other;
}

/** A partly leased building must LOOK partly leased on a pin this small: a sliver at the bottom or a
 * hairline gap at the top would read as empty / full, so any share strictly between 0 and 1 is held
 * inside this band. Exactly 0 and exactly 1 stay empty and full. */
export const PARTIAL_FILL_BAND = [0.25, 0.75];
const shareOf = (v) => {
  if (v == null || v === "" || !Number.isFinite(Number(v))) return 0;
  return Math.min(1, Math.max(0, Number(v)));
};

/** What a record's pin shows: `{ kind, fill }` (fill = share leased or pre-leased, 0..1). Takes a
 * comp record, or a bare type string (the pin for that type with nothing leased yet). Pure. */
export function compPinState(compOrType) {
  const c = typeof compOrType === "string" ? { compType: compOrType } : (compOrType || {});
  switch (c.compType) {
    case "lease": return { kind: "leased", fill: 1 };
    case "building_sale": return { kind: "sold", fill: 1 };
    case "land": return { kind: "land", fill: 1 };
    case "under_construction": {
      const fill = shareOf(c.ucPreleasedPct == null || c.ucPreleasedPct === "" ? null : Number(c.ucPreleasedPct) / 100);
      const kind = c.ucStatus === "planned" ? "proposed" : c.ucStatus === "delivered" ? "available" : "building";
      return { kind, fill };
    }
    case "available": {
      // Available SF out of the building's size, when both are known; otherwise nothing is claimed leased.
      const bldg = Number(c.bldgSizeSf), open = Number(c.leaseSizeSf);
      const known = c.bldgSizeSf != null && c.bldgSizeSf !== "" && c.leaseSizeSf != null && c.leaseSizeSf !== "" && bldg > 0 && open >= 0 && open <= bldg;
      return { kind: "available", fill: known ? shareOf(1 - open / bldg) : 0 };
    }
    default: return { kind: "other", fill: 1 };
  }
}

/** Plain words for a pin, for a tooltip or a legend row. */
export function compPinLabel(state) {
  const pct = state.fill > 0 && state.fill < 1 ? `, ${Math.round(state.fill * 100)}% leased` : "";
  switch (state.kind) {
    case "proposed": return `Proposed${state.fill >= 1 ? ", fully pre-leased" : pct.replace("leased", "pre-leased")}`;
    case "building": return `Under construction${state.fill >= 1 ? ", fully pre-leased" : pct.replace("leased", "pre-leased")}`;
    case "available": return state.fill >= 1 ? "Delivered, fully leased" : `Available${pct}`;
    case "leased": return "Leased";
    case "sold": return "Sold";
    case "land": return "Land sale";
    default: return "Record";
  }
}

/** The legend's rows, in life order. One list, read by the Map's pin key (and any future legend). */
export const PIN_LEGEND = [
  { label: "Proposed", state: { kind: "proposed", fill: 0 } },
  { label: "Under construction", state: { kind: "building", fill: 0 } },
  { label: "Under construction, half pre-leased", state: { kind: "building", fill: 0.5 } },
  { label: "Available, empty", state: { kind: "available", fill: 0 } },
  { label: "Available, half leased", state: { kind: "available", fill: 0.5 } },
  { label: "Leased", state: { kind: "leased", fill: 1 } },
  { label: "Sold", state: { kind: "sold", fill: 1 } },
  { label: "Land sale", state: { kind: "land", fill: 1 } },
];

// Geometry lives in a 14-unit box centred on (7,7); the selected pin is the same drawing scaled.
const C = 7;
const dia = (R) => `M${C},${C - R}L${C + R},${C}L${C},${C + R}L${C - R},${C}Z`;
const R_BODY = 5.3; // the diamond inside its white keyline
/** The part of a diamond of half-diagonal R below the level that leaves `p` of its HEIGHT filled. */
function gaugePath(R, p) {
  if (p <= 0) return "";
  if (p >= 1) return dia(R);
  const y = R - 2 * R * p; // level, relative to the centre (+ is down)
  if (y >= 0) return `M${C - (R - y)},${C + y}L${C + (R - y)},${C + y}L${C},${C + R}Z`;
  return `M${C - (R + y)},${C + y}L${C + (R + y)},${C + y}L${C + R},${C}L${C},${C + R}L${C - R},${C}Z`;
}
const bandFill = (p) => (p <= 0 || p >= 1 ? p : Math.min(PARTIAL_FILL_BAND[1], Math.max(PARTIAL_FILL_BAND[0], p)));
const keyline = (d) => `<path data-pin-keyline="1" d="${d}" fill="${WHITE}" stroke="${WHITE}" stroke-width="2.8" stroke-linejoin="round"/>`;

function pinBody({ kind, fill }) {
  if (kind === "sold") {
    const h = 4.2, d = `M${C - h},${C - h}H${C + h}V${C + h}H${C - h}Z`;
    return keyline(d) + `<path d="${d}" fill="${PIN.sold}"/>`;
  }
  if (kind === "land") {
    const d = `M${C},${C - 5}L${C + 5.2},${C + 3.9}L${C - 5.2},${C + 3.9}Z`;
    return keyline(d) + `<path d="${d}" fill="${PIN.land}" stroke="${PIN.landRim}" stroke-width="1" stroke-linejoin="round"/>`;
  }
  const body = dia(R_BODY);
  if (kind === "other") return keyline(body) + `<path d="${body}" fill="${PIN.other}"/>`;
  if (kind === "leased") return keyline(body) + `<path d="${body}" fill="${PIN.building}" stroke="${PIN.line}" stroke-width="0.8" stroke-linejoin="round"/>`;
  const p = bandFill(fill);
  if (kind === "building") {
    // The barricade rim IS the outline: a dark edge, safety yellow, black bars. Nothing leaves the pin.
    const rim = dia(R_BODY - 0.95), inner = R_BODY - 1.9;
    return keyline(body) + `<path d="${body}" fill="${PIN.ink}"/>` +
      `<path d="${dia(inner)}" fill="${WHITE}"/>` + (p > 0 ? `<path d="${gaugePath(inner, p)}" fill="${PIN.building}"/>` : "") +
      `<path d="${rim}" fill="none" stroke="${PIN.tape}" stroke-width="1.55"/>` +
      `<path data-pin-barricade="1" d="${rim}" fill="none" stroke="${PIN.ink}" stroke-width="1.55" stroke-dasharray="1.54 1.54" stroke-dashoffset="0.77"/>`;
  }
  const gauge = p > 0 ? `<path d="${gaugePath(R_BODY, p)}" fill="${PIN.building}"/>` : "";
  if (kind === "proposed") {
    return keyline(body) + `<path d="${body}" fill="${WHITE}"/>` + gauge +
      `<path data-pin-proposed="1" d="${dia(R_BODY - 0.6)}" fill="none" stroke="${PIN.line}" stroke-width="1.4" stroke-dasharray="2.2 1.5" stroke-dashoffset="1.1"/>`;
  }
  // available: a finished building with space open, heavy solid outline
  return keyline(body) + `<path d="${body}" fill="${WHITE}"/>` + gauge +
    `<path d="${dia(R_BODY - 0.85)}" fill="none" stroke="${PIN.line}" stroke-width="1.9" stroke-linejoin="round"/>`;
}

/** The marker's SVG. `compOrType` is a comp record (its status and how leased it is shape the pin) or
 * a bare type string. `size` overrides the drawn size (list dots, the legend); the map uses the
 * resting / selected sizes from `compMarkerSize`. No blur filter, ever (B850016): the white border is
 * a crisp solid shape behind the pin. */
export function compMarkerSvg(compOrType, { selected = false, size = null, state = null } = {}) {
  const w = size || (selected ? 17 : 14);
  const st = state || compPinState(compOrType);
  return `<svg width="${w}" height="${w}" viewBox="0 0 14 14" data-pin-kind="${st.kind}" style="overflow:visible">${pinBody(st)}</svg>`;
}

/** Marker anchor size — used by the Leaflet L.divIcon wrapper so the tag's CENTER (not a
 * corner) sits on the comp's coordinate. Kept in lockstep with `compMarkerSvg`'s own w/h —
 * B1628912 (NEW-1) sized both down together; drifting them apart puts a comp off its coordinate. */
export function compMarkerSize(selected = false) {
  const s = selected ? 17 : 14;
  return { size: [s, s], anchor: [s / 2, s / 2] };
}

/** NEW-1 (owner pick "S1", 2026-12-14 — "Show on map" from a comp record) — the ring a SELECTED comp
 * pin wears: the comp whose record is open, and the one the map just flew to. Two-tone (a white ring
 * inside a dark one) because the pin can sit on a white warehouse roof OR dark grass, and one colour
 * vanishes on one of them; plus a soft pulse that the `map-comp-ring-pulse` class animates three
 * times (never under prefers-reduced-motion, index.css). `size` is the drawn marker's own size (the
 * ring centres on it). Pure HTML string, no Leaflet. */
export function compSelectedRingHtml(size = 17) {
  const c = size / 2;
  const ring = 30, pulse = 44;
  return (
    `<span data-comp-selected-ring="1" aria-hidden="true" style="position:absolute;left:${c - ring / 2}px;top:${c - ring / 2}px;width:${ring}px;height:${ring}px;` +
    `box-sizing:border-box;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 2px #1B1E26;pointer-events:none;z-index:-1"></span>` + // design-exempt: two-tone keyline on a photograph (white roof AND dark grass), fixed across themes like the pin keyline
    `<span class="map-comp-ring-pulse" aria-hidden="true" style="position:absolute;left:${c - pulse / 2}px;top:${c - pulse / 2}px;width:${pulse}px;height:${pulse}px;` +
    `box-sizing:border-box;border-radius:50%;border:3px solid #1D9E75;pointer-events:none;z-index:-2"></span>` // design-exempt: the Site accent on a photograph, SVG/HTML string can't read var() reliably inside Leaflet's divIcon
  );
}
