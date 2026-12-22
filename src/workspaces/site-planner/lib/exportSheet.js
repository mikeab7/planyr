/* exportSheet — the whole PDF / PNG / KMZ export path, the aerial tile Stitcher, and the
 * GIS-overlay capture, lifted out of SitePlanner.jsx and loaded ON DEMAND (B1042).
 *
 * Plain-English: none of this runs until you actually ask for an export — you open the
 * print frame, or hit Download PDF / PNG / Google Earth. Keeping it inside the planner
 * meant every single page load paid to download and parse it, even loads that never
 * printed anything. Now the browser fetches it the moment you reach for it (and we warm
 * it as soon as the Export menu opens, so the click still feels instant).
 *
 * WHY A FACTORY OVER A ctx BAG, not a pile of loose arguments: every one of these
 * routines reads deep planner state — the live <svg>, the feet↔pixel transform, the
 * palette, the layer refs, the drainage screen. SitePlanner rebuilds `ctx` fresh on each
 * call (see `exportCtx()` there), so these functions always see current state; nothing is
 * captured across renders. The full contract is destructured at the top of
 * createExportSheet, so a missing key is a lint/`undefined` error, never a silent wrong
 * export.
 *
 * PDF-PARITY is the standing rule for everything in here: what the sheet draws must match
 * what the screen draws. The metric/stormwater band builders that feed the sheet
 * (printMetricPairs / printStormwaterBars) deliberately STAY in SitePlanner.jsx — they
 * read the same live derivations the on-screen Yield readout does, and are passed in.
 *
 * LOUD-FAILURE: an aerial or GIS layer that can't be fetched is DROPPED and REPORTED
 * (flashWarn), never silently omitted; a failed build alerts rather than downloading a
 * blank sheet.
 */
import L from "leaflet";
import { visibleEls, visibleParcels } from "./contentVisibility.js";
import { flushSync } from "react-dom";
import { BASEMAPS } from "./basemaps.js";
import { aerialWantedOnSheet } from "./aerialVisibility.js";
import { releaseCanvas } from "./releaseCanvas.js";
import { ALL_LAYERS, gisProxyEnabled, ensureLayersForOverlays } from "./layers.js";
// PDF-PARITY for the NEW-1 stacking model: the sheet has to composite the two GIS bands the
// screen does — fills UNDER the drawn plan, strokes and points OVER it.
import { rolesOf, isRoleSplit, exportsOverPlan, exportBandFor, configCanLift, FRONT_BAND_ATTR, AREA_BAND_ATTR, PARCEL_TIER_ATTR, PARCEL_TIER_SLOT_ATTR } from "./mapStack.js";
import { overlayExportRequest } from "./layerRequest.js";
import {
  lngLatRingToFeet, feetToLatLng, aerialPlacement, overlayExportPlacement,
  feetExtentToBbox, aerialTileGrid, pickAerialTileZoom, deepenZoomFor,
} from "./arcgis.js";
import { siteToFeatures, buildKmz, kmzFilename, KMZ_MIME } from "./kmzExport.js";
import { buildingSfRows } from "./buildingSfTable.js";
import { buildSheetFurnitureSvg } from "./sheetFurnitureLayout.js";
import { printSheetLayout, buildPrintSheetSvg, sheetFileName, formatDateStamp, pageSizeForFit } from "./printSheet.js";
export { pageSizeForFit };
import { haloWidthForPrint } from "./labelHalo.js";
import { printStrokeWidth, printDashScale, sheetFitScale, overlayStrokeWidth, overlayPointRadius, overlayKeylineWidth, overlayPrintOpacity, overlayLabelFontSize, overlayLabelHalo } from "./exportStyle.js";
import { sheetLabelPpf } from "./exportLabelScale.js";
import { ROAD_NAMES_TILES } from "../../../shared/basemaps/basemaps.js";
import { roadNamesSnapshotPlan, renderRoadNamesSnapshot } from "../../../shared/basemaps/roadNamesSnapshot.js";
import { enforceMeasureValueOnSheet, droppedMeasureWarning } from "./measureSheet.js";
import { jpegToPdf } from "./imagePdf.js";
import { resolveCssVarsInTree, documentVarLookup } from "./cssVarResolve.js";
import { buildOverlayVectorFragment, esriPrintFeatures, esriLineLabels, esriZoneLabels, esriLineFeatures, esriPolygonFeatures, contourFeatures, arrowGlyphFeatures, swapLatLng } from "./overlayVectorSvg.js";
import { declutterBoxes, titleCaseName } from "./boundaryLabels.js";
import { VECTOR_SOURCES, styleFor, isCountyLinesId, isCityLimitsId } from "./vectorLayers.js";
import { BOUNDARY_FALLBACK_INK, COUNTY_LINE_COLOR, COUNTY_LINE_WEIGHT, COUNTY_LINE_DASH } from "./boundaryStyle.js";
import { placeStyle, colorFeatures } from "./boundaryPaint.js";
import { viewAnchors, placeNames, labelFontPx } from "./placeLabelAnchors.js";
import { countyLineLabels, countyLabelText } from "./countyLineLabels.js";
import { siteState } from "./siteRegion.js";
import { gisCache } from "./gisCache.js";
import { gridRequest } from "./demGrid.js";

/* The printed PLAN BOX aspect for a given paper/orientation — the crop the owner drags on
 * canvas matches the printed plan area, not the raw paper (B200). Lives here because it is
 * the only other consumer of printSheetLayout; SitePlanner awaits it when entering print
 * mode and when paper/orientation changes. */
export function sheetPlanAspect({ paper, orient, metricsPairs, stormwaterBars, includeMetrics = true, page = null }) {
  const layout = printSheetLayout({ paper, orient, metricsPairs, stormwaterBars, includeMetrics, page });
  return layout.plan.w / layout.plan.h;
}

/* B765985 — the plan box AND the full page, both in real inches, for the compose screen's
 * explicit-scale math (frame footprint = plan box inches × feet-per-inch) and its sheet
 * preview (which shows the WHOLE page, not just the plan box). Same lazy-chunk reasoning as
 * `sheetPlanAspect` above — SitePlanner awaits this through the export chunk, never a static
 * import of printSheetLayout. */
export function sheetLayoutBoxesIn({ paper, orient, metricsPairs, stormwaterBars, titleBlockExtra, includeMetrics = true, page = null }) {
  const layout = printSheetLayout({ paper, orient, metricsPairs, stormwaterBars, titleBlockExtra, includeMetrics, page });
  return { planW: layout.plan.w / 100, planH: layout.plan.h / 100, pageW: layout.page.wIn, pageH: layout.page.hIn };
}

export function createExportSheet(ctx) {
  const {
    // --- drawn model + geometry -------------------------------------------------
    parcels, els, measures, callouts, markups, settings, underlay, sheetOverlays,
    DEV_TYPES, devExtent, elCorners, f2p, view, size, origin, hidden,
    // --- live DOM / Leaflet handles ---------------------------------------------
    svgRef, stateRef, overlayRefs, geoMapRef,
    // --- map + layer state ------------------------------------------------------
    basemapOn, basemapSrc, overlays, layerStatus,
    roadNamesOn = false, roadNamesOpacity = 1, // NEW-1 (2026-11-25) — the Layers panel's Road Names row: the sheet prints the map's street names exactly when the map shows them
    showAerial = true, // B2589680 — the PLAN-LEVEL aerial toggle (map View ▾ / Overlays): the sheet carries the aerial exactly when the map shows it
    // --- presentation -----------------------------------------------------------
    PAL, f0,
    // --- sheet content (built in SitePlanner so screen + sheet share one source) --
    siteName, siteLabel, planLabel, printFrame,
    printMetricPairs, printStormwaterBars, drainage,
    // --- render-pass + feedback controls ----------------------------------------
    cullActive, setExportPass, setExportingPDF, flashWarn,
  } = ctx;
  const fileSlug = () => (siteName || "site-plan").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "site-plan";
  // Export the drawn site to a Google Earth .kmz (B684). Reprojects every foot vertex to WGS84
  // lat/long via the SAME feetToLatLng the map render uses (KML must be lon,lat — so we flip the
  // [lat,lng] pair). `extrude` lifts building massing to its clear height for Earth's 3D view.
  // LOUD-FAILURE: siteToFeatures throws if any vertex reprojects to NaN — caught → warn + abort,
  // never a partial file. A plan not yet placed on the map has no geo anchor → can't export.
  const exportKmz = (extrude = false) => {
    if (!origin) { flashWarn("Place this plan on the map first (open it from a map location), then export to Google Earth.", 6000); return; }
    try {
      const project = (pt) => { const [la, ln] = feetToLatLng(pt, origin.lat, origin.lon); return [ln, la]; };
      // Dimension lines off — clutter in a 3D walkthrough. Dock doors ALWAYS export (owner
      // decision) as one run per dock side, so there is no flag for them here to get wrong.
      const features = siteToFeatures({ parcels, els, measures, settings }, project, { extrudeBuildings: extrude, includeDimensions: false });
      if (!features.length) { flashWarn("Nothing to export yet — draw a boundary or a building first.", 5000); return; }
      const blob = new Blob([buildKmz(siteName || "Site plan", features)], { type: KMZ_MIME });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = kmzFilename(siteName || fileSlug());
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      flashWarn(`⚠ Couldn't build the Google Earth file: ${e.message || "unexpected error"}.`, 8000);
    }
  };

  /* ------------ export (PNG / print-to-PDF) ------------ */
  // Snapshot the live SVG cropped to the site, with editor chrome (grid,
  // handles, scale bar) stripped via data-export="skip" tags.
  // Bounding box (feet) of the development — the placed elements, not bare parcels.
  // The feet extent an export will crop to (B735) — ONE source of truth so the synthesized
  // aerial (exportAerialForFrame) can never disagree with the viewBox buildExportSvg renders.
  // With an explicit print crop → that frame; otherwise the development bounds, else the bare
  // parcel/element bounds, else the underlay bounds (matching what the sheet actually shows),
  // padded. Returns {minX,minY,maxX,maxY} in feet, or null when there's genuinely nothing to frame.
  const exportFeetExtent = (frame) => {
    if (frame) {
      return { minX: frame.cx - frame.wFt / 2, minY: frame.cy - frame.hFt / 2, maxX: frame.cx + frame.wFt / 2, maxY: frame.cy + frame.hFt / 2 };
    }
    let pts = [];
    const dev = devExtent();
    if (dev) pts = [{ x: dev.cx - dev.w / 2, y: dev.cy - dev.h / 2 }, { x: dev.cx + dev.w / 2, y: dev.cy + dev.h / 2 }];
    /* ⛔ B494050 — the FALLBACK crop (a plan with no development yet, only parcels or bare shapes).
       `devExtent` above is already visibility-aware because the planner hands it in; this branch
       reads the collections directly and would otherwise crop the sheet to content the drawing is
       not showing. `hidden` rides the ctx for exactly this. */
    else {
      visibleParcels(hidden, parcels).forEach((p) => pts.push(...p.points));
      visibleEls(hidden, els).forEach((e) => (e.points ? pts.push(...e.points) : pts.push(...elCorners(e))));
    }
    if (!pts.length && underlay) {
      const sy = underlay.ftPerPxY || underlay.ftPerPx;
      pts = [{ x: underlay.x, y: underlay.y }, { x: underlay.x + underlay.imgW * underlay.ftPerPx, y: underlay.y + underlay.imgH * sy }];
    }
    if (!pts.length) return null;
    const PAD = 60; // ft of margin around the site
    return {
      minX: Math.min(...pts.map((p) => p.x)) - PAD, maxX: Math.max(...pts.map((p) => p.x)) + PAD,
      minY: Math.min(...pts.map((p) => p.y)) - PAD, maxY: Math.max(...pts.map((p) => p.y)) + PAD,
    };
  };
  /* The SHEET's own px-per-foot for a given frame + paper (NEW-1, V481(f)). Depends ONLY on
     the framed extent and the plan box — never on `view` — which is the whole point: it is
     what the label tier reasons at during an export pass, so two exports of the same plan
     taken at different zooms make identical label decisions. Falls back to the notional
     letter-landscape plan box the PNG path uses when no paper is named. Null → nothing to
     frame, and the label tier stays on the live view (the pre-NEW-1 behaviour). */
  const sheetLabelPpfFor = (frame, paper, orient, includeMetrics = true, page = null) => {
    const fe = exportFeetExtent(frame);
    if (!fe) return null;
    let plan;
    try {
      plan = printSheetLayout({
        paper: paper || "letter", orient: orient || "landscape",
        metricsPairs: printMetricPairs(), stormwaterBars: printStormwaterBars().length,
        includeMetrics, page,
      }).plan;
    } catch (_) { return null; } // a sheet-layout hiccup must never block the export itself
    return sheetLabelPpf({ extentWft: fe.maxX - fe.minX, extentHft: fe.maxY - fe.minY, planW: plan.w, planH: plan.h });
  };

  /* NEW-5's hard constraint, enforced in ONE place. Screen rendering culls to the viewport;
     an export must not. `buildExportSvg` clones the LIVE `<svg>`, so before it reads the DOM
     it flips the cull off and flushes a synchronous full render, then restores culling after
     the clone. flushSync is the whole point — a normal setState would land a frame later,
     i.e. after the clone, and the PDF would quietly print only what was on screen. If the
     flush can't run (an export triggered from inside a render/lifecycle), we fall back to
     rendering uncrossed rather than silently exporting a partial drawing.

     NEW-1 (V481(f)) — the SAME flush now also re-frames the LABEL tier onto the sheet's own
     scale (`labelPpf`), because culling only ever covered the geometry: every declutter gate,
     LOD line-drop and collision decision still read the live zoom, so a sheet exported while
     zoomed out silently shipped a building with no label. Note the pass runs even when
     culling is OFF (a small plan) — the label re-frame is needed on every export, not just
     the ones big enough to cull. */
  const withFullRender = (fn, labelPpf = null) => {
    if (!cullActive && !(labelPpf > 0)) return fn();
    let flushed = false;
    try { flushSync(() => setExportPass({ ppf: labelPpf > 0 ? labelPpf : 0 })); flushed = true; } catch (_) { /* fall through */ }
    try { return fn(); }
    finally { if (flushed) { try { flushSync(() => setExportPass(null)); } catch (_) { setExportPass(null); } } }
  };

  // `paper`/`orient` (the last two args) name the sheet the plan is headed for, so the label
  // tier can size itself to that paper. Omitted → the notional letter-landscape box (the PNG
  // case, and any caller that just wants the plan SVG).
  const buildExportSvg = (frame, includeOverlay, paper, exportAerial, exportOverlays, includeMapLayers, exportVectorOverlays, sheetPaper, sheetOrient, includeMetrics = true, pageOverride = null, includeBuildingsTable = true, includeScaleBar = true) =>
    withFullRender(
      () => buildExportSvgRaw(frame, includeOverlay, paper, exportAerial, exportOverlays, includeMapLayers, exportVectorOverlays, includeBuildingsTable, includeScaleBar),
      sheetLabelPpfFor(frame, sheetPaper, sheetOrient, includeMetrics, pageOverride),
    );

  const buildExportSvgRaw = (frame, includeOverlay = true, paper = PAL.paper, exportAerial = null, exportOverlays = null, includeMapLayers = true, exportVectorOverlays = null, includeBuildingsTable = true, includeScaleBar = true) => {
    if (!svgRef.current) return null;
    const fe = exportFeetExtent(frame);
    if (!fe) return null;
    const a = f2p({ x: fe.minX, y: fe.minY }), b = f2p({ x: fe.maxX, y: fe.maxY });
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    const clone = svgRef.current.cloneNode(true);
    clone.querySelectorAll('[data-export="skip"]').forEach((n) => n.remove());
    /* B2671412 — theme tokens (`var(--…)`) in colour attributes only resolve inside the live page; the sheet is rasterised or
       turned into annotations OUTSIDE it, so a road's median (and every other token-coloured band) printed as nothing.
       Inline the colours the screen is painting right now, once, before anything else reads the clone (PDF-PARITY). */
    const varFix = resolveCssVarsInTree(clone, documentVarLookup());
    if (varFix.unresolved.length) console.warn(`[export] ${varFix.unresolved.length} colour token(s) could not be resolved for the sheet: ${varFix.unresolved.slice(0, 5).join(", ")}`);
    /* NEW-1 — PARCELS IN FRONT is a SCREEN state (mapStack.parcelsOnTop): with the Parcels tool open the plan's own parcel +
       setback group is rendered after the annotations. The sheet shows the NORMAL order, so the group goes back into the slot
       the canvas left for it (PDF-PARITY: printing with the tool open prints what printing without it prints). */
    const topTier = clone.querySelector(`[${PARCEL_TIER_ATTR}="top"]`);
    const tierSlot = clone.querySelector(`[${PARCEL_TIER_SLOT_ATTR}]`);
    if (topTier && tierSlot) { topTier.removeAttribute(PARCEL_TIER_ATTR); tierSlot.replaceWith(topTier); }
    /* NEW-1 — THE MEASUREMENT VALUE INVARIANT, asserted here rather than left to review: a
       measurement must never print its geometry without its value. The `withFullRender` pass above
       lifts every zoom gate off measurement labels precisely so this can't happen, but the label
       re-frame is best-effort (a layout hiccup, or a `flushSync` that can't run mid-lifecycle,
       falls through), and the failure it would otherwise produce is the owner's Sylvestri sheet:
       anonymous marks where a number should be. So the last word belongs to the sheet — anything
       still carrying geometry without a number is OMITTED, not printed nameless.
       LOUD-FAILURE: a drop always warns; it is never a silent trim. */
    const { dropped } = enforceMeasureValueOnSheet(clone);
    if (dropped.length) flashWarn(droppedMeasureWarning(dropped), 8000);
    clone.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
    clone.setAttribute("preserveAspectRatio", "xMidYMid meet"); // scale to fill the box, centered
    clone.setAttribute("width", Math.round(w));
    clone.setAttribute("height", Math.round(h));
    clone.removeAttribute("style");
    // NEW-1 (B1804992) — clip EVERY layer drawn on the sheet to this exact box, explicitly. The
    // nested <svg>'s own viewBox already constrains layout, but the aerial's correctness never
    // depended on that clip — it's fetched/stitched pixel-exact to this frame (exportAerialForFrame)
    // — while every OTHER layer (the site plan's own parcels/elements/dimensions, every GIS raster
    // and vector overlay, sheet furniture) is just drawn somewhere in this same coordinate space and
    // relied on the viewBox clip alone. An explicit clip-path makes the crop a guarantee rather than
    // an assumption. `root` (not `clone`) is the container every insertBefore/appendChild/
    // querySelectorAll below targets, so nothing appended after this point — or already cloned in —
    // can land outside the frame the owner dragged.
    const NS = "http://www.w3.org/2000/svg";
    const clipId = `exportFrameClip${Math.random().toString(36).slice(2)}`;
    const clipDefs = document.createElementNS(NS, "defs");
    const clipPathEl = document.createElementNS(NS, "clipPath");
    clipPathEl.setAttribute("id", clipId);
    const clipRect = document.createElementNS(NS, "rect");
    clipRect.setAttribute("x", x); clipRect.setAttribute("y", y);
    clipRect.setAttribute("width", w); clipRect.setAttribute("height", h);
    clipPathEl.appendChild(clipRect);
    clipDefs.appendChild(clipPathEl);
    const root = document.createElementNS(NS, "g");
    root.setAttribute("clip-path", `url(#${clipId})`);
    while (clone.firstChild) root.appendChild(clone.firstChild); // reparent every cloned node (parcels, elements, dimensions, handles…) under the clip
    clone.appendChild(clipDefs);
    clone.appendChild(root);
    const bg = document.createElementNS(NS, "rect");
    bg.setAttribute("x", x); bg.setAttribute("y", y); bg.setAttribute("width", w); bg.setAttribute("height", h);
    bg.setAttribute("fill", paper); // PDF export passes white (screen cream wastes ink); PNG keeps the screen page colour
    root.insertBefore(bg, root.firstChild);
    // Include the aerial exactly when the map is showing it (B2589680 — it used to be "always, even if hidden on screen"),
    // placed beneath everything but the paper. Two sources (B735): when the LIVE
    // basemap is on, the on-screen aerial is a Leaflet tile <div> the SVG clone can't capture
    // (it's a sibling of the exported <svg>, tagged data-export="skip"), so the caller passes
    // `exportAerial` — a frame-exact snapshot synthesized from the SAME source's `export`
    // endpoint. Otherwise fall back to the persisted `underlay` (a dropped screenshot or a
    // from-map capture). Both place the image in the SAME feet frame as the parcels via f2p,
    // so it aligns exactly; the live <image> is tagged data-export-aerial so inlineImages can
    // raise a LOUD warning (never a silent white PDF) if the remote fetch is dropped.
    //
    // Fallback layering: when the live synth is used AND a RELIABLE local underlay exists (a
    // dropped screenshot — its src is a self-contained data: URL that inlineImages never drops),
    // draw that underlay UNDERNEATH the live aerial. If the live fetch is dropped, the underlay
    // still shows real imagery instead of white; if it succeeds it fully covers the underlay.
    const aerials = [];
    if (!aerialWantedOnSheet(showAerial)) {
      // B2589680 — the map is NOT showing the aerial, so neither does the sheet (the exhibit follows the map; there is no print-only switch)
    } else if (exportAerial) {
      if (underlay && typeof underlay.src === "string" && underlay.src.startsWith("data:")) aerials.push({ a: underlay, tag: false }); // reliable fallback, bottom
      aerials.push({ a: exportAerial, tag: true }); // live view, on top (the LOUD-FAILURE marker)
    } else if (underlay) {
      aerials.push({ a: underlay, tag: true });
    }
    let anchor = bg; // running insertion point; each new backdrop image goes right after the previous → bottom→top paint order
    if (aerials.length) {
      root.querySelectorAll('image:not([data-overlay-image]):not([data-export-overlay])').forEach((n) => n.remove()); // drop any live aerial copy — keep placed site-plan overlays + our GIS overlay images
      for (const { a, tag } of aerials) {
        const tl = f2p({ x: a.x, y: a.y });
        const sy = a.ftPerPxY || a.ftPerPx;
        const im = document.createElementNS("http://www.w3.org/2000/svg", "image");
        im.setAttribute("href", a.src);
        im.setAttributeNS("http://www.w3.org/1999/xlink", "href", a.src);
        im.setAttribute("x", tl.x); im.setAttribute("y", tl.y);
        im.setAttribute("width", a.imgW * a.ftPerPx * view.ppf);
        im.setAttribute("height", a.imgH * sy * view.ppf);
        im.setAttribute("preserveAspectRatio", "none");
        im.setAttribute("opacity", a.opacity ?? 1);
        if (tag) {
          im.setAttribute("data-export-aerial", "1"); // LOUD-FAILURE marker: a dropped fetch here must warn, not silently blank the PDF
          // B840: alternate-source (Esri↔USGS) /export URL — inlineImages retries this before dropping
          // the aerial when the primary source's dynamic render times out. Absent when the src is a
          // stitched data: URL (B839 fast path succeeded → no fetch, no fallback needed).
          if (a.fallbackSrc) im.setAttribute("data-fallback-href", a.fallbackSrc);
        }
        root.insertBefore(im, anchor.nextSibling);
        anchor = im;
      }
      // NEW-1 (2026-11-25) — the map's street names right above the aerial and below every GIS layer and the plan, the screen's own
      // order (Leaflet's vector-label pane sits over the imagery and under the overlay pane). Only with the live aerial it came with.
      const rn = exportAerial && exportAerial.roadNames;
      if (rn && aerials.some((x) => x.a === exportAerial)) {
        const tl = f2p({ x: rn.x, y: rn.y });
        const im = document.createElementNS(NS, "image");
        im.setAttribute("href", rn.src);
        im.setAttributeNS("http://www.w3.org/1999/xlink", "href", rn.src);
        im.setAttribute("x", tl.x); im.setAttribute("y", tl.y);
        im.setAttribute("width", rn.wFt * view.ppf);
        im.setAttribute("height", rn.hFt * view.ppf);
        im.setAttribute("preserveAspectRatio", "none");
        im.setAttribute("opacity", rn.opacity ?? 1);
        im.setAttribute("data-export-roadnames", rn.fallback ? "raster" : "vector");
        root.insertBefore(im, anchor.nextSibling);
        anchor = im;
      }
    }
    // GIS overlay LAYERS (FEMA floodplain, pipelines, wetlands, utilities, ground relief) — B739.
    // (NEW-1 second pass: the `under` band now lands OVER the default-band site-plan overlays — see `underInto`.)
    // Composited ABOVE the aerial and BELOW the drawn geometry + site-plan overlays, matching the
    // on-screen stacking (aerial tiles < GIS-overlay pane < SVG). Same feet frame + pixel grid as
    // the aerial (overlayExportPlacement shares aerialGeom), each at its layer opacity, in the
    // array's bottom→top order. Tagged data-export-overlay so inlineImages warns loudly (never
    // silently) if a layer's fetch is dropped; data-fallback-href = the direct-agency URL to retry
    // before dropping (when the same-origin proxy isn't serving).
    /* NEW-1 — the sheet composites the SAME THREE bands the screen does (PDF-PARITY):
     *   `under` → the running backdrop anchor, as before;
     *   `front` → into the plan SVG's own `data-gis-front-band` group, which is where a layer the
     *             user LIFTED with "Show above plan" sits on screen too: above the buildings,
     *             still under the printed labels;
     *   `over`  → appended AFTER the drawn plan, so a contour crosses a printed building exactly
     *             as it does on screen and a floodplain fill still can't bury one.
     * All three emitters take the band as an argument, so screen order and sheet order cannot
     * drift apart. LOUD-FAILURE: if the front anchor is missing from the clone (a canvas without
     * an origin never renders one), a lifted layer falls back to `over` WITH a console warning
     * rather than silently printing underneath the plan it was lifted out of. */
    const overRaster = [], overVector = [];
    const frontAnchor = root.querySelector(`[${FRONT_BAND_ATTR}]`);
    /* NEW-1 second pass (B2671190 ×2) — the `under` band goes INTO the plan's own `data-gis-area-band` group, which sits right after the default-band
     * references: on screen a fill paints over a dropped reference picture, so on paper it does too. A sheet without the anchor (a canvas without an
     * origin never renders one — and has no GIS layers to print) keeps the old place, right above the aerial, with a warning. */
    const areaAnchor = root.querySelector(`[${AREA_BAND_ATTR}]`);
    let areaWarned = false;
    const underInto = (node) => {
      if (areaAnchor) { areaAnchor.appendChild(node); return; }
      if (!areaWarned) { areaWarned = true; console.warn(`[export] the sheet has no ${AREA_BAND_ATTR} anchor — GIS area fills print under the reference pictures`); }
      root.insertBefore(node, anchor.nextSibling); anchor = node;
    };
    const bandOf = (o) => {
      const want = o.band || (o.over ? "over" : "under");
      if (want !== "front") return want;
      if (frontAnchor) return "front";
      console.warn(`[export] "${o.label || o.id}" is lifted above the plan but the sheet has no ${FRONT_BAND_ATTR} anchor — printing it over the plan instead`);
      return "over";
    };
    const placeRaster = (list, append) => {
      for (const o of list) {
        const tl = f2p({ x: o.x, y: o.y });
        const sy = o.ftPerPxY || o.ftPerPx;
        const im = document.createElementNS("http://www.w3.org/2000/svg", "image");
        im.setAttribute("href", o.src);
        im.setAttributeNS("http://www.w3.org/1999/xlink", "href", o.src);
        im.setAttribute("x", tl.x); im.setAttribute("y", tl.y);
        im.setAttribute("width", o.imgW * o.ftPerPx * view.ppf);
        im.setAttribute("height", o.imgH * sy * view.ppf);
        im.setAttribute("preserveAspectRatio", "none");
        im.setAttribute("opacity", o.opacity ?? 1);
        im.setAttribute("data-export-overlay", "1"); // LOUD-FAILURE marker
        im.setAttribute("data-layer-id", o.id);
        if (o.label) im.setAttribute("data-layer-label", o.label);
        if (o.fallbackSrc) im.setAttribute("data-fallback-href", o.fallbackSrc);
        if (append === "front") frontAnchor.appendChild(im);
        else if (append) root.appendChild(im);
        else underInto(im);
      }
    };
    if (includeMapLayers && exportOverlays && exportOverlays.length) {
      const byBand = (b) => exportOverlays.filter((o) => bandOf(o) === b);
      placeRaster(byBand("under"), false);
      placeRaster(byBand("front"), "front");
      overRaster.push(...byBand("over"));
    }
    // GIS VECTOR/client layers (B745): transmission, road-authority, county/city/ETJ boundaries,
    // contours, drainage arrows, OSM/Mapillary points. No server image — each layer's lat/lon
    // geometry (gathered live in exportVectorOverlaysForFrame) is reprojected into the SAME feet
    // frame via lngLatRingToFeet → f2p and redrawn as styled SVG, composited at the SAME z-anchor
    // as the raster overlays (above them, below the drawn geometry). Colors/weights ride from the
    // live layer (PDF-PARITY); stroke weights ride the export thinning pass like every plan line.
    const projectLngLat = (ll) => f2p(lngLatRingToFeet([ll], origin.lon, origin.lat)[0]); // the ONE projection seam
    const placeVector = (list, append) => {
      for (const v of list) {
        const { svg, skipped } = buildOverlayVectorFragment(v.features, projectLngLat, { opacity: v.opacity, labels: v.labels, casing: true });
        if (skipped) console.warn(`[export] ${v.label || v.id}: ${skipped} vector feature(s) skipped (non-finite projection)`);
        if (!svg) continue;
        const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
        g.setAttribute("data-export-vector", "1");
        g.setAttribute("data-layer-id", v.id);
        if (v.label) g.setAttribute("data-layer-label", v.label);
        g.innerHTML = svg; // inline SVG fragment — same innerHTML idiom as the sheet furniture below
        if (append === "front") frontAnchor.appendChild(g);
        else if (append) root.appendChild(g);
        else underInto(g);
      }
    };
    if (includeMapLayers && exportVectorOverlays && exportVectorOverlays.length) {
      const byBand = (b) => exportVectorOverlays.filter((v) => bandOf(v) === b);
      placeVector(byBand("under"), false);
      placeVector(byBand("front"), "front");
      overVector.push(...byBand("over"));
    }
    // Site-plan overlays (B72) obey the print dialog's "Print overlay" toggle (B131):
    // off → drop every placed overlay raster (its editor chrome + any unsynced
    // placeholder already left via data-export="skip"); on → the cloned <image>s keep
    // their exact on-screen transform — feet→pixel position, scale, rotation, opacity,
    // and the rasterized page — composited above the aerial backdrop in the same z-order.
    if (!includeOverlay) root.querySelectorAll('[data-overlay-image]').forEach((n) => n.remove());
    // Sheet furniture for the export — a measurement-grade graphic scale bar
    // (bottom-right) and a north arrow (top-left), both on a translucent
    // legibility plate. Sized in OUTPUT units and anchored to the export FRAME
    // (lib/sheetFurniture.js) so they sit fully inside a safe-area inset, never
    // clip, and print at a fixed physical size on the page — unlike the screen
    // overlays (data-export="skip", already removed above) which are sized for the
    // live viewport. ftPerUnit = feet per viewBox user unit (one foot == view.ppf
    // user units). The planner canvas is north-up, so the arrow points straight up.
    // NEW-1 no-occlude: bounding boxes (in viewBox px) of the plan's development
    // content, padded for the red dimension labels that sit just outside each edge,
    // so furniture is placed in the emptiest corner and can never land on a building.
    const dimPad = Math.min(w, h) * 0.02;
    const obstacles = [];
    els.forEach((e) => {
      if (!DEV_TYPES.includes(e.type)) return;
      const ring = e.points || elCorners(e);
      if (!ring || !ring.length) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      ring.forEach((p) => { const q = f2p(p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); });
      obstacles.push({ x: x0 - dimPad, y: y0 - dimPad, w: (x1 - x0) + 2 * dimPad, h: (y1 - y0) + 2 * dimPad });
    });
    /* The OVER band — appended after every drawn element, before the sheet furniture, so the
     * scale bar and north arrow still read on top of everything (they are chrome, not data). */
    if (overRaster.length) placeRaster(overRaster, true);
    if (overVector.length) placeVector(overVector, true);
    const furn = document.createElementNS("http://www.w3.org/2000/svg", "g");
    furn.setAttribute("font-family", "Inter, system-ui, sans-serif");
    furn.setAttribute("data-furniture", "1"); // skip the export stroke-thinning pass — sized with its own hairlines
    // NEW-1 — deliberately NOT `pal: PAL`. PAL is the app's LIVE theme, and a printed sheet must
    // stay paper-colored regardless of whether the app happened to be in dark mode when Download
    // was pressed — a dark-inked or dark-plated scale bar on a PDF would be worse than the
    // on-screen bug this fixes. Passing no pal lets scaleBarPlate/northArrowPlate fall back to
    // their own fixed, print-safe ink/plate defaults (sheetFurniture.js), same as they always have.
    // B1934529 — the compact "Buildings" SF inset, same corner-placement family as the scale bar
    // / north arrow above (a THIRD no-occlude corner). `includeBuildingsTable` is the compose
    // screen's own Content toggle (default on); a plan with no buildings never reserves a plate
    // regardless of the toggle (buildingSfRows returns an empty rows array, and furnitureLayout
    // treats that identically to omitting it — no corner spent, nothing drawn).
    const bldgTable = includeBuildingsTable ? buildingSfRows(els) : { rows: [], total: 0 };
    furn.innerHTML = buildSheetFurnitureSvg({ x, y, w, h, ftPerUnit: 1 / view.ppf, fmtFeet: f0, pal: {}, obstacles, buildingRows: bldgTable.rows, buildingTotal: bldgTable.total, fmtSf: f0, showScaleBar: includeScaleBar !== false });
    root.appendChild(furn);
    return { clone, w, h };
  };
  // Export-time presentation pass (NEW-2 / NEW-3, 2026-06-29). Operates on the CLONE
  // only — the live canvas is never touched. `sheetScale` = centi-inches of paper per
  // one viewBox unit (the sheet-fit factor), so strokes can be retargeted to a real
  // physical drafting weight that no longer depends on the zoom at print time:
  //   • NEW-2 — every plan stroke (object lines, surface edges, parking/dock striping,
  //     dimension lines + their label halos) is thinned to a crisp point weight,
  //     preserving the hierarchy; the furniture group is skipped (its own hairlines).
  //   • NEW-3 — the dark "X ac" acreage pill becomes haloed exhibit text (no UI pill),
  //     dock aprons lighten, and the building drop-shadow filter is dropped (a soft
  //     blur shadow reads as screen chrome on a printed exhibit).
  const restyleExportClone = (root, sheetScale) => {
    if (!root) return;
    // NEW-3: acreage chips → exhibit annotation (dark ink + white halo, no pill).
    // NEW-3 (measurements): the selector is the ATTRIBUTE, not one of its values, so a
    // measurement's summary chip (data-print-chip="measure") restyles for paper through this
    // exact path — one print treatment for every chip on the drawing, not a parallel one that
    // could drift. The plate (data-chip-bg) carries both the dark fill AND the measurement's
    // coloured keyline, so dropping it drops all of the screen chrome in one step; the
    // measurement's own line keeps the colour on paper. The subordinate detail line is marked
    // data-chip-sub and prints a shade lighter so the headline still leads.
    root.querySelectorAll("[data-print-chip]").forEach((g) => {
      g.querySelectorAll("[data-chip-bg]").forEach((bg) => bg.remove());
      g.querySelectorAll("[data-chip-text]").forEach((t) => {
        t.setAttribute("fill", PAL.ink);
        t.setAttribute("stroke", "#ffffff");
        t.setAttribute("stroke-width", "3"); // normalized by the stroke-thinning pass below
        t.setAttribute("paint-order", "stroke");
        if (t.style) { t.style.fill = ""; t.style.fontWeight = "600"; }
        // The subordinate line stays subordinate on paper: same ink, lighter weight + opacity,
        // so the headline number still reads first at arm's length.
        if (t.hasAttribute("data-chip-sub")) {
          t.setAttribute("opacity", "0.72");
          if (t.style) t.style.fontWeight = "500";
        }
      });
    });
    // NEW-3 secondary: lighten dock aprons so building faces don't read busy.
    root.querySelectorAll("[data-dock-apron]").forEach((r) => r.setAttribute("fill-opacity", "0.55"));
    // NEW-3 secondary: drop the building drop-shadow on paper (crisp poché, not a blur).
    root.querySelectorAll('[filter="url(#bldgShadow)"]').forEach((g) => g.removeAttribute("filter"));
    // NEW-2: retarget every stroke to a physical drafting weight (skip the furniture).
    // NEW-1 (V481(f)): round to SIGNIFICANT figures, not fixed decimals. A clone unit is
    // "one foot × the live zoom", so on a wide-zoom export the retargeted widths are all a
    // few hundredths of a unit — and a 3-decimal round collapsed distinct drafting weights
    // (parcel outline, setback dash, striping) onto the SAME number, flattening the line
    // hierarchy the retarget exists to preserve. Six significant figures is unit-agnostic.
    const r6 = (n) => String(Number(Number(n).toPrecision(6)));
    if (sheetScale > 0) {
      root.querySelectorAll("*").forEach((node) => {
        if (typeof node.closest === "function" && node.closest("[data-furniture]")) return;
        // GIS overlay ink (B2095745) has its OWN print treatment: firm physical weight + casing + opacity floor.
        // The plan-stroke retarget below would print a layer's weight-2 line at 0.6 pt and 0.55 alpha over a
        // dark aerial — drawn on screen, invisible on paper.
        if (typeof node.closest === "function" && node.closest("[data-export-vector]")) {
          const tag = node.tagName && node.tagName.toLowerCase();
          if (tag === "text") { // B2589346: layer labels print at a physical size (7 pt + halo), never "11 clone units" (a zone code once printed a fifth of the sheet tall on a tight frame)
            node.setAttribute("font-size", r6(overlayLabelFontSize(sheetScale)));
            node.setAttribute("stroke-width", r6(overlayLabelHalo(sheetScale)));
          }
          if (tag === "path" || tag === "circle") {
            const authored = parseFloat(node.getAttribute("stroke-width"));
            const isCase = node.hasAttribute("data-vcase");
            if (tag === "circle") {
              const nr = overlayPointRadius(parseFloat(node.getAttribute("r")), sheetScale);
              if (Number.isFinite(nr)) node.setAttribute("r", r6(nr));
              node.setAttribute("stroke", "white");
              node.setAttribute("stroke-width", r6(overlayKeylineWidth(sheetScale)));
              node.setAttribute("stroke-opacity", "0.95");
              node.setAttribute("fill-opacity", String(overlayPrintOpacity(node.getAttribute("fill-opacity"))));
            } else if (node.getAttribute("fill") === "none" || isCase) {
              const nw = overlayStrokeWidth(authored, sheetScale, { casing: isCase });
              if (Number.isFinite(nw)) node.setAttribute("stroke-width", r6(nw));
              if (!isCase) node.setAttribute("stroke-opacity", String(overlayPrintOpacity(node.getAttribute("stroke-opacity"))));
              const da = node.getAttribute("stroke-dasharray");
              if (da && /[\d.]/.test(da) && authored > 0 && Number.isFinite(nw)) {
                const f = nw / authored;
                const scaled = da.trim().split(/[\s,]+/).map((n) => parseFloat(n) * f).filter((v) => Number.isFinite(v)).map((v) => Number(Number(v).toPrecision(6)));
                if (scaled.length) node.setAttribute("stroke-dasharray", scaled.join(" "));
              }
            } else {
              // polygon outline: same weight rule, fill left exactly as authored.
              const nw = overlayStrokeWidth(authored, sheetScale);
              if (Number.isFinite(nw)) node.setAttribute("stroke-width", r6(nw));
            }
          }
          return;
        }
        // A label HALO belongs to its letters, not to the line work (B2671435 recurrence, 2026-12-22): rebuild it from
        // its stamped fraction of the font size, never retarget it to a drafting weight (that printed a trailer label's
        // halo under half its screen width, so the stall lines ran through the letters on paper).
        const haloEmAttr = node.getAttribute && node.getAttribute("data-halo-em");
        if (haloEmAttr) {
          const hw = haloWidthForPrint(haloEmAttr, parseFloat(node.getAttribute("font-size")));
          if (hw != null) { node.setAttribute("stroke-width", r6(hw)); return; }
        }
        const cur = node.getAttribute && node.getAttribute("stroke-width");
        if (cur != null && cur !== "") {
          const nw = printStrokeWidth(parseFloat(cur), sheetScale);
          if (Number.isFinite(nw)) node.setAttribute("stroke-width", r6(nw));
        }
        // Inline-style stroke widths (rare here, but the chip/label paths use style).
        if (node.style && node.style.strokeWidth) {
          const nw = printStrokeWidth(parseFloat(node.style.strokeWidth), sheetScale);
          if (Number.isFinite(nw)) node.style.strokeWidth = `${r6(nw)}px`;
        }
        // Keep dashes proportional to the now-thinner strokes. Filter out any token
        // that doesn't parse (a stray/trailing separator) so we never emit "NaN".
        // B2671417 (2026-12-17): ONE sheet-wide factor (`printDashScale`), never each stroke's own CLAMPED width
        // ratio — a line and its casing (or two neighbouring setback rings at different weights) must keep the
        // same dash on paper; a thin line clamped up to the print minimum used to get longer dashes than its casing.
        const da = node.getAttribute && node.getAttribute("stroke-dasharray");
        if (da && /[\d.]/.test(da) && cur != null && cur !== "") {
          const f = printDashScale(sheetScale);
          if (Number.isFinite(f) && f > 0) {
            const scaled = da.trim().split(/[\s,]+/).map((n) => parseFloat(n) * f).filter((v) => Number.isFinite(v)).map((v) => Number(Number(v).toPrecision(6)));
            if (scaled.length) node.setAttribute("stroke-dasharray", scaled.join(" "));
          }
        }
      });
    }
  };
  // Rasterizing/printing an SVG can't fetch remote resources, so inline every
  // <image> (the aerial) as a data URL first. Drops any that are CORS-blocked.
  // A single slow/hung image fetch used to stall print prep on "Preparing print…" for
  // up to a minute (B202): the fetches ran one-by-one with no timeout, so any image
  // that hung through the TLS-inspection proxy blocked the whole prep. Now each fetch
  // is time-boxed (AbortController) and they all run in parallel, so worst-case prep is
  // ~INLINE_TIMEOUT_MS, not unbounded. On timeout/CORS/non-200 we drop the image (PNG)
  // or keep its remote href (print can still load it natively).
  const INLINE_TIMEOUT_MS = 8000;
  // The aerial (data-export-aerial) gets its OWN, much longer budget than the small tile/overlay
  // fetches (B840). Its src can be a slow dynamic /export render (Esri's World_Imagery/export took
  // >8s on the owner's normal large frame — AbortError @ 8015ms — so the shared 8s cap dropped it
  // and the sheet printed white). A per-image budget + one retry rescues the common case without
  // slowing the many small fetches. B839's tile-stitch makes this the rare fallback, not the norm.
  const AERIAL_INLINE_TIMEOUT_MS = 22000;
  // Fetch one URL and return it as a data: URL, time-boxed by its own AbortController so a hung
  // request can't stall the whole (parallel) inline pass. Retries once on an aborted (timed-out)
  // attempt. Throws on timeout/CORS/non-200 after the last attempt.
  const fetchAsDataUrl = async (url, { timeout = INLINE_TIMEOUT_MS, retries = 0 } = {}) => {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const blob = await fetch(url, { mode: "cors", signal: ctrl.signal }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); });
        return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      } catch (e) { lastErr = e; } finally { clearTimeout(timer); }
    }
    throw lastErr;
  };
  // Returns { aerialDropped, overlaysDropped } (B735/B739, LOUD-FAILURE): the aerial <image>
  // (data-export-aerial) or any GIS overlay <image> (data-export-overlay) that couldn't be
  // fetched/inlined is dropped and reported, so the caller warns the user instead of silently
  // handing them a sheet missing the satellite or a floodplain/pipeline layer they turned on.
  // A GIS overlay first tries its (same-origin proxy) href, then retries the direct-agency URL
  // (data-fallback-href) before dropping — mirroring the live layer's proxy→direct fail-open.
  const inlineImages = async (root, dropOnFail = true) => {
    const XL = "http://www.w3.org/1999/xlink";
    const imgs = [...root.querySelectorAll("image")];
    let aerialDropped = false;
    const overlaysDropped = [];
    await Promise.all(imgs.map(async (img) => {
      let href = img.getAttribute("href") || img.getAttributeNS(XL, "href");
      // B749 — a placed overlay may be showing a TRANSIENT hi-res object URL (blob:) while zoomed in;
      // that URL is session-local and could be revoked mid-export → a silently dropped overlay. Swap it
      // for the overlay's PERSISTED base raster (a data: URL) so the export always has valid, inline-able
      // bytes (LOUD-FAILURE / PDF-PARITY — the export uses the same picture, never nothing).
      if (href && href.startsWith("blob:") && img.hasAttribute("data-overlay-id")) {
        const ov = stateRef.current.sheetOverlays.find((o) => o.id === img.getAttribute("data-overlay-id"));
        if (ov && ov.src) { img.setAttribute("href", ov.src); img.removeAttributeNS(XL, "href"); href = ov.src; }
      }
      if (!href || href.startsWith("data:")) return;
      const isAerial = img.hasAttribute("data-export-aerial");
      const isOverlay = img.hasAttribute("data-export-overlay");
      const fallback = img.getAttribute("data-fallback-href");
      // B840: the aerial gets a longer budget + one retry; on failure it, like an overlay, retries
      // its data-fallback-href — for the aerial that's the ALTERNATE source (Esri↔USGS), which
      // renders the same frame far faster (USGS /export was ~4s where Esri timed out), so a slow
      // primary source is rescued silently instead of dropping to a background-less sheet.
      const opts = isAerial ? { timeout: AERIAL_INLINE_TIMEOUT_MS, retries: 1 } : {};
      try {
        let dataUrl;
        try { dataUrl = await fetchAsDataUrl(href, opts); }
        catch (e) { if ((isOverlay || isAerial) && fallback) dataUrl = await fetchAsDataUrl(fallback, opts); else throw e; }
        img.setAttribute("href", dataUrl); img.removeAttributeNS(XL, "href");
      } catch (_) {
        if (dropOnFail) {
          img.remove();
          if (isAerial) aerialDropped = true;
          else if (isOverlay) overlaysDropped.push(img.getAttribute("data-layer-label") || img.getAttribute("data-layer-id") || "a map layer");
        }
      }
    }));
    return { aerialDropped, overlaysDropped };
  };
  // Per-tile budget for the B839 stitch. Tiles are small, static, CDN/browser-cached (many already
  // warm from the live map), so this is generous; a tile that misses it fails the strict stitch and
  // we fall back to the dynamic /export path (B840). Tries each tile twice.
  const AERIAL_TILE_TIMEOUT_MS = 8000;
  // Load ONE tile as a canvas-clean <img> (crossOrigin — Esri/USGS send Access-Control-Allow-Origin:*
  // so drawing it never taints the canvas), time-boxed, retried once. Rejects on error/timeout.
  // This is the STRICT base-fetch loader — the sharpen pass below (B550512) uses its own
  // fetchTileImageByDeadline, deliberately NOT this one (see its header for why).
  const fetchTileImage = (url) => new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => { img.onload = img.onerror = null; img.src = ""; onFail(); }, AERIAL_TILE_TIMEOUT_MS);
      const onFail = () => { clearTimeout(timer); if (++tries <= 1) attempt(); else reject(new Error("tile load failed")); };
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = onFail;
      img.src = url;
    };
    attempt();
  });
  // B550512 — the ONE wall-clock ceiling for the "reach one zoom level sharper" attempt below.
  // Owner's constraint, verbatim: fine at +1s, not fine at +5s — treat 1000ms as a ceiling to
  // design against, not a target to approach. Export-time only; nothing here runs on a pan/zoom/edit.
  const AERIAL_DEEPEN_BUDGET_MS = 1000;
  // Load ONE tile against a SHARED deadline, and — this is the part that matters — GENUINELY ABORT
  // it the instant the deadline passes (blank `img.src`, drop the handlers), the same technique
  // fetchTileImage's own timeout already uses. A first version raced fetchTileImage's PROMISE and
  // simply stopped awaiting it on timeout; the underlying request kept running regardless (up to its
  // own 8s budget), and a worker lane immediately started ANOTHER one — so under real load the count
  // of genuinely in-flight-but-abandoned requests kept growing well past DEEPEN_CONCURRENCY, and that
  // untracked pile is what starved the base fetch a second way (measured: 6s+ for a call that should
  // cut off near 1000ms). Aborting on timeout is what makes "at most DEEPEN_CONCURRENCY in flight" an
  // actual invariant instead of a lower bound.
  const fetchTileImageByDeadline = (url, deadline) => new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.fetchPriority = "low";
    let done = false;
    const finish = (result) => { if (done) return; done = true; clearTimeout(timer); img.onload = img.onerror = null; resolve(result); };
    const timer = setTimeout(() => { img.src = ""; finish(null); }, Math.max(0, deadline - Date.now()));
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
  // At most this many deepen-tile requests are ever in flight AT ONCE (a small worker pool, not a
  // Promise.all burst). MEASURED, not assumed: a burst of 150-240 simultaneous requests — the size
  // a real "one zoom level deeper" frame needs — starves the connection pool badly enough that even
  // the STRICT base fetch (which the whole export depends on) slowed from its normal sub-second time
  // to multiple seconds, and the deadline race itself lost precision under the contention (a clean
  // ~1000ms cutoff measured in isolation drifted to 4s+ once real tile decode + hundreds of pending
  // streams were in the mix — reproduced with both an HTTP/1.1 mock, capped at Chromium's ~6
  // connections per origin, and an HTTP/2 mock at Node's default 100-stream cap). Bounding OUR OWN
  // concurrency removes the dependency on guessing the transport's limit: a small worker pool can
  // never contend with the base fetch and stays fast under either protocol.
  const DEEPEN_CONCURRENCY = 24;
  const mapWithConcurrency = async (items, limit, worker) => {
    const results = new Array(items.length);
    let next = 0;
    const lane = async () => { while (next < items.length) { const i = next++; results[i] = await worker(items[i], i); } };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
    return results;
  };
  // B839 — stitch the source's cached XYZ tiles into a frame-exact data: URL covering `bbox`. Picks a
  // print-crisp zoom (≤ the source's native ceiling), fetches every covering tile in parallel, crops
  // to the exact bbox pixel box, and returns a JPEG data URL. STRICT: if any tile can't be loaded we
  // return null (clean output — the caller then tries the alternate source, then the dynamic /export
  // fallback), rather than stitching a gappy sheet. Returns null on any DOM/canvas error too.
  //
  // B550512 — layered on top, a BUDGET-DRIVEN sharpen pass, not a bigger fixed pixel cap. The base
  // zoom above is picked to keep the TILE COUNT bounded (maxPx 3072), which is the right call for
  // fetch cost but leaves a big frame capped below the source's native resolution even though sharper
  // tiles exist. Re-fetching two zoom levels deeper for the WHOLE frame was measured and rejected
  // (16x the tiles — an order of magnitude over budget on a normal view); instead this tries exactly
  // ONE zoom level deeper (≈2x linear resolution — the same ratio the live map's `detectRetina`
  // uplift uses, B170) for the SAME frame, in parallel with the base fetch, capped at
  // AERIAL_DEEPEN_BUDGET_MS. Esri/USGS serve no same-URL @2x tile (verified against World_Imagery's
  // own tileInfo — one fixed 256px/96dpi tile set), so a deeper zoom is the only lever. Whichever
  // sharp tiles land within budget are drawn over the (upscaled) base image; any that don't are left
  // as the base — never a hole, never a wait past the budget, and a no-op (zero extra fetches) once
  // the base pick is already at the source's native ceiling (deepenZoomFor → null).
  const stitchAerialDataUrl = async (bm, bbox, mime = "image/jpeg") => { // mime: a TRANSPARENT layer (the road-names fallback) stitches to PNG
    try {
      const z = pickAerialTileZoom(bbox, { maxNative: bm.maxNative, maxPx: 3072 });
      const grid = aerialTileGrid(bbox, z);
      if (!grid.tiles.length) return null;
      const deepenZ = deepenZoomFor(z, bm.maxNative);
      const deepenGrid = deepenZ ? aerialTileGrid(bbox, deepenZ) : null;
      // BASE tiles are DISPATCHED FIRST — `img.src=` for all of them runs before a single deepen
      // request is created. This is not cosmetic ordering: a Priority Hint only re-sorts requests
      // still WAITING to be dispatched, it cannot pre-empt one already holding a connection. On a
      // busy per-origin connection queue (~6 concurrent over HTTP/1.1), firing the larger deepen
      // swarm first let its low-priority tiles grab every slot before the base tiles even reached
      // the queue, delaying the STRICT base fetch itself (measured: 3s+ instead of its normal
      // sub-second time). Queuing base first, still with no `await` between the two `Promise.all`s
      // below, keeps them running in the same window (bounded added latency) while guaranteeing
      // the base fetch is never the one left waiting.
      const loadedPromise = Promise.all(grid.tiles.map(async (t) => {
        const url = bm.tiles.replace("{z}", z).replace("{y}", t.y).replace("{x}", t.x);
        try { return { t, img: await fetchTileImage(url) }; } catch (_) { return { t, img: null }; }
      }));
      const deepenDeadline = Date.now() + AERIAL_DEEPEN_BUDGET_MS;
      const sharpPromise = deepenGrid && deepenGrid.tiles.length
        ? mapWithConcurrency(deepenGrid.tiles, DEEPEN_CONCURRENCY, async (t) => {
            const url = bm.tiles.replace("{z}", deepenZ).replace("{y}", t.y).replace("{x}", t.x);
            const img = await fetchTileImageByDeadline(url, deepenDeadline);
            return img ? { t, img } : null;
          })
        : null;
      const loaded = await loadedPromise;
      if (loaded.some((r) => !r.img)) return null; // any missing BASE tile → fall back (never a gappy exhibit)
      const canvas = document.createElement("canvas");
      canvas.width = grid.canvasW; canvas.height = grid.canvasH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      for (const { t, img } of loaded) ctx.drawImage(img, Math.round(t.dx), Math.round(t.dy), 256, 256);
      if (sharpPromise) {
        const arrived = (await sharpPromise).filter(Boolean);
        if (arrived.length) {
          const sc = document.createElement("canvas");
          sc.width = deepenGrid.canvasW; sc.height = deepenGrid.canvasH;
          const sctx = sc.getContext("2d");
          if (sctx) {
            sctx.drawImage(canvas, 0, 0, sc.width, sc.height); // base, upscaled — covers every cell the sharp fetch missed
            for (const { t, img } of arrived) sctx.drawImage(img, Math.round(t.dx), Math.round(t.dy), 256, 256);
            const sharpOut = sc.toDataURL(mime, 0.92);
            releaseCanvas(canvas); releaseCanvas(sc);
            return sharpOut;
          }
        }
      }
      // NEW-5 — the stitched aerial can run to many megapixels; encode, then hand the buffer back.
      const out = canvas.toDataURL(mime, 0.92);
      releaseCanvas(canvas);
      return out;
    } catch (_) { return null; }
  };
  // Synthesize a frame-exact aerial for the export (B735). The live basemap is a Leaflet tile <div>
  // the exported SVG can't capture, so when it's on we build ONE image covering exactly the printed
  // area, placed in the same feet frame as the parcels (aerialPlacement reverses feetExtentToBbox
  // exactly) so it aligns pixel-for-pixel. Two ways to source those pixels:
  //   • B839 FAST PATH — stitch the active source's cached XYZ tiles into a data: URL (the same fast,
  //     pre-rendered tiles the live map shows; no slow dynamic render, no inline timeout). Try the
  //     active source, then the alternate.
  //   • FALLBACK — if stitching fails, return the dynamic /export placement (remote src) + the
  //     alternate source as data-fallback-href, rescued by B840's longer inline budget + one retry.
  // A source that's genuinely unreachable still ends in a dropped aerial + a loud warning (never a
  // silent white sheet — LOUD-FAILURE). Returns null when there's no live basemap to capture (then
  // buildExportSvg falls back to any dropped/from-map underlay). Async (B839 tile fetches).
  const exportAerialForFrame = async (frame, labelPpf = null) => {
    if (!origin || !basemapOn || !aerialWantedOnSheet(showAerial)) return null; // B2589680 — no fetch/stitch for an aerial the map is not showing
    const withRoads = async (aerial) => (aerial ? { ...aerial, roadNames: await exportRoadNamesForFrame(frame, labelPpf) } : aerial);
    const bm = BASEMAPS[basemapSrc] || BASEMAPS.esri;
    // Use the SAME extent buildExportSvg crops to (dev → parcels → underlay), so a parcels-only
    // site (deed imported, no massing yet) over the live basemap still gets its aerial — the old
    // dev-only guard returned null there and silently exported white (B735 review, all 4 lenses).
    const ext = exportFeetExtent(frame);
    if (!ext) return null;
    // ⚠ ARG-ORDER LANDMINE: feetExtentToBbox takes (ext, LAT, LON) but aerialPlacement takes
    // (bbox, LON, LAT) — latitude and longitude are swapped between the two. Keep them exactly
    // as written; flipping either pair silently offsets the aerial by thousands of feet.
    const bbox = feetExtentToBbox(ext, origin.lat, origin.lon);
    // maxPx 2400 (> the underlay's 1800) keeps the print-DPI raster crisp; ArcGIS export
    // caps at 4096, so this stays well inside the limit for any single sheet.
    const placement = aerialPlacement(bbox, origin.lon, origin.lat, { exportBase: bm.export, maxPx: 2400 });
    const altKey = basemapSrc === "usgs" ? "esri" : "usgs";
    const altBm = BASEMAPS[altKey];
    // B839 fast path: stitch cached tiles (active source, then alternate) into a data: URL.
    const stitched = (await stitchAerialDataUrl(bm, bbox)) || (altBm ? await stitchAerialDataUrl(altBm, bbox) : null);
    if (stitched) return withRoads({ ...placement, src: stitched, opacity: 1, fromMap: true });
    // Fallback: dynamic /export URL + the alternate source as the inline retry (B840).
    const altSrc = altBm ? aerialPlacement(bbox, origin.lon, origin.lat, { exportBase: altBm.export, maxPx: 2400 }).src : null;
    return withRoads({ ...placement, opacity: 1, fromMap: true, fallbackSrc: altSrc });
  };
  /* NEW-1 (2026-11-25) — the map's public street names (and the road lines drawn with them) on the sheet, exactly when the Site Plan
     map shows them: Layers → Map Base → Road Names on AND the aerial showing (the same two facts that put them on screen; there is no
     print-only switch). On screen they are a WebGL canvas the SVG clone cannot capture, so the sheet renders its own copy with the SAME
     style at the SHEET's scale (`labelPpf`, the label tier's px-per-foot) — see shared/basemaps/roadNamesSnapshot.js. If the vector
     source cannot be reached the sheet falls back to the same Esri road-names raster the screen falls back to; if that fails too the
     sheet prints without them and SAYS so (LOUD-FAILURE). Returns { x, y, wFt, hFt, src, opacity, fallback } in plan feet, or null. */
  const exportRoadNamesForFrame = async (frame, labelPpf) => {
    if (!roadNamesOn || !origin) return null;
    const ext = exportFeetExtent(frame);
    if (!ext) return null;
    const ppf = labelPpf > 0 ? labelPpf : view.ppf;
    const plan = roadNamesSnapshotPlan({ extentWft: ext.maxX - ext.minX, extentHft: ext.maxY - ext.minY, labelPpf: ppf, lat: origin.lat });
    if (!plan) return null; // a frame too wide for the Site Plan map to draw roads at all (the screen's own zoom gate)
    const opacity = Number.isFinite(roadNamesOpacity) ? roadNamesOpacity : 1;
    try {
      const [cLat, cLon] = feetToLatLng({ x: (ext.minX + ext.maxX) / 2, y: (ext.minY + ext.maxY) / 2 }, origin.lat, origin.lon);
      const snap = await renderRoadNamesSnapshot({ center: { lat: cLat, lon: cLon }, plan });
      const [nw, se] = lngLatRingToFeet([[snap.bounds.west, snap.bounds.north], [snap.bounds.east, snap.bounds.south]], origin.lon, origin.lat);
      return { x: Math.min(nw.x, se.x), y: Math.min(nw.y, se.y), wFt: Math.abs(se.x - nw.x), hFt: Math.abs(se.y - nw.y), src: snap.src, opacity, fallback: false };
    } catch (e) {
      console.error("[export] road names: vector render failed — trying the raster road names", e);
    }
    const bbox = feetExtentToBbox(ext, origin.lat, origin.lon);
    const stitched = await stitchAerialDataUrl({ tiles: ROAD_NAMES_TILES.url, maxNative: ROAD_NAMES_TILES.maxNative }, bbox, "image/png");
    if (stitched) {
      const p = aerialPlacement(bbox, origin.lon, origin.lat, { maxPx: 2400 });
      return { x: p.x, y: p.y, wFt: p.imgW * p.ftPerPx, hFt: p.imgH * (p.ftPerPxY || p.ftPerPx), src: stitched, opacity, fallback: true };
    }
    flashWarn("⚠ Couldn't load the street names from the map, so this sheet was exported without them. Your plan and the aerial are included.", 8000);
    return null;
  };
  // Synthesize frame-exact images for the LIVE GIS overlay layers (FEMA floodplain, TxRRC
  // pipelines, wetlands, utilities, ground relief …) so they print, same as the aerial (B739).
  // They render only on the Leaflet backdrop <div> (data-export="skip"), so the SVG clone can't
  // capture them; instead, for each ENABLED raster layer we request one transparent /export PNG
  // covering exactly the print frame and composite it above the aerial in buildExportSvg. Returns
  // an array ORDERED bottom→top to match the on-screen paint order (all overlays share one Leaflet
  // pane, painted in ALL_LAYERS registry order — the LayerPanel's group order is display-only).
  // Vector/line layers (esriFeature/vector/contours/flowdir/overpass/mapillary) aren't server
  // images and are handled separately (Phase 2 — Class B). Uses the SAME feetExtentToBbox arg-order
  // landmine as the aerial: (ext, LAT, LON).
  const exportOverlaysForFrame = (frame) => {
    if (!origin) return [];
    const ext = exportFeetExtent(frame);
    if (!ext) return [];
    const bbox = feetExtentToBbox(ext, origin.lat, origin.lon);
    const proxy = gisProxyEnabled();
    const out = [];
    for (const [id, cfg] of Object.entries(ALL_LAYERS)) {
      const st = overlays?.[id];
      if (!st || !st.on) continue; // respect the toggle
      let rasterCfg = cfg;
      const isRaster = !cfg.kind || cfg.kind === "dynamic" || cfg.kind === "esriImage";
      if (!isRaster) {
        // B751: a pipeline vectorLine layer CURRENTLY showing its far-out raster → composite that
        // raster here (the vector branch/Class B skips it in image mode). In vector mode it's a
        // Class B layer, so skip it here. All other vector/client layers → Class B.
        if (cfg.kind === "vectorLine" && cfg.imageFallback) {
          const ref = overlayRefs.current?.[id];
          const mode = ref && typeof ref.getExportMode === "function" ? ref.getExportMode() : null;
          if (mode !== "image") continue;
          rasterCfg = { kind: "dynamic", url: cfg.imageFallback.url, layers: cfg.imageFallback.layers };
        } else continue;
      }
      if (layerStatus?.[id]?.state === "failed") continue; // confirmed-dead host — requesting it would only drop+warn
      /* NEW-1 — ONE request per declared ROLE, exactly like the screen. A role-split source
         (FEMA zones + boundaries, BKDD watersheds + streams) therefore prints as two images,
         strokes over fill, both in the SAME band (mapStack: one layer is never half over the plan). A single-role source is one image, as
         before. `band` names the anchor the composer inserts each set at.
         NEW-1 — a THIRD band, `front`: an AREA role the user LIFTED with "Show above plan" prints
         into the plan SVG's own `data-gis-front-band` group, so on paper it sits above the
         buildings and still under the printed labels — the same place it sits on screen. */
      const parts = rolesOf(cfg);
      const roleParts = parts.length ? parts : [{ role: "area", layers: rasterCfg.layers ?? null }];
      for (const part of roleParts) {
        const partCfg = part.layers == null || part.layers === rasterCfg.layers ? rasterCfg : { ...rasterCfg, layers: part.layers };
        const req = overlayExportRequest(partCfg, { proxy });
        const geomOpts = { layersParam: req.layersParam, renderingRule: req.renderingRule, maxPx: 2400 };
        const p = overlayExportPlacement(bbox, origin.lon, origin.lat, { exportBase: `${req.url}/${req.endpoint}`, ...geomOpts });
        // Proxy→direct CORS fallback for the export inliner (mirrors the live layer's fail-open):
        // the same-origin proxy image is always canvas-clean, but if it isn't serving (e.g. a
        // preview deploy) the inliner retries the direct-agency URL before dropping the layer.
        const pDirect = proxy && req.direct !== req.url
          ? overlayExportPlacement(bbox, origin.lon, origin.lat, { exportBase: `${req.direct}/${req.endpoint}`, ...geomOpts })
          : null;
        const band = exportBandFor(part.role, !!st.above && configCanLift(cfg), isRoleSplit(cfg));
        out.push({ ...p, id, label: cfg.label, band, over: band === "over", opacity: st.opacity ?? cfg.opacity ?? 0.8, fallbackSrc: pDirect ? pDirect.src : null });
      }
    }
    return out; // ordered bottom→top within each band
  };
  // B745 — a Leaflet path style ({color,weight,opacity,dashArray}) → our normalized style. Base
  // opacity stays 1 here (per-layer opacity is applied once, via the pure emitter's opts.opacity).
  const leafStyle = (s) => ({ stroke: s && s.color, strokeWidth: s && s.weight, strokeOpacity: s && s.opacity != null ? s.opacity : 1, dash: s && s.dashArray });
  const projLLtoPx = ([lng, lat]) => f2p(lngLatRingToFeet([[lng, lat]], origin.lon, origin.lat)[0]);
  // Read one live VECTOR/client layer off overlayRefs and normalize it to { features, labels }
  // (coords [lon,lat]) for the export. Sync-only — captures exactly what's painted; anything not
  // loaded / out of frame / not cached yields empty (the caller logs + skips). PDF-PARITY: colors,
  // weights, dashes, radii and the terrain palette come verbatim from the live layer / registry.
  const normalizeVectorLayer = (id, cfg, ref) => {
    const kind = cfg.kind;
    if (kind === "esriFeature") { // every esriFeature row: lines + points + polygons (B2081252)
      if (typeof ref.eachFeature !== "function") return { features: [] };
      const features = [], labels = [], zoneGj = [];
      ref.eachFeature((l) => {
        const gj = l && l.feature;
        if (!gj || !gj.geometry) return;
        // B2081252 — lines, POINTS and POLYGONS, same symbology as the screen (the pure rule lives in overlayVectorSvg).
        features.push(...esriPrintFeatures(gj, cfg, leafStyle));
        // NEW-1 (DeSoto / Olive Branch): the pipe-size label prints exactly when it shows on screen (PDF-PARITY). The fragment writer takes labels ALREADY PLACED in sheet pixels ({x,y,text}),
        // like the terrain contour labels below — a bare {lng,lat,text} was dropped silently, so no pipe size ever reached the sheet (V1956865 step 6, 2026-10-30).
        if (cfg.lineLabel && cfg.lineLabel.polygon && ref._map && ref._map.getZoom() >= (cfg.lineLabel.minZoom ?? 17)) {
          zoneGj.push(gj);   // B2563410: an area row's codes are laid out together below — one per polygon, never overlapping, none where it cannot fit (the same pure layout as the screen)
        } else if (cfg.lineLabel && ref._map && ref._map.getZoom() >= (cfg.lineLabel.minZoom ?? 17)) {
          const bb = l.getBounds && l.getBounds();
          const rank = bb ? Math.abs((bb.getNorth() - bb.getSouth()) * (bb.getEast() - bb.getWest())) : 0;
          for (const lb of esriLineLabels(gj, cfg)) { const q = projLLtoPx([lb.lng, lb.lat]); labels.push({ x: q.x, y: q.y, text: lb.text, rank }); }
        }
      });
      if (zoneGj.length) {
        // the codes are placed against the PRINTED FRAME (not the live canvas), so a polygon label never lands half off the page
        const ext = exportFeetExtent(printFrame), a = ext && f2p({ x: ext.minX, y: ext.minY }), b = ext && f2p({ x: ext.maxX, y: ext.maxY });
        const frame = a && b ? { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) } : { w: size.w, h: size.h };
        labels.push(...esriZoneLabels(zoneGj, cfg, ([lng, lat]) => projLLtoPx([lng, lat]), frame));
      }
      /* B2589346 — a row that declutters on screen (`lineLabel.declutter`: DeSoto zoning, whose polygons are small and dense) declutters the SAME way on the sheet (PDF-PARITY): the larger polygon keeps its code, a label that
       * would sit on top of one already kept is dropped — never a pile of overlapping codes in the PDF. Box = the on-screen label's footprint (text width ≈ 7 px a character + padding, 14 px tall) in the same map pixels. */
      if (cfg.lineLabel && cfg.lineLabel.declutter && labels.length > 1) {
        const keep = new Set(declutterBoxes(labels.map((lb) => ({ x: lb.x, y: lb.y, w: String(lb.text).length * 7 + 8, h: 14, rank: lb.rank || 0 }))));
        return { features, labels: labels.filter((_lb, i) => keep.has(i)).map(({ rank: _r, ...rest }) => rest) };
      }
      return { features, labels: labels.map(({ rank: _r, ...rest }) => rest) };
    }
    if (kind === "vectorLine") { // B751 pipelines: commodity-colored line features (vector mode only)
      if (typeof ref.getExportMode === "function" && ref.getExportMode() !== "vector") return { features: [] }; // image mode → Class A raster handles it
      const layers = typeof ref.getLayers === "function" ? ref.getLayers() : [];
      const geo = layers.find((l) => typeof l.toGeoJSON === "function" && typeof l.eachFeature !== "function");
      const fc = geo ? geo.toGeoJSON() : null;
      if (!fc || !fc.features || !fc.features.length) return { features: [] };
      const src = VECTOR_SOURCES[id];
      const features = [];
      for (const f of fc.features) {
        const style = leafStyle(styleFor(src, f.properties)); // SAME commodity symbology as the live layer (PDF-PARITY)
        features.push(...esriLineFeatures(f.geometry, style));
      }
      return { features };
    }
    if (kind === "pipelineCorridor") { // B752 easement bands: commodity-tinted translucent polygons
      const features = [];
      const pushPoly = (l) => {
        if (typeof l.getLatLngs !== "function") return;
        const raw = l.getLatLngs();
        const ring = Array.isArray(raw[0]) ? raw[0] : raw; // L.polygon nests one level
        const coords = ring.map((p) => [p.lng, p.lat]);
        if (coords.length < 3) return;
        const color = (l.options && l.options.fillColor) || "#9a9992";
        // Hand the emitter the DESIGN base opacity (0.18); it multiplies by st.opacity, matching
        // the on-screen 0.18×opacity fill (the OSM-layer un-bake pattern).
        features.push({ kind: "polygon", coords: [coords], style: { stroke: color, strokeWidth: 0.5, strokeOpacity: 1, fill: color, fillOpacity: 0.18 } });
      };
      const walk = (grp) => { if (typeof grp.eachLayer === "function") grp.eachLayer((l) => { if (typeof l.getLatLngs === "function") pushPoly(l); else walk(l); }); };
      walk(ref);
      return { features };
    }
    if (kind === "vector") { // county/city/ETJ boundaries: outline polygons + collision-placed names
      const layers = typeof ref.getLayers === "function" ? ref.getLayers() : [];
      const geo = layers.find((l) => typeof l.toGeoJSON === "function" && typeof l.eachFeature !== "function");
      let fc = geo ? geo.toGeoJSON() : null;
      if ((!fc || !fc.features) && typeof ref.eachFeature === "function") { const fs = []; ref.eachFeature((l) => l.feature && fs.push(l.feature)); fc = { type: "FeatureCollection", features: fs }; }
      if (!fc || !fc.features || !fc.features.length) return { features: [] };
      // B2507065 (NEW-10) + NEW-1 (2026-11-05) — PDF-PARITY with the screen: counties a heavier dashed grey line; each city its own hue (bold limits + tint, thinner dashed ETJ);
      // county names along the line; every city / ETJ name in the part of its polygon that is on the sheet.
      const srcRow = VECTOR_SOURCES[id];
      const placeKind = isCityLimitsId(id) ? "city" : id === "jur_etj" ? "etj" : null;
      const nameOfF = (f) => { const raw = f && f.properties && srcRow && srcRow.labelField ? f.properties[srcRow.labelField] : null; const n = raw == null ? "" : String(raw).trim(); return n && srcRow.titleCaseLabel ? titleCaseName(n) : n; };
      if (placeKind) colorFeatures(fc, nameOfF);
      const features = [];
      for (const f of fc.features) {
        const ps = placeKind ? placeStyle(placeKind, nameOfF(f), { opacity: 1, fallbackInk: cfg.color || BOUNDARY_FALLBACK_INK }) : null;
        const style = isCountyLinesId(id)
          ? { stroke: COUNTY_LINE_COLOR, strokeWidth: COUNTY_LINE_WEIGHT, strokeOpacity: 1, fill: "none", dash: COUNTY_LINE_DASH }
          : ps
            ? { stroke: ps.color, strokeWidth: ps.weight, strokeOpacity: 1, fill: ps.fillColor, fillOpacity: ps.fillOpacity, ...(ps.dashArray ? { dash: ps.dashArray } : {}) }
            : { stroke: cfg.color || BOUNDARY_FALLBACK_INK, strokeWidth: cfg.weight || 2, strokeOpacity: 1, fill: "none" };
        features.push(...esriPolygonFeatures(f.geometry, style));
      }
      let labels = [];
      const src = srcRow;
      if (src && isCountyLinesId(id) && src.labelField) {
        const home = siteState({ lat: origin.lat, lng: origin.lon });
        const textOfC = (f) => countyLabelText(f.properties && f.properties[src.labelField], src.stateAbbr, home);
        const placedC = countyLineLabels(fc.features, { textOf: textOfC, project: (lng, lat) => projLLtoPx([lng, lat]), viewW: size.w, viewH: size.h });
        labels = placedC.map((p) => ({ x: p.x, y: p.y, text: p.text, angle: p.angle }));
        const have = new Set(placedC.map((p) => p.text));
        const anchorsC = viewAnchors(fc.features, { nameOf: textOfC, project: (lng, lat) => projLLtoPx([lng, lat]), viewW: size.w, viewH: size.h, band: [0.76, 0.9] }).filter((a) => !have.has(a.name));
        for (const a of placeNames(anchorsC, { textOf: (x) => x.name, fontPx: 11, viewW: size.w, viewH: size.h, taken: placedC.map((p) => ({ x: p.x, y: p.y, box: { w: Math.max(30, p.text.length * 7), h: 15 } })) })) labels.push({ x: a.x, y: a.y, text: a.name });
      } else if (src && src.labelField) {
        const tmpl = (n) => (id === "jur_etj" ? (/^Undetermined/.test(n) ? "ETJ undetermined (disputed)" : /release area/.test(n) ? n : `${n} ETJ`) : (src.nameTemplate || "{name}").replace("{name}", n));
        const anchors = viewAnchors(fc.features, { nameOf: nameOfF, project: (lng, lat) => projLLtoPx([lng, lat]), viewW: size.w, viewH: size.h });
        const placed = placeNames(anchors, { textOf: (a) => tmpl(a.name), fontPx: 11, viewW: size.w, viewH: size.h });
        labels = placed.map((p) => ({ x: p.x, y: p.y, text: tmpl(p.name), uppercase: false }));
      }
      return { features, labels };
    }
    if (kind === "overpass") { // OSM power/hydrants: lines/polygons/points, styled off l.options
      const features = [];
      ref.eachLayer((l) => {
        const o = l.options || {}, base = o.opacity || 1;
        if (typeof l.getLatLngs === "function") {
          const raw = l.getLatLngs();
          const ring = Array.isArray(raw[0]) ? raw[0] : raw; // polygon nests one level deeper
          const coords = ring.map((p) => [p.lng, p.lat]);
          if (l instanceof L.Polygon) features.push({ kind: "polygon", coords: [coords], style: { stroke: o.color, strokeWidth: o.weight, strokeOpacity: 1, fill: o.fillColor || o.color, fillOpacity: (o.fillOpacity ?? 0) / base } });
          else features.push({ kind: "line", coords, style: { stroke: o.color, strokeWidth: o.weight, strokeOpacity: 1, dash: o.dashArray } });
        } else if (typeof l.getLatLng === "function") {
          const c = l.getLatLng();
          features.push({ kind: "point", coords: [c.lng, c.lat], style: { stroke: o.color, strokeWidth: o.weight, strokeOpacity: 1, fill: o.fillColor || o.color, fillOpacity: (o.fillOpacity ?? 1) / base, radius: o.radius } });
        }
      });
      return { features };
    }
    if (kind === "sdaBedrock") { // B2081251 SSURGO shallow rock: class-coloured polygons (holes kept). Design fill 0.7 — the emitter applies the slider once, as on screen (op × 0.7).
      const features = [];
      ref.eachLayer((l) => {
        if (typeof l.getLatLngs !== "function") return;
        const raw = l.getLatLngs();
        const rings = (Array.isArray(raw[0]) && raw[0].length && !Array.isArray(raw[0][0]) ? [raw] : raw).map((r) => r.map((p) => [p.lng, p.lat])).filter((r) => r.length >= 3);
        if (!rings.length) return;
        const o = l.options || {};
        features.push({ kind: "polygon", coords: rings, style: { stroke: o.color, strokeWidth: o.weight, strokeOpacity: 1, fill: o.fillColor || o.color, fillOpacity: 0.7 } });
      });
      return { features };
    }
    if (kind === "mapillary") { // detection points
      const features = [];
      ref.eachLayer((l) => {
        if (typeof l.getLatLng !== "function") return;
        const o = l.options || {}, c = l.getLatLng(), base = o.opacity || 1;
        features.push({ kind: "point", coords: [c.lng, c.lat], style: { stroke: o.color, strokeWidth: o.weight, strokeOpacity: 1, fill: o.fillColor || o.color, fillOpacity: (o.fillOpacity ?? 1) / base, radius: o.radius } });
      });
      return { features };
    }
    if (kind === "contours" || kind === "flowdir") { // terrain — read the cached artifact for the current view (what's painted)
      const map = geoMapRef.current;
      if (!map) return { features: [] };
      const b = map.getBounds();
      const req = gridRequest({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, map.getZoom());
      const hit = gisCache.read(`terrain:${req.key}`);
      if (!hit || !hit.data) { console.warn(`[export] terrain "${cfg.label || id}" not cached for this view — skipped`); return { features: [] }; }
      if (kind === "contours") {
        const { features, labels } = contourFeatures(hit.data.contours);
        const placedLabels = labels.map((lb) => { const q = projLLtoPx([lb.lng, lb.lat]); return { x: q.x, y: q.y, text: lb.text }; });
        return { features, labels: placedLabels };
      }
      const features = [];
      for (const a of hit.data.arrows || []) features.push(...arrowGlyphFeatures(a, projLLtoPx(swapLatLng(a.ll))));
      return { features };
    }
    return { features: [] };
  };
  /* NEW-1/B1427 — PDF-PARITY guard for the async cache tier. `exportVectorOverlaysForFrame` is
   * SYNC by contract, and its terrain branch reads `gisCache.read()`, which since the persistent
   * tier moved to IndexedDB answers from the in-memory L1 only. L1 is bounded (48 entries), so a
   * wide view whose tiles have cycled out would silently export without contours even though the
   * tiles are still stored. Pull the tiles this frame needs back into L1 FIRST — both export
   * entry points are already async, so this costs a few milliseconds and nothing else. */
  const warmTerrainForFrame = async () => {
    const map = geoMapRef.current;
    if (!map) return;
    const wants = Object.entries(ALL_LAYERS).some(([id, cfg]) =>
      (cfg.kind === "contours" || cfg.kind === "flowdir") && overlays?.[id]?.on);
    if (!wants) return;
    try {
      const b = map.getBounds();
      const req = gridRequest({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, map.getZoom());
      await gisCache.warm(`terrain:${req.key}`);
    } catch (_) { /* a cold tile just exports without contours, exactly as before */ }
  };
  // B745 — capture the VECTOR/client-drawn overlay layers (transmission, boundaries, contours,
  // drainage arrows, OSM/Mapillary) for the export. buildExportSvg reprojects lat/lon → feet → SVG;
  // this only enumerates active non-raster layers + normalizes their live geometry. Sync-only; a
  // layer that's on but has nothing to draw (not loaded / out of frame / not cached) is skipped +
  // logged — never a silent partial, never a blocking re-query.
  const exportVectorOverlaysForFrame = () => {
    if (!origin) return [];
    const out = [];
    for (const [id, cfg] of Object.entries(ALL_LAYERS)) {
      const st = overlays?.[id];
      if (!st || !st.on) continue;
      const isRaster = !cfg.kind || cfg.kind === "dynamic" || cfg.kind === "esriImage";
      if (isRaster) continue; // Class A handled by exportOverlaysForFrame
      if (layerStatus?.[id]?.state === "failed") continue;
      const ref = overlayRefs.current?.[id];
      if (!ref || ref === "pending" || typeof ref !== "object") continue; // not loaded yet
      let norm;
      try { norm = normalizeVectorLayer(id, cfg, ref); }
      catch (e) { console.warn(`[export] vector layer "${cfg.label || id}" extraction failed`, e); continue; }
      const features = (norm && norm.features) || [];
      const labels = (norm && norm.labels) || [];
      if (!features.length && !labels.length) continue; // on but nothing in view → honest omission
      // NEW-1 — the band this layer prints in, from its declared role (a vector layer is never
      // role-split; only a multi-sublayer raster export is) PLUS the user's own "Show above plan"
      // lift, so screen and sheet agree about a lifted layer exactly as they do about a default one.
      const vRole = (rolesOf(cfg)[0] || {}).role || "area";
      const vBand = exportBandFor(vRole, !!st.above && configCanLift(cfg));
      out.push({ id, label: cfg.label, features, labels, band: vBand, over: vBand === "over", opacity: st.opacity ?? cfg.opacity ?? 0.9 });
    }
    return out; // ALL_LAYERS registry order == on-screen paint order
  };
  // B739 LOUD-FAILURE — one batched banner naming the GIS layers whose imagery couldn't be
  // fetched (so the export dropped them), kept separate from the aerial warning so the user can
  // tell which failed. No-op when nothing dropped.
  const warnDroppedOverlays = (dropped, fmt) => {
    if (!dropped || !dropped.length) return;
    const many = dropped.length > 1;
    flashWarn(`⚠ Couldn't load ${dropped.length} map layer${many ? "s" : ""} (${dropped.join(", ")}), so the ${fmt} was exported without ${many ? "them" : "it"}. Your plan and measurements are all included.`, 8000);
  };

  const exportPNG = async () => {
    await ensureLayersForOverlays(overlays); // batch K stage 1 — a layer that is ON but whose per-state file has not loaded yet must be in the registry before the export enumerates it (a failed load REJECTS: the export stops loudly rather than printing without the layer)
    const exportAerial = await exportAerialForFrame(printFrame, sheetLabelPpfFor(printFrame)); // B735/B839 — capture the live basemap (stitched cached tiles, or the dynamic /export fallback) + its street names at the sheet's scale
    const exportOverlays = exportOverlaysForFrame(printFrame); // B739 — capture the live GIS raster layers (floodplain, pipelines, …)
    await warmTerrainForFrame(); // NEW-1 — the persistent cache tier is async now; make sure the frame's terrain tiles are resident before the SYNC capture below
    const exportVectorOverlays = exportVectorOverlaysForFrame(); // B745 — capture the live GIS vector layers (boundaries, transmission, contours, …)
    const built = buildExportSvg(printFrame, true, PAL.paper, exportAerial, exportOverlays, true, exportVectorOverlays); // use the print crop if one's set, else dev extent
    if (!built) { alert("Nothing to export yet — add a parcel or some elements first."); return; }
    const { clone, w, h } = built;
    const { aerialDropped, overlaysDropped } = await inlineImages(clone); // embed the aerial + GIS layers so the raster includes them (warned loudly on the success path below — B735/B739)
    // Thin line work + restyle labels to the SAME physical weights the PDF uses, by
    // scaling against a notional letter-landscape plan box (PNG has no paper of its own),
    // so a downloaded PNG looks as crisp/professional as the PDF (NEW-2 / NEW-3).
    const lp = printSheetLayout({ paper: "letter", orient: "landscape", metricsPairs: printMetricPairs(), stormwaterBars: printStormwaterBars().length });
    restyleExportClone(clone, sheetFitScale(w, h, lp.plan.w, lp.plan.h));
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
    try {
      const image = new Image();
      await new Promise((res, rej) => { image.onload = res; image.onerror = () => rej(new Error("image load failed")); image.src = url; });
      const scale = Math.max(1, Math.min(3, 3500 / Math.max(w, h))); // crisp but bounded
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        releaseCanvas(canvas); // NEW-5 — encoded; the sheet raster's pixels are spent either way
        if (!png) { alert("Couldn't render the PNG (the framed area may be too large). Try a tighter print frame, or use Download PDF."); return; }
        const aEl = document.createElement("a");
        aEl.href = URL.createObjectURL(png);
        aEl.download = `${sheetFileName({ project: siteLabel, plan: planLabel })}.png`; // B201
        aEl.click();
        URL.revokeObjectURL(aEl.href);
        // B735 LOUD-FAILURE: the PNG downloaded but without the aerial — say so (⚠ = red banner).
        // B841: don't blame the connection — the usual cause is the imagery source being slow to
        // render, not the user's network. Point them at a retry and the backdrop-source switch.
        if (aerialDropped) flashWarn("⚠ The satellite imagery took too long to load, so the PNG was exported without it. Try again, or switch the backdrop source (Aerial ⇄ USGS). Your plan and measurements are all included.", 8000);
        warnDroppedOverlays(overlaysDropped, "PNG"); // B739 — same for any GIS layer that couldn't be fetched
      }, "image/png");
    } catch (_) {
      // image.onerror, a CORS-tainted canvas (the aerial basemap), or drawImage failing
      // used to reject silently (unhandled) with no download — now surfaced (B50).
      alert("PNG export failed — the aerial basemap can taint the canvas (cross-origin). Turn the basemap off and retry, or use Download PDF.");
    } finally { URL.revokeObjectURL(url); }
  };
  // Resolution / quality knobs for the rasterized PDF. 300 DPI keeps text crisp and the
  // aerial photo-grade at print size; the pixel cap guards memory on big sheets (Tabloid
  // @300 ≈ 16.8M px, under the cap; only larger custom sizes would scale down).
  const PDF_DPI = 300, PDF_MAX_PX = 22e6, PDF_JPEG_Q = 0.92;
  // exportPDF (NEW-1) — REPLACES the old browser-print path (window.open + window.print
  // on a blank window). That path handed our composed sheet to the BROWSER's print
  // dialog, which stamps on chrome we can't strip (a date/time header, the about:blank
  // URL, a page number) and bleeds the on-screen cream page colour onto paper. Here we
  // keep the exact same single-SVG sheet composition (B200/B197) but DELIVER it as a real
  // PDF we build ourselves: rasterize the sheet at high DPI, JPEG-encode it, wrap it with
  // jpegToPdf, and download it. Generating the PDF ourselves is what removes the injected
  // chrome; the page size is declared explicitly (no Letter-on-Tabloid float); paper is
  // forced white (the cream is a screen-only page colour).
  // B712 (PDF-PARITY): ONE builder for the printed metrics band so the sheet and the
  // on-screen Yield readout can't drift. Detention/mitigation pairs join only when
  // the drainage screen has run — and an unpriceable mitigation prints UNKNOWN,
  // never a silent omission.

  /* B765985 — THE ONE PLACE THE FULL SHEET IS ASSEMBLED, shared by the compose screen's live
   * preview and the final PDF. PDF-PARITY here is not an assertion, it's a construction: both
   * callers get the SAME `sheetSvg` string back — the preview renders it as an <img>, exportPDF
   * rasterizes it — so there is no second code path that could quietly draw something different.
   * Returns null when there's nothing to export (mirrors the old exportPDF's early return).
   * `scaleLabel`/`preparedBy` are plain strings for the title block (empty → that row omits
   * whichever half is blank); the caller (SitePlanner) computes the scale text via printScale.js.
   *
   * NEW-2 — `includeMetricsBand` is the print menu's "Site summary strip" toggle (default true, so an
   * existing sheet renders unchanged unless the owner turns it off). Off: `printSheetLayout`
   * reserves no height for the band at all — the plan reclaims the freed strip rather than
   * leaving a gap — and `buildPrintSheetSvg` omits the band (bars, metrics line AND the
   * disclaimer note, which is part of the band, not a separate thing being evaded). */
  const buildComposedSheet = async (paper = "letter", orient = "landscape", includeOverlay = true, includeMapLayers = true, scaleLabelText = "", preparedBy = "", includeMetricsBand = true, pageOverride = null, includeBuildingsTable = true, annotate = false, includeScaleBar = true) => {
    // NEW-1 (2026-11-13) — "Scale bar" OFF removes the DRAWN scale from the sheet: the graphic bar (buildExportSvgRaw) AND the stated
    // scale in the title block, together, so no empty title-block row is reserved either (printSheetLayout's titleBlockExtra reads this).
    // It never touches the PDF's embedded measurement scale — that is the annotation set's /VP + /Measure (ftPerPt), computed below
    // from the frame alone, so Bluebeam / Acrobat still calibrate with the bar off.
    const titleScale = includeScaleBar === false ? "" : scaleLabelText;
    await ensureLayersForOverlays(overlays); // batch K stage 1 — a layer that is ON but whose per-state file has not loaded yet must be in the registry before the export enumerates it (a failed load REJECTS: the export stops loudly rather than printing without the layer)
    const exportAerial = await exportAerialForFrame(printFrame, sheetLabelPpfFor(printFrame, paper, orient, includeMetricsBand, pageOverride)); // B735/B839 — capture the live basemap (a Leaflet <div> the SVG can't clone) as a frame-exact image: stitched cached tiles, or the dynamic /export fallback; + its street names at this sheet's scale (NEW-1)
    const exportOverlays = exportOverlaysForFrame(printFrame); // B739 — capture the live GIS raster layers (floodplain, pipelines, …) for the print frame
    await warmTerrainForFrame(); // NEW-1 — the persistent cache tier is async now; make sure the frame's terrain tiles are resident before the SYNC capture below
    const exportVectorOverlays = exportVectorOverlaysForFrame(); // B745 — capture the live GIS vector layers (boundaries, transmission, contours, …)
    // NEW-1 (B1783056) — `pageOverride` (Fit-to-frame page) replaces the standard paper/orient
    // page lookup everywhere below that would otherwise re-derive it, so the label tier and the
    // final page geometry can never disagree about which page this sheet is actually printing to.
    const built = buildExportSvg(printFrame, includeOverlay, "#ffffff", exportAerial, exportOverlays, includeMapLayers, exportVectorOverlays, paper, orient, includeMetricsBand, pageOverride, includeBuildingsTable, includeScaleBar); // force WHITE paper for print/PDF; paper/orient size the label tier (NEW-1)
    if (!built) return null;
    // Embed the aerial + GIS overlays (and any placed overlay) as data URLs; DROP any we can't
    // fetch so a cross-origin image can't taint the canvas and abort the whole export (B202). A
    // dropped AERIAL or GIS layer is surfaced loudly by the caller (B735/B739) — never a silent
    // omission.
    const { aerialDropped, overlaysDropped } = await inlineImages(built.clone, true);
    // Compose the WHOLE sheet as ONE SVG (B200): nest the plan as an inner <svg> sized to
    // the layout's plan box (it keeps its own viewBox); the title block and metrics live in
    // the SAME outer SVG coordinate system.
    const metricPairs = printMetricPairs();
    const swBars = printStormwaterBars();
    const layout = printSheetLayout({ paper, orient, metricsPairs: metricPairs, stormwaterBars: swBars.length, titleBlockExtra: !!(titleScale || preparedBy), includeMetrics: includeMetricsBand, page: pageOverride });
    // NEW-2 / NEW-3: thin line work + restyle labels to physical print weights, using
    // the real sheet-fit factor (centi-inches of paper per viewBox unit) so the result
    // is identical regardless of the zoom the user was at when they hit print.
    restyleExportClone(built.clone, sheetFitScale(built.w, built.h, layout.plan.w, layout.plan.h));
    /* NEW-1 (2026-10-05) — EDITABLE MARKUPS. With `annotate` (the PDF's "Flatten markups" toggle OFF) the
       annotation-class nodes are lifted OUT of the clone — AFTER the print restyle above, so their stroke
       weights and label sizes are exactly what the flattened sheet would have drawn — and written into
       the PDF as native annotations by exportPDF. Since 2026-10-20 (B2384528, owner constraint #28) that is EVERY drawn
       object — site elements included; the aerial, GIS, parcels, references and furniture stay page content. The preview
       never passes `annotate`, so it still shows everything. */
    let annotationSet = null;
    let annotationPins = [];
    let annotationsKeptInPage = 0; // NEW-1 — annotations stacked behind page content stay in the picture (see annotationExtract)
    if (annotate) {
      const [{ extractMarkupAnnotations, domToTree }, { buildAnnotations }] = await Promise.all([import("./annotationExtract.js"), import("./pdfAnnotations.js")]);
      const mctx = document.createElement("canvas").getContext("2d");
      const measureText = (str, font) => { mctx.font = font; return mctx.measureText(str).width; };
      const { descriptors, patterns, flattened, pinned, notes } = extractMarkupAnnotations(built.clone, { markups, callouts, measures, els, f2p, measureText });
      annotationsKeptInPage = flattened.length;
      annotationPins = pinned;
      // clone user units → PDF points: the nested <svg> is fitted "meet" into the plan box, then the page
      // unit (page.w units across wIn inches) converts to points; PDF y runs up, so it flips.
      const [vx, vy, vw, vh] = built.clone.getAttribute("viewBox").split(/[\s,]+/).map(parseFloat);
      const sFit = sheetFitScale(vw, vh, layout.plan.w, layout.plan.h);
      const ox = layout.plan.x + (layout.plan.w - vw * sFit) / 2, oy = layout.plan.y + (layout.plan.h - vh * sFit) / 2;
      const pu = (layout.page.wIn * 72) / layout.page.w, pageHpt = layout.page.hIn * 72, k = sFit * pu;
      const M0 = [k, 0, 0, -k, (ox - vx * sFit) * pu, pageHpt - (oy - vy * sFit) * pu];
      const frame = [ox * pu, pageHpt - (oy + vh * sFit) * pu, (ox + vw * sFit) * pu, pageHpt - oy * pu];
      // feet per PDF point on this sheet (clone units per foot from f2p, then the page fit) — the scale every native
      // measurement carries, so a viewer that recomputes a measured value gets Planyr's number (NEW-2, 2026-10-20)
      const a0 = f2p({ x: 0, y: 0 }), a1 = f2p({ x: 1, y: 0 });
      const unitsPerFt = Math.hypot(a1.x - a0.x, a1.y - a0.y);
      const ftPerPt = unitsPerFt > 0 && k > 0 ? 1 / (unitsPerFt * k) : null;
      /* NEW-1 (2026-10-27) — SHEET FURNITURE ON TOP OF THE SITE, AND REMOVABLE: the Buildings table, the scale bar and the north
         arrow. Page content paints UNDER every annotation, so a plate left in the page picture is painted over by whatever site
         element's annotation overlaps it (the owner's Buildings table lost "Building" off its third row — "it's printing
         under"). Each plate becomes its own Stamp, appended LAST so it paints above every site annotation — the stacking the
         flattened sheet and the screen already have — and Bluebeam can select, move or delete it. They stay where the corner
         picker put them (the table top-right on the owner's plan, as on screen). */
      const furnLift = [];
      for (const fel of Array.from(built.clone.querySelectorAll("[data-furniture-kind]"))) {
        const kind = fel.getAttribute("data-furniture-kind");
        descriptors.push({ family: "sheet-furniture", id: kind, kind, tree: domToTree(fel, { measureText, root: built.clone }), meta: { subject: kind === "scale-bar" ? "Scale bar" : kind === "north-arrow" ? "North arrow" : "Buildings table" } });
        furnLift.push({ el: fel, kind });
      }
      annotationSet = buildAnnotations(descriptors, { M0, frame, patterns, now: new Date().toISOString(), ftPerPt });
      // LOUD-FAILURE: a plate leaves the page ONLY once its annotation exists — never a table or scale bar in neither place
      const haveAnnot = (id) => annotationSet.annots.some((a) => a.family === "sheet-furniture" && a.id === id);
      for (const { el, kind } of furnLift) {
        if (haveAnnot(kind)) el.remove();
        else annotationSet.degraded.push(`${kind === "scale-bar" ? "scale bar" : kind === "north-arrow" ? "north arrow" : "Buildings table"} stays in the page (it could not be written as its own annotation)`);
      }
      // LOUD-FAILURE: every object kept in the page, and why, rides the same warning list as any other simplification
      const WHY = { "under-reference": "a reference drawing shown above the plan covers it", "under-pinned": "it sits under something that is printed into the page", "under-page": "page content drawn after it covers it", straddle: "it and another object each sit partly on top of the other" };
      for (const pin of pinned) annotationSet.degraded.push(`${pin.name} is printed into the page, not editable: ${WHY[pin.why] || pin.why}${pin.by ? ` (${pin.by})` : ""}`);
      for (const n of notes) annotationSet.degraded.push(n);
    }
    const plan = built.clone; // a full <svg viewBox=…> — nest it, keeping its viewBox
    plan.setAttribute("x", layout.plan.x); plan.setAttribute("y", layout.plan.y);
    plan.setAttribute("width", layout.plan.w); plan.setAttribute("height", layout.plan.h);
    plan.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const planSvg = new XMLSerializer().serializeToString(plan);
    const sheetSvg = buildPrintSheetSvg({
      layout, planSvg,
      title: siteLabel, sub: planLabel,
      date: formatDateStamp(),
      scale: titleScale, preparedBy,
      metrics: metricPairs,
      stormwater: swBars,
      note: drainage && drainage.mitigation && drainage.mitigation.intersectAcres > 0
        ? "Concept site plan — planning-level estimates, not a survey. Detention & floodplain-mitigation volumes are screening figures — confirm with your engineer and the reviewing authority."
        : "Concept site plan — planning-level estimates, not a survey.",
      pal: { ...PAL, paper: "#ffffff" }, // white sheet — the cream PAL.paper is a screen-only page colour
    });
    return { sheetSvg, layout, aerialDropped, overlaysDropped, annotationSet, annotationsKeptInPage, annotationPins };
  };

  // NEW-1 (2026-10-05) — `flattenMarkups` (the compose screen's "Flatten markups" toggle). TRUE keeps the
  // exact pre-existing behaviour (markups burned into the page); the DEFAULT HERE is true so any other
  // caller is untouched — the compose screen is what passes the user's remembered choice (default OFF).
  const exportPDF = async (paper = "letter", orient = "landscape", includeOverlay = true, includeMapLayers = true, scaleLabelText = "", preparedBy = "", includeMetricsBand = true, pageOverride = null, includeBuildingsTable = true, flattenMarkups = true, includeScaleBar = true) => {
    const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
    const t0 = now();
    const mark = (label) => { try { console.debug(`[pdf] ${label}: ${Math.round(now() - t0)}ms`); } catch (_) {} };
    setExportingPDF(true);
    try {
      const composed = await buildComposedSheet(paper, orient, includeOverlay, includeMapLayers, scaleLabelText, preparedBy, includeMetricsBand, pageOverride, includeBuildingsTable, !flattenMarkups, includeScaleBar);
      if (!composed) { alert("Nothing to export yet — add a parcel or some elements first."); return; }
      const { sheetSvg, layout, aerialDropped, overlaysDropped, annotationSet, annotationsKeptInPage = 0 } = composed;
      mark("composed sheet");
      // Rasterize the composed sheet at high DPI. The browser renders the SVG exactly as it
      // appears on screen (fills, filters, the inlined aerial), so the PDF is pixel-faithful.
      const { page } = layout;
      let pxW = Math.round(page.wIn * PDF_DPI), pxH = Math.round(page.hIn * PDF_DPI);
      if (pxW * pxH > PDF_MAX_PX) { const k = Math.sqrt(PDF_MAX_PX / (pxW * pxH)); pxW = Math.round(pxW * k); pxH = Math.round(pxH * k); }
      const url = URL.createObjectURL(new Blob([sheetSvg], { type: "image/svg+xml" }));
      try {
        const image = new Image();
        await new Promise((res, rej) => { image.onload = res; image.onerror = () => rej(new Error("sheet render failed")); image.src = url; });
        const canvas = document.createElement("canvas");
        canvas.width = pxW; canvas.height = pxH;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, pxW, pxH); // JPEG has no alpha — paint white, not black
        ctx.drawImage(image, 0, 0, pxW, pxH);
        mark("rasterized");
        const jpegBlob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", PDF_JPEG_Q));
        releaseCanvas(canvas); // NEW-5 — a full-page sheet at print DPI; released once encoded
        const jpeg = new Uint8Array(await jpegBlob.arrayBuffer());
        const fileName = sheetFileName({ project: siteLabel, plan: planLabel }); // B201 — date · project · plan
        const pdf = jpegToPdf({ jpeg, pixelW: pxW, pixelH: pxH, widthIn: page.wIn, heightIn: page.hIn, title: fileName, annotations: annotationSet ? annotationSet.annots : [], viewport: annotationSet ? annotationSet.viewport : null });
        // LOUD-FAILURE: a markup that could not become a fully native annotation is still in the file (as a
        // look-alike) — but say so, never let it pass as a clean editable export.
        const simplified = annotationSet ? annotationSet.degraded.length - annotationsKeptInPage : 0; // pins are said below
        if (annotationSet && annotationSet.degraded.length) try { console.debug("[pdf] annotation notes:", annotationSet.degraded); } catch (_) {}
        if (simplified > 0) {
          flashWarn(`⚠ ${simplified} detail${simplified === 1 ? " was" : "s were"} simplified in the editable PDF (it looks the same, but may not edit exactly like a native Bluebeam markup). Turn on “Flatten markups” for an exact picture.`, 9000);
        }
        // NEW-1 — LOUD-FAILURE: an object page content must paint over can't be a PDF annotation (those always paint over
        // the page), so it was printed into the picture in its true place. Say so instead of leaving it looking editable.
        if (annotationsKeptInPage > 0) {
          flashWarn(`⚠ ${annotationsKeptInPage} item${annotationsKeptInPage === 1 ? " was" : "s were"} printed into the page to keep the stacking order — usually because a reference drawing shown above the plan covers ${annotationsKeptInPage === 1 ? "it" : "them"} (not editable in Bluebeam).`, 9000);
        }
        const aEl = document.createElement("a");
        aEl.href = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
        aEl.download = `${fileName}.pdf`;
        aEl.click();
        mark("downloaded");
        URL.revokeObjectURL(aEl.href); // B544: revoke now (matches the PNG path L5112) — the 8s timer leaked a blob URL per export on rapid re-export / navigation
        // B735 LOUD-FAILURE: the file DID download, but without the aerial — say so (⚠ = red banner, not the success green).
        // B841: don't blame the connection — the usual cause is the imagery source being slow to
        // render, not the user's network. Point them at a retry and the backdrop-source switch.
        if (aerialDropped) flashWarn("⚠ The satellite imagery took too long to load, so the PDF was exported without it. Try again, or switch the backdrop source (Aerial ⇄ USGS). Your plan and measurements are all included.", 8000);
        warnDroppedOverlays(overlaysDropped, "PDF"); // B739 — same for any GIS layer that couldn't be fetched
      } finally { URL.revokeObjectURL(url); }
    } catch (_) {
      // A CORS-tainted canvas (the aerial basemap) is the usual culprit; surfaced, not silent (B50).
      alert("Couldn't build the PDF — the aerial basemap can block it (cross-origin). Turn the basemap off and retry.");
    } finally { setExportingPDF(false); }
  };
  return {
    exportKmz, exportPNG, exportPDF, buildComposedSheet,
    buildExportSvg, exportAerialForFrame, exportOverlaysForFrame, exportVectorOverlaysForFrame,
    inlineImages, restyleExportClone, exportFeetExtent,
  };
}
