/* siteBoundaryStyle — how a SITE BOUNDARY looks in every Google Earth file Planyr writes: the planner's File ▾ export
 * (`site-planner/lib/kmzExport.js`) and the Map's site-record export (`shared/comps/lib/kmlExport.js`). One home, so the
 * two files can never drift apart.
 *
 * Owner, 2026-12-22: "the boundary should be like default to like a bright color … and thicker so that it's visible when
 * you're looking at … a lot of acreage … anywhere between 50 to 300 acres." It used to be a near-black hairline.
 *
 * · ALWAYS this colour. The plan's own parcel colour is NOT carried over (it never was): those are picked for the plan
 *   and the printed sheet and are nearly all navy or black, which disappears on satellite imagery.
 * · KML line width is SCREEN pixels, constant at every zoom, so the line does not thin out as you back away.
 * · TWO THINGS PER SITE. Each lot is a light polygon (its area can still be measured in Google Earth); the outside of the
 *   whole site is a heavy LINE on top, so ten lots read as one site and not as a net (`siteOutlineRegions`). A line and
 *   not a polygon edge: lines paint over filled shapes, so pavement drawn up to the property line cannot cover half of
 *   it, and some viewers (Cesium) ignore the width on a polygon's edge.
 * · Export only. The canvas and the PDF take their look from `parcelLook.js`. */
export const SITE_BOUNDARY_COLOR = "#ffff00"; // design-exempt: a line drawn on satellite photography inside an exported file
export const SITE_BOUNDARY_WIDTH = 5;
export const LOT_LINE_WIDTH = 2;

export const siteBoundaryStyle = () => ({ line: SITE_BOUNDARY_COLOR, fill: null, fillOpacity: 0, lineWidth: SITE_BOUNDARY_WIDTH });
/** Is this placemark one of the outline lines above? The comp importer drops them: the lot polygon beside it is the record. */
export const isSiteBoundaryName = (name) => /^Site boundary( \d+)?$/.test(String(name || "").trim());
/** Names for a site's outline lines: one is "Site boundary", several (split sites, out-parcels) are numbered. */
export const siteBoundaryName = (i, n) => (n > 1 ? `Site boundary ${i + 1}` : "Site boundary");
export const lotLineStyle = () => ({ line: SITE_BOUNDARY_COLOR, fill: null, fillOpacity: 0, lineWidth: LOT_LINE_WIDTH });
