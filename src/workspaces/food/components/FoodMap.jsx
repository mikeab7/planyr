/* FoodMap — a GLOBE you can pan and zoom, with your restaurants as pins; click one to log a visit.
 *
 * ⛔ GLOBE, NOT TILT (owner, 2026-12-08: "just go for the globe thing"; battery is not a concern). The map is MapLibre GL
 * with its globe projection: zoomed all the way out it is a ball with the night side of space around it, and as you zoom
 * in it flattens by itself into the ordinary street-level map (flat from about neighbourhood zoom on). It used to be a
 * flat Leaflet map, which showed a rectangle with empty bands above and below at world zoom. There is NO tilt and NO 3D
 * terrain or buildings (owner: globe only) — rotation and pitch are switched off, so north is always up. The map style,
 * the aerial tile protocol (which still swaps the provider's grey "Map data not yet available" tile for the parent tile,
 * PR 3119 / 3121) and the zoom-number conversion live in `shared/basemaps/glBasemap.js` + `aerialProtocol.js`; the locate
 * button is `shared/map/locateControlGL.js`. The Site Planner and the Site map finder are still Leaflet and untouched
 * (they need precise flat measurement).
 *
 * ZOOM NUMBERS. Every zoom constant below (MIN_PIN_ZOOM 15, FLY_TO_ZOOM 16…) is in LEAFLET zoom, the numbers the owner has
 * seen for months; MapLibre's own zoom is one lower for the same view. `leafletToGl` / `glToLeaflet` are the only
 * conversion — never write a bare "+ 1" here.
 *
 * Pins are ONE GeoJSON source drawn by MapLibre circle layers (GPU, so a couple of thousand points is cheap), with
 * data-driven radius / colour / outline. A pin on the far side of the globe is hidden by the globe itself.
 *
 * ⛔ THE ZOOMED-OUT MODEL (owner redesign, 2026-08-18, SUPERSEDING an earlier clustering attempt — read this before
 * adding anything back). The owner rejected clustering and even-spreading of the 34,000-place reference snapshot,
 * verbatim: "i dont think the idea is to show all the places at this zoom level, i also dont want to lump things together,
 * the better thing would be to show places that we have rated at a more zoomed out level." So: **no clustering, ever — one
 * pin per point, at every zoom.** Below `MIN_PIN_ZOOM` the map shows ONLY his own places (`loggedPlaces` + `manualPins` +
 * the want-to-try flags); the reference snapshot does not draw until he zooms in. His own places draw at EVERY zoom,
 * always, never hidden or merged — the one invariant this file must not break again.
 *
 * ⛔ BASEMAP. Two choices, never a gallery (`shared/basemaps/basemaps.js` is the ONE place tile sources live — never paste
 * a tile URL here; test/basemapsShared.test.js): Satellite = the aerial photo and nothing else; Hybrid = photo + roads +
 * names + state lines / city limits (owner 2026-12-05: no "Names & lines" option); BOTH also draw country lines + country names (owner 2026-12-09: "add the country lines and names back"), Satellite getting only those two. The aerial is key-less Esri World
 * Imagery (B811520's lesson: never a provider that watermarks key-less tiles). BUNDLE ISOLATION: nothing under
 * `src/workspaces/food/` may import from `src/workspaces/site-planner/`; MapLibre itself is a lazy shared chunk.
 *
 * PIN LEGIBILITY ON IMAGERY. Satellite backdrops are busy; every pin carries a white keyline (the halo that makes the
 * fill colour read over any backdrop). Fill colours are literals on purpose (a GL paint value has no CSS cascade): the
 * 1-10 rating ramp is `lib/ratingColor.js`; unrated/logged/manual/want-to-try are `COLORS` below.
 *
 * ⛔ B668193 — PINS ARE TOO SMALL TO TAP ON TOUCH. The tap target is the drawn circle, ~10-12px against a ~44px finger.
 * On a coarse pointer (touch) a tap resolves to the pin whose CENTRE is nearest the finger, within
 * `TOUCH_MIN_TAP_RADIUS` — never draw order — and the allowance only widens the invisible hit area, never the drawn pin. A
 * mouse pointer is exact (the drawn radius).
 *
 * ⛔ B681520 — ATTRIBUTION. The credit is licence-required, never deleted. `attributionControl` is off; this file renders
 * `basemapAttribution()` itself: a plain always-visible line on desktop (owner: "I'm fine with the full credit showing in
 * the bottom-right on desktop"), a small "i" toggle on a phone (`InfoGlyph`, an SVG whose ink is centred on both axes —
 * a text "i" can never be) with the panel dropping below it. The bottom belongs to the place sheet.
 *
 * ⛔ "WANT TO TRY" (B669312). A flagged-but-unvisited place draws HOLLOW (a coloured ring, no fill) so it never competes
 * with the rating ramp; it draws in the "his own places" group, outside the zoomed-out gate.
 *
 * ⛔ B651872 — FLYING TO A SEARCH RESULT. Fixed duration (a long jump — Tahiti to Texas — is a longer, still fixed one:
 * the camera lifts out to the globe and comes back down), reduced-motion respected by MapLibre itself. Re-selecting the
 * same result flies again (keyed on `flyToTarget.nonce`). The panel-aware offset puts the target in the middle of the
 * part of the map the panel does NOT cover.
 *
 * ⛔ B2046224 — PHONE CENTRING. On a phone the detail panel is a bottom sheet (or, held sideways, a right-docked card):
 * a selection lands centred in the area the sheet leaves visible, once the sheet reports its height; the first real touch
 * on the map hands control back to the user. `lib/phoneLayout.js` is the one geometry.
 *
 * ⛔ SEARCHING SHOWS ONLY THE MATCHES (owner 2026-12-31, "work like Google"). While `searchMatches` is set, every pin that is not
 * a match is left out, his own included, at every zoom; matches he has never saved draw full size even when zoomed out. The one
 * exception is the place whose card is open. An empty search box puts everything back. `lib/searchMatches.js`.
 *
 * ⛔ LOUD-FAILURE. If MapLibre cannot load, the map says "Imagery unavailable" instead of failing silently; if the vector
 * roads/names source cannot be reached the old raster road names are swapped in and "Crisp road labels unavailable" shows.
 */
import { dismissKeyboard } from "../../../shared/ui/coarsePointer.js";
import { useEffect, useRef, useState } from "react";
import { manualPinKey } from "../lib/foodStore.js";
import { colorForRating } from "../lib/ratingColor.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { Button, IconButton, SegmentedControl, SIZE } from "../../../shared/ui/controls.jsx";
import { CONTROL_H, FONT_SIZE } from "../../../shared/ui/designTokens.js";
import {
  FOOD_BASEMAP_CHOICES, SATELLITE_BASEMAP, resolveBasemapChoice, basemapAttribution, ROAD_NAMES_TILES,
} from "../../../shared/basemaps/basemaps.js";
import {
  buildFoodStyle, vectorPart, imageryPaint, leafletToGl, glToLeaflet, globeMinZoom, safeBounds,
} from "../../../shared/basemaps/glBasemap.js";
import { loadMaplibre } from "../../../shared/basemaps/loadMaplibre.js";
import { useTransientMessage } from "../lib/useTransientMessage.js";
import { createLocateControlGL } from "../../../shared/map/locateControlGL.js";
import { safeAreaInsets } from "../../../shared/ui/safeAreaInsets.js";
import { SIDE_CARD_MAX, SIDE_CARD_VW_SHARE, visibleMapBox, centringPan } from "../lib/phoneLayout.js";
import { searchPins, frameForMatches } from "../lib/searchMatches.js";
import { inBounds } from "../lib/searchProximity.js";
import { createFoodMapProbe } from "../lib/foodMapProbe.js";
import { attachPinchGlide } from "../lib/pinchGlide.js";
import {
  COLORS, PIN_SOURCE, PIN_LAYER, TAPPABLE_KINDS, EMPTY_PINS, SELECTED_ACCENT, pinLayerSpecs, createPinBuilder, resolveTap,
} from "../lib/foodPins.js";
import { experienceMatches, EXPERIENCE_COLOR } from "../lib/experiences.js";
import {
  EXP_SOURCE, EXP_LAYER, EXP_RING_IMAGE, EXP_MARK_IMAGE, experienceLayerSpec, buildExperiencePins, pinImageList, drawPinImage, drawRingImage, drawMarkImage,
} from "../lib/experiencePins.js";


const MIN_STACK_ROOM_PX = 140; // map height above the sheet below which the bottom message stack hides

// ⛔ NEW-1 (2026-10-03) — THE BASEMAP IS NO LONGER DEFINED HERE. Owner: "The map on the food module
// is horrible, we should default to the site plan module map … and a good hybrid option as an
// option." The tile sources, ceilings, opacities and credits for /food's two choices — "Site Plan"
// (the default: the SAME aerial + road-names map the Site Plan module opens on) and "Hybrid"
// (aerial + roads + place names, crisp) — live in `shared/basemaps/basemaps.js`, the one place the
// Site Plan map is defined, so a change there reaches /food automatically. Do NOT paste a tile URL
// back into this file (`test/basemapsShared.test.js` fails if you do). This module may import from
// `shared/` freely; it still may import nothing from `workspaces/site-planner/` (BUNDLE ISOLATION).
// History this replaces, kept short: CARTO street (watermarked, B811520) → Esri World_Topo_Map
// street + a satellite toggle (B632177/B634981) → both retired by this item. The crash lessons
// (B634981: never pass `subdomains: undefined`; axis order is {z}/{y}/{x}) are enforced inside the
// shared `basemapTileLayers()` and its unit test.
const BASEMAP_STORAGE_KEY = "planyr:food:basemap"; // per-user, per-device last choice (NEW-1)
// There is NO "Names & lines" switch (owner 2026-12-05, removed for good): Satellite = the photo + country lines/names only (2026-12-09),
// Hybrid = photo + roads + names + state lines/city limits.
function readStoredBasemap() {
  try { return resolveBasemapChoice(window.localStorage.getItem(BASEMAP_STORAGE_KEY)).key; }
  catch (_) { return SATELLITE_BASEMAP.key; } // storage blocked → the default, never a crash
}

// Houston, so a first-ever visit opens somewhere useful rather than on the world map.
const DEFAULT_CENTER = [29.76, -95.37];
const DEFAULT_ZOOM = 12;

// ⛔ MIN_PIN_ZOOM (corrected 2026-08-19, B623728 recurrence — read before nudging this constant again).
// Shipped at 12 first, which is STILL the whole-metro view: measured against a typical
// 1440px-wide browser window centred on Houston, z12 shows ~30 miles across (Katy toward
// Baytown, exactly the view the owner screenshotted and rejected twice) and the reference
// snapshot query already returns 13,000-22,000+ matches there — so the "only his own places
// at low zoom" rule NEVER actually engaged at the zoom people look at Houston from by default.
// Below this now-corrected value, only HIS OWN places draw; the reference snapshot doesn't.
//
// Chosen at 15, not nudged — MEASURED against Houston's own density, not guessed:
//   - Ground scale is zoom-level-intrinsic (independent of any one screen's pixel width):
//     at z12, 1 screen px covers ~33 m at this latitude; at z15, ~4 m — z15 is the first
//     zoom where a city block reads as more than a few pixels, the "neighbourhood you could
//     actually drive to and recognise" scale, not "half the metro."
//   - On a 1440px-wide window, z15 shows ~3.7 miles across — comparable to a single named
//     Houston neighbourhood (the Heights, Montrose), not several stitched together (z14, the
//     next step down, is already ~7.4 miles — multiple neighbourhoods at once).
//   - THE STRONGEST reason: at z15, even DOWNTOWN/MIDTOWN — the single densest food_places
//     cluster in the whole metro — returns only 1,251 places, comfortably under the RPC's
//     2,000 cap (measured directly against production). At z14 the same box already returns
//     2,641 — OVER the cap. So z15 is the tightest zoom where the reference snapshot is
//     GENUINELY COMPLETE everywhere in the metro, never sampled, not even in the one place
//     dense enough to matter — no proportional-share algorithm needed to be "fair" once
//     nothing is ever left out to begin with.
const MIN_PIN_ZOOM = 15;

function boundsOf(map) {
  try {
    const b = map.getBounds();
    return safeBounds({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() });
  } catch (_) { return { south: -85, north: 85, west: -180, east: 180 }; } // a view the globe cannot box: the whole world
}

// Above MIN_PIN_ZOOM so a search result reliably lands somewhere the reference snapshot
// already draws — "arrived at this one restaurant" scale, not just "past the threshold."
const FLY_TO_ZOOM = 16;

// B651872 — fixed flight times. A hop inside one metro takes the same ~1.5 s it always did; a jump of more than
// LONG_JUMP_METERS (Tahiti to Texas) is a longer, still FIXED flight: the camera lifts out to the globe and comes back
// down, which is the whole point of a globe. MapLibre skips the animation entirely for a reduced-motion setting.
const FLY_DURATION_SEC = 1.5;
const FLY_LONG_DURATION_SEC = 3;
const LONG_JUMP_METERS = 100_000;

// B668193 — the minimum tap-target RADIUS on a coarse (touch) pointer, in screen px. 22 gives a
// 44px-diameter target, the common minimum touch-target guideline, regardless of how small the
// pin itself is drawn (5-7px radius) — a hit-test allowance only, never applied to the drawn
// circle, so the map's visual density is unaffected.
const TOUCH_MIN_TAP_RADIUS = 22;

// NEW-1 (2nd owner block) — the gap between the bottom-anchored notice/search stack and whatever
// its floor is: the mobile sheet's live top edge (sheetHeightPx) or the plain viewport bottom (0).
// 14 = the global help button's own corner inset (HelpReportControl's FAB_RIGHT), so the hint stack and
// that button share one bottom edge instead of sitting 2-3px apart.
const BOTTOM_STACK_GAP = 14;

// The shared inset of every floating control in the top corners. 10 is the map library's own control margin,
// so the zoom stack (top-left, map-drawn) and the toggle (top-right, ours) share
// ONE top edge and ONE side inset instead of a 12 beside a 10.
const FLOAT_INSET = 10;
const FLOAT_GAP = 8;
const HELP_CLEARANCE = 14 + SIZE.md.height + FLOAT_GAP;
// The phone's bottom-right corner is a PAIR (owner, 2026-12-31: "2 buttons at the bottom, information and the question
// mark"): the map-credit ⓘ sits immediately left of the global help "?", same size, same border, same bottom edge.
// The "?" is drawn by the app Shell (HelpReportControl), so its inset and its pointer-driven size are mirrored here.
const CORNER_INSET = 14; // HelpReportControl's FAB_RIGHT
// ONE look for every floating message on the map (the zoom hint, the cap notice, the loading and
// imagery-unavailable statuses, the credit panel): the app's own Toast shape (md, solid, raised
// surface), the control font role, no faded fill. Position is each caller's business.
const FLOAT_NOTICE_STYLE = {
  background: "var(--surface-raised)", color: "var(--text-secondary)", border: "1px solid var(--border-default)",
  borderRadius: RADIUS.md, padding: "6px 12px", fontSize: FONT_SIZE.control, fontWeight: 600,
  boxShadow: "0 1px 2px rgba(0,0,0,0.05)", textAlign: "center", textWrap: "balance",
};

// Mirrors AppHeader.jsx's `useNarrow` pattern: a reactive `matchMedia` read, no touch/mouse
// event guessing. `pointer: coarse` is true for a touch-primary device (no hover) and false for
// a mouse/trackpad, which is the actual distinction that matters here — screen WIDTH is not (a
// touch-capable laptop is still precise; a narrow desktop window is still a mouse).
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(() => {
    try { return window.matchMedia("(pointer: coarse)").matches; } catch (_) { return false; }
  });
  useEffect(() => {
    let mq; try { mq = window.matchMedia("(pointer: coarse)"); } catch (_) { return undefined; }
    const on = () => setCoarse(mq.matches);
    on();
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on); };
  }, []);
  return coarse;
}

// The same breakpoint VisitPanel.jsx already uses for its own bottom-sheet-vs-right-rail switch
// — reused verbatim rather than picking a second number, so the whole module agrees on what
// "mobile" means (VisitPanel.jsx's own comment on this exact reasoning).
const NARROW_BREAKPOINT = "(max-width: 760px)";

function useNarrowViewport() {
  const [narrow, setNarrow] = useState(() => {
    try { return window.matchMedia(NARROW_BREAKPOINT).matches; } catch (_) { return false; }
  });
  useEffect(() => {
    let mq; try { mq = window.matchMedia(NARROW_BREAKPOINT); } catch (_) { return undefined; }
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on); };
  }, []);
  return narrow;
}

// B681520 (×2) — a hand-drawn "i" glyph whose ink is centred in its own 24x24 viewBox on BOTH
// axes, replacing the old text "i" character (see the render below for the owner's exact live
// measurement of why an italic text glyph can never be centred by nudging padding). A dot + a
// rounded stem, deliberately not a font character — nothing here depends on any font's metrics.
// MODULE-SCOPE-COMPONENTS: defined here, not inside FoodMap's render body.
function InfoGlyph({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="7.6" r="1.6" />
      <rect x="10.4" y="10.4" width="3.2" height="7.6" rx="1.6" />
    </svg>
  );
}


// Matches VisitPanel's own literal width (`position: absolute`, `width: 340`) — the pixel amount the panel-aware
// fly-to offset shifts the target by. A literal for the same reason as before: sharing it would mean importing across
// two components for one number.
const PANEL_WIDTH = 340;
// B2046224 — how long after a phone selection lands the map keeps re-centring as the bottom sheet reports its height.
const SHEET_SETTLE_MS = 1200;
// The ground a flight crosses, for the long-jump duration. Great-circle metres, plain haversine.
function metersBetween(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const FIRST_PIN_LAYER = PIN_LAYER;
// Move the camera so what is `dx, dy` pixels right / below the middle comes to the middle (the centring helpers' unit).
function panCamera(map, dx, dy) { map.panBy([dx, dy], { duration: 0 }); }
const VEC_SOURCE = "vec";
const FALLBACK_SOURCE = "labels-fallback";
const LOAD_DEADLINE_MS = 12000;

export default function FoodMap({
  places, placesCapped, placesTotalMatched, placesError, onRetryPlaces, loggedPlaces, loggedIds, manualPins,
  wishlistPlaces, wishlistManualPins, overpassPlaces,
  onSelectPlace, onSelectManualPin, pinMode, onDropPin, onViewChanged, onRequestSearchHere,
  flyToTarget, selectedKey, selectedPlaceInfo, sheetHeightPx = 0,
  // B2046224 ×4 — phone held sideways: the place card is docked down the RIGHT edge (`sidePanelPx` wide, measured
  // by the card itself), there is no bottom sheet, and every selection frames the pin in what is left beside it.
  landscape = false, sidePanelPx = 0,
  emphasisKeys = null, emphasisColor = null, listPlaces, listManualPins,
  searchMatches = null, frameTarget = null, viewBounds = null,
  // Experiences (2027-01-01): his trips / trails / rides, drawn as SQUARE symbol pins above the food dots. `showFood` false hides
  // every restaurant pin (the Lists menu's "Restaurants" switch); the place whose card is open always stays.
  experiences = null, onSelectExperience, showFood = true, markedExperienceKeys = null,
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const mlRef = useRef(null);           // the loaded maplibre module
  const pinIndexRef = useRef([]);       // the tap targets of the pins currently drawn (rebuilt on every redraw)
  const expIndexRef = useRef([]);       // the same for the experience squares
  const appliedBasemapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [tooSmall, setTooSmall] = useState(false);
  // The shared "my location" control's messages (blocked permission, no GPS, timeout, vague fix) ride the
  // one bottom message stack like every other map notice, and clear themselves.
  const [locateMsg, showLocateMsg] = useTransientMessage(6000);
  const [basemap, setBasemap] = useState(readStoredBasemap); // stale-ok: a per-device display preference nothing else writes or reads (NEW-1) — "satellite" (default) | "hybrid"
  const [basemapError, setBasemapError] = useState(false);
  // Drives the "Loading imagery…" pill so a genuinely-in-progress screen never reads as simply broken.
  const [tilesLoading, setTilesLoading] = useState(false);
  const [labelsStatus, setLabelsStatus] = useState("none"); // "none" | "loading" | "ready" | "failed" — the vector roads/labels layer
  // B681520 — the attribution credit panel's open/closed state; the CONTENT it shows is computed fresh from `basemap`.
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [hoverTip, setHoverTip] = useState(null); // { x, y, text } — a mouse hovering a pin (desktop only)
  const coarsePointer = useCoarsePointer();
  const narrowViewport = useNarrowViewport();
  // The map area's own height — so the bottom message stack can step aside when the place sheet
  // leaves too little map above it to hold a message without colliding with the top controls.
  const wrapRef = useRef(null);
  const [wrapH, setWrapH] = useState(0);
  const [wrapW, setWrapW] = useState(0);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => { setWrapH(el.clientHeight); setWrapW(el.clientWidth); });
    ro.observe(el);
    setWrapH(el.clientHeight); setWrapW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  // The bottom sheet exists only on an UPRIGHT phone; sideways it is the side card (B2046224 ×4).
  const sheetMode = narrowViewport && !landscape;
  const stackRoomPx = wrapH - (sheetMode ? sheetHeightPx : 0);
  // How much of the right edge the docked card takes (0 when none / not landscape). Before the card has
  // measured itself, its width is what its CSS will make it.
  const cardEstimate = Math.round(Math.min(SIDE_CARD_MAX, (wrapW || 0) * SIDE_CARD_VW_SHARE));
  const dockPx = landscape ? (sidePanelPx > 0 ? sidePanelPx : 0) : 0;
  // The ⓘ / "?" corner pair. With the place sheet up the "?" is not drawn, so the ⓘ takes the corner itself and rides the sheet.
  const cornerSize = coarsePointer ? CONTROL_H.touch : CONTROL_H.lg;
  const sheetUp = sheetMode && sheetHeightPx > 0;
  const creditOffset = CORNER_INSET + (sheetUp ? 0 : cornerSize + FLOAT_GAP);
  const cornerEdge = landscape ? `max(${dockPx}px, env(safe-area-inset-right, 0px))` : "0px";
  const cornerBottom = sheetUp ? `${sheetHeightPx + CORNER_INSET}px` : `calc(${CORNER_INSET}px + env(safe-area-inset-bottom, 0px))`;
  const cornerHidden = !!wrapH && stackRoomPx < MIN_STACK_ROOM_PX;
  const sidePanelRef = useRef(0);
  sidePanelRef.current = landscape ? sidePanelPx : 0;
  const cardEstimateRef = useRef(0);
  cardEstimateRef.current = cardEstimate;
  const selectedPosRef = useRef(null); // [lat, lon] of the pin drawn in the selected style (set by the marker pass)
  const sideFollowRef = useRef(null); // { until } while a landscape selection's exact centring is live
  const rotatedRef = useRef(false); // an orientation change happened since the last selection / touch
  const sheetHeightRef = useRef(0);
  sheetHeightRef.current = sheetMode ? sheetHeightPx : 0;
  const followRef = useRef(null); // { applied:number } while a phone selection's centring is live
  const flyingRef = useRef(false);
  // Latest props/state the one-time map handlers read (they are created once, so they read through refs).
  const live = useRef({});
  live.current = { pinMode, onDropPin, onViewChanged, coarsePointer, basemap, onSelectExperience };

  // ── Mount once: load MapLibre, build the globe, add the pin layers, controls and handlers. ─────────────
  useEffect(() => {
    if (!hostRef.current) return undefined;
    let cancelled = false;
    let map = null, locateCtl = null, resizeObserver = null, tapOff = null, pinchGlide = null;
    (async () => {
      let ml;
      try { ml = await loadMaplibre(); } catch (err) {
        console.error("FoodMap: the map library failed to load", err);
        if (!cancelled) setBasemapError(true);
        return;
      }
      if (cancelled || !hostRef.current) return;
      mlRef.current = ml;
      const host = hostRef.current;
      const choice = resolveBasemapChoice(live.current.basemap);
      try {
        map = new ml.Map({
          container: host,
          style: buildFoodStyle(choice, { origin: window.location.origin, dpr: window.devicePixelRatio || 1 }),
          center: [DEFAULT_CENTER[1], DEFAULT_CENTER[0]], zoom: leafletToGl(DEFAULT_ZOOM),
          minZoom: globeMinZoom(host.clientWidth, host.clientHeight), maxZoom: leafletToGl(21),
          attributionControl: false,
          // GLOBE, NOT TILT: north stays up, the camera stays level.
          dragRotate: false, pitchWithRotate: false, maxPitch: 0, touchPitch: false,
          fadeDuration: 120,
        });
      } catch (err) {
        console.error("FoodMap: the map failed to start", err);
        setBasemapError(true);
        return;
      }
      appliedBasemapRef.current = choice.key;
      try { map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation(); } catch (_) { /* older/newer API: rotation is off by dragRotate anyway */ }
      if (typeof window !== "undefined" && window.__PLANYR_E2E) window.__foodMap = createFoodMapProbe(map);
      mapRef.current = map;

      map.addControl(new ml.NavigationControl({ showCompass: false, visualizePitch: false }), "top-left");
      // The SAME locate behaviour the Site map has, top-left directly under the zoom +/− (added after it, so it stacks
      // below). Top, not bottom: on a phone the place sheet owns the bottom.
      locateCtl = createLocateControlGL(ml, map, {
        isAlive: () => !!mapRef.current,
        onNotice: (m) => showLocateMsg(m),
        onError: (m) => showLocateMsg(m),
      });
      map.addControl(locateCtl.control, "top-left");

      pinchGlide = attachPinchGlide(map); // a quick pinch glides on, and zooming out covers more the further out it is
      const report = () => {
        if (pinchGlide?.willGlide()) return; // the fingers are up but the map is about to glide: report where it stops
        setTooSmall(glToLeaflet(map.getZoom()) < MIN_PIN_ZOOM);
        live.current.onViewChanged?.(boundsOf(map));
      };
      map.on("moveend", report);

      // MapLibre prints every unhandled map error to the console. A single aerial tile that failed to load (a network blip, the
      // provider hiccuping) is routine and the pill / the hole already show it, so it is a rate-limited warning; anything else
      // (a style or source failure) stays a loud console error.
      let lastTileWarn = 0;
      map.on("error", (e) => {
        const msg = (e && e.error && e.error.message) || String(e && e.error);
        if (e && e.sourceId === "imagery") {
          if (Date.now() - lastTileWarn > 20000) { lastTileWarn = Date.now(); console.warn("FoodMap: an aerial tile failed to load —", msg); }
        } else console.error("FoodMap: map error —", msg);
      });

      // Imagery lifecycle → the "Loading imagery…" pill (clears itself the moment the map is idle, no timer).
      map.on("dataloading", (e) => { if (e.sourceId === "imagery") setTilesLoading(true); });
      map.on("idle", () => setTilesLoading(false));

      // One tap / click handler for every pin (and the drop-a-pin mode).
      const onClick = (e) => {
        const lv = live.current;
        if (lv.pinMode) { lv.onDropPin?.(e.lngLat.lat, e.lngLat.lng); return; }
        const pad = TOUCH_MIN_TAP_RADIUS;
        const hits = map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], {
          layers: [PIN_LAYER], filter: ["in", ["get", "kind"], ["literal", TAPPABLE_KINDS]],
        });
        const seen = new Set(), projected = [];
        for (const f of hits) {
          const idx = f.properties && f.properties.i;
          if (idx == null || seen.has(idx)) continue;
          seen.add(idx);
          const c = pinIndexRef.current[idx];
          if (!c || !c.onClick) continue;
          const p = map.project([c.lon, c.lat]);
          projected.push({ x: p.x, y: p.y, radius: c.radius, onClick: c.onClick });
        }
        // Experience squares take part in the SAME nearest-centre contest as the food dots, so a finger between a trail and a
        // taco stand opens whichever it is closer to.
        const expHits = map.getLayer(EXP_LAYER) ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: [EXP_LAYER], filter: ["==", ["get", "kind"], "exp"] }) : [];
        const seenExp = new Set();
        for (const f of expHits) {
          const idx = f.properties && f.properties.i;
          if (idx == null || seenExp.has(idx)) continue;
          seenExp.add(idx);
          const c = expIndexRef.current[idx];
          if (!c) continue;
          const p = map.project([c.lon, c.lat]);
          projected.push({ x: p.x, y: p.y, radius: c.radius, onClick: () => live.current.onSelectExperience?.(c.id) });
        }
        resolveTap(e.point, projected, { coarse: lv.coarsePointer, minTapRadius: TOUCH_MIN_TAP_RADIUS })?.onClick();
      };
      map.on("click", onClick);
      tapOff = () => map.off("click", onClick);

      // Desktop only: the pin's name in a small tooltip while the mouse is over it, and a pointer cursor.
      let hoverFrame = 0;
      const onMove = (e) => {
        if (live.current.coarsePointer || live.current.pinMode) return;
        cancelAnimationFrame(hoverFrame);
        hoverFrame = requestAnimationFrame(() => {
          if (!mapRef.current) return;
          const hits = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], {
            layers: [PIN_LAYER], filter: ["in", ["get", "kind"], ["literal", TAPPABLE_KINDS]],
          });
          const expTop = map.getLayer(EXP_LAYER) ? map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: [EXP_LAYER], filter: ["==", ["get", "kind"], "exp"] })[0] : null;
          const top = expTop || (hits.length ? hits[hits.length - 1] : null);
          map.getCanvas().style.cursor = top ? "pointer" : "";
          const text = top && top.properties ? (top.properties.tip || top.properties.t) : null;
          setHoverTip((prev) => (text ? { x: e.point.x, y: e.point.y, text } : prev ? null : prev));
        });
      };
      map.on("mousemove", onMove);
      map.on("mouseout", () => setHoverTip(null));
      map.on("movestart", (e) => { setHoverTip(null); if (e && e.originalEvent) dismissKeyboard(); /* a finger started dragging the map: typing is over (a fly-to has no originalEvent) */ });

      // The container's size changed (rotation, an iOS toolbar collapsing): the globe must still fit when fully zoomed out.
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          if (!mapRef.current) return;
          map.setMinZoom(globeMinZoom(host.clientWidth, host.clientHeight));
          map.resize();
        });
        resizeObserver.observe(host);
      }

      const finishLoad = () => {
        if (cancelled || !mapRef.current) return;
        map.addSource(PIN_SOURCE, { type: "geojson", data: EMPTY_PINS });
        for (const spec of pinLayerSpecs()) map.addLayer(spec);
        // Experiences: their pictures are drawn once here (a square per kind and status), then one symbol layer above the dots.
        try {
          const ratio = Math.min(3, Math.max(2, Math.ceil(window.devicePixelRatio || 1)));
          for (const im of pinImageList()) map.addImage(im.id, drawPinImage(document, { kind: im.kind, status: im.status, ratio }), { pixelRatio: ratio });
          map.addImage(EXP_RING_IMAGE, drawRingImage(document, { accent: SELECTED_ACCENT, ratio }), { pixelRatio: ratio });
          map.addImage(EXP_MARK_IMAGE, drawMarkImage(document, { color: EXPERIENCE_COLOR, ratio }), { pixelRatio: ratio });
          map.addSource(EXP_SOURCE, { type: "geojson", data: EMPTY_PINS });
          map.addLayer(experienceLayerSpec());
        } catch (err) { console.error("FoodMap: the experience pins could not be set up", err); }
        setMapReady(true);
        report();
      };
      if (map.loaded() || map.isStyleLoaded()) finishLoad(); else map.once("load", finishLoad);
    })();

    return () => {
      cancelled = true;
      tapOff?.();
      pinchGlide?.detach();
      resizeObserver?.disconnect();
      locateCtl?.destroy();
      if (typeof window !== "undefined" && window.__foodMap && window.__foodMap.gl === map) window.__foodMap = null;
      try { map?.remove(); } catch (_) { /* already gone */ }
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Basemap: Satellite (photo only) ↔ Hybrid (photo + roads + names + lines). ────────────────────────
  // The aerial layer and the pin layers stay put; only the vector roads/names are added or removed (under the pins), so
  // flipping never re-creates the photo (no flash). LOUD-FAILURE: if the vector source never answers, the old raster
  // road names are swapped in and `labelsStatus` says so.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return undefined;
    const choice = resolveBasemapChoice(basemap);
    const removeVector = () => {
      for (const l of (map.getStyle().layers || [])) if (l.source === VEC_SOURCE || l.source === FALLBACK_SOURCE) map.removeLayer(l.id);
      if (map.getSource(VEC_SOURCE)) map.removeSource(VEC_SOURCE);
      if (map.getSource(FALLBACK_SOURCE)) map.removeSource(FALLBACK_SOURCE);
    };
    let settled = false, deadline = null, off = [];
    const cleanupListeners = () => { clearTimeout(deadline); off.forEach((f) => f()); off = []; };
    try {
      removeVector();
      appliedBasemapRef.current = choice.key;
      const paint = imageryPaint(choice);
      for (const [k, v] of Object.entries(paint)) map.setPaintProperty("imagery", k, v);
      const vec = vectorPart(choice, window.location.origin);
      if (!vec) { setLabelsStatus("none"); return cleanupListeners; }
      setLabelsStatus("loading");
      map.addSource(VEC_SOURCE, vec.source);
      for (const l of vec.layers) map.addLayer(l, FIRST_PIN_LAYER);
      const engageFallback = (why) => {
        if (settled) return;
        settled = true; cleanupListeners();
        console.error("FoodMap: vector roads/labels unavailable — using the raster road names", why);
        // Satellite only ever wanted country lines + names: never swap in raster ROAD names there.
        if (!choice.vector) { try { removeVector(); } catch (_) { /* gone */ } setLabelsStatus("countries-failed"); return; }
        try {
          removeVector();
          map.addSource(FALLBACK_SOURCE, { type: "raster", tiles: [ROAD_NAMES_TILES.url.replace("{z}", "{z}")], tileSize: 256, maxzoom: ROAD_NAMES_TILES.maxNative });
          map.addLayer({ id: "labels-fallback", type: "raster", source: FALLBACK_SOURCE, paint: { "raster-opacity": ROAD_NAMES_TILES.defaultOpacity } }, FIRST_PIN_LAYER);
        } catch (e) { console.error("FoodMap: raster fallback failed too", e); }
        setLabelsStatus("failed");
      };
      const onData = (e) => { if (!settled && e.sourceId === VEC_SOURCE && e.isSourceLoaded) { settled = true; cleanupListeners(); setLabelsStatus("ready"); } };
      const onErr = (e) => { if (!settled && e.sourceId === VEC_SOURCE) engageFallback(e.error); };
      map.on("sourcedata", onData); map.on("error", onErr);
      off = [() => map.off("sourcedata", onData), () => map.off("error", onErr)];
      deadline = setTimeout(() => engageFallback(new Error("vector source timed out")), LOAD_DEADLINE_MS);
    } catch (err) {
      console.error("FoodMap: names/lines layer failed to mount", err);
      setLabelsStatus("failed");
    }
    return () => { cleanupListeners(); settled = true; };
  }, [basemap, mapReady]);

  // NEW-1 — remember the last choice (per device); a blocked/full store just means no memory.
  useEffect(() => {
    try { window.localStorage.setItem(BASEMAP_STORAGE_KEY, basemap); } catch (_) { /* no memory, no crash */ }
  }, [basemap]);

  // B2046224 — shift the camera DOWN by half of whatever sheet height is not yet compensated, so the
  // selected pin sits at the vertical centre of the visible area above the bottom sheet. Incremental
  // (`applied`) so it is safe to call from several places; a no-op off-phone, mid-flight, or once the
  // user has touched the map (followRef disarmed).
  const applySheetCentring = () => {
    applySideCentring(); // landscape: the side card's exact centring rides the same landing / late-report calls
    const map = mapRef.current; const f = followRef.current;
    if (!map || !f || flyingRef.current) return;
    // The settle window opens when the flight lands: late sheet-height reports (content measuring
    // itself) inside it still centre; a user dragging the sheet handle later does not drag the map.
    if (f.until == null) f.until = performance.now() + SHEET_SETTLE_MS;
    else if (performance.now() > f.until) { followRef.current = null; return; }
    const h = sheetHeightRef.current;
    if (!(h > 0) || h === f.applied) return;
    const delta = (h - f.applied) / 2;
    f.applied = h;
    panCamera(map, 0, delta);
  };
  useEffect(() => { applySheetCentring(); }, [sheetHeightPx, sheetMode]);

  // ── Landscape framing (B2046224 ×4) ───────────────────────────────────────────────────────────
  // The VISIBLE map is the container minus the side card (right) and the notch (left). `frameSelected`
  // moves the map so the selected pin sits at the centre of exactly that box: `exact` always (a fresh
  // selection — "centre it"), otherwise only when the pin is hidden or hugging an edge (a rotation, a
  // pin tapped on the map that the card then covered), so a pan the user made on purpose is never undone.
  const visibleBox = (map, cardPx, sheetPx) => {
    const el = map.getContainer();
    return visibleMapBox({ width: el.clientWidth, height: el.clientHeight, cardPx, sheetPx, insetLeft: safeAreaInsets().left });
  };
  const frameSelected = (exact) => {
    const map = mapRef.current;
    const pos = selectedPosRef.current;
    if (!map || !pos || flyingRef.current) return false;
    const cardPx = sidePanelRef.current;
    const sheetPx = sheetHeightRef.current;
    if (landscape ? !(cardPx > 0) : !(sheetPx > 0)) return false; // nothing covers the map yet — nothing to frame against
    const point = map.project([pos[1], pos[0]]);
    const pan = centringPan({ point, box: visibleBox(map, landscape ? cardPx : 0, landscape ? 0 : sheetPx), margin: exact ? Infinity : undefined });
    if (!pan || (Math.abs(pan.dx) < 1 && Math.abs(pan.dy) < 1)) return true;
    panCamera(map, pan.dx, pan.dy);
    return true;
  };
  const applySideCentring = () => {
    const f = sideFollowRef.current;
    if (!f || flyingRef.current) return;
    if (f.until == null) f.until = performance.now() + SHEET_SETTLE_MS;
    else if (performance.now() > f.until) { sideFollowRef.current = null; return; }
    frameSelected(true);
  };
  // An orientation change is remembered so an upright sheet also gets the pin back into view (see below).
  useEffect(() => { rotatedRef.current = true; }, [landscape]);
  useEffect(() => {
    if (!selectedKey) { rotatedRef.current = false; return undefined; }
    // Card width (landscape) or sheet height (upright, only right after a rotation) arrived / changed, or the
    // map was resized by the rotation: keep the pin in the visible part. Never fights a live flight or a touch.
    // A frame later, so the marker pass (which records where the selected pin is) has run for this selection.
    const id = requestAnimationFrame(() => {
      if (landscape) { if (sideFollowRef.current) applySideCentring(); else frameSelected(false); }
      else if (rotatedRef.current && sheetHeightPx > 0) frameSelected(false);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, landscape, sidePanelPx, sheetHeightPx, wrapW, wrapH]);
  // The first real touch/click on the map hands control back to the user for good (until the next selection).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const disarm = () => { followRef.current = null; sideFollowRef.current = null; rotatedRef.current = false; };
    host.addEventListener("pointerdown", disarm, true);
    host.addEventListener("wheel", disarm, true);
    return () => { host.removeEventListener("pointerdown", disarm, true); host.removeEventListener("wheel", disarm, true); };
  }, []);

  // Search or list result selected — fly to it, offset so it lands centred in the area the user can actually SEE
  // (the detail panel covers roughly the right third on desktop). Keyed on flyToTarget.nonce (not just lat/lon) so
  // re-selecting the SAME result twice in a row still flies. MapLibre's own `offset` option does the panel shift.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyToTarget) return;
    const targetZoom = Math.max(map.getZoom(), leafletToGl(FLY_TO_ZOOM));
    const containerWidth = map.getContainer().clientWidth;
    // Desktop: the right-rail panel covers the right side → the target lands left of centre. Phone: the panel is a bottom
    // sheet → NO horizontal shift (it would hug the left edge); the vertical correction for the sheet is applied by
    // `applySheetCentring` below once the sheet's height is known. Landscape phone: the side card's (measured, else
    // estimated) width less the notch inset, halved; `applySideCentring` makes it exact once the card has reported itself.
    const cardNow = sidePanelRef.current > 0 ? sidePanelRef.current : cardEstimateRef.current;
    const landscapeOffsetPx = Math.max(0, cardNow - safeAreaInsets().left) / 2;
    const panelOffsetPx = narrowViewport ? 0 : Math.min(PANEL_WIDTH, containerWidth * 0.8) / 2;
    const offsetX = landscape ? landscapeOffsetPx : panelOffsetPx;
    followRef.current = sheetMode ? { applied: 0 } : null;
    sideFollowRef.current = landscape ? { until: null } : null;
    rotatedRef.current = false;
    const dest = [flyToTarget.lon, flyToTarget.lat];
    const jump = metersBetween([map.getCenter().lng, map.getCenter().lat], dest);
    flyingRef.current = true;
    map.flyTo({ center: dest, zoom: targetZoom, offset: [-offsetX, 0], duration: jump > LONG_JUMP_METERS ? FLY_LONG_DURATION_SEC * 1000 : FLY_DURATION_SEC * 1000, essential: false });
    // Registered AFTER flyTo: flyTo first stops any motion in progress, and that stopped motion's own `moveend` must
    // not be mistaken for this flight landing.
    map.once("moveend", () => { flyingRef.current = false; applySheetCentring(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyToTarget?.nonce, mapReady]);

  // Search pressed (or "show nearest"): bring the matches into the part of the map nothing covers. Stays put when one is already
  // on screen at a useful zoom (`frameForMatches`).
  const frameMatches = (rows) => {
    const map = mapRef.current;
    const box = map && frameForMatches(rows, boundsOf(map));
    if (!box) return;
    const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight;
    const right = !selectedKey || sheetMode ? 0 : landscape ? sidePanelRef.current : PANEL_WIDTH;
    const pad = { top: Math.min(110, h * 0.25), left: Math.min(70, w * 0.15), right: Math.min(40 + right, w * 0.6), bottom: Math.min(110 + sheetHeightRef.current, h * 0.55) };
    followRef.current = null; sideFollowRef.current = null;
    const jump = metersBetween([map.getCenter().lng, map.getCenter().lat], [(box.west + box.east) / 2, (box.south + box.north) / 2]);
    map.fitBounds([[box.west, box.south], [box.east, box.north]], { padding: pad, maxZoom: leafletToGl(FLY_TO_ZOOM), duration: (jump > LONG_JUMP_METERS ? FLY_LONG_DURATION_SEC : FLY_DURATION_SEC) * 1000, essential: false });
  };
  useEffect(() => {
    if (!mapReady || !frameTarget || frameTarget.done) return;
    frameTarget.done = true; // once per press: coming back from the List view remounts this map and must not re-frame an old search
    frameMatches(frameTarget.rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameTarget?.nonce, mapReady]);

  // Drop-a-pin mode: the next map click reports its lat/lon (the click handler above reads `pinMode`).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return undefined;
    // Armed place mode owns the cursor over EVERYTHING it can be clicked on, pins included (index.css .food-pin-mode).
    const box = map.getContainer();
    if (pinMode) box.classList.add("food-pin-mode"); else box.classList.remove("food-pin-mode");
    return () => box.classList.remove("food-pin-mode");
  }, [pinMode, mapReady]);

  // Redraw the pins whenever the data (or the zoomed-in/out threshold) changes. Pins are map data, so a plain pan / zoom
  // with unchanged data needs nothing from here.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource(PIN_SOURCE);
    if (!src) return;
    const b = createPinBuilder({ selectedKey, emphasisKeys, emphasisColor, strokeWeight: 3 }); // every basemap is imagery, so the wide white keyline always applies
    const { addPin, addHollowPin } = b;
    const found = searchMatches ? searchPins({ query: searchMatches.query, rows: searchMatches.rows, places, overpassPlaces }) : null;
    const shown = (key) => key === selectedKey || (showFood && (!found || found.keys.has(key)));
    const ownPlace = (p) => shown(`place:${p.id}`);
    const ownPin = (p) => shown(manualPinKey(p.name, p.lat, p.lon));

    // HIS places — always drawn, at every zoom, never hidden by the threshold below, always at full size/opacity: they are
    // the point of the map. A RATED place is coloured along the 1-10 ramp so a glance shows where the good ones are; a
    // visited-but-not-yet-rated place falls back to the flat logged/manual colour.
    for (const p of loggedPlaces || []) {
      if (!ownPlace(p)) continue;
      addPin(p.lat, p.lon, colorForRating(p.avgRating) || COLORS.logged, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of manualPins || []) {
      if (!ownPin(pin)) continue;
      addPin(pin.lat, pin.lon, colorForRating(pin.avgRating) || COLORS.manual, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    // Flagged-but-unvisited places/pins — FoodApp already excludes anything also visited, so there's never a double-draw
    // here. They survive the zoomed-out gate below: a shortlist has to be visible at the zoom it's useful.
    for (const p of wishlistPlaces || []) {
      if (!ownPlace(p)) continue;
      addHollowPin(p.lat, p.lon, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of wishlistManualPins || []) {
      if (!ownPin(pin)) continue;
      addHollowPin(pin.lat, pin.lon, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    // Members of the SELECTED list that are neither visited nor flagged (App passes them only while a list is selected).
    // An unmarked place has no rating, so it keeps the neutral colour — the list shows as size + ring + label, never a recolour.
    for (const p of listPlaces || []) {
      if (!ownPlace(p)) continue;
      addPin(p.lat, p.lon, COLORS.unlogged, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of listManualPins || []) {
      if (!ownPin(pin)) continue;
      addPin(pin.lat, pin.lon, COLORS.unlogged, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    const listDrawnIds = new Set((listPlaces || []).map((p) => p.id));
    const wishDrawnIds = new Set((wishlistPlaces || []).map((p) => p.id));

    // The reference snapshot — a lookup table he reaches into once zoomed to a neighbourhood. Deliberately SMALLER and more
    // TRANSPARENT than his own places: a quieter background layer that never competes with them.
    const REFERENCE_PIN = { radius: 5, fillOpacity: 0.7 };
    if (!showFood) {
      // "Restaurants" is switched off in the Lists menu: no food pin draws (the open card's own pin is the fallback below).
    } else if (found) {
      // Matches he has never saved: full size and solid at every zoom, because they are what he asked for.
      for (const p of found.others) {
        if (loggedIds?.has(p.id) || listDrawnIds.has(p.id) || wishDrawnIds.has(p.id)) continue;
        addPin(p.lat, p.lon, COLORS.unlogged, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}` });
      }
      // His hand-dropped pins that are only on a list: normally drawn just while that list is picked.
      const listPinKeys = new Set((listManualPins || []).map((p) => manualPinKey(p.name, p.lat, p.lon)));
      for (const pin of searchMatches.rows.filter((m) => m.kind === "manual" && m.listOnly)) {
        const key = manualPinKey(pin.name, pin.lat, pin.lon);
        if (!listPinKeys.has(key)) addPin(pin.lat, pin.lon, COLORS.unlogged, pin.name, () => onSelectManualPin?.(pin), { key, own: true });
      }
    } else if (!tooSmall) {
      for (const p of places || []) {
        if (loggedIds?.has(p.id) || listDrawnIds.has(p.id)) continue;
        addPin(p.lat, p.lon, COLORS.unlogged, p.name, () => onSelectPlace?.(p), { ...REFERENCE_PIN, key: `place:${p.id}` });
      }
      for (const p of overpassPlaces || []) {
        if (loggedIds?.has(p.id) || listDrawnIds.has(p.id)) continue; // already shown from the snapshot pass, avoid a double pin
        addPin(p.lat, p.lon, COLORS.unlogged, `${p.name} (live search)`, () => onSelectPlace?.(p), { ...REFERENCE_PIN, key: `place:${p.id}` });
      }
    }

    // B651872 (×3) — the selected place still has no pin (search-selected, never visited or flagged, and the bounds-scoped
    // snapshot hasn't caught up to the new area yet): draw one directly from the coordinates FoodApp already has, so the
    // selection highlight always has something to attach to. Once the snapshot includes it, this simply stops firing.
    if (selectedKey && !b.isSelectedDrawn() && selectedPlaceInfo?.lat != null && selectedPlaceInfo?.lon != null) {
      addPin(
        selectedPlaceInfo.lat, selectedPlaceInfo.lon, COLORS.unlogged, selectedPlaceInfo.name,
        () => onSelectPlace?.({ id: selectedKey.slice("place:".length), lat: selectedPlaceInfo.lat, lon: selectedPlaceInfo.lon, name: selectedPlaceInfo.name }),
        { ...REFERENCE_PIN, key: selectedKey }
      );
    }
    const out = b.finish();
    pinIndexRef.current = out.index;
    const expSelected = typeof selectedKey === "string" && selectedKey.startsWith("exp:");
    if (!expSelected) selectedPosRef.current = out.selectedPos;
    src.setData(out.data);
    // Read-only probes for the browser harnesses (nothing in the app reads them): the key of the pin drawn SELECTED
    // ("" = none), the keys drawn in the on-list style ("" when no list is selected), and where the selected pin is.
    const host = hostRef.current;
    if (host) {
      if (!expSelected) host.dataset.selectedPin = selectedKey && out.selectedDrawn ? selectedKey : "";
      host.dataset.listEmphasis = emphasisKeys ? out.emphasised.join("\n") : "";
      if (!expSelected) {
        host.dataset.selectedLat = out.selectedPos ? String(out.selectedPos[0]) : "";
        host.dataset.selectedLon = out.selectedPos ? String(out.selectedPos[1]) : "";
      }
      host.dataset.pinCount = String(out.index.length);
    }
  }, [places, loggedPlaces, loggedIds, manualPins, wishlistPlaces, wishlistManualPins, overpassPlaces, tooSmall, mapReady, selectedKey, selectedPlaceInfo, onSelectPlace, onSelectManualPin, emphasisKeys, emphasisColor, listPlaces, listManualPins, searchMatches, showFood]);

  // The experience squares: their own source, redrawn when they (or the search, or the selection) change. While searching, only
  // the ones that line up with the search box draw, exactly like the food pins; the one whose card is open always stays.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource(EXP_SOURCE);
    if (!src) return;
    const query = searchMatches?.query || "";
    const out = buildExperiencePins(experiences || [], { selectedKey, shown: (e) => !query || experienceMatches(query, e), marked: markedExperienceKeys });
    expIndexRef.current = out.index;
    src.setData(out.data);
    const host = hostRef.current;
    if (typeof selectedKey === "string" && selectedKey.startsWith("exp:")) {
      selectedPosRef.current = out.selectedPos;
      if (host) {
        host.dataset.selectedPin = out.selectedPos ? selectedKey : "";
        host.dataset.selectedLat = out.selectedPos ? String(out.selectedPos[0]) : "";
        host.dataset.selectedLon = out.selectedPos ? String(out.selectedPos[1]) : "";
      }
    }
    if (host) {
      host.dataset.experienceCount = String(out.index.length);
      host.dataset.experienceIds = out.index.map((x) => x.id).join(" ");
      host.dataset.tripMarked = markedExperienceKeys ? out.index.map((x) => `exp:${x.id}`).filter((k) => markedExperienceKeys.has(k)).join(" ") : "";
    }
  }, [experiences, selectedKey, searchMatches, mapReady, markedExperienceKeys]);

  const showCappedNotice = showFood && !searchMatches && !tooSmall && placesCapped;
  const matchRows = searchMatches?.rows || [];
  const matchOnScreen = matchRows.some((p) => inBounds(viewBounds, p));
  const expShown = (experiences || []).length > 0;
  const hasOwnPlaces = (loggedPlaces?.length || 0) + (manualPins?.length || 0) + (wishlistPlaces?.length || 0) + (wishlistManualPins?.length || 0) > 0;

  return (
    // overflow:hidden — the bottom message stack rides `sheetHeightPx` above the map's bottom; with the
    // sheet dragged taller than the map it used to climb out over the app's toolbar (seen in the
    // B2046224 ×3 iPhone screenshots). Clipped to the map, it simply goes out of view instead.
    <div ref={wrapRef} style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden" }}>
      {/* isolation: the map's own controls (the + / − zoom stack) are confined to this box's stacking context, so they can
          never draw over the place sheet (B2046224 ×3, owner screenshot: the zoom control sat on top of the sheet's category line). */}
      {landscape && <style>{`.maplibregl-ctrl-top-left .maplibregl-ctrl{margin-left:calc(10px + env(safe-area-inset-left, 0px)) !important}`}</style>}
      <div ref={hostRef} data-testid="food-map" style={{ position: "absolute", inset: 0, isolation: "isolate", zIndex: 0 }} className="food-globe-host" />
      {hoverTip && (
        <div data-testid="food-pin-tip" role="tooltip" style={{
          position: "absolute", left: hoverTip.x, top: hoverTip.y - 14, transform: "translate(-50%, -100%)", zIndex: 400, pointerEvents: "none",
          maxWidth: 260, ...FLOAT_NOTICE_STYLE, fontWeight: 500, padding: "3px 8px",
        }}>{hoverTip.text}</div>
      )}
      {/* NEW-1 (2nd owner block, 2026-08-23) — the zoom-gate notice, the capped notice, and
          "Search live for more here" used to be split between the TOP centre (the two notices)
          and a viewport-dependent position (the button — bottom on desktop, top on mobile since
          B681520). Owner: put them "in one consistent place, not scattered between the top and
          bottom of the map." All three now anchor to ONE bottom-centre stack, closest-to-edge
          item last, `BOTTOM_STACK_GAP` apart so however many of them are showing at once never
          overlap (`showCappedNotice`/`tooSmall` are already mutually exclusive; either can
          coexist with the search button, which is independent).
          TRACKS the mobile sheet's REAL top edge, not a static guess: `sheetHeightPx` is the
          BottomSheet's own live `heightPx` (peek/half/full, mid-drag alike — see
          BottomSheet.jsx's onHeightChange and FoodApp.jsx's threading of it), so the stack sits
          exactly `BOTTOM_STACK_GAP` above wherever the sheet's top edge actually is, including
          while it's being dragged — a static offset can't do that (the sheet's own height is
          content- and drag-driven, not a fixed number). Only relevant on a narrow viewport — the
          desktop right-rail panel never covers the bottom, so `sheetHeightPx` is ignored there
          even if a stale value briefly lingers across a breakpoint flip. */}
      <div
        style={{
          position: "absolute", left: "50%", transform: "translateX(-50%)", zIndex: 500,
          bottom: (narrowViewport ? sheetHeightPx : 0) + BOTTOM_STACK_GAP,
          display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
          maxWidth: "calc(100% - 24px)", pointerEvents: "none",
          // B2046224 ×3 screenshots: with the sheet dragged near the top, the stack landed on the
          // basemap toggle. Below this much map it steps aside until the sheet comes down.
          // The opened credit panel lies where the messages do, so they also step aside while it is up.
          visibility: cornerHidden || (narrowViewport && attributionOpen) ? "hidden" : undefined,
          // A phone: centred in the room LEFT of the ⓘ / "?" pair (and, sideways, clear of the notch and the docked card), on the
          // pair's own bottom edge, so a message can never run under a button.
          ...(narrowViewport ? {
            transform: "none", maxWidth: "none", bottom: cornerBottom,
            left: `calc(${FLOAT_INSET}px + ${landscape ? "env(safe-area-inset-left, 0px)" : "0px"})`,
            right: `calc(${creditOffset + cornerSize + FLOAT_GAP}px + ${cornerEdge})`,
          } : null),
        }}
      >
        {/* B651872 (×4) — a real loading treatment instead of leaving grey unexplained; tied to the
            CURRENT tile layer's own loading state (basemap effect above), so it clears itself the
            moment tiles finish, no timer. NEW-1 (food controls): it joins the one bottom stack with
            every other map message — it was a lone top-left chip that sat on top of the zoom stack —
            and so does "Imagery unavailable" (was a top-right chip stacked under the toggle). */}
        {tilesLoading && (
          <div data-testid="food-tiles-loading" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            Loading imagery…
          </div>
        )}
        {basemapError && (
          <div data-testid="food-basemap-error" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            Imagery unavailable
          </div>
        )}
        {labelsStatus === "failed" && (
          <div data-testid="food-labels-fallback" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            Crisp road labels unavailable — showing basic labels
          </div>
        )}
        {labelsStatus === "countries-failed" && (
          <div data-testid="food-countries-failed" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            Country names unavailable
          </div>
        )}
        {locateMsg && (
          <div data-testid="food-locate-notice" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            {locateMsg}
          </div>
        )}
        {searchMatches && !selectedKey && matchRows.length > 0 && !matchOnScreen && (
          <Button variant="ghost" onClick={() => frameMatches(matchRows)} data-testid="food-search-show-nearest"
            style={{ pointerEvents: "auto", height: SIZE.md.height, padding: SIZE.md.padding }}>
            None here. Show the nearest
          </Button>
        )}
        {/* an open place card already says where he is, and on a phone this would sit on its pin */}
        {searchMatches && !selectedKey && (matchRows.length === 0 || matchOnScreen) && (
          <div data-testid="food-search-notice" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            {matchRows.length === 0 ? "No matches for" : "Only showing"} “{searchMatches.query}”
          </div>
        )}
        {!searchMatches && tooSmall && showFood && !(expShown && !hasOwnPlaces) && (
          <div data-testid="food-zoomed-out-notice" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            {hasOwnPlaces
              ? "Showing places you've been or want to try — zoom in to browse everywhere else"
              : "Zoom in to browse restaurants near you"}
          </div>
        )}
        {!tooSmall && placesError && (
          <div data-testid="food-browse-error" role="alert" style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: 8, ...FLOAT_NOTICE_STYLE }}>
            <span>{placesError} — </span>
            {onRetryPlaces && (
              <Button variant="ghost" onClick={onRetryPlaces} data-testid="food-browse-retry"
                style={{ height: SIZE.md.height, padding: SIZE.md.padding }}>Retry</Button>
            )}
          </div>
        )}
        {showCappedNotice && (
          <div data-testid="food-capped-notice" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            Showing {places.length.toLocaleString()} of {placesTotalMatched.toLocaleString()} here — zoom in for more
          </div>
        )}
        {!tooSmall && showFood && onRequestSearchHere && (
          <Button
            variant="ghost" onClick={onRequestSearchHere} data-testid="food-search-here"
            style={{ pointerEvents: "auto", height: SIZE.md.height, padding: SIZE.md.padding }}
          >
            Search live for more here
          </Button>
        )}
      </div>
      {/* The basemap switch is the SAME SegmentedControl as the toolbar's Map | List (one shape, one
          height, one active colour). It sits on the map's shared corner inset (FLOAT_INSET), the same
          top edge as the map's zoom stack on the opposite corner and the "Lists" button between them. */}
      <div style={{ position: "absolute", top: FLOAT_INSET, right: FLOAT_INSET, zIndex: 500, display: "flex", alignItems: "flex-start", gap: FLOAT_GAP, ...(landscape ? { right: dockPx ? FLOAT_INSET + dockPx : `calc(${FLOAT_INSET}px + env(safe-area-inset-right, 0px))` } : null) }}>
        <SegmentedControl
          aria-label="Basemap" data-testid="food-basemap-toggle"
          accent="var(--accent-food)" onAccent="var(--on-accent-food)"
          options={FOOD_BASEMAP_CHOICES.map((c) => ({ key: c.key, label: c.label, title: c.title, testid: `food-basemap-${c.key}` }))}
          value={basemap} onChange={setBasemap}
        />
      </div>
      {/* B681520 (×2) RECURRENCE — owner direction, verbatim: the collapse was never about
          desktop ("we can relocate it" was about the sheet, on mobile). "I'm fine with the full
          credit showing in the bottom-right on desktop... the busy-and-in-the-way complaint was
          always about mobile." Desktop has room and nothing collides there, and a fully visible
          credit is also the more conservative reading of the licence — so desktop gets a plain,
          always-visible, muted text line, never collapsed. Only a narrow (mobile) viewport keeps
          the collapsed toggle. */}
      {!narrowViewport && (
        <div
          data-testid="food-attribution-text" role="note"
          style={{
            // Clears the global help button (a 30px control on a desktop pointer, 14px from the corner) that
            // used to sit on top of the credit line.
            position: "absolute", bottom: 6, right: HELP_CLEARANCE + dockPx, zIndex: 500, maxWidth: `calc(100% - ${HELP_CLEARANCE + FLOAT_INSET + dockPx}px)`,
            color: "var(--text-secondary)", fontSize: FONT_SIZE.label, lineHeight: 1.4,
            background: "var(--surface-raised)", border: "1px solid var(--border-default)",
            borderRadius: RADIUS.sm, padding: "1px 7px",
          }}
          // Trusted, hardcoded credit HTML from the shared basemap registry — never user input, safe to render as HTML.
          dangerouslySetInnerHTML={{ __html: basemapAttribution(resolveBasemapChoice(basemap)) }}
        />
      )}
      {narrowViewport && (
        <>
          {/* The glyph is an inline SVG centred in its own viewBox, never a text "i" (a font's "i" sits off-centre on both axes). */}
          <IconButton
            size={cornerSize} onClick={() => setAttributionOpen((o) => !o)}
            aria-expanded={attributionOpen} aria-label="Map data credit" title="Map data credit"
            data-testid="food-attribution-toggle"
            style={{
              position: "absolute", zIndex: 500, right: `calc(${creditOffset}px + ${cornerEdge})`, bottom: cornerBottom,
              border: "1px solid var(--border-strong)", boxShadow: "none", fontSize: FONT_SIZE.control, visibility: cornerHidden ? "hidden" : undefined,
            }}
          >
            <InfoGlyph />
          </IconButton>
          {attributionOpen && !cornerHidden && (
            <div
              data-testid="food-attribution-panel" role="note"
              style={{
                ...FLOAT_NOTICE_STYLE,
                position: "absolute", bottom: `calc(${cornerBottom} + ${cornerSize + FLOAT_GAP}px)`, right: `calc(${CORNER_INSET}px + ${cornerEdge})`, zIndex: 501,
                maxWidth: `calc(100% - ${2 * CORNER_INSET}px - ${cornerEdge})`, fontWeight: 500, lineHeight: 1.5, textAlign: "left",
              }}
              dangerouslySetInnerHTML={{ __html: basemapAttribution(resolveBasemapChoice(basemap)) }}
            />
          )}
        </>
      )}
    </div>
  );
}
