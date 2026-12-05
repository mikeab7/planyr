/* FoodMap — pan/zoom a map, see food places as pins, click one to log a visit.
 *
 * Deliberately simple: one Leaflet map, one canvas-rendered marker layer (canvas, not SVG —
 * the snapshot query can return up to a couple thousand points, and an SVG node per pin is the
 * wrong tool at that count). Pins are colour-coded: logged vs not-yet-logged vs a manual pin,
 * per the brief's "places he has logged render differently from ones he has not."
 *
 * ⛔ THE ZOOMED-OUT MODEL (owner redesign, 2026-08-18, SUPERSEDING an earlier clustering attempt
 * — read this before adding anything back). The first pass at "the pins are unreadable at low
 * zoom" tried clustering AND spreading the 34,000-place reference snapshot evenly across the
 * viewport at every zoom. The owner rejected the whole model, not the tuning, verbatim: "i dont
 * think the idea is to show all the places at this zoom level, i also dont want to lump things
 * together, the better thing would be to show places that we have rated at a more zoomed out
 * level." So: **no clustering, ever — one pin per point, at every zoom.** And below
 * `MIN_PIN_ZOOM`, the map shows ONLY his own places (`loggedPlaces` + `manualPins`) — the
 * reference snapshot (`places`, from Overture) simply does not draw at all until he zooms in.
 * His own places are the CONTENT of this map; the 34,000-place table is a lookup he reaches
 * into once zoomed to a neighbourhood, never something to sample or spread evenly at metro
 * scale. His own places draw at EVERY zoom, always, and are never hidden or merged into
 * anything — that's the one invariant this file must not break again.
 *
 * ⛔ BASEMAP (NEW-5, revised 2026-08-18 — "i want some color on the map, its too grey"). Positron
 * (the light-grey CARTO style) delivered "muted" so thoroughly it read as a flat wash — water,
 * parks and built-up land all nearly the same tone, no way to orient at a glance. Landed on
 * CARTO's **Voyager** style instead: still the SAME free, key-less service at the SAME domain
 * (`basemaps.cartocdn.com`) and the SAME terms already vetted for Positron (see
 * https://github.com/CartoDB/basemap-styles — `rastertiles/voyager` is one of the documented
 * style values on the identical `{s}.basemaps.cartocdn.com/{style}/{z}/{x}/{y}{scale}.png`
 * endpoint), just a different `style` parameter — genuine cartographic colour (green parks,
 * blue water, warm building fill) with roads/labels still kept quiet. Checked the Site Planner's
 * own free registry again first, as instructed (`site-planner/lib/basemaps.js`, Esri/USGS) —
 * still the wrong content type: aerial PHOTOGRAPHY has no "muted" setting, it's real-world photo
 * detail, and would reintroduce the "too busy" problem in a different shape. A tile URL, not a
 * package — no new dependency.
 * ⛔ SUPERSEDED (B811520, 2026-08-27) — CARTO began watermarking these exact keyless Voyager
 * tiles ("API KEY REQUIRED", stamped across the map). Moved to Esri's `World_Topo_Map` — see the
 * `STREET_TILES` header comment below for the full reasoning, including why `World_Topo_Map` was
 * picked over `World_Street_Map` (the "quiet roads, real colour" balance this note describes is
 * what `World_Topo_Map` was chosen to preserve). The rest of this note is history — CARTO/Voyager
 * are no longer used anywhere in this file.
 *
 * ⛔ SATELLITE TOGGLE (B632177, owner, 2026-08-19: "also add an option for a satellite view"). ONE toggle,
 * two states — never a basemap gallery. Reuses the Site Planner's Esri World Imagery source
 * (`site-planner/lib/basemaps.js`'s `esri` entry — free, key-less, no account, no billing,
 * already vetted and already paid for at zero) — the URL/maxZoom/attribution are DUPLICATED
 * here rather than imported, the same reasoning as this module's own `lib/supabaseClient.js`:
 * BUNDLE ISOLATION forbids importing anything under `src/workspaces/site-planner/`, and a
 * shared edge would hoist this module's bytes onto the Site route. Esri over USGS: native to
 * z19 vs USGS's z16, so it stays sharp at the neighbourhood zoom this map already favours.
 * The two tile sources are swapped WHOLE (a fresh `L.tileLayer`, old one removed) rather than
 * `setUrl` on a shared layer — `setUrl` alone doesn't carry a new `maxZoom`/`attribution`,
 * and this way the two can never end up with one's URL and the other's ceiling.
 *
 * PIN LEGIBILITY ON IMAGERY. Satellite backdrops are dark and visually busy — rooftops, shadows,
 * pavement, tree canopy all compete with a small filled circle — where Voyager's pale, quiet
 * palette left plenty of contrast on its own. Every pin already carries a white keyline stroke
 * (the halo that makes the fill colour read against ANY backdrop); satellite mode widens it
 * (2px -> 3px) so the same 1-10 rating ramp stays legible over photo detail instead of just over
 * a street map's calm tones.
 *
 * ⛔ B634981 — THE SATELLITE TOGGLE SHIPPED CRASHING THE WHOLE MODULE, and this is the actual fix
 * (owner, with a live console stack trace, 2026-08-19: clicking Satellite threw
 * "Cannot read properties of undefined (reading 'length')" inside Leaflet's `_getSubdomain`,
 * caught by the workspace error boundary — the entire /food route blanked to an error screen).
 * ROOT CAUSE: the tile-layer options were built as `{ subdomains: source.subdomains, ... }`
 * unconditionally — for SATELLITE_TILES, which declares no `subdomains` key, that evaluates to
 * `subdomains: undefined`, and passing that EXPLICIT `undefined` clobbers Leaflet's own internal
 * default (`'abc'`) rather than leaving it alone. `_getSubdomain` reads
 * `this.options.subdomains.length` UNCONDITIONALLY on every tile request — not gated on whether
 * `{s}` appears in the URL template, contrary to what the URL alone would suggest — so the very
 * first tile threw, synchronously, inside the mount effect. Fix: `subdomains` is only added to the
 * options object AT ALL when the source actually declares one (STREET_TILES's `"abcd"`); Esri gets
 * no key, exactly as the Site Planner's own imagery layer already does it (`MapFinder.jsx` never
 * passes `subdomains` for its Esri layer either — this was the exact bug an explicit-undefined
 * introduces that an omitted key does not).
 * MIRRORED FROM THE PLANNER, PER INSTRUCTION, rather than re-derived: `maxZoom: 21` +
 * `maxNativeZoom: 19` (not a flat `maxZoom: 19`) so Leaflet upscales past Esri's native ceiling
 * instead of just refusing to zoom further; a second, faint LABELS overlay
 * (`Reference/World_Transportation`, opacity 0.4, added ONLY in satellite mode) so street names
 * still read over the photography — satellite imagery with no labels is much harder to navigate.
 * Axis order `{z}/{y}/{x}` (Y before X — Esri's convention, backwards from Leaflet's own default)
 * was already correct here; flagged in case a future edit "corrects" it back to `{z}/{x}/{y}` and
 * silently starts requesting the wrong tiles.
 * GUARDED SO A BAD TILE CONFIG CAN NEVER TAKE THE MODULE DOWN AGAIN: the tile-layer mount is
 * wrapped in try/catch; a thrown error degrades to a small "Imagery unavailable" state instead of
 * propagating into the workspace error boundary.
 *
 * ⛔ SELECTED-PIN HIGHLIGHT + PANEL-AWARE CENTRING (B634976, owner, 2026-08-19, after searching "soto" and
 * opening it: "it's not exactly clear once a spot is selected via map or search that it is
 * selected... give the selected pin its own state"). `selectedKey` (computed once in FoodApp,
 * shared verbatim with VisitList's row highlight and VisitPanel's own key) drives TWO things
 * here: (1) the matching pin draws noticeably larger, with an accent-coloured ring AND a soft
 * halo behind it — never just a bigger version of the same white-stroke look the unrated/rated
 * states already use, so it reads as a genuinely different state at a glance; (2) `flyToTarget`'s
 * pan offsets the destination so the pin lands centred in the area the user can actually SEE, not
 * the raw map element centre — `VisitPanel` covers roughly the right third once a place is
 * selected (`PANEL_WIDTH` below, matching its own literal width), so panning to the raw centre
 * can leave the pin behind the panel or crammed against its edge. Computed via
 * `map.project`/`unproject` (the standard Leaflet pixel-offset-pan pattern): shift the target
 * point right by half the panel's width before flying, so it re-centres left of true-centre by
 * exactly that much — i.e. the middle of the VISIBLE (unobstructed) region. This one flyTo path
 * is shared by search AND by list-driven selection (FoodApp's List `onSelect` now sets
 * `flyToTarget` too), so both get the same corrected centring for free.
 *
 * ⛔ B651872 (×2) — RECURRENCE: the flyTo fix above cured the STALE ORIGIN (owner-confirmed
 * live: `.leaflet-tile-container` is now `translate3d(0,0,0) scale(1)`, not the old ~-2.73e6px
 * offset) but exposed a SECOND, independent staleness underneath it — GridLayer's tile FADE-IN
 * (`_tileReady`/`_updateOpacity`, driven by ONE shared `requestAnimFrame` handle per layer,
 * `this._fadeFrame`) freezing partway, leaving tiles stuck around 30% opacity indefinitely.
 * Measured live: forcing every `.leaflet-tile`'s opacity to 1 in the console repainted the map
 * PERFECTLY — nothing else was wrong, so this is purely the fade animation's own rAF chain never
 * completing. Fix, per the owner's explicit instruction (turn the fade off rather than keep
 * patching around it): `fadeAnimation: false` on the map at construction — Leaflet's own
 * `GridLayer._tileReady` branches on `this._map._fadeAnimated`; with it false, a loaded tile is
 * marked active immediately with NO opacity dance and nothing to ever get stuck (see
 * `node_modules/leaflet/dist/leaflet-src.js`'s `_tileReady`). Deliberately NOT a
 * setTimeout/setInterval forcing opacity — that would hide a still-broken fade loop rather than
 * removing the loop.
 *
 * ⛔ B651872 (×3) — RECURRENCE: the fade fix above cured the opacity freeze (owner-confirmed live:
 * every tile opaque, `naturalWidth>0`, unchanged across polls) but a Houston→Maui search jump
 * STILL painted flat grey for several seconds after the camera landed, with two
 * `.leaflet-tile-container` levels present — a live one at a fractional scale (e.g. 0.9118, not
 * 1) and a dead one at 0 children. The owner's own hypothesis (a fractional landing zoom from a
 * bounds-fit) does NOT hold for this code path: `zoomSnap`/`zoomDelta` are Leaflet's untouched
 * defaults (1), and the zoom `flyTo` is given here is always a literal integer
 * (`Math.max(map.getZoom(), FLY_TO_ZOOM)`, never a `fitBounds`-derived fraction) — verified by
 * instrumenting a real Leaflet map (not a paraphrase) and logging every `_move`/`_setView` call
 * through the flight.
 * THE ACTUAL CAUSE, found by that same instrumentation: `map.flyTo` with no `duration` computes
 * one from real-world distance via its own van-Wijk/Nuutinen curve — measured directly:
 * ~1.6s for a same-neighbourhood hop, ~4.2s Houston→Austin, **~7.8s Houston→Maui**. For a jump
 * that long, the animation continuously sweeps through EVERY integer zoom between start and
 * destination (12 down to ~5, back up to 16), and GridLayer creates/tears down a tile level at
 * each one it passes — the "two levels, one fractional-scale, one 0-children" snapshot is not a
 * stuck state, it's a NORMAL mid-flight frame of an animation still running when it was
 * measured. Confirmed by re-running the identical flight to its true, natural end, over and
 * over (both with the tile server's realistic latency AND its jitter): it always settles to
 * exactly one level, `scale(1)`, an integer zoom — the existing hard-reset above is not flaky.
 * The bug is that the flight simply takes too long for the user to perceive as "landed" before
 * it visibly is — matching the owner's own words, "flat grey for several seconds."
 * FIX: cap `flyTo`'s duration at a fixed 1.5s (measured to match what a LOCAL jump already takes
 * naturally, so a same-neighbourhood search feels unchanged) rather than letting distance blow it
 * out to several seconds. This is not a redraw or a timer patched over the symptom — it directly
 * shortens the window the animation spends sweeping through unnecessary intermediate zoom
 * levels, so the destination's own tiles start loading sooner and the whole flight settles
 * before the user is watching for it to. Verified via the same instrumented harness: capped,
 * Houston→Maui and the short Uchi→Uchiko-style hop both land in ~1.5s wall-clock, every time,
 * clean (single level, `scale(1)`, integer zoom) — see the session's `.scratch-repro/` notes.
 * SELECTED PIN: also checked, per the owner's explicit ask, whether the searched/selected place's
 * OWN pin renders once landed — it does not, until FoodApp's places-in-bounds snapshot (fetched
 * only on 'moveend', per the "reference snapshot is bounds-scoped, his own places are always
 * drawn" architecture below) refetches for the new area, IF the place is unvisited/unflagged (so
 * it isn't in `loggedPlaces`/`manualPins`/`wishlistPlaces`, none of which are bounds-gated). The
 * duration cap makes 'moveend' — and so that refetch — fire far sooner, but there's still a real
 * network round-trip in between. Rather than leave that gap, `selectedPlaceInfo` (FoodApp) now
 * carries the selected place's own lat/lon/name through, and this file draws ONE fallback pin
 * for it whenever `selectedKey` isn't already covered by one of the always-drawn sets — so the
 * selected pin is never simply absent, regardless of the refetch's timing.
 *
 * ⛔ B651872 (×4) — THE OWNER MEASURED WHY: THE FLIGHT ITSELF FETCHES TILES AT EVERY ZOOM LEVEL
 * IT PASSES THROUGH, AND RETINA TILES COST 2-5x MORE THAN THEY'RE WORTH HERE. His own live
 * capture during a Houston→Maui jump showed tile REQUESTS at zoom 5 mid-flight
 * (`World_Imagery/MapServer/tile/5/12/6`) before the camera ever reached zoom 16 — the (×3)
 * duration cap made that sweep FASTER, it never stopped it, so a long jump was still fetching a
 * full screen of tiles at a dozen zoom levels it was only going to look at for a few hundred ms,
 * all competing with the DESTINATION tiles for the same ~6 connections. Separately measured:
 * `@2x` retina tiles average 45.7 KB / 129 ms median vs 21.4 KB / 23 ms for `1x`, cold — 2.1x the
 * bytes and ~5.6x the latency for a screen that, at a fractional landing zoom, gets resampled by
 * the compositor anyway (upgraded to always land on an integer zoom below, so that waste is gone
 * too). FIX, three parts:
 *   1. **Stop sweeping through intermediate zooms on a long jump.** `LONG_JUMP_METERS` gates a
 *      DIRECT `map.setView(dest, zoom, {animate:false})` instead of `flyTo` once the real-world
 *      distance crosses the threshold — no animation at all, so the destination's own tiles are
 *      the FIRST thing requested, not the last. Threshold measured, not guessed: reimplementing
 *      flyTo's own van-Wijk/Nuutinen curve and finding the MINIMUM zoom each jump sweeps down to
 *      (`.scratch-repro/measure-zoom-depth.html` this session) — Katy (~48km, same metro) only
 *      dips to z11.7 from z12, negligible; Austin (~235km) dips to z9.6; Maui (~6128km) dips to
 *      z5, matching the owner's own live capture exactly. 100km sits cleanly between "same-metro,
 *      basically a plain pan" and "genuinely sweeps multiple zoom levels." A short jump keeps the
 *      existing capped `flyTo` (still worth having — it looks better and the sweep is negligible
 *      there).
 *   2. **1x tiles on a narrow viewport, for the street basemap only.** Retina URL substitution
 *      (`{r}` → `@2x`) is unconditional in Leaflet whenever `Browser.retina` is true — every
 *      iPhone — regardless of any `detectRetina` option, confirmed from `TileLayer.getTileUrl`'s
 *      own source. `STREET_TILES.url1x` drops the `{r}` token entirely on
 *      `useNarrowViewport()`(same breakpoint `VisitPanel.jsx` already uses). Esri's satellite
 *      layer never had a `{r}` token to begin with — this waste was street-basemap-only.
 *      **Not independently visually verified against real CARTO tiles here** — this sandbox's
 *      egress proxy blocks the real tile hosts outright, so there's no way to fetch-and-diff a
 *      real @2x vs 1x tile; flagged honestly rather than claimed proven, per the owner's own
 *      "measure before deciding" instruction.
 *      ⛔ MOOT since B811520 (2026-08-27) — the street basemap moved to Esri, whose tile URLs
 *      have no `{r}` retina token at all (same as satellite already had none), so there is no
 *      retina-byte question left to solve here. History only.
 *   3. **A real loading treatment instead of silent grey.** "Keep the previous tiles" doesn't
 *      apply to a jump to a genuinely different place — there's nothing relevant to keep. Instead:
 *      a small "Loading imagery…" pill tied to the CURRENT tile layer's own `loading`/`load`
 *      events, so grey reads as "in progress," not "broken."
 * ALSO: nothing in this file previously told Leaflet when its CONTAINER's own size changed
 * outside of a flyTo/setView (the only `invalidateSize()` calls lived inside that one effect) —
 * a device rotation or an iOS Safari dynamic-toolbar resize between those moments would leave
 * Leaflet's cached size stale with nothing to correct it. A `ResizeObserver` on the host div now
 * calls `invalidateSize()` the INSTANT the container's real size changes, never on a timer —
 * closes that whole class regardless of what triggers it. **Investigated but could NOT reproduce
 * the reported "clean horizontal grey band, tiles below" specifically from the bottom sheet
 * mounting**: `BottomSheet.jsx` renders `position:fixed`, which Flexbox does not allocate space
 * for, so it cannot resize `FoodMap`'s own container by CSS mechanics alone — confirmed by
 * instrumenting the real `FoodMap/VisitPanel` pair at iPhone width through the exact sequence
 * (map mounts alone → sheet mounts later → snap settles): Leaflet's own `_size` and the
 * container's real `getBoundingClientRect()` stayed IDENTICAL throughout, every sample. Saying so
 * plainly rather than claiming a fix for a mechanism that didn't reproduce — the tile-loading
 * fixes above are the better-evidenced explanation for a partially-painted screen (an iPhone on
 * cellular is exactly where the retina + intermediate-zoom cost bites hardest), and the
 * ResizeObserver hardening is shipped anyway because it is correct regardless of which mechanism
 * is real, and because the owner's own checklist named it an acceptable tool.
 *
 * ⛔ B668193 — CANVAS PINS ARE TOO SMALL TO TAP ON TOUCH (owner report, live DOM measurement:
 * canvas-rendered markers, zero `.leaflet-interactive`/`.leaflet-marker-icon` DOM nodes, so the
 * tap target is exactly the drawn circle radius — ~10-12px against a ~44px finger). Leaflet's own
 * canvas hit-test (`Canvas._onClick`) resolves overlaps by DRAW ORDER (last-added/topmost wins),
 * never by proximity — measured directly against a local repro (`_fireDOMEvent`'s `canvasTargets`
 * filtering) — so simply raising the renderer's `tolerance` option would make the WRONG pin win
 * in a dense cluster more often, not less. Fix: on a coarse pointer (`pointer: coarse`, i.e.
 * touch/no-hover — desktop mice are untouched, so PRECISION THERE IS BYTE-IDENTICAL), skip
 * attaching a `click` listener to each circleMarker (confirmed via the same repro: an
 * `interactive:true` canvas layer with NO listener does not consume the click — `map`'s own
 * `click` event still fires normally) and resolve the tap centrally instead: every pin drawn this
 * pass is recorded in `pinIndexRef` with its real screen radius, and ONE `map.on('click', …)`
 * handler picks whichever candidate's centre is CLOSEST to the tap point, among those within
 * `TOUCH_MIN_TAP_RADIUS` — genuine nearest-centre resolution, not draw-order. `TOUCH_MIN_TAP_RADIUS`
 * only WIDENS the invisible hit area; it never touches a pin's drawn radius, so density on screen
 * is untouched (satisfies "must not turn to mush").
 *
 * ⛔ B681520 — ATTRIBUTION WAS PAINTING THROUGH THE SHEET (owner screenshot: the "Leaflet | ©
 * OpenStreetMap contributors © CARTO" strip sat on top of the detail sheet's score tiles).
 * Leaflet auto-creates a bottom-right attribution control unless `attributionControl:false` is
 * passed — that control's own z-index was never coordinated with `BottomSheet.jsx`'s (`zIndex:
 * 700`), so it painted over the sheet content. THE LICENCE REQUIREMENT IS NOT NEGOTIABLE — OSM
 * data is ODbL-licensed and CARTO's/Esri's tile terms both require visible attribution, so this
 * is never simply deleted. Fix: `attributionControl:false` at construction, replaced with this
 * file's OWN React-rendered control — a collapsed circular "i" affordance (the standard pattern
 * every commercial map uses) that expands the CURRENT basemap's real credit text (still sourced
 * from `STREET_TILES.attribution`/`SATELLITE_TILES.attribution`, never re-typed) into the map
 * area on tap. Owner amendment, verbatim, after seeing the first pass just shrink it in place at
 * the bottom-right corner: "we can relocate it then because it's kinda getting in the way of the
 * stuff that's at the bottom" — the bottom is the sheet's territory now, permanently, so the
 * control moved to the TOP-right, tucked directly under the Satellite/Street toggle, where
 * nothing else on this screen competes. Dropping Leaflet's own "Leaflet |" prefix falls out for
 * free — that text was Leaflet's own control's default `prefix` option, never anything this file
 * wrote; building a plain React element instead never had a prefix to drop.
 * SAME SWEEP, THE "SEARCH LIVE FOR MORE HERE" PILL: bottom-centre, same collision risk with the
 * sheet at every snap point on a phone. Rather than track the sheet's own live height (a moving
 * target, and the exact kind of continuous-position-syncing this repo's VIEWPORT-STABLE rule
 * warns against reaching for when a static placement solves it just as well), it moves to a
 * fixed TOP position on `useNarrowViewport()`, comfortably inside the space `BottomSheet.jsx`'s
 * own `TOP_INSET` already guarantees stays clear of the sheet at every snap including "full" —
 * desktop (a right-rail panel, never covering the bottom) is untouched.
 * ⛔ SUPERSEDED by NEW-1 (2nd owner block, 2026-08-23) below — the pill moved back to the bottom,
 * consolidated with the two zoom/capped notices, and now DOES track the sheet's live height.
 * VIEWPORT-STABLE's "prefer static when it solves it just as well" still holds in general; it
 * just no longer applies here, because a BOTTOM placement genuinely can't be statically clear of
 * a sheet whose own height is content- and drag-driven — unlike the TOP placement above, which
 * had an actual static guarantee (`TOP_INSET`) to lean on.
 *
 * ⛔ B681520 (×2) — RECURRENCE, two owner corrections. (1) SCOPE: "I'm fine with the full credit
 * showing in the bottom-right on desktop... the busy-and-in-the-way complaint was always about
 * mobile. He also said the icon does not have to be an 'i' at all." The collapse-to-a-toggle
 * pattern above was applied to EVERY viewport width; it should only ever have applied to mobile,
 * where the bottom sheet actually crowds the screen — desktop has room, nothing collides there,
 * and a fully visible credit is also the more conservative reading of the licence. Fix: desktop
 * (`!narrowViewport`) now renders a plain, small, muted, ALWAYS-VISIBLE text line bottom-right —
 * never collapsed; only mobile keeps the collapsed toggle+panel, moved from a fixed top offset to
 * `ATTRIBUTION_TOGGLE_TOP`/`ATTRIBUTION_TOGGLE_SIZE` (see below). (2) THE ICON WAS VISUALLY
 * BROKEN — owner's own live DOM measurement of the shipped build (not a report he was relaying):
 * 28x28, flex-centred, a literal `fontStyle: "italic"` "i" character. Off-centre on BOTH axes BY
 * CONSTRUCTION: horizontally, an italic lowercase "i" leans its ink right of its own glyph advance
 * width, so centring the character's BOX does not centre what the eye sees; vertically, flex
 * centring centres the LINE BOX, which reserves descender space a no-descender glyph like "i"
 * never uses, so the ink sits high. Neither is fixable by nudging padding — both are properties of
 * the CHARACTER, not the button. Fix: `InfoGlyph` (below) — a plain inline SVG (a centred dot +
 * rounded stem, not a font character) whose ink is centred in its own viewBox on both axes, so
 * centring the SVG element genuinely centres what renders. Also brought the box itself up to the
 * 44x44 minimum touch target this module already adopted elsewhere (`TOUCH_MIN_TAP_RADIUS`,
 * B668193) — the old 28x28 was below it.
 *
 * ⛔ "WANT TO TRY" (B669312, owner chat block, 2026-08-22: "flag places he has not been to yet, so
 * the map doubles as a shortlist"). A flagged-but-unvisited place/pin draws HOLLOW (a coloured
 * ring, no fill — see `addHollowPin` and `COLORS.wishlist`) rather than the filled dot every
 * visited/rated state uses, so it never competes with the 1-10 rating ramp for meaning. Drawn in
 * the SAME "his own places" section as `loggedPlaces`/`manualPins` — outside the `tooSmall` gate —
 * so a shortlist stays visible at the zoom it's actually useful for; FoodApp excludes anything
 * already visited before it ever reaches this file, so "flagged and visited" never renders twice.
 */
import { useEffect, useRef, useState } from "react";
import { manualPinKey } from "../lib/foodStore.js";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { colorForRating } from "../lib/ratingColor.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { Button, IconButton, SegmentedControl, SIZE } from "../../../shared/ui/controls.jsx";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { FREE_ZOOM_OPTIONS, attachFreeWheelZoom } from "../../../shared/map/freePinchZoom.js";
import {
  SATELLITE_BASEMAP, VECTOR_SOURCE, FOOD_BASEMAP_CHOICES, resolveBasemapChoice, basemapTileLayers, basemapAttribution, IMAGERY_GRADE,
} from "../../../shared/basemaps/basemaps.js";
import { addVectorLabels } from "../../../shared/basemaps/vectorLabelLayer.js";
import { withPlaceholderFallback } from "../../../shared/basemaps/placeholderFallback.js";
import { useTransientMessage } from "../lib/useTransientMessage.js";
import { addLocateControl } from "../../../shared/map/locateControl.js";
import { safeAreaInsets } from "../../../shared/ui/safeAreaInsets.js";
import { SIDE_CARD_MAX, SIDE_CARD_VW_SHARE, visibleMapBox, centringPan } from "../lib/phoneLayout.js";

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
// "Names & lines" (state names, city names, state lines, city limits) — its own per-device switch, ON by
// default, independent of the basemap choice: it draws over the plain Satellite photo AND over Hybrid.
const BORDERS_STORAGE_KEY = "planyr:food:borders";
function readStoredBorders() {
  try { return window.localStorage.getItem(BORDERS_STORAGE_KEY) !== "off"; } catch (_) { return true; }
}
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

// Literal (not theme tokens) DELIBERATELY: these are Leaflet canvas-renderer fill/stroke
// values, not CSS applied to a DOM element — a canvas 2D context has no cascade to resolve
// var(--x) against, so a token here would just paint as the literal string "var(--accent)".
// Same reasoning as the Notes toolbar's content palette (see its header). `logged`/`manual` are
// the FALLBACK for a place he's visited but not yet rated — a RATED place uses colorForRating's
// 1-10 ramp instead (see lib/ratingColor.js), so "the colour means something" rather than being
// decoration (owner redesign, 2026-08-18).
const COLORS = {
  unlogged: "#8a8f98",
  logged: "#1D9E75",
  manual: "#E2572B",
  // "Want to try" (B669312) — a cool blue, deliberately outside the warm cream->deep-red-brown
  // 1-10 rating ramp (lib/ratingColor.js) and distinct from manual's warm orange, so a hollow
  // wishlist ring can never be mistaken for a rated step. Drawn HOLLOW (see addHollowPin below),
  // never filled — visited places keep the rating ramp untouched (owner: "do not touch that
  // scale"); a flagged-and-visited place never gets this treatment at all (FoodApp already
  // excludes it from wishlistPlaces/wishlistManualPins).
  wishlist: "#3B7DDE",
};

// Matches VisitPanel's own literal width (`position: absolute`, `width: 340`) — the pixel
// amount the panel-aware fly-to offset shifts the pan by. Duplicated as a literal for the same
// canvas/no-cascade reason as COLORS above, and because sharing it would mean importing across
// two components for one number — not worth a new shared-constants module for this module's size.
const PANEL_WIDTH = 340;
// B2046224 — how long after a phone selection lands the map keeps re-centring as the bottom sheet reports its height.
const SHEET_SETTLE_MS = 1200;
// --accent-food, literal for the same canvas reason as COLORS — ties the selected pin's ring
// and halo to the panel's own accent dot (VisitPanel.jsx), "the eye connects them."
const SELECTED_ACCENT = "#BE3B22";
// NEW-1 / B2088288 — a selected restaurant list: members grow by LIST_GROW, his other saved pins shrink by
// LIST_SHRINK ("one size down"); the ring + name label carry the list colour (data, passed in as `emphasisColor`).
const LIST_GROW = 3;
const LIST_SHRINK = 2;

function boundsOf(map) {
  const b = map.getBounds();
  return { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() };
}

// Above MIN_PIN_ZOOM so a search result reliably lands somewhere the reference snapshot
// already draws — "arrived at this one restaurant" scale, not just "past the threshold."
const FLY_TO_ZOOM = 16;

// B651872 (×3) — fixed flyTo duration, MEASURED to match what a same-neighbourhood jump already
// takes naturally (Leaflet's own distance-based formula gives ~1.6s there) so a local search
// feels unchanged; a cross-metro/city/country jump would otherwise balloon to several seconds
// (measured: ~4.2s Houston->Austin, ~7.8s Houston->Maui) while the animation sweeps through
// every intermediate integer zoom level along the way. See the header comment for the full trace.
const FLY_DURATION_SEC = 1.5;

// B651872 (×4) — real-world distance (metres) beyond which a search-select jump goes straight to
// the destination (map.setView, no animation) instead of flyTo. MEASURED, not guessed: reimplementing
// flyTo's own zoom curve and finding the minimum zoom each jump sweeps down to
// (.scratch-repro/measure-zoom-depth.html) — same-metro (~48km) only dips ~0.3 zoom levels,
// negligible; 235km+ dips 2+ levels and keeps growing. 100km sits cleanly between the two.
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

// B681520 (×2) — the mobile attribution toggle's own touch target (see the render below for why
// 44 rather than the old 28): a real circle, not just a hit-test allowance like
// TOUCH_MIN_TAP_RADIUS above (that one widens invisible canvas hit-testing without changing what's
// drawn; this button IS the drawn thing, so its box itself is 44x44).
// NEW-1 (food controls) — the info button is now the shared IconButton at the app's standalone-control
// size (SIZE.md, 30) like every other floating map control; its 44px touch target comes from the
// primitive's own `tap-target` hit area, not from a bigger drawn box (a drawn 44 circle was the one
// control on this screen that matched nothing beside it).
const ATTRIBUTION_TOGGLE_SIZE = SIZE.md.height;
// The shared inset of every floating control in the top corners. 10 is Leaflet's own control margin,
// so the zoom stack (top-left, Leaflet-drawn) and the toggle / info button (top-right, ours) share
// ONE top edge and ONE side inset instead of a 12 beside a 10.
const FLOAT_INSET = 10;
const FLOAT_GAP = 8;
const HELP_CLEARANCE = 14 + SIZE.md.height + FLOAT_GAP;
// The credit button shares the basemap toggle's top edge (they are one flex row); the credit PANEL it
// opens drops just below that row — never the bottom edge.
const ATTRIBUTION_TOGGLE_TOP = FLOAT_INSET;
// ONE look for every floating message on the map (the zoom hint, the cap notice, the loading and
// imagery-unavailable statuses, the credit panel): the app's own Toast shape (md, solid, raised
// surface), the control font role, no faded fill. Position is each caller's business.
const FLOAT_NOTICE_STYLE = {
  background: "var(--surface-raised)", color: "var(--text-secondary)", border: "1px solid var(--border-default)",
  borderRadius: RADIUS.md, padding: "6px 12px", fontSize: FONT_SIZE.control, fontWeight: 600,
  boxShadow: "0 1px 2px rgba(0,0,0,0.05)", textAlign: "center",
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
function InfoGlyph({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="12" cy="7.6" r="1.6" />
      <rect x="10.4" y="10.4" width="3.2" height="7.6" rx="1.6" />
    </svg>
  );
}

export default function FoodMap({
  places, placesCapped, placesTotalMatched, placesError, onRetryPlaces, loggedPlaces, loggedIds, manualPins,
  wishlistPlaces, wishlistManualPins, overpassPlaces,
  onSelectPlace, onSelectManualPin, pinMode, onDropPin, onViewChanged, onRequestSearchHere,
  flyToTarget, selectedKey, selectedPlaceInfo, sheetHeightPx = 0,
  // B2046224 ×4 — phone held sideways: the place card is docked down the RIGHT edge (`sidePanelPx` wide, measured
  // by the card itself), there is no bottom sheet, and every selection frames the pin in what is left beside it.
  landscape = false, sidePanelPx = 0,
  emphasisKeys = null, emphasisColor = null, listPlaces, listManualPins,
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const labelsLayerRef = useRef(null);
  // B668193 — every currently-drawn pin's {lat, lon, radius, onClick}, rebuilt on every marker
  // redraw pass; consumed only by the coarse-pointer click resolver below (a plain ref because a
  // click is read at event time, not something the resolver effect needs to re-subscribe over).
  const pinIndexRef = useRef([]);
  const [tooSmall, setTooSmall] = useState(false);
  // The shared "my location" control's messages (blocked permission, no GPS, timeout, vague fix) ride the
  // one bottom message stack like every other map notice, and clear themselves.
  const [locateMsg, showLocateMsg] = useTransientMessage(6000);
  const [basemap, setBasemap] = useState(readStoredBasemap); // stale-ok: a per-device display preference nothing else writes or reads (NEW-1) — "hybrid" (default) | "satellite"
  const [bordersOn, setBordersOn] = useState(readStoredBorders); // stale-ok: per-device display preference, same as `basemap`
  const [basemapError, setBasemapError] = useState(false);
  // B651872 (×4) — tied to the CURRENT tile layer's own 'loading'/'load' events (basemap effect
  // below); drives the "Loading imagery…" pill so a genuinely-in-progress screen never reads as
  // simply broken.
  const [tilesLoading, setTilesLoading] = useState(false);
  const [labelsStatus, setLabelsStatus] = useState("none"); // "none" | "loading" | "ready" | "failed" — the vector roads/labels layer (B2018608)
  // B681520 — the attribution credit panel's open/closed state; the CONTENT it shows is computed
  // fresh from `basemap` on every render, so leaving it open across a basemap toggle just shows
  // the newly-current credit, never a stale one.
  const [attributionOpen, setAttributionOpen] = useState(false);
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
  const sidePanelRef = useRef(0);
  sidePanelRef.current = landscape ? sidePanelPx : 0;
  const cardEstimateRef = useRef(0);
  cardEstimateRef.current = cardEstimate;
  const selectedPosRef = useRef(null); // [lat, lon] of the pin drawn in the selected style (set by the marker pass)
  const sideFollowRef = useRef(null); // { until } while a landscape selection's exact centring is live
  const rotatedRef = useRef(false); // an orientation change happened since the last selection / touch
  // B2046224 — phone centring. On a narrow viewport the detail panel is a BOTTOM SHEET, not the
  // desktop right rail, so a selection must land centred in the area ABOVE the sheet (horizontally
  // centred, vertically centred in what the sheet leaves visible) — the old right-rail shift pushed a
  // phone's pin to the left edge. The sheet's height is only known a beat after the selection (it
  // measures itself), and a flight is still running by then, so the vertical correction is applied
  // once the flight settles / the height arrives: `followRef` holds {applied: the sheet height already
  // compensated} and is disarmed by the first real touch on the map, so it can never fight a pan.
  const sheetHeightRef = useRef(0);
  sheetHeightRef.current = sheetMode ? sheetHeightPx : 0;
  const followRef = useRef(null); // { applied:number } while a phone selection's centring is live
  const flyingRef = useRef(false);

  // Mount once. The tile layer itself is NOT created here — see the basemap effect below —
  // so toggling satellite never tears down/recreates the map, the marker layer or its handlers.
  useEffect(() => {
    if (!hostRef.current || mapRef.current) return undefined;
    // B651872 (×2) — fadeAnimation:false, see the header comment: Leaflet's own tile fade-in was
    // freezing partway after a search-select flyTo, and the owner's explicit direction was to
    // remove the animation rather than patch around a still-broken fade loop.
    // B681520 — attributionControl:false: Leaflet's own default control is replaced below (this
    // file's React-rendered credit affordance), see the header comment.
    // B651872 (×5) — trackResize:false. Leaflet's OWN default (`trackResize:true`) independently
    // binds `window`'s 'resize' event straight to `this.invalidateSize({debounceMoveend:true})` —
    // no `pan:false`, and no way to pass it one. REPRODUCED live: with the mount effect's
    // ResizeObserver already fixed to `pan:false` below, the grey band still appeared, because
    // Leaflet's own untouched window-resize handler ran too and re-applied the bad half-delta pan.
    // trackResize's job is now fully superseded by that ResizeObserver, which watches the actual
    // host container (not just `window`) and calls invalidateSize with the correct `pan:false` for
    // this always-top-anchored layout — see its comment for the full mechanism and measurement.
    const map = L.map(hostRef.current, {
      center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, zoomControl: true, fadeAnimation: false, attributionControl: false,
      trackResize: false, ...FREE_ZOOM_OPTIONS,
    });
    const detachFreeWheel = attachFreeWheelZoom(L, map); // NEW-1
    if (typeof window !== "undefined" && window.__PLANYR_E2E) window.__foodMap = map;
    const canvasRenderer = L.canvas();
    layerRef.current = L.layerGroup([], { renderer: canvasRenderer }).addTo(map);
    mapRef.current = map;
    // The SAME locate control the Site map uses (src/shared/map/locateControl.js), top-left directly under the
    // zoom +/− (added after it, so Leaflet stacks it below). Top, not bottom: on a phone the place sheet owns the bottom.
    const locateCtl = addLocateControl(L, map, {
      position: "topleft",
      isAlive: () => !!mapRef.current,
      onNotice: (m) => showLocateMsg(m),
      onError: (m) => showLocateMsg(m),
    });

    const report = () => {
      setTooSmall(map.getZoom() < MIN_PIN_ZOOM);
      onViewChanged?.(boundsOf(map));
    };
    map.on("moveend", report);
    report();

    // B651872 (×5) — nothing else in this file ever tells Leaflet the CONTAINER's own size
    // changed outside of the flyTo/setView effect below (a search-select). A device rotation or
    // an iOS Safari dynamic-toolbar resize at any OTHER moment would leave Leaflet's cached size
    // stale with nothing to correct it. Call invalidateSize the INSTANT the container's real size
    // changes, not on a timer.
    // `pan: false` — REPRODUCED live (real Playwright `devices['iPhone 14 Pro']` context, real
    // dev build, real `100dvh` CSS): growing the real viewport height by 120px (simulating
    // Safari's chrome collapsing, or a rotation — index.css:379's `100dvh` genuinely resizes
    // `#root`, and this host's own real `getBoundingClientRect().top` never moved, confirmed
    // 122->122) left `.leaflet-map-pane`'s transform at `translate(0, 60px)` afterward — Leaflet's
    // DEFAULT `invalidateSize` pans by HALF the size delta (`oldCenter.subtract(newCenter)`,
    // `leaflet-src.js`'s own `invalidateSize`), which assumes the resize is symmetric around the
    // container's centre. This app's layout never is: the fixed-height `AppHeader` sits above a
    // `flex:1, minHeight:0` map host, so the host's top-left edge is permanently anchored and only
    // its BOTTOM edge moves — exactly what a `100dvh` change or a rotation does here. The
    // half-delta pan shifts already-rendered tiles inside a container whose own top edge never
    // moved, which is the "clean horizontal line, grey on top" the owner described: the pane's new
    // top lands inside the container with nothing painted above it. `pan: false` leaves the pane
    // exactly where it is — correct for a top-anchored container — and lets GridLayer's own
    // moveend/resize handling fill in the newly-revealed area with real tiles, same as any other
    // pan-free resize. See `.scratch-repro/verify-grey-band-real.mjs` for the full repro/measurement.
    let resizeObserver;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => map.invalidateSize({ animate: false, pan: false }));
      resizeObserver.observe(hostRef.current);
    }

    return () => { resizeObserver?.disconnect(); locateCtl.destroy(); detachFreeWheel(); if (window.__foodMap === map) window.__foodMap = null; map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap tile layer — swapped whole on toggle (see header comment for why not `setUrl`).
  // React runs this effect's cleanup (removing the PREVIOUS tile layer) before re-running the
  // body on a `basemap` change, so there is never a moment with two tile layers stacked.
  //
  // ⛔ B634981 — WRAPPED IN TRY/CATCH ON PURPOSE. A bad tile-layer config (this file's own crash,
  // see the header comment) must degrade to "Imagery unavailable" rather than throwing out of a
  // useEffect and taking the whole module down through the workspace error boundary — a basemap
  // toggle is never worth losing the map, the pins, and every other feature on this route.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const choice = resolveBasemapChoice(basemap);
    const specs = basemapTileLayers(choice, { dpr: window.devicePixelRatio || 1 });
    const layers = [];
    let onLoading, onLoad, loadingLayer;
    const markGap = () => map.getContainer().classList.add(IMAGERY_GRADE.containerClass);
    try {
      // The raster side is the IMAGERY only (NEW-1/B2018608): no `subdomains` key (B634981), high
      // density on a dpr>1 screen, tone-graded via the layer's className. Roads and labels are the
      // shared VECTOR layer below — its own pane sits above the tile pane and under the pins.
      specs.forEach((spec, i) => {
        const layer = withPlaceholderFallback(L.tileLayer(spec.url, spec.opts)).addTo(map); // never show the provider's "Map data not yet available" tile
        layers.push(layer);
        if (i === 0) {
          layer.bringToBack(); // stays under the marker layer regardless of add order
          // Seam fix (NEW-1): dark gap colour behind the aerial, added once a real tile has painted.
          layer.once("tileload", markGap);
          tileLayerRef.current = layer;
          // B651872 (×4) — the loading pill tracks the imagery layer's own lifecycle, so it never
          // reports stale state from a previous (torn-down) basemap.
          loadingLayer = layer;
          onLoading = () => setTilesLoading(true);
          onLoad = () => setTilesLoading(false);
          loadingLayer.on("loading", onLoading);
          loadingLayer.on("load", onLoad);
          setTilesLoading(loadingLayer.isLoading());
        }
      });
      setBasemapError(false);
    } catch (err) {
      console.error("FoodMap: basemap tile layer failed to mount", err);
      setBasemapError(true);
    }
    return () => {
      if (loadingLayer) { loadingLayer.off("loading", onLoading); loadingLayer.off("load", onLoad); }
      setTilesLoading(false);
      try { map.getContainer().classList.remove(IMAGERY_GRADE.containerClass); } catch (_) { /* container gone */ }
      for (const layer of layers) { try { map.removeLayer(layer); } catch (_) { /* already gone */ } }
    };
  // narrowViewport is deliberately NOT a dep: rebuilding the tile layers on every viewport-width
  // crossing would be churn for nothing (the tile URLs never vary by viewport width).
  }, [basemap]);

  // Roads / names / lines — the shared VECTOR layer, kept in its OWN effect so flipping "Names & lines"
  // never re-creates the aerial tiles (no flash). Hybrid is the full vector map (+ state names and
  // lines when "Names & lines" is on); Satellite with it on gets ONLY the names and lines ("borders"
  // mode: no roads), and with it off gets nothing at all — the photo only. /food draws no basemap POI
  // labels either way: the restaurant pins ARE the points of interest, and a basemap label under a pin
  // is the collision the owner called out. The layer sits in its own pane under the markers and is
  // pointer-events:none, so a name or line can never block a tap on a pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const choice = resolveBasemapChoice(basemap);
    let handle = null;
    try {
      if (choice.vector) {
        handle = addVectorLabels(L, map, { source: choice.vector, mode: "hybrid", boundaries: bordersOn, includePois: false, onStatus: setLabelsStatus });
      } else if (bordersOn) {
        handle = addVectorLabels(L, map, { source: VECTOR_SOURCE, mode: "borders", onStatus: setLabelsStatus });
      } else {
        setLabelsStatus("none");
      }
      labelsLayerRef.current = handle;
    } catch (err) {
      console.error("FoodMap: names/lines layer failed to mount", err);
      setLabelsStatus("failed");
    }
    return () => { if (handle) { handle.remove(); labelsLayerRef.current = null; } };
  }, [basemap, bordersOn]);

  useEffect(() => {
    try { window.localStorage.setItem(BORDERS_STORAGE_KEY, bordersOn ? "on" : "off"); } catch (_) { /* no memory, no crash */ }
  }, [bordersOn]);

  // NEW-1 — remember the last choice (per device); a blocked/full store just means no memory.
  useEffect(() => {
    try { window.localStorage.setItem(BASEMAP_STORAGE_KEY, basemap); } catch (_) { /* no memory, no crash */ }
  }, [basemap]);

  // ⛔ B842528 (2026-08-28) — REVERTED: continuous marker scaling during a zoom animation
  // (B707841/NEW-2, 2026-08-23) is REMOVED. It drew markers at WRONG geographic positions during
  // an active zoom, not just the wrong SIZE it was built to fix.
  //
  // OWNER REPORT: "when I zoom in or out on mobile or desktop the markers jump oddly" — a pin
  // rendered well southeast of Austin, toward Houston, with no real place there; his eleven real
  // Austin-area visits (queried live against production) span 0.033° of latitude and should
  // collapse to a single dot at a whole-Texas zoom, not scatter. Later clarified: he captured this
  // MID-PINCH, not at rest.
  //
  // ROOT CAUSE, traced into Leaflet's own source, then MEASURED — not stopped at the theory.
  // `CircleMarker.setRadius()` (what the old per-frame compensation loop called every frame to
  // counteract the ambient CSS scale) is NOT radius-only: it calls `redraw()` ->
  // `Canvas.prototype._updatePath()`, which unconditionally calls `layer._project()` — RECOMPUTING
  // the marker's screen position from the map's CURRENT (already-jumped-to-final) zoom — before
  // repainting. That reprojected, ALREADY-CORRECT position then gets the renderer's own ambient
  // CSS transform applied ON TOP of it (Leaflet's `Renderer._onAnimZoom` re-applies that transform
  // on every 'zoomanim' frame too, computed from the RENDERER's last fully-settled zoom/centre) —
  // a genuine double transform. Confirmed with real, ground-truth pixel measurement
  // (`.scratch-repro/verify-marker-position.mjs`, a real headless build, real Leaflet, synthetic
  // markers at the owner's real Austin cluster plus Dallas/San Antonio test points at different
  // distances from Houston — his selected place and the map's default centre): drawn marker
  // position vs `map.latLngToContainerPoint()` for the same lat/lon, sampled DURING real animated
  // zooms (both the +/- control buttons and a real multi-touch pinch via CDP). Mid-animation
  // deltas of 100-300px+ while the container's live `getComputedStyle().transform` was non-
  // identity, and — the distance signature the owner's own hypothesis named — the farther test
  // point (Dallas) consistently showed a LARGER error than the closer one (San Antonio) at
  // matching sample times. After the gesture fully settles, the SAME markers measured within
  // ~1px of correct — so this was a mid-animation-only artifact, not a resting-state one, but a
  // real one: a tap during that window could open the wrong place's panel.
  //
  // THE FIX, per the owner's own explicit instruction ("Michael would rather have a pin that pops
  // than a pin that lies"): revert to transform-then-settle. Markers are no longer touched at all
  // during the animation — Leaflet's own ambient CSS transform alone carries them smoothly from
  // frame to frame (visually correct, since the transform's whole job is to make an unmodified,
  // still-correctly-positioned bitmap track the new view), and they settle to their true radius
  // and position in ONE step the instant Leaflet's own `zoomend`/`_reset()` runs — exactly
  // Leaflet's stock, unmodified CircleMarker behaviour. The "pop" B707841 set out to smooth away
  // is back; a wrong resting *position* never existed and a wrong *size* mid-animation is a
  // correctness-neutral cosmetic regression, not a new defect. `lib/zoomAnimTier.js` (the now-
  // unused perf-degrade state machine) and `readContainerScale` are deleted along with this
  // effect, rather than left disabled-but-present — dead, unreachable code that already caused
  // one confirmed correctness bug is not something to leave for a future session to rediscover.
  //
  // A "reproject every frame AND neutralise the stale ambient transform on the frames that do"
  // fix was considered — it would have kept the smooth sizing — but its correctness depends on
  // getting the interaction with the existing skip-frame/bail perf-degrade tiers exactly right in
  // every case, which could not be fully verified in the time available; the risk of a new, subtler
  // position bug outweighed the polish this session, so the plain revert is what shipped.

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
    map.panBy([0, delta], { animate: false });
  };
  useEffect(() => { applySheetCentring(); }, [sheetHeightPx, sheetMode]);

  // ── Landscape framing (B2046224 ×4) ───────────────────────────────────────────────────────────
  // The VISIBLE map is the container minus the side card (right) and the notch (left). `frameSelected`
  // moves the map so the selected pin sits at the centre of exactly that box: `exact` always (a fresh
  // selection — "centre it"), otherwise only when the pin is hidden or hugging an edge (a rotation, a
  // pin tapped on the map that the card then covered), so a pan the user made on purpose is never undone.
  const visibleBox = (map, cardPx, sheetPx) => {
    const size = map.getSize();
    return visibleMapBox({ width: size.x, height: size.y, cardPx, sheetPx, insetLeft: safeAreaInsets().left });
  };
  const frameSelected = (exact) => {
    const map = mapRef.current;
    const pos = selectedPosRef.current;
    if (!map || !pos || flyingRef.current) return false;
    const cardPx = sidePanelRef.current;
    const sheetPx = sheetHeightRef.current;
    if (landscape ? !(cardPx > 0) : !(sheetPx > 0)) return false; // nothing covers the map yet — nothing to frame against
    const point = map.latLngToContainerPoint(pos);
    const pan = centringPan({ point, box: visibleBox(map, landscape ? cardPx : 0, landscape ? 0 : sheetPx), margin: exact ? Infinity : undefined });
    if (!pan || (Math.abs(pan.dx) < 1 && Math.abs(pan.dy) < 1)) return true;
    map.panBy([pan.dx, pan.dy], { animate: false });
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
    if (!selectedKey) { rotatedRef.current = false; return; }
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

  // Search or list result selected — fly to it, offset so it lands centred in the area the user
  // can actually SEE (see header comment: the detail panel covers roughly the right third).
  // Keyed on flyToTarget.nonce (not just lat/lon) so re-selecting the SAME result twice in a row
  // still flies — two identical lat/lon values wouldn't otherwise re-trigger a dependency-array
  // effect.
  //
  // ⛔ B651872 — WHY A HARD RESET FOLLOWS EVERY flyTo (owner report: the map painted flat grey
  // the instant a search result landed, until one manual zoom/pan click). Traced into Leaflet's
  // own source (GridLayer + Map.flyTo), not guessed:
  //   1. `GridLayer._updateLevels()` only computes a zoom level's pixel `origin` the FIRST time
  //      that level is created — never again while the level object survives. `flyTo`'s own
  //      animation frame loop can create the destination zoom's level mid-flight (or reuse one
  //      created long before this flight even started, for a same-zoom hop), baking `origin`
  //      from a not-yet-settled camera position.
  //   2. `GridLayer._onMoveEnd` no-ops entirely while `map._animatingZoom` is true — a flag
  //      `flyTo()` never checks or waits for, unlike `setView`, which calls `_stop()` first.
  //      A zoom gesture (wheel/+−/double-click) still finishing when a search result is picked
  //      can leave that flag set into the flyTo, silently dropping the tile-grid update.
  // Both are races only `flyTo` can hit (a direct pin click never moves the camera; a manual
  // zoom/pan is exactly what "fixes" it live, because `setView`'s non-animated path forces a
  // full `_resetView`). Rather than chase each race individually, force the SAME hard reset a
  // manual interaction gets, once, when the flight settles: `setView(sameCenter, sameZoom,
  // {reset:true})` fires Leaflet's own 'viewprereset' → 'viewreset' pair, which wipes every
  // cached tile level and rebuilds it fresh from the truly-final view — no polling, no interval,
  // one call per selection. `invalidateSize()` alongside it is belt-and-braces for the case the
  // container itself was resized while off-screen (Leaflet never learns of a resize on a hidden
  // element). Verified in an isolated Leaflet harness (real img tileLayer, real async tile
  // loads, long + short hops, concurrent marker redraws) that this never errors, never loops,
  // and doesn't meaningfully change tile request volume — see the session's repro notes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    const targetZoom = Math.max(map.getZoom(), FLY_TO_ZOOM);
    // Standard Leaflet pixel-offset-pan pattern: project the target at the destination zoom,
    // shift it RIGHT by half the panel's width, then unproject back — flying to that shifted
    // point puts the ORIGINAL target left-of-true-centre by the same amount, i.e. dead centre of
    // the visible (unobstructed) region. Clamped to 40% of the map's own width so a narrow/phone
    // viewport (where the panel can approach the map's full width) never shifts the target off
    // the visible area entirely in the other direction.
    const containerWidth = map.getSize().x;
    // Desktop: the right-rail panel covers the right side → shift the target left of centre. Phone:
    // the panel is a bottom sheet → NO horizontal shift (it would hug the left edge); the vertical
    // correction for the sheet is applied by `applySheetCentring` below once the sheet's height is known.
    // Landscape phone: the card is the side card — shift by half its (measured, else estimated) width less
    // half the notch inset, then `applySideCentring` makes it exact once the card has reported itself.
    const cardNow = sidePanelRef.current > 0 ? sidePanelRef.current : cardEstimateRef.current;
    const landscapeOffsetPx = Math.max(0, cardNow - safeAreaInsets().left) / 2;
    const panelOffsetPx = narrowViewport ? 0 : Math.min(PANEL_WIDTH, containerWidth * 0.8) / 2;
    // (landscape: swap the desktop rail's shift for the side card's — the total shift is `landscapeOffsetPx`)
    const targetPoint = map.project([flyToTarget.lat, flyToTarget.lon], targetZoom).add([landscape ? landscapeOffsetPx - panelOffsetPx : 0, 0]);
    const shiftedLatLng = map.unproject(targetPoint.add([panelOffsetPx, 0]), targetZoom);
    followRef.current = sheetMode ? { applied: 0 } : null;
    sideFollowRef.current = landscape ? { until: null } : null;
    rotatedRef.current = false;

    // B651872 (×4) — beyond LONG_JUMP_METERS, skip the animation entirely: setView with
    // animate:false goes straight through Leaflet's own hard-reset path (_resetView, the SAME
    // one the short-jump branch below forces manually), so the destination's own tiles are the
    // FIRST thing requested, not the last — no intermediate-zoom sweep, no wasted fetches
    // competing with them for the connection pool. See the header comment for the measured cost
    // this removes and how the threshold was chosen.
    const jumpMeters = map.distance(map.getCenter(), shiftedLatLng);
    if (jumpMeters > LONG_JUMP_METERS) {
      // pan:false — see the mount effect's ResizeObserver comment (B651872 x5): this host is
      // always top-anchored, never symmetric, so Leaflet's default half-delta pan compensation is
      // never the right model here, even when the following setView immediately supersedes it.
      map.invalidateSize({ animate: false, pan: false });
      map.setView(shiftedLatLng, targetZoom, { animate: false });
      applySheetCentring();
    } else {
      flyingRef.current = true;
      map.once("moveend", () => {
        flyingRef.current = false;
        map.invalidateSize({ animate: false, pan: false });
        map.setView(map.getCenter(), map.getZoom(), { reset: true, animate: false });
        applySheetCentring();
      });
      // B651872 (×3) — fixed duration, not Leaflet's own distance-proportional default; see
      // FLY_DURATION_SEC and the header comment.
      map.flyTo(shiftedLatLng, targetZoom, { duration: FLY_DURATION_SEC });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyToTarget?.nonce]);

  // Drop-a-pin mode: next map click reports its lat/lon.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    if (!pinMode) return undefined;
    const onClick = (e) => onDropPin?.(e.latlng.lat, e.latlng.lng);
    map.on("click", onClick);
    // Armed place mode owns the cursor over EVERYTHING it can be clicked on, pins included (index.css .food-pin-mode).
    const box = map.getContainer();
    box.classList.add("food-pin-mode");
    return () => { map.off("click", onClick); box.classList.remove("food-pin-mode"); };
  }, [pinMode, onDropPin]);

  // Redraw markers whenever the data (or the zoomed-in/out threshold) changes. Individual
  // circleMarkers reposition themselves with the map automatically, so — unlike a clustered
  // view — nothing here needs to run again on a plain pan/zoom with unchanged data.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    // Wider white keyline on satellite — see the header comment on PIN LEGIBILITY ON IMAGERY.
    const strokeWeight = 3; // every basemap is now imagery-based — NEW-1
    // B668193 — rebuilt every pass; the coarse-pointer click resolver (below) reads this by ref.
    pinIndexRef.current = [];
    // B651872 (×3) — set true the moment ANY loop below draws the selectedKey-matching pin, so
    // the fallback pass at the end can tell whether it still needs to draw one. See the header
    // comment: a place selected via search but not yet in the bounds-scoped snapshot would
    // otherwise have no pin at all until that snapshot refetches.
    let selectedDrawn = false;
    selectedPosRef.current = null;
    // NEW-1 / B2088288 — a SELECTED restaurant list emphasises its members over everything else of his:
    // on-list = bigger + a ring in the list's colour + its name always shown; his other saved pins step
    // down one size and keep their (hover-only) name. Pin COLOUR is never touched (the rating ramp), nothing
    // fades, and the browse snapshot's white dots are not his — they are left exactly as they were. With no
    // list selected (`emphasisKeys` null) none of this runs and the map is what it was before lists existed.
    const emphasised = [];
    const listTier = (opts) => {
      if (!emphasisKeys || !opts.own) return "plain";
      return opts.key != null && emphasisKeys.has(opts.key) ? "on" : "off";
    };
    const listRadius = (tier, base) => (tier === "on" ? base + LIST_GROW : tier === "off" ? Math.max(base - LIST_SHRINK, 3) : base);
    const drawListRing = (lat, lon, radius) => L.circleMarker([lat, lon], {
      renderer: layer.options.renderer, radius: radius + 4, weight: 3, color: emphasisColor || SELECTED_ACCENT,
      fillOpacity: 0, interactive: false,
    }).addTo(layer);
    const addPin = (lat, lon, color, title, onClick, opts = {}) => {
      const isSelected = opts.key != null && opts.key === selectedKey;
      if (isSelected) selectedDrawn = true;
      if (isSelected) selectedPosRef.current = [lat, lon];
      const tier = listTier(opts);
      const baseRadius = listRadius(tier, opts.radius ?? 7);
      if (tier === "on") { drawListRing(lat, lon, baseRadius); emphasised.push(opts.key); }
      // Selected: noticeably larger, an accent-coloured ring (never the plain white every other
      // state uses), PLUS a soft halo behind it — unmistakable at a glance, distinct from both
      // the unrated-neutral and the rated-colour states (owner, 2026-08-19).
      if (isSelected) {
        L.circleMarker([lat, lon], {
          renderer: layer.options.renderer, radius: baseRadius + 12, weight: 0,
          fillColor: SELECTED_ACCENT, fillOpacity: 0.22, interactive: false,
        }).addTo(layer);
      }
      const drawnRadius = isSelected ? baseRadius + 5 : baseRadius;
      const m = L.circleMarker([lat, lon], {
        renderer: layer.options.renderer,
        radius: drawnRadius,
        weight: isSelected ? 4 : strokeWeight,
        color: isSelected ? SELECTED_ACCENT : "#fff",
        fillColor: color, fillOpacity: opts.fillOpacity ?? 0.95,
      });
      if (tier === "on") m.bindTooltip(title, { permanent: true, direction: "right", offset: [baseRadius + 8, 0], className: "food-list-label" });
      else m.bindTooltip(title, { direction: "top", offset: [0, -6] });
      if (onClick) {
        // B668193 — on a coarse (touch) pointer, resolution happens centrally instead (the
        // resolver effect below), where a wider, nearest-centre-aware hit test replaces Leaflet's
        // own draw-order-wins canvas dispatch. A mouse/desktop pointer is completely untouched:
        // same per-marker listener, same zero tolerance, as before this item.
        if (coarsePointer) pinIndexRef.current.push({ lat, lon, radius: drawnRadius, onClick });
        else m.on("click", onClick);
      }
      m.addTo(layer);
    };

    // "Want to try" (B669312) — an outline/hollow ring, never a filled dot, so it can never be
    // confused with a rated (or flat logged/manual) place: the visited rating ramp stays
    // completely untouched. A soft white backing disc keeps the ring legible over dark satellite
    // imagery without becoming a fill itself — the RING colour is what says "want to try," same
    // principle as the selected-state halo above.
    const addHollowPin = (lat, lon, title, onClick, opts = {}) => {
      const isSelected = opts.key != null && opts.key === selectedKey;
      if (isSelected) selectedDrawn = true;
      if (isSelected) selectedPosRef.current = [lat, lon];
      const tier = listTier(opts);
      const baseRadius = listRadius(tier, opts.radius ?? 7);
      if (tier === "on") { drawListRing(lat, lon, baseRadius); emphasised.push(opts.key); }
      if (isSelected) {
        L.circleMarker([lat, lon], {
          renderer: layer.options.renderer, radius: baseRadius + 12, weight: 0,
          fillColor: SELECTED_ACCENT, fillOpacity: 0.22, interactive: false,
        }).addTo(layer);
      }
      L.circleMarker([lat, lon], {
        renderer: layer.options.renderer, radius: baseRadius, weight: 0,
        fillColor: "#fff", fillOpacity: 0.35, interactive: false,
      }).addTo(layer);
      const m = L.circleMarker([lat, lon], {
        renderer: layer.options.renderer,
        radius: isSelected ? baseRadius + 5 : baseRadius,
        weight: isSelected ? 4 : strokeWeight + 1,
        color: isSelected ? SELECTED_ACCENT : COLORS.wishlist,
        fillColor: COLORS.wishlist, fillOpacity: 0,
      });
      if (tier === "on") m.bindTooltip(`${title} · want to try`, { permanent: true, direction: "right", offset: [baseRadius + 8, 0], className: "food-list-label" });
      else m.bindTooltip(`${title} · want to try`, { direction: "top", offset: [0, -6] });
      // B668193 — the same coarse-pointer nearest-centre resolution as addPin's own pins; a
      // wishlist ring is exactly as small and exactly as easy to tap-miss on a phone.
      if (onClick) {
        const drawnRadius = isSelected ? baseRadius + 5 : baseRadius;
        if (coarsePointer) pinIndexRef.current.push({ lat, lon, radius: drawnRadius, onClick });
        else m.on("click", onClick);
      }
      m.addTo(layer);
    };

    // HIS places — always drawn, at every zoom, never hidden by the threshold below, always at
    // full size/opacity: they are the point of the map. A RATED place is coloured along the
    // 1-10 ramp so a glance shows where the good ones are; a visited-but-not-yet-rated place
    // falls back to the flat logged/manual colour.
    for (const p of loggedPlaces || []) {
      addPin(p.lat, p.lon, colorForRating(p.avgRating) || COLORS.logged, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of manualPins || []) {
      addPin(pin.lat, pin.lon, colorForRating(pin.avgRating) || COLORS.manual, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    // Flagged-but-unvisited places/pins — FoodApp already excludes anything also visited, so
    // there's never a double-draw here. Survives the zoomed-out gate below (drawn here, outside
    // the tooSmall-gated block further down) — a shortlist has to be visible at the zoom it's useful.
    for (const p of wishlistPlaces || []) {
      addHollowPin(p.lat, p.lon, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of wishlistManualPins || []) {
      addHollowPin(pin.lat, pin.lon, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    // Members of the SELECTED list that are neither visited nor flagged (App passes them only while a list is
    // selected, so with no list selected the map is unchanged). An unmarked place has no rating, so it keeps the
    // neutral colour — the list shows as size + ring + label, never as a recolour.
    for (const p of listPlaces || []) {
      addPin(p.lat, p.lon, COLORS.unlogged, p.name, () => onSelectPlace?.(p), { key: `place:${p.id}`, own: true });
    }
    for (const pin of listManualPins || []) {
      addPin(pin.lat, pin.lon, COLORS.unlogged, pin.name, () => onSelectManualPin?.(pin), { key: manualPinKey(pin.name, pin.lat, pin.lon), own: true });
    }
    const listDrawnIds = new Set((listPlaces || []).map((p) => p.id));

    // The reference snapshot — a lookup table he reaches into once zoomed to a neighbourhood,
    // never metro-wide content. loggedIds excludes places already drawn above. Deliberately
    // SMALLER and more TRANSPARENT than his own places (owner note, 2026-08-18: make sure the
    // unrated pin style isn't itself a flat grey blob at density) — a quieter background layer
    // that still reads as "considered" where it overlaps, rather than a uniform solid mass, and
    // never competes with his own places for attention.
    const REFERENCE_PIN = { radius: 5, fillOpacity: 0.7 };
    if (!tooSmall) {
      for (const p of places || []) {
        if (loggedIds?.has(p.id) || listDrawnIds.has(p.id)) continue;
        addPin(p.lat, p.lon, COLORS.unlogged, p.name, () => onSelectPlace?.(p), { ...REFERENCE_PIN, key: `place:${p.id}` });
      }
      for (const p of overpassPlaces || []) {
        if (loggedIds?.has(p.id) || listDrawnIds.has(p.id)) continue; // already shown from the snapshot pass, avoid a double pin
        addPin(p.lat, p.lon, COLORS.unlogged, `${p.name} (live search)`, () => onSelectPlace?.(p), { ...REFERENCE_PIN, key: `place:${p.id}` });
      }
    }

    // B651872 (×3) — the selected place still has no pin (search-selected, never visited or
    // flagged, and the bounds-scoped snapshot above hasn't caught up to the new area yet): draw
    // one directly from the coordinates FoodApp already has, so the selection highlight always
    // has something to attach to. Once the snapshot refetches and includes it, `selectedDrawn`
    // flips true on the next pass and this fallback simply stops firing — never a double pin.
    if (selectedKey && !selectedDrawn && selectedPlaceInfo?.lat != null && selectedPlaceInfo?.lon != null) {
      addPin(
        selectedPlaceInfo.lat, selectedPlaceInfo.lon, COLORS.unlogged, selectedPlaceInfo.name,
        () => onSelectPlace?.({ id: selectedKey.slice("place:".length), lat: selectedPlaceInfo.lat, lon: selectedPlaceInfo.lon, name: selectedPlaceInfo.name }),
        { ...REFERENCE_PIN, key: selectedKey }
      );
      selectedDrawn = true;
    }
    // B2046224 — read-only probe: the key of the pin currently drawn in the SELECTED style ("" = none
    // drawn selected). Lets a harness assert "picking it marks it as the selected one" without reading
    // canvas pixels; nothing in the app reads it.
    if (hostRef.current) hostRef.current.dataset.selectedPin = selectedKey && selectedDrawn ? selectedKey : "";
    // NEW-1 / B2088288 — read-only probe: the pin keys drawn in the on-list style ("" when no list is selected).
    if (hostRef.current) hostRef.current.dataset.listEmphasis = emphasisKeys ? emphasised.join("\n") : "";
    // B2046224 ×4 — read-only: where the selected pin is, so a harness can find it on a live (non-fixture) place.
    if (hostRef.current) { hostRef.current.dataset.selectedLat = selectedPosRef.current ? String(selectedPosRef.current[0]) : ""; hostRef.current.dataset.selectedLon = selectedPosRef.current ? String(selectedPosRef.current[1]) : ""; }
  }, [places, loggedPlaces, loggedIds, manualPins, wishlistPlaces, wishlistManualPins, overpassPlaces, tooSmall, basemap, selectedKey, selectedPlaceInfo, onSelectPlace, onSelectManualPin, coarsePointer, emphasisKeys, emphasisColor, listPlaces, listManualPins]);

  // B668193 — the coarse-pointer nearest-centre tap resolver. Only ever registered on a coarse
  // pointer (desktop is untouched — no listener, no behaviour change); skipped while `pinMode` is
  // active so a tap on an existing pin can't also drop a new manual pin at the same spot (the
  // drop-a-pin effect above owns the click while that mode is on). Reads `pinIndexRef` fresh on
  // every tap, so it never goes stale even though this effect doesn't re-subscribe on every
  // marker redraw.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !coarsePointer || pinMode) return undefined;
    const onClick = (e) => {
      const tapPoint = map.latLngToContainerPoint(e.latlng);
      let best = null, bestDist = Infinity;
      for (const cand of pinIndexRef.current) {
        const p = map.latLngToContainerPoint([cand.lat, cand.lon]);
        const dist = tapPoint.distanceTo(p);
        const limit = Math.max(cand.radius, TOUCH_MIN_TAP_RADIUS);
        if (dist <= limit && dist < bestDist) { bestDist = dist; best = cand; }
      }
      best?.onClick();
    };
    map.on("click", onClick);
    return () => map.off("click", onClick);
  }, [coarsePointer, pinMode]);

  const showCappedNotice = !tooSmall && placesCapped;
  const hasOwnPlaces = (loggedPlaces?.length || 0) + (manualPins?.length || 0) + (wishlistPlaces?.length || 0) + (wishlistManualPins?.length || 0) > 0;

  return (
    // overflow:hidden — the bottom message stack rides `sheetHeightPx` above the map's bottom; with the
    // sheet dragged taller than the map it used to climb out over the app's toolbar (seen in the
    // B2046224 ×3 iPhone screenshots). Clipped to the map, it simply goes out of view instead.
    <div ref={wrapRef} style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden" }}>
      {/* isolation: Leaflet's own controls (the + / − zoom stack is z-index 1000) are confined to this
          box's stacking context, so they can never draw over the place sheet (B2046224 ×3, owner
          screenshot: the zoom control sat on top of the sheet's category line). */}
      {landscape && <style>{`.leaflet-left .leaflet-control{margin-left:calc(10px + env(safe-area-inset-left, 0px)) !important}`}</style>}
      <div ref={hostRef} data-testid="food-map" style={{ position: "absolute", inset: 0, isolation: "isolate", zIndex: 0 }} />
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
          // A phone keeps clear of the global help button in the bottom-right corner (a touch-size FAB
          // plus its inset and a gap each side, kept symmetric so the stack stays centred) — the long
          // zoom hint used to run underneath it.
          maxWidth: narrowViewport ? "calc(100% - 136px)" : "calc(100% - 24px)", pointerEvents: "none",
          // B2046224 ×3 screenshots: with the sheet dragged near the top, the stack landed on the
          // basemap toggle / "i" button. Below this much map it steps aside until the sheet comes down.
          visibility: wrapH && stackRoomPx < MIN_STACK_ROOM_PX ? "hidden" : undefined,
          // B2046224 ×4 — landscape phone: centred in the part of the map BESIDE the card (clear of the notch and the card),
          // on the bottom edge (there is no sheet to ride above), never wider than that part less the help button's room.
          ...(landscape ? {
            left: `calc((env(safe-area-inset-left, 0px) + 100% - max(${dockPx}px, env(safe-area-inset-right, 0px))) / 2)`,
            bottom: `calc(${BOTTOM_STACK_GAP}px + env(safe-area-inset-bottom, 0px))`,
            maxWidth: `calc(100% - max(${dockPx}px, env(safe-area-inset-right, 0px)) - env(safe-area-inset-left, 0px) - 136px)`,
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
            {basemap === "satellite" ? "City names and boundary lines unavailable right now" : "Crisp road labels unavailable — showing basic labels"}
          </div>
        )}
        {locateMsg && (
          <div data-testid="food-locate-notice" role="status" style={{ pointerEvents: "auto", ...FLOAT_NOTICE_STYLE }}>
            {locateMsg}
          </div>
        )}
        {tooSmall && (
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
        {!tooSmall && onRequestSearchHere && (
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
          top edge as Leaflet's zoom stack on the opposite corner. On a phone the credit button sits
          BESIDE it in one flex row (same height, same top by construction) rather than stacked under
          it — a stack puts two floating controls on different top edges. */}
      <div style={{ position: "absolute", top: FLOAT_INSET, right: FLOAT_INSET, zIndex: 500, display: "flex", alignItems: "flex-start", gap: FLOAT_GAP, ...(landscape ? { right: dockPx ? FLOAT_INSET + dockPx : `calc(${FLOAT_INSET}px + env(safe-area-inset-right, 0px))` } : null) }}>
        {narrowViewport && (
          <IconButton
            size={ATTRIBUTION_TOGGLE_SIZE} onClick={() => setAttributionOpen((o) => !o)}
            aria-expanded={attributionOpen} aria-label="Map data credit" title="Map data credit"
            data-testid="food-attribution-toggle"
            style={{ color: "var(--text-secondary)", fontSize: FONT_SIZE.control }}
          >
            <InfoGlyph />
          </IconButton>
        )}
        <SegmentedControl
          aria-label="Basemap" data-testid="food-basemap-toggle"
          accent="var(--accent-food)" onAccent="var(--on-accent-food)"
          options={FOOD_BASEMAP_CHOICES.map((c) => ({ key: c.key, label: c.label, title: c.title, testid: `food-basemap-${c.key}` }))}
          value={basemap} onChange={setBasemap}
        />
        <Button
          variant="ghost" active={bordersOn} onClick={() => setBordersOn((v) => !v)} aria-pressed={bordersOn}
          accent="var(--accent-food)" onAccent="var(--on-accent-food)" data-testid="food-borders-toggle"
          title="City and state names, state lines and city limits"
          style={{ height: SIZE.md.height, padding: SIZE.md.padding }}
        >Names &amp; lines</Button>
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
          // Same trusted, hardcoded HTML this file already passes to Leaflet's own `attribution`
          // option — never user input, safe to render as HTML.
          dangerouslySetInnerHTML={{ __html: basemapAttribution(resolveBasemapChoice(basemap)) }}
        />
      )}
      {narrowViewport && (
        <>
          {/* The icon fix, per the owner's own live measurement of the OLD build: a text "i"
              rendered italic reads off-centre on BOTH axes by construction — an italic lowercase
              "i" leans its ink right of its own advance width (so centring the glyph BOX doesn't
              centre what the eye sees), and flex-centring centres the LINE BOX, which reserves
              descender space a no-descender glyph like "i" never uses (so the ink sits high).
              Neither is fixable by nudging padding — both are properties of the character, not
              the button. Fix: a plain inline SVG (InfoGlyph, above) whose ink is centred in its
              own viewBox on both axes — nothing here depends on any font's metrics, so centring
              the SVG element centres what actually gets seen. Also brought up to the 44x44
              minimum touch target this module already adopted elsewhere (B668193's
              TOUCH_MIN_TAP_RADIUS) — the old 28x28 box was below it. */}
          {attributionOpen && (
            <div
              data-testid="food-attribution-panel" role="note"
              style={{
                ...FLOAT_NOTICE_STYLE,
                position: "absolute", top: ATTRIBUTION_TOGGLE_TOP + ATTRIBUTION_TOGGLE_SIZE + FLOAT_GAP, right: FLOAT_INSET + dockPx, zIndex: 500,
                maxWidth: `calc(100% - ${2 * FLOAT_INSET + dockPx}px)`, fontWeight: 500, lineHeight: 1.5, textAlign: "left",
              }}
              dangerouslySetInnerHTML={{ __html: basemapAttribution(resolveBasemapChoice(basemap)) }}
            />
          )}
        </>
      )}
    </div>
  );
}
