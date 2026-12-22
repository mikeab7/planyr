/* Jurisdiction + road-authority identify (B93 / B94) — ONE generic, registry-driven
 * ArcGIS-REST connector that rides the browser-local SWR cache (B96).
 *
 * What it answers, on explicit request (a click or "check this parcel" — NEVER
 * auto-loaded on every parcel):
 *   B93 — which jurisdictions a point/parcel falls in: incorporated city (or
 *         "unincorporated"), ETJ, and county. The whole parcel is tested (a polygon
 *         intersect, not just the centroid), so a boundary straddle returns EVERY
 *         jurisdiction it touches rather than forcing one answer.
 *   B94 — who maintains the road fronting a clicked point: State (TxDOT) / county /
 *         city / federal — a nearest-segment query against the TxDOT roadway lines.
 *
 * Design rules (from the backlog):
 *  - ONE connector, parameterized per source. Adding a city/source = adding a
 *    registry ROW (endpoint URL, layer, field map, query kind), never new code.
 *  - Every source names its fields differently; the field map normalizes each into
 *    one internal shape so the UI is source-agnostic.
 *  - Reuse existing GIS infra: the same SWR cache (B96), the same honest status +
 *    visible data-age, the same EPSG:4326 lon/lat boundary as the parcel identify.
 *  - Screening-only: results always carry a source + age and a "verify with the
 *    jurisdiction" note; ETJ especially is volatile. Never a legal determination.
 *  - Honest unknown beats a wrong guess (road jurisdiction data is patchy).
 *
 * Endpoints below were verified live + calibrated against known ground 2026-06-15
 * (downtown Houston → city "Houston" / county "Harris"; IH=State, CR=County,
 * LS=City). The pure logic (param build, normalization, nearest-segment, agency
 * mapping) takes an injectable fetch + cache so it unit-tests in Node, no network.
 */

import { GIS_MAX_GET_URL } from "./gisFetch.js";
import { gisCache as defaultCache } from "./gisCache.js";
import { GIS_SOURCES } from "../../../shared/gis/sources.js";
import { fetchArcgisJson, gisErrorMessage } from "./gisFetch.js";
import { proxyServiceUrl } from "../../../shared/gis/gisProxyCore.js";
/* B209502 — the network-free county floor beneath the live boundary identify. Pure; answers only
 * once its asset is resident, and returns a `pending` verdict rather than a guess before that. */
import { resolveCounty } from "./countyPolygons.js";
/* NEW-1 (B367296) — the ONE canonical label formatter. Read its header before changing any badge
 * wording: it owns the four shapes and the three-level separator grammar that keeps a governing
 * authority from being joined to a merely-adjacent city by the same mark. */
import { formatJurisdictionLabel } from "./jurisdictionLabel.js";
/* NEW-1 (Georgia) — the pure Georgia facts: envelope, consolidated city-counties, the county-governs note. */
import { GA_ENVELOPE, georgiaConsolidatedFor, GA_COUNTY_GOVERNS_NOTE, GA_CONSOLIDATED_NOTE } from "./georgiaJurisdiction.js";
/* NEW-1 (Tennessee) — the pure Tennessee facts: routing box, the three consolidated governments, the road-authority decoder. */
import {
  TN_ENVELOPE, inTennesseeEnvelope, inTennesseeOutline, tennesseeConsolidatedFor, tnRoadAuthority,
  TN_COUNTY_GOVERNS_NOTE, TN_CONSOLIDATED_NOTE, SHELBY_UDC_NOTE, shelbyUdcApplies,
} from "./tennesseeJurisdiction.js";
/* NEW-1 (DeSoto County MS, B2507059) — the pure Mississippi facts: the routing box, the relay URLs of the county's own County Outline + Municipalities layers. */
import { inDeSotoEnvelope, MS_COUNTY_URL, MS_CITY_URL, MS_COUNTY_GOVERNS_NOTE } from "./mississippiJurisdiction.js";
/* NEW-1 (California) — the California twin: envelope, the one consolidated city-county (San Francisco), the
 * county-governs note, and the three legal city names the CDT layer publishes. Same shape, same rules. */
import { inCaliforniaEnvelope, CA_CITY_DISPLAY, californiaConsolidatedFor, CA_COUNTY_GOVERNS_NOTE, CA_CONSOLIDATED_NOTE } from "./californiaJurisdiction.js";
import {
  inNewJerseyEnvelope, inNewYorkEnvelope, inNjNyEnvelope, municipalName, municipalType, NY_COUNTY_DISPLAY,
  NJ_MUNICIPAL_NOTE, NY_MUNICIPAL_NOTE,
} from "./njnyJurisdiction.js"; // NEW-1 (New Jersey + New York)
import { tigerStateFor, isTigerState, tigerPlaceName, tigerCountyName, TIGER_JURISDICTION_SOURCE_NAME, TIGER_GOVERNS_NOTE } from "./tigerJurisdiction.js"; // every state with no state layer of its own (U.S. Census)
import { inOhioEnvelope, withholdCoveredTownships, OH_GOVERNS_NOTE } from "./ohioJurisdiction.js"; // NEW-1 (Ohio — county, municipality, township)
/* NEW-1 (DFW ETJ) — the one reader of a publisher's ETJ name column (overlap splits, prefix strips). */
import { limitLineFlags, limitLineNote } from "./limitLineFlags.js";
import { etjNamesOf } from "./etjNames.js";
/* ⛔ NEW-2 — A SHARE IS AN AREA FRACTION ON THE REAL RING. Read `jurisdictionShare.js`'s header
 * before touching how membership is decided here: point/vertex sampling measured 75% where the
 * area is 96.2% on the owner's own Goose Creek parcel, and 70–85% where it is 99% at Grand Port. */
import {
  areaShare, unionAreaSqM, ringsAsPolygons, esriPolygons, SQM_PER_ACRE,
  siteWindow, clipPolysToWindow, normalizePolys, distanceToBoundaryM, subtractNorm,
} from "./jurisdictionShare.js";
import { yieldToMain } from "./yieldToMain.js";
/* ⛔ NEW-1 — "city limits" is three jurisdiction classes, not a boolean. */
import { classifyCityLimit, CITY_LIMIT_CLASSES, dominantClass } from "./cityLimitClass.js";
import { siteState } from "./siteRegion.js";

// ---------------------------------------------------------------------------
// Source registry — one row per layer. `kind` picks the query: "polygon" = a
// point/parcel intersect (city/ETJ/county); "line" = nearest-segment within a
// tolerance (roads). `fields` maps the source's column names to our internal keys.
// A row with `unavailable:true` (no public endpoint yet) degrades gracefully.
// ---------------------------------------------------------------------------
/* Census rows (countyUs, consUs, cityUs, townUs) answered WITHOUT the LSADC / NAME columns for about an hour on 2026-12-16 (build b8ac2d7 to 3a9e832) and that was cached for up to 30 days;
 * their keys carry a revision so those incomplete copies are never read again. */
const censusCacheRev = (id) => (/^(countyUs|consUs|cityUs|townUs)$/.test(id) ? ":f2" : "");

export const JURISDICTION_SOURCES = {
  county: {
    id: "county", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.county.serviceUrl, // endpoint from the registry (B369) — never inline
    fields: { name: "CNTY_NM", fips: "FIPS_ST_CNTY_CD" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "TxDOT TPP (statewide)",
    note: "Texas county boundary (TxDOT). Screening only — verify with the jurisdiction.",
  },
  /* NEW-5 — Colorado's county boundaries. Same `role: "county"` so every downstream consumer
   * (authorityForJurisdiction, the badge, the flood-group scoping) reads it identically; only the
   * endpoint and field names differ. Routed to by `countySourcesForPoint`, never by default. */
  countyCo: {
    id: "countyCo", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyCo.serviceUrl,
    fields: { name: "NAME20", fips: "GEOID20" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "Colorado statewide county boundaries",
    note: "Colorado county boundary. Screening only — verify with the jurisdiction.",
  },
  /* B-NEW (2026-11-24) — Colorado's CITY role. Colorado had a county row (countyCo) and NO city row at all, so every Colorado site asked zero city
   * sources, `cityCentroid` stayed null and the badge led with "Couldn't check city limits" with no request ever made. DOLA's statewide municipal
   * boundaries (registry `cityCo`, full-purpose only) answer it; a point in none is unincorporated county. Routed to inside Colorado only. */
  cityCo: {
    id: "cityCo", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityCo.serviceUrl,
    fields: { name: GIS_SOURCES.cityCo.fields.name },
    fullPurposeOnly: GIS_SOURCES.cityCo.fullPurposeOnly,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Colorado DOLA municipal boundaries",
    note: "Colorado municipal limits (DOLA). A point in none reads as unincorporated — the county governs. Screening only — verify with the city.",
  },
  /* NEW-1 (Georgia) — DCA statewide counties. Same `role: "county"` as the Texas and Colorado rows, so
   * every downstream consumer reads it identically; only endpoint and field names differ. Routed to by
   * `countySourcesForPoint` inside the Georgia envelope, never by default. */
  countyGa: {
    id: "countyGa", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyGa.serviceUrl,
    fields: { name: "NAME", fips: "GEOID" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "Georgia DCA statewide county boundaries",
    note: "Georgia county boundary (DCA). Screening only — verify with the jurisdiction.",
  },
  /* NEW-1 (Georgia) — DCA municipal limits. Full-purpose only (Georgia has no limited-purpose class in
   * this layer); the city role answers a SHARE, so it needs the polygons. */
  cityGa: {
    id: "cityGa", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityGa.serviceUrl,
    fields: { name: "cityname", fips: "GEOID" },
    fullPurposeOnly: GIS_SOURCES.cityGa.fullPurposeOnly,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Georgia DCA municipal boundaries",
    note: "Georgia city limits (DCA). A point in no city is unincorporated — the county governs (Georgia has no ETJ). Screening only — verify with the city.",
  },
  /* NEW-1 (Tennessee) — the State of Tennessee's county and city layers. Same roles as Georgia's, so every downstream consumer
   * reads them identically. Routed to by `countySourcesForPoint` / `citySourcesForPoint` inside the Tennessee box, never by
   * default. The city layer is NAME-only and a city that crosses a county line is one polygon, so the county of a site always
   * comes from the county role at the site itself. */
  countyTn: {
    id: "countyTn", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyTn.serviceUrl,
    fields: { name: "NAME", fips: "GEOID" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "State of Tennessee county boundaries",
    note: "Tennessee county boundary (State of Tennessee, edited 2026-03-18). Screening only — verify with the jurisdiction.",
  },
  /* NEW-1 (DeSoto County MS, B2507059) — the county's own County Outline and Municipalities layers (BaseLayers 8 and 4, through the relay). Same roles as Tennessee's, so every
   * downstream consumer reads them identically. Routed to ONLY inside DeSoto County's box, where the Tennessee line makes the two states' routing boxes overlap: both state layers are
   * asked there and the one that names a county decides the state. Mississippi has no ETJ, and outside the five cities the county governs. */
  countyMs: {
    id: "countyMs", role: "county", label: "County", kind: "polygon",
    url: MS_COUNTY_URL,
    fields: { name: "COUNTY" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "DeSoto County, MS GIS — County Outline",
    note: "DeSoto County boundary (the county's own GIS). Screening only — verify with the jurisdiction.",
  },
  cityMs: {
    id: "cityMs", role: "city", label: "City limits", kind: "polygon",
    url: MS_CITY_URL,
    fields: { name: "NAME" },
    titleCaseName: true, // the layer publishes OLIVE BRANCH / HORN LAKE in capitals
    fullPurposeOnly: true,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "DeSoto County, MS GIS — Municipalities",
    note: "DeSoto County's five city limits (Olive Branch, Southaven, Horn Lake, Hernando, Walls). A point in none is unincorporated — the county governs (Mississippi has no ETJ). Screening only — verify with the city.",
  },
  cityTn: {
    id: "cityTn", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityTn.serviceUrl,
    fields: { name: "NAME" },
    fullPurposeOnly: GIS_SOURCES.cityTn.fullPurposeOnly,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "State of Tennessee city boundaries",
    note: "Tennessee city limits (State of Tennessee, edited 2026-03-18 — annexations since then are not in it). A point in no city is unincorporated — the county governs (Tennessee has no ETJ). Screening only — verify with the city.",
  },
  /* NEW-1 (California) — CDT State Geoportal counties. Same `role: "county"`, so every downstream consumer
   * reads it identically; only endpoint and field names differ. Routed to by `countySourcesForPoint` inside
   * the California envelope, never by default. */
  countyCa: {
    id: "countyCa", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyCa.serviceUrl,
    fields: { name: "CDT_NAME_SHORT", fips: "CENSUS_GEOID" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "California CDT statewide county boundaries",
    note: "California county boundary (CDT State Geoportal). Screening only — verify with the jurisdiction.",
  },
  /* NEW-1 (California) — CDT incorporated-city limits (land rows only: the registry row's `where` withholds
   * the offshore water polygons and the unincorporated community of Mountain House). Full-purpose only. */
  cityCa: {
    id: "cityCa", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityCa.serviceUrl,
    fields: { name: "CDT_NAME_SHORT", fips: "CENSUS_GEOID" },
    where: GIS_SOURCES.cityCa.where,
    nameDisplay: CA_CITY_DISPLAY,
    fullPurposeOnly: GIS_SOURCES.cityCa.fullPurposeOnly,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "California CDT city boundaries",
    note: "California city limits (CDT State Geoportal). A point in no city is unincorporated — the county governs (California cities have no ETJ). Screening only — verify with the city.",
  },
  /* NEW-1 (New Jersey) — NJOGIS counties. Same `role: "county"`, so every downstream consumer reads it identically.
   * Routed to by `countySourcesForPoint` inside the NJ outline, never by default. NJOGIS publishes the county ALL-CAPS. */
  countyNj: {
    id: "countyNj", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyNj.serviceUrl,
    fields: { name: "COUNTY", fips: "FIPSSTCO" },
    titleCaseName: true,
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "NJOGIS statewide county boundaries",
    note: "New Jersey county boundary (NJOGIS). Screening only — verify with the jurisdiction.",
  },
  /* NEW-1 (New Jersey) — NJOGIS municipal boundaries: all 564 municipalities tile the state, one government per polygon, so
   * `fullPurposeOnly`. The internal name carries the type as a suffix (see njnyJurisdiction.js); `municipalTier` marks a
   * source the containment probe must ask in addition to the others in its role. */
  cityNj: {
    id: "cityNj", role: "city", label: "Municipal boundaries", kind: "polygon",
    url: GIS_SOURCES.cityNj.serviceUrl,
    fields: { name: "NAME", type: "MUN_TYPE", fips: "CENSUS2020" },
    municipal: { baseField: "NAME", typeField: "MUN_TYPE" },
    municipalTier: "municipality",
    fullPurposeOnly: GIS_SOURCES.cityNj.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "NJOGIS municipal boundaries",
    note: "New Jersey municipal boundaries (NJOGIS). Every acre of the state is in a municipality — the municipality, not the county, is the zoning and site-plan authority. Screening only — verify with the municipality.",
  },
  /* NEW-1 (New York) — NYS ITS Civil Boundaries. Counties: "St Lawrence" is printed "St. Lawrence". */
  countyNy: {
    id: "countyNy", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyNy.serviceUrl,
    fields: { name: "NAME", fips: "FIPS_CODE" },
    nameDisplay: NY_COUNTY_DISPLAY,
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "NYS ITS statewide county boundaries",
    note: "New York county boundary (NYS ITS Civil Boundaries). Screening only — verify with the jurisdiction.",
  },
  /* NEW-1 (New York) — the CITY ROLE IS THREE TIERS here: a village, then the town that holds it, or a city instead of a town.
   * Zoning and site-plan approval come from the village if the site is in one, otherwise the town or city, so all three are
   * asked and all three are named. Listed in governing order; the label sorts them again so the order never depends on a response. */
  villageNy: {
    id: "villageNy", role: "city", label: "Village limits", kind: "polygon",
    url: GIS_SOURCES.villageNy.serviceUrl,
    fields: { name: "NAME", town: "TOWN", fips: "FIPS_CODE" },
    municipal: { baseField: "NAME", typeConst: "Village" },
    municipalTier: "village",
    fullPurposeOnly: GIS_SOURCES.villageNy.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "NYS ITS Civil Boundaries (villages)",
    note: "New York village limits (NYS ITS). A village's own board approves zoning and site plans inside it. Screening only — verify with the village.",
  },
  cityNy: {
    id: "cityNy", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityNy.serviceUrl,
    fields: { name: "NAME", fips: "FIPS_CODE" },
    municipal: { baseField: "NAME", typeConst: "City" },
    municipalTier: "city",
    fullPurposeOnly: GIS_SOURCES.cityNy.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "NYS ITS Civil Boundaries (cities)",
    note: "New York city limits (NYS ITS). New York City is one city spanning five counties. Screening only — verify with the city.",
  },
  townNy: {
    id: "townNy", role: "city", label: "Town limits", kind: "polygon",
    url: GIS_SOURCES.townNy.serviceUrl,
    fields: { name: "NAME", fips: "FIPS_CODE" },
    municipal: { baseField: "NAME", typeConst: "Town" },
    municipalTier: "town",
    fullPurposeOnly: GIS_SOURCES.townNy.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "NYS ITS Civil Boundaries (towns)",
    note: "New York town limits (NYS ITS). Land outside a city is in a town; a village inside it may be the zoning authority instead. Screening only — verify with the town.",
  },
  /* NEW-1 (Ohio) — the State of Ohio's county, municipal and township layers (maps.ohio.gov, CORS-open, no relay). The county decides "is this Ohio"
   * (point-in-polygon, never the box). The city role is TWO tiers, like New York's: a municipality (bare name — the layer does not say city vs village), then
   * the township that holds it ("Turtle Creek Township"). The township is withheld whenever a municipality holds the WHOLE site (#38; ohioJurisdiction.js).
   * Ohio has no ETJ. */
  countyOh: {
    id: "countyOh", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyOh.serviceUrl,
    fields: { name: "name", fips: "fips_code" },
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "State of Ohio county boundaries",
    note: "Ohio county boundary (State of Ohio, land only). Screening only — verify with the jurisdiction.",
  },
  cityOh: {
    id: "cityOh", role: "city", label: "City / village limits", kind: "polygon",
    url: GIS_SOURCES.cityOh.serviceUrl,
    fields: { name: "municipality", fips: "fips_code" },
    municipalTier: "municipality",
    fullPurposeOnly: GIS_SOURCES.cityOh.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "State of Ohio municipal boundaries",
    note: "Ohio municipal limits (State of Ohio — cities and villages; the layer does not say which). Outside every municipality the township governs. Ohio has no ETJ. Screening only — verify with the municipality.",
  },
  townshipOh: {
    id: "townshipOh", role: "city", label: "Township limits", kind: "polygon",
    url: GIS_SOURCES.townshipOh.serviceUrl,
    fields: { name: "twp_name", fips: "fips_code" },
    municipal: { baseField: "twp_name", typeConst: "Township" },
    municipalTier: "township",
    fullPurposeOnly: GIS_SOURCES.townshipOh.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "State of Ohio township boundaries",
    note: "Ohio township boundary (State of Ohio). Land outside every municipality is governed by its township (zoning) and the county. Screening only — verify with the township.",
  },
  /* Every state with no state layer wired (+ Mississippi outside DeSoto): the U.S. Census Bureau's TIGERweb, CORS-open, no relay. Routed by Planyr's own state
   * boundaries (tigerJurisdiction.js `tigerStateFor`). The city role is TWO tiers like Ohio's: an incorporated place, then the township / town that holds it. */
  countyUs: {
    id: "countyUs", role: "county", label: "County", kind: "polygon",
    url: GIS_SOURCES.countyUs.serviceUrl,
    // The query asks ONLY the columns named here, so the legal-type code (LSADC) and the full name (NAME) must be listed for buildName to see them.
    fields: { name: "BASENAME", fips: "GEOID", type: "LSADC", fullName: "NAME" },
    buildName: tigerCountyName,
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: TIGER_JURISDICTION_SOURCE_NAME,
    note: "County boundary (U.S. Census Bureau). Screening only — verify with the jurisdiction.",
  },
  consUs: {
    id: "consUs", role: "city", label: "Consolidated city-county limits", kind: "polygon",
    url: GIS_SOURCES.consUs.serviceUrl,
    // The query asks ONLY the columns named here, so the legal-type code (LSADC) and the full name (NAME) must be listed for buildName to see them.
    fields: { name: "BASENAME", fips: "GEOID", type: "LSADC", fullName: "NAME" },
    where: GIS_SOURCES.consUs.where,
    buildName: tigerPlaceName,
    municipalTier: "municipality",
    fullPurposeOnly: GIS_SOURCES.consUs.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: TIGER_JURISDICTION_SOURCE_NAME,
    note: "Consolidated city-county limits (U.S. Census Bureau): the city and the county are one government. Screening only — verify with the jurisdiction.",
  },
  cityUs: {
    id: "cityUs", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.cityUs.serviceUrl,
    // The query asks ONLY the columns named here, so the legal-type code (LSADC) and the full name (NAME) must be listed for buildName to see them.
    fields: { name: "BASENAME", fips: "GEOID", type: "LSADC", fullName: "NAME" },
    where: GIS_SOURCES.cityUs.where,
    buildName: tigerPlaceName,
    municipalTier: "municipality",
    fullPurposeOnly: GIS_SOURCES.cityUs.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: TIGER_JURISDICTION_SOURCE_NAME,
    note: "Incorporated city, village, town and borough limits (U.S. Census Bureau). Census-designated places are not governments and are not shown. Screening only — verify with the municipality.",
  },
  townUs: {
    id: "townUs", role: "city", label: "Township / town limits", kind: "polygon",
    url: GIS_SOURCES.townUs.serviceUrl,
    // The query asks ONLY the columns named here, so the legal-type code (LSADC) and the full name (NAME) must be listed for buildName to see them.
    fields: { name: "BASENAME", fips: "GEOID", type: "LSADC", fullName: "NAME" },
    where: GIS_SOURCES.townUs.where,
    buildName: tigerPlaceName,
    municipalTier: "township",
    fullPurposeOnly: GIS_SOURCES.townUs.fullPurposeOnly,
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: TIGER_JURISDICTION_SOURCE_NAME,
    note: "Active township, town and borough limits (U.S. Census Bureau); statistical divisions are not shown. Screening only — verify with the township or town.",
  },
  city: {
    id: "city", role: "city", label: "City limits", kind: "polygon",
    url: GIS_SOURCES.city.serviceUrl,
    fields: { name: "city_name" },
    /* NEW-1 — this source carries FULL-PURPOSE limits only, and that is measured, not assumed:
     * see the `fullPurposeOnly` note on its registry row. */
    fullPurposeOnly: GIS_SOURCES.city.fullPurposeOnly,
    /* NEW-2 — the city role answers a SHARE, so it needs the polygons, not just their names. */
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "TxGIO (statewide)",
    note: "Texas city limits (TxGIO). A point in no city reads as unincorporated. Screening only — verify with the city.",
  },
  isd: {
    id: "isd", role: "isd", label: "School district", kind: "polygon",
    url: GIS_SOURCES.isd.serviceUrl, // TEA statewide school-district boundaries (B764) — from the registry
    fields: { name: "NAME", number: "DISTRICT_N" },
    ttl: 30 * 24 * 3600 * 1000, // districts change rarely; a month keeps the cached copy fresh
    sourceName: "Texas Education Agency (TEA)",
    note: "School district (ISD) — a taxing / attendance boundary, not a service network. Screening only; verify with the district.",
  },
  // ETJ is fragmented — there is NO statewide ETJ layer, and unlike Houston (where
  // H-GAC publishes ONE regional layer) the Austin/DFW metros publish ETJ city-by-city.
  // So ETJ is a REGION-ROUTED LIST of sources (see ETJ_SOURCES below), not one row here:
  // a click only queries the metro(s) whose bbox contains it, so a Houston lookup never
  // touches the Austin/DFW servers (no added latency for the Houston use case).
  road: {
    id: "road", role: "road", label: "Road maintenance authority", kind: "line",
    url: GIS_SOURCES.road.serviceUrl,
    // route = inventory id; name = local-street name (STE_NAM); hwy = coded on-system route
    // (HWY, e.g. "SL0008"); toll = toll-facility name; system = HSYS; authority = maint code;
    // funcClass = FHWA functional class (B94 per-road rows: name + class for the row + tie-break).
    fields: { route: "RIA_RTE_ID", name: "STE_NAM", hwy: "HWY", toll: "TOLL_NM", system: "HSYS", authority: "RDWAY_MAINT_AGCY", funcClass: "F_SYSTEM" },
    tolMeters: 40,
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "TxDOT Roadway Inventory",
    note: "Maintenance authority from the TxDOT Roadway Inventory. Local-road coverage is patchy — an honest \"unknown\" beats a wrong guess. Screening only.",
  },
  /* NEW-1 (Tennessee) — TDOT's Road Segment inventory (updated monthly): GOVT_CTRL names who owns and maintains each segment. The
   * Tennessee counterpart of the TxDOT row above, chosen by LOCATION in `identifyRoadAuthority` so no caller changes. */
  roadTn: {
    id: "roadTn", role: "road", label: "Road maintenance authority", kind: "line",
    url: GIS_SOURCES.roadTn.serviceUrl,
    fields: { name: "RTE_NME", authority: "GOVT_CTRL", system: "ADM_SYS", funcClass: "FUNC_CLASS", route: "NBR_RTE" },
    tolMeters: 40,
    ttl: 30 * 24 * 3600 * 1000,
    sourceName: "TDOT Road Segment inventory",
    note: "Maintenance authority from TDOT's Road Segment inventory (government control per segment; updated monthly). Screening only — verify with the road's owner.",
  },
};

/* The City of Mont Belvieu's own ArcGIS Server (NEW-1, 2026-11-12), reached through the same-origin /gis-proxy relay — see GIS_SOURCES.etj_montbelvieu. */
export const MONT_BELVIEU_RELAY = "/gis-proxy/www.cmbgis.com/arcgis/rest/services";
/* The https address a row's URL stands for: a relayed row (`/gis-proxy/<host>/…`) is the host's own server, which the weekly verifier and the audits reach directly. Any other URL is returned unchanged. */
export const etjUpstreamUrl = (source) => String((source && source.url) || "").replace(/^\/gis-proxy\//, "https://");

/* ETJ (extraterritorial jurisdiction) sources — fragmented by region, so this is a
 * LIST, each row scoped to a metro `bbox` [latMin, lonMin, latMax, lonMax]. A click is
 * routed to only the source(s) whose bbox covers it (`etjSourcesForPoint`), so:
 *   • Houston click → ONLY H-GAC (one query — identical cost to before; no slowdown)
 *   • Austin click  → ONLY the Austin layer
 *   • DFW click     → ONLY the Fort Worth layer
 * Adding a city/region = adding a row here (the registry design), never new code.
 * All are AGOL-hosted (services*.arcgis.com) → CORS-clean from the app origin; each was
 * verified live 2026-06-17. Coverage is the MAJOR cities (per the owner's call): Houston
 * gets the whole metro via H-GAC's regional layer; Austin = the City of Austin's 2-/5-mile
 * ETJ; DFW = the City of Fort Worth ETJ (Dallas itself is landlocked — ~no ETJ). Smaller
 * suburbs in Austin/DFW aren't covered yet (they publish per-city) → such a point reads
 * "not in a city ETJ". ETJ is volatile (SB2038 releases; annexations) — always screening-only. */
export const ETJ_SOURCES = [
  {
    id: "etj_hgac", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Houston–Galveston (H-GAC)", bbox: [28.3, -97.1, 31.0, -94.2],
    url: GIS_SOURCES.etj_hgac.serviceUrl,
    fields: { name: "CITY" }, titleCaseName: true,
    ttl: 7 * 24 * 3600 * 1000,
    /* NEW-1a — the roster is the HONEST bound on what this layer can answer, read from the registry
     * so there is one source of truth. The old `coverage` string claimed "all cities" and was wrong
     * by about seventy of them. */
    roster: GIS_SOURCES.etj_hgac.roster,
    sourceName: "H-GAC (Houston-Galveston Area Council)", coverage: "34 named cities in the H-GAC region — NOT all of them (see `roster`)",
    note: "City ETJ across the H-GAC 13-county region. Screening only; verify with the city.",
  },
  /* ⛔ NEW-1 (Fort Bend) — THE COUNTY'S OWN ETJ TABLE IS THE ANSWER INSIDE THE COUNTY, H-GAC IS THE BACKUP (owner constraint #39: the
   * county's own server first, the regional one when it does not answer). H-GAC's mosaic was last edited 2024-02-23; Fort Bend County's
   * `City ETJs` carries Rosenberg's 2026-04-23 removal of 180.73 ac and Fulshear's 2024-11-20 population-over-5K resolution, which H-GAC cannot.
   * `supersedes` is applied by `supersededSourceIds` and only for a point the county layer proves is IN Fort Bend County (`supersedeCounty`):
   * a Harris or Brazoria point inside this row's box keeps H-GAC exactly as before, and a county layer that fails puts H-GAC straight back. */
  {
    id: "etj_fortbend", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Fort Bend County", bbox: [29.25, -96.1, 29.8, -95.42],   // the county line layer's own extent (29.263–29.789, −96.085–−95.424), padded
    url: GIS_SOURCES.etj_fortbend.serviceUrl,
    fields: { name: "City" }, titleCaseName: true,
    roster: GIS_SOURCES.etj_fortbend.roster,
    softFail: true, supersedes: ["etj_hgac"], supersedeCounty: "Fort Bend", supersedeClipUrl: GIS_SOURCES.county_fortbend.serviceUrl,   // the drawn layer cuts H-GAC by the county line
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Fort Bend County GIS", dataLastEdited: GIS_SOURCES.etj_fortbend.dataLastEdited,
    coverage: "Fort Bend County (20 cities' ETJ)",
    note: "Fort Bend County GIS's City ETJs table — fresher than H-GAC's regional layer (newest edit 2026-04-23). Screening only; verify with the city.",
  },
  /* ⛔ Waller County (sweep 2026-11-22) — the Fort Bend pattern: the county's own ETJ table is FIRST inside Waller County, H-GAC the backup (#39).
   * H-GAC has no Brookshire ETJ polygon; the county's table answers "BROOKSHIRE ETJ" (the " ETJ" suffix is the layer's own — stripped for display). */
  {
    id: "etj_waller", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Waller County", bbox: [29.775, -96.3, 30.3, -95.7],   // south edge 29.775: Waller's own southern line sits near 29.78; trimmed so Fort Bend sites (Bain, 29.771) never ask the Waller rows
    url: GIS_SOURCES.etj_waller.serviceUrl,
    fields: { name: "Name" }, nameStrip: GIS_SOURCES.etj_waller.nameStrip, titleCaseName: true,
    roster: GIS_SOURCES.etj_waller.roster,
    softFail: true, supersedes: ["etj_hgac"], supersedeCounty: "Waller", supersedeClipUrl: GIS_SOURCES.county_waller.serviceUrl, supersedeClipWhere: GIS_SOURCES.county_waller.where,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Waller County GIS", dataLastEdited: GIS_SOURCES.etj_waller.dataLastEdited,
    coverage: "Waller County (10 cities' ETJ)",
    note: "Waller County GIS's ETJ table — H-GAC's regional layer has no Brookshire ETJ (newest county edit 2026-09-02). Screening only; verify with the city.",
  },
  /* NEW-1 (Fort Bend) — THE SB 2038 EVIDENCE. `release: true` is the same contract as Fort Worth's row below: a point inside one never reads as a
   * plain ETJ (`identifyJurisdiction` → `etjReleased`), and the share pass never counts it. What the county's Land Ordinances layer records is a
   * filed removal from "<City> ETJ" — the city's name is the polygon's own `City` column with " ETJ" stripped, so it reads "Fulshear ETJ release
   * area", not "Fort Worth". Which polygons count is the registry row's `where` (see there). */
  {
    id: "etj_release_fortbend", role: "etj", release: true, softFail: true, label: "ETJ release area (SB 2038)", kind: "polygon",
    region: "Fort Bend County ETJ releases", bbox: [29.25, -96.1, 29.8, -95.42],
    url: GIS_SOURCES.etj_release_fortbend.serviceUrl,
    fields: { name: "City" }, nameStrip: GIS_SOURCES.etj_release_fortbend.nameStrip, titleCaseName: true,
    where: GIS_SOURCES.etj_release_fortbend.where,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Fort Bend County GIS (Land Ordinances)", dataLastEdited: GIS_SOURCES.etj_release_fortbend.dataLastEdited,
    coverage: "Fort Bend County ETJ releases and removals filed 2020 or later",
    note: "Land the county's Land Ordinances layer records as released or removed from a city's ETJ (SB 2038 petitions and city ordinances). Status is the city's to confirm.",
  },
  /* ⛔ NEW-2 (Harris) — HARRIS COUNTY'S OWN ETJ TABLE, ASKED ONLY WHEN H-GAC HAS NOTHING TO SAY. `fallbackFor` keeps this row OUT of
   * `etjSourcesForPoint` (a Houston click is still exactly one query, H-GAC) and into `etjFallbackSourcesForPoint`: the identify asks it when the
   * primary's answer is empty or failed. `jurisdiction.js`'s own history: H-GAC answered nothing at three of six points in the owner's Houston
   * sweep, and its ArcGIS Online org runs on a metered quota that has refused queries outright (registry `outage`). Its roster carries KATY, which
   * H-GAC's does not. The drawn layer shows its ground only where H-GAC draws none (`vectorLayers`). */
  {
    id: "etj_harris", role: "etj", fallbackFor: "etj_hgac", softFail: true, label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Harris County", bbox: [29.45, -96.0, 30.2, -94.85],   // Harris County is 29.5–30.17, −95.97–−94.91; padded
    url: GIS_SOURCES.etj_harris.serviceUrl,
    fields: { name: "Name" }, titleCaseName: true,
    roster: GIS_SOURCES.etj_harris.roster,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Harris County GIS", coverage: "Harris County — 8 cities' ETJ (Baytown, Deer Park, Houston, Katy, La Porte, Pasadena, Pearland, Waller)",
    note: "Harris County GIS's City ETJ table, used when H-GAC's regional layer returns nothing. Screening only; verify with the city.",
  },
  /* ⛔ NEW-1a — BAYTOWN, because H-GAC's "regional" mosaic does not carry it. The owner reported
   * that part of Goose Creek is in Baytown's city limits and part in its ETJ; the app showed
   * neither, because the one ETJ source it asks omits Baytown entirely (see `roster` on the H-GAC
   * row). Measured on his site `sms69x8rb2qk`: 6 of 14 tested parcels inside Baytown's limits, the
   * other 8 inside Baytown's ETJ, none unincorporated. This layer carries a single jurisdiction, so
   * it takes `nameConst` exactly like the Austin and Fort Worth rows. */
  {
    id: "etj_baytown", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Baytown", bbox: [29.6, -95.15, 30.0, -94.75],
    url: GIS_SOURCES.etj_baytown.serviceUrl,
    fields: { name: null }, nameConst: "Baytown",
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Baytown GIS", coverage: "City of Baytown ETJ",
    note: "City of Baytown ETJ, from the city's own layer (the H-GAC regional ETJ mosaic does not include Baytown). Screening only; verify with the city.",
  },
  /* ⛔ NEW-1 (2026-11-12) — CHAMBERS COUNTY. Neither H-GAC's mosaic (zero Chambers cities) nor Baytown's own ETJ carries Mont Belvieu, Cove, Beach City or Old River-Winfree, so a site at (-94.86, 29.89) read
   * "Unincorporated". The City of Mont Belvieu's own server publishes its ETJ and a copy of its neighbours' ETJ lines; both are read through the same-origin relay (the server's CORS is unmeasured). The
   * copy row has no publish date and says so (`copy`, constraint #40), and its roster is the honest bound: Baytown stays on its own publisher's row, Dayton / Liberty are not claimed. */
  {
    id: "etj_montbelvieu", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Mont Belvieu", bbox: [29.79, -94.99, 29.94, -94.76],   // the ETJ polygon is lat 29.82–29.91, lng −94.97 – −94.79 (measured 2026-11-12), padded ~0.03°
    url: MONT_BELVIEU_RELAY + "/AdministrativeArea_v2/MapServer/1",
    fields: { name: null }, nameConst: "Mont Belvieu",
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Mont Belvieu GIS", coverage: "City of Mont Belvieu ETJ",
    note: "City of Mont Belvieu ETJ, from the city's own layer (H-GAC's regional ETJ mosaic carries no Chambers County city). Screening only; verify with the city.",
  },
  {
    id: "etj_chambers_neighbors", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Chambers County (Beach City · Cove · Old River-Winfree)", bbox: [29.62, -94.95, 29.93, -94.75],   // the three rings span lat 29.66–29.89, lng −94.91 – −94.78 (measured 2026-11-12), padded ~0.03°
    url: MONT_BELVIEU_RELAY + "/AdministrativeArea_v2/MapServer/5",
    fields: GIS_SOURCES.etj_chambers_neighbors.fields, nameStrip: GIS_SOURCES.etj_chambers_neighbors.nameStrip,
    nameDisplay: { "Old River": "Old River-Winfree" }, titleCaseName: true,
    where: GIS_SOURCES.etj_chambers_neighbors.where,
    roster: GIS_SOURCES.etj_chambers_neighbors.roster,
    ttl: 7 * 24 * 3600 * 1000,
    copy: { publisher: "City of Mont Belvieu GIS", asOf: null }, // a COPY of neighbouring cities' lines — constraint #40: say so, and say the date is not published
    sourceName: "City of Mont Belvieu GIS (a copy of neighbouring cities' ETJ lines; date not published)", coverage: "Beach City, Cove and Old River-Winfree ETJ — a copy, not the cities' own layers",
    note: "Beach City, Cove and Old River-Winfree ETJ as copied into the City of Mont Belvieu's GIS (not the cities' own layers; edition date not published). Screening only; verify with the city.",
  },
  {
    id: "etj_austin", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Austin", bbox: [29.7, -98.4, 30.95, -97.0],
    url: GIS_SOURCES.etj_austin.serviceUrl,
    fields: { name: null }, nameConst: "Austin",
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Austin GIS", coverage: "City of Austin 2-mile & 5-mile ETJ",
    note: "City of Austin ETJ (2-/5-mile). Other Austin-metro cities publish separately — add as rows. Screening only.",
  },
  {
    id: "etj_fortworth", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Dallas–Fort Worth", bbox: [32.4, -97.7, 33.15, -97.1], // = the layer's own extent (NEW-2); it was a whole-metro box
    url: GIS_SOURCES.etj_fortworth.serviceUrl,
    fields: { name: null }, nameConst: "Fort Worth",
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Fort Worth GIS", dataLastEdited: GIS_SOURCES.etj_fortworth.dataLastEdited, coverage: "City of Fort Worth ETJ",
    note: "City of Fort Worth ETJ from the city's own open-data boundaries service (81 polygons, edited 2026-09-01). Dallas is landlocked (~no ETJ). Screening only.",
  },
  /* ⛔ NEW-2 (DFW gaps) — SB 2038 RELEASE AREAS. `release: true` rows are NOT ETJ membership: a point inside one
   * never reads as a plain Fort Worth ETJ (see `identifyJurisdiction`: `etjReleased`), and the parcel-share
   * pass never counts them. The row's attributes are unread, so it claims nothing about effectiveness. */
  {
    id: "etj_release_fortworth", role: "etj", release: true, label: "ETJ release area (SB 2038)", kind: "polygon",
    region: "Fort Worth ETJ release areas", bbox: [32.4, -97.7, 33.15, -97.1],
    url: GIS_SOURCES.etj_release_fortworth.serviceUrl,
    fields: { name: null }, nameConst: "Fort Worth",
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Fort Worth GIS", coverage: "Fort Worth ETJ release areas",
    note: "Areas released, or petitioned for release, from Fort Worth's ETJ under SB 2038. Status is the city's to confirm.",
  },
  /* ⛔ NEW-1 (DFW) — the county-published multi-city ETJ tables. See the registry rows in
   * `shared/gis/sources.js` for WHY NCTCOG is not among them (it publishes no ETJ layer) and for
   * what `roster` / `completeCounties` do and do not claim. Each row reads the registry, so the
   * endpoint lives in one place. */
  {
    id: "etj_collin", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Collin County", bbox: [32.8, -97.0, 33.6, -95.9],
    url: GIS_SOURCES.etj_collin.serviceUrl,
    fields: GIS_SOURCES.etj_collin.fields, nameStrip: GIS_SOURCES.etj_collin.nameStrip,
    roster: GIS_SOURCES.etj_collin.roster, completeCounties: GIS_SOURCES.etj_collin.completeCounties,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Collin County GIS", dataLastEdited: GIS_SOURCES.etj_collin.dataLastEdited,
    coverage: "Collin County and the cities that reach into it",
    note: "Collin County GIS's ETJ table. Screening only; verify with the city.",
  },
  {
    id: "etj_rockwall", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Rockwall County", bbox: [32.75, -96.65, 33.15, -96.2],
    url: GIS_SOURCES.etj_rockwall.serviceUrl,
    fields: GIS_SOURCES.etj_rockwall.fields,
    roster: GIS_SOURCES.etj_rockwall.roster, completeCounties: GIS_SOURCES.etj_rockwall.completeCounties,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Rockwall County GIS", dataLastEdited: GIS_SOURCES.etj_rockwall.dataLastEdited,
    coverage: "Rockwall County",
    note: "Rockwall County GIS's ETJ table. Screening only; verify with the city.",
  },
  {
    id: "etj_denton", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Denton County", bbox: [32.9, -97.5, 33.5, -96.7],
    url: GIS_SOURCES.etj_denton.serviceUrl,
    fields: GIS_SOURCES.etj_denton.fields, nameStrip: GIS_SOURCES.etj_denton.nameStrip,
    undeterminedNames: GIS_SOURCES.etj_denton.undeterminedNames, rosterUnknown: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Denton County GIS", dataLastEdited: GIS_SOURCES.etj_denton.dataLastEdited,
    coverage: "Denton County and the cities that reach into it",
    note: "Denton County GIS's own current ETJ table (edited 2026-09-24). Strips the county marks \"Undetermined\" are disputed between two cities and read as such, never assigned. Screening only; verify with the city.",
  },
  /* ⛔ NEW-2 (DFW gaps) — see the registry rows for provenance, and for why NONE of these declares a
   * county complete. `where` (Dallas County) withholds polygons whose name a spatial join could not
   * confirm; it rides BOTH the identify and the drawn layer, so they cannot disagree. */
  {
    id: "etj_dallasco", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Dallas County", bbox: [32.52, -96.81, 33.01, -96.49],
    url: GIS_SOURCES.etj_dallasco.serviceUrl, fields: GIS_SOURCES.etj_dallasco.fields, where: GIS_SOURCES.etj_dallasco.where,
    roster: GIS_SOURCES.etj_dallasco.roster, ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Dallas County GIS", dataLastEdited: GIS_SOURCES.etj_dallasco.dataLastEdited,
    coverage: "Dallas County's small southern/eastern cities",
    note: "Dallas County GIS's ETJ table (2024). Ten polygons whose city name could not be confirmed against the adjoining city limits are withheld. Screening only; verify with the city.",
  },
  {
    id: "etj_ellis", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Ellis County", bbox: [32.18, -97.13, 32.58, -96.4],
    url: GIS_SOURCES.etj_ellis.serviceUrl, fields: GIS_SOURCES.etj_ellis.fields,
    roster: GIS_SOURCES.etj_ellis.roster, ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Ellis County ETJ compilation", dataLastEdited: GIS_SOURCES.etj_ellis.dataLastEdited,
    coverage: "eight Ellis County cities",
    note: "A compilation whose own source notes include \"Need to Research\" and \"Unofficial\" on some polygons. Screening only; verify with the city.",
  },
  {
    id: "etj_waxahachie", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Waxahachie", bbox: [32.25, -97.03, 32.53, -96.68],
    url: GIS_SOURCES.etj_waxahachie.serviceUrl, fields: { name: null }, nameConst: "Waxahachie", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Waxahachie planning", dataLastEdited: GIS_SOURCES.etj_waxahachie.dataLastEdited,
    coverage: "City of Waxahachie ETJ", note: "City of Waxahachie ETJ (2026). Screening only; verify with the city.",
  },
  {
    id: "etj_johnson", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Johnson County", bbox: [32.18, -97.76, 33.15, -96.86],
    url: GIS_SOURCES.etj_johnson.serviceUrl, fields: GIS_SOURCES.etj_johnson.fields, titleCaseName: true,
    roster: GIS_SOURCES.etj_johnson.roster, ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Johnson County SUD", dataLastEdited: GIS_SOURCES.etj_johnson.dataLastEdited,
    coverage: "eighteen cities in and around Johnson County",
    note: "A utility district's compile of city ETJs (2025). Screening only; verify with the city.",
  },
  {
    id: "etj_grayson", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Grayson County", bbox: [33.34, -97.0, 33.89, -96.34],
    url: GIS_SOURCES.etj_grayson.serviceUrl, fields: GIS_SOURCES.etj_grayson.fields, titleCaseName: true,
    roster: GIS_SOURCES.etj_grayson.roster, ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Grayson County thoroughfare-plan layer", dataLastEdited: GIS_SOURCES.etj_grayson.dataLastEdited,
    coverage: "sixteen Grayson County cities", note: "Grayson County cities' ETJs (2024). Screening only; verify with the city.",
  },
  {
    id: "etj_corsicana", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Corsicana", bbox: [31.98, -96.58, 32.18, -96.33],
    url: GIS_SOURCES.etj_corsicana.serviceUrl, fields: { name: null }, nameConst: "Corsicana", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Corsicana GIS", dataLastEdited: GIS_SOURCES.etj_corsicana.dataLastEdited,
    coverage: "City of Corsicana ETJ (city named by spatial join)", note: "Corsicana ETJ (2026); the publisher names no city — it is the ETJ abutting Corsicana's limits. Screening only.",
  },
  {
    id: "etj_bloominggrove", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Blooming Grove", bbox: [32.04, -96.77, 32.14, -96.67],
    url: GIS_SOURCES.etj_bloominggrove.serviceUrl, fields: { name: null }, nameConst: "Blooming Grove", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Blooming Grove planning layer", dataLastEdited: GIS_SOURCES.etj_bloominggrove.dataLastEdited,
    coverage: "Blooming Grove ETJ", note: "Blooming Grove ETJ (2024). Screening only; verify with the town.",
  },
  {
    id: "etj_forney", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Forney", bbox: [32.67, -96.53, 32.82, -96.35],
    url: GIS_SOURCES.etj_forney.serviceUrl, fields: { name: null }, nameConst: "Forney", where: GIS_SOURCES.etj_forney.where, ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Kaufman-area planning layer (named by spatial join)", dataLastEdited: GIS_SOURCES.etj_forney.dataLastEdited,
    coverage: "Forney ETJ", note: "Forney ETJ (2025); the publisher leaves the city name blank — named by the abutting city limits. Screening only; verify with the city.",
  },
  {
    id: "etj_talty", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Talty", bbox: [32.64, -96.46, 32.75, -96.34],
    url: GIS_SOURCES.etj_talty.serviceUrl, fields: { name: null }, nameConst: "Talty", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Kaufman-area planning layer (named by spatial join)", dataLastEdited: GIS_SOURCES.etj_talty.dataLastEdited,
    coverage: "Talty ETJ", note: "Talty ETJ (2025); named by the abutting city limits. Screening only; verify with the town.",
  },
  {
    id: "etj_mansfield", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Mansfield", bbox: [32.43, -97.24, 32.63, -97.04],
    url: GIS_SOURCES.etj_mansfield.serviceUrl, fields: { name: null }, nameConst: "Mansfield", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Mansfield GIS", dataLastEdited: GIS_SOURCES.etj_mansfield.dataLastEdited,
    coverage: "Mansfield ETJ", note: "Mansfield ETJ (2026). Screening only; verify with the city.",
  },
  {
    id: "etj_sunnyvale", role: "etj", label: "ETJ (extraterritorial jurisdiction)", kind: "polygon",
    region: "Sunnyvale", bbox: [32.72, -96.63, 32.86, -96.48],
    url: GIS_SOURCES.etj_sunnyvale.serviceUrl, fields: { name: null }, nameConst: "Sunnyvale", ttl: 7 * 24 * 3600 * 1000,
    sourceName: "Town of Sunnyvale GIS", dataLastEdited: GIS_SOURCES.etj_sunnyvale.dataLastEdited,
    coverage: "Sunnyvale ETJ", note: "Sunnyvale ETJ (2024), as published by the town. Screening only; verify with the town.",
  },
];

// bbox = [latMin, lonMin, latMax, lonMax] (same convention as COUNTIES_MAP).
const bboxHas = (b, lat, lng) => b && lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3];

/* Region routing: the ETJ source(s) whose metro bbox covers a point. A point outside
 * every covered metro returns [] (honest "no ETJ layer here" rather than a wrong guess).
 * This is what keeps a Houston click at exactly one ETJ query. Pure. */
export function etjSourcesForPoint(lat, lng) {
  return ETJ_SOURCES.filter((s) => !s.fallbackFor && bboxHas(s.bbox, lat, lng));
}
/* NEW-2 — the county-published ETJ rows that stand in for a primary that answered nothing (`fallbackFor`). Never part of `etjSourcesForPoint`:
 * routing a fallback in parallel would double every Houston click's cost. The identify asks these only after the primary came back empty. */
export function etjFallbackSourcesForPoint(lat, lng, primaryId) {
  return ETJ_SOURCES.filter((s) => s.fallbackFor && (!primaryId || s.fallbackFor === primaryId) && bboxHas(s.bbox, lat, lng));
}

/* ⛔ NEW-1 (Fort Bend) — WHICH ROUTED SOURCES A COUNTY'S OWN LAYER REPLACES. A source that declares `supersedes: [ids]` + `supersedeCounty`
 * replaces those sources' answers for a point the county layer proves is inside that county — and ONLY when its own query answered
 * (no error): a county server that is down puts the regional layer straight back (owner constraint #39). `parts[i]` is the i-th source's
 * identify outcome (`{ error }`); `countyName` is what `countyAtPoint` named for the point (null/unknown = no supersession, the old union).
 * Returns the Set of source ids to drop. Pure. */
export function supersededSourceIds(srcs, parts, countyName) {
  const drop = new Set();
  if (!countyName) return drop;
  (srcs || []).forEach((sx, i) => {
    if (!sx || !Array.isArray(sx.supersedes) || !sx.supersedes.length) return;
    const bare = (n) => String(n).replace(/\s+county$/i, "");
    if (!sx.supersedeCounty || !samePlace(bare(sx.supersedeCounty), bare(countyName))) return;
    if (!parts[i] || parts[i].error) return;
    for (const id of sx.supersedes) drop.add(id);
  });
  return drop;
}

/* ⛔ NEW-1a — DOES ANY ROUTED ETJ SOURCE ACTUALLY CARRY THIS CITY?
 *
 * An ETJ query that succeeds and returns nothing has been read as "this site is in no ETJ". For a
 * city the layer does not carry, that is a fabrication: the correct answer is "we don't publish an
 * ETJ for that city." H-GAC's mosaic is described in its own registry row as covering the whole
 * 13-county region and in fact carries **34** cities — Baytown, Katy, Humble, La Porte, Deer Park,
 * Friendswood, League City, Galveston and Tomball are not among them. The owner's Goose Creek is
 * the case in point: 8 of its 14 tested parcels are inside Baytown's ETJ and the app saw nothing.
 *
 * A source declares what it covers: an explicit `roster` (H-GAC), or a `nameConst` (a single-city
 * layer). A source that declares NEITHER is assumed to cover everything in its bbox — the honest
 * default, because an undeclared roster is unknown, not empty. Pure. */
export function etjSourceCovers(source, cityName) {
  if (!source) return false;
  // NEW-2 — a release-area row carries no city's ETJ; a row whose city list was never enumerated cannot be
  // shown to carry any particular city (`rosterUnknown`), so it may not claim "covered" by default.
  if (source.release || source.rosterUnknown) return false;
  if (source.nameConst) return samePlace(source.nameConst, cityName);
  if (Array.isArray(source.roster)) return source.roster.some((n) => samePlace(n, cityName));
  return true;
}
export function etjCoverageFor(cityName, lat, lng) {
  const srcs = [...etjSourcesForPoint(lat, lng), ...etjFallbackSourcesForPoint(lat, lng)];   // NEW-2 — a fallback is asked when the primary is silent, so it counts as coverage
  if (!srcs.length) return "no-layer";                                    // outside every covered metro
  return srcs.some((s) => etjSourceCovers(s, cityName)) ? "covered" : "not-mapped";
}

/* ⛔ NEW-1 (DFW ETJ) — WHEN IS "NO ETJ HIT" A POSITIVE FINDING?
 *
 * "Unincorporated" is only a true positive when the ETJ data actually COVERS the point — a point
 * that no polygon contains, in a county whose ETJ tables we do not hold, has told us nothing. The
 * pre-existing code read that silence as "no ETJ here", which in DFW is the false-clean this item
 * exists to prevent: most of Tarrant, Dallas, Denton, Ellis, Johnson, Kaufman and Parker counties
 * have ETJ rings this app cannot see, and a rural point in one of them said "Unincorporated".
 *
 * So inside the 50-mile DFW zone a no-hit point is:
 *   • `complete`     — its county is declared complete by a routed source's `completeCounties`
 *                      (the publisher IS that county's GIS office). Only here may an empty ETJ
 *                      answer stand as "unincorporated".
 *   • `unavailable`  — anything else, including an unknown county. "ETJ data unavailable".
 * Outside the zone the answer is `n/a` and NOTHING CHANGES — Houston, Austin and the rest of Texas
 * keep the behaviour they had. (Extending the same honesty statewide is a separate, larger change;
 * it would re-label every rural point outside a metro and is filed, not smuggled in here.)
 * Pure. */
export const DFW_ZONE = Object.freeze({ lat: 32.7767, lng: -96.7970, radiusMiles: 50 }); // Dallas City Hall
export function distanceMiles(lat1, lng1, lat2, lng2) {
  const R = 3958.7613, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function inDfwZone(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng)
    && distanceMiles(lat, lng, DFW_ZONE.lat, DFW_ZONE.lng) <= DFW_ZONE.radiusMiles;
}
export function etjPointCoverage(lat, lng, countyNames) {
  if (!inDfwZone(lat, lng)) return { status: "n/a", reason: "outside the DFW coverage zone" };
  const counties = (Array.isArray(countyNames) ? countyNames : []).filter(Boolean);
  const complete = etjSourcesForPoint(lat, lng).flatMap((s) => s.completeCounties || []);
  const hit = counties.find((c) => complete.some((k) => samePlace(k, c)));
  if (hit) return { status: "complete", county: hit };
  return {
    status: "unavailable",
    reason: counties.length
      ? `no complete ETJ data for ${counties.join(" + ")} County`
      : "county could not be determined",
  };
}

/* NEW-5 — the COUNTY role becomes region-routed too, exactly the way ETJ already is.
 *
 * The default county source is TxDOT's Texas layer, which of course answers nothing in Colorado —
 * and "nothing" is the dangerous outcome, because an empty county list is what lets a Colorado
 * site fall through to a Texas default further down the chain. So a Colorado point resolves
 * against Colorado's own statewide county layer instead.
 *
 * ⛔ B1551618 (2026-09-11) — SUPERSEDES the old "Texas is untouched by construction" comment below,
 * which is why it is left here rather than deleted: it documented a real defect, verbatim. This
 * function used to return `JURISDICTION_SOURCES.county` (the TxDOT Texas layer) for EVERY point
 * outside the Colorado envelope — including Nevada, New York, or anywhere else on Earth. Measured
 * live on planyr.io: a parcel lookup at 3960 Howard Hughes Pkwy, Las Vegas NV correctly queried
 * Nevada's parcel service (B1457152's fix) but ALSO queried
 * services.arcgis.com/KTcxiTD9dsQw4r7Z/.../Texas_County_Boundaries/FeatureServer/0 for the same
 * Nevada point — a wasted, wrong-state network request every time `countyAtPoint`/`identifyJurisdiction`
 * ran for any of the ~30 non-TX/CO states this app now serves parcels for (see `counties.js`).
 * `candidateCountiesForPoint` (the PARCEL routing path) was fixed for exactly this in B1457152; this
 * jurisdiction/county-AUTHORITY path was not touched by that fix and carried the same defect.
 *
 * The fix mirrors the Colorado envelope: a coarse, generous TX bounding box (same convention as
 * `STATE_BBOX.TX` in ui-audit/lib/statewideCoverage.mjs) gates the TxDOT layer too. A point inside
 * neither envelope returns `[]` — the same honest "no live source configured here" `identifyJurisdiction`
 * already handles for every other unmapped ETJ/city (see the `if (!srcs.length)` branch below) —
 * rather than guessing at an unrelated state's service. `countyAtPoint` (below) skips the live call
 * entirely in that case and answers from the nationwide offline floor (`resolveCounty`) instead of
 * firing a live query it already knows will answer empty. */
const CO_ENVELOPE = { latMin: 36.9, latMax: 41.1, lonMin: -109.2, lonMax: -101.9 };
const TX_ENVELOPE = { latMin: 25.7, latMax: 36.6, lonMin: -106.7, lonMax: -93.4 };
const inEnvelope = (env, lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) &&
  lat >= env.latMin && lat <= env.latMax && lng >= env.lonMin && lng <= env.lonMax;
export function countySourcesForPoint(lat, lng) {
  /* Every state with no state layer of its own wired (and Mississippi outside DeSoto): the Census counties. Decided by Planyr's own state boundaries, FIRST, so a
   * border point inside a wired state's routing box (Louisiana inside Texas's, Alabama inside Georgia's) answers for the state it is really in. */
  if (tigerStateFor(lat, lng)) return [JURISDICTION_SOURCES.countyUs];
  if (inEnvelope(CO_ENVELOPE, lat, lng)) return [JURISDICTION_SOURCES.countyCo];
  if (inEnvelope(TX_ENVELOPE, lat, lng)) return [JURISDICTION_SOURCES.county];
  /* NEW-1 (Georgia) — the envelope only ROUTES. It also holds SC / AL / FL / NC / TN ground, so a hit
   * here proves nothing about the state: the DCA layer answering with a polygon is what says "Georgia"
   * (`identifyJurisdiction` flags an empty, error-free answer as `notInGeorgia`). Overlaps neither TX
   * nor CO, so those two resolve exactly as they always did. */
  /* NEW-1 (Tennessee) — same contract: the box only ROUTES (it also holds KY / VA / NC / GA / AL / MS / AR / MO ground); the state's own
   * county layer answering with a polygon is what says "Tennessee". Tennessee's box and Georgia's overlap along the Georgia line
   * (Chattanooga is in both), so a point in both asks BOTH layers and whichever has a county wins. Overlaps none of TX / CO / CA / NJ / NY. */
  {
    const tn = inTennesseeEnvelope(lat, lng), ga = inEnvelope(GA_ENVELOPE, lat, lng), ms = inDeSotoEnvelope(lat, lng);
    /* NEW-1 (DeSoto MS) — DeSoto County's box overlaps Tennessee's along the state line (Southaven / Horn Lake sit within a mile of it): ask both, the one that names a county decides. */
    if (ms) return [JURISDICTION_SOURCES.countyMs, tn ? JURISDICTION_SOURCES.countyTn : null].filter(Boolean);
    if (tn) return [JURISDICTION_SOURCES.countyTn, ga ? JURISDICTION_SOURCES.countyGa : null].filter(Boolean);
    if (ga) return [JURISDICTION_SOURCES.countyGa];
  }
  /* NEW-1 (California) — same contract as Georgia's: the envelope only ROUTES (it also holds NV / OR / AZ /
   * Baja ground); the CDT layer answering with a polygon is what says "California". Overlaps none of TX / CO / GA. */
  if (inCaliforniaEnvelope(lat, lng)) return [JURISDICTION_SOURCES.countyCa];
  /* NEW-1 (New Jersey + New York) — same contract: the outline only ROUTES (it also holds PA / DE / CT / MA / VT ground); the
   * state's own county layer answering with a polygon is what says "New Jersey" / "New York". The two outlines overlap along the
   * Hudson / Arthur Kill / Rockland–Bergen line, so a point in both asks BOTH layers and whichever has a county wins. Overlaps
   * none of TX / CO / GA / CA. */
  {
    const nj = inNewJerseyEnvelope(lat, lng), ny = inNewYorkEnvelope(lat, lng);
    if (nj || ny) return [nj ? JURISDICTION_SOURCES.countyNj : null, ny ? JURISDICTION_SOURCES.countyNy : null].filter(Boolean);
  }
  /* NEW-1 (Ohio) — same contract: the box only ROUTES (it also holds KY / IN / WV / PA / MI ground); the State's county layer answering with a polygon
   * is what says "Ohio". Overlaps none of the other wired states' routing boxes. */
  if (inOhioEnvelope(lat, lng)) return [JURISDICTION_SOURCES.countyOh];
  return []; // honest "no live county-boundary source configured here" — see countyAtPoint's offline floor
}

/* ⛔ NEW-1 — THE CITY ROLE BECOMES A REGION-ROUTED LIST, exactly as ETJ already is, and for the
 * same reason: a statewide layer is not the only publisher of a city boundary, and here it is not
 * the complete one. TxGIO carries Baytown's FULL-PURPOSE limits and nothing else — its answer at
 * the owner's Grand Port origin is "no city", while Baytown's own layer puts that ground 99% inside
 * a LIMITED ANNEXATION polygon. Both are true; they are answers to different questions, and only
 * the city's own layer can tell them apart.
 *
 * ⚠ B286307's caution still stands and is honoured: the statewide row is FIRST and is never
 * replaced. A city row ADDS what the statewide layer cannot say (the class, and the polygons it
 * does not publish); it does not overrule it. Where both answer full-purpose limits for one city,
 * the shares are merged by taking the larger measured area, with both sources named.
 *
 * ⛔ B1551618 (2026-09-11) — the statewide row (TxGIO) carries no `bbox` of its own, same root
 * cause as the county role above: it was queried for EVERY point on Earth, not just Texas. Gated
 * on the same `TX_ENVELOPE` the county fix uses, in `citySourcesForPoint` below, rather than adding
 * a `bbox` field here — a `bbox` field on this row would also gate the Baytown row's `!s.bbox ||`
 * fallback check for every OTHER statewide-shaped row that might be added later, which is not this
 * fix's job to change. */
export const CITY_SOURCES = [
  JURISDICTION_SOURCES.city,
  {
    id: "city_baytown", role: "city", label: "City limits — City of Baytown", kind: "polygon",
    region: "Baytown", bbox: [29.6, -95.15, 30.0, -94.75],
    url: GIS_SOURCES.city_baytown.serviceUrl,
    fields: GIS_SOURCES.city_baytown.fields, nameConst: "Baytown",
    limitClassField: GIS_SOURCES.city_baytown.limitClassField,
    limitClassFallbackFields: GIS_SOURCES.city_baytown.limitClassFallbackFields,
    limitClassMap: GIS_SOURCES.city_baytown.limitClassMap,
    needGeometry: true,
    ttl: 7 * 24 * 3600 * 1000,
    sourceName: "City of Baytown GIS",
    coverage: "City of Baytown — full-purpose limits, limited-purpose annexation and strip annexation, in one layer",
    note: "City of Baytown's own city-limits layer. It carries three jurisdiction classes; only FEATURE='CITY' is full-purpose limits. Screening only — verify with the city.",
  },
];
/* ⛔ NEW-1 (Fort Bend) — the county's own city-limits layer, FIRST inside Fort Bend County with TxGIO as the backup (constraint #39). Same
 * contract as the ETJ row: `supersedes` applies only for a point the county proves is in Fort Bend and only when this layer answered. */
CITY_SOURCES.push({
  id: "city_fortbend", role: "city", label: "City limits — Fort Bend County", kind: "polygon",
  region: "Fort Bend County", bbox: [29.25, -96.1, 29.8, -95.42],
  url: GIS_SOURCES.city_fortbend.serviceUrl,
  fields: { name: "CityName" }, titleCaseName: true,
  fullPurposeOnly: GIS_SOURCES.city_fortbend.fullPurposeOnly,
  needGeometry: true,
  supersedes: ["city"], supersedeCounty: "Fort Bend",
  ttl: 7 * 24 * 3600 * 1000,
  sourceName: "Fort Bend County GIS",
  coverage: "Fort Bend County — full-purpose city limits",
  note: "Fort Bend County GIS's City Limits table. Full-purpose limits only (limited-purpose annexation is a separate county layer, not wired). Screening only — verify with the city.",
});
/* ⛔ Waller County (sweep 2026-11-22) — the county's own city-limits table, FIRST inside Waller County with TxGIO the backup (#39). The name column is `CITY`
 * (measured live 2026-11-24); the other spellings stay as `nameFallbackFields` (see normalizeFeature) in case the county renames it. */
CITY_SOURCES.push({
  id: "city_waller", role: "city", label: "City limits — Waller County", kind: "polygon",
  region: "Waller County", bbox: [29.775, -96.3, 30.3, -95.7],
  url: GIS_SOURCES.city_waller.serviceUrl,
  fields: { name: "CITY" }, nameFallbackFields: ["CityName", "City", "NAME", "Name", "CITY_NAME", "City_Name", "CITYNAME"], titleCaseName: true,
  fullPurposeOnly: GIS_SOURCES.city_waller.fullPurposeOnly,
  needGeometry: true,
  supersedes: ["city"], supersedeCounty: "Waller",
  ttl: 7 * 24 * 3600 * 1000,
  sourceName: "Waller County GIS",
  coverage: "Waller County — city limits (7 cities)",
  note: "Waller County GIS's city-limits table (edited 2025-11-06). Screening only — verify with the city.",
});
/* ⛔ TEXAS CITY-LIMITS BACKUP (2026-12-21). ASKED ONLY WHEN THE TxGIO `city` ROW FAILED — never alongside it, never outside Texas. Census TIGERweb Incorporated
 * Places, bare BASENAME so "Houston" matches TxGIO's naming. It declares `mayIncludeLimitedPurpose`, NOT `fullPurposeOnly` (in Texas the Census carries Baytown's
 * limited-purpose ground at Grand Port as "Baytown city"), and a city's OWN layer outranks it (`dropShadowedBackup`). `cityBackup` on the identify result names it. */
export const CITY_FALLBACK_SOURCES = [
  {
    id: "cityTxFallback", role: "city", label: "City limits — U.S. Census backup", kind: "polygon", fallbackFor: "city", backup: true,
    url: GIS_SOURCES.cityTxFallback.serviceUrl,
    fields: { name: "BASENAME", fips: "GEOID" },
    where: GIS_SOURCES.cityTxFallback.where,
    mayIncludeLimitedPurpose: GIS_SOURCES.cityTxFallback.mayIncludeLimitedPurpose,
    municipalTier: "municipality",
    needGeometry: true,
    ttl: 14 * 24 * 3600 * 1000,
    sourceName: "U.S. Census Bureau (TIGERweb Incorporated Places) — backup while the Texas state server is not answering",
    note: "Texas city limits from the U.S. Census Bureau, used because the TxGIO city-limits server did not answer. The Census can lag a recent annexation and may count limited-purpose annexation as the city. Screening only — verify with the city.",
  },
];
export const CITY_BACKUP_CAVEAT = "City limits are the U.S. Census Bureau's backup, used because the Texas state server (TxGIO) did not answer. The Census can lag a recent annexation and may draw a city's limited-purpose annexation as the city itself — verify with the city.";
export function cityFallbackSourcesForPoint(lat, lng, primaryId) {
  if (siteState({ lat: Number(lat), lng: Number(lng) }) !== "TX") return [];   // Texas only: never a Colorado or Oklahoma point (their own rows answer those)
  return CITY_FALLBACK_SOURCES.filter((s) => !primaryId || s.fallbackFor === primaryId);
}
/* A city's OWN layer (one that classes its polygons: Baytown) outranks the backup for any city it names, in ANY class — so Grand Port, which Baytown's own layer
 * draws as limited-purpose, never reads as full-purpose "Baytown" off the Census's single polygon. `rawNames` = every name a source answered, whatever its class. */
export function dropShadowedBackup(backupNames, ownAnswers) {
  const own = new Set((ownAnswers || []).flat().filter(Boolean).map((n) => placeKey(n)));
  return (backupNames || []).filter((n) => !own.has(placeKey(n)));
}
export function citySourcesForPoint(lat, lng) {
  if (tigerStateFor(lat, lng)) return [JURISDICTION_SOURCES.consUs, JURISDICTION_SOURCES.cityUs, JURISDICTION_SOURCES.townUs]; // Census fallback: the place first, then the township / town that holds it
  if (inEnvelope(CO_ENVELOPE, lat, lng)) return [JURISDICTION_SOURCES.cityCo]; // Colorado — mirrors countySourcesForPoint (envelopes are disjoint from TX)
  /* NEW-1 (Georgia) — inside the Georgia envelope the city role is DCA's municipal layer and nothing
   * else (none of the Texas rows can answer here, and TX_ENVELOPE does not reach it). */
  {
    const tn = inTennesseeEnvelope(lat, lng), ga = inEnvelope(GA_ENVELOPE, lat, lng); // NEW-1 (Tennessee) — overlaps Georgia's box; both are asked there
    if (inDeSotoEnvelope(lat, lng)) return [JURISDICTION_SOURCES.cityMs, tn ? JURISDICTION_SOURCES.cityTn : null].filter(Boolean); // NEW-1 (DeSoto MS) — likewise; the Tennessee layer answers empty on Mississippi ground
    if (tn) return [JURISDICTION_SOURCES.cityTn, ga ? JURISDICTION_SOURCES.cityGa : null].filter(Boolean);
    if (ga) return [JURISDICTION_SOURCES.cityGa];
  }
  if (inCaliforniaEnvelope(lat, lng)) return [JURISDICTION_SOURCES.cityCa]; // NEW-1 (California) — likewise
  /* NEW-1 (New Jersey + New York) — NJ: the one municipal layer. NY: village, city, town (governing order). A point in both
   * outlines asks all four; the one that is not that state's simply answers empty. */
  {
    const nj = inNewJerseyEnvelope(lat, lng), ny = inNewYorkEnvelope(lat, lng);
    if (nj || ny) {
      return [
        ...(nj ? [JURISDICTION_SOURCES.cityNj] : []),
        ...(ny ? [JURISDICTION_SOURCES.villageNy, JURISDICTION_SOURCES.cityNy, JURISDICTION_SOURCES.townNy] : []),
      ];
    }
  }
  /* NEW-1 (Ohio) — municipality first, then the township that holds it (the containment probe asks every `municipalTier` source). */
  if (inOhioEnvelope(lat, lng)) return [JURISDICTION_SOURCES.cityOh, JURISDICTION_SOURCES.townshipOh];
  return CITY_SOURCES.filter((s) => {
    if (s.bbox) return bboxHas(s.bbox, lat, lng);
    if (s === JURISDICTION_SOURCES.city) return inEnvelope(TX_ENVELOPE, lat, lng); // the un-bboxed TxGIO statewide row
    return true;
  });
}

// ---------------------------------------------------------------------------
// Road maintenance authority — RDWAY_MAINT_AGCY → who maintains the segment.
// Calibrated from the live TxDOT Roadway Inventory distinct HSYS×agency cross-tab
// (2026-06-15): code 1 rides the state systems (IH/US/SH/FM/RM/SL/SS/BU/BI/PR…);
// 2 rides county roads (CR); 4 rides local streets (LS); codes 7–15 ride ONLY
// federal-land roads (HSYS=FD); 5/6/16 ride toll/managed lanes (HSYS=TL). Anything
// unrecognized degrades to honest "unknown" rather than a fabricated answer.
// ---------------------------------------------------------------------------
export const ROAD_MAINT_AGENCY = {
  1:  { label: "State (TxDOT)", onSystem: true },
  2:  { label: "County", onSystem: false },
  4:  { label: "City", onSystem: false },
  5:  { label: "Toll / managed-lane authority", onSystem: true },
  6:  { label: "Toll / managed-lane authority", onSystem: true },
  16: { label: "Toll / managed-lane authority", onSystem: true },
};
// HSYS fallback when the agency code is missing/unrecognized (a few segments lack it).
const HSYS_AUTHORITY = {
  CR: { label: "County", onSystem: false },
  LS: { label: "City", onSystem: false },
  FD: { label: "Federal", onSystem: false },
};
// On-system (state-maintained) highway-system prefixes, for the HSYS fallback only.
const ON_SYSTEM_HSYS = new Set(["IH","US","SH","SA","FM","RM","PR","SL","SS","BI","BU","BS","BF","UA","UP","RR","RE","RS","FS","PA","TL"]);

/* Resolve a maintenance authority from the coded agency + highway system. The
 * agency code wins; HSYS is the fallback; everything else is an honest "Unknown".
 * Returns { code, label, onSystem|null, basis }. Pure. */
export function roadAuthority(maintCode, hsys) {
  const code = maintCode == null || maintCode === "" ? null : Number(maintCode);
  const direct = code != null ? ROAD_MAINT_AGENCY[code] : null;
  const federal = code != null && code >= 7 && code <= 15 ? { label: "Federal", onSystem: false } : null;
  const a = direct || federal;
  if (a) return { code, label: a.label, onSystem: a.onSystem, basis: "maint_agcy" };
  const h = hsys && HSYS_AUTHORITY[hsys];
  if (h) return { code, label: h.label, onSystem: h.onSystem, basis: "hsys" };
  if (hsys && ON_SYSTEM_HSYS.has(hsys)) return { code, label: "State (TxDOT)", onSystem: true, basis: "hsys" };
  return { code, label: "Unknown", onSystem: null, basis: "unknown" };
}

// ---------------------------------------------------------------------------
// Road-authority MAP overlay palette + per-feature style (NEW-2 / B571).
// A NEW categorical palette, deliberately NOT drawn from the locked palettes
// (project-status coral/blue/amber/grays, module accents Site #1D9E75 /
// Schedule #7F77DD / Review #EF9F27 / brand #D85A30) — each maintainer gets a
// distinct hue. Unknown is a legible neutral gray, dashed (distinguished by
// pattern, never by fading — hierarchy via weight, not opacity). The style is
// keyed off roadAuthority() — the SAME decode the identify + the card use — so
// the colored line can never drift from the authority the card reports.
// ---------------------------------------------------------------------------
export const ROAD_AUTHORITY_COLORS = {
  "City": "#C2185B",                          // raspberry
  "County": "#6A1B9A",                        // purple
  "State (TxDOT)": "#00838F",                 // dark cyan
  "Toll / managed-lane authority": "#283593", // indigo
  "Federal": "#827717",                       // olive
  "Unknown": "#546E7A",                       // blue-gray (drawn dashed)
};

// Legend rows for the Layers panel (shown when the overlay is on). `dash` flags the
// neutral Unknown stroke. Pure data — LayerPanel renders the swatches.
export const ROAD_AUTHORITY_LEGEND = [
  { label: "City", color: ROAD_AUTHORITY_COLORS["City"] },
  { label: "County", color: ROAD_AUTHORITY_COLORS["County"] },
  { label: "State (TxDOT)", color: ROAD_AUTHORITY_COLORS["State (TxDOT)"] },
  { label: "Toll / managed-lane authority", color: ROAD_AUTHORITY_COLORS["Toll / managed-lane authority"] },
  { label: "Federal", color: ROAD_AUTHORITY_COLORS["Federal"] },
  { label: "Unknown", color: ROAD_AUTHORITY_COLORS["Unknown"], dash: true },
];

/* Leaflet path style for one roadway-inventory feature, colored by maintainer.
 * `props` is the feature's attributes (RDWAY_MAINT_AGCY + HSYS). Pure — returns a
 * plain style object; layers.js wires it onto the esri-leaflet featureLayer. */
export function roadAuthorityStyle(props, opacity = 0.95) {
  const a = roadAuthority(props && props.RDWAY_MAINT_AGCY, props && props.HSYS);
  const color = ROAD_AUTHORITY_COLORS[a.label] || ROAD_AUTHORITY_COLORS.Unknown;
  const isUnknown = a.label === "Unknown";
  const style = { color, weight: isUnknown ? 2.5 : 3, opacity, fillOpacity: 0 };
  if (isUnknown) style.dashArray = "5,5"; // neutral Unknown distinguished by pattern, not by fading
  return style;
}

// Friendly road name from a roadway-inventory row's normalized fields. Local streets
// carry STE_NAM ("ATRIUM DR" → "Atrium Dr"); on-system highways carry a coded HWY
// ("SL0008" → "SL 8"); toll facilities may carry a TOLL_NM. Returns null when nothing
// names it — a bare numeric RIA_RTE_ID is an internal inventory id, never shown as a
// name (so an unnamed road merges/labels by id instead of a meaningless number). Pure.
export function formatHighway(hwy) {
  const s = String(hwy == null ? "" : hwy).trim().toUpperCase();
  if (!s) return null;
  const m = s.match(/^([A-Z]{1,3})0*(\d+)([A-Z].*)?$/);
  if (!m) return s;
  return `${m[1]} ${m[2]}${m[3] ? " " + m[3].trim() : ""}`;
}
export function roadDisplayName(n) {
  const ste = n && n.name != null ? String(n.name).trim().replace(/\s+/g, " ") : "";
  if (ste) return titleCase(ste);
  if (n && n.hwy) { const h = formatHighway(n.hwy); if (h) return h; }
  if (n && n.toll) { const t = String(n.toll).trim(); if (t) return titleCase(t); }
  return null;
}

// ---------------------------------------------------------------------------
// Generic connector
// ---------------------------------------------------------------------------
const trimUrl = (s) => String(s).replace(/\/+$/, "");

// Default browser fetch → parsed ArcGIS JSON. The shared resilient fetch (B366):
// AbortController timeout + jittered-backoff retry on a transient 5xx/network blip, so a
// burst-load 503 self-heals instead of freezing the identify at "failed". Throws a typed
// GisFetchError on a real failure.
const defaultFetchJson = (url, opts) => fetchArcgisJson(url, opts);

function buildQueryUrl(base, params) {
  /* A source `url` may be ROOT-RELATIVE (the same-origin /gis-proxy relay — DeSoto County MS, B2507059); `new URL` with no base throws on it, so it resolves against the app's own
   * origin (an absolute URL ignores the base). Outside a browser the fallback origin only keeps a unit test's query shape intact. */
  const origin = typeof window !== "undefined" && window.location && window.location.origin ? window.location.origin : "https://planyr.io";
  const u = new URL(trimUrl(base) + "/query", origin);
  u.searchParams.set("f", "json");
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
  return u.toString();
}

// Cap a ring's vertex count so the GET query URL stays well within length limits;
// a parcel boundary is normally tiny, but a heavily-digitized one is decimated by
// even sampling (endpoints always kept). Pure.
export function simplifyRing(ring, max = 80) {
  if (!ring || ring.length <= max) return ring || [];
  const step = (ring.length - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(ring[Math.round(i * step)]);
  return out;
}

/* ⛔ NEW-4 — THE QUERY URL HAS A HARD CEILING AND CROSSING IT IS A SILENT 404, NOT AN ERROR.
 *
 * `simplifyRing` bounds the VERTEX COUNT, which is the wrong quantity: 80 lon/lat pairs at full
 * double precision is ~2.5 KB of query string, and `services.arcgis.com` (IIS) answers a request
 * over roughly 2 KB of query with a plain HTML **404**. Measured on the owner's own parcels — Will
 * Clayton's county query at 2325 characters 404s while Bain's at 1512 succeeds, on the same service,
 * seconds apart. A 404 parses as "no such layer", so the county and the ETJ came back EMPTY on any
 * site with a finely digitised boundary, and empty is exactly what the app reads as "no ETJ here".
 * That is the flaky-ETJ symptom behind sixteen of his sites, and it is deterministic, not flaky: it
 * is a property of how many vertices the surveyor drew.
 *
 * Two bounds now, and the URL one is the one that matters:
 *   • coordinates are rounded to 6 decimal places — about 4 inches, far finer than any boundary
 *     layer's own precision, and it nearly halves the string.
 *   • the vertex count is then reduced until the built URL fits `MAX_QUERY_URL`, never below a
 *     triangle. Fewer vertices is a slightly coarser INTERSECT test; a 404 is no test at all.
 * (POST would remove the ceiling outright, but the B445 same-origin cache proxy is GET-addressed,
 * so a POST body would silently bypass the cache. Bounded GET keeps both.) */
export const MAX_QUERY_URL = GIS_MAX_GET_URL; // ONE cap (was a second, 1900, beside gisFetch's 2000 — audit B2 item 4)
export const VERTEX_LADDER = [80, 56, 40, 28, 20, 14, 10, 6, 4];
export const round6 = (ring) => ring.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);

/* Build the params for a source, walking the vertex ladder down until the resulting URL fits the
 * ceiling. `buildUrl` is injected so this stays pure and unit-testable. Returns the params it
 * settled on plus the rung it reached, so a caller can report a coarsened test rather than hide it. */
export function fitIdentifyParams(source, geom, buildUrl, max = MAX_QUERY_URL) {
  let last = null;
  for (const verts of (geom.ring ? VERTEX_LADDER : [null])) {
    const params = buildIdentifyParams(source, verts == null ? geom : { ...geom, maxVerts: verts });
    const url = buildUrl(params);
    last = { params, url, verts, reduced: verts != null && verts < VERTEX_LADDER[0] };
    if (url.length <= max) return last;
  }
  return last; // the shortest rung we have; better a coarse test than a 404
}

const closeRing = (r) => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);

/* Build the /query params for a source against either a point {lng,lat} or a
 * lon/lat parcel ring {ring}. Polygon sources test for intersection (the whole
 * parcel when a ring is given → straddle); line sources buffer the point by the
 * source tolerance and return geometry so the caller can pick the nearest. Pure. */
export function buildIdentifyParams(source, geom) {
  const outFields = Array.isArray(source.nameFallbackFields) ? "*" : (Object.values(source.fields).filter(Boolean).join(",") || "*");
  const p = {
    outFields,
    inSR: 4326, outSR: 4326,
    spatialRel: "esriSpatialRelIntersects",
    /* NEW-2 — a caller that needs a SHARE asks for the polygons (`geom.returnGeometry`). Nothing
     * else changed: the name-union identify still asks for attributes only, so no existing query
     * gains a payload. `geometryPrecision: 6` is ~4 inches — finer than any published boundary and
     * a large saving on a 26,000-acre city polygon. The generalisation knob is deliberately NOT
     * set: a share must be computed from the boundary as published (jurisdictionShare rule 2). */
    returnGeometry: source.kind === "line" || geom.returnGeometry ? "true" : "false",
  };
  if (geom.returnGeometry) p.geometryPrecision = 6;
  // NEW-2 (DFW gaps) — a row may withhold features it cannot vouch for (`where`); rides the drawn layer too.
  if (source.where) p.where = source.where;
  /* NEW-1 — a MULTIPOINT geometry: "which cities contain ANY of these points". One query answers
   * the whole-assemblage containment question that a single point cannot (see the parcel-coverage
   * block in `identifyJurisdiction`). Verified live against all three agency services 2026-08-08 —
   * TxGIO city limits, H-GAC ETJ and TxDOT counties all accept it. */
  if (geom.points && geom.points.length) {
    p.geometry = JSON.stringify({ points: geom.points.map(([x, y]) => [x, y]), spatialReference: { wkid: 4326 } });
    p.geometryType = "esriGeometryMultipoint";
    p.resultRecordCount = 16;
    return p;
  }
  if (geom.ring && geom.ring.length >= 3) {
    /* NEW-4 — the ring is fitted to the URL ceiling, not merely to a vertex count. `geom.maxVerts`
     * lets `identifySource` walk the ladder down until the built URL fits; absent, this is the
     * historic 80 (now with 6-dp coordinates, which is itself most of the saving). */
    p.geometry = JSON.stringify({ rings: [closeRing(round6(simplifyRing(geom.ring, geom.maxVerts || 80)))], spatialReference: { wkid: 4326 } });
    p.geometryType = "esriGeometryPolygon";
    p.resultRecordCount = source.kind === "line" ? 40 : 30;
    // A line source against a parcel = its FRONTAGE: buffer the parcel by the tolerance
    // so a road centreline in the ROW just outside the lot line still intersects.
    if (source.kind === "line") { p.distance = source.tolMeters || 40; p.units = "esriSRUnit_Meter"; }
  } else {
    p.geometry = JSON.stringify({ x: geom.lng, y: geom.lat, spatialReference: { wkid: 4326 } });
    p.geometryType = "esriGeometryPoint";
    if (source.kind === "line") { p.distance = source.tolMeters || 40; p.units = "esriSRUnit_Meter"; p.resultRecordCount = 12; }
    else p.resultRecordCount = 8;
  }
  return p;
}

/* The same /query, addressed through the same-origin B445 cache proxy (B1079). Returns
 * null when there's no page origin to anchor the same-origin path to (the Node test env),
 * so the caller simply queries the agency directly — the proxy is an optimisation, never
 * a dependency. Exported for the unit test that locks the round-trip. */
export function proxiedQueryUrl(serviceUrl, params, origin = null) {
  const o = origin || (typeof location !== "undefined" && location && location.origin) || null;
  if (!o) return null;
  return buildQueryUrl(proxyServiceUrl(serviceUrl, `${o}/api/gis-cache`), params);
}

// Title-case an ALL-CAPS source value for display ("MISSOURI CITY" → "Missouri City").
const titleCase = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// Map a feature's raw attributes onto the source's internal keys (field map). Pure.
export function normalizeFeature(source, attrs) {
  const out = { role: source.role };
  for (const [key, col] of Object.entries(source.fields)) out[key] = col ? (attrs?.[col] ?? null) : null;
  if ((out.name == null || out.name === "") && Array.isArray(source.nameFallbackFields)) {
    for (const c of source.nameFallbackFields) { const v = attrs?.[c]; if (v != null && v !== "") { out.name = v; break; } }
  }
  // A single-jurisdiction layer (one with no per-feature name column) carries no name;
  // every matched feature IS that jurisdiction, so fall back to the source constant.
  if ((out.name == null || out.name === "") && source.nameConst) out.name = source.nameConst;
  // Some sources publish the name ALL-CAPS (e.g. H-GAC ETJ `CITY`) → title-case it.
  if (out.name != null && out.name !== "" && source.titleCaseName) out.name = titleCase(out.name);
  // NEW-1 (California) — a source may map a layer's LEGAL names onto the names people use (display only).
  if (out.name != null && source.nameDisplay && source.nameDisplay[out.name]) out.name = source.nameDisplay[out.name];
  /* NEW-1 (New Jersey + New York) — a municipal source builds its name from the base name + the TYPE of government, as a
   * suffix ("Hempstead Village", "Hempstead Town"): the Village of Hempstead and the Town of Hempstead are different
   * governments with one bare name, and `placeKey` would merge them if the type were not part of the name. */
  if (source.municipal) { const mn = municipalName(source.municipal, attrs); if (mn) out.name = mn; }
  // Census fallback (every state with no state layer) — the printed name is built from BASENAME + the legal type code; see tigerJurisdiction.js.
  if (typeof source.buildName === "function") { const bn = source.buildName(attrs); if (bn) out.name = bn; }
  /* ⛔ NEW-1 — THE JURISDICTION CLASS TRAVELS WITH THE FEATURE, from here on. Baytown's one
   * city-limits table mixes full-purpose limits with limited-purpose and strip annexation, and a
   * consumer that reads only `name` cannot tell them apart — which is how 24 of 38 polygons came to
   * read as "City of Baytown". A source that declares `fullPurposeOnly` classifies as `full`; one
   * that declares neither classifies as `unknown` and is never upgraded. */
  if (source.role === "city") out.limitClass = classifyCityLimit(source, attrs).id;
  /* NEW-1 (DFW ETJ) — an ETJ feature may name MORE THAN ONE city (a strip both claim is one
   * polygon "Denton/Cross Roads"). `names` is the full list; `name` stays the first, for every
   * caller that only wants one. Rules are registry data (`etjNames.js`), and a source that declares
   * none behaves exactly as before. */
  if (source.role === "etj") {
    const col = source.fields && source.fields.name;
    const rawName = col ? attrs?.[col] : null;
    /* ⛔ NEW-2 (DFW gaps) — A DISPUTED STRIP IS NEITHER A CITY NOR A MISS. Denton County writes
     * NAME='Undetermined' and lists the two claimants in another column. Such a feature names NO city
     * (`name` null — it can never lead, never dedupe, never become "City of X ETJ") and is flagged
     * `undetermined`, with the claimants carried as claims. A feature whose name cannot be read at all is
     * flagged the same way rather than dropped — silence would read as "no ETJ here". */
    const undet = Array.isArray(source.undeterminedNames)
      && source.undeterminedNames.some((n) => String(rawName || "").trim().toLowerCase() === String(n).toLowerCase());
    if (undet) {
      out.undetermined = true;
      out.name = null;
      const cc = source.fields && source.fields.claimants;
      out.claimants = etjNamesOf({ nameSplit: "/", nameStrip: source.nameStrip }, cc ? attrs?.[cc] : null);
      out.names = [];
    } else {
      const names = etjNamesOf(source, rawName);
      if (names.length > 1) out.names = names; // only an overlap carries the list; the common shape is unchanged
      out.name = names.length ? names[0] : null;
      if (!names.length && col && !source.release) { out.undetermined = true; out.claimants = []; }   // unreadable name → flagged, not dropped
    }
    if (source.release) out.release = true;
  }
  return out;
}

// Short, point-independent cache signature for a parcel ring (count + rounded bbox).
function ringKey(ring) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [x, y] of ring) { if (x < minx) minx = x; if (y < miny) miny = y; if (x > maxx) maxx = x; if (y > maxy) maxy = y; }
  return ring.length + "_" + [minx, miny, maxx, maxy].map((n) => n.toFixed(4)).join(",");
}

/* Identify one source against a point or ring, riding the SWR cache (B96). Returns
 * { cached, stale, fresh } like the cache itself: `cached` is the last-good copy to
 * show NOW (may be stale; its age is carried), `fresh` resolves to the revalidated
 * copy (or keeps last-good on a failed refresh, error surfaced not thrown). The
 * cached payload is the raw feature list [{attrs, geometry}] — small JSON, so it
 * persists in localStorage across reloads. */
export function identifySource(source, geom, opts = {}) {
  if (source.unavailable || !source.url) {
    return { cached: null, stale: false, unavailable: true, fresh: Promise.resolve({ items: [], ageMs: null, ts: null, unavailable: true }) };
  }
  const cache = opts.cache || defaultCache;
  const fetchJson = opts.fetchJson || defaultFetchJson;
  /* The cache signature must distinguish every geometry SHAPE this connector accepts. A multipoint
   * carries neither a ring nor a lng/lat, so without its own branch it keyed as "NaN,NaN" and every
   * multipoint query on earth collided on one entry — the first site's answer served to all of them. */
  const where = geom.points ? "mpt:" + ringKey(geom.points)
    : geom.ring ? "poly:" + ringKey(geom.ring)
    : Number(geom.lng).toFixed(4) + "," + Number(geom.lat).toFixed(4);
  const key = "juris:" + source.id + censusCacheRev(source.id) + ":" + where;
  const fetcher = async () => {
    // NEW-4 — fit the request to the URL ceiling before anything is sent. A ring that overflows it
    // comes back as an HTML 404 that parses as "this layer has nothing here".
    const fitted = fitIdentifyParams(source, geom, (pp) => buildQueryUrl(source.url, pp));
    const params = fitted.params;
    // B1079 — per-source abort cap. The shared default is 9 s (GIS_FETCH_TIMEOUT_MS),
    // which is correct for a warm agency service and FATAL for a cold one: BKDD's first
    // call to a sleeping ArcGIS Server instance measured 16.5–18.3 s (every call after it,
    // under a tenth of a second). At 9 s the very first identify against any BKDD source
    // aborts on EVERY site, forever — the source would read as dead while being perfectly
    // healthy. A row that declares `timeoutMs` gets it; everything else is unchanged.
    const fetchOpts = source.timeoutMs ? { timeoutMs: source.timeoutMs } : undefined;
    // …and pay that cold start ONCE, SERVER-SIDE, not in every user's browser: a row
    // flagged `viaProxy` goes through the same-origin B445 Drive-backed cache proxy
    // (which bounds its own upstream at 25 s and keeps a durable copy). Proxy-FIRST for
    // exactly that reason, with a direct-to-agency retry so a dev environment without the
    // Function deployed — or a proxy hiccup — can never break the identify.
    const direct = buildQueryUrl(source.url, params);
    const proxied = source.viaProxy ? proxiedQueryUrl(source.url, params) : null;
    let j;
    if (proxied) {
      try { j = await fetchJson(proxied, fetchOpts); }
      catch (_) { j = await fetchJson(direct, fetchOpts); }
    } else {
      j = await fetchJson(direct, fetchOpts);
    }
    return (j.features || []).map((f) => ({ attrs: f.attributes || {}, geometry: f.geometry || null }));
  };
  const { cached, stale, fresh } = cache.swr(key, fetcher, { ttl: source.ttl || 0 });
  const shape = (e) => (e ? { items: e.data || e.items || [], ageMs: e.ageMs, ts: e.ts } : null);
  return {
    cached: shape(cached),
    stale,
    fresh: fresh.then((r) => ({ items: r.data || [], ageMs: r.ageMs, ts: r.ts, error: r.error || null, updated: !!r.updated })),
  };
}

// ---- nearest-segment distance (B94) ----
const M_PER_DEG_LAT = 111320;
function segDistM(ax, ay, bx, by) {
  // distance from origin (0,0) to segment AB, all in metres
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? -(ax * dx + ay * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cy = ay + t * dy;
  return Math.hypot(cx, cy);
}
/* Minimum distance (metres) from a click to an ArcGIS polyline, via a local
 * equirectangular projection about the click. Pure. */
export function polylineDistMeters(geometry, lng, lat) {
  const paths = geometry && geometry.paths;
  if (!paths || !paths.length) return Infinity;
  const mx = M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  const toM = ([lo, la]) => [(lo - lng) * mx, (la - lat) * M_PER_DEG_LAT];
  let best = Infinity;
  for (const path of paths) {
    if (path.length === 1) { const [ax, ay] = toM(path[0]); best = Math.min(best, Math.hypot(ax, ay)); continue; }
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = toM(path[i]), [bx, by] = toM(path[i + 1]);
      const d = segDistM(ax, ay, bx, by);
      if (d < best) best = d;
    }
  }
  return best;
}

/* Total length (metres) of an ArcGIS polyline's paths, via the same local
 * equirectangular projection about a reference latitude. Used to order fronting
 * roads by abutment (longest first). Pure; 0 for missing geometry. */
export function polylineLengthMeters(geometry, lat = 0) {
  const paths = geometry && geometry.paths;
  if (!paths || !paths.length) return 0;
  const mx = M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  let total = 0;
  for (const path of paths) {
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1];
      total += Math.hypot((bx - ax) * mx, (by - ay) * M_PER_DEG_LAT);
    }
  }
  return total;
}

const uniq = (a) => Array.from(new Set(a));
// Honest, taxonomy-based error text (B366) — a transient 503 reads "temporarily
// unavailable," never the misleading blanket "network or CORS."
const humanize = (e) => gisErrorMessage(e);

// ---------------------------------------------------------------------------
// B93 — jurisdiction identify (city / ETJ / county) at a point or across a parcel.
// Pass `ring` (the parcel's lon/lat outer ring) to test the WHOLE parcel so a
// boundary straddle lists every jurisdiction it touches. Awaits fresh data (the
// cache makes a repeat/just-reloaded lookup instant and survives a source outage).
// `onStatus(role, state, msg, {ts, stale})` mirrors the evidence-layer channel.
// ---------------------------------------------------------------------------
/* NEW-1 — signed area + centroid of one lon/lat ring (shoelace). Pure. */
function ringAreaCentroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  a /= 2;
  if (!a) return null;
  return { area: Math.abs(a), c: [cx / (6 * a), cy / (6 * a)] };
}

/* ⛔ NEW-1 — THE POINTS THE CONTAINMENT QUESTION IS ASKED AT, and why there is more than one.
 *
 * A site is an ASSEMBLAGE. Twelve of the owner's twenty-eight Texas sites are drawn from more than
 * one parcel (Goose Creek 16, 8 South 19, Martini 14, Tsakiris 9, Schiel 9…), and the header badge
 * reduced all of them to `representativeRing` — the single LARGEST lot — and then asked which city
 * that one lot's centroid was in. On a one-parcel site that is right. On an assemblage it is a coin
 * flip weighted by lot size, and it is what makes the labels "hit or miss": at Tsakiris two of the
 * nine parcels sit inside Katy city limits, the biggest happens to be one of them, and the badge
 * printed a bare "City of Katy · Waller County" for a site that is mostly NOT in Katy.
 *
 * So containment is asked of EVERY active parcel, largest first, until the tested parcels account
 * for `COVER_TARGET` of the drawn site area (hard cap `MAX_TESTED`, because the query cost is real
 * and a 40-lot assemblage must not fire 40 lookups).
 *
 * ⚠ `sampled` and `truncated` are DIFFERENT and only the second is a hole. Stopping because the
 * tested parcels already cover 98% of the drawn area is a whole-site answer for a screening tool,
 * and treating it as incomplete would have printed "part in City of Pearland · part unincorporated"
 * across 8 South — nineteen lots, every one of them inside Pearland. Hitting the hard cap BEFORE
 * reaching that coverage is genuinely incomplete, and then no whole-site claim is allowed. */
const COVER_TARGET = 0.98;
const MAX_TESTED = 16;
export function parcelProbePoints(rings) {
  const parts = (rings || [])
    .filter((r) => r && r.length >= 3)
    .map(ringAreaCentroid)
    .filter(Boolean)
    .sort((a, b) => b.area - a.area);
  const total = parts.reduce((s, p) => s + p.area, 0);
  if (!total) return { points: [], total: 0, tested: 0, sampled: false, truncated: false, areaShare: 0 };
  const points = [];
  let acc = 0;
  for (const p of parts) {
    if (points.length >= MAX_TESTED) break;
    points.push(p.c);
    acc += p.area;
    if (acc / total >= COVER_TARGET) break;
  }
  const areaShare = acc / total;
  return {
    points, total: parts.length, tested: points.length,
    sampled: points.length < parts.length,
    truncated: points.length < parts.length && areaShare < COVER_TARGET,
    areaShare,
  };
}

/* ═══ NEW-2 — THE CITY SHARE, MEASURED ═══════════════════════════════════════════════════════
 *
 * Two thresholds, both stated in AREA because that is what the question is about:
 *   • `CITY_SHARE_WHOLE` — at or above this, a city holds the site and leads unqualified. It is
 *     not 1.0 because a boundary digitised by two different agencies never closes to the inch, and
 *     half a percent of a 100-acre tract is a strip four feet wide down one lot line.
 *   • `CITY_SHARE_MIN` — below this, the polygon clips the site without holding any of it. This is
 *     B793's "edge only" frontage sliver, and it is now MEASURED rather than inferred from whether
 *     a centroid happened to land inside: at Bain, Katy's sliver is a fraction of one percent of
 *     the site, which is exactly what the badge should be saying.
 */
export const CITY_SHARE_WHOLE = 0.995;
export const CITY_SHARE_MIN = 0.005;

/* The query envelope for a share lookup: the bbox of every active parcel, padded. Five vertices,
 * so it never touches the URL ladder that decimates a finely-digitised ring (B276755) — the
 * boundary geometry comes back whole and the intersection is computed here, against the REAL ring,
 * not against a 10-vertex caricature of it. */
export function shareQueryRing(rings, padDeg = 0.0008) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const r of rings || []) for (const [x, y] of r || []) {
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
  }
  if (!Number.isFinite(minx)) return null;
  minx -= padDeg; miny -= padDeg; maxx += padDeg; maxy += padDeg;
  return [[minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]];
}

/* Turn one source's returned features into per-city, per-CLASS area shares — whole-site and
 * per-parcel. Pure (no network): the fetch is the caller's. */
export function cityAreasFromFeatures(src, features, rings, ref, opts = {}) {
  const it = cityAreasSteps(src, features, rings, ref, opts);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/* ⛔ THE SAME COMPUTATION, AS A STEP GENERATOR — slow report 55807aa9. A share is the one place the app runs clipper over a
 * whole published city boundary, and it runs INSIDE the continuation of the response that carried it, so every millisecond of
 * it is charged to `Response.json.then` and blocks the page (measured: ~0.5–0.9 s per plan open on Bolt-on). Each `yield` below
 * is a unit of work small enough to be a task of its own; `cityAreasFromFeaturesAsync` drives them with a time budget and lets
 * the page paint between. The sync wrapper above drives the identical steps to completion, so every caller that wants the
 * answer NOW (the unit suites, the recorded fixtures) gets byte-for-byte the same result. */
function* cityAreasSteps(src, features, rings, ref, opts = {}) {
  const toleranceM = Number(opts.toleranceM) || 0;
  const site = ringsAsPolygons(rings);
  const totalSqM = unionAreaSqM(site, ref);
  const parcels = (rings || []).map((r) => ringsAsPolygons([r]));
  // Everything below measures ground under the SITE, so a jurisdiction is cut to a window around it first (see siteWindow).
  const pad = opts.windowPadM != null ? opts.windowPadM : SHARE_WINDOW_PAD_M;
  const win = siteWindow(rings, pad);
  const groups = new Map();
  for (const f of features || []) {
    const n = normalizeFeature(src, f.attrs || {});
    if (n.name == null || n.name === "") continue;
    const cls = n.limitClass || CITY_LIMIT_CLASSES.unknown.id;
    // NEW-1 (DFW ETJ) — an overlap polygon counts toward EVERY city that claims it.
    for (const nm of (n.names && n.names.length ? n.names : [n.name])) {
      const key = placeKey(nm) + "|" + cls;
      const g = groups.get(key) || { name: String(nm), class: cls, polys: [], uniqueIds: [] };
      g.polys.push(...esriPolygons(f.geometry));
      if (n.uniqueId) g.uniqueIds.push(String(n.uniqueId));
      groups.set(key, g);
    }
  }
  /* ⛔ A SOURCE THAT ANSWERED WITHOUT GEOMETRY HAS NOT MEASURED ANYTHING, and saying "0% in the
   * city" off that is the worst possible failure of this module — a confident negative. Features
   * with no usable polygons return NULL so the caller falls back to the point probe and records
   * `shareMethod: "points"`. (This is not hypothetical: every recorded regression fixture in this
   * repo predates the geometry request, and without this they would all have read "no city".) */
  const withGeom = (features || []).filter((f) => f && f.geometry && (f.geometry.rings || []).length).length;
  if ((features || []).length && !withGeom) return null;
  yield;
  const rows = [];
  for (const g of groups.values()) {
    if (!g.polys.length) continue;
    const near = clipPolysToWindow(g.polys, win);
    // dissolved ONCE per jurisdiction and reused by the whole-site measurement and every parcel's
    const rawClipNorm = near.length ? normalizePolys(near, ref) : null;
    /* ⛔ NEW-1 (Concept A, 2026-10-28) — AN ETJ IS MEASURED NET OF EVERY CITY'S FULL-PURPOSE LIMITS. An ETJ is by definition the
     * ground OUTSIDE all city limits (Local Gov't Code ch. 42), so where a published ETJ polygon lies under a city's limits the
     * two layers are disagreeing and the limits win. Before this, a site wholly inside Sugar Land read "City of Sugar Land ·
     * Houston ETJ" because Houston's ETJ polygon (H-GAC's AND Houston's own planning layer — identical coverage) overlaps ~8% of
     * the ground around it that Sugar Land's limits (TxGIO AND Fort Bend CAD) also cover. `opts.clipOutNorm` is the dissolved
     * union of those limits; it is applied to ETJ groups ONLY, and the share that was removed is kept (`overlapShare`) so the
     * disagreement is reported, not hidden. */
    const net = src.role === "etj" && opts.clipOutNorm && opts.clipOutNorm.length && rawClipNorm;
    const clipNorm = net ? subtractNorm(rawClipNorm, opts.clipOutNorm) : rawClipNorm;
    yield;
    const whole = areaShare(site, near, ref, { toleranceM, totalSqM, clipNorm, skipDistance: true });
    let overlapShare = 0;
    if (net) {
      const rawWhole = areaShare(site, near, ref, { toleranceM, totalSqM, clipNorm: rawClipNorm, skipDistance: true });
      overlapShare = Math.max(0, (rawWhole.rawShare || 0) - (whole.rawShare || 0));
      yield;
    }
    /* `distanceM` stays EXACT. The nearest-boundary distance is measured on the windowed polygon, which is exact whenever it is
     * under the window's pad (every cut edge is at least that far away); a boundary further than the pad — or an empty
     * window — takes the full published polygon, so the answer never changes, it only stops being paid for in the common case. */
    let distanceM = distanceToBoundaryM(site, near, ref);
    if (!(distanceM < pad)) distanceM = distanceToBoundaryM(site, g.polys, ref);
    whole.distanceM = distanceM;
    yield;
    const perParcel = [];
    for (let i = 0; i < parcels.length; i++) {
      // a parcel's own distance is not part of any answer (only the whole-site one is carried), so it is not computed
      const r = areaShare(parcels[i], near, ref, { toleranceM, clipNorm, skipDistance: true });
      perParcel.push({ index: i, id: (opts.parcelIds || [])[i] || null, acres: r.totalAcres, share: r.share, insideAcres: r.insideAcres });
      yield;
    }
    rows.push({
      name: g.name, class: g.class, sourceId: src.id, uniqueIds: uniq(g.uniqueIds),
      share: whole.share, rawShare: whole.rawShare,
      insideAcres: whole.insideAcres, distanceM: whole.distanceM,
      confident: whole.confident, refusedReason: whole.refusedReason,
      overlapShare,
      perParcel,
    });
  }
  rows.sort((a, b) => (b.rawShare || 0) - (a.rawShare || 0));
  return {
    method: "area", sourceId: src.id, toleranceM,
    totalSqM, totalAcres: totalSqM / SQM_PER_ACRE,
    parcelCount: (rings || []).length,
    parcelAcres: parcels.map((p) => unionAreaSqM(p, ref) / SQM_PER_ACRE),
    parcelIds: (opts.parcelIds || []).slice(0, (rings || []).length),
    rows,
  };
}

/* How far around the site a jurisdiction is kept when it is measured. Must exceed any distance a caller reads as exact; 3 km is
 * the margin the recorded fixtures were cut at (`record-jurisdiction-areas`), and the exact fallback above covers the rest. */
export const SHARE_WINDOW_PAD_M = 3000;
/* The longest one slice of share work may run before it hands the thread back. Well under the 50 ms long-task line, because a
 * slice can only be as short as its smallest indivisible step. */
export const SHARE_SLICE_MS = 12;

/* Drive the steps with a time budget. `yieldFn` hands the thread back (default: scheduler.yield, else a macrotask), `now` is
 * injectable so the slicing is testable without a clock. Resolves to exactly what `cityAreasFromFeatures` returns. */
export async function cityAreasFromFeaturesAsync(src, features, rings, ref, opts = {}) {
  const now = opts.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const yieldFn = opts.yieldFn || yieldToMain;
  const budget = opts.sliceMs ?? SHARE_SLICE_MS;
  const it = cityAreasSteps(src, features, rings, ref, opts);
  let sliceStart = now();
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    if (now() - sliceStart >= budget) { await yieldFn(); sliceStart = now(); }
  }
}

/* Merge several sources' answers. Where two sources both hold a city in the same class, the larger
 * measured area wins and BOTH are named — the statewide layer and the city's own layer are two
 * observations of one boundary, and reporting the smaller of them would silently under-state the
 * city's reach (B286307's caution, honoured: nothing is replaced, the fuller answer is used). */
export function mergeCityAreas(results) {
  const live = (results || []).filter((r) => r && r.rows);
  if (!live.length) return null;
  const byKey = new Map();
  for (const res of live) {
    for (const row of res.rows) {
      const key = placeKey(row.name) + "|" + row.class;
      const cur = byKey.get(key);
      if (!cur) { byKey.set(key, { ...row, sources: [res.sourceId], sourceShares: { [res.sourceId]: row.rawShare } }); continue; }
      cur.sources = uniq([...cur.sources, res.sourceId]);
      cur.uniqueIds = uniq([...cur.uniqueIds, ...row.uniqueIds]);
      /* ⛔ THE DISAGREEMENT IS RECORDED, NOT RESOLVED AWAY. Two publishers of one boundary do not
       * agree to the acre — at Goose Creek TxGIO's Baytown polygon holds 31.95% of the site and
       * Baytown's own holds 31.01%, about a point apart. The larger is used (never under-state a
       * city's reach), and both are kept so a reader who needs to know they differ can. */
      const keptShares = { ...cur.sourceShares, [res.sourceId]: row.rawShare };
      if ((row.rawShare || 0) > (cur.rawShare || 0)) {
        Object.assign(cur, { ...row, sources: cur.sources, uniqueIds: cur.uniqueIds });
      }
      cur.sourceShares = keptShares;
    }
  }
  const base = live[0];
  return {
    method: "area",
    toleranceM: Math.max(...live.map((r) => r.toleranceM || 0)),
    totalSqM: base.totalSqM, totalAcres: base.totalAcres,
    parcelCount: base.parcelCount, parcelAcres: base.parcelAcres, parcelIds: base.parcelIds,
    sources: live.map((r) => r.sourceId),
    netted: live.every((r) => r.netted),
    rows: Array.from(byKey.values()).sort((a, b) => (b.rawShare || 0) - (a.rawShare || 0)),
  };
}

/* Fetch + compute one source's shares, through the SWR cache. ⚠ What is CACHED is the small
 * derived answer, never the polygons: TxGIO's Baytown feature alone is 335 KB as published, and
 * the screening cache's whole budget is 3 MB (TIER-BY-REBUILDABILITY — a cache may not crowd out
 * the tier that holds the owner's work). The geometry is fetched, measured and dropped. */
export function identifyCityShares(src, rings, ref, opts = {}) {
  const cache = opts.cache || defaultCache;
  const fetchJson = opts.fetchJson || defaultFetchJson;
  const ring = shareQueryRing(rings);
  if (!ring) return Promise.resolve(null);
  // NEW-1 — an ETJ answer netted against city limits is a different quantity from the raw one cached before; its own key.
  const net = src.role === "etj" && typeof opts.clipOutFn === "function";
  const key = "jurshare:" + src.id + censusCacheRev(src.id) + (net ? ":net1" : "") + ":" + ringKey(rings.flat());
  /* ⛔ ONE COMPUTE PER (cache, key) AT A TIME. The header badge and the drainage authority both ask for the same share the
   * moment a plan opens, and `cache.swr` only dedupes a FETCH (via the shared request coalescer), not the clipper work that
   * follows it — so a cold open measured the same city boundary being dissolved twice, back to back. A second caller now
   * joins the first's promise; the entry is dropped when it settles, so a later call (after an edit, or a failed attempt)
   * computes afresh exactly as before. Keyed per cache object so an injected test cache never shares state with the app's. */
  let live = _shareInFlight.get(cache);
  if (!live) { live = new Map(); _shareInFlight.set(cache, live); }
  if (live.has(key)) return live.get(key);
  const fetcher = async () => {
    const params = buildIdentifyParams(src, { ring, returnGeometry: true, maxVerts: 8 });
    const direct = buildQueryUrl(src.url, params);
    const proxied = src.viaProxy ? proxiedQueryUrl(src.url, params) : null;
    let j;
    if (proxied) { try { j = await fetchJson(proxied); } catch (_) { j = await fetchJson(direct); } }
    else j = await fetchJson(direct);
    const feats = (j.features || []).map((f) => ({ attrs: f.attributes || {}, geometry: f.geometry || null }));
    /* The city limits to net against are fetched only when there is an ETJ polygon to net. If they cannot be had the ETJ share is
     * still measured (un-netted, exactly as before) but is marked `netted: false` and dropped from the cache below, so a raw answer
     * is never remembered under the netted key; the caller then leans on the whole-site-in-a-city rule instead. */
    let clipOutNorm = null;
    if (net && feats.length) clipOutNorm = await opts.clipOutFn();
    const res = await cityAreasFromFeaturesAsync(src, feats, rings, ref, { parcelIds: opts.parcelIds, sliceMs: opts.sliceMs, yieldFn: opts.yieldFn, now: opts.now, clipOutNorm });
    // A null here is "could not measure" — cache nothing, so the next call retries.
    if (!res) throw new Error("city share: source answered without geometry");
    res.netted = net && (!feats.length || !!clipOutNorm);
    return res;
  };
  const { fresh } = cache.swr(key, fetcher, { ttl: src.ttl || 0 });
  const out = fresh.then((r) => {
    if (net && r && r.data && r.data.netted === false) { try { cache.remove(key); } catch (_) { /* best effort */ } }
    return r && r.data && r.data.rows ? r.data : null;
  }).catch(() => null)
    .finally(() => { live.delete(key); });
  live.set(key, out);
  return out;
}
const _shareInFlight = new WeakMap();

/* NEW-1 — the dissolved union of every FULL-PURPOSE city limit around the site, as clipper paths in the identify's own frame, for
 * netting an ETJ against. Limited-purpose and strip annexation are not subtracted (they are not the city's whole reach and are
 * reported in their own field). Cut to the same window the shares use. Null only when NO city source answered; one source down
 * while another answered just subtracts less. */
export async function fetchCityClipOut(citySrcs, rings, ref, opts = {}) {
  const fetchJson = opts.fetchJson || defaultFetchJson;
  const ring = shareQueryRing(rings);
  if (!ring || !(citySrcs || []).length) return null;
  const win = siteWindow(rings, SHARE_WINDOW_PAD_M);
  const polys = [];
  let answered = 0;
  await Promise.all(citySrcs.map(async (src) => {
    try {
      const params = buildIdentifyParams(src, { ring, returnGeometry: true, maxVerts: 8 });
      const direct = buildQueryUrl(src.url, params);
      const proxied = src.viaProxy ? proxiedQueryUrl(src.url, params) : null;
      let j;
      if (proxied) { try { j = await fetchJson(proxied); } catch (_) { j = await fetchJson(direct); } }
      else j = await fetchJson(direct);
      for (const f of (j && j.features) || []) {
        if (!f || !f.geometry) continue;
        const n = normalizeFeature(src, f.attributes || {});
        if ((n.limitClass || CITY_LIMIT_CLASSES.unknown.id) !== CITY_LIMIT_CLASSES.full.id) continue;
        polys.push(...esriPolygons(f.geometry));
      }
      answered++;
    } catch (_) { /* this source adds nothing to the netting; see the header */ }
  }));
  if (!answered) return null;
  return normalizePolys(clipPolysToWindow(polys, win), ref);
}

export async function identifyJurisdiction(lng, lat, opts = {}) {
  const geom = opts.ring && opts.ring.length >= 3 ? { ring: opts.ring } : { lng, lat };
  const roles = opts.roles || ["county", "city", "etj", "isd"]; // B764: ISD joins the default identify
  // NEW-1 — every ACTIVE parcel ring, when the caller has them. Falls back to the single ring it was
  // always given, so a caller that has not been updated behaves exactly as before.
  const probe = parcelProbePoints(opts.rings && opts.rings.length ? opts.rings : (opts.ring ? [opts.ring] : []));
  const out = {
    point: { lng, lat }, city: [], county: [], etj: [], isd: [],
    // B793 — when a ring is queried, cityCentroid holds the CITY names at the centroid
    // point (null = not tested / outage). A ring-hit city absent here is a frontage
    // sliver the badge demotes to "· edge only".
    cityCentroid: null,
    unincorporated: false, straddle: false, ages: {}, sources: [],
    note: "Screening only — verify with the jurisdiction. Boundaries (especially ETJ) change.",
  };
  // Each role resolves to ONE source (county/city/isd) or a region-routed LIST (etj).
  // ⛔ B1551618 (2026-09-11) — `isd` (TEA, Texas-only) and `road` (TxDOT, Texas-only) are the last
  // two roles with no region routing at all: opt-in (only queried from the "⚖︎ Jurisdiction & road
  // authority" detail panel a user explicitly opens, never on an ordinary click, unlike county/city
  // above), but the identical defect class — a Nevada point asking Texas's school-district layer.
  // Gated on the same TX_ENVELOPE the county/city fixes use, for consistency and because there is
  // no other statewide ISD/road source wired for any other state to route to instead.
  const sourcesForRole = (role) =>
    role === "etj" ? etjSourcesForPoint(lat, lng)
    : role === "county" ? countySourcesForPoint(lat, lng)   // NEW-5 — Texas-identical outside Colorado
    : role === "city" ? citySourcesForPoint(lat, lng)       // NEW-1 — the statewide row, plus any city's own
    : (JURISDICTION_SOURCES[role] && inEnvelope(TX_ENVELOPE, lat, lng) ? [JURISDICTION_SOURCES[role]] : []);
  // NEW-2 — the rings the SHARE is measured on: every active parcel when the caller has them.
  const shareRings = (opts.rings && opts.rings.length ? opts.rings : (opts.ring ? [opts.ring] : []))
    .filter((r) => r && r.length >= 3);
  /* NEW-1 — the city limits an ETJ is netted against, fetched at most once and only if an ETJ share pass actually needs them. */
  const clipCitySrcs = shareRings.length && roles.includes("etj")
    ? citySourcesForPoint(lat, lng).filter((s) => s && !s.unavailable && s.url) : [];
  let clipOutPromise = null;
  const clipOutFn = clipCitySrcs.length
    ? () => (clipOutPromise || (clipOutPromise = fetchCityClipOut(clipCitySrcs, shareRings, [lng, lat], opts)))
    : null;
  await Promise.all(roles.map(async (role) => {
    let srcs = sourcesForRole(role).filter((s) => s && !s.unavailable && s.url);
    if (!srcs.length) {
      // no source for this role/area — e.g. ETJ outside the covered metros (honest, not a guess)
      out[role] = []; out.ages[role] = null;
      /* NEW-1 (Georgia) — Georgia has NO ETJ, so "no ETJ layer for this area yet" would be a false
       * promise of a coming feature (and would put ETJ wording on a Georgia site). The role is simply
       * not applicable there: silent, like every other role with nothing to ask. */
      out.sources.push({ id: role, state: "unavailable", ageMs: null, msg: role === "etj" && !inEnvelope(GA_ENVELOPE, lat, lng) && !inTennesseeEnvelope(lat, lng) && !inDeSotoEnvelope(lat, lng) && !inCaliforniaEnvelope(lat, lng) && !inNjNyEnvelope(lat, lng) && !inOhioEnvelope(lat, lng) && !tigerStateFor(lat, lng) ? "No ETJ layer for this area yet." : null });
      return;
    }
    opts.onStatus && opts.onStatus(role, "loading");
    // Query every source for the role in parallel and UNION the names (a point can sit
    // in two cities' ETJ at a metro seam; a parcel can straddle two cities).
    /* NEW-1 (Fort Bend) — a county's own layer replaces the regional one only for a point that county PROVES it holds; the county lookup rides
     * alongside the source queries (same SWR cache as the county role's own pass), so it adds no serial round trip. Failure to name a county
     * leaves the union exactly as it was. */
    const supCountyP = srcs.some((sx) => sx.supersedes && sx.supersedes.length)
      ? countyAtPoint(lng, lat, opts).then((c) => (c && c.name) || null).catch(() => null) : null;
    let parts = await Promise.all(srcs.map(async (src) => {
      const q = identifySource(src, geom, opts);
      const r = await q.fresh;
      /* ⛔ NEW-1 — the CITY name union carries FULL-PURPOSE hits only. Baytown's layer names every
       * one of its three classes "Baytown", so an unfiltered union put a limited-purpose annexation
       * into the same set that decides `unincorporated` and feeds the floodplain administrator —
       * i.e. exactly the overstatement this item is about, arriving through the back door. The
       * other two classes are reported, in their own field, by the area pass below. */
      const feats = r.items.map((it) => normalizeFeature(src, it.attrs));
      const kept = src.role === "city"
        ? feats.filter((f) => (f.limitClass || CITY_LIMIT_CLASSES.unknown.id) === CITY_LIMIT_CLASSES.full.id)
        : feats;
      // NEW-2 — disputed strips ride their own list; release-area polygons are not ETJ membership at all.
      const undetermined = kept.filter((f) => f.undetermined).map((f) => ({ source: src.id, claimants: f.claimants || [] }));
      const released = src.release ? uniq(kept.map((f) => f.name).filter(Boolean).map(String)) : [];
      const names = src.release ? [] : uniq(kept.flatMap((f) => (f.names && f.names.length ? f.names : [f.name])).filter((v) => v != null && v !== "").map(String));
      const rawNames = uniq(feats.map((f) => f.name).filter((v) => v != null && v !== "").map(String));
      return { names, rawNames, undetermined, released, error: r.error || null, ageMs: r.ageMs, ts: r.ts, stale: q.stale };
    }));
    if (supCountyP) {
      const drop = supersededSourceIds(srcs, parts, await supCountyP);
      if (drop.size) {
        const keep = srcs.map((sx) => !drop.has(sx.id));
        parts = parts.filter((_, i) => keep[i]);
        srcs = srcs.filter((_, i) => keep[i]);
        out.superseded = uniq([...(out.superseded || []), ...drop]);   // said, not silent: which regional layers a county layer stood in for
      }
    }
    /* ⛔ TEXAS CITY BACKUP — asked ONLY when the TxGIO `city` row was routed and ERRORED (a city's own layer having answered does not excuse a dead statewide row:
     * its bbox covers one county). Appended to `srcs` / `parts` so the area pass, errors and states see it like any routed source; `backupShadow` records which cities a
     * classed own layer already spoke for, so the area pass can drop the Census row for them. */
    let backupShadow = null;
    if (role === "city") {
      const pi = srcs.findIndex((sx) => sx.id === JURISDICTION_SOURCES.city.id);
      if (pi >= 0 && parts[pi] && parts[pi].error) {
        const fbs = cityFallbackSourcesForPoint(lat, lng, JURISDICTION_SOURCES.city.id).filter((fb) => fb.url && !fb.unavailable && !srcs.includes(fb));
        if (fbs.length) {
          const ownAnswers = srcs.map((sx, i) => (sx.limitClassField && parts[i] && !parts[i].error ? parts[i].rawNames : null)).filter(Boolean);
          backupShadow = ownAnswers;
          const more = await Promise.all(fbs.map(async (src) => {
            const q = identifySource(src, geom, opts);
            const r = await q.fresh;
            const feats = r.items.map((it) => normalizeFeature(src, it.attrs));
            const rawNames = uniq(feats.map((f) => f.name).filter((v) => v != null && v !== "").map(String));
            const names = dropShadowedBackup(rawNames, ownAnswers);
            return { names, rawNames, undetermined: [], released: [], error: r.error || null, ageMs: r.ageMs, ts: r.ts, stale: q.stale };
          }));
          srcs = [...srcs, ...fbs];
          parts = [...parts, ...more];
          out.cityBackup = { ids: fbs.map((fb) => fb.id), names: uniq(more.flatMap((m) => m.names)), failed: more.every((m) => m.error), caveat: CITY_BACKUP_CAVEAT, mayIncludeLimitedPurpose: true };
        }
      }
    }
    /* ⛔ NEW-2 (Harris) — THE COUNTY-PUBLISHED FALLBACK, ASKED ONLY WHEN ITS PRIMARY HAS NOTHING TO SAY: the primary named no ETJ, or failed.
     * An empty primary is not trusted as "no ETJ" in Harris County — H-GAC answered nothing at three of six points in the owner's Houston sweep.
     * Appended to `srcs` / `parts` so every later pass (errors, area shares, coverage) sees it like any other routed source. */
    if (role === "etj") {
      const extra = [];
      for (const prim of srcs.filter((sx) => !sx.fallbackFor)) {
        const pi = srcs.indexOf(prim);
        if (parts[pi] && parts[pi].names.length) continue;
        for (const fb of etjFallbackSourcesForPoint(lat, lng, prim.id)) if (fb.url && !fb.unavailable && !srcs.includes(fb) && !extra.includes(fb)) extra.push(fb);
      }
      if (extra.length) {
        const more = await Promise.all(extra.map(async (src) => {
          const q = identifySource(src, geom, opts);
          const r = await q.fresh;
          const feats = r.items.map((it) => normalizeFeature(src, it.attrs));
          const names = uniq(feats.flatMap((f) => (f.names && f.names.length ? f.names : [f.name])).filter((v) => v != null && v !== "").map(String));
          return { names, undetermined: [], released: [], error: r.error || null, ageMs: r.ageMs, ts: r.ts, stale: q.stale };
        }));
        srcs = [...srcs, ...extra];
        parts = [...parts, ...more];
        out.etjFallback = extra.filter((_, i) => more[i].names.length).map((sx) => sx.id);
      }
    }
    const names = uniq(parts.flatMap((p) => p.names));
    const ages = parts.map((p) => p.ageMs).filter((a) => a != null);
    out[role] = names;
    // NEW-1 (New Jersey + New York) — WHICH county source named the county. The NJ and NY routing outlines overlap on the
    // Hudson, so both layers are asked there and the state is whichever one answered — never the outline itself.
    if (role === "county") out.countySourceIds = srcs.filter((_, i) => parts[i] && parts[i].names.length).map((sx) => sx.id);
    if (role === "etj") {
      out.etjUndetermined = parts.flatMap((p) => p.undetermined || []);
      out.etjReleased = uniq(parts.flatMap((p) => p.released || []));
    }
    out.ages[role] = ages.length ? Math.min(...ages) : null;
    const errPart = parts.find((p) => p.error);
    /* ⛔ NEW-1 — A ROLE IS "FAILED" ONLY WHEN NOTHING ANSWERED IT. Adding a second city source made
     * this bite: with the statewide layer healthy and a city's own layer down, `parts.find(error)`
     * declared the whole role unresolved, so the badge led with "Couldn't check city limits" on a
     * site the statewide layer had answered perfectly well. One source going quiet degrades the
     * answer; it does not erase it. (`citySourceErrors` still records WHICH one, so the degradation
     * is visible rather than silent — LOUD-FAILURE.) */
    const allErrored = parts.length > 0 && parts.every((p) => p.error);
    const state = names.length ? "loaded" : allErrored ? "failed" : "empty";
    out.sources.push({ id: role, state, ageMs: out.ages[role], msg: errPart ? humanize(errPart.error) : null,
      degraded: !!errPart && !allErrored });
    /* ⛔ NEW-2 (DFW gaps) — A "NO ETJ HIT" IS NOT A FINDING WHILE ANY ROUTED ETJ SOURCE FAILED. With one
     * source per metro that was implicit; with a dozen publishers a point can be routed to several, and
     * `state` above only reads "failed" when ALL of them did. A Collin point whose Rockwall query died
     * has not been checked against Rockwall's ETJs. Recorded by id so the degradation is visible. */
    if (role === "etj") {
      out.etjSourceErrors = srcs.map((sx, i) => (parts[i] && parts[i].error ? sx.id : null)).filter(Boolean);
    }
    if (role === "city" && errPart) {
      out.citySourceErrors = srcs
        .map((s, i) => (parts[i] && parts[i].error ? { id: s.id, msg: humanize(parts[i].error) } : null))
        .filter(Boolean);
    }
    opts.onStatus && opts.onStatus(role, state, errPart ? humanize(errPart.error) : null, { ts: parts[0]?.ts ?? null, stale: parts.some((p) => p.stale) });
    /* B793 — a ring query unions EVERY touching city, so a frontage sliver reads exactly
     * like real membership. Test the CENTROID point too (same SWR cache) so the badge can
     * demote edge-only hits. An outage leaves cityCentroid null — never claim "edge only"
     * off a failed lookup.
     *
     * ⛔ B209506 — `cityCentroid === null` USED TO MEAN TWO OPPOSITE THINGS, and that ambiguity is
     * what made the flag below disagree with the badge. It was left null both when the centroid
     * could not be tested AND on every POINT query — where the answer already IS a containment
     * test, because a point has no edge to sliver against. A caller could not tell "we don't know"
     * from "we know, and it's this". Every branch now sets it explicitly, so null means UNKNOWN and
     * nothing else. */
    if (role === "city") {
      /* ⛔ NEW-2 — THE AREA PASS, AND IT IS THE AUTHORITY WHEN IT ANSWERS.
       *
       * One query per city source returns the boundary polygons over the site's bbox; every share
       * and every membership below is then measured HERE, against the real rings, with the
       * jurisdiction's own interior holes subtracted. What it replaces is a multipoint query plus
       * one point query per parcel — so this is FEWER requests, not more, and the answer it gives
       * is the one the question asked for.
       *
       * It is allowed to fail. A source that returns no geometry (an outage, or a caller in a unit
       * test injecting attribute-only fixtures) leaves `cityAreas` null and the point probe below
       * runs exactly as it always did — with `shareMethod: "points"` recorded, and NO share stated,
       * because a lot count is not a share. */
      if (shareRings.length) {
        const areaParts = await Promise.all(srcs.map((s) =>
          identifyCityShares(s, shareRings, [lng, lat], { ...opts, parcelIds: opts.parcelIds })));
        if (backupShadow) {
          /* the Census backup's rows for a city a classed own layer already measured are dropped (own layer outranks it), whatever class that layer put them in */
          const own = new Set(areaParts.filter((a, i) => a && srcs[i] && srcs[i].limitClassField).flatMap((a) => a.rows.map((r) => placeKey(r.name))));
          srcs.forEach((s2, i) => { if (s2.backup && areaParts[i]) areaParts[i] = { ...areaParts[i], rows: areaParts[i].rows.filter((r) => !own.has(placeKey(r.name))) }; });
        }
        const merged = mergeCityAreas(areaParts);
        if (merged && merged.rows.length >= 0 && areaParts.some(Boolean)) {
          out.cityAreas = merged;
          const stated = merged.rows.filter((r) => r.share != null);
          const full = stated.filter((r) => r.class === CITY_LIMIT_CLASSES.full.id);
          const held = full.filter((r) => r.share >= CITY_SHARE_MIN);
          out.cityAll = full.filter((r) => r.share >= CITY_SHARE_WHOLE).map((r) => r.name);
          out.citySome = held.filter((r) => r.share < CITY_SHARE_WHOLE).map((r) => r.name);
          out.cityCentroid = uniq([...out.cityAll, ...out.citySome]);
          out.cityEdgeShares = full.filter((r) => r.rawShare > 0 && r.share < CITY_SHARE_MIN);
          /* ⛔ NEW-1 — LIMITED-PURPOSE AND STRIP ANNEXATION ARE THEIR OWN FACT AND NEVER JOIN
           * `out.city`. Folding them in would make `unincorporated` false on land that is not in
           * any city's full-purpose limits — Grand Port exactly — and would hand the city's whole
           * ordinance set, floodplain rules included, authority it does not have there. */
          out.cityLimitedAreas = stated
            .filter((r) => r.class !== CITY_LIMIT_CLASSES.full.id && r.share >= CITY_SHARE_MIN)
            .map((r) => ({ name: r.name, class: r.class, share: r.share, rawShare: r.rawShare, insideAcres: r.insideAcres, uniqueIds: r.uniqueIds, sources: r.sources }));
          out.cityShareMethod = "area";
          out.cityShareTolerance = merged.toleranceM;
          out.cityPerParcel = merged.parcelAcres.map((_, i) =>
            held.filter((r) => (r.perParcel[i] || {}).share >= CITY_SHARE_MIN).map((r) => r.name));
          out.city = uniq([...out.city, ...out.cityAll, ...out.citySome]);
          return;
        }
      }
      if (state === "failed") {
        out.cityCentroid = null;                 // genuinely unknown — never claim edge-only or unincorporated off this
        out.cityAll = null; out.citySome = [];
      } else if (!geom.ring) {
        out.cityCentroid = names;                // POINT query: the answer already is the containment answer
        out.cityAll = names; out.citySome = [];
      } else if (!probe.points.length) {
        out.cityCentroid = names.length ? names : [];
        out.cityAll = out.cityCentroid; out.citySome = [];
      } else {
        /* NEW-1 — separate THREE facts the old single-centroid test collapsed into one:
         *   ALL   — a city containing every tested parcel: it governs the site, and leads.
         *   SOME  — a city containing some parcels but not all: the site is SPLIT. Real membership,
         *           so it is never demoted to a footnote, but it may never lead unqualified either.
         *   TOUCH — a city the boundary merely brushes: the frontage sliver, a footnote (B793).
         * Two queries buy all three: one MULTIPOINT ("which cities hold any parcel") and, only when
         * that comes back non-empty, one point per tested parcel to attribute them. The empty case
         * is 20 of the owner's 28 sites, and it costs exactly what the old single centroid did.
         *
         * ⛔ THIS RUNS EVEN WHEN THE RING QUERY FOUND NOTHING, and that is not defensive coding —
         * it is the Goose Creek case. `opts.ring` is ONE parcel (the biggest), so a ring answer of
         * "no city" only ever meant "the biggest lot is in no city": at Goose Creek that lot is
         * outside Baytown while SIX of the sixteen drawn parcels are inside it. Gating the probe on
         * the ring result would have kept the app blind to exactly the site the owner flagged. */
        try {
          /* NEW-1 (New Jersey + New York) — Texas's city role is "the statewide row first, a city's own layer in addition", so the
           * probe asks `srcs[0]`. NJ / NY have no such row: New York's city role is village + city + town, three layers that
           * each answer a different tier, so the probe asks every `municipalTier` source and unions what they name. */
          const probeSrcs = srcs.some((sx) => sx.municipalTier) ? srcs.filter((sx) => sx.municipalTier) : [srcs[0]];
          const askNames = async (g) => {
            const rs = await Promise.all(probeSrcs.map((ps) => identifySource(ps, g, opts).fresh));
            if (rs.some((r) => r.error)) return null;
            const nm = uniq(rs.flatMap((r, i) => r.items.map((it) => normalizeFeature(probeSrcs[i], it.attrs).name)).filter((v) => v != null && v !== "").map(String));
            return backupShadow ? dropShadowedBackup(nm, backupShadow) : nm;   // the Census backup never overrules a city's own layer
          };
          // One parcel: the multipoint IS the point query, so ask it the cheap way and share the
          // cache entry the per-parcel pass below is about to want.
          const anyNames = await askNames(probe.points.length === 1
            ? { lng: probe.points[0][0], lat: probe.points[0][1] }
            : { points: probe.points });
          if (anyNames === null) { out.cityCentroid = null; out.cityAll = null; out.citySome = []; }
          else {
            if (!anyNames.length) { out.cityCentroid = []; out.cityAll = []; out.citySome = []; }
            else {
              const per = await Promise.all(probe.points.map(async ([px, py]) => askNames({ lng: px, lat: py })));
              if (per.some((p) => p === null)) {
                // A parcel we could not test cannot be counted as inside OR outside. Fall back to
                // the multipoint fact, which is honest but weaker: these cities hold PART of the site.
                out.cityAll = []; out.citySome = anyNames; out.cityCentroid = anyNames;
              } else {
                // NEW-1a — keep the PER-PARCEL answer, not just the roll-up. "Part in Baytown" is
                // not actionable; "6 of the 14 lots" is, and it is the same data.
                out.cityPerParcel = per;
                const all = anyNames.filter((n) => per.every((p) => p.some((k) => samePlace(k, n))));
                const some = anyNames.filter((n) => !all.some((k) => samePlace(k, n)));
                // A TRUNCATED probe (the hard cap hit before the coverage target) never claims a
                // whole-site answer it did not test. A merely SAMPLED one has covered 98% of the
                // drawn area and is allowed to.
                out.cityAll = probe.truncated ? [] : all;
                out.citySome = probe.truncated ? uniq([...all, ...some]) : some;
                out.cityCentroid = uniq([...(out.cityAll || []), ...out.citySome]);
              }
            }
          }
        } catch (_) { out.cityCentroid = null; out.cityAll = null; out.citySome = []; }
      }
      /* The city LIST is the union of everything we found: the boundary touch AND every city that
       * holds a parcel. At Goose Creek the ring answer was empty and Baytown was found only by the
       * parcel probe — left out of this union, Baytown would have been discovered and then silently
       * dropped, which is a worse failure than never looking. */
      out.city = uniq([...out.city, ...(out.cityAll || []), ...out.citySome]);
      // NEW-2 — say which instrument answered. "points" may never state a share (see the badge).
      out.cityShareMethod = "points";
    } else if ((role === "county" || role === "etj") && shareRings.length && srcs.some((sx) => !sx.release)) {
      /* ⛔ B689904 — A TINY EDGE CLIP IS NOT A GOVERNING PEER, and county/ETJ never had the AREA-SHARE
       * screen B793 already gives city limits. The name-union query above (line 880) treats ANY
       * intersection as full membership, so a hand-drawn boundary that pokes a sliver into a
       * neighboring county gets joined with " + " as a co-equal peer — the owner's Woods Road site
       * (a locked, hand-traced 89.47-ac boundary) measures 99.56% Fort Bend / 0.44% Waller, and the
       * old union query reported both as if each governed the whole tract. Reuse the SAME area-share
       * engine and the SAME CITY_SHARE_MIN floor (0.5%) B793 already proved for the identical shape.
       * A source that cannot be measured (no geometry returned, an outage) leaves the union-query
       * `names` from above untouched — exactly the city fallback's own contract. */
      const areaParts = await Promise.all(srcs.filter((sx) => !sx.release).map((s) =>
        identifyCityShares(s, shareRings, [lng, lat], { ...opts, parcelIds: opts.parcelIds, clipOutFn: role === "etj" ? clipOutFn : null })));
      const merged = mergeCityAreas(areaParts);
      if (merged && areaParts.some(Boolean)) {
        const stated = merged.rows.filter((r) => r.share != null);
        const governing = uniq(stated.filter((r) => r.share >= CITY_SHARE_MIN).map((r) => r.name));
        // A clip below the floor is real (it touched) but never a governing peer — named on its own
        // field so a consumer (the badge's non-governing tail) can say so rather than drop it silent.
        const edge = uniq(stated.filter((r) => r.share < CITY_SHARE_MIN && r.rawShare > 0).map((r) => r.name));
        if (role === "etj") out.etjAreas = stated.map((r) => ({ name: r.name, share: r.share })); // NEW-1 (2026-11-05): the shares themselves, so the chip can flag a site that crosses an ETJ line
        if (governing.length || edge.length || (role === "etj" && merged.netted)) {
          out[role] = governing;
          out[role + "Edge"] = edge;
          out[role + "ShareMethod"] = "area";
        }
        if (role === "etj" && merged.netted) {
          /* NEW-1 — this ETJ answer is net of city limits, so an empty list here is a FINDING ("none of the site is outside a city's
           * limits and in an ETJ"), not "the area pass said nothing". What the netting removed rides along, so the overlap between
           * the publishers' layers is disclosed rather than silently resolved. */
          out.etjNetted = true;
          out.etjCityOverlap = merged.rows
            .filter((r) => (r.overlapShare || 0) >= CITY_SHARE_MIN)
            .map((r) => ({ name: r.name, share: r.overlapShare }));
        }
      }
    }
  }));
  /* ⛔ NEW-1 (Georgia) — POINT-IN-POLYGON DECIDES WHETHER THIS IS GEORGIA, NEVER THE ENVELOPE.
   * The routing box holds Augusta's SC bank, Columbus's AL bank, the FL line and parts of NC / TN. When
   * the county role was routed to DCA's layer, answered WITHOUT error, and found no county, the point is
   * not in Georgia: there is no Georgia jurisdiction to report, so the result says `notInGeorgia` and
   * `formatJurisdictionBadge` returns null for it (its documented "nothing to show"). A FAILED county
   * lookup is NOT this — that is an outage, and stays an outage. A Georgia point that resolves a county
   * gets `state: "GA"`, which the label reads to say the county governs. */
  /* ⛔ NEW-1 (Tennessee) — THE SAME RULE, AND THE ONE PLACE TWO STATES' BOXES MEET. Tennessee's routing box and Georgia's overlap along
   * the Georgia line (Chattanooga, Cleveland, Rossville), so a point there asks BOTH county layers and the state is whichever one named a
   * county — never the box. Neither naming one (an empty, error-free answer from every layer asked) means the point is in neither state. */
  const gaTnCountySrcs = countySourcesForPoint(lat, lng).filter((sx) => sx === JURISDICTION_SOURCES.countyGa || sx === JURISDICTION_SOURCES.countyTn || sx === JURISDICTION_SOURCES.countyMs);
  if (gaTnCountySrcs.length && roles.includes("county")) {
    const cs = out.sources.find((x) => x && x.id === "county");
    const ids = out.countySourceIds || [];
    if (out.county.length) out.state = ids.includes("countyMs") ? "MS" : ids.includes("countyTn") ? "TN" : "GA"; // NEW-1 (DeSoto MS) — a DeSoto County polygon says Mississippi
    else if (cs && cs.state === "empty") {
      if (gaTnCountySrcs.includes(JURISDICTION_SOURCES.countyGa)) out.notInGeorgia = true;
      if (gaTnCountySrcs.includes(JURISDICTION_SOURCES.countyTn)) out.notInTennessee = true;
      if (gaTnCountySrcs.includes(JURISDICTION_SOURCES.countyMs)) out.notInMississippi = true;
      out.city = []; out.cityAll = []; out.citySome = []; out.cityCentroid = [];
    }
  }
  /* ⛔ NEW-1 (California) — THE SAME RULE AS GEORGIA'S ABOVE: POINT-IN-POLYGON DECIDES "IS THIS CALIFORNIA",
   * NEVER THE ENVELOPE. The routing box holds Reno / Las Vegas's edge, southern Oregon, the Colorado River's
   * Arizona bank and Tijuana. County role routed to the CDT layer + answered WITHOUT error + no county =
   * not California: nothing to report, and `unincorporated` is never guessed. A FAILED lookup stays an outage. */
  const caCountySrc = countySourcesForPoint(lat, lng)[0] === JURISDICTION_SOURCES.countyCa;
  if (caCountySrc && roles.includes("county")) {
    const cs = out.sources.find((x) => x && x.id === "county");
    if (out.county.length) out.state = "CA";
    else if (cs && cs.state === "empty") { out.notInCalifornia = true; out.city = []; out.cityAll = []; out.citySome = []; out.cityCentroid = []; }
  }
  /* ⛔ NEW-1 (New Jersey + New York) — THE SAME RULE AS GEORGIA'S AND CALIFORNIA'S: POINT-IN-POLYGON DECIDES "IS THIS NJ / NY", NEVER
   * THE OUTLINE. The outlines hold slivers of PA / DE / CT / MA / VT and the other state across a river. County role routed to
   * NJ's and/or NY's layer + answered WITHOUT error + no county from either = not NJ / NY: nothing to report, and nothing is
   * guessed (least of all "Unincorporated" — neither state has any). A FAILED lookup stays an outage. */
  const njnyCountySrcs = countySourcesForPoint(lat, lng).filter((sx) => sx === JURISDICTION_SOURCES.countyNj || sx === JURISDICTION_SOURCES.countyNy);
  if (njnyCountySrcs.length && roles.includes("county")) {
    const cs = out.sources.find((x) => x && x.id === "county");
    const ids = out.countySourceIds || [];
    if (out.county.length) out.state = ids.includes("countyNj") ? "NJ" : ids.includes("countyNy") ? "NY" : null;
    else if (cs && cs.state === "empty") { out.notInNjNy = true; out.city = []; out.cityAll = []; out.citySome = []; out.cityCentroid = []; }
  }
  /* ⛔ NEW-1 (Ohio) — THE SAME RULE: POINT-IN-POLYGON DECIDES "IS THIS OHIO", NEVER THE BOX (KY / IN / WV / PA / MI ground sits inside it). County role
   * routed to the State's layer + answered WITHOUT error + no county = not Ohio: nothing to report. A FAILED lookup stays an outage. And CITY LIMITS OUTRANK
   * THE TOWNSHIP (#38): a township a municipality shares with the WHOLE site is withheld here, before containment is derived from the lists. */
  const ohCountySrc = countySourcesForPoint(lat, lng)[0] === JURISDICTION_SOURCES.countyOh;
  if (ohCountySrc && roles.includes("county")) {
    const cs = out.sources.find((x) => x && x.id === "county");
    if (out.county.length) { out.state = "OH"; Object.assign(out, withholdCoveredTownships(out)); }
    else if (cs && cs.state === "empty") { out.notInOhio = true; out.city = []; out.cityAll = []; out.citySome = []; out.cityCentroid = []; }
  }
  /* Census fallback (every state with no state layer of its own, + Mississippi outside DeSoto): the STATE comes from Planyr's own boundaries, so it is known even
   * when the county lookup fails. Unincorporated land is REAL here (the county governs), so there is no `noMunicipality` data-gap flag. A city outranks the
   * township / town that holds the whole site (#38), exactly as in Ohio. */
  const tigerSt = tigerStateFor(lat, lng);
  if (tigerSt) { out.state = tigerSt; out.tiger = true; Object.assign(out, withholdCoveredTownships(out)); }
  /* ⛔ B209506 — ONE DEFINITION OF "WHAT CITY IS THIS IN", AND IT IS CONTAINMENT.
   *
   * `unincorporated` was `out.city.length === 0` — the RING union, i.e. every city that so much as
   * touches the parcel edge. The very same function computes a CENTROID answer a few lines above to
   * demote edge-only slivers, so the app carried two contradictory notions of membership and this is
   * the site where they disagreed: at Bain the ring touches Katy, the centroid is in no city at all,
   * and `unincorporated` therefore read FALSE on genuinely unincorporated land.
   *
   * Containment wins. The ring result is kept, but only as the "also touches" set. */
  /* NEW-1 — FOUR containment states, not two. `in` means a city holds the WHOLE site; `partial`
   * means it holds part of it and the rest is unincorporated (or another city's); `none` is the
   * unincorporated majority this app was structurally bad at saying; `unknown` is a lookup we could
   * not make, which is never any of the other three. */
  out.cityAll = out.cityAll === undefined ? (out.cityCentroid === null ? null : out.cityCentroid) : out.cityAll;
  out.citySome = out.citySome || [];
  out.cityContainment = out.cityAll === null ? "unknown"
    : out.cityAll.length ? "in"
    : out.citySome.length ? "partial"
    : "none";
  /* ⛔ NEW-1 (Concept A, 2026-10-28) — CITY LIMITS OUTRANK ANY ETJ HIT, EVEN WHERE THE ETJ COULD NOT BE NETTED BY AREA.
   * The area pass above nets the ETJ against the limits exactly. This is the floor beneath it, for the two cases it cannot reach: a
   * bare POINT (no ring to measure) and an area pass whose city limits or ETJ geometry did not come back. A full-purpose city that
   * holds the WHOLE site (`cityContainment === "in"`) leaves no ground for any ETJ to govern — an ETJ never lies inside a city's
   * limits — so an ETJ name here is the publishers' layers overlapping, and it is withheld from `etj` (and recorded). A PARTIAL
   * city is deliberately left alone: the rest of the site is exactly where an ETJ can legitimately be. */
  if (!out.etjNetted && out.cityContainment === "in" && (out.etj || []).length) {
    out.etjCityOverlap = out.etj.map((name) => ({ name, share: null }));
    out.etj = [];
  }
  out.etjCityOverlap = out.etjCityOverlap || [];
  /* NEW-2 — with the area pass the coverage IS complete: every active parcel is measured, not a
   * largest-first sample to 98% of drawn area, so `sampled`/`truncated` are both false by
   * construction and `areaShare` (the share of the site the TEST covered) is 1. The city shares
   * themselves ride `cityAreas`, never this object — do not conflate "how much of the site did we
   * test" with "how much of the site is in the city". */
  const areaCov = out.cityAreas || null;
  out.cityCoverage = areaCov ? {
    tested: areaCov.parcelCount, total: areaCov.parcelCount,
    sampled: false, truncated: false, areaShare: 1, method: "area",
    siteAcres: areaCov.totalAcres,
    inCity: (out.cityPerParcel || []).filter((p) => p && p.length).length,
    outsideCity: (out.cityPerParcel || []).filter((p) => p && !p.length).length,
  } : {
    tested: probe.tested, total: probe.total, method: "points",
    sampled: probe.sampled, truncated: probe.truncated, areaShare: probe.areaShare,
    // NEW-1a — HOW MANY of the tested parcels each city holds. A straddle is not a yes/no; the
    // reader needs to know whether it is one lot of fourteen or thirteen.
    inCity: out.cityPerParcel ? out.cityPerParcel.filter((p) => p && p.length).length : null,
    outsideCity: out.cityPerParcel ? out.cityPerParcel.filter((p) => p && !p.length).length : null,
  };
  /* ⛔ NEW-1a — CITIES WHOSE ETJ THIS APP CANNOT SEE. A city that holds or touches the site and is
   * carried by NO routed ETJ source is reported as "ETJ not mapped", never folded into the silence
   * that means "no ETJ here". Those are opposite facts and they imply different floodplain rules. */
  out.etjUnmappedCities = uniq(out.city.filter((c) => etjCoverageFor(c, lat, lng) === "not-mapped"
    && !out.etj.some((e) => samePlace(e, c))));
  /* ⛔ NEW-1 (DFW ETJ) — the coverage verdict, and the one flag that keeps a silent miss from
   * reading as "unincorporated". It is set only when ETJ was ASKED (a caller that passes `roles`
   * without "etj" is not claiming anything), only when no ETJ polygon was hit (a hit is a positive
   * finding wherever it is), and — for a failed lookup — regardless of coverage: a fetch that
   * failed says nothing about the point at all. Outside the DFW zone it stays false. */
  /* ⛔ NEW-2 — A POINT IN AN SB 2038 RELEASE AREA IS NOT A PLAIN ETJ. The release layer's attributes are
   * unread, so it cannot say whether a release is effective; it can only say the city's own layer marks the
   * ground. The city's ETJ hit is therefore withheld from `out.etj` and reported as `etjReleased`. */
  out.etjReleased = out.etjReleased || [];
  out.etjUndetermined = out.etjUndetermined || [];
  if (out.etjReleased.length) out.etj = out.etj.filter((e) => !out.etjReleased.some((r) => samePlace(r, e)));
  const etjAsked = roles.includes("etj");
  const etjSrc = out.sources.find((x) => x && x.id === "etj");
  const etjFailed = !!etjSrc && etjSrc.state === "failed";
  out.etjCoverage = etjAsked ? etjPointCoverage(lat, lng, out.county) : { status: "n/a", reason: "etj not requested" };
  out.etjUnavailable = etjAsked && inDfwZone(lat, lng) && !out.etj.length
    && !out.etjUndetermined.length && !out.etjReleased.length   // a disputed strip / release area IS a finding
    && (out.cityContainment === "none" || out.cityContainment === "partial") // in a city's limits the ETJ question does not arise
    && (etjFailed || (out.etjSourceErrors || []).length > 0 || out.etjCoverage.status === "unavailable");
  // Back-compat boolean. It can only ever be TRUE on a positive containment answer — an unknown
  // reads false here, and callers that need to tell the two apart read `cityContainment`.
  out.unincorporated = out.cityContainment === "none";
  /* NEW-1 (Tennessee) — Davidson, Moore and Trousdale are consolidated city-county governments with NO unincorporated land: a point in
   * the county that no city polygon names (a hole in the published layer, or Moore County outside the Lynchburg town polygon) is still
   * inside the Metro government, never "unincorporated". Said as data so no consumer reads the silence as a finding. */
  if (out.state === "TN") {
    const cons = tennesseeConsolidatedFor(out.county);
    if (cons) { out.consolidated = cons; if (out.cityContainment === "none") out.unincorporated = false; }
  }
  /* NEW-1 (New Jersey + New York) — neither state has ANY unincorporated land, so "no municipality found" on a confirmed NJ / NY point
   * is a data gap (open water, a boundary seam), never "unincorporated". Said as its own flag so nothing reads silence as a finding. */
  if ((out.state === "NJ" || out.state === "NY") && out.cityContainment === "none") { out.unincorporated = false; out.noMunicipality = true; }
  /* NEW-1 (Ohio) — unincorporated Ohio ground is a TOWNSHIP, and the township layer tiles the state: a confirmed Ohio point no layer names is a data gap
   * (open water, a seam), never "unincorporated". */
  if (out.state === "OH" && out.cityContainment === "none") { out.unincorporated = false; out.noMunicipality = true; }
  // Cities the ring touches that hold NO part of the site — the footnote set, never the headline.
  const held = [...(out.cityAll || []), ...out.citySome];
  out.edgeOnlyCities = out.cityAll === null ? [] : out.city.filter((c) => !held.some((k) => samePlace(k, c)));
  /* `out.straddle` stays the RING fact — "this boundary touches more than one jurisdiction" — which
   * is a different and equally legitimate question from the badge's "more than one jurisdiction
   * GOVERNS here". Do not merge them: the badge already demotes a frontage sliver to a qualifier
   * (B793), and consumers of this field want the geometric answer. NEW-1 only adds the split case,
   * where the site genuinely lies in a city AND outside it. */
  out.straddle = out.city.length > 1 || out.county.length > 1 || out.isd.length > 1
    || out.cityContainment === "partial";
  return out;
}

/* ═══ B209506 — ONE CANONICAL FORM FOR A PLACE NAME ═══════════════════════════════════════════
 *
 * The sources disagree about case and prefix, and every module downstream invented its own compare:
 *   • H-GAC's ETJ layer publishes `CITY = "HOUSTON"` (all caps)
 *   • TxGIO's city-limits layer publishes title case ("Houston")
 *   • `formatJurisdictionBadge` deduped with `etjs.filter((e) => !cities.includes(e))` — a
 *     case-SENSITIVE compare, so a site inside Houston's limits AND its ETJ rendered
 *     "City of Houston / City of Houston · ETJ"
 *   • `floodAdministrator.js` separately lowercases via its own `cityKey`
 *
 * Three private notions of "same place" is two too many. `placeKey` is the one comparison form
 * (lowercased, "City of " stripped, punctuation and inner whitespace collapsed) and `samePlace` is
 * the one predicate. DISPLAY strings are deliberately left alone — the H-GAC row already
 * title-cases via `titleCaseName`, and rewriting a source's display name is a different decision
 * from making two names compare equal. Pure. */
export const placeKey = (name) =>
  String(name == null ? "" : name)
    .trim().toLowerCase()
    .replace(/^(the\s+)?(city|town|village)\s+of\s+/, "")
    .replace(/[.,']/g, "")
    .replace(/\s+/g, " ")
    .trim();

export const samePlace = (a, b) => placeKey(a) === placeKey(b) && placeKey(a) !== "";

/* B763 — compact jurisdiction badge for the ACTIVE parcel/site. Turns an
 * `identifyJurisdiction` result into ONE screening line a developer reads without toggling any
 * boundary layer.
 *
 * ⛔ NEW-1 (B367296) — THE STRINGS THEMSELVES LIVE IN `jurisdictionLabel.js`, WHICH IS THE ONE
 * CANONICAL FORMATTER. Read that module's header before touching any wording here: it owns the
 * four shapes, the three-level separator grammar (`·` governing slots · `+` co-equal peers ·
 * `—` the non-governing tail), and the rule that once an ETJ is named "Unincorporated" is implied
 * and is not printed. THIS function's job is the DERIVATION — turning the identify result into the
 * structured model that formatter consumes. Keeping those apart is what stopped the old code from
 * joining "Houston governs platting here" and "Katy is next door" with the same slash.
 *
 * Everything about the MODEL is unchanged: an ETJ site is still `cityContainment: "none"` and
 * still `unincorporated: true`, because in Texas an ETJ IS unincorporated land. Only the label
 * stopped saying both. Once B764 lands, an ISD name appends via `opts.isd`.
 * Pure → unit-tested; null when there's nothing to show. */
export function formatJurisdictionBadge(j, opts = {}) {
  if (!j) return null;
  // NEW-1 (Georgia) — the point sat in the Georgia routing envelope but in no Georgia county (SC / AL / FL
  // ground): there is no Georgia jurisdiction to name, and guessing "Unincorporated" would be a fabrication.
  if (j.notInGeorgia && !j.state) return null; // NEW-1 (Tennessee) — a Tennessee point inside Georgia's box sets notInGeorgia AND state TN; it must keep its Tennessee answer
  if (j.notInTennessee && !j.state) return null; // NEW-1 (Tennessee) — the same, for KY / VA / NC / AL / MS / AR / MO ground inside the routing box (a GA point in the overlap sets notInTennessee and state GA — it keeps its Georgia answer)
  if (j.notInMississippi && !j.state) return null; // NEW-1 (DeSoto MS) — the Tennessee line: a point the county layer does not hold is nothing to show here
  if (j.notInCalifornia) return null; // NEW-1 (California) — the same, for NV / OR / AZ / Baja ground inside the routing box
  if (j.notInOhio) return null; // NEW-1 (Ohio) — KY / IN / WV / PA / MI ground inside the Ohio routing box
  if (j.notInNjNy) return null; // NEW-1 (New Jersey + New York) — the same, for PA / DE / CT / MA / VT ground inside a routing outline
  const cities = uniq((j.city || []).filter((v) => v != null && v !== "").map(String));
  // B209506 — dedupe an ETJ against the city limits by PLACE, not by string. "HOUSTON" from H-GAC and
  // "Houston" from TxGIO are the same city, and a case-sensitive compare rendered both.
  const etjsRaw = uniq((j.etj || []).filter((v) => v != null && v !== "").map(String));
  const counties = uniq((j.county || []).filter((v) => v != null && v !== "").map(String));
  // B793 — with a POSITIVE centroid answer, a ring-hit city the centroid is not inside is
  // a frontage sliver: it demotes to the tail with an "edge only" qualifier so the badge
  // leads with the dominant jurisdiction. No centroid data (outage) → no demotion claims.
  const centroid = Array.isArray(j.cityCentroid) ? j.cityCentroid : null;
  /* ⛔ NEW-1 — WHETHER THIS RESULT CAN SPEAK TO CONTAINMENT AT ALL, asked before anything is read
   * from it. A result that CARRIES containment metadata and reports `null` is saying "we could not
   * find out"; a bare legacy object (`{city:[…]}` from an older caller or a hand-written fixture)
   * is saying nothing at all, and the pre-B793 reading of its city list still applies. Collapsing
   * those two is how the Goose Creek pill came to read a flat "City of Baytown · Harris County" on
   * land that is in no city: the centroid lookup had failed, and a failed lookup was being rendered
   * as a positive containment answer. */
  const hasContainmentMeta = ("cityCentroid" in j) || ("cityAll" in j) || Array.isArray(j.sources);
  const allCities = Array.isArray(j.cityAll) ? j.cityAll : (centroid === null ? null : centroid);
  const someCities = Array.isArray(j.citySome) ? j.citySome : [];
  const containmentUnknown = hasContainmentMeta && allCities === null;
  // Cities holding the WHOLE site lead. Cities holding PART of it are named but never lead alone.
  // With containment unknown NOTHING leads from the ring union — that is the defect above.
  const coreCities = containmentUnknown ? []
    : allCities === null ? cities
    : cities.filter((c) => allCities.some((k) => samePlace(k, c)));
  const partCities = containmentUnknown ? []
    : cities.filter((c) => someCities.some((k) => samePlace(k, c)) && !coreCities.some((k) => samePlace(k, c)));
  const edgeCities = containmentUnknown ? []
    : allCities === null ? []
    : cities.filter((c) => !coreCities.some((k) => samePlace(k, c)) && !partCities.some((k) => samePlace(k, c)));
  // Ring cities we cannot classify because containment is unknown: named as a TOUCH, never as the
  // site's jurisdiction (the owner's rule), and never silently dropped either.
  const touchCities = containmentUnknown ? cities : [];

  /* ⛔ NEW-2 — AN ETJ IS DEDUPED AGAINST THE CITY LIMITS THE SITE IS ACTUALLY IN, NEVER AGAINST THE
   * RING UNION. This dropped the governing fact on four of the owner's sites.
   *
   * The rule the dedupe exists for is real: a site inside Houston's limits should read "City of
   * Houston", not "City of Houston / City of Houston · ETJ". But it was filtering against `cities`
   * — every city the boundary so much as TOUCHES. At Kennedy Greens, JFK, Katz and Pinnacle a
   * Houston sliver clips the parcel edge while the site itself is unincorporated land inside the
   * Houston ETJ, so the sliver suppressed its own ETJ and the pill read "City of Houston · edge
   * only": a jurisdiction the tooltip calls "unlikely to govern" shown INSTEAD of the Ch. 19
   * authority that sets the finished-floor elevation. Suppress an ETJ only where the city limits
   * genuinely hold the site. */
  const inCityLimits = [...coreCities, ...partCities];
  const etjsAll = etjsRaw.filter((e) => !inCityLimits.some((c) => samePlace(c, e)));

  /* NEW-1a — the two pieces the split lead needs. `splitCount` is the share of the drawn site the
   * city actually holds, taken from the SAME per-parcel probe the split was derived from (so the
   * words and the number can never disagree); it is omitted when the probe did not record one.
   * `remainderLabel` names what the REST of the site is, and it is the fact that the first cut of
   * this got wrong by assuming. */
  const cov = j.cityCoverage || null;
  /* ⛔ NEW-2 — WHEN THERE IS AN AREA ANSWER, THE BADGE STATES IT, AND THE LOT COUNT GOES AWAY.
   * "6 of 14 lots" is a count of records, not a measure of land: at Goose Creek the lots inside
   * Baytown are the biggest one on the plan, so the count reads 43% where the land reads 31%. The
   * count survives ONLY as the fallback when no geometry could be measured, where it is at least
   * honestly a count. */
  const areas = j.cityAreas || null;
  const shareOfCity = (name) => {
    if (!areas) return null;
    const row = areas.rows.find((r) => r.class === CITY_LIMIT_CLASSES.full.id && samePlace(r.name, name));
    return row && row.share != null ? row.share : null;
  };
  const lotNote = cov && Number.isFinite(cov.inCity) && Number.isFinite(cov.tested) && cov.tested > 0
    ? ` (${cov.inCity} of ${cov.tested} lot${cov.tested === 1 ? "" : "s"})`
    : "";
  const splitCount = areas ? "" : lotNote;

  /* ⛔ B209506/B209507 — THE LEAD IS WHAT GOVERNS, AND SILENCE IS NEVER AN ANSWER.
   *
   * Two defects, one line of code. `parts` was built as coreCities → etjs → edgeCities and the badge
   * only fell back to "Unincorporated" when parts came out EMPTY. An edge-only sliver is a part, so
   * a genuinely unincorporated site was never called unincorporated as long as any city polygon
   * touched the parcel edge anywhere — the demoted sliver SUPPRESSED the true answer. At Bain that
   * printed "City of Katy · edge only · Fort Bend County": leading with a jurisdiction the badge's
   * own tooltip calls "unlikely to govern the site as a whole", while omitting the City of Houston
   * ETJ that actually reaches the site.
   *
   * And a role that FAILED to load rendered exactly like a role that returned nothing, because the
   * per-role state `identifyJurisdiction` already records in `j.sources` was never read here. For a
   * jurisdiction those are opposite facts — "no ETJ here" and "we could not check" imply DIFFERENT
   * floodplain rules — so collapsing them is how a wrong number reaches the reader as a settled one.
   * The ETJ source is measurably flaky (0 at three of six points in the owner's Houston sweep), so
   * this path is common, not rare.
   *
   * Order is now: GOVERNING (city limits, or Unincorporated) → ETJ → edge-only footnote, with any
   * role that could not be checked SAYING SO in its own slot. */
  const srcState = (role) => {
    const s = (j.sources || []).find((x) => x && x.id === role);
    return s ? s.state : null;
  };
  const cityState = srcState("city");
  const etjState = srcState("etj");
  const countyState = srcState("county");
  /* NEW-2 — a role is UNRESOLVED whenever we could not establish the fact the panel depends on, not
   * only when the source reported an error. The city role has TWO lookups behind it — the boundary
   * touch and the containment probe — and the second failing on its own leaves the badge unable to
   * say whether the site is in a city at all. That has to reach `assessAdministrator`, or the
   * floodplain rule settles on the county's laxer standard with nothing anywhere saying it guessed. */
  const unresolvedRoles = ["city", "etj", "county"].filter((r) => srcState(r) === "failed");
  if (containmentUnknown && !unresolvedRoles.includes("city")) unresolvedRoles.push("city");

  /* The governing slot. Containment decides it; a failed lookup admits it rather than guessing.
   *
   * ⚠ "couldn't check" is keyed on the source state REPORTING failure — never merely on a missing
   * centroid. A caller that hands us no `cityCentroid` and no `sources` (a bare point result, an
   * older caller, a fixture) is not telling us the lookup failed; it is telling us nothing, and the
   * pre-B793 reading of its city list still applies. Treating absent metadata as failure would have
   * printed "City limits · couldn't check" on every one of those, which is its own false alarm — the
   * same collapse in the opposite direction. */
  /* NEW-1a — WHAT THE REST OF A SPLIT SITE IS. Never assume "unincorporated": at Goose Creek the
   * other 8 of 14 lots are inside Baytown's own ETJ, and calling that unincorporated would drop the
   * city's floodplain standard from the comparison entirely. Order of truth: a named ETJ that
   * reaches the site · an ETJ we could not check · an ETJ nobody publishes for that city ·
   * genuinely unincorporated. */
  /* ⛔ AND THE DEDUPE THAT IS RIGHT FOR A WHOLE SITE IS WRONG FOR A SPLIT ONE. `etjsAll` drops an
   * ETJ whose city already holds the site — correct when the city holds ALL of it (you do not say
   * "City of Houston / City of Houston · ETJ"). On a SPLIT site the same city's ETJ is exactly what
   * governs the part its limits do NOT cover, so dropping it re-created the very silence this item
   * is about: Goose Creek read "part unincorporated" while all 8 of those lots sit in Baytown's own
   * ETJ. The remainder therefore reads the RAW ETJ names. */
  /* ⛔ NEW-1 — the remainder's own wording carries NO governing separator. It is one slot in the
   * governing chain, so an inner " · " would read as a second slot; a parenthetical does not. */
  const ownEtj = etjsRaw.find((e) => partCities.some((c) => samePlace(c, e)));
  const remainderLabel = j.state === "TN" && tennesseeConsolidatedFor(counties)
    ? `rest in ${tennesseeConsolidatedFor(counties).label}` // NEW-1 (Tennessee) — a consolidated county has no unincorporated land
    : (j.state === "NJ" || j.state === "NY" || j.state === "OH")
    ? "rest outside the mapped municipality" // NEW-1 — there is no ETJ and no unincorporated land here; the rest is another municipality, open water or off the map
    : ownEtj
    ? "rest in its ETJ"
    : etjsAll.length
    ? `rest in ${etjsAll[0]} ETJ`
    : etjState === "failed"
      ? "rest (couldn't check ETJ)"
      : (j.etjUnmappedCities || []).length
        ? `rest outside it (no ETJ published for City of ${j.etjUnmappedCities[0]})`
        : j.etjUnavailable
          ? "rest outside it (ETJ data unavailable)"   // NEW-1 (DFW) — never "unincorporated" off a silent miss
          : "rest unincorporated";

  /* ⛔ NEW-1a — the SPLIT site, and BOTH halves have to be named correctly.
   *
   * Goose Creek is the case that corrected this: 6 of its 14 tested lots are inside Baytown's
   * city limits and the other 8 are inside Baytown's ETJ — NOT ONE is plain unincorporated. The
   * first cut of this line said "part unincorporated" unconditionally, which was a guess about
   * the remainder dressed as a finding. The remainder is now described by what was actually
   * found out there: an ETJ if one reaches it, "unincorporated" only when nothing does, and an
   * honest "not checked" when the ETJ lookup could not answer.
   *
   * The COUNT rides the lead because "part in" is not actionable on its own — one lot of
   * fourteen and thirteen of fourteen are different sites, and the reader cannot tell them apart
   * from the word "part". (The lead itself is assembled by the formatter from the model below.) */

  // The ETJ slot. `unavailable` means there is genuinely no ETJ layer for this area — an honest
  // "not applicable", distinct from a failure, so it stays quiet.
  /* ⛔ NEW-1 (Concept A, 2026-10-28) — A CITY THAT HOLDS THE WHOLE SITE LEAVES NO ETJ. The dedupe above only removes the SAME city's
   * ETJ ("City of Houston" + "Houston ETJ"); a DIFFERENT city's ETJ polygon over ground inside the limits survived it, and the badge
   * read "City of Sugar Land · Houston ETJ". An ETJ lies outside every city's limits by definition (Local Gov't Code ch. 42), so when
   * the limits hold the whole site an ETJ name here is two published layers overlapping, and the limits win. What was withheld is
   * kept in `etjOverlap` so the tooltip can say so. A SPLIT site (`partCities`) is untouched: its other part is where an ETJ lives. */
  const etjOverlapNames = coreCities.length
    ? uniq([...etjsRaw, ...(j.etjCityOverlap || []).map((o) => o.name)].filter(Boolean).map(String)
        .filter((e) => !coreCities.some((c) => samePlace(c, e))))
    : [];
  const etjs = coreCities.length ? [] : etjsAll;
  // …and once a city is named as the ETJ, its edge sliver is not a second fact worth a slot.
  const edgeParts = edgeCities.filter((c) => !etjs.some((e) => samePlace(e, c)));
  const isds = uniq((j.isd || []).filter((v) => v != null && v !== "").map(String));

  /* ⛔ NEW-1 — THE STRUCTURED MODEL, AND THE HANDOFF. Everything above is DERIVATION (what the
   * agencies said and what it means); everything below the handoff is PRESENTATION, and it lives
   * in `jurisdictionLabel.js` so there is exactly one place that decides how a governing authority
   * and a next-door city are told apart. Nothing reads back out of the strings — the structured
   * fields are returned alongside them for that (NEW-2). */
  // NEW-2 — the share the split lead states, taken from the same measurement the split came from,
  // so the words and the number cannot disagree.
  const splitShare = partCities.length ? shareOfCity(partCities[0]) : null;
  /* NEW-1 (Georgia, California) — "GA" | "CA" on a point-in-polygon-confirmed site, else null. The field names
   * (`gaState`, `gaNote`) predate California and are kept: they are consumed by the badge component and tests. */
  const gaState = (["GA", "CA", "TN", "MS", "NJ", "NY", "OH"].includes(j.state) || (j.tiger && isTigerState(j.state))) ? j.state : null; // NEW-1 — NJ / NY / TN ride the same state-aware label model
  const gaConsolidated = gaState === "GA" ? georgiaConsolidatedFor(counties, coreCities)
    : gaState === "CA" ? californiaConsolidatedFor(counties, coreCities)
    : gaState === "TN" ? tennesseeConsolidatedFor(counties) : null; // NJ / NY: no consolidated city-county
  const label = formatJurisdictionLabel({
    state: gaState,
    tiger: !!j.tiger,
    consolidated: gaConsolidated,
    governingCities: coreCities,
    partialCities: partCities,
    splitClass: partCities.length ? CITY_LIMIT_CLASSES.full.id : null,
    limitedAreas: j.cityLimitedAreas || [],
    splitNote: splitShare != null ? ` ${Math.round(splitShare * 100)}% by area` : splitCount,
    remainderLabel,
    etjCities: etjs,
    counties,
    isds,
    isdOverride: opts.isd || null,
    adjacentCities: edgeParts,
    unclassifiedCities: touchCities,
    cityUnresolved: containmentUnknown || cityState === "failed",
    etjUnresolved: etjState === "failed",
    // NEW-1 (DFW) — "no city, and the ETJ data cannot speak to this point". Keeps the lead from
    // saying "Unincorporated", which would be a positive finding nothing established.
    etjUnavailable: !!j.etjUnavailable && !etjs.length,
    etjUndetermined: (j.etjUndetermined || []).length > 0,
    etjReleased: j.etjReleased || [],
    countyUnresolved: countyState === "failed",
  });
  const { text, jur, county, isd, tail, shape } = label;
  // B793 — a mere edge-only sliver is qualified in-line, not flagged: the ⚑ straddle mark
  // stays for real multi-jurisdiction membership (2+ core cities, counties, or ISDs — or
  // 2+ cities with no centroid answer to arbitrate).
  /* NEW-1 (New York) — a village INSIDE a town is the normal nested answer, not a straddle: two municipalities of the SAME type
   * (two villages, two towns) are. Texas keeps its rule exactly. */
  const multiCore = (j.state === "NJ" || j.state === "NY")
    ? Object.values(coreCities.reduce((m, c) => { const t = municipalType(c) || "?"; m[t] = (m[t] || 0) + 1; return m; }, {})).some((n) => n > 1)
    : coreCities.length > 1;
  /* NEW-1 (owner 2026-11-05) — a site that crosses (or merely touches) a limits / ETJ LINE is flagged, so the chip can never name one jurisdiction for a split tract. */
  const lineFlags = limitLineFlags({
    partialCities: partCities, coreCities, edgeCities: edgeParts, etjRows: j.etjAreas || [], etjEdge: j.etjEdge || [],
    cityShareOf: (n) => shareOfCity(n),
  });
  const straddle = counties.length > 1 || isds.length > 1 || multiCore
    // NEW-1 — a genuinely SPLIT site is the straddle this mark was made for.
    || partCities.length > 0
    || lineFlags.some((f) => f.kind === "crosses")
    || (allCities === null && !containmentUnknown && cities.length > 1);
  return {
    text, jur, county, isd, straddle,
    // NEW-1 (2026-11-05) — the limits / ETJ lines this site crosses or touches, as data + one plain sentence each (the chip's ⚑ tooltip).
    limitLines: lineFlags, limitLineNote: limitLineNote(lineFlags),
    // NEW-1 — the non-governing tail as its own field, and WHICH of the six shapes this is. A
    // consumer that wants one of them never has to take the label apart to get it.
    tail, shape,
    // NEW-1 (Georgia) — "GA" on a confirmed Georgia site, plus the consolidated city-county it sits in
    // (or null) and the one tooltip note that says the county governs (no ETJ exists there).
    state: gaState, tiger: !!j.tiger, consolidated: gaConsolidated,
    gaNote: j.tiger && gaState ? TIGER_GOVERNS_NOTE : gaState === "NJ" ? NJ_MUNICIPAL_NOTE : gaState === "NY" ? NY_MUNICIPAL_NOTE : gaState === "OH" ? OH_GOVERNS_NOTE
      : gaState === "TN" ? [!coreCities.length && !partCities.length && !gaConsolidated ? TN_COUNTY_GOVERNS_NOTE : "", // only where the county IS the local government — on a city site it is noise
        gaConsolidated ? TN_CONSOLIDATED_NOTE : "", shelbyUdcApplies(counties, coreCities) ? SHELBY_UDC_NOTE : "",
        `City limits are the State of Tennessee's layer, last edited ${GIS_SOURCES.cityTn.dataLastEdited}; annexations since then are not shown — verify with the city.`].filter(Boolean).join(" ")
      : gaState ? [gaState === "CA" ? CA_COUNTY_GOVERNS_NOTE : GA_COUNTY_GOVERNS_NOTE, gaConsolidated ? (gaState === "CA" ? CA_CONSOLIDATED_NOTE : GA_CONSOLIDATED_NOTE) : ""].filter(Boolean).join(" ") : null,
    /* NEW-2 (B371361) — the label's SLOTS, in reading order, so a consumer that has to SHORTEN the
     * line (the header pill at a laptop width) drops whole facts instead of cutting a sentence
     * mid-word. It is the same principle as the two fields above: nothing reads back out of the
     * strings. `formatJurisdictionLabel` already builds this array — it is passed through rather
     * than re-split, because a re-split is exactly the parse `governingCities` exists to retire. */
    parts: label.slots,
    /* ⛔ NEW-2 — THE CITY THAT GOVERNS, AS DATA. `SitePlanner.jsx` used to recover this by parsing
     * `jur`, and that parse fed the floodplain administrator's `cityLabel` — the signal deciding
     * whether a city's ordinance is even a candidate for the finished-floor elevation. See
     * `jurisdictionLabel.governingCityOf`. */
    governingCities: coreCities,
    edgeOnlyCities: edgeCities,
    // NEW-1 — cities holding PART of the site, and ring cities left unclassified by a failed lookup.
    partialCities: partCities,
    touchesCities: touchCities,
    // NEW-1a — the split, in numbers, and the cities whose ETJ nobody publishes.
    cityCoverage: cov,
    /* NEW-1/NEW-2 — the measured answer, as data: every city × class with its AREA share, the
     * limited-purpose / strip areas as their own list, and WHICH instrument answered. A consumer
     * that needs "how much of this site is in Baytown" reads `cityAreas`; nothing takes the
     * percentage back out of the string. */
    cityAreas: areas,
    cityLimitedAreas: j.cityLimitedAreas || [],
    cityShareMethod: j.cityShareMethod || null,
    citySharePct: splitShare != null ? splitShare : (coreCities.length ? shareOfCity(coreCities[0]) : null),
    etjUnmappedCities: j.etjUnmappedCities || [],
    /* NEW-1 — ETJ the publishers' layers claim over ground the city limits hold. Never governing; carried so the tooltip can disclose it. */
    etjOverlap: etjOverlapNames,
    /* TEXAS CITY BACKUP — when the Census answered because TxGIO did not, the model says so (data + one plain sentence for the badge tooltip). */
    cityBackup: j.cityBackup && !j.cityBackup.failed ? j.cityBackup : null,
    cityBackupNote: j.cityBackup && !j.cityBackup.failed ? j.cityBackup.caveat : null,
    etjOverlapNote: etjOverlapNames.length
      ? `${etjOverlapNames.map((n) => `${n}'s ETJ layer`).join(" and ")} also covers part of this ground, but it lies inside ${coreCities.map((c) => `City of ${c}`).join(" + ")}'s limits. An ETJ is outside city limits by definition, so the limits govern.`
      : null,
    // NEW-1 (DFW) — carried as data so a consumer never parses the label for it.
    etjUnavailable: !!j.etjUnavailable && !etjs.length,
    etjCoverage: j.etjCoverage || null,
    // NEW-2 — the disputed strips (with their CLAIMANTS as claims, never as an answer) and the release areas.
    etjUndetermined: j.etjUndetermined || [],
    etjReleased: j.etjReleased || [],
    // B209507 — what the badge could NOT establish, carried explicitly so a consumer (the floodplain
    // administrator especially) can refuse to settle rather than reading silence as absence.
    unresolvedRoles,
    unresolved: unresolvedRoles.length > 0,
    cityContainment: j.cityContainment
      || (containmentUnknown ? "unknown" : coreCities.length ? "in" : partCities.length ? "partial" : centroid === null ? "unknown" : "none"),
    /* ⛔ NEW-3 — ON A SPLIT SITE THE CITY'S OWN ETJ IS STILL A GOVERNING FACT, AND IT WAS BEING
     * DROPPED FROM THE DATA WHILE THE TEXT KEPT SAYING IT.
     *
     * `etjs` is deduped against the city limits that hold the site (B276754), which is right for a
     * WHOLE-site answer — you do not print "City of Houston · Houston ETJ". On a SPLIT it removed
     * the ETJ that governs the part the limits do NOT cover: the label still said "rest in its ETJ"
     * (from `remainderLabel`), but `etjLabels` came back EMPTY, and `SitePlanner` reads exactly that
     * field to hand `etjLabel` to the floodplain administrator. So on every split site the city's
     * ETJ ordinance silently stopped being a candidate — at JFK that is City of Houston Ch. 19
     * (500-yr WSE + 2 ft), commonly 1–2 ft above the county rule that then won by default. Found by
     * the portfolio sweep, which flagged the badge for naming an ETJ nowhere in its own data. */
    etjLabels: partCities.length
      ? uniq([...etjs, ...etjsRaw.filter((e) => partCities.some((c) => samePlace(c, e)))])
      : etjs,
  };
}

// Configured CAD county keys (those with a wired parcel service) — maps a TxDOT
// county name back onto the app's routing keys for the B36(a) label correction.
const COUNTY_NAME_TO_KEY = { harris: "harris", "fort bend": "fortbend", chambers: "chambers" };

/* NEW-5 — the Colorado name→key map. SEPARATE from the Texas one on purpose: both states have a
 * Jefferson County and an El Paso County, so one merged map would silently mis-key them. The
 * routed source tells us which state answered, so the right map is never in doubt. */
const CO_COUNTY_NAME_TO_KEY = {
  adams: "co_adams", denver: "co_denver", arapahoe: "co_arapahoe", larimer: "co_larimer",
  weld: "co_weld", jefferson: "co_jefferson", "el paso": "co_elpaso", boulder: "co_boulder",
  broomfield: "co_broomfield",
};

/* The true county at a point, via the verified TxDOT county-boundary layer (cached).
 * Returns { name, key } — `key` is the app's configured CAD key when recognized,
 * else null (county known but not a wired CAD). This is the point-in-county
 * primitive B13-pt1 / B36(a) were waiting on: a parcel that the statewide TxGIO
 * fallback labelled "Chambers" can be checked and relabelled to its real county.
 * (Deliberately NOT used to REPLACE the bbox routing pre-filter — the existing
 * parallel "query candidates, answerer wins" identify is faster + more resilient
 * than a blocking county lookup; this only corrects a label after the fact.) */
export async function countyAtPoint(lng, lat, opts = {}) {
  // NEW-5 — the same region routing the identify uses, so a Colorado point is answered by
  // Colorado's boundary layer. Outside Colorado this is the exact TxDOT source it always was.
  const srcList = countySourcesForPoint(lat, lng);
  const src = srcList[0];
  const isCo = src === JURISDICTION_SOURCES.countyCo;
  const isGa = src === JURISDICTION_SOURCES.countyGa; // NEW-1 (Georgia)
  const isCa = src === JURISDICTION_SOURCES.countyCa; // NEW-1 (California)
  /* NEW-1 (New Jersey + New York) — the two outlines overlap on the Hudson, so a point there has TWO candidate sources; ask
   * them in turn and let the one that names a county decide the state. */
  /* Census fallback — the Census county answers for every state with no state layer; never the Texas branch at the bottom. */
  if (src === JURISDICTION_SOURCES.countyUs) {
    const ust = tigerStateFor(lat, lng);
    const ur = await identifySource(src, { lng, lat }, opts).fresh;
    const uf = ur.items.map((it) => normalizeFeature(src, it.attrs)).find((x) => x.name);
    if (uf) return { name: String(uf.name), key: null, fips: uf.fips ? String(uf.fips) : null, state: ust, ageMs: ur.ageMs, ts: ur.ts };
    return { name: null, key: null, fips: null, state: ust, ageMs: ur.ageMs, error: ur.error ? humanize(ur.error) : null };
  }
  /* NEW-1 (Ohio) — the State of Ohio's county layer answers, else the offline floor; never the Texas branch at the bottom. */
  if (src === JURISDICTION_SOURCES.countyOh) {
    const orr = await identifySource(src, { lng, lat }, opts).fresh;
    const of = orr.items.map((it) => normalizeFeature(src, it.attrs)).find((x) => x.name);
    if (of) return { name: String(of.name), key: null, fips: of.fips ? String(of.fips) : null, state: "OH", ageMs: orr.ageMs, ts: orr.ts };
    const ooff = resolveCounty(lat, lng);
    if (ooff && ooff.status === "ok" && ooff.state === "OH") return { name: ooff.name, key: null, fips: ooff.fips || null, state: "OH", source: "offline-geometry", nearEdge: !!ooff.nearEdge, ageMs: orr.ageMs, error: orr.error ? humanize(orr.error) : null };
    return { name: null, key: null, fips: null, state: null, ageMs: orr.ageMs, error: orr.error ? humanize(orr.error) : null };
  }
  const njny = srcList.filter((x) => x === JURISDICTION_SOURCES.countyNj || x === JURISDICTION_SOURCES.countyNy);
  if (njny.length) {
    for (const nsrc of njny) {
      const nr = await identifySource(nsrc, { lng, lat }, opts).fresh;
      const f = nr.items.map((it) => normalizeFeature(nsrc, it.attrs)).find((x) => x.name);
      if (f) return { name: String(f.name), key: null, fips: f.fips ? String(f.fips) : null, state: nsrc === JURISDICTION_SOURCES.countyNj ? "NJ" : "NY", ageMs: nr.ageMs, ts: nr.ts };
    }
    // Neither layer named a county: fall through to the offline floor below (which never invents a Texas key for another state).
  }
  /* NEW-1 (Tennessee) — Tennessee's box overlaps Georgia's, so a point there has TWO candidate sources: ask them in turn (Tennessee
   * first) and let the one that names a county decide the state. Neither naming one falls through to the offline floor below. */
  if (srcList.includes(JURISDICTION_SOURCES.countyTn) || srcList.includes(JURISDICTION_SOURCES.countyMs)) {
    for (const tsrc of srcList) {
      const tr = await identifySource(tsrc, { lng, lat }, opts).fresh;
      const f = tr.items.map((it) => normalizeFeature(tsrc, it.attrs)).find((x) => x.name);
      if (f) return { name: String(f.name), key: null, fips: f.fips ? String(f.fips) : null, state: tsrc === JURISDICTION_SOURCES.countyMs ? "MS" : tsrc === JURISDICTION_SOURCES.countyTn ? "TN" : "GA", ageMs: tr.ageMs, ts: tr.ts };
    }
  }
  /* ⛔ B1551618 (2026-09-11) — a point outside both TX and CO now has NO live source at all
   * (`countySourcesForPoint` returns `[]`), which used to mean this fired the live TxDOT query
   * anyway (it always returned features: [] for an out-of-state point, wasting a request to an
   * unrelated state's service before falling to the offline floor below). Skipping the live call
   * entirely when there is nothing to ask is both the fix (no more wrong-state network request —
   * the Las Vegas / Texas_County_Boundaries defect) and strictly faster for every non-TX/CO site. */
  const r = src ? await identifySource(src, { lng, lat }, opts).fresh : { items: [], ageMs: null, error: null };
  const feat = src ? r.items.map((it) => normalizeFeature(src, it.attrs)).find((f) => f.name) || null : null;
  if (!feat) {
    /* B209502 — THE OFFLINE FLOOR. The live boundary layer is still the authority, but when it
     * cannot answer this used to return a bare null, and null is where the caller falls back to
     * a default — which in this app has always meant Harris. A county whose GIS is unreachable
     * getting Harris County's drainage authority and detention criteria is the same wrong-but-
     * plausible answer as Pearland's, arrived at from the other direction.
     *
     * The bundled polygons answer with no network at all, so an outage now degrades to the right
     * county rather than to a default one. It is reported as its own `source: "offline-geometry"`
     * (never silently passed off as a live identify) and carries `nearEdge` so a caller near a
     * county line knows the answer is the simplified geometry's, not the state's. */
    const off = resolveCounty(lat, lng);
    if (off && off.status === "ok") {
      /* NEW-1 (adversarial review, 2026-09-08) — the name→key map is chosen by the ANSWER'S OWN
       * state, and a state we have no registry for gets NO key rather than the Texas one. The
       * offline floor is backed by a NATIONAL roster (3,144 counties, 51 states), so `!== "CO"`
       * silently meant "look it up in Texas" for every one of the other 49 — the same
       * name-without-a-state defect that let a Montgomery County PA comp read as Texas. A null key
       * here is honest: outside TX/CO there is no configured county to route to. */
      const offMap = off.state === "CO" ? CO_COUNTY_NAME_TO_KEY : off.state === "TX" ? COUNTY_NAME_TO_KEY : null;
      return {
        name: off.name, key: offMap ? offMap[off.name.toLowerCase()] || null : null,
        fips: off.fips || null, state: off.state,
        source: "offline-geometry", nearEdge: !!off.nearEdge,
        ageMs: r.ageMs, error: r.error ? humanize(r.error) : null,
      };
    }
    // B1551618 — `state` used to be a binary isCo?"CO":"TX", which mislabeled every point outside
    // both TX and CO (and whose offline geometry ALSO couldn't answer, e.g. mid-load) as Texas.
    return { name: null, key: null, fips: null, state: isCo ? "CO" : isGa ? "GA" : isCa ? "CA" : njny.length ? null : src ? "TX" : null, ageMs: r.ageMs, error: r.error ? humanize(r.error) : null };
  }
  // B792 — fips rides along (48157 = Fort Bend, …) so persistence-side callers can
  // cross-check parcel attributes against the boundary answer. (Colorado's GEOID20 is the
  // same 5-digit state+county FIPS, so the field means the same thing on both sources.)
  // NEW-1 (Georgia) — Georgia county keys are `ga_<slug>`; unwired counties get no key (never a Texas one).
  const nameMap = isCo ? CO_COUNTY_NAME_TO_KEY : (isGa || isCa) ? {} : COUNTY_NAME_TO_KEY; // NEW-1 — GA / CA county keys: none wired, never a Texas one
  return {
    name: String(feat.name),
    key: nameMap[String(feat.name).toLowerCase()] || null,
    fips: feat.fips ? String(feat.fips) : null,
    state: isCo ? "CO" : isGa ? "GA" : isCa ? "CA" : "TX",
    ageMs: r.ageMs, ts: r.ts,
  };
}

// ---------------------------------------------------------------------------
// B94 — road maintenance authority. Two modes:
//   • click (lng,lat)      → the NEAREST segment within tolerance.
//   • parcel frontage (ring)→ EVERY distinct road fronting the parcel (a lot can
//     front a state highway + a county road + a city street, each a different
//     permitting desk).
// A site usually fronts SEVERAL roads, and each can have a different maintainer, so
// the result is a per-road list: multiple inventory segments of the SAME road merge
// into one row (no "Greens Rd" listed three times), ordered by frontage length
// (longest abutment first), tie-broken by road class (arterial before local). Each
// row carries name + route + authority + class. Returns { roads[], nearest|null,
// authorities[] (distinct labels), ... } — or an honest empty/unknown when nothing
// mapped is within tolerance (never a guess; the honest-unknown rule applies per road).
// ---------------------------------------------------------------------------
/* NEW-1 (Tennessee) — TDOT's functional-class text → the FHWA number the per-road list already decodes (1 Interstate … 7 Local),
 * so a Tennessee road sorts and labels exactly like a Texas one. Unrecognised text stays null (no class is better than a wrong one). */
export function tnFuncClassNumber(text) {
  const t = String(text == null ? "" : text).toLowerCase();
  if (!t) return null;
  if (/interstate/.test(t)) return 1;
  if (/freeway|expressway/.test(t)) return 2;
  if (/principal arterial/.test(t)) return 3;
  if (/minor arterial/.test(t)) return 4;
  if (/minor collector/.test(t)) return 6;
  if (/collector/.test(t)) return 5;
  if (/local/.test(t)) return 7;
  return null;
}
/* A TDOT road name, tidied: the inventory writes "CULVERT ST." with a trailing period (and a doubled one on a few). Display only. */
const tnRoadName = (n) => {
  const raw = n && n.name != null ? String(n.name).trim().replace(/\.+$/g, "").replace(/\s+/g, " ") : "";
  return raw ? titleCase(raw).replace(/\bSr(\s*\d+)/g, "SR$1").replace(/\bUs(\s*\d+)/g, "US$1") : null;
};

export async function identifyRoadAuthority(lng, lat, opts = {}) {
  /* NEW-1 (Tennessee) — the road source follows the LOCATION: a point inside the Tennessee outline reads TDOT's Road Segment inventory,
   * everything else the TxDOT one it always did (callers already refuse to ask the TxDOT row off Texas ground). */
  const tnRoad = opts.roadSource ? opts.roadSource === JURISDICTION_SOURCES.roadTn : inTennesseeOutline(lat, lng);
  const src = opts.roadSource || (tnRoad ? JURISDICTION_SOURCES.roadTn : JURISDICTION_SOURCES.road);
  const ring = opts.ring && opts.ring.length >= 3 ? opts.ring : null;
  opts.onStatus && opts.onStatus("road", "loading");
  const q = identifySource(src, ring ? { ring } : { lng, lat }, opts);
  const r = await q.fresh;
  // Normalize each segment → its name + authority + frontage length. Point mode also
  // measures distance to the click (nearest wins); frontage mode measures abutment length.
  const rows = r.items.map((it) => {
    const n = normalizeFeature(src, it.attrs);
    return {
      route: n.route, name: tnRoad ? tnRoadName(n) : roadDisplayName(n), system: n.system, funcClass: tnRoad ? tnFuncClassNumber(n.funcClass) : n.funcClass,
      authority: tnRoad ? tnRoadAuthority(n.authority, n.system) : roadAuthority(n.authority, n.system),
      distMeters: ring ? null : Math.round(polylineDistMeters(it.geometry, lng, lat)),
      lengthM: polylineLengthMeters(it.geometry, lat),
    };
  });
  if (!ring) rows.sort((a, b) => (a.distMeters ?? Infinity) - (b.distMeters ?? Infinity));
  // Merge segments of the SAME road into one row. Key = the road's name when known (so
  // a multi-segment "Greens Rd" collapses to one), else its route id. When a segment has
  // NEITHER (rare — both STE_NAM/HWY/TOLL and RIA_RTE_ID absent), it keys per-segment
  // (seg:<idx>) so two physically distinct unnamed roads sharing a maintainer stay
  // SEPARATE rows rather than collapsing into one (which would undercount fronting roads).
  // Frontage length sums across merged segments; the highest road class (lowest F_SYSTEM)
  // wins; name/route/authority follow the LONGEST contributing segment (strict > so a
  // later equal/zero-length segment never displaces the first — the nearest, in point mode).
  const byKey = new Map();
  rows.forEach((row, idx) => {
    const key = (row.name && row.name.toLowerCase()) || row.route || ("seg:" + idx);
    const cur = byKey.get(key);
    if (!cur) { byKey.set(key, { ...row, _maxSeg: row.lengthM }); return; }
    cur.lengthM += row.lengthM;
    if (row.funcClass != null && (cur.funcClass == null || Number(row.funcClass) < Number(cur.funcClass))) cur.funcClass = row.funcClass;
    if (row.lengthM > (cur._maxSeg || 0)) { cur._maxSeg = row.lengthM; cur.authority = row.authority; if (row.route != null) cur.route = row.route; if (row.name) cur.name = row.name; }
    if (row.distMeters != null && (cur.distMeters == null || row.distMeters < cur.distMeters)) cur.distMeters = row.distMeters;
  });
  const roads = Array.from(byKey.values()).map((x) => { delete x._maxSeg; return x; });
  // Frontage mode: order by abutment length desc, then by road class (arterial before local).
  if (ring) roads.sort((a, b) => (b.lengthM - a.lengthM) || ((Number(a.funcClass) || 99) - (Number(b.funcClass) || 99)));
  const nearest = !ring && roads.length ? roads[0] : null;
  const authorities = uniq(roads.map((x) => x.authority.label));
  const state = roads.length ? "loaded" : r.error ? "failed" : "empty";
  opts.onStatus && opts.onStatus("road", state, r.error ? humanize(r.error) : null, { ts: r.ts, stale: q.stale });
  return {
    roads, nearest, authorities, ageMs: r.ageMs, ts: r.ts, tolMeters: src.tolMeters, sourceName: src.sourceName,
    error: r.error ? humanize(r.error) : null,
    note: roads.length ? src.note : r.error ? humanize(r.error) : `No roads matched within ${src.tolMeters} m — screening only.`,
  };
}
