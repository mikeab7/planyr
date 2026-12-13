/* County parcel data sources.
 *
 * Each entry points at a public Esri ArcGIS REST endpoint. You can give either:
 *   - layerUrl:   a specific feature layer (".../MapServer/0" or ".../FeatureServer/3")
 *   - serviceUrl: a service root (".../MapServer" or ".../FeatureServer"); the app
 *                 fetches its layer list and auto-picks the parcels (polygon) layer.
 *
 * idField / addrField are *hints*. At query time the app reads the layer's live
 * field list and auto-detects the account and address fields, falling back to
 * these only if detection comes up empty. So if a county renames a field, the
 * lookup keeps working without a code change. Anything here is also editable in
 * the UI (the "Service / layer URL" box) so you can paste a corrected endpoint.
 *
 * Endpoints found from each district's public GIS (verify in-browser — county
 * servers move occasionally):
 *   Harris   — HCAD Parcels layer 0 on the Harris County GIS server
 *   Fort Bend— FBCAD parcels served from Esri's ArcGIS Online cloud (reliable +
 *              CORS-open), NOT FBCAD's chronically-down self-hosted gis.fbcad.org
 *   Chambers — CCAD's OWN live public MapServer (ChambersCADPublic, Pandai-hosted,
 *              /query enabled, no token). This is the SAME service the CCAD website's
 *              map draws, so Planyr's parcels match what an owner sees on the CAD site —
 *              the statewide TxGIO harvest lagged it (B787). TxGIO stays the outage
 *              fallback (statewideFallbackFor), never the primary.
 *   Waller   — no public CAD of its own → rides the statewide TxGIO layer scoped to Waller.
 */

// NAD83 / Texas South Central (US survey feet) — the State Plane zone covering
// Harris, Fort Bend and Chambers. Requesting geometry in this SR means returned
// x/y are already in feet, so on-screen distances are true (no Web-Mercator stretch).
import { siteState } from "./siteRegion.js";
import { situsKey } from "./appraisal.js";
/* B209502 — the point-in-polygon county answer. Pure + synchronous once its asset is resident;
 * every query before that returns a `pending` verdict, so nothing here ever trades a rectangle's
 * guess for a real answer. See countyPolygons.js for why the geometry is bundled rather than
 * fetched on demand. */
import { resolveCounty, loadCountyPolygons, countyPolygonsReady, countyRoster, countiesNearPoint } from "./countyPolygons.js";
/* NEW-4 — county ROUTING KEYS are normalised at the map itself, not at each call site.
 * See shared/gis/countyKeys.js for why (a raw `MAP[county]` missed the two production rows
 * spelled "Harris", silently). */
import { byCountyKey, countyKeySet, normCountyKey, countyNameSlug } from "../../../shared/gis/countyKeys.js";
import { parcelGapNotice } from "./parcelGaps.js";
import { METRO_POINT_WHERE } from "./davidsonParcel.js"; // NEW-2 (Metro Nashville out-of-county placeholder lots)
/* CITY-SCOPED SOURCES (B1583296) — a point-in-city-polygon check that runs BEFORE the nationwide
 * county geometry. See cityScopes.js's own header for why this is a genuine resolution tier, not a
 * config line: a county whose only real parcel source covers just one city inside it cannot be
 * expressed at county granularity without silently misrouting every OTHER place in that county. */
import { cityScopeAnswer, CITY_SCOPE_COUNTIES } from "./cityScopes.js";
// Re-exported for the admin coverage map: it must reach this data THROUGH counties.js (already in its chunk) — a direct
// dynamic import of cityScopes.js from the admin chunk becomes its own shared chunk and breaches the Site-route allowlist.
export { CITY_SCOPE_COUNTIES };
import { PARCEL_VECTOR_MINZOOM } from "./parcelDisplayZoom.js";
import { NY_UNCOVERED } from "./nyUncovered.js"; // the 24 NY counties the statewide layer lacks (small eager file; nyParcels.js itself loads on demand)
/* BATCH K STAGE 2 (2026-11-23, B2671306) — the 19 per-state county tables (alabamaParcels.js … kyParcels.js) are NOT imported here any more: they load on
 * demand through parcelStateTables.js and merge into COUNTIES_RAW / COUNTIES_MAP_RAW via `registerParcelState` below. Until a state's rows have landed,
 * `countyIdentity` answers `pending` and a missed lookup kicks the load — see parcelStateTables.js for the contract ("not loaded yet" is never "no data"). */
import {
  LAZY_ROWS_AFTER_KEY, LAZY_ROW_ORDER, isLazyParcelState, lazyStateOfKey, kickParcelState, ensureParcelState, ensureParcelStatesForView, ensureParcelStatesForPoint, parcelStateLoaded,
  parcelTablesReadyForView, setParcelTableSink, onParcelTablesLoaded, parcelTablesVersion, ensureParcelStatesForKeys, loadAllParcelStates, lazyStatesForView,
} from "./parcelStateTables.js";

export { loadCountyPolygons, countyPolygonsReady };
export { onParcelTablesLoaded, parcelTablesVersion, ensureParcelStatesForKeys, loadAllParcelStates, ensureParcelStatesForView, parcelStateLoaded, isLazyParcelState };

export const FEET_WKID = 2278;

// The TxGIO (Texas statewide) parcel MapServer layer — one public, CORS-open layer
// covering all 254 counties. It is the UNIVERSAL outage fallback for every county: its
// own /query is disabled upstream (B627), so it renders as a server /export image and
// clicks route through /identify. Referenced by the `txgio_statewide` COUNTIES_MAP entry
// (the statewide display/click source, decoupled from Chambers in B787 when Chambers got
// its own CCAD source), by any county that has no CAD of its own (Waller), and by
// STATEWIDE_PARCEL_LAYER / statewideFallbackFor. One const so all references stay identical.
//
// ⛔ 2026-09-12→2026-09-15 INCIDENT, recorded so this URL is never swapped out again on the
// same mistaken reading. A same-day session (B1639584) repointed every one of the roles above
// (except Waller/text-search/image-only, see their own call sites) to a THIRD-PARTY AGOL mirror
// of this exact dataset, `services1.arcgis.com/.../2019_Texas_Parcels_StratMap/FeatureServer/0`,
// reasoning that a live signed-in check found this government host "wasn't returning usable
// parcels for the Dallas–Fort Worth counties at all." That check queried `/query`, which this
// service has ALWAYS had disabled (B627, the very fact this comment already documented) — so the
// failure it measured was the well-known query-capability gap, not a coverage gap, and the fix
// pointed the universal Texas fallback at a copy hosted on a THIRD PARTY'S ArcGIS Online account
// (owner `TPWD_LawEnforcement`) instead of fixing the /identify wiring. That third-party copy was
// deleted by its owner within three days — HTTP 200 with `{"error":{"code":400,"message":"Invalid
// URL"}}` at the SERVICE ROOT — taking down parcel lookups for every Texas county outside the 8
// dialed-in Houston-metro CADs (all of DFW included) for the rest of that window. This is the
// LIVE PRODUCTION DEFECT B1639584 (×2) fixed by reverting to this const and its /identify plumbing
// (`identifyAtPoint` in arcgis.js already exists for exactly this MapServer). Verified working
// LIVE 2026-09-15 with real addresses across DFW, El Paso, Lubbock, Austin, San Antonio, Amarillo
// and Canyon, all reporting TAX_YEAR 2025 — do not re-litigate "TxGIO doesn't work" without first
// checking whether the check used /query (disabled) instead of /identify (the only op this
// MapServer's layer actually serves).
//
// /identify RETURNS FIELD NAMES UPPERCASE (PROP_ID, SITUS_ADDR, LEGAL_AREA, GIS_AREA, COUNTY, …)
// even though the layer's own metadata (and this file's idField/addrField hints) are lowercase —
// every consumer here is regex-based and case-insensitive (`/i`), so this self-heals; do not add
// a case-sensitive field lookup against this layer's attributes. GIS_AREA also comes back through
// /identify as a TRUNCATED string in scientific notation (sampled: "5.0968505128e-") — an
// /identify formatting artifact, not a data problem — and is unusable as a number; LEGAL_AREA
// comes back clean (sampled: "53.803"). `appraisal.js`'s `acreageKey` now verifies a GIS-column
// value actually parses as a number before preferring it over LEGAL_AREA, specifically for this.
const TXGIO_STATEWIDE_LAYER =
  "https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer/0";

/* NEW-5 — COLORADO'S TxGIO ANALOGUE. The Colorado Public Parcels composite, aggregated from the
 * counties by the Governor's Office of Information Technology GIS team and published as one
 * statewide, queryable, key-free layer scoped by `countyName`.
 *
 * This matters more than it looks: the brief assumed Colorado has "no equivalent middle or bottom
 * tier" to Texas's H-GAC → TxGIO chain. That is half wrong, and the half that is wrong is the
 * important half — there IS a statewide bottom tier, so a Colorado county server outage degrades
 * to the same honest statewide backup a Texas one does, rather than to nothing. (There is no clean
 * MIDDLE tier: the regional bodies are partial — DRCOG for the metro, PPACG for El Paso — so
 * Planyr does not model one. See docs/incidents/COLORADO-AUDIT.md §3.) */
const CO_STATEWIDE_LAYER =
  "https://gis.colorado.gov/public/rest/services/Address_and_Parcel/Colorado_Public_Parcels/FeatureServer/0";

/* NEW-1 (2026-09-24) — FLORIDA'S TxGIO/Idaho ANALOGUE. Unlike Georgia, Florida publishes every
 * county's parcels in ONE statewide layer maintained by the state GIO from the Department of
 * Revenue (FDOR) cadastral roll. MEASURED from this sandbox 2026-09-24: "FDOR Cadastral 2025",
 * owner FloridaGIO, ArcGIS Online (CORS-clean), esriGeometryPolygon, 10,831,924 features, last
 * edited 2026-09-16, maxRecordCount 2000. A point query at downtown Jacksonville (-81.6579,
 * 30.3255) answered in 369 ms with CO_NO 26, PARCEL_ID "0744550000R", PHY_ADDR1 "3 E INDEPENDENT
 * DR", OWN_NAME "JACKSONVILLE AREA CHAMBER OF C"; a point at Lakeland (-81.9498, 28.0395) answered
 * CO_NO 63, PARCEL_ID "242819000000031050", PHY_ADDR1 "72 LAKE MORTON DR". Fields of note: CO_NO
 * (numeric FDOR county code — NOT a FIPS code), PARCEL_ID / PARCELNO (string), PHY_ADDR1/PHY_ADDR2/
 * PHY_CITY/PHY_ZIPCD (situs), OWN_NAME, LND_SQFOOT, JV, DOR_UC, SALE_PRC1/SALE_YR1.
 * ⛔ ATTRIBUTE-ONLY QUERIES OVER THE WHOLE 10.8M-ROW LAYER ARE SLOW: `returnCountOnly`/
 * `returnExtentOnly` with `where CO_NO=12` both exceeded a 40s timeout from this sandbox. Point/
 * envelope spatial queries are fast (both test points above answered in well under a second).
 * NEVER validate rows on this layer by count or extent, in tests or in gis-source-audit; every
 * county row below carries a `scopeWhere` so search/where clauses stay county-scoped rather than
 * scanning the whole roster. Also referenced by the `fl_statewide` COUNTIES_MAP entry (the
 * whole-state display/click fallback) so the two can never diverge — the same
 * TXGIO_STATEWIDE_LAYER/CO_STATEWIDE_LAYER convention. The 17 counties wired below (Jacksonville
 * and Polk/Lakeland markets, ~30mi radius) all ride this ONE layer via `scopeWhere` on `CO_NO`,
 * exactly the way Idaho's 13 (id_ada etc., above) ride Public_Idaho_Parcels — `sharedLayerUrlConflicts()`
 * exempts this URL from the double-add guard the moment `fl_statewide` marks it `statewide:true`
 * (see that function's header), so no per-row scope-uniqueness dance is needed the way Idaho's is
 * (though every row still carries its own distinct scope for real query correctness). */
const FL_STATEWIDE_LAYER =
  "https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0";

/* Four of the nine Colorado counties ride the statewide composite until their own endpoint is
 * probed (V511), and each was repeating the same ~130-character help string verbatim. One builder
 * instead of five literals — the same words, a fraction of the bytes on the Site route's bundle.
 * (Bundle budget, 2026-07-29: deduplication, not abbreviation. Nothing was shortened.)
 * NEW-1, 2026-08-03 — Larimer was the fifth and is now PROMOTED to its own live-probed service. */
const compositeHelp = (county) =>
  `Colorado statewide parcels (state OIT composite) — searches are limited to ${county} County until the county's own endpoint is confirmed.`;

/* NEW-1 — the honest reason a county is STILL on the composite after the 2026-08-03 re-probe, in
 * the help string rather than only in a code comment, because it is the user who is looking at a
 * statewide-backup badge and wondering why. One shared clause (bundle bytes), appended per row. */
const publishedButUnprobed =
  " Its own county service is published but is not reachable from our build environment, so it stays unverified.";

/* The four counties whose OWN parcel service is live-verified share one help shape too. */
const ownHelp = (source, idKind) => `${source}. Search by ${idKind} or a site address.`;

/* NEW-1 (Memphis radius) — the 24 MARIS-served Mississippi counties, as one compact table so the Site route pays for
 * data, not 24 copies of prose. Row: [key slug, county name, MARIS layer (1 West / 2 East), centre lat, lng, padded bbox]. */
const MARIS_SVC = "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/";
const MS_MARIS_ROWS = [["yalobusha","Yalobusha",1,34.031,-89.709,[33.84,-89.96,34.23,-89.48]],["union","Union",2,34.497,-88.995,[34.34,-89.27,34.64,-88.69]],["tunica","Tunica",1,34.655,-90.372,[34.4,-90.62,34.92,-90.17]],["tishomingo","Tishomingo",2,34.747,-88.231,[34.44,-88.38,35.03,-88.06]],["tippah","Tippah",2,34.776,-88.899,[34.57,-89.11,35.03,-88.68]],["tate","Tate",1,34.658,-89.943,[34.53,-90.27,34.81,-89.63]],["tallahatchie","Tallahatchie",1,33.953,-90.175,[33.66,-90.48,34.2,-89.9]],["sunflower","Sunflower",1,33.607,-90.587,[33.25,-90.79,34.02,-90.42]],["quitman","Quitman",1,34.257,-90.288,[34.05,-90.48,34.55,-90.1]],["prentiss","Prentiss",2,34.624,-88.508,[34.44,-88.76,34.79,-88.29]],["pontotoc","Pontotoc",2,34.23,-89.032,[34.05,-89.27,34.41,-88.79]],["panola","Panola",1,34.371,-89.948,[34.13,-90.23,34.6,-89.69]],["marshall","Marshall",2,34.77,-89.497,[34.47,-89.75,35.03,-89.21]],["leflore","Leflore",1,33.555,-90.298,[33.22,-90.48,33.85,-90.06]],["lee","Lee",2,34.296,-88.672,[34.05,-88.85,34.55,-88.5]],["lafayette","Lafayette",2,34.364,-89.48,[34.14,-89.75,34.6,-89.21]],["itawamba","Itawamba",2,34.284,-88.355,[34.06,-88.57,34.5,-88.12]],["grenada","Grenada",1,33.772,-89.797,[33.65,-90.16,33.93,-89.47]],["coahoma","Coahoma",1,34.234,-90.602,[33.96,-90.98,34.56,-90.37]],["chickasaw","Chickasaw",2,33.925,-88.941,[33.71,-89.21,34.11,-88.68]],["calhoun","Calhoun",2,33.939,-89.332,[33.69,-89.54,34.2,-89.1]],["bolivar","Bolivar",1,33.8,-90.879,[33.51,-91.26,34.16,-90.63]],["benton","Benton",2,34.823,-89.179,[34.56,-89.37,35.03,-88.98]],["alcorn","Alcorn",2,34.887,-88.569,[34.73,-88.84,35.04,-88.32]]];
/* NEW-1 (Mississippi, 2026-10-16) — the other 57 counties (all 82 now). Same row shape; the optional 7th item is the exact
 * CNTYNAME MARIS stores when it is not the upper-cased display name (JEFFERSON_DAVIS, PEARLRIVER). DeSoto is the one county
 * not here: it keeps its own fresher county service (ms_desoto). Layer pin + extent MEASURED per county through /gis-proxy
 * 2026-10-16 (count > 0 on exactly one layer for each; extent from returnExtentOnly). */
const MS_MARIS_ROWS_B = [["adams","Adams",1,31.47,-91.405,[31.16,-91.69,31.78,-91.12]],["amite","Amite",1,31.174,-90.822,[30.97,-91.13,31.38,-90.52]],["attala","Attala",2,33.083,-89.643,[32.85,-90.0,33.32,-89.28]],["carroll","Carroll",1,33.446,-89.909,[33.18,-90.21,33.71,-89.61]],["choctaw","Choctaw",2,33.321,-89.271,[33.08,-89.49,33.56,-89.06]],["claiborne","Claiborne",1,32.004,-90.976,[31.75,-91.27,32.26,-90.68]],["clarke","Clarke",2,32.027,-88.673,[31.8,-88.94,32.26,-88.4]],["clay","Clay",2,33.659,-88.753,[33.48,-89.07,33.84,-88.44]],["copiah","Copiah",1,31.868,-90.423,[31.65,-90.77,32.08,-90.08]],["covington","Covington",2,31.614,-89.578,[31.4,-89.79,31.83,-89.37]],["forrest","Forrest",2,31.172,-89.295,[30.88,-89.48,31.47,-89.11]],["franklin","Franklin",1,31.465,-90.896,[31.29,-91.19,31.64,-90.6]],["george","George",2,30.866,-88.648,[30.7,-88.92,31.03,-88.38]],["greene","Greene",2,31.217,-88.633,[30.97,-88.87,31.47,-88.39]],["hancock","Hancock",2,30.411,-89.505,[30.14,-89.72,30.68,-89.29]],["harrison","Harrison",2,30.441,-89.074,[30.17,-89.37,30.71,-88.78]],["hinds","Hinds",1,32.31,-90.398,[32.02,-90.76,32.6,-90.04]],["holmes","Holmes",1,33.127,-90.09,[32.85,-90.46,33.4,-89.72]],["humphreys","Humphreys",1,33.126,-90.532,[32.89,-90.76,33.36,-90.3]],["issaquena","Issaquena",1,32.712,-90.953,[32.38,-91.24,33.04,-90.66]],["jackson","Jackson",2,30.527,-88.639,[30.29,-88.91,30.77,-88.36]],["jasper","Jasper",2,32.013,-89.117,[31.77,-89.35,32.25,-88.88]],["jefferson","Jefferson",1,31.741,-91.049,[31.58,-91.39,31.9,-90.71]],["jeffersondavis","Jefferson Davis",1,31.582,-89.78,[31.36,-90.01,31.81,-89.55],"JEFFERSON_DAVIS"],["jones","Jones",2,31.628,-89.172,[31.4,-89.43,31.85,-88.91]],["kemper","Kemper",2,32.753,-88.632,[32.55,-88.95,32.96,-88.32]],["lamar","Lamar",2,31.208,-89.502,[30.95,-89.69,31.47,-89.32]],["lauderdale","Lauderdale",2,32.401,-88.652,[32.19,-88.95,32.61,-88.36]],["lawrence","Lawrence",1,31.545,-90.102,[31.3,-90.28,31.79,-89.93]],["leake","Leake",2,32.753,-89.525,[32.54,-89.76,32.96,-89.29]],["lincoln","Lincoln",1,31.533,-90.491,[31.32,-90.77,31.75,-90.21]],["lowndes","Lowndes",2,33.516,-88.46,[33.26,-88.7,33.78,-88.22]],["madison","Madison",1,32.642,-90.089,[32.37,-90.48,32.92,-89.7]],["marion","Marion",1,31.217,-89.846,[30.97,-90.07,31.47,-89.62]],["monroe","Monroe",2,33.869,-88.462,[33.62,-88.75,34.12,-88.17]],["montgomery","Montgomery",1,33.482,-89.584,[33.25,-89.82,33.71,-89.35]],["neshoba","Neshoba",2,32.754,-89.117,[32.55,-89.35,32.96,-88.88]],["newton","Newton",2,32.4,-89.119,[32.19,-89.35,32.61,-88.88]],["noxubee","Noxubee",2,33.107,-88.559,[32.89,-88.84,33.32,-88.27]],["oktibbeha","Oktibbeha",2,33.426,-88.88,[33.26,-89.12,33.6,-88.64]],["pearlriver","Pearl River",2,30.737,-89.597,[30.43,-89.89,31.05,-89.31],"PEARLRIVER"],["perry","Perry",2,31.172,-88.991,[30.88,-89.18,31.46,-88.8]],["pike","Pike",1,31.175,-90.404,[30.97,-90.58,31.38,-90.23]],["rankin","Rankin",1,32.321,-89.99,[32.02,-90.28,32.62,-89.7]],["scott","Scott",2,32.429,-89.552,[32.19,-89.81,32.67,-89.29]],["sharkey","Sharkey",1,32.88,-90.811,[32.63,-91.0,33.13,-90.62]],["simpson","Simpson",1,31.9,-89.95,[31.72,-90.28,32.08,-89.62]],["smith","Smith",2,32.003,-89.524,[31.75,-89.76,32.26,-89.29]],["stone","Stone",2,30.779,-89.114,[30.62,-89.37,30.94,-88.85]],["walthall","Walthall",1,31.175,-90.048,[30.97,-90.29,31.38,-89.8]],["warren","Warren",1,32.348,-90.866,[32.05,-91.21,32.65,-90.52]],["washington","Washington",1,33.269,-90.957,[32.98,-91.27,33.56,-90.65]],["wayne","Wayne",2,31.664,-88.696,[31.4,-88.97,31.92,-88.42]],["webster","Webster",2,33.6,-89.263,[33.43,-89.54,33.77,-88.99]],["wilkinson","Wilkinson",1,31.185,-91.343,[30.96,-91.66,31.4,-91.03]],["winston","Winston",2,33.102,-89.067,[32.89,-89.35,33.32,-88.78]],["yazoo","Yazoo",1,32.763,-90.363,[32.47,-90.79,33.05,-89.94]]];
const MS_ALL_ROWS = () => [...MS_MARIS_ROWS, ...MS_MARIS_ROWS_B];
const msScope = (n, sc) => "CNTYNAME='" + (sc || n.toUpperCase()) + "'";
const msMarisRaw = () => Object.fromEntries(MS_ALL_ROWS().map(([k, n, ly, , , , sc]) => ["ms_" + k, {
  state: "MS", label: n + " County, MS", layerUrl: MARIS_SVC + ly, idField: "PARNO", addrField: "SITEADD", scopeWhere: msScope(n, sc),
  help: "Mississippi statewide parcels (MARIS / MDEQ, " + (ly === 1 ? "West" : "East") + " half) — searches are limited to " + n + " County. Search by parcel number or a site address.",
}]));
const msMarisMap = () => Object.fromEntries(MS_ALL_ROWS().map(([k, n, ly, la, ln, bb, sc]) => ["ms_" + k, {
  state: "MS", center: [la, ln], zoom: 10, bbox: bb, mapServer: null, layerUrl: MARIS_SVC + ly, scopeWhere: msScope(n, sc),
}]));

const COUNTIES_RAW = {
  harris: {
    state: "TX",
    label: "Harris County · HCAD",
    layerUrl:
      "https://www.gis.hctx.net/arcgis/rest/services/HCAD/Parcels/MapServer/0",
    // NEW-1 (2026-11) — HCAD dropped `LocAddr` (the live layer, 1.55M rows, has NO such field): situs is split across site_str_pfx / site_str_num (Integer) /
    // site_str_name / site_str_sfx / site_str_sfx_dir / site_city, so the address search asked the service for a column it no longer had (HTTP 400 "Failed to execute
    // query") and `addrParts` now says which column plays which part. `addrField` is the street-NAME column — the single-column fallback if the parts ever fail.
    // `pinIdField` because plain detection picked `LOWPARCELID`, which differs from HCAD_NUM on 77,003 stacked rows (HCAD_NUM 1094450000015 <-> LOWPARCELID 1094440000001):
    // an id search for a stacked account missed, and the card's account could show the wrong one.
    idField: "HCAD_NUM",
    pinIdField: true,
    addrField: "site_str_name",
    addrParts: { num: "site_str_num", dir: "site_str_pfx", name: "site_str_name", sfx: "site_str_sfx", postDir: "site_str_sfx_dir" },
    help: "Search by HCAD account number (13 digits) or a site address.",
  },
  fortbend: {
    state: "TX",
    label: "Fort Bend · FBCAD",
    // FBCAD's OWN parcel data, served from Esri's ArcGIS Online cloud (services*.
    // arcgis.com) — reliable, CORS-open, no key — instead of FBCAD's self-hosted
    // gis.fbcad.org server, which is chronically down (503s / TLS resets — the whole
    // Fort Bend trouble history B137/B244/B382) and has already migrated servers once
    // ("serverarcgis2"). This hosted "FBCAD Public Parcel Data" layer carries all ~385k
    // county parcels, is natively EPSG:2278 (State Plane feet, our
    // coordinate spine), and has the full appraisal schema (owner, land/imp/total value,
    // situs, legal, acreage, land use). The statewide TxGIO layer stays the automatic
    // outage fallback (statewideFallbackFor). HOW CURRENT IT IS is never asserted here: the service's own editingInfo.lastEditDate read 2026-08-14 on 2026-10-30 and 2026-11-12 on
    // 2026-11-12 (NEW-2, 2026-11-12), so "refreshed daily" was a claim nobody had measured — the parcel card reads the real date at runtime (lib/parcelCopies.js
    // `readLiveCopyAsOf`) and says "date not published" when it cannot. Old self-hosted URL retired as primary:
    //   https://gis.fbcad.org/serverarcgis2/rest/services/Public/MapServer
    layerUrl:
      "https://services2.arcgis.com/D4saGHECICkCeoJm/arcgis/rest/services/FBCAD_Public_Data/FeatureServer/0",
    idField: "QUICKREFID",
    addrField: "SITUS",
    help: "FBCAD public parcels (Esri-hosted). Search by account (R-number / QuickRef ID) or a site address.",
  },
  chambers: {
    state: "TX",
    label: "Chambers County · CCAD",
    // CCAD's OWN live public parcel service (ChambersCADPublic, Pandai-hosted). This is the
    // exact MapServer the CCAD website's map draws, so Planyr's Chambers parcels match what
    // an owner sees on the CAD site — B787 repoint off the lagged statewide TxGIO harvest.
    // /query IS enabled here (no token/auth), so unlike the TxGIO source: ID/address text
    // SEARCH works again, outlines render as a queryable vector layer (which also backs the
    // instant client-side click highlight), and clicks select via /query — no scopeWhere
    // needed (this layer is Chambers-only). If CCAD is unreachable, the parcelQuery search
    // path auto-falls-back to TxGIO scoped to Chambers, and the display/click paths lean on
    // the always-present statewide TxGIO outlines (statewideFallbackFor / STATEWIDE_KEYS) —
    // so a CCAD outage degrades to the old behavior, never a blank map.
    // Field hints (idField/addrField) are self-healing fallbacks: at query time the app reads
    // the layer's live field list and auto-detects, using these only if detection is empty.
    // CCAD's situs is split across Prop_Street_Number/Dir/Suffix + Prop_Street, so Prop_Street
    // (the name) is the addr hint (the ADDR_RE auto-detect finds no situs-style column here).
    layerUrl:
      "https://gisdata.pandai.com/pamaps02/rest/services/Chambers/ChambersCADPublic/MapServer/0",
    idField: "Parcel_Id",
    // NEW-1 (2026-10-04) — the number Planyr DRAWS on a Chambers lot is the CAD account he would look up
    // (`ChambersCADWeb.DBO.Accounts.Account`, e.g. 00321-02000-00100-100001), not `Parcel_Id`, which is
    // an internal row id on this joined layer. The layer matches this bare name against its own
    // table-prefixed field list (parcelLotNumbers.resolveLotNumberField), so no prefix is hard-coded.
    lotNumberField: "Account",
    addrField: "Prop_Street",
    // NEW-4 (2026-11) — the street NUMBER, direction, type and city live in their own columns (`Prop_Street_Number` / `_Dir` / `Prop_Street` / `_Suffix` / `Prop_City`), and
    // nothing composed them: the card read "FM 565" and a typed "3525 FM 565" found nothing (`Prop_Street LIKE '%3525 FM 565%'` -> 0). Some rows bake the type into
    // Prop_Street ("FM 565 RD"), which the composer does not append twice. Bare names: this joined layer's `where` accepts them unprefixed (its `outFields` does not).
    addrParts: { num: "Prop_Street_Number", dir: "Prop_Street_Dir", name: "Prop_Street", sfx: "Prop_Street_Suffix", city: "Prop_City" },
    help: "Chambers CAD public parcels (CCAD's own live service). Search by parcel/account ID or a site address (e.g. 3525 FM 565).",
  },
  waller: {
    state: "TX",
    label: "Waller County · WCAD",
    // Waller CAD publishes no public parcel GIS of its own, so it rides the statewide TxGIO
    // layer scoped to WALLER (TxGIO /query+/find disabled 2026-07-03 → outlines via /export,
    // clicks via /identify). Waller is one of the B629 snapshot-cached counties
    // (SNAPSHOT_COUNTIES), so a Drive snapshot backs it when TxGIO is down. Because its
    // primary IS the statewide layer, statewideFallbackFor(waller) returns null (no separate
    // backup) — same self-referential case Chambers used to be before its B787 CCAD repoint.
    layerUrl: TXGIO_STATEWIDE_LAYER,
    idField: "prop_id",
    addrField: "situs_addr",
    scopeWhere: "county='WALLER'",
    help: "Texas statewide parcels (TxGIO) — searches are limited to Waller County.",
  },

  /* ═══ B209503 — THE HOUSTON METRO IS NINE COUNTIES; THIS REGISTRY HELD FOUR ══════════════════
   *
   * Harris, Fort Bend, Chambers and Waller were the whole of it, so a click at Conroe, Pearland
   * or Texas City had NO parcel source of any kind — not even the statewide backup, because
   * `TXGIO_COUNTY_NAME` listed the same four. Every county below carries active industrial
   * development the owner works in.
   *
   * WHAT "VERIFIED" MEANS ON EACH ROW — the same contract the Colorado rows established: the
   * endpoint was QUERIED and answered. Every row below records its live parcel COUNT, the
   * count-query time and the point-identify time, measured 2026-08-06 from this build. No row
   * here is a guessed URL; the two that could not be probed are not shipped at all.
   *
   * A NOTE ON THE THREE "CADWebService" ROWS: Brazoria, Liberty and Austin are all published by
   * BIS Consulting on Esri's ArcGIS Online cloud with an IDENTICAL schema (prop_id / file_as_name
   * / situs_num+situs_street / legal_acreage). That is a convenience, not a coincidence to rely
   * on — each row is verified independently and each names its own service, so one vendor's
   * outage or reorganisation cannot silently take three counties with it. */
  montgomery: {
    state: "TX",
    label: "Montgomery County · MCAD",
    // VERIFIED LIVE 2026-08-06: 336,769 parcel polygons · count query 1,212 ms · point identify
    // 172–596 ms. Published by Montgomery County's own GIS org (AGOL owner GIS.Data_MOCO), so
    // this is the county's data rather than a republication. Note the situs column is lowercase
    // `situs` and the OWNER's mailing address is a separate `ownerAddress` — the SITUS ladder in
    // appraisal.js must win here (naming a plan after a mailing address is the B-NEW-2 trap).
    layerUrl: "https://services1.arcgis.com/PRoAPGnMSUqvTrzq/arcgis/rest/services/Tax_Parcel_view/FeatureServer/0",
    idField: "pid",
    addrField: "situs",
    help: "Montgomery CAD tax parcels (county GIS, Esri-hosted). Search by property ID or a site address.",
  },
  brazoria: {
    state: "TX",
    label: "Brazoria County · BCAD",
    // VERIFIED LIVE 2026-08-06: 280,226 parcel polygons · count query 156 ms · point identify
    // 224 ms (returned the real lot at Pearland — prop_id 517005, CITY OF PEARLAND, 0.43 ac).
    // Pearland is the site whose wrong-county answer produced this whole work item.
    layerUrl: "https://services6.arcgis.com/j94FvPaik4etwHFk/arcgis/rest/services/BrazoriaCADWebService/FeatureServer/0",
    idField: "prop_id",
    addrField: "situs_street",
    help: "Brazoria CAD public parcels (Esri-hosted). Search by property ID or a street name.",
  },
  galveston: {
    state: "TX",
    label: "Galveston County · GCAD",
    // VERIFIED LIVE 2026-08-06: 188,679 parcel polygons · count query 128 ms · point identify
    // 594 ms (returned the real lot at Texas City — GEOID 6847-0000-0026-000).
    // ⛔ REJECTED CANDIDATE, recorded so nobody re-picks it: a second AGOL layer
    // (services7.arcgis.com/2iAOv9D7729Bn31m/…/GCAD_Parcels_MGO_view) also answers at Texas City
    // but holds only 26,094 features against this one's 188,679 — a PARTIAL republication, and
    // exactly the B369 clip trap (a source that answers your test point while being silently
    // incomplete everywhere else). Count the features before trusting a hit.
    layerUrl: "https://services2.arcgis.com/uGo7PKALPg93ZiO2/arcgis/rest/services/Galveston_County_Appraisal_District_Parcels_and_Lot_Lines/FeatureServer/2",
    idField: "ID",
    addrField: "SITUS",
    help: "Galveston CAD parcels (Esri-hosted). Search by account ID or a site address.",
  },
  liberty: {
    state: "TX",
    label: "Liberty County · LCAD",
    // VERIFIED LIVE 2026-08-06: 155,826 parcel polygons · count query 133 ms · point identify
    // 144 ms (returned the real lot at Dayton — prop_id 73270, CALTEX & ASSOCIATE LTD).
    layerUrl: "https://services3.arcgis.com/LbQai106UcFy2LlR/arcgis/rest/services/LibertyCADWebService/FeatureServer/0",
    idField: "prop_id",
    addrField: "situs_street",
    help: "Liberty CAD public parcels (Esri-hosted). Search by property ID or a street name.",
  },
  austintx: {
    state: "TX",
    label: "Austin County · ACAD",
    /* KEY IS `austintx`, NOT `austin`, ON PURPOSE. Austin County (Bellville / Sealy, on I-10 west)
     * is not the City of Austin, and `countyKeyForName` slugs a display name straight to a key —
     * so a key of `austin` would let the string "Austin" from a city or ETJ layer resolve to this
     * county. The keys in this map are also persisted in saved plans, so the collision has to be
     * impossible rather than merely unlikely — the same reasoning behind the `co_` prefix.
     * VERIFIED LIVE 2026-08-06: 22,630 parcel polygons · count query 221 ms · point identify
     * 137–233 ms (returned real lots at both Sealy and Bellville). */
    layerUrl: "https://services7.arcgis.com/rNakmFefTO1XjYg4/arcgis/rest/services/AustinCADWebService/FeatureServer/0",
    idField: "prop_id",
    addrField: "situs_street",
    help: "Austin County CAD public parcels (Esri-hosted). Search by property ID or a street name.",
  },

  /* ═══ COLORADO (NEW-5) ═══════════════════════════════════════════════════════════════════
   * Nine counties. Keys are `co_`-PREFIXED deliberately: Texas and Colorado both have an
   * El Paso County and a Jefferson County, and the existing Texas keys are persisted in saved
   * plans, so they could not be renamed. The prefix makes the collision impossible instead of
   * merely unlikely.
   *
   * WHAT "VERIFIED" MEANS ON EACH ROW, because this is the thing a guessed URL hides:
   *   verifiedOn  — the endpoint was QUERIED and answered: layer metadata read, geometry type and
   *                 native spatial reference confirmed, and a live feature COUNT returned.
   *   candidateUrl — a URL with real provenance (a registered ArcGIS Online item: owner, item id,
   *                 extent) that could NOT be probed from the build environment, whose egress policy
   *                 blocks self-hosted county hosts. It is recorded, NOT shipped as a primary. Those
   *                 five counties ride the Colorado statewide composite until the endpoint is probed
   *                 from an unblocked network — the same pattern Waller already uses in Texas.
   * Promotion is a one-line change per row once V507 confirms the endpoint. */
  co_adams: {
    state: "CO",
    label: "Adams County, CO",
    // VERIFIED LIVE 2026-07-29: 188,723 parcel polygons, ArcGIS-Online hosted (CORS-open, no key).
    layerUrl: "https://services3.arcgis.com/4PNQOtAivErR7nbT/arcgis/rest/services/Parcels/FeatureServer/0",
    idField: "PIN",
    addrField: "concataddr1",
    help: ownHelp("Adams County parcels (county GIS, Esri-hosted)", "PIN / parcel number"),
  },
  co_denver: {
    state: "CO",
    label: "City & County of Denver, CO",
    // VERIFIED LIVE 2026-07-29: 240,360 parcels; the layer id is 245, not 0 (Denver's open-data
    // catalogue keeps one service per table with the catalogue's own id). Native SR is EPSG:2877 —
    // NAD83(HARN) / Colorado CENTRAL (ftUS), independent confirmation of the NEW-3 zone assignment.
    layerUrl: "https://services1.arcgis.com/zdB7qR0BtYrg0Xpl/arcgis/rest/services/ODC_PROP_PARCELS_A/FeatureServer/245",
    idField: "SCHEDNUM",
    addrField: "SITUS_ADDRESS_LINE1",
    help: ownHelp("Denver parcels (city & county open data)", "schedule number"),
  },
  co_weld: {
    state: "CO",
    label: "Weld County, CO",
    // VERIFIED LIVE 2026-07-29: 163,685 parcels, county open-data FeatureServer.
    layerUrl: "https://services.arcgis.com/ewjSqmSyHJnkfBLL/arcgis/rest/services/Parcels_open_data/FeatureServer/0",
    idField: "ACCOUNTNO",
    addrField: "SITUS",
    help: ownHelp("Weld County parcels (county open data)", "account number"),
  },
  co_broomfield: {
    state: "CO",
    label: "City & County of Broomfield, CO",
    // VERIFIED LIVE 2026-07-29: 27,531 parcels. Native SR is EPSG:2876 — NAD83(HARN) / Colorado
    // NORTH (ftUS). That is the evidence behind the NEW-3 Broomfield zone DECISION: the statute
    // (C.R.S. 38-52-101) predates the county and never names it, but the county's own GIS works in
    // Colorado North. See src/shared/coordinates/statePlane.js.
    layerUrl: "https://services1.arcgis.com/vXSRPZbyyOmH9pek/arcgis/rest/services/Parcels/FeatureServer/0",
    idField: "PARCELNUMBER",
    addrField: "SITUS_FULL_ADDRESS",
    help: ownHelp("Broomfield parcels (city & county open data)", "parcel/account number"),
  },
  co_arapahoe: {
    state: "CO",
    label: "Arapahoe County, CO",
    layerUrl: CO_STATEWIDE_LAYER,
    idField: "parcel_id",
    addrField: "situsAdd",
    scopeWhere: "countyName='Arapahoe'",
    // RE-PROBED 2026-08-03 (NEW-1) and deliberately NOT promoted. The county's own service
    // (gis.arapahoegov.com) is still egress-blocked here. The only Arapahoe parcel layer this
    // environment CAN reach is an AGOL copy (services1.arcgis.com/Ezk9fcjSUkeadg6u, 214,375
    // features, 250 ms) owned by `jklier_uagis` — a 2017 personal/coursework account whose other
    // items are a GIS-class exercise. A nine-year-old third-party copy is WORSE than the composite
    // (which the state refreshes), so it is recorded here and not shipped.
    help: compositeHelp("Arapahoe") + publishedButUnprobed,
  },
  co_larimer: {
    state: "CO",
    label: "Larimer County, CO",
    // VERIFIED LIVE 2026-08-03: 181,035 tax parcels; capabilities Map,Query,Data; count query
    // 108 ms; point identify 87 ms; maxRecordCount 1000. idField PARCELNUM, addrField LOCADDRESS
    // (NAME carries the owner). A point identify at -104.985, 40.44 — I-25 at E County Road 30 /
    // Fairgrounds Ave — returns PARCELNUM 8634109901, LOCADDRESS "5260 ARENA CIR" (the Larimer
    // County Fairgrounds), the SAME parcel the statewide composite returns for that point.
    // This layer is Larimer-only, so it takes NO scopeWhere.
    //
    // WHY THIS ROW MATTERS MORE THAN THE OTHER PROMOTIONS (NEW-1): parking Larimer on the
    // composite meant every draw and every click over Larimer ground ran against every parcel in
    // Colorado. Measured the same moment, same browser: Weld's own county layer answered a count
    // in 67 ms and a point identify in 55 ms, while ONE view-sized bbox against the composite took
    // 1,466 ms and came back with exactly 2000 features and exceededTransferLimit = true. So the
    // composite was not only slow, it was drawing an INCOMPLETE parcel fabric (NEW-3).
    layerUrl: "https://maps1.larimer.org/arcgis/rest/services/MapServices/Parcels/MapServer/3",
    idField: "PARCELNUM",
    addrField: "LOCADDRESS",
    help: ownHelp("Larimer County parcels (county GIS — Tax Parcels)", "parcel number"),
  },
  co_jefferson: {
    state: "CO",
    label: "Jefferson County, CO",
    // ⚠ CORRECTION, 2026-08-03 (NEW-1). B1111 recorded that "no county assessor parcel endpoint
    // could be FOUND at all" for Jefferson. That was WRONG, and the re-probe found the record:
    // ArcGIS Online item "Parcel", owner `Jeffco` (the county's own org), serving
    // https://gisportal.jeffco.us/server2/rest/services/Parcel/FeatureServer — plus a sibling
    // "Parcel Split" service on the same host. Jefferson is therefore the same case as the other
    // three, not a special one: found, egress-blocked here, unpromoted.
    // The two Jeffco parcel copies this environment CAN reach are both STALE, and provably so:
    // the City of Lakewood's hosted copy (248,974 features) last edited 2018-05-08 and the
    // county's own 2022 snapshot service disagree on the OWNER of the same PIN 49-061-03-003.
    // Neither is fit to price a deal against, so neither ships.
    layerUrl: CO_STATEWIDE_LAYER,
    idField: "parcel_id",
    addrField: "situsAdd",
    scopeWhere: "countyName='Jefferson'",
    help: compositeHelp("Jefferson") + publishedButUnprobed,
  },
  co_elpaso: {
    state: "CO",
    label: "El Paso County, CO",
    layerUrl: CO_STATEWIDE_LAYER,
    idField: "parcel_id",
    addrField: "situsAdd",
    scopeWhere: "countyName='El Paso'",
    // RE-PROBED 2026-08-03 (NEW-1), decision UNCHANGED and now on stronger evidence. The county's
    // own service (gisservices.elpasoco.com) is still egress-blocked. The regional PPACG layer IS
    // reachable and is genuinely fresh (268,356 features, 326 ms, last edited 2026-07-25) — but it
    // is the MPO's TAZ-joined planning derivative (LandUse / PlaceType / NumHU columns), it drops
    // right-of-way parcels, and it spans Teller County too. B1111 rejected it for that reason and
    // this re-probe confirms the reason rather than overturning it: the parcel fabric a deal is
    // priced against must be the assessor's, not a travel-demand model's.
    help: compositeHelp("El Paso") + publishedButUnprobed,
  },
  co_boulder: {
    state: "CO",
    label: "Boulder County, CO",
    layerUrl: CO_STATEWIDE_LAYER,
    idField: "parcel_id",
    addrField: "situsAdd",
    scopeWhere: "countyName='Boulder'",
    // RE-PROBED 2026-08-03 (NEW-1) and deliberately NOT promoted. The county's own live service
    // (maps.bouldercounty.org) is still egress-blocked. Boulder County's OWN AGOL copy is
    // reachable — "Boulder County Parcel / Address Look Up" (services3.arcgis.com/0jWpHMuhmHsukKE3,
    // native SR EPSG:2876, 259 ms) — but it carries only 30,803 features against a county fabric
    // several times that size, and its own `Updated` column reads 2/14/2020. A partial, six-year-old
    // extract would show a lot as MISSING rather than as slow, which is the worse failure.
    help: compositeHelp("Boulder") + publishedButUnprobed,
  },

  /* ═══ B1455633 — IDAHO IS 13 COUNTIES, NEVER A STATEWIDE ENTRY ══════════════════════════════
   * Keys are `id_`-PREFIXED for the same reason Colorado's are `co_`-prefixed: a bare county name
   * risks colliding with a Texas county derived nationwide by `derivedTxCounties()` (Washington
   * County exists in both Idaho and Texas) — the prefix makes the collision impossible rather than
   * merely unlikely.
   *
   * "Public Idaho Parcels" (State of Idaho, Office of Information Technology Services) has TWO
   * layers on one service and the wrong one is the one most searches would find first:
   *   layer 0 — "Idaho Parcels Public Centroids" — esriGeometryPoint (parcel CENTROIDS, unusable
   *             for this app's polygon-outline click routing — confirmed live from this sandbox).
   *   layer 7 — "Parcels Public" — esriGeometryPolygon, 381,144 features (task's own count:
   *             380,988; the ~150-parcel drift is same-day edit churn, not a different layer) —
   *             THIS is what's wired below.
   * MEASURED FROM THIS SANDBOX (services1.arcgis.com is reachable here): layer 7 metadata read
   * live, `County` distinct-values query returned EXACTLY these 13 names (verbatim, spaces and
   * all — Idaho's own field values, not a normalized slug): Ada, Bear Lake, Boise, Camas, Gooding,
   * Jerome, Lincoln, Minidoka, Nez Perce, Oneida, Teton, Valley, Washington. `extentCoverageCheck`
   * (`ui-audit/lib/statewideCoverage.mjs`) against the whole state confirms it is NOT statewide —
   * lat 66% / lon 104% of Idaho's own bbox — the same partial-extent shape that produced the
   * Nebraska defect (B1332016); a Boise envelope query answered in 1,682ms (2000 features,
   * capped), well inside the app's 8s budget, but Coeur d'Alene/Sandpoint/Idaho Falls/Twin Falls
   * are all OUTSIDE the 13 participating counties and must report NO source, never a silent zero.
   * All 13 ride the ONE shared layer, scoped per county via `scopeWhere` on the `County` field —
   * the same shape Waller rides TxGIO — so `sharedLayerUrlConflicts()` requires every sharer to
   * carry its OWN distinct scope (never a bare shared URL); see that function's header. */
  id_ada: {
    state: "ID", label: "Ada County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Ada'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Ada County (Boise). Search by parcel ID or a site address.",
  },
  id_bearlake: {
    state: "ID", label: "Bear Lake County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Bear Lake'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Bear Lake County. Search by parcel ID or a site address.",
  },
  id_boise: {
    state: "ID", label: "Boise County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Boise'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Boise County (Idaho City — not the city of Boise, which sits in Ada County). Search by parcel ID or a site address.",
  },
  id_camas: {
    state: "ID", label: "Camas County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Camas'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Camas County. Search by parcel ID or a site address.",
  },
  id_gooding: {
    state: "ID", label: "Gooding County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Gooding'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Gooding County. Search by parcel ID or a site address.",
  },
  id_jerome: {
    state: "ID", label: "Jerome County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Jerome'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Jerome County. Search by parcel ID or a site address.",
  },
  id_lincoln: {
    state: "ID", label: "Lincoln County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Lincoln'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Lincoln County. Search by parcel ID or a site address.",
  },
  id_minidoka: {
    state: "ID", label: "Minidoka County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Minidoka'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Minidoka County. Search by parcel ID or a site address.",
  },
  id_nezperce: {
    state: "ID", label: "Nez Perce County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Nez Perce'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Nez Perce County (Lewiston). Search by parcel ID or a site address.",
  },
  id_oneida: {
    state: "ID", label: "Oneida County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Oneida'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Oneida County. Search by parcel ID or a site address.",
  },
  id_teton: {
    state: "ID", label: "Teton County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Teton'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Teton County (Driggs). Search by parcel ID or a site address.",
  },
  id_valley: {
    state: "ID", label: "Valley County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Valley'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Valley County (Cascade/McCall). Search by parcel ID or a site address.",
  },
  id_washington: {
    state: "ID", label: "Washington County, ID",
    layerUrl: "https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7",
    idField: "PARCEL_ID", addrField: "SITE_ADD", scopeWhere: "County='Washington'",
    help: "Idaho statewide parcel service (State of Idaho OITS) — searches are limited to Washington County (Weiser, ID — not Washington County, TX). Search by parcel ID or a site address.",
  },

  /* ═══ NEW-1 (2026-09-24) — 17 FLORIDA COUNTIES, the Jacksonville and Polk/Lakeland markets
   * (~30mi radius of each), Michael's own ask. All 17 ride the ONE FL_STATEWIDE_LAYER (see its own
   * header above for the measured facts and the slow-attribute-query trap) via `scopeWhere` on
   * `CO_NO`, the FDOR county code (NOT a FIPS code) — the same shared-layer shape Idaho's 13
   * counties use above. `idField`/`addrField` are PINNED (`pinIdField`/`pinAddrField`) rather than
   * left to detection: PARCEL_ID is the real parcel number (PARCELNO is a duplicate on the sampled
   * rows, but PARCEL_ID is what both measured test points confirmed), and PHY_ADDR1 is the full
   * situs line (PHY_ADDR2/PHY_CITY/PHY_ZIPCD are separate columns a plain detector could pick
   * instead and get only part of the address). Keys use the repo's established multi-word-county
   * convention — squished, no underscore (`la_eastbatonrouge`, `id_bearlake`, `id_nezperce`
   * above) — NOT the underscored `fl_st_johns` a first read of the dispatch might suggest:
   * `countyKeyForName` derives the routing key as `${state}_${slug}` where `slug` strips every
   * non-letter character, so "St. Johns County" only ever resolves to `fl_stjohns`; an underscored
   * key would be silently unreachable by name. */
  fl_duval: {
    state: "FL", label: "Duval County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 26",
    help: "Duval County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_nassau: {
    state: "FL", label: "Nassau County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 55",
    help: "Nassau County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_clay: {
    state: "FL", label: "Clay County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 20",
    help: "Clay County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_stjohns: {
    state: "FL", label: "St. Johns County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 65",
    help: "St. Johns County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_baker: {
    state: "FL", label: "Baker County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 12",
    help: "Baker County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_polk: {
    state: "FL", label: "Polk County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 63",
    help: "Polk County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_hillsborough: {
    state: "FL", label: "Hillsborough County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 39",
    help: "Hillsborough County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_pasco: {
    state: "FL", label: "Pasco County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 61",
    help: "Pasco County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_hernando: {
    state: "FL", label: "Hernando County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 37",
    help: "Hernando County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_sumter: {
    state: "FL", label: "Sumter County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 70",
    help: "Sumter County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_lake: {
    state: "FL", label: "Lake County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 45",
    help: "Lake County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_orange: {
    state: "FL", label: "Orange County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 58",
    help: "Orange County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_osceola: {
    state: "FL", label: "Osceola County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 59",
    help: "Osceola County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_highlands: {
    state: "FL", label: "Highlands County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 38",
    help: "Highlands County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_hardee: {
    state: "FL", label: "Hardee County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 35",
    help: "Hardee County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_manatee: {
    state: "FL", label: "Manatee County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 51",
    help: "Manatee County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },
  fl_desoto: {
    state: "FL", label: "DeSoto County, FL",
    layerUrl: FL_STATEWIDE_LAYER,
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHY_ADDR1", pinAddrField: true,
    scopeWhere: "CO_NO = 24",
    help: "DeSoto County parcels (Florida statewide FDOR cadastral roll, 2025). Search by parcel ID or a site address.",
  },

  /* ═══ B1455634 — 21 MEASURED COUNTY ENDPOINTS ACROSS 12 STATES (one, Hinds MS, excluded — see
   * below) ═══════════════════════════════════════════════════════════════════════════════════
   * Each row's provenance/verification detail lives in `countiesProvenance.js` (COUNTY_VERIFICATION)
   * rather than a wall of prose here, per that module's own header. Keys are `<state>_`-prefixed —
   * two of these 21 counties are BOTH literally named "Jefferson" (KY and AL), which makes the
   * prefix load-bearing, not merely tidy. */
  il_cook: {
    state: "IL", label: "Cook County, IL",
    layerUrl: "https://gis.cookcountyil.gov/traditional/rest/services/parcelHistorical/MapServer/2025",
    // idField is a confident guess (Cook County's own PIN convention); addrField is unconfirmed —
    // gis.cookcountyil.gov is blocked from this build environment, so the live field list could
    // not be read. Both are hints only; the app's own live field auto-detect corrects a wrong one.
    idField: "PIN",
    help: "Cook County parcels (county GIS). Search by PIN (Property Index Number) or a site address.",
  },
  il_dupage: {
    state: "IL", label: "DuPage County, IL",
    layerUrl: "https://gis.dupageco.org/arcgis/rest/services/DuPage_County_IL/ParcelsWithRealEstateCC/FeatureServer/0",
    idField: "PIN", // unconfirmed — gis.dupageco.org is blocked from this build environment.
    help: "DuPage County parcels with real-estate detail (county GIS). Search by PIN or a site address.",
  },
  il_will: {
    state: "IL", label: "Will County, IL",
    layerUrl: "https://gis.willcountyillinois.com/hosting/rest/services/Basemap/Parcels_LY_V/MapServer/0",
    idField: "PIN", // unconfirmed — gis.willcountyillinois.com is blocked from this build environment.
    help: "Will County parcels (county GIS). Search by PIN or a site address.",
  },
  pa_allegheny: {
    state: "PA", label: "Allegheny County, PA",
    layerUrl: "https://gisdata.alleghenycounty.us/arcgis/rest/services/EGIS/Web_Parcels/MapServer/0",
    idField: "PIN", // unconfirmed — gisdata.alleghenycounty.us is blocked from this build environment.
    help: "Allegheny County parcels (county GIS). Search by PIN or a site address.",
  },
  pa_northampton: {
    // VERIFIED LIVE 2026-09-10 from this sandbox (services2.arcgis.com is reachable): 122,379
    // parcel polygons, count query 275ms, 57 populated fields.
    state: "PA", label: "Northampton County, PA",
    layerUrl: "https://services2.arcgis.com/NlbUAihbvA50xxJw/arcgis/rest/services/Northampton_Parcels/FeatureServer/0",
    idField: "PARCEL_ID", addrField: "LOCATION",
    help: "Northampton County parcels (county GIS, Esri-hosted). Search by parcel ID or a site address.",
  },
  pa_cumberland: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 104,637 parcel polygons, count query 496ms,
    // 41 populated fields.
    state: "PA", label: "Cumberland County, PA",
    layerUrl: "https://services1.arcgis.com/1Cfo0re3un0w6a30/arcgis/rest/services/Tax_Parcels/FeatureServer/0",
    idField: "PIN", addrField: "SITUS",
    help: "Cumberland County tax parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },
  ga_gwinnett: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 309,658 parcel polygons, count query 304ms,
    // 16 populated fields.
    state: "GA", label: "Gwinnett County, GA",
    layerUrl: "https://services3.arcgis.com/RfpmnkSAQleRbndX/arcgis/rest/services/Property_and_Tax/FeatureServer/0",
    idField: "PIN", addrField: "ADDRESS",
    help: "Gwinnett County property & tax parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },
  mi_oakland: {
    // Oakland County's parcel service on gisservices.oakgov.com resolves to "OC Tax Parcels
    // (Public)" — layer 1 of the county's EnterpriseOpenParcelDataMapService, NOT layer 0 (Site
    // Address) or layer 2 (Right of Way) on the same service — confirmed via the county's own
    // (OCAGOAdmin) ArcGIS Online item listing. gisservices.oakgov.com is blocked from this build
    // environment, so the field list could not be independently re-read here; PIN/
    // SITESTREETADDRESS come directly from the dispatch's live browser measurement.
    state: "MI", label: "Oakland County, MI",
    layerUrl: "https://gisservices.oakgov.com/arcgis/rest/services/Enterprise/EnterpriseOpenParcelDataMapService/MapServer/1",
    idField: "PIN", addrField: "SITESTREETADDRESS",
    help: "Oakland County tax parcels (county GIS). Search by PIN or a site address.",
  },
  ks_wyandotte: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 68,993 parcel polygons, count query 289ms.
    // Attribute-light by design — id + acreage only, no owner/situs/value fields on this layer
    // (the same standing this file already gives Utah/Delaware/North Dakota).
    state: "KS", label: "Wyandotte County, KS",
    layerUrl: "https://services1.arcgis.com/Qo2HHQp8vgPs2wg3/arcgis/rest/services/parcel_py/FeatureServer/0",
    idField: "PARCEL_NBR",
    help: "Wyandotte County parcels (county GIS, Esri-hosted). Search by parcel number or a site address.",
  },
  mo_platte: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 45,149 parcel polygons, count query 744ms.
    // Attribute-light by design — id/legal/acreage/zoning only, no owner/situs/value fields.
    state: "MO", label: "Platte County, MO",
    layerUrl: "https://services.arcgis.com/KP64F8Xif9MkUwD4/arcgis/rest/services/Current_Parcels/FeatureServer/0",
    idField: "PARCELNUM",
    help: "Platte County current parcels (county GIS, Esri-hosted). Search by parcel number or a site address.",
  },
  or_multnomah: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 284,349 parcel polygons, count query 585ms,
    // 49 populated fields.
    state: "OR", label: "Multnomah County, OR",
    layerUrl: "https://services5.arcgis.com/x7DNZL1YqNQVNykA/arcgis/rest/services/Multnomah_County_Taxlot_Parcels/FeatureServer/0",
    idField: "PROPID", addrField: "SITUSADDR",
    help: "Multnomah County taxlot parcels (county GIS, Esri-hosted). Search by property ID or a site address.",
  },
  or_clackamas: {
    // ⛔ CORRECTED — the originally-measured URL (services2.arcgis.com/…/Taxlot_additional_
    // records_public/FeatureServer/2, "Taxlot Additional Records Public") is a supplementary
    // POINT table with only 3,470 features, not the county's parcel fabric — confirmed live from
    // this sandbox. The real candidate is Clackamas County's OWN GIS org account (CCGISWebService,
    // not the regional OregonMetro.RLIS account that publishes the additional-records table):
    // "Taxlots", 163,927 parcel polygons, count query verified live, 7 fields (id-only schema —
    // PARCEL_NUMBER/TLNO/SITUS/TAXCODE, no owner/value). 3-point spread confirmed real data at
    // Oregon City, Milwaukie and Molalla — all three ends of the county.
    state: "OR", label: "Clackamas County, OR",
    layerUrl: "https://services3.arcgis.com/I2eWXOndpF9m8oKC/arcgis/rest/services/Taxlots/FeatureServer/0",
    idField: "PARCEL_NUMBER", addrField: "SITUS",
    help: "Clackamas County taxlots (county GIS, Esri-hosted). Search by parcel number or a site address.",
  },
  ky_jefferson: {
    state: "KY", label: "Jefferson County, KY",
    layerUrl: "/gis-proxy/gis.lojic.org/maps/rest/services/LojicSolutions/OpenDataPVA/MapServer/1", // NEW-1 (Kentucky): relayed; measured 2026-10-19
    idField: "PARCELID",
    help: "Jefferson County (Louisville) PVA parcels (LOJIC open data). Search by parcel ID or a site address.",
  },
  ms_desoto: {
    // NEW-1 (B2507056, 2026-10-29) — the COUNTY'S OWN server is the primary now ("Tax Parcels", BaseLayers/MapServer/1 on gis.desotocountyms.gov, relayed because the host
    // is not reachable from the build sandbox); Mississippi's statewide MARIS layer stands in when it does not answer (parcelFallbacks.js COUNTY_EXTRA_FALLBACKS), then the
    // 2024 Esri-hosted ETR / Tristate copy this row used to point at (kept as the last resort; it answered from anywhere with the old PARNO / SITEADD schema).
    state: "MS", label: "DeSoto County, MS",
    layerUrl: "/gis-proxy/gis.desotocountyms.gov/arcgis/rest/services/BaseLayers/MapServer/1",
    idField: "PIN", addrField: "FULL_ADDR",
    help: "DeSoto County parcels (the county's own GIS server). Search by parcel number (PIN) or a site address.",
  },
  /* NEW-1 (Memphis 100-mile radius, 2026-10-15) — the 24 Mississippi counties inside the radius other than DeSoto
   * (which keeps its own, fresher county service above). SOURCE: MARIS (Mississippi Automated Resource Information
   * System, MDEQ-funded) statewide cadastral, service Cadastral/MS_Parcels_August_2024 on gis.mississippi.edu — ONE
   * service, TWO layers by half of the state (1 = West, 2 = East), identical 55-field schema (PARNO, OWNNAME, SITEADD,
   * TAXACRES, GISACRES, CNTYNAME, LANDVAL, TOTVAL …). Each county below pins the layer that holds it and is scoped by
   * CNTYNAME (upper-case, e.g. 'TATE'), the Idaho shape: `sharedLayerUrlConflicts()` requires distinct scopes.
   * MEASURED through this PR's Cloudflare preview of /gis-proxy (the sandbox itself cannot reach gis.mississippi.edu):
   * a point query at every one of these 24 county interiors returned a parcel from the pinned layer carrying the
   * matching CNTYNAME; none returned from the other half. Routed through the gis-proxy because the host's CORS
   * header could not be read from the sandbox — the relay never depends on it (V# in VERIFICATION). Supersedes the
   * "two half-state services, shape-mismatch" finding in docs/STATEWIDE-PARCELS.md: a per-county pin IS expressible. */
  ms_yalobusha: {
    state: "MS", label: "Yalobusha County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='YALOBUSHA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Yalobusha County. Search by parcel number or a site address.",
  },
  ms_union: {
    state: "MS", label: "Union County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='UNION'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Union County. Search by parcel number or a site address.",
  },
  ms_tunica: {
    state: "MS", label: "Tunica County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='TUNICA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Tunica County. Search by parcel number or a site address.",
  },
  ms_tishomingo: {
    state: "MS", label: "Tishomingo County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='TISHOMINGO'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Tishomingo County. Search by parcel number or a site address.",
  },
  ms_tippah: {
    state: "MS", label: "Tippah County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='TIPPAH'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Tippah County. Search by parcel number or a site address.",
  },
  ms_tate: {
    state: "MS", label: "Tate County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='TATE'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Tate County. Search by parcel number or a site address.",
  },
  ms_tallahatchie: {
    state: "MS", label: "Tallahatchie County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='TALLAHATCHIE'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Tallahatchie County. Search by parcel number or a site address.",
  },
  ms_sunflower: {
    state: "MS", label: "Sunflower County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='SUNFLOWER'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Sunflower County. Search by parcel number or a site address.",
  },
  ms_quitman: {
    state: "MS", label: "Quitman County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='QUITMAN'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Quitman County. Search by parcel number or a site address.",
  },
  ms_prentiss: {
    state: "MS", label: "Prentiss County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='PRENTISS'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Prentiss County. Search by parcel number or a site address.",
  },
  ms_pontotoc: {
    state: "MS", label: "Pontotoc County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='PONTOTOC'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Pontotoc County. Search by parcel number or a site address.",
  },
  ms_panola: {
    state: "MS", label: "Panola County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='PANOLA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Panola County. Search by parcel number or a site address.",
  },
  ms_marshall: {
    state: "MS", label: "Marshall County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='MARSHALL'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Marshall County. Search by parcel number or a site address.",
  },
  ms_leflore: {
    state: "MS", label: "Leflore County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='LEFLORE'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Leflore County. Search by parcel number or a site address.",
  },
  ms_lee: {
    state: "MS", label: "Lee County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='LEE'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Lee County. Search by parcel number or a site address.",
  },
  ms_lafayette: {
    state: "MS", label: "Lafayette County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='LAFAYETTE'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Lafayette County. Search by parcel number or a site address.",
  },
  ms_itawamba: {
    state: "MS", label: "Itawamba County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='ITAWAMBA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Itawamba County. Search by parcel number or a site address.",
  },
  ms_grenada: {
    state: "MS", label: "Grenada County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='GRENADA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Grenada County. Search by parcel number or a site address.",
  },
  ms_coahoma: {
    state: "MS", label: "Coahoma County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='COAHOMA'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Coahoma County. Search by parcel number or a site address.",
  },
  ms_chickasaw: {
    state: "MS", label: "Chickasaw County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='CHICKASAW'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Chickasaw County. Search by parcel number or a site address.",
  },
  ms_calhoun: {
    state: "MS", label: "Calhoun County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='CALHOUN'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Calhoun County. Search by parcel number or a site address.",
  },
  ms_bolivar: {
    state: "MS", label: "Bolivar County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/1",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='BOLIVAR'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, West half) — searches are limited to Bolivar County. Search by parcel number or a site address.",
  },
  ms_benton: {
    state: "MS", label: "Benton County, MS",
    layerUrl: "/gis-proxy/gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/2",
    idField: "PARNO", addrField: "SITEADD", scopeWhere: "CNTYNAME='BENTON'",
    help: "Mississippi statewide parcels (MARIS / MDEQ, East half) — searches are limited to Benton County. Search by parcel number or a site address.",
  },
  ...msMarisRaw(),
  /* ⛔ MS HINDS — DELIBERATELY NOT WIRED, correcting the dispatch. The given URL
   * (services8.arcgis.com/dXKNoCSoFLBzx24o/.../Parcels/FeatureServer/0) is published by a Jackson
   * State University student account (`J00937011@students.jsums.edu_OneJSU`), not the county, and
   * holds only 188 features against a county of ~250,000 people — objectively too small to be the
   * real parcel fabric, confirmed live from this sandbox. The county's own candidates (gisweb.co.
   * hinds.ms.us, gis.cmpdd.org) are both blocked from this sandbox and unconfirmed. Recorded in
   * docs/STATEWIDE-PARCELS.md rather than silently dropped — see COUNTY_VERIFICATION in
   * countiesProvenance.js for the full reasoning. */
  ok_oklahoma: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 337,029 parcel polygons, count query 149ms,
    // 45 populated fields.
    state: "OK", label: "Oklahoma County, OK",
    layerUrl: "https://services8.arcgis.com/euhkr1dAJeQBIjV0/arcgis/rest/services/TaxParcelsPublics_view/FeatureServer/0",
    idField: "accountno", addrField: "location",
    help: "Oklahoma County tax parcels (county assessor, Esri-hosted). Search by account number or a site address.",
  },
  ok_tulsa: {
    // Tulsa County's own Assessor service (asps0305.tulsacounty.org, AGOL owner tca_cperkins —
    // the Tulsa County Assessor's own org, confirmed via that account's public item listing) is
    // the resolved candidate for "122 populated fields, densest in the set" — the originally-cited
    // services3.arcgis.com host carries only ancillary tables (Building Permit, Historical
    // Parcels, Records) under this same account, none matching that description. Blocked from this
    // build environment, so the field list could not be independently re-read here.
    state: "OK", label: "Tulsa County, OK",
    layerUrl: "https://asps0305.tulsacounty.org/arcgis/rest/services/TCA_Mapping_Application/Parcels/MapServer/161",
    idField: "PARCEL_ID",
    help: "Tulsa County Assessor parcels (county GIS). Search by parcel ID or a site address.",
  },
  la_eastbatonrouge: {
    // VERIFIED LIVE 2026-09-10 from this sandbox: 205,820 parcel polygons, count query 563ms,
    // 13 populated fields.
    state: "LA", label: "East Baton Rouge Parish, LA",
    layerUrl: "https://services.arcgis.com/KYvXadMcgf0K1EzK/arcgis/rest/services/Tax_Parcels_2026/FeatureServer/0",
    idField: "ASSESSMENT_NUM", addrField: "PHYSICAL_ADDRESS",
    help: "East Baton Rouge Parish tax parcels (parish GIS, Esri-hosted). Search by assessment number or a site address.",
  },
  /* ⛔ LOUISIANA HAS PARISHES, NOT COUNTIES — and that is not only a labelling matter. The
   * nationwide geometry asset names this row "Orleans Parish", and until B1574257 (below, same
   * session) `countyKeyForName` stripped only the word "County" from a display name, so NO
   * Louisiana point could ever be turned back into its configured key: `la_eastbatonrouge` was
   * already unreachable by name, silently, and this row would have joined it. The key, the label
   * and every user-facing string here say PARISH; the slug drops the designation exactly the way
   * a Texas key drops "County" (`la_orleans`, not `la_orleansparish`). */
  la_orleans: {
    // B1574256 — MEASURED LIVE from Michael's own browser 2026-09-11 evening Central (this
    // sandbox's egress policy blocks gis.nola.gov — CONNECT tunnel rejected, 403; see
    // countiesProvenance.js). Layer 0 "parcels" is the ONLY layer on the ParcelSearch service;
    // capabilities "Map,Query,Data". Three points spread across the whole parish all answered with
    // real, distinct parcels: New Orleans CBD (114ms, 357 features, PARCELID 41036654, "826 UNION
    // ST, LA", OWNERNME1 "CONDO MASTER"), Algiers across the river (94ms, 246 features, PARCELID
    // 41001272, "1306 PACIFIC AVE, LA, 70114") and Lakeview (65ms, 224 features, PARCELID 41011510,
    // "6198 MILNE BLVD, LA, 70124"). This is the parish's OWN authoritative GIS host.
    state: "LA", label: "Orleans Parish, LA",
    layerUrl: "https://gis.nola.gov/arcgis/rest/services/ParcelSearch/MapServer/0",
    idField: "PARCELID", addrField: "SITEADDRESS",
    help: "Orleans Parish (New Orleans) parcels (parish GIS). Search by parcel ID or a site address.",
  },
  /* ═══ NEW-1 (Louisiana parishes, 2026-09-30) — every parish whose parcel roll is reachable on
   * ArcGIS Online from this sandbox. 24 parishes; the other 38 (incl. Calcasieu and Jefferson, whose
   * only sources sit on hosts this sandbox's egress blocks) are recorded by ROUTE in
   * docs/STATEWIDE-PARCELS.md "Louisiana parishes" — never as "no source". Keys drop "Parish"
   * (`la_calcasieu`, never `la_calcasieuparish`), labels keep it ("… Parish, LA"). MOST of these are
   * NOT the parish's own server: each row's countiesProvenance.js note says exactly whose copy it is.
   * idField/addrField are PINNED wherever detectField would have chosen a wrong column (a parish FIPS
   * code, a sequential row id, a house-number-only address). ═══ */
  la_ascension: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 48,115 parcel polygons, extent -91.11..-90.63 / 30.06..30.35.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Ascension Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Ascension_Parish_Tax_Parcels/FeatureServer/0",
    idField: "PARCEL_NO", addrField: "LOCATION_1", pinAddrField: true,
    help: "Ascension Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_assumption: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 14,275 parcel polygons, extent -91.26..-90.89 / 29.63..30.08.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Assumption Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Assumption_Parish_Parcels_2019/FeatureServer/0",
    idField: "PIN",
    help: "Assumption Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_iberville: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 17,471 parcel polygons, extent -91.7..-91.02 / 30.02..30.5.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Iberville Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Iberville_Parish_Tax_Parcels/FeatureServer/0",
    idField: "ParcelNumb", addrField: "Street_Nam", pinAddrField: true,
    help: "Iberville Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stcharles: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 34,253 parcel polygons, extent -90.55..-90.17 / 29.69..30.08.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. Charles Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Saint_Charles_Parish_Tax_Parcels/FeatureServer/0",
    idField: "PI_CODE", pinIdField: true, addrField: "Address",
    help: "St. Charles Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stjames: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 10,301 parcel polygons, extent -90.96..-90.64 / 29.89..30.17.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. James Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Saint_James_Parish_Tax_Parcels/FeatureServer/0",
    idField: "PIN", addrField: "Physical_A", pinAddrField: true,
    help: "St. James Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stjohnthebaptist: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 26,805 parcel polygons, extent -90.69..-90.3 / 29.9..30.3.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. John the Baptist Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Saint_John_the_Baptist_Tax_Parcels/FeatureServer/0",
    idField: "PARCEL_ID", addrField: "PAR_ADDR", pinAddrField: true,
    help: "St. John the Baptist Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stbernard: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 22,764 parcel polygons, extent -90.01..-89.17 / 29.63..30.16.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. Bernard Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Saint_Bernard_Parish_Tax_Parcels/FeatureServer/0",
    idField: "ParcelNumb", addrField: "Street_Nam", pinAddrField: true,
    help: "St. Bernard Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stmartin: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 44,228 parcel polygons, extent -91.99..-91.09 / 29.73..30.5.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. Martin Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/StMartin_Parcels_9399b/FeatureServer/0",
    idField: "PARCEL_NO", addrField: "STREET_NAM", pinAddrField: true,
    help: "St. Martin Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_plaquemines: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 18,008 parcel polygons, extent -90.08..-89.02 / 28.91..29.9.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Plaquemines Parish, LA",
    layerUrl: "https://services.arcgis.com/FqQ2BQIKVGpUWqAa/arcgis/rest/services/Plaquemines_Parish_Tax_Parcels/FeatureServer/0",
    idField: "ASSESSID", pinIdField: true,
    help: "Plaquemines Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_sttammany: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 135,083 parcel polygons, extent -90.26..-89.52 / 30.15..30.71.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. Tammany Parish, LA",
    layerUrl: "https://services6.arcgis.com/qTudxJc3aZ26vKe6/arcgis/rest/services/STP_Parcels_2025/FeatureServer/0",
    idField: "REID", pinIdField: true, addrField: "Physical_A", pinAddrField: true,
    help: "St. Tammany Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_lafayette: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 116,693 parcel polygons, extent -92.29..-91.91 / 30.04..30.38.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Lafayette Parish, LA",
    layerUrl: "https://services1.arcgis.com/Brg1qbmzmFn7JtpX/arcgis/rest/services/Parish_Parcels__All_/FeatureServer/0",
    idField: "parcelnumb", pinIdField: true, addrField: "address",
    scopeWhere: "geoid='22055'",
    help: "Lafayette Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_acadia: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 46,577 parcel polygons, extent -92.63..-92.14 / 30.05..30.48.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Acadia Parish, LA",
    layerUrl: "https://services3.arcgis.com/cWVjJ3EL88oVeYPk/arcgis/rest/services/Tax_Parcel_View/FeatureServer/0",
    idField: "PARCEL_NO",
    help: "Acadia Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_eastfeliciana: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 16,762 parcel polygons, extent -91.32..-90.83 / 30.65..31.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "East Feliciana Parish, LA",
    layerUrl: "https://services6.arcgis.com/KLV8PjHx4dhS4u83/arcgis/rest/services/EFAOParcelsPV/FeatureServer/0",
    idField: "PIN_Number", pinIdField: true,
    help: "East Feliciana Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_caddo: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 140,086 parcel polygons, extent -94.06..-93.46 / 32.19..33.02.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Caddo Parish, LA",
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/de60c109dfc14c488283d6c2b779dc96/rest/services/Assessor_Data/Caddo_Parish_Parcels/MapServer/0",
    idField: "PARCELID", pinIdField: true,
    help: "Caddo Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_bossier: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 75,290 parcel polygons, extent -93.84..-93.38 / 32.23..33.02.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Bossier Parish, LA",
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/328d1d13289442af913ff8cbe3e292af/rest/services/Assessor_Data/Bossier_Parish_Parcels/MapServer/0",
    idField: "Assessment", pinIdField: true,
    help: "Bossier Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_webster: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 55,625 parcel polygons, extent -93.53..-93.15 / 32.41..33.02.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Webster Parish, LA",
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/d0a1725c02ca4da38112599e882a16d9/rest/services/Assessor_Data/Webster_Parish_Parcels/MapServer/0",
    idField: "ParcelNumb", pinIdField: true, addrField: "Street_Nam", pinAddrField: true,
    help: "Webster Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_stmary: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 43,610 parcel polygons, extent -91.88..-91.08 / 29.48..29.96.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "St. Mary Parish, LA",
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/d102b2698c964dab8bc101c12931acfe/rest/services/st_mary_levee/st_mary2/MapServer/4",
    idField: "PIN", pinIdField: true, addrField: "STREET_NAM", pinAddrField: true,
    help: "St. Mary Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_terrebonne: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 55,364 parcel polygons, extent -91.35..-90.37 / 28.99..29.78.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Terrebonne Parish, LA",
    layerUrl: "https://services2.arcgis.com/LJwIycC0yIuqCBxq/arcgis/rest/services/Terrebonne_Parcels/FeatureServer/0",
    idField: "ACCT_NUM",
    help: "Terrebonne Parish parcels (parish assessor roll). Search by parcel ID.",
  },
  la_lafourche: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 56,246 parcel polygons, extent -91.01..-90.07 / 29.08..29.92.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Lafourche Parish, LA",
    layerUrl: "https://services7.arcgis.com/4SUeHSEFUQHen9tg/arcgis/rest/services/LafourcheParishParcels2020/FeatureServer/0",
    idField: "parcelnumb", addrField: "street_nam", pinAddrField: true,
    help: "Lafourche Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_allen: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 17,706 parcel polygons, extent -93.13..-92.58 / 30.42..30.9.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Allen Parish, LA",
    layerUrl: "https://services2.arcgis.com/LJwIycC0yIuqCBxq/arcgis/rest/services/Allen_Parish_Parcels/FeatureServer/0",
    idField: "ParcelID", addrField: "par_addres", pinAddrField: true,
    help: "Allen Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_cameron: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 11,918 parcel polygons, extent -93.9..-92.61 / 29.58..30.05.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Cameron Parish, LA",
    layerUrl: "https://services1.arcgis.com/mI6oAOl02j67RDtJ/arcgis/rest/services/Parcels_Cameron_Parish/FeatureServer/0",
    idField: "PARCELNUMB", pinIdField: true, addrField: "ADDRESS",
    help: "Cameron Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_natchitoches: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 29,443 parcel polygons, extent -93.44..-92.71 / 31.35..32.15.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Natchitoches Parish, LA",
    layerUrl: "https://services7.arcgis.com/eR5n9maFLflJFdXU/arcgis/rest/services/LA_Natchitoches_Parish_22069_a0198910/FeatureServer/0",
    idField: "PARCEL_ID", addrField: "SITUS",
    help: "Natchitoches Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_tangipahoa: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 75,019 parcel polygons, extent -90.57..-90.24 / 30.28..31.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Tangipahoa Parish, LA",
    layerUrl: "https://services2.arcgis.com/LJwIycC0yIuqCBxq/arcgis/rest/services/TangiParcelsNew/FeatureServer/1",
    idField: "Assessment", pinIdField: true, addrField: "Address",
    help: "Tangipahoa Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  la_livingston: {
    // NEW-1 (Louisiana parishes, 2026-09-30) — measured LIVE from this sandbox 2026-09-30: 79,656 parcel polygons, extent -90.99..-90.47 / 30.18..30.65.
    // Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes".
    state: "LA", label: "Livingston Parish, LA",
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/c24a97ebd70d4581acf3134ba7eea341/rest/services/Assessor/Livingston_Parish/MapServer/21",
    idField: "ParcelNumber", addrField: "Par_Address", pinAddrField: true,
    help: "Livingston Parish parcels (parish assessor roll). Search by parcel ID or a site address.",
  },
  /* NEW-1 (Louisiana, 2026-10-04) — five more parishes wired from sources MEASURED LIVE from Michael's
   * own Chrome on a planyr.io tab (CORS-confirmed from the production origin, so no gis-proxy), after
   * the first pass could not reach them from a code sandbox. Provenance + every caveat:
   * countiesProvenance.js and docs/STATEWIDE-PARCELS.md "Louisiana parishes — route 3 run 2026-10-04". */
  la_calcasieu: {
    // Calcasieu Parish Police Jury, first-party. 167,981 polygons, whole parish. ADDRESS1/ADDRESS2 are the
    // owner's MAILING block (never the situs); PHYSICALAD is the situs.
    state: "LA", label: "Calcasieu Parish, LA",
    layerUrl: "https://lak-dc-arcgis2.cppj.net/arcgis/rest/services/HubLayers/Parcels/FeatureServer/0",
    idField: "PIN", pinIdField: true, addrField: "PHYSICALAD", pinAddrField: true,
    help: "Calcasieu Parish parcels (Police Jury GIS). Search by PIN or a site address.",
  },
  la_jefferson: {
    // Jefferson Parish GIS with the assessor roll joined (PAO_MAP_2025 layer 72 "Parcel Ownership").
    // ⛔ pointViaEnvelope: a bare point query returned 0 features at three in-parish points that DO hold
    // parcels while a small envelope returned real parcels every time — see queryAtPoint.
    state: "LA", label: "Jefferson Parish, LA",
    layerUrl: "https://jpgis.jeffparish.net/server/rest/services/PAO_MAP_2025/MapServer/72",
    idField: "TAXROLLPAR", pinIdField: true, addrField: "PARCELADDR", pinAddrField: true,
    pointViaEnvelope: true,
    help: "Jefferson Parish parcels (parish GIS, assessor roll joined). Search by tax-roll parcel number or a site address.",
  },
  la_jeffersondavis: {
    // TotaLand-hosted for the parish economic-development body (AEDC) — NOT the assessor's own server.
    state: "LA", label: "Jefferson Davis Parish, LA",
    layerUrl: "https://gis2.totaland.com/ArcGIS/rest/services/AEDC/JDPE_Parcels/MapServer/0",
    idField: "ParcelID", addrField: "par_address", pinAddrField: true,
    help: "Jefferson Davis Parish parcels (TotaLand-hosted for the parish economic-development office). Search by parcel ID or a site address.",
  },
  la_stlandry: {
    // TotaLand-hosted parish service, national-parcel-schema field set (CTY_ROW_ID, COUNTY_FIP …).
    state: "LA", label: "St. Landry Parish, LA",
    layerUrl: "https://gis2.totaland.com/ArcGIS/rest/services/StLandryParish/Parcels/MapServer/0",
    idField: "PARCEL_ID", pinIdField: true, addrField: "SITUS", pinAddrField: true,
    help: "St. Landry Parish parcels (TotaLand-hosted parish service). Search by parcel ID or a site address.",
  },
  la_westbatonrouge: {
    // West Baton Rouge Parish Tax Assessor, first-party (TotaLand-hosted). AISOwnerAd/AISOwnerCi are MAILING.
    state: "LA", label: "West Baton Rouge Parish, LA",
    layerUrl: "https://gis2.totaland.com/ArcGIS/rest/services/WestBatonRougeTaxAssessor/WestBatonRouge/MapServer/1",
    idField: "ParcelNumb", pinIdField: true, addrField: "AISAddress", pinAddrField: true,
    help: "West Baton Rouge Parish parcels (parish tax assessor). Search by parcel number or a site address.",
  },
  /* NEW-1 (Louisiana, 2026-10-06) — three more parishes, found by an ArcGIS Online item search with a Louisiana
   * bbox filter (name search missed all three) and MEASURED from Michael's own Chrome at the planyr.io origin
   * (CORS-confirmed, no gis-proxy). Provenance + every caveat: countiesProvenance.js and docs/STATEWIDE-PARCELS.md
   * "Louisiana route-3 sweep 2026-10-05/06". */
  la_desoto: {
    // De Soto Parish Assessor, first-party (live roll, edited 2026-10-03). Situs is split (Address_Number +
    // Street_Name + Street_Direction + Physical_Address_City) and often blank on rural parcels; Owner_Address /
    // Owner_CityStateZipCode are MAILING. ⛔ pointViaEnvelope: a bare point at Mansfield returned 0 while the
    // envelope returned the hospital parcel — Jefferson's shape.
    state: "LA", label: "De Soto Parish, LA",
    layerUrl: "https://services6.arcgis.com/pbafaqRkYgys7ElS/arcgis/rest/services/Parcels_AGOL_view/FeatureServer/0",
    idField: "PARCEL_ID", pinIdField: true, addrField: "Street_Name", pinAddrField: true,
    pointViaEnvelope: true,
    help: "De Soto Parish parcels (parish assessor roll). Search by parcel ID or a street name.",
  },
  la_washington: {
    // Washington Parish Communications District (911), first-party parish body. Situs is split (PHYSICAL_A house
    // number + PHYSICAL_S street). HOUSE / HOUSEPIC hold internal image paths and are never rendered.
    state: "LA", label: "Washington Parish, LA",
    layerUrl: "https://services7.arcgis.com/yE0LOKocwREqepjx/arcgis/rest/services/Parcels_Public_view_March_2024/FeatureServer/0",
    idField: "PARCEL_ID", pinIdField: true, addrField: "PHYSICAL_S", pinAddrField: true,
    help: "Washington Parish parcels (parish 911 district GIS). Search by parcel ID or a street name.",
  },
  la_westfeliciana: {
    // West Feliciana Parish Government's own AGOL (item owner gmego@wfparish.org), June 2022 vintage — layer 14 of
    // Parcels_06012022_Public. Owner_Addr / Owner_City are MAILING; situs is Address_Nu + Street_Nam + Street_Dir.
    state: "LA", label: "West Feliciana Parish, LA",
    layerUrl: "https://services5.arcgis.com/SkttgSmcq6CPonms/arcgis/rest/services/Parcels_06012022_Public/FeatureServer/14",
    idField: "PARCEL_ID", pinIdField: true, addrField: "Street_Nam", pinAddrField: true,
    help: "West Feliciana Parish parcels (parish government GIS, June 2022). Search by parcel ID or a street name.",
  },
  al_jefferson: {
    // B2302784 — the layer the county's OWN "Parcel Look-up" web app queries (jccgis.jccal.org Basemap/Parcels layer 0), now
    // MEASURED through the relay 2026-10-16 (it had shipped "unconfirmed"): ParcelNo / OWNERNAME / ADDR_PSPR / GIS_ACRES.
    state: "AL", label: "Jefferson County, AL",
    layerUrl: "/gis-proxy/jccgis.jccal.org/server/rest/services/Basemap/Parcels/MapServer/0",
    idField: "ParcelNo", addrField: "ADDR_PSPR",
    help: "Jefferson County (Birmingham) parcels (county GIS). Search by parcel number or a site address.",
  },

  /* ═══ B1551617 — Tier 1 (Hillwood-market) counties, discovered + verified LIVE from this sandbox
   * 2026-09-11 by ui-audit/discover-county-parcels.mjs (routes: ArcGIS Hub dataset API / ArcGIS
   * Online item search — both *.arcgis.com, reachable here). Every one passed the harness's
   * acceptance test: a point query inside the 8s timing budget, ownership-shaped attributes with a
   * REAL populated value, and three geometry-verified spread points across the whole county (not
   * just its seat). Full detail (chosen candidate + every rejected one + why) in
   * docs/STATEWIDE-PARCELS.md's "Tier 1" table. ═══ */
  ga_fulton: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 373,296 parcel polygons, count query 616ms,
    // 28 fields. Replaces the previously-declined `Tax_Parcels2018` (2018 vintage, stale).
    state: "GA", label: "Fulton County, GA",
    layerUrl: "https://services1.arcgis.com/AQDHTHDrZzfsFsB5/arcgis/rest/services/Tax_Parcels/FeatureServer/0",
    idField: "ParcelID", addrField: "Address",
    help: "Fulton County tax parcels (county GIS, Esri-hosted). Search by parcel ID or a site address.",
  },
  ga_chatham: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 126,490 parcel polygons, count query 708ms,
    // 47 fields. Previously "not found" (docs/STATEWIDE-PARCELS.md, routes 1-2 only, 2026-09-10).
    state: "GA", label: "Chatham County, GA",
    layerUrl: "https://services5.arcgis.com/CEpuXecVrKGiDoOH/arcgis/rest/services/Parcels/FeatureServer/0",
    idField: "PIN", addrField: "PropAddres",
    help: "Chatham County (Savannah) parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },

  /* ═══ NEW-1 (2026-09-23) — 11 MORE GEORGIA COUNTIES WIRED, 13 DELIBERATELY NOT ═══════════════
   * Dispatch: wire 24 named GA counties. Every county below was independently re-derived from
   * this sandbox — not copied from the dispatch's own URLs — because two of the dispatch's own
   * "confirmed" endpoints turned out to be a WRONG SOURCE that a naive wire would have shipped
   * silently (the exact class of trap PERCEPTUAL-PARITY's sibling rules exist for):
   *   - The dispatch's `ga_walton` URL (services1.arcgis.com/.../WaltonCountyPropeties) is
   *     Walton County, FLORIDA — sampled features return OWN_CITY "DEFUNIAK SPRINGS", OWN_STATE
   *     "FL" (DeFuniak Springs is Walton County FL's own seat). NOT Walton County, Georgia.
   *   - The dispatch's `ga_paulding` discovery hint (paulding-county-geospatial-hub-pcaud.hub.
   *     arcgis.com) is Paulding County, OHIO — its Parcels layer's native SR is NAD83/Ohio South
   *     (ftUS) and a sample feature reads owner "WEST OHIO GAS COMPANY". A DIFFERENT, real GA
   *     Paulding source was found instead (see ga_paulding below).
   * Method: every WIRED row below was queried directly from THIS sandbox — metadata read, a real
   * feature count, and `outSR=4326` extent bounds checked against Georgia's own bbox (never
   * trusted from a title or a field name alone) — using `ui-audit/discover-county-parcels.mjs`
   * (Hub dataset API + ArcGIS Online item search routes, both reachable here) plus direct
   * ArcGIS-item/web-app-config resolution for two Hub-listed "web app" cases (Cobb, Bartow;
   * see the `Verify: live` block on this item's `B#` in BACKLOG.md for exactly which route found
   * which row). The 13 NOT wired (Forsyth, Henry, Cherokee, Clayton, Coweta, Glynn, Liberty,
   * Bryan, Long, Screven, Cobb, Bartow, Walton) all resolve to a real, county-owned host that
   * this build environment's egress policy blocks (the same wall documented at the top of this
   * file for `il_cook`/`pa_allegheny`/etc.) — with NO live response of any kind from THIS sandbox
   * to confirm the schema, unlike those rows (which carry a prior LIVE-BROWSER measurement to
   * lean on). Georgia also has no statewide composite to park an unpromoted county on (unlike
   * Colorado's `CO_STATEWIDE_LAYER`), so there is no honest way to ship a "candidate" row here —
   * per this dispatch's own validation rule ("if an endpoint is unreachable... do NOT wire broken
   * endpoints"), those 13 are recorded in `docs/STATEWIDE-PARCELS.md`'s dated 2026-09-23 section
   * (candidate URL + how it was found) and left OUT of both `COUNTIES_RAW` and `COUNTIES_MAP_RAW`
   * — a future session with open egress to a `*.gov`/`*.org` county host, or Michael's own
   * browser, promotes them from that record. */
  ga_dekalb: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 245,688 parcel polygons, esriGeometryPolygon,
    // extent -84.35..-84.02 / 33.62..33.97 (Decatur/DeKalb). Published by the county's own GIS
    // org (AGOL owner DeKalbGISAdmin). No situs-address field on this layer (assessment schema
    // only — ParcelID, ZONING, LANDUSE, valuation columns; no ADDRESS/SITEADDRESS column at all).
    state: "GA", label: "DeKalb County, GA",
    layerUrl: "https://services2.arcgis.com/IxVN2oUE9EYLSnPE/arcgis/rest/services/Tax_Parcels_2023/FeatureServer/2",
    idField: "ParcelID",
    help: "DeKalb County tax parcels (county GIS, Esri-hosted). Search by parcel ID or a site address.",
  },
  ga_clarke: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 41,989 parcel polygons, esriGeometryPolygon,
    // extent -83.54..-83.24 / 33.85..34.04 (Athens). Published by the Athens-Clarke unified
    // government's own GIS staff account (AGOL owner joanne.dejausserand@accgov.com_AthensClarke,
    // accgov.com = Athens-Clarke County Government).
    state: "GA", label: "Clarke County (Athens), GA",
    layerUrl: "https://services2.arcgis.com/xSEULKvB31odt3XQ/arcgis/rest/services/Parcel/FeatureServer/0",
    idField: "PARCEL_NO", addrField: "PAR_ADD",
    help: "Athens-Clarke County parcels (unified government GIS, Esri-hosted). Search by parcel number or a site address.",
  },
  ga_columbia: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 66,097 parcel polygons, esriGeometryPolygon,
    // extent -82.44..-82.03 / 33.35..33.70 (Evans/Martinez, near Augusta). Published by the
    // county's own GIS org (AGOL owner ColumbiaCountyGA_publisher). Attribute-light by design —
    // PIN + calculated acreage only, no situs-address column on this layer.
    state: "GA", label: "Columbia County, GA",
    layerUrl: "https://services3.arcgis.com/XqCfDEcWKHtcTHsa/arcgis/rest/services/Parcels_Columbia_County_GA/FeatureServer/0",
    idField: "PIN",
    help: "Columbia County parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },
  ga_lowndes: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 52,558 parcel polygons, esriGeometryPolygon,
    // extent -83.49..-83.02 / 30.62..31.03 (Valdosta). Published under a Southwest Georgia
    // Regional Commission GIS account (AGOL owner sgrcgis_valor1 — "Valor" matches the county's
    // own CAMA vendor, valorgis.com, that the dispatch itself named as blocked). Situs is split
    // across HOUSE_NO/STREET_NAM with no combined column — addrField left unset.
    state: "GA", label: "Lowndes County, GA",
    layerUrl: "https://services3.arcgis.com/fYt1jp3hqamxgSvI/arcgis/rest/services/TaxParcel/FeatureServer/0",
    idField: "PARCEL_NO",
    help: "Lowndes County (Valdosta) tax parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_jackson: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 45,046 parcel polygons, esriGeometryPolygon,
    // extent -83.82..-83.35 / 33.97..34.30 (Jefferson, GA). Note the layer ID is 9, not 0 — this
    // service's only polygon layer is at that index. Situs is split across HOUSE_NO/STREET_NAM
    // with no combined column — addrField left unset.
    // ⛔ SECOND PASS (2026-09-23, Michael's own browser): this layer's first ID-shaped column is
    // `PIN`, a short partial ("006A") that matches several lots — `detectField` was picking that
    // ahead of the full parcel number, so an ID search returned the wrong lots. `pinIdField: true`
    // makes PARCEL_NO win explicitly (parcelQuery.js's `resolveSearchField`).
    state: "GA", label: "Jackson County, GA",
    layerUrl: "https://services8.arcgis.com/bcbi4lYRFOsss0F5/arcgis/rest/services/Tax_Parcels/FeatureServer/9",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Jackson County tax parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_bibb: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 68,899 parcel polygons, esriGeometryPolygon,
    // extent -83.89..-83.49 / 32.66..32.95 (Macon-Bibb).
    // ⛔ SECOND PASS (2026-09-23, Michael's own browser): `detectField` was picking `LOWPARCELID`
    // ahead of `PARCELID` on this layer. `pinIdField: true` makes PARCELID win explicitly.
    state: "GA", label: "Bibb County (Macon), GA",
    layerUrl: "https://services2.arcgis.com/zPFLSOZ5HzUzzTQb/arcgis/rest/services/TaxParcels/FeatureServer/0",
    idField: "PARCELID", addrField: "SITEADDRESS", pinIdField: true,
    help: "Macon-Bibb County tax parcels (Esri-hosted). Search by parcel ID or a site address.",
  },
  ga_dougherty: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 38,007 parcel polygons, esriGeometryPolygon,
    // extent -84.46..-83.98 / 31.44..31.65 (Albany). Situs is split across StNumber/StName with
    // no combined column — addrField left unset.
    state: "GA", label: "Dougherty County (Albany), GA",
    layerUrl: "https://services6.arcgis.com/VKHi8CC6pMIyYUIs/arcgis/rest/services/Parcels_Public_View/FeatureServer/0",
    idField: "ParcelNum",
    help: "Dougherty County land parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_rockdale: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 36,856 parcel polygons, esriGeometryPolygon,
    // extent -84.18..-83.91 / 33.53..33.79 (Conyers). ⛔ TWO services publish near-identical
    // Rockdale parcel counts under the same AGOL org (Tbke9ca9DhtF4VIx) — `Rockdale_Parcels`
    // (owner rbell@nationalland.com_CCIM, a commercial real-estate broker's personal account) and
    // THIS one, `Rockdale_County_Parcels` (owner gary.morris_RockdaleGA — the county's own GIS
    // staff account). Deliberately wired to the county's own copy, not the broker's mirror.
    // ⛔ SECOND PASS (2026-09-23, Michael's own browser): this layer's `Address` column holds ONLY
    // the house number ("1620") — a street-name search on it found 0 lots, a bare house number
    // found 32. `BOA_Addres` on the SAME layer holds the whole situs line ("1620 WALNUT ST SE") —
    // a street-name search on it found 55 lots, a full address exactly 1. Rewired addrField to
    // `BOA_Addres` with `pinAddrField: true` so it wins over whatever `detectField` would pick.
    state: "GA", label: "Rockdale County, GA",
    layerUrl: "https://services.arcgis.com/Tbke9ca9DhtF4VIx/arcgis/rest/services/Rockdale_County_Parcels/FeatureServer/38",
    idField: "PARCEL_NO", addrField: "BOA_Addres", pinAddrField: true,
    help: "Rockdale County parcels (county GIS, Esri-hosted). Search by parcel number or a site address.",
  },
  ga_paulding: {
    // ⛔ CORRECTS the dispatch's own Paulding discovery hint — see this section's header: the
    // Hub host it named is Paulding County, OHIO, not Georgia. VERIFIED LIVE 2026-09-23 from this
    // sandbox instead: 68,018 parcel polygons, esriGeometryPolygon, extent -85.05..-84.72 /
    // 33.77..34.08 (Dallas, GA) — sampled features read county="paulding", state2="ga". This is a
    // third-party nationwide-parcel-schema republication (AGOL owner mhackman_UofMD, a University
    // of Maryland researcher account; field prefixes match the Regrid/Loveland national parcel
    // schema — "ll_gisacre", "ll_uuid"), not the county's own GIS — recorded honestly rather than
    // silently presented as the county's own service. Vintage 2022 (editingInfo), within this
    // repo's own 5-year staleness bar.
    state: "GA", label: "Paulding County, GA",
    layerUrl: "https://services1.arcgis.com/qTQ6qYkHpxlu0G82/arcgis/rest/services/ga_paulding_shp/FeatureServer/0",
    idField: "parcelnumb", addrField: "address",
    help: "Paulding County parcels (third-party nationwide-parcel-schema republication, Esri-hosted). Search by parcel number or a site address.",
  },
  ga_bulloch: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 34,014 parcel polygons, esriGeometryPolygon,
    // extent -82.03..-81.43 / 32.15..32.65 (Statesboro). ⛔ REJECTED CANDIDATE on the SAME AGOL
    // org (xxKKavhytNgFUeV5): `Bulloch_County_GA_Atlas_WFL1` layer 4 claims to be "Bulloch County
    // Parcels" but holds only 136 features — a stale/partial extract, not the county's fabric
    // (the B1551616 "title is never the measurement" trap) — this layer is the county's real one.
    state: "GA", label: "Bulloch County (Statesboro), GA",
    layerUrl: "https://services6.arcgis.com/XxfLDid4CNOqpdhy/arcgis/rest/services/Parcelswithparcelno/FeatureServer/0",
    idField: "PARCEL_NO",
    help: "Bulloch County parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_camden: {
    // VERIFIED LIVE 2026-09-23 from this sandbox: 31,649 parcel polygons, esriGeometryPolygon,
    // extent -81.94..-81.40 / 30.71..31.17 (Kingsland/St. Marys). ⛔ The dispatch's own MapServer
    // URL advertises `capabilities: "Map"` only (no Query) — `/query` 400s on it. The SAME data
    // is also published as a FeatureServer (`capabilities: "Query,ChangeTracking"`) at the
    // identical path; wired to that instead so search/identify actually work.
    state: "GA", label: "Camden County, GA",
    layerUrl: "https://services2.arcgis.com/PYn6bWCjT6bhw1z3/arcgis/rest/services/Camden_County_Parcels/FeatureServer/0",
    idField: "PARCEL_NO",
    help: "Camden County parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_tift: {
    // NEW-1 (2026-09-24) — Southern Georgia Regional Commission (SGRC), a real, current county
    // parcel service (measured live from Michael's Chrome at the planyr.io origin: 19,194 parcel
    // polygons opening fine when fetched directly at sgrcmaps.com) that sends NO
    // Access-Control-Allow-Origin header at all — the fetch fails only from planyr.io, with no
    // ACAO header on the response. So this is the first county wired through the same-origin
    // /gis-proxy/ pass-through (functions/gis-proxy/[[path]].js) rather than a direct https:// URL
    // — the browser talks to planyr.io, which relays server-side, where CORS does not apply.
    // SGRC's same host also carries Atkinson, Ben Hill, Berrien, Brooks, Coffee, Cook, Echols,
    // Irwin, Lanier, Pierce and Turner under sibling `/alma/rest/services/<County>/` paths — see
    // docs/STATEWIDE-PARCELS.md's "GIS pass-through" section; only Tift is wired this session.
    // ⛔ VERIFIED LIVE THROUGH THE DEPLOYED PROXY on this PR's Cloudflare preview build (this
    // sandbox reaches the Pages Function fine; the upstream fetch happens server-side in
    // Cloudflare, so sgrcmaps.com's own egress block on this sandbox never applies to it):
    // /MapServer/0?f=json returns real layer metadata (fields OBJECTID/ParcelNum/OwnerName/
    // Situs/QPLINK, esriGeometryPolygon); /query?returnCountOnly=true returns exactly 19,194,
    // matching the dispatch's own count; a point query at Tifton (31.4504, -83.5085) returns a
    // real parcel (OBJECTID 18560, ParcelNum "T044  082", OwnerName "TIFTON DREAM VISION
    // PROPERTIES, LLC", Situs "212 E 5TH ST"). idField/addrField below are this measurement, not
    // a guess.
    state: "GA", label: "Tift County, GA",
    layerUrl: "/gis-proxy/www.sgrcmaps.com/alma/rest/services/Tift/Tift_Parcels/MapServer/0",
    idField: "ParcelNum", addrField: "Situs",
    help: "Tift County parcels (Southern Georgia Regional Commission, reached through Planyr's own same-origin relay — the county's server sends no cross-origin header). Search by parcel number or a site address.",
  },

  /* ═══ NEW-2 (2026-09-23) — ELEVEN MORE GEORGIA COUNTIES, from Michael's own signed-in Chrome on
   * planyr.io (so CORS was measured, not just reachability) — amends B1870704/NEW-1 above, whose
   * "13 deliberately not wired" list this SHRINKS to two (Long, Walton — neither has a usable public
   * parcel source; see the header note attached to this session's B# in BACKLOG.md). Four of
   * NEW-1's "county-owned host this build environment blocks" reads were themselves incomplete —
   * Forsyth's real host is `/gis2/`, Clayton's is `weba.co.clayton.ga.us:5443`, Coweta's is
   * `cccjcgiswa`, Glynn's is a `webadaptor` path — all four answer live from a real browser. Every
   * row below was validated end to end from that browser: `queryAtPoint` at a real parcel centroid,
   * then an id search AND an address search through the app's own Map Finder search box — not just
   * a metadata/count probe. Two field-mapping quirks that are NOT bugs: Glynn and Screven publish no
   * address column at all (id search only, addrField left unset); Bryan and Bartow publish a
   * DECOMPOSED situs (house number in one column, street name in another, no combined column) — the
   * street-name column is wired as addrField so a street search still works, a full "123 Main St"
   * search will not. `ga_dekalb`/`ga_bibb`/`ga_bulloch`/`ga_camden` (NEW-1's own rows) were
   * RE-MEASURED live and left untouched — this pass's rows are strong but not proven stronger. ═══ */
  ga_forsyth: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 105,480 parcel polygons.
    // queryAtPoint at a real parcel centroid near Cumming resolved correctly; an id search and a
    // street-address search through the Map Finder search box both returned real lots.
    state: "GA", label: "Forsyth County, GA",
    layerUrl: "https://geo.forsythco.com/gis/rest/services/Public/Tax_Parcel/FeatureServer/0",
    idField: "PARCELID", addrField: "SITEADDRESS",
    help: "Forsyth County tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_henry: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 103,537 parcel polygons.
    // The slowest of the eleven to click-identify (about 1.5s), still comfortably inside the 8s
    // fetch timeout. queryAtPoint + id/address search all confirmed near McDonough.
    state: "GA", label: "Henry County, GA",
    layerUrl: "https://arcgis.co.henry.ga.us/server/rest/services/Parcels/MapServer/12",
    idField: "PARCEL_NO", addrField: "FULLADDRES",
    help: "Henry County tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_clayton: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 92,100 parcel polygons. Host
    // is `weba.co.clayton.ga.us` on a non-standard port (5443) — this sandbox's egress policy
    // blocks it, but it answers cleanly from a real browser (queryAtPoint + both search modes
    // confirmed near Jonesboro).
    state: "GA", label: "Clayton County, GA",
    layerUrl: "https://weba.co.clayton.ga.us:5443/server/rest/services/TaxAssessor/Parcels/MapServer/0",
    idField: "PARCELID", addrField: "SITEADDRES",
    help: "Clayton County tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_cherokee: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 116,022 parcel polygons.
    // queryAtPoint + id/address search confirmed near Canton, plus the Woodstock overlap point
    // against `ga_cobb` (both rectangles' bboxes reach it — this county's own query answers there).
    state: "GA", label: "Cherokee County, GA",
    layerUrl: "https://gis.cherokeecountyga.gov/arcgis/rest/services/MainLayers/MapServer/1",
    idField: "PIN", addrField: "Property_Address",
    help: "Cherokee County tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_coweta: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 64,060 parcel polygons. Host
    // is the county's `cccjcgiswa` GIS server — blocked from this sandbox, answers cleanly from a
    // real browser (queryAtPoint + both search modes confirmed near Newnan).
    state: "GA", label: "Coweta County, GA",
    layerUrl: "https://coweta-gis-web.coweta.ga.us/arcgis/rest/services/Hosted/ParcelPropertyValues/FeatureServer/0",
    idField: "parcel_id", addrField: "streetaddress",
    help: "Coweta County property & tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_glynn: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 46,503 parcel polygons. Host
    // is a `webadaptor` path on the county's own GIS server — blocked from this sandbox, answers
    // cleanly from a real browser. No address column on this layer at all — id search only.
    state: "GA", label: "Glynn County, GA",
    layerUrl: "https://gis-web.glynncounty-ga.gov/gis-server/rest/services/Parcels/Parcels/FeatureServer/0",
    idField: "PARCEL_ID",
    help: "Glynn County tax parcels (county GIS). Search by parcel ID — this layer has no address column.",
  },
  ga_screven: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 10,979 parcel polygons —
    // smallest of the eleven. Published on the Coastal Regional Commission's shared GIS host
    // (maps.crc.ga.gov), same convention `ga_liberty` below uses. No address column — id only.
    state: "GA", label: "Screven County, GA",
    layerUrl: "https://maps.crc.ga.gov/crcarcgis/rest/services/Screven/ScrevenParcels/MapServer/0",
    idField: "parcel_no",
    help: "Screven County tax parcels (county GIS via the Coastal Regional Commission). Search by parcel number — this layer has no address column.",
  },
  ga_bryan: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 23,200 parcel polygons.
    // ⛔ This server answers HTTP 200 with `{error:{code:400,message:"Pagination is not
    // supported."}}` to ANY query carrying `resultRecordCount` — every ordinary search — so the
    // search box could not have worked here without arcgis.js's queryFeatures pagination
    // fallback (see that module). The click path (queryAtPoint, no pagination params) always
    // worked; both fallback calls (ids-only, then by objectIds) were measured working on this
    // server. Layer is PropertyDetails/0 — the dispatch's own Parcels/MapServer path does not
    // exist on this host. addrField is the decomposed street-name column (no combined situs).
    state: "GA", label: "Bryan County, GA",
    layerUrl: "https://bryangis.bryan-county.org/arcgis/rest/services/PropertyDetails/MapServer/0",
    idField: "PARCEL_NO", addrField: "STREET_NAM",
    help: "Bryan County tax parcels (county GIS). Search by parcel ID or a street name.",
  },
  ga_liberty: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 28,170 parcel polygons.
    // Published on the same Coastal Regional Commission shared GIS host as `ga_screven` — the
    // dispatch's own `gis.libertycountyga.com` host did not connect at all from that Chrome; this
    // is a genuinely different, working source.
    state: "GA", label: "Liberty County, GA",
    layerUrl: "https://maps.crc.ga.gov/crcarcgis/rest/services/Liberty/Parcels/MapServer/0",
    idField: "Parcel_Number", addrField: "Property_Address",
    help: "Liberty County tax parcels (county GIS via the Coastal Regional Commission). Search by parcel number or a site address.",
  },
  ga_bartow: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 63,688 parcel polygons.
    // Decomposed situs (no combined column) — addrField is the street-name column, same shape as
    // `ga_bryan`.
    state: "GA", label: "Bartow County, GA",
    layerUrl: "https://www.bartowgis.org/arcgis/rest/services/AGOServices/BartowLand/FeatureServer/2",
    idField: "PARCELID", addrField: "STREET_NAM",
    // NEW-3 (2026-11) — the house number is its own column (HOUSE_NO, an integer; 0 = none), so the card had no address at all and "384 Old Grassdale" found nothing.
    // `STREET_NAM` is cut at 25 characters by the county ("ADAIRSVILLE PLEASANT VALL"): a typed full name still matches by contains-LIKE on the part that is there.
    addrParts: { num: "HOUSE_NO", name: "STREET_NAM" },
    help: "Bartow County tax parcels (county GIS). Search by parcel ID or a site address.",
  },
  ga_cobb: {
    // MEASURED on Michael's own Chrome, planyr.io origin, 2026-09-23: 279,635 parcel polygons —
    // largest of the eleven. queryAtPoint + id/address search confirmed near Marietta, plus the
    // north-Marietta overlap point against `ga_cherokee` (this county's own query answers there,
    // not the neighbouring one).
    state: "GA", label: "Cobb County, GA",
    layerUrl: "https://gis.cobbcounty.gov/gisserver/rest/services/tax/taxassessorsdaily/MapServer/0",
    idField: "PIN", addrField: "SITUS_ADDR",
    help: "Cobb County tax assessor parcels (county GIS). Search by parcel ID or a site address.",
  },

  /* ═══ NEW-1 (2026-09-24, third pass) — 34 MORE GEORGIA COUNTIES WIRED, via regional-commission
   * and county-run ArcGIS Online layers. This dispatch amends B1870704, the same item the
   * 2026-09-23 first and second passes (ga_dekalb..ga_camden above) amended. Assessors here mostly
   * sit behind qPublic (Schneider's viewer, Cloudflare-bot-walled, no public API) — the real data
   * is republished by the Georgia Association of Regional Commissions (org Ug5xGQbHsD8zuZzM),
   * Southern Georgia RC (org HA2thkMWRBDb77XN), VALOR (org fYt1jp3hqamxgSvI), or the county's own
   * GIS shop, as the same WinGAP parcel export the assessor's own site draws from. ⛔ EVERY ROW
   * BELOW COULD NOT BE RE-VERIFIED FROM THIS SANDBOX — every host is blocked by this build
   * environment's egress policy, same wall as every self-hosted county server in this file. They
   * were instead MEASURED from Michael's own signed-in Chrome at the planyr.io origin on
   * 2026-09-24 (service JSON, returnCountOnly, returnExtentOnly with outSR=4326, extent checked
   * inside the county) and are recorded here as reported, not independently re-derived — the
   * live-verify item on this batch is the check that closes that gap. Full session record,
   * including the six counties with no usable public parcel source found (Walton, Douglas,
   * Houston, Floyd, Carroll, Gordon) and the Walker/Dade mislabeling, is in
   * docs/STATEWIDE-PARCELS.md's dated 2026-09-24 section. ═══ */
  ga_richmond: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 84,925 parcel polygons, last edited live county server.
    // Augusta-Richmond consolidated government; MapServer, county-run host, CORS measured OK from his browser.
    state: "GA", label: "Richmond County (Augusta), GA",
    layerUrl: "https://gismap.augustaga.gov/arcgis/rest/services/Map_LayersTS/MapServer/316",
    help: "Richmond County (Augusta) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_whitfield: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 46,673 parcel polygons, last edited live county server.
    // County-run host, CORS OK.
    state: "GA", label: "Whitfield County (Dalton), GA",
    layerUrl: "https://gis.whitfieldcountyga.com/server/rest/services/Parcels_and_Development/MapServer/4",
    idField: "PARCEL_FUL", pinIdField: true, addrField: "address1",
    help: "Whitfield County (Dalton) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_hall: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 91,921 parcel polygons, last edited live county server.
    // Layer 1 "Parcel Boundary" on the county's own GeneralTab service; CORS OK.
    state: "GA", label: "Hall County (Gainesville), GA",
    layerUrl: "https://hallgis.hallcounty.org/arcgis/rest/services/GeneralTab/MapServer/1",
    idField: "PIN", pinIdField: true,
    help: "Hall County (Gainesville) parcels (Esri-hosted). Search by PIN.",
  },
  ga_effingham: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 32,941 parcel polygons, last edited 2024-10.
    state: "GA", label: "Effingham County, GA",
    layerUrl: "https://services5.arcgis.com/9Z9r3rLUCq0SjsRb/arcgis/rest/services/Effingham_County_GA_Parcels/FeatureServer/0",
    idField: "PARCEL_NO", pinIdField: true, addrField: "address1",
    help: "Effingham County parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_fayette: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 49,104 parcel polygons, last edited daily.
    state: "GA", label: "Fayette County, GA",
    layerUrl: "https://services5.arcgis.com/Hg5aLg4LtSINzVWa/arcgis/rest/services/Parcels_Data_SAGES/FeatureServer/0",
    idField: "PARCEL_NO", pinIdField: true, addrField: "single_line_address",
    help: "Fayette County parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_spalding: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 33,700 parcel polygons, last edited daily.
    state: "GA", label: "Spalding County (Griffin), GA",
    layerUrl: "https://services5.arcgis.com/IBG8fFojdkoiHAvQ/arcgis/rest/services/Parcels_Public_View/FeatureServer/1",
    idField: "PARCEL_ID", pinIdField: true,
    help: "Spalding County (Griffin) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_newton: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 45,755 parcel polygons, last edited 2022-02.
    state: "GA", label: "Newton County (Covington), GA",
    layerUrl: "https://services1.arcgis.com/qTQ6qYkHpxlu0G82/arcgis/rest/services/Newton_Parcels/FeatureServer/0",
    idField: "PARCEL_NO", pinIdField: true, addrField: "ParcelAddr",
    help: "Newton County (Covington) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_barrow: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 35,234 parcel polygons, last edited 2022-03.
    // Layer 30 of the Greater Athens regional commission's shared service — see ga_oconee below, which shares this same FeatureServer at a different layer id (not a URL conflict; each layer has its own id).
    state: "GA", label: "Barrow County (Winder), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Greater_Athens_All_WFL1/FeatureServer/30",
    idField: "Parcel_no", pinIdField: true, addrField: "address1",
    help: "Barrow County (Winder) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_oconee: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 19,068 parcel polygons, last edited 2022-03.
    // Layer 32 of the same Greater Athens regional-commission service ga_barrow rides at layer 30.
    state: "GA", label: "Oconee County (Watkinsville), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Greater_Athens_All_WFL1/FeatureServer/32",
    idField: "PARCELID", pinIdField: true,
    help: "Oconee County (Watkinsville) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_butts: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 13,065 parcel polygons, last edited 2024-09.
    state: "GA", label: "Butts County (Jackson, GA), GA",
    layerUrl: "https://services6.arcgis.com/NJH5XZkcw7MLsnAI/arcgis/rest/services/Parcels_Butts_County_GA/FeatureServer/0",
    idField: "GSI_PIN", pinIdField: true,
    help: "Butts County (Jackson, GA) parcels (Esri-hosted). Search by PIN.",
  },
  ga_monroe: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 16,707 parcel polygons, last edited 2025-08.
    state: "GA", label: "Monroe County (Forsyth, GA), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Monroe_County_Tax_Parcels/FeatureServer/0",
    idField: "PARCELID", pinIdField: true,
    help: "Monroe County (Forsyth, GA) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_troup: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 35,511 parcel polygons, last edited 2026-02.
    state: "GA", label: "Troup County (LaGrange), GA",
    layerUrl: "https://services6.arcgis.com/WjqAE1SlQxuk7dsk/arcgis/rest/services/Troup_County_GA_Parcel_Feature_Layer/FeatureServer/0",
    idField: "parcelnumb", pinIdField: true,
    help: "Troup County (LaGrange) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_peach: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 14,431 parcel polygons, last edited 2026-09.
    state: "GA", label: "Peach County (Fort Valley), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Peach_County_Parcels/FeatureServer/5",
    idField: "PARCELS", pinIdField: true,
    help: "Peach County (Fort Valley) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_muscogee: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 70,625 parcel polygons, last edited 2019-01.
    // 2019 snapshot — old, but within this repo's 5-year staleness bar; say so in the help text.
    state: "GA", label: "Muscogee County (Columbus), GA",
    layerUrl: "https://services2.arcgis.com/hKwZvjnqryeqGRIt/arcgis/rest/services/Layers/FeatureServer/2",
    idField: "TaxPIN", pinIdField: true,
    help: "Muscogee County (Columbus) parcels (Esri-hosted). Search by PIN.",
  },
  ga_morgan: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 12,190 parcel polygons, last edited 2018-11.
    // 2018 snapshot — old, but within this repo's 5-year staleness bar; say so in the help text.
    state: "GA", label: "Morgan County (Madison, GA), GA",
    layerUrl: "https://services9.arcgis.com/mr2xH531NAL4tt7e/arcgis/rest/services/Parcels/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Morgan County (Madison, GA) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_baldwin: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 21,411 parcel polygons, last edited 2021-03.
    state: "GA", label: "Baldwin County (Milledgeville), GA",
    layerUrl: "https://services7.arcgis.com/Da8HZMsU25Hzzob3/arcgis/rest/services/Parcel_Layer/FeatureServer/1",
    help: "Baldwin County (Milledgeville) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_brantley: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 13,301 parcel polygons, last edited 2025-10.
    state: "GA", label: "Brantley County, GA",
    layerUrl: "https://services3.arcgis.com/86pyA5PND5NdokIc/arcgis/rest/services/Brantley_Parcels_view/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Brantley County parcels (Esri-hosted). Search by parcel number.",
  },
  ga_charlton: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 7,357 parcel polygons, last edited 2023-07.
    state: "GA", label: "Charlton County, GA",
    layerUrl: "https://services3.arcgis.com/fYt1jp3hqamxgSvI/arcgis/rest/services/Parcels_Charlton_County/FeatureServer/7",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Charlton County parcels (Esri-hosted). Search by parcel number.",
  },
  ga_clay: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 3,063 parcel polygons, last edited 2024-05.
    state: "GA", label: "Clay County (Fort Gaines), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Clay_County_Parcels_10_23/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Clay County (Fort Gaines) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_cook: {
    // B2316720 (2026-10-19) — REPLACED the Adel-only Esri layer (Map__Adel_Overview_WFL1, 5,103 parcels): re-measured 2026-10-19, 0 of 5 spread
    // interior points of the county returned a lot (it covers the city of Adel only). Now the Southern Georgia Regional Commission's countywide
    // layer through /gis-proxy: 10,432 parcels, extent -83.58..-83.28 / 31.03..31.35, 4/5 interior and 4/4 near-county-line points hit.
    state: "GA", label: "Cook County, GA",
    layerUrl: "/gis-proxy/www.sgrcmaps.com/alma/rest/services/Cook/Cook_Parcels/MapServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Cook County parcels (Southern Georgia Regional Commission). Search by parcel number.",
  },
  ga_crawford: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 8,186 parcel polygons, last edited 2026-09.
    state: "GA", label: "Crawford County (Knoxville), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/CrawfordCountyParcels_Jan2026/FeatureServer/0",
    idField: "PARCELNO", pinIdField: true,
    help: "Crawford County (Knoxville) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_crisp: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 12,351 parcel polygons, last edited 2022-03.
    state: "GA", label: "Crisp County (Cordele), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/CrispParcels/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Crisp County (Cordele) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_dade: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 7,811 parcel polygons, last edited 2026-07.
    // ⛔ Do not confuse with `Walker_Parcels_2026LLLT/4` on a different AGOL org — same 7,811-feature count and Dade's own extent under a Walker-County-sounding name; that layer is Dade's data mislabeled, not a real Walker County source, and is deliberately not wired anywhere.
    state: "GA", label: "Dade County (Trenton), GA",
    layerUrl: "https://services.arcgis.com/UnTXoPXBYERF0OH6/arcgis/rest/services/Dade_Parcels_2020LLLT/FeatureServer/5",
    idField: "PARCEL_NO", pinIdField: true, addrField: "parcelAddress",
    help: "Dade County (Trenton) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_dooly: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 7,277 parcel polygons, last edited 2022-03.
    state: "GA", label: "Dooly County (Vienna), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Dooly_County_Parcels/FeatureServer/14",
    idField: "Parcel_No", pinIdField: true,
    help: "Dooly County (Vienna) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_echols: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 2,206 parcel polygons, last edited 2026-06.
    state: "GA", label: "Echols County (Statenville), GA",
    layerUrl: "https://services5.arcgis.com/HA2thkMWRBDb77XN/arcgis/rest/services/Echols_Tax_Parcels/FeatureServer/11",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Echols County (Statenville) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_emanuel: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 15,107 parcel polygons, last edited 2026-08.
    state: "GA", label: "Emanuel County (Swainsboro), GA",
    layerUrl: "https://services8.arcgis.com/oi3j4zWzPc3hzTpc/arcgis/rest/services/Emanuel_Parcels_view/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Emanuel County (Swainsboro) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_evans: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 6,672 parcel polygons, last edited 2023-01.
    state: "GA", label: "Evans County (Claxton), GA",
    layerUrl: "https://services6.arcgis.com/vgwS5Le2XfU2EPjI/arcgis/rest/services/EvansBasemap/FeatureServer/0",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Evans County (Claxton) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_greene: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 17,735 parcel polygons, last edited 2025-09.
    state: "GA", label: "Greene County (Greensboro), GA",
    layerUrl: "https://services7.arcgis.com/QbbsWI5nIfBp4cMB/arcgis/rest/services/Parcel_Regions_w_WinGAP_view/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    help: "Greene County (Greensboro) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_lanier: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 5,968 parcel polygons, last edited 2025-12.
    state: "GA", label: "Lanier County (Lakeland), GA",
    layerUrl: "https://services5.arcgis.com/HA2thkMWRBDb77XN/arcgis/rest/services/Lanier_Parcels/FeatureServer/23",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Lanier County (Lakeland) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_meriwether: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 16,511 parcel polygons, last edited 2023-06.
    state: "GA", label: "Meriwether County (Greenville, GA), GA",
    layerUrl: "https://services9.arcgis.com/Xv8vRekQ4FVHSSIe/arcgis/rest/services/MeriwetherParcels/FeatureServer/0",
    idField: "Parcel_No", pinIdField: true,
    // NEW-1 — Parcel_No is SPACE-PADDED in the data ("023    012", "069A   009"); `idPadded` lets a typed "023012" match across the gap (parcelQuery.idLikePattern).
    idPadded: true,
    // NEW-2 — the situs is split across house_no (0 = none) / stdirect / street_nam / sttype / zip. address1 / city / state are the MAILING address: never situs.
    addrParts: { num: "house_no", dir: "stdirect", name: "street_nam", sfx: "sttype", zip: "zip" },
    help: "Meriwether County (Greenville, GA) parcels (Esri-hosted). Search by parcel number or address.",
  },
  ga_sumter: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 16,415 parcel polygons, last edited 2026-07.
    // Layer 9 of a regional-commission service whose title is about trails, not parcels — same B1551616 "title is never the measurement" trap other GA rows have already hit; the layer itself is the county's real parcel fabric.
    state: "GA", label: "Sumter County (Americus), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/Trails_and_Bike_Routes_in_Sumter_County_WFL1/FeatureServer/9",
    idField: "PARCELID", pinIdField: true, addrField: "SITEADDRES",
    help: "Sumter County (Americus) parcels (Esri-hosted). Search by parcel number or a site address.",
  },
  ga_turner: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 5,714 parcel polygons, last edited 2026-01.
    // Service name really is "TunerParcels" (sic) — not a typo introduced here.
    state: "GA", label: "Turner County (Ashburn), GA",
    layerUrl: "https://services5.arcgis.com/HA2thkMWRBDb77XN/arcgis/rest/services/TunerParcels/FeatureServer/4",
    idField: "Parcel_No", pinIdField: true,
    help: "Turner County (Ashburn) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_twiggs: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 6,832 parcel polygons, last edited 2026-01.
    state: "GA", label: "Twiggs County (Jeffersonville), GA",
    layerUrl: "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/TwiggsParcels_Jan2026/FeatureServer/16",
    idField: "PARCELID", pinIdField: true,
    help: "Twiggs County (Jeffersonville) parcels (Esri-hosted). Search by parcel number.",
  },
  ga_ware: {
    // MEASURED from Michael's own Chrome at the planyr.io origin, 2026-09-24 (this sandbox's egress
    // policy blocks this host): 23,119 parcel polygons, last edited 2026-09-22.
    state: "GA", label: "Ware County (Waycross), GA",
    layerUrl: "https://services9.arcgis.com/XAyIBOsw3fLfDjTY/arcgis/rest/services/WareCounty_Base_gdb/FeatureServer/38",
    idField: "PARCEL_NO", pinIdField: true,
    help: "Ware County (Waycross) parcels (Esri-hosted). Search by parcel number.",
  },

  /* ⛔ B1339920 (2026-09-12) — THIS ENTRY WAS PREVIOUSLY THE ONLY AZ ROW, AND ITS BBOX REACHES
   * PHOENIX. `az_pinal`'s bbox is Pinal's own measured data extent (32.5–33.47 lat), which overlaps
   * the southern edge of Maricopa County — Phoenix (33.4484, -112.0740) falls inside it, so with no
   * `az_maricopa` entry ever configured, every Phoenix click routed here and queried a service that
   * genuinely has no Phoenix parcels (measured live: zero features). The bbox itself is correct for
   * Pinal (Casa Grande / Apache Junction still resolve here, both verified below) — the missing
   * piece was Maricopa's OWN entry, added immediately after this one, so Phoenix/Mesa/Surprise/
   * Buckeye route to the county that actually holds their parcels instead. See `az_maricopa` below. */
  az_pinal: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 286,959 parcel polygons, count query 523ms,
    // 74 fields. Published by the City of Maricopa's own GIS account (owner CityOfMaricopa) —
    // confirmed to cover the WHOLE county, not just the city, by three geometry-verified spread
    // points 50-80 miles apart (Casa Grande / Apache Junction area / San Tan Valley area) all
    // returning real parcels with real owner names.
    state: "AZ", label: "Pinal County, AZ",
    layerUrl: "https://services7.arcgis.com/MlfUGd2UJYefAS7v/arcgis/rest/services/TaxParcel_8_26/FeatureServer/0",
    idField: "PARCELID", addrField: "SITEADDRES",
    help: "Pinal County tax parcels (Esri-hosted). Search by parcel ID or a site address.",
  },
  az_maricopa: {
    // B1339920 — MEASURED LIVE from Michael's own browser 2026-09-11 evening Central (this
    // sandbox's egress policy blocks gis.maricopa.gov — see countiesProvenance.js). 1,760,396
    // parcel polygons, capabilities "Map,Query,Data". Layer 1 ("Parcel") — layer 0 ("Subdivision")
    // is a different layer, not the parcel fabric, do not wire it. Four spread points across the
    // whole county all answered with real parcels: Phoenix (221ms, APN 11221001), Mesa (108ms, APN
    // 13837006A), Surprise (110ms, APN 50118550), Buckeye (102ms, APN 40022114, "705 E EDISON AVE").
    // This is the county's OWN authoritative GIS host, not a third-party republication.
    state: "AZ", label: "Maricopa County, AZ",
    layerUrl: "https://gis.maricopa.gov/arcgis/rest/services/IndividualService/Parcel/MapServer/1",
    idField: "APN", addrField: "PropertyFullStreetAddress",
    help: "Maricopa County (Phoenix) tax parcels (county GIS). Search by APN or a site address.",
  },
  mo_clay: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 98,112 parcel polygons, count query 570ms,
    // 40 fields.
    state: "MO", label: "Clay County, MO",
    layerUrl: "https://services7.arcgis.com/3c8lLdmDNevrTlaV/arcgis/rest/services/ClayCountyParcelService/FeatureServer/0",
    idField: "parcel_id", addrField: "situs_display",
    help: "Clay County parcels (county GIS, Esri-hosted). Search by parcel ID or a site address.",
  },
  sc_greenville: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 215,484 parcel polygons, count query 387ms,
    // 55 fields. Replaces the previously-declined `Parcel_Sizes_2018_WFL1` (2018 vintage AND a
    // derived-acreage layer, not the parcel layer itself).
    state: "SC", label: "Greenville County, SC",
    layerUrl: "https://services.arcgis.com/zTM0LZtJeE1HzO09/arcgis/rest/services/kx_greenville_county_sc_tax_parcel_SHP/FeatureServer/0",
    idField: "PIN",
    help: "Greenville County tax parcels (Esri-hosted). Search by PIN or a site address.",
  },
  ia_polk: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 219,672 parcel polygons, count query 291ms,
    // 49 fields. Previously "not found" (docs/STATEWIDE-PARCELS.md, routes 1-2 only, 2026-09-10).
    state: "IA", label: "Polk County, IA",
    layerUrl: "https://services.arcgis.com/lcU85Lh3UvDs5Naw/arcgis/rest/services/PolkParcelsValues5_28_2026/FeatureServer/0",
    idField: "PIN",
    help: "Polk County (Des Moines) parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },
  pa_lehigh: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 127,043 parcel polygons ("Parcel Boundaries",
    // layer 1), count query 451ms, 21 fields. Replaces the previously-declined `ATestParcel` —
    // same underlying ArcGIS service CONTAINER (a publisher naming quirk, confirmed by inspecting
    // the service directly): layer 0 is an unrelated "Owner" POINT layer; layer 1, wired here, is
    // a real, current, 127,043-feature POLYGON parcel layer whose own AGOL item is titled "Parcels
    // - PA - Lehigh County", not "ATestParcel".
    state: "PA", label: "Lehigh County, PA",
    layerUrl: "https://services1.arcgis.com/XWDNR4PQlDQwrRCL/ArcGIS/rest/services/ATestParcel/FeatureServer/1",
    idField: "PIN", addrField: "SITUS_ADDR_NUM",
    help: "Lehigh County parcels (Esri-hosted). Search by PIN or a site address.",
  },
  nm_bernalillo: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 257,283 parcel polygons, count query 304ms,
    // 16 fields. Published by the City of Albuquerque's GIS (owner agis_CABQ) for the county's
    // own use. Previously "not found" (docs/STATEWIDE-PARCELS.md, routes 1-2 only, 2026-09-10).
    state: "NM", label: "Bernalillo County, NM",
    layerUrl: "https://services.arcgis.com/CWv1abTnC3urn4bV/arcgis/rest/services/berncoparcels_forIDO/FeatureServer/0",
    idField: "UPC", addrField: "SITUSADD",
    help: "Bernalillo County (Albuquerque) parcels (Esri-hosted). Search by UPC (Uniform Parcel Code) or a site address.",
  },
  il_kane: {
    // VERIFIED LIVE 2026-09-11 from this sandbox: 187,336 parcel polygons, count query 336ms,
    // 48 fields.
    state: "IL", label: "Kane County, IL",
    layerUrl: "https://services1.arcgis.com/oRKmdBXD6EbdmVgJ/arcgis/rest/services/KaneCo_IL_Parcels_LegalDescription/FeatureServer/0",
    idField: "PIN", addrField: "SiteAddress",
    help: "Kane County parcels (county GIS, Esri-hosted). Search by PIN or a site address.",
  },

  /* ═══ B1583296 — CITY OF DETROIT, city-scoped (see cityScopes.js) ═══════════════════════════
   * `Detroit_MP_Parcel_Authoritative` was correctly REJECTED as a Wayne County candidate
   * (docs/STATEWIDE-PARCELS.md, B1551617/B1574258): it is the City of Detroit only and would
   * silently return nothing across most of the county. Wayne County itself has no county-wide
   * source wired (three discovery routes found none — same doc), so this key is reached ONLY via
   * `cityScopeAnswer`'s point-in-Detroit-boundary test, never via a bbox/name match on "Wayne."
   * VERIFIED LIVE 2026-09-11 evening Central (Michael's own browser): a point query at downtown
   * Detroit (42.3314, -83.0458) returned a real parcel with 46 populated fields. Field list
   * confirmed live from this sandbox 2026-09-12 (services2.arcgis.com is reachable here):
   * `parcel_id` and `address` are real fields on the layer. */
  mi_detroit: {
    state: "MI", label: "City of Detroit, MI",
    layerUrl: "https://services2.arcgis.com/PpbvckyUgaYqseNQ/arcgis/rest/services/Detroit_MP_Parcel_Authoritative/FeatureServer/0",
    idField: "parcel_id", addrField: "address",
    help: "City of Detroit parcels (city GIS, Esri-hosted) — searches are limited to the city limits, not all of Wayne County. Search by parcel ID or a site address.",
  },

  /* ═══ NEW-1/NEW-3/NEW-4/NEW-5 (2026-09-15) — South Dakota (Pennington), Pennsylvania (Luzerne +
   * Lackawanna) and Macomb, MI. All MEASURED LIVE from Michael's own browser 2026-09-15; this
   * sandbox's egress policy blocks the county-hosted ones (Luzerne, Lackawanna) but Pennington's
   * and Macomb's *.arcgis.com endpoints were independently confirmed reachable, with matching
   * field lists, directly from this sandbox the same day. ═══ */
  sd_pennington: {
    // MEASURED LIVE 2026-09-15: 52,547 parcel polygons, extent matching Pennington County (Rapid
    // City). Confirmed reachable from this sandbox too (services1.arcgis.com).
    state: "SD", label: "Pennington County, SD",
    layerUrl: "https://services1.arcgis.com/AhXvNWFdL7hH4TjJ/arcgis/rest/services/PenningtonParcels/FeatureServer/0",
    idField: "PIN",
    help: "Pennington County (Rapid City) parcels (county GIS, Esri-hosted). Search by parcel ID (PIN) or a site address.",
  },
  /* ⛔ MINNEHAHA COUNTY HAS A HOLE EXACTLY WHERE ITS OWN LARGEST CITY SITS — the worked example
   * behind the parcel-source vetting checklist's "city-hole" trap (see /CLAUDE.md → parcel-source
   * vetting). This county layer covers the RURAL REMAINDER only: MEASURED LIVE 2026-09-15, 23,044
   * polygons across the whole-county extent, but a point query at downtown Sioux Falls
   * (-96.7311, 43.5460) returns ZERO — not a right-of-way artifact (a rural point 15 miles away,
   * -96.95/43.75, returns a real parcel). The city publishes its OWN layer (`sd_siouxfalls`
   * immediately below, city-scoped — see cityScopes.js), checked BEFORE any county-level
   * resolution, so the two together are what Minnehaha County gets. Same two-tier shape as
   * Wayne/Detroit; the difference is Wayne has NO county-level source at all, while Minnehaha has
   * a real one with a city-shaped hole in it. */
  sd_minnehaha: {
    state: "SD", label: "Minnehaha County, SD",
    layerUrl: "https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0",
    idField: "MAP_ID", addrField: "FULL_ADDRESS",
    help: "Minnehaha County parcels (county GIS) — covers the county outside Sioux Falls' own city limits, which the city publishes separately. Search by parcel ID or a site address.",
  },
  /* City of Sioux Falls — city-scoped (see cityScopes.js). Fills the hole `sd_minnehaha` leaves
   * over its own downtown. MEASURED LIVE 2026-09-15: 67,022 polygons; ACREAGE is a real double
   * (unlike Lackawanna's StatedArea below, which is a formatted string). */
  sd_siouxfalls: {
    state: "SD", label: "City of Sioux Falls, SD",
    layerUrl: "https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1",
    idField: "TAG", addrField: "ADDRESS",
    help: "City of Sioux Falls parcels (city GIS, Esri-hosted) — searches are limited to the city limits, not all of Minnehaha County. Search by parcel tag or a site address.",
  },
  /* Luzerne County, PA. ⛔ LAYER 1 IS THE PARCEL (TAX PARCELS) LAYER on this service — layer 6 on
   * the SAME service is IMPROVEMENTS, a different table entirely, and must never be wired here.
   * MEASURED LIVE 2026-09-15: 176,385 polygons, extent matching Luzerne County. No address field
   * on this layer — left unset rather than invented; a missing addrField degrades to no address
   * search (see the ID_RE / detectField auto-detection note near the top of this file), never a
   * guessed column. */
  pa_luzerne: {
    state: "PA", label: "Luzerne County, PA",
    layerUrl: "https://gis.luzernecounty.org/server/rest/services/PublicMap/MapServer/1",
    idField: "PIN",
    help: "Luzerne County tax parcels (county GIS). Search by parcel ID (PIN) — no address search; this layer carries no address field.",
  },
  /* Lackawanna County, PA. Esri PARCEL-FABRIC schema, not a normal assessor layer — `Name` (not
   * `PIN`/`APN`) holds the 13-digit parcel PIN and is the idField. ⛔ `StatedArea` holds acreage as
   * a STRING WITH A UNIT SUFFIX ("2.005 ac", "49.874 ac") — never parse it as a bare number if a
   * future acreage readout consumes it. It is harmless today: `appraisal.js`'s `GIS_ACRE_RE`
   * requires literal "gis_area"/"acre" fragments and does not match "StatedArea", so this layer's
   * acreage-shaped field is correctly invisible to that auto-detection. `Type_` is null on every
   * sampled row. MEASURED LIVE 2026-09-15: 103,145 polygons, extent matching Lackawanna County.
   * Do NOT use the sibling `GISViewer/ParcelsPINs` service — identical count, identical fabric
   * schema, no added value. */
  pa_lackawanna: {
    state: "PA", label: "Lackawanna County, PA",
    layerUrl: "https://gis.lackawannacounty.org/arcgis/rest/services/GISViewer/Parcels/FeatureServer/0",
    idField: "Name",
    help: "Lackawanna County tax parcels (county GIS, Esri parcel-fabric schema). Search by parcel PIN — no address search; this layer carries no address field.",
  },
  /* Macomb County, MI — the third county of metro Detroit; previously had no parcel source at all.
   * ⛔ LAYER ID IS 10, NOT 0 — layer 0 does not exist on this service ("Invalid URL"); the service
   * exposes exactly one layer, id 10, "Macomb County Tax Parcels". MEASURED LIVE 2026-09-15:
   * 332,971 polygons, extent matching Macomb County; confirmed reachable with a matching field
   * list directly from this sandbox too (services6.arcgis.com). No city hole — four spread points
   * (Warren, Sterling Heights, Mount Clemens, Romeo) all resolved correctly.
   * ⛔ PROVENANCE RISK: published under a PERSONAL ArcGIS Online account, not a county-org one —
   * the same shape as the Texas statewide source whose owner deleted it and broke the whole state
   * (docs/STATEWIDE-PARCELS.md). Flagged so a future staleness/vintage check knows to look here
   * first, and so a county-published replacement is preferred over this one if it ever appears. */
  mi_macomb: {
    state: "MI", label: "Macomb County, MI",
    layerUrl: "https://services6.arcgis.com/K0qS4r8AEJxrE8em/arcgis/rest/services/Macomb_County_Parcel_Data/FeatureServer/10",
    idField: "TAX_ID", addrField: "ADDRESS",
    help: "Macomb County tax parcels (Esri-hosted, personal AGOL account — see this entry's own code comment on vintage/removal risk). Search by tax ID or a site address.",
  },

  /* ═══ NEW-6/NEW-7 (2026-09-15) — Kansas City, MO, city-scoped and spanning FOUR counties
   * (Jackson, Clay, Platte, Cass), plus Independence, MO, city-scoped and wholly within Jackson.
   * See cityScopes.js's own header for why a city-scoped source needs no per-county branching: its
   * boundary ring test is county-agnostic, so one layer answers regardless of which county the
   * point falls in. mo_clay and mo_platte (above) remain each county's own wired source OUTSIDE
   * Kansas City's limits; inside them, the city layer takes precedence — the same precedence
   * cityScopeAnswer already gives mi_detroit over Wayne County. ═══ */
  mo_kansascity: {
    // MEASURED LIVE 2026-09-15: 203,425 polygons. The APN prefix (JA/CL/PL/…) names which county a
    // parcel is in, confirmed by three spread points — Crown Center (JA…, Jackson), north
    // KC/Northland (CL…, Clay), the airport (PL…, Platte) — all resolving through this ONE layer
    // via the boundary ring in cityScopes.js, never a per-county branch.
    state: "MO", label: "City of Kansas City, MO",
    layerUrl: "https://mapd.kcmo.org/kcgis/rest/services/AGOL/MapServer/6",
    idField: "APN", addrField: "ADDRESS",
    help: "City of Kansas City parcels (city GIS) — searches are limited to the city limits, which span Jackson, Clay, Platte and Cass counties. Search by APN or a site address.",
  },
  /* City of Independence, MO — city-scoped, wholly within Jackson County. Jackson County publishes
   * no open countywide parcel service (docs/STATEWIDE-PARCELS.md); Independence and Kansas City
   * together are what Jackson County gets — the rest of the county has no source wired, which is
   * an honest gap, not a defect. MEASURED LIVE 2026-09-15: 73,154 polygons, extent covering the
   * city (not the county). `Name` is confirmed as the idField — its live field-list alias reads
   * "Parcel APN", confirmed directly from this sandbox (services.arcgis.com), not a guess. */
  mo_independence: {
    state: "MO", label: "City of Independence, MO",
    layerUrl: "https://services.arcgis.com/sbDzK061dd6DNPHv/arcgis/rest/services/COI_Parcels_2_view/FeatureServer/0",
    idField: "Name", addrField: "SitusAddress",
    help: "City of Independence parcels (city GIS, Esri-hosted) — searches are limited to the city limits, not all of Jackson County. Search by parcel APN or a site address.",
  },
  /* NEW-1 (Memphis radius ×2) — SHELBY COUNTY, TN, countywide, on the Shelby County ASSESSOR OF PROPERTY's own certified
   * parcel service (`CERTParcel`, copyright "Shelby County Assessor of Property, Memphis, TN"). It is on the county's
   * `scgis.` server — NOT the Cloudflare-challenged `gis.shelbycountytn.gov` viewer B2289169 ruled out — and answers
   * token-free. This build sandbox's egress refuses the host, so it is relayed through `/gis-proxy` (allow-listed) and was
   * MEASURED THROUGH THE PR PREVIEW'S RELAY 2026-10-15: MapServer, Map/Query/Data, maxRecordCount 1000, TAXYR 2026; points
   * airport-east 35.03,-89.95 → 073088  00221 LIBERTY STREET MEMPHIS PARTNERS (54.79 ac); downtown → 002021  00001 COUNTY
   * OF SHELBY; Bartlett, Millington, Lakeland, Germantown (G0231   00121C) and Collierville (C0244   00853) all answer with
   * owner + situs. It covers Germantown and Collierville WITH owners, so their owner-less city scopes were folded in. */
  /* NEW-1 (Tennessee 95-county sweep, 2026-10-22) — OUTLINE FLOOR 17. The server's record cap is 1,000 and the outline layer draws one 512-px cell per request with no paging, so a cell holding more
   * than 1,000 lots silently drew only the first 1,000 (`exceededTransferLimit`, nothing said). MEASURED over the whole county on the exact Leaflet cell grid: at zoom 16, 18 of 1,911 cells exceed 1,000
   * (busiest 1,411, midtown/downtown Memphis); at zoom 17 the busiest cell holds 586. Same remedy as Davidson (`displayMinZoom`); pinned by test/tnOutlineDensity.test.js. */
  tn_shelby: {
    state: "TN", label: "Shelby County, TN",
    layerUrl: "/gis-proxy/scgis.shelbycountytn.gov/serverhigh/rest/services/Parcel/CERTParcel/MapServer/0",
    idField: "PARCELID", addrField: "PAR_ADDR1", idNormalizer: "tn-shelby", displayMinZoom: 17,
    help: "Shelby County Assessor of Property certified parcels (county GIS) — covers Memphis, Bartlett, Germantown, Collierville, Lakeland, Arlington, Millington and the unincorporated county. Search by parcel ID or a site address.",
  },
  /* NEW-1 (Memphis radius ×3) — CHESTER COUNTY, TN (Henderson), on the Chester County ASSESSOR OF PROPERTY's own parcel layer, served by
   * CaptureCAMA (the Tennessee Comptroller's assessment system) — the layer behind the Assessor's public AGOL web map
   * f214fb11968a4539bf128561ea61ecd6. B2289169's "no public source" was wrong. The Comptroller's statewide layer holds no Chester rows
   * (still in tn_statewide.excludedCounties). Host refused by the build sandbox, so relayed through /gis-proxy (allow-listed); MEASURED
   * THROUGH THE DEPLOYED RELAY 2026-10-16: MapServer layer 7 "Parcels_12", Map/Query/Data, 10,333 parcels, maxRecordCount 2000, token-free.
   * Henderson CROOK AVENUE 111 → 012033M I 01500, CITY OF HENDERSON, 0.394 ac; rural SILERTON ROAD 1280 → 012076 02700, 36.30 ac. Columns are
   * shapefile truncations: parcel id L15Parce_2 · owner GPDATA__OW · situs GPDATA__PR · GIS acres L15Parce_4 (appraisal.js reads them by name). */
  tn_chester: {
    state: "TN", label: "Chester County, TN",
    layerUrl: "/gis-proxy/gis.capturecama.com/arcgis/rest/services/ChesterTN/ChesterCapture/MapServer/7",
    idField: "L15Parce_2", addrField: "GPDATA__PR", idNormalizer: "tn-link",
    help: "Chester County Assessor of Property parcels (CaptureCAMA) — covers Henderson, Enville, Jacks Creek and the rest of the county. Search by parcel ID or a site address.",
  },
  /* NEW-1 (TN non-state counties, 2026-10-21) — DAVIDSON COUNTY, TN (Nashville), on Metro Nashville's own Parcels layer: the Metro Planning Department + Assessor
   * of Property's `Parcels_view` FeatureServer, published by Nashville Open Data (AGOL org HdTo6HJqh92wn4D8, item fa26cd93…; `accessInformation` "Nashville Planning
   * Department / Assessor of Property"). The Comptroller's statewide layer holds ZERO Davidson rows (Davidson assesses on its own system), so before this row a
   * Nashville click was routed to that empty composite and read "No parcel at this point". Token-free, Query + Extract, maxRecordCount 2000, 287,729 lots, WKID 2274.
   * MEASURED 2026-10-21 from the build sandbox: 20 CULVERT ST → STANPAR 10508026600, AKZO NOBEL COATINGS INC, 9.52 ac. Id column is STANPAR (the 11-digit assessor
   * parcel number); the owner column is `Owner`, address `PropAddr`. Pinned: plain detection would pick `ParID` (an internal row number). Densest 512-px cell at zoom 16
   * (downtown) is 2,238 lots — over the 2,000 cap — so the outline floor is 17 (busiest cell there 1,222). */
  tn_davidson: {
    state: "TN", label: "Davidson County, TN (Nashville)",
    layerUrl: "https://services2.arcgis.com/HdTo6HJqh92wn4D8/arcgis/rest/services/Parcels_view/FeatureServer/0",
    idField: "STANPAR", pinIdField: true, addrField: "PropAddr", pinAddrField: true, displayMinZoom: 17,
    help: "Metro Nashville parcels (Planning Department / Assessor of Property) — covers all of Davidson County. Search by parcel number (STANPAR) or a site address.",
  },
  /* NEW-1/NEW-2 (TN non-state counties, 2026-10-21) — RUTHERFORD COUNTY, TN, on Rutherford County GIS's own `ParcelsCAMA1` FeatureServer (AGOL org 36I6IHIdr660pAyH,
   * portal name "Rutherford County GIS"; "parcel layer with up to date CAMA data", edited 2026-10-21). Rutherford is one of the nine counties the Comptroller's
   * statewide layer leaves out. Token-free, Query + Extract, maxRecordCount 2000, 123,298 lots, WKID 2274, COUNTY = 075. MEASURED 2026-10-21: ParcelID 156-027.00-000 →
   * RHODES DEVELOPMENT COMPANY, 8.75 deeded ac (Christiana); ParcelID 156-002.01-000 → RHODES DEVELOPMENT COMPANY, 37.00 ac. `ParcelID` is the Tennessee control-map id
   * (control map [+ letter] - group - parcel . special-interest), the format an owner types. Pinned over GISLINK / CAMAACCT / PropertyID, which the detector also likes. */
  tn_rutherford: {
    state: "TN", label: "Rutherford County, TN",
    layerUrl: "https://services.arcgis.com/36I6IHIdr660pAyH/arcgis/rest/services/ParcelsCAMA1/FeatureServer/0",
    idField: "ParcelID", pinIdField: true, addrField: "FormattedLocation", pinAddrField: true, displayMinZoom: 16, idNormalizer: "tn-control", // NEW-2 (2026-11): STREETADDRESS is filled on 48 of 123,364 lots, FormattedLocation ("1975 JOE B JACKSON PKWY") on 123,014
    help: "Rutherford County GIS parcels (CAMA-linked) — covers Murfreesboro, Smyrna, La Vergne, Eagleville, Christiana and the rest of the county. Search by parcel ID (e.g. 156-027.00-000) or a site address.",
  },
  /* NEW-2 (Tennessee pass 2, B2408834, 2026-10-22) — WILLIAMSON COUNTY, TN (Franklin, Brentwood, Spring Hill), on Williamson County government's OWN ArcGIS Online
   * org (portal williamsontn.maps.arcgis.com, services8 org hkhKI6Qq7rjvBjZU): the `Parcels` FeatureServer — "Parcels that display on the online county map" — token-free, Query
   * only, maxRecordCount 2000, 107,811 parcels, WKID 3857, edited 2026-10-15. Pass 1 recorded Williamson as a gap because a county-name search surfaced only the City of Franklin's
   * UGB parcels and a stale third-party upload; the county's own org is owned by a county GIS staff account whose items carry no county name in their titles. The Comptroller's
   * statewide layer holds ZERO Williamson rows (county id 94 is absent from its 86). MEASURED 2026-10-22: Franklin Public Square → '078    11000 00009078' CITY OF FRANKLIN;
   * Nolensville Rd 7306 → '056M A 03800 00017056M'; Fairview, Thompsons Station and rural Bethesda each answer with owner + situs. The id column is the Tennessee control-map id in
   * the assessor's fixed-width form (map + group + parcel + special interest); PIN carries the same text. `AC` is the DEEDED acreage and is 0 on most small lots, so the card's
   * acreage is the measured one from the ring. Outline floor 16: the busiest 512-px cell at zoom 16 (Harpeth / Legends Ridge) holds 663 lots, Franklin downtown 638. */
  tn_williamson: {
    state: "TN", label: "Williamson County, TN",
    layerUrl: "https://services8.arcgis.com/hkhKI6Qq7rjvBjZU/arcgis/rest/services/Parcels/FeatureServer/0",
    idField: "PARCEL_ID", pinIdField: true, addrField: "ADDRESS", pinAddrField: true, displayMinZoom: 16, idNormalizer: "tn-link",
    help: "Williamson County government parcels (county GIS) — covers Franklin, Brentwood, Spring Hill, Nolensville, Fairview, Thompson's Station and the rest of the county. Search by a site address or the assessor's parcel ID.",
  },
  /* NEW-1 (Tennessee pass 2, B2408834, 2026-10-22) — HAMILTON COUNTY, TN (Chattanooga), on Hamilton County GIS's OWN ArcGIS Server: `Live_Parcels` MapServer layer 0 "Parcels"
   * (`mapsdev.hamiltontn.gov/hcwa03`, the "Assessors Tax Maps" source Chattanooga's own Map Viewer reads). Pass 1 recorded Hamilton as a gap because the Comptroller's copy is switched
   * off and AGOL holds only city / school-district slices; it had not looked at the county's own server, which the City's web maps name. The Comptroller's layer holds ZERO Hamilton
   * rows (county id 33 absent). Host refused by the build sandbox, so relayed through /gis-proxy (allow-listed) and MEASURED THROUGH THE DEPLOYED RELAY 2026-10-22: ArcGIS 10.61,
   * Map/Query/Data, maxRecordCount 1000, token-free, 169,662 parcels over the whole county (extent to 35.46 N), newest recorded sale 2026-09-04 (a live roll). Soddy-Daisy
   * 10406 DAYTON PIKE → 057F B 003 VANESSAS COTTAGE LLC; Signal Mountain 410 WOOD ST → 107L J 006; Enterprise South 8001 VOLKSWAGEN DR → 130 001.18, 1,096 ac. The id is the assessor's
   * tax-map number `TAX_MAP_NO` (map · group · parcel, the form Chattanooga's viewer searches); PBA_NUM / GISLINK carry the same number with a 3-digit district prefix and are NOT pinned.
   * Layers 0 and 1 are the same 169,662 parcels split by display scale; layer 0 is used. OUTLINE FLOOR 17 (2026-10-22 sweep; the first cut said 16 on "the busiest zoom-16 cell holds 884 lots"):
   * measured over the whole county on the exact Leaflet cell grid, ONE zoom-16 cell (East Ridge / Brainerd, 35.02 N -85.28) holds 1,066 lots against the 1,000 cap and a second sits at 999,
   * so its outlines were silently truncated; at zoom 17 the busiest cell holds 523. Pinned by test/tnOutlineDensity.test.js. Condo / lease overlay rows (PARCEL_TYP 5-13, 7,000 of them) overlap their parent lot, so a click there can return several features, as on Davidson. */
  tn_hamilton: {
    state: "TN", label: "Hamilton County, TN (Chattanooga)",
    layerUrl: "/gis-proxy/mapsdev.hamiltontn.gov/hcwa03/rest/services/Live_Parcels/MapServer/0",
    idField: "TAX_MAP_NO", pinIdField: true, addrField: "ADDRESS", pinAddrField: true, idNormalizer: "tn-hamilton", displayMinZoom: 17,
    help: "Hamilton County GIS parcels (Assessor of Property) — covers Chattanooga, East Ridge, Red Bank, Soddy-Daisy, Signal Mountain, Collegedale and the rest of the county. Search by tax map number (e.g. 057F B 003) or a site address.",
  },
  /* NEW-3 (Tennessee pass 2, B2408834, 2026-10-22) — MONTGOMERY COUNTY, TN (Clarksville), on the City of Clarksville's public ArcGIS Online republication of the Montgomery County
   * Assessor's parcel layer (`Parcels_Test`, item 01ea390f…, owner chelsea.cooper; its sibling `Parcels_num`, the 2025 roll, is the layer the City's own Finance Viewer reads). The state's
   * Comptroller layer holds ZERO Montgomery rows (county id 63 absent). Token-free, Query + Sync, maxRecordCount 1000, WKID 2274, 90,720 parcels, RecordYear 2026, edited 2026-10-21.
   * WHY THIS COPY AND NOT THE COUNTY'S OWN SERVER (both measured): the county's `gis.mcgtn.org/arcgis/rest/services/Parcels/MapServer/0` (99,853 rows, RecordYear 2027, edited 2026-10-10) is
   * one row PER BUILDING CARD — a five-building church lot comes back as five identical polygons with five OBJECTIDs, which the lot-key would count as five lots — and the City's copy is one
   * row per parcel (90,720 rows, 90,719 distinct ParcelID). Same owners and acres on every point compared. The APSU mirror (`apnsgis4.apsu.edu`, "shared solely for use by authorized clients …
   * not to be redistributed") is NOT used: a licence refusal, and its item reads "Last Updated 10-18-22". Fields are lower-case: `parcelno` (the assessor's number, '066F K 00100 000') is
   * the id (`parcelid` is a numeric internal key), `propertyaddress` the situs. MEASURED 2026-10-22: 709 FRANKLIN ST → 066F K 00100 000 IMMACULATE CONCEPTION CATHOLIC CHURCH 5.40 ac;
   * 401 TOBACCO RD → 030 00600 000 MAYNARD FAMILY COMPANY 97.94 ac. Outline floor 16: the busiest zoom-16 cell (downtown) holds 592 lots against the 1,000 cap. */
  tn_montgomery: {
    state: "TN", label: "Montgomery County, TN (Clarksville)",
    layerUrl: "https://services6.arcgis.com/H9ihyy27OU16MQR3/arcgis/rest/services/Parcels_Test/FeatureServer/0",
    idField: "parcelno", pinIdField: true, addrField: "propertyaddress", pinAddrField: true, displayMinZoom: 16, idNormalizer: "tn-link",
    help: "Montgomery County Assessor parcels (republished by the City of Clarksville) — covers Clarksville, Fort Campbell and the rest of the county. Search by parcel number (e.g. 066F K 00100 000) or a site address.",
  },
  /* NEW-3 (Tennessee pass 2, B2408834, 2026-10-22) — HICKMAN COUNTY, TN (Centerville), on the Hickman County ASSESSOR's CaptureCAMA publish: `Hickman/HickmanTN05182023` MapServer
   * layer 9 "Parcels" on maps.capturecama.com (the same CaptureCAMA family as Chester, on its sibling host). Pass 1 said "nothing found" — it had looked at AGOL and the Comptroller's
   * viewer index, not at CaptureCAMA's folder listing, where a `Hickman` folder sits beside `Chester`. Map/Query/Data, 18,549 parcels, maxRecordCount 1000, token-free, WKID 3857, with
   * owner, situs, assessor acres and appraisal fields. The service name is dated 2023-05-18, so it is the assessor's 2023 publish, not a live feed (disclosed in
   * docs/STATEWIDE-PARCELS.md). MEASURED through the deployed relay 2026-10-22: Centerville Public Square → '107L B 00100 00001107L', HICKMAN COUNTY, PUBLIC SQUARE. The Comptroller's layer
   * holds ZERO Hickman rows (county id 41 is absent). Outline floor 16 (a MapServer's own floor, `mapServerOutlineFloor`): the busiest 512-px cell at zoom 16 (Centerville) holds 334 lots against the 1,000 cap; zoom 14 holds 1,002. */
  tn_hickman: {
    state: "TN", label: "Hickman County, TN",
    layerUrl: "/gis-proxy/maps.capturecama.com/arcgis/rest/services/Hickman/HickmanTN05182023/MapServer/9",
    idField: "PARCELID", pinIdField: true, addrField: "PROPADDR", pinAddrField: true, idNormalizer: "tn-link",
    help: "Hickman County Assessor parcels (CaptureCAMA, 2023 publish) — covers Centerville, Lyles, Nunnelly and the rest of the county. Search by parcel ID or a site address.",
  },
};

/* The counties whose full parcel fabric is snapshot-cached to Google Drive (B629) so the map keeps
 * working when the live county server is down. Chambers + Waller ride the flaky State/TxGIO service
 * (the actual pain); Fort Bend is included as reliable-source insurance (Phase 2, tiled). Harris is
 * deliberately EXCLUDED (1.5M parcels — too big for the browser). Kept in lockstep with the
 * parcel-cache Function's allowlist (functions/api/parcel-cache/_handler.js). */
export const SNAPSHOT_COUNTIES = countyKeySet(["chambers", "waller", "fortbend"]);

/* NEW-2 — the field an address SEARCH runs against is picked by the shared situs LADDER
 * (lib/appraisal.js), not by a flat alternation: searching "4050 County Road 50" must query the
 * column that holds the land's address, never the one that holds the owner's mailing address. */

/* ⛔ B1875248 (third-pass recurrence, 2026-09-24) — ID detection is now RANKED, not one flat
 * alternation, because a plain "first field that looks id-shaped" reliably lost to a WinGAP-export
 * layer's own row-number column. Every GA WinGAP county publishes FID/OBJECTID/OBJECTID_1 (Esri's
 * own row identity, values like 0/-1/64810 that mean nothing to the county) ALONGSIDE the real
 * parcel number (PARCEL_NO / PIN / GSI_PIN / parcelnumb / …) — and the row-number column routinely
 * comes first in field order, so it used to win outright. Three tiers, tried in order:
 *   1. ID_RE_STRONG — a column that actually looks like a parcel/account identifier.
 *   2. ID_RE_WEAK   — a bare "Parcel" column (real, but too generic to trust over a real number —
 *      Cook County GA carries both a bare "Parcel" AND a "Parcel_No"; the number wins).
 *   3. ID_RE_OBJECTID — the layer's own row identity, used ONLY when nothing else qualifies, so a
 *      county with no better column still gets an ID search rather than "No account/parcel-id field
 *      on this layer" (ga_baldwin / ga_tift have no measured parcel column yet).
 * A `pinIdField: true` row still short-circuits all of this (resolveSearchField in parcelQuery.js) —
 * this ranking is what happens when nothing is pinned, and it is also what the display-side
 * `idAttrFor` (parcelQuery.js) falls back to for the same reason. */
const ID_RE_STRONG =
  /(hcad_?num|^acct|account|parcel_?id|parcel_?no\d*|parcel_?num(ber)?|parcel_?nbr|parcelnumb|^parcels$|prop_?id|^pid$|quick_?ref|geo_?id|pin\d*$|^apn$|^gid$)/i;
const ID_RE_WEAK = /^parcel$/i;
const ID_RE_OBJECTID = /(^objectid|^fid$)/i;

/* Taxing-jurisdiction + rate resolver — ONE place to wire each county's tax-unit /
 * rate source as endpoints are confirmed. No public per-parcel rate endpoint is
 * wired for any county yet, so this mines the parcel attributes for any taxing-
 * unit codes the CAD already returns and otherwise degrades gracefully. It NEVER
 * fabricates a rate. Returns { units:[{name,value}], rates|null, total|null,
 * connected:boolean, note }. When a rate endpoint is added for a county, fill in
 * rates/total and set connected:true.
 *
 * NEW-1 — Harris is wired, real, and dated: `resolveHarrisTaxRates` (lazy-imported so the
 * planner's boot chunk never carries it) combines the Texas Comptroller's own published annual
 * rates (via `/api/taxrates`, functions/api/taxrates.js) with the SAME live city/school-district
 * spatial lookup the header jurisdiction badge uses. See that module's header for exactly what a
 * Harris total does and doesn't cover. `lng`/`lat` are the parcel's own centroid — omit them and
 * Harris degrades to "not connected" (LOUD-FAILURE: a spatial lookup needs a point). Every other
 * county keeps the pre-existing graceful degrade unchanged. */
export const TAX_RATE_SOURCES = { harris: "comptroller-live", fortbend: null, chambers: null };
export async function resolveTaxRates(county, attrs, { lng, lat } = {}) {
  const units = [];
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === "") continue;
    if (/(tax_?unit|jurisd|taxing|school|_isd$|^isd|\bmud\b|\besd\b|college|^city$|^cnty|county_?nm)/i.test(k))
      units.push({ name: k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), value: String(v) });
  }
  const src = TAX_RATE_SOURCES[county];
  if (!src) return { units, rates: null, total: null, connected: false, note: `Rate source not connected for ${county || "this county"}.` };
  if (county === "harris") {
    if (lng == null || lat == null) return { units, rates: null, total: null, connected: false, note: "Location unavailable — can't look up taxing jurisdictions." };
    try {
      const { resolveHarrisTaxRates } = await import("./harrisTaxRates.js");
      return await resolveHarrisTaxRates({ lng, lat });
    } catch (e) {
      return { units, rates: null, total: null, connected: false, note: `Rate source unavailable right now: ${e && e.message ? e.message : "fetch failed"}.` };
    }
  }
  return { units, rates: null, total: null, connected: false, note: "Rate source returned no data." };
}

/* ------------------------------------------------------------------------
 * Jurisdiction-aware layer registry.
 *
 * Statewide overlays (FEMA, NWI, TxRRC) live in MapFinder; this registry adds
 * the LOCAL utility / district layers that only exist inside one jurisdiction.
 * Keyed by the same county keys as COUNTIES_MAP. When a county is in view (or an
 * active parcel sits in it), MapFinder lists that jurisdiction's layers in the
 * sidebar. Where a jurisdiction publishes no public GIS, `layers` is empty and
 * `note` explains why (we never fabricate an endpoint).
 *
 * Each layer: { label, url (MapServer root, rendered server-side as an image
 * overlay — no CORS needed), layers (visible sub-layer ids, or null = all),
 * note, opacity }. Endpoints are public ArcGIS REST services found from each
 * agency's GIS site; county servers move occasionally, so a layer that 404s can
 * be re-pointed here. Several are flagged provisional where not live-verified.
 * ----------------------------------------------------------------------- */

/* ═══ B853712 — THE STATEWIDE-DERIVED TIER: ALL 254 TEXAS COUNTIES, WITHOUT 254 LITERALS ═══════
 *
 * A hand-written row above marks a county with its OWN probed appraisal-district service — the
 * DIALED-IN tier (harris/fortbend/chambers/waller/montgomery/brazoria/galveston/liberty/austintx).
 * Every OTHER Texas county rides the universal statewide fallback (`TXGIO_STATEWIDE_LAYER`) exactly
 * the way Waller already does — so this DERIVES that same shape for the other ~245 counties from
 * `public/geo/county-polygons.json`, the asset `resolveCounty` already fetches for point-in-polygon
 * geometry (B209502). Nothing new is fetched and nothing is hand-typed: the derivation reuses the
 * asset's own name/state/fips/bbox, which is why it costs the Site route's bundle nothing beyond
 * this function — 254 literal rows at the measured ~162 bytes/row Colorado's compact form averages
 * would have added ~40 KB to a route this repo has spent real effort keeping under its ceiling
 * (`/CLAUDE.md` → the B414480/B1064 bundle-baseline history).
 *
 * WHY THIS IS SAFE TO SKIP A COUNTY THAT ALREADY HAS A DIALED-IN ROW: derivation runs AFTER
 * `COUNTIES_RAW` is fully declared and checks it BY KEY before adding anything, so a promoted
 * county's literal row always wins — asserted in `test/counties.test.js` ("the dialed-in tier is
 * never shadowed").
 *
 * WHY THIS DOESN'T NEED A KEY→NAME REVERSE TABLE: every consumer that reaches a derived entry does
 * so through `countyKeyForName(name, state)` or `geometryCountyKey`, both of which already HOLD the
 * real county name (from `resolveCounty`'s answer or a boundary layer's own field) before asking —
 * the derivation only has to turn a known-real name into a key and a record, never guess one.
 *
 * WHAT THIS DOES NOT CHANGE: `candidateCountiesForPoint`'s bbox pre-filter and its statewide-append
 * still enumerate only the LITERAL entries (`Object.entries(COUNTIES_MAP)` — this proxy leaves that
 * unaffected, since it adds no `ownKeys` override) — a click over a derived county already finds its parcel via
 * the `txgio_statewide` candidate that's unconditionally appended for every Texas point (unscoped,
 * so it needs no per-county wiring to answer a spatial click). Adding the derived key to that
 * candidate list too would just double-query the identical TxGIO endpoint under two names. The
 * derivation's job is narrower and load-bearing anyway: making a DIRECT lookup
 * (`COUNTIES_MAP[key]` / `COUNTIES[key]`) answer correctly for any of the 254, which is exactly
 * what `countyIdentity()` needs to stop reporting "no parcel data wired here yet" for a county that
 * in fact has the same statewide coverage Waller does.
 *
 * VERIFICATION, stated honestly (owner instruction, 2026-08-29): this is ONE service (TxGIO) whose
 * COVERAGE is what's under test, not 254 independent endpoints — so this ships on a live-probed
 * SAMPLE, not a claim of 254 verified rows. Probed 2026-08-29 via `/identify` against the real
 * production endpoint, reproduced by the shipped code in `ui-audit/verify-dallas-metro-parcels.mjs`:
 * all nineteen counties within 50 miles of downtown Dallas (edge distance, per-county polygon, not
 * centroid) PLUS a spread sample outside that radius — Hartley (Panhandle), Webb (border), Nacogdoches
 * (Piney Woods), Calhoun (Gulf coast) — every one answered with a real parcel at a real point inside
 * it. That is a sample, not exhaustive coverage of all 254; a county this sample didn't reach could
 * still expose a TxGIO gap (a data hole, a name spelled differently than expected) that only a probe
 * of that specific county would catch. */
const TX_COUNTY_KEY_ALIAS = { austin: "austintx" }; // mirrors countyKeyForName's TX_ALIAS below — one
// county (Austin, Bellville/Sealy) whose real name collides with the City of Austin's slug, so its
// literal row is keyed `austintx`; the derivation must recognise that BEFORE the shadow-check below,
// or it would derive a redundant "austin" entry duplicating a service already wired.

let derivedTxCountiesCache = null; // Map<key, {name, mapEntry, cfgEntry}> | null (asset not yet resident)
const round2 = (n) => Math.round(n * 100) / 100;

function derivedTxCounties() {
  if (derivedTxCountiesCache) return derivedTxCountiesCache;
  const roster = countyRoster();
  if (!roster) return null; // asset not resident yet — same "ask again later" contract as resolveCounty
  const out = new Map();
  const PAD = 0.02; // the same shared-border pad every bbox in this file already uses
  for (const c of roster) {
    if (c.state !== "TX") continue;
    const rawKey = normCountyKey(c.name);
    const key = rawKey && (TX_COUNTY_KEY_ALIAS[rawKey] || rawKey);
    if (!key || COUNTIES_RAW[key]) continue; // a dialed-in row always wins — never shadowed
    const [minLng, minLat, maxLng, maxLat] = c.bbox;
    const NAME_UPPER = c.name.toUpperCase();
    out.set(key, {
      name: c.name,
      mapEntry: {
        state: "TX",
        center: [round2((minLat + maxLat) / 2), round2((minLng + maxLng) / 2)],
        zoom: 10,
        bbox: [round2(minLat - PAD), round2(minLng - PAD), round2(maxLat + PAD), round2(maxLng + PAD)],
        mapServer: null,
        layerUrl: TXGIO_STATEWIDE_LAYER,
        statewideDerived: true,
      },
      cfgEntry: {
        state: "TX",
        label: `${c.name} County`,
        layerUrl: TXGIO_STATEWIDE_LAYER,
        idField: "prop_id",
        addrField: "situs_addr",
        scopeWhere: `county='${NAME_UPPER}'`,
        help: `Texas statewide parcels (TxGIO) — searches are limited to ${c.name} County.`,
        statewideDerived: true,
      },
    });
  }
  derivedTxCountiesCache = out;
  return out;
}

/* Wraps a literal (`byCountyKey`-normalised) county-config Proxy with the derived-tier fallback:
 * an unrecognised key checks `derivedTxCounties()` before answering `undefined`. `pick` selects
 * which shape a caller wants (`COUNTIES` reads `.cfgEntry`, `COUNTIES_MAP` reads `.mapEntry`) off
 * the SAME cached derivation, so building it is never paid for twice. */
function withStatewideDerivation(literalProxy, pick) {
  return new Proxy(literalProxy, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (v !== undefined || typeof prop !== "string") return v;
      /* A key of a state whose table has not landed is a MISS BECAUSE IT IS LOADING, not because it is unknown: start the load (listeners re-run the callers when it
       * lands). The answer to THIS read is still undefined — synchronous code cannot wait — but nothing stored is touched. */
      const lazySt = lazyStateOfKey(prop);
      if (lazySt && !parcelStateLoaded(lazySt)) kickParcelState(lazySt);
      const derived = derivedTxCounties();
      const rec = derived && derived.get(normCountyKey(prop));
      return rec ? pick(rec) : undefined;
    },
    has(target, prop) {
      if (Reflect.has(target, prop)) return true;
      if (typeof prop !== "string") return false;
      const derived = derivedTxCounties();
      return !!(derived && derived.has(normCountyKey(prop)));
    },
  });
}

export const COUNTIES = withStatewideDerivation(byCountyKey(COUNTIES_RAW), (rec) => rec.cfgEntry);

const JURISDICTION_LAYERS_RAW = {
  // B898: Harris's direct-agency layers (drainage channels, storm sewer, water/wastewater
  // mains) moved OUT of this per-county nesting into the flat `AHJ_LAYERS` registry in
  // layers.js (same `county` tag convention as EVIDENCE.coh_hydrants) — they now render
  // inside the decision-first Flood & drainage / Utilities groups instead of a standalone
  // "Harris County · City of Houston" provider heading. This entry is kept (empty) so a
  // future county-specific layer has an obvious home, matching the chambers/waller pattern.
  harris: {
    label: "Harris County · City of Houston",
    layers: {},
    note: "No county-specific overlay group — its layers now live in the Flood & drainage and Utilities groups above (auto-scoped, not a standalone Houston heading).",
  },
  fortbend: {
    label: "Fort Bend County",
    layers: {
      // NOTE: MUD/WCID/water-district boundaries live in the global "Jurisdictions"
      // overlay group (lib/layers.js JURISDICTIONS.jur_mud, B176) — now a STATEWIDE TCEQ
      // source (covers Fort Bend + Harris + everywhere), available regardless of which
      // county is in view. The old Fort-Bend-only layer was removed here to avoid a dupe.
      //
      // NEW-2 (2026-11-12) — THE 1-FT CONTOUR ROW (`fb_contours`, FLOODZONE/Contours_1Foot on arcgisweb.fortbendcountytx.gov) IS REMOVED, NOT KEPT AS A HEALTHY-LOOKING ROW:
      // the whole host answers HTTP 200 with {"status":"error","messages":["Could not access any server machines…"]} for every path, /rest/info included (measured 2026-10-30
      // and again 2026-11-12), and the old health probe read that body as a live service. The moved-server check (owner constraint #39) was done: the county's current public server
      // (gisportal.fortbendcountytx.gov) lists no contour, elevation, LiDAR or DEM service in any public folder (the token-gated ones answer 499). Fort Bend's contours are the statewide "Contour Lines" row
      // (USGS 3DEP, traced from LiDAR at the interval you pick), which covers the county. If the district republishes a service, add it back as a row with a real
      // `GIS_SOURCES` entry and fixtures; saved plans that had the old key on simply drop it (layerPrefs ignores unknown keys).
      //
      // The county's own drainage / district / thoroughfare layers are in lib/fortBendLayers.js (NEW-1, 2026-11-12), not here.
    },
    note: "Fort Bend's county-specific layers (levees, LIDs, Brazos studies, TIRZ, management districts, development agreements, proposed thoroughfares) sit in the Flood & Drainage, Jurisdictions and Access groups, shown only on a Fort Bend site. The county's 1-ft contour service has been down since at least 2026-10-30 — the Contour Lines row (USGS 3DEP) covers Fort Bend.",
  },
  chambers: {
    label: "Chambers County",
    layers: {},
    note: "Chambers County itself publishes parcels only. The City of Mont Belvieu publishes its own zoning, water, sewer, storm and Master Drainage Plan, and the City of Baytown its zoning (its Chambers side included) — those appear in the Layers panel only on ground they cover. FEMA, wetlands and TxRRC layers above still apply.",
  },
  waller: {
    label: "Waller County",
    layers: {},
    note: "Waller County's own layers (proposed thoroughfares, Katy Prairie Conservancy land, water and sewer service areas, municipal utility districts, floodway buffer) sit in the Access, Environmental, Utilities and Flood & Drainage groups, shown only on a Waller site, and its ETJ, city-limit and drainage maps feed the site's jurisdiction. FEMA, wetlands and TxRRC layers above still apply.",
  },
};

// Find the field whose name looks like an id or address field. The address side walks the shared
// SITUS ladder in rung order — every field is tested against rung 1 before any is tested against
// rung 2 — so a service that lists its mailing column first can no longer win the search field.
export function detectField(fields, kind) {
  const names = (fields || []).map((x) => x && x.name).filter(Boolean);
  if (kind === "id") {
    return names.find((n) => ID_RE_STRONG.test(n))
      || names.find((n) => ID_RE_WEAK.test(n))
      || names.find((n) => ID_RE_OBJECTID.test(n))
      || null;
  }
  // situsKey resolves over an attribute BAG, so present the field names as one (value = the name,
  // which is non-empty by construction — this asks "which key wins", not "what does it hold").
  return situsKey(Object.fromEntries(names.map((n) => [n, n])));
}

/* Map-view config per county: where to center the slippy map, and which ArcGIS
 * service to draw parcel lines from.
 *   - mapServer: a MapServer root used as a dynamic image overlay (renders all
 *     parcel lines across the view, scales to the whole county). Preferred.
 *   - layerUrl:  a specific feature layer, used both to render (when there's no
 *     MapServer) and to query the parcel under a click.
 *   - bbox:      approximate county extent [latMin, lonMin, latMax, lonMax] (WGS84),
 *     padded a touch so clicks near a shared border still include the neighbour.
 *     Used only to PRE-FILTER which CAD service(s) to identify against for a click —
 *     it is a coarse screen, never authoritative; the parcel service that actually
 *     returns a lot is the source of truth. Overlap at borders is intentional so a
 *     straddle click queries both counties. (No precise boundary polygons bundled.)
 * If layerUrl is null it's resolved from mapServer at runtime. */
const COUNTIES_MAP_RAW = {
  harris: {
    state: "TX",
    center: [29.76, -95.37],
    zoom: 11,
    bbox: [29.49, -95.96, 30.17, -94.90],
    mapServer: "https://www.gis.hctx.net/arcgis/rest/services/HCAD/Parcels/MapServer",
    layerUrl: "https://www.gis.hctx.net/arcgis/rest/services/HCAD/Parcels/MapServer/0",
  },
  fortbend: {
    state: "TX",
    center: [29.53, -95.77],
    zoom: 11,
    bbox: [29.25, -96.13, 29.85, -95.51],
    // Hosted FBCAD parcels (see COUNTIES.fortbend) — a single queryable Esri
    // FeatureServer layer that BOTH renders the outlines and answers a click, so there's
    // no separate MapServer to resolve.
    mapServer: null,
    layerUrl:
      "https://services2.arcgis.com/D4saGHECICkCeoJm/arcgis/rest/services/FBCAD_Public_Data/FeatureServer/0",
  },
  chambers: {
    state: "TX",
    center: [29.7, -94.66],
    zoom: 11,
    bbox: [29.36, -94.92, 29.92, -94.39],
    mapServer: null,
    // CCAD's own live public parcel layer (see COUNTIES.chambers) — B787 repoint off the
    // lagged statewide TxGIO harvest so displayed parcels match the CCAD website. /query is
    // enabled, so this draws as a queryable vector layer and answers clicks directly. It is
    // NO LONGER the `statewide` universal source — that role moved to the dedicated
    // `txgio_statewide` entry below (STATEWIDE_KEYS), which still paints the all-Texas
    // outline backdrop and is the appended click fallback everywhere. A Chambers point now
    // matches this entry's own bbox (a real CAD), with txgio_statewide appended after it.
    layerUrl:
      "https://gisdata.pandai.com/pamaps02/rest/services/Chambers/ChambersCADPublic/MapServer/0",
    /* NEW-3 (stacked rows, 2026-11-12) — this joined layer stacks rows on one point: co-owners (one TaxParcels shape, Accounts.Sequence 1/2/3 with the interest split) and two different overlapping
     * polygons (Parcel_Id 8039 / 8040). `dedupeBy` is the SHAPE table's OBJECTID — one shape is one lot, whatever its owner rows — `dedupeOrder` picks the primary owner (Sequence 1) by sorting CLIENT-side:
     * the host is not reachable from the build sandbox, so a server-side orderByFields on a table-prefixed name was never measured and a rejected clause would break every Chambers click. A point that
     * holds a second shape says so (lib/parcelStack.js `stackNote`); the account's acreage is not the polygon's when one account owns >1 shape (appraisal.countyRecord). */
    dedupeBy: "ChambersCADWeb.DBO.TaxParcels.OBJECTID", dedupeOrder: "Sequence",
  },
  waller: {
    state: "TX",
    center: [30.0, -95.86],
    zoom: 11,
    bbox: [29.75, -96.05, 30.20, -95.62],
    mapServer: null,
    // Waller has no CAD of its own, so the statewide TxGIO layer is its live source (outlines
    // via /export, clicks via /identify). Its B629 Drive snapshot backs it when TxGIO is down.
    // NOT flagged `statewide` — `txgio_statewide` is the single universal fallback source, and
    // a second statewide key would just double the TxGIO query on every click.
    layerUrl: TXGIO_STATEWIDE_LAYER,
  },
  /* B209503 — the five counties that complete the Houston metro. These bboxes are the REAL county
   * extents, read from the committed county-polygon asset (which is itself built from the state's
   * own boundary layer), padded 0.02° so a click near a shared line still queries both neighbours.
   * They are a click PRE-FILTER and nothing more: since B209502 the geometry decides the answer, so
   * an overlapping rectangle here can no longer hand a site the wrong county's rules. */
  montgomery: {
    state: "TX", center: [30.33, -95.46], zoom: 11, bbox: [30.01, -95.85, 30.65, -95.08],
    mapServer: null, layerUrl: COUNTIES.montgomery.layerUrl,
  },
  brazoria: {
    state: "TX", center: [29.21, -95.47], zoom: 10, bbox: [28.80, -95.89, 29.62, -95.04],
    mapServer: null, layerUrl: COUNTIES.brazoria.layerUrl,
  },
  galveston: {
    state: "TX", center: [29.34, -94.80], zoom: 11, bbox: [29.06, -95.25, 29.62, -94.35],
    mapServer: null, layerUrl: COUNTIES.galveston.layerUrl,
  },
  liberty: {
    state: "TX", center: [30.19, -94.80], zoom: 10, bbox: [29.87, -95.19, 30.51, -94.42],
    mapServer: null, layerUrl: COUNTIES.liberty.layerUrl,
  },
  austintx: {
    state: "TX", center: [29.85, -96.31], zoom: 11, bbox: [29.58, -96.64, 30.12, -95.98],
    mapServer: null, layerUrl: COUNTIES.austintx.layerUrl,
  },

  // The statewide TxGIO parcel source, as its OWN key (decoupled from Chambers in B787 once
  // Chambers got its live CCAD source). `statewide:true` makes it the UNIVERSAL parcel source:
  // its /export image layer paints parcel outlines anywhere you zoom in (backing the visible
  // lines wherever a county's own CAD is down/unconfigured), and `candidateCountiesForPoint`
  // appends it as a click fallback everywhere so a click can always select an outline it can
  // see (the B130 fix — e.g. a Fort Bend lot with FBCAD down). It has NO bbox on purpose: it
  // must never match a click BY bbox (that would tag a real-county click as statewide) — it is
  // only ever appended as the trailing fallback. Kept LAST so candidate[0] stays a real county
  // (harris when away from all bboxes — the jurisdiction-resolver default). The answering
  // county of a statewide hit is corrected post-hit via `countyAtPoint` (B36a).
  txgio_statewide: {
    state: "TX",
    center: [31.0, -99.2], // Texas centroid — only used if this key is ever "picked" (it isn't; not in the search dropdown)
    zoom: 6,
    mapServer: null,
    statewide: true,
    layerUrl: TXGIO_STATEWIDE_LAYER,
    // B1657600 — this layer's /query has been disabled at the SERVICE since B627 (see the const's
    // own header above); every click used to fire /query anyway, catch the "not supported" body,
    // and THEN fall back to /identify — a wasted, always-failing round trip on every one of the
    // ~245 Texas counties this composite backs. Declaring it up front lets queryAtPoint skip
    // straight to /identify. See isIdentifyOnlyLayerUrl below.
    identifyOnly: true,
  },

  /* ═══ COLORADO (NEW-5) ═══════════════════════════════════════════════════════════════════
   * bboxes are the REAL county extents, read live from the state's own Colorado Counties layer
   * (services2.arcgis.com/fnCPHPvll1r80nFV, 64 features) on 2026-07-29 — not eyeballed. Like the
   * Texas ones they are a coarse click PRE-FILTER, never authoritative; the parcel service that
   * returns a lot is the source of truth. Padded a touch so a click near a shared line queries
   * both neighbours (Denver's box is genuinely that wide — the airport annexation strip). */
  co_adams: { state: "CO", center: [39.87, -104.34], zoom: 10, bbox: [39.73, -105.07, 40.01, -103.69], mapServer: null, layerUrl: COUNTIES.co_adams.layerUrl },
  co_denver: { state: "CO", center: [39.74, -104.99], zoom: 11, bbox: [39.60, -105.12, 39.92, -104.59], mapServer: null, layerUrl: COUNTIES.co_denver.layerUrl },
  co_arapahoe: { state: "CO", center: [39.65, -104.34], zoom: 10, bbox: [39.55, -105.07, 39.75, -103.69], mapServer: null, layerUrl: COUNTIES.co_arapahoe.layerUrl },
  co_larimer: { state: "CO", center: [40.63, -105.57], zoom: 10, bbox: [40.24, -106.21, 41.01, -104.93], mapServer: null, layerUrl: COUNTIES.co_larimer.layerUrl },
  co_weld: { state: "CO", center: [40.50, -104.32], zoom: 9, bbox: [39.99, -105.07, 41.01, -103.56], mapServer: null, layerUrl: COUNTIES.co_weld.layerUrl },
  co_jefferson: { state: "CO", center: [39.52, -105.22], zoom: 10, bbox: [39.12, -105.41, 39.93, -105.03], mapServer: null, layerUrl: COUNTIES.co_jefferson.layerUrl },
  co_elpaso: { state: "CO", center: [38.83, -104.56], zoom: 10, bbox: [38.50, -105.09, 39.14, -104.04], mapServer: null, layerUrl: COUNTIES.co_elpaso.layerUrl },
  co_boulder: { state: "CO", center: [40.08, -105.37], zoom: 10, bbox: [39.90, -105.71, 40.27, -105.04], mapServer: null, layerUrl: COUNTIES.co_boulder.layerUrl },
  co_broomfield: { state: "CO", center: [39.95, -105.06], zoom: 12, bbox: [39.88, -105.18, 40.06, -104.95], mapServer: null, layerUrl: COUNTIES.co_broomfield.layerUrl },

  /* Colorado's statewide composite as its own key — the exact counterpart of `txgio_statewide`.
   * Same contract: NO bbox (it must never win a click by extent), appended as the trailing
   * fallback so a click can always select something it can see, and kept LAST within its state. */
  co_statewide: {
    state: "CO",
    center: [39.0, -105.55], // Colorado centroid — only used if this key were ever "picked" (it isn't)
    zoom: 7,
    mapServer: null,
    statewide: true,
    layerUrl: CO_STATEWIDE_LAYER,
  },

  /* ═══ NEW-1 (2026-09-08) — statewide composites for every OTHER state a free service could be
   * found for, following the exact `txgio_statewide` / `co_statewide` shape: no bbox (never wins a
   * click by extent, only ever appended as the state-scoped fallback), `statewide: true` (excludes
   * it from the per-county provenance audit — see `ui-audit/gis-source-audit.mjs` header, which
   * exempts these composite pseudo-keys the same way it already exempts the two above), no
   * idField/addrField hints (the app's own live field auto-detect handles it, same as every other
   * statewide entry). Unlike Texas/Colorado, none of these states has ANY county-level entry of its
   * own here — so for a site in, say, Montana, this is the state's ONLY parcel source, not a
   * fallback behind a real county CAD. Full research trail, per-state field lists, license/coverage
   * caveats, and every state that was probed and did NOT pass: `docs/STATEWIDE-PARCELS.md`
   * (generated by `ui-audit/probe-statewide-parcels.mjs`, `npm run probe:parcels`).
   *
   * ⛔ CORRECTED (B1361425, 2026-09-08) — county boundary POLYGONS are now NATIONWIDE, not TX + CO
   * only. Every wiring pass through this file up to and including B1361424's VA/WV addendum had
   * flagged the TX/CO-only limit on this same line and recorded it as a "real, separate 25-state
   * research project" — that premise was WRONG, caught by the owner before this shipped: there is
   * ONE national source (Esri's `USA_Counties_Generalized_Boundaries`, built from Census TIGER,
   * already generalized for national-scale drawing — measured before committing to it: San
   * Bernardino County CA, the largest county in the contiguous US, is 64 vertices at that source's
   * own resolution, before this file's Douglas–Peucker pass even runs). `scripts/build-county-
   * polygons.mjs`'s `US` source (skipping TX/CO, which keep their own dedicated, higher-fidelity
   * state sources) now covers all 3,144 US counties/county-equivalents in ONE build pass. The real
   * open question was never "where is the data" — it was PAYLOAD SIZE, and that was measured, not
   * assumed: 1,063 KB uncompressed / 379 KB gzipped, a `public/` asset fetched lazily and charged
   * against ZERO JS bundle budget (confirmed against `ui-audit/perf-bundle-audit.mjs`'s own
   * documented rule for this exact asset), comfortably inside Cloudflare Pages' 25 MiB per-file cap.
   * `candidateCountiesForPoint`'s geometry-first hoist (`geometryCountyKey`) and `countyForView`'s
   * jurisdiction badge needed NO changes — both were already fully state-agnostic (verified live,
   * not assumed, against Virginia/Louisiana/Alaska points before shipping this). The one real code
   * fix this required: `noParcelSourceNote` (below) hardcoded "append ' County' unless Colorado",
   * which would have misnamed every non-Texas, non-Colorado no-source county whose real designation
   * isn't "County" — "Orleans Parish County", "Denali Borough County" — now fixed to be TX-only.
   *
   * Five of these (AR/DE/IN/NJ/NC) sit on hosts this build environment's egress policy blocks —
   * `Verify: live` items, named per-host below, per the same evidence bar Chambers/Larimer already
   * set in `countiesProvenance.js`: an official ArcGIS Online item's own cached schema (fields,
   * feature count), reachable via the allowlisted arcgis.com API even when the origin service
   * itself is not, is enough to ship on — never a guessed URL with no independent confirmation. */
  ak_statewide: {
    state: "AK", center: [64.0, -152.0], zoom: 4, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/7HDiw78fcUiM2BWn/arcgis/rest/services/AK_Parcels/FeatureServer/0",
  },
  ar_statewide: {
    // Verify: live — gis.arkansas.gov is blocked in this build environment; shipped on the
    // strength of the official item's cached schema/feature count (docs/STATEWIDE-PARCELS.md).
    state: "AR", center: [34.9, -92.4], zoom: 7, mapServer: null, statewide: true,
    // NEW-1 (Memphis radius, 2026-10-15): now relayed through /gis-proxy — measured through this PR's Cloudflare preview
    // (the sandbox cannot reach gis.arkansas.gov directly): layer 6 PARCEL_POLYGON_CAMP, Query capability, maxRecordCount
    // 200, and a point query inside each of the 22 Arkansas counties in the Memphis 100-mile radius returned a real
    // parcel (ownername, parcelid, adrlabel populated). The relay removes the unmeasured-CORS risk the Verify: live note
    // above carried.
    layerUrl: "/gis-proxy/gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Planning_Cadastre/FeatureServer/6",
  },
  /* NEW-1 (2026-09-08) — CALIFORNIA and RHODE ISLAND, both of which this repo had on record as
   * `no-free-source` with `Candidate: none found`, and both of which are REAL. The doc's own
   * claims about them ("only a static 2014 file-geodatabase, 51 of 58 counties" for California;
   * "RIGIS publishes standards and a per-town tracker, not a merged statewide layer" for Rhode
   * Island) were WRONG, not merely incomplete — they are retracted outright in
   * docs/STATEWIDE-PARCELS.md rather than softened.
   *
   * ⛔ THE BLIND SPOT THAT PRODUCED BOTH, because it is the reusable lesson and NEW-2 is the fix:
   * every earlier pass resolved a state's candidate from that STATE'S OWN `.gov` GIS host plus
   * whatever a web search surfaced. This sandbox reaches `*.arcgis.com` and cannot reach most
   * state `.gov` domains — so a state that publishes the SAME dataset to its own ArcGIS Online
   * ORGANIZATIONAL ACCOUNT was reachable all along and was never looked for. New York was already
   * saved by exactly that route (see `ny_statewide` above, which says so in its own comment) and
   * it was treated as a one-off workaround for one state instead of as the default second pass for
   * all fifty. A hand-run of that second pass over 13 `no-free-source` states returned these two.
   * `ui-audit/probe-statewide-parcels.mjs` now runs that AGOL pass systematically (NEW-2). */
  ca_statewide: {
    // MEASURED FROM THIS SANDBOX (HTTP 200): 13,138,000 parcels, polygon, 21 fields. Published by
    // ITS.CALFIRE — the California Dept. of Forestry & Fire Protection, a state agency — as a
    // public Feature Service view. Attribute-light: PARCEL_APN, FIPS_CODE, PARCEL_DMP_ID,
    // COUNTYNAME, SITE_ADDR/CITY/STATE/ZIP, FullStreetAddress, Search_PARCELAPN. NO owner field
    // and NO appraised-value field — both stay ABSENT, never zero and never an empty string, the
    // same standing this file already gives Hawaii's, New Hampshire's and Virginia's thin schemas.
    // ⛔ SIZE: at 13.1M parcels this is the largest source in the file (~21% above Florida's
    // 10.8M, already wired). That is safe because NOTHING here ever fetches a layer whole — the
    // display layer is an esri-leaflet featureLayer gated at PARCEL_MINZOOM and queried per map
    // viewport (parcelDisplay.js). ⛔ CORRECTED 2026-10-02 (NEW-2): this comment used to add "and a truncated draw is
    // reported LOUDLY via `responseWasTruncated`" — no such notice exists in the code, so a dense cell was silently
    // drawn short; the `displayMinZoom` below is the real bound. Feature count scales the SERVER's index, not
    // the client's payload.
    state: "CA", center: [37.2, -119.5], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://bz1uwWPKUInZBK94.svcs5.arcgis.com/bz1uwWPKUInZBK94/arcgis/rest/services/CA_Statewide_Parcels_Public_view/FeatureServer/0",
    /* NEW-2 (2026-10-02) — TWO MEASURED CORRECTIONS to the comment above, found by driving the real click path:
     *  · ID/ADDRESS FIELDS ARE PINNED. Unpinned, `idAttrFor` fell to the generic id-detector and returned the
     *    layer's OBJECTID (a database row number) as the parcel's "Account / ID" — the Ontario parcel read "1",
     *    not APN 011328215 (the B1875248 defect, here with a different column). `PARCEL_APN` is the APN. The
     *    situs line needs no pin: the planner panel's situs ladder already resolves `SITE_ADDR` correctly.
     *  · THE OUTLINE FLOOR IS HIGHER THAN THE GENERIC ONE, and the "truncated draw is reported loudly" claim
     *    above is NOT TRUE of this code (there is no truncation notice; the owner retired the "capped this view"
     *    banner 2026-09-24 in favour of the image regime, and this FeatureServer has no /export, so it never gets
     *    that regime). The service answers at most 2,000 features per query (maxRecordCount, measured), the
     *    outline layer asks per 512-px cell, and dense California blocks hold far more: the busiest 512-px cell
     *    measured live 2026-10-02 was 18,043 parcels at zoom 15 (SF Mission), 3,410 at zoom 16, and 1,124 at
     *    zoom 17 (Oakland 2,271 at 16; Los Angeles 1,757 at 16) — so zoom 16 still drew an arbitrary 2,000 of 3,410
     *    with nothing saying so. Zoom 17 is the first level where every sampled cell fits, and it is the app's own
     *    site-focus zoom. Below it nothing draws and the existing "zoom in to see the lines" hint says so
     *    (`displayFloorForView`); a click is UNAFFECTED at every zoom (B137 — drawn is a subset of selectable). */
    idField: "PARCEL_APN", pinIdField: true, // read by `idAttrFor` (parcelQuery.js) off this MAP entry — statewide keys have no COUNTIES config row
    displayMinZoom: 17,
  },
  ct_statewide: {
    state: "CT", center: [41.6, -72.7], zoom: 9, mapServer: null, statewide: true,
    layerUrl: "https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/Connecticut_State_Parcel_Layer_2023/FeatureServer/0",
  },
  /* B1455632 (2026-09-10) — DISTRICT OF COLUMBIA, corrected. This file's own prior finding
   * (docs/STATEWIDE-PARCELS.md) called DC `shape-mismatch`: a real attribute table (ITSPE,
   * arcgis.com-hosted) joined to a separate Tax Lots geometry layer by an SSL key, on the
   * reasoning that the app's single-`layerUrl` shape can't wire a two-service join. That candidate
   * is retired — layer 40 below is ONE service with both the geometry AND the rich attribute set,
   * no join required, so the shape-mismatch objection doesn't apply to it.
   * ⛔ LAYER 40 ("Owner Polygons / Common Ownership Layer"), NOT layer 33 ("Parcel Lots") on the
   * same service — 33 carries only 1,124 features and returns ZERO downtown, the same wrong-scope
   * trap as Nebraska's original wiring. MEASURED FROM THE OWNER'S OWN BROWSER 2026-09-10 (this
   * sandbox's egress policy blocks maps2.dcgis.dc.gov, a DC .gov host, same signature as every
   * other Verify:live state below) — 137,400 features, 632ms, richest attribute set of anything
   * wired in this file: OWNERNAME, owner mailing address, PREMISEADD, LANDAREA, PROPTYPE, USECODE,
   * NEWLAND/NEWIMPR/NEWTOTAL assessed values, SALEPRICE, SALEDATE, ASSESSMENT, ANNUALTAX, TAXRATE,
   * NBHDNAME. Verify: live — maps2.dcgis.dc.gov is blocked in this build environment. */
  dc_statewide: {
    state: "DC", center: [38.9072, -77.0369], zoom: 12, mapServer: null, statewide: true,
    layerUrl: "https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Property_and_Land_WebMercator/FeatureServer/40",
  },
  de_statewide: {
    // Verify: live — enterprise.firstmap.delaware.gov is blocked in this build environment.
    // This is the "without Ownership Information" public copy: id + acreage only, by design.
    state: "DE", center: [39.0, -75.5], zoom: 9, mapServer: null, statewide: true,
    layerUrl: "https://enterprise.firstmap.delaware.gov/arcgis/rest/services/PlanningCadastre/DE_StateParcels/FeatureServer/0",
  },
  fl_statewide: {
    // NEW-1 (2026-09-24) — repointed to the shared FL_STATEWIDE_LAYER const (defined above,
    // alongside TXGIO_STATEWIDE_LAYER/CO_STATEWIDE_LAYER) so this entry and the 17 scoped FL
    // county rows above can never diverge on the URL. Byte-identical to the prior inline literal.
    state: "FL", center: [27.8, -81.7], zoom: 6, mapServer: null, statewide: true,
    layerUrl: FL_STATEWIDE_LAYER,
  },
  /* NEW-1 (2026-09-08, continuing B1332016) — Hawaii, Maryland, Nebraska and New Hampshire were
   * measured live from the OWNER'S OWN BROWSER, not this sandbox (every host below 403s here —
   * the same egress-allowlist policy block that already applies to AR/DE/IN/NJ/NC). Full field
   * lists, the layer-id traps (Hawaii layer 25, not 0/5/9/11/30; New Hampshire layer 1, not 0)
   * and the measurement provenance are in docs/STATEWIDE-PARCELS.md's per-state notes — this
   * comment only flags the two id traps inline, since a future re-probe that "corrects" either
   * layer id back to 0 would silently swap a polygon layer for a group layer or a point layer. */
  hi_statewide: {
    // Verify: live — geodata.hawaii.gov is blocked in this build environment; measured from the
    // owner's own browser 2026-09-08. ⛔ LAYER 25 ("Statewide TMKs"), NOT 0 (a group layer with
    // zero fields) and NOT the per-county layers 5/9/11/30. No owner, no value fields.
    state: "HI", center: [20.7, -156.4], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://geodata.hawaii.gov/arcgis/rest/services/ParcelsZoning/MapServer/25",
  },
  in_statewide: {
    // Verify: live — gisdata.in.gov is blocked in this build environment. No owner/value fields
    // in this layer at all (confirmed via item metadata, not just unreachable here).
    state: "IN", center: [39.9, -86.3], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://gisdata.in.gov/server/rest/services/Hosted/Parcel_Boundaries_of_Indiana_Current/FeatureServer/0",
  },
  ma_statewide: {
    state: "MA", center: [42.3, -71.8], zoom: 8, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0",
  },
  /* B1455632 (2026-09-10) — MAINE, corrected. The prior finding called this `shape-mismatch`: the
   * "Maine Parcels Organized Towns" mosaic needs joining to a separate ADB ownership/value table.
   * ⛔ LAYER 10 IS THE ONLY LAYER ON THIS SERVICE — NOT layer 0, which does not exist here; the
   * task's own field list (TOWN, COUNTY, STATE_ID, MAP_BK_LOT, PROP_LOC) already comes off THIS
   * layer with no join needed for id/situs. Owner/value still require the ADB join and stay absent.
   * MEASURED FROM THIS SANDBOX (HTTP 200, reachable — services1.arcgis.com): 708,382 features,
   * esriGeometryPolygon, 158–174ms, extent covers 98% lat / 102% lon of Maine's bbox (real
   * `extentCoverageCheck`, `ui-audit/lib/statewideCoverage.mjs`), a ~7-mile envelope query at
   * Portland answered in 378ms (2000 features, capped) — well inside the app's 8s budget.
   * ⛔ "ORGANIZED TOWNS" EXCLUDES MAINE'S UNORGANIZED TERRITORY — roughly half the state's LAND
   * AREA (the North Woods) but almost none of its parcels (a handful of people, no municipal
   * government). Documented plainly in docs/STATEWIDE-PARCELS.md — never implied as full coverage.
   * The publisher's own notice ("no complete statewide parcel data layer for Maine… data for many
   * towns is more than fifteen years old") still applies to the ORGANIZED-town data this DOES
   * carry, so currency is uneven by town even within the covered footprint. */
  me_statewide: {
    state: "ME", center: [45.2, -69.3], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/RbMX0mRVOFNTdLzd/ArcGIS/rest/services/Maine_Parcels_Organized_Towns/FeatureServer/10",
  },
  md_statewide: {
    // Verify: live — mdgeodata.md.gov is blocked in this build environment; measured from the
    // owner's own browser 2026-09-08. Owner NAME is absent on this layer — only the owner's
    // MAILING ADDRESS (OWNADD1 etc). Leave owner absent; never fabricate it from the mailing fields.
    state: "MD", center: [39.0, -76.7], zoom: 8, mapServer: null, statewide: true,
    layerUrl: "https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_ParcelBoundaries/MapServer/0",
  },
  mn_statewide: {
    // Opt-in coverage — counties choose to participate quarterly, so completeness varies.
    state: "MN", center: [46.0, -94.6], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://utility.arcgis.com/usrsvcs/servers/1627519e8d3f42bcb55532d48e9a61e5/rest/services/OpenParcels/plan_parcels_open/MapServer/0",
  },
  mt_statewide: {
    state: "MT", center: [47.0, -109.6], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://services.arcgis.com/qnjIrwR8z5Izc0ij/ArcGIS/rest/services/Montana_Cadastral_Framework/FeatureServer/1",
  },
  nc_statewide: {
    // Verify: live — services.nconemap.gov is blocked in this build environment. The URL's own
    // "/secure/" path segment is ambiguous (the item's own `access` field reads public) — confirm
    // it isn't a login wall as part of the live check, not just host reachability.
    state: "NC", center: [35.6, -79.4], zoom: 7,
    mapServer: "https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/MapServer",
    statewide: true,
    layerUrl: "https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/MapServer/0",
  },
  nd_statewide: {
    // Owner/situs/value live on a separate joinable TaxRoll table (layer 1) — not joined here;
    // this layer alone carries id + acreage, the same attribute-light shape as Utah/Delaware.
    state: "ND", center: [47.5, -100.5], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/GOcSXpzwBHyk2nog/arcgis/rest/services/NDGISHUB_Parcels/FeatureServer/0",
  },
  ne_statewide: {
    // ⛔ CORRECTED 2026-09-09 (NEW-1, continuing B1332016). The PRIOR wiring here —
    // gis.ne.gov/Agency/rest/services/TaxParcelsDED/MapServer/0 — was NOT statewide despite
    // carrying `statewide: true`: its own layer extent converts to roughly 40.98–41.21°N /
    // -96.34 to -95.84°W, which is Douglas/Sarpy/Cass/Saunders counties (the Omaha metro) PLUS
    // Pottawattamie/Mills counties across the state line in Iowa — 75,394 features, and a query
    // at Omaha's own coordinates (41.2565, -95.9345) returned ZERO because Omaha sits just north
    // of that layer's own covered extent. Found by the first real spatial (point-in-envelope)
    // query run against every wired state, 2026-09-09 — every earlier pass had only checked this
    // layer's METADATA (capabilities, field list), never asked it a question at a real coordinate.
    // Verify: live — gis.ne.gov is blocked in this build environment; the layer below and every
    // fact about it were measured from the owner's own browser, 2026-09-09. "Nebraska Statewide
    // Parcels External" (NE OCIO Enterprise portal — note the path is /Enterprise/, not the old
    // /Agency/), 1,154,898 features, esriGeometryPolygon, capabilities Query,Extract,
    // maxRecordCount 2000. Fields: State_PID, Parcel_ID, Situs_Address, Ph_Full_Address,
    // Legal_Description, Twn, Sect, Rng, Acres_Deeded, GIS_Acres, Subdivision, County_ID. Verified
    // GENUINELY statewide by five point probes spread across Nebraska, each returning a real
    // parcel with a DISTINCT county: Omaha (Douglas, 055), Scottsbluff in the far western
    // panhandle (Scotts Bluff, 157), Norfolk in the north (Madison, 119), McCook in the southwest
    // (Red Willow, 145), and Lincoln (Lancaster, 109) — the same five-point spread this file's own
    // NEW-2 extent-coverage check now runs automatically for every wired state.
    state: "NE", center: [41.5, -99.8], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://gis.ne.gov/Enterprise/rest/services/StatewideParcelsExternal/FeatureServer/0",
  },
  nh_statewide: {
    // Verify: live — nhgeodata.unh.edu is blocked in this build environment; measured from the
    // owner's own browser 2026-09-08. ⛔ LAYER 1 ("Parcels"), NOT 0 ("Parcel Points" — POINT
    // geometry, unusable for the app's polygon click routing). No owner, no value fields.
    state: "NH", center: [43.7, -71.6], zoom: 8, mapServer: null, statewide: true,
    layerUrl: "https://nhgeodata.unh.edu/nhgeodata/rest/services/CAD/ParcelMosaic/MapServer/1",
  },
  nj_statewide: {
    /* NEW-1 (B2384880, 2026-10-20) — NJOGIS's OWN ArcGIS Online copy of the same composite (item 533599bb…, owner NJOGIS, "Parcels and MOD-IV
     * Composite of NJ, Web Mercator (3857)"), the same "prefer the official AGOL mirror" call ny_statewide and Fort Bend make: maps.nj.gov is a
     * `.gov` host this build environment's egress policy blocks (no measurement possible from here), the mirror answers 200 with `access-control-allow-origin: *`
     * so it needs no relay, and its parcels ARE the statewide composite — MEASURED 2026-10-20: 3,481,240 polygons, 21 counties, ALL 564 municipalities
     * present (docs/STATEWIDE-PARCELS.md "New Jersey municipalities"), maxRecordCount 2000, point query 0.28–0.66 s. Fields: PAMS_PIN (the parcel id),
     * PROP_LOC (the situs), OWNER_NAME (REDACTED for web use under Daniel's Law — that is the source's choice; the card shows what is there), CALC_ACRE,
     * MUN_NAME / COUNTY. ~11% of parcels (403,260) carry geometry with no MOD-IV attributes (right-of-way / unmatched) — they answer with their lot lines. */
    state: "NJ", center: [40.1, -74.7], zoom: 8, mapServer: null, statewide: true,
    idField: "PAMS_PIN", addrField: "PROP_LOC",
    layerUrl: "https://services2.arcgis.com/XVOqAjTOJ5P6ngMu/arcgis/rest/services/Parcels_Composite_NJ_WM/FeatureServer/0",
  },
  /* B1455632 (2026-09-10) — NEVADA, corrected. The prior finding declined Nevada on a LEGAL basis
   * (the state demographer/DCNR mosaic is restricted from public redistribution under NRS 250) —
   * that verdict stands for THAT layer, and is a different service from this one. This is a
   * SEPARATE, previously-unfound candidate published by the Nevada DIVISION OF WATER RESOURCES —
   * every earlier search targeted the state GIS office and its own demographer's org, which is
   * exactly why a water-agency-published statewide parcel mosaic was missed. No public-record
   * restriction is stated on this item; MEASURED FROM THE OWNER'S OWN BROWSER 2026-09-09/10 —
   * arcgis.water.nv.gov is a Nevada .gov host this build environment's egress policy blocks (same
   * signature as every other Verify:live state here). Fields: APN, County, SiteCity, Acres,
   * SourceDate, Website. `Website` is a per-parcel deep link to that county assessor's own record —
   * no other wired source carries this field; surfaced as a clickable "View record ↗" row
   * (`appraisal.js`'s "County record" field mapping + `ParcelInfoCard.jsx`'s link-value row). Clark
   * and Washoe counties' own per-county layers are therefore superseded by this statewide layer and
   * are deliberately NOT wired separately (`countiesProvenance.js`).
   *
   * ⛔ B1455632 (2026-09-11) — THE ORIGINAL `County_Parcels_in_Nevada` SERVICE WENT EMPTY AND WAS
   * SWAPPED FOR ITS SIBLING. The service above was healthy at 8:50 PM Central on 2026-09-10 (the
   * 1,394,188-feature count and the five-point spread verified at that time) and by 10:57 PM the
   * SAME service was reporting zero layers, with `/0` answering "404 Layer not found" — not a
   * throttle (an earlier note here blamed rate-limiting after heavy testing; that explanation is
   * RETRACTED — a throttle cannot empty a service's own layer list). The state republished the same
   * data one service name over, on the same `arcgis.water.nv.gov` host, and left the old service
   * name as an empty shell: `BaseLayers/County_Parcels_In_Nevada_Yellow/MapServer/0` ("County
   * Parcels Yellow"), re-verified 2026-09-11 morning Central — 1,394,188 features (IDENTICAL to the
   * pre-outage count), esriGeometryPolygon, maxRecordCount 2000, capabilities "Map,Query,Data", same
   * field list. Five spread probes confirmed real parcels: Las Vegas 132ms (APN 16217899002, Clark),
   * Reno 203ms (APN 1105125, 0.495 ac, Washoe), Elko 147ms (APN 006090, 1.111 ac, Elko), Carson City
   * 103ms (APN 420301, 3.920 ac, Carson City), Pahrump 178ms (APN 3529121, 8.129 ac, Nye).
   * ⛔ WIRING NOTE: this service REJECTS `resultRecordCount` outright with "Pagination is not
   * supported" — it accepts `returnCountOnly`. Nothing in this app's own query paths sends
   * `resultRecordCount` against a `COUNTIES_MAP` entry (point identify is a plain intersect query;
   * esri-leaflet's display FeatureLayer only sends `resultOffset`/`resultRecordCount` when
   * `fetchAllFeatures` is set, which this layer's config does not set) — confirmed against the
   * vendored esri-leaflet 3.0.12 source before relying on it. Any NEW query built against this URL
   * (a probe, a discovery/health-sweep script, a future feature) must not add one either.
   * Verify: live — arcgis.water.nv.gov is blocked in this sandbox. */
  nv_statewide: {
    state: "NV", center: [39.5, -117.0], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://arcgis.water.nv.gov/arcgis/rest/services/BaseLayers/County_Parcels_In_Nevada_Yellow/MapServer/0",
  },
  ny_statewide: {
    // The publicly-cited host (gisservices.its.ny.gov) is blocked here — this wires NY's OWN
    // official ArcGIS Online mirror (org account NYSGIS_GPO, not a third party) instead, the
    // same "prefer the reliable AGOL copy" call this file already made for Fort Bend (FBCAD).
    // Covers the counties+NYC that opted in; a companion Footprint layer (not wired) names which.
    // NEW-1 (2026-10-20) — MEASURED: the layer holds 38 of New York's 62 counties (the five NYC boroughs among them; its Footprint
    // layer /0 names them, and a per-county count of /1 agrees). The other 24 are listed in nyParcels.js NY_UNCOVERED: a click there is
    // never sent to this layer — it reaches that county's own row, or the honest "<County> — no parcel data wired here yet." sentence.
    excludedCounties: NY_UNCOVERED,
    state: "NY", center: [42.9, -75.5], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://services6.arcgis.com/EbVsqZ18sv1kVJ3k/arcgis/rest/services/NYS_Tax_Parcels_Public/FeatureServer/1",
  },
  oh_statewide: {
    // Owner name and appraised value are deliberately absent from this privacy-scrubbed public
    // view (a MailAddressAll field exists as a mailing-address proxy).
    state: "OH", center: [40.4, -82.8], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://services2.arcgis.com/MlJ0G8iWUyC7jAmu/arcgis/rest/services/OhioStatewidePacels_full_view/FeatureServer/0",
    /* NEW-1/NEW-2 (2026-12-13, sweep) — what this layer says about itself (lib/statewideLot.js). Every row carries `CurrentTo` (epoch ms; the whole layer read 2023-08-14
     * on 2026-11-29), so the card states the data date per lot. `detailFields` are the columns a COMPLETE row fills; Warren County holds 46,003 of 106,237 lots with all of
     * them empty (outline only) and a `CAMADataSite` that is the bare auditor prefix ending `account_nbr=`. Search: `LocalParcelID` (the county's own number) and
     * `SitusAddressAll` (one column, padded with runs of spaces → `addrPadded`). No county scope: a search has no county in hand (docs/STATEWIDE-PARCELS.md: 8 s timeout). */
    asOfField: "CurrentTo", sourceName: "Ohio’s statewide parcel layer",
    detailFields: ["LandArea", "SitusAddressAll", "StateLUC"], auditorLinkField: "CAMADataSite",
    statewideNotes: "Owner and value are not published in Ohio’s statewide view.",
    idField: "LocalParcelID", addrField: "SitusAddressAll", addrPadded: true,
    help: "Search by the county’s own parcel number or by street address.",
  },
  ri_statewide: {
    // Verify: live — risegis.ri.gov is a state `.gov` host this build environment's egress
    // allowlist blocks (confirmed: the CONNECT tunnel never opens). MEASURED FROM THE OWNER'S OWN
    // BROWSER 2026-09-08, never this sandbox: "Tax Parcels", polygon, 394,167 parcels, published
    // by RIGIS_ADMIN — the Rhode Island state GIS clearinghouse ITSELF, not a town and not a
    // third-party rehost. Fields: PlatLot (Rhode Island's own parcel identifier — RI abolished
    // county government in 1842 and each of its 39 towns keys parcels by plat + lot), Acres, E911
    // and E911_Type (address), TownCode, IMP_sqft, Last_UPD. NO owner, NO appraised value — both
    // absent, never zero or blank.
    state: "RI", center: [41.68, -71.55], zoom: 10, mapServer: null, statewide: true,
    layerUrl: "https://risegis.ri.gov/hosting/rest/services/RIDEM/Tax_Parcels/MapServer/0",
  },
  tn_statewide: {
    /* NEW-1 (TN non-state counties, 2026-10-21) — THE NINE. The Comptroller's layer says "86 of 95 counties; 9 use non-state assessment systems", and
     * a per-county count over the layer itself (outStatistics by COUNTY_ID, 2026-10-21) names them: county ids 12 Chester, 19 Davidson, 33 Hamilton, 41 Hickman,
     * 47 Knox, 63 Montgomery, 75 Rutherford, 79 Shelby, 94 Williamson — each ABSENT from the 86 counties the layer holds (not low, absent). A composite is never
     * routed a county it excludes, so a Nashville click used to go to this empty layer and read "No parcel at this point" — the 2026-10-21 report. Four have
     * their own source (tn_shelby, tn_chester, tn_davidson, tn_rutherford, and — pass 2, 2026-10-22 — tn_williamson, tn_hamilton, tn_montgomery, tn_hickman); Knox is the one named, locked gap and says so
     * (docs/STATEWIDE-PARCELS.md, "Tennessee non-state counties"). Pinned by the repo-root test tnNonStateCounties against a committed copy of that count. */
    excludedCounties: ["Chester", "Davidson", "Hamilton", "Hickman", "Knox", "Montgomery", "Rutherford", "Shelby", "Williamson"],
    state: "TN", center: [35.9, -86.4], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/YuVBSS7Y1of2Qud1/arcgis/rest/services/Tennessee_Property_Boundaries_Public_Use/FeatureServer/0",
  },
  ut_statewide: {
    // Attribute-light by design: id + situs only. Owner/value need the per-county CAMA system.
    state: "UT", center: [39.4, -111.7], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahStatewideParcels/FeatureServer/0",
  },
  /* NEW-1 (2026-09-08, continuing B1332016/B1345824) — Virginia and West Virginia were declined
   * in B1345824 round 1 on "the only reachable copy is a third-party rehost" reasoning that was
   * WRONG: it traced to this sandbox never being able to reach either state's own official host at
   * all (both sit on a `.gov`-class domain the egress allowlist blocks), not to the official host
   * being genuinely unreachable from a real browser. Measured live from the owner's OWN browser
   * 2026-09-08 — a real, unrestricted network, never this sandbox — both official hosts answer.
   * Same evidence bar as the HI/MD/NE/NH continuation above: their per-entry comments below name
   * the blocked host and the exact live-measured field list. */
  va_statewide: {
    // Verify: live — vginmaps.vdem.virginia.gov is blocked in this build environment; measured
    // from the owner's own browser 2026-09-08. This IS VGIN's own official host — not a
    // third-party rehost, correcting B1345824 round 1's declined finding. Attribute-light BY
    // DESIGN: 9 fields (PARCELID, VGIN_QPID, FIPS, LOCALITY, LASTUPDATE, PTM_ID, OBJECTID,
    // Shape__Area, Shape__Length) — no owner, no value, no acreage field (only Shape__Area),
    // the same standing this file already gives Hawaii's and New Hampshire's thin schemas.
    state: "VA", center: [37.5, -78.7], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/VA_Parcels/FeatureServer/0",
  },
  vt_statewide: {
    state: "VT", center: [44.0, -72.7], zoom: 8, mapServer: null, statewide: true,
    layerUrl: "https://services.arcgis.com/XG15cJAlne2vxtgt/ArcGIS/rest/services/VT_Parcel/FeatureServer/665",
  },
  wi_statewide: {
    state: "WI", center: [44.6, -89.9], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0",
  },
  wv_statewide: {
    // Verify: live — services.wvgis.wvu.edu is blocked in this build environment; measured from
    // the owner's own browser 2026-09-08. This IS the WV GIS Technical Center's own official
    // host — not a third-party rehost, correcting B1345824 round 1's declined finding, same as
    // Virginia above. "WVParcels", 21 fields: CleanParcelID, FullOwnerName, OWNER1, OWNER2,
    // FullPhysicalAddress, CALC_ACRE, COUNTY, Map, Parcel, Dist, CountyID. No appraised-value
    // field on this layer — left absent, never zero or a blank string. ⛔ LAYER 0 is the
    // parcels; sibling layers on the same service are 1 (Districts) and 5 (Site Address Points).
    state: "WV", center: [38.6, -80.6], zoom: 7, mapServer: null, statewide: true,
    layerUrl: "https://services.wvgis.wvu.edu/arcgis/rest/services/Planning_Cadastre/WV_Parcels/MapServer/0",
  },
  wy_statewide: {
    state: "WY", center: [43.0, -107.6], zoom: 6, mapServer: null, statewide: true,
    layerUrl: "https://services3.arcgis.com/r0iJ85SKZ4zAzz3P/arcgis/rest/services/Wyoming_Parcels_for_2026/FeatureServer/0",
  },

  /* ═══ B1455633 — IDAHO'S 13 PARTICIPATING COUNTIES ══════════════════════════════════════════
   * bboxes are generous estimates from public county geography (padded — a coarse click
   * PRE-FILTER, never authoritative, same convention as every bbox in this file). Not statewide:
   * a click in any of Idaho's other 31 counties must find NO source here, never a silent zero —
   * these bboxes are deliberately NOT unioned into one Idaho-wide fallback. `scopeWhere` matches
   * the COUNTIES_RAW entry above so the shared-URL exemption in `sharedLayerUrlConflicts()` (every
   * sharer of a non-statewide URL must carry its own distinct scope) holds for the map registry too. */
  id_ada: { state: "ID", center: [43.6150, -116.2023], zoom: 11, bbox: [43.25, -116.65, 43.85, -115.75], mapServer: null, layerUrl: COUNTIES.id_ada.layerUrl, scopeWhere: "County='Ada'" },
  id_bearlake: { state: "ID", center: [42.2266, -111.4001], zoom: 10, bbox: [41.95, -111.65, 42.70, -111.00], mapServer: null, layerUrl: COUNTIES.id_bearlake.layerUrl, scopeWhere: "County='Bear Lake'" },
  id_boise: { state: "ID", center: [43.8285, -115.8317], zoom: 10, bbox: [43.70, -116.40, 44.40, -115.10], mapServer: null, layerUrl: COUNTIES.id_boise.layerUrl, scopeWhere: "County='Boise'" },
  id_camas: { state: "ID", center: [43.3457, -114.7358], zoom: 10, bbox: [43.15, -115.40, 43.85, -114.60], mapServer: null, layerUrl: COUNTIES.id_camas.layerUrl, scopeWhere: "County='Camas'" },
  id_gooding: { state: "ID", center: [42.9383, -114.7133], zoom: 10, bbox: [42.70, -115.15, 43.35, -114.30], mapServer: null, layerUrl: COUNTIES.id_gooding.layerUrl, scopeWhere: "County='Gooding'" },
  id_jerome: { state: "ID", center: [42.7241, -114.5178], zoom: 10, bbox: [42.40, -114.60, 43.00, -113.90], mapServer: null, layerUrl: COUNTIES.id_jerome.layerUrl, scopeWhere: "County='Jerome'" },
  id_lincoln: { state: "ID", center: [42.9366, -114.4041], zoom: 10, bbox: [42.70, -114.40, 43.40, -113.50], mapServer: null, layerUrl: COUNTIES.id_lincoln.layerUrl, scopeWhere: "County='Lincoln'" },
  id_minidoka: { state: "ID", center: [42.6169, -113.6772], zoom: 10, bbox: [42.30, -113.95, 43.00, -113.05], mapServer: null, layerUrl: COUNTIES.id_minidoka.layerUrl, scopeWhere: "County='Minidoka'" },
  id_nezperce: { state: "ID", center: [46.4165, -117.0177], zoom: 10, bbox: [46.00, -117.10, 46.70, -116.30], mapServer: null, layerUrl: COUNTIES.id_nezperce.layerUrl, scopeWhere: "County='Nez Perce'" },
  id_oneida: { state: "ID", center: [42.1913, -112.2502], zoom: 10, bbox: [41.95, -113.10, 42.60, -112.00], mapServer: null, layerUrl: COUNTIES.id_oneida.layerUrl, scopeWhere: "County='Oneida'" },
  id_teton: { state: "ID", center: [43.7229, -111.1108], zoom: 10, bbox: [43.65, -111.55, 44.20, -110.90], mapServer: null, layerUrl: COUNTIES.id_teton.layerUrl, scopeWhere: "County='Teton'" },
  id_valley: { state: "ID", center: [44.5163, -116.0410], zoom: 9, bbox: [44.30, -116.25, 45.35, -115.05], mapServer: null, layerUrl: COUNTIES.id_valley.layerUrl, scopeWhere: "County='Valley'" },
  id_washington: { state: "ID", center: [44.2513, -116.9693], zoom: 10, bbox: [44.05, -117.10, 44.85, -116.30], mapServer: null, layerUrl: COUNTIES.id_washington.layerUrl, scopeWhere: "County='Washington'" },

  /* ═══ B1455634 — 21 MEASURED COUNTY ENDPOINTS (Hinds MS excluded — see COUNTIES_RAW above) ═══
   * bboxes are generous estimates from public county geography — a coarse click pre-filter only. */
  il_cook: { state: "IL", center: [41.8781, -87.6298], zoom: 10, bbox: [41.47, -88.30, 42.15, -87.35], mapServer: null, layerUrl: COUNTIES.il_cook.layerUrl },
  il_dupage: { state: "IL", center: [41.8661, -88.0834], zoom: 11, bbox: [41.70, -88.30, 42.05, -87.85], mapServer: null, layerUrl: COUNTIES.il_dupage.layerUrl },
  il_will: { state: "IL", center: [41.5250, -88.0817], zoom: 10, bbox: [41.20, -88.30, 41.72, -87.52], mapServer: null, layerUrl: COUNTIES.il_will.layerUrl },
  pa_allegheny: { state: "PA", center: [40.4406, -79.9959], zoom: 10, bbox: [40.15, -80.35, 40.65, -79.65], mapServer: null, layerUrl: COUNTIES.pa_allegheny.layerUrl },
  pa_northampton: { state: "PA", center: [40.6884, -75.2107], zoom: 10, bbox: [40.60, -75.55, 40.95, -75.05], mapServer: null, layerUrl: COUNTIES.pa_northampton.layerUrl },
  pa_cumberland: { state: "PA", center: [40.2010, -77.1997], zoom: 10, bbox: [39.95, -77.60, 40.35, -76.85], mapServer: null, layerUrl: COUNTIES.pa_cumberland.layerUrl },
  ga_gwinnett: { state: "GA", center: [33.9562, -83.9880], zoom: 10, bbox: [33.79, -84.20, 34.06, -83.68], mapServer: null, layerUrl: COUNTIES.ga_gwinnett.layerUrl },
  mi_oakland: { state: "MI", center: [42.6389, -83.2910], zoom: 10, bbox: [42.35, -83.70, 42.90, -83.00], mapServer: null, layerUrl: COUNTIES.mi_oakland.layerUrl },
  ks_wyandotte: { state: "KS", center: [39.1141, -94.6275], zoom: 11, bbox: [39.02, -94.95, 39.20, -94.55], mapServer: null, layerUrl: COUNTIES.ks_wyandotte.layerUrl },
  mo_platte: { state: "MO", center: [39.3595, -94.7803], zoom: 10, bbox: [39.15, -95.05, 39.50, -94.55], mapServer: null, layerUrl: COUNTIES.mo_platte.layerUrl },
  or_multnomah: { state: "OR", center: [45.5152, -122.6784], zoom: 10, bbox: [45.40, -123.20, 45.65, -122.35], mapServer: null, layerUrl: COUNTIES.or_multnomah.layerUrl },
  or_clackamas: { state: "OR", center: [45.3573, -122.6068], zoom: 9, bbox: [44.95, -122.85, 45.55, -121.75], mapServer: null, layerUrl: COUNTIES.or_clackamas.layerUrl },
  ky_jefferson: { state: "KY", center: [38.2527, -85.7585], zoom: 10, bbox: [38.05, -85.95, 38.40, -85.45], mapServer: null, layerUrl: COUNTIES.ky_jefferson.layerUrl },
  ms_desoto: { state: "MS", center: [34.8259, -89.9926], zoom: 10, bbox: [34.62, -90.18, 35.00, -89.65], mapServer: null, layerUrl: COUNTIES.ms_desoto.layerUrl },
  ...msMarisMap(),
  ok_oklahoma: { state: "OK", center: [35.4676, -97.5164], zoom: 10, bbox: [35.20, -97.83, 35.65, -97.20], mapServer: null, layerUrl: COUNTIES.ok_oklahoma.layerUrl },
  ok_tulsa: { state: "OK", center: [36.1540, -95.9928], zoom: 10, bbox: [35.95, -96.20, 36.35, -95.70], mapServer: null, layerUrl: COUNTIES.ok_tulsa.layerUrl },
  la_eastbatonrouge: { state: "LA", center: [30.4515, -91.1871], zoom: 10, bbox: [30.30, -91.35, 30.70, -90.85], mapServer: null, layerUrl: COUNTIES.la_eastbatonrouge.layerUrl },
  // B1574256 — center/bbox read directly from public/geo/county-polygons.json (the same nationwide
  // asset resolveCounty uses, same convention as the B1551617/B1339920 rows below), never
  // hand-typed: raw extent [-180269,59766,-179299,60327] at scale 2000, rounded to 2 dp.
  la_orleans: { state: "LA", center: [30.0233, -89.8920], zoom: 11, bbox: [29.88, -90.13, 30.16, -89.65], mapServer: null, layerUrl: COUNTIES.la_orleans.layerUrl },
  // NEW-1 (Louisiana parishes) — center/bbox computed from public/geo/county-polygons.json (the same nationwide
  // asset resolveCounty uses): raw extent / scale 2000, floored/ceiled to 2 dp; never hand-typed.
  la_ascension: { state: "LA", center: [30.2140, -90.8690], zoom: 10, bbox: [30.07, -91.11, 30.36, -90.63], mapServer: null, layerUrl: COUNTIES.la_ascension.layerUrl },
  la_assumption: { state: "LA", center: [29.8637, -91.0690], zoom: 10, bbox: [29.64, -91.26, 30.09, -90.87], mapServer: null, layerUrl: COUNTIES.la_assumption.layerUrl },
  la_iberville: { state: "LA", center: [30.2665, -91.3535], zoom: 10, bbox: [30.03, -91.70, 30.51, -91.01], mapServer: null, layerUrl: COUNTIES.la_iberville.layerUrl },
  la_stcharles: { state: "LA", center: [29.8985, -90.3452], zoom: 10, bbox: [29.70, -90.55, 30.10, -90.14], mapServer: null, layerUrl: COUNTIES.la_stcharles.layerUrl },
  la_stjames: { state: "LA", center: [30.0310, -90.7997], zoom: 10, bbox: [29.89, -90.96, 30.17, -90.63], mapServer: null, layerUrl: COUNTIES.la_stjames.layerUrl },
  la_stjohnthebaptist: { state: "LA", center: [30.1015, -90.4992], zoom: 10, bbox: [29.89, -90.69, 30.31, -90.30], mapServer: null, layerUrl: COUNTIES.la_stjohnthebaptist.layerUrl },
  la_stbernard: { state: "LA", center: [29.8402, -89.6883], zoom: 10, bbox: [29.63, -90.02, 30.05, -89.36], mapServer: null, layerUrl: COUNTIES.la_stbernard.layerUrl },
  la_stmartin: { state: "LA", center: [30.1118, -91.5350], zoom: 10, bbox: [29.72, -91.99, 30.51, -91.08], mapServer: null, layerUrl: COUNTIES.la_stmartin.layerUrl },
  la_plaquemines: { state: "LA", center: [29.4260, -89.5443], zoom: 10, bbox: [28.93, -90.07, 29.92, -89.02], mapServer: null, layerUrl: COUNTIES.la_plaquemines.layerUrl },
  la_sttammany: { state: "LA", center: [30.4465, -89.9142], zoom: 10, bbox: [30.18, -90.26, 30.72, -89.57], mapServer: null, layerUrl: COUNTIES.la_sttammany.layerUrl },
  la_lafayette: { state: "LA", center: [30.2157, -92.0905], zoom: 10, bbox: [30.04, -92.28, 30.39, -91.90], mapServer: null, layerUrl: COUNTIES.la_lafayette.layerUrl, scopeWhere: COUNTIES.la_lafayette.scopeWhere }, // scopeWhere: the same layer also holds Vermilion (la_vermilion, 2026-10-29) — every row sharing a service carries its own scope
  la_acadia: { state: "LA", center: [30.2752, -92.3785], zoom: 10, bbox: [30.06, -92.63, 30.49, -92.13], mapServer: null, layerUrl: COUNTIES.la_acadia.layerUrl },
  la_eastfeliciana: { state: "LA", center: [30.8275, -91.0700], zoom: 10, bbox: [30.65, -91.32, 31.01, -90.82], mapServer: null, layerUrl: COUNTIES.la_eastfeliciana.layerUrl },
  la_caddo: { state: "LA", center: [32.6115, -93.7645], zoom: 10, bbox: [32.19, -94.05, 33.03, -93.48], mapServer: null, layerUrl: COUNTIES.la_caddo.layerUrl },
  la_bossier: { state: "LA", center: [32.6310, -93.6123], zoom: 10, bbox: [32.23, -93.83, 33.03, -93.39], mapServer: null, layerUrl: COUNTIES.la_bossier.layerUrl },
  la_webster: { state: "LA", center: [32.7163, -93.3330], zoom: 10, bbox: [32.41, -93.53, 33.03, -93.14], mapServer: null, layerUrl: COUNTIES.la_webster.layerUrl },
  la_stmary: { state: "LA", center: [29.7245, -91.4690], zoom: 10, bbox: [29.48, -91.87, 29.96, -91.07], mapServer: null, layerUrl: COUNTIES.la_stmary.layerUrl },
  la_terrebonne: { state: "LA", center: [29.4555, -90.8572], zoom: 10, bbox: [29.12, -91.35, 29.79, -90.37], mapServer: null, layerUrl: COUNTIES.la_terrebonne.layerUrl },
  la_lafourche: { state: "LA", center: [29.5140, -90.5128], zoom: 10, bbox: [29.09, -91.00, 29.93, -90.03], mapServer: null, layerUrl: COUNTIES.la_lafourche.layerUrl },
  la_allen: { state: "LA", center: [30.6650, -92.8528], zoom: 10, bbox: [30.43, -93.13, 30.90, -92.57], mapServer: null, layerUrl: COUNTIES.la_allen.layerUrl },
  la_cameron: { state: "LA", center: [29.8245, -93.2537], zoom: 10, bbox: [29.58, -93.90, 30.07, -92.60], mapServer: null, layerUrl: COUNTIES.la_cameron.layerUrl },
  la_natchitoches: { state: "LA", center: [31.7510, -93.0763], zoom: 10, bbox: [31.34, -93.44, 32.16, -92.71], mapServer: null, layerUrl: COUNTIES.la_natchitoches.layerUrl },
  la_tangipahoa: { state: "LA", center: [30.6418, -90.4017], zoom: 10, bbox: [30.27, -90.57, 31.01, -90.24], mapServer: null, layerUrl: COUNTIES.la_tangipahoa.layerUrl },
  la_livingston: { state: "LA", center: [30.4233, -90.7145], zoom: 10, bbox: [30.19, -90.99, 30.66, -90.44], mapServer: null, layerUrl: COUNTIES.la_livingston.layerUrl },
  // NEW-1 (Louisiana, 2026-10-04) — center/bbox read from public/geo/county-polygons.json, never hand-typed.
  la_calcasieu: { state: "LA", center: [30.2710, -93.3180], zoom: 10, bbox: [30.05, -93.76, 30.50, -92.88], mapServer: null, layerUrl: COUNTIES.la_calcasieu.layerUrl },
  la_jefferson: { state: "LA", center: [29.6193, -90.1238], zoom: 10, bbox: [29.18, -90.28, 30.06, -89.97], mapServer: null, layerUrl: COUNTIES.la_jefferson.layerUrl, pointViaEnvelope: true },
  la_jeffersondavis: { state: "LA", center: [30.2695, -92.8540], zoom: 10, bbox: [30.04, -93.13, 30.50, -92.58], mapServer: null, layerUrl: COUNTIES.la_jeffersondavis.layerUrl },
  la_stlandry: { state: "LA", center: [30.5795, -92.0825], zoom: 10, bbox: [30.31, -92.49, 30.85, -91.67], mapServer: null, layerUrl: COUNTIES.la_stlandry.layerUrl },
  la_westbatonrouge: { state: "LA", center: [30.4947, -91.3120], zoom: 10, bbox: [30.33, -91.48, 30.66, -91.15], mapServer: null, layerUrl: COUNTIES.la_westbatonrouge.layerUrl },
  // NEW-1 (Louisiana, 2026-10-06) — center/bbox read from public/geo/county-polygons.json, never hand-typed.
  la_desoto: { state: "LA", center: [32.0990, -93.6923], zoom: 10, bbox: [31.85, -94.04, 32.35, -93.34], mapServer: null, layerUrl: COUNTIES.la_desoto.layerUrl, pointViaEnvelope: true },
  la_washington: { state: "LA", center: [30.8368, -90.0330], zoom: 10, bbox: [30.66, -90.35, 31.01, -89.72], mapServer: null, layerUrl: COUNTIES.la_washington.layerUrl },
  la_westfeliciana: { state: "LA", center: [30.8592, -91.4615], zoom: 10, bbox: [30.65, -91.75, 31.06, -91.17], mapServer: null, layerUrl: COUNTIES.la_westfeliciana.layerUrl },
  al_jefferson: { state: "AL", center: [33.5207, -86.8025], zoom: 10, bbox: [33.25, -87.15, 33.80, -86.45], mapServer: null, layerUrl: COUNTIES.al_jefferson.layerUrl },
  // B1551617 — Tier 1 counties (see the matching COUNTIES block above); bbox/center read directly
  // from public/geo/county-polygons.json (the same nationwide asset resolveCounty uses), never
  // hand-typed.
  ga_fulton: { state: "GA", center: [33.8453, -84.4772], zoom: 10, bbox: [33.50, -84.84, 34.19, -84.12], mapServer: null, layerUrl: COUNTIES.ga_fulton.layerUrl },
  ga_chatham: { state: "GA", center: [31.9823, -81.1400], zoom: 10, bbox: [31.73, -81.39, 32.24, -80.89], mapServer: null, layerUrl: COUNTIES.ga_chatham.layerUrl },
  // NEW-1 (2026-09-23) — center/bbox derived from each county's own measured `outSR=4326` extent
  // (queried live from this sandbox alongside the layer probe above), not hand-guessed.
  ga_dekalb: { state: "GA", center: [33.79, -84.19], zoom: 10, bbox: [33.60, -84.37, 33.99, -84.00], mapServer: null, layerUrl: COUNTIES.ga_dekalb.layerUrl },
  ga_clarke: { state: "GA", center: [33.94, -83.39], zoom: 10, bbox: [33.83, -83.56, 34.06, -83.22], mapServer: null, layerUrl: COUNTIES.ga_clarke.layerUrl },
  ga_columbia: { state: "GA", center: [33.53, -82.24], zoom: 10, bbox: [33.33, -82.46, 33.72, -82.01], mapServer: null, layerUrl: COUNTIES.ga_columbia.layerUrl },
  ga_lowndes: { state: "GA", center: [30.83, -83.25], zoom: 10, bbox: [30.60, -83.51, 31.05, -83.00], mapServer: null, layerUrl: COUNTIES.ga_lowndes.layerUrl },
  ga_jackson: { state: "GA", center: [34.13, -83.59], zoom: 10, bbox: [33.95, -83.84, 34.31, -83.34], mapServer: null, layerUrl: COUNTIES.ga_jackson.layerUrl },
  ga_bibb: { state: "GA", center: [32.81, -83.69], zoom: 10, bbox: [32.65, -83.91, 32.97, -83.47], mapServer: null, layerUrl: COUNTIES.ga_bibb.layerUrl },
  ga_dougherty: { state: "GA", center: [31.54, -84.22], zoom: 10, bbox: [31.42, -84.48, 31.67, -83.96], mapServer: null, layerUrl: COUNTIES.ga_dougherty.layerUrl },
  ga_rockdale: { state: "GA", center: [33.66, -84.05], zoom: 10, bbox: [33.51, -84.20, 33.80, -83.89], mapServer: null, layerUrl: COUNTIES.ga_rockdale.layerUrl },
  ga_paulding: { state: "GA", center: [33.93, -84.89], zoom: 10, bbox: [33.76, -85.07, 34.10, -84.71], mapServer: null, layerUrl: COUNTIES.ga_paulding.layerUrl },
  ga_bulloch: { state: "GA", center: [32.40, -81.73], zoom: 10, bbox: [32.13, -82.05, 32.67, -81.41], mapServer: null, layerUrl: COUNTIES.ga_bulloch.layerUrl },
  ga_camden: { state: "GA", center: [30.94, -81.67], zoom: 10, bbox: [30.69, -81.96, 31.19, -81.38], mapServer: null, layerUrl: COUNTIES.ga_camden.layerUrl },
  // NEW-1 (2026-09-24) — center/bbox read directly from public/geo/county-polygons.json (the same
  // nationwide asset resolveCounty uses, same convention as the B1551617/B1339920 rows above),
  // never hand-typed: raw extent [-167326,62654,-166663,63195] at scale 2000.
  ga_tift: { state: "GA", center: [31.4623, -83.4973], zoom: 10, bbox: [31.33, -83.66, 31.60, -83.33], mapServer: null, layerUrl: COUNTIES.ga_tift.layerUrl },
  // NEW-2 (2026-09-23) — center/bbox read directly from public/geo/county-polygons.json (the same
  // nationwide asset resolveCounty uses, same convention as every prior GA batch), never hand-typed.
  ga_forsyth: { state: "GA", center: [34.1925, -84.0920], zoom: 11, bbox: [34.05, -84.26, 34.33, -83.92], mapServer: null, layerUrl: COUNTIES.ga_forsyth.layerUrl },
  ga_henry: { state: "GA", center: [33.4760, -84.1380], zoom: 11, bbox: [33.30, -84.35, 33.65, -83.93], mapServer: null, layerUrl: COUNTIES.ga_henry.layerUrl },
  ga_clayton: { state: "GA", center: [33.5023, -84.3468], zoom: 11, bbox: [33.35, -84.46, 33.65, -84.24], mapServer: null, layerUrl: COUNTIES.ga_clayton.layerUrl },
  ga_coweta: { state: "GA", center: [33.3485, -84.7482], zoom: 10, bbox: [33.18, -85.01, 33.51, -84.49], mapServer: null, layerUrl: COUNTIES.ga_coweta.layerUrl },
  ga_glynn: { state: "GA", center: [31.2492, -81.5352], zoom: 10, bbox: [31.04, -81.77, 31.45, -81.30], mapServer: null, layerUrl: COUNTIES.ga_glynn.layerUrl },
  ga_screven: { state: "GA", center: [32.7657, -81.6262], zoom: 10, bbox: [32.49, -81.87, 33.04, -81.39], mapServer: null, layerUrl: COUNTIES.ga_screven.layerUrl },
  ga_bryan: { state: "GA", center: [31.9845, -81.4585], zoom: 10, bbox: [31.74, -81.78, 32.23, -81.14], mapServer: null, layerUrl: COUNTIES.ga_bryan.layerUrl },
  ga_liberty: { state: "GA", center: [31.8460, -81.4783], zoom: 10, bbox: [31.60, -81.82, 32.09, -81.14], mapServer: null, layerUrl: COUNTIES.ga_liberty.layerUrl },
  /* NEW-1 (stacked rows, 2026-11-12) — Bartow's layer is a parcel x improvement JOIN: one lot is up to 170 rows of identical geometry that differ only in FinishedArea / AccessoryArea (measured via the relay
   * 2026-11-12: PARCELID 0080-0202-001 -> 170, C003-0013-001 -> 12). `dedupeBy` makes the lot ONE lot everywhere (search list, outlines, click, lot key — lib/parcelStack.js); `dedupeDistinct` lets the
   * search ask the server for the distinct PARCELIDs first (returnDistinctValues works here, but NOT together with a record cap — measured 400), so 10 copies never fill the 10-result window. */
  ga_bartow: { state: "GA", center: [34.2455, -84.8427], zoom: 11, bbox: [34.08, -85.04, 34.41, -84.64], mapServer: null, layerUrl: COUNTIES.ga_bartow.layerUrl, dedupeBy: "PARCELID", dedupeDistinct: true, dedupeOutlines: true },
  ga_cobb: { state: "GA", center: [33.9300, -84.5558], zoom: 11, bbox: [33.75, -84.74, 34.11, -84.38], mapServer: null, layerUrl: COUNTIES.ga_cobb.layerUrl },
  ga_cherokee: { state: "GA", center: [34.2475, -84.4595], zoom: 11, bbox: [34.08, -84.66, 34.41, -84.26], mapServer: null, layerUrl: COUNTIES.ga_cherokee.layerUrl },
  // NEW-1 (2026-09-24, third pass) — center/bbox derived from public/geo/county-polygons.json
  // exactly as the earlier GA rows above do, never hand-typed.
  ga_richmond: { state: "GA", center: [33.3893, -82.0882], zoom: 10, bbox: [33.23, -82.35, 33.55, -81.83], mapServer: null, layerUrl: COUNTIES.ga_richmond.layerUrl },
  ga_whitfield: { state: "GA", center: [34.802, -84.982], zoom: 10, bbox: [34.61, -85.16, 34.99, -84.8], mapServer: null, layerUrl: COUNTIES.ga_whitfield.layerUrl },
  ga_hall: { state: "GA", center: [34.305, -83.841], zoom: 10, bbox: [34.1, -84.06, 34.51, -83.62], mapServer: null, layerUrl: COUNTIES.ga_hall.layerUrl },
  ga_effingham: { state: "GA", center: [32.348, -81.3352], zoom: 10, bbox: [32.1, -81.55, 32.6, -81.12], mapServer: null, layerUrl: COUNTIES.ga_effingham.layerUrl },
  ga_fayette: { state: "GA", center: [33.4095, -84.4967], zoom: 10, bbox: [33.26, -84.62, 33.55, -84.38], mapServer: null, layerUrl: COUNTIES.ga_fayette.layerUrl },
  ga_spalding: { state: "GA", center: [33.2668, -84.295], zoom: 10, bbox: [33.18, -84.5, 33.36, -84.09], mapServer: null, layerUrl: COUNTIES.ga_spalding.layerUrl },
  ga_newton: { state: "GA", center: [33.5578, -83.8607], zoom: 10, bbox: [33.37, -84.05, 33.74, -83.67], mapServer: null, layerUrl: COUNTIES.ga_newton.layerUrl },
  ga_barrow: { state: "GA", center: [34.0115, -83.697], zoom: 10, bbox: [33.89, -83.86, 34.13, -83.53], mapServer: null, layerUrl: COUNTIES.ga_barrow.layerUrl },
  ga_oconee: { state: "GA", center: [33.8315, -83.4627], zoom: 10, bbox: [33.69, -83.65, 33.97, -83.28], mapServer: null, layerUrl: COUNTIES.ga_oconee.layerUrl },
  ga_butts: { state: "GA", center: [33.3173, -83.969], zoom: 10, bbox: [33.19, -84.12, 33.45, -83.81], mapServer: null, layerUrl: COUNTIES.ga_butts.layerUrl },
  ga_monroe: { state: "GA", center: [33.0235, -83.9162], zoom: 10, bbox: [32.84, -84.12, 33.21, -83.71], mapServer: null, layerUrl: COUNTIES.ga_monroe.layerUrl },
  ga_troup: { state: "GA", center: [33.0438, -85.0432], zoom: 10, bbox: [32.87, -85.23, 33.22, -84.85], mapServer: null, layerUrl: COUNTIES.ga_troup.layerUrl },
  ga_peach: { state: "GA", center: [32.5628, -83.8582], zoom: 10, bbox: [32.44, -84.01, 32.69, -83.71], mapServer: null, layerUrl: COUNTIES.ga_peach.layerUrl },
  ga_muscogee: { state: "GA", center: [32.487, -84.8742], zoom: 10, bbox: [32.37, -85.08, 32.6, -84.66], mapServer: null, layerUrl: COUNTIES.ga_muscogee.layerUrl },
  ga_morgan: { state: "GA", center: [33.6243, -83.477], zoom: 10, bbox: [33.44, -83.69, 33.81, -83.27], mapServer: null, layerUrl: COUNTIES.ga_morgan.layerUrl },
  ga_baldwin: { state: "GA", center: [33.0525, -83.2353], zoom: 10, bbox: [32.92, -83.43, 33.19, -83.04], mapServer: null, layerUrl: COUNTIES.ga_baldwin.layerUrl },
  ga_brantley: { state: "GA", center: [31.192, -81.9995], zoom: 10, bbox: [31.02, -82.28, 31.37, -81.72], mapServer: null, layerUrl: COUNTIES.ga_brantley.layerUrl },
  ga_charlton: { state: "GA", center: [30.7158, -82.1495], zoom: 10, bbox: [30.36, -82.41, 31.07, -81.89], mapServer: null, layerUrl: COUNTIES.ga_charlton.layerUrl },
  ga_clay: { state: "GA", center: [31.6368, -84.962], zoom: 10, bbox: [31.49, -85.13, 31.78, -84.79], mapServer: null, layerUrl: COUNTIES.ga_clay.layerUrl },
  ga_cook: { state: "GA", center: [31.188, -83.4267], zoom: 10, bbox: [31.03, -83.57, 31.35, -83.28], mapServer: null, layerUrl: COUNTIES.ga_cook.layerUrl },
  ga_crawford: { state: "GA", center: [32.687, -83.9662], zoom: 10, bbox: [32.52, -84.2, 32.85, -83.73], mapServer: null, layerUrl: COUNTIES.ga_crawford.layerUrl },
  ga_crisp: { state: "GA", center: [31.9108, -83.7822], zoom: 10, bbox: [31.79, -83.96, 32.03, -83.61], mapServer: null, layerUrl: COUNTIES.ga_crisp.layerUrl },
  ga_dade: { state: "GA", center: [34.8063, -85.4845], zoom: 10, bbox: [34.62, -85.61, 34.99, -85.36], mapServer: null, layerUrl: COUNTIES.ga_dade.layerUrl },
  ga_dooly: { state: "GA", center: [32.158, -83.8195], zoom: 10, bbox: [32.03, -84.04, 32.29, -83.6], mapServer: null, layerUrl: COUNTIES.ga_dooly.layerUrl },
  ga_echols: { state: "GA", center: [30.7278, -82.8567], zoom: 10, bbox: [30.59, -83.14, 30.87, -82.58], mapServer: null, layerUrl: COUNTIES.ga_echols.layerUrl },
  ga_emanuel: { state: "GA", center: [32.5613, -82.3235], zoom: 10, bbox: [32.29, -82.65, 32.84, -82], mapServer: null, layerUrl: COUNTIES.ga_emanuel.layerUrl },
  ga_evans: { state: "GA", center: [32.16, -81.866], zoom: 10, bbox: [32.05, -82.02, 32.27, -81.71], mapServer: null, layerUrl: COUNTIES.ga_evans.layerUrl },
  ga_greene: { state: "GA", center: [33.5578, -83.179], zoom: 10, bbox: [33.35, -83.4, 33.76, -82.96], mapServer: null, layerUrl: COUNTIES.ga_greene.layerUrl },
  ga_lanier: { state: "GA", center: [31.022, -83.082], zoom: 10, bbox: [30.85, -83.2, 31.19, -82.97], mapServer: null, layerUrl: COUNTIES.ga_lanier.layerUrl },
  ga_meriwether: { state: "GA", center: [33.03, -84.673], zoom: 10, bbox: [32.83, -84.86, 33.23, -84.49], mapServer: null, layerUrl: COUNTIES.ga_meriwether.layerUrl },
  ga_sumter: { state: "GA", center: [32.0495, -84.1835], zoom: 10, bbox: [31.88, -84.44, 32.22, -83.93], mapServer: null, layerUrl: COUNTIES.ga_sumter.layerUrl },
  ga_turner: { state: "GA", center: [31.7093, -83.626], zoom: 10, bbox: [31.57, -83.8, 31.85, -83.45], mapServer: null, layerUrl: COUNTIES.ga_turner.layerUrl },
  ga_twiggs: { state: "GA", center: [32.6698, -83.4143], zoom: 10, bbox: [32.45, -83.6, 32.89, -83.23], mapServer: null, layerUrl: COUNTIES.ga_twiggs.layerUrl },
  ga_ware: { state: "GA", center: [31.0175, -82.4137], zoom: 10, bbox: [30.57, -82.7, 31.47, -82.13], mapServer: null, layerUrl: COUNTIES.ga_ware.layerUrl },

  // NEW-1 (2026-09-24, recurrence of B1885600) — 17 Florida counties (Jacksonville + Polk/Lakeland
  // markets); center/bbox re-derived from the REBUILT public/geo/county-polygons.json — now FL's own
  // dedicated FDEP shoreline source (see build-county-polygons.mjs's FL entry), never the nationwide
  // GENERALIZED layer the first pass used. The generalized layer's Nassau row clipped the coast short
  // of Amelia Island / Fernandina Beach (fl_nassau's old east edge was -81.5; the town runs to about
  // -81.40), so a real address on the county's own main town resolved no county at all. Never
  // hand-typed, same convention as the GA rows above. See the matching COUNTIES_RAW block above (and
  // FL_STATEWIDE_LAYER's own header) for the shared-layer provenance.
  fl_duval: { state: "FL", center: [30.34, -81.71], zoom: 10, bbox: [30.08, -82.07, 30.61, -81.36], mapServer: null, layerUrl: COUNTIES.fl_duval.layerUrl },
  fl_nassau: { state: "FL", center: [30.55, -81.74], zoom: 10, bbox: [30.25, -82.07, 30.85, -81.41], mapServer: null, layerUrl: COUNTIES.fl_nassau.layerUrl },
  fl_clay: { state: "FL", center: [29.96, -81.83], zoom: 10, bbox: [29.7, -82.07, 30.21, -81.58], mapServer: null, layerUrl: COUNTIES.fl_clay.layerUrl },
  fl_stjohns: { state: "FL", center: [29.94, -81.44], zoom: 10, bbox: [29.6, -81.69, 30.27, -81.19], mapServer: null, layerUrl: COUNTIES.fl_stjohns.layerUrl },
  fl_baker: { state: "FL", center: [30.36, -82.25], zoom: 10, bbox: [30.12, -82.48, 30.6, -82.03], mapServer: null, layerUrl: COUNTIES.fl_baker.layerUrl },
  fl_polk: { state: "FL", center: [28, -81.62], zoom: 10, bbox: [27.62, -82.13, 28.38, -81.11], mapServer: null, layerUrl: COUNTIES.fl_polk.layerUrl },
  fl_hillsborough: { state: "FL", center: [27.88, -82.41], zoom: 10, bbox: [27.56, -82.79, 28.19, -82.03], mapServer: null, layerUrl: COUNTIES.fl_hillsborough.layerUrl },
  fl_pasco: { state: "FL", center: [28.33, -82.45], zoom: 10, bbox: [28.15, -82.87, 28.5, -82.04], mapServer: null, layerUrl: COUNTIES.fl_pasco.layerUrl },
  fl_hernando: { state: "FL", center: [28.56, -82.37], zoom: 10, bbox: [28.41, -82.71, 28.72, -82.03], mapServer: null, layerUrl: COUNTIES.fl_hernando.layerUrl },
  fl_sumter: { state: "FL", center: [28.63, -82.13], zoom: 10, bbox: [28.29, -82.33, 28.98, -81.93], mapServer: null, layerUrl: COUNTIES.fl_sumter.layerUrl },
  fl_lake: { state: "FL", center: [28.81, -81.65], zoom: 10, bbox: [28.33, -81.98, 29.3, -81.32], mapServer: null, layerUrl: COUNTIES.fl_lake.layerUrl },
  fl_orange: { state: "FL", center: [28.57, -81.26], zoom: 10, bbox: [28.33, -81.68, 28.81, -80.84], mapServer: null, layerUrl: COUNTIES.fl_orange.layerUrl },
  fl_osceola: { state: "FL", center: [28, -81.26], zoom: 10, bbox: [27.62, -81.68, 28.37, -80.84], mapServer: null, layerUrl: COUNTIES.fl_osceola.layerUrl },
  fl_highlands: { state: "FL", center: [27.34, -81.25], zoom: 10, bbox: [27.01, -81.58, 27.67, -80.92], mapServer: null, layerUrl: COUNTIES.fl_highlands.layerUrl },
  fl_hardee: { state: "FL", center: [27.49, -81.81], zoom: 10, bbox: [27.32, -82.08, 27.67, -81.54], mapServer: null, layerUrl: COUNTIES.fl_hardee.layerUrl },
  fl_manatee: { state: "FL", center: [27.43, -82.4], zoom: 10, bbox: [27.19, -82.77, 27.67, -82.03], mapServer: null, layerUrl: COUNTIES.fl_manatee.layerUrl },
  fl_desoto: { state: "FL", center: [27.19, -81.81], zoom: 10, bbox: [27.01, -82.08, 27.36, -81.54], mapServer: null, layerUrl: COUNTIES.fl_desoto.layerUrl },

  az_pinal: { state: "AZ", center: [32.9940, -111.3275], zoom: 9, bbox: [32.51, -112.21, 33.48, -110.45], mapServer: null, layerUrl: COUNTIES.az_pinal.layerUrl },
  // B1339920 — bbox/center read directly from public/geo/county-polygons.json (same convention as
  // the B1551617 Tier 1 rows above), never hand-typed: [-226663,65023,-222085,68098] / scale 2000.
  az_maricopa: { state: "AZ", center: [33.2803, -112.1870], zoom: 8, bbox: [32.51, -113.33, 34.05, -111.04], mapServer: null, layerUrl: COUNTIES.az_maricopa.layerUrl },
  mo_clay: { state: "MO", center: [39.2843, -94.4153], zoom: 10, bbox: [39.11, -94.61, 39.46, -94.22], mapServer: null, layerUrl: COUNTIES.mo_clay.layerUrl },
  sc_greenville: { state: "SC", center: [34.8448, -82.4562], zoom: 10, bbox: [34.48, -82.77, 35.21, -82.14], mapServer: null, layerUrl: COUNTIES.sc_greenville.layerUrl },
  ia_polk: { state: "IA", center: [41.6782, -93.5747], zoom: 10, bbox: [41.49, -93.82, 41.86, -93.33], mapServer: null, layerUrl: COUNTIES.ia_polk.layerUrl },
  pa_lehigh: { state: "PA", center: [40.6038, -75.6195], zoom: 10, bbox: [40.42, -75.89, 40.79, -75.34], mapServer: null, layerUrl: COUNTIES.pa_lehigh.layerUrl },
  nm_bernalillo: { state: "NM", center: [35.0490, -106.6593], zoom: 10, bbox: [34.87, -107.18, 35.23, -106.14], mapServer: null, layerUrl: COUNTIES.nm_bernalillo.layerUrl },
  il_kane: { state: "IL", center: [41.9385, -88.4257], zoom: 10, bbox: [41.72, -88.61, 42.16, -88.24], mapServer: null, layerUrl: COUNTIES.il_kane.layerUrl },

  /* B1583296 — city-scoped, not a county. `bbox` is Detroit's own extent (matches cityScopes.js's
   * CITY_SCOPES bbox exactly — coarse pre-filter only, the ring geometry there decides). `cityScoped:
   * true` is REQUIRED on every entry a city scope resolves to: it is what keeps this key out of
   * candidateCountiesForPoint's blind per-state fallback (a point elsewhere in Michigan with no
   * bbox/geometry match must never be handed a source that can only ever answer inside Detroit) —
   * see that function's own comment. Test-guarded in test/cityScopes.test.js. */
  mi_detroit: {
    state: "MI", center: [42.35, -83.07], zoom: 11,
    bbox: [42.2550, -83.2877, 42.4504, -82.9103],
    cityScoped: true,
    mapServer: null, layerUrl: COUNTIES.mi_detroit.layerUrl,
  },

  // NEW-1/NEW-3/NEW-4/NEW-5, 2026-09-15 — see the matching COUNTIES block above for provenance.
  sd_pennington: { state: "SD", center: [44.0805, -103.2310], zoom: 9, bbox: [43.638, -104.094, 44.514, -101.978], mapServer: null, layerUrl: COUNTIES.sd_pennington.layerUrl },
  sd_minnehaha: { state: "SD", center: [43.6745, -96.7895], zoom: 10, bbox: [43.487, -97.140, 43.862, -96.439], mapServer: null, layerUrl: COUNTIES.sd_minnehaha.layerUrl },
  pa_luzerne: { state: "PA", center: [41.2459, -75.8813], zoom: 10, bbox: [40.902, -76.323, 41.426, -75.601], mapServer: null, layerUrl: COUNTIES.pa_luzerne.layerUrl },
  pa_lackawanna: { state: "PA", center: [41.4090, -75.6624], zoom: 10, bbox: [41.161, -75.833, 41.646, -75.434], mapServer: null, layerUrl: COUNTIES.pa_lackawanna.layerUrl },
  mi_macomb: { state: "MI", center: [42.5975, -82.8794], zoom: 10, bbox: [42.443, -83.112, 42.902, -82.700], mapServer: null, layerUrl: COUNTIES.mi_macomb.layerUrl },

  /* City-scoped entries (NEW-2/NEW-6/NEW-7, 2026-09-15) — `bbox` is each city's own ring extent,
   * matching cityScopes.js's CITY_SCOPES bbox exactly (coarse pre-filter only, the ring geometry
   * there decides). `cityScoped: true` is REQUIRED on every entry a city scope resolves to — see
   * cityScopes.js's header and mi_detroit's own comment above for why. Test-guarded in
   * test/cityScopes.test.js. */
  sd_siouxfalls: {
    state: "SD", center: [43.5512, -96.7234], zoom: 11,
    bbox: [43.4643, -96.8488, 43.6381, -96.5981],
    cityScoped: true,
    mapServer: null, layerUrl: COUNTIES.sd_siouxfalls.layerUrl,
  },
  mo_kansascity: {
    state: "MO", center: [39.0902, -94.5754], zoom: 10,
    bbox: [38.8243, -94.7653, 39.3562, -94.3854],
    cityScoped: true,
    mapServer: null, layerUrl: COUNTIES.mo_kansascity.layerUrl,
  },
  mo_independence: {
    state: "MO", center: [39.0787, -94.3486], zoom: 11,
    bbox: [39.0176, -94.4814, 39.1398, -94.2159],
    cityScoped: true,
    mapServer: null, layerUrl: COUNTIES.mo_independence.layerUrl,
  },
  tn_shelby: {
    state: "TN", center: [35.18, -89.89], zoom: 10,
    bbox: [34.98, -90.33, 35.43, -89.62], displayMinZoom: 17, // NEW-1 (95-county sweep) — see COUNTIES.tn_shelby: 18 zoom-16 cells exceed the 1,000-lot cap
    mapServer: null, layerUrl: COUNTIES.tn_shelby.layerUrl,
  },
  tn_chester: {
    state: "TN", center: [35.42, -88.64], zoom: 11,
    bbox: [35.27, -88.88, 35.58, -88.42],
    mapServer: null, layerUrl: COUNTIES.tn_chester.layerUrl,
  },
  tn_davidson: {
    state: "TN", center: [36.17, -86.78], zoom: 11,
    bbox: [35.94, -87.08, 36.43, -86.49], displayMinZoom: 17,
    mapServer: null, layerUrl: COUNTIES.tn_davidson.layerUrl,
    /* NEW-2 (2026-11-12) — the layer also holds placeholder polygons for lots across the county line (Cheatham 45, Robertson 46, Rutherford 4, Williamson 103, Wilson 58 — "ASSESSED IN WILSON COUNTY"):
     * Metro draws them but keeps no Metro record, so a CLICK is never answered by one (`pointWhere`, keyed by URL like pointOrderBy, honoured by queryAtPoint) and a search that does find one gets no Metro rows (davidsonParcel.js). */
    pointWhere: METRO_POINT_WHERE,
  },
  tn_rutherford: {
    state: "TN", center: [35.84, -86.42], zoom: 10,
    bbox: [35.60, -86.72, 36.12, -86.12], displayMinZoom: 16,
    mapServer: null, layerUrl: COUNTIES.tn_rutherford.layerUrl,
    /* NEW-2 (stacked rows, 2026-11-12) — three industrial ParcelIDs carry TWO rows (126-050.14-000 Prologis: a 0.12-ac sliver beside the 74.60-ac lot; 113-020.03-000; 126-041.00-000); the id search took the
     * first. One ParcelID is one lot and the LARGEST ring is the lot (lib/parcelStack.js). */
    dedupeBy: "ParcelID", dedupePrefer: "largest",
  },
  tn_williamson: {
    state: "TN", center: [35.86, -86.90], zoom: 10,
    bbox: [35.64, -87.26, 36.10, -86.55], displayMinZoom: 16,
    mapServer: null, layerUrl: COUNTIES.tn_williamson.layerUrl,
  },
  tn_hamilton: {
    state: "TN", center: [35.19, -85.20], zoom: 10,
    bbox: [34.95, -85.50, 35.50, -84.90], displayMinZoom: 17, // NEW-1 (95-county sweep) — see COUNTIES.tn_hamilton: one zoom-16 cell holds 1,066 lots against the 1,000 cap
    mapServer: null, layerUrl: COUNTIES.tn_hamilton.layerUrl,
  },
  tn_montgomery: {
    state: "TN", center: [36.50, -87.37], zoom: 10,
    bbox: [36.28, -87.68, 36.68, -87.07], displayMinZoom: 16,
    mapServer: null, layerUrl: COUNTIES.tn_montgomery.layerUrl,
  },
  tn_hickman: {
    state: "TN", center: [35.80, -87.47], zoom: 10,
    bbox: [35.56, -87.79, 36.04, -87.16],
    mapServer: null, layerUrl: COUNTIES.tn_hickman.layerUrl,
  },
};

// Which configured CAD county/counties could contain a clicked point — used to
// route a parcel identify WITHOUT making the user pre-pick a county. Returns the
// county keys whose padded bbox contains the point (border overlaps mean a
// straddle click yields both, so the caller can query both and merge), with any
// STATEWIDE parcel source (TxGIO) appended LAST as a universal fallback.
//
// Why the statewide fallback (B130): the TxGIO layer paints parcel OUTLINES across
// every Texas county (it backs the visible lines wherever a county's own CAD is
// down or unconfigured). Querying it only inside its own bbox meant a click could
// see an outline it couldn't select — e.g. a Fort Bend lot showed a TxGIO outline,
// but the click queried only Harris (empty) + FBCAD (host down) and reported "no
// parcel right there." Making the statewide layer queryable everywhere keeps the
// hit-test aligned with what's drawn. It's appended AFTER the bbox matches so a
// county's own CAD still answers first (more authoritative, richer fields) and the
// statewide layer only catches clicks the county CAD didn't; the answering county
// is then corrected via `countyAtPoint` (B36a).
//
// NOTE on the first element: a second caller (MapFinder's Layers-panel jurisdiction
// resolver) reads candidate[0]. The out-of-bbox branch below therefore returns ALL
// counties in config order (harris first) — byte-identical to the pre-B130 fallback
// — so that default still lands on Harris when the view is away from every county;
// the statewide source is among them, so a click still gets its coverage there too.
// The statewide append only AUGMENTS the in-bbox case (where Fort Bend lives — it
// matches harris+fortbend but not the chambers bbox), so candidate[0] is unchanged.
/* NEW-5 — which state a point is in, for the out-of-every-county-bbox branch below. ONE definition,
 * shared with the Colorado capability guard (`siteRegion.js`) rather than a second copy here: two
 * envelopes that could drift apart would mean click routing and the guard disagreeing about what
 * state a site is in, which is precisely the failure this work exists to prevent.
 *
 * ⛔ TX/CO-ONLY — kept ONLY as the pre-geometry fallback `resolvedState` below uses while the
 * nationwide county-polygon asset hasn't landed yet. Do not call this directly from click routing
 * again (B1457152) — see that function's header for why. */
const stateForPoint = (lat, lng) => siteState({ lat, lng });

/* B209502 — the GEOMETRY answer for a point: `{ key, nearEdge }` for a county Planyr has a source
 * for, else null. `nearEdge` is B209502's own uncertainty flag (true within ~150 m of the resolved
 * county's line) so a caller can tell "the polygon is confident" from "the polygon picked a side,
 * but only barely"; `geometryCountyKey` is the key-only shorthand `countyForView` uses.
 *
 * ⛔ B1597232 — DERIVED FROM `countyIdentity`, NOT A SECOND COPY OF IT. This used to re-run the
 * city-scope test, `resolveCounty` and `countyKeyForName` itself — the same three steps
 * `countyIdentity` (below) already performs, reaching the same answer by the same route. Two
 * implementations of one question is the shape `docs/DATA.md` bans, and the duplication is what let
 * the two DIVERGE in the way that mattered: `countyIdentity` distinguishes "no county resolved"
 * from "a real county resolved and Planyr has NO source for it", and this function flattened both
 * to the same `null`. `candidateCountiesForPoint` therefore could not tell a genuine unknown from a
 * known gap, and treated the gap as licence to fall back to a neighbouring county's service — the
 * Wayne→Oakland defect its own comment now records. There is ONE resolver; this is its projection,
 * so click routing and the jurisdiction heading cannot disagree about which county a point is in
 * (two envelopes that could drift apart is precisely the failure NEW-5 already fought). */
function geometryCountyAnswer(lat, lng) {
  const id = countyIdentity(lat, lng);
  return id.status === "ok" ? { key: id.key, nearEdge: !!id.nearEdge } : null;
}
function geometryCountyKey(lat, lng) {
  const a = geometryCountyAnswer(lat, lng);
  return a ? a.key : null;
}

/* ⛔ B1457152 — WHICH STATE A POINT IS IN, ANSWERED BY THE SAME NATIONWIDE GEOMETRY, NOT THE
 * TX/CO-ONLY ENVELOPE. Read before touching `candidateCountiesForPoint`'s no-bbox-match branch.
 *
 * `stateForPoint` above only knows two rectangles (Texas, Colorado) — a relic of the app's first
 * two states. Every OTHER wired state (Nevada, DC, Maine, California, …) has ONLY a statewide
 * pseudo-county with no `bbox` at all (see the `_statewide` entries above), so a click there always
 * missed `within` AND `stateForPoint`, and fell to `candidateCountiesForPoint`'s last-resort branch.
 * That branch used to return literally EVERY configured source in the country for such a click — a
 * Las Vegas point fired 67+ `/query` requests, one per county from Harris to Connecticut, because
 * the routing code could not tell Nevada from nowhere (measured live 2026-09-10, B1457152/B1457153).
 *
 * The fix is to ask the SAME nationwide county-polygon asset `geometryCountyKey` already reads
 * (B209502, `public/geo/county-polygons.json` — every US county, not just TX/CO) for the point's
 * real state, independent of whether a specific per-county entry is configured for it — a
 * purely-statewide state like Nevada has no per-county row to hoist, but its `state` field on the
 * resolved county answer is still real and lets `candidateCountiesForPoint` narrow to just that
 * state's configured source(s) instead of guessing every state's. Falls back to the coarse TX/CO
 * envelope only while the asset has not landed yet (`resolveCounty` reports `pending`), so the very
 * first click after a cold boot still narrows to something real whenever it honestly can — and,
 * exactly as before, an unresolved point returns no candidates rather than every candidate (see the
 * call site's own comment for why "no candidates" is the safe answer, never "all of them"). */
function resolvedState(lat, lng) {
  const ans = resolveCounty(lat, lng);
  if (ans && ans.status === "ok" && ans.state) return ans.state;
  return stateForPoint(lat, lng);
}

/* NEW-1 — could the map's CURRENT VIEW plausibly reach this county's live parcel source at all?
 * A parcel-source-down notice naming a county the viewport is nowhere near is a confident, useless
 * answer — reported live: panned to Texarkana (Bowie County, far NE Texas) and told "Chambers
 * County's live parcel server is unavailable", Chambers being a Gulf Coast county ~300 miles away.
 * `MapFinder`'s outage banners (the hang-guard's `markDown` and its snapshot-swap twin) are keyed
 * to whichever county's DISPLAY LAYER happened to fail, with no check that the county is anywhere
 * near what's on screen — a real county layer stays mounted (and can therefore still time out)
 * however far the user has since panned, because every configured county's outline is loaded at
 * once in select mode (`Object.keys(layerUrlsRef.current).forEach(addDisplay)`).
 *
 * Pure axis-aligned overlap between the viewport bounds and the county's own `bbox` — the exact
 * same coarse screen `candidateCountiesForPoint` uses for click routing, just asked from the other
 * side (does the county reach the view, not does the view contain a point). The bbox is already
 * padded for border straddles (see COUNTIES_MAP_RAW's header), so this needs no extra margin. A
 * county with no bbox (never true for a real, addressable county — only the `statewide` composites
 * lack one, and they're never the ones named in a "such-and-such COUNTY" banner) stays plausible
 * rather than risk silencing a real notice over a data gap. `bounds` is a plain
 * `{south, west, north, east}` (Leaflet's LatLngBounds shape, kept out of this module on purpose —
 * pure/Node-testable, no Leaflet import). */
export function countyBboxIntersectsView(key, bounds) {
  const b = COUNTIES_MAP[key] && COUNTIES_MAP[key].bbox;
  if (!b || !bounds) return true;
  const [minLat, minLng, maxLat, maxLng] = b;
  return minLat <= bounds.north && maxLat >= bounds.south && minLng <= bounds.east && maxLng >= bounds.west;
}

/* B1976336 (NEW-1) — WHICH PARCEL SOURCES MAY THE "SELECT PARCELS" OUTLINE LAYER DRAW FOR THIS VIEW?
 * The display-path twin of B1457152 (which narrowed the CLICK path only): select mode used to add a
 * display layer for EVERY wired source in the country, so one zoom near Cartersville GA fired ~400
 * `/query` tile requests across 65 services (Texas, Alaska, Connecticut…), starved the imagery and
 * attributed Harris County on a Georgia map.
 *
 * ONE SOURCE PER AREA (amendment, measured live after the first cut: Fulton County's layer drew on
 * top of Bartow's). A per-county bbox is a padded RECTANGLE — Fulton's reaches Bartow's ground — so
 * the county half asks the same nationwide county GEOMETRY the click path does
 * (`candidateCountiesForPoint`, which already narrows a confidently-resolved point to its own
 * county) at a sample grid over the view, never a rectangle test. A statewide composite qualifies
 * only for ground no county source covers; the caller adds it for a county whose live layer fails.
 * Only while the geometry asset is not yet resident does it fall back to bbox overlap (the old
 * over-inclusive-but-bounded answer) so the first frame is never empty. A view over a state with no
 * source returns []. `bounds` is a plain `{south, west, north, east}`. Pure. Mirrors the click
 * path's narrowing, so what you SEE still equals what you can SELECT (B137). */
/* NEW-1 (settle cost) — a settle asks this for the SAME view more than once (the source sync, then the
 * outline-floor hint via `displayFloorForView`), and each ask is 81 county point-in-polygon resolves
 * (~25 ms measured at a Bartow zoom). One remembered answer per exact view removes the repeats; it is only
 * kept when the county geometry was resident (a `pending` answer is the transient bbox fallback and must be
 * recomputed once the asset lands). */
let _viewSourcesMemo = null;
export function displaySourcesForView(bounds) {
  if (!bounds) return [];
  const mk = `${bounds.south}|${bounds.west}|${bounds.north}|${bounds.east}`;
  if (_viewSourcesMemo && _viewSourcesMemo.key === mk) return _viewSourcesMemo.out.slice();
  const out = new Set();
  const N = 8; // (N+1)² sample points
  /* B2092656 ×3 — "pending" is a property of the geometry asset, not of a point (`resolveCounty` answers pending iff
   * the polygons are not resident), so it is asked ONCE. It used to be a full point-in-polygon + distance-to-edge
   * resolve per sample point, on top of the one `candidateCountiesForPoint` already makes — half of this sweep's
   * cost (~35 ms of one task at Katy's three-county corner on the first Select-on). */
  /* BATCH K STAGE 2 — a view over a state whose rows are still downloading is as `pending` as one before the geometry lands: kick the loads, take the bbox
   * fallback this frame, and do NOT memoize (the listeners re-run the map once the rows are in). */
  const tablesPending = !parcelTablesReadyForView(bounds);
  if (tablesPending) lazyStatesForView(bounds).forEach((st) => kickParcelState(st));
  const pending = !countyPolygonsReady() || tablesPending;
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const lat = bounds.south + ((bounds.north - bounds.south) * i) / N;
      const lng = bounds.west + ((bounds.east - bounds.west) * j) / N;
      const cands = candidateCountiesForPoint(lat, lng).filter((k) => COUNTIES_MAP[k]);
      const county = cands.filter((k) => !COUNTIES_MAP[k].statewide);
      if (county.length) county.forEach((k) => out.add(k));
      else cands.forEach((k) => out.add(k)); // statewide composites: only where no county source covers the point
    }
  }
  if (pending) {
    Object.entries(COUNTIES_MAP).forEach(([k, c]) => {
      if (!c.statewide && c.bbox && countyBboxIntersectsView(k, bounds)) out.add(k);
    });
  }
  const res = [...out];
  _viewSourcesMemo = pending ? null : { key: mk, out: res };
  return res.slice();
}

/* NEW-1 (2026-10-04) — a queryable MapServer CAD no longer draws the county's own /export picture in the
 * wide band (Planyr owns outlines and numbers), so its vector outline starts at PARCEL_VECTOR_MINZOOM and
 * the wide band draws nothing for it. The image-only statewide source is the one exception: it draws its
 * (label-free, Planyr-coloured) image from PARCEL_MINZOOM. 0 = no MapServer-specific floor. Pure. */
function mapServerOutlineFloor(url) {
  const u = trimLayerUrl(url);
  if (!u || u === trimLayerUrl(STATEWIDE_PARCEL_LAYER)) return 0;
  // A MapServer sublayer, or a bare MapServer root (the runtime resolves the sublayer later).
  return /\/MapServer(\/\d+)?$/i.test(u) ? PARCEL_VECTOR_MINZOOM : 0;
}

/* NEW-1 (2026-10-04) — the attribute the lot NUMBER is drawn from, by service URL (the display layer only
 * knows its URL). `lotNumberField` overrides `idField` where the search field is not the number a person
 * would look up: Chambers' `idField` is `Parcel_Id` but the CAD account he searches by is `Accounts.Account`
 * (a joined layer — the layer resolves the table-prefixed spelling from its own metadata). A statewide
 * image-only source has no queryable attributes, so it has none. Null = no number to draw. Pure. */
export function lotNumberFieldForUrl(url) {
  const u = trimLayerUrl(url);
  if (!u || u === trimLayerUrl(STATEWIDE_PARCEL_LAYER)) return null;
  for (const key of Object.keys(COUNTIES_MAP)) {
    const m = COUNTIES_MAP[key], c = COUNTIES[key] || {};
    if (trimLayerUrl(c.layerUrl || (m && m.layerUrl)) !== u) continue;
    const f = c.lotNumberField || c.idField || (m && (m.lotNumberField || m.idField));
    if (f) return f;
  }
  return null;
}

/* The attribute the SAVED COPY (Drive snapshot) labels each lot with — the same account the live CAD shows,
 * so a lot reads one number whether the county server is up or down (owner decision 2026-10-05).
 * Chambers: `geo_id` — the state record's GEO_ID IS the CCAD account (lot 15835 → 00321-02000-00100-100001,
 * identical to the live `Accounts.Account`; `prop_id` is the county parcel number, not the account).
 * Fort Bend: `quickrefid` (the R-number FBCAD shows, same as live). Waller: `prop_id` — Waller's live source is the
 * image-only statewide layer, so there is no live number to match; prop_id is the property id Planyr's record
 * panel already calls the account (GEO_ID is Waller's separate geographic id). null = no number. Pure. */
export const SNAPSHOT_LOT_NUMBER_FIELD = { chambers: "geo_id", waller: "prop_id", fortbend: "quickrefid" };
export function snapshotLotNumberField(county) {
  return SNAPSHOT_LOT_NUMBER_FIELD[String(county || "").toLowerCase().replace(/\s+/g, "")] || null;
}

/* A county key's name as the TxGIO statewide layer spells it in its `county` column (upper-case: 'CHAMBERS',
 * 'FORT BEND', 'AUSTIN'), read off the county's registry label ("Chambers County · CCAD", "Fort Bend · FBCAD").
 * null when it cannot be told — callers then fall back to drawing the whole state. Pure. */
export function statewideCountyName(key) {
  const label = COUNTIES[key] && COUNTIES[key].label;
  if (!label) return null;
  const n = String(label).split("·")[0].replace(/\s+County\s*$/i, "").trim().toUpperCase();
  return n || null;
}

/* Which counties a statewide image BACKUP should draw (V1475200 follow-up, 2026-10-04: "should a failed Chambers
 * source push the WHOLE view to statewide, or only the Chambers part?" — only the Chambers part).
 *   statewideKey  the statewide composite being drawn
 *   baseSources   `displaySourcesForView(bounds)` — the sources the view needs with NOTHING failed
 *   downKeys      the county keys whose own layer failed
 * Returns an array of county names, or null = draw the whole state. null when the statewide source is itself
 * the primary for some of the view (a county with no CAD of its own must still be drawn), when nothing is down,
 * or when a failed county's name cannot be told. Pure. */
export function statewideBackupScope(statewideKey, baseSources, downKeys) {
  // Primary for part of the view: the composite itself, OR a county parked on it (Waller's own source IS the statewide URL).
  const swUrl = trimLayerUrl(COUNTIES_MAP[statewideKey] && COUNTIES_MAP[statewideKey].layerUrl);
  const urlOf = (k) => trimLayerUrl((COUNTIES_MAP[k] && COUNTIES_MAP[k].layerUrl) || "");
  if ((baseSources || []).some((k) => k === statewideKey || (swUrl && urlOf(k) === swUrl))) return null;
  const st = COUNTIES_MAP[statewideKey] && COUNTIES_MAP[statewideKey].state;
  const names = [];
  for (const k of downKeys || []) {
    if (!COUNTIES_MAP[k] || COUNTIES_MAP[k].statewide || COUNTIES_MAP[k].state !== st) continue;
    const n = statewideCountyName(k);
    if (!n) return null;
    names.push(n);
  }
  return names.length ? [...new Set(names)].sort() : null;
}

/* NEW-2 (California) — a source may declare a HIGHER outline floor than the generic PARCEL_MINZOOM when it cannot
 * answer a dense cell inside its own record cap and has no server-rendered image regime to fall back on
 * (`displayMinZoom`; see `ca_statewide`). 0 = no source-specific floor. Pure. */
export const displayMinZoomOf = (key) => {
  const c = COUNTIES_MAP[key];
  return Math.max(Number(c && c.displayMinZoom) || 0, mapServerOutlineFloor(c && (c.layerUrl || c.mapServer)));
};
/* The floor for a drawn layer, by its service URL (the display layer only knows its URL). */
export function displayMinZoomForUrl(url) {
  const u = trimLayerUrl(url);
  if (!u) return 0;
  let floor = mapServerOutlineFloor(u);
  for (const c of Object.values(COUNTIES_MAP)) {
    if (c && c.displayMinZoom && trimLayerUrl(c.layerUrl || c.mapServer) === u) floor = Math.max(floor, Number(c.displayMinZoom) || 0);
  }
  return floor;
}
/* The floor the hint text should use for a view / a point: the highest source floor among the sources that
 * would draw there. Callers take Math.max(PARCEL_MINZOOM, …). */
export const displayFloorForView = (bounds) => Math.max(0, ...displaySourcesForView(bounds).map(displayMinZoomOf));
export const displayFloorForPoint = (lat, lng) => Math.max(0, ...candidateCountiesForPoint(lat, lng).map(displayMinZoomOf));

/* B1976336 — the statewide composite(s) that back a county whose own layer failed. */
export const statewideKeysForState = (state) =>
  Object.entries(COUNTIES_MAP).filter(([, c]) => c.statewide && (!c.state || c.state === state)).map(([k]) => k);

/* NEW-1 (settle cost) — `COUNTIES_MAP` is a key-normalising Proxy over ~175 sources, and `Object.entries` on it
 * costs ~0.23 ms a call; `displaySourcesForView` resolves 81 sample points per settle, so that one line was
 * ~19 of the ~24 ms. The map is assigned once at load and never mutated (no write to it exists anywhere in
 * the tree), so the entry list is read once. */
let _countyEntriesMemo = null;
const countyEntries = () => _countyEntriesMemo || (_countyEntriesMemo = Object.entries(COUNTIES_MAP));

/* NEW-1 (Memphis radius ×2) — a statewide composite that DECLARES the resolved county excluded (`excludedCounties`) cannot
 * answer for it, so it is never a candidate there, on ANY routing path below. Before this a Shelby County click still queried
 * Tennessee's statewide layer, which holds none of Shelby: harmless while it answered, but a slow or dead layer turned the
 * honest county answer into "the parcel server isn't responding". Near a county line the polygon is only picking a side, so
 * the composite is kept there (it genuinely covers the neighbour). */
export function candidateCountiesForPoint(lat, lng) {
  const keys = candidateCountiesRaw(lat, lng);
  const id = countyIdentity(lat, lng);
  if (!id.name || id.nearEdge) return keys;
  return keys.filter((k) => !statewideExcludesCounty(k, id.name));
}

/* NEW-1 (B2384880) — NEW JERSEY'S BARRIER ISLANDS AND SHORELINE FALL OUTSIDE THE BUNDLED COUNTY POLYGONS. The simplified nationwide county asset
 * stops short of the Atlantic and Delaware Bay shore, so a click on a real lot in Atlantic City, Cape May, Long Beach Island, Seaside Heights, Sea Bright,
 * Highlands, Brigantine … resolves to NO county and `candidateCountiesForPoint` used to return nothing at all — measured 2026-10-20: 87 of 1,692 sampled
 * NJ parcels (3 per municipality, 564 municipalities) had no candidate. A point that no county polygon holds AND sits inside New Jersey's envelope is
 * either water or one of those lots; asking the NJ composite is free in the first case (it answers empty) and the whole answer in the second.
 * Only reached when no county polygon holds the point, so it can never override a real county answer in NY/PA/DE. */
const NJ_ENVELOPE = [38.9, -75.6, 41.37, -73.85]; // [south, west, north, east]
function njCoastalGapState(lat, lng) {
  const e = NJ_ENVELOPE;
  return lat >= e[0] && lat <= e[2] && lng >= e[1] && lng <= e[3] ? "NJ" : null;
}

function candidateCountiesRaw(lat, lng) {
  const entries = countyEntries();
  const within = entries
    .filter(([, c]) => { const b = c.bbox; return b && lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3]; })
    .map(([k]) => k);

  /* B209502 — THE BBOX NARROWS, THE GEOMETRY DECIDES.
   *
   * The bbox pre-filter stays exactly as it was, and it is still the right tool for its real job:
   * deciding which parcel SERVICES are worth asking. Over-inclusion there is harmless — a
   * straddle click queries both neighbours and the service that returns a lot is the source of
   * truth — which is why this function keeps returning several keys.
   *
   * What was NOT harmless is the ORDER. `candidate[0]` is read as an answer to a different
   * question ("which county is this?"), and a rectangle answered it: Harris's box contains
   * Pearland, so a Brazoria site was handed Harris's flood-control district, detention criteria
   * and setbacks as a confident match. So when the polygon geometry knows the answer, the real
   * county is hoisted to the front and everything else stays behind it as a fallback. When the
   * geometry is not resident yet, the order is byte-identical to before — no guess is introduced,
   * the old behaviour simply persists until the asset lands. */
  /* B1597232 — ONE resolution, asked once. `countyIdentity` is the single answer function for "which
   * county is this point in, and does Planyr have a source for it"; `truthAns` is its key-only
   * projection (exactly what `geometryCountyAnswer` returns), read from the SAME call so the two
   * questions this function asks of the geometry can never be answered by two different resolves. */
  const identity = countyIdentity(lat, lng);
  const truthAns = identity.status === "ok" ? { key: identity.key, nearEdge: !!identity.nearEdge } : null;
  const truth = truthAns ? truthAns.key : null;
  const hoist = (keys) => (truth && keys.includes(truth) ? [truth, ...keys.filter((k) => k !== truth)] : keys);
  /* The statewide composite(s) that legitimately cover one state. A composite is coverage-of-last-
   * resort for EVERY county in its state (TxGIO paints all 254 Texas counties; `nv_statewide` is
   * Nevada's only parcel source at all), so it is never narrowed away by a county-level answer —
   * unlike a rival county's CAD, which can only ever answer inside its own lines. */
  const statewideFor = (st) => entries.filter(([, c]) => c.statewide && (!c.state || c.state === st)).map(([k]) => k);

  /* ⛔ B1597232 — A COUNTY PLANYR KNOWS, AND KNOWS IT HAS NO SOURCE FOR, IS AN ANSWER — NOT A GAP TO
   * PAPER OVER WITH THE NEAREST NEIGHBOUR THAT HAPPENS TO BE WIRED.
   *
   * MEASURED LIVE 2026-09-12 on the owner's own browser, twice: "23555 Goddard Rd, Taylor, MI"
   * (-83.263421, 42.224770) and "33000 Civic Center Dr, Livonia, MI" (-83.368074, 42.396293) are
   * both squarely in WAYNE County, and the only parcel query either fired went to OAKLAND County's
   * service. Oakland's southern line is 8 Mile Road, ~42.44°N; Taylor sits about fifteen miles
   * south of it. This was never a boundary-precision problem — it is the resolver treating "I know
   * the county and it has no source" as indistinguishable from "I don't know the county."
   *
   * THE TWO PATHS IT ARRIVED BY, because they look unrelated and are one cause:
   *   · TAYLOR matched NO bbox, so it fell to the blind per-state fallback below — "return every
   *     source in Michigan" — and Michigan's only county source is Oakland's.
   *   · LIVONIA DID match a bbox: Oakland's padded box reaches down to 42.35°N and Livonia is at
   *     42.396°N, so `within` was `[mi_oakland]`. The geometry knew it was Wayne, but Wayne has no
   *     configured key, so `truth` came back null — and with no truth there is nothing to hoist and
   *     nothing for NEW-6's confident-narrow to narrow to. The wrong county was the only candidate.
   * Neither path is reachable from the other, which is why a fix at either one alone would have
   * closed exactly half of a two-line bug report. The cause they share is upstream of both: the old
   * `geometryCountyAnswer` flattened "no county resolved" and "a real county resolved, with no
   * source" to the same `null`. `countyIdentity` has always distinguished them — it is what powers
   * the honest "Wayne County — no parcel data wired here yet" message the callers already show —
   * and reading it here is the whole fix.
   *
   * WHY THIS IS NOT NEW-6 AGAIN, in one line: NEW-6 narrows to the resolved county's own source
   * when it HAS one (Casa Grande → az_pinal alone). This is the case where it has none, which NEW-6
   * could not express, because it selects among candidates and the right answer here is no
   * candidate. Same class as the Pinal/Maricopa defect, opposite branch.
   *
   * `nearEdge` gates it exactly as it gates NEW-6: within ~150 m of the line the simplified polygon
   * is only picking a side, so a wired neighbour may genuinely own the point and the old
   * multi-candidate behaviour is kept. Statewide composites are never dropped — a point in an
   * unwired county of a state that HAS one (Clark County NV, Franklin County OH) is fully covered
   * by it, and those two keep returning exactly `["nv_statewide"]` / `["oh_statewide"]`. Michigan
   * has no composite, so Taylor and Livonia correctly return NOTHING — and `noParcelSourceNote`
   * turns that into the county-naming sentence at every call site. */
  if (identity.status === "no-source" && !identity.nearEdge) return statewideFor(identity.state);

  if (!within.length) {
    /* The geometry may know the county even when no bbox matched — Conroe and Texas City are
     * exactly that case. A configured county resolved here is a REAL answer, not a fallback, so
     * it leads and the rest of its state follows as coverage. */
    if (truth) {
      const st = COUNTIES_MAP[truth].state;
      /* ⛔ B1597232 — NEW-6's CONFIDENT NARROW APPLIES HERE TOO. Below, a confident geometry answer
       * makes the resolved county the ONLY real-CAD candidate; this branch never got the same
       * treatment, so it still answered a confidently-resolved point with every county in the
       * state. Measured on the same build as the Wayne report: one Huntsville, TX point (Walker
       * County, resolved confidently) returned TEN candidates — harris, fortbend, chambers, waller,
       * montgomery, brazoria, galveston, liberty, austintx and TxGIO — i.e. nine neighbouring
       * counties' CADs queried for a lot none of them can hold. Same rule, same `nearEdge` gate,
       * same reason: a neighbour's CAD cannot answer for this county, so asking it is cost without
       * coverage. The statewide composite still rides along, because it genuinely can answer.
       *
       * The one wrinkle is a county PARKED ON its state's composite — every statewide-derived Texas
       * county, and Waller. Its key and the composite key resolve to the SAME endpoint, so
       * returning both queries one URL twice under two names; the composite key is the one that is
       * never dropped by the circuit breaker (`filterHealthyCandidates`' `alwaysKeep`) and the one
       * `isStatewideBackup` reasons about, so it is the one kept. `scopeWhere` is not lost by this:
       * it applies only to TEXT search, never to a point identify (see MapFinder's own note). */
      const composites = statewideFor(st).filter((k) => k !== truth);
      if (truthAns && !truthAns.nearEdge && !COUNTIES_MAP[truth].statewide) {
        const parkedOnComposite = composites.length > 0 && isStatewideLayerUrl(COUNTIES_MAP[truth].layerUrl);
        return parkedOnComposite ? composites : [truth, ...composites];
      }
      // ⛔ B1583296 — a city-scoped sibling (mi_detroit) rides along here only when it IS the
      // resolved truth; a genuinely different same-state county (found by geometry, missed by
      // every bbox) must never additionally drag in a source that can only answer inside its own
      // city limits — see the per-state-fallback comment below for the shape of the same bug.
      const inState = entries.filter(([k, c]) => c.state === st && (!c.cityScoped || k === truth)).map(([k]) => k);
      return hoist(inState);
    }
    // Outside every county bbox. Pre-Colorado this returned EVERY configured county (harris-first),
    // which was right when every county was in one state. With two states it would hand a Texas
    // click nine Colorado servers to try — and, far worse, hand a COLORADO click `harris` as
    // candidate[0], which the Layers-panel jurisdiction resolver reads. A Colorado site inheriting
    // Harris County is precisely the wrong-but-plausible answer this work exists to prevent.
    // So the fallback is now scoped to the point's STATE, in config order. For a Texas point that
    // is byte-identical to the old list (the Texas keys are first and unchanged).
    //
    // ⛔ B1457152 — THE OLD FINAL FALLBACK ("no state resolved → return every configured county in
    // the country") IS GONE. With only Texas and Colorado wired it was a two-state guess with a
    // bounded blast radius; once every other state started carrying its own statewide source (B1332016
    // onward, now ~30 states and growing — Michael's own 2026-09-10 instruction is to wire every
    // remaining state county-by-county), "return everyone's" turned into "query the whole country for
    // one point" — measured at 67+ `/query` requests, most asking outFields=*/returnGeometry=true, for
    // a single Las Vegas click. `resolvedState` above answers from the SAME nationwide geometry asset
    // `geometryCountyKey` already reads, so a purely-statewide state (Nevada, DC, Maine, California, …)
    // — one with no per-county bbox of its own — now narrows to exactly its own configured source(s)
    // instead of being indistinguishable from "unknown". A point whose state genuinely can't be
    // resolved (the geometry asset hasn't landed yet, or the point is truly outside every US county)
    // now returns NO candidates rather than all of them — `resolveCandidates`/`candidatesAtPoint`
    // already handle an empty list with an honest "still loading, try again" message, and an honest
    // "nothing to try" is a vastly cheaper failure than silently fanning out to every wired state.
    // ⛔ B1583296 — a CITY-SCOPED entry (mi_detroit) must NEVER ride this blind "every source in
    // this state" fallback: unlike a purely-statewide composite (Nevada, DC, Maine, …), a
    // city-scoped source can only ever answer inside its own city limits, and this branch is
    // reached precisely because neither a bbox nor a confident geometry answer matched — i.e. the
    // point is somewhere else in the state. Handing it out here is exactly the "returns nothing
    // from a Detroit-only layer" failure the item that added mi_detroit was written to prevent
    // (verified: Livonia and Taylor, MI — both outside Detroit's bbox and outside Oakland's bbox —
    // must not include mi_detroit here). See cityScopes.js's header for why the flag lives on the
    // entry rather than being re-derived.
    const st = resolvedState(lat, lng) || njCoastalGapState(lat, lng);
    return st ? entries.filter(([, c]) => c.state === st && !c.cityScoped).map(([k]) => k) : [];
  }
  /* ⛔ NEW-6 — A CONFIDENT GEOMETRY ANSWER DECIDES *MEMBERSHIP*, NOT JUST ORDER.
   *
   * Two counties' padded bboxes can overlap far more than the counties themselves do — Pinal's
   * bbox is its own measured data extent and reaches well into Maricopa's southern edge, exactly
   * like Sugar Land's harris/fortbend overlap. For a real straddle (a click near the shared line,
   * `nearEdge: true`) that over-inclusion is the whole point: query both neighbours and let
   * whichever service answers own the lot. But a point solidly INSIDE one county — Casa Grande,
   * AZ, 32.8802/-111.7476, ~9 miles from the Pinal/Maricopa line — is not a straddle, and asking
   * BOTH counties' services for it is not "harmless redundancy": nothing guarantees which answers
   * first, so a wrong-county hit is one race condition away (measured live, 2026-09-11 evening —
   * Maricopa's service answered with a real Maricopa parcel for a Pinal address, and only lucked
   * into losing the race). `nearEdge` is exactly the flag B209502 built for this: false means the
   * simplified polygon is not merely picking a side, it is confident. So a confident, non-statewide
   * geometry answer narrows the REAL-CAD candidates to itself alone — every other bbox match is
   * dropped, not just demoted — while a genuine near-edge point (or no geometry yet) keeps the old
   * multi-candidate behaviour untouched. The statewide fallback tier is a different kind of source
   * (coverage-of-last-resort, not a rival county) and is never narrowed by this. */
  const confident = truthAns && !truthAns.nearEdge && COUNTIES_MAP[truthAns.key] && !COUNTIES_MAP[truthAns.key].statewide
    ? truthAns.key
    : null;
  /* The geometry's county leads even when several boxes matched — this is the Sugar Land case,
   * where harris and fortbend both contain the point and config order used to hand it to harris.
   * A geometry answer that is NOT among the bbox matches is still hoisted in front (it is the
   * correct county; the boxes simply do not reach it), with every bbox candidate kept behind it
   * so click coverage is never narrowed by this reorder — UNLESS the answer is confident, in which
   * case it is the only real-CAD candidate returned. */
  const ordered = confident
    ? [confident]
    : (truth && !within.includes(truth) && COUNTIES_MAP[truth] ? [truth, ...within] : hoist(within));
  // Append the STATEWIDE source(s) of the states already in play — never every state's. A Texas
  // click must not carry Colorado's composite along, and vice versa. Derived from `ordered` (not
  // the raw `within` bbox matches) so a confident narrow doesn't drag along a neighbour's state's
  // composite it no longer has a real-CAD candidate in.
  const states = new Set(ordered.map((k) => COUNTIES_MAP[k].state).filter(Boolean));
  const statewide = entries
    .filter(([k, c]) => c.statewide && !ordered.includes(k) && (!c.state || states.size === 0 || states.has(c.state)))
    .map(([k]) => k);
  return [...ordered, ...statewide.filter((k) => !ordered.includes(k))];
}

/* NEW-1 — the JURISDICTION shown for a map POSITION, which is a different question from
 * "which parcel services could answer a click here" and must not be answered by reading
 * `candidateCountiesForPoint(...)[0]`.
 *
 * That first element is deliberately harris-first for any point outside every county bbox
 * (a documented, tested contract — click routing depends on the order). Reading it as a
 * jurisdiction is what made the Layers panel say "Harris County" while the map sat over
 * Phoenix, Atlanta, or the whole continental US — the same hardcoded-Houston class of bug
 * as the landing view itself.
 *
 * The rule here: a real bbox hit wins; when several boxes overlap (they are padded on purpose,
 * so a click near a shared line queries both neighbours) the NEAREST county center wins rather
 * than config order — a point in downtown Denver must read Denver, not whichever neighbour was
 * declared first. With no bbox hit at all, fall back to the nearest configured county WITHIN
 * the point's own state when the point resolves to one, so a Colorado view can never inherit a
 * Texas county. Statewide pseudo-keys are never returned: they are parcel SOURCES, not
 * jurisdictions. Always returns a real key, so the panel always has an answer. Pure. */
export function countyForView(lat, lng) {
  // ⛔ B1583296 — a city-scoped entry (mi_detroit) is excluded from the bbox/nearest-center
  // fallback pool below, not just from the statewide filter. By the time that fallback runs, the
  // `truth` check just below has ALREADY tried the city-scope test and failed it (a real hit
  // returns immediately) — so a city-scoped key can never legitimately be the answer here, and
  // leaving it in `entries` let "nearest configured center, searched nationwide when the point's
  // state can't be resolved" (the very next branch) pick Detroit's center for a real Wayne County
  // city (Taylor, MI) that is provably NOT inside Detroit's own limits.
  const entries = Object.entries(COUNTIES_MAP).filter(([, c]) => !c.statewide && !c.cityScoped);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !entries.length) return "harris";
  /* B209502 — geometry first. The nearest-CENTER rule below is a real improvement on config order
   * but it is still not the county line: Conroe's nearest configured center was WALLER and Texas
   * City's was CHAMBERS, both simply wrong. When the polygon asset is resident and the point falls
   * in a county Planyr has configured, that IS the jurisdiction — no distance heuristic can
   * out-argue containment. Everything below stays as the pre-asset / unconfigured-county path. */
  const truth = geometryCountyKey(lat, lng);
  if (truth && COUNTIES_MAP[truth] && !COUNTIES_MAP[truth].statewide) return truth;
  kickParcelState(stateForPoint(lat, lng)); // BATCH K STAGE 2 — a view in a lazy state whose rows are not in yet: load them (the map re-asks when they land)
  const within = entries.filter(([, c]) => { const b = c.bbox; return b && lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3]; });
  let search = within;
  if (!search.length) {
    const st = stateForPoint(lat, lng);
    const inState = st ? entries.filter(([, c]) => c.state === st) : [];
    search = inState.length ? inState : entries;
  }
  // Planar squared distance on the county centers, with longitude scaled by cos(lat) so a
  // degree of longitude isn't over-weighted at these latitudes. Screening-grade on purpose:
  // this picks a panel heading, never a parcel.
  const kx = Math.cos((lat * Math.PI) / 180) || 1;
  let bestKey = search[0][0], bestD = Infinity;
  search.forEach(([k, c]) => {
    const ctr = c.center;
    if (!ctr) return;
    const dy = ctr[0] - lat, dx = (ctr[1] - lng) * kx;
    const d = dy * dy + dx * dx;
    if (d < bestD) { bestD = d; bestKey = k; }
  });
  return bestKey;
}

/* B209502 (second half) — NAMING THE WRONG COUNTY IS WORSE THAN ADMITTING A GAP.
 *
 * The bbox resolvers above always returned SOME configured key, because they had to: a rectangle
 * test has no way to express "this is a county I have never heard of". So a click in Walker or
 * Wharton County did not report Walker or Wharton — it reported whichever configured neighbour's
 * rectangle happened to reach, or plain `harris`. That is the same false-confidence failure as
 * Pearland, one level out: the app substituted a neighbour rather than admit a gap.
 *
 * With real geometry the gap is expressible, so this reports it. Returns:
 *
 *   { status: "ok",       key, name, state, nearEdge }   — resolved AND Planyr has a parcel source
 *   { status: "no-source", key: null, name, state }      — resolved, and there is NO parcel source
 *                                                          configured for this county. The NAME is
 *                                                          still correct and must be shown.
 *   { status: "pending" }                                — geometry not resident yet
 *   { status: "outside" }                                — not in a state Planyr covers
 *
 * The caller's contract for `no-source`: say the county, say there is no parcel data there, and do
 * NOT fall back to a neighbouring county's CAD. The statewide composite may still paint and answer
 * a click (it covers all 254 Texas counties) — that is coverage, not a jurisdiction claim, and it
 * reports its own county in its attributes.
 *
 * Pure. */
/* NEW-1 (Memphis radius) — does statewide composite `key` declare county `name` (as the polygon asset spells it, with or
 * without its designation) as one it does NOT cover? The ONE answer `countyIdentity` and `candidateCountiesForPoint` share. */
export function statewideExcludesCounty(key, name) {
  const ex = COUNTIES_MAP[key] && COUNTIES_MAP[key].excludedCounties;
  if (!ex || !name) return false;
  const slug = (n) => String(n || "").toLowerCase().replace(COUNTY_DESIGNATION_RE, "").replace(/[^a-z]/g, "");
  return ex.some((e) => slug(e) === slug(name));
}

export function countyIdentity(lat, lng) {
  // City scope first (B1583296) — a point inside Detroit is a real, sourced answer, not a county
  // fallback. Everywhere else in Wayne County (or any other point) falls through unchanged to the
  // county-level answer below, which correctly reports "no-source" where nothing is wired.
  const cs = cityScopeAnswer(lat, lng);
  if (cs) return { status: "ok", key: cs.key, name: cs.name, state: cs.state, nearEdge: cs.nearEdge };
  const ans = resolveCounty(lat, lng);
  if (!ans || ans.status === "pending") return { status: "pending" };
  if (ans.status !== "ok") return { status: "outside" };
  /* BATCH K STAGE 2 — this state's county rows are still downloading: that is NOT "no parcel source here" (the answer below would be exactly that, silently).
   * `pending` is the existing "not resident yet" answer every lot-picking flow awaits via `ensureCountyGeometryAt` (which now also awaits the state), and the
   * kick below makes a sync caller self-heal: listeners (`onParcelTablesLoaded`) re-run the map and the planner when the rows land. */
  if (isLazyParcelState(ans.state) && !parcelStateLoaded(ans.state)) { kickParcelState(ans.state); return { status: "pending", reason: "parcel-tables", state: ans.state }; }
  const key = countyKeyForName(ans.name, ans.state);
  if (key && COUNTIES_MAP[key] && !COUNTIES_MAP[key].statewide) {
    return { status: "ok", key, name: ans.name, state: ans.state, nearEdge: !!ans.nearEdge };
  }
  /* NEW-1 — "no per-county source" is not "no source". A state whose only parcel source is a
   * statewide layer (CA, NV, RI, ME, DC, …) has no per-county entry by design, so every one of its
   * counties lands here; the statewide layer covers them. STATUS stays `no-source` (candidate routing
   * and `countyForView` read it, and `key` stays null — a composite is coverage, not a jurisdiction
   * claim) but the identity now names the covering layer so `noParcelSourceNote` stays silent.
   * Texas is excluded on purpose: its statewide layer is the derived fallback behind every TX county
   * row, and a TX county that still reaches here keeps its gap sentence. */
  /* NEW-1 (Memphis radius) — a statewide layer that is NOT actually statewide declares the counties it leaves out
   * (`excludedCounties`, county names as the polygon asset spells them minus the designation). Those counties must
   * say "no parcel data", not borrow the statewide layer's cover and then silently return nothing: Tennessee's
   * Comptroller layer omits Shelby and Chester (measured 0 features at 7 interior points each). */
  const sw = ans.state === "TX" ? [] : statewideKeysForState(ans.state).filter((k) => !statewideExcludesCounty(k, ans.name));
  return {
    status: "no-source", key: null, name: ans.name, state: ans.state, nearEdge: !!ans.nearEdge,
    ...(sw.length ? { statewideKey: sw[0] } : {}),
  };
}

/* NEW-1 (Memphis radius ×2) — a click that lands before the nationwide county polygons are resident cannot name its
 * county: `countyIdentity` answers `pending`, `noParcelSourceNote` has nothing to say, and every lot-picking flow fell
 * back to "No parcel right there — zoom in…", blaming the user's aim for a gap in coverage. Every flow that picks a lot
 * awaits this first; it is a cached promise (instant once loaded) and never throws — a failed load leaves the old
 * behaviour, which is already LOUD inside `loadCountyPolygons`. */
export async function ensureCountyGeometryAt(lat, lng) {
  if (countyIdentity(lat, lng).status === "pending") {
    try { await loadCountyPolygons(); } catch (_e) { /* reported by loadCountyPolygons */ }
  }
  /* BATCH K STAGE 2 — and the point's state table (Kentucky's county rows load when something is in Kentucky). A failed load is already LOUD inside
   * parcelStateTables.js; the caller then sees `pending`, which is the honest "not loaded" answer, never a silent "no parcels". */
  const ans = resolveCounty(lat, lng);
  const st = ans && ans.status === "ok" && ans.state ? ans.state : stateForPoint(lat, lng);
  if (isLazyParcelState(st) && !parcelStateLoaded(st)) { try { await ensureParcelState(st); } catch (_e) { /* reported by parcelStateTables */ } }
}
/* The same, for a county NAME → key lookup (`countyKeyForName` answers null while the state's rows load — a null there would be written onto a new pin as "no county").
 * Every caller that turns a polygon answer into a stored county key awaits this first. */
export async function countyKeyForNameLoaded(name, state = null) {
  if (state && isLazyParcelState(state)) { try { await ensureParcelState(state); } catch (_e) { /* reported by parcelStateTables */ } }
  return countyKeyForName(name, state);
}

/* ⛔ NEW-1 (Memphis line band, B2289168 ×3) — THE COUNTY ACROSS THE LINE, asked when a lot click comes back empty.
 *
 * Owner report 2026-10-16: "its still saying no lot here in memphis" — lots on the north side of Stateline Rd (Shelby County)
 * between Swinnea and Tchulahoma. MEASURED: the bundled county polygons draw the Tennessee–Mississippi line ≈550 m north of the
 * surveyed line along its whole length (DeSoto's northernmost parcel vertex and Shelby's southernmost meet at ≈34.995°N at
 * -89.98, -89.82 and -89.74; the asset's line is at ≈35.000°N). A point in that strip resolved CONFIDENTLY to DeSoto
 * (`nearEdge` false — that band is ~150 m), so `candidateCountiesForPoint` asked DeSoto ALONE, DeSoto truthfully had no lot,
 * and the app said "No lot here" over a Shelby lot it had just drawn in purple. ×2's harness clicked interior points only.
 *
 * The geometry may decide which county is asked FIRST; it may never be the reason a real lot is refused. So after an empty
 * answer every county whose line passes within `LINE_NEIGHBOUR_DEG` is asked too — through its own source (or its state's
 * statewide layer, unless that layer declares the county excluded). A county's server only holds its own parcels, so a lot
 * it returns at the point IS the lot there: this cannot hand back a wrong-county lot, which is why it is a SECOND pass and not
 * a widened first one (NEW-6's race is not reopened). Pure; returns source keys, nearest county first. */
export const LINE_NEIGHBOUR_DEG = 0.012; // ≈1.3 km — about twice the worst measured offset of the asset's line
export function lineNeighbourKeysForPoint(lat, lng) {
  const out = [];
  const push = (k) => { if (k && COUNTIES_MAP[k] && !out.includes(k)) out.push(k); };
  for (const c of countiesNearPoint(lat, lng, LINE_NEIGHBOUR_DEG)) {
    const key = countyKeyForName(c.name, c.state);
    if (key && COUNTIES_MAP[key] && !COUNTIES_MAP[key].cityScoped) {
      if (!COUNTIES_MAP[key].statewide) { push(key); continue; }
    }
    statewideKeysForState(c.state).filter((k) => !statewideExcludesCounty(k, c.name)).forEach(push);
  }
  return out;
}

/* NEW-1 (Memphis line band) — a parcel SOURCE named for an owner-facing sentence ("Shelby County", "DeSoto County"), so an
 * outage or slow-server message says WHICH server rather than "that county's". A statewide layer has no county name. Pure. */
export function sourceDisplayName(key) {
  const c = COUNTIES[key];
  if (!c || (COUNTIES_MAP[key] && COUNTIES_MAP[key].statewide) || !c.label) return null;
  return String(c.label).split(" · ")[0].replace(/,\s*[A-Z]{2}$/, "").trim() || null;
}
/* The silent sources of a failed click → one sentence subject: "Shelby County's parcel server" / "The county parcel server". */
export function silentServerPhrase(keys) {
  const names = [...new Set((keys || []).map(sourceDisplayName).filter(Boolean))];
  return names.length === 1 ? `${names[0]}'s parcel server` : "The county parcel server";
}

/* The owner-facing sentence for a resolved county with no parcel source, or null when there is
 * nothing to say. Kept here beside the resolver so the wording cannot drift from the verdict it
 * describes, and deliberately short (PANEL-BREVITY): the county name is the fact, the reason is the
 * qualifier.
 *
 * NEW-1 (2026-10-22) — this used to be the bare "<County> — no parcel data wired here yet." It now says WHY
 * (paywall · locked · unreachable · none — `parcelGaps.js`, the one table) and the call sites that can
 * show a link also take `parcelGapNotice(identity, point)` for the "Email Michael to request it" mailto.
 * The naming rules did not change: B1361425 — the suffix is TX/CO only, because the nationwide
 * geometry already carries every other state's own designation ("Orleans Parish", "Denali Borough",
 * "Fairfax city"), and appending " County" there would read "Orleans Parish County". Never assume
 * "County" is the universal case; ask the source. */
export function noParcelSourceNote(identity) {
  const n = parcelGapNotice(identity);
  return n ? n.message : null;
}

// The county keys whose parcel source is the STATEWIDE TxGIO layer (covers all 254
// Texas counties). The circuit breaker must never skip these (they're the universal
// fallback), and a hit FROM one of them standing in for a real-CAD county is what the
// honest "statewide backup" badge keys off (B244).
/* NEW-4 — the county-keyed config maps, wrapped so EVERY lookup normalises its key (see
 * shared/gis/countyKeys.js). Declared here — after the three literals above and before the first
 * module-level consumer (`STATEWIDE_KEYS`, immediately below) — because a `const` is in its
 * temporal dead zone until its own line runs, so a wrapper placed at the end of the file would
 * throw on load. The `_RAW` literals stay private: nothing outside should hold the unwrapped map. */
/* B853712 — same statewide-derived fallback as `COUNTIES` above, reading the SAME cached
 * derivation (`derivedTxCounties()`), just the `.mapEntry` shape instead of `.cfgEntry`. */
export const COUNTIES_MAP = withStatewideDerivation(byCountyKey(COUNTIES_MAP_RAW), (rec) => rec.mapEntry);
export const JURISDICTION_LAYERS = byCountyKey(JURISDICTION_LAYERS_RAW);

/* BATCH K STAGE 2 — the sink parcelStateTables.js calls when a state's rows arrive. The RAW literals are plain objects the Proxies read THROUGH (`byCountyKey`
 * reads the live target), so adding keys here is visible to every `COUNTIES[...]` / `COUNTIES_MAP[...]` / Object.entries read at once. A key a hand-written row
 * already holds is never replaced (a later literal key always won over the old spread, and still does). Every memo built from the row set is dropped. */
const _lazyRows = { raw: {}, map: {} }; // state → rows, as they arrive
let _eagerRows = null; // { raw, map }: the hand-written rows in their literal order, captured the first time a state lands
function placeLazyRows(target, kind) {
  const eager = _eagerRows[kind];
  const rebuilt = {};
  const emitLazy = () => {
    for (const st of LAZY_ROW_ORDER[kind]) {
      const rows = _lazyRows[kind][st];
      if (rows) for (const [k, v] of Object.entries(rows)) if (!Object.prototype.hasOwnProperty.call(eager, k)) rebuilt[k] = v; // a hand-written row of the same key always wins
    }
  };
  let placed = false;
  for (const [k, v] of Object.entries(eager)) {
    rebuilt[k] = v;
    if (k === LAZY_ROWS_AFTER_KEY) { emitLazy(); placed = true; }
  }
  if (!placed) emitLazy();
  // the Proxies hold `target` itself, so it is rewritten IN PLACE (a new object would orphan every reader)
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, rebuilt);
}
function registerParcelState(state, rows) {
  if (!_eagerRows) _eagerRows = { raw: { ...COUNTIES_RAW }, map: { ...COUNTIES_MAP_RAW } };
  _lazyRows.raw[state] = rows.raw || {};
  _lazyRows.map[state] = rows.map || {};
  placeLazyRows(COUNTIES_RAW, "raw");
  placeLazyRows(COUNTIES_MAP_RAW, "map");
  _countyEntriesMemo = null;
  _viewSourcesMemo = null;
  refreshLazyDerived();
}

export const STATEWIDE_KEYS = Object.entries(COUNTIES_MAP).filter(([, c]) => c.statewide).map(([k]) => k);

/* NEW-2 — ONE URL MUST NOT CARRY TWO HEALTH POLICIES.
 *
 * `STATEWIDE_KEYS` answers "is this KEY the statewide pseudo-county?", and for the hang-guard that
 * is the wrong question. The universal composite is exempt from the display hang-guard because
 * pulling it would leave the map with nothing to see or click — a property of the ENDPOINT, not of
 * whichever key happened to name it. A county parked on a composite (`co_larimer` before this item;
 * `waller` and the four remaining Colorado counties today) resolves to the same URL and so used to
 * get the OPPOSITE policy: the guard fired on the county-keyed copy, `markDown` pulled the layer,
 * the breaker opened, and the banner told the owner a server was slow while pointing him at that
 * exact server. Ask the URL, not the key. */
export const trimLayerUrl = (u) => String(u || "").trim().replace(/\/+$/, "");
/* NEW-1 (2026-09-08) — DERIVED from every `statewide:true` entry in COUNTIES_MAP, not a fixed
 * two-element literal. The literal form (`[TXGIO_STATEWIDE_LAYER, CO_STATEWIDE_LAYER]`) was exactly
 * the "ask the key, not the URL" bug this const exists to prevent, just one layer up: adding the 19
 * new state composites without updating it would have left every one of them fighting the display
 * hang-guard the exact way `co_larimer` used to — the new composite's OWN URL wouldn't have been
 * recognised as statewide by the one function whose job is to recognise statewide URLs. */
export const STATEWIDE_LAYER_URLS = Object.freeze(
  Object.values(COUNTIES_MAP).filter((c) => c.statewide).map((c) => trimLayerUrl(c.layerUrl)),
);
export const isStatewideLayerUrl = (url) => STATEWIDE_LAYER_URLS.includes(trimLayerUrl(url));

/* B1657600 — a URL's QUERY CAPABILITY is likewise a property of the endpoint, not of whichever
 * county key names it, and it is a DIFFERENT axis from `statewide` above: `co_statewide`
 * (Colorado's composite) is `statewide:true` and fully query-capable, while `txgio_statewide`
 * (Texas's) is `statewide:true` and permanently query-disabled (B627) — conflating the two would
 * wrongly skip /query for a healthy state's composite the day it gets wired. `identifyOnly:true`
 * on a config entry declares the fact once; every OTHER county key parked on the same URL (Waller,
 * and any derived statewide-fallback Texas county) inherits it for free because this is keyed on
 * the URL, exactly like `isStatewideLayerUrl` above. */
export const IDENTIFY_ONLY_LAYER_URLS = Object.freeze(
  Object.values(COUNTIES_MAP).filter((c) => c.identifyOnly).map((c) => trimLayerUrl(c.layerUrl)),
);
export const isIdentifyOnlyLayerUrl = (url) => IDENTIFY_ONLY_LAYER_URLS.includes(trimLayerUrl(url));

/* NEW-1 (Louisiana, 2026-10-04) — a layer whose bare POINT query returns nothing where a small ENVELOPE
 * around the same point returns the parcel (Jefferson Parish's PAO_MAP_2025/72, measured from Michael's
 * browser: 0 features at Elmwood/Harahan/Metairie by point, a real parcel at each by envelope). Declared
 * once on the config entry and keyed by URL exactly like identifyOnly above, so `queryAtPoint` (which is
 * handed a URL, not a county key) can ask it. */
export const POINT_VIA_ENVELOPE_LAYER_URLS = Object.freeze(
  Object.values(COUNTIES_MAP).filter((c) => c.pointViaEnvelope).map((c) => trimLayerUrl(c.layerUrl)),
);
export const isPointViaEnvelopeLayerUrl = (url) => POINT_VIA_ENVELOPE_LAYER_URLS.includes(trimLayerUrl(url));

/* NEW-1 (Iowa second pass, B2499376) — a layer that stacks SEVERAL ROWS ON ONE LOT (Monroe County IA's published "Parcels_Join" carries each parcel twice: the original export, rows 1–16,599, with the previous owner,
 * and the re-import, rows 16,600+, with the current one) must hand back the NEWEST row, not whichever the server lists first (a bare query returns them in OBJECTID order — the old owner). Declared once on the
 * config entry as `pointOrderBy` (an ArcGIS `orderByFields` clause) and keyed by URL exactly like pointViaEnvelope, so `queryAtPoint` and the id/address search (which are handed a URL, not a county key) can ask it. */
/* NOT frozen: a lazily-loaded state's row (Iowa's Monroe) declares `pointOrderBy`, so `refreshLazyDerived` refills this object in place when a state lands. It is the ONLY
 * URL-keyed registry a lazy row feeds — test/parcelStateTables.test.js fails if a lazy row carries any other registry flag (statewide / identifyOnly / pointViaEnvelope /
 * dedupeBy / pointWhere / cityScoped), so adding one means extending `refreshLazyDerived` first. */
export const POINT_ORDER_BY_LAYERS = {};
function refreshLazyDerived() {
  for (const k of Object.keys(POINT_ORDER_BY_LAYERS)) delete POINT_ORDER_BY_LAYERS[k];
  for (const c of Object.values(COUNTIES_MAP)) if (c.pointOrderBy) POINT_ORDER_BY_LAYERS[trimLayerUrl(c.layerUrl)] = c.pointOrderBy;
}
refreshLazyDerived();
export const pointOrderByForUrl = (url) => POINT_ORDER_BY_LAYERS[trimLayerUrl(url)] || null;

/* NEW-1/2/3 (stacked rows, 2026-11-12) — a layer that returns SEVERAL ROWS FOR ONE LOT declares how they collapse, once, on its map entry, and keyed by URL exactly like pointOrderBy above (the search, the point query
 * and the outline layer are all handed a URL, not a county key). `dedupeBy` the field one lot shares across its rows (matched by exact name or, for a joined layer, its last dotted segment) · `dedupeOrder` a field the
 * rows are sorted by ascending before the first is kept · `dedupePrefer: "largest"` keep the row with the largest ring · `dedupeDistinct` the search asks the server for distinct keys first · `dedupeOutlines` the
 * outline layer keys its lots by `dedupeBy`. The pure collapse itself is lib/parcelStack.js. */
export const STACK_RULE_LAYERS = Object.freeze(
  Object.fromEntries(Object.entries(COUNTIES_MAP).filter(([, c]) => c.dedupeBy).map(([k, c]) => [trimLayerUrl(c.layerUrl), Object.freeze({
    county: k, by: c.dedupeBy, order: c.dedupeOrder || null, prefer: c.dedupePrefer || null, distinct: !!c.dedupeDistinct, outlines: !!c.dedupeOutlines, labelField: (COUNTIES[k] && COUNTIES[k].idField) || null,
  })])),
);
export const stackRuleForUrl = (url) => STACK_RULE_LAYERS[trimLayerUrl(url)] || null;
export const stackRuleForCounty = (county) => { const c = COUNTIES_MAP[county]; return c && c.dedupeBy ? stackRuleForUrl(c.layerUrl) : null; };

/* NEW-2 (Metro Nashville, 2026-11-12) — a layer that mixes real lots with PLACEHOLDER polygons it keeps no record of declares `pointWhere` (an ArcGIS SQL `where`) on its config entry; a click's /query carries it, so a placeholder
 * can never answer a click (the lot behind it, or the neighbouring county's own source, does). Keyed by URL exactly like pointOrderBy. */
export const POINT_WHERE_LAYERS = Object.freeze(
  Object.fromEntries(Object.values(COUNTIES_MAP).filter((c) => c.pointWhere).map((c) => [trimLayerUrl(c.layerUrl), c.pointWhere])),
);
export const pointWhereForUrl = (url) => POINT_WHERE_LAYERS[trimLayerUrl(url)] || null;

/* NEW-2 — the dev-time assertion that stops the next county parked on a composite from
 * reintroducing the double-add. Two config entries may share a layer URL ONLY when that URL is a
 * statewide composite, because the composite is the one endpoint whose display and health policy
 * are both keyed off the URL — so every key naming it gets ONE Leaflet layer and ONE policy. Any
 * OTHER shared URL means two keys the app will treat as two independent sources: two identical
 * layers over the same ground, double the requests, and two health verdicts that can disagree.
 * Pure, so `test/counties.test.js` asserts it and the module logs it once in dev (LOUD-FAILURE).
 *
 * B1455633 — A SECOND SANCTIONED SHARING SHAPE: a single state agency's ONE service genuinely
 * covering several (not all) counties, each reached by filtering the SAME url to its own rows —
 * Idaho's 13 participating counties all ride one "Public Idaho Parcels" layer via `scopeWhere`,
 * exactly the way Waller rides TxGIO, except there is no Idaho-wide composite to register the
 * exemption against (marking it `statewide:true` would be the Nebraska defect all over again —
 * the layer covers 13 of 44 counties, not the state). So a shared URL is ALSO exempt when every
 * entry sharing it carries its OWN non-empty, mutually DISTINCT `scopeWhere` — two counties each
 * filtered to their own subset of one endpoint is a different thing from two keys pointing at the
 * SAME unscoped copy of one endpoint, which is still exactly the double-add/double-health-check
 * defect this guard exists to catch (two entries with no scope, or the same scope, still conflict). */
export function sharedLayerUrlConflicts(map = COUNTIES_MAP) {
  const byUrl = new Map();
  for (const [key, cfg] of Object.entries(map)) {
    const url = trimLayerUrl(cfg && (cfg.layerUrl || cfg.mapServer));
    if (!url) continue;
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push({ key, scopeWhere: cfg && cfg.scopeWhere });
  }
  const conflicts = [];
  for (const [url, entries] of byUrl) {
    if (entries.length <= 1 || isStatewideLayerUrl(url)) continue;
    const scopes = entries.map((e) => e.scopeWhere).filter(Boolean);
    const everyEntryScoped = scopes.length === entries.length;
    const scopesDistinct = new Set(scopes).size === scopes.length;
    if (everyEntryScoped && scopesDistinct) continue;
    conflicts.push({ url, keys: entries.map((e) => e.key) });
  }
  return conflicts;
}

if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.DEV) {
  const bad = sharedLayerUrlConflicts();
  if (bad.length)
    console.error(
      "[counties] Two county entries share a non-statewide parcel layer URL — the map will add the " +
      "same layer twice and can reach two different health verdicts for one endpoint:",
      bad,
    );
}

// The statewide TxGIO parcel layer URL (all of Texas) — the search/click fallback for
// any county whose own CAD endpoint is down. Decoupled from COUNTIES.chambers in B787
// (Chambers now has its own CCAD source); this is the dedicated statewide layer const.
export const STATEWIDE_PARCEL_LAYER = TXGIO_STATEWIDE_LAYER;

/* B792 — map a county DISPLAY NAME (e.g. the TxDOT boundary layer's "Fort Bend") onto the
 * app's routing key. Returns null for anything unrecognized so a caller can never make a stored
 * county WORSE by writing an unknown key — never a guess: a Texas answer is either a dialed-in
 * literal or the SAME statewide-derived tier `COUNTIES_MAP` itself answers from (B853712, so this
 * function and a direct `COUNTIES_MAP[key]` lookup can never disagree about which keys are real),
 * both backed by a real parcel source; a Colorado answer stays literal-only (no CO derivation).
 * Never a statewide PSEUDO-key (`txgio_statewide`/`co_statewide`) — those are excluded below. Pure. */
/* NEW-5 — the optional `state` argument is what makes this safe across two states. Texas and
 * Colorado BOTH have an El Paso County and a Jefferson County, so an unqualified "El Paso" is
 * genuinely ambiguous. Called with no state the behaviour is Texas keys only, and a Colorado-only
 * name returns null. Pass a state to reach the Colorado keys.
 *
 * ⛔ NEW-1 (adversarial review, 2026-09-08) — CALLING THIS WITHOUT A STATE IS NOW A DEFECT, AND
 * `test/countyStateQualifier.test.js` FAILS THE BUILD ON ONE. The note this replaces said the
 * unqualified form was safe because "the TxDOT boundary layer only ever names Texas counties" —
 * that stopped being true when `countyAtPoint` grew its offline floor (B209502), which answers
 * from a NATIONAL roster of 3,144 counties across 51 states. Texas shares a county name with
 * another state 200-plus times, so an unqualified "Montgomery", "Liberty", "Chambers" or "Harris"
 * resolved a Pennsylvania, Georgia or Alabama point to the TEXAS key of that name — a comp
 * labelled "Montgomery County, TX" in Norristown, and on a SITE that key also selects the drainage
 * authority, the detention criteria and the setbacks. Every caller already holds the state
 * (`countyAtPoint` and `resolveCounty` both return one); pass it. A name whose state has no
 * configured county returns null, which is the honest answer, never a same-named guess. */
/* B1455634 — GENERALIZED PAST CO/TX: a state-qualified call for any OTHER configured state tries
 * `${state}_${slug}` — the same `co_` shape Colorado already used, extended rather than
 * special-cased again. This is what makes the batch of non-TX/CO counties in this file (Idaho,
 * Illinois, Pennsylvania, Georgia, Michigan, Kansas, Missouri, Oregon, Kentucky, Mississippi,
 * Oklahoma, Louisiana, Alabama) actually REACHABLE by name+state — without it, a resolved
 * "Jefferson County, KY" and "Jefferson County, AL" would both try the bare, unprefixed slug
 * `jefferson` and collide with each other (and with Texas, which has no Jefferson of its own
 * configured, but the shape would still be wrong). TX/CO behavior is BYTE-IDENTICAL to before —
 * this only adds a candidate for every state that reaches neither of those two branches. */
/* ⛔ B1574257 (2026-09-12) — "COUNTY" IS NOT THE ONLY DESIGNATION, AND STRIPPING ONLY IT MADE EVERY
 * LOUISIANA PARISH UNREACHABLE BY NAME — SILENTLY, AND ALREADY IN PRODUCTION.
 *
 * The line below used to strip `\bcounty\b` and nothing else. The nationwide geometry asset
 * (B1361425) publishes each row with its own Census-standard designation — "Orleans Parish",
 * "Denali Borough", "Aleutians West Census Area", "Anchorage Municipality" — which is CORRECT and
 * is what `noParcelSourceNote` already leans on to avoid printing "Orleans Parish County". But the
 * routing KEYS in this file drop the designation (`harris`, not `harriscounty`), so a parish name
 * slugged to `orleansparish` and asked for `la_orleansparish`, a key that exists nowhere.
 *
 * WHAT THAT ACTUALLY COST, measured on the shipped code before the fix (not reasoned about):
 * `la_eastbatonrouge` — wired since B1455634 — was ALREADY unreachable this way. A Baton Rouge
 * point returned `countyKeyForName → null`, so `countyIdentity` reported `no-source` ("East Baton
 * Rouge Parish — no parcel data wired here yet") for a parish whose own parcel service was wired
 * and working, and `geometryCountyAnswer` returned null, so NEW-6's confident-narrowing — the
 * whole B1338896 Casa Grande fix — could never engage anywhere in Louisiana. Nothing threw; the
 * app simply substituted the padded-bbox/state fallback and said nothing. The only reason this had
 * not produced a WRONG parish is that Louisiana had exactly one row to fall back to.
 *
 * THE FIX IS THE DESIGNATION LIST, NOT A LOUISIANA SPECIAL CASE. Measured across all 3,144 rows in
 * the committed asset: widening the strip to county | parish | borough | census area | municipality
 * adds ZERO new key collisions (both before and after, the only same-state collapses are the six
 * pre-existing independent-city/county pairs — Baltimore MD, St. Louis MO, and Fairfax/Franklin/
 * Richmond/Roanoke VA — which the existing `\bcity\b` strip already produced, none of which is a
 * configured county today). Guarded by `test/counties.test.js`, which re-runs that collision count
 * against the real asset so a future widening cannot quietly introduce one. */
const COUNTY_DESIGNATION_RE = /\b(county|parish|borough|census area|municipality)\b/g;

/* NEW-1 (2026-09-24) — Georgia's consolidated city-county governments are commonly called by their
 * hyphenated joint name ("Augusta-Richmond", "Athens-Clarke") rather than the bare county name this
 * registry keys on. The slug above already strips the hyphen, so "Augusta-Richmond" slugs to
 * "augustarichmond" and never matches `ga_richmond` — one small alias table, the general-state
 * analogue of `TX_COUNTY_KEY_ALIAS` below, fixes exactly that without touching the slug rule. */
const CONSOLIDATED_GOV_ALIAS = {
  GA: { augustarichmond: "richmond", athensclarke: "clarke" },
};

/* NEW-1 (B2317680, 2026-10-19) — Missouri's St. Louis city is an INDEPENDENT city, not part of St. Louis County, and both slug to "stlouis" once the designation words are
 * stripped. Before Missouri was wired that collision was harmless (neither was configured); now St. Louis County has a real parcel source whose layer EXCLUDES the city, so
 * the city must key apart or every city click would ask the county's layer and come back empty. Keyed on the full lower-cased letters of the asset's own name. */
const INDEPENDENT_CITY_KEYS = { MO: { stlouiscity: "stlouiscity" } };

export function countyKeyForName(name, state = null) {
  if (!name) return null;
  const slug = countyNameSlug(name);
  const st = state ? String(state).toUpperCase() : null;
  const independent = st && INDEPENDENT_CITY_KEYS[st] && INDEPENDENT_CITY_KEYS[st][String(name).toLowerCase().replace(/[^a-z]/g, "")];
  const generalSlug = independent || (st && CONSOLIDATED_GOV_ALIAS[st] && CONSOLIDATED_GOV_ALIAS[st][slug]) || slug;
  /* B209503 — the one Texas county whose key is not its slug. Austin COUNTY (Bellville / Sealy)
   * keeps the key `austintx` so the far more common string "Austin" — the city, its ETJ, a TxDOT
   * district — can never resolve to it by accident. The alias is applied here, in the one place
   * a display name becomes a key, rather than at each call site — the SAME alias the statewide
   * derivation above uses, so the two can never disagree about what "Austin" means. */
  const txSlug = TX_COUNTY_KEY_ALIAS[slug] || slug;
  const candidates = st === "CO" ? [`co_${slug}`] : st && st !== "TX" ? [`${st.toLowerCase()}_${generalSlug}`] : [txSlug];
  for (const key of candidates) {
    const entry = COUNTIES_MAP[key];
    if (!entry || entry.statewide) continue;
    if (st && entry.state && entry.state !== st) continue;
    // Unqualified lookups stay Texas-only — see the note above.
    if (!st && entry.state && entry.state !== "TX") continue;
    return key;
  }
  return null;
}

/* The configured county keys for one state, in config order. */
export const countyKeysForState = (state) => (kickParcelState(state), Object.entries(COUNTIES_MAP))
    .filter(([, c]) => c.state === String(state || "").toUpperCase() && !c.statewide)
    .map(([k]) => k);

/* The state a routing key belongs to ("TX" | "CO" | null). The one place other modules should ask,
 * so nobody re-derives it from a key prefix. */
export const stateForCountyKey = (key) => (COUNTIES_MAP[key] && COUNTIES_MAP[key].state) || null;

// The value of TxGIO's `county` attribute for each configured county — used to SCOPE a
// statewide-backup ID/address search to that one county, so an account number or street
// name can't match a like-named parcel in another county (the Chambers caveat applied
// to every county that falls back, B244). Click-to-select is a point query and needs no
// scope (it can only hit one lot).
/* B209503 — every configured Texas county needs a row here, not just the ones with a CAD, or the
 * statewide backup silently does not exist for them: `statewideFallbackFor` returns null and a
 * county whose own server is down degrades to nothing instead of to TxGIO. The five new counties
 * are added with the spelling TxGIO's own `county` column uses (upper case, spaces not
 * underscores) — verified against the live layer, which is why FORT BEND is two words. */
const TXGIO_COUNTY_NAME = byCountyKey({
  harris: "HARRIS", fortbend: "FORT BEND", chambers: "CHAMBERS", waller: "WALLER",
  montgomery: "MONTGOMERY", brazoria: "BRAZORIA", galveston: "GALVESTON", liberty: "LIBERTY",
  austintx: "AUSTIN",
});

/* NEW-5 — the same idea for Colorado. The state composite scopes on `countyName`, spelled in
 * title case (not TxGIO's upper case), so the two states need their own maps rather than one
 * shared one with a case rule. */
const CO_COUNTY_NAME = byCountyKey({
  co_adams: "Adams", co_denver: "Denver", co_arapahoe: "Arapahoe", co_larimer: "Larimer",
  co_weld: "Weld", co_jefferson: "Jefferson", co_elpaso: "El Paso", co_boulder: "Boulder",
  co_broomfield: "Broomfield",
});

/* The statewide-backup parcel source for a county whose primary CAD is unavailable,
 * or null when there's no stand-in. Returns null for a county that has NO statewide
 * scope wired, and for one whose PRIMARY is already the statewide layer (Waller — it
 * has no separate fallback). Chambers, since its B787 CCAD repoint, now DOES get a
 * TxGIO backup here (its primary is no longer the statewide layer). The returned
 * `scopeWhere` confines the search to that county on the all-Texas layer (B244). */
export function statewideFallbackFor(county) {
  const name = TXGIO_COUNTY_NAME[county];
  if (name) {
    if (COUNTIES[county]?.layerUrl === STATEWIDE_PARCEL_LAYER) return null; // already on TxGIO
    return {
      layerUrl: STATEWIDE_PARCEL_LAYER,
      scopeWhere: `county='${name}'`,
      idField: "prop_id",
      addrField: "situs_addr",
      countyName: name,
      label: "Statewide backup (TxGIO)",
    };
  }
  /* NEW-5 — Colorado's backup tier. Exactly the same contract, a different statewide layer: the
   * state OIT Colorado Public Parcels composite, scoped by `countyName`. This is the answer to
   * "what happens when a Colorado county server is down" — the same graceful degradation Texas
   * gets, not an empty map. The four counties whose PRIMARY already IS the composite return null
   * (no separate backup), the same self-referential case as Waller in Texas. */
  const coName = CO_COUNTY_NAME[county];
  if (!coName) return null;
  if (COUNTIES[county]?.layerUrl === CO_STATEWIDE_LAYER) return null; // already on the composite
  return {
    layerUrl: CO_STATEWIDE_LAYER,
    scopeWhere: `countyName='${coName}'`,
    idField: "parcel_id",
    addrField: "situsAdd",
    countyName: coName,
    label: "Statewide backup (Colorado OIT)",
  };
}

/* (A `STATEWIDE_LAYER_BY_STATE` map was dropped before shipping: no app code read it, and
 * speculative API has no business on the Site route's critical-path bundle. `statewideFallbackFor`
 * already NAMES the tier it returns via its `label`, which is what a surface actually needs.) */

/* LAST in the module on purpose: registering the sink may merge preloaded rows at once (unit suites), which touches memos and registries declared above. */
setParcelTableSink(registerParcelState);
