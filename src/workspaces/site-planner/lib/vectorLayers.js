/* Cached VECTOR GIS layers — FEMA flood zones + NWI wetlands (Site Planner).
 *
 * Plain-English: instead of asking the county/federal server for a fresh picture
 * (a flat "image" tile) every time the map moves, this pulls the actual SHAPES
 * (vectors — the flood-zone and wetland polygons themselves) once, draws them
 * locally, and remembers the last-good copy in the browser so they pop up instantly
 * next time. Real shapes also mean we can colour each zone by its risk and read its
 * attributes (zone letter, BFE) — not possible from a flat picture.
 *
 * This is the PURE engine: a registry-driven ArcGIS connector that mirrors
 * `jurisdiction.js` (one connector, parameterized per source) and rides the same
 * browser-local SWR cache (`gisCache.js`). It is deliberately free of Leaflet/DOM so
 * the heavy paging + geometry simplify can move to a Web Worker later. Everything
 * takes an injectable `fetchJson` + cache + clock so it unit-tests in Node with no
 * network and no browser.
 *
 * Screening-only, always: every source carries a `note` and the data's age; a flood
 * map or wetland line here is a flag to verify with the authority, never a legal
 * determination. When the area is too big or zoomed too far out (too many polygons),
 * `decideVectorOrImage` falls back to the flat image service so the map stays fast.
 */

import { GIS_SOURCES } from "../../../shared/gis/sources.js";
import { GIS_FETCH_TIMEOUT_MS, fetchArcgisJson, GisFetchError } from "./gisFetch.js";
import { OK_VECTOR_SOURCES } from "./oklahomaStatic.js"; // NEW-1 (Oklahoma screening)
import { pipelineStyleFor } from "./pipelineCommodity.js";
import { isShadedXSubtype } from "./floodZone.js";
/* B1990960 — the Georgia county / city rows behave exactly like the Texas ones (county names in capitals, city
 * names de-duplicated against the place-names layer). ONE definition, shared with the export path below in
 * exportSheet.js so screen and PDF cannot drift (PDF-PARITY). */
export const isCountyLinesId = (id) => id === "jur_county" || id === "ga_county" || id === "ca_county" || id === "nj_county" || id === "ny_county" || id === "tn_county" || id === "ms_county" || id === "ms_county_state" || id === "oh_county" || id === "fl_county" || id === "ok_county";
export const isCityLimitsId = (id) => id === "jur_city" || id === "ok_city" || id === "ga_city" || id === "ca_city"
  || id === "oh_city" || id === "nj_city" || id === "ny_city" || id === "ny_town" || id === "ny_village" // NEW-1 (NJ + NY): same behaviour as every other state's county / municipal rows
  || id === "tn_city" || id === "fl_city"; // B2521584 (Tennessee)

/* NEW-1 (owner 2026-11-05, Counties & Cities): the names of a county / city / ETJ layer stay on at EVERY zoom above their floor — they used to switch off at 13 / 14, which is
 * exactly the working zoom of a site plan, where nothing then named the ground the site stood on. The floor (`labelZoom.min`) is unchanged. */
export const PLACE_LABEL_MAX_ZOOM = 22;
export const placeLabelZoom = (source) => {
  const z = source && source.labelZoom;
  if (!z) return z;
  return isCountyLinesId(source.id) || isCityLimitsId(source.id) || source.id === "jur_etj" ? { min: z.min, max: PLACE_LABEL_MAX_ZOOM } : z;
};

/* NEW-1 (DFW ETJ) — the ETJ layer draws EVERY routed ETJ source, from the same list the identify
 * routes by, so the line you see is the line the screening reports (the B176 invariant). */
import { ETJ_SOURCES, normalizeFeature } from "./jurisdiction.js";
import { cityPolysFromGeoJson, netEtjFeatures, cutEtjBy } from "./etjNet.js";   // B2472945
import { etjNamesOf } from "./etjNames.js";

// ---------------------------------------------------------------------------
// Source registry — one row per layer. `query` drives the vector pull (endpoint,
// fields, paging, ttl, and the zoom/area gates that decide vector vs. flat image);
// `imageFallback` is the MapServer export used when vectors aren't appropriate.
// Adding a layer = adding a registry ROW, never new code (the jurisdiction.js rule).
//
// Detail TIERS (B694): a source may declare `query.tiers` — ordered coarse→fine, the
// first tier whose `maxZoom` covers the current zoom wins (no maxZoom = catch-all).
// A tier sets the SERVER-side generalization (`offsetDeg` → maxAllowableOffset: the
// agency thins the vertices before they ever cross the wire — same effect as our
// client Douglas–Peucker, minus the payload) and its cache scope: "all" = ONE
// source-level pull/entry (a statewide/region-wide boundary set — measured 2026-07-07:
// 254 TX counties @0.002° = 337 KB, H-GAC ETJ @0.001° = 204 KB, both under the 512 KB
// gisCache entry cap, so no per-county splitting); "bbox" = per-view pulls whose bbox
// snaps OUTWARD to a `cellDeg` grid so small pans reuse the same cache entry.
// ---------------------------------------------------------------------------
export const VECTOR_SOURCES = {
  fema: {
    id: "fema",
    label: "FEMA flood zones",
    style: "fema",
    // NOTE: sublayer index 28 = "Flood Hazard Zones" (the zone polygons) on the
    // public NFHL MapServer. FEMA occasionally renumbers the NFHL sublayers — this
    // must be live-verified against /NFHL/MapServer/layers; if it moved it's a
    // one-line registry edit here (and in imageFallback.layers below).
    query: {
      url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query",
      // DEPTH (Zone AO sheet-flow depth) + V_DATUM (datum honesty) joined for the
      // floodplain-mitigation engine (B707). keyRev busts the 30-day cache when the
      // field list changes — without it, stale attribute-less entries would serve
      // for a whole TTL (the same "registry retune must bust the cache" rule the
      // tier comment on vectorKey documents).
      keyRev: 2,
      outFields: ["FLD_ZONE", "ZONE_SUBTY", "SFHA_TF", "STATIC_BFE", "DEPTH", "V_DATUM"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // 30 days — flood layers move slowly
      minVectorZoom: 15,
      maxAreaDeg: 0.5,
    },
    imageFallback: { url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer", layers: [27, 28] },
    note: "FEMA NFHL flood zone — screening only; verify with the official FEMA Flood Map Service Center.",
  },
  // Base Flood Elevation LINES (S_BFE, B755) — the whole-foot water-surface contours
  // FEMA draws ACROSS the floodplain. On most AE reaches the zone polygon's STATIC_BFE
  // is the -9999 "none" sentinel, so the BFE actually lives here; the floodplain-
  // mitigation engine interpolates these lines at the fill to DERIVE a screening BFE.
  // Compute-only (no map render, no imageFallback). NOTE: sublayer index 16 = "Base
  // Flood Elevations" on the public NFHL MapServer — FEMA occasionally renumbers the
  // NFHL sublayers; live-verify against /NFHL/MapServer/layers, a one-line edit if moved.
  bfeLines: {
    id: "bfeLines",
    label: "FEMA Base Flood Elevation lines",
    style: "bfe",
    query: {
      url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/16/query",
      keyRev: 1,
      outFields: ["ELEV", "LEN_UNIT", "V_DATUM", "SOURCE_CIT"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // 30 days — flood layers move slowly
      minVectorZoom: 15,
      maxAreaDeg: 0.5,
    },
    note: "FEMA NFHL Base Flood Elevation lines — screening only; verify with the official FEMA Flood Map Service Center.",
  },
  // Regulatory Cross-Sections (S_XS, B755) — carry WSEL_REG (1% water surface at a
  // station). Its PARSE first ships now (B763): correct use groups by stream (WTR_NM)
  // and takes the highest WSEL_REG in the nearest reach — never a nearest-line distance
  // across unrelated creeks (the multi-foot silent-error class). keyRev 1→2 (B762): the
  // consumer now reads these attributes, so any pre-B763 attribute-less cache entry must
  // be discarded rather than served for a whole 30-day TTL.
  // NOTE: sublayer index 14 = "Cross-Sections" — same renumber caveat as bfeLines.
  crossSections: {
    id: "crossSections",
    label: "FEMA Cross-Sections",
    style: "xs",
    query: {
      url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/14/query",
      keyRev: 2,
      outFields: ["WSEL_REG", "WTR_NM", "STREAM_STN", "XS_LTR", "V_DATUM", "STRMBED_EL"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 15,
      maxAreaDeg: 0.5,
    },
    note: "FEMA NFHL regulatory cross-sections — screening only.",
  },
  wetlands: {
    id: "wetlands",
    label: "Wetlands (NWI)",
    style: "nwi",
    query: {
      url: "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0/query",
      outFields: ["WETLAND_TYPE", "ATTRIBUTE"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 15,
      maxAreaDeg: 0.5,
    },
    imageFallback: { url: "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer", layers: [0] },
    note: "NWI is for screening only — not a jurisdictional determination.",
  },

  /* Pipelines (RRC T-4) — vector LINE layer (B751). Reuses the SAME authoritative statewide RRC
   * service the Site Analysis pipeline count reads (sources.js `pipelines`, layer 13) so the map
   * and the analysis agree (the B517 invariant — one source of truth, no fork). Rendered as crisp
   * polylines colored by commodity (style "pipeline", fixed map-symbology hex, weight = hazard)
   * when zoomed in; falls back to the RRC `/export` raster (imageFallback) when zoomed far out —
   * statewide pipeline density is too heavy to draw as vector. The `outFields` are the registry's
   * exact columns (operator/commodity/diameter/status/system/county), so the click-identify reads
   * the same fields the analysis maps. */
  txrrc_pipe: {
    id: "txrrc_pipe",
    label: "Pipelines (TxRRC)",
    style: "pipeline",
    geometryType: "line",
    commodityField: GIS_SOURCES.pipelines.fields.commodity, // "COMMODITY_DESCRIPTION"
    sourceName: GIS_SOURCES.pipelines.provider, // "Railroad Commission of Texas (RRC) — statewide"
    // Click-identify rows (B751) — the same registry columns the analysis reads (one source of
    // truth). Commodity is the headline; diameter surfaces HERE since weight encodes hazard.
    identifyFields: [
      { label: "Operator", field: GIS_SOURCES.pipelines.fields.operator },
      { label: "Diameter", field: GIS_SOURCES.pipelines.fields.diameter, unit: "in" },
      { label: "Status", field: GIS_SOURCES.pipelines.fields.status },
      { label: "System", field: GIS_SOURCES.pipelines.fields.system },
    ],
    identifyNote: "RRC T-4 permit route — schematic, not a surveyed location.",
    query: {
      url: GIS_SOURCES.pipelines.serviceUrl + "/" + GIS_SOURCES.pipelines.layerId + "/query", // …/MapServer/13/query
      outFields: Object.values(GIS_SOURCES.pipelines.fields), // OPERATOR, COMMODITY_DESCRIPTION, DIAMETER, STATUS, SYSTEM_NAME, COUNTY_NAME
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 6000,
      ttl: 7 * 24 * 3600 * 1000, // RRC permit data updates continuously; a week keeps the cached copy fresh-ish
      minVectorZoom: 13,          // crisp vector at site / neighborhood zoom; raster below (statewide density)
      maxAreaDeg: 0.2,            // a county-plus view is too dense to pull/draw as vector → raster fallback
    },
    imageFallback: {
      url: GIS_SOURCES.pipelines.serviceUrl,
      layers: [GIS_SOURCES.pipelines.layerId], // [13] — the same sublayer the vector pull queries
    },
    note: "RRC T-4 permit routes — schematic, not surveyed locations.",
  },

  /* Jurisdiction BOUNDARY layers (B694) — county / city / ETJ move off live per-pan
   * esri-leaflet fetches onto this cached tier so they PAINT INSTANTLY from the
   * last-good copy (and a TxDOT/TxGIO 503 can only slow the background refresh,
   * never the paint). Endpoints come from the same GIS_SOURCES registry rows the
   * jurisdiction *identify* uses — the B176 invariant: one source of truth, so the
   * boundary you see is the boundary the identify reports. These sources have NO
   * flat-image fallback service; their `liveFallback` marks that a vector failure
   * falls back to the previous live esri-leaflet featureLayer path instead (see
   * vectorOverlay.js), so a CORS/query failure never blanks the layer.
   * Label/identify fields (B695) ride the same pull: CNTY_NM / city_name / CITY are
   * the exact columns jurisdiction.js already reads. */
  jur_county: {
    id: "jur_county",
    stateAbbr: "TX", // the county label adds ", TX" only when the view is centred in a different state (B2507065)
    label: "County boundaries",
    labelField: "CNTY_NM",
    // County-name labels on the map (B695): on at region zoom, off at parcel zoom
    // (you're inside one county there — the label is noise).
    labelZoom: { min: 6, max: 14 },
    // Click-identify popover (B695): name line + the has-jurisdiction wording the
    // Layers panel already teaches (one disclaimer, reused — never a new claim).
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — a boundary is not a utility service area. Screening only.",
    sourceName: "TxDOT TPP (statewide)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.county.serviceUrl + "/query",
      outFields: ["CNTY_NM", "FIPS_ST_CNTY_CD"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // county lines ~never change
      minVectorZoom: 0,           // boundaries are ALWAYS vector — that's the point
      maxAreaDeg: Infinity,
      tiers: [
        // ONE statewide entry serves every low/mid zoom instantly (254 features, ~340 KB).
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        // Zoomed in near a line: a fine per-view pull (a handful of counties).
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Texas county lines (TxDOT).",
  },
  jur_city: {
    id: "jur_city",
    label: "City limits",
    labelField: "city_name",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — can tax/regulate); outside is unincorporated or another city. NOT proof of utility service. Screening only.",
    sourceName: "TxGIO (statewide)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.city.serviceUrl + "/query",
      outFields: ["city_name"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000, // annexations move city limits occasionally
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // Statewide city limits are too heavy for one entry (unlike counties), so the
      // city tier is ALWAYS bbox-scoped. Cell sizing matters: at z9 a snapped metro
      // cell can hold hundreds of cities (a full DFW cell measured ~560 KB stored
      // @0.001°/4dp — over the 512 KB entry cap → L1-only, no persistence), so the
      // widest tier thins harder (0.003° ≈ 300 m — fine for metro-zoom screening
      // lines); a mid tier takes over where the viewport is a single metro slice.
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Texas city limits (TxGIO).",
  },
  /* B1990960 (recurrence) — THE GEORGIA ROWS' VECTOR SOURCES. #1895 shipped `ga_county` / `ga_city` in
   * layers.js and the registry rows in sources.js but registered NEITHER here, so `cachedVectorLayer`
   * returned null and the panel toasted "no vector source registered" — nothing drew on the owner's
   * signed-in Adairsville site. Same B176 invariant as the Texas rows above: endpoints come from the
   * GIS_SOURCES rows the jurisdiction identify uses. Probed live 2026-09-30 with the loader's exact query:
   * 159 counties in ONE 246 KB statewide pull; a 1-degree metro city cell 78 features / 255 KB (under the
   * 512 KB entry cap); Adairsville answers at parcel zoom. Georgia has no ETJ, so there is no ETJ source. */
  ga_county: {
    id: "ga_county",
    stateAbbr: "GA", // the county label adds ", GA" only when the view is centred in a different state (B2507065)
    label: "County boundaries (Georgia)",
    labelField: "NAME",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — outside city limits it is the zoning and permitting authority. A boundary is not a utility service area. Screening only.",
    sourceName: "Georgia DCA",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyGa.serviceUrl + "/query",
      outFields: ["NAME", "GEOID"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // Georgia's 159-county roster has not changed since 1932
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        // ONE statewide entry serves every low/mid zoom instantly (159 features, ~246 KB).
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Georgia county lines (DCA).",
  },
  /* NEW-1 (Florida, B2452976) — THE FLORIDA ROWS' VECTOR SOURCES, registered in the SAME commit as their layers.js rows (the Georgia lesson). Endpoints come from the GIS_SOURCES rows
   * (floridaLayers.js reads the same ones). Probed live 2026-10-29: 67 counties in ONE statewide pull; the city limits (411 polygons, UF GeoPlan / FDOR 2021 tax rolls) tile in bbox cells. */
  fl_county: {
    id: "fl_county",
    stateAbbr: "FL",
    titleCaseLabel: true, // FDEM publishes ALL-CAPS names
    label: "County boundaries (Florida)",
    labelField: "NAME",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — outside city limits it is the zoning and permitting authority. A boundary is not a utility service area. Screening only.",
    sourceName: "Florida Division of Emergency Management",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyFl.serviceUrl + "/query",
      outFields: ["NAME", "FIPS"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Florida county lines (FDEM).",
  },
  fl_city: {
    id: "fl_city",
    titleCaseLabel: true, // UF GeoPlan publishes ALL-CAPS names
    label: "City limits (Florida)",
    labelField: "NAME",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — can tax/regulate); outside is unincorporated county. Compiled from the 2021 tax rolls — a later annexation is not in it. NOT proof of utility service. Screening only.",
    sourceName: "UF GeoPlan / Florida Department of Revenue",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityFl.serviceUrl + "/query",
      outFields: ["NAME", "COUNTY"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Florida city limits (UF GeoPlan from the 2021 tax rolls).",
  },
  tn_county: {
    id: "tn_county",
    stateAbbr: "TN",
    label: "County boundaries (Tennessee)",
    labelField: "NAME",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate). A boundary is not a utility service area. Screening only.",
    sourceName: "State of Tennessee (STS)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyTn.serviceUrl + "/query",
      outFields: ["NAME", "GEOID"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Tennessee county lines (State of Tennessee).",
  },
  ms_county: {
    id: "ms_county",
    stateAbbr: "MS",
    label: "County boundary (DeSoto County, MS)",
    labelField: "COUNTY",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate). A boundary is not a utility service area. Screening only.",
    sourceName: "DeSoto County GIS — County Outline",
    liveFallback: true,
    query: {
      url: "/gis-proxy/gis.desotocountyms.gov/arcgis/rest/services/BaseLayers/MapServer/8/query",
      outFields: ["COUNTY"],
      where: "1=1",
      pageSize: 100,
      maxFeatures: 100,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [{ scope: "all", offsetDeg: 0.0005, precision: 5 }],
    },
    note: "DeSoto County's own outline (county server).",
  },
  /* NEW-1 (Mississippi) — MDEQ's statewide county layer, DeSoto left out (its own row draws the county server's outline). 82 polygons, one statewide pull at the wide tiers. */
  ms_county_state: {
    id: "ms_county_state",
    stateAbbr: "MS",
    label: "County boundaries (Mississippi)",
    labelField: "CONAME",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate). A boundary is not a utility service area. Screening only.",
    sourceName: "MDEQ — Office of Land and Water Resources",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.msCounty.serviceUrl.replace("https://", "/gis-proxy/") + "/query",
      outFields: ["CONAME"],
      where: "UPPER(CONAME) <> 'DESOTO'", // MDEQ stores the name as "Desoto" — a plain <> 'DeSoto' excluded nothing and drew DeSoto's outline twice
      pageSize: 100,
      maxFeatures: 100,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "all", offsetDeg: 0.0002, precision: 5 },
      ],
    },
    note: "Mississippi county lines (MDEQ).",
  },
  ga_city: {
    id: "ga_city",
    label: "City limits (Georgia)",
    labelField: "cityname",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — can tax/regulate); outside is unincorporated county. NOT proof of utility service. Screening only.",
    sourceName: "Georgia DCA",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityGa.serviceUrl + "/query",
      outFields: ["cityname", "GEOID"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000, // annexations move city limits occasionally
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // Same bbox-only tiering as the Texas city row (a statewide pull is too heavy for one entry).
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Georgia city limits (DCA).",
  },
  /* B2521584 (Tennessee) — THE TENNESSEE ROWS' VECTOR SOURCES, registered in the SAME commit as their layers rows (the Georgia lesson;
   * `vectorLayerRegistered` fails the build otherwise). Endpoints come from the GIS_SOURCES rows the jurisdiction identify uses (B176).
   * Probed live 2026-10-29 with the loader's exact query: 95 counties in ONE statewide pull (250 KB at the statewide tier's tolerance — under
   * the 512 KB entry cap); the 345-city roster is 474 KB statewide, too close to the cap for one entry, so cities take the same bbox-only
   * tiering as the Texas / Georgia rows. Tennessee has no ETJ, so there is no ETJ source. */
  tn_city: {
    id: "tn_city",
    label: "City limits (Tennessee)",
    labelField: "NAME",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — can tax/regulate); outside is unincorporated county. NOT proof of utility service. Screening only.",
    sourceName: "State of Tennessee (STS)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityTn.serviceUrl + "/query",
      outFields: ["NAME"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000, // annexations move city limits occasionally
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Tennessee city limits (State of Tennessee).",
  },
  /* NEW-1 (California) — THE CALIFORNIA ROWS' VECTOR SOURCES, registered in the SAME commit as their layers.rows
   * (the Georgia rows shipped without this and drew nothing — B1990960 recurrence; `vectorLayerRegistered`
   * now fails the build on that). Same B176 invariant: endpoints come from the GIS_SOURCES rows the
   * jurisdiction identify uses. Probed live 2026-10-02 with the loader's exact query: 58 counties in ONE
   * statewide pull (~232 KB at the statewide tier's tolerance); a 1-degree Los Angeles city cell 128 features /
   * ~82 KB (under the 512 KB entry cap). California has no ETJ, so there is no ETJ source. */
  ca_county: {
    id: "ca_county",
    stateAbbr: "CA", // the county label adds ", CA" only when the view is centred in a different state (B2507065)
    label: "County boundaries (California)",
    labelField: "CDT_NAME_SHORT",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — outside city limits it is the zoning and permitting authority. A boundary is not a utility service area. Screening only.",
    sourceName: "California CDT State Geoportal",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyCa.serviceUrl + "/query",
      outFields: ["CDT_NAME_SHORT", "CENSUS_GEOID"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // California's 58-county roster has not changed since 1913
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        // ONE statewide entry serves every low/mid zoom instantly (58 features, ~232 KB).
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "California county lines (CDT State Geoportal).",
  },
  ca_city: {
    id: "ca_city",
    label: "City limits (California)",
    labelField: "CDT_NAME_SHORT",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — can tax/regulate); outside is unincorporated county. NOT proof of utility service. Screening only.",
    sourceName: "California CDT State Geoportal",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityCa.serviceUrl + "/query",
      outFields: ["CDT_NAME_SHORT", "CENSUS_GEOID"],
      // Land rows only — the registry row's own `where` (offshore water polygons and Mountain House withheld).
      where: GIS_SOURCES.cityCa.where,
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000, // annexations move city limits occasionally
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // Same bbox-only tiering as the Texas / Georgia city rows (a statewide pull is too heavy for one entry).
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "California city limits (CDT State Geoportal).",
  },
  /* NEW-1 (New Jersey + New York) — THE NJ / NY ROWS' VECTOR SOURCES, registered in the SAME commit as their layers.js rows (the Georgia
   * lesson: a `kind:"vector"` row with no entry here draws NOTHING — `vectorLayerRegistered` fails the build on it). Endpoints come from the
   * GIS_SOURCES rows the jurisdiction identify uses (B176). Counties: ONE statewide pull serves every low / mid zoom; municipal tiers use the
   * same bbox-only tiering as the Texas / Georgia / California city rows (a statewide pull of 564 / 933 / 532 polygons is too heavy for one entry). */
  nj_county: {
    id: "nj_county",
    stateAbbr: "NJ", // the county label adds ", NJ" only when the view is centred in a different state (B2507065)
    label: "County boundaries (New Jersey)",
    labelField: "COUNTY",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — but in New Jersey the municipality, not the county, is the zoning and site-plan authority. A boundary is not a utility service area. Screening only.",
    sourceName: "NJ Office of GIS (NJOGIS)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyNj.serviceUrl + "/query",
      outFields: ["COUNTY", "FIPSSTCO"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New Jersey county lines (NJOGIS).",
  },
  nj_city: {
    id: "nj_city",
    label: "Municipal limits (New Jersey)",
    labelField: "MUN_LABEL",
    labelZoom: { min: 10, max: 13 },
    nameTemplate: "{name} — municipal boundary",
    identifyNote: "Inside this line is in the municipality (it has jurisdiction — it zones and approves site plans). Every acre of New Jersey is in one. NOT proof of utility service. Screening only.",
    sourceName: "NJ Office of GIS (NJOGIS)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityNj.serviceUrl + "/query",
      outFields: ["MUN_LABEL", "NAME", "MUN_TYPE", "CENSUS2020"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New Jersey municipal boundaries (NJOGIS).",
  },
  ny_county: {
    id: "ny_county",
    stateAbbr: "NY", // the county label adds ", NY" only when the view is centred in a different state (B2507065)
    label: "County boundaries (New York)",
    labelField: "NAME",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it can tax/regulate) — but in New York the town, village or city, not the county, approves zoning and site plans. A boundary is not a utility service area. Screening only.",
    sourceName: "NYS ITS Geospatial Services",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyNy.serviceUrl + "/query",
      outFields: ["NAME", "FIPS_CODE", "NYC"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New York county lines (NYS ITS Civil Boundaries).",
  },
  ny_city: {
    id: "ny_city",
    label: "City limits (New York)",
    labelField: "NAME",
    labelZoom: { min: 9, max: 13 },
    nameTemplate: "{name} — city limits",
    identifyNote: "Inside this line is in the city (it has jurisdiction — it zones and approves site plans). New York City is one city across five counties. NOT proof of utility service. Screening only.",
    sourceName: "NYS ITS Geospatial Services",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityNy.serviceUrl + "/query",
      outFields: ["NAME", "FIPS_CODE"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New York city limits (NYS ITS Civil Boundaries).",
  },
  ny_town: {
    id: "ny_town",
    label: "Town limits (New York)",
    labelField: "NAME",
    labelZoom: { min: 9, max: 13 },
    nameTemplate: "{name} — town limits",
    identifyNote: "Inside this line is in the town (it has jurisdiction — it zones and approves site plans unless a village inside it does). Towns cover all land outside the 62 cities. NOT proof of utility service. Screening only.",
    sourceName: "NYS ITS Geospatial Services",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.townNy.serviceUrl + "/query",
      outFields: ["NAME", "FIPS_CODE", "COUNTY"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New York town limits (NYS ITS Civil Boundaries).",
  },
  ny_village: {
    id: "ny_village",
    label: "Village limits (New York)",
    labelField: "NAME",
    labelZoom: { min: 10, max: 14 },
    nameTemplate: "{name} — village limits",
    identifyNote: "Inside this line is in the village (its own board approves zoning and site plans over the town that holds it). NOT proof of utility service. Screening only.",
    sourceName: "NYS ITS Geospatial Services",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.villageNy.serviceUrl + "/query",
      outFields: ["NAME", "TOWN", "FIPS_CODE"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "New York village limits (NYS ITS Civil Boundaries).",
  },
  /* NEW-1 (Ohio) — the Ohio rows' VECTOR SOURCES, registered in the SAME commit as their layers.js rows (a `kind:"vector"` row with no entry here draws NOTHING).
   * Field names are the State's own lowercase columns. Counties: one statewide pull serves every low / mid zoom; municipalities and townships tier by bbox like NY. */
  oh_county: {
    id: "oh_county",
    stateAbbr: "OH", // the county label adds ", OH" only when the view is centred in a different state (B2507065)
    label: "County boundaries (Ohio)",
    labelField: "name",
    labelZoom: { min: 6, max: 14 },
    nameTemplate: "{name} County",
    identifyNote: "This county has jurisdiction here (it plats, maintains county roads and taxes) — inside a city or village its own zoning applies, elsewhere the township zones. A boundary is not a utility service area. Screening only.",
    sourceName: "State of Ohio",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.countyOh.serviceUrl + "/query",
      outFields: ["name", "county_code", "fips_code"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 11, scope: "all", offsetDeg: 0.002, precision: 4 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Ohio county lines (State of Ohio).",
  },
  oh_city: {
    id: "oh_city",
    label: "City & village limits (Ohio)",
    labelField: "municipality",
    labelZoom: { min: 9, max: 13 },
    nameTemplate: "{name} — municipal boundary",
    identifyNote: "Inside this line is in the municipality (it has jurisdiction — it zones and approves site plans). The layer does not say whether it is a city or a village. Ohio has no ETJ. NOT proof of utility service. Screening only.",
    sourceName: "State of Ohio",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.cityOh.serviceUrl + "/query",
      outFields: ["municipality", "fips_code"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Ohio municipal boundaries (State of Ohio).",
  },
  oh_township: {
    id: "oh_township",
    label: "Township boundaries (Ohio)",
    labelField: "twp_name",
    labelZoom: { min: 9, max: 13 },
    nameTemplate: "{name} Township",
    identifyNote: "Inside this line is in the township. Land outside every city and village is governed by its township (zoning) and the county. A township is not a city. NOT proof of utility service. Screening only.",
    sourceName: "State of Ohio",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.townshipOh.serviceUrl + "/query",
      outFields: ["twp_name", "cnty_code", "fips_code", "status"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000,
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "Ohio township boundaries (State of Ohio).",
  },
  jur_etj: {
    id: "jur_etj",
    label: "City ETJ (Houston & Dallas–Fort Worth)",
    // NEW-1 (DFW) — every feature is normalised to a `CITY` property at fetch time (see
    // `fetchVectorFeatures`' multi-source branch), so ONE label field serves every publisher.
    labelField: "CITY",
    labelZoom: { min: 9, max: 13 },
    nameTemplate: "{name} — ETJ",
    identifyNote: "This city's ETJ (extraterritorial jurisdiction) — its limited reach OUTSIDE its city limits. Not annexation and not utility service. Where two cities' ETJ claims overlap, both are named. Screening only.",
    sourceName: "H-GAC · county, city and district publishers (see the layer\u2019s vintage line)",
    /* No live single-service fallback: the drawn layer is now SEVERAL services, and the old
     * fallback repainted only H-GAC's — which is empty in Dallas, i.e. a blank layer that reads as
     * "no ETJ here". A failed pull with nothing cached reports FAILED instead (LOUD-FAILURE). */
    liveFallback: false,
    query: {
      // One entry per routed ETJ source (bbox-filtered per view — a Houston pan never touches the
      // Collin server). Same rows the identify reads: jurisdiction.js ETJ_SOURCES.
      sources: ETJ_SOURCES.map((r) => ({
        id: r.id, url: r.url + "/query", bbox: r.bbox,
        nameCol: (r.fields && r.fields.name) || null, row: r,
      })),
      keyRev: 4, // 4 = the Chambers County sources joined the list (NEW-1, 2026-11-12); 3 = netted against city limits (B2472945); 2 = the list of sources changed — bust every earlier entry
      /* ⛔ B2472945 — THE DRAWN ETJ IS NET OF CITY LIMITS, the same rule the header applies (B2472944): an ETJ is the ground OUTSIDE every
       * city's limits, so a published ETJ polygon is cut by the city layer's own limits (the `jur_city` source below — one source of
       * truth for what a city's limits ARE, read through its own cache) before it is cached and drawn. `fetchCached` does the cut. */
      netAgainst: "jur_city",
      outFields: ["CITY"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 14 * 24 * 3600 * 1000, // ETJ is volatile-ish (SB2038 releases, annexations)
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // Bbox-scoped (was one region-wide "all" entry when H-GAC was the only source): the union of
      // seven publishers does not fit one 512 KB cache entry, and a view only needs its own.
      tiers: [
        { maxZoom: 10, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 12, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "City ETJ — Houston region (H-GAC, Baytown), Dallas–Fort Worth (twelve publishers, see docs/DFW-ETJ-COVERAGE.md), Austin.",
  },
  jur_isd: {
    id: "jur_isd",
    label: "School districts (ISD)",
    labelField: "NAME", // TEA NAME already carries the "ISD"/"CISD"/"Consolidated ISD" suffix
    labelZoom: { min: 8, max: 12 }, // districts are large — names on at region/metro zoom, off at parcel zoom
    nameTemplate: "{name}", // don't append "ISD" — the NAME already has it
    identifyNote: "School district (ISD) — a taxing / attendance boundary, not a service network (it's usually the biggest single line on a Texas tax bill). Screening only.",
    sourceName: "Texas Education Agency (TEA)",
    liveFallback: true,
    query: {
      url: GIS_SOURCES.isd.serviceUrl + "/query", // …/Current_Districts_2023/FeatureServer/0/query
      outFields: ["NAME", "DISTRICT_N"],
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // district lines change rarely (~annual TEA refresh)
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // 1,018 large statewide polygons: too heavy for ONE "all" entry, so bbox-scoped like
      // city limits (a metro view is a handful of districts). The widest tier thins hardest.
      tiers: [
        { maxZoom: 9, scope: "bbox", offsetDeg: 0.003, precision: 3, cellDeg: 1 },
        { maxZoom: 11, scope: "bbox", offsetDeg: 0.001, precision: 4, cellDeg: 0.5 },
        { scope: "bbox", offsetDeg: 0.0002, precision: 5, cellDeg: 0.25 },
      ],
    },
    note: "TEA school-district boundaries (SY 2022-23).",
  },

  /* NEW-4 / B1078 — USGS NHD flowlines: the UNIVERSAL channel fallback. Before this, a
   * site whose drainage district publishes no GIS had an INVISIBLE channel — the app drew
   * nothing next to an obvious ditch and said nothing about it (the Tsakiris report).
   * National coverage means that can't happen anywhere again.
   *
   * Rides the `vectorLine` tier (cachedPipelineLayer): crisp identifiable polylines at
   * working zoom, USGS's own hydrography cartography as the raster fallback when zoomed
   * far out. Click-identify decodes ftype to plain English (nhdFlowline.js) — a popup that
   * reads "336" teaches nothing; "canal / ditch" answers what the user actually asked. */
  nhd_flowlines: {
    id: "nhd_flowlines",
    label: "Streams, canals & ditches (USGS)",
    style: "hydro",
    geometryType: "line",
    sourceName: GIS_SOURCES.nhdHydro.provider,
    // The popup headline is the watercourse's own name where USGS has one (live at
    // Tsakiris: "Willow Fork"), falling back to the decoded ftype.
    identifyTitleField: GIS_SOURCES.nhdHydro.fields.name, // gnis_name
    identifyTitleDecode: "nhdFtype",
    identifyFallbackTitle: "Watercourse",
    identifyFields: [
      { label: "Type", field: GIS_SOURCES.nhdHydro.fields.ftype, decode: "nhdFtype" },
    ],
    identifyNote:
      "USGS national hydrography — an inventory of where water runs. NOT a regulatory floodplain, " +
      "and it says nothing about how much the channel can carry.",
    emptyNote: "No mapped watercourse in this view.",
    query: {
      url: GIS_SOURCES.nhdHydro.serviceUrl + "/" + GIS_SOURCES.nhdHydro.layerId + "/query",
      outFields: Object.values(GIS_SOURCES.nhdHydro.fields), // gnis_name, ftype, fcode
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // hydrography changes on a survey cycle, not a news cycle
      minVectorZoom: 12,
      maxAreaDeg: 0.35,
    },
    // Zoomed out, hand it to USGS's own rendering (all sublayers: flowlines, waterbodies
    // and wide-channel areas, each in the agency's standard symbology). `layers` is
    // deliberately omitted so the server draws its default visible set — that keeps the
    // fallback correct through any USGS sublayer renumber.
    imageFallback: { url: GIS_SOURCES.nhdHydro.serviceUrl, layers: null },
    note: "USGS National Hydrography Dataset — screening inventory only.",
  },

  /* NEW-1 (Georgia screening) — TWO COMPUTE-ONLY SOURCES for the Georgia stream-buffer layer
   * (`ga_stream_buffers`, a `pipelineCorridor`-kind row). Neither is drawn by itself and neither has a
   * `layers.js` row of its own that reads this entry — the buffer layer pulls them through the same cached
   * `fetchCached` the drawn layers use, so a trout stream or the District outline is fetched once and shared.
   * (The drawn "Trout streams" row is a plain `esriFeature` line layer, like the Houston fault traces.)
   * Endpoints come from the GIS_SOURCES rows (B176 invariant), probed live 2026-10-04 with this exact query:
   * trout lines 2,479 in the Georgia envelope; the District outline is ONE polygon. */
  ga_trout: {
    id: "ga_trout",
    label: "Trout streams (Georgia DNR)",
    style: "trout",
    geometryType: "line",
    sourceName: GIS_SOURCES.troutGa.provider,
    query: {
      url: GIS_SOURCES.troutGa.serviceUrl + "/query",
      outFields: Object.values(GIS_SOURCES.troutGa.fields), // Name, Basin
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 30 * 24 * 3600 * 1000, // designations change by rulemaking, not weekly
      minVectorZoom: 10,
      maxAreaDeg: 0.35,
    },
    note: "Georgia DNR trout streams — compute-only source for the stream-buffer layer.",
  },
  /* NEW-1 (Georgia due-diligence gaps) — DCA's PROTECTED RIVERS (257 segments statewide), the fourth compute-only source of the stream-buffer layer: a
   * protected river carries a 100-ft river corridor each side, measured from the top of the bank (O.C.G.A. 12-2-8, Rule 391-3-16-.04). The drawn "Protected Rivers" row is a plain
   * `esriFeature` line layer (georgiaLayers.js) over the same GIS_SOURCES row. */
  ga_protected_rivers: {
    id: "ga_protected_rivers",
    label: "Protected rivers (Georgia DCA)",
    style: "river",
    geometryType: "line",
    sourceName: GIS_SOURCES.gaProtectedRiver.provider,
    query: {
      url: GIS_SOURCES.gaProtectedRiver.serviceUrl + "/query",
      outFields: Object.values(GIS_SOURCES.gaProtectedRiver.fields), // FENAME
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 4000,
      ttl: 90 * 24 * 3600 * 1000, // DCA's map is a 2003 compilation; it changes by rulemaking, not weekly
      minVectorZoom: 10,
      maxAreaDeg: 0.35,
    },
    note: "Georgia DCA protected rivers — compute-only source for the stream-buffer layer.",
  },
  /* NEW-1 (B2535200 review) — ARC's Chattahoochee MRPA corridor polygon (the 2,000-ft river corridor, Buford Dam → the Fulton/Douglas line), the fifth compute-only source of the stream-buffer layer:
   * a protected river does NOT include a segment covered by the Metropolitan River Protection Act (Rule 391-3-16-.04), so the 100-ft protected-river tier is cut out of it. */
  ga_mrpa_corridor: {
    id: "ga_mrpa_corridor",
    label: "Chattahoochee MRPA corridor (ARC)",
    style: "district",
    geometryType: "polygon",
    sourceName: GIS_SOURCES.gaMrpaCorridor.provider,
    query: {
      url: GIS_SOURCES.gaMrpaCorridor.serviceUrl + "/query",
      outFields: ["*"],
      where: "1=1",
      pageSize: 100,
      maxFeatures: 100,
      ttl: 90 * 24 * 3600 * 1000, // the corridor changes by statute
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // one outline, answered the same way at every pan (like the District); ≈50 m generalisation — the river runs well inside a 2,000-ft corridor
      tiers: [{ scope: "all", offsetDeg: 0.0005, precision: 4 }],
    },
    note: "Chattahoochee River Corridor (Metropolitan River Protection Act) — compute-only source for the stream-buffer layer.",
  },
  ga_mngwpd: {
    id: "ga_mngwpd",
    label: "Metro North Georgia Water Planning District",
    style: "district",
    geometryType: "polygon",
    sourceName: GIS_SOURCES.mngwpd.provider,
    query: {
      url: GIS_SOURCES.mngwpd.serviceUrl + "/query",
      outFields: ["*"],
      where: "1=1",
      pageSize: 100,
      maxFeatures: 100,
      ttl: 90 * 24 * 3600 * 1000, // the District's membership changes by statute
      minVectorZoom: 0,
      maxAreaDeg: Infinity,
      // ONE source-level entry, whatever the view: the boundary is a single outline and "inside it" must be
      // answered the same way at every pan. Light generalisation (≈50 m) — it decides a 75-vs-25 ft rule at
      // the district line, so it is NOT thinned like a wide-zoom county boundary.
      tiers: [{ scope: "all", offsetDeg: 0.0005, precision: 4 }],
    },
    note: "Metropolitan North Georgia Water Planning District outline — compute-only source for the stream-buffer layer.",
  },

  /* NEW-1 / B1075 — BKDD drainage easements. A district drainage easement is a HARD
   * buildable-area constraint (the Tsakiris tract carries a 70-ft one with recorded
   * exhibit WF-10.pdf), so this is a vector layer with identify — the width and the
   * recorded-exhibit reference must reach the user, not just a band on the map.
   *
   * Renders layer 109; the drainage-context easement screen (B1080) queries 109 AND its
   * companion 107 so a parcel touching only the other layer still reports its easement. */
  bkdd_easements: {
    id: "bkdd_easements",
    label: "District drainage easements",
    // No labelField / labelZoom on purpose: the popup headline falls back to the layer
    // label, and the exhibit name renders ONCE as its own identify row (never twice).
    // Nothing is worth painting as an on-map name label here.
    identifyFields: [
      { label: "Easement width", field: GIS_SOURCES.bkddEasements.fields.width, unit: "ft" },
      { label: "Recorded exhibit", field: GIS_SOURCES.bkddEasements.fields.file, kind: "link" },
    ],
    identifyNote:
      "A district drainage easement is a hard constraint on what you can build — treat it as unbuildable " +
      "until the recorded instrument says otherwise. Screening only; the recorded exhibit governs.",
    sourceName: GIS_SOURCES.bkddEasements.provider,
    // ⚠ LIVE-RECON TODO: the district publishes the exhibit filename (e.g. "WF-10.pdf"), not a
    // URL. No document base URL has been confirmed, so nothing is fabricated — the popup shows
    // the exhibit NAME as plain text unless the value itself is already an http(s) URL. Fill
    // this in only once a real base is verified live.
    exhibitBase: null,
    liveFallback: true,
    query: {
      url: GIS_SOURCES.bkddEasements.serviceUrl + "/" + GIS_SOURCES.bkddEasements.layerId + "/query",
      outFields: Object.values(GIS_SOURCES.bkddEasements.fields), // width, file
      where: "1=1",
      pageSize: 1000,
      maxFeatures: 2000,
      ttl: 30 * 24 * 3600 * 1000,
      minVectorZoom: 13,
      maxAreaDeg: 0.35,
      // B1079 — BKDD's first call to a cold ArcGIS Server instance took 16.5–18.3 s; every
      // call after was under a tenth of a second. Without this the source would look dead
      // on every first visit while being perfectly healthy.
      timeoutMs: GIS_SOURCES.bkddEasements.timeoutMs,
    },
    note: "Brookshire–Katy Drainage District recorded drainage easements.",
  },
  ...OK_VECTOR_SOURCES, // NEW-1 (Oklahoma screening) — oklahomaLayers.js
};

// ---------------------------------------------------------------------------
// Detail tiers (B694) — pure helpers.
// ---------------------------------------------------------------------------

/* Pick the detail tier for a zoom: the first tier whose maxZoom covers it (tiers are
 * ordered coarse→fine; a tier with no maxZoom is the catch-all). Sources without
 * tiers (FEMA/NWI) return null and keep their original single-detail behavior. With
 * no zoom hint, the coarsest tier wins (cheapest, always-valid answer). Pure. */
export function pickTier(source, zoom) {
  const tiers = source && source.query && source.query.tiers;
  if (!tiers || !tiers.length) return null;
  if (typeof zoom !== "number") return tiers[0];
  for (const t of tiers) if (t.maxZoom == null || zoom <= t.maxZoom) return t;
  return tiers[tiers.length - 1];
}

/* Snap a bbox OUTWARD to a `cellDeg` grid, so nearby views land on the same cache
 * entry (a pan within the cell = a cache hit, not a new pull). Rounded to 6 dp to
 * kill float dust. Pure. */
export function snapBbox(bbox, cellDeg) {
  const r6 = (n) => Math.round(n * 1e6) / 1e6;
  return {
    w: r6(Math.floor(bbox.w / cellDeg) * cellDeg),
    s: r6(Math.floor(bbox.s / cellDeg) * cellDeg),
    e: r6(Math.ceil(bbox.e / cellDeg) * cellDeg),
    n: r6(Math.ceil(bbox.n / cellDeg) * cellDeg),
  };
}

// ---------------------------------------------------------------------------
// Query building
// ---------------------------------------------------------------------------

/* Build the /query params for a vector source against a lon/lat bbox {w,s,e,n}.
 * An envelope intersect, paged via resultOffset/resultRecordCount. A `tier` adds
 * server-side generalization (maxAllowableOffset — the agency thins vertices before
 * sending) and, when tier.scope === "all", drops the spatial filter entirely (one
 * source-level pull; bbox may be null then). Pure. */
export function buildVectorQuery(source, bbox, { offset = 0, tier = null } = {}) {
  const q = source.query;
  const p = {
    where: q.where,
    outSR: 4326,
    outFields: q.outFields.join(","),
    returnGeometry: "true",
    geometryPrecision: (tier && tier.precision) || 5,
    resultOffset: offset,
    resultRecordCount: q.pageSize,
    f: "json",
  };
  if (!tier || tier.scope !== "all") {
    p.geometry = JSON.stringify({
      xmin: bbox.w, ymin: bbox.s, xmax: bbox.e, ymax: bbox.n,
      spatialReference: { wkid: 4326 },
    });
    p.geometryType = "esriGeometryEnvelope";
    p.inSR = 4326;
    p.spatialRel = "esriSpatialRelIntersects";
  }
  if (tier && tier.offsetDeg) p.maxAllowableOffset = tier.offsetDeg;
  return p;
}

/* Compose a full /query URL from a base + params (skips null/undefined). Mirrors
 * jurisdiction.js's buildQueryUrl; `f` is carried in the params here. Pure. */
export function buildQueryUrl(baseUrl, params) {
  const u = new URL(baseUrl, typeof location !== "undefined" && location.origin ? location.origin : "http://localhost"); // a relative /gis-proxy/… URL resolves against the page's origin
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
  return u.toString();
}

// Default browser fetch → parsed ArcGIS JSON (throws on HTTP / ArcGIS error). The
// app injects this; tests inject a fake. Kept here so the engine is self-contained.
/* B1079 — an OPTIONAL per-source abort cap. Historically this path had NO timeout at
 * all, and it stays that way unless a registry row asks for one (`query.timeoutMs`), so
 * no existing source changes behaviour. BKDD sets 25 s: its first-ever call to a cold
 * ArcGIS Server instance measured 16.5–18.3 s, every call after under a tenth of a
 * second, so the cap must be generous enough to survive the spin-up yet still bounded —
 * an unbounded fetch that never resolves is the silent-hang failure mode. */
async function defaultFetchJson(url, { timeoutMs } = {}) {
  // Audit B2 item 4: NEVER unbounded — no `timeoutMs` (absent OR null) means the shared GIS cap; a row's own `query.timeoutMs` still wins.
  if (timeoutMs == null) timeoutMs = GIS_FETCH_TIMEOUT_MS;
  try {
    return await fetchArcgisJson(url, { timeoutMs: timeoutMs || GIS_FETCH_TIMEOUT_MS, retries: 0, noCoalesce: true }); // audit M3 (I3): the one GIS fetch helper; one shot, as before
  } catch (e) {
    if (e instanceof GisFetchError && (e.kind === "http-5xx" || e.kind === "http-4xx")) throw new Error(`Server returned HTTP ${e.status}.`);
    if (e instanceof GisFetchError && e.kind === "arcgis") throw new Error(e.arcgisMessage || "ArcGIS query error.");
    throw e;
  }
}

/* Page through a vector source's features over a bbox. Loops the /query, throwing
 * the server's message on `j.error`, accumulating `j.features`, and continuing while
 * the server says `exceededTransferLimit === true` AND we're under the feature cap —
 * bumping the offset by the page size each round. Hard-caps at maxFeatures and flags
 * `truncated` when there was more than we kept. `fetchJson` is injected. */
/* NEW-1 (DFW ETJ) — a source whose `query.sources` is a LIST is fetched as several services and
 * merged. Each service is queried only when its own bbox meets the view (an "all"-scope pull, with no
 * bbox, asks every one), every feature is reduced to `{ CITY, _src }` — the city name(s) read through
 * `etjNamesOf` so a publisher's overlap strip ("Denton/Cross Roads") stays ONE polygon labelled with
 * BOTH claims — and ANY in-view service failing fails the whole pull. That last part is deliberate:
 * a partial answer would be cached for the full TTL and read as "no ETJ here" for the county that
 * failed, which is the false-clean this layer exists to prevent. A failed REFRESH keeps the last-good
 * copy (SWR); only a cold failure surfaces, and it surfaces loudly. */
/* The drawn layer's view of one publisher row + one attribute set, from the SAME `normalizeFeature` the identify
 * reads. `names` is always an array (a release area's is its constant). */
function normalizeEtjFeature(row, attrs) {
  const n = normalizeFeature(row, attrs);
  return { names: n.names && n.names.length ? n.names : (n.name ? [n.name] : []), undetermined: !!n.undetermined, claimants: n.claimants || [] };
}

async function fetchMultiSourceFeatures(source, bbox, opts) {
  const q = source.query;
  const meets = (b, v) => !v || (b[0] <= v.n && b[2] >= v.s && b[1] <= v.e && b[3] >= v.w);
  const subs = q.sources.filter((sub) => meets(sub.bbox, bbox));
  const sourceMs = {};
  const softFailed = [];
  const parts = await Promise.all(subs.map(async (sub) => {
    // Every column the row's identify reads (NAME AND CITY on Denton's table); "*" when the row names none.
    const cols = Object.values((sub.row && sub.row.fields) || {}).filter(Boolean);
    const subSource = { ...source, query: { ...q, sources: undefined, url: sub.url, outFields: cols.length ? cols : ["*"], where: (sub.row && sub.row.where) || q.where } };
    // One retry: with a dozen small publishers behind one layer, a single 5xx/blip must not blank a metro.
    // A second failure still fails the pull (see the block comment above).
    let res;
    const t0 = Date.now();
    try { res = await fetchVectorFeatures(subSource, bbox, opts); }
    catch (_) {
      await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 700));
      /* A COUNTY-PUBLISHED row that stands in for / backs up / annotates the regional layer (`softFail: true` — Fort Bend's ETJ + releases, Harris) is SOFT: if it still fails the
       * regional layer draws as it always did (owner constraint #39) and the failure is REPORTED on the payload (`softFailed`), not thrown —
       * a county server being down must not blank Houston's ETJ. Every other row keeps the all-or-nothing rule above. */
      try { res = await fetchVectorFeatures(subSource, bbox, opts); }
      catch (e) {
        if (!(sub.row && sub.row.softFail)) throw e;
        softFailed.push(sub.id);
        return { out: [], truncated: false, soft: true };
      }
    }
    sourceMs[sub.id] = Date.now() - t0;   // per-publisher wall time, so a SLOW publisher is attributable, not guessed
    const { features, truncated } = res;
    const out = [];
    for (const f of features) {
      // The ONE reader of a publisher's name (identify uses it too) — so a disputed strip and a release area are
      // named identically on the map and in the screening.
      const n = normalizeEtjFeature(sub.row, f.attributes || {});
      const label = sub.row.release ? `${n.names[0] || sub.row.nameConst || "The city's"} ETJ release area (SB 2038)`
        : n.undetermined ? "Undetermined (disputed)" : n.names.join(" / ");
      out.push({ geometry: f.geometry, attributes: {
        CITY: label, _src: sub.id, ...(sub.row.release ? { _release: true } : {}),
        ...(n.undetermined ? { _undetermined: true, CLAIMANTS: n.claimants.join(" / ") } : {}),
      } });
    }
    return { out, truncated };
  }));
  /* ⛔ NEW-1 / NEW-2 — THE DRAWN HALF OF "COUNTY FIRST". The identify (jurisdiction.js `supersededSourceIds`, `etjFallbackSourcesForPoint`)
   * and this layer read the same rows, so the line you see is the line the screening reports:
   *   • a row that `supersedes` another (Fort Bend's table over H-GAC) cuts the superseded row's polygons by the COUNTY LINE, so inside the
   *     county only the county's own polygons draw and outside it H-GAC draws untouched. No county line, no cut (the stale polygons stay,
   *     said on `softFailed`) — drawing H-GAC as before is the old picture, not a false clean;
   *   • a row that is `fallbackFor` another (Harris's table under H-GAC) draws only where the primary draws NOTHING (its polygons cut by the
   *     primary's own), because the identify asks it only when the primary is silent. */
  const byId = new Map(subs.map((sub, i) => [sub.id, i]));
  const outs = parts.map((p) => p.out);
  const refOf = bbox ? [(bbox.w + bbox.e) / 2, (bbox.s + bbox.n) / 2] : [-95.4, 29.8];
  for (let i = 0; i < subs.length; i++) {
    const row = subs[i].row || {};
    if (Array.isArray(row.supersedes) && row.supersedes.length && outs[i].length && row.supersedeClipUrl) {
      const targets = row.supersedes.map((id) => byId.get(id)).filter((j) => j != null && outs[j].length);
      if (targets.length) {
        let county = null;
        try {
          const j = await opts.fetchJson(buildQueryUrl(row.supersedeClipUrl + "/query", { where: row.supersedeClipWhere || "1=1", outFields: "OBJECTID", returnGeometry: "true", outSR: 4326, geometryPrecision: 4, maxAllowableOffset: 0.0002, f: "json" }));
          county = (j && !j.error && j.features) || null;
        } catch (_) { county = null; }
        if (county && county.length) for (const t of targets) outs[t] = cutEtjBy(outs[t], county, { ref: refOf }).features;
        else softFailed.push(row.id + ":county-line");
      }
    }
    if (row.fallbackFor && byId.has(row.fallbackFor) && outs[i].length) {
      const prim = outs[byId.get(row.fallbackFor)];
      if (prim.length) outs[i] = cutEtjBy(outs[i], prim, { ref: refOf }).features;
    }
  }
  const result = { features: outs.flat(), truncated: parts.some((p) => p.truncated), sourceMs };
  if (softFailed.length) result.softFailed = softFailed;
  return result;
}

export async function fetchVectorFeatures(source, bbox, { fetchJson = defaultFetchJson, maxFeatures, tier = null } = {}) {
  const q = source.query;
  if (Array.isArray(q.sources)) return fetchMultiSourceFeatures(source, bbox, { fetchJson, maxFeatures, tier });
  const cap = maxFeatures ?? q.maxFeatures;
  const features = [];
  let offset = 0;
  let truncated = false;
  // Loop guard: paging can't exceed cap/pageSize rounds + 1; never spin forever.
  for (;;) {
    // B1079: forward the row's own abort cap (undefined for every source that declares none).
    const j = await fetchJson(buildQueryUrl(q.url, buildVectorQuery(source, bbox, { offset, tier })), { timeoutMs: q.timeoutMs ?? GIS_FETCH_TIMEOUT_MS });
    if (j && j.error) throw new Error(j.error.message || "ArcGIS query error.");
    const batch = (j && j.features) || [];
    if (!batch.length) {
      // Empty page → nothing left. One that STILL claims more is a server lying about its own data:
      // stop (never loop) and say the set may be incomplete.
      if (j && j.exceededTransferLimit === true) truncated = true;
      break;
    }
    for (const f of batch) {
      if (features.length >= cap) { truncated = true; break; }
      features.push(f);
    }
    if (features.length >= cap) { truncated = true; break; }
    if (!(j && j.exceededTransferLimit === true)) break; // server says: that's all
    // Advance by what ARRIVED, not by the page size we asked for: a server whose record cap is below
    // pageSize returns short pages with exceededTransferLimit still set, and jumping a full page
    // would skip the rows in between (NEW-2; the B629 parcel-snapshot builder had the same bug).
    offset += batch.length;
  }
  return { features, truncated };
}

// ---------------------------------------------------------------------------
// Esri JSON → GeoJSON
// ---------------------------------------------------------------------------

/* Convert Esri JSON features into a GeoJSON FeatureCollection. Handles BOTH geometry
 * shapes the app pulls:
 *   • polygons  ({geometry:{rings}})  → Polygon (rings pass straight through as [lng,lat])
 *   • polylines ({geometry:{paths}})  → LineString (1 path) / MultiLineString (n paths)
 * (B751 added the polyline path for the RRC pipelines layer; B755 reuses it for the FEMA
 * Base Flood Elevation lines / cross-sections.) Esri coords are already [lng,lat], so they
 * pass through unchanged. Features with no usable geometry are skipped. NOTE: polygons don't
 * split outer rings from holes — for screening, an even-odd fill renders these rings fine;
 * precise outer/hole classification is a later refinement. Pure. */
export function featuresToGeoJson(esriFeatures, { source } = {}) {
  const out = [];
  for (const f of esriFeatures || []) {
    const g = f && f.geometry;
    if (!g) continue;
    if (g.rings && g.rings.length) {
      out.push({ type: "Feature", properties: f.attributes || {}, geometry: { type: "Polygon", coordinates: g.rings } });
    } else if (g.paths && g.paths.length) {
      const parts = g.paths.filter((p) => p && p.length >= 2);
      if (!parts.length) continue; // no drawable part
      const geometry = parts.length === 1
        ? { type: "LineString", coordinates: parts[0] }
        : { type: "MultiLineString", coordinates: parts };
      out.push({ type: "Feature", properties: f.attributes || {}, geometry });
    }
    // else: null/empty geometry — skip
  }
  return { type: "FeatureCollection", features: out, style: source ? source.style : undefined };
}

// ---------------------------------------------------------------------------
// Geometry simplify (Douglas–Peucker) — shrink dense rings for fast rendering.
// ---------------------------------------------------------------------------

// Perpendicular distance (in degrees) from point p to the segment a→b. Pure.
function perpDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Classic recursive Douglas–Peucker over an open point list. Always keeps the two
// endpoints. Pure. Coordinate-agnostic (works in degrees, pixels, feet — tolerance is
// in the same units as the points); exported for the B704 contour pipeline, which runs
// it in GRID/PIXEL space (a degree-space tolerance would be anisotropic on the ground).
export function douglasPeucker(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  let maxD = -1, idx = -1;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > tol) {
    const left = douglasPeucker(pts.slice(0, idx + 1), tol);
    const right = douglasPeucker(pts.slice(idx), tol);
    return left.slice(0, -1).concat(right); // drop the shared joint
  }
  return [a, b];
}

/* Simplify every feature's geometry into a NEW FeatureCollection (originals untouched),
 * dispatching on geometry type:
 *   • Polygon           — each ring reduced with Douglas–Peucker, ALWAYS re-closed (first ===
 *                         last), a ring collapsing below 4 points dropped, an empty feature dropped.
 *   • LineString /      — each open path reduced with Douglas–Peucker (endpoints always kept), a
 *     MultiLineString     part collapsing below 2 points dropped, an empty feature dropped. (B751.)
 * Pure. */
export function simplifyGeoJson(fc, tolDeg = 0.00003) {
  const features = [];
  for (const feat of (fc && fc.features) || []) {
    const geom = feat.geometry;
    const type = geom && geom.type;
    if (type === "LineString" || type === "MultiLineString") {
      // Lines (RRC pipelines B751, FEMA BFE lines / cross-sections B755) are Douglas–
      // Peucker'd at the same ~11 ft tolerance; BFE lines are short, near-straight
      // cross-lines so the endpoints (which fix a line's position) are always kept and
      // the derived-BFE interpolation off them is unaffected within screening tolerance.
      const parts = type === "MultiLineString" ? geom.coordinates : [geom.coordinates];
      const outParts = [];
      for (const part of parts || []) {
        if (!part || part.length < 2) continue;
        const simp = douglasPeucker(part, tolDeg);
        if (simp.length < 2) continue; // collapsed below a segment — drop
        outParts.push(simp);
      }
      if (!outParts.length) continue;
      const outGeom = outParts.length === 1
        ? { type: "LineString", coordinates: outParts[0] }
        : { type: "MultiLineString", coordinates: outParts };
      features.push({ type: "Feature", properties: feat.properties, geometry: outGeom });
      continue;
    }
    // Polygon (default)
    const rings = (geom && geom.coordinates) || [];
    const outRings = [];
    for (const ring of rings) {
      if (!ring || ring.length < 4) continue; // already degenerate — drop
      const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
      // Simplify the OPEN ring (exclude the duplicate closing vertex), then re-close.
      const open = closed ? ring.slice(0, -1) : ring.slice();
      let simp = douglasPeucker(open, tolDeg);
      simp = simp.concat([simp[0]]); // re-close: first === last
      if (simp.length < 4) continue;  // collapsed below a triangle+close — drop
      outRings.push(simp);
    }
    if (!outRings.length) continue;
    features.push({
      type: "Feature",
      properties: feat.properties,
      geometry: { type: "Polygon", coordinates: outRings },
    });
  }
  return { type: "FeatureCollection", features, style: fc ? fc.style : undefined };
}

// ---------------------------------------------------------------------------
// Screening symbology — colour each polygon by its risk / wetland class.
// ---------------------------------------------------------------------------

// NWI wetland-type → a conventional palette (greens for freshwater veg, blues for
// open water, teals for estuarine/marine). Unknown types fall to a neutral grey.
const NWI_COLORS = {
  "Freshwater Emergent Wetland": "#2e8b57",
  "Freshwater Forested/Shrub Wetland": "#228b22",
  "Freshwater Pond": "#1e90ff",
  "Lake": "#4169e1",
  "Riverine": "#5f9ea0",
  "Estuarine and Marine Wetland": "#20b2aa",
  "Estuarine and Marine Deepwater": "#008b8b",
  Other: "#6b7280",
};

/* Stroke/fill for one feature's properties under a source's style. Order matters for
 * FEMA: floodway and coastal V/VE win over the generic high-risk SFHA test (a
 * floodway IS an SFHA, but the more specific, higher-hazard label should show). Pure. */
export function styleFor(source, props) {
  const style = source && source.style;
  const p = props || {};
  if (style === "fema") {
    if (p.ZONE_SUBTY === "FLOODWAY") return { color: "#991b1b", weight: 1, fillColor: "#dc2626", fillOpacity: 0.45 };
    if (String(p.FLD_ZONE || "").startsWith("V")) return { color: "#5b21b6", weight: 1, fillColor: "#7c3aed", fillOpacity: 0.4 };
    if (p.SFHA_TF === "T") return { color: "#1d4ed8", weight: 1, fillColor: "#2563eb", fillOpacity: 0.35 };
    /* NEW-1 — the 0.2% (500-yr) band is decided by the shared reader, not by a substring. FEMA
     * paints five more X subtypes in this class than `.includes("0.2 PCT")` matched (see
     * floodZone.js), so a shaded-X polygon spelled any other way used to paint as minimal-risk
     * grey — the same collapse this whole strand is about, one layer further down. */
    if (isShadedXSubtype(p.ZONE_SUBTY)) return { color: "#b45309", weight: 1, fillColor: "#f59e0b", fillOpacity: 0.2 };
    return { color: "#9ca3af", weight: 0.5, fillColor: "#9ca3af", fillOpacity: 0.08 }; // X / minimal
  }
  if (style === "nwi") {
    const c = NWI_COLORS[p.WETLAND_TYPE] || NWI_COLORS.Other;
    return { color: c, weight: 1, fillColor: c, fillOpacity: 0.4 };
  }
  if (style === "hydro") {
    // NEW-4/B1078 — hydrography reads as WATER, never as a hazard: a calm blue line, with
    // an engineered channel (canal/ditch, ftype 336) drawn crisper than a natural stream so
    // the two are distinguishable at a glance without a legend.
    const ft = Number(p.ftype ?? p.FTYPE);
    const engineered = ft === 336 || ft === 420 || ft === 428;
    return { color: "#0e7490", weight: engineered ? 2.4 : 1.8, dashArray: ft === 420 ? "5 4" : null, fillOpacity: 0 };
  }
  if (style === "river") {
    // A protected river (DCA) — the deeper river blue of the 100 ft buffer tier (georgiaStreamBuffers.js).
    return { color: "#0369a1", weight: 2.4, fillOpacity: 0 };
  }
  if (style === "trout") {
    // Designated trout water — the cold-water teal the buffer tier uses (georgiaStreamBuffers.js).
    return { color: "#0f766e", weight: 2, fillOpacity: 0 };
  }
  if (style === "pipeline") {
    // B751: color/weight/dash by commodity (fixed map symbology, hazard-encoded). The
    // crosswalk field name comes off the source's registry field map (COMMODITY_DESCRIPTION).
    const field = (source && source.commodityField) || "COMMODITY_DESCRIPTION";
    return pipelineStyleFor(p, 1, field);
  }
  // Unknown style — a safe neutral so a new source never renders invisibly.
  return { color: "#6b7280", weight: 1, fillColor: "#6b7280", fillOpacity: 0.3 };
}

// ---------------------------------------------------------------------------
// (B1092) IDENTIFY — the pure half: which feature is under a point, and what does
// its popover say? Split out of vectorOverlay.js's DOM builders so the planner
// canvas (which has no Leaflet interaction of its own — the SVG owns every click)
// can ask the same questions the map finder's popover asks, off the same answers.
// ---------------------------------------------------------------------------

/* One source's identify rows for a feature's properties: [{ label, text, href }].
 * `href` is null unless the value IS a URL or the source declares a base to build one
 * from — a document reference we can't resolve still shows as text, and a fabricated
 * URL never does. `decode`/`unit` handling lives in the caller-supplied `decode`
 * function so this module stays free of the ftype crosswalk. Pure. */
export function identifyRows(source = {}, props = {}, { decode = (raw) => String(raw), href = () => null } = {}) {
  const out = [];
  for (const f of source.identifyFields || []) {
    const raw = (props || {})[f.field];
    if (raw == null || raw === "") continue;
    out.push({ label: f.label, text: decode(raw, f), href: f.kind === "link" ? href(raw, source) : null });
  }
  return out;
}

// Point-in-ring (ray casting) over a [lng, lat] ring. Pure.
function inRing(ring, lng, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] || [], [xj, yj] = ring[j] || [];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}
/* A polygon's rings, EVEN-ODD: a point is inside when an ODD number of rings contain it. This is the rule the map DRAWS by (Leaflet fills a
 * polygon's ring list even-odd) and the rule the Esri flat ring list is written for — `featuresToGeoJson` stores an Esri feature's rings as
 * ONE `Polygon` whether it has one part or twelve, so "ring 0 is the outer, the rest are holes" misreads every multi-part feature (the
 * second PART was treated as a hole). B2472945 made that visible: cutting city limits out of an ETJ turns one polygon into parts + holes,
 * and the click on plain ETJ ground answered nothing. For a well-formed outer + holes the two rules agree exactly, so nothing that hit
 * before stops hitting; a hit-test must agree with the picture. */
const inPolygon = (rings, lng, lat) => {
  if (!Array.isArray(rings) || !rings.length) return false;
  let n = 0;
  for (const r of rings) if (inRing(r, lng, lat)) n++;
  return n % 2 === 1;
};

// Squared distance from a point to a segment, in degrees (small-area planar is fine at
// screening tolerances — a few feet across one tract).
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const t = L2 <= 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
  const cx = ax + t * dx, cy = ay + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}
const lineNear = (line, lng, lat, tolDeg) => {
  const t2 = tolDeg * tolDeg;
  for (let i = 1; i < (line || []).length; i++) {
    const a = line[i - 1], b = line[i];
    if (!a || !b) continue;
    if (segDist2(lng, lat, a[0], a[1], b[0], b[1]) <= t2) return true;
  }
  return false;
};

/* (NEW-2) Is the cursor within `tolDeg` of this POINT feature's coordinate? The same slop a
 * line gets, for the same reason: a substation drawn as a small disc needs a click target at
 * least as big as it looks on screen. */
const pointNear = (pt, lng, lat, tolDeg) => {
  if (!pt || pt.length < 2) return false;
  const dx = pt[0] - lng, dy = pt[1] - lat;
  return dx * dx + dy * dy <= tolDeg * tolDeg;
};

/* (NEW-3) Is the point within `tolDeg` of any EDGE of this polygon's rings? A NARROW
 * polygon needs the same forgiveness a line gets — see hitFeature's note below. */
const polygonEdgeNear = (rings, lng, lat, tolDeg) =>
  Array.isArray(rings) && rings.some((ring) => lineNear(ring, lng, lat, tolDeg));

/* Which feature of a GeoJSON FeatureCollection is at {lat, lng}? Lines hit by distance
 * within `tolDeg`; polygons hit by containment OR within `tolDeg` of an edge (the caller
 * converts its own pixel / foot tolerance to degrees, since only the caller knows the view
 * scale). Returns the FIRST match — features arrive in the service's own draw order — or
 * null. Pure.
 *
 * (NEW-3) WHY POLYGONS GET THE TOLERANCE TOO. They used to hit-test by containment ALONE:
 * `tolDeg` was accepted and then ignored for every polygon, so a polygon had a click target
 * exactly its own drawn size and not one pixel more, while a line beside it had a forgiving
 * band on both sides. That is fine for a county boundary and useless for the geometry this
 * repo made vector ON PURPOSE so it could be clicked: a BKDD drainage easement is a ~70 ft
 * band, which at the planner's default site zoom is a ribbon a few pixels wide. Three live
 * attempts to tap one returned the coordinate readout instead of the easement card — the
 * taps were landing beside the band, and containment-only means "beside" is a miss with no
 * near-miss recovery. Applying the SAME tolerance to the ring edges makes a thin band as
 * reachable as the channel centreline next to it, and changes nothing for a wide polygon
 * (a tap in its middle was already a hit; a tap just outside its edge now hits it, which is
 * what a user pointing at a boundary means anyway). */
/* EVERY polygon feature that CONTAINS the point (exact containment, no edge tolerance), in the collection's order — for a layer whose polygons STACK (Smyrna's zoning holds overlay
 * districts over base districts), where `hitFeature`'s one answer would hide the others. Pure. */
export function hitFeatures(fc, { lat, lng } = {}) {
  if (!fc || !Array.isArray(fc.features) || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const out = [];
  for (const f of fc.features) {
    const g = f && f.geometry;
    if (!g) continue;
    if (g.type === "Polygon" && inPolygon(g.coordinates, lng, lat)) out.push(f);
    else if (g.type === "MultiPolygon" && (g.coordinates || []).some((poly) => inPolygon(poly, lng, lat))) out.push(f);
  }
  return out;
}

export function hitFeature(fc, { lat, lng, tolDeg = 0.00005 } = {}) {
  if (!fc || !Array.isArray(fc.features) || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  /* TWO PASSES, and the order matters. An EXACT hit anywhere in the collection beats a
   * near-miss anywhere else: with adjacent polygons (two counties sharing a border) a tap
   * just inside one is within tolerance of the other's edge, and a single-pass loop would
   * hand back whichever came first in draw order. Containment first keeps that answer exact
   * and confines the new tolerance to taps that previously hit NOTHING at all. */
  let edgeHit = null;
  for (const f of fc.features) {
    const g = f && f.geometry;
    if (!g) continue;
    const c = g.coordinates;
    if (g.type === "Polygon") {
      if (inPolygon(c, lng, lat)) return f;
      if (!edgeHit && polygonEdgeNear(c, lng, lat, tolDeg)) edgeHit = f;
      continue;
    }
    if (g.type === "MultiPolygon") {
      if ((c || []).some((poly) => inPolygon(poly, lng, lat))) return f;
      if (!edgeHit && (c || []).some((poly) => polygonEdgeNear(poly, lng, lat, tolDeg))) edgeHit = f;
      continue;
    }
    if (g.type === "LineString" && lineNear(c, lng, lat, tolDeg)) return f;
    if (g.type === "MultiLineString" && (c || []).some((ln) => lineNear(ln, lng, lat, tolDeg))) return f;
    /* NEW-2 — POINT features. A point has no interior and no edge, so it can only ever be a
     * tolerance hit; it is recorded as an `edgeHit` (a near-miss) rather than returned
     * immediately so a genuine containment in a polygon still wins the two-pass ordering
     * above. Without this branch a substation was simply unhittable on the planner canvas —
     * the click/hover identify could reach lines and bands but never a point asset. */
    if (g.type === "Point") {
      if (!edgeHit && pointNear(c, lng, lat, tolDeg)) edgeHit = f;
      continue;
    }
    if (g.type === "MultiPoint") {
      if (!edgeHit && (c || []).some((pt) => pointNear(pt, lng, lat, tolDeg))) edgeHit = f;
      continue;
    }
  }
  return edgeHit;
}

// ---------------------------------------------------------------------------
// Vector vs. flat-image decision — keep the map fast and the server happy.
// ---------------------------------------------------------------------------

/* Decide whether to draw real polygons ("vector") or fall back to the flat image
 * service ("image") for a source at the current view. Image wins when: the source
 * has no vector query at all (image-only), a prior vector pull errored, the view is
 * zoomed out past the source's minVectorZoom, or the bbox covers more area than
 * maxAreaDeg (too many polygons to pull/draw smoothly). Otherwise vector. Pure. */
export function decideVectorOrImage(source, { zoom, bboxAreaDeg, lastVectorError } = {}) {
  const q = source && source.query;
  if (!q) return "image"; // image-only source
  if (lastVectorError) return "image";
  if (typeof zoom === "number" && zoom < q.minVectorZoom) return "image";
  if (typeof bboxAreaDeg === "number" && bboxAreaDeg > q.maxAreaDeg) return "image";
  return "vector";
}

// ---------------------------------------------------------------------------
// Cached fetch (browser-cache tier only — no cloud) — the SWR entry point.
// ---------------------------------------------------------------------------

// A stable cache key per source + bbox (bbox rounded to 3 decimals so a tiny pan
// reuses the same entry). A tier stamps its FULL detail level — offset AND
// precision — into the key (coarse and fine pulls must never overwrite each other,
// and a registry precision retune must bust the cache rather than serve old-detail
// geometry for a whole TTL); a source-level "all" tier has ONE key regardless of
// view. Exported for the overlay + tests. Pure.
export function vectorKey(source, bbox, tier = null) {
  const r = (n) => Number(n).toFixed(3);
  const det = tier ? `@${tier.offsetDeg}p${(tier.precision) || 5}` : "";
  // A registry FIELD-LIST change must bust the cache too (B707: fema gained
  // DEPTH/V_DATUM) — sources without keyRev keep their existing keys untouched.
  const rev = source.query && source.query.keyRev ? `!r${source.query.keyRev}` : "";
  if (tier && tier.scope === "all") return `vec:${source.id}:all${det}${rev}`;
  const box = `${r(bbox.w)},${r(bbox.s)},${r(bbox.e)},${r(bbox.n)}`;
  return `vec:${source.id}:${box}${det}${rev}`;
}

/* Fetch a source's simplified GeoJSON over a bbox THROUGH the browser-local SWR
 * cache (B96): paint the last-good copy instantly, refresh in the background, and
 * always carry the data's age. The cache + clock are injected (the app passes the
 * `gisCache` singleton; tests pass a fresh `createGisCache`). Returns the SWR result
 * reshaped as { data, ts, stale } — `data` is the cached copy if present else the
 * freshly-fetched copy; `ts`/`stale` come from the cache entry. The whole pull→
 * GeoJSON→simplify pipeline is the cache's fetcher, so it only runs on a miss/stale.
 *
 * Tiered sources (B694): pass `zoom` so the detail tier is picked here — a "bbox"
 * tier snaps the bbox outward to its grid cell (pan-stable key), an "all" tier
 * ignores the view entirely (one source-level entry). Tiered pulls skip the client
 * Douglas–Peucker: the server already generalized to the tier's maxAllowableOffset.
 * Pass `onFresh` to learn when a stale entry's background refresh lands (so a map
 * layer can swap the new geometry in without waiting for the next pan). */
export async function fetchCached(source, bbox, { cache, fetchJson = defaultFetchJson, now, zoom, onFresh } = {}) {
  const tier = pickTier(source, zoom);
  const effBbox = tier && tier.scope !== "all" && tier.cellDeg ? snapBbox(bbox, tier.cellDeg) : bbox;
  const key = vectorKey(source, effBbox, tier);
  const fetcher = async () => {
    const pulled = await fetchVectorFeatures(source, tier && tier.scope === "all" ? null : effBbox, { fetchJson, tier });
    let { features, truncated } = pulled;
    const { sourceMs } = pulled;
    let netNote = null;
    if (source.query.netAgainst && features.length) {
      /* B2472945 — cut the ETJ by the city layer's limits, read THROUGH ITS OWN CACHE ENTRY (`fetchCached` on the city source: the same
       * simplified polygons the City limits line is drawn from). A city layer that cannot answer FAILS this pull — a partial answer
       * would be cached for the full TTL as an ETJ drawn over a city, the very picture this item removes (LOUD-FAILURE). */
      const citySource = VECTOR_SOURCES[source.query.netAgainst];
      if (!citySource) throw new Error(`ETJ netting: no "${source.query.netAgainst}" source registered`);
      let city;
      try { city = await fetchCached(citySource, effBbox, { cache, fetchJson, now, zoom }); }
      catch (e) { throw new Error(`ETJ could not be netted against city limits — the city layer did not answer (${(e && e.message) || e})`); }
      const cityPolys = cityPolysFromGeoJson((city.data && city.data.features) || []);
      const ref = effBbox ? [(effBbox.w + effBbox.e) / 2, (effBbox.s + effBbox.n) / 2] : [-95.4, 29.8];
      // The two layers are generalised independently at this tier; a ribbon narrower than that mismatch is not ETJ ground.
      const minWidthM = tier && tier.offsetDeg ? (tier.offsetDeg * 111320) / 2 : 1.5;
      const net = netEtjFeatures(features, cityPolys, { ref, minWidthM });
      features = net.features;
      netNote = { touched: net.touched, dropped: net.dropped, cityFeatures: cityPolys.length };
      if (city.data && city.data.truncated) truncated = true;   // an undercounted city layer means an incompletely netted ETJ
    }
    const fc = featuresToGeoJson(features, { source });
    const out = tier ? fc : simplifyGeoJson(fc);
    // Surface the maxFeatures cap on the stored payload (B707): a capped pull is an
    // UNDERCOUNT — consumers (the mitigation engine) must flag it, never read it as
    // "everything". Silent truncation is the fabricated-all-clear class.
    if (truncated) out.truncated = true;
    if (pulled.softFailed && pulled.softFailed.length) out.softFailed = pulled.softFailed;   // NEW-1/NEW-2: a county row that did not answer — reported on the payload, never silent
    if (sourceMs) out.sourceMs = sourceMs;   // multi-source layers: how long each publisher took (rides the cached payload)
    if (netNote) out.netted = netNote;        // B2472945: what the city-limits cut did, so it is reportable and testable
    return out;
  };
  const { cached, stale, fresh } = cache.swr(key, fetcher, { ttl: source.query.ttl, onFresh });
  if (cached) {
    // Last-good copy exists: hand it back NOW; if it was stale the background refresh
    // is already running (kicked off by swr) and will swap into the cache. `stale`
    // mirrors the cache entry so the caller can show "refreshing…" honestly.
    return { data: cached.data, ts: cached.ts, stale };
  }
  // Cold cache (no copy to paint): await the first fetch so the caller has geometry.
  const r = await fresh;
  if (r && r.error && !r.data) throw r.error; // cold + failed fetch: surface it (LOUD) — the overlay decides the fallback
  const ts = r.ts != null ? r.ts : (now ? now() : Date.now());
  return { data: r.data, ts, stale: false };
}
