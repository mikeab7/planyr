/* Nationwide jurisdiction names — the pure, network-free half (2026-12-16, "County, city and township names in every state").
 *
 * WHAT THIS IS: eight states have their own county / city layers wired (TX, CO, GA, TN, CA, NJ, NY, OH). Every OTHER state — and Mississippi outside
 * DeSoto County, which has its own source — is answered by the U.S. Census Bureau's TIGERweb: counties, INCORPORATED places and the county subdivisions
 * (townships / towns / boroughs) that actually govern. Registry rows `countyUs` / `cityUs` / `townUs` (`shared/gis/sources.js`).
 *
 * ⛔ WHICH STATE IS DECIDED BY PLANYR'S OWN STATE BOUNDARIES (`siteState`), never by a box and never by the Census layer: a point in Illinois routes to
 * the Census rows even if it sits inside a wired state's routing box. A wired state's point never routes here.
 *
 * ⛔ A STATISTICAL AREA IS NOT A GOVERNMENT. The rows' `where` keeps only FUNCSTAT A / B / C / E (active governments). Withheld: S (statistical — Florida's
 * "Orlando CCD"), F (fictitious — a subdivision that sits under a place, so the place is the government), N (nonfunctioning — Missouri / North Carolina
 * townships). Census-designated places are a different layer entirely and are never asked.
 *
 * ⛔ UNINCORPORATED IS REAL HERE. Unlike NJ / NY / OH, most of these states have unincorporated land that the COUNTY governs, so "no municipality found" is
 * the honest word "Unincorporated <County>" — never a data-gap line. ETJ is not modeled outside Texas (no "ETJ not mapped" noise, no invented ETJ).
 *
 * Names print the way people say them: "City of Orlando", "Village of Milford", "Borough of Aldan", "Town of Hanover", "Naperville Township".
 * A parish / borough / independent city keeps the Census word ("East Baton Rouge Parish"). Pure. No React, no DOM, no network. */

import { siteState, US_STATE_CODES } from "./siteRegion.js";
import { inDeSotoEnvelope } from "./mississippiJurisdiction.js";

export const NATIVE_JURISDICTION_STATES = Object.freeze(["TX", "CO", "GA", "TN", "CA", "NJ", "NY", "OH"]);
export const TIGER_STATES = Object.freeze(US_STATE_CODES.filter((s) => !NATIVE_JURISDICTION_STATES.includes(s)));
export const isTigerState = (state) => TIGER_STATES.includes(String(state || "").toUpperCase());
/* A badge/model is in "Census-fallback form" when it says so (`tiger`, needed for Mississippi, whose DeSoto County has its own untyped source) or its
 * state is one of the Census-only states other than Mississippi. */
export const isTigerForm = (state, tiger) => !!tiger || (isTigerState(state) && String(state).toUpperCase() !== "MS");

/* The Census-fallback state of a point, or null (a wired state, DeSoto County MS, offshore, outside the U.S.). */
export function tigerStateFor(lat, lng) {
  const st = siteState({ lat: Number(lat), lng: Number(lng) });
  if (!st || !isTigerState(st)) return null;
  if (st === "MS" && inDeSotoEnvelope(Number(lat), Number(lng))) return null;
  return st;
}

export const TIGER_GOVERNS_NOTE =
  "City, county and township limits are the U.S. Census Bureau's boundaries. Outside a city the county (and, where one exists, the township or town) governs. Whether this state allows an ETJ is not modeled. Screening only — verify with the jurisdiction.";
export const TIGER_JURISDICTION_SOURCE_NAME = "U.S. Census Bureau (TIGERweb county, place and county-subdivision boundaries)";

/* LSADC (legal/statistical area description code) → how the name prints. ONE STYLE EVERYWHERE: a city reads "City of Orlando" — the same as Texas, Colorado, Georgia,
 * Tennessee and California — and a village / town / borough / township carries its own type like New Jersey and New York ("Village of Milford", "Naperville Township").
 * A consolidated government keeps the Census's own legal name ("Louisville/Jefferson County metro government"); a municipality (Alaska) reads bare. */
const PLACE_STYLE = { "25": "city", "43": "town", "47": "village", "21": "borough", "44": "township", "49": "township" };
const WORD = { city: "City", town: "Town", village: "Village", borough: "Borough" };

/* The printed name of a Census place or county subdivision (`attrs`: BASENAME, NAME, LSADC). */
export function tigerPlaceName(attrs) {
  const base = String((attrs && attrs.BASENAME) != null ? attrs.BASENAME : "").trim();
  if (!base) return null;
  const code = String((attrs && attrs.LSADC) != null ? attrs.LSADC : "").trim();
  const style = PLACE_STYLE[code];
  if (style === "township") return `${base} Township`;
  if (style) return `${WORD[style]} of ${base}`;
  if (code === "37" || code === "12" || code === "") return base; // Alaska's municipalities / a feature with no type code read bare
  const full = String((attrs && attrs.NAME) != null ? attrs.NAME : "").trim();
  return full || base; // consolidated governments, urban counties, cities-and-boroughs: the Census's own legal name
}
/* A county's name: the bare BASENAME for a county (06), the Census's own full name for a parish, borough, census area, municipality or independent city. */
export function tigerCountyName(attrs) {
  const base = String((attrs && attrs.BASENAME) != null ? attrs.BASENAME : "").trim();
  const full = String((attrs && attrs.NAME) != null ? attrs.NAME : "").trim();
  if (!base) return full || null;
  const lsad = String((attrs && attrs.LSADC) != null ? attrs.LSADC : "").trim();
  return lsad && lsad !== "06" && full ? full : base;
}
/* A name that already carries its own noun, so "<name> County" would be wrong ("East Baton Rouge Parish County"). */
export const COUNTY_NAME_HAS_NOUN_RE = /\s(Parish|Borough|Census Area|Municipality|Municipio|city)$/i;
