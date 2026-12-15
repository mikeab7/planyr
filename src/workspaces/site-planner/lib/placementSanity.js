/* placementSanity — is a plan's anchor somewhere Planyr can actually draw a map?
 *
 * Why this exists: "Draw" starts a plan at the point the map is looking at. Panned far away
 * (an ocean, another continent) that point is a real coordinate with NO imagery, county, city
 * limits or rules behind it, so the plan opened as a blank dark canvas with a cursor readout in
 * the Pacific and no hint why. Two doors use this one answer: Draw refuses to start there
 * (`startBlankHere`), and a plan already stranded there says so and offers Set location.
 *
 * Planyr's rule data is US-only, so "plausible" = inside the bounding box of a US region
 * (contiguous states, Alaska, Hawaii, Puerto Rico / USVI). Bounding boxes are deliberately
 * generous: this catches "the map is in the wrong ocean", it does not try to trace a coastline.
 * Pure: no DOM, no React, no network. Tests: test/placementSanity.test.js. */

const US_BOXES = [
  { name: "contiguous US", w: -125.5, e: -66.5, s: 24.0, n: 49.8 },
  { name: "Alaska", w: -170.0, e: -129.0, s: 51.0, n: 72.0 },
  { name: "Alaska (Aleutians)", w: 172.0, e: 180.0, s: 51.0, n: 53.5 },
  { name: "Hawaii", w: -161.0, e: -154.0, s: 18.5, n: 22.5 },
  { name: "Puerto Rico / USVI", w: -68.0, e: -64.0, s: 17.5, n: 18.8 },
];

export function isPlausibleSiteLocation(o) {
  if (!o) return false;
  const lat = Number(o.lat), lon = Number(o.lon != null ? o.lon : o.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return US_BOXES.some((b) => lat >= b.s && lat <= b.n && lon >= b.w && lon <= b.e);
}

export const OFF_MAP_START_MESSAGE =
  "The map is looking somewhere with no US map data (open water or outside the US). Pan or search to your site, then press Draw again.";
export const OFF_MAP_PLAN_MESSAGE =
  "This plan is placed somewhere with no map data (open water or outside the US), so there is no aerial behind it. Nothing you drew is affected.";
