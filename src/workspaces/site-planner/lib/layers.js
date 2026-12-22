/* Shared map-layer system — the single source of truth for overlay layers,
 * used by BOTH the map finder and the site planner so a layer added here shows
 * up on both surfaces with no duplication.
 *
 * - STATEWIDE: overlays that apply anywhere (FEMA, NWI, TxRRC).
 * - JURISDICTION_LAYERS (from counties.js): local utility/district layers listed
 *   per county when that county is in view.
 * - ALL_LAYERS: the flattened id→config map the sync helper manages.
 * - syncOverlayLayers(): add/remove/opacity esri dynamicMapLayers on a Leaflet
 *   map to match an `overlays` state object. Both pages call this same function.
 *
 * Every endpoint is a free, keyless public ArcGIS REST service rendered
 * server-side (export image) so each agency's standard symbology comes through.
 */
import { fetchWithRetry } from "./gisFetch.js";
import * as EL from "esri-leaflet";
import { guardRasterErrors } from "./parcelOpacityGuard.js"; // NEW-1 (2026-11-12): an /export image failing after its row was switched off must not throw "removeLayer of null"
import { flattenTooltip } from "./flatLabel.js"; // NEW-1 (pan stutter, 2026-10-30): a label positions with a 2D transform, not a layer-promoting 3D one
import { JURISDICTION_LAYERS } from "./counties.js";
import { LAZY_LAYER_FILES } from "./lazyLayerFiles.js"; // batch K stage 1 — the per-state layer files that load on demand
import { LAZY_LAYER_INDEX } from "./lazyLayerIndex.generated.js";
import { PRELOADED } from "./lazyLayerPreload.js"; // null in production; every file, statically, under vitest
import { JURISDICTION_SOURCES, ETJ_SOURCES, roadAuthorityStyle, ROAD_AUTHORITY_LEGEND } from "./jurisdiction.js";
import { GIS_SOURCES } from "../../../shared/gis/sources.js";
import { overpassLayer, mapillaryLayer, bedrockLayer } from "./evidenceLayers.js";
import { TERRAIN_MIN_ZOOM } from "./terrainGate.js";
/* NEW-1 — every zoom gate in the app, declared in ONE leaf so the registry rows below can
 * state theirs and the Layers panel can report it as live state. `PIPELINE_VECTOR_MIN_ZOOM`
 * mirrors VECTOR_SOURCES.txrrc_pipe.query.minVectorZoom (pinned by test/layerZoomGate). */
import { OSM_MIN_ZOOM, MAPILLARY_MIN_ZOOM, SOIL_BEDROCK_MIN_ZOOM } from "./layerZoomGate.js";
const PIPELINE_VECTOR_MIN_ZOOM = 13;
import { loadTerrain } from "./terrainLazy.js";
import { setViewLegend, clearViewLegend } from "./viewLegendStore.js";
import { BOUNDARY_FALLBACK_INK } from "./boundaryStyle.js";
import { declutterBoxes } from "./boundaryLabels.js";
// NEW-1 (Imagery & Layers) — the owner's contour interval (1/2/5/10 ft), a device pref; a tiny leaf, safe on the boot path.
import { getContourInterval, subscribeContourInterval } from "./contourIntervalPref.js";
import {
  isTransientStatus, dynamicLayerOptions, imageLayerOptions, featureLayerOptions, featureBaseStyle, featureRetryDecision,
  wireRasterStatus, RASTER_STALL_MS, pointSymbolOptions, identifyCapable, countVertices, FEATURE_VERTEX_BUDGET, FEATURE_VERTEX_TOTAL,
} from "./layerRequest.js";
import { cachedVectorLayer, cachedPipelineLayer, cachedCorridorLayer, isPointFeature } from "./vectorOverlay.js";
import { foldBoundaryItems } from "./jurisdictionCard.js";
// One-line predicate, needed synchronously when a layer is built — see featureHoverAttach.js for
// why the rest of the hover engine is deferred.
const hoverIdentifyEnabled = (cfg) => !!(cfg && cfg.hoverIdentify);
import { installDefaultMarkerIcon, pointToLayerFor } from "./mapSymbols.js";
import { PIPELINE_LEGEND, commodityBucketRecord } from "./pipelineCommodity.js";
import { DEFAULT_CORRIDOR_WIDTH_FT } from "./pipelineCorridor.js";
import { proxyServiceUrl } from "../../../shared/gis/gisProxyCore.js";
// NEW-2 — the baked-flood-tile DECISION only (pure, a few hundred bytes). The renderer and the
// vector-tile stack behind it are reached by dynamic import at switch-on; see floodTileLayer.js.
import { floodTilesEnabled, resolveFloodSource } from "../../../shared/gis/floodTiles.js";
import { releaseLayer } from "./tileLifecycle.js";
// NEW-1 — THE map stacking model. Every layer's pane comes from its declared ROLE
// (area under the site elements, line/point over them); nothing here picks a z-order.
import {
  rolesOf, isRoleSplit, panesForRole, panesForLayer, bandKey, configCanLift,
  PANE_AREA, PANE_LINE, PANE_AREA_LABEL, PANE_LINE_LABEL, PANE_AREA_FRONT, PANE_AREA_FRONT_LABEL,
} from "./mapStack.js";

// NEW-1 — resolve Leaflet's default marker images for the bundler before any layer is built,
// so an accidental default marker degrades to a real pin instead of a broken-image glyph.
installDefaultMarkerIcon();

export { JURISDICTION_LAYERS };

/* Layers-panel GROUP taxonomy (B898 redesign) — decision-impact order, not data-provider
 * order. Every layer config below carries a `group` (one of the keys here) + an `order`
 * (its position within that group); LayerPanel.jsx is purely data-driven off these two
 * fields instead of hard-coding which JS object renders where. Provider names (OSM/HIFLD/
 * TxRRC/COH/HCFCD/…) are never the group name and never the row label — they live in each
 * config's `source` field, surfaced only in the per-row ⓘ ("Source: …"), reusing the same
 * provenance pattern the Yield panel's SourceTag system shipped (B895). */
export const LAYER_GROUP_ORDER = ["base", "flood", "utilities", "environmental", "access", "jurisdiction"];
export const LAYER_GROUP_LABEL = {
  base: "Base & terrain",
  flood: "Flood & drainage",
  utilities: "Utilities serving the site",
  environmental: "Environmental & hazards",
  access: "Access & infrastructure",
  jurisdiction: "Jurisdictions & authority",
};

/* Consolidated-layer registry — ONE panel row drives SEVERAL underlying source adapters
 * (`cfg.mergeGroup` tags the members). This is the Water & sewer / Electric / Fire-hydrants
 * consolidation: today's provider-named rows (Houston water lines, Houston wastewater, MUD /
 * water districts, Water/sewer CCN, …) become members of one id here, each keeping its own
 * fetch untouched (see layerPanelInfo.js buildGroupSlots + LayerPanel.jsx mergeGroupRow).
 *
 * ⛔ INCLUSIVE BY DESIGN — never AHJ-exclusive (owner rule, chat NEW-2). Near a jurisdiction
 * boundary or inside an ETJ, a site can realistically be served by a NEIGHBORING provider (CCN
 * extension, wholesale supply, annexation, a nearby main) — so a merge group must never filter
 * down to "the one jurisdiction the parcel sits in." Every member always toggles together and
 * renders whatever its own source returns for the current map view (each adapter already scopes
 * itself geographically — a City-of-Houston export simply paints nothing far from Houston); nothing
 * here re-filters by the parcel's AHJ. The existing coverage/Relevance system (coverage.js) is the
 * ONLY dimming/hiding mechanism, is buffered (default ~2.5 mi, user-adjustable), and defaults to
 * "Dim" (never hides) — so a provider just across a boundary stays visible, never suppressed. The
 * per-row ⓘ lists every contributing provider by name so a user can tell whose main/territory each
 * feature belongs to. Applies to ALL THREE merge groups below, not just Water & sewer. */
export const MERGE_GROUPS = {
  /* NEW-1 (Imagery & Layers redesign) — ONE row for the boundary sets: the county line, the city
   * limits and (Texas only) the ETJ. Drives the existing keys; each member keeps its own fetch. The
   * panel reads only the members that can serve the site, so a Georgia site drives ga_county +
   * ga_city and never sees an ETJ. */
  counties_cities: {
    label: "Counties & Cities",
    note: "County lines (heavier), city limits (thin) and, in Texas, the city ETJ (dashed) — one switch for all of them.",
  },
  /* NEW-1 — ONE Pipelines row: the authoritative TxRRC lines in Texas, the four approximate EIA
   * transmission rows in Florida / Georgia (one product = one colour in every state). */
  pipelines: {
    label: "Pipelines",
    note: "Mapped pipeline routes by product. Schematic and approximate — never a survey; confirm with the title commitment, an ALTA survey and an 811 locate.",
  },
  water_sewer: {
    label: "Water & Sewer",
    note: "Mains AND service territory (who is entitled to serve — CCN/MUD) from every provider whose data reaches this area — not just the parcel's own jurisdiction, so a neighboring provider's main or territory still shows.",
  },
  electric: {
    label: "Electric",
    note: "Overhead lines, substations and poles from every source that reaches this area.",
  },
  fire_hydrants: {
    label: "Fire Hydrants",
    note: "Best-available hydrant locations from every source that reaches this area. Overlapping points from different sources are shown as each source reports them — not yet merged into one marker (follow-up: NEW-2, needs coh_hydrants converted from a raster export to a queryable vector layer before points can be compared).",
  },
};

/* Should raster (export-image) layers go through the same-origin Drive-backed cache proxy
 * (B445)? Default ON; an explicit VITE_GIS_PROXY=0/false/off is the kill switch. Safe to leave
 * on everywhere: the proxy fails open (302 → agency) and the client also one-shot falls back to
 * the direct agency URL if the proxy isn't serving (e.g. not deployed), so a layer always renders
 * — caching is a pure enhancement on top. */
export function gisProxyEnabled() {
  try {
    const v = import.meta.env && import.meta.env.VITE_GIS_PROXY;
    return v !== "0" && v !== "false" && v !== "off";
  } catch (_) { return true; }
}

/* Best-effort "as of Xm ago" age for a proxied raster layer: read the image's current proxy
 * export URL, ask the proxy's ?meta=1 sidecar how old the cached copy is, and surface it through
 * the same onStatus {ts, stale} channel the panel already renders. Never throws; if the proxy
 * isn't serving or internals are unavailable, the layer just shows no age (no regression). */
function reportCacheAge(lyr, k, onStatus) {
  try {
    const u = lyr && lyr._currentImage && lyr._currentImage._url;
    if (!u || u.indexOf("/api/gis-cache/") === -1) return;
    const metaUrl = u + (u.indexOf("?") === -1 ? "?" : "&") + "meta=1";
    fetch(metaUrl)
      .then((r) => (r && r.ok ? r.json() : null))
      .then((m) => { if (m && m.cached && typeof m.ts === "number" && lyr && lyr._map) onStatus && onStatus(k, "loaded", null, { ts: m.ts, stale: !!m.stale }); }) // B557: lyr._map guard — don't report age on a since-removed layer
      .catch(() => {});
  } catch (_) { /* age is optional */ }
}

/* NEW-1 (FL/GA pipelines) — the four EIA transmission-pipeline rows share one shape, built here so
 * the "approximate" wording, the state scope and the 811 pointer cannot drift apart across them.
 * ⛔ `statesNot: ["TX"]` is load-bearing: a Texas site must never be offered the approximate EIA
 * layer as a stand-in for the authoritative TxRRC one (the row is not listed in Texas, exactly like every other
 * out-of-state row), and every site OUTSIDE Texas — whether or not the app has a region for its state — is offered it,
 * because it is the only pipeline source that works there (the RRC row is `states: ["TX"]`). The URL comes from the registry — never inline. */
const EIA_APPROX_INFO = "Approximate — major transmission lines only. No local gas mains or gathering lines, and geometry can be miles off.";
const EIA_APPROX_CAVEAT = "Not a survey and not complete. Confirm with the title commitment (easements), an ALTA survey and an 811 locate — call 811 before any dig.";
/* NEW-2 — each EIA line is drawn in the SAME commodity class the Texas RRC layer uses for that product
 * (pipelineCommodity.js: colour, dash and weight — natural gas amber, refined/petroleum green dashed, crude
 * violet, gas liquids red), so one product reads as one colour in every state, and none is a hydrography or
 * flood blue. Solid strokes at the hierarchy's constraint ceiling (0.85, weight 3): the commodity is told apart by colour + dash, never by fading.
 * `styleFn` (not a flat colour) so an opacity change re-derives the WHOLE style rather than a bare `{opacity}`. */
const eiaPipelineRow = (regKey, { label, bucket, order, title }) => {
  const b = commodityBucketRecord(bucket);
  const w = Math.min(b.weight, 3); // the layer hierarchy caps a constraint line at 3 (the HVL class is 4 on the Texas layer)
  return {
  kind: "esriFeature", label, mergeGroup: "pipelines", // NEW-1 (Imagery & Layers) — the four EIA rows drive the ONE Pipelines row on any site outside Texas
  source: "US EIA (via Esri U.S. Federal Datasets)",
  url: GIS_SOURCES[regKey].serviceUrl, minZoom: 9, color: b.color, weight: w, opacity: 0.85,
  styleFn: (_props, opacity) => ({ color: b.color, weight: w, dashArray: b.dash || null, opacity, fill: false }),
  legendDash: !!b.dash, // NEW-1 (Imagery & Layers) — the merged Pipelines key draws the same dash the map does
  hoverIdentify: true, canvasIdentify: true, hoverTitle: title + " (approximate)", hoverSource: "US EIA",
  hoverFields: [{ names: ["Pipename", "PIPENAME"] }, { names: ["Operator", "Opername", "OPERATOR"] }],
  sublabel: EIA_APPROX_INFO,
  // NEW-1 — an empty view on an APPROXIMATE, transmission-only map is not evidence of absence, so this row never says "No features".
  emptyMsg: "None mapped in this view — not proof there are none.",
  note: "US Energy Information Administration Energy Atlas — national, transmission-only. Loads zoomed in.",
  infoCaveat: EIA_APPROX_CAVEAT,
  // NEW-1 stacking role (lib/mapStack.js): pipeline centrelines.
  role: "line",
  statesNot: ["TX"],
  group: "environmental", order,
  };
};


export const STATEWIDE = {
  fema: {
    label: "FEMA Flood Zones", swatch: "#1e9bb0",
    url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer",
    // NFHL sublayers 27 (Flood Hazard Boundaries) + 28 (Flood Hazard Zones), standard
    // symbology. Both are scale-gated AT THE SOURCE (minScale ~1:36,112), so they only
    // draw once zoomed in to roughly neighbourhood level (~zoom 14+); at city-wide zoom
    // the export is a blank transparent PNG — that's expected, not a failure. Verified
    // rendering in a real browser 2026-06-17: teal AE floodplain / orange floodway / red
    // boundaries paint correctly along the bayous, and the host is CORS-clean (an
    // Access-Control-Allow-Origin header is present on both metadata and /export).
    layers: [27, 28],
    note: "Flood zones appear once you zoom in to about street level — hidden at city-wide zoom.",
    opacity: 0.55,
    // NEW-1 stacking role (lib/mapStack.js): NFHL 28 = Flood Hazard ZONES (filled); 27 = Flood Hazard BOUNDARIES (strokes), drawn over the zones in the same band.
    roleLayers: { area: [28], line: [27] },
    group: "flood", order: 1,
    // B1076 — the flood group's four tiers. FEMA is the REGULATORY tier: an adopted map a
    // floodplain administrator enforces. Never merge it with an advisory model.
    floodTier: "regulatory", agency: "FEMA",
    /* NEW-7 — an EMPTY identify from THIS layer is not "nothing here". NFHL does not cover
     * everywhere, so no polygon under the cursor means no effective flood map at that point —
     * which is the opposite risk position from "checked, and clear". The generic "Nothing here"
     * reads as the all-clear, so this row opts into the honest gap wording instead (the copy
     * itself lives in floodZone.js `FLOOD_ABSENCE`, with the panel's, so the two can't drift). */
    identifyGap: "flood",
    /* NEW-2 — this row MAY render from a baked per-county PMTiles archive instead of FEMA's live
     * /export, when the flag is on and the plan's county has one. It is the same row either way:
     * a second panel entry would double-paint and would ask the user a question about our
     * plumbing. `floodTiles` is the opt-in; `syncOverlayLayers` makes the call per plan, and a
     * missing or unreadable archive falls straight back to the raster path below. */
    floodTiles: true,
    /* ⛔ B1490144 (owner request 2026-09-10, verbatim: "remove the feature where my
     * mouse tells me the floodplain status when the floodplain layer is on") — this row is
     * excluded from EVERY cursor-driven identify, both the raster ask (`identify: false`, read by
     * `identifyCapable` in layerRequest.js, which is what `rasterIdentifyLayers` gates on — the
     * one function both the planner canvas's hover and the map finder's hover/click share) and
     * the vector/tiles ask (`canvasIdentify: false`, read by `identifyOverlaysAt`). Scoped to
     * THIS layer only — every other raster-painted layer (wetlands, the City mains, HCFCD, BKDD,
     * the wells) is untouched. The Layers panel's own FEMA verdict (`femaVerdict` in
     * components/LayerPanel.jsx, via `floodZoneCopy.femaZoneVerdict`) is a SEPARATE, deliberate
     * ask-on-purpose surface and does not read either flag — it is unaffected. `identifyGap`
     * above is left alone too: it is generic coverage-gap machinery another layer could still opt
     * into, not flood-specific code, and `test/layerConsolidation.test.js` already pins it. */
    identify: false,
    canvasIdentify: false,
  },
  wetlands: {
    kind: "dynamic", label: "Wetlands", swatch: "#2b8a6e",
    source: "National Wetlands Inventory (USFWS)",
    // CRISP VECTOR NWI — the look of the official USFWS Wetlands Mapper (true polygon outlines +
    // Cowardin class labels like PFO1A / PSS1A / PUBH), NOT a coarse raster. History: the old vector
    // host (fwspublicservices.wim.usgs.gov/wetlandsmapservice/…/Wetlands/MapServer) went down 2026-06
    // with a hard HTTP 500 across its whole catalog (B129) and is STILL 500. The new host
    // fwsprimary.wim.usgs.gov is mid-migration: its public /server/…/Wetlands/MapServer is an empty
    // dynamic shell (export + query both 500), and its Wetlands_Raster/ImageServer renders but is a
    // 100-m-per-pixel raster — it paints wetlands as ugly ~100 m BLOCKS, not real shapes (B133 shipped
    // that by mistake; B134 fixes it). The actual crisp vector polygons live in the staging service
    // Test/Wetlands_gdb_split/MapServer: layer 0 ("Wetlands") is empty; the data is split into layer
    // 1 = Wetlands_CONUS_East and layer 2 = Wetlands_CONUS_West, so we request layers:[1,2] (covers
    // the whole lower-48; Texas is in West). It's a dynamicMapLayer (esri /export f=image), like FEMA
    // — verified 2026-06-17 in a real browser: the layers=show:1,2 export returns HTTP 200 image/png
    // with true-shape polygons + labels over Sheldon Lake, and the host is CORS-clean (echoes
    // Access-Control-Allow-Origin: https://planyr.io). Source-scale-gated (layer minScale ~1:250k) —
    // like FEMA, zoom in to about city level to see polygons. CAVEAT: "Test/" is a USFWS STAGING path
    // during their host migration; it may be renamed/removed when the production Wetlands/MapServer is
    // repopulated (revisit then, or if fwspublicservices recovers). If it dies, the honest "service
    // unavailable" path (B129) still applies; the durable fix is a /server proxy through our own origin.
    url: "https://fwsprimary.wim.usgs.gov/server/rest/services/Test/Wetlands_gdb_split/MapServer",
    layers: [1, 2],
    note: "NWI is for screening only — not a jurisdictional determination.",
    opacity: 0.55,
    // NEW-1 stacking role (lib/mapStack.js): NWI Cowardin polygons render as filled shapes.
    role: "area",
    group: "environmental", order: 1,
  },
  txrrc_pipe: {
    // B751: now a VECTOR LINE layer — crisp polylines colored by commodity at working zoom,
    // falling back to the agency raster (imageFallback below) only when zoomed far out. The
    // VECTOR_SOURCES.txrrc_pipe row (vectorLayers.js) owns the /query pull + commodity styling;
    // this config is the panel/legend/fallback glue. Registry drives it — one source of truth.
    kind: "vectorLine", label: "Pipelines", mergeGroup: "pipelines",
    source: "Texas Railroad Commission (RRC)",
    legend: PIPELINE_LEGEND, // six commodity classes, named under the row while on
    // B517: the AUTHORITATIVE statewide RRC service — matches the GIS source registry
    // (sources.js `pipelines`) and the Site Analysis count path. The old Harris-County
    // republication (www.gis.hctx.net/.../TXRRC/Pipelines) is ~99.8% incomplete outside Harris.
    // Repointed (NOT deleted, per B751): this /export raster is now the FAR-OUT imageFallback.
    imageFallback: {
      url: "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer",
      layers: [13], // Pipelines (polyline) — the registry's brief-verified sublayer
    },
    note: "RRC T-4 permit routes — schematic, not surveyed locations.",
    opacity: 0.85,
    // NEW-1 stacking role (lib/mapStack.js): Commodity-colored pipeline centrelines.
    role: "line",
    states: ["TX"],
    group: "environmental", order: 2,
  },
  txrrc_pipe_easement: {
    // B752: ASSUMED easement screening corridor — a translucent band off the B751 pipeline
    // centerlines (shares that pull/cache; draws only the bands, tinted by commodity, beneath the
    // lines). NOT a surveyed easement — the caveat below is as prominent as the band.
    kind: "pipelineCorridor", label: "Pipeline Easement Corridor (Assumed)", settingOf: "txrrc_pipe",
    pipelineSource: "txrrc_pipe", corridorWidth: true, // corridorWidth → LayerPanel shows the inline width control
    // NEW-1 — DECLARED so the Layers panel can say "not showing at this zoom" and offer the
    // fix. The corridor only exists where the centrelines came back as VECTORS, so its gate is
    // the pipeline source's own `query.minVectorZoom`; `test/layerZoomGate.test.js` pins the two
    // together, because a declared number that drifts from the runtime one is worse than none.
    minZoom: PIPELINE_VECTOR_MIN_ZOOM,
    opacity: 0.85,
    note: "ASSUMED screening corridor drawn off a SCHEMATIC centerline — NOT a surveyed easement. Doubly approximate (schematic line × assumed width). Confirm via title commitment / recorded easement instrument + an 811 one-call before relying on it.",
    // NEW-1 stacking role (lib/mapStack.js): A buffered band — a fill, so it goes under the plan (its centreline rides over).
    role: "area",
    states: ["TX"],
    group: "environmental", order: 3,
  },
  txrrc_wells: {
    label: "Oil & Gas Wells", swatch: "#7f1d1d",
    source: "Texas Railroad Commission (RRC)",
    // B517: authoritative statewide RRC service (see txrrc_pipe). Was the Harris-clipped host.
    url: "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer",
    layers: [1], // Well Locations (point); RRC symbology shows status
    note: "Well symbols show status — active, plugged, dry hole, injection, etc.",
    opacity: 0.55,
    // NEW-1 stacking role (lib/mapStack.js): Well symbols.
    role: "point",
    states: ["TX"],
    group: "environmental", order: 4,
  },
  eia_gas: eiaPipelineRow("eiaGas", { label: "Gas Pipelines (Approx.)", title: "Natural gas pipeline", bucket: "gas", order: 8 }),
  eia_petroleum: eiaPipelineRow("eiaPetroleum", { label: "Petroleum Product Pipelines (Approx.)", title: "Petroleum product pipeline", bucket: "refined", order: 9 }),
  eia_crude: eiaPipelineRow("eiaCrude", { label: "Crude Oil Pipelines (Approx.)", title: "Crude oil pipeline", bucket: "crude", order: 10 }),
  eia_hgl: eiaPipelineRow("eiaHgl", { label: "Gas Liquids Pipelines (Approx.)", title: "Hydrocarbon gas liquids pipeline", bucket: "hvl", order: 11 }),
  ccn_service: {
    // Public-data screening PHASE 1 — water & sewer CCN service areas ("who holds the
    // certificate to serve this site"). The Site Analysis Water/Sewer CCN cards drive this
    // overlay (mapLayer: "ccn_service"). Rendered as an agency /export image (like jur_mud) so
    // the PUCT symbology comes through and it paints via a CORS-exempt <img>. The Harris County
    // GIS MapServer hosts BOTH water (layer 1) + sewer (layer 2) in EPSG:2278; its URL comes
    // from the registry (ccnSewer row) so no endpoint is inlined here. Coverage is the Houston
    // region (see the ccnSewer registry notes); the analysis WATER card reads the statewide TWDB
    // source, so a site's certificated-provider ANSWER can be more complete than this visual.
    // B898: this is now a MEMBER of the "Water & sewer" consolidated layer (mergeGroup
    // water_sewer, alongside coh_water/coh_ww/jur_mud below) — its own row/label no longer
    // shows solo; `label` here is the per-provider line the merged row's ⓘ lists.
    kind: "dynamic", label: "Water/Sewer Service Territory (CCN)", swatch: "#0e7490",
    source: "PUC CCN, via Harris County GIS",
    url: GIS_SOURCES.ccnSewer.serviceUrl, layers: [1, 2], opacity: 0.5,
    note: "PUC water (blue) + sewer (green) certificate-of-convenience service areas — who is certificated to serve retail water/sewer. A boundary is a retail monopoly to serve, NOT proof a line is in the ground. Houston-region coverage. Screening only — confirm with the utility/PUC.",
    infoCaveat: "A CCN boundary means a utility is CERTIFICATED to serve retail water/sewer here — not that a main is already built to a given parcel. Confirm service, capacity, and tap availability with the utility.",
    // NEW-1 stacking role (lib/mapStack.js): Certificated service TERRITORY polygons.
    role: "area",
    states: ["TX"],
    group: "utilities", mergeGroup: "water_sewer", order: 1,
  },
  env_lpst: {
    // Public-data screening PHASE 2 — TCEQ leaking petroleum storage tank (LPST) sites. The
    // Site Analysis "Leaking petroleum tanks" card drives this overlay (mapLayer: "env_lpst").
    // Agency /export image (MapServer, CORS-exempt <img>), URL from the registry (no inline).
    kind: "dynamic", label: "Leaking Petroleum Tanks", swatch: "#a21caf",
    source: "Texas Commission on Environmental Quality (TCEQ)",
    url: GIS_SOURCES.lpst.serviceUrl, layers: [0], opacity: 0.55,
    note: "TCEQ Leaking Petroleum Storage Tank sites — documented petroleum-UST releases. A Phase I ESA PRE-SCREEN, not a substitute. Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): LPST site symbols.
    role: "point",
    states: ["TX"],
    group: "environmental", order: 6,
  },
  env_cleanups: {
    // Public-data screening PHASE 2 — EPA Superfund (NPL) + RCRA cleanup sites (FRS-derived).
    // FeatureServer point layer → esriFeature (vector markers); gated to zoomed-in (national
    // dataset). URL from the registry. Drives the "EPA Superfund / RCRA cleanups" card.
    kind: "esriFeature", label: "EPA Superfund & RCRA",
    source: "US EPA",
    url: GIS_SOURCES.epaCleanups.serviceUrl, minZoom: 11, color: "#b45309", weight: 2, opacity: 0.55,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Cleanup site", hoverSource: "US EPA",
    hoverFields: [{ names: ["PRIMARY_NAME", "NAME", "SITE_NAME"] }, { names: ["SITE_TYPE", "PROGRAM", "TYPE"] }],
    note: "EPA 'Cleanups in My Community' — Superfund (NPL) + RCRA corrective-action sites. A Phase I ESA PRE-SCREEN, not a substitute. Loads zoomed in (national dataset).",
    // NEW-1 stacking role (lib/mapStack.js): Superfund/RCRA site points.
    role: "point",
    group: "environmental", order: 7,
  },
  faults: {
    // Public-data screening PHASE 3 — Houston-area active surface growth-fault traces. The Site
    // Analysis "Active surface faults" card drives this overlay (mapLayer: "faults"). FeatureServer
    // line layer → esriFeature (vector), zoom-gated. URL from the registry (no inline endpoint).
    kind: "esriFeature", label: "Active Surface Faults", regions: ["houston_metro"],
    source: "USGS SIM 2874, via University of Houston GIS",
    url: GIS_SOURCES.growthFaults.serviceUrl, minZoom: 11, color: "#7c2d12", weight: 2.5, opacity: 0.85,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Surface fault trace", hoverSource: "USGS SIM 2874",
    hoverFields: [{ names: ["NAME", "FAULT_NAME", "LABEL"] }, { names: ["CERTAINTY", "ACCURACY", "TYPE"] }],
    note: "Houston-area growth-fault surface traces (USGS SIM 2874, via a University of Houston GIS republication). Aseismic slow-slip faults that damage foundations/pavement. Screening only — get a geotechnical/fault study. Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): Surface-fault traces.
    role: "line",
    states: ["TX"],
    group: "environmental", order: 5,
  },
  txdot_aadt: {
    // Public-data screening PHASE 6 (access tier) — TxDOT AADT traffic-count points. The Site
    // Analysis "Traffic (AADT)" card drives this overlay (mapLayer: "txdot_aadt"). FeatureServer
    // point layer → esriFeature (vector), zoom-gated. URL from the registry (no inline endpoint).
    kind: "esriFeature", label: "Traffic Counts",
    source: "TxDOT",
    url: GIS_SOURCES.aadt.serviceUrl, minZoom: 11, color: "#0369a1", weight: 1.6, opacity: 0.4,
    pointRadius: 3.5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Traffic count", hoverSource: "TxDOT",
    hoverFields: [{ names: ["Located_On", "LOCATED_ON", "ROAD_NAME"] }, { names: ["AADT_PRELIM", "AADT"], label: "AADT" }],
    note: "TxDOT preliminary AADT (average annual daily traffic) count points — an access/visibility proxy. Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): Count segments along the roadway centreline.
    role: "line",
    states: ["TX"],
    group: "access", order: 1,
  },
  bts_truck_network: {
    // B2081249 — NATIONAL. FHWA's STAA National Network (USDOT BTS National Transportation Atlas). The service ALSO holds
    // segments listed WITHOUT national-network status (NN = 0), so the row carries its source's `where` — never draw it
    // unfiltered. Georgia DOT publishes no truck-route service of its own; this is the federal answer for every state.
    kind: "esriFeature", label: "Truck Routes", source: "USDOT BTS — FHWA National Network",
    url: GIS_SOURCES.ntaNationalNetwork.serviceUrl, where: GIS_SOURCES.ntaNationalNetwork.where,
    minZoom: 11, color: "#7c2d12", weight: 2, opacity: 0.55,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "National Network route", hoverSource: "USDOT BTS",
    hoverFields: [{ names: ["SIGN1", "ROUTEID"], label: "route" }, { names: ["AADT"], label: "AADT" }, { names: ["AADT_COM"], label: "combination trucks/day" }, { names: ["AADT_SINGL"], label: "single-unit trucks/day" }],
    note: "The federal STAA National Network — the routes a 53-ft trailer / 80,000-lb truck may use (Interstates and the connecting highways). Data year 2018; a federal reference list, NOT a state permit or current restriction. A road missing here is not proven closed to trucks: it may be a state-designated route this file never listed. Confirm access and any turning-radius limits with the state DOT.",
    infoCaveat: "Federal reference, data year 2018 (layer last edited April 2023). Truck counts are AADT of combination and single-unit trucks where the file carries them.",
    role: "line", group: "access", order: 4,
  },
  hpms_aadt: {
    // B2081249 — NATIONAL. FHWA HPMS 2022 traffic on the National Highway System (the data each state DOT reports to FHWA).
    // Coexists with the Texas/Colorado state count layers: it is the FEDERAL copy on the NHS only, different vintage and
    // method, off by default — both are offered and both say what they are.
    kind: "esriFeature", label: "Traffic Volumes", source: "USDOT BTS — FHWA HPMS",
    url: GIS_SOURCES.hpmsAadt.serviceUrl,
    minZoom: 11, color: "#2563eb", weight: 2, opacity: 0.55,
    // AADT bands: grey = reported without a count · blue < 10k · indigo 10–30k · violet 30–60k · magenta 60k+
    styleFn: (props, opacity) => {
      const a = props && props.AADT != null ? Number(props.AADT) : NaN;
      if (!Number.isFinite(a) || a <= 0) return { color: "#64748b", weight: 1.2, opacity: opacity * 0.8 };
      if (a < 10000) return { color: "#0ea5e9", weight: 1.5, opacity };
      if (a < 30000) return { color: "#2563eb", weight: 2, opacity };
      if (a < 60000) return { color: "#7c3aed", weight: 2, opacity };
      return { color: "#be185d", weight: 2.5, opacity };
    },
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Traffic volume (HPMS 2022)", hoverSource: "USDOT BTS / FHWA HPMS",
    hoverFields: [{ names: ["AADT"], label: "AADT" }, { names: ["F_SYSTEM"], label: "HPMS functional class" }],
    note: "FHWA HPMS 2022 average daily traffic on the NATIONAL HIGHWAY SYSTEM only — Interstates, freeways, principal arterials and the connectors. Colour = AADT: blue under 10,000 · indigo 10–30,000 · violet 30,000–60,000 · magenta over 60,000 · grey = on the system but no count reported. A road off the system has NO line here: that is a coverage gap, never low traffic. In Texas and Colorado the state's own count layer is the closer read; this is the federal copy.",
    infoCaveat: "HPMS 2022 as published by USDOT BTS (layer edited February 2025). An access / visibility proxy, not a traffic study.",
    role: "line", group: "access", order: 5,
  },
  bts_rail: {
    // Public-data screening PHASE 6 (access tier) — BTS/FRA rail-network lines. The Site Analysis
    // "Rail access" card drives this overlay (mapLayer: "bts_rail"). FeatureServer line layer →
    // esriFeature (vector), zoom-gated. URL from the registry.
    kind: "esriFeature", label: "Rail Lines",
    source: "BTS/FRA North American Rail Network",
    url: GIS_SOURCES.rail.serviceUrl, minZoom: 11, color: "#334155", weight: 2, opacity: 0.55,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Rail line", hoverSource: "BTS/FRA",
    hoverFields: [{ names: ["RROWNER1", "OWNER", "RAILROAD"] }, { names: ["SUBDIV", "SUBDIVISIO"] }, { names: ["NET", "TRACKS"] }],
    note: "BTS/FRA North American Rail Network lines — a line adjacent/crossing is a potential rail-served siding. Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): Rail centrelines.
    role: "line",
    group: "access", order: 2,
  },
  faa_airports: {
    // Public-data screening PHASE 6 (access tier) — FAA airports. The Site Analysis "Airport
    // proximity (FAA Part 77)" card drives this overlay (mapLayer: "faa_airports"). FeatureServer
    // point layer → esriFeature (vector), zoom-gated. URL from the registry.
    kind: "esriFeature", label: "Airports",
    source: "FAA",
    url: GIS_SOURCES.airports.serviceUrl, minZoom: 10, color: "#0f766e", weight: 1.6, opacity: 0.4,
    pointRadius: 5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Airport", hoverSource: "FAA",
    hoverFields: [{ names: ["NAME", "ARPT_NAME", "FULLNAME"] }, { names: ["IDENT", "ARPT_ID", "LOCID"] }, { names: ["TYPE", "ARPT_TYPE", "FACILITY_TYPE"] }],
    note: "FAA airports — a PROXY for FAA Part 77 height-restriction surfaces near a public-use airport (not the computed Part 77 surfaces). Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): Airport reference points.
    role: "point",
    group: "access", order: 3,
  },
};

/* Utility-evidence layers — power & hydrant evidence from crowd/agency sources,
 * for siting around overhead electric and fire protection. LIVE, view-driven
 * (OSM/Mapillary refetch as you pan); HIFLD/COH are agency image services. Each
 * declares a `kind` the sync helper dispatches on. Shown on both pages.
 * Row order is BY ASSET (B696): the electric block first (OSM power, HIFLD
 * transmission), then the fire block (OSM hydrants, COH hydrants, street-imagery
 * detections) — so related evidence reads together in the panel. */
export const EVIDENCE = {
  osm_power: {
    // B898: MEMBER of the consolidated "Electric" layer (mergeGroup electric, alongside
    // hifld_tx/hifld_substations below) — `label` is the per-provider ⓘ line, not a solo row.
    kind: "overpass", label: "Power Lines & Poles", swatch: "#b91c1c", source: "OpenStreetMap", opacity: 0.55,
    minZoom: OSM_MIN_ZOOM, // NEW-1 — declared so the panel reports the gate as LIVE state, not static advice
    query: { lines: true, poles: true, substations: true },
    note: "OpenStreetMap — transmission solid, distribution dashed; poles/towers as dots. Loads at zoom ≥ 14.",
    // NEW-1 stacking role (lib/mapStack.js): Transmission/distribution lines (poles ride the same layer as its nodes).
    role: "line",
    group: "utilities", mergeGroup: "electric", order: 2,
  },
  hifld_tx: {
    kind: "esriFeature", label: "Transmission Lines", source: "HIFLD (US DOE/NETL)",
    // US DOE / NETL hosted HIFLD transmission lines (layer 18) — vector, crisp at
    // any zoom, on a federal-government server. Loads zoomed in (national dataset).
    url: "https://arcgis.netl.doe.gov/server/rest/services/Hosted/Energy_Transition_Atlas_493d6/FeatureServer/18",
    minZoom: 10, color: "#b91c1c", weight: 2, opacity: 0.55,
    // NEW-2 — hover names the line, worded exactly like the OSM tooltip one row above
    // ("Transmission line (OSM) · 138000 V") so the two sources read identically. The voltage
    // and owner go through powerScreen's cleaners, which already know HIFLD withholds both as
    // 0 / "NOT AVAILABLE" on redacted lines — a withheld value is omitted, never shown as fact.
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Transmission line", hoverSource: "HIFLD",
    hoverFields: [{ clean: "voltage" }, { clean: "owner" }],
    note: "HIFLD ≥69 kV electric transmission (US DOE/NETL). Loads at zoom ≥ 10; verify live.",
    // NEW-1 stacking role (lib/mapStack.js): Transmission centrelines.
    role: "line",
    group: "utilities", mergeGroup: "electric", order: 2,
  },
  hifld_substations: {
    // Public-data screening PHASE 5 — HIFLD electric substation points. The Site Analysis
    // "Electric substation (nearest)" card drives this overlay (mapLayer: "hifld_substations").
    // FeatureServer point layer → esriFeature (vector markers); gated to zoomed-in (national
    // dataset). URL from the registry (no inline endpoint).
    kind: "esriFeature", label: "Substations", source: "HIFLD",
    url: GIS_SOURCES.substations.serviceUrl, minZoom: 11, color: "#7c3aed", weight: 2, opacity: 0.55,
    // NEW-1 — a slightly larger disc than the default: a substation is a deal-shaping asset
    // (the interconnect proxy), so it should read at a glance rather than as a stray dot.
    pointRadius: 5,
    // NEW-2 — MAX_VOLTAG is this layer's voltage field (kV, 0 where withheld); NAME is
    // anonymised "UNKNOWN#####" on redacted records, which cleanAttr treats as absent.
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Substation", hoverSource: "HIFLD",
    hoverFields: [{ names: ["NAME"] }, { names: ["MAX_VOLTAG", "MAX_VOLT", "VOLTAGE"], unit: "kV" }, { names: ["CITY"] }],
    note: "HIFLD electric substations. Distance to the nearest is a service/interconnect proxy for heavy power. Many names are withheld (redacted national dataset). Loads zoomed in.",
    // NEW-1 stacking role (lib/mapStack.js): Substation points.
    role: "point",
    group: "utilities", mergeGroup: "electric", order: 2,
  },
  osm_hydrants: {
    // B898: MEMBER of the consolidated "Fire hydrants" layer (mergeGroup fire_hydrants,
    // alongside coh_hydrants/mapillary below).
    kind: "overpass", label: "Fire Hydrants", swatch: "#dc2626", source: "OpenStreetMap", opacity: 0.55,
    minZoom: OSM_MIN_ZOOM, // NEW-1 — declared so the panel reports the gate as LIVE state, not static advice
    query: { hydrants: true },
    note: "OpenStreetMap fire hydrants. Loads at zoom ≥ 14.",
    // NEW-1 stacking role (lib/mapStack.js): Hydrant points.
    role: "point",
    group: "utilities", mergeGroup: "fire_hydrants", order: 3,
  },
  coh_hydrants: {
    kind: "dynamic", label: "Fire Hydrants", swatch: "#dc2626", regions: ["houston"], source: "City of Houston Public Works",
    url: "https://mycity2.houstontx.gov/pubgis02/rest/services/HoustonMap/Public_safety/MapServer",
    layers: [9], opacity: 0.55, county: "harris",
    note: "City of Houston Public Works fire hydrants.",
    // NEW-1 stacking role (lib/mapStack.js): Hydrant symbols (server-rendered).
    role: "point",
    states: ["TX"],
    group: "utilities", mergeGroup: "fire_hydrants", order: 3,
  },
  mapillary: {
    // NEW-3/B285: plain-language name; the "Mapillary" brand is demoted to a small
    // source/attribution note (`source`) since the brand wasn't recognized.
    // B308: served for every visitor via the same-origin /api/mapillary proxy (token
    // held server-side), so it works with NO per-user token — `needsSetup` is gone.
    // If the proxy has no token (e.g. a preview deploy) the layer degrades gracefully.
    // B898: also a MEMBER of "Fire hydrants" (its detections include hydrants AND nearby
    // poles — the note is honest about both; it surfaces under Fire hydrants since that's
    // its primary siting use, per the brief's explicit "3 hydrant layers" grouping).
    kind: "mapillary", label: "Poles & Hydrants from Street Imagery", swatch: "#0891b2",
    minZoom: MAPILLARY_MIN_ZOOM, // NEW-1 — declared so the panel reports the gate as LIVE state
    sublabel: "Detected in crowdsourced street-level photos.",
    source: "Mapillary", opacity: 0.55,
    note: "Pole & fire-hydrant detections from crowdsourced street-level photos. Loads at zoom ≥ 16.",
    // NEW-1 stacking role (lib/mapStack.js): Street-imagery detections — point symbols.
    role: "point",
    group: "utilities", mergeGroup: "fire_hydrants", order: 3,
  },
};

/* Terrain — rendered inside the panel's Basemap group (B696: terrain isn't utility
 * evidence). Same overlay machinery as everything else; only its GROUP moved, so
 * the layer keeps its id (`elevation`) and every saved toggle state survives. */
export const TERRAIN = {
  elevation: {
    kind: "esriImage", label: "Elevation Shading", swatch: "#74add1", // B760: plain label; the blue→red key lives in the ⓘ note

    url: "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer",
    // B703: a custom rendering-rule CHAIN (object, passed through whole by
    // imageLayerOptions) instead of a named template. The old named template
    // ("Hillshade Elevation Tinted", fixed from the invalid prose name by B603) colors
    // elevation on a FIXED national ramp (sea level → Rockies), so the whole Houston
    // MSA (~0–150 ft) fell in ONE green band — a useless flat sheet at site scale.
    // This chain re-stretches per exported extent instead: Stretch with DRA (Dynamic
    // Range Adjustment — the server maps the ramp to the min/max elevation of EACH
    // export, so a 4-ft-relief site spans the full ramp) under a blue→cream→red
    // Colormap. Probe-verified against the live service 2026-07-07 (allowRasterFunction
    // true, ArcGIS 11.3; rendered PNGs checked at neighborhood + pad scale — ditches/
    // ponds deep blue, embankments red; PercentClip 2/2 beat 0.5/0.5; a hillshade
    // Local-multiply blend washed out the tint, so no z-factor term). If a STRING is
    // ever restored here it must EXACTLY match a published rasterFunctionInfos[].name
    // (the B603 lesson — the prose form "Elevation Tinted Hillshade" is not valid).
    rendering: {
      rasterFunction: "Colormap",
      rasterFunctionArguments: {
        ColorRamp: {
          type: "multipart",
          colorRamps: [
            { type: "algorithmic", algorithm: "esriCIELabAlgorithm", fromColor: [49, 54, 149, 255], toColor: [116, 173, 209, 255] },
            { type: "algorithmic", algorithm: "esriCIELabAlgorithm", fromColor: [116, 173, 209, 255], toColor: [255, 255, 191, 255] },
            { type: "algorithmic", algorithm: "esriCIELabAlgorithm", fromColor: [255, 255, 191, 255], toColor: [215, 48, 39, 255] },
          ],
        },
        Raster: {
          rasterFunction: "Stretch",
          rasterFunctionArguments: {
            StretchType: 6, MinPercent: 2, MaxPercent: 2, DRA: true,
            Min: 0, Max: 255, UseGamma: false,
          },
          outputPixelType: "U8",
        },
      },
    },
    opacity: 0.55, source: "USGS 3DEP",
    note: "Low = blue, high = red. The colours stretch to what is on screen — the ramp re-fits to the lowest and highest ground in view, so blue here ≠ blue after panning. LiDAR bare-earth (NAVD88); screening only — verify with survey. The cross-section tool samples the same data. Loads at site/neighborhood zoom.",
    // NEW-1 stacking role (lib/mapStack.js): A continuous hillshade/relief WASH — the definition of a fill that buries what it covers.
    role: "area",
    group: "base", order: 1,
  },
  /* B704: labeled 1-ft contour lines generated CLIENT-SIDE from the raw 3DEP grid
   * (the public service's canned contour renderings are raster-only and unlabeled —
   * useless across most Houston sites). Raw grid fetched per view, decoded/smoothed/
   * traced in the terrain Web Worker (terrainLayers.js + terrainWorker.js). No `url`:
   * kind dispatch handles it, and the pipeline reuses DEP_URL from elevation.js. */
  contours: {
    kind: "contours", label: "Contour Lines", swatch: "#7C3F12",
    source: "USGS 3DEP", opacity: 0.9,
    // NEW-1 — THE ROW THE OWNER REPORTED. Declaring the gate here is what lets the Layers panel
    // render this row as DORMANT (on, but suppressed) with a live "zoom in N levels" fix,
    // instead of a static sentence under a checkbox that says ON.
    minZoom: TERRAIN_MIN_ZOOM,
    note: `Lines traced from LiDAR bare-earth ground heights (NAVD88) at the Interval you pick — 1, 2, 5 or 10 ft (remembered on this device) — with a heavier line every 5th interval (1 ft → every 5 ft, 2 → 10, 5 → 25, 10 → 50). A very steep view coarsens on its own so it never drowns in lines. Lines BREAK where the LiDAR has no data (water). Loads at zoom ≥ ${TERRAIN_MIN_ZOOM}. Screening only — verify with survey; agrees with the cross-section tool (same data).`,
    // NEW-1 stacking role (lib/mapStack.js): THE owner case: 1-ft contour hairlines must cross his buildings, not hide behind them.
    role: "line",
    group: "base", order: 2,
  },
  /* B705: downhill drainage-direction arrows from the same worker grid — which way
   * the tract sheets. Flat/ambiguous ground gets NO arrow (never invent a direction).
   * Seed of the future storm-outfall flow-accumulation feature (D8 in flowField.js). */
  flowdir: {
    kind: "flowdir", label: "Water Flow Direction", swatch: "#0369A1", // B760: plain label; arrow semantics live in the ⓘ note
    source: "USGS 3DEP", opacity: 0.9,
    minZoom: TERRAIN_MIN_ZOOM, // NEW-1 — same terrain gate as contours; declared for the panel's live state
    note: `Downhill direction of the ground surface — bolder/longer arrow = steeper fall. Flat or unclear spots get no arrow rather than a guess. Loads at zoom ≥ ${TERRAIN_MIN_ZOOM}. Screening only — confirm drainage with your civil engineer.`,
    // NEW-1 stacking role (lib/mapStack.js): Flow arrows — strokes, and useless buried under a pad.
    role: "line",
    group: "base", order: 3,
  },
  ga_slope: {
    // Georgia screening — slope classes rendered by the 3DEP ImageServer itself (the same service as the
    // elevation shading), as a custom raster-function chain: Slope (percent rise) → Remap into five classes →
    // Colormap. ZFactor 1.2 corrects the Web-Mercator export's horizontal stretch at Georgia latitudes
    // (1/cos 33° ≈ 1.19), so a 10% slope reads as 10% rather than 8%.
    kind: "esriImage", label: "Slope Classes", swatch: "#f97316",
    url: "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer",
    states: ["GA"],
    rendering: {
      rasterFunction: "Colormap",
      rasterFunctionArguments: {
        // class 1 (<2%) is fully transparent: flat ground is the answer, not something to paint
        Colormap: [[1, 0, 0, 0, 0], [2, 253, 224, 71, 255], [3, 249, 115, 22, 255], [4, 220, 38, 38, 255], [5, 127, 29, 29, 255]],
        Raster: {
          rasterFunction: "Remap",
          rasterFunctionArguments: {
            InputRanges: [0, 2, 2, 5, 5, 10, 10, 15, 15, 10000], OutputValues: [1, 2, 3, 4, 5], AllowUnmatched: false,
            Raster: { rasterFunction: "Slope", rasterFunctionArguments: { SlopeType: 2, ZFactor: 1.2 } },
          },
          outputPixelType: "U8",
        },
      },
    },
    opacity: 0.55, source: "USGS 3DEP",
    note: "Slope of the ground, from LiDAR: clear under 2%, yellow 2–5%, orange 5–10%, red 10–15%, dark red over 15%. Computed at the screen's current resolution, so zoomed far out the ground reads flatter than it is — use it at site zoom. Screening only; a survey topo governs grading cost.",
    role: "area", group: "base", order: 4,
  },
  soil_bedrock: {
    // B2081251 — SHALLOW ROCK, national (USDA NRCS SSURGO via the SDM WFS + Soil Data Access). Not an ArcGIS source,
    // so it lives here and in ssurgoBedrock.js rather than GIS_SOURCES (whose verifier is /query-shaped); the live
    // check is ui-audit/verify-ssurgo-bedrock.mjs. Drawn client-side, view-driven, like the OSM layers.
    kind: "sdaBedrock", label: "Shallow Rock", swatch: "#a16207", source: "USDA NRCS — SSURGO soils",
    minZoom: SOIL_BEDROCK_MIN_ZOOM, opacity: 0.55,
    note: "Soil map units where bedrock is recorded within 5 ft: dark red under 20 in, orange 20–40 in, yellow 40–60 in. Depth is the SHALLOWEST soil in each map unit, so rock can be that shallow somewhere in the unit, not everywhere. A unit left unpainted has no rock recorded in the soil profile (described to about 6 ft) — that is not proof there is none. A desktop soils read, never a boring: it prices rock excavation and utility trenching only as a flag to investigate.",
    infoCaveat: "Screening only — SSURGO map units are generalised polygons; a geotechnical boring governs.",
    role: "area", group: "base", order: 5,
  },
};

/* Jurisdiction BOUNDARY overlays (B176) — toggleable district lines for screening:
 * county, city limits, city ETJ, and MUD / water districts. County / city / ETJ reuse
 * the SAME verified endpoints the jurisdiction *identify* uses (lib/jurisdiction.js), so
 * a boundary you see is the boundary the identify reports — one source of truth.
 *
 * ⚠ A boundary means the district HAS JURISDICTION there (it can tax / regulate) — it
 * does NOT mean the district physically serves or connects water/sewer to a parcel.
 * Service area ≠ taxing/authority boundary. Labelled so a MUD outline never reads as
 * "a MUD provides water here." Screening only — verify with the district. */
const HGAC_ETJ = ETJ_SOURCES.find((s) => s.id === "etj_hgac");
/* County / city / ETJ are `kind: "vector"` (B694): they render through the cached
 * vector tier (vectorOverlay.js + VECTOR_SOURCES rows keyed by the SAME ids) — the
 * last-good boundary set paints instantly from the browser cache, a TxDOT/TxGIO
 * hiccup only slows the background refresh, and hover/click name-identify + the
 * zoom-gated name labels ride the same cached pull (B695). The `url` here is kept
 * as the LIVE-fallback esri-leaflet path (engaged only if the vector pull dies with
 * nothing cached — never a blank layer). */
export const JURISDICTIONS = {
  jur_county: {
    kind: "vector", label: "County Boundaries", mergeGroup: "counties_cities",
    url: JURISDICTION_SOURCES.county.url, minZoom: 6, color: "#374151", weight: 1.6, opacity: 0.4,
    note: "Texas county lines (TxDOT). A has-jurisdiction boundary, not a service area.",
    // NEW-1 stacking role (lib/mapStack.js): Boundary outlines (fill: false).
    role: "line",
    states: ["TX"],
    // B1990960 — a Georgia view HAS county lines: say where they are instead of "no equivalent is wired yet".
    noEquivalentIn: { GA: "Texas county lines — Georgia's are the \"County boundaries (Georgia)\" row above." },
    group: "jurisdiction", order: 1,
  },
  // B761: city limits + ETJ are presented as ONE panel row ("City limits & ETJ") that
  // drives BOTH of these layers. They stay two separate data pipelines / cache keys /
  // identify wirings — only the panel toggle merges. City draws SOLID; ETJ draws DASHED in
  // the SAME hue (line-style, not color, is the limits-vs-ETJ distinction — it survives every
  // basemap and colorblindness). The merged row's ⓘ carries both sources + the caveat below.
  jur_city: {
    kind: "vector", label: "City Limits", mergeGroup: "counties_cities",
    url: JURISDICTION_SOURCES.city.url, minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "Texas city limits (TxGIO). Inside = in the city; a parcel in no city is unincorporated. NOT proof of utility service.",
    // B761's pairwise City-limits-&-ETJ composite is superseded by the Counties & Cities merge group (NEW-1, Imagery & Layers).
    infoCaveat: "A boundary means the city HAS JURISDICTION here (it can tax / regulate) — not that it serves or connects utilities to a parcel.",
    // NEW-1 stacking role (lib/mapStack.js): Boundary outlines.
    role: "line",
    states: ["TX"],
    // B1990960 — this row is the panel face of the merged "City limits & ETJ" pair, so THIS is the reason a Georgia
    // reader sees (found live: the ETJ-has-no-reach reason sat on the merged-away ETJ child and never showed).
    noEquivalentIn: { GA: "Texas city limits & ETJ — Georgia's are the \"City limits (Georgia)\" row above. Georgia cities have no reach beyond their limits; the county governs outside them." },
    group: "jurisdiction", order: 2,
  },
  jur_etj: {
    kind: "vector", label: "City ETJ (Houston & Dallas–Fort Worth)", mergeGroup: "counties_cities",
    url: HGAC_ETJ.url, minZoom: 9, color: "#1d4ed8", dash: true, weight: 1.6, opacity: 0.4, // B761: same hue as city, dashed
    noLiveFallback: true, // NEW-1 (DFW): several services drawn as one — see vectorLayers.js jur_etj
    note: "City ETJ — Houston region (H-GAC + Baytown), Dallas–Fort Worth (Collin, Rockwall, Denton, Dallas, Ellis, Johnson, Grayson and Kaufman-side publishers, Fort Worth, Mansfield, Corsicana) and Austin. Blank elsewhere: there is no statewide ETJ layer, and NCTCOG publishes none. A blank inside those areas — most of Tarrant, Parker, Wise, Hill, Henderson, Van Zandt — is NOT proof of no ETJ. ETJ = a city's reach OUTSIDE its limits; not annexation and not utility service.",
    // NEW-1 stacking role (lib/mapStack.js): Boundary outlines (dashed).
    role: "line",
    states: ["TX"],
    // NEW-1 (Georgia) — the panel's out-of-state reason for a state that has no such thing at all.
    noEquivalentIn: {
      GA: "Georgia cities have no reach beyond their limits — the county governs outside them. Not a gap in Planyr.",
      CA: "California cities have no reach beyond their limits — the county governs outside them. Not a gap in Planyr.", // NEW-1 (California)
    },
    group: "jurisdiction", order: 2,
  },
  jur_isd: {
    // B764: statewide school-district boundaries (TEA). ISD is usually the biggest single
    // line on a Texas tax bill, and was the most glaring absence in this group. Cached vector
    // tier (VECTOR_SOURCES.jur_isd) with zoom-gated name labels + click-identify; the `url` is
    // the live esri-leaflet fallback. Violet — the hue freed up when ETJ moved to city blue (B761).
    kind: "vector", label: "School Districts", source: "Texas Education Agency (TEA)",
    url: JURISDICTION_SOURCES.isd.url, minZoom: 8, color: "#7c3aed", weight: 1.6, opacity: 0.4,
    note: "Texas school-district boundaries (TEA, SY 2022-23). A taxing/attendance boundary — NOT a service network. Verify with the district.",
    infoCaveat: "ISD lines are TAXING / attendance boundaries (usually the biggest line on a Texas tax bill) — not a utility service area.",
    // NEW-1 stacking role (lib/mapStack.js): Boundary outlines.
    role: "line",
    states: ["TX"],
    group: "jurisdiction", order: 4, // last — reference-only, default-hidden like every layer
  },
  jur_mud: {
    // Statewide MUD / WCID / water-district boundaries from TCEQ (the agency with
    // supervisory authority over Texas water districts), republished by HARC (Houston
    // Advanced Research Center) — this is the data behind TCEQ's public Water Districts
    // Map Viewer (tceq.texas.gov/gis/iwudview.html), so it covers Harris + Fort Bend +
    // statewide, not just one county. A `dynamic` image export renders via a CORS-exempt
    // <img>, so it paints even where the probe can't reach the host; the probe + per-layer
    // status still flag a genuine outage honestly. (harcresearch.org on the env egress
    // allowlist since 2026-06-19; MUD tile paint verified headless from a fresh session
    // 2026-06-19 — V44 PASS, see VERIFICATION.md.)
    // B898: MEMBER of the consolidated "Water & sewer" layer (mergeGroup water_sewer) — it
    // shows the "who is entitled to serve" service-territory half alongside the mains
    // (coh_water/coh_ww) and the CCN half (ccn_service). No longer a standalone Jurisdictions
    // boundary row; `label` is now the per-provider ⓘ line.
    kind: "dynamic", label: "Water District Boundaries (MUD)", swatch: "#0e7490",
    source: "TCEQ, via HARC",
    url: GIS_SOURCES.mud.serviceUrl, layers: [0], opacity: 0.55, // registry row (B629) — render + identify share one source of truth
    // NEW-4: PINNED to the one data sublayer. `layers: null` sent no `layers=show:` at all,
    // which tells the agency to render every default-visible sublayer — including any LABEL
    // sublayer it publishes. Harmless here today (the service has exactly one layer), but it
    // is the shape that scatters agency annotation over the plan, so it is now a CI guard.
    note: "Texas water-district BOUNDARIES — MUD / WCID / etc. (TCEQ, via HARC). Statewide coverage incl. Harris & Fort Bend. Verify against the district / tax statement.",
    // B760: the has-jurisdiction caveat that used to be the Jurisdictions group paragraph now
    // survives ONLY here (and on the merged limits/ETJ row), where a district outline is a real trap.
    infoCaveat: "A boundary means the district HAS JURISDICTION here (it can tax / regulate) — not that it serves or connects water/sewer to a parcel.",
    // NEW-1 stacking role (lib/mapStack.js): Agency /export paints district boundaries with a tinted fill.
    role: "area",
    states: ["TX"],
    group: "utilities", mergeGroup: "water_sewer", order: 1,
  },
  jur_road_authority: {
    // NEW-2/B571 — the road-authority overlay: the actual fronting roads drawn and
    // COLORED BY MAINTAINER, so the Site Analysis "Road authority" card's call can be
    // confirmed against the map. Same TxDOT Roadway Inventory FeatureServer the identify
    // reads (one source of truth), drawn client-side as vector features (esriFeature) so
    // each segment is individually styled via roadAuthorityStyle — the SAME roadAuthority()
    // decode the card uses, no parallel mapping. Dense statewide data, so it's gated to
    // minZoom 14 (never paints at metro scale) and fetches only the two style fields;
    // esri-leaflet does its own viewport-bbox tiled fetching on top. Display-only screening
    // overlay on the EPSG:4326 basemap — never feeds the editable layer / measurements / the
    // 2278 site frame.
    kind: "esriFeature", label: "Road Ownership",
    url: JURISDICTION_SOURCES.road.url, minZoom: 14, weight: 2, opacity: 0.55,
    fields: ["OBJECTID", "RDWAY_MAINT_AGCY", "HSYS"],
    styleFn: roadAuthorityStyle, legend: ROAD_AUTHORITY_LEGEND,
    // Only the three `fields` above are fetched, so hover may name no others.
    hoverIdentify: true, hoverTitle: "Road", hoverSource: "TxDOT Roadway Inventory",
    hoverFields: [{ names: ["RDWAY_MAINT_AGCY"], label: "maintained by" }, { names: ["HSYS"] }],
    note: "Who owns each road. The data is the maintaining agency TxDOT's Roadway Inventory reports for the segment — for a public road that is nearly always its owner, but it is a maintenance record, not a deed or a title search. City / County / State (TxDOT) / Toll / Federal, with an honest Unknown where the data can't classify it. Loads zoomed in to about street level (zoom ≥ 14). Verify access/ROW with the jurisdiction.",
    // NEW-1 stacking role (lib/mapStack.js): Per-maintainer coloured roadway centrelines.
    role: "line",
    states: ["TX"],
    group: "jurisdiction", order: 3,
  },
};

/* Direct-agency layers that only exist inside one AHJ (Authority Having Jurisdiction),
 * flat like EVIDENCE.coh_hydrants (same `county` tag convention) rather than nested under
 * JURISDICTION_LAYERS — B898 moved these out of the old per-county "Harris County · City of
 * Houston" group (which read as a data-PROVIDER heading) so they render under the same
 * decision-first groups as everything else (Flood & drainage / Utilities serving the site).
 * The `county` tag is documentation only (matches the pre-existing coh_hydrants convention) —
 * nothing filters visibility by it; each adapter's own export already only paints where its
 * data exists, and the coverage/Relevance system (never AHJ-exclusive) handles dimming. */
export const AHJ_LAYERS = {
  hcfcd_row: {
    kind: "dynamic", label: "Channels & ROW", swatch: "#1d4ed8", regions: ["harris"],
    source: "Harris County Flood Control District (HCFCD)",
    url: "https://www.gis.hctx.net/arcgishcpid/rest/services/HCFCD/ROW_FC/MapServer",
    layers: [0], // NEW-4 — pinned (see the jur_mud note): never let an agency render its own label sublayers over the plan
    note: "Flood-control channel right-of-way (HCFCD).",
    opacity: 0.8, county: "harris",
    // NEW-1 stacking role (lib/mapStack.js): Channel RIGHT-OF-WAY polygons dominate this export (the channel itself is drawn inside its ROW), so it is a fill — under the plan.
    role: "area",
    states: ["TX"],
    group: "flood", order: 2,
    // B1076 — district-scoped: this row is listed ONLY when HCFCD is the governing
    // drainage authority. Before this, it was offered on a Waller site where HCFCD
    // (correctly) has no data, and its silent blank read as a broken layer.
    floodTier: "local", district: "hcfcd", agency: "HCFCD",
  },
  // City of Houston water/wastewater/storm. The mycity2/pubgis02 HPW host was
  // stale (intermittent "service not started"); geogimsprod runs only the
  // Geocortex viewer (no /arcgis/rest — 404). The real source the City's public
  // viewer pulls from is geogimstest.houstontx.gov/arcgis/rest — CONFIRMED live,
  // 200 + metadata, and CORS-open to https://mikeab7.github.io (probe + export
  // both work). Folders HW (Water_gx, WasteWater_gx) and TDO (UN_Stormwater).
  // The network sublayers are default-OFF and/or scale-gated, so we pin the
  // pipe/main sublayer IDs via `layers` (→ export `layers=show:…`) or the export
  // paints blank. IDs verified from each service's /MapServer/layers. Coverage is
  // CITY OF HOUSTON ONLY (transparent outside the city — a real boundary, not a
  // bug). Trunk lines (Gravity Main 2, Pipe 22) are minScale ~1:40k → only at
  // site-plan zoom. Caveat: it's the *test* host (only confirmed CORS source);
  // swap to a prod host later if the City exposes one.
  coh_ww: {
    // B898: MEMBER of the consolidated "Water & sewer" layer (mergeGroup water_sewer).
    kind: "dynamic", label: "Wastewater Mains", swatch: "#92400e", regions: ["houston"],
    source: "City of Houston (test GIS host)",
    url: "https://geogimstest.houstontx.gov/arcgis/rest/services/HW/WasteWater_gx/MapServer",
    layers: [2, 6], // 2 Gravity Main (≥~1:40k), 6 Force Main
    note: "City of Houston sanitary sewer (geogimstest). COH only — blank outside the city. Zoom in (~1:40k) to see gravity mains.",
    opacity: 0.55, county: "harris",
    // NEW-1 stacking role (lib/mapStack.js): Wastewater mains.
    role: "line",
    states: ["TX"],
    group: "utilities", mergeGroup: "water_sewer", order: 1,
  },
  coh_storm: {
    kind: "dynamic", label: "Storm Sewer", swatch: "#1e3a8a", regions: ["houston"],
    source: "City of Houston (test GIS host)",
    url: "https://geogimstest.houstontx.gov/arcgis/rest/services/TDO/UN_Stormwater/MapServer",
    layers: [22, 23, 24, 904], // Pipe (≥~1:40k), Open Channel, Culvert, Linear Drain
    note: "City of Houston storm drainage (geogimstest). COH only — blank outside the city. Zoom in (~1:40k) to see pipes.",
    opacity: 0.55, county: "harris",
    // NEW-1 stacking role (lib/mapStack.js): Storm sewer lines.
    role: "line",
    states: ["TX"],
    group: "flood", order: 6,
    // Local tier, but NOT district-scoped (`district` deliberately absent): a municipal
    // storm system isn't a drainage district, so it must never be suppressed by the
    // district picker — its own export already paints nothing outside the city.
    floodTier: "local", agency: "City of Houston",
    // B1091 — the SERVICE AREA, declared. The `county` tag above is documentation only
    // (B898 rule), so before this the row was offered on a Waller-County site where the
    // City of Houston has no storm sewer and never will: a Harris-only municipal system
    // listed under LOCAL DRAINAGE AUTHORITY with nothing said. `areaCounties` is the
    // non-district equivalent of DRAINAGE_DISTRICTS[].counties and feeds the SAME
    // floodRowRelevance gate, so there is one scoping mechanism, not two.
    areaCounties: ["harris"],
  },
  coh_water: {
    // B898: MEMBER of the consolidated "Water & sewer" layer (mergeGroup water_sewer).
    kind: "dynamic", label: "Water Mains", swatch: "#0369a1", regions: ["houston"],
    source: "City of Houston (test GIS host)",
    url: "https://geogimstest.houstontx.gov/arcgis/rest/services/HW/Water_gx/MapServer",
    layers: [0, 1], // 0 Water Lines, 1 Water Main (both draw at any zoom)
    note: "City of Houston potable water (geogimstest). COH only — blank outside the city.",
    opacity: 0.55, county: "harris",
    // NEW-1 stacking role (lib/mapStack.js): Water mains.
    role: "line",
    states: ["TX"],
    group: "utilities", mergeGroup: "water_sewer", order: 1,
  },

  /* NEW-1 / B1075 — the BROOKSHIRE–KATY DRAINAGE DISTRICT map layers. Until now the app
   * had ZERO non-Harris drainage sources, so every Waller/BKDD site read as "no drainage
   * data" — the app drew nothing beside an obvious district channel and explained nothing.
   *
   * Endpoints, sublayer ids and SR all live in GIS_SOURCES (one source of truth, and the
   * home of the two registry TRAPS: layer numbers are service-scoped, and "…-OLD" siblings
   * exist). Service SR is WKID 2278 — Planyr's own spine — and the export honours
   * bboxSR/imageSR, so a dynamicMapLayer paints these with no reprojection work.
   *
   * B1079: `stallMs` overrides the shared 15 s "source slow" watchdog. BKDD's first call to
   * a cold ArcGIS Server instance measured 16.5–18.3 s (every call after: under a tenth of a
   * second), so at 15 s the panel would have gone amber on EVERY first visit for a source
   * that is perfectly healthy — a false alarm is as dishonest as a false all-clear. */
  bkdd_drainage: {
    kind: "dynamic", label: "Watersheds & BFE", swatch: "#2563eb", regions: ["bkdd"],
    source: "Brookshire–Katy Drainage District (via Quiddity)",
    url: GIS_SOURCES.bkddStreams.serviceUrl, // …/Drainage_Information/MapServer
    // 108 Major Streams · 121 All Streams (TNRIS) · 116 Sub-Watersheds (DMP) ·
    // 112 Floodplain BFE · 2 NPDES outfalls. NB 121 means All Streams in THIS service
    // and MUD boundary in Boundaries — never move a bare layer number between services.
    layers: [108, 121, 116, 112, 2],
    note: "The district's own streams, sub-watersheds, published BFE lines and permitted outfalls.",
    opacity: 0.8, county: "waller",
    // NEW-1 stacking role (lib/mapStack.js): 116 = sub-watershed polygons (fill, under); 108/121 streams, 112 BFE lines, 2 outfalls (strokes/points, over).
    roleLayers: { area: [116], line: [108, 121, 112, 2] },
    states: ["TX"],
    group: "flood", order: 3,
    floodTier: "local", district: "bkdd", agency: "BKDD",
    stallMs: 25000,
  },
  bkdd_easements: {
    // VECTOR (not raster) on purpose: a district drainage easement is a hard
    // buildable-area constraint, so its width + recorded exhibit have to be clickable —
    // a band on the map that can't tell you it's 70 ft wide is half the answer.
    kind: "vector", label: "Drainage Easements", regions: ["bkdd"],
    source: "Brookshire–Katy Drainage District (via Quiddity)",
    url: GIS_SOURCES.bkddEasements.serviceUrl + "/" + GIS_SOURCES.bkddEasements.layerId,
    color: "#b45309", weight: 2,
    note: "Recorded district drainage easements — click one for its width and recorded exhibit.",
    opacity: 0.85, county: "waller",
    // NEW-1 stacking role (lib/mapStack.js): Recorded easement bands — filled polygons.
    role: "area",
    states: ["TX"],
    group: "flood", order: 4,
    // B1092 — clickable ON THE PLANNER CANVAS too, not just the map finder. The planner's
    // Leaflet backdrop is pointer-events:none (the SVG canvas owns every click), so the
    // Leaflet popover this layer was made vector FOR could never fire there. `canvasIdentify`
    // opts a layer into the canvas's own identify: precise features only (an easement band,
    // a channel centreline) — never the wide-area boundary polygons, where every empty click
    // would land on something and the card would become noise.
    canvasIdentify: true,
    floodTier: "local", district: "bkdd", agency: "BKDD",
    stallMs: 25000,
  },
  bkdd_dmp: {
    kind: "dynamic", label: "Master Plan Floodplains", swatch: "#7c3aed", regions: ["bkdd"],
    source: "Brookshire–Katy Drainage District (via Quiddity) — Drainage Master Plan",
    url: GIS_SOURCES.bkddDmpFloodplain.serviceUrl, // …/Drainage_Master_Plan/MapServer
    // 19 100-yr Atlas-14 · 20 Harvey · 17 10-yr · 5 Conveyance Channel ·
    // 6 Proposed Channel Improvements · 4 + 10 Proposed Detention.
    layers: [19, 20, 17, 5, 6, 4, 10],
    note: "Master-plan study results and proposed (unbuilt) works — advisory, never the regulatory flood map.",
    opacity: 0.6, county: "waller",
    // NEW-1 stacking role (lib/mapStack.js): Study floodplains + proposed detention are fills (under); conveyance + proposed channel improvements are strokes (over).
    roleLayers: { area: [19, 20, 17, 4, 10], line: [5, 6] },
    states: ["TX"],
    group: "flood", order: 5,
    floodTier: "advisory", district: "bkdd", agency: "BKDD",
    // EXPLICIT STUDY-AREA GATE (B1075). Every DMP layer returned nothing at Tsakiris
    // because the study area is WESTERN Waller — a correct empty that must read as
    // "outside this study area", never as a clean "no floodplain here". `studyArea`
    // makes the panel say so; `regional` scope makes coverage.js read the service's
    // published fullExtent and decide in/out.
    studyArea: true,
    stallMs: 25000,
  },

  /* NEW-4 / B1078 — USGS NHD: the universal channel fallback, available at EVERY site in
   * the country. This is what guarantees no site is ever again left with an invisible
   * channel just because its drainage district publishes no GIS. Tier 3 (physical
   * hydrography), never district-scoped, explicitly labelled an inventory. */
  nhd_flowlines: {
    kind: "vectorLine", label: "Streams, Canals & Ditches", swatch: "#3b82f6",
    source: "U.S. Geological Survey — National Hydrography Dataset",
    url: GIS_SOURCES.nhdHydro.serviceUrl + "/" + GIS_SOURCES.nhdHydro.layerId,
    imageFallback: { url: GIS_SOURCES.nhdHydro.serviceUrl, layers: null },
    note: "Where water physically runs — an inventory, not a regulatory floodplain and not a channel capacity.",
    opacity: 0.55,
    // NEW-1 stacking role (lib/mapStack.js): Stream/canal/ditch centrelines.
    role: "line",
    group: "flood", order: 1,
    floodTier: "hydrography", agency: "USGS",
    canvasIdentify: true, // B1092 — the channel centreline answers a click on the planner canvas
  },

  // =========================================================================
  // NEW-2 — THE COLORADO LAYERS.
  //
  // At the owner's Commerce City tract 38 of 43 sources returned zero, because almost every
  // layer above is a Texas institution: the RRC, the PUC's CCN construct, TCEQ, TxDOT, TEA,
  // TxGIO, and the entire HCFCD / BKDD / FBCDD drainage tier. None of them has a Colorado
  // meaning, so none of them could be widened — each Colorado equivalent is its own layer,
  // reading its own registry row (every one live-probed 2026-08-05; see shared/gis/sources.js).
  //
  // `states` is what makes the panel HONEST rather than merely populated: a layer declares
  // where it can answer, so a Colorado user sees the Texas rows named as "not available here"
  // instead of toggling them on to an empty map — which on a due-diligence screen is a
  // completely different fact from "nothing here". LayerPanel does the scoping; nothing here
  // filters by location itself.
  // =========================================================================
  /* NEW-1 (Georgia) — county lines and city limits for Georgia sites. Each is its OWN row reading its
   * own registry row (`countyGa` / `cityGa`, both DCA, live-probed 2026-09-30), `states: ["GA"]` so the
   * Texas rows demote on a Georgia view and these demote on a Texas one — and the attribution each layer
   * contributes is Georgia's alone. Georgia has NO ETJ, so there is deliberately no Georgia ETJ row. */
  ga_county: {
    kind: "vector", label: "County Boundaries (Georgia)", mergeGroup: "counties_cities", source: "Georgia DCA",
    url: GIS_SOURCES.countyGa.serviceUrl, states: ["GA"],
    minZoom: 6, color: "#374151", weight: 1.6, opacity: 0.4,
    note: "Georgia county lines (DCA, all 159 counties). Outside city limits the county is the zoning and permitting authority. A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  /* B2507065 (NEW-10) — Tennessee's county lines and DeSoto County's own outline, so a view on the Mississippi / Tennessee line names BOTH counties along it
   * ("DeSoto Co." / "Shelby Co., TN"). Tennessee is the State's statewide layer (95 counties), offered in TN and, because the line sits at DeSoto's feet, in the Mississippi counties on the Tennessee line only (`stateRegions` → `ms_tn_line`); the
   * Mississippi row is the county server's own County Outline (ONE county — DeSoto — so it is limited to the DeSoto area; the rest of Mississippi has no county-line row yet). */
  tn_county: {
    kind: "vector", label: "County Boundaries (Tennessee)", mergeGroup: "counties_cities", source: "State of Tennessee (STS)",
    url: GIS_SOURCES.countyTn.serviceUrl, states: ["TN", "MS"], stateRegions: { MS: ["ms_tn_line"] }, // MS: only the counties on the Tennessee line (NEW-1 review) — Jackson / Tupelo / Pascagoula can never draw it
    minZoom: 6, color: BOUNDARY_FALLBACK_INK, weight: 1.6, opacity: 0.4,
    note: "Tennessee county lines (State of Tennessee, all 95 counties). A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  ms_county: {
    kind: "vector", label: "County Boundary (DeSoto County, MS)", mergeGroup: "counties_cities", source: "DeSoto County GIS — County Outline",
    url: "/gis-proxy/gis.desotocountyms.gov/arcgis/rest/services/BaseLayers/MapServer/8", states: ["MS"], regions: ["desoto"],
    minZoom: 6, color: BOUNDARY_FALLBACK_INK, weight: 1.6, opacity: 0.4,
    note: "DeSoto County's own outline (the county server publishes only DeSoto in this layer). A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  /* NEW-1 (Mississippi) — the rest of Mississippi's county lines. The DeSoto row above is the county server's own outline of ONE county; this is MDEQ's statewide county layer
   * (82 counties) with DeSoto left out (`where` in its VECTOR_SOURCES entry), so DeSoto's own outline is not drawn twice (the neighbours' copies of the shared border still are — two digitisations of one line). */
  ms_county_state: {
    kind: "vector", label: "County Boundaries (Mississippi)", mergeGroup: "counties_cities", source: "MDEQ — Office of Land and Water Resources",
    url: GIS_SOURCES.msCounty.serviceUrl.replace("https://", "/gis-proxy/"), states: ["MS"],
    minZoom: 6, color: BOUNDARY_FALLBACK_INK, weight: 1.6, opacity: 0.4,
    note: "Mississippi county lines (MDEQ, all 82 counties; DeSoto County's own outline is the separate row). A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  /* NEW-1 (Ohio) — county lines, municipal limits and (separately) townships for Ohio sites. Each row reads the State of Ohio's own boundary layer
   * (registry `countyOh` / `cityOh` / `townshipOh`, CORS-open, no relay), `states: ["OH"]`. Ohio has NO ETJ, so there is deliberately no ETJ row. The county
   * and municipal rows fold into the one "Counties & Cities" row (each municipality its own hue, #47). ⛔ TOWNSHIPS ARE NOT CITIES: `oh_township` is its own
   * row outside that group (so it never takes a city hue), off until the person turns it on; its click card says it is a township. */
  oh_county: {
    kind: "vector", label: "County Boundaries (Ohio)", mergeGroup: "counties_cities", source: "State of Ohio",
    url: GIS_SOURCES.countyOh.serviceUrl, states: ["OH"],
    minZoom: 6, color: BOUNDARY_FALLBACK_INK, weight: 1.6, opacity: 0.4,
    note: "Ohio county lines (State of Ohio, all 88 counties). A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  oh_city: {
    kind: "vector", label: "City & Village Limits (Ohio)", mergeGroup: "counties_cities", source: "State of Ohio",
    url: GIS_SOURCES.cityOh.serviceUrl, states: ["OH"],
    minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "Ohio municipal boundaries (State of Ohio — cities and villages; the layer does not say which). Inside = in the municipality; outside = in its township. Ohio has no ETJ. NOT proof of utility service.",
    infoCaveat: "A boundary means the municipality HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  oh_township: {
    kind: "vector", label: "Township Boundaries (Ohio)", source: "State of Ohio",
    url: GIS_SOURCES.townshipOh.serviceUrl, states: ["OH"],
    minZoom: 9, color: "#0f766e", weight: 1.2, opacity: 0.4,
    note: "Ohio township boundaries (State of Ohio). Land outside every city and village is governed by its township (zoning) and the county. NOT proof of utility service.",
    infoCaveat: "A boundary means the township HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 3,
  },
  ga_city: {
    kind: "vector", label: "City Limits (Georgia)", mergeGroup: "counties_cities", source: "Georgia DCA",
    url: GIS_SOURCES.cityGa.serviceUrl, states: ["GA"],
    minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "Georgia municipal boundaries (DCA). Inside = in the city; outside = unincorporated county. NOT proof of utility service.",
    infoCaveat: "A boundary means the city HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  /* NEW-1 (California) — county lines and city limits for California sites. Each is its OWN row reading its own
   * registry row (`countyCa` / `cityCa`, both CDT State Geoportal, live-probed 2026-10-02), `states: ["CA"]` so
   * the Texas rows demote on a California view and these demote on a Texas one — and the attribution each layer
   * contributes is California's alone. California has NO ETJ, so there is deliberately no California ETJ row. */
  ca_county: {
    kind: "vector", label: "County Boundaries (California)", mergeGroup: "counties_cities", source: "California CDT State Geoportal",
    url: GIS_SOURCES.countyCa.serviceUrl, states: ["CA"],
    minZoom: 6, color: "#374151", weight: 1.6, opacity: 0.4,
    note: "California county lines (CDT State Geoportal, all 58 counties). Outside city limits the county is the zoning and permitting authority. A has-jurisdiction boundary, not a service area.",
    role: "line", group: "jurisdiction", order: 1,
  },
  ca_city: {
    kind: "vector", label: "City Limits (California)", mergeGroup: "counties_cities", source: "California CDT State Geoportal",
    url: GIS_SOURCES.cityCa.serviceUrl, states: ["CA"],
    minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "California incorporated-city limits (CDT State Geoportal, 482 cities). Inside = in the city; outside = unincorporated county. Spheres of influence are planning lines, not jurisdiction, and are not shown. NOT proof of utility service.",
    infoCaveat: "A boundary means the city HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  /* NEW-1 (New Jersey + New York) — county lines and municipal limits for NJ and NY sites. Each is its OWN row reading its own registry
   * row (live-probed 2026-10-22: NJOGIS and NYS ITS Civil Boundaries, both CORS-open), `states: ["NJ"]` / `["NY"]` so the Texas rows
   * demote on a NJ / NY view and these demote everywhere else. Both fold into the one "Counties & Cities" row (mergeGroup). Neither
   * state has an ETJ, so there is deliberately no ETJ row — and no "unincorporated" reading: every acre is in a municipality. New
   * York's municipal tier is three rows (city, town, village) because they are three nested governments, not one. */
  nj_county: {
    kind: "vector", label: "County Boundaries (New Jersey)", mergeGroup: "counties_cities", source: "NJ Office of GIS",
    url: GIS_SOURCES.countyNj.serviceUrl, states: ["NJ"],
    minZoom: 6, color: "#374151", weight: 1.6, opacity: 0.4,
    note: "New Jersey county lines (NJOGIS, all 21 counties). A has-jurisdiction boundary, not a service area; the municipality, not the county, is the zoning authority.",
    role: "line", group: "jurisdiction", order: 1,
  },
  nj_city: {
    kind: "vector", label: "Municipal Limits (New Jersey)", mergeGroup: "counties_cities", source: "NJ Office of GIS",
    url: GIS_SOURCES.cityNj.serviceUrl, states: ["NJ"],
    minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "New Jersey municipal boundaries (NJOGIS, all 564 cities, boroughs, townships, towns and villages — they tile the whole state). NOT proof of utility service.",
    infoCaveat: "A boundary means the municipality HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  ny_county: {
    kind: "vector", label: "County Boundaries (New York)", mergeGroup: "counties_cities", source: "NYS ITS Geospatial Services",
    url: GIS_SOURCES.countyNy.serviceUrl, states: ["NY"],
    minZoom: 6, color: "#374151", weight: 1.6, opacity: 0.4,
    note: "New York county lines (NYS ITS Civil Boundaries, all 62 counties; the five NYC boroughs are each a county). A has-jurisdiction boundary, not a service area; the town, village or city, not the county, approves zoning.",
    role: "line", group: "jurisdiction", order: 1,
  },
  ny_city: {
    kind: "vector", label: "City Limits (New York)", mergeGroup: "counties_cities", source: "NYS ITS Geospatial Services",
    url: GIS_SOURCES.cityNy.serviceUrl, states: ["NY"],
    minZoom: 8, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "New York's 62 cities (NYS ITS Civil Boundaries). New York City is one city spanning five counties. NOT proof of utility service.",
    infoCaveat: "A boundary means the city HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  ny_town: {
    kind: "vector", label: "Town Limits (New York)", mergeGroup: "counties_cities", source: "NYS ITS Geospatial Services",
    url: GIS_SOURCES.townNy.serviceUrl, states: ["NY"],
    minZoom: 8, color: "#0f766e", weight: 1.4, opacity: 0.4,
    note: "New York's towns (NYS ITS Civil Boundaries) — they cover all land outside the 62 cities. A village inside a town may be the zoning authority instead. NOT proof of utility service.",
    infoCaveat: "A boundary means the town HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 3,
  },
  ny_village: {
    kind: "vector", label: "Village Limits (New York)", mergeGroup: "counties_cities", source: "NYS ITS Geospatial Services",
    url: GIS_SOURCES.villageNy.serviceUrl, states: ["NY"],
    minZoom: 9, color: "#7c3aed", weight: 1.4, opacity: 0.4,
    note: "New York's villages (NYS ITS Civil Boundaries). A village sits inside a town (a few straddle two), and its own board approves zoning and site plans inside it. NOT proof of utility service.",
    infoCaveat: "A boundary means the village HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 4,
  },
  /* NEW-1 (Georgia screening, 2026-10-04) — THE GEORGIA SCREENING LAYERS. Each reads its own `GIS_SOURCES` row
   * (live-verified, CORS-open, production host — see sources.js), declares `states: ["GA"]` so a Texas view lists
   * none of them and a Georgia view lists them, and carries the honest limits of its data in `note`. Georgia DOT
   * traffic/truck routes, the coastal-marsh jurisdiction line and SSURGO depth-to-bedrock are NOT here: their hosts
   * could not be reached from the build sandbox (see BACKLOG) and an unconfirmed URL is how a row ships dead. */
  ga_hsi: {
    kind: "esriFeature", label: "Hazardous Sites", source: "Georgia EPD — Hazardous Site Inventory",
    url: GIS_SOURCES.hsiGa.serviceUrl, states: ["GA"],
    minZoom: 9, color: "#9a3412", weight: 2, opacity: 0.55, pointRadius: 5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Hazardous site", hoverSource: "Georgia EPD",
    hoverFields: [{ names: ["Site_Name"] }, { names: ["Class"], label: "class" }, { names: ["City"] }],
    note: "Georgia EPD's Hazardous Site Inventory — sites with a reportable release, at EPD's own surveyed coordinates (the July 2025 list). A Phase I ESA PRE-SCREEN, not a substitute; the Class number is EPD's.",
    role: "point", group: "environmental", order: 12,
  },
  ga_ust: {
    // NEW-1 (B2095744) — Georgia EPD's REGISTER of underground storage tank facilities (not a leak list; see GIS_SOURCES.ustGa).
    kind: "esriFeature", label: "Underground Storage Tanks", source: "Georgia EPD — UST Management Program",
    url: GIS_SOURCES.ustGa.serviceUrl, states: ["GA"],
    minZoom: 12, color: "#854d0e", weight: 2, opacity: 0.55, pointRadius: 3.5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "UST facility", hoverSource: "Georgia EPD",
    hoverFields: [{ names: ["LOCATION_NAME"] }, { names: ["LOCATION_TYPE"], label: "type" }, { names: ["FACILITY_STATUS"], label: "status" }, { names: ["CITY"] }],
    note: "Georgia EPD's register of facilities with underground storage tanks (gas stations, distributors, farms, industrial…), the October 2022 edition. A REGISTER, not a leak list: release, corrective-action and closure status are not in it. A facility beside the site is a Phase I ESA pre-screen flag — pull EPD's UST Management Program file.",
    role: "point", group: "environmental", order: 11,
  },
  ga_nrhp: {
    kind: "esriFeature", label: "Historic Places", source: "National Park Service — National Register of Historic Places",
    url: GIS_SOURCES.nrhp.serviceUrl, states: ["GA"],
    minZoom: 11, color: "#6d28d9", weight: 2, opacity: 0.55, pointRadius: 4,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Historic place", hoverSource: "NPS National Register",
    hoverFields: [{ names: ["RESNAME"] }, { names: ["ResType"], label: "type" }, { names: ["City"] }],
    note: "National Register listings — one point per listing (a district is one point, not its boundary). Georgia's own SHPO database (GNAHRGIS) is login-only, so recorded-but-unlisted sites are NOT here. A flag to check with the Georgia Historic Preservation Division, not a clearance.",
    role: "point", group: "environmental", order: 13,
  },
  ga_cemeteries: {
    kind: "esriFeature", label: "Cemeteries", source: "USGS — GNIS cemeteries",
    url: GIS_SOURCES.cemeteries.serviceUrl, states: ["GA"],
    minZoom: 12, color: "#475569", weight: 2, opacity: 0.55, pointRadius: 3.5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Cemetery", hoverSource: "USGS GNIS",
    hoverFields: [{ names: ["NAME"] }, { names: ["CITY"] }],
    note: "INCOMPLETE: recorded cemeteries only. Unrecorded family burial grounds — common on old Georgia farmland — are NOT on this layer, so an empty map is never proof of none. A burial ground on the site is a hard constraint; ask the county and have it surveyed.",
    role: "point", group: "environmental", order: 14,
  },
  ga_crit_habitat: {
    kind: "esriFeature", label: "Critical Habitat", source: "U.S. Fish & Wildlife Service",
    url: GIS_SOURCES.critHabitat.serviceUrl, states: ["GA"],
    minZoom: 8, color: "#15803d", weight: 1.5, opacity: 0.45,
    // A designated area, drawn as a light fill + outline (a bare outline vanishes over aerial imagery).
    styleFn: (props, opacity) => ({ color: "#15803d", weight: 1.5, opacity, fillColor: "#15803d", fillOpacity: opacity * 0.5 }), // fill is PROPORTIONAL to the slider — the print path multiplies the same base (PDF-PARITY)
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Critical habitat", hoverSource: "USFWS",
    hoverFields: [{ names: ["comname"] }, { names: ["sciname"] }, { names: ["listing_status"], label: "status" }],
    note: "USFWS final critical habitat. It binds FEDERAL actions, not private land directly — but a Corps wetlands permit is a federal action, so it matters wherever there is a stream or wetland. A screen; USFWS IPaC is the authoritative species list.",
    role: "area", group: "environmental", order: 15,
  },
  ga_gopher_tortoise: {
    kind: "esriFeature", label: "Gopher Tortoise Soils", source: "Georgia DNR — Wildlife Resources Division",
    url: GIS_SOURCES.gopherTortoiseGa.serviceUrl, states: ["GA"],
    minZoom: 12, color: "#a16207", weight: 1, opacity: 0.45,
    styleFn: (props, opacity) => {
      const c = { 1: "#7c2d12", 2: "#c2410c", 3: "#f59e0b" }[props && props.Tier] || "#a16207";
      return { color: c, weight: 0.8, opacity, fillColor: c, fillOpacity: opacity * 0.6 };
    },
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Tortoise soil", hoverSource: "Georgia DNR",
    hoverFields: [{ names: ["Tier"], label: "tier" }, { names: ["MUSYM"], label: "soil unit" }],
    note: "Soils suitable for gopher tortoise burrows, by DNR tier (the tier numbers are DNR's). A MODELED habitat screen, not a survey or a sighting. The gopher tortoise is state-protected in Georgia — if this lights up, a tortoise survey is the only real check. Coastal plain and sandhills only.",
    role: "area", group: "environmental", order: 16,
  },
  ga_trout: {
    kind: "esriFeature", label: "Trout Streams", source: "Georgia DNR — Wildlife Resources Division",
    url: GIS_SOURCES.troutGa.serviceUrl, states: ["GA"],
    minZoom: 9, color: "#0f766e", weight: 2, opacity: 0.55,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Trout stream", hoverSource: "Georgia DNR",
    hoverFields: [{ names: ["Name"] }, { names: ["Basin"], label: "basin" }],
    note: "Georgia DNR-mapped trout streams (north Georgia). A designated trout stream carries a 50 ft buffer instead of the 25 ft state minimum — turn on \"Stream buffers\" to see it drawn.",
    role: "line", group: "flood", order: 2,
    floodTier: "hydrography", agency: "Georgia DNR",
  },
  ga_stream_buffers: {
    // Georgia screening — computed buffer bands off the cached NHD + DNR trout + District-outline geometry (see
    // vectorOverlay.cachedStreamBufferLayer and lib/georgiaStreamBuffers.js, which holds every rule).
    kind: "pipelineCorridor", label: "Stream Buffers", swatch: "#3b82f6", bufferRule: "ga_streams",
    source: "USGS NHD + Georgia DNR trout streams + Georgia DCA protected rivers + Atlanta Regional Commission (computed)",
    states: ["GA"],
    // Vector-only: the bands exist only where the NHD centrelines came back as VECTORS, so the gate is the NHD
    // source's own `query.minVectorZoom` (test/layerZoomGate pins the two together).
    minZoom: 12,
    opacity: 0.55,
    note: "Assumed buffer bands off the USGS stream centreline: 25 ft each side on every state-waters stream (Georgia Erosion & Sedimentation Act), 50 ft on a DNR trout stream, 100 ft on a PROTECTED RIVER (average flow of 400 cfs or more — O.C.G.A. 12-2-8, Rule 391-3-16-.04, drawn from DCA's protected-river lines — NOT on the Chattahoochee reach under the Metropolitan River Protection Act, where the MRPA rows govern, nor on tidal reaches under the Coastal Marshlands Protection Act, both of which the rule excludes), and 75 ft (50 undisturbed + 25 impervious) inside the Metropolitan North Georgia Water Planning District — the District's MODEL ordinance, the typical local requirement; each county adopts its own, so confirm with the county. The wider rule governs. Along the Chattahoochee inside the MRPA corridor no band of any width is drawn along the river (a screening choice: the MRPA rows govern there) — the cut takes any stream within about 65 m of the state's Chattahoochee centreline too, because USGS leaves the stretch along the river unnamed; a tributary away from the river keeps its own. Measured from the CENTRELINE, not the bank: the true corridor starts at the top of the bank, so the drawn band understates it — on a protected river several hundred feet wide the 100-ft band sits mostly in the water. Ephemeral channels, ditches and canals are not buffered. Screening only — a surveyed top-of-bank governs.",
    role: "area", group: "flood", order: 3,
    floodTier: "hydrography", agency: "USGS / Georgia DNR",
  },
  co_city: {
    kind: "vector", label: "City Limits (Colorado)", mergeGroup: "counties_cities", source: "Colorado DOLA (via State of Colorado OIT GIS)",
    url: GIS_SOURCES.cityCo.serviceUrl, states: ["CO"],
    minZoom: 9, color: "#1d4ed8", weight: 1.6, opacity: 0.4,
    note: "Colorado municipal boundaries (DOLA). Inside = in a municipality; outside = unincorporated county. NOT proof of utility service.",
    infoCaveat: "A boundary means the municipality HAS JURISDICTION here — not that it serves or will connect utilities to a parcel.",
    role: "line", group: "jurisdiction", order: 2,
  },
  co_isd: {
    kind: "vector", label: "School Districts", source: "Colorado DOLA (via State of Colorado OIT GIS)",
    url: GIS_SOURCES.isdCo.serviceUrl, states: ["CO"],
    minZoom: 8, color: "#7c3aed", weight: 1.6, opacity: 0.4,
    note: "Colorado school-district boundaries (DOLA). A taxing / attendance boundary — not a service network.",
    role: "line", group: "jurisdiction", order: 4,
  },
  co_road: {
    kind: "vector", label: "State Highways", source: "Colorado DOT",
    url: GIS_SOURCES.roadCo.serviceUrl, states: ["CO"],
    minZoom: 10, color: "#0f766e", weight: 1.6, opacity: 0.4,
    // Deliberately narrower than the Texas road-authority layer, and the note says so — CDOT
    // publishes no statewide all-streets inventory we could verify, so an absent line means
    // "city or county road", never "no road".
    note: "CDOT on-system state highways. On one of these, CDOT permits the access; off them, the city or county does — an absent line is NOT 'unmaintained'.",
    role: "line", group: "jurisdiction", order: 3,
  },
  co_metro_districts: {
    kind: "vector", label: "Metropolitan Districts", source: "Colorado DOLA",
    url: GIS_SOURCES.metroDistrictCo.serviceUrl, states: ["CO"],
    minZoom: 9, color: "#a16207", weight: 1.6, opacity: 0.4,
    note: "Title 32 metro districts — infrastructure-financing districts that levy a mill against property inside them. A real carry cost on an industrial deal. A boundary, not proof of service.",
    infoCaveat: "Absence here is normal and is NOT an all-clear on district debt — confirm against the title commitment and the county mill-levy sheet.",
    role: "line", group: "jurisdiction", order: 5,
  },
  co_water_districts: {
    kind: "vector", label: "Water & Sanitation Districts (Colorado)", source: "Colorado DOLA",
    url: GIS_SOURCES.waterDistrictCo.serviceUrl, states: ["CO"],
    minZoom: 9, color: "#0e7490", weight: 2, opacity: 0.55,
    // ⛔ NOT a CCN. Colorado has no certificated retail monopoly, and a site outside every
    // district is very often city-served (Denver Water, Aurora Water, Fort Collins Utilities) —
    // so an empty answer here means "no special district", never "no provider".
    note: "Colorado Title 32 water and/or sanitation districts. An empty answer means no SPECIAL DISTRICT — a city-served site sits in none, so pair this with the city-limits layer before concluding anything about who serves the site.",
    role: "line", group: "utilities", mergeGroup: "water_sewer", order: 2,
  },
  co_aadt: {
    kind: "esriFeature", label: "Traffic Counts", source: "Colorado DOT",
    url: GIS_SOURCES.aadtCo.serviceUrl, states: ["CO"],
    minZoom: 11, color: "#0369a1", weight: 1.6, opacity: 0.4, pointRadius: 3.5,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Traffic count", hoverSource: "CDOT",
    hoverFields: [{ names: ["ROUTE"] }, { names: ["AADT"], label: "AADT" }, { names: ["AADTTRUCKS"], label: "trucks/day" }],
    note: "CDOT count stations on the state highway system — AADT plus the truck count, which the Texas layer has no equivalent for. A site off the state system has no nearby station: a data gap, not low traffic.",
    role: "line", group: "access", order: 1,
  },
  co_env_cleanups: {
    kind: "esriFeature", label: "Cleanup & Brownfield Sites", source: "Colorado Dept. of Public Health & Environment",
    url: GIS_SOURCES.cdpheCleanups.serviceUrl, states: ["CO"],
    minZoom: 11, color: "#b45309", weight: 2, opacity: 0.55,
    hoverIdentify: true, canvasIdentify: true, hoverTitle: "Cleanup site", hoverSource: "CDPHE",
    hoverFields: [{ names: ["Site"] }, { names: ["Address"] }, { names: ["AppStatus"], label: "status" }],
    note: "CDPHE Voluntary Cleanup (VCUP) sites. A Phase I ESA PRE-SCREEN. Does NOT include petroleum storage-tank releases — those sit with the Division of Oil & Public Safety, which publishes no verified public service (see the Colorado gaps list).",
    role: "point", group: "environmental", order: 7,
  },
  mhfd_drainage: {
    // The Colorado counterpart of the BKDD / HCFCD district families: MHFD covers Adams,
    // Arapahoe, Boulder, Broomfield, Denver, Douglas and Jefferson — where the owner's Commerce
    // City, Arapahoe and Broomfield sites all sit. Before this, those sites had NO local
    // drainage authority data at all: the whole tier above is Texas.
    kind: "vector", label: "Drainageways & Basins", source: "Mile High Flood District",
    url: GIS_SOURCES.mhfdStreams.serviceUrl, states: ["CO"],
    minZoom: 10, color: "#0369a1", weight: 2, opacity: 0.85,
    note: "Mile High Flood District drainageway centrelines. Screening adjacency — never a surveyed alignment or a conveyance capacity.",
    role: "line", group: "flood", order: 2,
    floodTier: "local", agency: "MHFD",
    canvasIdentify: true,
  },
  mhfd_easements: {
    kind: "vector", label: "Channels & Outfalls", source: "Mile High Flood District",
    url: GIS_SOURCES.mhfdChannels.serviceUrl, states: ["CO"],
    minZoom: 12, color: "#0891b2", weight: 2, opacity: 0.85,
    note: "The district's built channel inventory, carrying owner / maintainer / jurisdiction per reach — who is responsible for the channel a site would discharge into.",
    role: "line", group: "flood", order: 3,
    floodTier: "local", agency: "MHFD",
    canvasIdentify: true,
  },
};

// Flatten the per-jurisdiction registry into id→config (tagged with its county),
// then merge with the statewide overlays. The sync helper manages every layer by
// id, so a layer keeps its toggle state across county switches; the sidebar only
// LISTS the ones for the current jurisdiction.
export const JLAYERS = {};
Object.entries(JURISDICTION_LAYERS).forEach(([cty, j]) =>
  // Part A (Georgia screening): every per-county group in counties.js is a Texas county (Harris / Fort Bend / Chambers /
  // Waller), so each row inherits `states: ["TX"]` unless it names its own — one rule, so a county group can never
  // list itself on a Georgia view just because nobody tagged it.
  Object.entries(j.layers || {}).forEach(([id, cfg]) => { JLAYERS[id] = { ...cfg, county: cty, states: cfg.states || ["TX"] }; }));

/* BATCH K stage 1 — the registry is the EAGER rows only at first; the 14 per-state layer files (lazyLayerFiles.js) are folded in, IN THEIR OLD ORDER, as each
 * one loads (`applyLazyLayerFile` below). One object, mutated in place, so every importer's reference stays valid. */
export const ALL_LAYERS = { ...STATEWIDE, ...TERRAIN, ...JURISDICTIONS, ...EVIDENCE, ...AHJ_LAYERS, ...JLAYERS };
const EAGER_LAYER_IDS = Object.keys(ALL_LAYERS);

/* B2507060 (owner 2026-10-29, constraint #42) — EVERY overlay layer starts at FULL opacity when it is first turned on. Owner: "at lower
 * defaults it isn't clear the layer is even there." This is the ONE place a default is decided: every reader (defaultOverlayState, the
 * project-opacity rules in layerOpacity.js, the panel, the export) reads `cfg.opacity`, so normalising the registry here moves them all
 * together. A value somebody already set is untouched (layerOpacity.js stores only values that differ from the default). The per-row
 * numbers above survive as comments of intent only; the old tier CEILINGS (layerWeight.js) no longer bound a default. */
export const DEFAULT_LAYER_OPACITY = 1;
const normaliseLayerRow = (cfg) => { // the two registry-wide passes, applied to the eager rows now and to each lazy file's rows as it loads
  if (!cfg) return;
  cfg.opacity = DEFAULT_LAYER_OPACITY;
  if (cfg.kind === "vector" && cfg.mergeGroup === "counties_cities" && cfg.canvasIdentify == null) cfg.canvasIdentify = true; // NEW-1 (see the note below)
};
Object.values(ALL_LAYERS).forEach((cfg) => { if (cfg) cfg.opacity = DEFAULT_LAYER_OPACITY; });
/* NEW-1 (owner 2026-11-05) — every vector member of the Counties & Cities merged row answers a CLICK on the planner canvas too (it used to answer only on the Map view); the members'
 * answers are folded into ONE card by `jurisdictionCard.foldBoundaryItems` in `identifyOverlaysAt`. Click only — never hover (constraint #43). */
Object.values(ALL_LAYERS).forEach((cfg) => { if (cfg && cfg.kind === "vector" && cfg.mergeGroup === "counties_cities" && cfg.canvasIdentify == null) cfg.canvasIdentify = true; });

/* NEW-5 (B236): per-layer SOURCE VINTAGE — the data's own effective / publication
 * date or maintenance cadence, as documented by the provider. This is the
 * decision-relevant "current as of" stamp, and is DELIBERATELY DISTINCT from
 * "last refreshed" (when WE pulled the copy — that rides the gisCache age, and
 * only becomes meaningful once caching lands; until then a fetch is effectively
 * live). Honest by rule: where a source has no single date — per-panel FIRMs,
 * per-area LiDAR, continuously-maintained registries — we SAY SO rather than
 * invent one, and a layer with no entry here renders "vintage unknown" (an honest
 * state, never a fabricated date). Keyed by layer id, so the per-county utility
 * layers (spread into JLAYERS) are covered too. When the GIS-cache work (B96)
 * lands, fold this together with the refreshed-age stamp into one surface. */
/* NEW-1 (DFW ETJ) — the ETJ layer's vintage line, composed from the registry's own dated rows. Each
 * publisher's edition differs (Collin edited days ago, Fort Worth's hosted copy in 2018), and an ETJ is
 * the boundary SB 2038 (2023) lets landowners petition out of — so a single "current edition" would be a
 * claim nobody made. Rows without a `dataLastEdited` (H-GAC, Austin, Baytown) say "current edition",
 * which is what they were already recorded as. */
export function etjVintageText() {
  return "ETJ — " + ETJ_SOURCES.map((r) => `${String(r.sourceName || r.id).replace(/ \(.*\)$/, "")}: ${r.dataLastEdited ? `edited ${r.dataLastEdited}` : "current edition"}`).join(" · ");
}

export const LAYER_VINTAGE = {
  // Statewide overlays
  fema: "Effective date varies by FIRM panel",
  wetlands: "Survey date varies by NWI project area",
  txrrc_pipe: "RRC permit data — continuously updated",
  txrrc_pipe_easement: "Assumed buffer off RRC T-4 routes — not a recorded width",
  txrrc_wells: "RRC permit data — continuously updated",
  eia_gas: "EIA Energy Atlas — data edited mid-2025, periodically refreshed",
  eia_petroleum: "EIA Energy Atlas — data edited mid-2025, periodically refreshed",
  eia_crude: "EIA Energy Atlas — data edited mid-2025, periodically refreshed",
  eia_hgl: "EIA Energy Atlas — data edited mid-2025, periodically refreshed",
  ccn_service: "PUC CCN (via Harris County GIS) — Dec 2023 edition",
  env_lpst: "TCEQ LPST — continuously updated",
  env_cleanups: "EPA Cleanups in My Community (FRS) — periodically updated",
  faults: "USGS SIM 2874 (Shah & Lanning-Rush) via UH GIS — 2005 study",
  txdot_aadt: "TxDOT AADT — annual traffic counts (preliminary)",
  bts_rail: "BTS/FRA North American Rail Network — periodically updated",
  faa_airports: "FAA airports (AIS) — periodically updated",
  // Utility evidence
  osm_power: "OpenStreetMap — community-edited, live",
  osm_hydrants: "OpenStreetMap — community-edited, live",
  mapillary: "Capture date varies by street",
  hifld_tx: "HIFLD (US DOE/NETL) — periodically updated",
  hifld_substations: "HIFLD electric substations — periodically updated",
  coh_hydrants: "City of Houston Public Works — current edition",
  elevation: "LiDAR collection varies by county (USGS 3DEP)",
  contours: "LiDAR collection varies by county (USGS 3DEP)",
  flowdir: "LiDAR collection varies by county (USGS 3DEP)",
  // Jurisdiction boundaries
  jur_county: "TxDOT county boundaries — current edition",
  jur_city: "TxGIO city limits — current edition",
  // NEW-1 (DFW) — built from the registry's own dated rows, never a hand-typed "current edition":
  // the publishers' editions differ by eight years and the tooltip must say so.
  jur_etj: etjVintageText(),
  jur_isd: "TEA school districts — SY 2022-23 edition",
  jur_mud: "TCEQ water districts (via HARC) — current edition",
  jur_road_authority: "TxDOT Roadway Inventory — current edition",
  // Per-county utility layers
  hcfcd_row: "HCFCD channels & ROW — current edition",
  // B1075/B1078 — the new drainage families.
  bkdd_drainage: "BKDD district GIS (Quiddity) — current edition",
  bkdd_easements: "BKDD recorded easements (Quiddity) — current edition",
  bkdd_dmp: "BKDD Drainage Master Plan — study results (advisory)",
  nhd_flowlines: "USGS NHD — collection date varies by area",
  // Georgia screening (NEW-1) — each stamped with the edition the provider's own layer reported on 2026-10-04.
  ga_hsi: "Georgia EPD Hazardous Site Inventory — July 2025 list (layer edited 2025-08-04)",
  ga_ust: "Georgia EPD UST facility register — layer edited 2022-10-17",
  ga_nrhp: "NPS National Register — Esri Federal Data copy, edited 2026-10-02",
  ga_cemeteries: "USGS GNIS cemeteries — recorded sites only; no single edition date",
  ga_crit_habitat: "USFWS final critical habitat — layer edited 2026-08-31",
  ga_gopher_tortoise: "Georgia DNR suitable-soils model — layer edited 2026-09-11",
  ga_trout: "Georgia DNR trout streams — layer edited 2024-12-30",
  ga_stream_buffers: "Computed from USGS NHD + DNR trout streams + DCA protected rivers + the District outline — not a surveyed buffer",
  ga_slope: "USGS 3DEP LiDAR — collection date varies by area",
  bts_truck_network: "FHWA National Network — data year 2018 (layer edited 2023-04-03)",
  hpms_aadt: "FHWA HPMS — data year 2022 (layer edited 2025-02-12)",
  soil_bedrock: "USDA SSURGO — survey vintage varies by county",
  coh_ww: "City of Houston GIS (test host) — current edition",
  coh_storm: "City of Houston GIS (test host) — current edition",
  coh_water: "City of Houston GIS (test host) — current edition",
};


/* =============================================================================================================================================
 * LAZY PER-STATE LAYER FILES (batch K stage 1, 2026-11-23). See lazyLayerFiles.js for the why; this is the machinery.
 *
 * THE TWO RULES THAT MAKE IT SAFE:
 *  1. An UNLOADED layer is still a KNOWN layer. `isLayerId` answers from the generated index, so a saved on/off, opacity or "above plan"
 *     for a Colorado layer is never pruned as "not in the registry" just because Colorado's file has not loaded on this site (that would
 *     erase the user's saved settings on the first save — test/lazyLayerRegistry.test.js "preserves …" is the guard).
 *  2. The registry's KEY ORDER is the paint order. After every load the object is re-sorted into the canonical order, in place.
 * ============================================================================================================================================= */
const LAZY_BY_KEY = Object.fromEntries(LAZY_LAYER_FILES.map((f) => [f.key, f]));
const LAZY_ID_SET = new Set();
const LAZY_LIFT = new Set();
const LAZY_CORRIDOR = new Set();
for (const f of LAZY_LAYER_FILES) {
  const ix = LAZY_LAYER_INDEX[f.key];
  if (!ix) throw new Error(`layers.js: lazy layer file "${f.key}" has no entry in lazyLayerIndex.generated.js — run \`npm run layer-index\``);
  ix.ids.forEach((id) => LAZY_ID_SET.add(id));
  ix.lift.forEach((id) => LAZY_LIFT.add(id));
  ix.corridor.forEach((id) => LAZY_CORRIDOR.add(id));
}
const BASE_MERGE_KEYS = Object.keys(MERGE_GROUPS);
const loadedLazy = new Map(); // key → picked { layers, vintage, merge }
const loading = new Map();    // key → Promise
const registryListeners = new Set();
let registryVersion = 0;

/** Is this id a layer Planyr knows — loaded or not? The ONE answer every saved-settings sanitiser asks. */
export const isLayerId = (id) => !!ALL_LAYERS[id] || LAZY_ID_SET.has(id);
/** Can a "Show above plan" lift move this layer? Answers for an unloaded layer from the index. */
export const layerIdCanLift = (id) => (ALL_LAYERS[id] ? configCanLift(ALL_LAYERS[id]) : LAZY_LIFT.has(id));
/** The default opacity of a known layer (every registry row is normalised to full opacity — constraint #42). */
export const layerDefaultOpacity = (id) => (isLayerId(id) ? DEFAULT_LAYER_OPACITY : null);
/** The lazy file key a layer id belongs to, or null (eager layer / unknown id). */
export const lazyFileOf = (id) => { for (const f of LAZY_LAYER_FILES) if (LAZY_LAYER_INDEX[f.key].ids.includes(id)) return f.key; return null; };
export const lazyFilesForIds = (ids) => {
  const out = new Set();
  for (const id of ids || []) { if (ALL_LAYERS[id] || !LAZY_ID_SET.has(id)) continue; const k = lazyFileOf(id); if (k && !loadedLazy.has(k)) out.add(k); }
  return [...out];
};
/** Lazy files that can serve a state (a file whose rows name no state serves every state). `state` null/unknown → every file. */
export const lazyFilesForStates = (states) => {
  const list = (Array.isArray(states) ? states : [states]).filter(Boolean).map((s) => String(s).toUpperCase());
  return LAZY_LAYER_FILES.filter((f) => {
    if (loadedLazy.has(f.key)) return false;
    const st = LAZY_LAYER_INDEX[f.key].states;
    return !list.length || !st || list.some((s) => s === "?" || st.includes(s));
  }).map((f) => f.key);
};
export const layerRegistryVersion = () => registryVersion;
export const subscribeLayerRegistry = (fn) => { registryListeners.add(fn); return () => registryListeners.delete(fn); };

function applyLazyLayerFile(key, picked) {
  if (loadedLazy.has(key)) return false;
  loadedLazy.set(key, picked);
  Object.values(picked.layers).forEach(normaliseLayerRow);
  // Re-sort ALL_LAYERS into the canonical order IN PLACE: eager rows, then each loaded file's rows in lazyLayerFiles.js order.
  const entries = EAGER_LAYER_IDS.map((id) => [id, ALL_LAYERS[id]]);
  for (const f of LAZY_LAYER_FILES) { const p = loadedLazy.get(f.key); if (p) entries.push(...Object.entries(p.layers)); }
  for (const id of Object.keys(ALL_LAYERS)) delete ALL_LAYERS[id];
  for (const [id, cfg] of entries) ALL_LAYERS[id] = cfg;
  if (picked.vintage) Object.assign(LAYER_VINTAGE, picked.vintage);
  // MERGE_GROUPS: the base groups, then each loaded file's groups in the order the static spreads had (mergeRank).
  const extra = [];
  for (const f of LAZY_LAYER_FILES) { const p = loadedLazy.get(f.key); if (p && p.merge) extra.push([f.mergeRank ?? 99, p.merge]); }
  extra.sort((a, b) => a[0] - b[0]);
  const base = BASE_MERGE_KEYS.map((k) => [k, MERGE_GROUPS[k]]);
  for (const k of Object.keys(MERGE_GROUPS)) delete MERGE_GROUPS[k];
  for (const [k, v] of base) MERGE_GROUPS[k] = v;
  for (const [, grp] of extra) Object.assign(MERGE_GROUPS, grp);
  return true;
}
const announce = () => { registryVersion += 1; registryListeners.forEach((fn) => { try { fn(registryVersion); } catch (_) { /* a listener must not break the loader */ } }); };

if (PRELOADED) { // vitest only — see lazyLayerPreload.js
  for (const f of LAZY_LAYER_FILES) if (PRELOADED[f.key]) applyLazyLayerFile(f.key, f.pick(PRELOADED[f.key]));
}

/** Load the named lazy layer files (idempotent; concurrent calls share the work). LOUD on failure: the promise REJECTS and the files stay
 *  "not loaded" so the next call retries — a failed chunk fetch never reads as "that state has no layers". */
export function ensureLayerFiles(keys) {
  const todo = (keys || []).filter((k) => LAZY_BY_KEY[k] && !loadedLazy.has(k));
  if (!todo.length) return Promise.resolve(false);
  return Promise.all(todo.map((k) => {
    if (!loading.has(k)) {
      const f = LAZY_BY_KEY[k];
      loading.set(k, f.load().then((m) => { loading.delete(k); return applyLazyLayerFile(k, f.pick(m)); }, (e) => { loading.delete(k); throw e; }));
    }
    return loading.get(k);
  })).then((r) => { if (r.some(Boolean)) announce(); return r.some(Boolean); });
}
/** Load whatever the given overlays state has switched ON that is not loaded yet (the map surfaces + export call this). */
export const ensureLayersForOverlays = (overlays) =>
  ensureLayerFiles(lazyFilesForIds(Object.entries(overlays || {}).filter(([, st]) => st && st.on).map(([id]) => id)));
/** Every lazy file (an unscoped caller: tests, tools). */
export const ensureAllLayerFiles = () => ensureLayerFiles(LAZY_LAYER_FILES.map((f) => f.key));

// A layer's vintage: an explicit per-config override wins; else the central map;
// else null → the UI shows the honest "vintage unknown".
export const layerVintage = (id, cfg) => (cfg && cfg.vintage) || LAYER_VINTAGE[id] || null;
/* The text behind a click card's (i) (B2507062): who published the layer and how current it is. Never printed on the card itself. */
export const layerAbout = (id, cfg) => {
  const lines = [];
  if (cfg && cfg.source) lines.push(`Source: ${cfg.source}`);
  const v = layerVintage(id, cfg);
  if (v) lines.push(`Data: ${v}`);
  return lines.length ? lines.join("\n") : null;
};

// Fresh per-layer UI state (all off, each at its default opacity). A corridor layer (B752)
// also carries an editable `widthFt` (total assumed corridor width, feet).
const CANONICAL_LAYER_IDS = [...EAGER_LAYER_IDS, ...LAZY_LAYER_FILES.flatMap((f) => LAZY_LAYER_INDEX[f.key].ids)];
export const defaultOverlayState = () => {
  const o = {};
  // Canonical order, loaded or not: an unloaded lazy layer gets the SAME default row its loaded self would (index flags), so the
  // overlays state — and everything saved from it — is identical before and after a file loads.
  CANONICAL_LAYER_IDS.forEach((k) => {
    const cfg = ALL_LAYERS[k];
    o[k] = { on: false, opacity: cfg ? (cfg.opacity ?? 0.8) : DEFAULT_LAYER_OPACITY };
    // NEW-1 — "Show above plan", DEFAULT OFF, and only on a layer the lift can actually move (a
    // line/point source is over the plan already). The default staying off is the point: the
    // automatic order answers the owner's contours case with zero clicks.
    if (layerIdCanLift(k)) o[k].above = false;
    if (cfg ? cfg.corridorWidth : LAZY_CORRIDOR.has(k)) o[k].widthFt = DEFAULT_CORRIDOR_WIDTH_FT;
  });
  return o;
};

export const jurisdictionFor = (county) => JURISDICTION_LAYERS[county] || null;

const trimUrl = (u) => String(u || "").replace(/\/+$/, "");

// Retry failed basemap tiles (429/5xx/transient) up to `max` times with backoff,
// by re-assigning the tile's src. Attach to any L.tileLayer.
export function withTileRetry(layer, max = 2) {
  layer.on("tileerror", (e) => {
    const t = e && e.tile; if (!t) return;
    const n = t._pfTries || 0; if (n >= max) return;
    t._pfTries = n + 1;
    setTimeout(() => { const s = t.src; t.src = ""; t.src = s; }, 500 * (n + 1));
  });
  return layer;
}

// fetch with exponential backoff on transient failures — lives in gisFetch.js (pure, node-testable); re-exported here.
export { fetchWithRetry };

/* Probe an ArcGIS service root for health. ArcGIS returns HTTP 200 with a JSON
 * error body when a service is missing/stopped, so we parse and treat a present
 * `.error` as a failure (surfacing the server's message). Cached with a short TTL
 * so re-probing is cheap and stopped services self-heal on the next probe. */
const PROBE_TTL = 40000;
/* NEW-4(e) — BOUNDED. This was the last unbounded module-level cache after B1162: one entry per
 * distinct service URL probed, never evicted, for the whole session. The entries are small
 * (`{ ok, error, ts }` plus an optional published extent), so the payoff is small too — but an
 * unbounded Map keyed on strings that arrive from a registry and from user-toggled layers is a leak
 * by shape, and "small" is not an invariant anyone maintains. Insertion-order eviction over a cap
 * far above the number of services this app can reach; a probe evicted early simply re-probes,
 * which is the same thing the TTL already does every 40 s. */
const PROBE_CACHE_MAX = 400;
const _probeCache = new Map(); // url -> { ok, error, ts }
const probeCacheSet = (url, rec) => {
  if (_probeCache.size >= PROBE_CACHE_MAX && !_probeCache.has(url)) _probeCache.delete(_probeCache.keys().next().value);
  _probeCache.set(url, rec);
};
// One ?f=json read of a service root → a typed health result. Pulled out of probeService so the
// SAME parse can run against the direct URL or the proxy URL (B469/NEW-6). Never throws.
async function probeOnce(probeUrl) {
  try {
    const r = await fetchWithRetry(probeUrl, {}, 3);
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, httpStatus: r.status };
    const j = await r.json().catch(() => ({}));
    /* NEW-2 (2026-11-12) — ArcGIS Server answers a DEAD site (the web adaptor up, no server machines behind it) with HTTP 200 and the ADMIN-style body
     * {"status":"error","messages":["Could not access any server machines…"]} — no `error` key. Fort Bend's whole arcgisweb host did exactly that for weeks, and this
     * probe read the body as a live service, so the contour row sat at a green "loaded" dot over nothing. `status:"error"` is a failure, with the server's own words. */
    if (j && !j.error && String(j.status || "").toLowerCase() === "error") {
      const msg = Array.isArray(j.messages) ? j.messages.map((m) => String(m)).filter(Boolean).join(" ") : "";
      return { ok: false, error: msg || "service error" };
    }
    return j && j.error
      ? { ok: false, error: j.error.message || `service error ${j.error.code || ""}`.trim() }
      // Capture the service's own data extent (fullExtent, or `extent` on a FeatureServer/layer)
      // straight from the health probe — the coverage engine (NEW-1/B283) reprojects it to test
      // whether this layer's data reaches the view. No extra request: it's in this same response.
      : { ok: true, error: null, fullExtent: (j && (j.fullExtent || j.extent)) || null };
  } catch (e) {
    // The fetch threw — we couldn't even reach the service to health-check it (CORS, network, or
    // timeout). Flag `unreachable` so a caller can still optimistically add an image layer: its
    // f=image export renders via a CORS-exempt <img>, which loads even when a cross-origin fetch
    // is refused. A truly-down service surfaces via the layer's own requesterror instead.
    return { ok: false, unreachable: true, error: /failed to fetch|networkerror|load failed/i.test(String(e?.message)) ? "network / CORS error" : (e?.message || "request failed") };
  }
}
export async function probeService(url, opts) {
  const key = trimUrl(url);
  const hit = _probeCache.get(key);
  if (hit && Date.now() - hit.ts < PROBE_TTL) return hit;
  const noCors = !!(opts && opts.noCors);
  let result;
  if (noCors) {
    // B691 — a registry entry flagged noCors names a host that sends NO CORS headers: a direct
    // probe can never be read AND Chrome prints an uncatchable red console error per attempt
    // (×3 via fetchWithRetry) — the exact noise this flag exists to silence. Health-check through
    // the same-origin B445 cache proxy ONLY; never touch the host directly from the page.
    const viaProxy = gisProxyEnabled() ? await probeOnce(`${proxyServiceUrl(key)}?f=json`) : null;
    if (viaProxy && (viaProxy.ok || (!viaProxy.unreachable && viaProxy.httpStatus == null))) {
      // The service ANSWERED through the proxy — live health, or a real parsed ArcGIS error
      // body (service stopped): keep the honest result either way.
      result = viaProxy;
    } else {
      // Proxy disabled / not deployed (404/5xx) / unreachable — degrade to the SAME optimistic
      // add the direct CORS failure produces today (B469's constraint): a noCors host's health
      // must never hard-depend on the proxy being deployed; dev without the Function still works.
      result = { ok: false, unreachable: true, error: "network / CORS error" };
    }
  } else {
    result = await probeOnce(`${key}?f=json`);
    // B469/NEW-6 — a county/agency host that omits CORS headers (e.g. Fort Bend FLOODZONE,
    // arcgisweb.fortbendcountytx.gov) makes the DIRECT probe throw, so the layer's health + coverage
    // extent could never be read. Retry through the same-origin B445 cache proxy, which fetches the
    // service server-side (no CORS wall) and returns the JSON same-origin. Direct-FIRST so the many
    // CORS-clean hosts take no extra hop and never depend on the proxy being deployed; the proxy
    // retry fires ONLY on an actual unreachable/CORS failure (so dev, where the proxy 404s, safely
    // keeps the direct unreachable result and the layer is still added optimistically). B691 adds
    // the noCors branch above for hosts where even the ATTEMPT is unacceptable console noise.
    if (gisProxyEnabled() && !result.ok && result.unreachable) {
      const viaProxy = await probeOnce(`${proxyServiceUrl(key)}?f=json`);
      if (viaProxy.ok) result = viaProxy;
    }
  }
  result.ts = Date.now();
  probeCacheSet(key, result);   // NEW-4(e) — the one write path, so the cap can't be bypassed
  return result;
}

/* NEW-2 (B323424 ×2, owner report 2026-08-22 — Goose Creek, Baytown) — how many features an
 * `esriFeature` FeatureLayer currently holds, so its "load" event can report an honest "empty"
 * instead of an unconditional "loaded". esri-leaflet exposes no public count accessor; its
 * FeatureManager mixin tracks the current viewport's feature ids in `_currentSnapshot`
 * (node_modules/esri-leaflet/src/Layers/FeatureLayer/FeatureManager.js), which this file already
 * reaches into private esri-leaflet fields elsewhere (`lyr._currentImage`, `lyr._map`) — same
 * pattern, guarded the same way. `null` means "couldn't tell" (a shape the private field didn't
 * have), which the caller treats as "loaded" rather than guessing empty. */
function featureLayerCount(lyr) {
  try {
    const snap = lyr && lyr._currentSnapshot;
    return Array.isArray(snap) ? snap.length : null;
  } catch (_) { return null; }
}

/* esri-leaflet FeatureLayer retry/backoff (NEW-5/B287). Wires the pure retry policy
 * (featureRetryDecision in layerRequest.js) onto a live FeatureLayer: esri-leaflet
 * issues its own GeoJSON queries with no retry of its own, so a single transient
 * 5xx/429 (or a codeless network/CORS blip) on a jurisdiction vector service — City ETJ
 * (H-GAC), County boundaries (TxDOT) — would otherwise drop the whole layer to "failed"
 * (both threw transient 503s live 2026-06-20). Re-issue via refresh() with exponential
 * backoff; hold the dot at "loading" while retrying; report "failed" only once we give
 * up; a successful 'load' resets the counter.
 *
 * ⛔ NEW-2 (B323424 ×2) — a "load" used to report "loaded" unconditionally, whether or not the
 * query actually returned any features. Every `esriFeature` layer (EPA Superfund/RCRA, Rail
 * lines, faults, AADT, airports, transmission lines, substations, road authority — the whole
 * kind) therefore showed a solid "loaded" dot over an empty map with no signal at all: the exact
 * "checked box, filled dot, empty map" failure B323424 exists to prevent, just from a missing
 * feature-count check rather than a missing zoom gate. `layerZoomGate.layerVisibility` already
 * knows how to turn a `status.state === "empty"` into the dormant-blank row — it just never
 * received one from this kind. `featureLayerCount` returning `null` (a private-field shape we
 * didn't expect) falls back to "loaded" rather than guessing "empty". */
export function attachFeatureRetry(lyr, k, cfg, onStatus, max = 3) {
  let tries = 0, timer = null;
  // B557: clear a pending retry timer when the layer is removed (toggled off), so a backoff
  // setTimeout can't fire refresh() on a detached layer. Wrap onRemove (Leaflet calls it on
  // map.removeLayer) and chain the original. Matches the evidenceLayers.js onRemove cleanup pattern.
  const origOnRemove = lyr.onRemove;
  lyr.onRemove = function (map) { clearTimeout(timer); clearTimeout(resetTimer); retryPending = false; if (origOnRemove) return origOnRemove.call(this, map); };
  /* B2521584 — a draw-budget refusal must SURVIVE the `load` that esri-leaflet fires right after it: the handler below reset the status to "loaded", or to "empty / No
   * features in this view" when nothing was drawn, so a layer that REFUSED to draw read as "no data here" (reproduced against esri-leaflet 3.0.19: failed ×4, then empty).
   * `refused` is raised by `overbudget` and cleared when the next request cycle starts ("loading"). */
  let refused = false, resetTimer = null, cycleErr = false, gaveUp = false, retryPending = false;
  lyr.on("loading", () => { refused = false; cycleErr = false; gaveUp = false; });
  lyr.on("load", () => {
    /* esri-leaflet fires `load` when the LAST of a cycle's parallel cell requests finishes, and for a request that failed it calls the callback (→ `load`) BEFORE firing `requesterror`
     * in the same tick — so resetting `tries` here wiped the count every cycle and a persistently failing service retried forever (simulated: 1,801 refreshes in 12 minutes). Two
     * orders exist: error-then-load (a fast cell failed, a slower one finished last) and load-then-error (the failing request was last). The reset is DEFERRED one tick and skipped if
     * ANY error was seen in the cycle (`cycleErr`, cleared by the next "loading"), whichever order — no wall-clock window, so a service that hangs 30 s then 504s counts too. */
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => { if (!cycleErr) tries = 0; }, 0);
    // a refusal, a retry-budget failure and a pending retry each OWN the row's status until the next request cycle: a slower cell finishing after a failed one must not flip it to "loaded"
    if (refused || gaveUp || retryPending) return;
    const n = featureLayerCount(lyr);
    onStatus && onStatus(k, n === 0 ? "empty" : "loaded", n === 0 ? ((cfg && cfg.emptyMsg) || "No features in this view.") : null);
  });
  /* B2507064 (NEW-9): the draw budget refused a batch — a plain failure, never a frozen tab.
   * NEW-2 (B2507064 ×2, owner 2026-11-03): the refusal must never CONTRADICT THE MAP. A layer that already has polygons on the map for this view (`__pfDrawnVertices`, set by
   * `buildFeatureLayer`) keeps reading "loaded" — a red "too detailed" line over drawn polygons was the owner's complaint; only a layer with NOTHING drawn says anything, and
   * it says it in plain words (no point counts, no units): "Zoom in to see Zoning here." A row's own `overbudgetMsg` still wins (the close-end refusals). */
  lyr.on("overbudget", () => {
    const drawn = typeof lyr.__pfDrawnVertices === "function" ? lyr.__pfDrawnVertices() : 0;
    if (drawn > 0) { onStatus && onStatus(k, "loaded", null); return; }
    refused = true;
    onStatus && onStatus(k, "failed", (cfg && cfg.overbudgetMsg) || `Zoom in to see ${(cfg && cfg.label) || "this layer"} here.`);
  });
  lyr.on("requesterror", (e) => {
    cycleErr = true; clearTimeout(resetTimer);   // this cycle failed: no `load` of it may reset the count
    // esri-leaflet 3.x fires { url, params, message, code, method }; older callers wrapped it in `error`
    const code = e && (e.code ?? (e.error && (e.error.code ?? e.error.httpStatus)));
    const { retry, delayMs } = featureRetryDecision(code, tries, max);
    if (retry) {
      tries += 1;
      onStatus && onStatus(k, "loading", `${cfg.label}: service hiccup — retrying (${tries}/${max})…`);
      clearTimeout(timer);
      retryPending = true;
      timer = setTimeout(() => { retryPending = false; gaveUp = false; refused = false; /* a re-issued request owns the status (a real refusal fires `overbudget` again); esri-leaflet fires no "loading" for a refresh that overlaps one still in flight */ try { lyr.refresh(); } catch (_) {} }, delayMs);
    } else {
      gaveUp = true;
      onStatus && onStatus(k, "failed", `${cfg.label}: the map service is not responding — it may be temporarily unavailable (screening only).`);
    }
  });
}

/* THE ONE PLACE an esri featureLayer is constructed (NEW-1). Both call sites below go through
 * here so neither can drift back to the broken default marker: a POINT feature with no
 * `pointToLayer` gets `L.marker` + `L.Icon.Default`, whose PNG never resolved under the bundler —
 * which is what painted the owner's broken-image "Mark" glyphs where the HIFLD substations should
 * have been. `test/pointSymbology.test.js` asserts this stays the only construction site.
 *
 * The hover/identify wiring is attached from a LAZY chunk (featureHoverAttach.js) rather than
 * inline: it is only reachable once this layer is on, and keeping its wording engine off the boot
 * bundle is part of how this feature pays its bundle budget. The import is kicked off here, at
 * toggle-on — long before a cursor can rest on a feature. */
function buildFeatureLayer(cfg, opacity, pane, { interactive = false, identifyOk = null, labelPane = null, about = null, id = null } = {}) {
  const canHover = hoverIdentifyEnabled(cfg);
  /* NEW-1 (DeSoto / Olive Branch) — an optional per-line LABEL (`cfg.lineLabel`: the pipe size printed on the line). The text is decided by the pure
   * `lineLabelText`; the label is a permanent Leaflet tooltip bound ONLY while the map is at or past `lineLabel.minZoom` (a dense network labelled at
   * every zoom is a wall of numbers) and unbound again below it. The tooltip lives in the label pane so it sits over the strokes. */
  let labelsOn = false, labelCount = 0;
  const labelOpts = () => ({ permanent: true, direction: "center", className: "pf-line-label", interactive: false, opacity: 1, ...(labelPane ? { pane: labelPane } : {}) });
  const wantLabels = (l) => !!(l && l._map && l._map.getZoom() >= (cfg.lineLabel.minZoom ?? 17));
  /* THE ONE WAY a label is bound: a tooltip positioned with a 2D transform (flatLabel.js — a 3D one made every label its own compositor layer and stalled a pan). */
  const bindLabel = (l, text) => { if (!l || typeof l.bindTooltip !== "function") return; l.bindTooltip(text, labelOpts()); if (typeof l.getTooltip === "function") flattenTooltip(l.getTooltip()); };
  const lyr = EL.featureLayer(featureLayerOptions(cfg, opacity, pane, {
    interactive: interactive && canHover,
    pointToLayer: pointToLayerFor(cfg, opacity, { interactive: interactive && canHover }),
    ...(cfg.lineLabel && !cfg.lineLabel.polygon ? { onLabel: (layer, text) => {
      layer.__pfLabel = text;
      /* A row may cap how many labels it will bind (`lineLabel.maxLabels`): a dense network at close zoom is thousands of permanent tooltips, and binding them froze the tab for seconds
       * (Bartow sewer in downtown Cartersville: 2,135 lines → a 2–3 s task at z17, 10 s at z16, measured on a deployed preview). Past the cap the lines draw UNLABELLED — a wall of numbers is no label. */
      if (cfg.lineLabel.maxLabels != null && ++labelCount > cfg.lineLabel.maxLabels && labelsOn) { labelsOn = false; try { lyr.eachFeature((l) => { if (typeof l.unbindTooltip === "function") l.unbindTooltip(); }); } catch (_) { /* a label never breaks the line */ } }
      if (labelsOn) bindLabel(layer, text);
    } } : {}),
  }));
  /* B2452976 — esri-leaflet's `_redraw` (run for every feature a pan re-delivers) feeds `geometry.coordinates[1]/[0]` to `pointToLayer` for any layer that has one and
   * a `setStyle`. For a POINT that is the lat/lng; for a polygon it is a ring, so `latLng` throws "Invalid LatLng object", the whole `createLayers` batch aborts and the
   * polygons of that batch are never drawn (measured: 530 of 820 wellfield polygons in view; the same on any dense polygon row). Only a Point may reach the point-symbol
   * factory; every other geometry takes the path style alone. */
  {
    const origRedraw = lyr._redraw;
    lyr._redraw = function (id) {
      const layer = this._layers && this._layers[id];
      const g = layer && layer.feature && layer.feature.geometry;
      if (g && g.type !== "Point") {
        if (layer.setStyle && this.options.style) this.resetFeatureStyle(layer.feature.id);
        return undefined;
      }
      return origRedraw.call(this, id);
    };
  }
  // B2507064 (NEW-9) — the draw budget: a batch of features over the vertex budget is NOT handed to Leaflet (that is what froze the tab); the layer says so instead.
  {
    const origCreate = lyr.createLayers;
    let drawn = 0;
    const cap = cfg.vertexBudget || FEATURE_VERTEX_BUDGET, total = cfg.vertexBudget ? cfg.vertexBudget * 2 : FEATURE_VERTEX_TOTAL;
    /* B2521584 — what is already on the map, by feature id → the vertex count of the geometry held now. esri-leaflet re-delivers a feature it already holds (every pan / grid cell that
     * touches it) and only UPDATES it, so a repeat costs nothing — but a re-delivery can carry a much HEAVIER geometry (a simplified layer re-asked after a 2-level zoom sends the finer
     * copy under the same id, and `setLatLngs` replaces the old one). So a held id is charged only for the vertices it GROWS by; a refused batch leaves the old geometry in place. */
    const held = new Map();
    /* NEW-1 review (B2521584, finding 7): esri-leaflet takes a feature OFF the map when its cell leaves the view (`removefeature`) and puts it back with `addLayers` (`addfeature`, no
     * `createLayers`), keeping the Leaflet layer in `_layers` for the next visit. The total is judged against what is ON the map, so a feature that left the view stops counting until it
     * returns — otherwise a long pan accumulates every cell ever visited and a layer is refused as "too detailed" in a view that is not. `offMap` is that set; a `permanent` removal forgets it. */
    const offMap = new Set();
    const heldSum = () => { let n = 0; for (const [id, v] of held) if (!offMap.has(id)) n += v; return n; };
    lyr.on("removefeature", (e) => {
      const id = e && e.feature && e.feature.id;
      if (id == null || !held.has(id)) return;
      if (!offMap.has(id)) { drawn = Math.max(0, drawn - held.get(id)); offMap.add(id); }
      if (e.permanent) { held.delete(id); offMap.delete(id); }
    });
    lyr.on("addfeature", (e) => {
      const id = e && e.feature && e.feature.id;
      if (id != null && offMap.has(id)) { offMap.delete(id); drawn += held.get(id) || 0; }
    });
    lyr.createLayers = function (features) {
      let grow = 0, net = 0;   // grow: vertices that are NEW or GREW (judged against the per-batch cap); net: the signed change in what is on the map (judged against the layer total)
      const mine = [];
      const inBatch = new Set();
      for (const f of features || []) {
        const fv = countVertices([f], Math.max(cap, total));
        const id = f && f.id != null ? f.id : null;
        if (id != null && inBatch.has(id)) continue;   // the same id twice in ONE batch is one feature on the map
        if (id != null) inBatch.add(id);
        if (id != null && held.has(id)) { grow += Math.max(0, fv - held.get(id)); net += fv - (offMap.has(id) ? 0 : held.get(id)); }
        else if (id != null && this._layers && this._layers[id]) { /* held by esri-leaflet before this wrapper saw it: a repeat, free (as before) */ }
        else { grow += fv; net += fv; }
        if (id != null) mine.push([id, fv]);
      }
      if (grow > cap || drawn + net > total) {
        try { this.fire("overbudget", { vertices: grow, features: (features || []).length }); } catch (_) { /* the status is best-effort; the refusal is what matters */ }
        return undefined;   // refused: nothing is recorded, the old geometry stays on the map
      }
      drawn = Math.max(0, drawn + net);   // signed: a feature that comes back LIGHTER credits the total (a layer re-asked at several zooms must not ratchet up to a refusal)
      for (const [id, fv] of mine) { held.set(id, fv); offMap.delete(id); }
      return origCreate.call(this, features);
    };
    lyr.on("remove", () => { drawn = 0; held.clear(); offMap.clear(); });
    lyr.__pfDrawnVertices = heldSum;   // NEW-2 (B2507064 ×2): what is on the map right now — attachFeatureRetry reads it so a refusal never contradicts drawn polygons
    // a row that asks the server to simplify (cfg.simplifyFactor) is re-asked when the zoom has moved 2 levels from the one it was fetched at, so a zoomed-in view never keeps the coarse copy
    if (cfg.simplifyFactor) {
      let fetchedAt = null;
      const onZoom = () => {
        const z = lyr._map && lyr._map.getZoom();
        if (fetchedAt == null || z == null || Math.abs(z - fetchedAt) < 2) return;
        fetchedAt = z; drawn = heldSum();   // the total is what is still ON the map, not zero
        try { lyr.refresh(); } catch (_) { /* the previous copy stays up */ }
      };
      lyr.on("load", () => { if (fetchedAt == null && lyr._map) fetchedAt = lyr._map.getZoom(); });
      lyr.on("add", () => { if (lyr._map) lyr._map.on("zoomend", onZoom); });
      lyr.on("remove", () => { fetchedAt = null; try { lyr._map && lyr._map.off("zoomend", onZoom); } catch (_) { /* map already gone */ } });
    }
  }
  // B2507063 (NEW-8): a row with `viewLegend(features, map)` publishes a legend of what is IN VIEW (the Zoning dropdown lists the zone codes on screen, each with its sourced name).
  if (typeof cfg.viewLegend === "function" && id) {
    const publish = () => {
      const map = lyr._map;
      if (!map) return;
      const b = map.getBounds(), feats = [];
      try { lyr.eachFeature((l) => { const f = l && l.feature; if (f && f.geometry && (!l.getBounds || b.intersects(l.getBounds()))) feats.push(f); }); } catch (_) { return; }
      try { setViewLegend(id, cfg.viewLegend(feats, map)); } catch (_) { /* a legend never breaks the layer */ }
    };
    // esri-leaflet fires "load" a beat before its features can be asked about their bounds, so the first publish can read an empty view (the legend stayed blank until the map moved): re-read shortly after
    const publishSoon = () => { publish(); setTimeout(publish, 600); setTimeout(publish, 2500); };
    lyr.on("load", publishSoon);
    // features keep arriving AFTER the first "load" (the layer is fetched in pieces), so a legend taken at load can be empty: re-read, debounced, as each one is created
    let createdTimer = null;
    lyr.on("createfeature", () => { if (createdTimer) clearTimeout(createdTimer); createdTimer = setTimeout(publish, 500); });
    lyr.on("remove", () => { if (createdTimer) clearTimeout(createdTimer); createdTimer = null; });
    lyr.on("add", () => { if (lyr._map) lyr._map.on("moveend", publish); });
    // the municipal limits (which government a zone belongs to) may land after the zones: re-publish when they do
    let unsub = null;
    if (typeof cfg.onViewLegendReady === "function") { try { unsub = cfg.onViewLegendReady(publish); } catch (_) { /* optional */ } }
    lyr.on("remove", () => { try { lyr._map && lyr._map.off("moveend", publish); } catch (_) { /* map already gone */ } clearViewLegend(id); });
    lyr.on("remove", () => { if (typeof unsub === "function") { try { unsub(); } catch (_) { /* already gone */ } unsub = null; } });
  }
  /* B2563410 — an AREA row that prints its code on each polygon (`lineLabel.polygon`: DeSoto zoning) is laid out by the pure `zoneLabels.js` — ONE label per polygon at its pole of inaccessibility (inside it, even in an
   * L-shaped lot), hidden when the polygon is too small to hold the text, never overlapping — and drawn by the lazy `zoneLabelLayer.js`. The per-feature tooltip path below stays for lines and the city names. */
  if (cfg.lineLabel && cfg.lineLabel.polygon) {
    import("./zoneLabelLayer.js").then((m) => m.attachZoneLabels(lyr, cfg, { labelPane }), () => { /* the layer still paints; only its codes are unavailable */ });
  } else if (cfg.lineLabel) {
    const syncLabels = () => {
      let want = wantLabels(lyr);
      if (want && cfg.lineLabel.maxLabels != null) { let n = 0; try { lyr.eachFeature((l) => { if (l.__pfLabel) n++; }); } catch (_) { /* counted so far */ } labelCount = n; want = n <= cfg.lineLabel.maxLabels; }
      if (want === labelsOn) return;
      labelsOn = want;
      try { lyr.eachFeature((l) => { if (!l.__pfLabel || typeof l.bindTooltip !== "function") return; if (want) bindLabel(l, l.__pfLabel); else l.unbindTooltip(); }); } catch (_) { /* a label never breaks the line */ }
    };
    /* A row that sets `lineLabel.declutter` (the municipal limits: one name per city) hides a name that would sit on top of a larger city's name — never two names piled up. */
    let ticks = [];
    const declutter = () => {
      if (!cfg.lineLabel.declutter || !labelsOn) return;
      const items = [];
      try { lyr.eachFeature((l) => { const t = l.getTooltip && l.getTooltip(), el = t && t.getElement && t.getElement(); if (!el) return; el.style.visibility = ""; const r = el.getBoundingClientRect(); const bb = l.getBounds && l.getBounds(); if (r.width) items.push({ el, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, rank: bb ? Math.abs((bb.getNorth() - bb.getSouth()) * (bb.getEast() - bb.getWest())) : 0 }); }); } catch (_) { return; }
      const keep = new Set(declutterBoxes(items));
      items.forEach((it, i) => { if (!keep.has(i)) it.el.style.visibility = "hidden"; });
    };
    // tooltips are opened and positioned a little after the features arrive / the zoom ends, so measure at three moments rather than guess one
    const later = () => { ticks.forEach(clearTimeout); ticks = [200, 900, 2500].map((ms) => setTimeout(declutter, ms)); };
    lyr.on("add", () => { if (lyr._map) { lyr._map.on("zoomend", syncLabels); lyr._map.on("moveend", later); lyr._map.on("zoomend", later); syncLabels(); later(); } });
    lyr.on("remove", () => { try { lyr._map && lyr._map.off("zoomend", syncLabels); lyr._map && lyr._map.off("moveend", later); lyr._map && lyr._map.off("zoomend", later); } catch (_) { /* map already gone */ } ticks.forEach(clearTimeout); });
    lyr.on("load", () => { syncLabels(); later(); });
  }
  if (canHover) {
    import("./featureHoverAttach.js").then((m) => {
      lyr.__pfAbout = about;
      if (interactive) m.wireFeatureClick(lyr, cfg, identifyOk, about);
      m.attachFeatureCanvasIdentify(lyr, cfg);
    }, () => { /* the layer still paints; only its hover answer is unavailable */ });
  }
  return lyr;
}

export { buildFeatureLayer as buildFeatureLayerForTest }; // B2507064: the draw-budget guard is unit-tested through the real builder (test/layerDrawBudget)

/* Which currently-ON layers can answer a RASTER identify at a point (NEW-2)? Pure selector,
 * so both surfaces (the map finder's mousemove and the planner's canvas cursor) resolve the
 * same eligible set the same way, and a unit test can pin it.
 *
 * Three gates, all of them the caller's existing mechanisms rather than new ones:
 *   • the layer is ON (`overlays[k].on`) — never identify something the user turned off;
 *   • its service can honestly answer (`identifyCapable` — MapServer only, see rasterIdentify.js);
 *   • its health probe has not already declared it failed (`layerHealthy`) — we do not
 *     re-probe here; probeService remains the single source of truth on liveness. */
export function rasterIdentifyLayers(overlays, { layerHealthy = () => true, limit = 4 } = {}) {
  const out = [];
  for (const [k, cfg] of Object.entries(ALL_LAYERS)) {
    if (!(overlays && overlays[k] && overlays[k].on)) continue;
    if (!identifyCapable(cfg)) continue;
    if (!layerHealthy(k)) continue;
    out.push({ id: k, cfg });
    if (out.length >= limit) break;
  }
  return out;
}

/* Reconcile the live esri/vector layers on `map` with the `overlays` state. `refs`
 * is a plain object (id→layer) the caller owns across renders.
 *   onStatus(id, state, msg): "loading" | "loaded" | "empty" | "failed" | null(off)
 *   onError(cfg, msg): user-facing toast on any failure.
 * Image/feature layers are health-PROBED first (catches 200-with-error-body), and
 * nothing is added until the map has a real, non-zero size (kills the degenerate
 * zero-area export esri-leaflet fires before the map is ready). */
/* (B1092) WHICH on-map GIS feature is under this point?
 *
 * The gap this closes: the BKDD easement layer was made VECTOR precisely so a click could
 * report its recorded width and exhibit — but that click only ever worked on the map
 * finder. The planner's Leaflet backdrop sits inside a pointer-events:none box (its SVG
 * canvas owns every pointer event), so no Leaflet handler there can ever fire. This lets
 * the canvas ask the same question with a lat/lng it already computes for its coordinate
 * chip, and get the same answer the map finder's popover would give.
 *
 * Opt-in per layer (`cfg.canvasIdentify`), and ON layers only. The Counties & Cities members opt in
 * (NEW-1, 2026-11-05) and answer as ONE combined card; ISD polygons still do not (they blanket the view,
 * so every empty click would hit one and the card would become noise instead of an answer).
 *
 * `refs` is the same id→layer object syncOverlayLayers maintains. Returns [] when nothing
 * is under the point (or when a layer has no geometry in hand — a raster/fallback layer
 * honestly declines rather than guessing). */
export function identifyOverlaysAt(refs, overlays, at, { limit = 3 } = {}) {
  const out = [];
  for (const [k, cfg] of Object.entries(ALL_LAYERS)) {
    if (!cfg.canvasIdentify || !(overlays && overlays[k] && overlays[k].on)) continue;
    const lyr = refs && refs[k];
    if (!lyr || typeof lyr.identifyAt !== "function") continue;
    try {
      const hit = lyr.identifyAt(at);
      // NEW-1 (DeSoto PSC): several layers may answer with the SAME card (one click → all four utility providers); a shared `dedupeKey` keeps one.
      if (hit && !(hit.dedupeKey && out.some((o) => o.dedupeKey === hit.dedupeKey))) out.push({ id: k, layerLabel: cfg.label, ...hit, about: hit.about || layerAbout(k, cfg) });
    } catch (_) { /* one bad layer never breaks the identify */ }
    if (out.length >= limit + 4) break; // the merged Counties & Cities row may contribute up to three members, folded into ONE item below
  }
  return foldBoundaryItems(out).slice(0, limit);
}

/* NEW-1 — a ROLE-SPLIT raster layer's ref: two live export layers (one per band), presented
 * to everything upstream as one. Deliberately NOT an `L.LayerGroup`: layers.js must stay
 * Leaflet-free at module scope — its unit tests import it in a DOM-less Node environment, and a
 * static `import L from "leaflet"` here would break every one of them. The composite therefore
 * implements exactly what a ref is ever asked for: setOpacity, setWidth (a no-op here) and its
 * parts, which the release path tears down individually. `slots` is live — the proxy→direct
 * fallback replaces an entry in place, so the composite always points at the current layers. */
const rasterComposite = (slots) => ({
  __pfParts: slots,
  setOpacity(o) { slots.forEach((l) => { if (l && l.setOpacity) l.setOpacity(o); }); },
});

/* The opacity each live part of a layer ref is ACTUALLY drawn at (read-only; the e2e hooks on both hosts expose it so a spec can assert the
 * map's own layer, never just the panel's saved number). A composite lists every part; a plain layer lists one; no live layer → []. */
export function liveRefOpacities(ref) {
  const out = [];
  const visit = (l) => {
    if (!l || l === "pending") return;
    if (Array.isArray(l.__pfParts)) { l.__pfParts.forEach(visit); return; }
    const o = l.options && l.options.opacity;
    if (typeof o === "number") out.push(o);
  };
  visit(ref);
  return out;
}

/* B2528688 — how many features a live vector layer has PAINTED right now (read-only, null for a layer with no features to count — a raster). The e2e hooks on both
 * hosts expose it so a harness can assert "this row really drew N real features here" against ground truth asked separately, instead of inferring it from the DOM. */
export function liveRefFeatureCount(ref) {
  if (!ref || ref === "pending" || typeof ref.eachFeature !== "function") return null;
  let n = 0;
  try { ref.eachFeature(() => { n += 1; }); } catch (_e) { return null; }
  return n;
}

/* NEW-1 — per-surface memory of WHICH BAND each live layer was built into, so a "Show above
 * plan" flip can be detected and answered with a rebuild (Leaflet fixes a layer's pane at
 * construction — there is no `setPane`). A WeakMap keyed on the caller's own `refs` object:
 * scoped exactly like the refs it shadows, collected with them, and — unlike a key stashed on
 * `refs` itself — invisible to everything that iterates that map. */
/* NEW-2 — what we have LEARNED about each baked archive this session. An archive that has
 * already failed once must not be retried on every sync pass: the whole point of the fallback is
 * that the layer settles on live FEMA and stays there. Keyed by URL, so a plan switched from a
 * county with no archive to one with a good archive still gets the fast path. */
const FLOOD_ARCHIVE_STATE = new Map();
export const markFloodArchiveMissing = (url) => { if (url) FLOOD_ARCHIVE_STATE.set(url, "missing"); };
export const floodArchiveState = (url) => FLOOD_ARCHIVE_STATE.get(url) || "unknown";
/* Test seam — a fresh archive at the same URL must not inherit a previous run's verdict. */
export const resetFloodArchiveState = () => FLOOD_ARCHIVE_STATE.clear();

/* NEW-2 — which source paints the flood row for THIS plan. Pure decision (floodTiles.js) fed the
 * three facts it needs; everything about the fallback is a property of that function, which is
 * what makes it testable without unplugging a server. */
export function floodSourceFor(cfg, opts) {
  if (!cfg || !cfg.floodTiles) return null;
  const enabled = opts && opts.floodTiles != null ? !!opts.floodTiles : floodTilesEnabled();
  const decided = resolveFloodSource({ enabled, countyKey: opts && opts.countyKey, archiveState: "unknown" });
  if (decided.source !== "tiles") return decided;
  // Re-ask with what this session has learned about that specific archive.
  return resolveFloodSource({ enabled, countyKey: opts && opts.countyKey, archiveState: floodArchiveState(decided.archiveUrl) });
}

const LAYER_BANDS = new WeakMap();
const layerBands = (refs) => {
  let m = LAYER_BANDS.get(refs);
  if (!m) { m = {}; LAYER_BANDS.set(refs, m); }
  return m;
};

/* NEW-1 (B1933584) — the ONE way to actually tear down whatever an overlay ref holds. A
 * role-split layer's ref (`rasterComposite`, above) is a plain `{__pfParts, setOpacity}` object —
 * it is NOT a Leaflet layer, has no `_map`/`_currentImage`/`eachLayer` of its own, and
 * `tileLifecycle.releaseLayer(map, composite)` is a silent no-op on it: `map.removeLayer` returns
 * immediately (the composite was never itself added to `map._layers`), so the composite's two REAL
 * esri-leaflet layers stay fully attached to the map — still bound to `moveend`, still painting —
 * with nothing left anywhere that references them.
 *
 * `syncOverlayLayers`'s own toggle-off path always unwrapped `__pfParts` before this existed as a
 * named export (see the `release` helper below, which now just calls this). The bug this closes is
 * a SECOND caller that held one of these refs across its own surface's lifecycle and skipped that
 * unwrap: `MapFinder.jsx`'s "give memory back while the Map view is hidden" effect called
 * `tileLifecycle.releaseLayer` directly on `overlayRefs.current[key]`, so a role-split layer (FEMA,
 * BKDD's two role-split rows) switched ON, then hidden by a view switch, left its two real layers
 * silently attached forever — invisible while the map is genuinely `display:none`, but with their
 * `moveend`/`_update` wiring intact, so returning to the Map view and panning/zooming (crossing
 * FEMA's own street-level scale gate, for instance) paints them again with no tracked ref anywhere,
 * checkbox unchecked or not. Any caller that owns one of these refs across a lifecycle boundary of
 * its own — not just `syncOverlayLayers`'s internal toggle-off — must release it through here. */
export function releaseOverlayRef(map, lyr) {
  if (!lyr || lyr === "pending") return;
  if (lyr.__pfParts) lyr.__pfParts.forEach((p) => { if (p) releaseLayer(map, p); });
  else releaseLayer(map, lyr);
}

export function syncOverlayLayers(map, overlays, refs, opts = {}) {
  /* NEW-1 — panes come from the STACKING MODEL (lib/mapStack.js), not from a caller's
   * preference. `panes` names the host pane per band; a surface with no site elements (the
   * map finder) may point both bands at one pane and still gets lines above areas, because
   * the ORDER is the model's and only the hosting is the surface's. The legacy single
   * `pane`/`paneZ` pair is still honoured so nothing that hasn't been migrated breaks. */
  const { pane = "envpane", paneZ = 350, panes = null, onError, onStatus, admit } = opts;
  if (!map) return;
  // wait for a ready, non-zero-size map before adding raster layers
  if (!map._loaded) { map.whenReady(() => syncOverlayLayers(map, overlays, refs, opts)); return; }
  const sz = map.getSize ? map.getSize() : { x: 1, y: 1 };
  if (!sz.x || !sz.y) {
    if (!map.__overlayWait) {
      map.__overlayWait = true;
      const retry = () => { map.__overlayWait = false; map.off("resize", retry); syncOverlayLayers(map, overlays, refs, opts); };
      map.on("resize", retry);
    }
    return;
  }
  if (!map.getPane(pane)) map.createPane(pane).style.zIndex = paneZ;
  /* Both band panes must EXIST before any layer asks for one. A pane the host didn't
   * pre-create (the map finder, an unmigrated surface) is made here inside Leaflet's own
   * map pane, area below line — the model's order, on one surface. */
  const ensurePane = (name, z) => { if (name && !map.getPane(name)) map.createPane(name).style.zIndex = z; };
  if (panes) {
    ensurePane(panes.area || PANE_AREA, paneZ);
    ensurePane(panes.areaLabel || PANE_AREA_LABEL, paneZ + 10);
    ensurePane(panes.areaFront || PANE_AREA_FRONT, paneZ + 12);
    ensurePane(panes.areaFrontLabel || PANE_AREA_FRONT_LABEL, paneZ + 14);
    ensurePane(panes.line || PANE_LINE, paneZ + 20);
    ensurePane(panes.lineLabel || PANE_LINE_LABEL, paneZ + 30);
  }
  /* A layer's panes, straight off its declared role AND its per-layer "Show above plan" lift
   * (NEW-1). `panes` absent → every layer keeps the caller's single legacy pane (no behaviour
   * change for a surface not yet migrated). */
  const paneOf = (role, above, split) => (panes ? panesForLayer(role, panes, above, split) : { pane, labelPane: null });
  /* B685200 (NEW-1) — `state` defaults to "failed" (a live source that genuinely errored —
   * stays a loud red alert, unchanged) but a REGISTRY-DRIFT call site (the cfg declares a
   * vector/vectorLine/pipelineCorridor kind with no matching VECTOR_SOURCES row) passes
   * "unregistered" instead: this can never succeed on any retry, in any environment, for any
   * user, which is exactly what `layerVisibility` (layerZoomGate.js) now folds into the
   * dormant-blank treatment rather than the misleading default "drawing". */
  const fail = (k, cfg, msg, state = "failed") => { refs[k] = null; onStatus && onStatus(k, state, msg); onError && onError(cfg, msg); };
  /* NEW-1 — WHICH BAND each live layer was BUILT into. Leaflet fixes a layer's pane at
   * construction, so a "Show above plan" flip is a tear-down-and-re-add, not a property write,
   * and this is how the pass notices. Keyed on the caller's `refs` object in a WeakMap rather
   * than stamped onto `refs` itself: `refs` is the caller's own map of layer id → layer, and a
   * bookkeeping key living in it would show up in every iteration of it elsewhere. */
  const bands = layerBands(refs);
  /* ONE release path, used by BOTH the toggle-off branch and NEW-1's band rebuild.
   * NEW-6 — a real release, not just `map.removeLayer`. The vector half was already correct (780
   * of 782 SVG elements went), but the raster half released ZERO of its 51 tiles: esri-leaflet
   * keeps its painted image on the layer, and a request still in flight re-adds a fresh one on
   * resolve, so a toggled-off layer quietly put itself back. `releaseLayer` drops the raster DOM,
   * empties the tile cache, and tombstones the layer so a late resolve can't resurrect it.
   * A role-split layer is TWO live layers — release BOTH, or the band that isn't `refs[k]` keeps
   * its tiles and its in-flight request (the exact resurrection releaseLayer exists to stop).
   * A build still "pending" has no layer yet: clearing the slot IS its abort, because every async
   * branch re-checks `refs[k] === "pending"` before it adds. */
  const release = (k, lyr) => {
    releaseOverlayRef(map, lyr);
    refs[k] = null;
    delete bands[k];
    onStatus && onStatus(k, null);
  };

  Object.entries(ALL_LAYERS).forEach(([k, cfg]) => {
    const st = overlays[k];
    if (!st) return;
    const above = !!st.above && configCanLift(cfg);
    /* NEW-1 — the lift flipped under a LIVE layer: release it here and let the very same pass
     * re-add it into the other band, so the layer never blinks out for a frame in between. */
    const wantBand = panes ? bandKey(cfg, panes, above) : "legacy";
    if (st.on && refs[k] && bands[k] !== undefined && bands[k] !== wantBand) release(k, refs[k]);
    const cur = refs[k];
    if (st.on && !cur) bands[k] = wantBand; // recorded at the START of the add, so an in-flight build is attributed to the band it is building into
    else if (!st.on) delete bands[k];
    // Every non-split layer renders in exactly one band; a split one (mapStack's ROLE SPLIT)
    // is handled inside the raster branch, one request per role.
    const cfgRoles = rolesOf(cfg);
    const primary = paneOf(cfgRoles.length ? cfgRoles[cfgRoles.length - 1].role : "area", above, isRoleSplit(cfg));
    const lyrPane = primary.pane, lyrLabelPane = primary.labelPane;
    // NEW-3 — `admit` lets the caller stage which layers may START loading on this pass, so
    // the first paint isn't gated behind a fan-out of hundreds of GIS requests. It gates only
    // the ADD path: a layer turned OFF is still torn down immediately, and a live layer still
    // gets its opacity/width updates, whatever the gate says.
    if (st.on && !cur && typeof admit === "function" && !admit(k, cfg)) return;
    if (st.on && !cur) {
      refs[k] = "pending";
      onStatus && onStatus(k, "loading");
      const report = (s, msg, extra) => onStatus && onStatus(k, s, msg, extra); // extra carries data-age {ts,stale} for B75
      const evidenceOpts = { pane: lyrPane, interactive: !!opts.identifyOk };
      if (cfg.kind === "overpass") {
        const lyr = overpassLayer(cfg.query, report, evidenceOpts);
        lyr.setOpacity(st.opacity); lyr.addTo(map); refs[k] = lyr;
      } else if (cfg.kind === "sdaBedrock") {
        const lyr = bedrockLayer(report, evidenceOpts);
        lyr.setOpacity(st.opacity); lyr.addTo(map); refs[k] = lyr;
      } else if (cfg.kind === "mapillary") {
        // B308: served via the same-origin /api/mapillary proxy (token held server-side),
        // so the layer loads for every visitor with NO per-user token. mapillaryLayer
        // reports a quiet "unconfigured" (gray) only if the proxy itself has no server
        // token (e.g. a preview deploy) — never a hard failure, never an error toast.
        const lyr = mapillaryLayer(report, evidenceOpts);
        lyr.setOpacity(st.opacity); lyr.addTo(map); refs[k] = lyr;
      } else if (cfg.kind === "contours" || cfg.kind === "flowdir") {
        // Client-generated terrain layers (B704/B705): view-driven layerGroups that
        // fetch the raw DEM grid themselves (shared tile + worker — toggling both
        // costs ONE fetch). No health probe — the pipeline self-reports through
        // `report`, with proxy→direct fallback inside. Plain vector groups, so the
        // layerGroup constraint on esri RASTER layers doesn't apply.
        // B1095 — the pipeline (demGrid + contours + the worker glue) is imported HERE, the
        // first time a terrain layer is actually switched on, instead of riding the boot
        // bundle. `refs[k]` is already "pending"; if the user toggles back off while the
        // chunk is in flight that slot is cleared, and this resolve must not resurrect the
        // layer (the releaseLayer discipline). A failed import fails LOUDLY, like a probe.
        loadTerrain().then(({ contourLayer, flowLayer }) => {
          if (refs[k] !== "pending" || !overlays[k] || !overlays[k].on) return;
          const tOpts = { pane: lyrPane, labelPane: lyrLabelPane, interval: { get: getContourInterval, subscribe: subscribeContourInterval } };
          const lyr = cfg.kind === "contours" ? contourLayer(cfg, report, tOpts) : flowLayer(cfg, report, tOpts);
          lyr.setOpacity(st.opacity); lyr.addTo(map); refs[k] = lyr;
        }, (e) => { if (refs[k] === "pending") fail(k, cfg, `${cfg.label}: ${(e && e.message) || "terrain module failed to load"}`); });
      } else if (cfg.floodTiles && (floodSourceFor(cfg, opts) || {}).source === "tiles") {
        /* NEW-2 — BAKED FLOOD TILES. The archive is a static file on this same origin, so this
         * path has no agency in it at all: no probe, no export, no 20 s timeout.
         *
         * ⛔ THE FALLBACK IS THE LOAD-BEARING PART OF THIS BRANCH. Adding tiles must never be
         * able to make flood data disappear, so EVERY way this can fail — the chunk not
         * loading, the archive 404ing, a header that will not parse — ends in the SAME place:
         * mark the archive missing (so no later pass retries it), tear the slot down, and
         * re-enter this function, which then takes the raster branch below exactly as it does
         * today. `admit` is dropped on the re-entry because that gate exists to stage the FIRST
         * paint; a layer that has already been admitted and then lost its source must be
         * allowed to rebuild immediately, not wait for another staging tick that may never come. */
        const archiveUrl = floodSourceFor(cfg, opts).archiveUrl;
        const toLive = (msg) => {
          markFloodArchiveMissing(archiveUrl);
          if (refs[k] && refs[k] !== "pending") release(k, refs[k]); else refs[k] = null;
          onStatus && onStatus(k, "loading", msg || null);
          syncOverlayLayers(map, overlays, refs, { ...opts, admit: null });
        };
        import("./floodTileLayer.js").then(({ floodPmtilesLayer }) => {
          if (refs[k] !== "pending" || !overlays[k] || !overlays[k].on) return; // toggled off mid-import
          if (!map || !map._loaded) { refs[k] = null; return; }
          const lyr = floodPmtilesLayer({
            url: archiveUrl, opacity: st.opacity, pane: lyrPane, report,
            onFallback: (msg) => { if (refs[k] === lyr) toLive(msg); },
          });
          lyr.addTo(map); refs[k] = lyr;
        }, () => { if (refs[k] === "pending") toLive("flood tiles: renderer failed to load"); });
      } else if (cfg.kind === "vector") {
        // Cached boundary layer (B694): paints the last-good copy from the browser
        // cache instantly, refreshes in the background, and carries hover/click
        // identify + zoom-gated name labels (B695). No health probe — the pull
        // self-reports, and a hard failure engages the injected LIVE fallback (the
        // previous esri-leaflet path, with its retry/backoff) so nothing blanks.
        const lyr = cachedVectorLayer(k, cfg, st.opacity, lyrPane, onStatus, {
          interactive: !!opts.identifyOk,
          identifyOk: opts.identifyOk,
          labelPane: lyrLabelPane, // a layer's name labels ride in its own band (mapStack)
          // NEW-1 (DFW ETJ) — a multi-service layer has no single service to fall back to; a row that
          // says so (`noLiveFallback`) reports FAILED instead of repainting one publisher's slice.
          buildFallback: cfg.noLiveFallback ? null : () => {
            const fb = buildFeatureLayer(cfg, st.opacity, lyrPane, { interactive: !!opts.identifyOk, identifyOk: opts.identifyOk, about: layerAbout(k, cfg), id: k });
            // esri-leaflet FeatureLayers have no setOpacity (raster-only) — same
            // flat-style shim the primary esriFeature branch installs below, so the
            // panel's opacity slider keeps working after a fallback engagement.
            fb.setOpacity = (oo) => { try { fb.setStyle({ opacity: oo }); } catch (_) {} };
            attachFeatureRetry(fb, k, cfg, onStatus);
            // "loading", not "loaded" — the fallback was engaged BECAUSE a pull just
            // failed; its own load/requesterror events settle the dot honestly.
            onStatus && onStatus(k, "loading");
            return fb;
          },
        });
        if (lyr) { lyr.addTo(map); refs[k] = lyr; }
        else fail(k, cfg, `${cfg.label}: no vector source registered`, "unregistered"); // registry drift — loud, never a silent no-op (B685200: an owner-set contract — do not reroute)
      } else if (cfg.kind === "vectorLine") {
        // Cached pipeline vector layer (B751): crisp commodity-colored polylines when zoomed in,
        // the agency /export raster (imageFallback) when zoomed far out — switch re-evaluated per
        // moveend. No health probe (the pull self-reports); the raster fallback is built here so
        // vectorOverlay.js stays esri-free.
        const lyr = cachedPipelineLayer(k, cfg, st.opacity, lyrPane, onStatus, {
          interactive: !!opts.identifyOk,
          identifyOk: opts.identifyOk,
          // The far-out raster: a direct-to-agency dynamicMapLayer from imageFallback. Direct
          // (not proxied) keeps this rare fallback simple + always-rendering via a CORS-exempt
          // <img> — the proxy caching win isn't worth a swap dance inside a child layerGroup.
          buildRaster: () => {
            const fb = cfg.imageFallback || {};
            return guardRasterErrors(EL.dynamicMapLayer(dynamicLayerOptions({ url: fb.url, layers: fb.layers }, st.opacity, lyrPane, { proxy: false })));
          },
        });
        if (lyr) { lyr.addTo(map); refs[k] = lyr; }
        else fail(k, cfg, `${cfg.label}: no vector source registered`, "unregistered");
      } else if (cfg.kind === "pipelineCorridor") {
        // Cached easement-corridor bands (B752): buffer the SAME pipeline geometry (shared cache),
        // drawn beneath the centerlines. Vector-only; carries an editable corridor width.
        const lyr = cachedCorridorLayer(k, cfg, st.opacity, lyrPane, onStatus, { widthFt: st.widthFt });
        if (lyr) { lyr.addTo(map); refs[k] = lyr; }
        else fail(k, cfg, `${cfg.label}: no pipeline source registered`, "unregistered");
      } else {
        // image / feature service — probe health first
        probeService(cfg.url, cfg).then(({ ok, error, unreachable }) => {
          if (refs[k] !== "pending") return; // toggled off while probing
          // A service that RESPONDED with an error truly failed → drop it. But if we
          // merely couldn't reach it to check (CORS/network → `unreachable`), add the
          // layer anyway: the f=image export renders via a CORS-exempt <img>, and a
          // genuinely-down service still surfaces through the layer's own requesterror.
          if (!ok && !unreachable) return fail(k, cfg, `${cfg.label}: ${error}`);
          if (!map || !map._loaded) { refs[k] = null; return; } // map torn down mid-probe — don't addTo a dead map (B55)
          let lyr;
          if (cfg.kind === "esriFeature") {
            lyr = buildFeatureLayer(cfg, st.opacity, lyrPane, { interactive: !!opts.identifyOk, identifyOk: opts.identifyOk, labelPane: lyrLabelPane, about: layerAbout(k, cfg), id: k });
            // A per-feature-styled layer (road authority) must re-derive its WHOLE style on an
            // opacity change — re-applying the style function (not a flat {opacity}) so the
            // per-maintainer colors survive AND newly fetched tiles keep them. A flat-styled
            // layer just merges the new opacity.
            // NEW-1: the flat shim is now GEOMETRY-AWARE. A flat `{opacity}` dims a polyline's
            // stroke but leaves a point's FILL at full strength, so a dimmed substation stayed
            // solid while its neighbours faded. setStyle accepts a per-feature function
            // (esri-leaflet resolves it against each feature), so points re-derive their whole
            // disc symbology and everything else keeps the stroke-only behaviour.
            lyr.setOpacity = typeof cfg.styleFn === "function"
              ? (oo) => { try { const sf = (f) => cfg.styleFn(f && f.properties, oo); lyr._originalStyle = sf; lyr.setStyle(sf); } catch (_) {} }
              : (oo) => { try { const sf = (f) => (isPointFeature(f) ? pointSymbolOptions(cfg, oo, f && f.properties) : featureBaseStyle(cfg, oo)); lyr._originalStyle = sf; lyr.setStyle(sf); } catch (_) {} }; // _originalStyle too: esri-leaflet's resetFeatureStyle (run for every re-delivered feature) restores THAT, so without it a re-delivered point went hollow (featureBaseStyle's fill 0) and a re-delivered feature snapped back to the opacity the layer was built with (B2452976 review pass 4)
            // FeatureServer GeoJSON queries get retry/backoff (NEW-5/B287): esri-leaflet
            // won't retry its own request, so a transient 5xx/blip on City ETJ or County
            // boundaries would otherwise drop the layer on a single hiccup.
            attachFeatureRetry(lyr, k, cfg, onStatus);
            if (lyr.setOpacity) lyr.setOpacity(st.opacity);
            lyr.addTo(map); refs[k] = lyr;
            // NEW-2 (B323424 ×2) — "loading", not "loaded": the query esri-leaflet just kicked
            // off hasn't answered yet, so reporting "loaded" here is a claim about data we don't
            // have. `attachFeatureRetry`'s own "load"/"requesterror" listeners (registered above,
            // before this addTo) settle the dot honestly once the fetch actually completes —
            // "loaded" with real features, "empty" with a genuine zero-feature answer, or
            // "failed" if it never comes back. Same principle already applied to the raster
            // fallback branch a few lines below this one.
            onStatus && onStatus(k, "loading");
          } else {
            // Raster export-image layer (FEMA/wetlands/utilities). Route it through the B445
            // cache proxy by default; build a direct-to-agency layer as the fallback.
            //
            // NEW-1 — ROLE-SPLIT. A service that publishes BOTH fills and strokes (FEMA: zone
            // polygons + boundary lines; BKDD: sub-watersheds + streams/BFE) is ONE panel row but
            // TWO export requests, strokes over fill, both in the fill's band (mapStack: one layer is
            // never half over the plan). A single-role layer takes exactly the path it always did
            // — `parts` has one entry and no composite is built.
            const useProxy = gisProxyEnabled();
            const parts = cfgRoles.length ? cfgRoles : [{ role: "area", layers: cfg.layers ?? null }];
            const slots = []; // one live layer per role; the proxy→direct swap replaces in place
            const partOf = (part) => (part.layers == null || part.layers === cfg.layers ? cfg : { ...cfg, layers: part.layers });
            const buildRaster = (part, proxy) => {
              const pc = partOf(part), pp = paneOf(part.role, above, isRoleSplit(cfg)).pane;
              return cfg.kind === "esriImage"
                ? guardRasterErrors(EL.imageMapLayer(imageLayerOptions(pc, st.opacity, pp, { proxy })))
                : guardRasterErrors(EL.dynamicMapLayer(dynamicLayerOptions(pc, st.opacity, pp, { proxy })));
            };
            // Honest status wiring (NEW-3/B790): status starts at "loading" and settles ONLY on the
            // real 'load' event; a stall watchdog flips it to amber "slow" if the export never lands
            // (a degraded agency fires no error), and a real error → "failed". The status machine
            // is the pure wireRasterStatus (layerRequest.js); the leaflet-specific proxy→direct swap
            // stays here as onProxyFallback.
            const wireRaster = (l, proxy, i) => {
              wireRasterStatus(l, {
                k, label: cfg.label, proxy,
                onStatus: (id, s, msg) => onStatus && onStatus(id, s, msg),
                reportAge: () => reportCacheAge(l, k, onStatus),
                // A split layer's ref is the composite, so "am I still the live layer?" is asked
                // of this ROLE's slot — never of refs[k], which is never the part itself.
                isActive: () => slots[i] === l && (refs[k] === l || (refs[k] && refs[k].__pfParts === slots)),
                // B1079 — a registry row may set its own stall window. BKDD's cold ArcGIS
                // Server spin-up runs 16.5–18.3 s; at the shared 15 s default the row would go
                // amber on every first visit to a perfectly healthy source.
                stallMs: cfg.stallMs ?? RASTER_STALL_MS,
                onProxyFallback: () => {
                  try { map.removeLayer(l); } catch (_) {}
                  const direct = buildRaster(parts[i], false);
                  slots[i] = direct;
                  wireRaster(direct, false, i);
                  if (direct.setOpacity) direct.setOpacity(st.opacity);
                  // "loading", not an optimistic "loaded": the direct layer's own load / requesterror /
                  // stall-watchdog settles the honest status (no more false blue on add).
                  direct.addTo(map);
                  if (refs[k] === l) refs[k] = direct; // single-role: the ref IS the layer
                  onStatus && onStatus(k, "loading");
                },
              });
            };
            parts.forEach((part, i) => {
              const l = buildRaster(part, useProxy);
              slots[i] = l;
              wireRaster(l, useProxy, i);
              if (l.setOpacity) l.setOpacity(st.opacity);
              l.addTo(map);
            });
            // Report "loading" (NOT an optimistic "loaded"): the real 'load' event flips the row to
            // "loaded", and the stall watchdog flips it to honest "slow" if the export never lands —
            // the fix for the "blue as if it's working over a blank map" bug (NEW-3/B790).
            refs[k] = slots.length > 1 ? rasterComposite(slots) : slots[0];
            lyr = refs[k];
            onStatus && onStatus(k, "loading");
          }
        }).catch((e) => { if (refs[k] === "pending") fail(k, cfg, `${cfg.label}: ${(e && e.message) || "probe failed"}`); }); // don't leak an unhandled rejection (B55)
      }
    } else if (!st.on && cur) {
      release(k, cur); // see the `release` helper above for what a real teardown has to do
    } else if (cur && cur !== "pending") {
      if (cur.setOpacity) cur.setOpacity(st.opacity);
      // B752: push a live corridor-width change (inline stepper) to the layer — re-buffers the
      // cached geometry, no re-fetch. Only the corridor layer implements setWidth.
      if (cur.setWidth && st.widthFt != null) cur.setWidth(st.widthFt);
    }
  });
}
