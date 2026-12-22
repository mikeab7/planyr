import { Fragment, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isPlausibleSiteLocation, OFF_MAP_START_MESSAGE } from "./lib/placementSanity.js";
import { useMapFileDrop } from "./lib/useMapFileDrop.js";
import { useMapFocusRequests } from "./lib/useMapFocusRequests.js";
import { useMyTeams } from "./lib/useMyTeams.js";
import { useMapEscapeKeys } from "./lib/useMapEscapeKeys.js";
import { useCalibrationMarkers } from "./lib/useCalibrationMarkers.js";
import { gestureJustEnded } from "./lib/handleGestureClock.js";
import { validateName, announceNameNotice } from "../../shared/names/nameCore.js";
import L from "leaflet";
import { installLeafletPopupRelease } from "../../shared/basemaps/leafletPopupRelease.js";
import "leaflet/dist/leaflet.css";
import { COUNTIES, COUNTIES_MAP, stackRuleForCounty, candidateCountiesForPoint, lineNeighbourKeysForPoint, silentServerPhrase, sourceDisplayName, countyForView, countyKeyForName, countyKeyForNameLoaded, onParcelTablesLoaded, STATEWIDE_KEYS, SNAPSHOT_COUNTIES, isStatewideLayerUrl, trimLayerUrl, loadCountyPolygons, countyIdentity, ensureCountyGeometryAt, countyBboxIntersectsView, displaySourcesForView, statewideKeysForState, statewideBackupScope, displayFloorForView, displayMinZoomOf } from "./lib/counties.js";
import { useParcelTablesVersion } from "./lib/useParcelTablesVersion.js";
import { parcelGapNotice } from "./lib/parcelGaps.js";
import { installCompactAttribution } from "../../shared/map/compactAttribution.js";
import { WIDE_ABS_MIN_ZOOM } from "./lib/parcelWideRequest.js";
import ParcelRequestLink from "./components/ParcelRequestLink.jsx";
import { wideSupportedForUrl } from "./lib/parcelWideRequest.js";
import { selectParcelsHintFor, SELECT_MIN_ZOOM } from "./lib/selectParcelsHint.js";
import { wideViewReady } from "./lib/parcelAreaFieldsLazy.js";
import { landingView, milesBetween, CLUSTER_RADIUS_MI, locatedPoints } from "./lib/landingView.js";
import { decideTargetOf, escapeClearsDecideBar, escapeLeavesSelectMode, orderVerbs, verbLabel } from "./lib/decideBar.js";
import { drawClickAction, finishBlocker, drawnSelectionRecord, selectionSummary, drawStatusText, drawTipText, drawTooFarOut, DRAW_ZOOM_NOTE, drawKeyAction, isDrawnRecord, parcelOutlinesWanted, readShowParcels, writeShowParcels } from "./lib/mapDrawBoundary.js";
import { addLocateControl } from "../../shared/map/locateControl.js";
import { ensureSnapshot, getSnapshot, snapshotVintage, onSnapshotChange, snapshotHitAt as snapshotHitAtLib, preferSnapshotForDisplay } from "./lib/parcelSnapshot.js";
import { recordSourceResult, filterHealthyCandidates, isSourceOpen, isStatewideBackup, suppressRedundantStatewide } from "./lib/sourceHealth.js";
import { syncOverlayLayers, liveRefOpacities, liveRefFeatureCount, withTileRetry, ALL_LAYERS, probeService, releaseOverlayRef } from "./lib/layers.js";
import { isDiagArmed } from "./lib/diagArm.js";
import { PANE_AREA, PANE_LINE, PANE_AREA_LABEL, PANE_LINE_LABEL } from "./lib/mapStack.js";
import { tileCacheLimit } from "./lib/tileBudget.js";
import { boundTileCache, capTileCache, armBlankTileHeal, throttleTilePruning } from "./lib/tileLifecycle.js";
import { reportClientEvent } from "../../shared/telemetry/clientErrors.js";
import { watchForStrayLabels } from "./lib/strayLabelProbe.js";
import { BASEMAPS, FINDER_BASEMAP_CHOICES, ROAD_NAMES_TILES, SITE_PLAN_BASEMAP, IMAGERY_GRADE, densityTileOptions, siteStack } from "../../shared/basemaps/basemaps.js";
import { withPlaceholderFallback } from "../../shared/basemaps/placeholderFallback.js";
// B427410 (×2) — the ONE gate for the "Road names" overlay below, shared with LayerPanel's
// dormant note so the map's opacity switch and the panel's explanation can't disagree.
// B427411 — the ONE corner-radius scale. Never a bare number at a call site: eight of them
// disagreed visibly in this file alone before it existed.
import { RADIUS, nestedIn } from "../../shared/ui/radius.js";
// B649136 — the control-height / type-scale siblings of RADIUS (B809906), used by MAP_CORNER_CHIP_STYLE below.
import { CONTROL_H, FONT_SIZE, SPACE } from "../../shared/ui/designTokens.js";
// NEW-1 (map-view locked-geometry conversion, B989104-B989106 follow-up) — `Button` is the base
// every nested search-bar action button now renders through — see NESTED_ACTION_SIZE below for
// why its own RADIUS.control is deliberately overridden at every call site. (The collapsed
// "Imagery & layers" corner chip is NOT rehomed onto `MenuTrigger` — measured, its own
// MAP_CORNER_CHIP_STYLE is already byte-for-byte SIZE.md; see that constant's own note.)
import { Button } from "../../shared/ui/controls.jsx";
import { NO_AUTOFILL } from "../../shared/ui/noAutofill.js";
import { prefetchExtents, computeCoverage, boundsFromLeaflet, getNearbyRadiusMiles, subscribeRelevance } from "./lib/coverage.js";
/* LAZY (B1064 tranche c). Converted in the same commit as SitePlanner.jsx's copy — see that
 * file's header comment. On THIS host the card defaults OPEN on desktop (`layersPanelOpen`'s
 * initial state below), and `SitePlannerApp` keeps BOTH the map and the plan mode mounted at
 * once (the hidden one stays alive so switching back doesn't rebuild its Leaflet map) — so an
 * un-gated render here would fetch this chunk on EVERY boot, including a returning user who
 * lands straight in the planner and never looks at the map. The render site below therefore
 * gates on `visible` in addition to `layersPanelOpen`: the chunk loads once this mode is
 * actually the one on screen, not merely mounted. The outer card (width/padding) is owned by
 * the wrapping `<div>` at the render site, not by this component, so the box itself never
 * resizes when the chunk arrives. */
const MapNoteEditor = lazy(() => import("../../shared/mapNotes/components/MapNoteEditor.jsx"));
const LayerPanel = lazy(() => import("./components/LayerPanel.jsx"));
// B831777 (NEW-2) — the Comps tab's content. Loaded on demand, same reasoning as LayerPanel
// above: it renders inside the left rail, not on the map's own critical path.
const CompsPanel = lazy(() => import("../../shared/comps/components/CompsPanel.jsx"));
const SitePlansSection = lazy(() => import("../../shared/sitePlans/components/SitePlansSection.jsx"));
import LazyPanel from "./components/LazyPanel.jsx";
import { siteState } from "./lib/siteRegion.js";
// NEW-3 — the ONE map-overlay stacking model. Leaflet fixes its own control containers at
// z-index 1000; these panels sat at 1000 too, so whether the zoom buttons and the scale bar
// covered them came down to document order. An open panel now outranks map chrome outright.
import { MAP_CHROME_Z, panelMaxHeight, sitesRailMaxHeight, ZOOM_CONTROL_CLEARANCE_PX, MAP_OVERLAY_TOP_PX, MAP_OVERLAY_CHIP_H_PX, MAP_OVERLAY_BAR_H_PX } from "./lib/mapChromeStack.js";
import { registerChromeDock } from "../../shared/ui/chromeDock.js";
import { cornerClearanceFromBottom } from "../../shared/ui/cornerClearance.js";
// B848496 — site-plan overlays (upload a site plan, place it on the map, pin comps to it).
import { useSitePlanOverlayLayers } from "./lib/useSitePlanOverlayLayers.js";
import { calibrationAfterClick, calibrationUndo, calibrationPrompt } from "../../shared/sitePlans/lib/overlayCalibration.js";
import { latLonToImagePoint, suggestFtPerPx, feetBetween } from "../../shared/overlay/overlayPlacement.js";
import { overlayPlaced } from "../../shared/sitePlans/lib/sitePlanOverlays.js";
// Reused (never a new raw hex literal) for text on the fixed COMP_ACCENT blue below — that
// accent doesn't change with theme, so the LIGHT palette's on-accent value is correct in both.
import { PALETTES } from "../../shared/theme/palette.js";
import PlaceSearchField from "./components/PlaceSearchField.jsx";
import { useGroundElevation } from "./components/useGroundElevation.js";
import CursorChip from "./components/CursorChip.jsx";
import { contourHover } from "./lib/terrainLazy.js";
import { attachRasterIdentifyLazy } from "./lib/rasterIdentifyLazy.js";
import { NUM_FONT, TABULAR_NUMS } from "../../shared/theme/typography.js";
import { isTextControl, PICKER_TAGS } from "../../shared/keyboard/keyScope.js";
import ContextMenu from "../../shared/ui/ContextMenu.jsx";
import { startClickAck } from "../../shared/ui/clickAck.js";
import AnchoredMenu from "../../shared/ui/AnchoredMenu.jsx";
import FloatingNotice, { useNoticeAnchor } from "../../shared/ui/FloatingNotice.jsx";
import NoticeCard, { HintPill } from "../../shared/ui/NoticeCard.jsx";
import { ToastHost, useToasts, useToast } from "../../shared/ui/Toast.jsx";
import { useLayerHiddenToast } from "./lib/useLayerHiddenToast.js";
// NEW-1 (Imagery & Layers) — what the MAP draws: the saved overlays minus Hide Layers (session-only) minus rows that cannot serve where the map is looking.
import { useDrawnOverlays } from "./lib/useDrawnOverlays.js";
import { GATE_CLEARANCE } from "./lib/layerZoomGate.js";
import { menuPanelStyle, MenuItem } from "../../shared/ui/controls.jsx";
// NEW-1 (B1892544, 2026-09-24) — the "Record info" dropdown's three row icons — see that item's
// note in icons.jsx for why each shape was picked.
import { CompIcon, SitePlanIcon, NoteIcon, SupplyIcon } from "./components/icons.jsx";
import { togglePinnedIds, isProjectPinned } from "../../shared/ui/projectMenuModel.js";
import { deleteProjectWithNotes } from "../../shared/projects/projectNotesMove.js";
import {
  resolveLayerUrl,
  outerRingsLngLat,
  geoJsonToEsriFeature,
  lngLatRingToFeet,
  feetToLatLng,
  aerialPlacement,
  humanizeError,
} from "./lib/arcgis.js";
import { elStyle, elToRingFeet, byZ } from "./lib/planStyle.js";
import { bumpOutPaintPlan } from "./lib/buildingOutline.js";
import { STATUSES, STATUS_META, statusOf, roleOf } from "./lib/siteModel.js";
import { countyAtPoint } from "./lib/jurisdiction.js";
import { findAttr, siteNameFromParcel, tidyAddressLabel } from "./lib/appraisal.js";
import { idAttrFor, situsFor } from "./lib/parcelQuery.js";
import { looksLikeTnParcelId } from "./lib/tnParcelId.js";
import { looksLikeParcelNumber } from "./lib/parcelNumberShape.js";
/* LAZY (B1064 tranche). The address-search parcel card renders only AFTER a search resolves a
 * lot — an inherently async moment, so there is nothing on screen for its chunk to hold up and
 * no layout to reserve (the card is absolutely positioned over the map, which is also why the
 * fallback here is `null` rather than a height-reserving placeholder). `PanelErrorBoundary`
 * still contains a chunk that fails to load, per LOUD-FAILURE. */
const ParcelInfoCard = lazy(() => import("./components/ParcelInfoCard.jsx"));
import { PanelErrorBoundary } from "./components/LazyPanel.jsx";
import { makeParcelDisplayLayer, makeSnapshotLayer, parcelDisplayIsImageOnly, PARCEL_MINZOOM, ADD_CURSOR, REMOVE_CURSOR } from "./lib/parcelDisplay.js";
import { setMapCursor, installPlannerCursorStyle } from "./lib/plannerCursors.js";
import { parcelNoticeMayRaise, isLiveDisplayLayer, countyOutageMessage } from "./lib/parcelOutageGate.js";
import { watchSlow, stillLookingMessage } from "./lib/slowSource.js"; // NEW-1 (2026-10-22) — one "still looking" + retry rule for a slow parcel server
import { fallbackSpecsFor, fallbackCandidates, fallbackNoticeText, fallbackUncoveredText, stateLayerCoversCounty } from "./lib/parcelFallbacks.js"; // NEW-2 (2026-10-28) — the county did not answer: its state's layer (when it holds the county), then a town layer
import { identifyWithLineFallback } from "./lib/identifyWithFallback.js"; // NEW-1 (Memphis line band) — primary → retry → the county across the line // NEW-1 — one rule for "may a parcel banner be raised right now"
import { layerInDrawRange } from "./lib/parcelDisplayZoom.js"; // V1475200 — the hang-guard may only arm while a layer is inside the zoom range it can draw in
import { siteBoundaryInfo, siteDrawParcels } from "./lib/siteBoundary.js";
import { skipWhileHidden } from "./lib/hiddenRenderGate.js";
import { siteAnchorLatLon } from "./lib/siteAnchor.js";
import { pinStacks, pinStacksSig, pinPlacement, placedAnchor, pinStackHtml, isStackBadgePress } from "./lib/pinCluster.js";
// B1923744 — the pure zoom-gate/filter/reproject-outcome half of "draw the record's own active
// parcel boundary alongside the pin at close zoom" (see the render site below for the Leaflet half).
import { showActiveParcelAt, activeDrawParcels, reprojectParcelRing, PARCEL_ZOOM } from "./lib/activeParcelBoundary.js";
import { anchorDisplayLatLon, anchorOutlineLatLngs } from "./lib/shapeCenter.js";
import { geocodeAddress, reverseGeocodeLatLon } from "./lib/geocode.js";
import { compAnchorFromSelection, parcelAnchorFromSelection } from "./lib/compParcelAnchor.js";
import { statusToken } from "../../shared/ui/statusTokens.js";
/* The project menu is the ONE shared component (rows in projectMenuModel.js) and is needed only once someone opens it, so it is its own chunk — never on a plain Site load (bundle.siteRouteAllowlist). */
const ProjectMenu = lazy(() => import("../../shared/ui/ProjectMenu.jsx"));
import { sharedWithDisplay } from "./lib/sharedWithTeam.js";
import { lastEditedLabel } from "./lib/siteRecency.js";
// B855952/B855953/B855954 (NEW-1/NEW-2/NEW-3) — the Sites panel's cross-device arrangement (group
// order, collapse state, pinned sites, row sort) lives in the SAME account-scope store Standards'
// "Save for all projects" uses (see lib/userPrefs.js's `sitesPanel` header) — never a new mechanism.
import { updateUserPrefs, getPrefsSnapshot, subscribePrefs, setSitesPanelPref } from "./lib/userPrefs.js";
import { adminBoundariesVisible, attachAdminBoundaries } from "./lib/adminBoundaryGate.js";
import { attachPlaceNames } from "./lib/placeNamesGate.js";
import { cityNamesEffective, countiesCitiesOn } from "./lib/placeNamesSuppress.js";
import { setStateLineEmphasis } from "./lib/adminBoundaryGate.js";
import { compHeadline } from "../../shared/comps/lib/comps.js";
import { loadCompsRatePeriod } from "../../shared/comps/lib/compsRatePeriodPrefs.js";
import { compMarkerSvg, compMarkerSize, compMarkerColor, compSelectedRingHtml, PIN_LEGEND } from "../../shared/comps/lib/compMarkerIcon.js";
import CompPinGlyph from "../../shared/comps/components/CompPinGlyph.jsx";
import { drawnCompsFor, compJumpNote, compJumpZoom, COMP_JUMP_NOTE_TEXT } from "../../shared/comps/lib/compMapJump.js";
import { BinBackRow } from "../../shared/ui/menuBin.jsx";
// B1372144 (map notes) — a note is a comp's ANCHOR with a note's payload. It reuses this file's
// existing ground-first plumbing wholesale (the dropped pin, the parcel selection, the decide bar)
// and adds only its own marker, editor and layer. It is NOT the Notes WORKSPACE
// (src/workspaces/notes) — see shared/mapNotes/db/map_notes.sql's header for why that split holds.
import { mapNoteMarkerSvg, mapNoteMarkerSize, NOTE_MARKER_COLOR } from "../../shared/mapNotes/lib/mapNoteMarkerIcon.js";
import { noteTargetLabel, selectionLabel, composerBox, panToFitRect, keyboardInset } from "../../shared/mapNotes/lib/noteTarget.js";
import { sitePinSvg, pinHitBox, pinHtml, PIN_KEYLINE_R } from "../../shared/mapNotes/lib/mapPinSymbol.js";
import { emptyMapNote, mapNoteTooltip, notesByOverlayId } from "../../shared/mapNotes/lib/mapNotes.js";
import { fetchAllMapNotes, insertMapNote, updateMapNote, deleteMapNote } from "../../shared/mapNotes/lib/mapNotesStore.js";
// B834580 — the SAME time-sliced-paint primitive B802400 round 5 built for the contour layer
// (terrainLayers.js). REUSED, not reimplemented: this module owns only the pure "where to split a
// list of paint ops so no batch exceeds budget" decision; the scheduling policy (a MessageChannel
// macrotask, see scheduleSaveSitesFrame below) is caller glue, same as terrainLayers.js's own.
import { runBudgeted, PAINT_FRAME_BUDGET_MS } from "./lib/paintSchedule.js";
import { parcelKey as parcelKeyOf } from "./lib/parcelIdentity.js";
import { stackNote } from "./lib/parcelStack.js";
import { FREE_ZOOM_OPTIONS, attachFreeWheelZoom } from "../../shared/map/freePinchZoom.js";
import { holdNewZoomLevels } from "../../shared/map/steadyZoomLevels.js";
import { lockstepZoomAnimation } from "../../shared/map/lockstepZoom.js";
import { SQFT_PER_ACRE } from "../../shared/units/areaUnits.js";
import { ringArea } from "./lib/ringMath.js";
// B2671375 — a closed Leaflet popup must not keep eating Escape (see leafletPopupRelease.js).
installLeafletPopupRelease(L);

// Theme tokens (var(--…)) — MapFinder is DOM/inline-style only, so CSS vars resolve
// and the panel themes live with no re-render. (B318)
const PAL = {
  panelBg: "var(--surface-raised)", panelLine: "var(--border-default)", ink: "var(--text-primary)",
  accent: "var(--accent)", muted: "var(--text-secondary)",
  chrome: "var(--chrome-bg)", chromeLine: "var(--chrome-divider)", chromeInk: "var(--chrome-text)", chromeMuted: "var(--chrome-muted)", ember: "var(--accent)",
};

// The Sites panel's one empty-state line — "No sites match…" and (LOCATIONS-MAP-CARD FIX)
// "Every project already has a location set." both read it, so the two can never drift apart.
const NO_SITES_MATCH_STYLE = { fontSize: 11.5, color: PAL.muted, padding: "10px 12px" };

/* B831776 (NEW-1/NEW-6) — the Comp-mode accent. Deliberately a different hue from `PAL.accent`
 * (the site/plan action color) so the toolbar switch and the armed-drop indicator can never read
 * as "just another site action" — a raw click in Comp mode creates a standing record (a comp),
 * which is a costlier mistake to walk back than a site click is. Matches the leasing-comp map
 * marker's own "building sale" blue (compMarkerIcon.js) rather than inventing a fourth color. */
const COMP_ACCENT = "#2f6fb0";
const ON_COMP_ACCENT = PALETTES.light.onAccent; // white — see the palette.js import above

// The right-click comp-marker menu (B711329) panel style — a module-scope literal (the empty-map menu that used to share
// it, B684, was removed 2026-10-22).
const COMP_MAP_MENU_PANEL_STYLE = { background: "var(--surface-raised)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, boxShadow: "0 10px 30px rgba(28,25,20,0.22)", padding: 4, fontFamily: "inherit" };

/* NEW-1 (2026-09-08) — the ON-MAP chips: a selection's acreage, and a dropped decide pin. These
 * paint directly ON THE AERIAL PHOTOGRAPH, not on any app surface, which is why they are fixed
 * dark/white instead of theme tokens — exactly the reasoning `overlayPlacementHandles.js`'s own
 * readout chip already carries. No token models "legible over an arbitrary satellite image": a
 * light-theme value disappears over a pale field, a dark-theme one over new asphalt, and the
 * chip has to be readable over both in the same view. Hoisted to module scope so the two chips
 * cannot drift into two different dark greys. */
const MAP_CHIP_INK = "#fff"; // design-exempt: legible over any aerial — see this block's header
const MAP_CHIP_BG = "rgba(0,0,0,0.62)"; // design-exempt: a HUD chip over a photograph, no token models it
const MAP_CHIP_SHADOW = "0 1px 4px rgba(0,0,0,0.35)"; // design-exempt: no shadow-color token exists repo-wide yet
const MAP_PIN_SHADOW = "0 1px 5px rgba(0,0,0,0.45)"; // design-exempt: no shadow-color token exists repo-wide yet

// ⛔ NEW-1 (2026-09-08) — `COMP_ANCHOR_PHRASE` lived here for B848304's "Place comp ▾" split
// button, which this item removed. All three of its anchors are still reachable, just not as one
// comp-only control: "on the map" is Drop a pin → Log a comp, "on a parcel" is Select parcels →
// Log a comp, and "on a site plan" is the plan card's own "Pin comp here" (its three-dot menu).

// The aerial-source registry (BASEMAPS) lives in lib/basemaps.js (B693) — it's shared
// with the planner's Basemap control so both surfaces always offer the same sources.
// Its B220 rule travels with it: every source carries `maxNative`, and the imagery
// layer below clamps fetches to that ceiling (minus the retina offset).
/* B427410 (×2) — this is Esri's TRANSPORTATION reference layer: road, highway and rail
 * names + shields, drawn faint over the imagery. It carries NO city/landmark names — those
 * live in a different Esri service (Reference/World_Boundaries_and_Places) that this app
 * deliberately does NOT use (it also draws its own boundary lines, which would double up with
 * the state outlines). The panel row this feeds is named "Road names" for exactly that reason
 * — do not relabel it back to anything implying place/city names without switching the source
 * too. City / town names are a SEPARATE row ("City names", NEW-2 2026-09-29), drawn by our own
 * canvas layer from our own dataset: lib/placeNamesLayer.js, gated by lib/placeNamesGate.js. */
// NEW-1 (B2018608) — road + place names are now VECTOR (shared/basemaps/vectorLabelLayer.js, the same
// layer /food uses); the Esri raster road-names URL above survives only as that layer's own fallback.

/* B427410 (×3) — THE DEFAULT OPACITY, MEASURED, NOT COPIED FROM THE TIER MODEL. The old fixed
 * 0.4 was never derived for this layer — it matches `layerWeight.js`'s "context" tier ceiling,
 * the quietest of three, applied here as a borrowed number rather than a decision. Compared real
 * Esri World_Transportation tiles over real World_Imagery aerial at three opacities: at 0.4 a
 * label's black glyph and its own protective white halo fade by the SAME amount, so contrast
 * against a busy aerial photo collapses into a grey smudge (this is the owner's "always kind of
 * opaque [muddy]," not a perception issue); at 0.85 it reads pixel-for-pixel as crisp as 1.0. A
 * label layer's readability and its "loudness" are not one knob the way an area fill's are, so
 * the tier ceiling below does not transfer to this layer. Session-only default; the user's own
 * slider (`opacityControl`, wired below) is the rest of the answer — "let me adjust the opacity"
 * was the owner's own fallback ask. */
const PLACE_NAMES_DEFAULT_OPACITY = ROAD_NAMES_TILES.defaultOpacity;

/* NEW-MAPCTRL-3 — the narrow-mode full-width search bar's own footprint (`top:8, height:42`
 * where it's rendered below) plus an 8px gap. The bottom-left banner slot (error toast, share
 * confirmation, the "+ Select parcels" coach tip, …) uses this as its TOP ceiling on a narrow
 * screen, so a genuinely short pane (a landscape phone/tablet) can never render one of those
 * banners UNDER the search bar — see that render site for the measured collision this closes. */
const SEARCH_BAR_CLEARANCE_PX = 58;

// B1424624 — the Sites-panel filter row's floor for the "Filter by name…" input, so the sort
// <select> beside it (whose own longest option used to be `flex:"none"` and simply claimed the
// row) shrinks first instead of squeezing the input's placeholder down to an unreadable fragment
// ("Filter by n"). Sized to the input's own measured need at this panel's fixed 232px width (12px
// Inter placeholder text ≈ 91px + the input's own 16px of horizontal padding), rounded up.
//
// ⛔ SORT_SELECT_MIN_PX BELOW IS THE OTHER HALF, AND BOTH TOGETHER ARE THE REASON NEITHER OPTION
// LABEL WAS SHORTENED FOR NOTHING. Measured live: the select's CLOSED box sizes off its WIDEST
// option in the list (Chromium's own convention for a native <select>, not this app's choice),
// so the old "Largest first" (13 chars) governed the box even while "Recently touched" (17
// chars, the account's DEFAULT sort) was the one actually showing — shortening only one of the
// two never helps, the other still sets a box too narrow for FILTER_MIN_PX to leave any room in.
// With both shortened ("Largest first" → "Largest", "Recently touched" → "Recent") AND a real
// floor under each control, this fixed 210px-wide row (232 panel − 16px padding − 6px gap) fits
// BOTH controls' full text with a few px to spare — measured on every one of the three options,
// not assumed from one. The two floors must stay in this proportion; growing one eats the other's
// margin directly, since together they already consume nearly the row's whole budget.
const FILTER_MIN_PX = 112;
const SORT_SELECT_MIN_PX = 96;

// NEW-4 — how long the "location is blocked" notice stays up before it auto-dismisses. Still
// dismissible by hand at any time. The message itself is one short sentence (reads as two lines
// in the popover's width); 6s is long enough to read it twice with room to spare, shorter than
// the app's general sync-conflict toast (TOAST_TTL_MS, 8s) because there's no action to weigh —
// just a fact to notice and move past.
const LOCATE_NOTICE_MS = 6000;

/* NEW-2 — reproduced live (headless, both narrow and desktop widths, 700-2000 CSS px): whenever
 * the Layers panel is COLLAPSED — its default at ≤760px, and reachable at ANY width by collapsing
 * it by hand (the choice persists in localStorage) — the Comps toggle above it and the collapsed
 * "▶ Imagery & layers" pill below it read as two unrelated floating chips: same right edge, but
 * Comps is far narrower (~69px measured) than the collapsed panel (~150px measured), so their left
 * edges don't line up and there's a visible gap between them ("detached and misaligned"). It does
 * NOT reproduce while the panel is OPEN — a small toggle button sitting above a big content card is
 * an ordinary, expected size difference; the defect is specifically the two SAME-KIND collapsed
 * pills failing to match. COMPS_LAYERS_COLLAPSED_W is the shared collapsed width both chips read
 * (150px + a little breathing room) — no change to the open state, which was never the reported
 * defect. */
const COMPS_LAYERS_COLLAPSED_W = 152;

/* B649136 (2026-08-28) — same pair, a THIRD defect: sharing edges is not sharing a SHAPE. Owner,
 * verbatim: "it's just, like, interesting how you have this right next to each other, and they're
 * clearly two different shapes for the comps and imagery and layers... everything should, like,
 * kinda be the same. Like, everything should be uppercase or lowercase. Like, we shouldn't mix
 * uppercase only with normal text." Measured pre-fix: Comps was a full pill (radius 999) at
 * 12.5px/600 with a filled white background; the collapsed Layers toggle was a square corner
 * (radius 12 on its own bordered parent, not 0 — see the B649136 backlog item for the instrument
 * note on why a text-node read reports 0) in ALL CAPS with 0.735px letter-spacing at 10.5px/700,
 * transparent over a near-white parent.
 *
 * Direction is the owner's own words: "I like the squared off with the radii to where it's, like,
 * really a rectangle just with radii cut" — a rounded RECTANGLE, never a full pill. RADIUS.md is
 * the exact semantic fit, not a new number: radius.js's own scale defines `md` as "a standalone
 * control — a button, a text field, a chip that sits on the map by itself", which is precisely
 * what both of these are. No new radius token was needed, so this does NOT touch the open "raw 7"
 * question DESIGN-TOKENS.md flags (that's a retrofit judgement call over 43 unrelated sites; see
 * that doc for the explicit note this item leaves there).
 *
 * ⛔ CASING — SENTENCE CASE, not Title Case (owner correction, same session: his first instruction
 * was Title Case and he retracted it before it shipped). "Comps" doesn't change; multi-word labels
 * capitalise only the first word: "Imagery & layers" (already the source string — the uppercase
 * CSS transform was hiding it), matching every other control already in this app — "Start blank",
 * "+ Select parcels", "Turn all 1 layer off", "Zoom to fit", "Export to Google Earth (KMZ)" — none
 * of which read "Start Blank" or "Zoom To Fit". UPPERCASE + letterspacing stays reserved for
 * SECTION HEADERS (the open Layers panel's own list group headers, "Your sites" below) — a
 * floating control reads as a control, in sentence case, like every other primary button on this
 * bar (Go, + Select parcels, Start blank in the row-1 header).
 *
 * Applied to BOTH chips' COLLAPSED presentation only — the open Layers panel header stays exactly
 * as it was (a small uppercase mini-header above a big content card was never the reported shape
 * mismatch; only the two same-kind collapsed pills were). */
const MAP_CORNER_CHIP_STYLE = {
  height: CONTROL_H.lg, minWidth: COMPS_LAYERS_COLLAPSED_W, padding: "0 12px", borderRadius: RADIUS.md,
  border: `1px solid ${PAL.panelLine}`, background: "var(--surface-raised)",
  color: PAL.ink, fontSize: FONT_SIZE.control, fontWeight: 600, textTransform: "none", letterSpacing: "normal",
  cursor: "pointer", fontFamily: "inherit", boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
};

/* NEW-2 (map-view locked-geometry conversion) — the ONE (radius, height, padding, fontSize) tuple
 * for every labeled action button NESTED inside the top-center search bar (Select parcels, Drop a
 * pin, Comp from parcel, Cancel, Plan N parcels →, Comp N parcels). Before this, six near-identical
 * buttons independently picked their own padding ("0 10px"/"0 11px") and fontSize (12/12.5) — part
 * of the owner's measured "eight distinct paddings, three font sizes" on this surface.
 *
 * Radius is deliberately `nestedIn(RADIUS.lg, 6)`, NOT `RADIUS.control` (the B989104-B989106 SIZE bundle's
 * own always-8 rule) — these buttons are genuinely nested 6px inside the search bar's own
 * RADIUS.lg=12 pill (docs/DESIGN.md's nesting rule), unlike the standalone corner chips SIZE was
 * built for. Converging them onto SIZE.md's height/padding/fontSize (not its radius) is what
 * closes the real reported defect (inconsistent height/padding/font) without breaking the
 * concentric-nesting invariant `ui-inventory.mjs`'s nestingMismatches() checks for this surface. */
const NESTED_ACTION_SIZE = { height: 30, padding: "0 12px", fontSize: FONT_SIZE.control, borderRadius: nestedIn(RADIUS.lg, 6) };

/* NEW-6 — the ring count Leaflet actually uses on this map's two tile layers. Neither passes
 * `keepBuffer`, so both run on Leaflet's default of 2; the cache CEILING is sized from that same
 * number so the cap is computed for the layers as they really are. Deliberately NOT tuned: this
 * item is authorised to cap RETAINED memory, not to change how much gets drawn or fetched. */
const MAP_KEEP_BUFFER = 2;
/* How far the ceiling is squeezed while the Map view is HIDDEN (SitePlannerApp keeps it mounted
 * under display:none). A hidden map needs no ring of look-ahead tiles at all, and everything shed
 * re-fetches the moment it is shown again — the visible result is identical. */
const HIDDEN_TILE_CAP = 16;

/* B844704 — the onHeal callback armBlankTileHeal fires for this map's tile layers. Reports the
 * layer, the tile's on-screen rect, the live zoom and how long it sat blank, via the same
 * `event:` channel every other non-error telemetry note here uses (public.client_errors). Kept as
 * one small factory so the imagery and labels layers report identically. */
function reportBlankTileHealed(map, layerId) {
  return ({ key, ageMs, coords, rect }) => {
    let zoom = null;
    try { zoom = map && map.getZoom(); } catch (_) {}
    reportClientEvent("map-tile-blank-self-heal", `${layerId} tile blank ${ageMs}ms — reloaded`, {
      layerId, key, coords: coords ? { x: coords.x, y: coords.y, z: coords.z } : null, rect, zoom, blankMs: ageMs,
    });
  };
}

// Parcel-outline display + the +/− cursors are shared with the in-planner "Add parcel"
// tool (lib/parcelDisplay.js) so both surfaces light up parcels identically.

/* Project-status visual language — color + glyph + shape per state come from the
 * ONE shared token set (src/shared/ui/statusTokens.js), consumed identically by the
 * filter chips, the list-item markers, and the map pins below (B234). Two redundant
 * cues per state (color AND glyph/shape) so it still reads for colorblind users and
 * over a busy aerial. The module accent colors (Site/Schedule/Markup) are
 * deliberately NOT used here — they belong to the tab row. */

/* Status map pin — NEW-1 (owner-approved mockup 2026-09-29, "C · Symbol circle, revised") — ONE
 * SIZE symbol circle for every status (pure builders: shared/mapNotes/lib/mapPinSymbol.js).
 * SUPERSEDES B433/B1628913's "Pursuit and Active are glyphless discs, size tracks importance":
 * status now sets color, glyph (Pursuit/Active = a small warehouse; On hold/Complete/Dead = the
 * pause/check/x marks), map opacity and z-order — never size. Solid disc + white keyline, no
 * drop-shadow (B850016, B433's never-hollow rule still holds).
 *  • `active` = the currently-open site: a ring OUTSIDE the circle (circle size unchanged) plus
 *    top z. This replaces the old 1.15× bump + drop-shadow.
 *  • The anchor is the circle CENTRE, in a fixed hit box that never changes with status/open. */
function sitePinIcon(status, active) {
  const t = statusToken(status);
  const { size, anchor } = pinHitBox();
  return L.divIcon({
    className: "map-site-feature", // NEW-3 — a stable hook for verifying the decoupling
    html: pinHtml(sitePinSvg(status, !!active), !!active, t.mapOpacity ?? 1),
    iconSize: size,
    iconAnchor: anchor,
    tooltipAnchor: [0, -(PIN_KEYLINE_R + 4)],
  });
}

// NEW-3 (B834578) — HTML-escape: a site NAME is user-entered text going straight into a divIcon's
// raw `html` string, so it must never be interpolated unescaped (an XSS opening, not just a bug).
const escHtmlText = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// The site-plan name tag: styled like the planner's own dark acreage-badge chip (SitePlanner.jsx's
// parcel badge — a `rgba(17,24,39,0.62)` plate, `#e9edf2` text, ~500 weight) rather than a new
// treatment. `white-space:nowrap` + the `translate(-50%,-50%)` centers it on the marker's lat/lon
// (the same anchor a status pin already uses) regardless of name length.
const sitePlanLabelHtml = (name) =>
  `<div style="display:inline-block;transform:translate(-50%,-50%);background:rgba(17,24,39,0.62);` +
  `border:1px solid rgba(255,255,255,0.14);border-radius:7px;padding:2px 7px;color:#e9edf2;` +
  `font:600 11px/1.4 ${NUM_FONT};white-space:nowrap;pointer-events:none;">${escHtmlText(name)}</div>`;

// NEW-5 (B834580) — yield a genuine MACROTASK between budgeted paint slices (not another
// requestAnimationFrame, which Leaflet's own queued redraw would just fold into the same frame —
// see terrainLayers.js's identical idiom, which this mirrors rather than reimplements).
function scheduleSaveSitesFrame(fn) {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { try { fn(); } finally { ch.port1.close(); ch.port2.close(); } };
  ch.port2.postMessage(0);
}

// Ray-cast point-in-polygon on a [[lat,lng], ...] ring.
function pointInPoly(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0], xi = ring[i][1], yj = ring[j][0], xj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

/* NEW-2 — the address the card and the plan NAME use is the SITUS, resolved by the shared ordered
 * ladder in lib/appraisal.js. The local `ADDR_RE` this replaced was a single alternation applied
 * "first key wins", so on Weld County's schema the owner's mailing address (`ADDRESS1`) beat the
 * situs (`SITUS`) purely because the service lists it first — every plan started that way was named
 * after the owner's head office. Null means "this record has no situs", which the callers answer
 * with what the user searched, never with a mailing address. */
// findAttr (imported from lib/appraisal.js) is the shared "first non-empty attr
// matching this regex, as a string" helper — formerly a local findVal duplicate.
// ⛔ B1875248 (third-pass recurrence) — the Account/ID VALUE used to be a second, local
// id-shaped-column regex (`findAttr(attrs, ID_RE)`), which additionally matched a bare
// "objectid" and so showed the layer's own row number instead of the real parcel number on
// several GA WinGAP counties, disagreeing with what an ID search already queried. `idAttrFor`
// (lib/parcelQuery.js) resolves the SAME column a search runs on — never a second copy.
const shoelace = ringArea; // the one {x,y} shoelace (B690 guard included) — audit I2

// Build the planner hand-off: all selected parcels in one shared feet frame,
// plus an aerial export covering them.
function computeAssembly(selected, exportBase) {
  if (!selected.length) return null;
  let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
  selected.forEach((s) => s.rings.forEach((r) => r.forEach(([lon, lat]) => {
    lonMin = Math.min(lonMin, lon); lonMax = Math.max(lonMax, lon);
    latMin = Math.min(latMin, lat); latMax = Math.max(latMax, lat);
  })));
  const lon0 = (lonMin + lonMax) / 2, lat0 = (latMin + latMax) / 2;
  // One planner parcel per part, in the shared frame — a multipart parcel (e.g.
  // "TRS 3 & 5") brings in ALL its tracts, not just the biggest (acreage was undercounted before).
  // A hand-drawn outline (Map Draw) carries `source: "drawn"` through to the planner — the Parcels list's "Drawn" needs it.
  const parcels = selected.flatMap((s) => s.rings.map((r) => ({ points: lngLatRingToFeet(r, lon0, lat0), addr: s.addr || null, acct: s.acct || null, attrs: s.attrs || null, ...(s.source ? { source: s.source } : {}) })));
  const totalSqft = parcels.reduce((sum, p) => sum + shoelace(p.points), 0);
  // Generous context around the site so you can see access roads / neighbors.
  const padLon = Math.max((lonMax - lonMin) * 0.4, 0.0012);
  const padLat = Math.max((latMax - latMin) * 0.4, 0.001);
  const bbox = { lonMin: lonMin - padLon, lonMax: lonMax + padLon, latMin: latMin - padLat, latMax: latMax + padLat };
  const underlay = { ...aerialPlacement(bbox, lon0, lat0, { exportBase }), opacity: 1, locked: true, fromMap: true };
  return { parcels, underlay, totalAc: totalSqft / SQFT_PER_ACRE, origin: { lat: lat0, lon: lon0 } };
}

// Total acreage across every outer ring of a lon/lat parcel feature (multipart-safe).
function ringsAcres(rings) {
  if (!rings || !rings.length) return null;
  try {
    const lon0 = rings[0][0][0], lat0 = rings[0][0][1];
    return rings.reduce((sum, r) => sum + shoelace(lngLatRingToFeet(r, lon0, lat0)), 0) / SQFT_PER_ACRE;
  } catch (_) { return null; }
}

/* NEW-1 — the map container's real pixel size, for the landing-view fit. `measured` is false
 * when the container has no layout yet (the map is created while the PLANNER is the visible
 * mode, and `SitePlannerApp` keeps this one alive behind `display:none`); the caller uses that
 * to decide whether the fit it just computed is final or provisional. The fallback is a
 * plain desktop-ish viewport — the fit only has to be close, and it always errs wide. */
function viewportOf(el) {
  const w = (el && el.clientWidth) || 0;
  const h = (el && el.clientHeight) || 0;
  return w > 0 && h > 0 ? { width: w, height: h, measured: true } : { width: 1024, height: 768, measured: false };
}

/* NEW-2 — the one "shared with a team" glyph, at MODULE SCOPE (MODULE-SCOPE-COMPONENTS): it is
 * drawn in three places now (the list row, the share menu's status line, each team row) and three
 * inline copies of the same path is how they drift. Inherits `currentColor` so each caller keeps
 * owning the colour. */
const ShareGlyph = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="6" r="2.4" /><circle cx="11" cy="6.6" r="1.9" />
    <path d="M1.6 13c0-2.1 1.7-3.4 3.9-3.4S9.4 10.9 9.4 13z" />
    <path d="M9.7 9.8c1.9.1 3.3 1.2 3.3 3.2h-2.2c0-1.2-.4-2.3-1.1-3.2z" />
  </svg>
);

// B855953 (NEW-2) — the "pinned to top" glyph, at MODULE SCOPE (MODULE-SCOPE-COMPONENTS):
// decorative only (the Pinned section header already names the state), drawn once here so the
// context-menu row and the section header can't drift into two different pin shapes.
const PinGlyph = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 1.2a3.6 3.6 0 0 0-3.6 3.6c0 2.55 3.6 6.9 3.6 6.9s3.6-4.35 3.6-6.9A3.6 3.6 0 0 0 8 1.2zm0 5.1a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z" />
    <rect x="7.25" y="11.5" width="1.5" height="3.3" rx="0.7" />
  </svg>
);

/* ⛔ NEW-1 (map toolbar goes ground-first, 2026-09-08) — `SiteCompSwitch` LIVED HERE AND IS GONE
 * ON PURPOSE. Do not reintroduce a Site/Comp segmented toggle on this toolbar in any form.
 * It asked "what are you making?" BEFORE the user had pointed at any ground, which meant every
 * one of its answers was a guess about a click that had not happened yet, and it was the only
 * reason an address search had to branch at all. The owner reviewed three designs for the
 * replacement (2026-09-08) and picked the one where the TOOLBAR ITSELF becomes the question: you
 * point at ground first (select parcels, Draw, Drop a pin, or search an address) and only then
 * say what it is, on the decide bar below (`selected.length > 0` / `droppedPin`), where all three
 * verbs are live at once instead of one verb chosen by a mode. B850016's decoupling of the left
 * rail's tab from this switch is preserved by construction — the state it was decoupled FROM no
 * longer exists — and `panelTab` keeps doing exactly what it did. */

/* B831777 (NEW-2) — one rail tab, counts included on the tab itself (never a separate badge).
 * NEW-1/NEW-3 (map landing radius audit) — repointed from the bare `RADIUS.sm` literal to
 * `nestedIn(RADIUS.lg, 6)` (same value, 6px, since the header row's own 6px padding is the real
 * gap to the panel's RADIUS.lg=12 edge): a literal that already equals a token's pixel value still
 * drifts independently of it (docs/DESIGN.md's radius section, exception 3) — this ties it to the
 * panel it actually nests inside instead. */
/* NEW-1 — the two glyphs of the Select-parcels bottom hint (selectParcelsHint.js names which): a magnifier with + (zoom in) and a
 * pointer arrow (click). Tabler-style outline strokes in the current text colour. Module scope. */
function SelectParcelsHintIcon({ kind }) {
  const common = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, style: { flex: "none" } };
  return kind === "zoom-in"
    ? <svg {...common}><circle cx="10" cy="10" r="7" /><path d="M7 10h6M10 7v6M21 21l-6-6" /></svg>
    : <svg {...common}><path d="M7.904 17.563a1.2 1.2 0 0 0 2.228 .308l2.09 -3.093l4.907 4.907a1.067 1.067 0 0 0 1.509 0l1.047 -1.047a1.067 1.067 0 0 0 0 -1.509l-4.907 -4.907l3.113 -2.09a1.2 1.2 0 0 0 -.309 -2.228l-13.582 -3.904l3.904 13.563z" /></svg>;
}

function RailTab({ label, count, active, onClick, title }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick} title={title} style={{
      flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
      // NEW-2 (B950321, map-overlay alignment) — was 26; CONTROL_H.sm (22) so the rail header
      // row's COLLAPSED total height can land on MAP_OVERLAY_CHIP_H_PX, matching the Layers
      // panel's own collapsed chip instead of resting 8px taller for no visual reason.
      height: CONTROL_H.sm, padding: "0 8px", borderRadius: nestedIn(RADIUS.lg, 6), border: "none",
      background: active ? "var(--surface-raised)" : "transparent",
      color: active ? "var(--text-primary)" : "var(--text-secondary)",
      fontSize: FONT_SIZE.control, fontWeight: active ? 700 : 600, cursor: "pointer", fontFamily: "inherit",
    }}>
      {label}<span style={{ color: active ? "var(--text-primary)" : "var(--text-tertiary)" }}>{count}</span>
    </button>
  );
}

/* The Comps row's pin key (Imagery & Layers › Your Data, constraint #79): the legend rows from the ONE pin drawing. */
const COMP_PIN_KEY = PIN_LEGEND.map((r) => ({ label: r.label, svg: compMarkerSvg(null, { size: 14, state: r.state }) }));

/* The "Log supply" choice (Record info menu, owner-approved 2026-11-24): each is a comps-table type. */
const SUPPLY_CHOICES = [
  { type: "under_construction", label: "Under construction", subtitle: "A building going up, spec or build-to-suit" },
  { type: "available", label: "Available space", subtitle: "A vacancy: direct or sublease" },
];

/* What counts as a PHONE for the map's chrome: the full-width search bar with the side panels
 * collapsed below it (`narrow`), and where the Layers and Sites panels start CLOSED (until the person chooses; their stored choice always wins).
 * A narrow screen, AND a phone held sideways: short + touch. A sideways phone is wider than the
 * 760 phone breakpoint, so it used to start OPEN and cover the search box, "Select parcels", Draw,
 * Drop a pin and the Help button (WebKit, iPhone 15 / 15 Pro Max landscape, 2026-12-15). The same
 * query decides whether opening Layers closes the Sites panel (both cannot fit side by side there).
 * Short + COARSE only: a short desktop window (fine pointer) keeps its open default. A touch tablet
 * held upright (iPad, about 834 wide) is too narrow for the pill between two corner panels (B2671388),
 * so a coarse pointer up to 900 wide gets the phone chrome too. */
const LAYERS_START_CLOSED_QUERY = "(max-width: 760px), (max-height: 500px) and (pointer: coarse), (max-width: 900px) and (pointer: coarse)";

function MapFinder({ visible, isActive = true, overlays, setOverlays, layerStatus = {}, setLayerStatus, sites = [], allSites = null, parcelSummary = null, lastEditedByGroup = null, activeSiteId, onOpenSite, onDeleteSite, onSetStatus, onSetDates, onRenameSite, onSharedChange, onUseParcels, onSkip, comps = [], onPlaceComp, onCompClick, pendingCompAnchor = null, onCompAnchorConsumed, focusCompId = null, focusCompReveal = false, onCompFocusHandled, onCompsChange, onOpenReviewInDocReview, focusMissingLocations = null }) {
  const elRef = useRef(null);
  useNoticeAnchor(elRef); // floating banners centre on the map (owner, 2026-11-30)
  useParcelTablesVersion((allSites || sites || []).map((x) => x && x.county)); // Batch K stage 2 — every saved site's county table loads; re-render when one lands
  // B1310209 (NEW-2) — the map's own relatively-positioned host box (below), the same one every
  // other floating map panel (the Comps rail, the Layers panel) is already a position:absolute
  // child of. SitePlansSection portals its docked Adjust panel into this element directly, so it
  // renders as a true sibling of those panels rather than wherever SitePlansSection happens to
  // sit in the tree (deep inside the rail's own scroll region).
  const mapHostRef = useRef(null);
  const mapRef = useRef(null);
  const addrTokRef = useRef(0); // B545: address-search generation — a newer search invalidates an older in-flight one
  const imageryCapRef = useRef(null); // NEW-6 — detach fn for the imagery layer's tile-cache cap
  const imageryHealRef = useRef(null); // B844704 — detach fn for the imagery layer's blank-tile self-heal
  const displaysRef = useRef({});    // county -> visible parcel-line layer (all CAD counties)
  /* NEW-2 — county -> { url, owner }: the RESOLVED endpoint behind that county's on-map layer, and
     which county key actually CREATED it. Two keys that resolve to the same endpoint (a county
     parked on a statewide composite) now share ONE Leaflet layer instead of stacking two identical
     ones over the same ground; the non-owner keys are aliases and must never remove the layer. */
  const displaySrcRef = useRef({});
  // B1164656 (NEW-1/NEW-2) — counties whose live outline layer's hang-guard (`markDown`) has fired
  // this session: the deterministic "we know this county's live CAD is down" signal `markDown`
  // itself owns (unlike `isSourceOpen`'s 3-consecutive-CLICK-failure breaker, which answers a
  // different question and can stay closed for minutes after the display layer already gave up).
  const downDisplaysRef = useRef(new Set());
  const sitesLayerRef = useRef(null); // saved-site footprints
  // NEW-5 (B834580) — cancellation token for the budgeted saved-site paint below: bumped at the
  // start of every build() so a still-trickling PREVIOUS build's scheduled continuation becomes a
  // silent no-op the moment a newer one starts, instead of two builds racing to populate/replace
  // `sitesLayerRef.current`.
  const sitesPaintEpochRef = useRef(0);
  const compsLayerRef = useRef(null); // leasing-comp markers (NEW-COMPS)
  const notesLayerRef = useRef(null); // map-note markers (B1372144)
  const pendingNotesRebuildRef = useRef(null); // deferred notes-layer rebuild, same as the comps one
  const onCompClickRef = useRef(onCompClick);
  useEffect(() => { onCompClickRef.current = onCompClick; }, [onCompClick]);
  const visibleNowRef = useRef(visible); visibleNowRef.current = visible;   // read by effects that must not re-run on a visibility flip
  const pressedRef = useRef(false);        // a pointer is currently down on the map (B64)
  const pendingRebuildRef = useRef(null);  // a saved-site rebuild deferred until pointer-up (B64)
  const pendingCompsRebuildRef = useRef(null); // ditto, but its OWN slot — sharing pendingRebuildRef
  // would let a comps rebuild deferred in the same press silently clobber a pending sites one (or
  // the reverse), since that ref only ever holds one function.
  /* NEW-1 — the derived landing view is where the map OPENS, never a leash on the user.
   * `landedRef` latches once a view derived from real sites has been applied; `userMovedRef`
   * latches the instant the user touches the map. Either one ends the landing behaviour for
   * the session, so a late-arriving cloud site list can never yank a camera the user is
   * already driving. */
  const landedRef = useRef(false);
  const userMovedRef = useRef(false);
  const sitesRef = useRef(sites);
  sitesRef.current = sites;
  const onOpenSiteRef = useRef(onOpenSite);
  useEffect(() => { onOpenSiteRef.current = onOpenSite; }, [onOpenSite]);
  const onSetStatusRef = useRef(onSetStatus);
  useEffect(() => { onSetStatusRef.current = onSetStatus; }, [onSetStatus]);
  const onRenameSiteRef = useRef(onRenameSite);
  useEffect(() => { onRenameSiteRef.current = onRenameSite; }, [onRenameSite]);
  const hilitesRef = useRef({});     // key -> L.polygon for each selected parcel
  const locateBtnRef = useRef(null);   // the control's DOM button, so we can toggle a "locating" pressed/spinner state
  // NEW-MAPCTRL-2 — permission-aware "locate me": read before touching the click handler.
  // NEW-4 — the "location is blocked" (etc.) message, ANCHORED to the locate button itself
  // (AnchoredMenu + locateBtnRef) rather than riding the generic page-corner `err` banner, which
  // is what let it read as a page-level announcement with no visual tie to the control that
  // produced it. Auto-dismisses after LOCATE_NOTICE_MS; still closeable by hand at any time.
  const [locateNotice, setLocateNotice] = useState(null);
  const locateNoticeTimerRef = useRef(null);
  const dismissLocateNotice = () => { setLocateNotice(null); if (locateNoticeTimerRef.current) { clearTimeout(locateNoticeTimerRef.current); locateNoticeTimerRef.current = null; } };
  const showLocateNotice = (msg) => {
    setLocateNotice(msg);
    if (locateNoticeTimerRef.current) clearTimeout(locateNoticeTimerRef.current);
    locateNoticeTimerRef.current = setTimeout(() => { setLocateNotice(null); locateNoticeTimerRef.current = null; }, LOCATE_NOTICE_MS);
  };
  useEffect(() => () => { if (locateNoticeTimerRef.current) clearTimeout(locateNoticeTimerRef.current); }, []);
  const layerUrlsRef = useRef({});   // county -> resolved queryable layer URL (auto-routing)
  const imageryRef = useRef(null);
  const labelsRef = useRef(null);
  const selectModeRef = useRef(false); // read by the once-bound map handlers
  const placingCompPinRef = useRef(false); // NEW-COMPS: armed by "+ Comp", read by the once-bound click handler
  const activeOverlayIdRef = useRef(null); // NEW-2 (B848496): read by the once-bound click handler, to deselect on a background click
  const selectedRef = useRef([]);
  /* B2451472 — SELECTION EPOCH. Bumped every time the selection is dropped (`clearSel`, returning to the map). A lot lookup
   * (`handleClick`, `selectParcelAt`) is async and captures the epoch it started in; when it lands in a LATER epoch the
   * selection was cleared meanwhile, so it must not re-add the lot (or toast about it). The ✕ hid this — a click on it
   * outlasts the lookup — and Escape, being instant, exposed it: measured live, 5 of 6 Escapes brought a lot back. */
  const selectEpochRef = useRef(0);
  const draggingRef = useRef(false);
  // NEW-2 — read live by the once-bound raster hover-identify handlers, so toggling a layer
  // (or a health dot flipping) never re-binds a Leaflet listener.
  const overlaysRef = useRef(overlays);
  const layerStatusRef = useRef(layerStatus);
  layerStatusRef.current = layerStatus;
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const errRef = useRef("");
  useEffect(() => { errRef.current = err; }, [err]);
  /* NEW-1 (2026-10-22) — a county with no parcel data says WHY and carries an "Email Michael to request it" link. The link belongs
   * to exactly the message it was raised with (the `errRetry` pattern): `gapRequest.message === err` is what shows it, so any
   * later `setErr` — a different message, or "" — drops the link without anyone having to remember to clear it. */
  const [gapRequest, setGapRequest] = useState(null);
  const gapToast = (gap) => {
    const text = `${gap.message} You can still trace the lot from the Aerial underlay.`;
    setGapRequest({ message: text, href: gap.href });
    return text;
  };
  /* NEW-1 (the Texarkana/Chambers bug) — which place a currently-shown parcel-SOURCE-outage
   * notice is ABOUT: `{ county }` (a real county's bbox — the hang-guard's two banners) or
   * `{ state }` (the statewide composite's own banner, which names no county). `message` is the
   * exact text last set, so `onMove` below only ever clears a notice it can prove is still
   * showing verbatim — an unrelated `setErr` elsewhere (an address-search failure, a share error,
   * a locate error…) is left alone even though nothing here resets this ref for those call sites.
   * Null once nothing outage-shaped is being shown (or once it's been cleared). */
  const sourceNoticeRef = useRef(null);
  /* NEW-1 (B2288560 amendment, owner 2026-10-16: "it should be at the center bottom, and be removable") — the ✕ on a
   * parcel-source notice sets this; while it is set no parcel-source notice is raised again, so a slow tile a second
   * later cannot bring it back. It is the SESSION of the tool: `clearDisplays` (Select parcels ended) resets it, and a
   * reload starts it false — never persisted, because the warning is useful the next time it is new. */
  const sourceNoticeDismissedRef = useRef(false);
  /* NEW-1 — could the map's CURRENT view plausibly reach whatever this notice names? Read the
   * map live (never React state) so it's correct whether asked the instant a notice is about to
   * be shown or, later, on every pan/zoom settle. A county notice checks its bbox; a state-scoped
   * (statewide-composite) notice checks state membership; anything unrecognized stays plausible —
   * silencing a real notice on a resolution gap is worse than one shown a beat too long. */
  const sourceNoticeStillPlausible = (notice) => {
    if (!notice) return true;
    const map = mapRef.current;
    if (!map) return true;
    if (notice.county) {
      const b = map.getBounds();
      return countyBboxIntersectsView(notice.county, { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    }
    if (notice.state) {
      const c = map.getCenter();
      const st = siteState({ lat: c.lat, lng: c.lng });
      return !st || st === notice.state; // unresolved center (outside TX/CO) stays plausible
    }
    return true;
  };
  /* NEW-1 — the ONE place a parcel-source-outage banner gets shown, so "does the view still make
   * this plausible" is asked identically at creation time and later, on every pan/zoom, by
   * `onMove`. Per the bug's EXPECTED behavior: a notice naming somewhere the view isn't near
   * simply isn't shown — never a corrected-but-still-wrong location, never a generic substitute. */
  const setSourceNotice = (notice, message) => {
    if (sourceNoticeDismissedRef.current) return; // NEW-1 (B2288560 amendment) — the owner closed it; it stays closed for this Select-parcels session
    if (!sourceNoticeStillPlausible(notice)) return;
    setErr(message);
    sourceNoticeRef.current = { ...notice, message };
  };
  /* B1427664 — the SAME {county}/{state} shape `sourceNoticeStillPlausible` already knows how to
   * judge, for a display layer key: a real county checks its own bbox, the statewide composite
   * checks state membership. One derivation so the "outlines are still loading" signal below is
   * judged relevant to the current view by the exact same rule as the outage banner (NEW-1,
   * B1164656) — otherwise this notice would be able to reintroduce that same Texarkana-shaped bug
   * for itself (a slow FAR-AWAY county's own layer keeping the tip lit long after the user panned
   * away from it, since every configured county's layer loads at once in select mode).
   *
   * ⛔ Decided from the KEY'S OWN URL, never from `STATEWIDE_KEYS.includes(key)` — `addDisplay`'s
   * URL-dedupe (NEW-2(a)) means the county key that actually OWNS a shared composite's Leaflet
   * layer (and therefore the one `markDisplaySlow` records) is very often a real-county key parked
   * on it (Waller, on the TxGIO composite) rather than the pseudo-county `txgio_statewide` key
   * itself — `STATEWIDE_KEYS.includes("waller")` is false, so that reading silently judged
   * plausibility against WALLER'S OWN bbox (nowhere near the view this layer is actually covering)
   * and the notice could never arm. Asking the URL directly is the same rule NEW-2(b) already
   * established for the hang-guard exemption itself: the policy follows the ENDPOINT, not the key. */
  const displayNoticeShape = (key) => {
    const url = (displaySrcRef.current[key] && displaySrcRef.current[key].url) || layerUrlsRef.current[key];
    return isStatewideLayerUrl(url) ? { state: COUNTIES_MAP[key] && COUNTIES_MAP[key].state } : { county: key };
  };
  /* NEW-4 — a county outage used to produce a banner and nothing else: the owner was left on a map
   * that would not give him a lot, with no indication that he could proceed anyway. When a source
   * reports UNAVAILABLE (as opposed to "no parcel right there", which is a different fact), the
   * way forward is offered in the same breath — start the plan at this point and draw the boundary
   * by hand, with the location captured so the plan is never stranded. */
  const [fallbackOffer, setFallbackOffer] = useState(null); // {at:{lat,lon}} | null
  // NEW-MAPCTRL-2 — STEEL-MAN ix: a locate fix genuinely far from every saved site is flown to
  // (that's correct — it's where the user is), but this leaves a way back rather than stranding
  // the camera. "Far" reuses the SAME 50-mile market radius `landingView` already uses to decide
  // whether two sites are the same market (CLUSTER_RADIUS_MI) — no new distance policy to keep in sync.
  const [locateFar, setLocateFar] = useState(false);
  /* NEW-1/NEW-2 (2026-10-22) — a lookup whose server never answered is not an answer. The message that says so carries a "Try again" that re-runs the SAME lookup
   * (`{message, run}`; shown only while that exact message is up, so a later error never inherits a stale button), and while a lookup runs long `lookupNote`
   * says it is still going — a slow server must never read as "not found" or as nothing happening. */
  const [errRetry, setErrRetry] = useState(null);
  const [lookupNote, setLookupNote] = useState("");
  const failUnavailable = (msg, at, retry = null) => {
    setErr(msg);
    setErrRetry(retry ? { message: msg, run: retry } : null);
    const c = at || (mapRef.current ? mapRef.current.getCenter() : null);
    setFallbackOffer(c ? { at: { lat: c.lat, lon: c.lon != null ? c.lon : c.lng } } : null);
  };
  const [basemap, setBasemap] = useState(SITE_PLAN_BASEMAP.imageryKey);
  const [labels, setLabels] = useState(true);
  // NEW-2 (2026-09-29) — the "City names" row (own canvas layer, not a tile overlay). On by default.
  const [cityNames, setCityNames] = useState(true);
  // B427410 (×3) — the owner's own opacity control over the road-names overlay (`opacityControl`,
  // the same slider every other Layers-panel row uses). Session-only, matching every other row's
  // opacity (layerPrefs.js keeps opacity out of the persisted per-site record on purpose). The
  // DEFAULT is set for crispness, not for the old "context tier" quietness — see PLACE_NAMES_DEFAULT_OPACITY.
  const [labelsOpacity, setLabelsOpacity] = useState(PLACE_NAMES_DEFAULT_OPACITY);
  const [selectMode, setSelectMode] = useState(false); // off = pan only; on = add/remove parcels
  /* Map Draw IN PLACE (owner ask 2026-12-16, lib/mapDrawBoundary.js): Draw arms a mode like Select parcels. The view never
   * moves; each map click drops a corner; "Show parcels" draws the county lot lines for reference only (never clickable);
   * finishing hands the outline to the same decide bar a parcel selection gets. `drawPtsRef` is written synchronously on
   * each click so two quick clicks (a double-click) never read a stale list. */
  const [drawMode, setDrawMode] = useState(false);
  const [drawPts, setDrawPts] = useState([]);
  const [drawNote, setDrawNote] = useState(""); // the one plain sentence when Finish is refused (too few corners / crosses itself)
  const [drawShowParcels, setDrawShowParcels] = useState(() => readShowParcels(typeof localStorage === "undefined" ? null : localStorage)); // stale-ok: a per-device reading preference only this component writes (toggleDrawShowParcels), not shared data
  const toggleDrawShowParcels = (v) => { setDrawShowParcels(v); writeShowParcels(typeof localStorage === "undefined" ? null : localStorage, v); };
  const drawModeRef = useRef(false);
  drawModeRef.current = drawMode;
  const drawPtsRef = useRef([]);
  const drawClickRef = useRef(null);
  const drawFinishRef = useRef(null);
  // Parcel lot lines are drawn while Select parcels is on (they are what you click) or while drawing with "Show parcels" ticked.
  const outlinesWanted = parcelOutlinesWanted({ selectMode, drawMode, drawShowParcels });
  const outlinesWantedRef = useRef(false);
  // NEW-1 (map "Start blank" consolidation) — the secondary-action dropdown on the "Select
  // parcels" split button, below. One state/ref pair for the one caret this toolbar now has.
  // NEW-COMPS: armed by "+ Comp" — the next map click drops a leasing comp anchor there. A
  // second, independent one-shot mode alongside `selectMode` (mutually exclusive in the UI,
  // never both true at once) rather than folded into it, because it needs none of selectMode's
  // parcel-identify machinery — just a raw point.
  const [placingCompPin, setPlacingCompPin] = useState(false);
  useEffect(() => { placingCompPinRef.current = placingCompPin; }, [placingCompPin]);

  /* ── B1372144: MAP NOTES ──────────────────────────────────────────────────────────────────────
   * A short piece of text pinned to a place. Self-contained data owner (the same shape CompsPanel
   * uses for comps): this component fetches the list, renders it as its own map layer, and owns
   * the little editor card. LOUD-FAILURE — a failed load shows a named banner, and a failed
   * save/delete is surfaced inside the editor by the editor itself; nothing here reports a
   * success it did not get.
   *
   * ⛔ A NOTE NEVER CREATES A SITE (see shared/mapNotes/db/map_notes.sql). Nothing in this block
   * calls the comp path's site-materialization; `projectId` is only ever a site the user picked by
   * hand from the editor's dropdown, and null is a real, permanent answer. */
  const [mapNotes, setMapNotes] = useState([]);
  const [mapNotesErr, setMapNotesErr] = useState("");
  const [editingNote, setEditingNote] = useState(null); // the note in the editor card, or null
  /* NEW-1 (2026-10-08) — WHILE THE COMPOSER IS OPEN THE MAP IS HOLDING A PROMISE: the thing being
   * annotated stays selected and visible, and nothing underneath can silently retarget or discard
   * the note. `editingNoteRef` is read by every once-bound map handler (a stray tap on the map, a
   * site / comp / note marker, an identify popup) so each of them yields to the composer; Save or
   * Cancel is the only way out. `notePulseId` rings the just-saved note's marker for a few seconds
   * so the owner sees where it landed. */
  const editingNoteRef = useRef(null);
  useEffect(() => { editingNoteRef.current = editingNote; }, [editingNote]);
  const [notePulseId, setNotePulseId] = useState(null);
  const [kbInset, setKbInset] = useState(0);        // px of the map's bottom the on-screen keyboard covers
  const [mapBoxH, setMapBoxH] = useState(0);
  const [mapBoxW, setMapBoxW] = useState(0);
  const [cornerH, setCornerH] = useState(0);
  const noteCardRef = useRef(null);
  const noteTargetRef = useRef(null);               // the highlight layer drawn on the note's target
  const [showNotesLayer, setShowNotesLayer] = useState(() => {
    try { return localStorage.getItem("planarfit:mapShowNotes:v1") !== "0"; } catch (_) { return true; }
  });
  const toggleShowNotesLayer = (v) => { setShowNotesLayer(v); try { localStorage.setItem("planarfit:mapShowNotes:v1", v ? "1" : "0"); } catch (_) {} };

  const reloadMapNotes = async () => {
    const { data, error } = await fetchAllMapNotes();
    if (error) { setMapNotesErr(error.message || String(error)); return; }
    setMapNotesErr(""); setMapNotes(data);
  };
  useEffect(() => { if (visible) reloadMapNotes();   }, [visible]);

  // An anchor (a decide-bar verb on a dropped pin or on a parcel selection) opens the editor on a
  // brand-new, UNSAVED note. Nothing is written until the user saves, so a note started and
  // cancelled leaves no row behind.
  const beginNoteAt = (anchor) => { if (anchor) setEditingNote(emptyMapNote(anchor)); };

  const saveMapNote = async (draft) => {
    const res = draft.id ? await updateMapNote(draft.id, draft) : await insertMapNote(draft);
    if (res.error) return res;
    setMapNotes((prev) => [res.data, ...prev.filter((n) => n.id !== res.data.id)]);
    /* NEW-1 (2026-10-08) — the ground the note was begun on (parcel selection / dropped pin) is held
     * for the whole time the composer is open, so Cancel puts the owner back exactly where they
     * were. It is released HERE, on a successful Save only, and the new note's marker is ringed so
     * the owner lands on the same ground with the note visible on it. */
    if (!draft.id) { finishGroundAction(); clearDecidePin(); }
    if (res.data?.id != null) setNotePulseId(res.data.id);
    return res;
  };
  const removeMapNote = async (id) => {
    const res = await deleteMapNote(id);          // SOFT — stamps deleted_at, never a hard delete
    if (res.error) return res;
    setMapNotes((prev) => prev.filter((n) => n.id !== id));
    return res;
  };
  /* NEW-1 (2026-09-08) — THE STICKY ANSWER. The old Site/Comp toggle made one thing cheap that
   * this design makes dearer: flipping to Comp once meant every following search made a comp, so
   * entering comps one at a time cost nothing extra. Ground-first asks each time, which is one
   * more click per comp. This pays that back: the last verb chosen becomes the PRIMARY verb on
   * the next decide bar, so a run of comps is still one click each after the first.
   * Deliberately sessionStorage, not localStorage — the exact pattern B848304 established for
   * `planarfit:compAnchorKind:v1` (which this replaces): a sticky answer is a shortcut for the
   * task you are in the middle of, never a mode you can leave armed for tomorrow and be surprised
   * by. A fresh tab starts over on "Plan this site" — `verbLabel`'s own singular wording, and the
   * safest of the three (a plan is private scratch work; a comp is a standing market record).
   * ⚠ This sentence named "Track as site" until 2026-09-08: that label was replaced by the owner's
   * own amendment BEFORE the first commit and exists nowhere in the shipped product, so the
   * comment was asserting a default the code has never had. `lib/decideBar.js` owns the real
   * wording (`verbLabel`) — read it there rather than trusting a label quoted in prose here.
   * (It named "Plan a site" here until B1892544, 2026-09-24 — see that item's own note in
   * decideBar.js for why the singular changed.)
   * Bulk comp entry (Paste comps, Import KML) does not come through this toolbar at all and is
   * untouched by any of it. */
  const [lastVerb, setLastVerbRaw] = useState(() => {
    try {
      const v = sessionStorage.getItem("planarfit:mapDecideVerb:v1");
      return v === "comp" || v === "siteplan" || v === "site" ? v : null;
    } catch (_) { return null; }
  });
  const setLastVerb = (v) => {
    setLastVerbRaw(v);
    try { sessionStorage.setItem("planarfit:mapDecideVerb:v1", v); } catch (_) { /* private mode */ }
  };
  /* NEW-1 — WHY the pin is armed, which decides what its click does. Two callers arm
   * `placingCompPin`: this toolbar's own "Drop a pin" (ground-first — the click marks a POINT and
   * the decide bar then asks what it is), and the comps panel's armed-row Location cell
   * (`onArmMapPin`, B986096-HARDENING-13 — that row is already a comp and is waiting for its
   * anchor, so asking "site or comp?" there would be asking a question already answered). One
   * boolean rather than folding the reason into `placingCompPin` itself, so every existing
   * `setPlacingCompPin(false)` cancel path keeps working untouched. */
  const [pinDecideArmed, setPinDecideArmed] = useState(false);
  const pinDecideArmedRef = useRef(false);
  useEffect(() => { pinDecideArmedRef.current = pinDecideArmed; }, [pinDecideArmed]);
  // NEW-1 — the ground the user has pointed at with a raw pin (no parcel under it, or none
  // wanted): {lat, lon} | null. The decide bar's second target, beside a parcel selection.
  const [droppedPin, setDroppedPin] = useState(null);
  useEffect(() => {
    // The cursor for every armed mode is written in ONE place (`mapBaseCursor`, above) — this effect once raced the select-mode
    // effect and the pin ended on the open hand. Runs after every render (idempotent) so a map built later still gets it.
    const map = mapRef.current;
    if (!map || draggingRef.current) return;
    const c = map.getContainer(), applied = mapCursorAppliedRef.current;
    if (applied && applied.c === c && applied.v === mapCursorBaseRef.current) return; // unchanged — leave the hover-driven +/− alone
    mapCursorAppliedRef.current = { c, v: mapCursorBaseRef.current };
    setMapCursor(c, mapCursorBaseRef.current);
  });

  /* ⛔ B850016 (NEW-11) — the `mode` state THAT USED TO LIVE HERE IS GONE (NEW-1, 2026-09-08),
   * along with its `planarfit:mapMode:v1` key. It answered "what does an address search create?"
   * before the user had pointed at anything; a search now simply FINDS, and the decide bar asks
   * afterwards. B850016's rule survives its removal and still binds: the left rail's tab is
   * SEPARATE state and nothing on the centre toolbar may move it. `panelTab` below is that state,
   * unchanged. Do not recouple them, and do not resurrect a centre-toolbar mode to couple them
   * with. (Two deliberate exceptions predate and outlive this item, both DIRECT actions on a comp
   * rather than a mode flip: dropping a file on the map, and clicking an existing comp's marker —
   * see their own effects below.) It never drove what's DRAWN on the map either — see
   * `showSitesLayer`/`showCompsLayer` below (NEW-3): those stay independent too.
   * ⚠ `panelTab` still seeds itself from the retired `planarfit:mapMode:v1` key on purpose: it is
   * the value already sitting in every existing user's browser for "which list was I looking at",
   * and dropping the read would silently reset the rail for all of them. It is read-only now —
   * nothing writes that key any more. */
  // B850016 (NEW-11) — the rail tab's OWN state. A plain setter, no
  // side effects: switching which list you're browsing must never cancel an in-flight comp
  // placement or parcel selection the way arming one does (those belong to the toolbar
  // workflow, untouched by which tab is merely visible).
  const [panelTab, setPanelTab] = useState(() => {
    try { return localStorage.getItem("planarfit:mapMode:v1") === "comp" ? "comp" : "site"; } catch (_) { return "site"; }
  });
  const [zoom, setZoom] = useState(null);

  // ---- Site-plan overlays (B948496) — upload a site plan, place it on the map by DIRECT
  // MANIPULATION (drag / corner-scale / rotate, mirroring the Site Planner's own on-canvas
  // reference-image tool — the owner rejected the original control-point wizard outright), pin
  // comps to buildings on it. The DATA (fetch/list/upload UI) is owned by SitePlansSection, the
  // same self-contained-data-owner shape CompsPanel already uses; this component owns what the
  // REAL Leaflet map has to do: render the placed overlays + their live drag handles
  // (useSitePlanOverlayLayers, below), which overlay is armed for editing, and the "the next
  // click ON one specific overlay's rendered image" mode (pinning a comp), which resolves
  // through the EXISTING onPlaceComp/pendingCompAnchor flow.
  const [sitePlanOverlays, setSitePlanOverlays] = useState([]);
  const overlaysById = useMemo(() => Object.fromEntries(sitePlanOverlays.map((o) => [o.id, o])), [sitePlanOverlays]);
  // ⛔ NEW-1 (2026-09-08) — `hasSitePlanOverlay` lived here for B848304's "On a site plan" menu
  // item's disabled state. That menu is gone; the plan card's own "Pin comp here" is the door now,
  // and a card only exists when a plan does, so the reachability question answers itself.
  // Meaningless zoomed all the way out — a site plan is building-scale detail.
  const SITE_PLAN_MIN_ZOOM = 15;
  // True once SitePlansSection (the Records tab) has reported its list this session.
  const [sitePlansLoaded, setSitePlansLoaded] = useState(false);
  /* A map attached to a note draws WITH the note (owner, 2026-12-18: "i placed the site plan after clicking
   * attach map on the falcon note but it doesnt seem to pair to the note"). Every other plan has always
   * reached the map through SitePlansSection, which mounts only with the Records tab, so after a reload a
   * note's plan stayed off the map until someone opened Records. Read the plan list ONCE (the same
   * read-only fetch SitePlansSection does) as soon as any note carries a map, and until the Records tab
   * takes over draw just the plans the notes point at. Nothing is written here. */
  const noteMapIds = useMemo(() => {
    const ids = new Set();
    for (const n of editingNote ? [...mapNotes, editingNote] : mapNotes) {
      for (const f of (n && n.files) || []) if (f && f.kind === "map" && f.overlayId) ids.add(f.overlayId);
    }
    return ids;
  }, [mapNotes, editingNote]);
  const [notePlanPool, setNotePlanPool] = useState(null); // every plan, read once; null = not read yet
  const anyNoteMap = noteMapIds.size > 0; // a boolean, so typing in the open note never restarts the read
  useEffect(() => {
    if (sitePlansLoaded || notePlanPool || !anyNoteMap) return undefined;
    let live = true;
    import("../../shared/sitePlans/lib/sitePlanOverlayStore.js").then(({ fetchAllOverlays }) => fetchAllOverlays()).then(({ data, error }) => {
      if (!live) return;
      if (error) { console.warn("[mapNotes] plan list read failed:", error.message || error); return; }
      setNotePlanPool(data || []);
    }).catch((e) => console.warn("[mapNotes] plan list read failed:", e));
    return () => { live = false; };
  }, [sitePlansLoaded, notePlanPool, anyNoteMap]);
  const drawnSitePlanOverlays = useMemo(
    () => (sitePlansLoaded ? sitePlanOverlays : (notePlanPool || []).filter((o) => noteMapIds.has(o.id))),
    [sitePlansLoaded, sitePlanOverlays, notePlanPool, noteMapIds]
  );
  const visibleSitePlanOverlays = useMemo(
    () => (zoom != null && zoom < SITE_PLAN_MIN_ZOOM ? [] : drawnSitePlanOverlays),
    [drawnSitePlanOverlays, zoom]
  );
  // B1167712-B1167714 (NEW-1/2/3) — the site plan panel no longer renders as a standalone list;
  // it shows the ONE plan the currently-open comp's site owns, right where that comp is (see
  // SitePlansSection's own header). `focusedComp` is bubbled up from CompsPanel whenever it's
  // showing a saved comp's detail or edit form — {id, projectId} | null. `startOverlayUploadRef`
  // lets the Comps list's own "+ Site plan" button (no comp open yet — order (a), upload-first)
  // reach SitePlansSection's upload flow the same way `commitPlacementRef`/`dropIntakeRef` do.
  const [focusedComp, setFocusedComp] = useState(null);
  // NEW-1 (owner pick S1, 2026-12-14) — the comp whose record (or edit form) is open draws selected on the map.
  const selectedCompId = focusedComp?.id ?? null;
  const [docsSlot, setDocsSlot] = useState(null); // NEW-1: the node inside CompsPanel's scroller the Documents section portals into
  const startOverlayUploadRef = useRef(null);
  // Map notes "+ Attach ▾ → Map" (owner pick 2026-12-18): SitePlansSection's note API (start the
  // ordinary site-plan upload for a note, show/hide a plan, read the list). Null until it mounts.
  const noteMapApiRef = useRef(null);
  // NEW-6 (bug fix, 2026-09-27) — "+ Site plan" → "Place on map" with no project chosen used to
  // mint a tracked ("market record") site asynchronously with nothing here ever learning its id,
  // so the Records rail never focused the just-placed plan's own card (its "Adjust" reachable
  // only) unless a comp on the same parcel happened to get logged too. SitePlansSection now
  // resolves that id synchronously and reports it here via `onOverlayProjectResolved`; a comp's
  // own `focusedComp.projectId` still wins whenever one is open.
  const [focusedTrackedProjectId, setFocusedTrackedProjectId] = useState(null);

  // Bumped whenever a placement commit recomputes pinned comps' positions (B972512-HARDENING
  // item 1), so the open comps panel/map markers refetch immediately instead of waiting for its
  // own tab-focus refetch to notice the DB changed underneath it.
  const [compsReloadToken, setCompsReloadToken] = useState(0);
  const [activeOverlayId, setActiveOverlayId] = useState(null); // armed for move/scale/rotate editing
  useEffect(() => { activeOverlayIdRef.current = activeOverlayId; }, [activeOverlayId]);
  const commitPlacementRef = useRef(null); // set by SitePlansSection; called once per finished drag
  const commitOverlayPlacement = (id, placement) => { commitPlacementRef.current && commitPlacementRef.current(id, placement); };

  // A sensible starting size/position for a freshly placed overlay: centered on the current map
  // view (or `centerOverride`, below), sized to a fraction of it (mirrors the Site Planner
  // reference-image panel's own "Size to view" button). Pure sizing math lives in
  // overlayPlacement.js; only the live view is read here.
  //
  // `centerOverride` ({lat,lng}) — NEW-17: this is the ONLY door through which a caller may pin
  // the placement to a specific point instead of the live view center (a drag-and-drop upload
  // lands where the file was DROPPED, not wherever the map happens to be centered). Before this,
  // the drop handler below built its own standalone `{centerLat, centerLon}` object with no
  // scale and handed it to `confirmPage` as if it were a complete placement — every dropped
  // upload landed on the map with `ft_per_px: null`, which has nothing to draw (`validPlacement`
  // requires all three fields), so "Editing on map" armed on a plan with no image and no handles
  // to grab. Routing every placement — dropped or not — through this one function guarantees
  // `ftPerPx` is always present and sanely clamped (`suggestFtPerPx`).
  const suggestPlacement = (imgW, imgH, centerOverride) => {
    const m = mapRef.current;
    if (!m || !imgW || !imgH) return null;
    const c = centerOverride || m.getCenter();
    const size = m.getSize();
    const midY = size.y / 2;
    const pL = m.containerPointToLatLng([0, midY]), pR = m.containerPointToLatLng([size.x, midY]);
    const viewWidthFt = feetBetween(pL.lat, pL.lng, pR.lat, pR.lng);
    return { centerLat: c.lat, centerLon: c.lng, ftPerPx: suggestFtPerPx(viewWidthFt, imgW), rotationDeg: 0 };
  };

  const [clickableOverlayId, setClickableOverlayId] = useState(null); // "pin a comp" mode, armed on one overlay
  // NEW-7 (owner 2026-10-11) — click-by-click scale calibration for ONE site plan ("Trace a length" /
  // "Match 2 points", started from the Adjust panel). The map only COLLECTS the clicks (every click while
  // this is set belongs to the calibration — see the once-bound onClick) and draws them; the panel owns the
  // inputs and the Apply, so this is plain state + three tiny setters, nothing to desync.
  useEffect(() => { installPlannerCursorStyle({ add: ADD_CURSOR, remove: REMOVE_CURSOR }); }, []);
  const [calibration, setCalibration] = useState(null); // { kind, id, pts: [{lat, lng}] } | null
  /* Cursor convention (owner-approved 2026-10-20) — the Map view has ONE cursor owner. Whichever surface is armed decides what the
   * map shows, over EVERYTHING it can be clicked on (pins, site shapes, boundary fills, GIS layers, a placed plan image): a pin
   * drop and a calibration click are crosshair, Select parcels is the +/− cursor, and a pan shows grabbing and then goes back to
   * whatever mode is armed — it used to fall back to the open hand while the next click still dropped the pin. Written by the
   * layout effect below and the pan/hover handlers; never assigned directly (see `setMapCursor`). */
  const mapBaseCursor = (placingCompPin || drawMode || !!calibration || !!clickableOverlayId) ? "crosshair" : selectMode ? ADD_CURSOR : "";
  const mapCursorBaseRef = useRef("");
  const mapCursorAppliedRef = useRef(null);
  mapCursorBaseRef.current = mapBaseCursor;
  // While a pin / note / select-parcels mode is armed, site pins and shapes are inert (the click belongs to the armed mode).
  const sitesInert = selectMode || placingCompPin || drawMode || !!editingNote;
  const calibRef = useRef(null);
  calibRef.current = calibration;
  const startCalibration = (kind, id) => { setActiveOverlayId(null); setClickableOverlayId(null); setCalibration({ kind, id, pts: [] }); };
  const clearCalibration = () => setCalibration(null);
  const undoCalibration = () => setCalibration((c) => calibrationUndo(c));
  const calibClickRef = useRef(null);
  calibClickRef.current = (latlng) => setCalibration((c) => calibrationAfterClick(c, { lat: latlng.lat, lng: latlng.lng }));
  // B1167713 (NEW-2) — "pinning is optional and offered from the comp." Re-pinning an ALREADY
  // OPEN comp routes the very next overlay click into `repinCompAnchorRef` (CompsPanel's own
  // comp-update logic) instead of `onPlaceComp` (which always creates a NEW comp — see
  // placeCompOnOverlay below). Cleared the moment a click resolves OR pin mode is cancelled, so a
  // later site-plan pin (unrelated, still creates new comps) can never be
  // mistaken for a leftover repin target.
  const repinCompIdRef = useRef(null);
  const repinCompAnchorRef = useRef(null); // set by CompsPanel; called once per finished repin click
  // B848304 — every entry point that arms a site-plan pin routes through here. As of NEW-1
  // (2026-09-08) there is exactly one door left: the Site plans panel's own per-overlay
  // "Pin a comp here" button (the map toolbar's caret menu that was the other one is gone).
  // NEW-1 (2026-09-08) — no longer records anchor stickiness: B848304's `lastCompAnchorKind` went
  // with the "Place comp ▾" split button that read it. The Site plans panel's own per-overlay
  // "Pin a comp here" is now this function's only door.
  const startPinOnOverlay = (id) => { setActiveOverlayId(null); setClickableOverlayId(id); };
  const stopPinOnOverlay = () => { setClickableOverlayId(null); repinCompIdRef.current = null; };
  // B1167713 (NEW-2) — CompDetail's own "Pin this on the plan" arms THIS comp as the repin
  // target, then arms the overlay for pinning exactly as the old "Pin comp here" flow always did.
  const pinExistingCompOnOverlay = (compId, overlayId) => { repinCompIdRef.current = compId; startPinOnOverlay(overlayId); };
  // B986096-HARDENING-7 — a comp pinned onto a georeferenced site-plan overlay is still a real
  // ground position (`latLonToImagePoint` needs one to place it), so it gets the same best-effort
  // county derivation as a bare map pin (`resolveCompCounty`, defined below) — this anchor kind
  // used to never resolve a county at all, which `anchorCountyFlag` would otherwise flag on every
  // such comp forever with no path to clear it.
  const placeCompOnOverlay = async (overlay, latlng) => {
    setClickableOverlayId(null);
    const sitePlanPoint = latLonToImagePoint(overlay, overlay.imgW, overlay.imgH, latlng.lat, latlng.lng);
    const county = await resolveCompCounty(latlng.lat, latlng.lng, "site-plan pin");
    const anchor = {
      kind: "site_plan", lat: latlng.lat, lon: latlng.lng, county,
      sitePlanOverlayId: overlay.id, sitePlanPoint,
    };
    const repinId = repinCompIdRef.current;
    repinCompIdRef.current = null;
    if (repinId) { repinCompAnchorRef.current && repinCompAnchorRef.current(repinId, anchor); return; }
    onPlaceComp && onPlaceComp(anchor);
  };
  const selectOverlay = (id) => { setClickableOverlayId(null); setActiveOverlayId(id); };
  // B972512-HARDENING item 4: a raster that fails to load (permission, network, a deleted
  // object) used to just paint nothing on the map with no indication why — surfaced here as a
  // set of overlay ids so the site-plans list can show something legible on the affected row.
  const [rasterFailedIds, setRasterFailedIds] = useState(() => new Set());
  const onRasterUnavailable = (id) => setRasterFailedIds((s) => (s.has(id) ? s : new Set(s).add(id)));
  useSitePlanOverlayLayers(mapRef.current, visibleSitePlanOverlays, {
    pinTargetId: clickableOverlayId, onPinClick: placeCompOnOverlay, calibrating: !!calibration,
    blockSelect: sitesInert, // while a pin is armed / Select parcels is on / a note is being written, a plan image must not swallow the click to "select" itself
    activeId: activeOverlayId, onSelect: selectOverlay, onCommitPlacement: commitOverlayPlacement,
    onRasterUnavailable,
  });

  // B850432/NEW-1 — a site plan is gated off the map entirely below SITE_PLAN_MIN_ZOOM (it's
  // meaningless zoomed all the way out), so ARMING an overlay for editing (a fresh "Place on
  // map", or "Move / resize" on an existing one — both route through onActivateOverlay/
  // selectOverlay) used to leave the map exactly where it was. On the owner's first try — the
  // landing view defaults to the whole continental US for an account with no located sites yet
  // — the plan was placed, armed, and permanently invisible: the Site plans list read opacity
  // 0.85 / "Hide on map" (i.e. currently shown) while zero image layers ever reached the DOM,
  // and "Pin comp here" had nothing rendered to click. Jump the map to the overlay's own anchor
  // at a real site-plan viewing zoom whenever the live zoom can't show it, so arming a plan for
  // editing always makes it visible immediately — this is the general fix; the SitePlansSection
  // row also carries a passive "zoomed out too far" note + Zoom-in control (below) for the case
  // where the map is later panned/zoomed back out from an already-placed, non-active plan.
  const SITE_PLAN_VIEW_ZOOM = 17;
  useEffect(() => {
    if (!activeOverlayId) return;
    const m = mapRef.current;
    const o = overlaysById[activeOverlayId];
    if (!m || !o || !overlayPlaced(o)) return;
    if (zoom != null && zoom < SITE_PLAN_MIN_ZOOM) {
      m.flyTo([o.centerLat, o.centerLon], SITE_PLAN_VIEW_ZOOM, { duration: 0.7 });
    }
  }, [activeOverlayId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same jump, on demand — the Site plans list's own "Zoom in" control for a placed-but-not-
  // active overlay the user has panned/zoomed away from (the passive half of the fix above).
  const zoomToOverlay = (o) => {
    const m = mapRef.current;
    if (!m || !o || !overlayPlaced(o)) return;
    m.flyTo([o.centerLat, o.centerLon], SITE_PLAN_VIEW_ZOOM, { duration: 0.7 });
  };

  // "Open source brochure" from a comp's detail view (CompsPanel) — reuses the existing
  // cross-workspace open-review intent (Shell.openReviewInDocReview), the same one Library
  // uses, at the overlay's own page.
  const openOverlayBrochure = (overlay) => {
    onOpenReviewInDocReview && onOpenReviewInDocReview(
      { id: overlay.reviewId, project_id: overlay.projectId || null, title: overlay.docTitle || "Site plan" },
      { page: overlay.page }
    );
  };

  // (B167) The idle "Drag to move the map" first-run bubble was removed entirely per owner
  // request — the map loads with no instructional overlay. Only the contextual selection
  // guidance and the error toast remain in the bottom-left slot (see B21/B105).
  // Phone-width responsive mode (mirrors the planner's B113 ≤760px breakpoint). On a phone
  // the desktop layout's three top panels (search pill, sites list, layers) sit side-by-side
  // and overlap — covering the "Select parcels" button — so narrow mode reflows them into a
  // full-width search bar with the two side panels collapsed to taps below it.
  // A phone held SIDEWAYS is a phone here too (LAYERS_START_CLOSED_QUERY, 2026-12-15): wider than
  // 760 but short, it got the desktop centred pill squeezed between two side panels, so Select
  // parcels / Draw / Drop a pin read "Sele… D.. Dr…" and the open Layers card covered them.
  const [narrow, setNarrow] = useState(() => { try { return window.matchMedia(LAYERS_START_CLOSED_QUERY).matches; } catch (_) { return false; } });
  useEffect(() => {
    let mq; try { mq = window.matchMedia(LAYERS_START_CLOSED_QUERY); } catch (_) { return undefined; }
    const on = () => setNarrow(mq.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => { mq.addEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on); };
  }, []);

  /* NEW-B# (owner, 2026-09-07) — "the help/report button ... should be on the map when it is on
   * the site plan or the map". Dock anchor (shared/ui/chromeDock.js) stacked directly above
   * Leaflet's own bottom-right control container (attribution + graphic scale) — reusing the
   * exact `cornerClearanceFromBottom` measurement HelpReportControl.jsx would otherwise apply to
   * itself as `position:fixed`, just applied to a `position:absolute` node INSIDE this map pane
   * instead, so the control becomes real furniture belonging to the map (portaled in) rather
   * than a Shell-level fixed-viewport sibling. Re-measures on mount/resize/orientationchange and
   * a cheap poll (same cadence as HelpReportControl's own — a couple of `getBoundingClientRect`
   * reads, no MutationObserver, which would fire on every pan/zoom frame). */
  const mapHelpDockRef = useRef(null);
  const [mapHelpDockBottom, setMapHelpDockBottom] = useState(14);
  useEffect(() => registerChromeDock("map", mapHelpDockRef.current), []);
  useLayoutEffect(() => {
    const measure = () => setMapHelpDockBottom(cornerClearanceFromBottom({ right: 14, width: 44, base: 14 }));
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const id = setInterval(measure, 500);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("orientationchange", measure); clearInterval(id); };
  }, []);
  // Sites panel: collapsible (persisted) + per-row hover-reveal of the crosshair/delete actions (B106).
  // On a phone it defaults CLOSED (owner request) so the map isn't buried under the list on open.
  // A phone held SIDEWAYS counts as a phone here too (LAYERS_START_CLOSED_QUERY): open beside the
  // map toolbar it crushed "Select parcels / Draw / Drop a pin" to "Sele… D.. Dr…" (2026-12-15).
  const [sitesPanelOpen, setSitesPanelOpen] = useState(() => {
    try { if (window.matchMedia(LAYERS_START_CLOSED_QUERY).matches) return false; } catch (_) {}
    try { return localStorage.getItem("planarfit:sitesPanelClosed:v1") !== "1"; } catch (_) { return true; }
  });
  const toggleSitesPanel = () => setSitesPanelOpen((v) => { const n = !v; try { localStorage.setItem("planarfit:sitesPanelClosed:v1", n ? "0" : "1"); } catch (_) {} return n; });

  const { dropIntakeRef, fileDragActive, onRejectDroppedFile } = useMapFileDrop({ visible, isActive, mapRef, setErr, setPanelTab, sitesPanelOpen, toggleSitesPanel });


  // Layers/imagery panel: on a phone it collapses to a tap (default closed) so it stops
  // covering the search bar; desktop keeps it always-open as before.
  /* B427409 — the panel's open state now PERSISTS, on the `sitesPanelClosed` pattern one state
   * above. Making it collapsible on desktop without remembering the choice would mean re-closing
   * it on every visit, which is its own small version of the same complaint. Phone still defaults
   * CLOSED (it would otherwise cover the search bar) and desktop still defaults OPEN, so nothing
   * moves for anyone until they touch the control; only an explicit choice is stored. */
  const [layersPanelOpen, setLayersPanelOpen] = useState(() => {
    let stored = null;
    try { stored = localStorage.getItem("planarfit:layersPanelClosed:v1"); } catch (_) { /* private mode */ }
    if (stored === "1") return false;
    if (stored === "0") return true;
    try { return !window.matchMedia(LAYERS_START_CLOSED_QUERY).matches; } catch (_) { return true; }
  });
  // NEW-1 (regression from B1310209, this item) — THE ADJUST PANEL COVERED THE LAYERS PANEL.
  // Both dock to the map's right edge (Layers at `topright`, Adjust at `bottomright`, per
  // mapChromeStack.js's corner assignments) and each sizes itself to the room BETWEEN its own
  // edge and the other's clearance constant, with no awareness of the other panel's actual
  // rendered height. On a short window (measured: 1600×465 and 1191×465, the owner's own real
  // sizes) there simply isn't room for two independently-sized full-height panels in one
  // column — Layers' own `panelMaxHeight` and Adjust's both resolve to nearly the whole map
  // height, so the two collide over their entire width. There is no third corner to move either
  // one to (mapChromeStack.js's header already accounts for all four), so per that file's own
  // rule ("give the newcomer a corner, or stack it clear" — there is no clearance that fits both
  // at this height) the Layers panel YIELDS: it force-collapses to its header chip while Adjust
  // is open, and — because that's a TEMPORARY yield, not the user's own choice — it does NOT
  // write through `toggleLayersPanel`'s localStorage persistence, and restores itself the moment
  // Adjust closes if it was the user's own choice to have it open. `onAdjustOpenChange` (below,
  // passed to SitePlansSection) is what keeps this state in sync with the portaled panel.
  const [sitePlanAdjustOpen, setSitePlanAdjustOpen] = useState(false);
  const sitePlanAdjustOpenRef = useRef(sitePlanAdjustOpen);
  sitePlanAdjustOpenRef.current = sitePlanAdjustOpen;
  const layersPanelPreAdjustRef = useRef(null); // non-null while forced closed: the value to restore
  useEffect(() => {
    if (sitePlanAdjustOpen) {
      setLayersPanelOpen((v) => { layersPanelPreAdjustRef.current = v; return false; });
    } else if (layersPanelPreAdjustRef.current != null) {
      setLayersPanelOpen(layersPanelPreAdjustRef.current);
      layersPanelPreAdjustRef.current = null;
    }
  }, [sitePlanAdjustOpen]);
  /* One control drives both breakpoints (B427409). The phone half is unchanged: opening Layers
   * there closes Your sites, because the two overlays would otherwise stack on a narrow screen. */
  const toggleLayersPanel = () => setLayersPanelOpen((v) => {
    // NEW-1 (regression from B1310209) — refuse to OPEN over the docked site-plan Adjust panel
    // (see the header above); collapsing while Adjust is open is still allowed (a no-op here,
    // since the effect above already forces it closed) so this never fights that effect.
    if (!v && sitePlanAdjustOpenRef.current) return v;
    const n = !v;
    try { localStorage.setItem("planarfit:layersPanelClosed:v1", n ? "0" : "1"); } catch (_) { /* private mode */ }
    if (n) { try { if (window.matchMedia(LAYERS_START_CLOSED_QUERY).matches) setSitesPanelOpen(false); } catch (_) {} }
    return n;
  });
  /* B2671388 — THE DESKTOP SEARCH PILL SITS IN THE GAP BETWEEN THE TWO CORNER PANELS, not at the
   * window's centre. It used to be centred with `maxWidth: calc(100% - 540px)`, which assumed a
   * corner panel of about 270 wide; the open Layers card is 384, so from about 1300 wide down
   * (Michael's 1191-wide laptop, an iPad held sideways) the card covered "Drop a pin" (measured live
   * 2026-12-15: 50 px under the card at 1191, 124 at 1024). Measured off the two panels' real
   * boxes (they change width: comp tab, collapsed chips), re-measured only on resize, never per
   * pan/zoom (NO-PER-MOVE-WORK). It stays window-centred whenever it fits there, so wide screens are
   * unchanged. `null` = not measured yet: the old centred style applies. */
  const toolbarRef = useRef(null);
  const [pillLane, setPillLane] = useState(null);
  useLayoutEffect(() => {
    if (narrow || !visible || !isActive) return undefined;
    const bar = toolbarRef.current;
    const host = bar && bar.parentElement;
    if (!host) return undefined;
    const GAP = 8;
    const measure = () => {
      const hr = host.getBoundingClientRect();
      if (!hr.width) return;
      const sites = host.querySelector("[data-testid='map-sites-panel']");
      const layers = host.querySelector("[data-testid='map-layers-panel']");
      const l = sites ? sites.getBoundingClientRect().right - hr.left + GAP : GAP;
      const r = layers ? layers.getBoundingClientRect().left - hr.left - GAP : hr.width - GAP;
      // Stay at the window's centre whenever the pill fits there (wide screens look exactly as
      // before); only slide it toward the free side when centred would run under a panel.
      const pw = Math.min(bar.offsetWidth || 0, Math.max(0, r - l));
      const centre = Math.min(Math.max(hr.width / 2, l + pw / 2), r - pw / 2);
      const next = { centre: Math.round(r - l < pw ? (l + r) / 2 : centre), room: Math.round(r - l) };
      setPillLane((prev) => (prev && prev.centre === next.centre && prev.room === next.room ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      ro.observe(host);
      ro.observe(bar);
      host.querySelectorAll("[data-testid='map-sites-panel'], [data-testid='map-layers-panel']").forEach((el) => ro.observe(el));
    }
    window.addEventListener("resize", measure);
    return () => { if (ro) ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [narrow, visible, isActive, sitesPanelOpen, layersPanelOpen, panelTab]);

  /* B831778 (NEW-3) — THE LOAD-BEARING REQUIREMENT: what's DRAWN on the map is independent of
   * which rail tab (or toolbar switch position) is active. Two plain checkboxes, both ON by
   * default, live in the Imagery & layers panel below; the site/comp map-layer effects filter on
   * these — and ONLY these — never on `mode`. Switching tabs changes what you BROWSE and what an
   * add-action is ABOUT; it must never change what's PAINTED. (Michael: "If selecting the Comps
   * tab hides site pins, the design has failed.") */
  const [showSitesLayer, setShowSitesLayer] = useState(() => {
    try { return localStorage.getItem("planarfit:mapShowSites:v1") !== "0"; } catch (_) { return true; }
  });
  const [showCompsLayer, setShowCompsLayer] = useState(() => {
    try { return localStorage.getItem("planarfit:mapShowComps:v1") !== "0"; } catch (_) { return true; }
  });
  // NEW-1 (Records filter) — the ids the Records list currently shows, or null when nothing narrows it.
  // The comp MARKERS follow it; `comps` itself (the KMZ export, everything else) stays the full list.
  const [visibleCompIds, setVisibleCompIds] = useState(null);
  const mapComps = useMemo(() => (visibleCompIds ? comps.filter((c) => visibleCompIds.has(c.id)) : comps), [comps, visibleCompIds]);
  // NEW-1 (owner pick "S1", 2026-12-14) — "Show on map" from a comp record. `shownCompId` is the comp
  // the map was asked to show: it is ALWAYS drawn (even with the Comps layer off or a Records filter
  // hiding it, with a note saying so — compMapJump.js); `compBackPill` is the phone's way back to the
  // record after the panel folded away to reveal the map.
  const [shownCompId, setShownCompId] = useState(null);
  const [compBackPill, setCompBackPill] = useState(false);
  const drawnComps = useMemo(() => drawnCompsFor({ showCompsLayer, mapComps, comps, shownCompId }), [showCompsLayer, mapComps, comps, shownCompId]);
  const compJumpWhy = compJumpNote({ showCompsLayer, mapComps, shownCompId });
  const toggleShowSitesLayer = (v) => { setShowSitesLayer(v); try { localStorage.setItem("planarfit:mapShowSites:v1", v ? "1" : "0"); } catch (_) {} };
  const toggleShowCompsLayer = (v) => { setShowCompsLayer(v); try { localStorage.setItem("planarfit:mapShowComps:v1", v ? "1" : "0"); } catch (_) {} };
  const [hoverRow, setHoverRow] = useState(null);
  // Jurisdiction for the Layers panel — follows the map's current area (B13). NEW-1: seeded
  // from where the map is about to OPEN rather than from a hardcoded "harris", so a
  // Colorado-only account never flashes a Harris County panel before the first `moveend`.
  const [viewCounty, setViewCounty] = useState(() => { const c = landingView(sites).center; return countyForView(c[0], c[1]); });
  const [viewState, setViewState] = useState(null); // NEW-2 — the state the map centre is in (see the LayerPanel prop below)
  /* NEW-1 (Imagery & Layers) — where the map is looking, rounded to ~3 miles so a pan only re-renders when it crosses a cell: the declared
   * region scope (Houston-only sources) reads it. Null until the first move settles = unknown = every row shows (fail open). */
  const [viewLoc, setViewLoc] = useState(null);
  /* …and WHAT THE MAP DRAWS from the saved choice (Hide Layers + a layer left on where its source cannot serve are not drawn). The saved
   * `overlays` stays what the checkboxes show; everything that paints or identifies reads `overlaysDrawn`. */
  const overlaysDrawn = useDrawnOverlays(overlays, viewState, viewLoc);
  overlaysRef.current = overlaysDrawn; // the once-bound raster hover handlers read the DRAWN set
  const [nameFilter, setNameFilter] = useState(""); // type-to-filter the list by name
  // LOCATIONS-MAP-CARD FIX — the Dashboard's "N projects' location(s) need fixing" line lands
  // here with `focusMissingLocations` set; while true the Sites list below narrows to exactly the
  // projects with no origin, so arriving here actually answers "which ones" instead of handing
  // back the same unfiltered list a plain tab click would. Cleared by the "Show all" chip.
  const [locationFilterOnly, setLocationFilterOnly] = useState(false);
  useMapFocusRequests({ pendingCompAnchor, focusCompId, focusMissingLocations, setPanelTab, setSitesPanelOpen, setLocationFilterOnly });
  // B855952/B855953/B855954 (NEW-1/NEW-2/NEW-3) — the Sites panel's own cross-device arrangement:
  // which group order the user dragged into, which groups are collapsed, and which sites are
  // pinned to the top. ONE account-scope bag (lib/userPrefs.js's `sitesPanel`), same
  // load-then-commit shape SitePlanner.jsx's `userPrefs`/`commitUserPrefs` already uses for
  // Standards — instant local paint from the mirror, replaced by the real cross-device value once
  // the account row loads, LOUD (never silent) on a failed write.
  // B1953793 — read from the ONE shared prefs store (never a private useState copy), so a pin made
  // in the header switcher / another tab shows here without a reload.
  const acctPrefs = useSyncExternalStore(subscribePrefs, getPrefsSnapshot, getPrefsSnapshot);
  const sitesPanelPrefs = acctPrefs.sitesPanel;
  const [prefsSaveWarn, setPrefsSaveWarn] = useState(null);
  const prefsSaveWarnTimer = useRef(null);
  useEffect(() => () => clearTimeout(prefsSaveWarnTimer.current), []);
  // `reducer` runs on the freshest prefs (mirror now, account row at write time) — only the keys it
  // touches change, so a stale view can never revert another surface's key (B1953793).
  const commitAcctPrefs = (reducer) => {
    updateUserPrefs(myUid, reducer).then((res) => {
      // "Not signed in" is the ordinary, expected state for arranging this panel signed out (the
      // header's own "Cloud off" chip already says so) — never a failure to warn about on every
      // single pin/collapse/drag. LOUD-FAILURE is for a SIGNED-IN write that genuinely couldn't
      // reach the account.
      if (res.ok || res.error === "not signed in") return;
      clearTimeout(prefsSaveWarnTimer.current);
      setPrefsSaveWarn(`⚠ Saved on this computer only — couldn't reach your account (${res.error}).`);
      prefsSaveWarnTimer.current = setTimeout(() => setPrefsSaveWarn(null), 7000);
    });
  };
  const patchSitesPanel = (patch) => commitAcctPrefs((p) => setSitesPanelPref(p, patch));
  const groupCollapsedFor = (st) => !!sitesPanelPrefs.collapsed[st];
  const toggleGroup = (st) => patchSitesPanel({ collapsed: { ...sitesPanelPrefs.collapsed, [st]: !groupCollapsedFor(st) } });
  // NEW-2 — pinned site ids, most-recently-pinned first. A pinned site LEAVES its status group
  // (rendered in the Pinned section instead) rather than appearing twice.
  const pinnedIds = sitesPanelPrefs.pinned;
  // NEW-3 — the user's drag order for the five status groups; empty = today's default order.
  // Any status not named (a future status type) is appended at the end, never dropped.
  const orderedStatuses = useMemo(() => {
    const saved = sitesPanelPrefs.order.filter((s) => STATUSES.includes(s));
    if (!saved.length) return STATUSES;
    return [...saved, ...STATUSES.filter((s) => !saved.includes(s))];
  }, [sitesPanelPrefs.order]);
  const [hoverGroup, setHoverGroup] = useState(null); // status key whose drag handle should show
  const [dragGroup, setDragGroup] = useState(null);   // status key currently being dragged
  const moveGroup = (st, dir) => {
    const cur = orderedStatuses;
    const i = cur.indexOf(st), j = i + dir;
    if (i < 0 || j < 0 || j >= cur.length) return;
    const next = cur.slice();
    [next[i], next[j]] = [next[j], next[i]];
    patchSitesPanel({ order: next });
  };
  const dropGroup = (targetSt) => {
    if (!dragGroup || dragGroup === targetSt) return;
    const cur = orderedStatuses;
    const from = cur.indexOf(dragGroup), to = cur.indexOf(targetSt);
    if (from < 0 || to < 0) return;
    const next = cur.slice();
    next.splice(from, 1);
    next.splice(to, 0, dragGroup);
    patchSitesPanel({ order: next });
    setDragGroup(null);
  };
  // NEW-1 — largest first / A–Z / recently touched, applied WITHIN each group (and within Pinned).
  const acresOf = (s) => { const b = siteBoundaryInfo(s, parcelSummary); return b.known && b.hasBoundary ? b.acres : -1; };
  const nameOf = (s) => (s.site || s.name || "Untitled site").toLowerCase();
  // B845089 (NEW-2) — the group's real last EDIT (max(site_elements.updated_at) across every plan
  // in the project), never `s.updatedAt` (`sites.updated_at`) — that column only advances on a
  // header change, not a drawing edit, so sorting by it made "Recently touched" mean "recently
  // opened" instead. `null` (unresolved fetch) sorts as if never touched, not as most-recent.
  const lastEditedOf = (s) => (lastEditedByGroup ? (lastEditedByGroup[s.groupId || s.id] ?? null) : null);
  const sortRows = (rows) => {
    const arr = rows.slice();
    if (sitesPanelPrefs.sort === "largest") arr.sort((a, b) => acresOf(b) - acresOf(a));
    else if (sitesPanelPrefs.sort === "az") arr.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    else arr.sort((a, b) => (lastEditedOf(b) ?? 0) - (lastEditedOf(a) ?? 0)); // "recent"
    return arr;
  };
  const setSitesSort = (sort) => patchSitesPanel({ sort });
  const [statusMenu, setStatusMenu] = useState(null); // {site, x, y} — right-click status picker
  const [compMenu, setCompMenu] = useState(null);     // {comp, x, y} — right-click-on-a-comp-marker menu (KMZ site-record export) (B711329)
  const [hoverLL, setHoverLL] = useState(null);       // {lat, lng} — live "you are here" GPS readout (B683)
  // B706 / NEW-2: always a STATE, never silence. `zoom` picks the lattice band the cursor
  // tile is warmed at, so with contours on it's the tile they already fetched.
  const hoverEl = useGroundElevation(hoverLL, { zoom });
  const [renaming, setRenaming] = useState(null);     // {id, name} — the site row being inline-renamed (B158)
  const skipRenameBlurRef = useRef(false);            // Esc cancels without the trailing blur committing
  const renameRowRefs = useRef(new Map());            // site id -> its row's DOM node, for the scroll-into-view below (NEW-1)
  const [parcelInfo, setParcelInfo] = useState(null); // {status:'found'|'none'|'unavailable', label, addr, acct, acres, attrs, county, key, backup} — address-search result (B233)
  const [backupNotice, setBackupNotice] = useState(null); // {county} — set when a click was answered by the statewide backup because the county's own server was down (B244)
  const [cachedNotice, setCachedNotice] = useState(null); // {county, asOf} — set when a click was answered by the Drive PARCEL SNAPSHOT because the live county server was unreachable (B629)
  // overlays / setOverlays are app-shared (lifted to App) so toggles reflect on both pages.
  const overlayRefs = useRef({}); // key -> live esri dynamicMapLayer (this map's instances)
  const [coverage, setCoverage] = useState({}); // id -> "in"|"out"|"unknown" (NEW-1; picker-only)
  const [selected, setSelected] = useState([]); // [{key, rings:[[ [lon,lat],…] ], latlngsList:[[ [lat,lng],…] ], addr, acct, attrs, county}] — rings = every outer part (multipart-safe)
  useEffect(() => { selectedRef.current = selected; }, [selected]);

  // Apply a status to a site (group), then refresh — closes the right-click menu.
  const setStatus = (siteId, st) => { onSetStatusRef.current && onSetStatusRef.current(siteId, st); setStatusMenu(null); };
  // Commit an inline site rename (B158): trim, ignore an empty/unchanged name, persist via the
  // group-rename flow threaded from SitePlannerApp. Cancel just clears the editor.
  const commitRename = (id, raw, original) => {
    const name = (raw || "").trim();
    setRenaming(null);
    if (!name) { announceNameNotice(validateName(name, "project").error); return; }
    if (name !== original) onRenameSiteRef.current && onRenameSiteRef.current(id, name);
  };
  const cancelRename = () => { skipRenameBlurRef.current = true; setRenaming(null); };
  /* NEW-1 — every entry point that starts a rename goes through here, not through a bare
   * `setRenaming(...)`. The inline editor `setRenaming` arms lives on the site's OWN ROW inside
   * the Sites tab (see `siteRow` below) — a right-click on a SITE'S MAP MARKER opens the SAME
   * status/pin/rename/delete menu regardless of which rail tab is showing (the marker layer is
   * gated only on the "Sites" checkbox, never on `panelTab` — B831778), so choosing "Rename…"
   * while the Comps tab is active used to arm `renaming` with nothing anywhere to put the caret
   * into: the row it belongs to was never mounted. This puts every other piece of panel state
   * that could hide the row back where it needs to be FIRST, in the same batched update, so the
   * editor and the row it lives on always appear together. */
  const startSiteRename = (s) => {
    setPanelTab("site");
    if (!sitesPanelOpen) toggleSitesPanel();
    if (!passListed(s)) { setNameFilter(""); setLocationFilterOnly(false); }
    if (!isProjectPinned(pinnedIds, s) && groupCollapsedFor(statusOf(s))) toggleGroup(statusOf(s));
    setRenaming({ id: s.id, name: s.site || s.name || "" });
  };
  // The row+editor above land in the SAME commit that opened/expanded/switched to reach them, so
  // by the time this runs the ref is already registered — scroll it fully into view (any/every
  // ancestor scroller: the outer panel scroll, the group's own, or the Pinned section's) so a row
  // buried in a long list or a long-collapsed group is never merely "focused off-screen". The
  // input's own `autoFocus` (see `siteRow`) puts the caret in on the same mount — nothing further
  // is needed for that half.
  useLayoutEffect(() => {
    if (!renaming) return;
    renameRowRefs.current.get(renaming.id)?.scrollIntoView({ block: "nearest" });
  }, [renaming]);

  // ── Team sharing (share a project with a team) ──────────────────────────────
  const { myUid, myTeams, refreshTeams, teamName } = useMyTeams();
  // NEW-COMPS-CARD — Michael's own "per year / per month" choice (the Dashboard Comps card's
  // toggle), read here so a comp marker's map tooltip never disagrees with it. Read-only: this
  // map carries no second toggle of its own. Re-runs once `myUid` resolves from null -> a real
  // id, same as the account-scoped loads just below.
  const [compsRatePeriod, setCompsRatePeriod] = useState("annual");
  useEffect(() => {
    let live = true;
    loadCompsRatePeriod(myUid).then(({ period }) => { if (live) setCompsRatePeriod(period); });
    return () => { live = false; };
  }, [myUid]);
  // NEW-2 — a confirmation the owner asked for: "not really clear that it's sharing anything."
  // B2671385 — the confirmation is the APP toast built by `shareToast` (shareResultText.js), the same
  // one the header door of the one project menu raises; it used to be a green banner of its own here,
  // so the same action confirmed in two different places depending on where you shared from.
  const appToast = useToast();
  // Open the per-project menu and refresh the team list so newly-created teams appear.
  const openSiteMenu = (s, x, y) => { setStatusMenu({ site: s, x, y }); refreshTeams(); };
  const cancelPinPlacing = useCallback(() => { setPlacingCompPin(false); setPinDecideArmed(false); }, []);
  useMapEscapeKeys({ statusMenu, setStatusMenu, compMenu, setCompMenu, calibration, setCalibration, activeOverlayId, setActiveOverlayId, placingPin: placingCompPin, cancelPinPlacing });
  useCalibrationMarkers({ mapRef, calibration, COMP_ACCENT, ON_COMP_ACCENT });
  // A comp's county key -> "County, ST" (mirrors CompsPanel.jsx's own countyEntry/countyDisplayName
  // — kept as a small local copy rather than a cross-component import, same as that file's own
  // note on why this stays self-contained).
  const countyDisplayName = (key) => {
    const rec = key ? COUNTIES[key] : null;
    return rec?.label ? rec.label.split(" ·")[0].trim() : key || null;
  };
  const countyEntryFor = (key) => {
    const rec = key ? COUNTIES[key] : null;
    if (!rec) return null;
    return { name: rec.label ? rec.label.split(" ·")[0].trim() : null, state: rec.state || null };
  };

  // B2010352 (NEW-1/2/3) — the balloon/feature assembly lives in the PURE shared/comps/lib/
  // siteRecordKml.js now (it was closures here, unreachable by any test). This file only gathers
  // inputs. `compLocationText` below is the panel's Location for a comp: the reverse-geocoded
  // address from the same persisted cache the comp panel reads (fetched + persisted when absent),
  // through the one resolver `compLocationFor` — never the APN.
  const compLocationText = async (c) => {
    const { compLocationFor } = await import("../../shared/comps/lib/compLocationText.js");
    const { pinCacheKey, readPinAddrStorage, persistPinAddr } = await import("../../shared/comps/lib/pinAddrCache.js");
    let resolvedAddress = null;
    const key = c.anchor && c.anchor.kind !== "site_plan" ? pinCacheKey(c.anchor) : null;
    if (key) {
      resolvedAddress = readPinAddrStorage()[key] || null;
      if (!resolvedAddress) {
        try {
          const ans = await reverseGeocodeLatLon(c.anchor.lat, c.anchor.lon);
          resolvedAddress = ans?.label || null;
          if (resolvedAddress) persistPinAddr(key, resolvedAddress);
        } catch { resolvedAddress = null; } // falls back to county/coordinates, exactly as the panel does
      }
    }
    return compLocationFor(c.anchor, { overlaysById, countyEntry: countyEntryFor, resolvedAddress });
  };

  // Right-click a comp marker (the green diamond, or any other comp type) -> export its OWNING
  // SITE RECORD — the project + every comp attached to it, per the owner's own scope ("this is
  // supposed to be geared more toward exporting the site records, not necessarily the plans" /
  // "it's a right click on the green diamond only, I won't be trying to export the entire
  // database by this method"). B711329 — the KML/KMZ export B711328's own follow-up carved out.
  const exportCompSiteRecordKmz = async (comp) => {
    setCompMenu(null);
    try {
      const { buildKmz, kmzFilename, KMZ_MIME } = await import("../../shared/comps/lib/kmlExport.js");
      const { siteRecordKmlFeatures } = await import("../../shared/comps/lib/siteRecordKml.js");
      const download = (bytes, filename) => {
        const blob = new Blob([bytes], { type: KMZ_MIME });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
      };

      // The panel's Location text for each exported comp, resolved up front (see compLocationText).
      const locations = new Map();
      const loadLocations = (list) => Promise.all(list.map(async (c) => { locations.set(c.id, await compLocationText(c)); }));

      // `sites` (the `siteGroups` prop) is filtered to role === "pursuit" — most comps' owning
      // sites are "tracked" market-intel records that never appear there, so the lookup needs the
      // FULL, every-role list (`allSites`, the same `loadSitesList()` result
      // `resolveOrCreateTrackedSiteForComp`/`compSiteMatch.js` already require "every role" from),
      // falling back to `sites` only if a caller hasn't threaded it through.
      const siteSource = allSites || sites;
      const site = comp.projectId ? siteSource.find((s) => (s.groupId || s.id) === comp.projectId || s.id === comp.projectId) : null;

      // The premise this whole feature reads the right-click as ("export the comp's OWNING SITE
      // RECORD, with every sibling comp on it") only holds when that site is resolvable from what
      // this map already has loaded. When it isn't — the comp predates B1165441's auto-attach, or
      // its site simply isn't in the currently-loaded list — fall back to exporting the one comp
      // alone, and SAY so (never a silent narrower export).
      if (!site) {
        const name = comp.title || compHeadline(comp, compsRatePeriod);
        await loadLocations([comp]);
        const feats = siteRecordKmlFeatures({
          siteName: name, site: null, boundary: { known: false, hasBoundary: false, acres: 0, rings: [] },
          comps: [comp], locationFor: () => locations.get(comp.id), ratePeriod: compsRatePeriod,
        });
        download(buildKmz(name, feats), kmzFilename(name));
        setErr(`This comp isn't linked to a site record yet — exported just "${name}" on its own.`);
        return;
      }

      const siblingComps = comps.filter((c) => c.projectId && c.projectId === comp.projectId);
      const siteName = site.site || site.name || "Site record";
      const boundary = siteBoundaryInfo(site, parcelSummary);
      const parcelRows = siteDrawParcels(site, parcelSummary).filter((p) => p && p.active !== false && Array.isArray(p.points) && p.points.length >= 3);

      const projPt = site.origin ? (pt) => {
        const [la, ln] = feetToLatLng(pt, site.origin.lat, site.origin.lon);
        if (!Number.isFinite(la) || !Number.isFinite(ln)) {
          throw new Error("a site parcel vertex could not be reprojected to a valid lat/long — export aborted so the file can't be silently misregistered");
        }
        return [ln, la];
      } : null;

      const parcelRings = projPt ? parcelRows.map((p, i) => ({
        ring: p.points.map(projPt),
        name: p.addr || (parcelRows.length > 1 ? `${siteName} (parcel ${i + 1})` : siteName),
        acct: p.acct || null,
      })) : [];
      // The outside of the whole site, drawn heavier than the lines between lots.
      const outline = projPt ? (await import("./lib/siteOutline.js")).siteOutlineRings(parcelRows.map((p) => p.points)).map((ring) => ring.map(projPt)) : [];

      // Best-effort: the project's filed documents, listed by NAME only (never the file itself —
      // owner: "except for the full PDF file of course"). Signed-out / a failed read / no
      // Supabase config all degrade to "not attempted" (the Documents section is simply omitted)
      // rather than a false "no documents on file" — this is an enrichment, never the reason the
      // core export (the site + its comps) would fail or block.
      let documents = null;
      try {
        const { listReviews } = await import("../doc-review/lib/reviewStore.js");
        const rows = await listReviews();
        documents = (rows || []).filter((r) => r.project_id === comp.projectId).map((r) => ({ name: r.sfile || r.title || "Untitled file" }));
      } catch { documents = null; }

      await loadLocations(siblingComps);

      const features = siteRecordKmlFeatures({
        siteName,
        site: {
          role: roleOf(site) === "tracked" ? "Tracked" : "Pursuit",
          status: STATUS_META[statusOf(site)]?.label || statusOf(site),
          county: site.county ? countyDisplayName(site.county) : null,
          origin: site.origin || null,
        },
        boundary: { known: boundary.known, hasBoundary: boundary.hasBoundary, acres: boundary.acres, rings: parcelRings, outline },
        comps: siblingComps,
        locationFor: (c) => locations.get(c.id),
        ratePeriod: compsRatePeriod,
        notes: mapNotes || [],
        projectId: comp.projectId,
        documents,
      });
      if (!features.length) { setErr("Nothing to export yet — this site record has no boundary and no located comps."); return; }
      download(buildKmz(siteName, features), kmzFilename(siteName));
    } catch (e) {
      setErr(`Couldn't build the Google Earth file: ${(e && e.message) || "unexpected error"}.`);
    }
  };

  // Share a project (site group) with a team, or make it private again (teamId=null).
  const doShare = async (site, teamId) => {
    const gid = site.groupId || site.id;
    const label = site.site || site.name || "This project";
    // What to say after the write is `shareResultText.js` (shared with the header door of the same menu): it
    // branches on the NAMED outcome, never a row count, and a half-landed write says so (LOUD-FAILURE).
    let m, r;
    try {
      m = await import("./lib/shareResultText.js");
      r = await m.runShare(gid, teamId, { label, teamName: teamId ? teamName(teamId) : undefined });
    } catch (_) {
      setStatusMenu(null);
      appToast.show({ kind: "error", text: "Couldn't update sharing — check your connection and try again.", dedupeKey: "project-share-result", testId: "project-share-result", ttlMs: 12000 });
      return;
    }
    setStatusMenu(null);
    // One toast slot (shareToast's dedupeKey): an error and a confirmation never both stand.
    appToast.show(m.shareToast(r));
    if (r.refresh) onSharedChange && onSharedChange();
  };
  // The name filter (case-insensitive substring on the site/plan name) — B855952 (NEW-1) removed
  // the status chip filter outright (collapsing a group is the filter now; see the Sites-panel
  // render below), so this was the only list-narrowing predicate until the one below joined it.
  const nf = nameFilter.trim().toLowerCase();
  const passName = (s) => !nf || (s.site || s.name || "").toLowerCase().includes(nf);
  // LOCATIONS-MAP-CARD FIX — the second (and, until now, only ever off) list-narrowing predicate:
  // while `locationFilterOnly` is set (via `focusMissingLocations` above, or the header chip),
  // only sites with no `origin` pass. Combined with `passName` via `passListed`, never in place
  // of it, so the name filter still works while this is active.
  const passLocation = (s) => !locationFilterOnly || !s.origin;
  const passListed = (s) => passName(s) && passLocation(s);
  // B1165440 (defense-in-depth on B1156864/NEW-1 — an adversarial review of PR 1424 found
  // "tracked" sites (market intel only — a comp, an asking price with nothing transacted)
  // sitting in the Pursuit group on planyr.io) — the caller (SitePlannerApp's `siteGroups`)
  // already filters to role "pursuit" before handing this component its `sites` prop, but this
  // panel is the one place the reported symptom actually surfaced, so the guard is asserted again
  // at the point of use rather than trusted from upstream alone. This also closes the second half
  // of that review's finding on its own: a tracked record never reaches `statusOf`'s status-group
  // buckets here at all, so a null `status` on one can never be defaulted into "Pursuit."
  const pursuitSites = useMemo(() => sites.filter((s) => roleOf(s) === "pursuit"), [sites]);

  // NEW-1 / B2671329 — pins that sit on the SAME ground (a parcel-anchored comp, a note on that
  // parcel, the site's own pin, a park's buildings sharing one coordinate) form a STACK drawn ON ITS
  // TRUE POINT with a count badge; the badge fans it out until the map next zooms (lib/pinCluster.js
  // says why: the old fixed screen-pixel nudge made pins slide against the map on every zoom).
  // Priority: site, then comps, then notes. Only what is actually painted counts (layer checkboxes +
  // name filter). Held by signature so the marker effects rebuild only when a stack really changes.
  const [fannedStack, setFannedStack] = useState(null);
  const toggleStack = (key) => setFannedStack((cur) => (cur === key ? null : key));
  const pinOffsetsRef = useRef(new Map());
  const pinOffsets = useMemo(() => {
    const pts = [];
    if (showSitesLayer) for (const s of pursuitSites.filter(passName)) {
      if (!s.origin) continue;
      const a = siteAnchorLatLon(s, siteDrawParcels(s, parcelSummary)) || s.origin;
      pts.push({ id: `site:${s.id}`, lat: a.lat, lon: a.lon });
    }
    // A parcel-anchored comp / note is DRAWN at its land's centre (lib/shapeCenter.js), so it stacks where it is drawn.
    for (const c of drawnComps) { const a = anchorDisplayLatLon(c?.anchor); if (a) pts.push({ id: `comp:${c.id}`, lat: a.lat, lon: a.lon }); }
    if (showNotesLayer) for (const n of mapNotes) { const a = anchorDisplayLatLon(n?.anchor); if (a) pts.push({ id: `note:${n.id}`, lat: a.lat, lon: a.lon }); }
    const next = pinStacks(pts);
    return pinStacksSig(next) === pinStacksSig(pinOffsetsRef.current) ? pinOffsetsRef.current : next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pursuitSites, parcelSummary, drawnComps, mapNotes, showSitesLayer, showNotesLayer, nameFilter]);
  pinOffsetsRef.current = pinOffsets;
  const placeOf = (id) => pinPlacement(pinOffsets, id, fannedStack);
  // A fan is only ever open at the zoom it was opened at: the map starting to zoom, or a press on
  // empty map, puts the stack back. Fanned pins sit a fixed screen distance from their point, so a
  // fan left open through a zoom would slide against the aerial (B2671329, the bug this replaces).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fannedStack == null) return undefined;
    const close = () => setFannedStack(null);
    map.on("zoomstart", close); map.on("click", close);
    return () => { map.off("zoomstart", close); map.off("click", close); };
  }, [fannedStack]);
  useEffect(() => {
    if (fannedStack != null && ![...pinOffsets.values()].some((s) => s.key === fannedStack)) setFannedStack(null);
  }, [pinOffsets, fannedStack]);

  /* NEW-1 (owner pick "S1", 2026-12-14: "the comp should have an option to take me to where it is on
   * the map") — the record's map-pin button, and the Dashboard / feed arrivals, land here. The map
   * flies to the comp (never zooming out), the pin draws selected with its ring, a stack it hides in
   * fans open once the flight ends (a fan closes on zoomstart, so it can only open after), and on a
   * phone the Records panel folds away so the map is visible, with a "Back to record" pill. */
  const compJumpLayersRef = useRef(null); // non-null while a phone jump folded Layers: the value to restore
  const restoreLayersAfterCompJump = () => {
    if (compJumpLayersRef.current != null) { setLayersPanelOpen(compJumpLayersRef.current); compJumpLayersRef.current = null; }
  };
  const showCompOnMap = (comp) => {
    const m = mapRef.current;
    const a = anchorDisplayLatLon(comp && comp.anchor); // the point the pin is DRAWN at (its land's centre)
    if (!m || !a || !Number.isFinite(a.lat) || !Number.isFinite(a.lon)) return;
    setShownCompId(comp.id);
    if (narrow) {
      // On a phone the Records panel AND an open Layers panel both cover the map, so both fold
      // for the jump (live check, V2671321: the comp's pin sat under the Layers panel's bottom
      // edge). The Layers fold is a temporary yield like the Adjust one above: it never writes
      // `planarfit:layersPanelClosed:v1`, and "Back to record" restores it.
      setSitesPanelOpen(false);
      setCompBackPill(true);
      setLayersPanelOpen((v) => { if (compJumpLayersRef.current == null) compJumpLayersRef.current = v; return false; });
    }
    const fanIfStacked = () => {
      const st = pinOffsetsRef.current && pinOffsetsRef.current.get(`comp:${comp.id}`);
      if (st && st.members.filter((id) => !String(id).startsWith("site:")).length > 1) setFannedStack(st.key);
    };
    m.once("moveend", () => setTimeout(fanIfStacked, 0));
    m.flyTo([a.lat, a.lon], compJumpZoom(m.getZoom()));
  };
  // The jump belongs to the record that asked for it: open another comp, or close the record, and the
  // forced pin, its note and the phone pill all go.
  useEffect(() => {
    if (shownCompId && selectedCompId !== shownCompId) { setShownCompId(null); setCompBackPill(false); }
  }, [selectedCompId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sitesPanelOpen) setCompBackPill(false); }, [sitesPanelOpen]);

  const clearHilites = () => {
    const map = mapRef.current;
    Object.values(hilitesRef.current).forEach((p) => map && map.removeLayer(p));
    hilitesRef.current = {};
  };

  /* create the map once */
  useEffect(() => {
    /* NEW-1 — the opening view is DERIVED from the user's own saved sites (see
     * `lib/landingView.js`), never hardcoded. This used to be `COUNTIES_MAP.harris`, so every
     * account on earth opened over Houston, Texas. Sites can still be loading at this instant
     * (the cloud list arrives later), which is fine: an account with nothing located yet is
     * exactly the continental-US case, and the effect below re-lands once the list is in —
     * but only while the user hasn't touched the map. */
    const cfg = landingView(sitesRef.current, viewportOf(elRef.current));
    // ⛔ B427408 — THE ZOOM CONTROL OWNS THE BOTTOM-LEFT CORNER AT EVERY BREAKPOINT, AND THE
    // BREAKPOINT BRANCH THAT USED TO LIVE HERE IS GONE ON PURPOSE.
    //
    // What was here before moved the control to `bottomleft` on a phone and left it at `topleft`
    // on desktop, with a comment that said in as many words: "Desktop is unchanged (top-left,
    // where the Your-sites panel sits over it as before)". The Your-sites panel is `top: 10,
    // left: 10, width: 232` — the SAME corner Leaflet puts `topleft` in — so on desktop the panel
    // covered the control completely: the owner could not press `+` at all, and only the bottom
    // sliver of `−` showed below the panel. The occlusion was seen, fixed for one breakpoint, and
    // knowingly left on the other.
    //
    // ⛔ NOT A z-index FIX. Raising the control above the panel just moves the collision — the
    // buttons would then sit on top of the site list and eat presses meant for it. The fix is a
    // corner nothing else claims, and there is exactly one: `topleft` is the sites panel (desktop)
    // / the search bar (phone), `topright` is the layers panel, `bottomright` is the scale bar.
    //
    // ONE POSITION, NO BRANCH — which is also the point. Two of the six defects in this block
    // exist because the desktop path was left behind while the phone path was fixed; a control
    // whose position does not depend on the breakpoint cannot drift apart again.
    // NEW-6 — "I can't zoom out far enough" was THIS, and only this: a hard `minZoom: 8` floor on
    // the Leaflet map. It was not the tile sources (both Esri World Imagery and USGS serve from
    // z0), not a bounds clamp (no `maxBounds` is ever set), and not the projection (one Web
    // Mercator for the whole world). At z8 the view spans a few counties, so there was no way to
    // pull back and see another state at all — you could only jump by picking a site.
    // z3 puts the continent on screen, which is what a two-state product needs.
    /* B2426464 ×2 — fadeAnimation:false: a tile level revealed while its tiles are still fading in is not drawn, so the NEXT zoom
       (the next wheel notch) started its frames late and slid off the imagery; see shared/map/steadyZoomLevels.js. */
    const map = L.map(elRef.current, { zoomControl: false, minZoom: 3, maxZoom: 21, fadeAnimation: false, ...FREE_ZOOM_OPTIONS }).setView(cfg.center, cfg.zoom);
    installCompactAttribution(map); // 2026-12-16 — one short credit line + an "ⓘ Sources" toggle, never the wall of every county's credit
    const detachFreeWheel = attachFreeWheelZoom(L, map); // NEW-1 — pinch lands where the fingers stop; a wheel notch stays one level
    const detachLockstep = lockstepZoomAnimation(map); // B2426464 ×3 — every layer moves together through a zoom (shared/map/lockstepZoom.js)
    if (typeof window !== "undefined" && window.__PLANYR_E2E) window.__mapFinderMap = map;
    // "Locate me" (NEW — mobile pinch/locate/telemetry lap): a 3rd button stacked directly below
    // the zoom control (same `bottomleft` corner — every OTHER corner is already claimed, per
    // mapChromeStack.js's rule; a control belongs beside the map's other controls, not fighting a
    // panel for a corner). Plain L.DomUtil/L.DomEvent rather than an L.Control subclass — this is
    // the file's first custom control and a bespoke class buys nothing a closure doesn't already.
    // ⛔ Added to the map BEFORE the zoom control on purpose — Leaflet's bottom-corner containers
    // stack a LATER-added control ABOVE an earlier one (measured: reversing this order put the
    // locate button above zoom's +/−, not below it), so "below" requires adding it first.
    // NEW-1/NEW-2 — the locate control (button, blue my-location marker, heading cone, permission
    // + timeout/watchdog defences) is ONE shared module, src/shared/map/locateControl.js; this map
    // only wires its messages and its own "far from every saved site" follow-up.
    const locateCtl = addLocateControl(L, map, {
      isAlive: () => !!mapRef.current,
      onNotice: showLocateNotice,
      onError: (msg) => setErr(msg),
      onStateChange: (st) => { if (st === "locating") setLocateFar(false); },
      onFix: (e) => {
        // STEEL-MAN ix — genuinely far from every saved site is the RIGHT place to fly to (it's
        // where the user is), but it must leave a way back rather than stranding the camera.
        if (sitesRef.current.length) {
          const lv = landingView(sitesRef.current, viewportOf(elRef.current));
          setLocateFar(lv.source === "sites" && milesBetween({ lat: e.latlng.lat, lon: e.latlng.lng }, { lat: lv.center[0], lon: lv.center[1] }) > CLUSTER_RADIUS_MI);
        }
      },
    });
    locateBtnRef.current = locateCtl.button;
    const detachPermWatch = () => locateCtl.destroy();
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    mapRef.current = map;
    L.control.scale({ imperial: true, metric: false, position: "bottomright", maxWidth: 130 }).addTo(map); // graphic scale (B96b)
    setZoom(map.getZoom());
    const onClick = (e) => {
      // NEW-1 (2026-10-08) — a tap on the map while the note composer is open is NOT a new pick: it
      // must neither re-aim the note (select a parcel, mark a pin) nor discard it. Save / Cancel are
      // the only exits; panning and zooming still work because they are not clicks.
      if (editingNoteRef.current) return;
      // NEW-7 — while a site plan is being calibrated EVERY map click is a calibration point (on the
      // drawing or off it: "Match 2 points" needs both), never a deselect / parcel pick / pin.
      if (calibRef.current) { calibClickRef.current && calibClickRef.current(e.latlng); return; }
      // NEW-1 (2026-09-08) — one armed pin, two callers, and they want different things from the
      // same click. The toolbar's "Drop a pin" is ground-first: the click MARKS the point and the
      // decide bar then asks what it is. The comps panel's armed Location cell is not a question —
      // that row is already a comp waiting for its anchor — so it still places directly.
      if (placingCompPinRef.current) {
        if (pinDecideArmedRef.current) markDecidePinRef.current(e.latlng);
        else placeCompPinAtRef.current(e.latlng);
        return;
      }
      // Map Draw in place — every click while drawing is a corner (lot lines, pins and layers never take it).
      if (drawModeRef.current) { drawClickRef.current && drawClickRef.current(e); return; }
      // NEW-1 — ring at the cursor the moment the click lands; handleClick clears it on every exit.
      if (selectModeRef.current) {
        /* 2026-12-16 — a click from the whole-continent view lands on thousands of lots at once: it used to route to every county there
         * (lag) and name whatever county sat under the cursor ("Rapides Parish has no parcel map…"). Too far out to mean one lot: say so. */
        if (map.getZoom() < SELECT_MIN_ZOOM) { setErr("Zoom in closer to pick a lot."); return; }
        // B2335056 — the ring rides the tapped LAT/LNG, re-projected on every map move/zoom, not the screen pixel.
        const track = {
          project: () => { const r = containerEl.getBoundingClientRect(); const pt = map.latLngToContainerPoint(e.latlng); return [r.left + pt.x, r.top + pt.y]; },
          subscribe: (cb) => { map.on("move zoom viewreset", cb); return () => map.off("move zoom viewreset", cb); },
        };
        handleClick(e.latlng, e.originalEvent ? startClickAck(e.originalEvent.clientX, e.originalEvent.clientY, track) : null);
        return;
      }
      // A background click (nothing else claimed it) deselects a site plan armed for editing —
      // its own image click already stops propagation before this ever runs (B848496 NEW-2).
      // B2163346 — …but not the click a handle drag's own release produces (it would disarm the plan mid-edit).
      if (activeOverlayIdRef.current && !gestureJustEnded()) setActiveOverlayId(null);
    };
    const onZoom = () => setZoom(map.getZoom());
    // Resolve the Layers-panel jurisdiction from the map's current area (B13): pick the
    // county whose extent covers the view centre, so utility overlays are right outside
    // Houston too.
    // NEW-1 — this read `candidateCountiesForPoint(...)[0]`, whose out-of-bbox answer is
    // harris-first BY CONTRACT (click routing depends on that order). With the landing view
    // now derivable to Denver — or to the whole country — that made the panel claim Harris
    // County over Colorado and over Kansas. `countyForView` answers the jurisdiction question
    // on its own terms: bbox hit, else the nearest county IN THE POINT'S OWN STATE.
    const onMove = () => {
      const c = map.getCenter();
      setViewCounty(countyForView(c.lat, c.lng));
      // NEW-2 — the state the view is in, resolved with NO network (siteRegion.js is envelope
      // math). It has to hold when every GIS endpoint is down, which is exactly when a site
      // falls through to a default — the same reason coloradoRegions.js is network-free.
      setViewState(siteState({ lat: c.lat, lng: c.lng }));
      setViewLoc((prev) => {
        const lat = Math.round(c.lat * 20) / 20, lng = Math.round(c.lng * 20) / 20;
        return prev && prev.lat === lat && prev.lng === lng ? prev : { lat, lng };
      });
      // NEW-1 (the Texarkana/Chambers bug) — a parcel-source outage banner is a snapshot of
      // wherever the map WAS when the failing layer's request settled; nothing else ever
      // reconsiders it, so it can (and did, on the owner's own account) sit there naming a place
      // 300 miles from wherever the map has since been panned to. Every settle re-asks whether the
      // notice still names somewhere the view could plausibly be — and only retracts it if the
      // banner on screen is still the EXACT text this ref remembers setting (an unrelated message
      // set by anything else since is left alone).
      const notice = sourceNoticeRef.current;
      if (notice && errRef.current === notice.message && !sourceNoticeStillPlausible(notice)) {
        setErr("");
        sourceNoticeRef.current = null;
      }
      // B1427664 — the same reconsideration, for the "outlines are still loading" tip: a slow
      // FAR-AWAY county's own layer must not keep the tip lit once the user has panned away from
      // it (the identical Texarkana-shaped trap the outage banner above already guards against).
      setSlowDisplayKeys((prev) => {
        if (!prev.size) return prev;
        let changed = false;
        const next = new Set();
        prev.forEach((k) => {
          if (sourceNoticeStillPlausible(displayNoticeShape(k))) next.add(k); else changed = true;
        });
        return changed ? next : prev;
      });
    };
    onMove();
    // NEW-1 — seed the zoom too, not just the centre. `zoom` starts null and only `zoomend`
    // wrote it, so before the user's first zoom the Layers panel had no idea what zoom it was
    // looking at and could not report a gated row as dormant at all.
    onZoom();
    /* B209502 — WARM THE COUNTY GEOMETRY, THEN ASK AGAIN.
     *
     * `countyForView` is synchronous and answers from whatever it has: before the polygon asset
     * is resident it returns the old bounding-box guess, and after it returns the real county.
     * Without this call the asset would never load at all and the whole point-in-polygon fix
     * would ship inert but green — the exact failure mode B1120 recorded (a feature that merged,
     * passed CI, and did nothing in production because nobody wired the one call site).
     *
     * The re-ask is what makes the load visible: the first resolve almost always happens before
     * the fetch lands, so a map that opened over Pearland would otherwise sit on "Harris" for the
     * whole session. Guarded on `cancelled` because a fast unmount must not set state. */
    let cancelled = false;
    loadCountyPolygons().then(() => { if (!cancelled && mapRef.current) onMove(); });
    /* Batch K stage 2 — and again when a state's county table lands (the heading county for a Kentucky view is only right once Kentucky's rows are in). */
    const offTablesMove = onParcelTablesLoaded(() => { if (!cancelled && mapRef.current) onMove(); });
    // NEW-1 — the moment the user drives the map themselves, the derived landing view is done
    // for the session. Deliberately keyed on real INPUT (a press, a wheel, a drag) rather than
    // Leaflet's `movestart`/`zoomstart`, which our own programmatic `setView` also fires.
    const markUserMoved = () => { userMovedRef.current = true; landedRef.current = true; };
    const onMouseMove = (e) => {
      // don't fight the grab cursor while panning; and only when Select parcels itself is what owns the cursor (not a pin drop)
      if (!selectModeRef.current || draggingRef.current || mapCursorBaseRef.current !== ADD_CURSOR && mapCursorBaseRef.current !== REMOVE_CURSOR) return;
      const inside = selectedRef.current.some((s) => (s.latlngsList || []).some((ll) => pointInPoly(e.latlng.lat, e.latlng.lng, ll)));
      setMapCursor(map.getContainer(), inside ? REMOVE_CURSOR : ADD_CURSOR);
    };
    const onDragStart = () => { draggingRef.current = true; setMapCursor(map.getContainer(), "grabbing"); };
    const onDragEnd = () => { draggingRef.current = false; setMapCursor(map.getContainer(), mapCursorBaseRef.current); };
    // Live "you are here" GPS readout (B683): the cursor's WGS84 lat/long, coalesced to one
    // update per animation frame so a fast mousemove can't thrash React. Cleared on mouse-out.
    // NEW-1 rides THIS handler — the contour under the cursor is answered from the same
    // already-throttled position, never a second mousemove listener.
    let llLatest = null, llPending = false;
    const onCoordMove = (e) => {
      llLatest = { lat: e.latlng.lat, lng: e.latlng.lng };
      if (llPending) return;
      llPending = true;
      requestAnimationFrame(() => {
        llPending = false;
        if (!llLatest) return;
        setHoverLL(llLatest);
        contourHover(map, llLatest);
      });
    };
    const onCoordOut = () => { setHoverLL(null); contourHover(map, null); };
    map.on("click", onClick);
    map.on("zoomend", onZoom);
    // 2026-12-16 — records any stray "Building …" / area box that appears during a zoom (strayLabelProbe.js).
    let offProbe = () => {};
    const onZoomStartProbe = () => { offProbe(); offProbe = watchForStrayLabels(); };
    map.on("zoomstart", onZoomStartProbe);
    map.on("moveend", onMove);
    map.on("mousemove", onMouseMove);
    map.on("mousemove", onCoordMove);
    map.on("mouseout", onCoordOut);
    // Owner decision 2026-10-22 (B2380112): NO right-click menu on the EMPTY map — the Google Earth export that lived
    // there (B684) is gone (the Site Planner's File ▾ is its one home), so the browser keeps its own right-click.
    map.on("dragstart", onDragStart);
    map.on("dragend", onDragEnd);
    // B64: track whether a pointer is currently pressed on the map, so the saved-site
    // layer is never torn down + rebuilt between a mousedown and mouseup (that destroys
    // the path that received the press and Leaflet swallows the click). On release, run
    // any deferred rebuild a tick later so the pending click dispatches first.
    const containerEl = map.getContainer();
    const onPress = () => { pressedRef.current = true; markUserMoved(); };
    const onRelease = () => {
      pressedRef.current = false;
      if (pendingRebuildRef.current) { const fn = pendingRebuildRef.current; pendingRebuildRef.current = null; setTimeout(fn, 0); }
      if (pendingCompsRebuildRef.current) { const fn = pendingCompsRebuildRef.current; pendingCompsRebuildRef.current = null; setTimeout(fn, 0); }
      if (pendingNotesRebuildRef.current) { const fn = pendingNotesRebuildRef.current; pendingNotesRebuildRef.current = null; setTimeout(fn, 0); }
    };
    containerEl.addEventListener("pointerdown", onPress);
    containerEl.addEventListener("pointerup", onRelease);
    containerEl.addEventListener("pointercancel", onRelease);
    /* ⛔ B1372144 — AND ON THE WINDOW TOO, because a press can legitimately END OUTSIDE THE MAP and
     * this flag is a LATCH: nothing else ever clears it. Measured while building the map-notes
     * layer, and it is NOT notes-specific — it strands the sites and comps rebuilds identically.
     * The case: press on the container (pressed = true), a menu or a card mounts UNDER THE CURSOR,
     * and the matching `pointerup` targets that instead — so the container's release listener never
     * fires. Every subsequent layer rebuild is then deferred FOREVER, and the next map click
     * flushes the whole backlog at once. Symptom, reproduced: a note saved straight after a
     * right-click was written, counted in the panel, and PAINTED NOWHERE until the user happened to
     * click the map again. A layer that silently stops repainting is exactly the class LOUD-FAILURE
     * exists to prevent, so the release is bound where a press always ends. A pointerup inside the
     * container reaches both listeners; the second is then a no-op. */
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
    containerEl.addEventListener("wheel", markUserMoved, { passive: true }); // NEW-1 — a scroll-zoom is the user driving too
    map.on("dragstart", markUserMoved);
    /* NEW-2 — hover/click identify for the RASTER-painted overlays. Bound once with the map;
       every gate is read live per event (see the refs above), so nothing here re-binds. */
    const detachRasterIdentify = attachRasterIdentifyLazy(map, {
      getOverlays: () => overlaysRef.current || {},
      // Respect the EXISTING per-layer health probe rather than adding a second liveness
      // mechanism: a layer whose dot already reads "failed" is not re-asked on every hover.
      layerHealthy: (id) => (layerStatusRef.current?.[id]?.state ?? null) !== "failed",
      // Parcel-select owns the pointer while it's on (the B98 rule) — the same gate the
      // vector boundary identify reads. Panning is gated inside attachRasterIdentify.
      identifyOk: () => !selectModeRef.current && !editingNoteRef.current && !drawModeRef.current,
    });
    return () => { cancelled = true; offTablesMove(); detachRasterIdentify(); detachPermWatch(); map.off("click", onClick); map.off("zoomend", onZoom); map.off("zoomstart", onZoomStartProbe); offProbe(); map.off("moveend", onMove); map.off("mousemove", onMouseMove); map.off("mousemove", onCoordMove); map.off("mouseout", onCoordOut); map.off("dragstart", onDragStart); map.off("dragend", onDragEnd); map.off("dragstart", markUserMoved); containerEl.removeEventListener("pointerdown", onPress); containerEl.removeEventListener("pointerup", onRelease); containerEl.removeEventListener("pointercancel", onRelease); window.removeEventListener("pointerup", onRelease); window.removeEventListener("pointercancel", onRelease); containerEl.removeEventListener("wheel", markUserMoved); detachFreeWheel(); detachLockstep(); if (typeof window !== "undefined" && window.__mapFinderMap === map) window.__mapFinderMap = null; map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* NEW-1 — LAND on the user's own market, once.
   *
   * The map is created before the site list is (the cloud list arrives later, and the map can
   * be created at zero size while the planner is the visible mode), so the derived view is
   * re-applied here the moment BOTH are real — and then never again. Two latches keep this an
   * opening position rather than a leash: `landedRef` (we've landed on real sites) and
   * `userMovedRef` (the user has taken the wheel). The `moveend` handler above re-resolves the
   * Layers-panel jurisdiction off the resulting position, so a Colorado landing reads Colorado.
   *
   * Blank-planner sites carry no `origin` and are filtered out inside `landingView`, so an
   * account whose only records are un-located plans still gets the honest country view.
   *
   * B1871472 — a session that boots straight into a project (`bootResume.js`'s resume) never
   * shows the Map view until the user clicks the "Map" breadcrumb from INSIDE that project, so
   * THIS is the first time this landing runs — and `activeSiteId` (the project just left; `goMap`
   * deliberately keeps it set, the Leaflet keep-alive optimization) is still live at that moment.
   * Landing on the DENSEST CLUSTER then means "click Map to go back" fits the owner's WHOLE
   * portfolio, not the project he was just looking at — on a 30+ site account that reads as
   * "zoomed out way too far, my sites are tiny or invisible" (the reported repro: from inside a
   * plan, click Map). Measured against the owner's own production site list: his ~35-site pursuit
   * portfolio spans Katy to Baytown and Sugar Land to Spring — an honest fit to ALL of it lands
   * 2-3 zoom levels wider than fitting just the ONE project, which is what "returning to the map"
   * actually means. So when a project is still active, frame just THAT one — the same "exactly
   * one site" case `landingView` already implements for a single-site account — falling back to
   * the whole-portfolio fit only if that project itself has no location yet. A cold, no-project
   * open (`activeSiteId` null — from the Dashboard, or a signed-out landing) is untouched. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || landedRef.current || userMovedRef.current) return;
    const vp = viewportOf(elRef.current);
    const returningSite = activeSiteId ? sites.find((s) => s && s.id === activeSiteId) : null;
    const framingSites = returningSite && locatedPoints([returningSite]).length ? [returningSite] : sites;
    const view = landingView(framingSites, vp);
    if (view.source !== "sites") return;   // nothing located yet — stay on the continental-US open
    map.setView(view.center, view.zoom, { animate: false });
    // Only LATCH on a real measurement. While the planner is the visible mode this container
    // has no size, so the fit ran against the fallback viewport; showing the market straight
    // away is right, but the next run with real dimensions may refine the zoom by a step.
    if (vp.measured) landedRef.current = true;
  }, [sites, visible, isActive, activeSiteId]);

  /* aerial imagery layer (swappable source) */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const bm = BASEMAPS[basemap] || BASEMAPS.esri;
    // detectRetina: request 2x-density (one-zoom-higher) tiles on HiDPI displays
    // so imagery is crisp instead of upscaled-and-soft. Keeps the Esri source. (B170)
    //
    // maxNativeZoom must DROP BY 1 on a retina/HiDPI display: detectRetina fetches one
    // zoom level HIGHER than the display zoom (it adds zoomOffset +1), so a plain
    // `maxNativeZoom: bm.maxNative` would, at deep zoom, ask the provider for a tile one
    // level past its native ceiling (Esri z20, USGS z17) — which arcgisonline/USGS
    // answer with the gray "Map data not yet available" PLACEHOLDER served as HTTP 200,
    // so the error-tile fallback never fires and the canvas fills with gray. Clamping
    // native to ceiling−1 on retina makes the highest fetch land on a REAL tile and lets
    // maxZoom:21 upscale it past that (slightly soft, never blank). Applies to EVERY
    // source in the dropdown via bm.maxNative. This is the same retina-offset fix B182
    // shipped for the planner-canvas backdrop (SitePlanner.jsx GEO_BASEMAP's
    // detailMaxNative); B220 brings it to the map-finder layer B182 missed. Do NOT drop
    // this in a refactor — the placeholder regresses SILENTLY (tiles return 200). (B220)
    // NEW-1 (B2018608): the density rule (detectRetina + ceiling-1) is ONE shared function now, and the
    // on-screen aerial carries the tone grade class (exports stitch their own canvas — never graded).
    // B2426464 ×2 — the new zoom's imagery level waits out of sight until the zoom lands (a cached tile level otherwise slides; shared/map/steadyZoomLevels.js)
    const layer = holdNewZoomLevels(withTileRetry(L.tileLayer(bm.tiles, {
      maxZoom: 21, attribution: bm.attr, crossOrigin: true, // NOT graded: the Site map keeps its own look (the grade is Hybrid-only)
     
      ...densityTileOptions(bm.maxNative, window.devicePixelRatio || 1),
    })));
    withPlaceholderFallback(layer); // never show the provider's "Map data not yet available" tile: draw the parent tile instead
    layer.setZIndex(1);
    throttleTilePruning(layer); // B854832's coalescing: with fadeAnimation off every loaded tile prunes, once per tile otherwise
    layer.addTo(map);
    // Seam fix (NEW-1): dark gap colour behind the aerial — added only once a REAL tile has painted, so an
    // empty/blocked map keeps the ordinary light backdrop it always had.
    const markGap = () => map.getContainer().classList.add(IMAGERY_GRADE.containerClass);
    layer.once("tileload", markGap);
    imageryRef.current = layer;
    /* NEW-6 — the SAME explicit ceiling the planner's two layers got in B1121. The Map view has
       its own Leaflet map and was left out of that work, and it is never unmounted (SitePlannerApp
       hides it with display:none deliberately, to keep it alive), so its `_tiles` map grew for the
       whole session with nothing but Leaflet's incidental pruning to shed it. Pure EVICTION: no
       retina change, no cap on what can be drawn — a shed tile re-fetches on demand, and
       `capTileCache` never evicts a CURRENT tile, so it cannot punch a hole in the view. */
    const detachCap = boundTileCache(layer, () => tileCacheLimit({
      containerW: (elRef.current && elRef.current.clientWidth) || 1024,
      containerH: (elRef.current && elRef.current.clientHeight) || 768,
      tileSizePx: (layer.getTileSize && layer.getTileSize().x) || 256,
      keepBuffer: MAP_KEEP_BUFFER,
    }));
    imageryCapRef.current = detachCap;
    // B844704 — see tileLifecycle.js armBlankTileHeal: a tile that errors past withTileRetry's
    // own budget is left permanently invisible by Leaflet itself; this notices and reloads it.
    const detachHeal = armBlankTileHeal(layer, { onHeal: reportBlankTileHealed(map, "map-finder-imagery") });
    imageryHealRef.current = detachHeal;
    return () => {
      layer.off("tileload", markGap);
      try { map.getContainer().classList.remove(IMAGERY_GRADE.containerClass); } catch (_) { /* container gone */ }
      detachCap(); imageryCapRef.current = null;
      detachHeal(); imageryHealRef.current = null;
      try { map.removeLayer(layer); } catch (_) {}
    };
     
  }, [basemap]);

  /* faint labels overlay (toggle) — initial opacity set from live zoom (B162)
   *
   * ⛔ B842928 — MUST track the imagery layer's `detectRetina` treatment, not just its native
   * ceiling. On a HiDPI display `detectRetina` makes the imagery layer fetch tiles ONE zoom
   * level DEEPER than the map's rounded zoom (drawn at half their CSS footprint to keep the
   * same geographic coverage — see the comment on the imagery effect above). This layer had NO
   * `detectRetina`, so its native tile zoom was always exactly ONE LEVEL BEHIND the imagery's —
   * road-name labels came from a coarser, half-density tile than the aerial beneath them, so
   * every label rendered visibly larger/blurrier than the imagery at the same zoom. Under real
   * network latency that structural one-level gap compounds: this layer's tiles are also the
   * heavier of the two (ArcGIS composites the road/label cartography server-side, tens of KB per
   * tile vs the imagery's pre-cached JPEGs), so a fast zoom-in can leave it several levels behind
   * — MEASURED live on the owner's account: pinned at z9 while the imagery reached z15, unchanged
   * across two further zoom-ins. Matching `detectRetina` (and deriving the retina-adjusted native
   * ceiling from the ACTIVE basemap the same way the imagery effect does, rather than a bare `19`
   * that was only ever correct for the default Esri source) removes the structural gap entirely —
   * both layers now request the same native zoom at every step of a zoom gesture, verified by
   * driving the real layer live (retired with the raster labels, NEW-1/B2018608).
   */
  // Which labels the Site Plan stack shows at this zoom — the ONE pure answer /food's default reads too
  // (shared/basemaps `siteStack`). Road lines + names are close-zoom only; never at metro zoom.
  const roadsOn = siteStack(zoom, { roads: labels, cityNames }).includes("roadNames");
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !roadsOn) return undefined;
    // Lazy: the helper (and MapLibre behind it) never rides the Site route's boot chunks.
    let cancelled = false, handle = null;
    import("../../shared/basemaps/vectorLabelLayer.js").then(({ addVectorLabels }) => {
      if (cancelled) return;
      handle = addVectorLabels(L, map, { mode: "site", includePois: false, decorateFallback: (layer) => throttleTilePruning(layer) }); // NEW-1: one prune per burst
      labelsRef.current = handle;
    }).catch((e) => console.error("MapFinder: vector labels failed to load", e));
    return () => { cancelled = true; if (handle) handle.remove(); labelsRef.current = null; };
     
  }, [roadsOn, basemap]);

  /* Label strength (B427410 ×3: the owner's own slider). The vector layer lives in its own pane, so the
   * slider is that pane's opacity — one knob, no per-layer fan-out. Zoom gating (road names from
   * neighbourhood-ish zoom, city names wide) is done by the vector STYLE's own minzoom per layer, so the
   * old "hide everything below PLACE_NAMES_MIN_ZOOM" raster gate is gone with the raster. */
  useEffect(() => {
    const map = mapRef.current;
    const pane = map && map.getPane && map.getPane("planyrVectorLabels");
    if (pane) pane.style.opacity = String(labelsOpacity);
  }, [labelsOpacity, labels, basemap, roadsOn]);

  /* State + country outlines at wide zoom (NEW-1) — the same shape as the label-opacity
     gate above and the `showPlans` switch below: one boolean derived from the live zoom,
     outside the effect, so crossing the band mounts once instead of re-running per zoom
     step. Everything else (which levels, the geometry, the drawing) lives behind the
     dynamic import in adminBoundaryGate.js and is never fetched at site zoom. The
     controller owns its own `zoomend` handling from there, so this fires once. */
  const wideZoom = adminBoundariesVisible(zoom);
  useEffect(() => {
    if (wideZoom && mapRef.current) attachAdminBoundaries(mapRef.current);
  }, [wideZoom]);

  /* City / town names (NEW-2, 2026-09-29). Same shape as the boundary attach above: one boolean
     derived from the live zoom (names live in zooms 3..13 and are gone once parcels draw at 14 —
     lib/placeNamesGate.js), the layer + datasets behind a dynamic import so nothing rides the
     boot bundle and nothing is fetched at site working zoom. `cityWantRef` closes the race where
     the row is switched off while the chunk is still loading. */
  // B2507065: while Counties & Cities is on, state lines are drawn heavier than its county / city lines
  useEffect(() => { setStateLineEmphasis(countiesCitiesOn(overlaysDrawn)); return () => setStateLineEmphasis(false); }, [overlaysDrawn]);
  const cityVisible = siteStack(zoom).includes("cityNames"); // the same gate /food reads (placeNamesVisible inside siteStack)
  const cityRef = useRef(null);
  const cityWantRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    cityWantRef.current = cityNamesEffective(cityNames, overlaysDrawn) && cityVisible; // B2507065: one set of place names — hidden while Counties & Cities shows its own
    if (!map) return;
    if (cityWantRef.current) {
      attachPlaceNames(map).then((c) => { if (c) { cityRef.current = c; c.setEnabled(cityWantRef.current); } });
    } else if (cityRef.current) {
      cityRef.current.setEnabled(false);
    }
  }, [cityNames, cityVisible, overlaysDrawn]);

  /* overlay layers (FEMA, NWI, TxRRC, local utilities) — toggle + opacity.
     The add/remove/opacity logic is shared with the planner (one source). The
     pane sits above imagery tiles (200), below the vector pane (400) so parcel
     lines / site plans stay on top.
     NEW-1 — the SAME two stacking bands the planner uses (lib/mapStack.js), both hosted in
     this map's own pane stack: there are no site elements on the finder, so nothing has to
     rise above the drawing — but AREA still paints under LINE, so a floodplain fill can't
     bury the stream running through it. syncOverlayLayers creates the panes it is named. */
  useEffect(() => {
    const sync = () => syncOverlayLayers(mapRef.current, overlaysDrawn, overlayRefs.current, {
      /* NEW-1 — the map finder has NO site plan, so there is nothing for a layer to be "above":
         the lifted band collapses back onto the area band here. `overlays` is app-shared, so a
         layer the user lifted on the planner arrives with its flag set — pointing `areaFront` at
         the SAME pane is what makes that a no-op instead of a stray extra pane, and because
         mapStack keys the rebuild check on the RESOLVED pane names, it also costs no rebuild. */
      panes: {
        area: PANE_AREA, areaLabel: PANE_AREA_LABEL,
        areaFront: PANE_AREA, areaFrontLabel: PANE_AREA_LABEL,
        line: PANE_LINE, lineLabel: PANE_LINE_LABEL,
      },
      onStatus: (id, state, msg, extra) => setLayerStatus && setLayerStatus((s) => ({ ...s, [id]: state ? { state, msg, ts: extra?.ts ?? null, stale: extra?.stale ?? false } : null })),
      onError: (cfg, msg) => setErr(`“${cfg.label}” layer failed: ${msg || "service may be down or moved"}.`),
      // Boundary hover/click identify (B695) — read live per event; parcel-select mode
      // owns the map's clicks, so the identify yields while it's on (the B98 rule).
      identifyOk: () => !selectModeRef.current && !editingNoteRef.current && !drawModeRef.current,
    });
    sync();
    /* NEW-6 — the re-probe is gated on VISIBLE. This map is never unmounted (SitePlannerApp hides
       it with display:none on purpose, to keep it alive), so this timer used to keep re-syncing —
       and re-fetching — every enabled GIS raster overlay every 45 s for a map nobody was looking
       at, for the whole session. It self-heals a stopped service, which only matters while the map
       is on screen; the effect re-runs on `visible`, so returning to the map syncs immediately and
       then resumes the heartbeat. */
    if (!visible) return undefined;
    // periodic re-probe so stopped services self-heal when the City/County restart
    const iv = setInterval(sync, 45000);
    return () => clearInterval(iv);
  }, [overlaysDrawn, visible]); // eslint-disable-line

  /* NEW-1 (B2112576) — the SAME "layer hidden at this zoom" toast the project canvas shows, on the
     overview map (this is where a layer is first turned on). One shared rule + hook
     (lib/useLayerHiddenToast.js); only the zoom action is this map's own: Leaflet's animated
     setZoom to the nearest whole level inside the layers' range, centre kept. */
  const { toasts: hiddenToasts, pushToast: pushHiddenToast, dismissToast: dismissHiddenToast, dismissByKey: dismissHiddenByKey } = useToasts();
  useLayerHiddenToast({
    enabled: !!(visible && isActive),
    zoom,
    overlays: overlaysDrawn, pushToast: pushHiddenToast, dismissByKey: dismissHiddenByKey,
    zoomTo: (target, label) => {
      const m = mapRef.current; if (!m) return;
      try { m.setZoom(label === "Zoom out" ? Math.floor(target + GATE_CLEARANCE) : Math.ceil(target - GATE_CLEARANCE)); } catch (_) {}
    },
  });

  /* NEW-6 — hand memory back while the Map view is hidden. Two things are released, both pure
     eviction with no visual consequence: the two basemap layers are squeezed to a token ceiling
     (a hidden map needs no look-ahead ring), and every esri raster OVERLAY this map holds — a
     DUPLICATE set of the planner's, each keeping a painted full-viewport <img> alive — is torn
     down through `releaseOverlayRef` (layers.js), the SAME composite-aware teardown
     `syncOverlayLayers` uses at toggle-off. `syncOverlayLayers` rebuilds whatever is still enabled
     on the way back in (the sync effect above re-runs on `visible`), so nothing is lost and no
     quality changes; the tiles simply re-fetch.
     ⛔ B1933584 — this used to call `tileLifecycle.releaseLayer` DIRECTLY on `overlayRefs.current[key]`,
     which is a no-op for a role-split layer's ref (a plain `{__pfParts, setOpacity}` object, not a
     Leaflet layer — see `releaseOverlayRef`'s own header). FEMA (and BKDD's two role-split rows) left
     switched ON when this map was hidden would leak their two real esri-leaflet layers, fully
     attached and still wired to `moveend`, forever — invisible while genuinely hidden, but painting
     again the moment the user returned to Map view and panned/zoomed past FEMA's own scale gate,
     with the Layers-panel checkbox reading unchecked the whole time (the owner's exact report). */
  useEffect(() => {
    if (visible) return;
    const map = mapRef.current;
    if (!map) return;
    for (const layer of [imageryRef.current]) {
      if (layer) { try { capTileCache(layer, HIDDEN_TILE_CAP); } catch (_) {} }
    }
    for (const key of Object.keys(overlayRefs.current)) {
      const layer = overlayRefs.current[key];
      if (!layer) continue;
      try { releaseOverlayRef(map, layer); } catch (_) {}
      delete overlayRefs.current[key];
    }
  }, [visible]);

  /* E2E-only, read-only: the opacity each live layer on THIS map is really drawn at (the finder twin of `__plannerLayers().opacities`). */
  useEffect(() => {
    if (typeof window === "undefined" || !window.__PLANYR_E2E) return undefined;
    const hook = () => ({ opacities: Object.fromEntries(Object.keys(overlayRefs.current || {}).map((k) => [k, liveRefOpacities(overlayRefs.current[k])])), features: Object.fromEntries(Object.keys(overlayRefs.current || {}).map((k) => [k, liveRefFeatureCount(overlayRefs.current[k])])) }); // B2528688: + features painted per layer
    window.__finderLayers = hook;
    return () => { if (window.__finderLayers === hook) window.__finderLayers = null; };
  }, []);
  /* ⛔ NEW-1 (B1933584) — read-only overlay-leak diagnostic (STANDING RULE #2 disposition:
   * "instrument it so it captures itself when he hits it"). The leak above was found by reading the
   * source, not by reproducing it live, so the next time Michael sees a layer painting over a
   * checkbox that reads off, THIS answers it in one console line instead of re-guessing from source
   * again: `window.__mapOverlayAudit()`. Gated by `isDiagArmed` (armable on the real signed-in
   * production tab via `?planyrDiag=1` or `window.__PLANYR_E2E` — see diagArm.js — never just an
   * E2E-only flag, because the tab that needs this is his, not a headless one) so it is reachable
   * exactly where the bug lives. Read-only: it walks the live Leaflet map and the app's own
   * bookkeeping and reports what it finds; it changes nothing. Reports, for THIS map: which overlay
   * keys the panel currently shows ON, which of those this surface is actually tracking a live layer
   * for, and — the leak this exists to catch — any raster layer still attached to the map that
   * nothing in the app's own bookkeeping points at any more, named back to its registry row by its
   * own service URL. */
  useEffect(() => {
    const hook = () => {
      if (!isDiagArmed(window)) return null;
      const map = mapRef.current;
      const tracked = Object.keys(overlayRefs.current || {}).filter((k) => overlayRefs.current[k]);
      const trackedLayers = new Set();
      const collect = (l) => { if (!l || l === "pending") return; trackedLayers.add(l); if (l.__pfParts) l.__pfParts.forEach(collect); };
      tracked.forEach((k) => collect(overlayRefs.current[k]));
      const orphans = [];
      if (map && typeof map.eachLayer === "function") {
        map.eachLayer((l) => {
          const url = l && l.options && l.options.url;
          if (!url || trackedLayers.has(l)) return;
          const entry = Object.entries(ALL_LAYERS).find(([, cfg]) => cfg.url && String(url).indexOf(cfg.url) !== -1);
          orphans.push({ key: entry ? entry[0] : null, label: entry ? entry[1].label : null, url, hasPaintedImage: !!l._currentImage });
        });
      }
      return {
        surface: "map",
        on: Object.keys(overlays || {}).filter((k) => overlays[k] && overlays[k].on),
        drawn: Object.keys(overlaysDrawn || {}).filter((k) => overlaysDrawn[k] && overlaysDrawn[k].on),
        tracked,
        pending: tracked.filter((k) => overlayRefs.current[k] === "pending"),
        orphanCount: orphans.length,
        orphans,
      };
    };
    window.__mapOverlayAudit = hook;
    return () => { if (window.__mapOverlayAudit === hook) window.__mapOverlayAudit = null; };
  }, [overlays, overlaysDrawn]);

  /* Hover identify for the RASTER-painted layers (NEW-2). The vector overlays answer a hover
     from their own features (a tooltip bound as they draw — see featureHover.js / vectorOverlay.js),
     but roughly half the registry paints as a server-rendered PICTURE with no features in the
     DOM at all: FEMA, wetlands, the City mains, HCFCD, BKDD, the wells and the CCN/MUD
     territories. Those can only be identified by asking the service, which is what this does —
     debounced on cursor rest, cancelled on move/pan, and always ending in a stated outcome.

     The listeners are bound ONCE with the map (see the map-creation effect above) and read
     `overlays`, the health verdict and the select-mode gate LIVE through these refs — so
     toggling a layer never re-binds a Leaflet handler. */

  /* Coverage (NEW-1/B283): which layers' DATA reaches the current view, for the
     Layers panel's relevance picker. Recompute on map move (debounced) and when the
     nearby-range pref changes. Picker-only — never touches the map's requests. */
  useEffect(() => {
    let t;
    const recompute = () => setCoverage(computeCoverage(boundsFromLeaflet(mapRef.current), overlaysDrawn, getNearbyRadiusMiles()));
    const debounced = () => { clearTimeout(t); t = setTimeout(recompute, 250); };
    // Read each regional service's extent from its health probe (no extra request), then compute.
    prefetchExtents(ALL_LAYERS, probeService).then(recompute);
    recompute();
    const map = mapRef.current;
    if (map) map.on("moveend", debounced);
    const unsub = subscribeRelevance(recompute);
    return () => { clearTimeout(t); if (map) map.off("moveend", debounced); unsub(); };
  }, [overlaysDrawn]);

  /* keep the map sized correctly when shown after being hidden — both when the Site
     workspace flips map↔plan (`visible`) AND when the whole workspace returns from a
     hidden keep-alive tab (`isActive`: Leaflet sized itself at 0×0 while display:none).

     B842 — re-sync SYNCHRONOUSLY in a LAYOUT effect (before paint) so the revealed map is
     correctly sized in the FIRST visible frame. The old passive `setTimeout(…, 60)` let the
     map paint once at its stale / 0×0 hidden size and then snap to the real size ~60 ms later
     — the reveal "flash" on the map↔plan flip and on returning from a hidden keep-alive tab
     (the less-protected sibling of the Site canvas, which the B65/B837/B933/B962 machinery
     already covers). `invalidateSize(false)` = no pan animation, and it fires only Leaflet
     `resize`/`move` (never a tile-wiping `viewreset`), so the re-sync itself costs no flash.
     A timed fallback stays as a safety net for the rare case the container isn't laid out yet
     at layout-effect time (then the synchronous call is a no-op and the fallback catches it). */
  useLayoutEffect(() => {
    if (!(visible && isActive && mapRef.current)) return;
    const sync = () => { try { mapRef.current && mapRef.current.invalidateSize(false); } catch (_) {} };
    sync(); // before paint — the revealed map is correct in the first frame, no 60ms snap
    const t = setTimeout(sync, 60); // safety net if layout wasn't ready at layout-effect time
    return () => clearTimeout(t);
  }, [visible, isActive]);

  /* Returning to the map (e.g. after committing parcels and planning) clears any
     committed selection and exits select-parcels mode back to the normal map.
     Deliberately keyed on `visible` (the map↔plan MODE flip) only — NOT `isActive` —
     so peeking at another module tab and coming back never wipes a parcel selection.

     NEW-1 (B1462256, owner screenshot) — this used to reset ONLY on the return-to-map half
     of the flip, so LEAVING the map (opening a project) left `selectMode` — and, on the next
     return, `backupNotice`/`cachedNotice` too — still set while the planner was open. Those
     three drive MapFinder's floating notices, which portal OUTSIDE this component's own
     hidden DOM (`FloatingNotice`), so the stale state kept painting a map-only notice over
     the planner. All three now clear on BOTH halves of the flip; only the parcel selection
     itself (`selected`/hilites/`parcelInfo`/`placingCompPin`) stays return-only, matching the
     existing "clears a committed selection on return" contract above. */
  useEffect(() => {
    setSelectMode(false); setBackupNotice(null); setCachedNotice(null);
    setDrawMode(false); drawPtsRef.current = []; setDrawPts([]); setDrawNote("");
    if (visible) { selectEpochRef.current += 1; clearHilites(); setSelected([]); setParcelInfo(null); setPlacingCompPin(false); }
     
  }, [visible]);

  /* Saved sites on the overview map. Zoomed out: a branded pin per site.
     Zoomed in (>= PLAN_ZOOM): the actual site plan — parcel boundary plus every
     element in its true colors — georeferenced via the site's origin. Clickable
     to open (unless we're in parcel-select mode, where clicks add parcels). */
  const PLAN_ZOOM = 15;
  // Derive the pin-vs-plan switch OUTSIDE the effect so the saved-site layer is
  // only torn down + rebuilt when the threshold is actually crossed — not on every
  // zoom step. A rebuild landing between mousedown and mouseup destroys the path that
  // received the press, so Leaflet emits no `click` and opening the site silently
  // fails; fewer rebuilds = fewer swallowed clicks (B64).
  const showPlans = (zoom ?? 0) >= PLAN_ZOOM;
  // B1923744 — a much lighter reveal than PLAN_ZOOM (see lib/activeParcelBoundary.js): the
  // record's own active parcel boundary joins the pin well before the full plan swap.
  const showActiveParcel = showActiveParcelAt(zoom, showPlans);
  /* Owner ask 2026-12-16 ("at this Zoom level … you should see the parcel outline"): a comp or map note pinned ON A
   * PARCEL draws that parcel's outline from the same zoom a site's own boundary joins its pin, and keeps it when zoomed
   * further in (a record has no plan to swap to). The record's own stored shape, never a county fetch. */
  const showRecordOutlines = (zoom ?? 0) >= PARCEL_ZOOM;
  // NEW-2 (B834577) — this map sits the plan directly OVER the aerial (unlike the planner canvas,
  // which draws on a blank sheet), so a near-opaque element fill blots out the photo underneath.
  // Matches the fill this file ALREADY uses for a translucent-over-aerial overlay — the parcel
  // selection preview (0.08) and the marquee hilite (0.14) a few hundred lines below — rather than
  // the planner's own per-type opacities (untouched; Map route only).
  const MAP_ELEMENT_FILL_OPACITY_CAP = 0.4;
  // NEW-4 (B834579) — a flat 1px stroke is proportionally heavier on a small, zoomed-out element
  // than a large, zoomed-in one: with hundreds of small elements in view at PLAN_ZOOM, the constant
  // stroke width reads as a mesh of hairlines over the imagery. Linear 0.5px (PLAN_ZOOM) → 1.5px
  // six zoom levels up, clamped — thinner where elements are small on screen, fuller where they aren't.
  const elementStrokeWeight = (z) => Math.max(0.5, Math.min(1.5, 0.5 + ((z ?? PLAN_ZOOM) - PLAN_ZOOM) / 6));
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const build = () => {
    if (!mapRef.current) return; // unmounted while deferred
    // NEW-5 (B834580) — bump the epoch FIRST so any still-running budgeted continuation from a
    // previous build (see the bottom of this function) recognizes itself as superseded and stops.
    const myEpoch = ++sitesPaintEpochRef.current;
    if (sitesLayerRef.current) { map.removeLayer(sitesLayerRef.current); sitesLayerRef.current = null; }
    // NEW-4 — read once, at build time (this effect deliberately does NOT depend on `zoom` — see
    // the B64 comment above `showPlans`: a rebuild on every zoom tick is exactly what drops a
    // press-in-flight's target path). Elements built at PLAN_ZOOM's crossing get the thin end of
    // the scale; a plan re-panned/re-filtered at a higher zoom (any of this effect's OTHER deps
    // changing) picks up that zoom's weight for free, same as the boundary/pin styling above it.
    const strokeW = elementStrokeWeight(map.getZoom());
    const group = L.layerGroup();
    // NEW-5 — every polygon CONSTRUCT+ADD (the expensive part: Leaflet's `Path.onAdd` projects the
    // ring synchronously the instant it's added to a layer already on the map) is queued as one op
    // here instead of run immediately, so `runBudgeted` below can spread hundreds of them — up to
    // ~156 elements per site, several sites in view at once — across multiple animation frames
    // instead of one uninterrupted pass. Cheap, non-geometry work (creating a site's own group,
    // wiring its click/tooltip, a zoomed-out pin) still happens immediately: there's nothing there
    // for Leaflet to project.
    const ops = [];
    // B831778 (NEW-3) — gated ONLY on the "Sites" checkbox in Imagery & layers, never on `mode`
    // or which rail tab is open. This is the entire decoupling: browsing Comps must never empty
    // this loop.
    // B881665 — ALSO gated on the name filter, same as the Sites-panel list rows (`passName`
    // below): typing in "Filter by name…" narrowed the list to "1/28" while all 28 pins stayed
    // on the map, including the 0-match case where the map should show nothing at all. The list
    // and the map are two views of the same filtered set; only the list was ever filtered.
    (showSitesLayer ? pursuitSites.filter(passName) : []).forEach((site) => {
      if (!site.origin) return; // blank-planner sites have no geo anchor
      const status = statusOf(site);
      // NEW-1 — a Dead site stays ON the map (small + dim, same treatment as Complete):
      // hiding it outright was the B365 default and is exactly what made a site marked
      // dead read as "disappeared entirely." It still recedes via STATUS_TOKENS' size/
      // opacity/z-order, it just never vanishes.
      const { lat, lon } = site.origin; // the plan's feet-frame origin: polygons/elements below are projected about THIS
      const active = site.id === activeSiteId;
      const name = site.site || site.name || "Site";
      // B849344/NEW-1 — canonical boundary + acreage, never the dead `site.parcels` mirror; and
      // an unresolved summary reads "checking…", never a confident wrong "no boundary" (LOUD-
      // FAILURE). NEW-2 — the trailing "click to open" narrated an already-obvious interaction
      // (owner: "it doesnt need to say click to open") and is dropped; the card states only facts.
      const boundary = siteBoundaryInfo(site, parcelSummary);
      const acreText = !boundary.known ? "checking boundary…" : boundary.hasBoundary ? `${boundary.acres.toFixed(1)} AC` : "no boundary";
      const tip = `${name} · ${acreText} · ${STATUS_META[status]?.label || status}`;
      const openSiteNow = () => { if (editingNoteRef.current) return; /* the composer owns the map (NEW-1, 2026-10-08) */ return onOpenSiteRef.current && onOpenSiteRef.current(site.id); };
      // Right-click anywhere on a site → status picker at the cursor. (Suppress
      // the browser's native menu via the underlying DOM event.)
      const onCtx = (e) => { if (selectModeRef.current || drawModeRef.current || editingNoteRef.current) return; const oe = e.originalEvent; if (oe) { oe.preventDefault(); oe.stopPropagation(); } setStatusMenu({ site, x: (oe && oe.clientX) || 0, y: (oe && oe.clientY) || 0 }); };

      // B849344 — the same canonical parcels the acreage number above was built from, not
      // `site.parcels`: drawing the boundary from a different source than the number describes
      // it is exactly the "picture and number disagree" failure this fix exists to close.
      const drawParcels = siteDrawParcels(site, parcelSummary);
      // NEW-1 — the marker/name tag sit at a point INSIDE the parcel (siteAnchor.js), not at the frame
      // origin, which on a notched/L-shaped parcel can fall on the neighbour's land.
      const anchor = siteAnchorLatLon(site, drawParcels) || { lat, lon };
      if (showPlans && drawParcels.length) {
        const t = statusToken(status);
        // Boundary ALWAYS carries the project status color; the open site is
        // emphasized with a heavier line (not by recoloring it to ember), so its
        // status stays visible — consistent with the status pin.
        const lineColor = t.color;
        const lineWeight = active ? 3.25 : 2.25;
        // NEW-1 (B834576) — ONE tooltip/click/contextmenu for the WHOLE site, not one per polygon.
        // L.FeatureGroup propagates every child layer's mouse events to itself (Leaflet's own
        // documented mechanism for "bindTooltip/bindPopup binds to all member layers at once"), so
        // binding here — before any polygon exists — still fires correctly once children are added:
        // hovering ANY parcel or element polygon opens this one tooltip, without each of up to ~157
        // polygons per site carrying (and independently opening/closing) its own copy.
        const siteGroup = L.featureGroup();
        if (!sitesInert) siteGroup.on("click", openSiteNow).on("contextmenu", onCtx).bindTooltip(tip, { direction: "top", sticky: true });
        siteGroup.addTo(group); // cheap: siteGroup is still empty here, so this projects nothing
        drawParcels.forEach((p) => {
          if (!p.points?.length) return;
          ops.push(() => {
            L.polygon(p.points.map((pt) => feetToLatLng(pt, lat, lon)), {
              color: lineColor, weight: lineWeight, dashArray: t.dashed ? "5 4" : "6 5",
              fillColor: lineColor, fillOpacity: 0.05, interactive: !sitesInert,
              className: "map-site-feature", // NEW-3 — a stable hook for verifying the decoupling
            }).addTo(siteGroup);
          });
        });
        // the plan itself: every element in its real fill/stroke (same resolver
        // as the planner canvas, including per-site default colors + overrides)
        const bumpPlan = bumpOutPaintPlan(site.els || [], byZ, elToRingFeet); // a building and its bump-outs draw as one shape, like the plan canvas
        [...(site.els || [])].sort(byZ).forEach((el) => {
          const bump = bumpPlan.bumps.get(el.id);
          if (bump === "merged") return; // its building's outline already covers it
          // B834581 — `elToRingFeet` (not the bare `elRingFeet`) so a centreline road draws as its
          // true pavement+curb strip; `elRingFeet` alone has no notion of a road and falls back to
          // the w/h bounding box its vertices happen to span (see that function's header).
          const ring = bumpPlan.hosts.get(el.id) || elToRingFeet(el);
          if (!ring || ring.length < 3) return;
          ops.push(() => {
            const st = elStyle(el, site.settings);
            L.polygon(ring.map((pt) => feetToLatLng(pt, lat, lon)), {
              color: st.stroke, weight: strokeW, stroke: bump !== "raised", fillColor: st.fill,
              fillOpacity: Math.min(MAP_ELEMENT_FILL_OPACITY_CAP, st.fillOpacity ?? 1),
              interactive: !sitesInert,
              className: "map-site-feature",
            }).addTo(siteGroup);
          });
        });
        // NEW-3 (B834578) — a visible name tag, styled like the planner's own dark acreage-badge
        // chip (SitePlanner.jsx's parcel badge: a `rgba(17,24,39,0.62)` plate with `#e9edf2` text) —
        // matching an existing treatment rather than inventing a new one. Non-interactive (a name
        // tag, not a second click target — the same `interactive:false` pattern this file already
        // uses for the geolocate dot below) and HTML-escaped: a site name is user-entered text.
        L.marker([anchor.lat, anchor.lon], {
          icon: L.divIcon({ className: "", html: sitePlanLabelHtml(name), iconSize: [0, 0], iconAnchor: [0, 0] }),
          interactive: false, keyboard: false, zIndexOffset: active ? 1000 : 0,
        }).addTo(siteGroup);
      } else {
        // zoomed out: a status-aware map pin at the site origin. Z-order by IMPORTANCE
        // (Pursuit on top → Complete at the bottom) so a settled pin never occludes a
        // pursuit where they overlap; the open site floats above its tier (B365).
        const zBase = (statusToken(status).z || 100) + (active ? 1000 : 0);
        const marker = L.marker([anchor.lat, anchor.lon], { icon: sitePinIcon(status, active), interactive: !sitesInert, keyboard: false, zIndexOffset: zBase, riseOnHover: true });
        if (!sitesInert) marker.on("click", openSiteNow).on("contextmenu", onCtx).bindTooltip(tip, { direction: "top" });
        marker.addTo(group);

        // B1923744 — at PARCEL_ZOOM and above, also draw the record's OWN active/selected
        // parcel(s) alongside the pin — self-contained geometry already on the record, never an
        // external/county GIS source. No active, georeferenced parcel → pin only, no error (a
        // site with no parcel yet, or a parcel drawn in some other plan's frame, is not a
        // failure). Leaflet's marker pane paints above the overlay pane by default, so the pin
        // and its tooltip/click stay on top of this boundary regardless of add order.
        if (showActiveParcel) {
          activeDrawParcels(drawParcels).forEach((p) => {
            ops.push(() => {
              const { ok, latlngs } = reprojectParcelRing(p.points, lat, lon, feetToLatLng);
              if (!ok) {
                // LOUD-FAILURE — a parcel that exists and is selected but can't be reprojected
                // is a real defect, never a silent pin-only fallback (that fallback is reserved
                // for "no active parcel", which this is not).
                reportClientEvent(
                  "map-active-parcel-reproject-failed",
                  `${name}: active parcel ${p.id || "?"} could not be reprojected to lat/long`,
                  { siteId: site.id, parcelId: p.id || null }
                );
                return;
              }
              L.polygon(latlngs, {
                color: PAL.accent, weight: 2, fillColor: PAL.accent, fillOpacity: 0.08,
                interactive: false, className: "map-site-feature map-active-parcel-boundary",
              }).addTo(group);
            });
          });
        }
      }
    });
    group.addTo(map);
    sitesLayerRef.current = group;
    // NEW-5 — drive the queued polygon ops a bounded time-slice at a time (B802400 round 5's
    // `runBudgeted`), yielding via a genuine MessageChannel macrotask between slices — the same
    // idiom terrainLayers.js uses and for the same reason: a `requestAnimationFrame` continuation
    // gets folded into the SAME native frame as Leaflet's own queued canvas/SVG redraw, so it can't
    // actually hand control back to the browser between slices the way a macrotask does.
    const runner = runBudgeted(ops, () => performance.now(), PAINT_FRAME_BUDGET_MS);
    const driveSitesPaint = () => {
      if (!mapRef.current || myEpoch !== sitesPaintEpochRef.current) return; // unmounted or superseded
      const step = runner.next();
      if (!step.done) scheduleSaveSitesFrame(driveSitesPaint);
    };
    driveSitesPaint();
    };
    // Defer the rebuild if a press is in flight (B64); otherwise build now.
    if (pressedRef.current) { pendingRebuildRef.current = build; return; }
    /* B2233521 (round 5) — and while this map is HIDDEN (the planner is the visible mode) a rebuild waits for the map to be shown: a pin per saved plan (Leaflet creates and adds
     * each marker — ~80 ms at 2× for the owner's 143 plans) for a map nobody is looking at sat inside every cold load and every sites-list refresh. The newest build is the
     * one kept (this effect re-runs on every dependency change and overwrites the slot), and the `visible` flip below runs it before paint, so the first frame of the
     * map is complete. The layer that was already built (map shown earlier) stays up until then, exactly as before. */
    if (!visibleNowRef.current) { pendingRebuildRef.current = build; return; }
    build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sites, parcelSummary, activeSiteId, sitesInert, showPlans, showActiveParcel, showSitesLayer, nameFilter]);
  useLayoutEffect(() => {
    if (!visible || pressedRef.current || !pendingRebuildRef.current) return;
    const fn = pendingRebuildRef.current; pendingRebuildRef.current = null; fn();
  }, [visible]);

  /* The parcel outline of a comp / map note pinned on a parcel (owner ask 2026-12-16). Drawn in the record's own marker
   * colour, solid (a site's boundary is the dashed status line), faint fill, NEVER clickable: it must not take a click
   * from the lots, sites or pins underneath it, and the pin stays the one thing to click. Heavier while its record is
   * open. One outline per distinct parcel shape per layer, so two notes on one lot do not double the line. */
  const addRecordOutline = (group, anchor, color, emphasis, id) => {
    const polys = anchorOutlineLatLngs(anchor);
    if (!polys.length) return;
    const seen = group.__outlineKeys || (group.__outlineKeys = new Set());
    const key = JSON.stringify(anchor.parcelGeom) || id;
    if (seen.has(key) && !emphasis) return;
    seen.add(key);
    polys.forEach((rings) => {
      L.polygon(rings, {
        color, weight: emphasis ? 3 : 2, opacity: 0.95, fillColor: color, fillOpacity: emphasis ? 0.1 : 0.06,
        interactive: false, className: "map-record-parcel-outline",
      }).addTo(group);
    });
  };

  // NEW-COMPS — leasing-comp markers: a sibling layer to the site-pin one above, deliberately
  // simpler (always a flat point marker, no zoom-dependent footprint rendering — a comp has no
  // drawn plan). Every comp the viewer can see (own + team's, regardless of project) is a
  // candidate here; the layer doesn't filter by activeSiteId or the status chips, since a comp
  // has neither. Same "skip while a press is in flight" deferral as the sites layer, so a
  // rebuild landing mid-gesture can't swallow a click the same way.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const build = () => {
      if (!mapRef.current) return;
      if (compsLayerRef.current) { map.removeLayer(compsLayerRef.current); compsLayerRef.current = null; }
      const group = L.layerGroup();
      // B831778 (NEW-3) — gated ONLY on the "Comps" checkbox, never on `mode` or the rail tab —
      // the same decoupling rule as the sites layer above.
      // NEW-1 (S1) — `drawnComps` = the layer's comps plus the one "Show on map" asked for (compMapJump.js).
      drawnComps.forEach((c) => {
        if (!c?.anchor || typeof c.anchor.lat !== "number" || typeof c.anchor.lon !== "number") return;
        const pl = placeOf(`comp:${c.id}`);
        if (pl.hidden) return; // a member of a collapsed stack: its lead stands on the spot for it
        // NEW-1 (S1) — the comp whose record is open draws SELECTED (the bigger tag + the two-tone
        // ring); the selected size always existed in compMarkerIcon.js but the map never used it.
        const sel = c.id === selectedCompId;
        const at = anchorDisplayLatLon(c.anchor); // inside its parcel, as centred as the margin allows (shapeCenter.js)
        if (showRecordOutlines) addRecordOutline(group, c.anchor, compMarkerColor(c.compType), sel, `comp:${c.id}`);
        const { size, anchor } = compMarkerSize(sel);
        const icon = L.divIcon({ className: "map-comp-feature", html: compMarkerSvg(c, { selected: sel }) + (sel ? compSelectedRingHtml(size[0]) : "") + pinStackHtml(pl, anchor, anchor[0]), iconSize: size, iconAnchor: placedAnchor(anchor, pl) });
        // On a site's own spot the comp draws ABOVE the site pin (it is the smaller mark, and the
        // site stays clickable around it); a fanned stack rises above everything near it.
        const marker = L.marker([at.lat, at.lon], { icon, interactive: !selectMode && !drawMode && !placingCompPin, keyboard: false, riseOnHover: true, zIndexOffset: sel ? 4000 : pl.fanned ? 3000 : pl.aboveSite ? 2000 : 0 });
        // A building under construction has no executed date: its tooltip says when it delivers instead.
        const tipWhen = c.compType === "under_construction" ? (c.ucDeliveryDate ? `delivers ${c.ucDeliveryDate}` : "") : c.compType === "available" ? (c.avDate ? `available ${c.avDate}` : "") : (c.compDate || "");
        const tip = `${c.title || compHeadline(c, compsRatePeriod)} · ${tipWhen}`;
        if (!selectMode && !drawMode && !placingCompPin) {
          // B711329 — right-click a comp marker (any type, not just lease) to export its owning
          // site record to Google Earth. Same "select mode wins every click" discipline the site
          // pins' own onCtx uses, via the same open-state-menu shape (compMenu / ContextMenu).
          const onCompCtx = (e) => {
            if (editingNoteRef.current) return;
            const oe = e.originalEvent;
            if (oe) { oe.preventDefault(); oe.stopPropagation(); }
            setCompMenu({ comp: c, x: (oe && oe.clientX) || 0, y: (oe && oe.clientY) || 0 });
          };
          marker.on("click", (e) => { if (editingNoteRef.current) return;
            if (isStackBadgePress(e)) return toggleStack(pl.key); // the count badge fans / restacks
            return onCompClickRef.current && onCompClickRef.current(c.id);
          }).on("contextmenu", onCompCtx).bindTooltip(tip, { direction: "top" });
        }
        marker.addTo(group);
      });
      group.addTo(map);
      compsLayerRef.current = group;
    };
    if (pressedRef.current) { pendingCompsRebuildRef.current = build; return; }
    build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawnComps, selectedCompId, selectMode, drawMode, placingCompPin, compsRatePeriod, pinOffsets, fannedStack, showRecordOutlines]);

  /* B1372144 — the MAP NOTES layer. Same construction as the comps layer above and gated the same
   * way: ONLY on its own "Notes" checkbox (B831778's rule — what is PAINTED is never a function of
   * which tab is active), plus the same "don't rebuild mid-press" deferral. The marker is the same
   * one-size symbol circle a site uses, in the Notes accent with a page glyph (NEW-1 — supersedes the
   * old speech-bubble silhouette); the note whose editor is open wears the ring. See
   * shared/mapNotes/lib/mapNoteMarkerIcon.js. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const build = () => {
      if (!mapRef.current) return;
      if (notesLayerRef.current) { map.removeLayer(notesLayerRef.current); notesLayerRef.current = null; }
      const group = L.layerGroup();
      (showNotesLayer ? mapNotes : []).forEach((n) => {
        if (!n?.anchor || typeof n.anchor.lat !== "number" || typeof n.anchor.lon !== "number") return;
        const isOpen = (editingNote?.id != null && editingNote.id === n.id) || (notePulseId != null && notePulseId === n.id); // ring on the note being edited / just saved
        const at = anchorDisplayLatLon(n.anchor); // inside its parcel, as centred as the margin allows (shapeCenter.js)
        if (showRecordOutlines) addRecordOutline(group, n.anchor, NOTE_MARKER_COLOR, isOpen, `note:${n.id}`);
        const pl = placeOf(`note:${n.id}`);
        if (pl.hidden) return; // a member of a collapsed stack: its lead stands on the spot for it
        const { size, anchor: iconAnchor } = mapNoteMarkerSize(isOpen);
        // The marker carries its own note id so a check (or a future "focus this note" path) can
        // address ONE note rather than guessing from marker order. Deliberately `data-note-id` and
        // NOT the canvas census's `data-feature` vocabulary: that names drawn PLAN features on the
        // planner SVG, and a Leaflet map marker is not one of them (COUNT-EVERY-KIND).
        const icon = L.divIcon({
          className: "map-note-feature",
          html: `<span data-note-id="${String(n.id).replace(/"/g, "")}"${isOpen ? ' data-open="1"' : ""}>${pinHtml(mapNoteMarkerSvg({ selected: isOpen }), isOpen)}</span>` + pinStackHtml(pl, iconAnchor, PIN_KEYLINE_R),
          iconSize: size, iconAnchor: placedAnchor(iconAnchor, pl),
        });
        const marker = L.marker([at.lat, at.lon], { icon, interactive: !selectMode && !drawMode && !placingCompPin, keyboard: false, riseOnHover: true, zIndexOffset: pl.fanned ? 3000 : pl.aboveSite ? 2000 : 0 });
        if (!selectMode && !drawMode && !placingCompPin) {
          marker.on("click", (e) => { if (editingNoteRef.current) return; /* never silently swap or drop the open composer (NEW-1, 2026-10-08) */ if (isStackBadgePress(e)) return toggleStack(pl.key); setEditingNote(n); }).bindTooltip(mapNoteTooltip(n), { direction: "top", offset: [0, -(PIN_KEYLINE_R + 2)] });
        }
        marker.addTo(group);
      });
      group.addTo(map);
      notesLayerRef.current = group;
    };
    if (pressedRef.current) { pendingNotesRebuildRef.current = build; return; }
    build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapNotes, selectMode, drawMode, placingCompPin, showNotesLayer, editingNote?.id, notePulseId, pinOffsets, fannedStack, showRecordOutlines]);

  /* ── NEW-1 (2026-10-08): THE NOTE COMPOSER KEEPS ITS TARGET IN VIEW ─────────────────────────────
   * Owner report (iPhone): choosing "Add a note" made the thing he had clicked disappear and left a
   * card that said only "On a parcel". Four pieces, each a decision rather than drawing:
   *   1. the composer NAMES its target (`noteTargetLabel`: saved site → parcel address/account → pin);
   *   2. the target is OUTLINED / RINGED in the notes colour for as long as the composer is open;
   *   3. the map pans the smallest amount that puts the target in the part of the map the card (and
   *      the on-screen keyboard) is NOT covering, and re-does it when the card or keyboard resizes;
   *   4. the composer is capped to the room above the keyboard and scrolls inside that cap.
   * The ground itself (parcel selection / dropped pin) is held by the verb and released on Save. */
  const noteTarget = useMemo(
    () => (editingNote ? noteTargetLabel(editingNote.anchor, sites) : null),
    [editingNote?.anchor, sites], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [noteCardH, setNoteCardH] = useState(0);
  const noteOpen = !!editingNote;

  // The target outline / ring. Redrawn only when the ANCHOR changes, never on a keystroke.
  const nAnchor = editingNote?.anchor || null;
  const nKind = nAnchor?.kind || "", nLat = nAnchor?.lat, nLon = nAnchor?.lon, nGeom = nAnchor?.parcelGeom || null, nIsNew = noteOpen && !editingNote.id;
  useEffect(() => {
    const map = mapRef.current;
    if (noteTargetRef.current) {
      try { map && map.removeLayer(noteTargetRef.current); } catch (_) { /* map already torn down */ }
      noteTargetRef.current = null;
    }
    if (!map || !nAnchor || typeof nLat !== "number" || typeof nLon !== "number") return undefined;
    const group = L.layerGroup();
    if (nKind === "parcel" && nGeom) {
      try {
        L.geoJSON(nGeom, {
          interactive: false,
          style: () => ({ color: NOTE_MARKER_COLOR, weight: 4, fillColor: NOTE_MARKER_COLOR, fillOpacity: 0.2, interactive: false, className: "map-note-target-outline" }),
        }).addTo(group);
      } catch (e) { console.warn("[map-notes] could not outline the note's parcel", e); }
    }
    if (nIsNew && nKind === "pin") {
      const html = `<div data-testid="map-note-target-pin" style="width:30px;height:30px;border-radius:${RADIUS.pill}px;transform:translate(-50%,-50%);`
        + `border:3px solid ${NOTE_MARKER_COLOR};background:${NOTE_MARKER_COLOR}2e;box-shadow:${MAP_PIN_SHADOW};"></div>`;
      L.marker([nLat, nLon], { icon: L.divIcon({ className: "", html, iconSize: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 650 }).addTo(group);
    }
    group.addTo(map);
    noteTargetRef.current = group;
    return () => {
      try { map.removeLayer(group); } catch (_) { /* map already torn down */ }
      if (noteTargetRef.current === group) noteTargetRef.current = null;
    };
  }, [nKind, nLat, nLon, nGeom, nIsNew]); // eslint-disable-line react-hooks/exhaustive-deps

  // The on-screen keyboard: its overlap with the map's bottom edge, from the visual viewport.
  useEffect(() => {
    if (!noteOpen) { setKbInset(0); return undefined; }
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const upd = () => {
      const host = mapHostRef.current;
      if (!host) return;
      setMapBoxH(host.clientHeight);
      // NEW-1 (2026-12-16) — how far up the bottom-corner controls reach (zoom/locate, Help), so a
      // phone-narrow map can lift the note card above them instead of half covering them.
      const hb = host.getBoundingClientRect();
      setMapBoxW(Math.round(hb.width));
      let reach = 0;
      host.querySelectorAll(".leaflet-bottom.leaflet-left > *, [data-canvas-dock-slot=\"map\"]").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.top < hb.bottom) reach = Math.max(reach, Math.round(hb.bottom - r.top));
      });
      setCornerH(reach);
      if (!vv) return;
      setKbInset(keyboardInset({ mapBottom: host.getBoundingClientRect().bottom, vvTop: vv.offsetTop, vvHeight: vv.height, innerHeight: window.innerHeight }));
    };
    upd();
    if (vv) { vv.addEventListener("resize", upd); vv.addEventListener("scroll", upd); }
    window.addEventListener("resize", upd);
    return () => {
      if (vv) { vv.removeEventListener("resize", upd); vv.removeEventListener("scroll", upd); }
      window.removeEventListener("resize", upd);
    };
  }, [noteOpen]);

  const noteTypingKb = noteOpen && kbInset > 0;   // phone, keyboard up: compact card, no address bar
  const noteBox = composerBox({ containerH: mapBoxH || 600, kbInset, containerW: mapBoxW, cornerH });

  // The card's own height, so the pan below leaves exactly its footprint clear.
  useEffect(() => {
    const el = noteCardRef.current;
    if (!noteOpen || !el || typeof ResizeObserver === "undefined") { if (!noteOpen) setNoteCardH(0); return undefined; }
    const ro = new ResizeObserver(() => setNoteCardH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    setNoteCardH(Math.round(el.getBoundingClientRect().height));
    return () => ro.disconnect();
  }, [noteOpen]);

  // Pan (never zoom) the target into the visible part of the map. Re-runs when the card or the
  // keyboard changes the covered area, NOT on a user's own pan afterwards.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !noteOpen || !noteCardH || typeof nLat !== "number" || typeof nLon !== "number") return;
    const size = map.getSize();
    let a = map.latLngToContainerPoint([nLat, nLon]);
    let rect = { left: a.x, right: a.x, top: a.y, bottom: a.y };
    if (nKind === "parcel" && nGeom) {
      try {
        const b = L.geoJSON(nGeom).getBounds();
        const p1 = map.latLngToContainerPoint(b.getNorthWest()), p2 = map.latLngToContainerPoint(b.getSouthEast());
        rect = { left: Math.min(p1.x, p2.x), right: Math.max(p1.x, p2.x), top: Math.min(p1.y, p2.y), bottom: Math.max(p1.y, p2.y) };
      } catch (_) { /* fall back to the anchor point */ }
    }
    const { dx, dy } = panToFitRect(rect, { w: size.x, h: size.y }, {
      // margins are pin-aware: the target ring is 30 px across, so its far edge must clear the card too
      top: noteTypingKb ? 18 : 76, left: 16, right: 16, bottom: noteBox.bottom + noteCardH + (noteTypingKb ? 20 : 28),
    });
    if (dx || dy) map.panBy([-dx, -dy], { animate: true, duration: 0.25 });
  }, [noteOpen, noteCardH, noteBox.bottom, noteTypingKb, nKind, nLat, nLon, nGeom]);  

  // The just-saved note keeps its ring for a few seconds so the owner sees where it landed.
  useEffect(() => {
    if (notePulseId == null) return undefined;
    const t = setTimeout(() => setNotePulseId(null), 6000);
    return () => clearTimeout(t);
  }, [notePulseId]);

  const flyToSite = (site) => {
    if (!site.origin || !mapRef.current) return;
    const a = siteAnchorLatLon(site, siteDrawParcels(site, parcelSummary)) || site.origin; // NEW-1 — fly to the parcel's visual centre, same point as the pin
    mapRef.current.flyTo([a.lat, a.lon], 17, { duration: 0.7 });
  };

  /* Resolve EVERY CAD county's parcel-layer URL once (no county pre-selection):
     a click is auto-routed to whichever county's service answers, so we need them
     all ready. Each is the queryable layer used both to outline parcels and to
     identify the lot under a click. A county whose service is unreachable is just
     skipped — its siblings still work. */
  useEffect(() => {
    let cancelled = false;
    const asked = new Set();
    /* Batch K stage 2 — a state's county table arrives on demand; each time one lands its rows are resolved too (a key already asked is never asked twice). */
    const resolveNew = () => Object.entries(COUNTIES_MAP).forEach(([key, cfg]) => {
      if (asked.has(key)) return;
      asked.add(key);
      resolveLayerUrl(cfg.layerUrl || cfg.mapServer)
        .then((url) => { if (!cancelled) { layerUrlsRef.current[key] = url; if (outlinesWantedRef.current) syncDisplaysToView(); } })
        .catch(() => {}); // a single county being down must not break the others
    });
    resolveNew();
    const offTables = onParcelTablesLoaded(() => { if (!cancelled) { resolveNew(); if (outlinesWantedRef.current) syncDisplaysToView(); } });
    return () => { cancelled = true; offTables(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // How long to wait for a county's outline layer to actually draw before treating its
  // CAD host as hung. A live host (HCAD/TxGIO) answers in ~2s; FBCAD's whole server has
  // gone dark for 15s+ at a stretch (B244, recurred 2026-06-22) with the outline layer
  // — which, unlike the click path, had no timeout — spinning "forever". Past this we
  // drop the dead layer, lean on the always-present statewide TxGIO outlines for that
  // ground, and remember the host is failing so CLICKS skip it too (keeping what you
  // SEE and what you can SELECT the same source — the B137 rule).
  const DISPLAY_LOAD_TIMEOUT_MS = 8000;

  /* B1427664 — NEW-1: while a display layer's outline request is genuinely SLOW but hasn't yet
   * hit `DISPLAY_LOAD_TIMEOUT_MS` (or, for the statewide composite, may NEVER hit a timeout at
   * all — see below), the map used to say nothing: no outlines drawn, no banner, no hint that a
   * click already works. Reported live around Texarkana (Bowie County, which has no CAD of its
   * own — the statewide TxGIO composite is its ONLY source): "the outlines didn't show up, but I
   * can still click them... so maybe it's just a loading issue." It is: the click path's identify
   * is a single fast point query (`identifyParcelEager`), while the display's own query draws the
   * whole viewport — slower by nature, and for the statewide layer specifically, the hang-guard
   * deliberately never pulls it (it's the universal fallback), so a slow statewide host can leave
   * the map blank indefinitely with zero feedback. Rather than making clicks wait for the slower
   * half (explicitly the wrong fix — selection working early is the good half), say so: once a
   * layer's request has been outstanding this long with no draw yet, `slowDisplayKeys` names it,
   * and the select-mode tip below swaps in a line that tells the truth about what's happening.
   * Two seconds is enough to clear a normal load (a live host answers in ~2s per the hang-guard's
   * own comment above) without flickering on every ordinary pan. */
  const SLOW_DISPLAY_NOTICE_MS = 2500;
  const [slowDisplayKeys, setSlowDisplayKeys] = useState(() => new Set());
  /* NEW-1 (wide view) — the cutoff and wide-view eligibility of each parcel source the view needs (`outlineHoldForView` turns them into
   * "everything draws" / "only the larger lots" / "nothing yet"), and whether any source's wide tiles are backing off from a busy county server. */
  const [outlineSources, setOutlineSources] = useState([]);
  const [wideBusy, setWideBusy] = useState(false);
  const [wideRefused, setWideRefused] = useState(false); // a tile the county REFUSED (not a busy server): part of the view has no outlines, and the hint says so
  const wideBusyRef = useRef({});
  const [outlineFloor, setOutlineFloor] = useState(PARCEL_MINZOOM); // NEW-2 — the zoom the outlines in THIS view start at (a dense statewide source declares a higher one)
  /* NEW-1 — the ONE gate every parcel outage / "slow" banner passes (see lib/parcelOutageGate.js): Select parcels is on,
   * the reporting layer is still a live display, and it is inside the zoom range it can draw in. A layer's hang / slow
   * timers outlive the layer (turning the tool off removes it, not its timers), so they ask this when they FIRE. */
  const parcelNoticeAllowed = (fl) => parcelNoticeMayRaise({
    selectMode: outlinesWantedRef.current,
    layerLive: isLiveDisplayLayer(displaysRef.current, fl),
    inDrawRange: layerInDrawRange(fl),
  });
  /* NEW-1 — a banner raised by a parcel source belongs to the parcel tool: when the tool ends, so does it. Retracts only
   * the exact text this ref set (an unrelated message, e.g. an address-search failure, is left alone). */
  const retractSourceNotice = () => {
    const n = sourceNoticeRef.current;
    if (n && errRef.current === n.message) setErr("");
    sourceNoticeRef.current = null;
  };
  const dismissSourceNotice = () => {
    sourceNoticeDismissedRef.current = true;
    retractSourceNotice();
  };
  const markDisplaySlow = (key, slow) => {
    setSlowDisplayKeys((prev) => {
      if (prev.has(key) === slow) return prev; // no-op — never a fresh Set (and a render) for nothing
      const next = new Set(prev);
      if (slow) next.add(key); else next.delete(key);
      return next;
    });
  };

  /* The Map view's own chip over a selected lot (the acreage chip, "10.78 AC") is the one piece of chrome that sits
   * where a lot's number wants to be — the number's interior fit knows the lot, not the chip (V1475200 step 8, found
   * live on production 2026-10-08: the chip printed straight over the account). The lot-number layout takes screen
   * boxes it must clear (the same pre-committed-box mechanism the Site planner's parcel chips use); this hands it the
   * chip's, in map-container pixels, a few pixels fatter than the chip so a number never kisses it. */
  const lotNumberObstacles = () => {
    const map = mapRef.current, chip = acreChipRef.current && acreChipRef.current._icon;
    if (!map || !chip) return [];
    const el = chip.firstElementChild || chip;
    const r = el.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect();
    if (!(r.width > 0)) return [];
    const PAD = 6;
    return [{ x: r.left - c.left - PAD, y: r.top - c.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD }];
  };

  /* B1164656 (NEW-1/NEW-2) — swap a county's on-map display to its Drive PARCEL SNAPSHOT (B629),
   * replacing whatever's there now. The one entry point `addDisplay`'s always-preferred branch AND
   * `markDown`'s outage fallback below both call, so "the map is showing the cache" has exactly one
   * mechanism rather than two that can disagree. A no-op if the snapshot is already the display. */
  const showSnapshotDisplay = (key) => {
    const map = mapRef.current;
    if (!map) return;
    const cur = displaysRef.current[key];
    if (cur && cur._isSnapshot) return;
    if (cur) removeDisplay(key);
    const snapLayer = makeSnapshotLayer(key, { getObstacles: lotNumberObstacles });
    snapLayer.addTo(map);
    displaysRef.current[key] = snapLayer;
  };

  // Lazily add a county's visible parcel-outline layer (zoom-gated). Skips a county
  // whose CAD breaker is already open (its tiles would only hang); the statewide TxGIO
  // outline layer still covers that area. Idempotent per county.
  const addDisplay = (key) => {
    const map = mapRef.current;
    if (!map || displaysRef.current[key]) return;
    // B1976336 — never add a layer for a source that cannot reach the current view.
    if (wantedDisplaysRef.current && !wantedDisplaysRef.current.has(key)) return;

    // B629 — prefer the Drive PARCEL SNAPSHOT when this county's cached copy is loaded AND the live
    // source can't itself draw current selectable outlines (an image-only statewide source — Waller).
    // The snapshot is a reliable local vector layer that renders outlines AND (via optimisticHitAt,
    // which iterates its eachFeature) selects a lot even with the county server fully down. Served
    // from the browser, so no network + no hang-guard. B787: a queryable CAD (Chambers → CCAD) draws
    // its OWN current vectors, so it takes display precedence — the snapshot stays a click/outage
    // fallback (see the snapshot promote below + statewide outlines), never shadowing the live CAD
    // with a staler harvest. (Fort Bend, Tier B, is tiled — Phase 2 — and has no whole-county
    // snapshot loaded.)
    if (SNAPSHOT_COUNTIES.has(key) && preferSnapshotForDisplay({ hasSnapshot: !!getSnapshot(key), liveUrl: layerUrlsRef.current[key] })) {
      showSnapshotDisplay(key);
      return;
    }

    const url = layerUrlsRef.current[key];
    if (!url) return;
    const src = trimLayerUrl(url);

    /* NEW-2 (a) — DEDUPE BY RESOLVED URL, NOT BY COUNTY KEY. `co_larimer` used to carry the exact
       same URL as `co_statewide`, so this function added TWO identical Leaflet layers over the
       same ground and doubled every request to the slowest host in the app. Structural, not a
       special case for Larimer: any key that resolves to an endpoint already on the map becomes an
       ALIAS of the layer that is already there. Four counties + Waller are in that position today
       and the next one parked on a composite is covered for free. */
    const twin = Object.keys(displaysRef.current).find((k) => displaySrcRef.current[k]?.url === src);
    if (twin) {
      displaysRef.current[key] = displaysRef.current[twin];
      displaySrcRef.current[key] = { url: src, owner: displaySrcRef.current[twin].owner };
      return;
    }

    /* NEW-2 (b) — THE HANG-GUARD EXEMPTION FOLLOWS THE URL, NOT THE `statewide` FLAG ON THE KEY.
       The composite is exempt because pulling it would leave the map with nothing to see or click
       — a property of the ENDPOINT. Keyed off `STATEWIDE_KEYS` instead, a county sharing the
       composite's URL got the OPPOSITE policy: the 8s guard fired on the county-keyed copy,
       `markDown` pulled it, `recordSourceResult` opened the breaker, and the banner told the owner
       his county server was slow while pointing him at the very host it had just declared dead. */
    const statewide = isStatewideLayerUrl(src);
    // A county we already know is down: don't add a layer that will only spin — the
    // statewide outlines cover it. Never skip the statewide source itself (the
    // universal fallback).
    if (!statewide && isSourceOpen(key)) return;

    // The statewide TxGIO source has its /query disabled upstream, so its vector layer
    // draws nothing; makeParcelDisplayLayer renders it as a server /export image overlay
    // instead. A real, queryable CAD gets the three-regime adaptive layer (NEW-1: vector
    // close-in, the same /export image wide, nothing far out — see parcelDisplay.js), which
    // also backs the instant click highlight while close-in. What you SEE stays == what you
    // can SELECT (the B137 rule) in every regime: the click path (queryAtPoint) always
    // identifies via a live point query, never against what happened to be drawn.
    const fl = makeParcelDisplayLayer(url, { getObstacles: lotNumberObstacles, wide: true, snapshotCounty: CLIENT_SNAPSHOT_COUNTIES.includes(key) ? key : undefined });
    // NEW-1 (wide view) — a source whose wide-view tiles are backing off from a busy county server says so (the bottom hint), instead of a silently blank patch
    fl.on("widestate", (st) => { wideBusyRef.current[key] = { busy: !!(st && st.busy), error: !!(st && st.error) }; const all = Object.values(wideBusyRef.current); setWideBusy(all.some((x) => x.busy)); setWideRefused(all.some((x) => x.error)); });
    // B1427664 — NEW-3: `fl.addTo(map)` is deferred to the END of this function, after every
    // listener below is wired. `onAdd` (fired synchronously inside `addTo`) is what actually
    // KICKS OFF this layer's first request — a vector FeatureLayer's own metadata fetch fires
    // "requeststart" synchronously inside `onAdd` (esri-leaflet's `Service._request`), and a raster
    // layer's `onAdd` synchronously fires "loading" the same way — so a listener attached AFTER
    // `addTo` misses that very first event and only catches a SECOND cycle, which never comes
    // unless the map is panned again. Measured live in this item's own headless harness: with
    // `addTo` first (the shape every branch below used to share), the "still loading" notice never
    // armed at all for a view that was never touched again after entering select mode — exactly
    // the reported case (fly to a site, turn on Select, do nothing else).
    displaysRef.current[key] = fl;
    displaySrcRef.current[key] = { url: src, owner: key };
    // The statewide TxGIO layer is the UNIVERSAL fallback — let it load even when it's
    // slow, and NEVER pull it on a hiccup. A slow statewide outline still beats no
    // outline (that "took a while to load but worked" wait IS this layer); removing it
    // would leave the user with nothing to see OR click. Only a real county layer gets
    // the hang-guard below.
    if (statewide) {
      // B1427664 — NEW-2: `makeParcelDisplayLayer` draws a query-disabled composite (TxGIO today;
      // any future state whose /query is also disabled) as an esri-leaflet RASTER layer
      // (`EL.dynamicMapLayer` with `f:"image"`) instead of the vector `FeatureLayer` every queryable
      // CAD uses — and esri-leaflet's raster layer has a COMPLETELY DIFFERENT event vocabulary:
      // "loading" → "load"/"error", never "requeststart"/"requestsuccess"/"requesterror" (verified
      // against esri-leaflet's own source: RasterLayer's `f:"image"` branch calls `_renderImage`
      // directly, bypassing the Service-based request entirely, so the FeatureLayer-shaped events
      // this handler used to listen for COULD NEVER FIRE). That means the existing statewide outage
      // banner below was already dead code before this item — silently, since nothing here ever
      // reported "no listener call = no problem". Ask which lifecycle THIS layer actually has,
      // rather than assuming every statewide composite is drawn the same way (a future state whose
      // /query works fine still gets the ordinary vector FeatureLayer and its real event names).
      const imageMode = parcelDisplayIsImageOnly(src);
      // NEW-1: this layer is NEVER pulled on a hiccup (see above), so it has no hang-guard at all
      // and can otherwise sit silently slow forever. `everDrew` only gates the "still loading"
      // notice below — it never affects the layer itself.
      let everDrew = false;
      let slowTimer = null;
      const clearSlowTimer = () => { if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; } };
      const armSlow = () => {
        if (everDrew || slowTimer) return;
        slowTimer = setTimeout(() => {
          slowTimer = null;
          if (parcelNoticeAllowed(fl) && sourceNoticeStillPlausible(displayNoticeShape(key))) markDisplaySlow(key, true);
        }, SLOW_DISPLAY_NOTICE_MS);
      };
      const onDrew = () => { everDrew = true; clearSlowTimer(); markDisplaySlow(key, false); };
      // B1164656 (NEW-2) — a per-county Drive PARCEL SNAPSHOT (B629) already fell back and is
      // showing its own cached outlines (see markDown below); blaming "statewide" outlines for the
      // outage on top of that both misnames the source ON SCREEN and, if it fires after the cache
      // banner, silently overwrites the correct message with a less accurate one.
      const onFail = () => {
        clearSlowTimer(); markDisplaySlow(key, false);
        if (!parcelNoticeAllowed(fl)) return; // NEW-1 — tool off / layer gone / below its draw range: silence
        if (CLIENT_SNAPSHOT_COUNTIES.some((c) => downDisplaysRef.current.has(c) && getSnapshot(c))) return;
        // NEW-1 — the composite is scoped to one STATE (txgio_statewide → TX, co_statewide → CO);
        // don't say "statewide" is slow while the view has since moved to the other one.
        setSourceNotice({ state: COUNTIES_MAP[key] && COUNTIES_MAP[key].state }, "Statewide parcel outlines are slow right now — clicking a lot still adds it.");
      };
      if (imageMode) { fl.on("loading", armSlow); fl.on("load", onDrew); fl.on("error", onFail); }
      else { fl.on("requeststart", armSlow); fl.on("load", onDrew); fl.on("requesterror", onFail); }
      fl.addTo(map); // NEW-3 — listeners are wired above; only now does the first request fire
      return;
    }

    let settled = false; // health of this county layer's first real draw, decided once
    let timer = null;
    let slowTimer = null; // B1427664 — the shorter "still loading" notice timer, independent of the hang-guard above
    const stopTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const clearSlowTimer = () => { if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; } };
    const markDown = () => {
      if (settled) return;
      // NEW-1 — a timer armed while the tool was on can fire after it was turned off (or after the view left this
      // county): the layer is already gone, so there is nothing to pull, record or announce. Retire quietly.
      if (!parcelNoticeAllowed(fl)) {
        // Gone (tool off / layer removed) → retire for good. Merely below its draw range → leave it armed-able for zoom-in.
        if (!(outlinesWantedRef.current && isLiveDisplayLayer(displaysRef.current, fl))) { settled = true; stopTimer(); clearSlowTimer(); markDisplaySlow(key, false); }
        return;
      }
      settled = true; stopTimer(); clearSlowTimer(); markDisplaySlow(key, false);
      // A real county's outline request hung/errored → pull the dead layer (so the map
      // stops spinning), record the host as failing so CLICKS skip it too, and rely on
      // the TxGIO statewide outlines for this area (keep what you SEE == what you can
      // SELECT, the B137 rule).
      try { map.removeLayer(fl); } catch (_) {}
      // NEW-2 — drop every key pointing at this layer, not just the one that armed the guard, so
      // an alias can never hand a detached layer to `optimisticHitAt`.
      Object.keys(displaysRef.current).forEach((k) => {
        if (displaysRef.current[k] === fl) { delete displaysRef.current[k]; delete displaySrcRef.current[k]; }
      });
      recordSourceResult(key, false);
      downDisplaysRef.current.add(key);
      setTimeout(syncDisplaysToView, 0); // B1976336 — bring in the statewide backup for this county
      // B1164656 (NEW-1/NEW-2) — a county with a loaded Drive PARCEL SNAPSHOT has a real fallback
      // better than the generic statewide outline: its OWN saved copy, which the click path now
      // (NEW-1, `snapshotHitAt` in `handleClick`) resolves a lot from too. Show it, and say so —
      // naming the cache and its as-of date beats a banner that blames "statewide" outlines for
      // what's actually our own saved copy, and only promises a click works where that's now true.
      if (SNAPSHOT_COUNTIES.has(key) && getSnapshot(key)) {
        showSnapshotDisplay(key);
        setSourceNotice({ county: key }, cacheFallbackNotice(key));
        return;
      }
      // B1164656 (NEW-2) — a DIFFERENT nearby real county going down (no snapshot of its own) is
      // strictly less relevant than a cache banner already telling the truth about a snapshot
      // county in view; never let it clobber that message with the generic one (the same
      // ordering problem the statewide handler above guards against).
      if (CLIENT_SNAPSHOT_COUNTIES.some((c) => downDisplaysRef.current.has(c) && getSnapshot(c))) return;
      setSourceNotice({ county: key }, countyOutageMessage(statewideKeysForState(COUNTIES_MAP[key] && COUNTIES_MAP[key].state).length > 0, sourceDisplayName(key)));
    };
    // Arm the hang-timer only once a request to the host is actually in flight, so we
    // never false-flag a county just because we're zoomed out below the outline zoom
    // (no request made). A live host fires 'load' well within the window.
    // NEW-1 (2026-10-04) — a queryable CAD's display is ONE plain vector layer in every county
    // (MapServer or FeatureServer): Planyr owns the outlines and the lot numbers, so there is no
    // county /export image sublayer to wire any more (that image-mode vocabulary survives only in the
    // statewide branch above).
    const wireDisplayHealth = (target) => {
      const startEvt = "requeststart";
      const errEvt = "requesterror";
      target.on(startEvt, () => {
        // V1475200 — below its zoom floor a healthy layer reads its metadata, asks for no cells and never
        // "loads"; arming the hang-guard then pulled a working county for the statewide picture. See layerInDrawRange.
        if (!layerInDrawRange(fl)) return;
        if (!settled && !timer) timer = setTimeout(() => { timer = null; if (layerInDrawRange(fl)) markDown(); }, DISPLAY_LOAD_TIMEOUT_MS);
        // B1427664 — a much shorter "still loading" notice, well inside the 8s hang-guard: a real
        // CAD host that's merely slow (not yet hung) drew nothing and said nothing for up to 8s.
        if (!settled && !slowTimer) {
          slowTimer = setTimeout(() => {
            slowTimer = null;
            if (parcelNoticeAllowed(fl) && sourceNoticeStillPlausible(displayNoticeShape(key))) markDisplaySlow(key, true);
          }, SLOW_DISPLAY_NOTICE_MS);
        }
      });
      target.on("load", () => { if (!settled) { settled = true; stopTimer(); clearSlowTimer(); markDisplaySlow(key, false); } }); // drew fine — healthy
      target.on(errEvt, markDown);
    };
    wireDisplayHealth(fl);
    fl.addTo(map); // NEW-3 — listeners are wired above; only now does the first request fire
  };
  /* B1976336 (NEW-1) — the display layer set follows the VIEW: only sources whose bbox (or, for a
   * statewide composite, whose state) is in view are drawn; layers that left the view are removed
   * (which also drops their in-flight tile work and their attribution). Runs on entering select
   * mode, after each moveend, and as each source's URL resolves. */
  const wantedDisplaysRef = useRef(null);
  const snapshotsWarmedRef = useRef(new Set()); // B2092656 ×3 — counties whose saved copy this select session already warmed (one Drive check each, as before)
  const syncDisplaysToView = (stagger = false) => {
    const map = mapRef.current;
    if (!map || !outlinesWantedRef.current) return;
    const b = map.getBounds();
    /* 2026-12-16 — below the wide floor NO county draws a lot line (WIDE_ABS_MIN_ZOOM), yet every county in a continental view used to get its
     * layer built, its service metadata fetched and its credit added. Out there the wanted set is empty (which also drops their credits). */
    const tooFar = map.getZoom() < WIDE_ABS_MIN_ZOOM;
    const want = new Set(tooFar ? [] : displaySourcesForView({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }));
    // A county whose own live layer failed is backed by its state's statewide composite (the
    // composite is otherwise drawn only where no county source exists — one source per area).
    downDisplaysRef.current.forEach((k) => {
      if (want.has(k)) statewideKeysForState(COUNTIES_MAP[k] && COUNTIES_MAP[k].state).filter((sk) => stateLayerCoversCounty(sk, k)).forEach((sk) => want.add(sk)); // NEW-2 — only a state layer that holds the failed county
    });
    wantedDisplaysRef.current = want;
    /* B2092656 ×3 — warm a county's whole-county saved copy only when the view needs that county. It used to warm
     * Chambers + Waller on EVERY Select-parcels-on, in Georgia too — Michael's two long frames (161 / 308 ms). */
    CLIENT_SNAPSHOT_COUNTIES.forEach((c) => {
      if (!want.has(c) || snapshotsWarmedRef.current.has(c)) return;
      snapshotsWarmedRef.current.add(c);
      ensureSnapshot(c).catch(() => {});
    });
    setOutlineFloor(tooFar ? PARCEL_MINZOOM : Math.max(PARCEL_MINZOOM, displayFloorForView({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() })));
    setOutlineSources([...want].filter((k) => COUNTIES_MAP[k] && !COUNTIES_MAP[k].statewide).map((k) => ({ floor: Math.max(PARCEL_MINZOOM, displayMinZoomOf(k)), wide: wideSupportedForUrl(layerUrlsRef.current[k] || COUNTIES_MAP[k].layerUrl) })));
    Object.keys(displaysRef.current).forEach((k) => { if (!want.has(k)) removeDisplay(k); });
    // A statewide BACKUP draws only the counties whose own live source failed, never the whole view (V1475200 follow-up).
    const base = tooFar ? [] : displaySourcesForView({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    const scopeBackups = () => Object.entries(displaysRef.current).forEach(([k, l]) => {
      // keyed by the composite's own key — an alias (a county parked on the same URL) would answer "primary" for the same layer
      if (COUNTIES_MAP[k] && COUNTIES_MAP[k].statewide && l && typeof l.setCountyScope === "function") l.setCountyScope(statewideBackupScope(k, base, [...downDisplaysRef.current]));
    });
    scopeBackups(); // layers already on the map
    if (stagger === true) {
      /* B2092656 ×2 — entering select mode builds every wanted county's layer (an esri featureLayer, its tile layer, its
       * lot-number layer: ~15–25 ms each). One task per layer, so the toggle never holds the thread for the sum. */
      want.forEach((k) => {
        if (!layerUrlsRef.current[k]) return;
        setTimeout(() => { if (outlinesWantedRef.current) { addDisplay(k); scopeBackups(); } }, 0);
      });
      return;
    }
    want.forEach((k) => { if (layerUrlsRef.current[k]) addDisplay(k); });
    scopeBackups(); // …and any added just now (a no-op for the ones already scoped)
  };
  /* B1976336 — read-only diagnostic: which parcel sources are drawing and how many outline features
   * each holds right now. Gated at CALL time by `isDiagArmed` (see diagArm.js), writes nothing. The
   * "features held stays bounded to the view across a zoom cycle" acceptance reads this. */
  useEffect(() => {
    const hook = () => {
      if (!isDiagArmed(window)) return null;
      const seen = new Set();
      const layers = [];
      Object.entries(displaysRef.current).forEach(([key, fl]) => {
        if (!fl || seen.has(fl)) return;
        seen.add(fl);
        let held = 0, drawn = 0;
        try { if (typeof fl.eachFeature === "function") fl.eachFeature((l) => { held++; if (typeof l.isDrawn === "function" ? l.isDrawn() : (mapRef.current && mapRef.current.hasLayer(l))) drawn++; }); } catch (_) {}
        layers.push({ key, url: displaySrcRef.current[key] && displaySrcRef.current[key].url, held, drawn, wide: fl._wide ? { ...fl._wide.info(), ...(fl._wide.stats() || {}) } : null }); // NEW-1 (wide view): the larger-lots stage's own state — stage, lots held, requests made/aborted/retried
      });
      return { sources: layers.map((l) => l.key), layers, held: layers.reduce((n, l) => n + l.held, 0), drawn: layers.reduce((n, l) => n + l.drawn, 0) };
    };
    window.__mapParcelDisplay = hook;
    return () => { if (window.__mapParcelDisplay === hook) window.__mapParcelDisplay = null; };
  }, []);
  /* NEW-1 (Memphis radius ×2) — READ-ONLY: the lots Select parcels is holding, as the app holds them (county key, the id the
   * card shows, the attribute bag, the WGS84 rings). The live audit reads owner / parcel id / acreage from HERE rather than
   * guessing from network traffic. Answers only under automation, checked at CALL time; writes nothing. */
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const hook = () => (window.__PLANYR_E2E ? selectedRef.current.map((x) => ({ county: x.county, acct: x.acct, addr: x.addr, attrs: x.attrs, rings: x.rings })) : null);
    window.__mapSelectedParcels = hook;
    return () => { if (window.__mapSelectedParcels === hook) window.__mapSelectedParcels = null; };
  }, []);
  /* NEW-1 (Memphis line band) — READ-ONLY: what the LAST lot click asked, in which round, and what answered. Under automation
   * only, checked at CALL time; the live line-band audit reads it to say WHICH county a refused click went to. */
  const lastIdentifyRef = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const hook = () => (window.__PLANYR_E2E ? lastIdentifyRef.current : null);
    window.__mapLastIdentify = hook;
    return () => { if (window.__mapLastIdentify === hook) window.__mapLastIdentify = null; };
  }, []);
  const clearDisplays = () => {
    wantedDisplaysRef.current = null;
    snapshotsWarmedRef.current.clear();
    const map = mapRef.current;
    const seen = new Set(); // NEW-2 — aliased keys share ONE layer; remove it once
    Object.values(displaysRef.current).forEach((fl) => {
      if (!fl || seen.has(fl)) return;
      seen.add(fl);
      try { map && map.removeLayer(fl); } catch (_) {}
    });
    displaysRef.current = {};
    displaySrcRef.current = {};
    wideBusyRef.current = {}; setWideBusy(false); setWideRefused(false);
    retractSourceNotice(); // NEW-1 — the tool is off; a parcel-source banner must not outlive it
    sourceNoticeDismissedRef.current = false; // NEW-1 (amendment) — the session ended; a later outage is a new occasion
    // B1427664 — every layer is gone, so nothing is "still loading" until select mode reopens
    // them fresh; leaving stale keys here would light the tip immediately on re-entry.
    setSlowDisplayKeys((prev) => (prev.size ? new Set() : prev));
  };
  const removeDisplay = (key) => {
    const map = mapRef.current;
    const fl = displaysRef.current[key];
    if (!fl) return;
    // NEW-2 — an ALIAS drops only its own reference; the layer belongs to the key that created it.
    if (displaySrcRef.current[key] && displaySrcRef.current[key].owner !== key) {
      delete displaysRef.current[key]; delete displaySrcRef.current[key];
      return;
    }
    // NEW-1 (parcel opacity race) — OWNERSHIP OF A SHARED LAYER MUST NOT DECIDE WHETHER IT IS
    // DESTROYED. `key` is "owner" here only because its addDisplay call happened to be the first
    // to reach this URL (an accident of async resolve order, e.g. `waller` racing `txgio_statewide`
    // — both point at the same statewide TxGIO layer). Tearing the Leaflet layer down while an
    // ALIAS still needs it (txgio_statewide covers the whole state, Waller only its own county)
    // orphans that layer's own in-flight /export image forever at opacity 0 — esri-leaflet adds
    // the request's image straight to the map, bypassing the layer's tracked reference, and its
    // own onRemove cleanup only ever knew about that tracked reference. Measured live via
    // ui-audit/verify-parcel-outline-opacity.mjs: Waller's Drive snapshot loading (which swaps
    // Waller onto its own vector layer via showSnapshotDisplay → removeDisplay('waller')) while
    // the shared statewide raster layer's /export was still in flight left a fully-loaded,
    // correctly-positioned image stuck invisible for the rest of the session. So: only actually
    // tear the layer down when NO other key still references it; otherwise hand ownership to one
    // of the remaining aliases and leave the layer running for them.
    const survivor = Object.keys(displaysRef.current).find((k) => k !== key && displaysRef.current[k] === fl);
    if (survivor) {
      delete displaysRef.current[key]; delete displaySrcRef.current[key];
      displaySrcRef.current[survivor] = { url: displaySrcRef.current[survivor].url, owner: survivor };
      return;
    }
    try { map && map.removeLayer(fl); } catch (_) {}
    delete displaysRef.current[key]; delete displaySrcRef.current[key];
  };

  // B629 — the Phase-1 client-loaded (whole-county) snapshot counties. Chambers + Waller ride the
  // flaky State/TxGIO service and are small enough to hold whole in the browser. Fort Bend (Tier B)
  // is tiled — Phase 2 — so it is NOT warmed/whole-loaded here.
  const CLIENT_SNAPSHOT_COUNTIES = ["chambers", "waller"];

  /* When a county's Drive snapshot finishes loading/refreshing (first IndexedDB hydrate or a fresh
     nightly copy), swap its on-map display to the snapshot vector layer so outlines + clicks come
     from the reliable local copy. If it's already the snapshot layer, it self-refreshes. */
  useEffect(() => {
    const off = onSnapshotChange((county) => {
      if (!outlinesWantedRef.current || !mapRef.current) return;
      const cur = displaysRef.current[county];
      if (cur && cur._isSnapshot) return; // already the snapshot layer (self-refreshing)
      // B787 — swap the on-map display to the snapshot when it's actually the preferred display
      // source for this county (an image-only/unreachable live source — Waller). A healthy
      // queryable CAD (Chambers → CCAD) keeps its own current vectors; don't flicker them out for a
      // staler snapshot (the snapshot still serves clicks/outage via the promote path) — UNLESS
      // B1164656 (NEW-1/NEW-2): that live CAD's own display already gave up this session
      // (`downDisplaysRef`, set by `markDown`) and the snapshot only just now finished loading —
      // then the cache IS the best available outline source and should say so.
      const preferred = preferSnapshotForDisplay({ hasSnapshot: !!getSnapshot(county), liveUrl: layerUrlsRef.current[county] });
      const knownDown = downDisplaysRef.current.has(county) && !!getSnapshot(county);
      if (!preferred && !knownDown) return;
      showSnapshotDisplay(county);
      if (knownDown && !preferred) setSourceNotice({ county }, cacheFallbackNotice(county));
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* enter/leave select mode: show all counties' outlines, set the +/− cursor,
     enable click-to-identify. */
  useEffect(() => {
    selectModeRef.current = selectMode;
    const map = mapRef.current;
    if (!map) return;
    // Flag select mode on the container so the boundary overlays' interactive fills
    // (`.pf-boundary-hit`, B695) drop Leaflet's pointer cursor and inherit the +/−
    // parcel cursor — the tool owns the cursor, not the fill (see index.css).
    // Drawing flags the same class: those fills must not take the pointer from a corner click either.
    try { map.getContainer().classList.toggle("pf-select-mode", !!(selectMode || drawMode)); } catch (_) {}
  }, [selectMode, drawMode]);
  /* The lot-line display set follows `outlinesWanted` (Select parcels, or Draw with "Show parcels" ticked). */
  useEffect(() => {
    outlinesWantedRef.current = outlinesWanted;
    const map = mapRef.current;
    if (!map) return;
    if (outlinesWanted) {
      // The cached parcel snapshots (B629) are warmed by `syncDisplaysToView` for the counties IN VIEW only
      // (B2092656 ×3) — warming both Texas counties here froze the toggle wherever the map was.
      /* B2092656 — turning Select parcels on ran React's commit AND the whole display sync (two county-polygon
       * sweeps, layer construction) in ONE task: 43–85 ms measured, 283 ms on Michael's Chrome. The sync is
       * its own task now (next tick) so the toggle's commit paints first; nothing reads the displays between. */
      let t = null, off = false;
      // NEW-1 (wide view) — the verified size-column table is its own small chunk, read only now; a layer built before it arrived would never get a wide stage.
      wideViewReady().then(() => { if (!off) t = setTimeout(() => syncDisplaysToView(true), 0); });
      const onViewMoved = () => { clearTimeout(t); t = setTimeout(syncDisplaysToView, 200); };
      map.on("moveend", onViewMoved);
      return () => { off = true; clearTimeout(t); map.off("moveend", onViewMoved); };
    } else {
      clearDisplays();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outlinesWanted]);

  /* Stable per-parcel key (county-namespaced — OBJECTIDs are only unique within one
     CAD layer, so a multi-county assembly could otherwise collide). */
  const parcelKey = (county, rings, attrs) => {
    return parcelKeyOf(attrs, rings, { namespace: county, stack: stackRuleForCounty(county) }); // NEW-1 — a county whose layer stacks rows on one lot keys the LOT, not the row
  };

  /* B441 — find the parcel outline already DRAWN under a click, with zero network.
     The county display layers (makeParcelLayer) are esri-leaflet vector featureLayers,
     so the lot under the cursor is already client-side geometry; we hit-test it to
     paint an instant optimistic highlight before the (variable, often multi-second)
     county identify even starts. Prefers a real county's outline over the statewide
     TxGIO backup (mirrors identify's source priority), then the tighter parcel when
     several overlap. Returns a hit shaped like an identify hit ({county, feature}) or
     null when nothing's loaded under the point (→ fall back to await-identify). */
  const pointInLngLatRing = (lng, lat, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  const optimisticHitAt = (latlng) => {
    let best = null; // { county, feature(esri), acres, real }
    const walked = new Set(); // NEW-2 — aliased keys share one layer; walk its features once
    for (const [county, fl] of Object.entries(displaysRef.current)) {
      if (!fl || typeof fl.eachFeature !== "function") continue;
      if (walked.has(fl)) continue;
      walked.add(fl);
      /* NEW-2 — "is this a REAL county CAD hit?" is a question about the ENDPOINT, not the key. A
         county parked on a statewide composite draws COMPOSITE features, so a hit off it is a
         statewide-backup hit however the key is spelled — which is what decides whether a genuine
         neighbouring CAD hit should win instead. Falls back to the key test for the snapshot
         layers, which have no live URL. */
      const src = displaySrcRef.current[county];
      const real = src ? !isStatewideLayerUrl(src.url) : !STATEWIDE_KEYS.includes(county);
      fl.eachFeature((layer) => {
        // Cheap bbox reject first — only convert/test the 1-3 features that could contain it.
        try { if (layer.getBounds && !layer.getBounds().contains(latlng)) return; } catch (_) { return; }
        const esri = geoJsonToEsriFeature(layer.feature);
        if (!esri) return;
        const parts = outerRingsLngLat(esri); // [[lon,lat]…] per outer tract (multipart-safe)
        if (!parts.length || !parts.some((p) => pointInLngLatRing(latlng.lng, latlng.lat, p))) return;
        const acres = ringsAcres(parts) ?? Infinity;
        if (!best || (!best.real && real) || (best.real === real && acres < best.acres))
          best = { county, feature: esri, acres, real };
      });
    }
    return best ? { county: best.county, feature: best.feature } : null;
  };

  // A click inside an ALREADY-highlighted parcel → its key (for an instant local
  // toggle-off, no network). Tests the live highlight geometry via selectedRef.
  const selectedHitAt = (latlng) => {
    const rec = selectedRef.current.find((s) => (s.latlngsList || []).some((ll) => pointInPoly(latlng.lat, latlng.lng, ll)));
    return rec ? rec.key : null;
  };

  // Undo an optimistic highlight + its provisional selection record (used when the
  // authoritative identify disagrees, finds nothing, or errors). Visibly legible: the
  // flashed highlight vanishes rather than stranding a mismatched outline (B441 rule).
  const rollbackHit = (key) => {
    if (hilitesRef.current[key]) { try { mapRef.current.removeLayer(hilitesRef.current[key]); } catch (_) {} delete hilitesRef.current[key]; }
    setSelected((s) => s.filter((x) => x.key !== key));
  };

  /* Highlight + add ONE identified parcel to the selection (idempotent — never
     toggles off). The SINGLE parcel-pipeline both click-to-select and
     address-search-select use, so they behave identically (B233). `at` is the
     query point used only for the Chambers→true-county relabel. Returns
     { key, attrs, rings } or null if the record has no polygon. */
  const addParcelHit = (hit, at) => {
    if (editingNoteRef.current) return null; // a stray pick must not re-aim an open note (NEW-1, 2026-10-08)
    const { county, feature: feat } = hit;
    // ALL outer parts: a multipart parcel ("TRS 3 & 5" = two tracts) must highlight +
    // plan every piece, not just the largest (B36c).
    const rings = outerRingsLngLat(feat);
    if (!rings.length) return null;
    const attrs = feat.attributes || {};
    const key = parcelKey(county, rings, attrs);
    const map = mapRef.current;
    if (!hilitesRef.current[key]) {
      const latlngsList = rings.map((r) => r.map(([lon, lat]) => [lat, lon])); // every part — highlight + cursor hit-test
      // Multipolygon nesting ([[part],[part]]) so each separate tract draws as its own
      // filled shape — not as a hole punched out of the first (Leaflet's 2-level form).
      hilitesRef.current[key] = L.polygon(latlngsList.map((ll) => [ll]), { color: PAL.accent, weight: 2.5, fillColor: PAL.accent, fillOpacity: 0.14, interactive: false }).addTo(map);
      setSelected((s) => (s.some((x) => x.key === key) ? s : [...s, { key, rings, latlngsList, addr: situsFor(county, attrs), acct: idAttrFor(county, attrs), attrs, county }])); // dedupe by key (B22)
      // B36(a): the statewide TxGIO layer can answer for a Harris/FB lot — relabel via a
      // true point-in-county lookup (non-blocking). Keyed off STATEWIDE_KEYS, not a
      // hardcoded "chambers": B787 moved the statewide role from the `chambers` key to the
      // dedicated `txgio_statewide` key, so a statewide-backup hit now carries
      // `county === "txgio_statewide"`. Guarding on the statewide set keeps the relabel
      // firing (and skips the wasted lookup for a real CCAD Chambers hit, which is already
      // correctly its own county).
      if (STATEWIDE_KEYS.includes(county) && at) {
        countyAtPoint(at.lng, at.lat)
          .then(({ key: ckey }) => { if (ckey && ckey !== county) setSelected((s) => s.map((x) => (x.key === key ? { ...x, county: ckey } : x))); })
          .catch(() => {});
      }
    }
    return { key, attrs, rings };
  };

  /* Build the parcel-query candidates for a point. Drops any primary whose circuit
     breaker is OPEN — we just saw it fail, so don't re-hammer it on every click and
     re-incur the (now time-boxed) failure (B244) — but ALWAYS keeps the statewide
     source so coverage holds. Also returns the real (non-statewide) CAD candidates so
     a statewide answer can be honestly flagged as a "backup". */
  const resolveCandidates = (latlng) => {
    const all = candidateCountiesForPoint(latlng.lat, latlng.lng)
      .map((county) => ({ county, url: layerUrlsRef.current[county], statewide: STATEWIDE_KEYS.includes(county) }))
      .filter((c) => c.url);
    const realPrimaries = all.filter((c) => !STATEWIDE_KEYS.includes(c.county));
    const healthy = filterHealthyCandidates(all, STATEWIDE_KEYS);
    // NEW-2 (B1639697) — a single healthy real CAD (Harris, Fort Bend, …) needs no statewide
    // co-query; see suppressRedundantStatewide's own header for why this is safe against the
    // outage-resilience behavior the parallel race exists for.
    const candidates = suppressRedundantStatewide(healthy, realPrimaries, STATEWIDE_KEYS);
    return { candidates, realPrimaries };
  };
  /* NEW-1 (Memphis line band, B2289168 ×3) — the sources of every county whose line passes near this point (and, when the
     outline under the cursor came from a county's live display, that county too — what is DRAWN there is evidence of who owns
     it). Asked only after the routed county found no lot; see lib/identifyWithFallback.js. */
  const neighbourCandidates = (latlng, extraKeys = []) => {
    const keys = [...extraKeys.filter(Boolean), ...lineNeighbourKeysForPoint(latlng.lat, latlng.lng)];
    const list = [...new Set(keys)]
      .map((county) => ({ county, url: layerUrlsRef.current[county], statewide: STATEWIDE_KEYS.includes(county) }))
      .filter((c) => c.url);
    return filterHealthyCandidates(list, STATEWIDE_KEYS);
  };
  /* NEW-1 (Memphis line band) — the sources this point could be in whose breaker is OPEN (so the rounds above skipped them):
     asked once, last, before the app says "No lot here". */
  const skippedCandidates = (latlng, extraKeys = []) => {
    const keys = [...new Set([...candidateCountiesForPoint(latlng.lat, latlng.lng), ...extraKeys.filter(Boolean), ...lineNeighbourKeysForPoint(latlng.lat, latlng.lng)])];
    return keys.filter((k) => isSourceOpen(k))
      .map((county) => ({ county, url: layerUrlsRef.current[county], statewide: STATEWIDE_KEYS.includes(county) }))
      .filter((c) => c.url);
  };
  /* NEW-2 (2026-10-28) — COUNTY FIRST, THE STATE'S LAYER WHEN THE COUNTY DOES NOT ANSWER (owner: "wire it to the county one, but then default it
     to the state one"). Asked by lib/identifyWithFallback.js right after a first round in which a county was SILENT; what it returns is decided
     by the pure lib/parcelFallbacks.js (the state layer only where it really holds the county, then any town layer the county row declares). */
  const fallbackSourcesFor = (latlng) => async ({ silent }) => {
    const list = await fallbackCandidates(fallbackSpecsFor({ failed: silent, lat: latlng.lat, lng: latlng.lng }), (k) => layerUrlsRef.current[k]);
    return filterHealthyCandidates(list, STATEWIDE_KEYS);
  };
  /* The notice for a lot that came from a fallback (or null): the words come from the fallback's own label, never a hardcoded "TxGIO". */
  const fallbackBackup = (hit) => (hit && hit.fallback ? { kind: hit.fallback.kind, text: fallbackNoticeText({ failedKey: hit.fallback.failed, label: hit.fallback.label, copy: hit.fallback.copy }) } : null);
  // A statewide-backup answer reports the parcel's true county in its `county` attr
  // ("FORT BEND"); title-case it for the badge, or fall back to a generic phrase.
  const titleCase = (s) => String(s || "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const backupCountyLabel = (attrs) => { const c = findAttr(attrs, /^county$/i); return c ? titleCase(c) : "This county"; };
  // " · as of Jul 3, 2026" from a snapshot's generatedAt ISO string, or "" when unknown. Pure.
  const fmtAsOf = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? ` · as of ${d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}` : ""; };
  // B1164656 (NEW-2) — the accurate banner for "this county's outlines are Planyr's saved Drive
  // copy, not the live CAD": names the county + the snapshot's as-of date, and promises a click
  // works only because NEW-1 (`snapshotHitAt` in `handleClick`) made that true.
  const cacheFallbackNotice = (key) => {
    const v = snapshotVintage(key);
    return `${titleCase(key)} County's live parcel server is unavailable — showing Planyr's saved copy${fmtAsOf(v && v.asOf)}. Clicking a lot still selects it.`;
  };

  // B629 — the parcel under a point from any LOADED Drive snapshot, shaped like an identify hit
  // ({county, feature}), or null. The last-resort answer when every live source is unreachable.
  // B2092656 ×3 — the copy lives in a worker now, so this asks it (async); the answer is one lot, not the county.
  const snapshotHitAt = (lng, lat) => snapshotHitAtLib(lng, lat, SNAPSHOT_COUNTIES);

  const handleClick = async (latlng, ack = null) => {
    const epoch = selectEpochRef.current; // B2451472 — a clear while this lookup is in flight abandons it (see selectEpochRef)
    const cleared = () => epoch !== selectEpochRef.current;
    await ensureCountyGeometryAt(latlng.lat, latlng.lng); // NEW-1 (Memphis radius ×2) — name the county even on an early click
    // Auto-route: figure out which configured county/counties could contain this
    // point, then identify against each one's CAD service and use whatever answers.
    // No county pre-selection required; a border straddle queries both and we take
    // the first hit. Candidates with an unresolved URL (service still loading or
    // down), or a primary whose breaker is open, are skipped this click.
    const { candidates, realPrimaries } = resolveCandidates(latlng);
    const nearSources = neighbourCandidates(latlng); // NEW-1 (Memphis line band) — a county across a nearby line may own it
    /* ⛔ B1597232 — "STILL LOADING" IS ONE OF *TWO* REASONS THERE IS NOTHING TO QUERY, AND SAYING IT
     * FOR THE OTHER ONE IS A LIE THAT NEVER RESOLVES. Since the Wayne→Oakland fix,
     * `candidateCountiesForPoint` returns an EMPTY list for a point whose county is confidently
     * resolved and has no parcel source wired — which is a permanent, knowable fact, not a warm-up.
     * Telling the owner to "give it a second and click again" there invites him to click forever.
     * `countyIdentity` already knows the difference and already supplies the sentence; the outage
     * and pending cases keep their existing wording untouched. Same shape as the no-hits branch
     * below, which has named the county since B209502. */
    if (!candidates.length) {
      const gap = parcelGapNotice(countyIdentity(latlng.lat, latlng.lng), latlng);
      if (!nearSources.length && !skippedCandidates(latlng).length) { // NEW-1 (Memphis line band) — else a county across a nearby line (or a breaker-skipped one) is still asked below
        setErr(gap
          ? gapToast(gap)
          : "Parcel services are still loading — give it a second and click again.");
        ack?.empty("No lot here");
        return;
      }
    }
    setErr(""); setFallbackOffer(null); setBackupNotice(null); setCachedNotice(null); setLocateFar(false);

    // Instant local toggle-off: a click inside an already-highlighted parcel deselects
    // it with zero network round-trip — we already have its geometry (B441).
    const selKey = selectedHitAt(latlng);
    if (selKey && hilitesRef.current[selKey]) {
      mapRef.current.removeLayer(hilitesRef.current[selKey]);
      delete hilitesRef.current[selKey];
      setSelected((s) => s.filter((x) => x.key !== selKey));
      return;
    }

    // B441 — optimistic highlight: paint the outline under the cursor NOW, from the
    // already-loaded county display layer, before the (variable, often multi-second)
    // county identify even starts. That network wait was the lag the owner felt; the
    // authoritative identify below confirms it (filling real attrs) or corrects it.
    let optKey = null;
    const opt = optimisticHitAt(latlng);
    if (opt) {
      const parts = outerRingsLngLat(opt.feature);
      if (parts.length) {
        const k = parcelKey(opt.county, parts, opt.feature.attributes || {});
        if (!hilitesRef.current[k]) { addParcelHit(opt, latlng); optKey = k; }
      }
    }

    setBusy(true);
    const stopSlow = watchSlow(() => setLookupNote(stillLookingMessage(null)));
    try {
      // Eager identify: take the first source that returns a lot (≈2-3s via the
      // statewide layer) instead of stalling on a hung county server's full 8s timeout.
      // The breaker is fed for EVERY source via onSettled once they all finish — even
      // the slow ones we didn't wait for — so the next click skips a dead host (B244).
      const res = await identifyWithLineFallback({
        primary: candidates, lng: latlng.lng, lat: latlng.lat,
        fallbacks: fallbackSourcesFor(latlng),
        neighbours: () => neighbourCandidates(latlng, [opt && opt.county]),
        skipped: () => skippedCandidates(latlng, [opt && opt.county]),
        onSettled: (sources) => sources.forEach((s) => recordSourceResult(s.county, s.ok, Date.now(), { ms: s.ms })),
      });
      if (cleared()) return; // B2451472 — cleared (Escape / ✕) while the lookup ran: nothing to add, nothing to say
      lastIdentifyRef.current = { at: [latlng.lat, latlng.lng], routed: candidateCountiesForPoint(latlng.lat, latlng.lng).map((k) => ({ key: k, url: !!layerUrlsRef.current[k], open: isSourceOpen(k) })), primary: candidates.map((c) => c.county), queried: res.queried.map((c) => c.county), via: res.via, hits: res.hits.map((h) => h.county), silent: res.silent };
      if (!res.hits.length) {
        // Live returned nothing. If the optimistic highlight came from a loaded Drive snapshot
        // (the county server is down but our cached copy HAS this lot), KEEP it as the selection —
        // that's the B629 cache doing its job — and badge it "cached". Only fall back to the cache
        // when live truly didn't answer (responded === 0), so a genuine "no parcel here" from a
        // healthy server still reads as empty. Otherwise roll the optimistic outline back + report.
        if (res.responded === 0 && opt && optKey && SNAPSHOT_COUNTIES.has(opt.county) && getSnapshot(opt.county) && hilitesRef.current[optKey]) {
          const v = snapshotVintage(opt.county);
          setCachedNotice({ county: backupCountyLabel(opt.feature.attributes || {}), asOf: v && v.asOf });
          return; // the optimistic addParcelHit already added it to the selection — leave it in place
        }
        if (optKey) rollbackHit(optKey);
        /* B1164656 (NEW-1) — the optimistic-highlight fallback just above only finds a hit when the
         * SNAPSHOT happens to already be the DISPLAYED layer at click time (true for Waller, whose
         * only live source is the image-only statewide layer; almost never true for a county with
         * its own live CAD like Chambers/CCAD, whose display stays the live layer until it's timed
         * out or never drew at all). That left a fully-loaded snapshot sitting in memory, unused, on
         * exactly the case it exists for: live down, nothing selectable on screen. `snapshotHitAt`
         * queries the loaded snapshot directly — the SAME lookup `selectParcelAt`'s address-search
         * path already uses — regardless of what's currently painted on the map. */
        if (res.responded === 0) {
          const cached = await snapshotHitAt(latlng.lng, latlng.lat);
          if (cleared()) return;
          if (cached) {
            const added = addParcelHit(cached, latlng);
            if (added) {
              const v = snapshotVintage(cached.county);
              setCachedNotice({ county: backupCountyLabel(added.attrs || {}), asOf: v && v.asOf });
              return;
            }
          }
        }
        /* B209502 — SAY THE COUNTY, and say it has no parcel data, rather than implying the click
         * was bad. Before this, a click anywhere in one of the ~245 Texas counties Planyr has no
         * CAD for read as "No parcel right there — zoom in and click directly on a lot", which
         * blames the user for a gap in our coverage. `countyIdentity` knows the difference: it
         * names the county from real geometry and reports `no-source` when nothing is wired there.
         * Naming the wrong county is worse than admitting a gap — and so is naming none at all. */
        const gap = parcelGapNotice(countyIdentity(latlng.lat, latlng.lng), latlng);
        // "Couldn't reach any parcel server" reads differently from "reached one, but
        // there's no parcel at this exact point" (B245).
        /* NEW-4 — an OUTAGE carries the fallback; the other two do not. "No parcel right there" is a
         * real answer about this point, and a county with no wired source (`gap`) is a coverage fact
         * — neither is a reason to offer "start the plan here anyway", which exists for the case
         * where the service that WOULD have answered is down. */
        // NEW-1 (Memphis line band) — when the county itself has no source, only a NEIGHBOUR was asked: its silence is not
        // this county's outage, so the county's own gap sentence stands.
        if (gap && candidates.length === 0) { ack?.empty("No lot here"); setErr(gapToast(gap)); return; }
        /* NEW-2 (2026-10-22) — "No lot here" is only ever said when EVERY server asked answered. One that never did (timed out, errored) may be the one holding the lot, so its silence is
         * reported as silence, with a Try again — never as an empty point, whether or not a neighbour across a line did answer. */
        const silentCount = res.responded === 0 || res.errors > 0;
        ack?.empty(silentCount ? "Couldn't reach the county server" : "No lot here");
        if (silentCount) failUnavailable(fallbackUncoveredText(res, silentServerPhrase(res.silent)) || `${silentServerPhrase(res.silent)} didn't answer, so this point couldn't be checked. Try again, or start the plan here and draw the boundary yourself.`, latlng, () => handleClick(latlng)); // a backup COPY that answered empty is "not covered by the copy", never "No lot here
        else setErr(gap
          ? gapToast(gap)
          : "No parcel right there — zoom in and click directly on a lot.");
        return;
      }
      // The authoritative live answer always wins: drop the optimistic outline and rebuild
      // from the identified geometry (full-res + real account/address attrs), so the
      // IMPORTED parcel is never the simplified display outline. No flash — the
      // remove+re-add happen in this one synchronous turn (B441).
      if (optKey) rollbackHit(optKey);
      const hit = res.hits[0]; // first county that answered owns the lot
      // A statewide-layer hit is a genuine "backup" only when the county's OWN CAD was
      // unavailable this click (breaker open → dropped from the query) — NOT when a
      // healthy CAD was queried but statewide merely won the parallel race (B630). And
      // with B643's eager preference, a healthy CAD normally WINS the race, so hit.county
      // is the CAD itself here and this is false.
      const viaBackup = isStatewideBackup(hit.county, { realPrimaries, queried: res.queried, statewideKeys: STATEWIDE_KEYS });
      const rings = outerRingsLngLat(hit.feature);
      if (!rings.length) { setErr("That record has no polygon shape — try an adjacent lot."); return; }
      const key = parcelKey(hit.county, rings, hit.feature.attributes || {});
      if (hilitesRef.current[key]) {
        // toggle off
        mapRef.current.removeLayer(hilitesRef.current[key]);
        delete hilitesRef.current[key];
        setSelected((s) => s.filter((x) => x.key !== key));
      } else {
        addParcelHit(hit, latlng);
        const fbk = fallbackBackup(hit);
        if (fbk) setBackupNotice({ county: null, ...fbk });
        else if (viaBackup) setBackupNotice({ county: backupCountyLabel(hit.feature.attributes || {}) });
      }
    } catch (e) {
      if (optKey) rollbackHit(optKey);
      if (cleared()) return;
      failUnavailable(humanizeError(e), latlng, () => handleClick(latlng)); // NEW-4 — a thrown lookup is an outage too
    } finally {
      stopSlow(); setLookupNote("");
      setBusy(false);
      ack?.done(); // no-op when a "no lot here" tag already took over the ring
    }
  };

  /* NEW-1 (TN, 2026-10-21) — the lot a geocoded ADDRESS names, as a point inside it, or null. Only counties whose layer declares a situs column are asked,
   * each through the one id/address query; a failure or a timeout is simply "no snap" (the caller then says what it always said). */
  const snapToAddressLot = async (latlng, label, candidates) => {
    try {
      const [{ houseAndStreet, pickAddressSnap }, { interiorPointOf }, { lookupParcels }] = await Promise.all([
        import("./lib/addressSnap.js"), import("./lib/parcelIdSearch.js"), import("./lib/parcelQuery.js"),
      ]);
      const want = houseAndStreet(label);
      if (!want) return null;
      const keys = candidates.filter((c) => !c.statewide && COUNTIES[c.county] && COUNTIES[c.county].addrField);
      for (const c of keys) {
        const r = await Promise.race([
          lookupParcels({ county: c.county, lookupUrl: COUNTIES[c.county].layerUrl || "", mode: "address", value: `${want.house} ${want.street}` }),
          new Promise((res) => setTimeout(() => res(null), 6000)),
        ]).catch(() => null);
        if (!r || !r.feats || !r.feats.length) continue;
        const pick = pickAddressSnap(r.feats, label, latlng, {
          addrOf: (f) => situsFor(c.county, f.attributes || {}),
          centreOf: (f) => interiorPointOf(f),
        });
        if (pick) return interiorPointOf(pick);
      }
    } catch (_) { /* a snap that cannot run is no snap */ }
    return null;
  };

  /* NEW-2 (B233): identify + select the parcel at a geocoded point and surface its
     info card. Reuses the SAME identify/select pipeline as a click. Distinguishes
     "couldn't reach the parcel service" (unavailable) from "no parcel at this point"
     (none) — they mean different things and must read differently. */
  const selectParcelAt = async (latlng, label, tok, noSnap = false) => {
    // B545: when called from a search, `tok` is that search's generation; a newer search makes
    // this one stale, so we neither apply its parcelInfo NOR add its (now-wrong) parcel.
    const epoch = selectEpochRef.current; // B2451472 — a clear while the lookup is in flight supersedes it too
    const live = () => (tok == null || tok === addrTokRef.current) && epoch === selectEpochRef.current;
    await ensureCountyGeometryAt(latlng.lat, latlng.lng); // NEW-1 (Memphis radius ×2)
    const { candidates, realPrimaries } = resolveCandidates(latlng);
    const nearSources = neighbourCandidates(latlng); // NEW-1 (Memphis line band)
    /* ⛔ B1597232 — A COVERAGE GAP IS NOT AN OUTAGE, AND THIS IS THE SURFACE THE WAYNE COUNTY REPORT
     * CAME IN THROUGH ("search the address, let the automatic lot lookup run"). With no candidates
     * this card used to read `unavailable` — "the county parcel service couldn't be reached for
     * this area right now… give it a moment" — which, for a county Planyr has simply never wired,
     * is false in both halves: nothing was unreachable, and waiting changes nothing. `no-source` is
     * its own card state carrying `countyIdentity`'s own sentence, so the wording cannot drift from
     * the verdict. The genuine cases below (nothing resolved yet, a thrown lookup) still say
     * `unavailable`, and only they keep the "start the plan here anyway" way out — per the NEW-4
     * rule the click path already follows: an OUTAGE carries the fallback, a coverage fact does not
     * (the aerial trace, offered in the copy, is the way forward for this one). */
    if (!candidates.length) {
      const gap = parcelGapNotice(countyIdentity(latlng.lat, latlng.lng), latlng);
      if (!nearSources.length && !skippedCandidates(latlng).length) { if (live()) setParcelInfo(gap ? { status: "no-source", label, note: gap.message, request: gap.href } : { status: "unavailable", label }); return; }
    }
    let res;
    try {
      res = await identifyWithLineFallback({
        primary: candidates, lng: latlng.lng, lat: latlng.lat, fallbacks: fallbackSourcesFor(latlng), neighbours: () => nearSources, skipped: () => skippedCandidates(latlng),
        onSettled: (sources) => sources.forEach((s) => recordSourceResult(s.county, s.ok, Date.now(), { ms: s.ms })), // feed the circuit breaker
      });
    } catch (_) {
      if (live()) setParcelInfo({ status: "unavailable", label, at: latlng }); return;
    }
    if (!live()) return; // a newer search superseded this one — don't add a stale parcel or info
    if (!res.hits.length) {
      // Live gave nothing. If NO service responded, try the Drive snapshot for a cached lot before
      // reporting unavailable (B629); a real "no parcel here" from a healthy server stays empty.
      const cached = res.responded === 0 ? await snapshotHitAt(latlng.lng, latlng.lat) : null;
      if (cached) {
        const added = addParcelHit(cached, latlng);
        if (added) {
          const v = snapshotVintage(cached.county);
          setParcelInfo({
            status: "found", label, key: added.key, county: cached.county, attrs: added.attrs,
            addr: situsFor(cached.county, added.attrs), acct: idAttrFor(cached.county, added.attrs), acres: ringsAcres(added.rings),
            cached: { asOf: v ? v.asOf : null },
          });
          return;
        }
      }
      // Nothing matched: if NO service even responded, the source is unavailable;
      // if one answered with no parcel, the point is genuinely empty (a road/ROW).
      if (candidates.length === 0) {
        // NEW-1 — only a neighbour was asked (the routed county has no source) and it had nothing: the county's own gap stands.
        const gap = parcelGapNotice(countyIdentity(latlng.lat, latlng.lng), latlng);
        if (gap) { setParcelInfo({ status: "no-source", label, note: gap.message, request: gap.href }); return; }
      }
      /* NEW-1 (TN, 2026-10-21) — a healthy server answered and the geocoded point is in the road: before the "no parcel" card, ask the county's own
       * layer for the lot the ADDRESS names (house number + street, within a short walk of the point). Narrow by design — see lib/addressSnap.js. */
      if (res.responded > 0 && label && !noSnap) {
        const snapped = await snapToAddressLot(latlng, label, candidates);
        if (!live()) return;
        if (snapped) { await selectParcelAt(snapped, label, tok, true); return; }
      }
      setParcelInfo({ status: res.responded === 0 || res.errors > 0 ? "unavailable" : "none", label, at: latlng }); return;
    }
    const hit = res.hits[0];
    // See handleClick (B630): a statewide answer flags a "backup" only when the real CAD
    // was actually unavailable, not when it lost the parallel race to a faster TxGIO.
    const viaBackup = isStatewideBackup(hit.county, { realPrimaries, queried: res.queried, statewideKeys: STATEWIDE_KEYS });
    const added = addParcelHit(hit, latlng);
    if (!added) { setParcelInfo({ status: "none", label }); return; }
    setParcelInfo({
      status: "found", label, key: added.key, county: hit.county, attrs: added.attrs,
      addr: situsFor(hit.county, added.attrs), acct: idAttrFor(hit.county, added.attrs), acres: ringsAcres(added.rings),
      stackNote: stackNote(hit.feature), // NEW-1/2/3 — "N owners on record" / "another lot overlaps this spot" (parcelStack.js), never a silent drop
      backup: viaBackup || hit.fallback ? backupCountyLabel(hit.feature.attributes || {}) : null,
      ...(hit.fallback ? { backupNote: fallbackBackup(hit).text, backupKind: hit.fallback.kind } : {}),
    });
  };

  // NEW-1 (B232) + NEW-2 (B233): geocode → recenter at parcel zoom → select the
  // parcel there + show its info. (The old version only flew to a Nominatim hit and
  // often got none for a bare street address, so the map never moved.)
  // B831779 (NEW-4a) — takes an optional raw string so the suggestion field's "Press ⏎ to
  // search…" / "Search anyway" rows can hand back exactly the text they showed, rather than
  // relying on `addr` state having caught up to the same value through a debounced onChange.
  const goAddress = async (text) => {
    const q = (text != null ? text : addr).trim();
    if (!q) return;
    if (text != null && text !== addr) setAddr(text);
    const tok = ++addrTokRef.current; // B545: claim this search's generation; guard every async setState below
    setBusy(true); setErr(""); setFallbackOffer(null); setParcelInfo(null); setLocateFar(false);
    let stopSlow = () => {}; // NEW-1 (2026-10-22) — the "still looking" watch spans the id lookup AND the lot selection that follows it (same slow server)
    try {
      /* NEW-2 (TN, 2026-10-21) — text that reads as a Tennessee parcel ID ("156-027.00-000", "156 027.00 000", an 11-digit Metro Nashville
       * number) is looked up on the counties' own layers and lands on THAT lot, selected. A miss is a plain sentence naming where it looked
       * (never a silent no-op, never a geocoder guess at a number); an address or place never reaches this branch (`looksLikeTnParcelId`). */
      /* NEW-1 (Meriwether GA, 2026-11-24) — a typed parcel NUMBER first asks the county the MAP IS LOOKING AT (any wired county with an id column), so "023 012" in Meriwether finds
       * Meriwether lot 023 012 instead of being read as a Tennessee id. Only a miss on text that is unmistakably a Tennessee id (a "." part or 11+ digits) goes on to the Tennessee path;
       * any other miss says plainly where it looked. A server that did not answer is "didn't answer", never "not found". */
      let viewIdTried = false;
      if (looksLikeParcelNumber(q) && mapRef.current) {
        const { resolveViewParcelId, viewParcelIdMessage } = await import("./lib/viewParcelId.js");
        const c0 = mapRef.current.getCenter();
        const vr = await resolveViewParcelId(q, { lat: c0.lat, lng: c0.lng });
        if (tok !== addrTokRef.current) return;
        if (vr.status === "found") {
          mapRef.current.flyTo([vr.point.lat, vr.point.lng], 18, { duration: 0.75 });
          await selectParcelAt(vr.point, vr.label, tok);
          return;
        }
        if (vr.status === "notfound" || vr.status === "unavailable") {
          viewIdTried = true;
          const tnShaped = /\./.test(q) || q.replace(/\D/g, "").length >= 11;
          if (!tnShaped || vr.status === "unavailable") {
            const msg = viewParcelIdMessage(vr, q);
            setErr(msg);
            setErrRetry(vr.status === "unavailable" ? { message: msg, run: () => goAddress(q) } : null);
            return;
          }
        }
      }
      if (looksLikeTnParcelId(q) && (!viewIdTried || /\./.test(q) || q.replace(/\D/g, "").length >= 11)) {
        const { resolveParcelId, parcelIdMessage } = await import("./lib/parcelIdSearch.js");
        const mc = mapRef.current ? mapRef.current.getCenter() : null; // an id repeated across counties lands on the one nearest the map
        stopSlow = watchSlow(() => { if (tok === addrTokRef.current) setLookupNote(stillLookingMessage("Tennessee")); });
        const r = await resolveParcelId(q, { near: mc ? { lat: mc.lat, lng: mc.lng } : null });
        if (tok !== addrTokRef.current) return;
        /* An empty first answer that the confirming re-ask turned into a find is the intermittent "came back empty, worked on retry" Michael saw (V1853888) — it cannot be reproduced on demand,
         * so the app reports it the moment it happens (public.client_errors, kind parcel-id-empty-then-found) instead of the report being dismissed as unreproducible. */
        if (r.recheckedEmpty) reportClientEvent("parcel-id-empty-then-found", `parcel ID search came back empty on the first ask and found the lot on the re-ask (${r.county})`, { county: r.county, typed: q });
        if (r.status === "found") {
          mapRef.current.flyTo([r.point.lat, r.point.lng], 18, { duration: 0.75 });
          await selectParcelAt(r.point, r.label, tok);
          return;
        }
        if (r.status === "notfound" || r.status === "unavailable") {
          const msg = parcelIdMessage(r, q);
          setErr(msg);
          setErrRetry(r.status === "unavailable" ? { message: msg, run: () => goAddress(q) } : null); // a server that never answered gets a Try again; a real "not found" does not
          return;
        }
      }
      const center = mapRef.current ? mapRef.current.getCenter() : null;
      const hit = await geocodeAddress(q, center);
      if (tok !== addrTokRef.current) return; // a newer search started — drop this stale result
      if (hit && hit.error) { setErr(hit.error); return; } // B540: service unreachable ≠ not found
      if (!hit) { setErr("Couldn't find that address — add the city or ZIP, or just pan the map to it."); return; }
      mapRef.current.flyTo([hit.lat, hit.lon], 18, { duration: 0.75 });
      await selectParcelAt({ lat: hit.lat, lng: hit.lon }, hit.label, tok); // NEW-2: select + surface parcel info
    } catch (_) {
      if (tok === addrTokRef.current) failUnavailable("Address search is unavailable right now — pan/zoom the map to your site, or start the plan where the map is looking and draw the boundary.");
    } finally {
      stopSlow();
      if (tok === addrTokRef.current) { setLookupNote(""); setBusy(false); }
    }
  };

  // B831779 (NEW-4) — a suggestion the user explicitly picked already carries its own lat/lon,
  // so this skips straight to the same fly-to + identify tail `goAddress` uses instead of
  // re-geocoding a string we already resolved.
  const commitAddressHit = async (hit) => {
    const tok = ++addrTokRef.current;
    setAddr(hit.label);
    setBusy(true); setErr(""); setFallbackOffer(null); setParcelInfo(null); setLocateFar(false);
    if (mapRef.current) mapRef.current.flyTo([hit.lat, hit.lon], 18, { duration: 0.75 });
    try {
      await selectParcelAt({ lat: hit.lat, lng: hit.lon }, hit.label, tok);
    } finally {
      if (tok === addrTokRef.current) setBusy(false);
    }
  };

  // B831779 (NEW-4d) — the no-match row's "drop a pin here". NEW-1 (2026-09-08): this used to
  // branch on `mode`, which is exactly the question this item removed — a search that finds no
  // parcel now marks the POINT and lets the decide bar ask what it is, the same second step every
  // other ground-first path lands on.
  const dropPinFromSearch = () => {
    const c = mapRef.current && mapRef.current.getCenter();
    if (!c) return;
    markDecidePin({ lat: c.lat, lng: c.lng });
  };

  /* NEW-2 (2026-10-22) — "Try again" on the parcel card: the same lookup for the same point, with the loading treatment and the still-looking line. */
  const retryLotAt = async (at, label) => {
    setBusy(true); setParcelInfo(null);
    const stopSlow = watchSlow(() => setLookupNote(stillLookingMessage(null)));
    try { await selectParcelAt(at, label, null, true); } finally { stopSlow(); setLookupNote(""); setBusy(false); }
  };

  const clearSel = () => { selectEpochRef.current += 1; clearHilites(); setSelected([]); setParcelInfo(null); setBackupNotice(null); setCachedNotice(null); };

  /* NEW-1 (2026-09-24) — a decide-bar verb that finishes WITHOUT leaving the map (Log a comp, Add a
   * note) must exit select mode ITSELF, not just empty the selection. "Plan this site" gets that for
   * free because planning a site flips `mode` away from the map, and the return-to-map effect above
   * resets `selectMode` on the way out; a verb that stays on the map has no such effect to ride, so
   * `clearSel()` alone left `selectMode` stuck true — which re-armed the "Selecting…" bar instead of
   * returning the toolbar to its AT-REST row (the reported "Add a note doesn't dismiss the parcel
   * selection bar" defect). Deliberately NOT folded into `clearSel()` itself: the decide bar's own
   * ✕ "Clear selection" button calls `clearSel()` to let the user pick different parcels WITHOUT
   * leaving select mode, and that stays correct. */
  const finishGroundAction = () => { clearSel(); setSelectMode(false); };

  /* NEW-1 (2026-09-08) — GROUND FIRST. A raw point the user pointed at, with the question of what
   * it IS deliberately not yet asked; the decide bar asks it. Clears any parcel selection, so the
   * bar always has exactly ONE target and can never present three verbs whose meaning depends on
   * which of two things you thought you had selected. */
  const markDecidePin = (latlng) => {
    if (editingNoteRef.current) return; // the note composer owns the ground until Save / Cancel (NEW-1, 2026-10-08)
    setPlacingCompPin(false);
    setPinDecideArmed(false);
    setSelectMode(false);
    clearSel();
    setDroppedPin({ lat: latlng.lat, lon: latlng.lon != null ? latlng.lon : latlng.lng });
  };
  const markDecidePinRef = useRef(markDecidePin);
  useEffect(() => { markDecidePinRef.current = markDecidePin; });
  // NEW-1 — leaving the decide bar without answering it. Never destructive: a pin is a point the
  // user marked, nothing has been written anywhere yet.
  const clearDecidePin = () => setDroppedPin(null);
  /* The decide bar's ✕ AND its Escape key (B2451472): clears whichever ground the bar is about. The ✕ keeps the
   * selection-clearing contract of `clearSel()` — NOT `finishGroundAction` — so clearing to re-pick stays in
   * select mode (test/decideBarDismiss). `decideTarget` is the per-render value, defined further down. */
  const clearDecide = () => { if (decideTargetOf({ selectedCount: selectedRef.current.length, hasPin: !!droppedPin }) === "parcels") clearSel(); else clearDecidePin(); };

  /* NEW-4 — THE FALLBACK. Start a plan with no parcel, LOCATED at `at` (or wherever the map is
   * looking), so the owner can draw the boundary himself and still get the aerial, the flood
   * layer, contours and the county's rules. This is the whole point of capturing the origin here:
   * a plan born located can never be stranded, and when the county service comes back the drawn
   * boundary is already sitting on the right ground.
   *
   * The county is resolved best-effort on the same 3s race `planSelected` uses — it is a nicety
   * (the planner re-resolves it from the origin on load), so an outage never blocks the fallback. */
  // B986096-HARDENING-7 (owner rule, "i dont need to input county as a default … log it and say
  // so") — county for a comp anchor is NEVER typed, only derived on this best-effort 3s race,
  // shared by both comp anchor kinds that need it (pin, site_plan). Unlike a planned SITE, which
  // re-resolves county from its origin on every load (B792's self-heal), a comp has no such
  // re-check, so a miss that isn't surfaced here persists forever — logged for the trail, and
  // handed back as `county: null` for `anchorCountyFlag` (comps.js) to turn into a sheet warning.
  const resolveCompCounty = async (lat, lon, what) => {
    try {
      const ans = await Promise.race([countyAtPoint(lon, lat), new Promise((res) => setTimeout(() => res(null), 3000))]);
      /* NEW-1 (adversarial review, 2026-09-08) — the name is resolved WITH its state. The
       * boundary answer is backed by a NATIONAL county roster (`countyPolygons`, 3,144 counties in
       * 51 states), and `countyKeyForName(name)` with no state means "Texas only" — so a pin
       * dropped in Montgomery County PA, Liberty County GA or Chambers County AL used to come back
       * with the TEXAS key of the same name and the comp read "Montgomery County, TX". Passing the
       * state makes an out-of-state answer a null (the honest "no county" this flag already
       * handles) and, at the same time, lets a COLORADO pin reach its `co_` key instead of the
       * null every Colorado comp used to get. */
      const county = ans?.name ? (await countyKeyForNameLoaded(ans.name, ans.state)) : null;
      if (!county) console.warn(`[comps] county lookup found no match for a ${what}`, { lat, lon }, ans?.error || "(timed out or unresolved)");
      return county;
    } catch (e) { console.warn(`[comps] county lookup failed for a ${what}`, { lat, lon }, e); return null; }
  };

  // NEW-COMPS: drop a leasing comp pin at a raw clicked point — no parcel resolution needed,
  // handing off to `onPlaceComp` instead of creating a site.
  /* B1372144 — a note dropped at a known ground point (the decide bar's "Add a note" on a pin).
   * The editor opens IMMEDIATELY on the point rather than waiting up to three seconds for the
   * best-effort county race; the county is folded into the same open draft if and when it
   * resolves. Shares `resolveCompCounty` with the comp pin, so a note pin and a comp pin derive
   * their county identically rather than growing a second lookup. */
  const beginNoteAtPoint = async (latlng) => {
    const lat = latlng.lat, lon = latlng.lng != null ? latlng.lng : latlng.lon;
    beginNoteAt({ kind: "pin", lat, lon, county: null });
    const county = await resolveCompCounty(lat, lon, "note pin");
    if (!county) return;
    setEditingNote((cur) => (cur && !cur.id && cur.anchor?.lat === lat && cur.anchor?.lon === lon
      ? { ...cur, anchor: { ...cur.anchor, county } } : cur));
  };

  // `supplyType` (optional): the "Log supply" choice ("under_construction" | "available"), handed to
  // the comps panel with the location so the new row starts as that type. Never stored on the anchor.
  const placeCompPinAt = async (latlng, supplyType) => {
    setPlacingCompPin(false);
    const county = await resolveCompCounty(latlng.lat, latlng.lng, "pin");
    onPlaceComp && onPlaceComp({ kind: "pin", lat: latlng.lat, lon: latlng.lng, county, ...(supplyType ? { supplyType } : {}) });
  };
  const placeCompPinAtRef = useRef(placeCompPinAt);
  useEffect(() => { placeCompPinAtRef.current = placeCompPinAt; });

  // NEW-COMPS: anchor a comp to the currently-selected real parcel(s) (selectMode's own
  // selection), instead of planning a new site with it. `selected` items already carry lon/lat
  // `rings` (MapFinder.jsx:424) — reused as-is for the map snapshot geometry, no re-derivation.
  // B941152 — this used to read ONLY `selected[selected.length - 1]`, so a two-plus-parcel
  // selection silently dropped every parcel but the last: it had no `parcelApn`/`parcelGeom` of
  // its own, and the button that calls this was gated to `selected.length === 1` and simply did
  // not render for a bigger selection — Michael's "I selected parcels and press enter but
  // nothing happens." A multi-parcel comp now carries EVERY selected parcel's account id
  // (joined, never just one) and EVERY selected parcel's ring(s) as one GeoJSON geometry —
  // `Polygon` for a lone parcel (byte-identical to the old single-parcel shape), `MultiPolygon`
  // for several — anchored at the assembly's own bbox-center (the same point a "Plan N parcels"
  // site would open on), carrying the toolbar's own already-computed acreage so it survives into
  // the comp instead of forcing Michael to re-type 66.17 by hand.
  const placeCompOnSelectedParcel = (supplyType) => {
    const anchor = compAnchorFromSelection(selected, asm);
    if (!anchor) return;
    onPlaceComp && onPlaceComp(supplyType ? { ...anchor, supplyType } : anchor);
    // NEW-1 (2026-09-24) — `finishGroundAction`, not a bare `clearSel()`: this verb finishes without
    // leaving the map, so it must exit select mode itself or the toolbar falls back to "Selecting…"
    // with nothing selected instead of its normal AT-REST row. See that helper's own comment.
    finishGroundAction();
  };

  /* ⛔ NEW-1 (2026-09-08) — `armCompAnchor` (B848304's one-arming-function behind the "Place
   * comp ▾" split button) IS GONE with that button. Its three anchors did not go with it:
   *   • on the map    → Drop a pin, then "Log a comp" on the decide bar
   *   • on a parcel   → Select parcels, then "Log a comp" on the decide bar
   *   • on a site plan→ that plan card's own "Pin comp here" (its three-dot menu, shipped #1559)
   * `startPinOnOverlay` is untouched and is still the one door to the third of those — it just
   * no longer has a second caller on this toolbar. */


  /* ── MAP DRAW, IN PLACE (owner ask 2026-12-16) ────────────────────────────────────────────────────────────────────
   * "It should go through the same workflow [as] select parcels, except when I click draw, I get the same screen. I can just
   * now click the vertices. And there should be a checkbox that just says show parcels, so that I can draw around them, but
   * not interact with them." The old Draw opened a blank plan straight away, which framed to a default view and moved him
   * somewhere else; drawing now happens on the Map at the view he was already looking at. The rules are pure in
   * lib/mapDrawBoundary.js; this block only wires them to the map. Finishing hands ONE drawn record to the decide bar, the
   * same bar a parcel selection reaches, so "Plan this site" / "Record info ▾" need no second path. */
  const resetDraw = () => { drawPtsRef.current = []; setDrawPts([]); setDrawNote(""); };
  const startDraw = () => {
    setSelectMode(false); setPlacingCompPin(false); setPinDecideArmed(false);
    resetDraw(); setDrawMode(true);
  };
  const cancelDraw = () => { setDrawMode(false); resetDraw(); };
  const undoDrawPoint = () => { const next = drawPtsRef.current.slice(0, -1); drawPtsRef.current = next; setDrawPts(next); setDrawNote(""); };
  const finishDraw = () => {
    const pts = drawPtsRef.current;
    const why = finishBlocker(pts);
    if (why) { setDrawNote(why); return false; }
    const rec = drawnSelectionRecord(pts, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    const map = mapRef.current;
    clearSel();
    if (map) hilitesRef.current[rec.key] = L.polygon(rec.latlngsList.map((ll) => [ll]), { color: PAL.accent, weight: 2.5, fillColor: PAL.accent, fillOpacity: 0.14, interactive: false }).addTo(map);
    setSelected([rec]);
    setDrawMode(false); resetDraw();
    return true;
  };
  drawFinishRef.current = finishDraw;
  // The "zoom in" sentence goes as soon as the map is close enough again (it is about the zoom, not about a corner).
  useEffect(() => { if (drawMode && drawNote === DRAW_ZOOM_NOTE && !drawTooFarOut(zoom)) setDrawNote(""); }, [drawMode, drawNote, zoom]);
  drawClickRef.current = (e) => {
    const map = mapRef.current;
    if (!map || !e || !e.latlng) return;
    // Same cutoff as Select parcels: from a whole-region view a click is no one corner. Say so in the bar; never zoom for them.
    if (drawTooFarOut(map.getZoom())) { setDrawNote(DRAW_ZOOM_NOTE); return; }
    const pts = drawPtsRef.current;
    const px = e.containerPoint || map.latLngToContainerPoint(e.latlng);
    const act = drawClickAction(pts, px, (p) => map.latLngToContainerPoint([p.lat, p.lng]));
    if (act === "duplicate") return;
    if (act === "close") { finishDraw(); return; }
    const next = [...pts, { lat: e.latlng.lat, lng: e.latlng.lng }];
    drawPtsRef.current = next; setDrawPts(next); setDrawNote("");
  };
  /* While drawing, a double-click does NOT finish (owner 2026-12-16: "I don't want it to double click. Just have it so where
   * you press enter … or click the first point"). Leaflet's double-click zoom is off for the duration too, so a quick
   * second click can never move the view; its second click is just the same corner again (ignored as a duplicate).
   * The outline so far is drawn in its own pane above the lot lines, with a dashed line following the cursor. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !drawMode) return undefined;
    const hadDblZoom = map.doubleClickZoom && map.doubleClickZoom.enabled();
    if (hadDblZoom) map.doubleClickZoom.disable();
    return () => { if (hadDblZoom) map.doubleClickZoom.enable(); };
  }, [drawMode]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !drawMode) return undefined;
    if (!map.getPane("planyrMapDraw")) { const pane = map.createPane("planyrMapDraw"); pane.style.zIndex = 645; pane.style.pointerEvents = "none"; }
    const pane = "planyrMapDraw";
    const group = L.layerGroup().addTo(map);
    const lls = drawPts.map((p) => [p.lat, p.lng]);
    if (lls.length >= 3) L.polygon(lls, { pane, stroke: false, fillColor: PAL.accent, fillOpacity: 0.12, interactive: false }).addTo(group);
    if (lls.length >= 2) L.polyline(lls, { pane, color: PAL.accent, weight: 2.5, interactive: false }).addTo(group);
    const band = L.polyline([], { pane, color: PAL.accent, weight: 1.5, dashArray: "6 5", interactive: false }).addTo(group);
    lls.forEach((ll, i) => L.circleMarker(ll, {
      pane, radius: i === 0 && lls.length >= 3 ? 6 : 4, color: MAP_CHIP_INK, weight: 2, fillColor: PAL.accent, fillOpacity: 1, interactive: false,
      className: i === 0 ? "map-draw-first-corner" : "map-draw-corner",
    }).addTo(group));
    const onMove = (e) => {
      if (!lls.length || !e || !e.latlng) return;
      const tip = [e.latlng.lat, e.latlng.lng];
      band.setLatLngs(lls.length >= 2 ? [lls[lls.length - 1], tip, lls[0]] : [lls[0], tip]);
    };
    map.on("mousemove", onMove);
    return () => { map.off("mousemove", onMove); try { map.removeLayer(group); } catch (_) {} };
  }, [drawMode, drawPts]);
  /* Keys while drawing (lib/mapDrawBoundary.js `drawKeyAction`): Escape cancels, Backspace / Delete / Ctrl+Z take back the
   * last corner, Enter finishes. Never while typing, never a key something else already handled, never off the Map. */
  useEffect(() => {
    if (!drawMode) return undefined;
    const onKey = (e) => {
      const ae = document.activeElement;
      const typing = isTextControl(ae) || (!!ae && PICKER_TAGS.includes(ae.tagName));
      const act = drawKeyAction({ key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, drawing: true, mapShown: !!(visible && isActive), typing, defaultPrevented: e.defaultPrevented });
      if (!act) return;
      e.preventDefault();
      if (act === "cancel") cancelDraw();
      else if (act === "undo") undoDrawPoint();
      else if (act === "finish") finishDraw();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawMode, visible, isActive]);

  /* B1399568/FINDING-B — `startBlankHere` is reachable from FOUR places (the toolbar's own "Draw"
   * button, the decide bar's "site" verb, ParcelInfoCard's outage fallback, and the map-wide
   * outage offer) and NONE of the first three funnel through the decide bar's `decideBusyRef`
   * guard. The function itself awaits a county lookup (up to 3s) before it ever hands off to
   * `onSkip` (= `newBlankSite`), which then awaits a team resolution before writing — a
   * multi-second window with nothing on screen yet. The guard therefore lives HERE, at the one
   * function every entry point already calls, rather than duplicated at each call site (three of
   * which this item found un-gated). Awaiting `onSkip` (previously fire-and-forget) is what makes
   * the guard's window cover the WHOLE round trip through `newBlankSite`'s own ground-adopt check
   * and write, not just this function's own body — a fire-and-forget `onSkip` would have let a
   * second press re-enter `newBlankSite` before the first press's `saveSite` had run. */
  const startBlankHereBusyRef = useRef(false);
  const startBlankHere = async (at) => {
    if (startBlankHereBusyRef.current) return;
    startBlankHereBusyRef.current = true;
    try {
      const c = at || (mapRef.current ? mapRef.current.getCenter() : null);
      if (!c) { await onSkip?.(); return; }
      const origin = { lat: c.lat, lon: c.lon != null ? c.lon : c.lng };
      // LOUD-FAILURE — never start a plan where there is no map to put behind it (open ocean etc.).
      if (!isPlausibleSiteLocation(origin)) { setFallbackOffer(null); setErr(OFF_MAP_START_MESSAGE); return; }
      setErr(""); setFallbackOffer(null);
      let county = null;
      try {
        const ans = await Promise.race([
          countyAtPoint(origin.lon, origin.lat),
          new Promise((res) => setTimeout(() => res(null), 3000)),
        ]);
        // NEW-1 — state-qualified; see `resolveCompCounty` above for why an unqualified name is a defect.
        county = ans?.name ? (await countyKeyForNameLoaded(ans.name, ans.state)) : null;
      } catch (_) { /* the planner resolves it from the origin on load */ }
      // NEW-1 — `parcelInfo?.label`/`addr` can be a raw geocoder or county label carrying an
      // upstream comma-joined defect (an empty city/state/zip whose separator still made it into
      // the string) — see appraisal.js's `tidyAddressLabel` for the production evidence.
      await onSkip?.({ origin, county, name: tidyAddressLabel(parcelInfo?.label || addr.trim()) || "Untitled site" });
    } finally {
      startBlankHereBusyRef.current = false;
    }
  };
  // Always capture the planner underlay from Esri: it supports image `export`
  // (USGS tiles render on the map but its export op returns no image). The
  // boundary aligns to either source, so the planner aerial stays reliable.
  const planSelected = async () => {
    const asm = computeAssembly(selected, BASEMAPS.esri.export);
    if (!asm) return;
    // County now comes from the parcels themselves (auto-resolved at click), not a
    // pre-pick — use the last-selected parcel's county.
    let county = selected[selected.length - 1]?.county || selected.find((s) => s.county)?.county || null;
    // B792 — the answering-candidate key can be WRONG and it persists to the site row
    // forever: overlapping county bboxes + a spatially-unscoped statewide source let e.g.
    // "waller" answer for a Fort Bend parcel (scopeWhere applies only to text search).
    // Confirm against the TxDOT county-boundary layer before handing off (SWR-cached,
    // ≤3s); on timeout/outage/unrecognized county keep the click-time key — the planner's
    // load-time self-heal (B792) corrects it later.
    try {
      const ans = await Promise.race([
        countyAtPoint(asm.origin.lon, asm.origin.lat),
        new Promise((res) => setTimeout(() => res(null), 3000)),
      ]);
      // NEW-1 — state-qualified; see `resolveCompCounty` above for why an unqualified name is a defect.
      const key = ans?.name ? (await countyKeyForNameLoaded(ans.name, ans.state)) : null;
      if (key && key !== county) county = key;
    } catch (_) { /* keep the click-time key */ }
    /* NEW-2 — the plan's NAME is the parcel's SITUS, then what the user actually searched, then its
     * account id. `siteNameFromParcel` also refuses any candidate that equals a value the record
     * files under a mailing key, so a schema we have not seen still cannot name a Colorado plan
     * after an Arlington, TX head office. */
    const last = selected[selected.length - 1];
    const name = siteNameFromParcel(last?.attrs, {
      addr: last?.addr, searched: parcelInfo?.label || addr.trim(), acct: last?.acct,
    });
    // B1399568/FINDING-B — awaited (was fire-and-forget): `onUseParcels` (= newSiteFromMap) has
    // its own await before it writes, so runDecideVerb's in-flight guard only covers the whole
    // round trip — and therefore only closes the race — if this function's own promise doesn't
    // resolve until newSiteFromMap has actually finished.
    await onUseParcels({ ...asm, name, county });
  };

  const asm = selected.length ? computeAssembly(selected, BASEMAPS.esri.export) : null;

  /* ────────────────────────────────────────────────────────────────────────────────────────
   * NEW-1 (2026-09-08) — THE DECIDE BAR: what the ground you just pointed at IS.
   *
   * `decideTarget` is the ONE thing the bar is about. Parcels win over a raw pin because a parcel
   * selection is the richer answer (it carries geometry, acreage, an account id and a county) and
   * because `markDecidePin` clears the selection anyway — so the two can never actually coexist;
   * the precedence here is a belt-and-braces guarantee that the three verbs always mean one thing.
   * ──────────────────────────────────────────────────────────────────────────────────────── */
  const decideTarget = decideTargetOf({ selectedCount: selected.length, hasPin: !!droppedPin });

  /* NEW-1 — "Place a site plan" from the decide bar reuses the EXACT upload-first flow the Comps
   * list's own "+ Site plan" button already drives (`startOverlayUploadRef`, wired by
   * SitePlansSection) rather than growing a second upload path. The one wrinkle is mounting:
   * SitePlansSection only renders on the Comps tab, so the ref is null until that tab is showing.
   * Surfacing the Comps tab here is the same DIRECT-ACTION exception the file-drop handler and the
   * comp-marker click already take — it is a verb the user pressed, not a mode flip, so B850016's
   * "the centre toolbar must never move the rail" rule is not in play.
   * LOUD-FAILURE: if the section never wires the ref, this says so on the map's own error line
   * instead of swallowing the press. */
  const [sitePlanUploadReq, setSitePlanUploadReq] = useState(0);
  const startSitePlanUpload = () => {
    setPanelTab("comp");
    if (!sitesPanelOpen) toggleSitesPanel();
    setSitePlanUploadReq((n) => n + 1);
  };
  useEffect(() => {
    if (!sitePlanUploadReq) return undefined;
    let tries = 0;
    const iv = setInterval(() => {
      tries += 1;
      if (startOverlayUploadRef.current) {
        startOverlayUploadRef.current();
        clearInterval(iv);
        setSitePlanUploadReq(0);
      } else if (tries >= 40) { // ~2s — far longer than a tab switch + lazy chunk needs
        clearInterval(iv);
        setSitePlanUploadReq(0);
        setErr("Couldn't open the site plan upload — open the Records tab on the left and use “＋ Site plan”.");
      }
    }, 50);
    return () => clearInterval(iv);
  }, [sitePlanUploadReq]);

  /* Map notes — "+ Attach ▾ → Map" and the note's map rows (owner pick 2026-12-18). Everything a
   * plan does goes through SitePlansSection (its one upload flow, its one write path), which only
   * mounts on the Records tab; so a press that needs it opens that tab, exactly as "Place a site
   * plan" above does, and runs once the section is there. LOUD-FAILURE: a section that never comes
   * up says so on the note card instead of the press doing nothing. */
  const runWithSitePlans = (fn, onFail) => {
    if (noteMapApiRef.current) return fn(noteMapApiRef.current);
    setPanelTab("comp");
    if (!sitesPanelOpen) toggleSitesPanel();
    let tries = 0;
    const iv = setInterval(() => {
      tries += 1;
      if (noteMapApiRef.current) { clearInterval(iv); fn(noteMapApiRef.current); }
      else if (tries >= 60) { clearInterval(iv); onFail && onFail(); }
    }, 50);
    return undefined;
  };
  const attachMapToNote = ({ onCreated, onAbandon, onError }) => {
    const a = editingNoteRef.current?.anchor;
    const dropPlacement = a && Number.isFinite(a.lat) && Number.isFinite(a.lon) ? { lat: a.lat, lng: a.lon } : null;
    runWithSitePlans(
      (api) => api.startUpload({ dropPlacement, onCreated, onAbandon }),
      () => { onAbandon && onAbandon(); onError && onError("Couldn't open the site plan upload — open the Records tab on the left and try again."); },
    );
  };
  // The note a plan is attached to, for the plan's Records row ("On note …"), and opening it from there.
  const noteByOverlayId = useMemo(() => notesByOverlayId(mapNotes), [mapNotes]);
  const noteForOverlay = (overlayId) => noteByOverlayId.get(overlayId) || null;
  const openNoteById = (noteId) => {
    const n = mapNotes.find((x) => x.id === noteId);
    if (!n) return;
    const cur = editingNoteRef.current;
    if (cur && cur.id !== noteId) return; // never silently swap or drop the open composer (NEW-1, 2026-10-08)
    if (!cur) setEditingNote(n);
    const a = anchorDisplayLatLon(n.anchor);
    const map = mapRef.current;
    if (a && map) map.panTo([a.lat, a.lon]);
  };
  const cancelNoteMap = () => { if (noteMapApiRef.current) noteMapApiRef.current.cancelUpload(); };
  // What the note card shows for a map row: unknown until the plan list has been read once.
  // The plan a note's map row points at, from whichever list has been read: the Records tab's, else the note read.
  const noteMapPlan = (entry) => (sitePlansLoaded
    ? overlaysById[entry.overlayId] || null
    : (notePlanPool || []).find((o) => o.id === entry.overlayId) || null);
  const noteMapState = (entry) => {
    if (!sitePlansLoaded && !notePlanPool) return { known: false, visible: false, exists: true };
    const o = noteMapPlan(entry);
    return { known: true, exists: !!o, visible: !!(o && o.visible) };
  };
  const MAP_GONE = "This map was deleted, or it isn't shared with you.";
  // Show it: make it visible if it was hidden, then fly there. Answers an error sentence or null.
  const showNoteMap = (entry) => new Promise((resolve) => {
    const known = noteMapPlan(entry);
    if (known && known.visible) { zoomToOverlay(known); resolve(null); return; }
    runWithSitePlans(async (api) => {
      const list = await api.ensureLoaded();
      const o = (list || []).find((x) => x.id === entry.overlayId);
      if (!o) { resolve(MAP_GONE); return; }
      if (!o.visible) {
        const { error } = await api.setVisible(o.id, true);
        if (error) { resolve(`Couldn't show ${entry.name} on the map — try again.`); return; }
      }
      zoomToOverlay(o);
      resolve(null);
    }, () => resolve("Couldn't reach the site plans — open the Records tab on the left and try again."));
  });
  const hideNoteMap = (entry) => new Promise((resolve) => {
    runWithSitePlans(async (api) => {
      const list = await api.ensureLoaded();
      if (!(list || []).some((x) => x.id === entry.overlayId)) { resolve(MAP_GONE); return; }
      const { error } = await api.setVisible(entry.overlayId, false);
      resolve(error ? `Couldn't hide ${entry.name} — try again.` : null);
    }, () => resolve("Couldn't reach the site plans — open the Records tab on the left and try again."));
  });

  // Save renamed a map on a note: rename the site plan itself, so Records and the note agree.
  const renameNoteMaps = (list) => new Promise((resolve) => {
    runWithSitePlans(async (api) => {
      const plans = await api.ensureLoaded();
      for (const { overlayId, name } of list) {
        if (!(plans || []).some((x) => x.id === overlayId)) continue; // a deleted plan keeps only the note's name
        const { error } = await api.rename(overlayId, name);
        if (error) { resolve(`The note is saved, but the site plan couldn't be renamed to ${name} — try again.`); return; }
      }
      resolve(null);
    }, () => resolve("The note is saved, but the site plans couldn't be reached to rename — open the Records tab and try again."));
  });

  /* NEW-1 — THE THREE VERBS. One table, read by the decide bar's buttons AND by the Enter key, so
   * the keystroke and the button can never drift into doing different things (which is exactly
   * what B941152 had to go back and fix once already, when Enter mirrored a button by hand).
   * `run` takes the target so a verb reads the same on a parcel selection and on a raw pin.
   * ⛔ FOUR NOW, AND THE FOURTH IS THE ONE THIS TABLE SAID TO WAIT FOR. The comment here used to
   * read "DELIBERATELY THREE, NOT FOUR … there is no map-anchored note anywhere in this app today
   * — no handler, no record, no marker — so it is a new concept rather than a fourth button, and
   * it has its own backlog item. Do not invent one here." That was exactly right, and the backlog
   * item was B1372144, which has now built the concept: `public.map_notes`, a marker, an editor and
   * a layer toggle. So the verb is added HERE, in this one table, rather than as a second entry
   * point beside the bar — which is what that instruction was protecting. */
  const lastSupplyTypeRef = useRef("under_construction"); // what Enter repeats when "Log supply" leads
  const DECIDE_VERBS = [
    {
      key: "site",
      accent: PAL.accent,
      onAccent: "var(--on-accent)",
      title: "Start a plan on this ground",
      // B1399568/FINDING-B — `planSelected`/`startBlankHere` are both `async` and await a
      // network call (county lookup / team resolution) BEFORE the project is ever written, so
      // `run` must RETURN that promise — runDecideVerb's in-flight guard can only cover the
      // window it can see.
      run: (target) => {
        if (target === "parcels") return planSelected();
        const pin = droppedPin;
        clearDecidePin();
        if (pin) return startBlankHere({ lat: pin.lat, lon: pin.lon });
      },
    },
    {
      key: "comp",
      accent: COMP_ACCENT,
      onAccent: ON_COMP_ACCENT,
      title: "Record this as a leasing or sale comp",
      run: (target) => {
        if (target === "parcels") return placeCompOnSelectedParcel();
        const pin = droppedPin;
        clearDecidePin();
        if (pin) return placeCompPinAt({ lat: pin.lat, lng: pin.lon });
      },
      // A comp needs somewhere to go: without `onPlaceComp` this whole flow has no receiver.
      available: () => !!onPlaceComp,
    },
    {
      /* Owner-approved 2026-11-24 ("log supply option with a choice inside of it"): a building under
       * construction or available space (a vacancy). Same anchors and receiver as a comp; the choice
       * rides along as `supplyType`. The Record info menu opens a second pane for the choice; Enter
       * (sticky lead) repeats the last choice made. */
      key: "supply",
      accent: COMP_ACCENT,
      onAccent: ON_COMP_ACCENT,
      title: "Record a building under construction or available space on this ground",
      run: (target, supplyType = lastSupplyTypeRef.current) => {
        lastSupplyTypeRef.current = supplyType;
        if (target === "parcels") return placeCompOnSelectedParcel(supplyType);
        const pin = droppedPin;
        clearDecidePin();
        if (pin) return placeCompPinAt({ lat: pin.lat, lng: pin.lon }, supplyType);
      },
      available: () => !!onPlaceComp,
    },
    {
      key: "siteplan",
      accent: COMP_ACCENT,
      onAccent: ON_COMP_ACCENT,
      title: "Upload a broker flyer or park plan and place it on this ground",
      run: () => { startSitePlanUpload(); },
    },
    {
      /* B1372144 — a short piece of text pinned to this ground. It takes the SAME two targets as
       * every other verb here, through the same anchor derivations: `parcelAnchorFromSelection`
       * for a selection (multipart- and multi-parcel-safe, B941152) and the dropped pin's own
       * point otherwise. ⛔ Unlike "Log a comp", this must NEVER create a site (B843792 does that
       * for comps) — `beginNoteAt` opens an editor whose site link is optional and defaults to
       * none. The editor is also where nothing-is-written-until-save lives, so pressing this and
       * changing your mind leaves no row. */
      key: "note",
      accent: "var(--accent-notes)",
      onAccent: "var(--on-accent-notes)",
      title: "Pin a note to this ground",
      run: (target) => {
        /* NEW-1 (2026-10-08) — THIS VERB NO LONGER CLEARS THE GROUND IT WAS PRESSED ON. It used to
         * `finishGroundAction()` / `clearDecidePin()` the instant the composer opened, so the parcel
         * highlight and the decide bar vanished and the owner (on a phone, the composer covering the
         * map) could no longer tell what the note was for. The selection / pin now stays on the map,
         * outlined, for as long as the composer is open: Cancel returns to the decide bar as it was,
         * Save releases the ground (`saveMapNote`). The anchor carries a `label` so the composer can
         * name its target even when no saved site sits there. */
        if (target === "parcels") {
          const anchor = parcelAnchorFromSelection(selected, asm);
          if (!anchor) return;
          beginNoteAt({ ...anchor, label: selectionLabel(selected) });
          return;
        }
        const pin = droppedPin;
        if (pin) beginNoteAtPoint({ lat: pin.lat, lng: pin.lon });
      },
    },
  ];
  /* NEW-1 — the sticky answer made concrete, and its ORDERING + LABELS are pure functions in
   * `lib/decideBar.js` so they can be unit-tested without a browser (`test/decideBar.test.js`):
   * a verb order that quietly stops being sticky still renders a perfectly good-looking toolbar,
   * which is exactly the kind of regression no screenshot catches. This component keeps what is
   * genuinely its own — what each verb DOES. */
  const verbsByKey = Object.fromEntries(DECIDE_VERBS.map((v) => [v.key, v]));
  const orderedVerbs = orderVerbs(
    DECIDE_VERBS.map((v) => v.key),
    lastVerb,
    (k) => (verbsByKey[k].available ? verbsByKey[k].available() : true),
  ).map((k) => ({ ...verbsByKey[k], label: verbLabel(k, selected.length) }));
  /* B1399568/FINDING-B — the decide bar had NO in-flight protection: `planSelected` awaits a
   * county lookup (up to 3s) and `newSiteFromMap` then awaits a team resolution, both BEFORE the
   * project is ever written — a multi-second window with nothing on screen yet where a second
   * press (button or Enter, both funnel through here) re-entered the same verb before the first
   * press's own write had happened, so the ground-adopt check (findProjectAtOrigin) had nothing
   * to find yet. `decideBusyRef` (not state alone) is the guard so a stale render closure — the
   * Enter-key listener's effect below does not list this flag as a dependency — still reads the
   * live value; `decideBusy` state exists only to drive the buttons' visible disabled state. */
  const decideBusyRef = useRef(false);
  const [decideBusy, setDecideBusy] = useState(false);
  const runDecideVerb = async (verb, target) => {
    if (decideBusyRef.current) return;
    decideBusyRef.current = true;
    setDecideBusy(true);
    setLastVerb(verb.key);
    try {
      await verb.run(target);
    } finally {
      decideBusyRef.current = false;
      setDecideBusy(false);
    }
  };

  /* NEW-1 (B1892544, 2026-09-24) — "Record info" is the decide bar's second (and last) direct
   * control; the three verbs it used to show as separate bar buttons (Log a comp / Place a site
   * plan / Add a note) now live in the menu it opens. `recordVerbs` is `orderedVerbs` — the SAME
   * sticky ordering `verbsByKey`/Enter already use — with "site" (which stays its own direct
   * button, below) filtered out; `orderVerbs` only ever moves its LEAD entry, so the other three
   * keep their table order among themselves except when one of THEM is the lead. That is what
   * "contextual reordering" now means here: whichever record verb was last chosen (e.g. "Log a
   * comp", armed by a comps-panel row waiting on its location) still surfaces first — at the TOP
   * of this menu instead of leading the old four-wide bar — and the bar's own accent now marks
   * WHICH of the two buttons is carrying the lead, rather than which of four. */
  const recordVerbs = orderedVerbs.filter((v) => v.key !== "site");
  const recordLeads = orderedVerbs[0]?.key !== "site" && recordVerbs.length > 0;
  const recordInfoAnchorRef = useRef(null);
  const [recordMenuOpen, setRecordMenuOpen] = useState(false);
  // "main" (the verb list) or "supply" (the Log supply choice: under construction / available space).
  const [recordMenuPane, setRecordMenuPane] = useState("main");
  const closeRecordMenu = () => { setRecordMenuOpen(false); setRecordMenuPane("main"); };
  const RECORD_VERB_META = {
    comp: { Icon: CompIcon, subtitle: "Sale, lease, or land comp" },
    supply: { Icon: SupplyIcon, subtitle: "Under construction or available space" },
    siteplan: { Icon: SitePlanIcon, subtitle: "Attach a drawing or concept" },
    note: { Icon: NoteIcon, subtitle: "Pin a comment to the map" },
  };

  /* ────────────────────────────────────────────────────────────────────────────────────────
   * NEW-1 (2026-09-08) — THE ACREAGE CHIP, ON THE SHAPE. Part of the owner's chosen design, not
   * a decoration: the decide bar is pinned centre-top and the parcels it is asking about can be
   * anywhere on the map — a long way from it, or off to one side under a panel. The chip is what
   * keeps the question tied to the ground it is about, so "3 parcels · 66.17 AC" up in the bar and
   * the shape you are looking at are visibly the same thing.
   * A Leaflet marker (a `divIcon`) rather than a React overlay on purpose: it has to travel with
   * the map through every pan and zoom, which is Leaflet's job and not something a
   * position:absolute node over the map can do without re-deriving its own screen position on
   * every frame (VIEW-INDEPENDENT-ONCE — this way there is nothing view-derived to recompute).
   * `interactive: false` so it can never eat a press aimed at the parcel underneath it
   * (CHROME-NEVER-EATS-A-PRESS: chrome that paints over its own object's body must not claim the
   * press — the cheapest form of that rule is to not be a hit target at all).
   * Anchored on the assembly's own bbox centre — the same point "Plan this site" would open the
   * plan on, so the chip marks the spot the verb is about.
   * (Also corrected 2026-09-08 from the retired "Track as site" label — see the block above.) */
  const acreChipRef = useRef(null);
  // The chip came, moved or went: every on-map lot-number layer re-lays out around it (one rAF so the chip's DOM box exists).
  const relayoutLotNumbers = () => {
    const go = () => Object.values(displaysRef.current).forEach((l) => { try { l && l._lotNumbers && l._lotNumbers.relayout(); } catch (_) { /* a layer mid-teardown */ } });
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(go); else go();
  };
  const acreChipKey = asm ? `${asm.totalAc.toFixed(2)}|${asm.origin.lat.toFixed(6)}|${asm.origin.lon.toFixed(6)}` : "";
  useEffect(() => {
    const map = mapRef.current;
    if (acreChipRef.current) {
      try { map && map.removeLayer(acreChipRef.current); } catch (_) { /* map already torn down */ }
      acreChipRef.current = null;
    }
    if (!map || !acreChipKey) { relayoutLotNumbers(); return undefined; }
    const [ac, lat, lon] = acreChipKey.split("|");
    const html = `<div data-testid="map-acreage-chip" style="`
      + `display:inline-block;white-space:nowrap;transform:translate(-50%,-50%);`
      + `padding:${SPACE.xxs}px ${SPACE.sm}px;border-radius:${RADIUS.pill}px;`
      + `background:${MAP_CHIP_BG};color:${MAP_CHIP_INK};`
      + `font:700 ${FONT_SIZE.control}px/1.5 inherit;letter-spacing:0.01em;`
      + `box-shadow:${MAP_CHIP_SHADOW};">${ac} AC</div>`;
    const marker = L.marker([Number(lat), Number(lon)], {
      icon: L.divIcon({ className: "", html, iconSize: [0, 0] }),
      interactive: false, keyboard: false, zIndexOffset: 640,
    });
    marker.addTo(map);
    acreChipRef.current = marker;
    relayoutLotNumbers();
    return undefined;
  }, [acreChipKey]);

  /* NEW-1 — and the raw pin's own marker, for the same reason: the decide bar says "Pin dropped",
   * and this is WHERE. Same non-interactive divIcon treatment. */
  const decidePinRef = useRef(null);
  const decidePinKey = droppedPin ? `${droppedPin.lat.toFixed(6)}|${droppedPin.lon.toFixed(6)}` : "";
  useEffect(() => {
    const map = mapRef.current;
    if (decidePinRef.current) {
      try { map && map.removeLayer(decidePinRef.current); } catch (_) { /* map already torn down */ }
      decidePinRef.current = null;
    }
    if (!map || !decidePinKey) return undefined;
    const [lat, lon] = decidePinKey.split("|");
    const html = `<div data-testid="map-decide-pin" style="`
      + `width:14px;height:14px;border-radius:${RADIUS.pill}px;transform:translate(-50%,-50%);`
      + `background:${PAL.accent};border:2px solid ${MAP_CHIP_INK};box-shadow:${MAP_PIN_SHADOW};"></div>`;
    const marker = L.marker([Number(lat), Number(lon)], {
      icon: L.divIcon({ className: "", html, iconSize: [0, 0] }),
      interactive: false, keyboard: false, zIndexOffset: 640,
    });
    marker.addTo(map);
    decidePinRef.current = marker;
    return undefined;
  }, [decidePinKey]);

  /* NEW-1 — returning to the map (the `visible` reset a few hundred lines above already clears
   * the parcel selection and any armed pin) must clear the decide pin too, or the bar comes back
   * asking about ground from a previous visit. Kept as its own effect rather than folded into
   * that one so the pin's whole lifecycle reads in one place. */
  useEffect(() => {
    if (visible) { setDroppedPin(null); setPinDecideArmed(false); }
  }, [visible]);

  /* B941152 — Enter fires the decide bar's PRIMARY verb the moment there is ground to decide
   * about. Selecting parcels is a sequence of map clicks, which leaves nothing sitting in focus
   * (not the address field, not a button) — so before this, Michael's Enter keystroke had no
   * listener anywhere to reach, and the toolbar's badge + ✕ were all there was to show for it.
   * NEW-1 (2026-09-08) — it used to be gated on `mode === "comp"` and hard-wired to the comp
   * action; it now runs whatever the bar shows as primary (the sticky answer), for either target,
   * which is the whole point of reading `orderedVerbs[0]` instead of naming an action here.
   * Scoped OFF whenever a real control has focus (the address search, a rename field, the
   * ✕/Cancel buttons…) so Enter keeps doing whatever that control already does; it only fires when
   * nothing in the toolbar has claimed the keystroke, which is exactly the state a map click
   * leaves you in. */
  useEffect(() => {
    if (!decideTarget || !orderedVerbs.length) return undefined;
    const onKey = (e) => {
      if (e.key !== "Enter") return;
      if (editingNoteRef.current) return; // the note composer is open — Enter belongs to it
      const ae = document.activeElement;
      const tag = ae && ae.tagName;
      // NEW-1 (B1012832) — the text-entry half reads the ONE shared authority
      // (shared/keyboard/keyScope.js) instead of its own hand-rolled INPUT/TEXTAREA/
      // contentEditable list, so this handler cannot drift from the planner's own definition of
      // "is the user typing". BUTTON/SELECT stay a local exclusion — this guard is broader than
      // "typing" (it also yields to a focused control of any kind).
      if (isTextControl(ae) || PICKER_TAGS.includes(tag) || tag === "BUTTON") return;
      // B986096-HARDENING-16 — the comp entry sheet (CompEntryGrid) gives every cell real DOM
      // focus (a roving tabindex, HARDENING-14), and a selected-but-not-editing cell is a `<td>` —
      // none of INPUT/TEXTAREA/contentEditable/SELECT/BUTTON above, so this handler's own guard
      // let it straight through. A parcel selected on the map plus the entry sheet open meant an
      // Enter meant for the grid instead fired an unrelated placement and ate the keystroke.
      if (ae && ae.closest && ae.closest("[data-comp-entry-panel]")) return;
      e.preventDefault();
      runDecideVerb(orderedVerbs[0], decideTarget);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decideTarget, selected, droppedPin, lastVerb]); // eslint-disable-line react-hooks/exhaustive-deps

  /* B2451472 — ESCAPE DOES WHAT THE BAR'S ✕ DOES: `clearDecide` is the ONE clearing path (the ✕ calls the same
   * function), so every selected parcel — or the dropped pin — goes, with the outline, the acreage chip and the
   * bar. The rule for WHEN is the pure `escapeClearsDecideBar`; this listener only reads the live facts.
   * One listener for the component's life (a ref carries the facts, so no re-subscribe per render and none left
   * behind on unmount). It is registered at mount, so it runs BEFORE any menu's own Escape listener of the same
   * keypress — which is why an open Record info menu is read from the ref (still open) and left alone: the
   * first Escape closes only the menu, the next one clears. The finder stays mounted but hidden behind an open
   * project / another workspace, so it also demands `visible && isActive`. */
  const escapeFactsRef = useRef(null);
  escapeFactsRef.current = {
    decideTarget,
    selectMode,
    leaveSelectMode: () => setSelectMode(false),
    mapShown: !!(visible && isActive),
    ownedElsewhere: !!(
      recordMenuOpen || statusMenu || compMenu || locateNotice || editingNote || renaming ||
      calibration || activeOverlayId || clickableOverlayId || placingCompPin || pinDecideArmed
    ),
    clear: clearDecide,
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const f = escapeFactsRef.current;
      if (!f) return;
      const ae = document.activeElement;
      const typing = isTextControl(ae) || (!!ae && PICKER_TAGS.includes(ae.tagName));
      // A modal dialog (any surface's) keeps its own Escape.
      const modalOpen = !!document.querySelector('[aria-modal="true"]');
      const owned = f.ownedElsewhere || modalOpen;
      if (escapeLeavesSelectMode({ selectMode: f.selectMode, decideTarget: f.decideTarget, mapShown: f.mapShown, typing, ownedElsewhere: owned })) { f.leaveSelectMode(); return; }
      if (!escapeClearsDecideBar({ decideTarget: f.decideTarget, mapShown: f.mapShown, typing, ownedElsewhere: owned })) return;
      f.clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);


  /* B427410 — the `field` style object that used to live here dressed ONE control: the Imagery
   * <select> above the layer list. That control is now a row INSIDE the list (LayerPanel's basemap
   * control), styled by the panel, so the object had no reader left. */

  // B885136 (NEW-1) — Option E ("quiet rows"), owner-approved from 5 reviewed directions
  // (2026-08-30). Two things B855952's row still got wrong: the org/team chip outweighed the
  // name (9.5px/700 accent-colored vs 12.5px/600 ink — the heaviest, only-colored thing in the
  // row was the least useful fact) and cost the name real width every render; and inside a
  // single-status group the per-row dot repeats the group header's own colour+count once per
  // row for nothing. Fix: no per-row dot INSIDE a status group (`showStatusDot=false` — the
  // header already carries it); the org chip renders but stays invisible (opacity, not
  // display:none — VIEWPORT-STABLE) until the row is hovered OR focused, in a slot reserved at
  // its full width the whole time so revealing it never shifts the name or the date; name is
  // the one flexible element and truncates last; date is a fixed tabular-nums column.
  // ⛔ B1424624 — "TRUNCATES LAST" WAS TRUE FOR ZERO OR ONE STANDING-FACT FLAG AND SILENTLY BROKE
  // THE MOMENT A SECOND ONE COULD RENDER. Both flags below were `flex:"none"` (refuse to shrink),
  // so on a project with both "no boundary" AND "no location" (the owner's own Locations-card
  // link — B1401952/#1589 — routes here filtered to exactly that case) the two fixed-width chips
  // claimed ~150px of this 232px-wide panel between them and every last pixel of negative space
  // landed on the name, which has no min-width floor and collapses toward zero (measured live:
  // the name span rendered under 3px wide — not even one glyph). The name is the reason the row
  // exists, so it now gets a real floor (`NAME_MIN_PX`) it is never squeezed below; the flags
  // move into their own shrinkable group (`rowFlagGroupStyle`) that yields ALL of the negative
  // space first and ellipsizes its own text before the name gives up a single pixel.
  // ⛔ THE NAME'S OWN flex-grow STAYS 0 — `"0 1 auto"`, never `"1 1 auto"`. A first pass here gave
  // the name flex-grow too, on the reasoning that it should "win the space"; live visual-regression
  // caught the real effect: with nothing to squeeze, the name grew to fill the row's slack and
  // pushed the (unshrunk) flags away from it, widening the gap between the name text and its own
  // flags on every ordinary row — a real, visible layout shift the fix never asked for. Growth was
  // never the bug; only the SHRINK floor was missing. Flex-grow 0 keeps every already-correct
  // resting-state row byte-identical; the floor only ever engages once shrinking is truly forced.
  const NAME_MIN_PX = 64;
  const rowFlagGroupStyle = { display: "flex", alignItems: "center", gap: 6, flex: "0 1 auto", minWidth: 0, overflow: "hidden" };
  // The Pinned section (below) mixes every status under one header, so IT still needs a
  // per-row indicator — `showStatusDot=true` there is deliberate, not an oversight (see call
  // sites). Shared by every status section and the Pinned section alike.
  // Shared by the "no boundary" flag (below) and the LOCATIONS-MAP-CARD FIX's "no location" flag
  // — the SAME standing-fact badge look (a signature-budget constraint, not just tidiness: a
  // second color here is a second distinct control signature on this already-tight surface, see
  // ui-audit/signature-budget.json's "Map landing page (decide bar)" entry), so both read as one
  // visual family rather than one looking like a warning and the other like a footnote.
  // B1424624 — `flex:"0 1 auto"` (was `"none"`) + `minWidth:0` + its own ellipsis so a squeezed
  // flag degrades to a shortened chip rather than either refusing to shrink (the defect) or
  // vanishing with a hard, ellipsis-less pixel clip.
  const rowFlagBadgeStyle = { flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", fontSize: 9.5, fontWeight: 700, color: PAL.muted, background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.pill, padding: "1px 6px", whiteSpace: "nowrap" };
  const siteRow = (s, { showStatusDot = false } = {}) => {
    const isActive = s.id === activeSiteId;
    const st = statusOf(s); const t = statusToken(st);
    // B849344 — canonical boundary (see siteBoundaryInfo); an honest "…" (checking) while
    // the summary hasn't loaded yet, never a confident wrong "no boundary" (LOUD-FAILURE).
    const boundary = siteBoundaryInfo(s, parcelSummary);
    // Hover OR keyboard focus reveals the org chip + the locate target together (React's
    // onFocus/onBlur bubble from focusin/focusout since React 17, so this fires for any
    // focusable descendant — the chip, the share glyph, the locate button — without a second
    // focus-tracking mechanism). Without this, hover-only content is unreachable by keyboard.
    const showActions = hoverRow === s.id || isActive;
    const isRenaming = renaming && renaming.id === s.id;
    // Touch/narrow viewport: 28px is a fine dense-desktop row but under a comfortable touch
    // target (WCAG 2.5.5's 44×44 CSS px). This panel DOES render at the phone-narrow breakpoint
    // (same `narrow` state the panel shell above keys off), so it gets the larger row there.
    const rowH = narrow ? 44 : 28;
    return (
      <div key={s.id} data-testid={`site-row-${s.id}`} ref={(el) => { if (el) renameRowRefs.current.set(s.id, el); else renameRowRefs.current.delete(s.id); }}
        title={s.origin ? "Open site (double-click to fly here · right-click for status / pin / rename / delete)" : "Open site (right-click for status / pin / rename / delete)"}
        onClick={() => onOpenSite && onOpenSite(s.id)}
        onDoubleClick={() => flyToSite(s)}
        onMouseEnter={() => setHoverRow(s.id)} onMouseLeave={() => setHoverRow((r) => (r === s.id ? null : r))}
        onFocus={() => setHoverRow(s.id)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHoverRow((r) => (r === s.id ? null : r)); }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openSiteMenu(s, e.clientX, e.clientY); }}
        style={{ display: "flex", alignItems: "center", gap: 8, height: rowH, padding: "0 12px", cursor: "pointer", position: "relative", borderLeft: `3px solid ${isActive ? PAL.accent : "transparent"}`, background: isActive ? "var(--surface-selected)" : "transparent" }}>
        {showStatusDot && (
          <button title={`Status: ${STATUS_META[st]?.label || st} — click to change`} aria-label="Set status"
            onClick={(e) => { e.stopPropagation(); openSiteMenu(s, e.clientX, e.clientY); }}
            style={{ width: 15, height: 15, flex: "none", display: "grid", placeItems: "center", borderRadius: RADIUS.pill, cursor: "pointer", padding: 0,
              border: `1.5px solid ${t.color}`, background: t.hollow ? "var(--surface-raised)" : t.color, color: t.hollow ? t.color : "#fff", fontSize: 9, lineHeight: 1, fontFamily: "inherit" }}>
            {t.glyph}
          </button>
        )}
        {isRenaming ? (
          <input {...NO_AUTOFILL} autoFocus defaultValue={renaming.name}
            onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") commitRename(s.id, e.target.value, renaming.name);
              else if (e.key === "Escape") cancelRename();
            }}
            onBlur={(e) => { if (skipRenameBlurRef.current) { skipRenameBlurRef.current = false; return; } commitRename(s.id, e.target.value, renaming.name); }}
            style={{ flex: 1, minWidth: 0, boxSizing: "border-box", fontSize: 12, fontWeight: 600, color: PAL.ink, fontFamily: "inherit", padding: "1px 4px", border: `1px solid ${PAL.accent}`, borderRadius: RADIUS.sm, outline: "none", background: "var(--surface-raised)" }} />
        ) : (
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
            <span style={{ flex: "0 1 auto", minWidth: NAME_MIN_PX, fontSize: 12, fontWeight: 600, color: PAL.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: t.struck ? "line-through" : "none" }}>
              {s.site || s.name || "Untitled site"}
            </span>
            {/* B1424624 — both flags share ONE shrinkable group so they give up space (and, if
                still squeezed, their own text) before the name above ever gives up its floor. */}
            <div style={rowFlagGroupStyle}>
              {/* B845089 — the "no boundary" flag used to live in the acreage column; that column is
                  now last-edited, which a boundary-less site still has, so the flag moved here instead
                  of being lost. Unaffected by B885136 — it's a standing fact about the site, not a
                  hover reveal, so it stays visible at rest same as before. */}
              {boundary.known && !boundary.hasBoundary && (
                <span title="No boundary drawn yet" style={rowFlagBadgeStyle}>no boundary</span>
              )}
              {/* LOCATIONS-MAP-CARD FIX — same standing-fact pattern as "no boundary" above: a site
                  with no `origin` can't plot on the Dashboard's Locations map card or this map, and
                  this is the one place in the app that says so next to its name. */}
              {!s.origin && (
                <span title="No location set — open this project, then Land → Set this plan's location" style={rowFlagBadgeStyle}>no location</span>
              )}
            </div>
          </div>
        )}
        {/* B885136 (NEW-1) — the org/team chip: invisible at rest, reveals on hover/focus.
            ⛔ NEW-1 (this item) — WAS a zero-width absolutely-positioned overlay anchored right
            before the locate slot, growing LEFT from that fixed x regardless of what else was
            there. That fixed x sits exactly at the right edge of the name+flags flex box above,
            so on a row that ALSO carries a standing-fact flag (B845089's "no boundary" / the
            LOCATIONS-MAP-CARD "no location" chip, `rowFlagGroupStyle`) the flag's own tail sits
            at that same edge and the two painted on top of each other — reproduced on the
            owner's real "Untitled site" row (a SHORT name, so B1614656's truncation guard never
            engaged): "no boundary" measured x96–154, the chip measured x150–162, a real 4px
            overlap at this panel's actual 232px width. An absolute overlay can only ever avoid
            ONE sibling (the name, which is all B1614656 measured against) — it knows nothing
            about a second one sharing its edge. Fixed by putting the chip back IN SEQUENCE: a
            real (not zero-width) flex item, sized to its own content, sitting after the flags
            and before the locate slot — so the browser's own flex-shrink pass (not a hand-picked
            anchor point) is what keeps every sibling clear of it. VIEWPORT-STABLE still holds:
            the slot's DOM presence and size are constant across hover states (only opacity
            toggles), so revealing it still never shifts the date column. The name+flags box's
            available width shrinks by this slot's real width, but the flags' own `flex:"0 1
            auto"`/`minWidth:0` and the name's `NAME_MIN_PX` floor (B1424624) are unchanged — the
            existing shrink order (flags give way, then the name's own ellipsis) still applies,
            just against a smaller total. A wide TEAM NAME can't reopen the truncation defect
            this replaces, because B1614656 already bounds the badge to short initials (≤3
            chars) before this ever renders — this item only changes WHERE that bounded chip is
            laid out, not how wide it can get. */}
        {s.teamId && !isRenaming && (() => {
          const disp = sharedWithDisplay(s.teamId, myTeams);
          if (disp.kind === "none") return null;
          const revealStyle = { opacity: showActions ? 1 : 0, transition: "opacity .12s", pointerEvents: showActions ? "auto" : "none" };
          const chip = disp.kind === "team"
            ? (
              // B1614656 (NEW-1) — the badge shows short INITIALS, never the full team name, so
              // this in-sequence slot stays small even at its widest. The full name is never
              // lost — it's the tooltip/aria-label.
              <span tabIndex={0} title={`Shared with ${disp.name}`} aria-label={`Shared with ${disp.name}`}
                style={{ whiteSpace: "nowrap", textAlign: "center",
                  fontSize: 9.5, fontWeight: 700, color: PAL.accent, background: "var(--surface-overlay)",
                  border: `1px solid ${PAL.accent}`, borderRadius: RADIUS.pill, padding: "1px 6px", lineHeight: 1.5, ...revealStyle }}>
                {disp.initials}
              </span>
            )
            // "unknown" — shared, but the team no longer names anything this account can see
            // (deleted, or the viewer left it). Still shared, so still say so — just not with whom.
            : (
              <span tabIndex={0} title="Shared" aria-label="Shared"
                style={{ display: "flex", alignItems: "center", color: PAL.accent, ...revealStyle }}>
                <ShareGlyph size={12} />
              </span>
            );
          return <span style={{ display: "flex", alignItems: "center", height: "100%", flex: "none" }}>{chip}</span>;
        })()}
        {/* B845089 (NEW-2) — the right-aligned column is now LAST EDITED, not acreage: "get rid of
            the acreage... date last edited would be more likely to be important" (owner, live
            review). The value is the group's real last EDIT (max across every plan's live
            site_elements rows) — never `sites.updated_at`, which advances on a header change (a
            rename, opening the plan) and not on a drawing edit; see lib/siteRecency.js.
            B885136 — font/colour now match the app's own --font-sm/--text-tertiary tokens
            exactly (was a hardcoded 11px against --text-secondary); fontVariantNumeric keeps the
            digits tabular so "1d" and "Jul 14" don't jiggle the column width. */}
        <div style={{ flex: "none", minWidth: 34, display: "flex", justifyContent: "flex-end" }}>
          {lastEditedByGroup === null ? (
            <span title="Checking last edit…" style={{ fontSize: 10.5, color: "var(--text-tertiary)", fontFamily: NUM_FONT, fontVariantNumeric: TABULAR_NUMS }}>…</span>
          ) : (() => {
            const ms = lastEditedByGroup[s.groupId || s.id] ?? null;
            const label = lastEditedLabel(ms);
            return label ? (
              <span title={`Last edited ${new Date(ms).toLocaleString()}`} style={{ fontSize: 10.5, color: "var(--text-tertiary)", fontFamily: NUM_FONT, fontVariantNumeric: TABULAR_NUMS, whiteSpace: "nowrap" }}>{label}</span>
            ) : <span style={{ fontSize: 10.5, color: "var(--text-tertiary)", fontVariantNumeric: TABULAR_NUMS }}>—</span>;
          })()}
        </div>
        {/* (B168) single-click ✕ delete removed — delete lives in the right-click menu;
            only the non-destructive locate (⊕) stays here. Already reserved-width + opacity-only
            (the B885136 pattern the org chip above now follows too). */}
        <div style={{ display: "flex", gap: 2, flex: "none", alignItems: "center", opacity: showActions ? 1 : 0, transition: "opacity .12s", pointerEvents: showActions ? "auto" : "none" }}>
          {s.origin && <button title="Show on map (zoom to the plan)" aria-label="Show on map" onClick={(e) => { e.stopPropagation(); flyToSite(s); }}
            className="gbtn" style={{ border: "none", background: "transparent", color: PAL.muted, cursor: "pointer", lineHeight: 0, padding: 2, borderRadius: RADIUS.sm }}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"><circle cx="8" cy="8" r="5.2" /><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" /><path d="M8 1.2v2M8 12.8v2M1.2 8h2M12.8 8h2" /></svg>
          </button>}
        </div>
      </div>
    );
  };
  // Sites matching the name filter (for the panel header count).
  const shownCount = pursuitSites.filter((s) => passListed(s)).length;

  // NEW-MAPCTRL-2 — STEEL-MAN ix's way back: re-run the SAME derived landing view a fresh open
  // would use, so "back to your sites" always means the same thing "open the Map view" does.
  const backToSites = () => {
    const map = mapRef.current;
    if (!map) return;
    const view = landingView(sitesRef.current, viewportOf(elRef.current));
    if (view.source === "sites") map.setView(view.center, view.zoom, { animate: true });
    setLocateFar(false);
  };

  // (The parcel card's own label/value row moved to components/ParcelInfoCard.jsx — NEW-1.)

  /* NEW-1 (B2288560 amendment) — is the text now in `err` a parcel-SOURCE notice (the slow / outage banner `setSourceNotice`
   * raised, matched by its exact message so an address-search failure sharing `err` is left where it was)? Those float
   * bottom-centre with a ✕; every other `err` stays in the bottom-left stack. A banner that carries an action button
   * (`fallbackOffer`) or shares the slot with the locate offer keeps the stack, which owns those buttons. */
  const retryShown = !!err && !!errRetry && errRetry.message === err; // NEW-1/NEW-2 — the "Try again" belongs to exactly the message it was raised with
  const gapShown = !!err && !!gapRequest && gapRequest.message === err; // NEW-1 (2026-10-22) — the "Email Michael to request it" link rides only with the message it was raised for
  const sourceNoticeFloats = !!err && !fallbackOffer && !locateFar && !retryShown
    && !!sourceNoticeRef.current && sourceNoticeRef.current.message === err;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--surface-page)" }}>
      {/* map — B1168128 (×2): touchAction/overscrollBehavior on the Leaflet host itself so a
          touch anywhere in this pane declares intent before the browser's native page-gesture
          recognizer can claim it. Leaflet's own `.leaflet-container` class already sets
          touch-action once it detects touch support (leaflet.css's `leaflet-touch-drag`/
          `leaflet-touch-zoom` classes) — this is the same intent stated one layer earlier, on
          the wrapper Leaflet mounts into, matching the fix in the Site Planner's own canvas. */}
      <div ref={mapHostRef} style={{ position: "relative", flex: 1, minHeight: 0, touchAction: "none", overscrollBehavior: "none" }}>
        <div ref={elRef} style={{ position: "absolute", inset: 0 }} />

        {/* NEW-B# — dock anchor for the global Help/Report control (chromeDock.js). Stacked
            directly above Leaflet's own bottom-right corner (attribution + graphic scale); see
            the mapHelpDockRef effect above for the measurement. HelpReportControl portals its
            own 44×44 button in here on its own terms when this map is the active route. */}
        <div data-canvas-dock-slot="map" style={{ position: "absolute", right: 14, bottom: mapHelpDockBottom, zIndex: MAP_CHROME_Z.control }}>
          <div ref={mapHelpDockRef} data-canvas-dock="map" />
        </div>

        {/* B831781 (NEW-6) — A PERSISTENT MODE NEEDS A VISIBLE ARMED STATE. With a raw pin armed
            (the next click on the map marks a point), the map itself says so: a soft blue ring
            around the whole viewport (map-edge tint) — the toolbar's own status text (below) is
            what NAMES the action; this is what makes it impossible to miss.
            NEW-1 (2026-09-08) — was gated on `mode === "comp" && (placingCompPin || selectMode)`.
            With the mode gone this tracks `placingCompPin` alone: parcel-select has its own
            established cursor + county-outline treatment and never wore this ring's meaning
            ("a raw click is about to commit a point"), which is the only state left that needs it.
            Chosen over a cursor-only cue (invisible the instant the pointer leaves the map,
            e.g. while reading the toolbar) or a corner badge (has to be looked away from to
            read) because a full-viewport ring is PERIPHERAL — visible in the same glance as
            wherever the pointer is about to click, wherever on the map that is.
            `pointer-events: none`, so it never steals the click it's warning about. */}
        {placingCompPin && (
          <div aria-hidden="true" data-testid="map-comp-armed" style={{
            position: "absolute", inset: 0, zIndex: MAP_CHROME_Z.control, pointerEvents: "none",
            boxShadow: `inset 0 0 0 3px ${COMP_ACCENT}, inset 0 0 26px -8px ${COMP_ACCENT}`,
          }} />
        )}

        {/* NEW-7 — the live prompt for a scale calibration, same pill the pin-a-comp mode uses. */}
        {calibration && (
          <div data-testid="map-calibration-prompt" style={{
            position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: MAP_CHROME_Z.control + 1,
            background: COMP_ACCENT, color: ON_COMP_ACCENT, borderRadius: RADIUS.pill, padding: "6px 14px", fontSize: 12.5, fontWeight: 600,
            display: "flex", alignItems: "center", gap: 10, maxWidth: "calc(100% - 40px)",
          }}>
            <span>{calibrationPrompt(calibration)}</span>
            <button onClick={() => clearCalibration()} style={{ border: `1px solid ${ON_COMP_ACCENT}`, background: "transparent", color: ON_COMP_ACCENT, borderRadius: RADIUS.pill, width: 18, height: 18, lineHeight: "16px", padding: 0, cursor: "pointer", flex: "none" }} aria-label="Cancel">×</button>
          </div>
        )}

        {/* B948496 — "pin a comp to this plan" (a click on the plan's own rendered image) gets
            the same visible-armed-state treatment B831781 established above for a comp drop. */}
        {clickableOverlayId && (
          <>
            <div aria-hidden="true" data-testid="map-siteplan-armed" style={{
              position: "absolute", inset: 0, zIndex: MAP_CHROME_Z.control, pointerEvents: "none",
              boxShadow: `inset 0 0 0 3px ${COMP_ACCENT}, inset 0 0 26px -8px ${COMP_ACCENT}`,
            }} />
            <div style={{
              position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: MAP_CHROME_Z.control + 1,
              background: COMP_ACCENT, color: ON_COMP_ACCENT, borderRadius: RADIUS.pill, padding: "6px 14px", fontSize: 12.5, fontWeight: 600,
              display: "flex", alignItems: "center", gap: 10, maxWidth: "calc(100% - 40px)",
            }}>
              <span>Click the plan on the map to pin a comp there</span>
              <button onClick={() => stopPinOnOverlay()} style={{ border: `1px solid ${ON_COMP_ACCENT}`, background: "transparent", color: ON_COMP_ACCENT, borderRadius: RADIUS.pill, width: 18, height: 18, lineHeight: "16px", padding: 0, cursor: "pointer", flex: "none" }} aria-label="Cancel">×</button>
            </div>
          </>
        )}

        {/* B948496 second amendment — a real drop target: a full-area highlight naming what will
            happen, shown the instant a file is dragged over the map (never a silent accept).
            `pointer-events: none` throughout — the window-level listeners above own the actual
            drag/drop events; this is feedback only and must never be able to steal a drop. */}
        {fileDragActive && (
          <div aria-hidden="true" data-testid="map-file-drop-active" style={{
            position: "absolute", inset: 0, zIndex: MAP_CHROME_Z.control + 2, pointerEvents: "none",
            boxShadow: `inset 0 0 0 3px ${COMP_ACCENT}, inset 0 0 26px -8px ${COMP_ACCENT}`,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{ background: COMP_ACCENT, color: ON_COMP_ACCENT, borderRadius: RADIUS.lg, padding: "12px 20px", fontSize: 14, fontWeight: 700 }}>
              {editingNote ? "Drop on the note card to attach it, or on the map to add a site plan" : "Drop to add a site plan"}
            </div>
          </div>
        )}

        {/* Live GPS readout (B683): the cursor's WGS84 lat/long, bottom-center so it clears the
            zoom control (corner) and the scale bar (bottom-right). Display-only; the app's frame
            stays EPSG:2278 feet. B706 appends the ground elevation when a reading exists (cached
            terrain grid, else one debounced 3DEP point sample) — suppressed over no-data. */}
        <CursorChip ll={hoverLL} el={hoverEl} style={{
          bottom: 8, left: "50%", transform: "translateX(-50%)", zIndex: 900, maxWidth: "calc(100% - 20px)",
          color: "rgba(255,255,255,0.9)", background: "rgba(0,0,0,0.5)", padding: "3px 9px",
        }} />

        {/* B1372144 — the note editor card. Floats over the map, bottom-centre, clear of the two
            side panels and above the cursor readout; the map keeps working behind it (a card, never
            a modal). Lazy, like every other panel here, so a user who never places a note downloads
            none of it. */}
        {editingNote && (
          <div ref={noteCardRef} data-testid="map-note-card" style={{ position: "absolute", left: "50%", bottom: noteBox.bottom, transform: "translateX(-50%)", zIndex: MAP_CHROME_Z.alert }}>
            <Suspense fallback={null}>
              <MapNoteEditor
                note={editingNote}
                targetLabel={noteTarget}
                maxHeight={noteBox.maxHeight}
                compact={noteTypingKb}
                onSave={saveMapNote}
                onDelete={removeMapNote}
                onClose={() => setEditingNote(null)}
                onAttachMap={attachMapToNote}
                onCancelMap={cancelNoteMap}
                mapState={noteMapState}
                onShowMap={showNoteMap}
                onHideMap={hideNoteMap}
                onRenameMaps={renameNoteMaps}
              />
            </Suspense>
          </div>
        )}

        {/* B1372144 — LOUD-FAILURE: if the notes list could not be read, say so on the map rather
            than silently drawing none of them (an empty layer and a failed fetch look identical). */}
        {mapNotesErr && (
          <div role="alert" data-testid="map-notes-error" style={{
            position: "absolute", left: "50%", bottom: 30, transform: "translateX(-50%)", zIndex: MAP_CHROME_Z.alert,
            background: "var(--surface-raised)", color: "var(--danger-text)", border: "1px solid var(--border-default)",
            borderRadius: RADIUS.sm, padding: "4px 10px", fontSize: FONT_SIZE.control, maxWidth: "min(420px, 90%)",
          }}>Notes couldn't load — {mapNotesErr}</div>
        )}

        {/* Right-click-on-a-comp-marker menu → export that comp's owning SITE RECORD (B711329). There is NO
            empty-map right-click menu any more (owner decision 2026-10-22, B2380112: the Google Earth export of
            all sites that lived there, B684, was removed — the Site Planner's File ▾ is the one home).
            Shared viewport-aware ContextMenu (B915) — flips/clamps at any edge. */}
        {compMenu && (
          <ContextMenu x={compMenu.x} y={compMenu.y} onClose={() => setCompMenu(null)} minWidth={236} zIndex={3999}
            className="" ariaLabel="Comp actions" panelStyle={COMP_MAP_MENU_PANEL_STYLE}>
            <div style={{ fontSize: 10, color: PAL.muted, textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700, padding: "6px 10px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {compMenu.comp.title || compHeadline(compMenu.comp, compsRatePeriod)}
            </div>
            <button onClick={() => exportCompSiteRecordKmz(compMenu.comp)} style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 13, color: PAL.ink, padding: "7px 10px", borderRadius: RADIUS.sm }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-overlay)")} onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>Export KMZ</button>
          </ContextMenu>
        )}

        {/* ── Combined site bar — floating pill at top-center (full-width bar on a phone) ──
            B831776 (NEW-5): the bar is RADIUS.lg, and every child button below is
            nestedIn(RADIUS.lg, 6) = RADIUS.sm — radius.js's own concentric-nesting rule applied
            exactly as it documents, not a new value.
            NEW-2 (B950321, map-overlay alignment) — height is MAP_OVERLAY_BAR_H_PX, a deliberately
            different number from the corner chips' MAP_OVERLAY_CHIP_H_PX (this is a compound
            cluster, not a single-label toggle — see mapChromeStack.js's own header), named so it
            reads as an intentional choice rather than a fourth hand-picked literal. */}
        <div data-testid="map-toolbar" ref={toolbarRef} style={{
          position: "absolute", zIndex: narrow ? 1100 : 1000,
          // NEW-1 (2026-10-08) — typing a note with the on-screen keyboard up leaves a sliver of map;
          // the address bar is not needed for that and its strip is what lets the note's target stay visible.
          display: noteTypingKb ? "none" : "flex", alignItems: "center",
          background: PAL.chrome,
          borderRadius: RADIUS.lg,
          boxShadow: "0 4px 20px rgba(0,0,0,0.45), 0 1px 4px rgba(0,0,0,0.25)",
          padding: "0 6px",
          height: MAP_OVERLAY_BAR_H_PX,
          // Phone: a full-width bar pinned to the top so the side panels (now below it) can't
          // cover the search input or the Select-parcels button. Desktop: centered pill, sharing
          // the SAME top edge (MAP_OVERLAY_TOP_PX) as the two corner panels — was a bare `14` that
          // sat 4px below their bare `10`, which is the specific misalignment the owner flagged.
          ...(narrow
            ? { top: 8, left: 8, right: 8, transform: "none", maxWidth: "none", minWidth: 0 }
            : pillLane && pillLane.room >= 300
              ? { top: MAP_OVERLAY_TOP_PX, left: pillLane.centre, transform: "translateX(-50%)", maxWidth: pillLane.room, minWidth: 300 }
              : { top: MAP_OVERLAY_TOP_PX, left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100% - 540px)", minWidth: 300 }),
        }}>
          {/* B1430384 (NEW-1) — the address field earns its place only OUTSIDE Select-parcels mode:
              while picking lots off the map, typing an address does nothing, so it is hidden and the
              bar's space goes to the parcel-selection controls instead. `addr` lives in this
              component's own state (not the field's), so unmounting it here never loses what the
              owner typed — re-entering the field on exit restores the same text. */}
          {/* Map Draw: the address box also steps aside while drawing AND while a drawn outline waits on the decide bar —
              the same as Select parcels, which keeps it hidden through its decide bar (owner 2026-12-16: "we should draw it
              from a visual as opposed to typing in another address"). */}
          {!selectMode && !drawMode && !selected.some(isDrawnRecord) && (
            <>
              {/* B831779 (NEW-4) — the address field is now a live-suggestion combobox; the red "Go"
                  pill is gone (see PlaceSearchField.jsx for the full behaviour contract). */}
              <PlaceSearchField
                value={addr}
                onChange={setAddr}
                narrow={narrow}
                busy={busy}
                center={() => (mapRef.current ? mapRef.current.getCenter() : null)}
                placeholder={narrow ? "Type an address…" : "Type an address, city or place…"}
                onCommit={commitAddressHit}
                onCommitRaw={(text) => { if (!busy) goAddress(text); }}
                onDropPinHere={dropPinFromSearch}
                dropPinLabel="Drop a pin here"
              />

              {/* Divider */}
              <span style={{ width: 1, height: 22, background: PAL.chromeLine, flex: "none", margin: "0 8px" }} />
            </>
          )}

          {/* Right section — STATE dependent, never mode dependent (NEW-1, 2026-09-08). Four
              states, in the order the user meets them: AT REST (point at ground: Select parcels ·
              Draw · Drop a pin) → ARMED (a cancel and a way to switch which kind of ground you are
              pointing at) → DECIDE (ground in hand, three verbs live at once).
              B831780 — every label button here is SHRINKABLE (flex: 0 1 auto, a small minWidth,
              ellipsis) rather than `flex:"none"`: at ~900px (one of the widths this cluster is
              checked at) a fixed-width row here forced Cancel/the primary action UNDER the Layers
              panel's corner instead of just shortening its own label. Only Cancel and the small ✕
              clear button stay fixed-width — short enough to never need it, and always reachable is
              what matters most for those two. */}
          {/* ── AT REST — POINT AT GROUND FIRST ──────────────────────────────────────────────
              NEW-1 (2026-09-08, owner-chosen design). Three ways to point at ground, side by side,
              with nothing preselected and no question asked yet:
                • Select parcels — the primary; almost everything here starts from a real lot.
                • Draw — B831780's "Start blank" (`startBlankHere`), promoted OUT of the caret menu
                  into a first-class button. It is its own answer (you are drawing a boundary), so
                  it commits immediately rather than routing through the decide bar.
                • Drop a pin — a raw point, for ground with no lot under it (or none wanted); the
                  decide bar then asks what it is.
              ⛔ This SUPERSEDES B831780's "one entry point, not two of equal weight" caret, and the
              reversal is deliberate, not an oversight: that rule was about two ways to make the
              SAME thing (a plan) competing for the same press. These three make different things,
              and hiding two of them behind a caret is what forced the toolbar to guess with a mode
              in the first place. The caret and its AnchoredMenu are gone with it. */}
          {!drawMode && !selectMode && !placingCompPin && !decideTarget && (
            <>
              <Button
                variant="primary"
                onClick={() => setSelectMode(true)}
                data-testid="map-toolbar-select-parcels"
                title="Click parcels on the map to select them, then say what they are"
                style={{ ...NESTED_ACTION_SIZE, fontWeight: 700, flex: "0 1 auto", minWidth: 44, overflow: "hidden", boxShadow: "none" }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Select parcels</span>
              </Button>
              <span style={{ width: 6, flex: "none" }} />
              <Button
                variant="ghost"
                onClick={startDraw}
                data-testid="map-toolbar-draw"
                title="Draw the site's outline right here on the map: click each corner"
                style={{ ...NESTED_ACTION_SIZE, flex: "0 1 auto", minWidth: 40, overflow: "hidden", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Draw</span>
              </Button>
              <span style={{ width: 6, flex: "none" }} />
              <Button
                variant="ghost"
                onClick={() => { setPinDecideArmed(true); setPlacingCompPin(true); }}
                data-testid="map-toolbar-drop-pin"
                title="Click anywhere on the map to mark a point, then say what it is"
                style={{ ...NESTED_ACTION_SIZE, flex: "0 1 auto", minWidth: 40, overflow: "hidden", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Drop a pin</span>
              </Button>
            </>
          )}
          {/* ── DRAWING — Map Draw in place (owner ask 2026-12-16) ─────────────────────────────────────────────
              The "Selecting…" bar's twin: status · Show parcels · Undo point · Finish · Cancel. "Show parcels" draws the county
              lot lines for reference only — while drawing, every click is a corner, so a lot can never be picked or opened. */}
          {drawMode && (
            <>
              <span data-testid="map-draw-status" role="status" style={{
                flex: "1 1 auto", minWidth: 0, color: drawNote ? "var(--warn-text)" : PAL.chromeMuted, fontSize: FONT_SIZE.control,
                fontWeight: drawNote ? 600 : 400, padding: "0 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }} title={drawNote || undefined}>
                {drawNote || (narrow ? `${drawPts.length} pt${drawPts.length === 1 ? "" : "s"}` : drawStatusText(drawPts.length))}
              </span>
              <label data-testid="map-draw-show-parcels" title="Show the county lot lines while you draw. They are for reference only and can't be clicked."
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "none", padding: "0 8px 0 2px", color: PAL.chromeInk, fontSize: FONT_SIZE.control, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", userSelect: "none" }}>
                <input type="checkbox" checked={drawShowParcels} onChange={(e) => toggleDrawShowParcels(e.target.checked)}
                  style={{ margin: 0, width: 15, height: 15, accentColor: "var(--accent)", cursor: "pointer" }} />
                <span>{narrow ? "Parcels" : "Show parcels"}</span>
              </label>
              <Button
                variant="ghost"
                onClick={undoDrawPoint}
                disabled={!drawPts.length}
                data-testid="map-draw-undo"
                title="Take back the last corner (Backspace)"
                style={{ ...NESTED_ACTION_SIZE, flex: "0 1 auto", minWidth: 40, overflow: "hidden", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{narrow ? "Undo" : "Undo point"}</span>
              </Button>
              <span style={{ width: 6, flex: "none" }} />
              <Button
                variant="primary"
                onClick={finishDraw}
                disabled={drawPts.length < 3}
                data-testid="map-draw-finish"
                title="Close the outline (or press Enter, or click the first point)"
                style={{ ...NESTED_ACTION_SIZE, fontWeight: 700, flex: "0 1 auto", minWidth: 44, overflow: "hidden", boxShadow: "none" }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Finish</span>
              </Button>
              <span style={{ width: 6, flex: "none" }} />
              <Button
                variant="ghost"
                onClick={cancelDraw}
                data-testid="map-draw-cancel"
                title="Stop drawing (Esc)"
                style={{ ...NESTED_ACTION_SIZE, flex: "none", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                Cancel
              </Button>
            </>
          )}
          {placingCompPin && (
            <>
              <span style={{ flex: "1 1 auto", minWidth: 0, color: PAL.chromeMuted, fontSize: 12.5, padding: "0 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {/* NEW-1 (2026-09-08) — the two callers want different sentences, because they are
                    at different points in the same job. Ground-first (`pinDecideArmed`) has not
                    been asked what it is making yet, so promising a comp here would be the mode
                    guess this item removed. A comps-panel row armed for its Location IS a comp
                    already, and its own banner tells the user to expect exactly this wording. */}
                {pinDecideArmed ? "Click the map to mark a point…" : "Click the map to place a comp…"}
              </span>
              {/* B986096 (NEW-2) — arming a row's Location cell only ever arms PIN mode
                  (CompsPanel's `armRow` calls `onArmMapPin`, never anything parcel-related), which
                  used to make "Comp from parcel" vanish from this toolbar entirely (it rendered only
                  when `!placingCompPin`) — directly contradicting the entry grid's own banner, which
                  promises the parcel option "stays a real alternative … reached the same way it
                  always was, from the map's own toolbar." A row armed this way had NO reachable path
                  to a parcel anchor at all. Switching here leaves the armed row untouched, so
                  whichever pick lands still fills it (CompsPanel's pendingAnchor effect keys off
                  `armedRowId`, not off which mode produced the anchor).
                  ⛔ NEW-1 (2026-09-08) — this used to be gated on `mode === "comp"`. It is now
                  gated on the pin being armed BY THE COMPS PANEL (`!pinDecideArmed`), which is the
                  same population B986096 wrote it for and the only one whose banner promises it —
                  a ground-first pin has no comp to anchor yet, and offering one here would answer
                  the question the decide bar exists to ask. */}
              {!pinDecideArmed && onPlaceComp && (
                <Button
                  variant="ghost"
                  onClick={() => { setPlacingCompPin(false); setSelectMode(true); }}
                  title="Anchor to a parcel instead of a raw pin"
                  style={{ ...NESTED_ACTION_SIZE, flex: "0 1 auto", minWidth: 44, overflow: "hidden", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
                >
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Comp from parcel</span>
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => { setPlacingCompPin(false); setPinDecideArmed(false); }}
                data-testid="map-toolbar-cancel-pin"
                style={{ ...NESTED_ACTION_SIZE, flex: "none", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                Cancel
              </Button>
            </>
          )}
          {selectMode && selected.length === 0 && (
            <>
              <span style={{
                flex: "1 1 auto", minWidth: 0, color: PAL.chromeMuted, fontSize: 12.5,
                padding: "0 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>
                {/* NEW-1 (2026-09-08) — was "Selecting a parcel for a comp…" under `mode === "comp"`.
                    Selecting is now just selecting; the decide bar below says what it becomes. */}
                {busy ? "Looking up lot…" : "Selecting…"}
              </span>
              {/* Symmetric switch back to a pin — same reasoning as above, the other direction.
                  NEW-1 — was gated on `mode === "comp"`; a pin is a plain alternative way to point
                  at ground now, so it is offered whenever selecting is offered. */}
              {(
                <Button
                  variant="ghost"
                  onClick={() => { setSelectMode(false); setPinDecideArmed(true); setPlacingCompPin(true); }}
                  title="Drop a pin instead of anchoring to a parcel"
                  style={{ ...NESTED_ACTION_SIZE, flex: "0 1 auto", minWidth: 40, overflow: "hidden", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
                >
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Drop a pin</span>
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => setSelectMode(false)}
                style={{ ...NESTED_ACTION_SIZE, flex: "none", color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)", boxShadow: "none" }}
              >
                Cancel
              </Button>
            </>
          )}
          {/* ── THE DECIDE BAR — ground in hand, now say what it is ─────────────────────────
              NEW-1 (2026-09-08, owner-chosen design). The count + ✕ are B831776's, unchanged and
              deliberately NOT rebuilt.
              The status dot is NEUTRAL on purpose — it used to take its colour from `mode`, which
              is precisely an answer shown before one has been given. It reports "there is a live
              selection", nothing more.
              ⛔ B1892544 (2026-09-24) — the tail used to be FOUR verbs live at once; it is now TWO
              controls: "Plan this site" (a direct press, unchanged handler) and "Record info ▾",
              which opens a menu holding the other three (Log a comp / Place a site plan / Add a
              note — see `recordVerbs` above). Four buttons wide was reported back as reading
              cluttered next to the count it follows; two reads at a glance as "design it, or just
              write something down about it" — the same choice, one fold deep for the second half. */}
          {decideTarget && !editingNote && (
            <>
              <span data-testid="map-decide-dot" style={{ width: 7, height: 7, borderRadius: RADIUS.pill, background: PAL.chromeMuted, flex: "none" }} />
              {/* NEW-1 (B1892544) — a headless probe used to read the sticky order straight off the
                  DOM order of four sibling `[data-testid^="map-decide-verb-"]` buttons; three of
                  those now live inside a closed "Record info" menu and are unmounted until it
                  opens. This publishes the same fact (the full `orderVerbs` result) without needing
                  a click first — invisible, zero layout cost. */}
              <span data-testid="map-decide-order" data-order={orderedVerbs.map((v) => v.key).join(",")} style={{ display: "none" }} />
              <span data-testid="map-decide-summary" style={{
                flex: "1 1 auto", minWidth: 0, color: PAL.chromeInk, fontSize: 12.5, fontWeight: 600,
                padding: "0 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>
                {decideTarget === "parcels"
                  ? selectionSummary(selected, asm ? asm.totalAc : NaN)
                  : "Pin dropped"}
              </span>
              <button
                onClick={clearDecide}
                title={decideTarget === "parcels" ? "Clear selection" : "Remove the pin"}
                data-testid="map-decide-clear"
                style={{
                  flex: "none", width: 26, height: 26, borderRadius: RADIUS.sm,
                  border: "none", background: "transparent",
                  color: PAL.chromeMuted, fontSize: 13, lineHeight: 1,
                  cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                }}
              >
                ✕
              </button>
              {/* B941152 — a two-plus-parcel selection (a normal industrial land comp assembled
                  from adjoining lots) once had NO action at all, so Enter had nothing to reach
                  either. "Plan this site" takes any non-empty selection, same as before. */}
              <Button
                variant={recordLeads ? "ghost" : "primary"}
                onClick={() => runDecideVerb(verbsByKey.site, decideTarget)}
                disabled={decideBusy}
                title={verbsByKey.site.title}
                data-testid="map-decide-verb-site"
                style={{
                  ...NESTED_ACTION_SIZE, fontWeight: recordLeads ? 600 : 700,
                  flex: "0 1 auto", minWidth: 40, overflow: "hidden", boxShadow: "none",
                  ...(recordLeads
                    ? { color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)" }
                    : { background: verbsByKey.site.accent, color: verbsByKey.site.onAccent, border: "none" }),
                }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {verbLabel("site", selected.length)}
                </span>
              </Button>
              {recordVerbs.length > 0 && (
                <>
                  <span style={{ width: 6, flex: "none" }} />
                  <Button
                    ref={recordInfoAnchorRef}
                    variant={recordLeads ? "primary" : "ghost"}
                    onClick={() => { setRecordMenuPane("main"); setRecordMenuOpen((o) => !o); }}
                    disabled={decideBusy}
                    title="Log a comp or supply, place a site plan, or add a note about this ground"
                    aria-haspopup="menu"
                    aria-expanded={recordMenuOpen}
                    data-testid="map-decide-record-info"
                    style={{
                      ...NESTED_ACTION_SIZE, fontWeight: recordLeads ? 700 : 600,
                      flex: "0 1 auto", minWidth: 40, overflow: "hidden", boxShadow: "none",
                      display: "flex", alignItems: "center", gap: 4,
                      ...(recordLeads
                        ? { background: recordVerbs[0].accent, color: recordVerbs[0].onAccent, border: "none" }
                        : { color: PAL.chromeInk, background: "var(--chrome-bg-elev)", border: "1px solid var(--chrome-divider)" }),
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Record info</span>
                    <span aria-hidden="true" style={{ opacity: 0.7, fontSize: FONT_SIZE.label, flex: "none" }}>▾</span>
                  </Button>
                  <AnchoredMenu
                    open={recordMenuOpen}
                    onClose={closeRecordMenu}
                    anchorRef={recordInfoAnchorRef}
                    placement="below-right"
                    width={recordMenuPane === "supply" ? 250 : 220}
                  >
                    {recordMenuPane === "supply" ? (
                      <>
                        <BinBackRow testId="map-decide-supply-back" label="Log supply" onClick={() => setRecordMenuPane("main")} />
                        {SUPPLY_CHOICES.map((c, i) => (
                          <Fragment key={c.type}>
                            {i > 0 && <div style={{ height: 1, background: "var(--chrome-divider)", margin: "0 14px" }} />}
                            <MenuItem
                              onClick={() => {
                                const v = verbsByKey.supply;
                                closeRecordMenu();
                                runDecideVerb({ ...v, run: (t) => v.run(t, c.type) }, decideTarget);
                              }}
                              disabled={decideBusy}
                              data-testid={`map-decide-supply-${c.type}`}
                              style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}
                            >
                              <CompPinGlyph type={c.type} size={14} />
                              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                                <span style={{ fontSize: FONT_SIZE.control, color: PAL.chromeInk, fontWeight: 500 }}>{c.label}</span>
                                <span style={{ fontSize: FONT_SIZE.label, color: PAL.chromeMuted, fontWeight: 500 }}>{c.subtitle}</span>
                              </span>
                            </MenuItem>
                          </Fragment>
                        ))}
                      </>
                    ) : recordVerbs.map((v, i) => {
                      const meta = RECORD_VERB_META[v.key];
                      const Icon = meta?.Icon;
                      return (
                        <Fragment key={v.key}>
                          {i > 0 && <div style={{ height: 1, background: "var(--chrome-divider)", margin: "0 14px" }} />}
                          <MenuItem
                            onClick={() => {
                              if (v.key === "supply") { setRecordMenuPane("supply"); return; } // the choice is inside
                              closeRecordMenu(); runDecideVerb(v, decideTarget);
                            }}
                            disabled={decideBusy}
                            title={v.title}
                            data-testid={`map-decide-verb-${v.key}`}
                            style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}
                          >
                            {Icon && <span style={{ flex: "none", display: "flex", color: PAL.chromeMuted }}><Icon size={16} /></span>}
                            <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                              <span style={{ fontSize: FONT_SIZE.control, color: PAL.chromeInk, fontWeight: 500 }}>{v.label}</span>
                              <span style={{ fontSize: FONT_SIZE.label, color: PAL.chromeMuted, fontWeight: 500 }}>{meta?.subtitle}</span>
                            </span>
                          </MenuItem>
                        </Fragment>
                      );
                    })}
                  </AnchoredMenu>
                </>
              )}
            </>
          )}
          <span style={{ width: 4 }} />
        </div>

        {/* ⛔ NEW-1 (2026-09-08) — TWO AnchoredMenus lived here and are gone with the two split
            buttons that opened them: the "Select parcels ▾ / Start blank" caret (B831780) and the
            "Place comp ▾" three-anchor caret (B848304). "Start blank" is now the first-class
            "Draw" button in the rest-state row above; the comp anchors are Drop a pin → Log a comp,
            Select parcels → Log a comp, and the site plan card's own "Pin comp here". Nothing was
            made unreachable — the toolbar stopped hiding it.
            (B1892544, 2026-09-24 — a THIRD AnchoredMenu exists again now, just above: "Record
            info ▾"'s own dropdown. This note is about the two B831780/B848304 casts, not a claim
            that none exists in this component.) */}

        {/* NEW-2 (B233): address-search parcel info card — drops in under the search pill
            after a "Go". The card itself lives in components/ParcelInfoCard.jsx (NEW-1),
            which is what lets its three-row default + "More details" fold be unit-tested.
            Keyed on the parcel so every new search re-mounts it with the fold CLOSED. */}
        {parcelInfo && (
          <PanelErrorBoundary name="Parcel info"><Suspense fallback={null}>
          <ParcelInfoCard
            key={`${parcelInfo.key || ""}|${parcelInfo.acct || ""}|${parcelInfo.addr || ""}`}
            info={parcelInfo}
            narrow={narrow}
            cachedAsOfLabel={parcelInfo.cached ? fmtAsOf(parcelInfo.cached.asOf) : ""}
            onDismiss={() => setParcelInfo(null)}
            onPlan={planSelected}
            // NEW-6 → NEW-1 (2026-09-08) — NEW-6 made this card's primary action follow the
            // Site/Comp toggle so an address search in Comp mode stopped offering "Plan this
            // site". With the toggle gone the card carries no primary action at all: the parcel a
            // search finds is already in the map toolbar's decide bar above it (`addParcelHit`
            // pushes it into `selected` before `parcelInfo` is set), which is where all three
            // verbs are offered. `onComp` still passes the comp handler through for the same
            // reason `onPlan` does — this component keeps its contract; nothing renders them.
            onComp={selected.length > 0 ? placeCompOnSelectedParcel : undefined}
            compAccent={COMP_ACCENT}
            // NEW-4 — the unavailable state offers the fallback instead of dead-ending.
            onStartBlank={parcelInfo.status === "unavailable" ? () => { const m = mapRef.current; startBlankHere(m ? m.getCenter() : null); setParcelInfo(null); } : null}
            onRetry={parcelInfo.status === "unavailable" && parcelInfo.at ? () => retryLotAt(parcelInfo.at, parcelInfo.label) : null}
          />
          </Suspense></PanelErrorBoundary>
        )}

        {/* B831777 (NEW-2) — the left rail: Sites and Comps as TABS, side by side, counts on the
            tabs, one list showing at a time. This used to be gated on `sites.length > 0` (a
            brand-new account saw no rail at all); it now always renders, since the Comps tab is
            useful with zero sites and zero comps alike — this is the one persistent place to
            browse or add either. */}
        <div data-testid="map-sites-panel" style={{ position: "absolute", background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, boxShadow: "0 4px 18px rgba(28,25,20,0.14)", overflow: "hidden",
            // B831777×2/B948496 — the rail must never grow past the viewport: it can hold a
            // long site list, several site plans, or an open comp form, and any one of those
            // used to just push the panel off-screen with no way to reach what fell below the
            // fold (an unusable panel, not a polish gap — the comp form's own Size row was
            // reported cut off with no way down to it). `display:flex/flexDirection:column`
            // pins the header row and hands the content below it ONE scrollable region (added
            // just below). Collapsed (sitesPanelOpen false) the panel must still shrink to its
            // small closed-tab height, not stretch to fill the available space, which is why
            // this is a CAP (`max-height`) and not a fixed/stretched height.
            // ⛔ THE CAP IS `calc(100% - …)`, NEVER A VIEWPORT-RELATIVE `calc(100vh - Npx)` —
            // measured live: this panel's positioned ancestor does not start at the viewport's
            // own top (it sits below the app header), so a viewport-relative calc silently
            // drifts by exactly that ancestor offset — the panel's own bottom edge ran 41px past
            // the real viewport bottom at a short (iPhone) height even though the arithmetic
            // "looked" right. `100%` here is relative to the SAME positioned ancestor `top`
            // already measures from, so the two can't disagree — and it rides whatever that
            // ancestor resolves to, so it also follows a mobile browser's address-bar chrome
            // showing/hiding automatically, which a hardcoded number cannot.
            display: "flex", flexDirection: "column",
            // Phone: drop below the full-width search bar; a slim tap when closed, a wider
            // overlay (above the layers panel) when the user opens it.
            ...(narrow
              ? { top: 60, left: 8, zIndex: MAP_CHROME_Z.panel, width: sitesPanelOpen ? "min(320px, calc(100vw - 16px))" : 188, maxHeight: sitesRailMaxHeight(60) }
              // NEW-2 (B950321) — MAP_OVERLAY_TOP_PX, the one top edge every desktop overlay
              // shares (was a bare `10` that happened to agree with the Layers panel's own bare
              // `10` — nothing enforced that once). Collapsed, this panel now also pins to the
              // shared MAP_OVERLAY_CHIP_H_PX, matching the Layers panel's collapsed chip instead
              // of resting at whatever height its two-tab header row happened to need. `maxHeight`
              // (B948496) still caps the OPEN state so the panel never grows past the viewport.
              // NEW-12 (B1123424, owner report — the comp detail panel cramped on a wide monitor,
              // label/value rows wrapping) — the rail's fixed 232px never scaled with the
              // viewport, so a comp's field rows (the longest label, "Total annual rent (face)",
              // 131px at the panel's own 12px/Inter) had no room to grow on a 2000px+ display.
              // Scoped to the Comps TAB only (`panelTab === "comp"`) — the Sites list already reads
              // fine at 232 and B885136's team-chip layout was measured against that exact
              // width, so leave Sites untouched. `clamp(232px, 23vw, 440px)` measured live
              // against the real CompDetail component (a throwaway harness, discarded after
              // use): 1191px viewport → 274px panel, 1440px → 331px, 1920px → 440px (the
              // ceiling) — comfortably wider on a big monitor, barely different from today on a
              // laptop, and it never shrinks below the original 232.
              // ⛔ NEW-1 (this item) — this was `mode === "comp"` and re-coupled the centre
              // Site/Comp switch (what an address search creates) to the panel's width, the exact
              // B850016 coupling the click handlers were split to remove: clicking the centre
              // toggle changed `mode` without touching `panelTab`, so the panel silently grew even
              // though the rail tab it's showing never moved. Width now follows `panelTab` (what
              // the rail is actually browsing) like every other read of this panel already does.
              : { top: MAP_OVERLAY_TOP_PX, left: 10, zIndex: MAP_CHROME_Z.panel, width: panelTab === "comp" ? "clamp(232px, 23vw, 440px)" : 232, maxHeight: sitesRailMaxHeight(MAP_OVERLAY_TOP_PX), ...(sitesPanelOpen ? null : { height: MAP_OVERLAY_CHIP_H_PX }) }) }}>
            {/* collapsible header (B106) + the two tabs — one row, always visible (never buried
                behind the collapse, and now PINNED — flex:"none" against the scrollable body
                below — so both counts stay readable, and reachable, no matter how long either
                tab's content runs). NEW-2 (B950321) — desktop COLLAPSED only: tighter vertical
                padding so this row's total height (padding + the 22px RailTab) lands exactly on
                the panel's fixed MAP_OVERLAY_CHIP_H_PX box rather than overflowing it; every
                other state (open, or narrow/phone, which sets no fixed height) is untouched. */}
            <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 4, padding: (!narrow && !sitesPanelOpen) ? "3px 6px" : "6px 6px 4px" }}>
              {/* NEW-1/NEW-3 (map landing radius audit) — nestedIn(RADIUS.lg, 6), not a bare
                  RADIUS.sm literal: this header row sits 6px in from the panel's own RADIUS.lg=12
                  edge, same reasoning as RailTab just above (docs/DESIGN.md's radius exception 3). */}
              <button onClick={() => { if (narrow && !sitesPanelOpen) setLayersPanelOpen(false); toggleSitesPanel(); }}
                title={sitesPanelOpen ? "Collapse the sites panel" : "Expand the sites panel"}
                style={{ flex: "none", width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center",
                  background: "transparent", border: "none", cursor: "pointer", color: PAL.muted, borderRadius: nestedIn(RADIUS.lg, 6),
                  fontSize: FONT_SIZE.control }}>
                <span style={{ fontSize: 8, lineHeight: 1, transform: sitesPanelOpen ? "none" : "rotate(-90deg)", display: "inline-block" }}>▼</span>
              </button>
              <RailTab label="Sites" count={nf ? `${shownCount}/${pursuitSites.length}` : pursuitSites.length}
                active={panelTab === "site"} onClick={() => { setPanelTab("site"); if (!sitesPanelOpen) toggleSitesPanel(); }} />
              {/* NEW-2 — relabeled from "Comps" to the settled term for this tab's content
                  (comps, site plans and boundary for a property — "site record", the same wording
                  already shipped in the map marker menu's "Export site record (KMZ)", B711329).
                  ⛔ The visible word here is the shorter "Records", not the full two-word phrase:
                  "Sites" and "Site record" sitting one tab apart read as the same thing (both lead
                  with "Site"), and the full phrase does not fit this pill next to its count at this
                  panel's width. "Records" is the same settled term, just not repeating "Site" —
                  the full name is still one hover away via the title tooltip. */}
              <RailTab label="Records" title="Site record — comps, plans, and boundary for this property"
                count={comps.length} active={panelTab === "comp"}
                onClick={() => { setPanelTab("comp"); if (!sitesPanelOpen) toggleSitesPanel(); }} />
            </div>
            {/* B948496 — everything below the pinned header is ONE scrollable region, so the
                panel itself never grows past the viewport regardless of which tab is open or
                how much either holds (a long site list, several site plans, an open comp
                form). Sites-tab sections keep their own bounded inner scrollers (unchanged)
                for per-group behavior; this outer scroller is the backstop that makes the
                WHOLE panel — not just one nested list — reachable at any viewport height. */}
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflowY: "auto" }}>
            {sitesPanelOpen && panelTab === "site" && (<>
            {/* LOCATIONS-MAP-CARD FIX — the banner this filter arrived under: what's showing and
                why, plus the one-click way back to the full list. Sits above the name filter so
                it reads first. */}
            {locationFilterOnly && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", margin: "0 8px 8px", background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.sm }}>
                <span style={{ flex: 1, fontSize: FONT_SIZE.label, color: PAL.ink, lineHeight: 1.35 }}>Showing only projects with no location set — open one to set it.</span>
                <button onClick={() => setLocationFilterOnly(false)} title="Show every project again"
                  style={{ flex: "none", fontSize: 10.5, fontWeight: 700, color: PAL.accent, background: "transparent", border: "none", cursor: "pointer", fontFamily: "inherit", padding: "2px 4px" }}>
                  Show all
                </button>
              </div>
            )}
            {/* B855952 (NEW-1) — the name filter and the sort control share ONE line (the status
                chip row this replaced ate two). "Delete the status filter chip row" — owner,
                verbatim: "that's not really a good way to filter it… there's literally just
                nothing there." Collapsing a group IS the filter now (below). */}
            {/* B1424624 — the SAME squeeze as the row's name column, one flex row up: the sort
                <select>'s longest option was `flex:"none"` (refuses to shrink), so on this
                232px-wide panel it alone claimed most of the row and the filter input — what the
                owner actually types into — was left with a few px, reading "Filter by n". See
                `FILTER_MIN_PX`/`SORT_SELECT_MIN_PX` above for the floors and why both option
                labels needed shortening too. Shrink stays enabled on the select as a defensive
                backstop for a narrower case than this fixed panel ever actually presents. */}
            <div style={{ display: "flex", gap: 6, padding: "0 8px 8px" }}>
              <input {...NO_AUTOFILL} value={nameFilter} onChange={(e) => setNameFilter(e.target.value)} placeholder="Filter by name…" aria-label="Filter sites by name"
                style={{ flex: "1 1 auto", minWidth: FILTER_MIN_PX, boxSizing: "border-box", padding: "5px 8px", fontSize: 12, border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.sm, color: PAL.ink, background: "var(--surface-raised)", fontFamily: "inherit", outline: "none" }} />
              {/* NEW-1 (signature-budget convergence, B1038016) — padding "5px 6px" → "5px 8px",
                  matching the filter input beside it exactly (was the flagged sibling mismatch
                  "Filter sites by name sits 6px from Sort sites within each group — padding
                  5px 8px vs 5px 6px"); the native select arrow already reserves its own room
                  inside that padding, so the wider box costs nothing but 2px of breathing room. */}
              <select value={sitesPanelPrefs.sort} onChange={(e) => setSitesSort(e.target.value)} aria-label="Sort sites within each group"
                title="Sort — applies within each group, not across groups"
                style={{ flex: "0 1 auto", minWidth: SORT_SELECT_MIN_PX, overflow: "hidden", textOverflow: "ellipsis", boxSizing: "border-box", padding: "5px 8px", fontSize: FONT_SIZE.control, border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.sm, color: PAL.ink, background: "var(--surface-raised)", fontFamily: "inherit", outline: "none" }}>
                <option value="largest">Largest</option>
                <option value="az">A–Z</option>
                <option value="recent">Recent</option>
              </select>
            </div>
            {/* B855953/B855954 (NEW-2/NEW-3) — the Pinned section (fixed, never reorderable) sits
                above every status group; the groups themselves drag-reorder via each header's
                hover/focus-revealed grip. Collapsing a group is the only "filter" left (NEW-1). */}
            <div style={{ maxHeight: 340, overflowY: "auto", paddingBottom: 4, borderTop: `1px solid ${PAL.panelLine}` }}>
              {(() => {
                const pinnedRows = sortRows(pursuitSites.filter((s) => isProjectPinned(pinnedIds, s) && passListed(s)));
                const groupBlocks = orderedStatuses.map((st) => {
                  const rows = pursuitSites.filter((s) => statusOf(s) === st && passListed(s)); // TRUE group total — pinned included
                  if (!rows.length) return null;
                  const visibleRows = sortRows(rows.filter((s) => !isProjectPinned(pinnedIds, s))); // pinned sites live in the Pinned section instead
                  // While a name filter (or the missing-location filter) is active, force matching
                  // sections open so a match in a settled (collapsed) group isn't hidden.
                  const t = statusToken(st); const collapsed = groupCollapsedFor(st) && !nf && !locationFilterOnly;
                  return (
                    <div key={st}
                      onDragOver={(e) => { if (dragGroup && dragGroup !== st) e.preventDefault(); }}
                      onDrop={(e) => { e.preventDefault(); dropGroup(st); }}>
                      <div onMouseEnter={() => setHoverGroup(st)} onMouseLeave={() => setHoverGroup((g) => (g === st ? null : g))}
                        style={{ display: "flex", alignItems: "center", background: "var(--surface-raised)", borderTop: `1px solid ${PAL.panelLine}` }}>
                        <button onClick={() => toggleGroup(st)} title={collapsed ? "Expand" : "Collapse"}
                          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6, background: "transparent", border: "none", cursor: "pointer", fontFamily: "inherit", padding: "4px 4px 4px 12px", fontSize: FONT_SIZE.control }}>
                          <span style={{ fontSize: 8, lineHeight: 1, transform: collapsed ? "rotate(-90deg)" : "none", display: "inline-block", color: PAL.muted }}>▼</span>
                          {/* Solid status disc, matching the map pin (B433). NEW-2 (B915536) — was
                              8.5 (off-scale); a single-digit glyph in a ~14px pill dot, same
                              rationale as the header account pill's own count badge. */}
                          <span style={{ width: 14, height: 14, flex: "none", display: "grid", placeItems: "center", borderRadius: RADIUS.pill, background: t.color, color: "#fff", fontSize: FONT_SIZE.micro, lineHeight: 1 }}>{t.glyph}</span>
                          <span style={{ flex: 1, textAlign: "left", fontSize: FONT_SIZE.control, fontWeight: 700, color: PAL.ink, textDecoration: t.struck ? "line-through" : "none" }}>{STATUS_META[st]?.label || st}</span>
                          {/* B845089 — the acreage total dropped from this line: "if acreage is not
                              the criterion, a sum of it is not either" (this session's call, not the
                              owner's words — easy to reverse if he wants it back). */}
                          <span style={{ color: PAL.muted, fontWeight: 700, fontSize: FONT_SIZE.label }}>{rows.length}</span>
                        </button>
                        {/* NEW-3 — the drag handle: quiet at rest, shown on hover/focus, and a
                            focusable control so arrow-key reorder doesn't need a visible drag to
                            discover it. */}
                        <button draggable tabIndex={0} aria-label={`Reorder the ${STATUS_META[st]?.label || st} group`}
                          title="Drag to reorder, or focus + arrow keys"
                          onDragStart={(e) => { setDragGroup(st); try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", st); } catch (_) {} }}
                          onDragEnd={() => setDragGroup(null)}
                          onFocus={() => setHoverGroup(st)} onBlur={() => setHoverGroup((g) => (g === st ? null : g))}
                          onKeyDown={(e) => {
                            if (e.key === "ArrowUp") { e.preventDefault(); moveGroup(st, -1); }
                            else if (e.key === "ArrowDown") { e.preventDefault(); moveGroup(st, 1); }
                          }}
                          style={{ flex: "none", width: 17, height: 17, marginRight: 4, display: "grid", placeItems: "center", background: "transparent", border: "none", borderRadius: RADIUS.sm, cursor: "grab", color: PAL.muted, opacity: hoverGroup === st ? 1 : 0, transition: "opacity .12s", fontSize: FONT_SIZE.control }}>
                          <svg width="9" height="13" viewBox="0 0 9 13" fill="currentColor" aria-hidden="true">
                            <circle cx="2" cy="1.8" r="1.2" /><circle cx="7" cy="1.8" r="1.2" />
                            <circle cx="2" cy="6.5" r="1.2" /><circle cx="7" cy="6.5" r="1.2" />
                            <circle cx="2" cy="11.2" r="1.2" /><circle cx="7" cy="11.2" r="1.2" />
                          </svg>
                        </button>
                      </div>
                      {!collapsed && visibleRows.map((s) => siteRow(s))}
                    </div>
                  );
                }).filter(Boolean);
                if (!pinnedRows.length && !groupBlocks.length) {
                  // Same empty-state text style either way — LOCATIONS-MAP-CARD FIX's message reuses
                  // NO_SITES_MATCH_STYLE rather than a second copy of the same literal.
                  if (locationFilterOnly && !nf) {
                    return <div style={NO_SITES_MATCH_STYLE}>Every project already has a location set.</div>;
                  }
                  return <div style={NO_SITES_MATCH_STYLE}>No sites match{nf ? ` “${nameFilter.trim()}”` : ""}.</div>;
                }
                return (
                  <>
                    {pinnedRows.length > 0 && (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 12px", background: "var(--surface-raised)" }}>
                          <span style={{ flex: "none", color: PAL.muted, display: "grid", placeItems: "center", lineHeight: 0 }}><PinGlyph size={11} /></span>
                          <span style={{ flex: 1, textAlign: "left", fontSize: 11, fontWeight: 700, color: PAL.ink }}>Pinned</span>
                          <span style={{ color: PAL.muted, fontWeight: 700, fontSize: 11 }}>{pinnedRows.length}</span>
                        </div>
                        <div style={{ maxHeight: pinnedRows.length > 6 ? 192 : "none", overflowY: pinnedRows.length > 6 ? "auto" : "visible" }}>
                          {/* B885136 — Pinned is the one FLAT/mixed-status view: a pinned Pursuit
                              site and a pinned Active site sit under the same "Pinned" header,
                              which carries no single status colour, so the per-row dot is the
                              only thing here that still says which is which. */}
                          {pinnedRows.map((s) => siteRow(s, { showStatusDot: true }))}
                        </div>
                      </div>
                    )}
                    {groupBlocks}
                  </>
                );
              })()}
            </div>
            </>)}
            {/* B1263072 (NEW-1), superseded by B1167712-B1167714 (NEW-1/2/3, 2026-09-07) — Site
                Plans is no longer a section at all, collapsed or otherwise ("we really shouldn't
                even show site plans... they should just be attached to comps" — owner). Comps
                renders alone here; SitePlansSection (below) renders nothing on its own and only
                shows the plan belonging to whichever comp CompsPanel currently has open (see its
                own header). Mounted whenever the map route is visible (`open={visible}`) so a comp
                anchored while browsing Sites still loads and renders as a map pin — only DISPLAY
                is gated on the tab (`active`). */}
            <PanelErrorBoundary name="Comps">
              <Suspense fallback={sitesPanelOpen && panelTab === "comp" ? <div style={{ padding: 14, fontSize: 12, color: PAL.muted }}>Loading…</div> : null}>
                <CompsPanel
                  open={visible}
                  active={sitesPanelOpen && panelTab === "comp"}
                  pendingAnchor={pendingCompAnchor}
                  onAnchorConsumed={onCompAnchorConsumed}
                  focusCompId={focusCompId}
                  focusReveal={focusCompReveal}
                  onFocusHandled={onCompFocusHandled}
                  projects={sites}
                  onCompsChange={onCompsChange}
                  onVisibleCompsChange={setVisibleCompIds}
                  overlaysById={overlaysById}
                  onOpenBrochure={openOverlayBrochure}
                  reloadToken={compsReloadToken}
                  // B849232/NEW-1 — the paste-grid highlights a row's location before it's even
                  // saved (no `comps`-array entry to reuse the pin-click/focusCompId path for).
                  // Self-contained: reads the map instance already held in this component, adds
                  // no state and touches nothing the site-plan-overlay work in this file owns.
                  onFocusAnchor={(anchor) => {
                    const m = mapRef.current;
                    const a = anchorDisplayLatLon(anchor); // where the pin is DRAWN (its land's centre), shapeCenter.js
                    if (!m || !a) return;
                    m.flyTo([a.lat, a.lon], Math.max(m.getZoom(), 17));
                  }}
                  onShowCompOnMap={showCompOnMap}
                  // ⛔ HARDENING-13 (B986096, owner P0 live-test) — arming a row's Location cell
                  // used to leave `placingCompPin` (this component's own "is the next map click a
                  // pin drop" switch) untouched, so "click Location, then click the map" did
                  // nothing until the user ALSO separately clicked the toolbar's "Drop a pin" —
                  // a third, undocumented step. Clicking Location now engages this directly.
                  onArmMapPin={() => setPlacingCompPin(true)}
                  onDisarmMapPin={() => setPlacingCompPin(false)}
                  // B1167712-B1167714 (NEW-1/2/3) — which comp's site plan (if any) SitePlansSection
                  // should show right now (bubbled up whenever a saved comp's detail/edit form is
                  // open); the repin-completion hook "Pin this on the plan" (rendered by
                  // SitePlansSection's OverlayRow, not here) writes back into; the ref-triggered
                  // upload for the list's own "+ Site plan" button (no comp open yet).
                  onDetailCompChange={setFocusedComp}
                  docsSlotRef={setDocsSlot}
                  repinCompAnchorRef={repinCompAnchorRef}
                  startUploadRef={startOverlayUploadRef}
                />
              </Suspense>
            </PanelErrorBoundary>
            {(sitesPanelOpen && panelTab === "comp") && (
              <PanelErrorBoundary name="SitePlans">
                <Suspense fallback={<div style={{ padding: 14, fontSize: 12, color: PAL.muted }}>Loading…</div>}>
                  <SitePlansSection
                    open={visible}
                    active={sitesPanelOpen && panelTab === "comp"}
                    projects={sites}
                    onOverlaysChange={(list) => { setSitePlanOverlays(list); setSitePlansLoaded(true); }}
                    noteForOverlay={noteForOverlay}
                    onOpenNote={openNoteById}
                    suggestPlacement={suggestPlacement}
                    activeOverlayId={activeOverlayId}
                    onActivateOverlay={selectOverlay}
                    onStopPinOnOverlay={stopPinOnOverlay}
                    pinningOverlayId={clickableOverlayId}
                    commitPlacementRef={commitPlacementRef}
                    dropIntakeRef={dropIntakeRef}
                    onRejectFile={onRejectDroppedFile}
                    onCompPositionsChanged={() => setCompsReloadToken((t) => t + 1)}
                    rasterFailedIds={rasterFailedIds}
                    docsSlot={docsSlot}
                    onZoomToOverlay={zoomToOverlay}
                    focusedProjectId={focusedComp?.projectId ?? focusedTrackedProjectId ?? null}
                    focusedCompId={focusedComp?.id ?? null}
                    onStartPinExistingComp={pinExistingCompOnOverlay}
                    onOverlayProjectResolved={setFocusedTrackedProjectId}
                    startUploadRef={startOverlayUploadRef}
                    noteMapApiRef={noteMapApiRef}
                    mapHostRef={mapHostRef}
                    onAdjustOpenChange={setSitePlanAdjustOpen}
                    calibration={calibration}
                    onStartCalibration={startCalibration}
                    onClearCalibration={clearCalibration}
                    onUndoCalibration={undoCalibration}
                  />
                </Suspense>
              </PanelErrorBoundary>
            )}
            </div>
          </div>

        {/* imagery + labels + overlay layers control — on a phone this collapses to a tap
            (default closed) so it stops covering the search bar / Select-parcels button. */}
        <div data-testid="map-layers-panel" style={{ position: "absolute",
          // B649136 — the box that actually PAINTS the collapsed chip (background/border/radius
          // live here, not on the inner button — see the constant's own header). RADIUS.lg (a
          // "surface that CONTAINS other things") is right for the OPEN content card; collapsed,
          // this reads as a standalone control, so it borrows RADIUS.md + the same solid
          // surface-raised fill from MAP_CORNER_CHIP_STYLE instead of the panel's own
          // surface-overlay (both opaque since NEW-1, 2026-09-08 — this is a shape choice, not
          // an opacity one).
          background: layersPanelOpen ? "var(--surface-overlay)" : MAP_CORNER_CHIP_STYLE.background,
          border: `1px solid ${PAL.panelLine}`, borderRadius: layersPanelOpen ? RADIUS.lg : RADIUS.md,
          padding: layersPanelOpen ? "6px 9px 8px" : 0, fontSize: 12, color: PAL.ink, boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
          // Collapsed: the DIV (not the button) owns the box-sizing:border-box height, so its own
          // 1px border is INCLUDED rather than added on top of the button's. NEW-2 (B950321) —
          // MAP_OVERLAY_CHIP_H_PX rather than a direct CONTROL_H.lg reference, so this and the
          // Sites panel's own collapsed height read the SAME name (they were already the same
          // number; nothing enforced that before).
          ...(layersPanelOpen ? null : { height: MAP_OVERLAY_CHIP_H_PX }),
          // B831777 — this corner used to reserve extra `top` room for the floating "Comps" chip
          // that stacked above it (COMPS_TOGGLE_CLEARANCE_PX); Comps moved to the left rail
          // (NEW-2), so this is topright's sole occupant again and the plain 10/60px applies.
          ...(narrow
            ? { top: 60, right: 8, zIndex: MAP_CHROME_Z.panel, width: layersPanelOpen ? "min(300px, calc(100vw - 16px))" : "auto",
                // A phone held sideways is short: bound the open card to the map and let its body
                // scroll (as desktop does), or its lower half runs off the bottom of the screen.
                ...(layersPanelOpen ? { maxHeight: panelMaxHeight({ topPx: 60, bottomPx: 12, minPx: 120 }), display: "flex", flexDirection: "column" } : null) }
            /* B427409 — DESKTOP COLLAPSES TOO, and collapsing FREES THE MAP. The width and the
               height bound are now conditional on the same `layersPanelOpen` the phone uses:
               closed, the card shrinks to its header bar (`width: "auto"`, no max-height, no flex
               column) instead of staying a 268-wide block pinned over the imagery. A collapsed
               panel that still covers the map would answer the letter of the report and not the
               point of it. */
            : { top: MAP_OVERLAY_TOP_PX, right: 10, zIndex: MAP_CHROME_Z.panel,
                ...(layersPanelOpen
                  ? { width: "min(384px, calc(100vw - 20px))", maxHeight: panelMaxHeight({ topPx: MAP_OVERLAY_TOP_PX, bottomPx: 76 }), display: "flex", flexDirection: "column" }
                  : { width: "auto" }) }),
          ...(layersPanelOpen ? null : { minWidth: MAP_CORNER_CHIP_STYLE.minWidth }),
        }}>
          {/* B427409 — ONE control, at EVERY breakpoint. This button used to be wrapped in
              `{narrow && (...)}`, so on desktop the panel had no way to close and the owner's only
              recourse was collapsing each section by hand: "I can't hide that layers panel without
              collapsing all the individual ones, and I feel like I should be able to just collapse
              it all together." Same defect shape as the zoom control in B427408 — the phone path
              was built and the desktop path was left behind — and it is fixed the same way, by
              removing the branch rather than adding a second control. */}
          {/* NEW-1 (Imagery & Layers) — OPEN, the panel's own header row carries the ▾ + title (click collapses), the Hide Layers pill and the ⋯ menu
              (LayerPanel's `onCollapse`); COLLAPSED, this chip is the one control that brings it back. */}
          {!layersPanelOpen && (
            // B831776 (NEW-5) — sentence case, matching every neighbouring control in this
            // cluster (the switch, the rail tabs, the checkboxes below); this OPEN-state header
            // used to be the one holdout still in UPPERCASE + letterspacing, which is exactly
            // what read as "a section header" rather than "a sibling control."
            <button onClick={toggleLayersPanel} data-testid="finder-layers-expand"
              // NEW-1 (regression from B1310209) — while the docked Adjust panel is open this is
              // forced collapsed and refuses to reopen (see `sitePlanAdjustOpen` above); say why
              // rather than leaving a control that looks clickable and silently does nothing.
              title={sitePlanAdjustOpen ? "Close Adjust to reopen Imagery & Layers" : "Imagery & Layers"}
              style={layersPanelOpen ? {
                display: "flex", alignItems: "center", gap: 6, width: "100%", background: "transparent", border: "none", cursor: "pointer", fontFamily: "inherit",
                fontSize: 12, color: PAL.ink, fontWeight: 700, padding: "0 0 6px",
              } : {
                // B649136 — collapsed: the SAME type scale/weight/casing/height as Comps (the
                // constant), just re-hosted as a flex row for the disclosure caret. Border/
                // background/shadow stay on the wrapping div above — painting them again here,
                // at the same edges (the div's padding is 0 while collapsed), would double the
                // border pixel for no visible gain.
                ...MAP_CORNER_CHIP_STYLE, border: "none", background: "transparent", boxShadow: "none", height: "100%",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 6, width: "100%",
                ...(sitePlanAdjustOpen ? { opacity: 0.4, cursor: "default" } : null),
              }}>
              <span style={{ fontSize: 8, lineHeight: 1, transform: layersPanelOpen ? "none" : "rotate(-90deg)", display: "inline-block" }}>▼</span>
              <span style={{ flex: 1, textAlign: "left" }}>Imagery &amp; Layers</span>
            </button>
          )}
          {/* B1064 tranche c — gated on `visible` too, not just `layersPanelOpen`: this component
              stays mounted (hidden) while the planner is the active mode, and without this the
              now-lazy LayerPanel below would fetch on every boot regardless of which mode is on
              screen. See the import comment above for the full reasoning. */}
          {layersPanelOpen && visible && (<>
          {/* B427410 — the Imagery <select> and the bare "Labels" checkbox that used to sit HERE,
              in their own strip above a "LAYERS" heading and divided off from it, are gone. The
              basemap IS a layer: it now renders inside the list's own Base & terrain group via
              LayerPanel's `basemap` prop — the same control the planner has always had — so
              choosing Esri vs USGS reads as picking a base rather than operating a separate
              machine. The divider and the "LAYERS" heading went with it: LayerPanel renders its
              own group headers, and Base & terrain is the first of them, so the heading was
              labelling a list that already labels itself. */}
          {/* B831778 (NEW-3) — THE LOAD-BEARING DECOUPLING, now in the panel's Map Base › Your Data group (NEW-1, Imagery & Layers): what's drawn is
              decided by these three checkboxes and nowhere else (Sites · Comps · Notes — all default ON). Switching the Site/Comp mode or the rail tab never
              touches any of them — see the map-layer effects' own comments for the enforcement half. Hide Layers never touches them either. */}
          {/* NEW-3 — the list takes whatever height the card has left instead of a flat 260px
              (about four rows of a twenty-eight layer list). The card itself is bounded by
              panelMaxHeight above, so this can never run off the bottom of the map. */}
          <div style={{ flex: 1, minHeight: 140, overflowY: "auto", margin: "0 -2px", paddingRight: 2 }}>
            {/* No county is pre-picked on the map any more (B11). The jurisdiction
                shown here follows the map's current area (B13) — `viewCounty` is
                resolved from the view centre on every moveend — so the right utility
                overlays are offered outside Houston too; per-site jurisdiction still
                follows the site's own county once one is opened in the planner. */}
            {/* B1091(×2) — on the finder the view county IS the best county fact available (no
                site, no drainage identify), so it feeds the flood scoping too. In the
                planner the two are deliberately different signals. */}
            <LazyPanel name="Layers panel (finder)" minHeight={140}>
            <LayerPanel overlays={overlays} setOverlays={setOverlays} county={viewCounty} siteCounty={viewCounty} layerStatus={layerStatus} coverage={coverage} surface="finder"
              /* B427410 — the basemap as a BASE LAYER inside the list, not a separate strip above
                 it. Choices are DERIVED from the shared BASEMAPS registry, so a source added there
                 shows up here with no second edit; there is no "off" on this surface because the
                 finder's map always has a base (see basemaps.js). `placeNames` is the same
                 provider ROAD-NAMES overlay the bare "Labels" checkbox used to toggle (renamed
                 (×2) from the still-inaccurate "Place names"), carrying the ⓘ every other row in
                 this panel has, plus (×3) its own `opacityControl` slider — `labelsOpacity` — so
                 the owner can dial it from crisp default down to faint rather than only on/off. */
              basemap={{ value: basemap, onChange: setBasemap, choices: FINDER_BASEMAP_CHOICES }}
              placeNames={{ value: labels, onChange: setLabels, opacity: labelsOpacity, onOpacityChange: setLabelsOpacity }}
              cityNames={{ value: cityNames, onChange: setCityNames }}
              /* NEW-2 — which STATE the map is looking at, so a Texas-only source is named as
                 "not available in Colorado" rather than offered as a toggle that produces an
                 empty map. The view centre is the best state fact the finder has (there is no
                 site here), and an unresolved one hides nothing. */
              siteState={viewState}
              siteLocation={viewLoc}
              onCollapse={toggleLayersPanel}
              /* NEW-1 (Imagery & Layers) — Sites · Comps · Notes moved INTO the panel (Map Base › Your Data) from the strip above the list.
                 Same three state hooks and handlers, same test ids; Hide Layers never touches them. */
              yourData={[
                { id: "sites", label: "Sites", count: pursuitSites.length, value: showSitesLayer, onChange: toggleShowSitesLayer, testId: "map-show-sites" },
                { id: "comps", label: "Comps", count: comps.length, value: showCompsLayer, onChange: toggleShowCompsLayer, testId: "map-show-comps", pinKey: COMP_PIN_KEY },
                { id: "notes", label: "Notes", count: mapNotes.length, value: showNotesLayer, onChange: toggleShowNotesLayer, testId: "map-show-notes" },
              ]}
              /* NEW-1 — the live zoom every row's gate is reported against, and the fix. On this
                 surface the map is the interactive one, so `setZoom` IS the whole action. */
              mapZoom={zoom}
              onZoomTo={(z) => { try { mapRef.current && mapRef.current.setZoom(z); } catch (_) {} }} />
            </LazyPanel>
          </div>
          </>)}
        </div>

        {/* NEW-MAPCTRL-3 — THE BOTTOM-LEFT BANNER SLOT, and why it is now ONE wrapper instead of five
            identically-positioned `position:absolute` divs. Every one of these used a bare
            `bottom: ZOOM_CONTROL_CLEARANCE_PX`, which only clears the BOTTOM (the zoom/locate
            stack) — it says nothing about the TOP, and in narrow mode the full-width search bar
            sits at a fixed `top:8` regardless of how tall the map pane is. On a genuinely short
            pane (a landscape phone/tablet — narrow width, short height, the reported case: bar
            at y121-163, tip at y103-157, a real 36-42px overlap measured live) a bottom-anchored
            box can render ABOVE the search bar's bottom edge, burying the ONLY instruction this
            app offers for how "+ Select parcels" mode works.
            THE FIX is a `top`+`bottom` pair (never `bottom` alone): the outer wrapper spans from
            a real ceiling (the search bar's own bottom edge + a gap, narrow only — 0 on desktop,
            where the search bar is a small centered pill nowhere near this corner) down to the
            existing zoom-stack floor, and a flex column with `justifyContent:"flex-end"` hugs
            the box to the BOTTOM of that span — so it reads exactly as before on every taller
            screen, and on a short one it is squeezed against its ceiling rather than climbing
            past it. No JS measurement needed: both edges are already-known constants.
            ⛔ `overflow:"hidden"` on the wrapper is doing real work, not tidying: a flex child
            TALLER than its own span (the banner's natural height vs. an EXTREMELY short pane —
            measured under 200px of usable pane height, past any realistic device) still overflows
            the `flex-end` anchor in the direction opposite the anchor, i.e. back past the ceiling.
            Clipping there means the search bar can NEVER be covered even in that pathological
            case — a message truncated at the top is the honest failure, a hidden search box is not. */}
        {/* QA pass 2026-12-14 (F9) — `zIndex` is the shared ALERT band, not a bare 1000. This slot sits at the same left edge as
            the Sites panel (MAP_CHROME_Z.panel = 1060), so at a bare 1000 every banner here — the share/unshare confirmation, a
            failed sort/pin save, an address-search error with its Try again — painted UNDER the open panel and was half or wholly
            hidden (measured live on a 1600×521 window: "…is no longer shared" sliced by the panel's right edge). The alert band
            exists for exactly this ("a transient status pill / banner that must beat even an open panel"). */}
        <div style={{ position: "absolute", left: 12, top: narrow ? SEARCH_BAR_CLEARANCE_PX : 0, bottom: ZOOM_CONTROL_CLEARANCE_PX, maxWidth: 380, zIndex: MAP_CHROME_Z.alert, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 8, pointerEvents: "none", overflow: "hidden" }}>
        {/* error toast — surfaced on an error, OR on the NEW-MAPCTRL-2 "you're far
            from your sites" offer alone (STEEL-MAN ix), which can stand with no error text at all. */}
        {((err && !sourceNoticeFloats) || locateFar) && (
          <div data-testid="map-status-toast" style={{ background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, padding: "8px 11px", fontSize: 12.5, color: PAL.accent, lineHeight: 1.45, pointerEvents: (fallbackOffer || locateFar || retryShown || gapShown) ? "auto" : "none" }}>
            {err}
            {gapShown && <ParcelRequestLink href={gapRequest.href} testId="map-gap-request" />}
            {retryShown && (
              <button onClick={() => { const run = errRetry.run; setErrRetry(null); setErr(""); setFallbackOffer(null); run(); }} data-testid="map-try-again"
                style={{ display: "block", width: "100%", marginTop: 8, height: 30, borderRadius: RADIUS.sm, border: `1px solid ${PAL.panelLine}`, background: "var(--surface-raised)", color: PAL.ink, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                Try again
              </button>
            )}
            {/* NEW-4 — the way forward rides WITH the bad news. Only on a genuine source outage:
                "no parcel right there" is an answer, not an outage, and gets no button. */}
            {fallbackOffer && (
              <button onClick={() => startBlankHere(fallbackOffer.at)} data-testid="map-start-blank-here"
                style={{ display: "block", width: "100%", marginTop: 8, height: 30, borderRadius: RADIUS.sm, border: "none", background: PAL.accent, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                Start the plan here &amp; draw the boundary →
              </button>
            )}
            {/* NEW-MAPCTRL-2 — STEEL-MAN ix: flying to a location far from every saved site is
                the right call (it's where the user is), but it must leave a way back. */}
            {locateFar && (
              <button onClick={backToSites} data-testid="map-back-to-sites"
                style={{ display: "block", width: "100%", marginTop: err ? 8 : 0, height: 30, borderRadius: RADIUS.sm, border: `1px solid ${PAL.panelLine}`, background: "var(--surface-raised)", color: PAL.ink, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                ◂ Back to your sites
              </button>
            )}
          </div>
        )}
        {/* NEW-1/NEW-2 (2026-10-22) — a lookup that has run long says it is still going (the loading treatment alone read as "nothing happening" for the 20+ seconds a cold state server can take). */}
        {busy && !err && lookupNote && (
          <div role="status" data-testid="map-lookup-slow" style={{ background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, padding: "8px 11px", fontSize: 12.5, color: PAL.ink, lineHeight: 1.45, pointerEvents: "none" }}>
            {lookupNote}
          </div>
        )}
        {!err && prefsSaveWarn && (
          <div role="status" style={{ background: "rgba(255,250,240,0.96)", border: "1px solid #e6c478", borderRadius: RADIUS.lg, padding: "8px 11px", fontSize: 12, color: "#8a5a00", lineHeight: 1.45 }}>
            {prefsSaveWarn}
          </div>
        )}
        </div>
        {/* (B167) The idle "Drag to move the map" first-run bubble was removed entirely.
            NEW-1/NEW-2 (B1000400, owner screenshot — the guidance box sat oversized at the
            top-left of the map, covering the aerial and the +/- zoom controls) — the
            select-parcels tip, and the backup/cached-source notices beside it, moved OUT of the
            top-left bottom-anchored stack above and onto the shared bottom-center FloatingNotice
            primitive (docs/DESIGN.md "Floating notifications"). All three are transient,
            event-triggered informational notices about what the map just did — the same shape as
            a Toast — rather than something that belongs docked to a panel, so all three move
            together (never half-migrated). The `err`/`prefsSaveWarn` toasts above
            stay in the top-left stack: they're unaffected by this report and out of scope here. */}
        {/* statewide-backup notice — the clicked lot was answered by the
            all-Texas TxGIO layer because the county's own server was down; be honest
            about provenance so a possibly-staler source is never mistaken for the
            county's own record (B244). */}
        {/* NEW-1 (B1462256) — gated on `visible` too: MapFinder stays mounted (only `visible`
            goes false) when a project's planner is open, and FloatingNotice portals OUTSIDE
            this component's own hidden DOM — so without this gate a notice left set from the
            map keeps painting over the planner. See the map<->plan reset effect below, which is
            the other half of this fix (it now clears this state on the flip, in both directions,
            instead of relying on the gate alone). */}
        {visible && isActive && <ToastHost toasts={hiddenToasts} onDismiss={dismissHiddenToast} />}
        {/* NEW-1 (B2288560 amendment, owner 2026-10-16: "it should be at the center bottom, and be removable") — the
            parcel-source slow / outage banner. It was the bottom-LEFT `err` toast, just above the zoom +/-; it now rides
            the shared bottom-centre slot (docs/DESIGN.md "Floating notifications") like its sibling notices, with a ✕.
            The Sites / Layers panels OVERLAY this map (they do not narrow it), so the window centre IS the visible map's
            centre. maxWidth is symmetric — the zoom stack (bottom-left) and scale bar (bottom-right) each need ~60 px —
            so on a narrow window it WRAPS between them instead of covering either. The ✕ is the same glyph as the
            locate notice's; its hit area is 28 px. Dismissal: see `sourceNoticeDismissedRef`. */}
        {visible && isActive && sourceNoticeFloats && (
          <FloatingNotice testId="parcel-source-notice" maxWidth="min(420px, calc(100vw - 120px))">
            {/* The shared banner look (NoticeCard, owner pick "B: Panel card", 2026-11-30); its ✕ is a 28 px target. */}
            <NoticeCard data-testid="map-status-toast" kind="warn" title={err} onDismiss={dismissSourceNotice} dismissLabel="Dismiss" dismissTestId="map-status-toast-dismiss" />
          </FloatingNotice>
        )}
        {/* NEW-1 (owner pick S1, 2026-12-14) — "Show on map" put a comp on the map that the Comps switch or a
            Records filter would hide: say so, with the one click that changes the setting (never changed silently). */}
        {visible && isActive && compJumpWhy && (
          <FloatingNotice testId="comp-jump-notice" maxWidth="min(460px, calc(100vw - 120px))">
            <NoticeCard kind="notice" icon="info" title={COMP_JUMP_NOTE_TEXT[compJumpWhy]}
              action={compJumpWhy === "layer" ? { label: "Show all comps", onClick: () => toggleShowCompsLayer(true), testId: "comp-jump-show-all" } : null}
              onDismiss={() => setShownCompId(null)} dismissLabel="Hide this pin" dismissTestId="comp-jump-dismiss" />
          </FloatingNotice>
        )}
        {/* NEW-1 (S1) — on a phone the Records panel folded away so the map could show the comp: one tap back. */}
        {visible && isActive && compBackPill && !sitesPanelOpen && (
          <FloatingNotice testId="comp-back-to-record">
            <Button size="lg" variant="ghost" data-testid="comp-back-to-record-btn" style={{ boxShadow: "0 2px 10px rgba(0,0,0,.3)" }}
              onClick={() => { restoreLayersAfterCompJump(); setPanelTab("comp"); setSitesPanelOpen(true); }}>&larr; Back to record</Button>
          </FloatingNotice>
        )}
        {visible && isActive && backupNotice && !err && (
          <FloatingNotice testId="parcel-backup-notice" maxWidth="min(420px, calc(100vw - 16px))">
            <NoticeCard kind="warn" icon="info" style={{ pointerEvents: "none" }}
              title={backupNotice.text && backupNotice.kind === "town" ? "Backup source" : "Statewide backup source"}
              detail={backupNotice.text || <>{backupNotice.county} county’s own parcel server is unavailable, so this lot came from the all-Texas TxGIO layer — accurate for selection, but it may lag recent county updates.</>} />
          </FloatingNotice>
        )}
        {/* cached-snapshot notice — the clicked lot came from Planyr's saved Drive
            snapshot because the live county server was unreachable (B629). Same honesty as the
            statewide-backup notice: a possibly-staler local copy is never mistaken for a live record. */}
        {/* NEW-1 (B1462256) — gated on `visible` too, same reason as the backup notice above. */}
        {visible && isActive && cachedNotice && !err && !backupNotice && (
          <FloatingNotice testId="parcel-cached-notice" maxWidth="min(420px, calc(100vw - 16px))">
            <NoticeCard kind="warn" icon="info" style={{ pointerEvents: "none" }} title={`Cached copy${fmtAsOf(cachedNotice.asOf)}`}
              detail={<>{cachedNotice.county} county’s live parcel server is unavailable, so this lot is Planyr’s saved copy — lot lines are accurate, but owner names and values may lag the county’s current records.</>} />
          </FloatingNotice>
        )}
        {/* contextual selection guidance — only while actively selecting (not a persistent
            fixture). This is the ONE explanation anywhere in the app for how "+ Select parcels"
            mode works, which is exactly why it must never be the box that ends up covered — the
            owner's report was this box burying the aerial and the zoom controls. Bottom-center
            gives it the full viewport width to read as one compact line instead of wrapping
            across a narrow 380px column; FONT_SIZE.control (12, on-scale) replaces the old
            off-scale 12.5 literal. */}
        {/* NEW-1 (B1462256, owner screenshot) — gated on `visible` too: this is the ONE
            explanation anywhere in the app for how "+ Select parcels" works, and it kept
            rendering over a project's planner because `selectMode` was never reset on LEAVING
            the map (only on returning to it) — see the reset effect below.
            NEW-1 (B2041360, owner iPhone screenshot 2026-10-03) — and on `isActive` too: leaving
            the Site WORKSPACE for the Dashboard (or any module) keeps this component mounted with
            `visible` still true, and the portal paints over the other module. The reset effect is
            deliberately NOT keyed on `isActive` (peeking at another tab must not wipe a parcel
            selection), so the state survives and only the RENDER is gated. */}
        {/* Map Draw — the one-line how-to while drawing, plus the old door: a blank plan HERE, drawn in the planner instead
            (its typed dimensions and snapping). That is `startBlankHere`, unchanged, at the map's centre. */}
        {visible && isActive && !err && drawMode && (
          <FloatingNotice maxWidth="min(460px, calc(100vw - 16px))">
            <div data-testid="map-draw-tip" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center", background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, padding: "6px 8px 6px 11px", fontSize: FONT_SIZE.control, color: PAL.ink, lineHeight: 1.4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <SelectParcelsHintIcon kind={drawTooFarOut(zoom) ? "zoom-in" : "pointer"} />
                <span data-draw-far={drawTooFarOut(zoom) ? "1" : "0"} style={{ fontWeight: drawTooFarOut(zoom) ? 600 : 400 }}>{drawTipText(drawPts.length, typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches, drawTooFarOut(zoom))}</span>
              </span>
              <button type="button" onClick={() => { cancelDraw(); startBlankHere(); }} data-testid="map-draw-start-blank"
                title="Open a new plan here with no outline, and draw it in the planner instead"
                style={{ flex: "none", height: 26, padding: "0 10px", borderRadius: RADIUS.sm, border: `1px solid ${PAL.panelLine}`, background: "var(--surface-raised)", color: PAL.ink, fontSize: FONT_SIZE.control, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                Start blank instead
              </button>
            </div>
          </FloatingNotice>
        )}
        {visible && isActive && !err && selectMode && (
          <FloatingNotice maxWidth="min(420px, calc(100vw - 16px))">
            {/* NEW-5 (B849588) — "Click a lot on the map" is the same phrase the Site Planner's
                  empty state and its Parcel tools ▾ menu use for this same job (get a parcel from
                  county records), so it reads as one door with one name across all three surfaces.
                  B1427664 — a THIRD line, between the other two: past the outline zoom but the
                  outlines for what's on screen genuinely haven't drawn yet (a slow host, most often
                  the statewide layer, which is never pulled on a hiccup and so never times out on
                  its own). Says so plainly instead of leaving a blank map that reads as "no data
                  here" while a click already works. */}
              {(() => {
                const h = selectParcelsHintFor({ zoom, outlineSources, outlineFloor, wideBusy, wideRefused, slowLoading: slowDisplayKeys.size > 0 });
                return (
                  <HintPill data-testid="select-parcels-tip" data-hint-stage={h.key} icon={<SelectParcelsHintIcon kind={h.icon} />}
                    style={{ background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, color: PAL.ink, fontWeight: h.strong ? 600 : 400, pointerEvents: "none" }}>
                    {h.text}
                  </HintPill>
                );
              })()}
            </FloatingNotice>
        )}

        {/* NEW-4 — the locate button's own "blocked" message, anchored to the button itself
            (never the page-corner err banner above) so it reads as feedback on THAT control —
            same visual treatment as the err banner (no new style), just correctly placed and,
            unlike err, dismissible by hand and self-clearing after LOCATE_NOTICE_MS. */}
        <AnchoredMenu open={!!locateNotice} onClose={dismissLocateNotice} anchorRef={locateBtnRef} hoverSafe
          placement="above-left" width={240} gap={8} zIndex={MAP_CHROME_Z.alert}
          panelStyle={{ background: "var(--surface-overlay)", border: `1px solid ${PAL.panelLine}`, borderRadius: RADIUS.lg, boxShadow: "0 8px 24px rgba(0,0,0,0.22)" }}>
          <div role="status" style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "8px 11px", fontSize: 12.5, color: PAL.accent, lineHeight: 1.45 }}>
            <span style={{ flex: 1 }}>{locateNotice}</span>
            <button onClick={dismissLocateNotice} aria-label="Dismiss" title="Dismiss"
              style={{ flex: "none", cursor: "pointer", background: "transparent", color: PAL.muted, border: "none", fontSize: 13, fontWeight: 800, padding: 0, lineHeight: 1 }}>✕</button>
          </div>
        </AnchoredMenu>

      </div>
      {/* THE ONE PROJECT MENU (owner 2026-12-14: "one full menu identical everywhere"). Opened from a Sites-list
          row, a status dot or a map marker/boundary right-click; the header's project switcher opens the very
          same component (shared/ui/ProjectMenu.jsx, rows from projectMenuModel.js) in every other module.
          Status, Deal dates, Share, Pin, Rename and Delete all live there — this door only supplies the writers. */}
      {statusMenu && (
        <Suspense fallback={null}>
        <ProjectMenu
          key={statusMenu.site.id}
          x={statusMenu.x} y={statusMenu.y} zIndex={4200}
          project={{
            id: statusMenu.site.id, groupId: statusMenu.site.groupId || statusMenu.site.id,
            name: statusMenu.site.site || statusMenu.site.name || "Site",
            status: statusOf(statusMenu.site),
            teamId: statusMenu.site.teamId || null, ownerId: statusMenu.site.ownerId || null,
            feasibilityExpiry: statusMenu.site.feasibilityExpiry || null, loiDate: statusMenu.site.loiDate || null, closingDate: statusMenu.site.closingDate || null,
            unsaved: false,
          }}
          pinnedIds={pinnedIds}
          can={{ status: true, dates: !!onSetDates, share: true, pin: true, rename: true, duplicate: false, delete: true }}
          actions={{
            setStatus: (id, st) => setStatus(id, st),
            setDates: (id, patch) => onSetDates?.(id, patch),
            share: (project, teamId) => doShare(statusMenu.site, teamId),
            togglePin: (project) => patchSitesPanel({ pinned: togglePinnedIds(pinnedIds, project) }),
            rename: () => startSiteRename(statusMenu.site),
            remove: (project, opts) => {
              // NEW-4 — a pinned project that gets deleted must not leave a ghost pin (the same shared store).
              if (isProjectPinned(pinnedIds, project)) patchSitesPanel({ pinned: togglePinnedIds(pinnedIds, project) });
              // Owner pick "B" (2026-12-21): unticked notes move out FIRST; ticked notes go to the Notes bin
              // with the project AFTER the delete really landed. Notes are keyed by the GROUP id.
              deleteProjectWithNotes(project.groupId || project.id, opts && opts.notes,
                async () => { const r = onDeleteSite ? await onDeleteSite(project.id) : null; return !!(r && r.ok); },
                (msg) => setErr(msg));
            },
          }}
          onClose={() => setStatusMenu(null)}
        />
        </Suspense>
      )}
    </div>
  );
}

/* NEW-1 (Silvestri zoom freeze) — kept alive behind the planner; do not re-render it while hidden (see
 * lib/hiddenRenderGate.js). Renders exactly as before the moment it is visible. */
export default memo(MapFinder, skipWhileHidden);
