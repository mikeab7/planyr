/* Ohio jurisdiction facts — the pure, network-free half (sweep 2026-11-29, "Ohio county, city/village and township on every Ohio site").
 *
 * WHAT OHIO IS, for the jurisdiction stack — and why it is not a Texas, Georgia or New Jersey copy:
 *   • There are THREE nested kinds of government on Ohio ground: the COUNTY, the CITY or VILLAGE, and the TOWNSHIP. A municipality sits
 *     inside a (paper) township; land outside every municipality is governed by its township (zoning) and the county (platting, roads, tax).
 *     So the badge names the city / village when the site is inside one, otherwise the township: "Turtle Creek Township · Warren County".
 *     The city OUTRANKS the township (owner constraint #38: one governing answer per piece of ground), so a township the site shares with a
 *     municipality that holds the WHOLE site is withheld (`withholdCoveredTownships`) — never "Monroe · Turtle Creek Township".
 *   • OHIO HAS NO ETJ. A city has no reach beyond its limits, so the ETJ role is silent (no "ETJ not mapped") and "Unincorporated" is never
 *     printed: unincorporated Ohio ground is a township, and the township is named.
 *   • The state's municipal layer does not say city vs village, and the type is not guessed: a municipality prints as the bare name the state
 *     publishes ("Monroe"), the township as "Turtle Creek Township".
 *
 * ⛔ THE BOX ONLY ROUTES. `OH_ENVELOPE` also holds Kentucky, Indiana, West Virginia, Pennsylvania and Michigan ground; the State of Ohio's own
 * county layer answering with a polygon is what says "Ohio" (a point it does not hold is `notInOhio`, never an Ohio answer). The box overlaps
 * no other wired state's routing box (TX, CO, GA, TN, MS, CA, NJ, NY).
 *
 * ⛔ AN OHIO COUNTY NAME IS NOT A TEXAS COUNTY NAME (Montgomery, Washington, Jefferson, Harrison … exist in both): a positively-Ohio answer has no
 * modeled drainage authority — the named "not available in Ohio yet" state, never a Texas number (constraint #3).
 *
 * Pure. No React, no DOM, no network. Node-testable. */

/* Generous box around Ohio (real extent ≈ 38.40–41.98 N, 84.82–80.52 W). Routing only. */
export const OH_ENVELOPE = { latMin: 38.35, latMax: 42.05, lonMin: -84.9, lonMax: -80.45 };
export const inOhioEnvelope = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng)
  && lat >= OH_ENVELOPE.latMin && lat <= OH_ENVELOPE.latMax && lng >= OH_ENVELOPE.lonMin && lng <= OH_ENVELOPE.lonMax;

export const OH_JURISDICTION_SOURCE_NAME = "State of Ohio (county, municipal + township boundaries)";
export const OH_GOVERNS_NOTE =
  "Ohio has no ETJ. Inside a city or village its own zoning applies; outside one the township zones and the county plats and taxes.";

/* The "not available in Ohio yet" carrier for a Texas-only rule — same shape as the Tennessee / New Jersey / New York carriers. */
export const OH_NOT_WIRED_FLAG = "ohio-not-wired";
export const OH_DETENTION_HEADLINE = "Detention criteria not yet available in Ohio";
export const OH_DETENTION_DETAIL =
  "Planyr's detention engine models Texas rate-method criteria. Ohio sets stormwater requirements through the Ohio EPA construction general " +
  "permit and each county, city, village or township's own rules, so there is no honest way to convert a Texas number. Nothing is shown " +
  "rather than something wrong. Size detention with your engineer against the reviewing jurisdiction's requirements.";

import { isNjNyState, municipalDisplayName, sortMunicipalNames } from "./njnyJurisdiction.js";

const TWP_RE = /\s+Township$/i;
/* A name this module's township row built ("Turtle Creek Township"). */
export const isOhioTownshipName = (name) => TWP_RE.test(String(name == null ? "" : name).trim());
export const isOhioState = (state) => String(state || "").toUpperCase() === "OH";

/* Display form of an Ohio place: the names are already in their printed form ("Monroe", "Turtle Creek Township"). */
export const ohioPlaceDisplay = (name) => String(name == null ? "" : name).trim();
/* Reading order: a municipality leads the township it sits in. */
export const sortOhioPlaces = (names) =>
  [...(names || [])].sort((a, b) => (isOhioTownshipName(a) ? 1 : 0) - (isOhioTownshipName(b) ? 1 : 0));

/* ⛔ CITY LIMITS OUTRANK THE TOWNSHIP (#38). Given the identify result's city-role lists, withhold every township name from the lists that
 * mean "holds the WHOLE site" when a municipality holds the whole site too. A municipality that holds only PART of the site leaves the township
 * in place (it governs the rest, and the label reads "Turtle Creek Township · Part in Monroe"). Returns a NEW object; the input is untouched.
 * The fields are those `identifyJurisdiction` writes: city (ring union), cityAll (whole site), citySome, cityCentroid. */
export function withholdCoveredTownships(res) {
  if (!res) return res;
  const all = Array.isArray(res.cityAll) ? res.cityAll : null;
  if (!all || !all.some((n) => !isOhioTownshipName(n))) return res; // no municipality holds the whole site: the township governs
  const drop = (l) => (Array.isArray(l) ? l.filter((n) => !isOhioTownshipName(n)) : l);
  const out = { ...res, cityAll: drop(res.cityAll), citySome: drop(res.citySome), cityCentroid: drop(res.cityCentroid), city: drop(res.city) };
  if (Array.isArray(res.cityPerParcel)) out.cityPerParcel = res.cityPerParcel.map(drop);
  return out;
}

/* ── The state-aware municipal helpers every display site shares (NJ / NY / OH are the "municipal-form" states: no ETJ, a government is always named). ── */
export const isMunicipalFormState = (state) => isNjNyState(state) || isOhioState(state);
/* How a municipal name PRINTS: NJ / NY carry their type ("Village of Pleasantville"); Ohio's names are already the printed form. */
export const municipalDisplayFor = (state, name) => (isOhioState(state) ? ohioPlaceDisplay(name) : municipalDisplayName(name));
export const sortMunicipalFor = (state, names) => (isOhioState(state) ? sortOhioPlaces(names) : sortMunicipalNames(names));

/* ── Who sets detention on an Ohio site, one entry per authority, for the Drainage panel's "criteria not yet in Planyr" rows.
 * Reads the header badge (`formatJurisdictionBadge`), the one answer the chip already shows: the municipality (or the township when no
 * municipality holds the site) that GOVERNS, plus any municipality holding PART of it; with neither, the county. A straddle yields one
 * entry per authority so each gets its own row. `key` is the stable request key filed with the criteria request (never a Texas county key). */
const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export function ohioDetentionAuthorities(badge) {
  if (!badge || badge.unresolved || badge.shape === "unknown") return [];
  const seen = new Set();
  const names = [...(badge.governingCities || []), ...(badge.partialCities || [])]
    .map(ohioPlaceDisplay).filter((n) => n && !seen.has(n) && seen.add(n));
  const list = names.length ? names : (badge.county ? [ohioPlaceDisplay(badge.county)] : []);
  return list.map((label) => ({ key: `oh:${slugOf(label)}`, label }));
}
