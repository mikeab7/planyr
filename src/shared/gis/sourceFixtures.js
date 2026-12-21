/* NEW-1/NEW-4 — the GIS registry's VERIFICATION payload, split out of the runtime registry.
 *
 * WHY THIS IS ITS OWN MODULE, and the rule it follows: coverage fixtures are ASSERTIONS, not
 * endpoint facts. Nothing in the app reads them — they exist for the weekly drift verifier
 * (gis-verify/gis-source-coverage-verify.mjs) and the unit guards. But `sources.js` IS on the
 * Site route's critical path, so every fixture label, bbox and expected count was being shipped
 * to every browser that opens a plan. Adding Colorado (fourteen rows, forty-one fixtures) made
 * that measurable: the Site-route chunk went past its perf ceiling.
 *
 * This is the repo's existing "split by tier, don't hope for tree-shaking" precedent
 * (`sheetFurniture.js` → `sheetFurnitureLayout.js`): a module imported by BOTH the boot path and
 * a tooling path gets hoisted whole into the bundle, because shaking drops unused EXPORTS, never
 * unused PROPERTIES of an object that is used. So the fixtures move to a module the app never
 * imports, and `sources.js` keeps only what the running app actually reads.
 *
 * ⛔ Do NOT re-inline these into the rows to "keep it all in one place". The registry is still
 * the single source of truth for every ENDPOINT fact; this is the test fixture beside it, and
 * `auditRegistry` fails any row that has no entry here — so the two cannot drift apart silently.
 *
 * Keyed by the registry key. Shapes are unchanged:
 *   fixtures[]       — { label, point|bbox, expectMinCount, layer? }  (a /query count)
 *   sampleFixtures[] — { label, point, expectValueRange|expectNoData, serviceUrl? }  (a raster probe)
 */
import { OK_FIXTURES, OK_DOCS } from "./sourceFixturesOk.js"; // NEW-1 (Oklahoma screening)
import { TX_CITY_ZONING_FIXTURES, TX_CITY_ZONING_DOCS } from "./sourceFixturesTxCityZoning.js"; // NEW-1 (Texas city zoning)
import { SUGARLAND_FIXTURES, SUGARLAND_DOCS } from "./sourceFixturesSugarLand.js"; // NEW-1 (City of Sugar Land layers)
import { FORTBEND_FIXTURES, FORTBEND_DOCS } from "./sourceFixturesFortBend.js"; // NEW-1 (Fort Bend County layers)
import { WALLER_FIXTURES, WALLER_DOCS } from "./sourceFixturesWaller.js"; // NEW-1 (Waller County layers)
import { NASHVILLE_BUFFER_FIXTURES, NASHVILLE_BUFFER_DOCS } from "./sourceFixturesNashvilleBuffers.js"; // B2671266 / B2671267 (Metro Nashville buffers + pending flood maps)
import { RUTHERFORD_FIXTURES, RUTHERFORD_DOCS } from "./sourceFixturesRutherford.js"; // NEW-1 (Rutherford County TN zoning)
import { NASHVILLE_FIXTURES, NASHVILLE_DOCS } from "./sourceFixturesNashville.js"; // NEW-1/NEW-3 (Metro Nashville zoning sweep)
import { HOUSTON_METRO_FIXTURES, HOUSTON_METRO_DOCS } from "./sourceFixturesHoustonMetro.js"; // NEW-1/2/3 (Houston-metro sweep)
import { FLORIDA_FIXTURES, FLORIDA_DOCS } from "./sourceFixturesFlorida.js"; // NEW-1 (Florida, B2452976)

// NEW-1 (2026-11-12) — known parcels the NIGHTLY parcel health job re-queries by id (ui-audit/parcel-source-health-sweep.mjs).
// Keyed by COUNTY key, not registry key, so it sits BESIDE SOURCE_FIXTURES rather than in it (auditRegistry is not involved).
export { PARCEL_FIXTURES as parcelFixtures } from "./sourceFixturesParcels.js";

export const SOURCE_FIXTURES = {
  ...HOUSTON_METRO_FIXTURES,
  ...FLORIDA_FIXTURES,
  ...OK_FIXTURES,
  ...TX_CITY_ZONING_FIXTURES,
  ...SUGARLAND_FIXTURES,
  ...FORTBEND_FIXTURES,
  ...WALLER_FIXTURES,
  ...NASHVILLE_BUFFER_FIXTURES,
  ...RUTHERFORD_FIXTURES,
  ...NASHVILLE_FIXTURES, // NEW-1/NEW-3 (Metro Nashville zoning sweep)
  flood: {
  fixtures: [
    // Galveston/Bolivar coast — wall-to-wall SFHA, a robust national-service sanity check.
    { label: "Galveston coast SFHA", bbox: [-94.85, 29.28, -94.70, 29.40], expectMinCount: 1 },
    { label: "Phoenix, AZ", point: [-112.074, 33.4484], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 8
  ],
  },
  wetlands: {
  fixtures: [
    // Sheldon Lake State Park, NE Harris Co. — known dense NWI polygons (≈58 confirmed live).
    { label: "Sheldon Lake wetlands", bbox: [-95.18, 29.84, -95.10, 29.90], layer: 2, expectMinCount: 1 },
    /* B209505 — Sugar Land is the sixth of the owner's six audit sites and is pinned HERE by hand.
     * The other five were selected automatically because the reach rule favours widely separated
     * points, and Sugar Land sits in the middle of the Houston cluster — so a rule that only
     * maximises spread would drop the very site that exposed the Sugar-Land-reads-as-Harris bug.
     * Reach and REGRESSION coverage are different jobs; this row carries both. */
    { label: "Sugar Land (Fort Bend) — owner audit site", point: [-95.6, 29.58], expectMinCount: 1 }, // B209505 · live 2026-08-06: 12
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 4
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  oilgas: {
  fixtures: [
    // The centerpiece guard: a county-clipped source FAILS these immediately.
    { label: "Chambers County wells", bbox: [-94.92, 29.40, -94.40, 29.95], expectMinCount: 1000 },
    { label: "Mont Belvieu (Grand Port) wells", point: [-94.886, 29.846], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 5
    { label: "Midland (Permian Basin)", point: [-102.0779, 31.9686], expectMinCount: 1 }, // B209505 · live 2026-08-06: 40
  ],
  },
  pipelines: {
  fixtures: [
    { label: "Chambers County pipelines", bbox: [-94.92, 29.40, -94.40, 29.95], expectMinCount: 1000 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 24
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  // NEW-1 (FL/GA pipelines) — every count below was taken LIVE 2026-09-30 against the row's own
  // serviceUrl (esriGeometryEnvelope, inSR 4326, returnCountOnly). expectMinCount is deliberately 1
  // (presence, not a magnitude) — the EIA layers are schematic and get re-edited.
  eiaGas: {
  fixtures: [
    { label: "Tallahassee, FL", bbox: [-84.3, 30.3, -84.0, 30.6], expectMinCount: 1 }, // live 2026-09-30: 9
    { label: "Ocala–Citrus corridor, FL (Florida Gas Transmission / Sabal Trail)", bbox: [-82.6, 28.6, -81.6, 29.6], expectMinCount: 1 }, // live 2026-09-30: 24
    { label: "Tampa, FL", bbox: [-82.6, 27.8, -82.2, 28.2], expectMinCount: 1 }, // live 2026-09-30: 11
    { label: "Savannah, GA", bbox: [-81.2, 31.9, -80.9, 32.2], expectMinCount: 1 }, // live 2026-09-30: 7
    { label: "Metro Atlanta, GA", bbox: [-84.6, 33.5, -84.1, 34.0], expectMinCount: 1 }, // live 2026-09-30: 5
  ],
  },
  eiaPetroleum: {
  fixtures: [
    { label: "Metro Atlanta, GA (Colonial / Plantation)", bbox: [-84.6, 33.5, -84.1, 34.0], expectMinCount: 1 }, // live 2026-09-30: 5
    { label: "Augusta, GA", bbox: [-82.3, 33.3, -81.8, 33.7], expectMinCount: 1 }, // live 2026-09-30: 2
    { label: "Tampa–Orlando, FL", bbox: [-82.0, 27.8, -81.0, 28.8], expectMinCount: 1 }, // live 2026-09-30: 2
  ],
  },
  eiaCrude: {
  fixtures: [
    { label: "Houston, TX (service-alive probe — no crude line crosses FL/GA)", bbox: [-95.1, 29.6, -94.8, 29.9], expectMinCount: 1 }, // live 2026-09-30: 1
    { label: "St. James, LA", bbox: [-91.0, 30.0, -90.6, 30.3], expectMinCount: 1 }, // live 2026-09-30: 6
    { label: "Cushing, OK", bbox: [-97.0, 35.8, -96.6, 36.2], expectMinCount: 1 }, // live 2026-09-30: 19
  ],
  },
  eiaHgl: {
  fixtures: [
    { label: "Dixie line, west-central GA", bbox: [-85.1, 32.5, -84.8, 32.8], expectMinCount: 1 }, // live 2026-09-30: 2 (Dixie vertex at -84.96, 32.63)
    { label: "Mont Belvieu, TX (service-alive probe)", bbox: [-94.98, 29.75, -94.78, 29.9], expectMinCount: 1 }, // live 2026-09-30: 14
  ],
  },

  ccnWater: {
  fixtures: [
    // Cypress — dense CCN country (same point the `mud` fixture uses); a county-clipped or
    // dead source fails this. Queried as a ~1 km envelope by the drift verifier.
    { label: "Cypress-area water CCN", point: [-95.69, 29.97], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  ccnSewer: {
  fixtures: [
    { label: "Cypress-area sewer CCN", point: [-95.69, 29.97], expectMinCount: 1 },
    { label: "Pearland / SH-288 (Brazoria)", point: [-95.29, 29.55], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "additional coverage point", point: [-95.7582, 30.0291], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  lpst: {
  fixtures: [
    // Pasadena / Ship Channel — dense LPST country (24 within a mile, live 2026-07-18).
    { label: "Pasadena LPST cluster", point: [-95.21, 29.72], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 11
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 29
  ],
  },
  epaCleanups: {
  fixtures: [
    // Pasadena Refining area — NPL/RCRA sites present (live 2026-07-18).
    { label: "Pasadena refining cleanups", point: [-95.21, 29.72], expectMinCount: 1 },
    { label: "Phoenix, AZ", point: [-112.074, 33.4484], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 8
  ],
  },
  growthFaults: {
  fixtures: [
    // NW Houston — dense growth-fault country (25 traces in this envelope, live 2026-07-18).
    { label: "NW Houston fault traces", bbox: [-95.60, 29.75, -95.40, 29.95], expectMinCount: 1 },
    { label: "NE Harris / Montgomery Co. fault traces", point: [-95.0559, 30.3089], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "SW Harris / Brazoria fault traces", point: [-95.8537, 29.3784], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  transmission: {
  fixtures: [
    // Katy / west Houston — dense transmission country (≥1 line in any ~1 km envelope; live 2026-07-18).
    { label: "West Houston transmission", bbox: [-95.70, 29.75, -95.55, 29.85], expectMinCount: 1 },
    { label: "Phoenix, AZ", point: [-112.074, 33.4484], expectMinCount: 1 }, // B209505 · live 2026-08-06: 10
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 6
  ],
  },
  substations: {
  fixtures: [
    // Downtown Houston — dense substation country (18 within 3 mi, live 2026-07-18). A regional
    // subset (e.g. the South-Texas-only republication) reads 0 here and fails immediately.
    { label: "Downtown Houston substations", point: [-95.36, 29.76], expectMinCount: 1 },
    { label: "Phoenix, AZ", point: [-112.074, 33.4484], expectMinCount: 1 }, // B209505 · live 2026-08-06: 6
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
  ],
  },
  aadt: {
  fixtures: [
    // West Houston / Katy — dense count network (≥1 station in any ~1 km envelope; live 2026-07-18,
    // AADT ~45k on I-10 corridor). A dead/clipped source fails this.
    { label: "West Houston AADT", point: [-95.75, 29.78], expectMinCount: 1 },
    { label: "Cedar Port / Mont Belvieu (Chambers)", point: [-94.852, 29.793], expectMinCount: 1 }, // B209505 · live 2026-08-06: 5
    { label: "San Antonio", point: [-98.4936, 29.4241], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  rail: {
  fixtures: [
    // Downtown Houston — dense rail country (90 segments within 2 mi, live 2026-07-18; UP-owned).
    { label: "Downtown Houston rail", bbox: [-95.40, 29.73, -95.33, 29.79], expectMinCount: 1 },
    { label: "Phoenix, AZ", point: [-112.074, 33.4484], expectMinCount: 1 }, // B209505 · live 2026-08-06: 17
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 10
  ],
  },
  airports: {
  fixtures: [
    // Hobby Airport (HOU) area — a public-use airport + nearby heliports (live 2026-07-18).
    { label: "Houston Hobby area airports", point: [-95.28, 29.65], expectMinCount: 1 },
    { label: "Dallas", point: [-96.797, 32.7767], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "Denver", point: [-104.9903, 39.7392], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  county: {
  fixtures: [
    { label: "Harris County", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  countyCo: {
  fixtures: [
    { label: "Denver County", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  countyGa: {
  fixtures: [
    // NEW-1 (Georgia) · live 2026-09-30 from the build sandbox: 159 county polygons statewide (Georgia's full roster).
    { label: "Downtown Atlanta (Fulton)", point: [-84.388, 33.749], expectMinCount: 1 }, // live: Fulton
    { label: "Savannah (Chatham)", point: [-81.09, 32.08], expectMinCount: 1 }, // live: Chatham
    { label: "Augusta (Richmond)", point: [-81.97, 33.47], expectMinCount: 1 }, // live: Richmond
    { label: "Unincorporated Gwinnett", point: [-83.95, 34.02], expectMinCount: 1 }, // live: Gwinnett
  ],
  },
  cityGa: {
  fixtures: [
    // NEW-1 (Georgia) · live 2026-09-30: 538 municipal polygons statewide.
    { label: "City of Atlanta", point: [-84.388, 33.749], expectMinCount: 1 }, // live: Atlanta
    { label: "Savannah", point: [-81.09, 32.08], expectMinCount: 1 }, // live: Savannah
    { label: "Athens-Clarke County (consolidated)", point: [-83.3776, 33.9519], expectMinCount: 1 }, // live: Athens-Clarke County
    { label: "Macon-Bibb County (consolidated)", point: [-83.63, 32.84], expectMinCount: 1 }, // live: Macon-Bibb County
  ],
  },
  countyTn: {
  fixtures: [
    // NEW-1 (Tennessee) · live 2026-10-28: 95 county polygons (the full roster). Spread Memphis ↔ Nashville ↔ Chattanooga ↔ Knoxville.
    { label: "20 Culvert St, Nashville (Davidson)", point: [-86.75516, 36.137653], expectMinCount: 1 }, // live: Davidson
    { label: "Memphis (Shelby)", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: Shelby
    { label: "Chattanooga (Hamilton)", point: [-85.3097, 35.0456], expectMinCount: 1 }, // live: Hamilton
    { label: "Knoxville (Knox)", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: Knox
    { label: "Goodlettsville, Sumner side", point: [-86.7, 36.345], expectMinCount: 1 }, // live: Sumner
  ],
  },
  cityTn: {
  fixtures: [
    // NEW-1 (Tennessee) · live 2026-10-28: 345 municipal polygons (the whole roster).
    { label: "Nashville (the Davidson balance)", point: [-86.75516, 36.137653], expectMinCount: 1 }, // live: Nashville
    { label: "Memphis", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: Memphis
    { label: "Chattanooga", point: [-85.3097, 35.0456], expectMinCount: 1 }, // live: Chattanooga
    { label: "Knoxville", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: Knoxville
    { label: "Belle Meade (satellite inside Davidson)", point: [-86.85, 36.1], expectMinCount: 1 }, // live: Belle Meade
    { label: "Lynchburg (Moore, consolidated)", point: [-86.3719, 35.2845], expectMinCount: 1 }, // live: Lynchburg
  ],
  },
  roadTn: {
  fixtures: [
    // NEW-1 (Tennessee) · live 2026-10-28 (60 m buffer): Culvert St → 4 city streets · Memphis downtown → 5 · Epps Mill / I-24 (800 m) → county roads + I-24 + SR-2.
    { label: "Culvert St, Nashville", point: [-86.75516, 36.137653], expectMinCount: 1 }, // live: 4 (Municipal Highway Agency)
    { label: "Memphis downtown", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 5 (State + Municipal)
    { label: "Chattanooga", point: [-85.3097, 35.0456], expectMinCount: 1 }, // live: 10+
    { label: "Epps Mill Rd, Rutherford", point: [-86.3194, 35.7299], expectMinCount: 1 }, // live: 10+ within 800 m (I-24 State Highway Agency)
  ],
  },
  /* NEW-1 (Tennessee industrial due-diligence layers, B2521584) · every count is the number of features inside the ±0.01° box the
   * verifier queries, measured live 2026-10-29 against the service itself. Spread Memphis ↔ Nashville/Murfreesboro ↔ Knoxville/Chattanooga
   * (≥200 km) so a county- or metro-clipped copy fails. */
  drycleanersTn: {
  fixtures: [
    { label: "Memphis (Shelby)", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 3
    { label: "Nashville (Davidson)", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 1
    { label: "Chattanooga (Hamilton)", point: [-85.3097, 35.0456], expectMinCount: 1 }, // live: 1
    { label: "Murfreesboro (Rutherford)", point: [-86.3903, 35.8456], expectMinCount: 1 }, // live: 2
  ],
  },
  ms4Tn: {
  fixtures: [
    { label: "Memphis (Shelby)", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 2
    { label: "Murfreesboro (Rutherford)", point: [-86.3903, 35.8456], expectMinCount: 1 }, // live: 1
    { label: "Knoxville (Knox)", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 1
  ],
  },
  wqaTn: {
  fixtures: [
    { label: "Memphis area streams", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 1
    { label: "Christiana (Rutherford) — Stones River basin", point: [-86.3436, 35.7425], expectMinCount: 1 }, // live: 3
    { label: "Knoxville streams", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 3
  ],
  },
  pwsTn: {
  fixtures: [
    { label: "Memphis — Memphis Light, Gas & Water", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 1
    { label: "Christiana — Consolidated Utility District of Rutherford County", point: [-86.3436, 35.7425], expectMinCount: 1 }, // live: 1 (TN0000791)
    { label: "Nashville — Metro Water Services", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 1 (TN0000494)
    { label: "Knoxville", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 1
  ],
  },
  snaTn: {
  fixtures: [
    { label: "Auntney Hollow SNA (Lewis/Maury)", point: [-87.4393, 35.5137], expectMinCount: 1 }, // live: 1
    { label: "Pogue Creek Canyon SNA (Fentress/Pickett)", point: [-84.8578, 36.5239], expectMinCount: 1 }, // live: 1
    { label: "Hampton Creek Cove SNA (Carter/Johnson)", point: [-82.0447, 36.1424], expectMinCount: 1 }, // live: 1
    { label: "Rutherford cedar glades (Christiana area)", bbox: [-86.64, 35.44, -86.04, 36.04], expectMinCount: 4 }, // live: 11 in the wider box
  ],
  },
  scenicTn: {
  fixtures: [
    { label: "Collins Scenic River (Grundy/Warren)", point: [-85.604, 35.4307], expectMinCount: 1 }, // live: 1
    { label: "French Broad Scenic River (Sevier/Jefferson)", point: [-83.0506, 35.9491], expectMinCount: 1 }, // live: 1
    { label: "Harpeth Scenic River (Davidson/Williamson)", bbox: [-87.0, 35.9, -86.6, 36.3], expectMinCount: 1 }, // live: 2 near Nashville
  ],
  },
  nrhpTn: {
  fixtures: [
    { label: "Memphis", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 37
    { label: "Nashville", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 41
    { label: "Knoxville", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 32
  ],
  },
  critHabitatTn: {
  fixtures: [
    { label: "Hardin / Wayne counties — Tennessee River mussels, west TN (wide box)", bbox: [-88.3, 35.0, -87.5, 35.6], expectMinCount: 1 }, // live: 3
    { label: "Hancock / Hawkins — Clinch & Holston, east TN (wide box, kept south of the Virginia line)", bbox: [-83.6, 36.3, -83.0, 36.5], expectMinCount: 1 }, // live: 11
    { label: "Christiana / Murfreesboro (Stones River mussels) — wide box", bbox: [-86.64, 35.44, -86.04, 36.04], expectMinCount: 1 }, // live: 4
    { label: "Knoxville / Clinch-Holston mussels — wide box", bbox: [-84.22, 35.66, -83.62, 36.26], expectMinCount: 1 }, // live: 2
  ],
  },
  cemeteriesTn: {
  fixtures: [
    { label: "Memphis (Shelby)", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 4
    { label: "Murfreesboro (Rutherford)", point: [-86.3903, 35.8456], expectMinCount: 1 }, // live: 2
    { label: "Johnson City (Washington)", point: [-82.3535, 36.3134], expectMinCount: 1 }, // live: 3
  ],
  },
  dorSitesTn: {
  fixtures: [
    // measured 2026-10-29 straight from TDEC's ArcGIS Online org: 825 OPEN sites statewide.
    { label: "Memphis (Shelby)", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 3
    { label: "Nashville (Davidson)", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 19
    { label: "Knoxville (Knox)", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 7
  ],
  },
  landfillsTn: {
  fixtures: [
    // measured THROUGH planyr.io's relay 2026-10-29 (maps.tdec.tn.gov is unreachable from the build environment): 111 facilities; each point is a real facility.
    { label: "Milan Army Ammunition Plant landfill (Gibson, west TN)", point: [-88.713215, 35.896768], expectMinCount: 1 }, // live: 1
    { label: "Mueller Company landfill (Hamilton)", point: [-85.254573, 35.086244], expectMinCount: 1 }, // live: 1
    { label: "Volunteer Regional Landfill (Scott)", point: [-84.488425, 36.545536], expectMinCount: 1 }, // live: 1
    { label: "Carter County / Elizabethton landfill (east TN)", point: [-82.194389, 36.371859], expectMinCount: 1 }, // live: 1
  ],
  },
  thcSitesTn: {
  fixtures: [
    // measured through the relay 2026-10-29: 186,319 survey points; the inventory is partial (0 at Christiana), so the fixtures sit in surveyed towns.
    { label: "Memphis", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 777
    { label: "Nashville", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 495
    { label: "Johnson City (Washington)", point: [-82.3535, 36.3134], expectMinCount: 1 }, // live: 1534
  ],
  },
  nrhpBoundsTn: {
  fixtures: [
    // measured through the relay 2026-10-29: 2,047 boundary polygons.
    { label: "Memphis", point: [-90.049, 35.1495], expectMinCount: 1 }, // live: 55
    { label: "Nashville", point: [-86.7816, 36.1627], expectMinCount: 1 }, // live: 44
    { label: "Knoxville", point: [-83.9207, 35.9606], expectMinCount: 1 }, // live: 37
  ],
  },
  /* NEW-1 (Georgia screening) · every point below sits ON a real feature, found by asking each live service for its
   * features inside the Georgia envelope and taking the one nearest an anchor city; each count is the number of
   * features inside the ±0.01° box the verifier queries (live 2026-10-04). A fixture that only proves "the service
   * answers somewhere" would pass a clipped copy — these are spread Atlanta ↔ Savannah ↔ west Georgia on purpose. */
  hsiGa: {
  fixtures: [
    { label: "Atlanta (Fulton) HSI site", point: [-84.4011, 33.7453], expectMinCount: 1 }, // live: 1
    { label: "Savannah (Chatham) HSI site", point: [-81.1, 32.0758], expectMinCount: 1 }, // live: 1
    { label: "Columbus area HSI site", point: [-84.93, 32.4628], expectMinCount: 1 }, // live: 1
  ],
  },
  ustGa: {
  fixtures: [
    { label: "Adairsville (Bartow Co.)", bbox: [-84.95, 34.3, -84.85, 34.4], expectMinCount: 1 }, // live 2026-10-05: 14
    { label: "Atlanta (Fulton Co.)", bbox: [-84.45, 33.7, -84.35, 33.8], expectMinCount: 1 }, // live: 150
    { label: "Savannah (Chatham Co.)", bbox: [-81.15, 32.0, -81.05, 32.1], expectMinCount: 1 }, // live: 55
  ],
  },
  msDeqUst: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8306, 34.959], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1806, 32.2987], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0903, 30.3694], expectMinCount: 1 },
  ],
  },
  msDeqGard: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.7906, 34.9672], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1775, 32.3], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0897, 30.3707], expectMinCount: 1 },
  ],
  },
  msDeqLandfills: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.7936, 34.9339], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1453, 32.3017], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.1339, 30.3947], expectMinCount: 1 },
  ],
  },
  msDeqSpa: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8306, 34.9571], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1787, 32.3117], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0886, 30.3654], expectMinCount: 1 },
  ],
  },
  msDeqMines: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8738, 34.9424], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1406, 32.2939], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.1539, 30.3952], expectMinCount: 1 },
  ],
  },
  msDeqOgFields: {
  fixtures: [
    { label: "Tupelo (Lee Co.)", point: [-88.6942, 34.1269], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1424, 32.2681], expectMinCount: 1 },
    { label: "Hattiesburg (Forrest Co.)", point: [-89.2747, 31.2437], expectMinCount: 1 },
  ],
  },
  msOgbWells: {
  fixtures: [
    { label: "Tupelo (Lee Co.)", point: [-88.6909, 34.1506], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1734, 32.3058], expectMinCount: 1 },
    { label: "Hattiesburg (Forrest Co.)", point: [-89.2657, 31.3653], expectMinCount: 1 },
  ],
  },
  msNrcsEasements: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.7942, 34.8851], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.2742, 32.2371], expectMinCount: 1 },
    { label: "Natchez (Adams Co.)", point: [-91.4898, 31.4914], expectMinCount: 1 },
  ],
  },
  msDams: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8427, 34.9691], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.2027, 32.269], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.1442, 30.4519], expectMinCount: 1 },
  ],
  },
  msDamInundation: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8434, 34.969], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.2059, 32.2663], expectMinCount: 1 },
    { label: "Hattiesburg (Forrest Co.)", point: [-89.3448, 31.3018], expectMinCount: 1 },
  ],
  },
  ms303d: {
  fixtures: [
    { label: "Tupelo (Lee Co.)", point: [-88.6351, 34.2752], expectMinCount: 1 },
    { label: "Jackson area (Madison Co.)", point: [-90.0212, 32.5492], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.1532, 30.4583], expectMinCount: 1 },
  ],
  },
  msCounty: {
  fixtures: [
    { label: "DeSoto Co. edge", point: [-89.7242, 34.9953], expectMinCount: 1 },
    { label: "Hinds Co. edge", point: [-90.5538, 32.5076], expectMinCount: 1 },
    { label: "Harrison Co. edge", point: [-88.8845, 30.6773], expectMinCount: 1 },
  ],
  },
  msCity: {
  fixtures: [
    { label: "Tupelo (Lee Co.)", point: [-88.6848, 34.2938], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1785, 32.2902], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0837, 30.3529], expectMinCount: 1 },
  ],
  },
  msBrownfields: {
  fixtures: [
    { label: "Olive Branch (DeSoto Co.)", point: [-89.8863, 34.8607], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1795, 32.3002], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0954, 30.3682], expectMinCount: 1 },
  ],
  },
  msTribal: {
  fixtures: [
    { label: "Choctaw lands near Philadelphia (Neshoba Co.)", point: [-89.1806, 32.7505], expectMinCount: 1 },
    { label: "Choctaw lands, south tract (Jackson Co. line)", point: [-89.0198, 31.7698], expectMinCount: 1 },
  ],
  },
  msNrhp: {
  fixtures: [
    { label: "Olive Branch area (DeSoto Co.)", point: [-89.7793, 34.9245], expectMinCount: 1 },
    { label: "Jackson (Hinds Co.)", point: [-90.1805, 32.2994], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.091, 30.3694], expectMinCount: 1 },
  ],
  },
  msCemeteries: {
  fixtures: [
    { label: "Olive Branch area (DeSoto Co.)", point: [-89.9374, 34.889], expectMinCount: 1 },
    { label: "Jackson area (Hinds Co.)", point: [-90.1523, 32.2037], expectMinCount: 1 },
    { label: "Biloxi (Harrison Co.)", point: [-88.9075, 30.3976], expectMinCount: 1 },
  ],
  },
  msCritHabitat: {
  fixtures: [
    { label: "Jackson (Hinds Co.)", point: [-90.1787, 32.2902], expectMinCount: 1 },
    { label: "Hattiesburg (Forrest Co.)", point: [-89.2794, 31.3332], expectMinCount: 1 },
    { label: "Gulfport (Harrison Co.)", point: [-89.0861, 30.3678], expectMinCount: 1 },
  ],
  },
  msDesotoDrainage: {
  fixtures: [
    { label: "Olive Branch area", point: [-89.8571, 34.9405], expectMinCount: 1 },
    { label: "Hernando", point: [-89.9894, 34.8127], expectMinCount: 1 },
    { label: "Walls", point: [-90.1403, 34.9478], expectMinCount: 1 },
  ],
  },
  msDesotoLevee: {
  fixtures: [
    { label: "North edge (Walls)", point: [-90.2394, 34.9999], expectMinCount: 1 },
    { label: "South edge (Hernando area)", point: [-90.1963, 34.7208], expectMinCount: 1 },
  ],
  },
  msDesotoLomr: {
  fixtures: [
    { label: "Olive Branch area", point: [-89.8386, 34.933], expectMinCount: 1 },
    { label: "Hernando area", point: [-89.9678, 34.8339], expectMinCount: 1 },
    { label: "Southaven area", point: [-89.9918, 34.9477], expectMinCount: 1 },
  ],
  },
  msDesotoLoma: {
  fixtures: [
    { label: "Olive Branch", point: [-89.8422, 34.9635], expectMinCount: 1 },
    { label: "Hernando", point: [-90.0185, 34.8191], expectMinCount: 1 },
    { label: "Southaven", point: [-90.0078, 34.977], expectMinCount: 1 },
  ],
  },
  msDesotoCemeteries: {
  fixtures: [
    { label: "Olive Branch", point: [-89.8227, 34.9552], expectMinCount: 1 },
    { label: "Hernando", point: [-89.9917, 34.8185], expectMinCount: 1 },
    { label: "Southaven", point: [-90.0043, 34.9926], expectMinCount: 1 },
  ],
  },
  troutGa: {
  fixtures: [
    { label: "Chattahoochee headwaters (White Co.)", point: [-83.8921, 34.6906], expectMinCount: 1 }, // live: 4
    { label: "Blue Ridge / Toccoa basin", point: [-84.1931, 34.7907], expectMinCount: 1 }, // live: 4
    { label: "Rabun / Tallulah basin", point: [-83.4978, 34.9015], expectMinCount: 1 }, // live: 2
  ],
  },
  mngwpd: {
  fixtures: [
    { label: "Downtown Atlanta (Fulton)", point: [-84.388, 33.749], expectMinCount: 1 },
    { label: "Lawrenceville (Gwinnett)", point: [-83.95, 34.02], expectMinCount: 1 },
    { label: "Canton (Cherokee)", point: [-84.48, 34.25], expectMinCount: 1 },
  ],
  },
  critHabitat: {
  fixtures: [
    { label: "Flint River basin (Upson/Meriwether area)", point: [-84.4966, 33.4124], expectMinCount: 1 }, // live: 4
    { label: "Ogeechee/Altamaha basin (south-east Georgia)", point: [-82.4755, 31.9712], expectMinCount: 1 }, // live: 1
    { label: "Chattahoochee corridor (Stewart/Quitman area)", point: [-85.654, 31.9696], expectMinCount: 1 }, // live: 5
  ],
  },
  gopherTortoiseGa: {
  fixtures: [
    { label: "Fort Benning / Chattahoochee sandhills", point: [-84.9, 32.3], expectMinCount: 1 }, // live: 6
    { label: "Albany (Dougherty) coastal plain", point: [-84.15, 31.55], expectMinCount: 1 }, // live: 25
    { label: "Savannah-Ogeechee coastal plain", point: [-81.7, 31.9], expectMinCount: 1 }, // live: 2
  ],
  },
  nrhp: {
  fixtures: [
    { label: "Downtown Atlanta", point: [-84.3894, 33.7503], expectMinCount: 1 }, // live: 30
    { label: "Savannah Historic District", point: [-81.099, 32.0805], expectMinCount: 1 }, // live: 18
    { label: "Columbus area", point: [-84.9539, 32.4735], expectMinCount: 1 }, // live: 3
  ],
  },
  cemeteries: {
  fixtures: [
    { label: "Atlanta (Oakland / Grant Park area)", point: [-84.3734, 33.755], expectMinCount: 1 }, // live: 2
    { label: "Savannah", point: [-81.103, 32.073], expectMinCount: 1 }, // live: 3
    { label: "Columbus area", point: [-84.9111, 32.4651], expectMinCount: 1 }, // live: 1
  ],
  },
  gaRecharge: {
  fixtures: [
    { label: "Albany (Dougherty Plain)", point: [-84.16, 31.58], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Macon (Bibb)", point: [-83.63, 32.84], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Adairsville (Bartow)", point: [-84.93, 34.37], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaPollutionSusc: {
  fixtures: [
    { label: "Atlanta", point: [-84.39, 33.75], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Savannah", point: [-81.1, 32.08], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Albany", point: [-84.16, 31.58], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Rome", point: [-85.16, 34.26], expectMinCount: 1 }, // live 2026-10-29: 3
  ],
  },
  gaProtectedRiver: {
  fixtures: [
    { label: "Rome \u2014 Etowah/Oostanaula/Coosa", bbox: [-85.21, 34.21, -85.11, 34.31], expectMinCount: 1 }, // live 2026-10-29: 11
    { label: "Cartersville \u2014 Etowah", bbox: [-84.85, 34.12, -84.75, 34.22], expectMinCount: 1 }, // live 2026-10-29: 3
    { label: "Augusta \u2014 Savannah River", bbox: [-82.03, 33.42, -81.93, 33.52], expectMinCount: 1 }, // live 2026-10-29: 3
  ],
  },
  gaProtectedMountain: {
  fixtures: [
    { label: "Dahlonega\u2013Blairsville mountains", bbox: [-84.2, 34.4, -83.6, 34.95], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Rabun\u2013Towns mountains", bbox: [-83.8, 34.7, -83.6, 34.9], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaCarbonate: {
  fixtures: [
    { label: "Rome (Floyd) \u2014 Valley & Ridge carbonates", point: [-85.16, 34.26], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Cartersville (Bartow) \u2014 Knox/Conasauga", point: [-84.8, 34.17], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Albany (Dougherty) \u2014 Ocala/Suwannee limestone", point: [-84.16, 31.58], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaSolidWaste: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.49, 33.65, -84.29, 33.85], expectMinCount: 1 }, // live 2026-10-29: 32
    { label: "Savannah", bbox: [-81.2, 32.0, -81.0, 32.2], expectMinCount: 1 }, // live 2026-10-29: 27
    { label: "Valdosta", bbox: [-83.38, 30.73, -83.18, 30.93], expectMinCount: 1 }, // live 2026-10-29: 16
  ],
  },
  gaBrownfields: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.49, 33.65, -84.29, 33.85], expectMinCount: 1 }, // live 2026-10-29: 478
    { label: "Savannah", bbox: [-81.2, 32.0, -81.0, 32.2], expectMinCount: 1 }, // live 2026-10-29: 42
    { label: "Augusta", bbox: [-82.07, 33.37, -81.87, 33.57], expectMinCount: 1 }, // live 2026-10-29: 15
  ],
  },
  gaConservation: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.49, 33.65, -84.29, 33.85], expectMinCount: 1 }, // live 2026-10-29: 324
    { label: "Albany", bbox: [-84.26, 31.53, -84.06, 31.63], expectMinCount: 1 }, // live 2026-10-29: 63
    { label: "Savannah", bbox: [-81.2, 32.0, -81.0, 32.2], expectMinCount: 1 }, // live 2026-10-29: 45
  ],
  },
  gaDams: {
  fixtures: [
    { label: "Griffin (Spalding)", bbox: [-84.36, 33.15, -84.16, 33.35], expectMinCount: 1 }, // live 2026-10-29: 33
    { label: "Tifton (Tift)", bbox: [-83.61, 31.35, -83.41, 31.55], expectMinCount: 1 }, // live 2026-10-29: 36
    { label: "Rome (Floyd)", bbox: [-85.26, 34.16, -85.06, 34.36], expectMinCount: 1 }, // live 2026-10-29: 6
  ],
  },
  gaImpaired: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.45, 33.7, -84.35, 33.8], expectMinCount: 1 }, // live 2026-10-29: 7
    { label: "Brunswick", bbox: [-81.55, 31.1, -81.45, 31.2], expectMinCount: 1 }, // live 2026-10-29: 13
    { label: "Rome", bbox: [-85.2, 34.2, -85.1, 34.3], expectMinCount: 1 }, // live 2026-10-29: 9
  ],
  },
  gaOpportunityZones: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.49, 33.65, -84.29, 33.85], expectMinCount: 1 }, // live 2026-10-29: 30
    { label: "Albany", bbox: [-84.26, 31.53, -84.06, 31.63], expectMinCount: 1 }, // live 2026-10-29: 10
    { label: "Savannah", bbox: [-81.2, 32.0, -81.0, 32.2], expectMinCount: 1 }, // live 2026-10-29: 8
  ],
  },
  gaJobTaxCredit: {
  fixtures: [
    { label: "Atlanta (Fulton)", point: [-84.39, 33.75], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Savannah (Chatham)", point: [-81.1, 32.08], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Valdosta (Lowndes)", point: [-83.28, 30.83], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Rome (Floyd)", point: [-85.16, 34.26], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaMrpaCorridor: {
  fixtures: [
    { label: "Chattahoochee at Roswell/Johns Creek", point: [-84.3348, 33.9982], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Chattahoochee below Atlanta (Fulton)", point: [-84.8021, 33.5733], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaMrpaVegBuffer: {
  fixtures: [
    { label: "Roswell reach", point: [-84.3783, 33.9996], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "South Fulton reach", point: [-84.8086, 33.5738], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaMrpaImpBuffer: {
  fixtures: [
    { label: "Roswell reach", point: [-84.3818, 33.9965], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "South Fulton reach", point: [-84.822, 33.5338], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaMrpaTributaryBuffer: {
  fixtures: [
    { label: "Roswell reach", point: [-84.3348, 33.9982], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "South Fulton reach", point: [-84.8021, 33.5733], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaSwsw: {
  fixtures: [
    { label: "Henry County (Towaliga River)", point: [-84.2138, 33.349], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Fayette/Coweta (Cedar Creek Reservoir)", point: [-84.6914, 33.5207], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Rockdale/Gwinnett (Randy Poynter)", point: [-83.9401, 33.7855], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaSwswProtected: {
  fixtures: [
    { label: "Rockdale (Randy Poynter Reservoir)", point: [-83.9391, 33.7615], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Fayette/Coweta (Lake McIntosh)", point: [-84.6433, 33.4183], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Henry (Tussahaw Reservoir)", point: [-84.05, 33.379], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaSpaldingZoning: {
  fixtures: [
    { label: "Spalding County \u2014 Pomona/AR1", point: [-84.28, 33.265], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Spalding County \u2014 south", point: [-84.2, 33.18], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Spalding County \u2014 east", point: [-84.14, 33.3], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  gaRoadOwnership: {
  fixtures: [
    { label: "Atlanta", bbox: [-84.4, 33.74, -84.38, 33.76], expectMinCount: 1 }, // live 2026-10-29: 141
    { label: "Savannah", bbox: [-81.11, 32.07, -81.09, 32.09], expectMinCount: 1 }, // live 2026-10-29: 181
    { label: "Albany", bbox: [-84.17, 31.57, -84.15, 31.59], expectMinCount: 1 }, // live 2026-10-29: 73
  ],
  },
  gaRareSpecies: {
  fixtures: [
    { label: "Savannah (Chatham)", bbox: [-81.105, 32.075, -81.095, 32.085], expectMinCount: 1 }, // live 2026-10-29: 7
    { label: "Albany (Dougherty)", bbox: [-84.165, 31.575, -84.155, 31.585], expectMinCount: 1 }, // live 2026-10-29: 12
    { label: "Rome (Floyd)", bbox: [-85.165, 34.255, -85.155, 34.265], expectMinCount: 1 }, // live 2026-10-29: 3
  ],
  },
  gaMineral: {
  fixtures: [
    { label: "Cartersville (Bartow)", bbox: [-84.9, 34.07, -84.7, 34.27], expectMinCount: 1 }, // live 2026-10-29: 328
    { label: "Rome (Floyd)", bbox: [-85.26, 34.16, -85.06, 34.36], expectMinCount: 1 }, // live 2026-10-29: 26
    { label: "Augusta (Richmond)", bbox: [-82.07, 33.37, -81.87, 33.57], expectMinCount: 1 }, // live 2026-10-29: 17
  ],
  },
  gaBartowZoning: {
  fixtures: [
    { label: "Adairsville (incorporated, 'Incorporated' polygons)", bbox: [-84.94, 34.36, -84.92, 34.38], expectMinCount: 1 }, // live 2026-10-29: 902
    { label: "rural Bartow \u2014 south", bbox: [-84.71, 34.19, -84.69, 34.21], expectMinCount: 1 }, // live 2026-10-29: 28
    { label: "rural Bartow \u2014 west", bbox: [-84.91, 34.24, -84.89, 34.26], expectMinCount: 1 }, // live 2026-10-29: 79
  ],
  },
  gaBartowWater: {
  fixtures: [
    { label: "Cartersville \u2014 Gerdau area", bbox: [-84.8, 34.23, -84.78, 34.25], expectMinCount: 1 }, // live 2026-11-12: 249
    { label: "Allatoona Business Center (south Bartow)", bbox: [-84.74, 34.08, -84.72, 34.1], expectMinCount: 1 }, // live 2026-11-12: 443
  ],
  },
  gaBartowSewer: {
  fixtures: [
    { label: "Cartersville \u2014 Gerdau area", bbox: [-84.8, 34.23, -84.78, 34.25], expectMinCount: 1 }, // live 2026-11-12: 149
    { label: "Allatoona Business Center (south Bartow)", bbox: [-84.74, 34.08, -84.72, 34.1], expectMinCount: 1 }, // live 2026-11-12: 12
  ],
  },
  gaAllatoonaLake: {
  fixtures: [
    { label: "Allatoona Lake \u2014 south arm (Bartow / Cobb shore)", bbox: [-84.74, 34.08, -84.72, 34.1], expectMinCount: 1 }, // live 2026-11-12: 1
    { label: "Allatoona Lake \u2014 upper arm (Cherokee shore)", bbox: [-84.56, 34.16, -84.54, 34.18], expectMinCount: 1 }, // live 2026-11-12: 1
  ],
  },
  gaAllatoonaShoreline: {
  fixtures: [
    { label: "Allatoona Lake \u2014 south arm", bbox: [-84.74, 34.08, -84.72, 34.1], expectMinCount: 1 }, // live 2026-11-12: 2
    { label: "Allatoona Lake \u2014 upper arm", bbox: [-84.56, 34.16, -84.54, 34.18], expectMinCount: 1 }, // live 2026-11-12: 1
  ],
  },
  countyCa: {
  fixtures: [
    // NEW-1 (California) · live 2026-10-02 from the build sandbox: exactly 58 county polygons statewide.
    { label: "Downtown Los Angeles (Los Angeles)", point: [-118.2437, 34.0522], expectMinCount: 1 }, // live: Los Angeles
    { label: "Ontario (San Bernardino)", point: [-117.5931, 34.0633], expectMinCount: 1 }, // live: San Bernardino
    { label: "Stockton (San Joaquin)", point: [-121.2908, 37.9577], expectMinCount: 1 }, // live: San Joaquin
    { label: "San Francisco (consolidated)", point: [-122.4194, 37.7749], expectMinCount: 1 }, // live: San Francisco
  ],
  },
  cityCa: {
  fixtures: [
    // NEW-1 (California) · live 2026-10-02: 482 incorporated-city polygons statewide (offshore water rows and the
    // unincorporated community of Mountain House withheld by the row's `where`).
    { label: "City of Los Angeles", point: [-118.2437, 34.0522], expectMinCount: 1 }, // live: Los Angeles
    { label: "City of Ontario", point: [-117.5931, 34.0633], expectMinCount: 1 }, // live: Ontario
    { label: "City of Tracy", point: [-121.426, 37.7397], expectMinCount: 1 }, // live: Tracy
    { label: "City and County of San Francisco", point: [-122.4194, 37.7749], expectMinCount: 1 }, // live: San Francisco
  ],
  },
  countyNj: {
  fixtures: [
    // NEW-1 (New Jersey) · live 2026-10-22 from the build sandbox: exactly 21 county polygons (NJ's full roster).
    { label: "Newark (Essex)", point: [-74.1724, 40.7357], expectMinCount: 1 }, // live: ESSEX
    { label: "Fort Lee (Bergen)", point: [-73.9701, 40.8509], expectMinCount: 1 }, // live: BERGEN
    { label: "Cape May (Cape May)", point: [-74.906, 38.9351], expectMinCount: 1 }, // live: CAPE MAY
    { label: "Phillipsburg (Warren)", point: [-75.1904, 40.6937], expectMinCount: 1 }, // live: WARREN
  ],
  },
  cityNj: {
  fixtures: [
    // NEW-1 (New Jersey) · live 2026-10-22: exactly 564 municipal polygons; every acre of the state is in one.
    { label: "City of Newark", point: [-74.1724, 40.7357], expectMinCount: 1 }, // live: City of Newark
    { label: "Borough of Fort Lee", point: [-73.9701, 40.8509], expectMinCount: 1 }, // live: Borough of Fort Lee
    { label: "City of Cape May", point: [-74.906, 38.9351], expectMinCount: 1 }, // live: City of Cape May
    { label: "Township of Edison", point: [-74.4121, 40.5187], expectMinCount: 1 }, // live: Township of Edison
  ],
  },
  countyNy: {
  fixtures: [
    // NEW-1 (New York) · live 2026-10-22: exactly 62 county polygons (NYS's full roster; the five NYC boroughs are five of them).
    { label: "Brooklyn (Kings)", point: [-73.9442, 40.6782], expectMinCount: 1 }, // live: Kings
    { label: "Pleasantville (Westchester)", point: [-73.7926, 41.1329], expectMinCount: 1 }, // live: Westchester
    { label: "Buffalo (Erie)", point: [-78.8784, 42.8864], expectMinCount: 1 }, // live: Erie
    { label: "Plattsburgh (Clinton)", point: [-73.4529, 44.6995], expectMinCount: 1 }, // live: Clinton
  ],
  },
  cityNy: {
  fixtures: [
    // NEW-1 (New York) · live 2026-10-22: exactly 62 city polygons; New York City is ONE of them (all five boroughs).
    { label: "New York City (Brooklyn)", point: [-73.9442, 40.6782], expectMinCount: 1 }, // live: New York
    { label: "City of Buffalo", point: [-78.8784, 42.8864], expectMinCount: 1 }, // live: Buffalo
    { label: "City of Plattsburgh", point: [-73.4529, 44.6995], expectMinCount: 1 }, // live: Plattsburgh
    { label: "City of Saratoga Springs", point: [-73.7846, 43.0831], expectMinCount: 1 }, // live: Saratoga Springs
  ],
  },
  townNy: {
  fixtures: [
    // NEW-1 (New York) · live 2026-10-22: 933 town polygons tile every acre outside the 62 cities.
    { label: "Town of Mount Pleasant (Pleasantville)", point: [-73.7926, 41.1329], expectMinCount: 1 }, // live: Mount Pleasant
    { label: "Town of Hempstead (Levittown)", point: [-73.5143, 40.7259], expectMinCount: 1 }, // live: Hempstead
    { label: "Town of Indian Lake (Hamilton Co.)", point: [-74.2668, 43.7792], expectMinCount: 1 }, // live: Indian Lake
    { label: "Town of Orangetown (Rockland)", point: [-74.0218, 41.0587], expectMinCount: 1 }, // live: Orangetown
  ],
  },
  villageNy: {
  fixtures: [
    // NEW-1 (New York) · live 2026-10-22: 532 village polygons; each sits inside a town.
    { label: "Village of Pleasantville", point: [-73.7926, 41.1329], expectMinCount: 1 }, // live: Pleasantville (Town of Mount Pleasant)
    { label: "Village of Hempstead", point: [-73.6187, 40.7062], expectMinCount: 1 }, // live: Hempstead (Town of Hempstead)
    { label: "Village of Saranac Lake", point: [-74.1313, 44.3295], expectMinCount: 1 }, // live: Saranac Lake (a village straddling THREE towns: Harrietstown, North Elba, St Armand)
    { label: "Village of Lake Placid", point: [-73.9798, 44.2795], expectMinCount: 1 }, // live: Lake Placid (Town of North Elba)
  ],
  },
  consUs: {
  fixtures: [
    // NEW-1 (every other state) · Census consolidated cities, measured 2026-12-16: Indianapolis city (A), Louisville/Jefferson County metro government (A).
    { label: "Indianapolis, IN", point: [-86.1581, 39.7684], expectMinCount: 1 },
    { label: "Louisville/Jefferson County, KY", point: [-85.7585, 38.2527], expectMinCount: 1 },
  ],
  },
  countyUs: {
  fixtures: [
    // NEW-1 (every other state) · U.S. Census TIGERweb counties; three real county-seat points ≥1000 km apart.
    { label: "Orange County, FL (Orlando)", point: [-81.3792, 28.5383], expectMinCount: 1 },
    { label: "DuPage County, IL (Naperville)", point: [-88.1473, 41.7508], expectMinCount: 1 },
    { label: "Suffolk County, MA (Boston)", point: [-71.0589, 42.3601], expectMinCount: 1 },
  ],
  },
  cityUs: {
  fixtures: [
    // NEW-1 (every other state) · incorporated places only (FUNCSTAT A/B/C/E): Orlando city, Naperville city, Boston city — measured 2026-12-16.
    { label: "Orlando, FL", point: [-81.3792, 28.5383], expectMinCount: 1 },
    { label: "Naperville, IL", point: [-88.1473, 41.7508], expectMinCount: 1 },
    { label: "Boston, MA", point: [-71.0589, 42.3601], expectMinCount: 1 },
  ],
  },
  cityTxFallback: {
  fixtures: [
    // Texas city-limits BACKUP (Census) · measured 2026-12-20 from a planyr.io page: Houston city, Pasadena city, Brookshire city; Grand Port is Baytown's limited-purpose ground (the Census calls it "Baytown city").
    { label: "Houston, TX", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "Pasadena, TX", point: [-95.2, 29.7], expectMinCount: 1 },
    { label: "Brookshire, TX", point: [-95.952, 29.786], expectMinCount: 1 },
    { label: "Dallas, TX", point: [-96.797, 32.7767], expectMinCount: 1 },
    { label: "San Antonio, TX", point: [-98.4936, 29.4241], expectMinCount: 1 },
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 },
  ],
  },
  townUs: {
  fixtures: [
    // NEW-1 (every other state) · ACTIVE county subdivisions only: Naperville township (IL), Hanover town (NH), Greenwich town (CT) — measured 2026-12-16.
    { label: "Naperville Township, IL", point: [-88.1473, 41.7508], expectMinCount: 1 },
    { label: "Hanover, NH", point: [-72.2896, 43.7022], expectMinCount: 1 },
    { label: "Greenwich, CT", point: [-73.6287, 41.0262], expectMinCount: 1 },
  ],
  },
  countyOh: {
  fixtures: [
    // NEW-1 (Ohio) · measured 2026-11-29 from a planyr.io origin: all four Warren County points answer "Warren" (fips 39165).
    { label: "Warren County (Monroe)", point: [-84.32, 39.42], expectMinCount: 1 }, // live: Warren
    { label: "Warren County (Franklin)", point: [-84.28, 39.52], expectMinCount: 1 }, // live: Warren
    { label: "Warren County (Mason)", point: [-84.30, 39.36], expectMinCount: 1 }, // live: Warren
    { label: "Warren County (Lebanon)", point: [-84.21, 39.43], expectMinCount: 1 }, // live: Warren
    // The statewide reach rule needs points ≥200 km apart: each is the centre of a named Ohio county seat (a county polygon holds every point inside it).
    { label: "Franklin County (Columbus)", point: [-83.0, 39.96], expectMinCount: 1 },
    { label: "Cuyahoga County (Cleveland)", point: [-81.69, 41.5], expectMinCount: 1 },
  ],
  },
  cityOh: {
  fixtures: [
    // NEW-1 (Ohio) · measured 2026-11-29. (Monroe's Warren County edge is disputed with the county's own layer — see test/ohioJurisdiction.test.js.)
    { label: "Mason", point: [-84.30, 39.36], expectMinCount: 1 }, // live: Mason
    { label: "Lebanon", point: [-84.21, 39.43], expectMinCount: 1 }, // live: Lebanon
    { label: "Franklin", point: [-84.28, 39.52], expectMinCount: 1 }, // live: Franklin
    // ≥200 km apart for the statewide reach rule: two city centres that are certainly inside their own municipal polygon.
    { label: "Columbus", point: [-83.0, 39.96], expectMinCount: 1 },
    { label: "Cleveland", point: [-81.69, 41.5], expectMinCount: 1 },
  ],
  },
  townshipOh: {
  fixtures: [
    // NEW-1 (Ohio) · measured 2026-11-29.
    { label: "Turtle Creek Township", point: [-84.21, 39.43], expectMinCount: 1 }, // live: Turtle Creek
    { label: "Deerfield Township", point: [-84.30, 39.36], expectMinCount: 1 }, // live: Deerfield
    { label: "Franklin Township", point: [-84.28, 39.52], expectMinCount: 1 }, // live: Franklin
  ],
  },
  city: {
  fixtures: [
    { label: "City of Houston", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  road: {
  fixtures: [
    { label: "I-10 corridor at Katy", point: [-95.79, 29.78], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 161
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 387
  ],
  },
  isd: {
  fixtures: [
    // Coverage sanity — a county-clipped or wrong source fails these immediately.
    { label: "Goose Creek CISD (Baytown)", point: [-94.977, 29.735], expectMinCount: 1 },
    { label: "Houston ISD (downtown)", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "Katy ISD", point: [-95.79, 29.79], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  etj_hgac: {
  fixtures: [
    { label: "Katy-area ETJ (H-GAC region)", point: [-95.79, 29.79], expectMinCount: 1 },
    { label: "Conroe / I-45 North (Montgomery)", point: [-95.45, 30.28], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  /* NEW-1a — two REAL points from the owner's Goose Creek site (`sms69x8rb2qk`), verified live
   * 2026-08-09: one lot inside Baytown's city limits and one outside them, both inside Baytown's
   * ETJ. This layer is why the ETJ half of that site is visible at all — H-GAC's regional mosaic
   * does not carry Baytown. */
  etj_baytown: {
  fixtures: [
    /* NEW-1b — the first two are REAL Goose Creek lot centroids, and they are the fixture that
     * matters: the ETJ-ONLY point asserts exactly the membership H-GAC's aggregator silently
     * misses (it returns nothing there), so this row going quiet is the regression that made the
     * app blind to the ETJ covering 100% of the owner's site. */
    { label: "Goose Creek lot INSIDE Baytown city limits (also in ETJ)", point: [-95.0033394306029, 29.80668517424612], expectMinCount: 1 },
    { label: "Goose Creek lot in Baytown ETJ ONLY — H-GAC returns nothing here", point: [-95.00570022788615, 29.810321460472053], expectMinCount: 1 },
    { label: "Baytown ETJ — north-east (Cedar Bayou side)", point: [-94.95, 29.86], expectMinCount: 1 },
    { label: "Baytown ETJ — south (toward the bay)", point: [-94.98, 29.74], expectMinCount: 1 },
  ],
  },
  /* NEW-1b — Baytown's own city-limits layer. The in-limits Goose Creek lot must be inside it and
   * the ETJ-only lot must NOT be — that negative is asserted in `test/jurisdictionShapes.test.js`,
   * where a zero-count fixture would carry no weight. All four points below were queried live
   * 2026-08-09 before being written down; none is an expectation someone guessed. */
  city_baytown: {
  fixtures: [
    { label: "Goose Creek lot INSIDE Baytown city limits", point: [-95.0033394306029, 29.80668517424612], expectMinCount: 1 },
    { label: "Baytown city limits — central", point: [-94.98, 29.74], expectMinCount: 1 },
    { label: "Baytown city limits — north of the ship channel reach", point: [-94.99, 29.77], expectMinCount: 1 },
  ],
  },
  etj_austin: {
  fixtures: [
    { label: "Austin 2-mile ETJ (NW of the city)", point: [-97.8963, 30.3916], expectMinCount: 1 },
    { label: "Austin ETJ (south of the city)", point: [-97.8963, 30.2366], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
  ],
  },
  etj_fortworth: {
  fixtures: [
    // NEW-2 — re-measured against the 2025 city-staff copy (the 2018 points are not all inside it).
    { label: "Fort Worth ETJ (south-west)", point: [-97.51286, 32.61144], expectMinCount: 1 },
    { label: "Fort Worth ETJ (south-east)", point: [-97.21262, 32.55435], expectMinCount: 1 },
  ],
  },
  /* NEW-1 (DFW, 2026-09-30) — every point below was queried live 2026-09-30 before it was written
   * down. An ETJ is the ring OUTSIDE a city's limits, so each point is also asserted to be in NO
   * city (`test/dfwEtjCoverage.test.js` / `ui-audit/audit-dfw-etj-coverage.mjs` carry that half). */
  etj_collin: {
  fixtures: [
    { label: "Prosper ETJ (north of Frisco)", point: [-96.8961, 33.23255], expectMinCount: 1 },
    { label: "Celina ETJ (north Collin)", point: [-96.72706, 33.32056], expectMinCount: 1 },
  ],
  },
  etj_rockwall: {
  fixtures: [
    // Interior points of two of the six published polygons, each verified live 2026-09-30 to be in
    // that polygon and in no TxGIO city.
    { label: "Heath ETJ", point: [-96.4638, 32.815], expectMinCount: 1 },
    { label: "Royse City ETJ", point: [-96.27454, 33.02009], expectMinCount: 1 },
  ],
  },
  /* ⛔ NEW-2 — the two hosts below (Denton County, Fort Worth) are UNREACHABLE from the build sandbox (egress policy),
   * so their fixtures were NOT measured here. Denton's points are the Little Elm and Sanger ETJs, which are stable
   * across editions (both verified against the 2022 edition, 2026-09-30); Fort Worth's are the two points verified
   * against the 2025 copy of the same layer. The owner's browser confirmed each service answers (2026-09-30);
   * `ui-audit/verify-dfw-etj-browser-hosts.mjs` asserts these points from a browser, and the weekly verifier runs
   * them from CI. A failure there means "re-measure", not "the fixture was right". */
  etj_denton: {
  fixtures: [
    { label: "Little Elm ETJ", point: [-96.93688, 33.20664], expectMinCount: 1 },
    { label: "Sanger ETJ", point: [-97.2088, 33.37143], expectMinCount: 1 },
  ],
  },
  /* NEW-2 (DFW gaps, 2026-09-30) — every point is INSIDE the row's ETJ polygon(s) and in NO TxGIO city, verified live
   * 2026-09-30 (interior points of polygon-minus-city-limits). `etj_fortworth`'s pair below replaces the 2018 layer's. */
  /* NEW-2 — release areas' positions are unknown to this repo (attributes and extents unread), so the first
   * fixture asks only that the layer answers over Fort Worth's ETJ extent; the second is a documented zero over
   * the Houston coast, proving the layer is not a nationwide dump. Replace with real release-area points once
   * the browser harness reports them. */
  etj_release_fortworth: {
  fixtures: [
    { label: "Release areas exist somewhere in Fort Worth's ETJ extent", bbox: [-97.66, 32.45, -97.13, 33.10], expectMinCount: 1 },
    { label: "None on the Houston coast (layer is Fort Worth-only)", bbox: [-95.5, 29.5, -95.2, 29.8], expectMinCount: 0 },
  ],
  },
  /* NEW-1 (Fort Bend, 2026-11-12) — every point below was read live 2026-11-12 from the county's own layers (Origin: https://planyr.io).
   * The release points are interior points of the named /16 polygons (OID 14: Fulshear 4,663.8 ac, filed 2023-09-28; OID 9162: Rosenberg
   * Ordinance 2026-16); at each one /5 answers NOTHING (the county removed the ground) while H-GAC still answers FULSHEAR / ROSENBERG. */
  etj_fortbend: {
  fixtures: [
    { label: "Fulshear ETJ (Fulshear cluster)", point: [-95.9235, 29.7488], expectMinCount: 1 },
    { label: "Inside the Fulshear 4,663.8-ac release — the county table no longer holds it", point: [-95.85373, 29.6276], expectMinCount: 0 },
  ],
  },
  etj_release_fortbend: {
  fixtures: [
    { label: "Fulshear 4,663.8-ac petition release (filed 2023-09-28)", point: [-95.85373, 29.6276], expectMinCount: 1 },
    { label: "Rosenberg Ordinance 2026-16 removal", point: [-95.93562, 29.44609], expectMinCount: 1 },
    { label: "Houston downtown (no release area)", point: [-95.37, 29.76], expectMinCount: 0 },
  ],
  },
  city_fortbend: {
  fixtures: [
    { label: "Sugar Land", point: [-95.63, 29.6], expectMinCount: 1 },
    { label: "Rosenberg", point: [-95.81, 29.557], expectMinCount: 1 },
  ],
  },
  county_fortbend: {
  fixtures: [
    { label: "Sugar Land (inside Fort Bend County)", point: [-95.63, 29.6], expectMinCount: 1 },
    { label: "Downtown Houston (Harris County — outside)", point: [-95.37, 29.76], expectMinCount: 0 },
  ],
  },
  /* Waller County (2026-11-22) — points read live from the county's own layers. */
  etj_waller: {
  fixtures: [
    { label: "Brookshire ETJ (Donigan Rd — H-GAC answers nothing here)", point: [-95.98, 29.78], expectMinCount: 1 },
    { label: "Houston ETJ (H-GAC agrees)", point: [-95.86, 29.79], expectMinCount: 1 },
    { label: "Downtown Houston (Harris — outside Waller)", point: [-95.37, 29.76], expectMinCount: 0 },
  ],
  },
  county_waller: {
  fixtures: [
    { label: "Brookshire area (inside Waller County)", point: [-95.98, 29.78], expectMinCount: 1 },
    { label: "Downtown Houston (Harris County — outside)", point: [-95.37, 29.76], expectMinCount: 0 },
  ],
  },
  city_waller: {
  fixtures: [
    // No inside-limits point was measured in the sweep brief (only "agrees with TxGIO at the Katy and Brookshire points"); the live check adds one.
    { label: "Donigan Rd Brookshire-area ETJ point (outside the city limits)", point: [-95.98, 29.78], expectMinCount: 0 },
    { label: "Downtown Houston (outside Waller)", point: [-95.37, 29.76], expectMinCount: 0 },
  ],
  },
  etj_harris: {
  fixtures: [
    { label: "Houston ETJ, north Harris (the owner's sweep point)", point: [-95.75, 30.05], expectMinCount: 1 },
    // Both read live 2026-11-12 where H-GAC answers NOTHING (H-GAC's roster has neither city) — the cases the fallback exists for.
    { label: "La Porte ETJ (H-GAC answers nothing here)", point: [-95.05901, 29.71901], expectMinCount: 1 },
    { label: "Katy ETJ (H-GAC answers nothing here)", point: [-95.90246, 29.77651], expectMinCount: 1 },
  ],
  },
  etj_dallasco: {
  fixtures: [
    { label: "Seagoville ETJ (Dallas County)", point: [-96.60143, 32.62008], expectMinCount: 1 },
    { label: "Wylie ETJ (Dallas County)", point: [-96.55583, 32.97697], expectMinCount: 1 },
  ],
  },
  etj_ellis: {
  fixtures: [
    { label: "Maypearl ETJ (Ellis County)", point: [-96.99026, 32.29932], expectMinCount: 1 },
    { label: "Ennis ETJ (Ellis County)", point: [-96.57542, 32.37378], expectMinCount: 1 },
  ],
  },
  etj_johnson: {
  fixtures: [
    { label: "Burleson ETJ (Johnson SUD compile)", point: [-97.31302, 32.46665], expectMinCount: 1 },
    { label: "Godley ETJ (Johnson SUD compile)", point: [-97.50916, 32.4537], expectMinCount: 1 },
  ],
  },
  etj_grayson: {
  fixtures: [
    { label: "Gunter ETJ (Grayson County)", point: [-96.72999, 33.4627], expectMinCount: 1 },
    { label: "Sherman ETJ (Grayson County)", point: [-96.62643, 33.69805], expectMinCount: 1 },
  ],
  },
  etj_waxahachie: {
  fixtures: [
    { label: "Waxahachie ETJ — south-west", point: [-96.98737, 32.35429], expectMinCount: 1 },
    { label: "Waxahachie ETJ — north-east", point: [-96.72033, 32.41549], expectMinCount: 1 },
  ],
  },
  etj_corsicana: {
  fixtures: [
    { label: "Corsicana ETJ — west", point: [-96.54482, 32.04061], expectMinCount: 1 },
    { label: "Corsicana ETJ — east", point: [-96.36837, 32.11064], expectMinCount: 1 },
  ],
  },
  etj_bloominggrove: {
  fixtures: [
    { label: "Blooming Grove ETJ — west", point: [-96.73338, 32.09668], expectMinCount: 1 },
    { label: "Blooming Grove ETJ — east", point: [-96.69834, 32.08031], expectMinCount: 1 },
  ],
  },
  etj_forney: {
  fixtures: [
    { label: "Forney ETJ — west", point: [-96.49598, 32.72267], expectMinCount: 1 },
    { label: "Forney ETJ — east", point: [-96.38527, 32.74305], expectMinCount: 1 },
  ],
  },
  etj_talty: {
  fixtures: [
    { label: "Talty ETJ — north", point: [-96.43106, 32.69943], expectMinCount: 1 },
    { label: "Talty ETJ — south-east", point: [-96.37236, 32.68517], expectMinCount: 1 },
  ],
  },
  etj_mansfield: {
  fixtures: [
    { label: "Mansfield ETJ — north-west", point: [-97.20516, 32.58534], expectMinCount: 1 },
    { label: "Mansfield ETJ — south-east", point: [-97.06927, 32.51246], expectMinCount: 1 },
  ],
  },
  etj_sunnyvale: {
  fixtures: [
    { label: "Sunnyvale ETJ — north", point: [-96.56529, 32.83034], expectMinCount: 1 },
    { label: "Sunnyvale ETJ — south", point: [-96.51406, 32.75078], expectMinCount: 1 },
  ],
  },
  /* NEW-1 (2026-11-12) — Mont Belvieu. Every point below was verified against the live service on 2026-11-12 through the PR preview's /gis-proxy relay (the build sandbox cannot reach
   * www.cmbgis.com): each lies inside its polygon with a 0.004° margin on all four sides, and the ETJ points lie OUTSIDE the city's limits (layer 0). The Targa plant is the reason the limits-outrank-ETJ
   * rule matters here — it is inside BOTH layer 0 and layer 1 — and is asserted in test/chambersEtj.test.js, where a zero-count fixture would carry no weight. */
  etj_montbelvieu: {
  fixtures: [
    { label: "Mont Belvieu ETJ — north-east of the city (the brief's site, outside the limits)", point: [-94.86, 29.89], expectMinCount: 1 },
    { label: "Mont Belvieu ETJ — far west edge, outside the limits", point: [-94.96078, 29.89792], expectMinCount: 1 },
  ],
  },
  etj_chambers_neighbors: {
  fixtures: [
    { label: "Beach City ETJ — southern end", point: [-94.90825, 29.66029], expectMinCount: 1 },
    { label: "Cove ETJ — centre", point: [-94.82899, 29.80138], expectMinCount: 1 },
    { label: "Old River-Winfree ETJ — northern end", point: [-94.83045, 29.89004], expectMinCount: 1 },
  ],
  },
  mud: {
  fixtures: [
    // Bridgeland/Cypress — dense MUD country; ≥1 district polygon at any envelope here.
    { label: "Cypress-area water districts", point: [-95.69, 29.97], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  bkdd: {
  fixtures: [
    // A point well inside the district near Katy/Brookshire → the single boundary polygon.
    { label: "Inside BKDD (near Katy)", point: [-95.9, 29.82], expectMinCount: 1 },
    { label: "additional coverage point", point: [-95.9, 29.838], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  hcfcdChannels: {
  fixtures: [
    // Buffalo Bayou through downtown — unit W100-00-00, multiple segments in any 1-km envelope.
    { label: "Buffalo Bayou downtown", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "NW Harris, Beltway 8 at US-290", point: [-95.552, 29.87], expectMinCount: 1 }, // B209505 · live 2026-08-06: 10
    { label: "Pearland / SH-288 (Brazoria)", point: [-95.29, 29.55], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  hcfcdWatersheds: {
  fixtures: [
    { label: "Buffalo Bayou watershed", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "NW Harris, Beltway 8 at US-290", point: [-95.552, 29.87], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Pearland / SH-288 (Brazoria)", point: [-95.29, 29.55], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  fbcddWse02: {
  sampleFixtures: [
    { label: "Oyster Creek reach (in coverage)", point: [-95.62, 29.55], expectValueRange: [60, 90] }, // live 2026-07-11/12: 72.6968
    { label: "NE of the county (out of coverage)", point: [-95.0, 30.2], expectNoData: true },
    {
      label: "Bain Ditch reach — mosaic HOLE, per-watershed 500YR fallback (B827)",
      point: [-95.850035, 29.769820],
      expectValueRange: [130, 150], // live 2026-07-13 (owner's browser): 139.514 (Willow_500YR_Existing_WSE)
      serviceUrl: "https://gisportal.fortbendcountytx.gov/image/rest/services/Willow_Creek/Willow_500YR_Existing_WSE/ImageServer",
    },
    // Pins the county mosaic's EMPTY answer at the same point (the B827 hole). If the county
    // ever fills the hole this flips to a value → the weekly verifier flags it — the signal
    // to re-check whether the per-watershed fallback is still needed. No serviceUrl: mosaic.
    { label: "Bain Ditch reach — the 500YR_WSE mosaic hole itself (B827)", point: [-95.850035, 29.769820], expectNoData: true },
  ],
  fixtures: [], // no /query fixtures — raster (see sampleFixtures above)
  },
  nhdFlowline: {
  fixtures: [
    // Willow Fork / Cane Island near Katy — dense named flowlines in any ~1 km envelope.
    { label: "Willow Fork (Katy)", point: [-95.83, 29.78], expectMinCount: 1 },
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  fbcddWse100: {
  sampleFixtures: [
    { label: "Oyster Creek reach (in coverage)", point: [-95.6895, 29.648], expectValueRange: [70, 95] }, // live 2026-07-13: 82.08
    {
      label: "Willow Fork reach (in coverage, the SR-6588 service)",
      point: [-95.8776, 29.7971],
      expectValueRange: [145, 170], // live 2026-07-13: 156.48
      serviceUrl: "https://gisportal.fortbendcountytx.gov/image/rest/services/Willow_Creek/Willow_100YR_Existing_WSE/ImageServer",
    },
    { label: "NE of the county (out of coverage)", point: [-95.0, 30.2], expectNoData: true },
  ],
  fixtures: [], // no /query fixtures — raster (see sampleFixtures above)
  },
  femaEbfe: {
  sampleFixtures: [
    // Live-measured 2026-08-05 (see the identifyLayers note). These are REAL values now, not
    // a provisional guess — a repointed/renumbered raster fails them immediately.
    { label: "Tsakiris tract, Waller (in BLE coverage)", point: [-95.89503, 29.77938], expectValueRange: [140, 170] },
    { label: "north Waller County (in BLE coverage)", point: [-96.0, 30.05], expectValueRange: [190, 220] },
    // Houston is STUDIED, so BLE deliberately has no surface there. This fixture pins that
    // distinction: a service that starts answering here has changed what it publishes.
    { label: "downtown Houston (studied — BLE no-data by design)", point: [-95.37, 29.76], expectNoData: true },
    { label: "far outside Region 6 (out of coverage)", point: [-110.0, 44.0], expectNoData: true },
  ],
  fixtures: [], // raster — see sampleFixtures (identify probe)
  },
  hcfcdMaapnext: {
  sampleFixtures: [
    // While `availability: "down"` these assert the OUTAGE (the verifier expects the probe to
    // fail). The moment the host answers again the verifier reports it LOUDLY as a recovery,
    // and these become the real value fixtures. Range = plausible Harris ft-NAVD88 ground/WSE.
    { label: "central Harris 1% WSE (expected once the host returns)", point: [-95.37, 29.76], expectValueRange: [0, 200], serviceUrl: "https://fximgservices.hcfcd.org/arcgis/rest/services/MAAPNext/WSE_100YR/ImageServer" },
    { label: "central Harris 0.2% WSE (expected once the host returns)", point: [-95.37, 29.76], expectValueRange: [0, 200], serviceUrl: "https://fximgservices.hcfcd.org/arcgis/rest/services/MAAPNext/WSE_500YR/ImageServer" },
  ],
  fixtures: [],
  },
  bkddStreams: {
  fixtures: [
    // The Tsakiris tract — the site whose "nothing shows" report produced this family.
    { label: "Tsakiris (Waller, in BKDD)", point: [-95.89503, 29.77938], expectMinCount: 1 },
  ],
  },
  bkddAllStreams: {
  fixtures: [
    { label: "Tsakiris (Waller, in BKDD)", point: [-95.89503, 29.77938], expectMinCount: 1 },
  ],
  },
  bkddEasements: {
  fixtures: [
    // The 70-ft easement + recorded exhibit WF-10.pdf found at the Tsakiris tract.
    { label: "Tsakiris BKDD easement", point: [-95.89503, 29.77938], expectMinCount: 1 },
  ],
  },
  bkddEasements107: {
  fixtures: [{ label: "Tsakiris BKDD easement (companion layer)", point: [-95.89503, 29.77938], expectMinCount: 1 }],
  },
  bkddSubwatersheds: {
  fixtures: [
    { label: "Tsakiris sub-watershed", point: [-95.89503, 29.77938], expectMinCount: 1 },
  ],
  },
  bkddFloodplainBfe: {
  fixtures: [{ label: "BKDD BFE line (Willow Fork reach)", point: [-95.85905, 29.76404], expectMinCount: 1 }],
  },
  bkddOutfalls: {
  fixtures: [{ label: "Tsakiris-area outfalls", point: [-95.89503, 29.77938], expectMinCount: 1 }],
  },
  bkddBoundary: {
  fixtures: [
    // The point-in-district test that drives district auto-selection (B1076 / B1080).
    { label: "Tsakiris inside BKDD", point: [-95.89503, 29.77938], expectMinCount: 1 },
  ],
  },
  bkddDmpFloodplain: {
  fixtures: [{ label: "inside the DMP study extent (extent centre)", point: [-95.9347, 28.9615], expectMinCount: 1 }],
  },
  bkddDmpImprovements: {
  fixtures: [{ label: "a proposed DMP improvement (in study extent)", point: [-95.89622, 29.01859], expectMinCount: 1 }],
  },
  nhdHydro: {
  fixtures: [
    // The Tsakiris tract — the channel the owner could see but the app never drew.
    // Re-verified live from the build sandbox 2026-07-29: n=1, gnis_name "Willow Fork",
    // ftype 336 / fcode 33600 (canal/ditch).
    { label: "Tsakiris flowlines (Willow Fork, ftype 336 canal/ditch)", point: [-95.89503, 29.77938], expectMinCount: 1 },
    { label: "Buffalo Bayou downtown", point: [-95.37, 29.76], expectMinCount: 1 },
    { label: "El Paso, TX", point: [-106.485, 31.7619], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "Newark, NJ", point: [-74.1724, 40.7357], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  nhdHydroWaterbody: {
  fixtures: [
    { label: "Addicks Reservoir waterbodies", point: [-95.62, 29.79], expectMinCount: 1 },
    { label: "Texas City (Galveston)", point: [-94.935, 29.4], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
  ],
  },
  cityCo: {
  fixtures: [
    { label: "Commerce City limits", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "City & County of Denver", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 },
    { label: "Fort Collins (Larimer)", point: [-105.0844, 40.5853], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
  ],
  },
  isdCo: {
  fixtures: [
    { label: "Commerce City school district", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Weld (Greeley) school district", point: [-104.7091, 40.4233], expectMinCount: 1 },
    { label: "Larimer (Fort Collins) school district", point: [-105.0844, 40.5853], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  waterDistrictCo: {
  fixtures: [
    { label: "Commerce City water & sanitation district", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Weld (Greeley) water & sanitation district", point: [-104.7091, 40.4233], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  metroDistrictCo: {
  fixtures: [
    { label: "Aurora-area metro districts", point: [-104.7319, 39.7294], expectMinCount: 1 },
    { label: "Colorado Springs-area metro districts", point: [-104.8214, 38.8339], expectMinCount: 1 },
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "additional coverage point", point: [-104.7319, 38.6155], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  roadCo: {
  fixtures: [
    { label: "Commerce City state highway", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Weld (Greeley) state highway", point: [-104.7091, 40.4233], expectMinCount: 1 },
    { label: "Broomfield state highway", point: [-105.0866, 39.9205], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
  ],
  },
  /* B2081249 — national rows, so spread over three well-separated metros (Atlanta/Gwinnett — the owner's own probe box —
   * Phoenix, Seattle). Live 2026-10-05, NN=1 filter applied for the National Network row: Gwinnett 16, Phoenix 30,
   * Seattle 41; HPMS: 27 / 117 / 229. Texas (Katy) 22 / 12 as a control that the national rows still answer there. */
  ntaNationalNetwork: {
  fixtures: [
    { label: "Gwinnett Co. GA (I-85 / SR-316)", bbox: [-84.05, 33.9, -83.95, 34.0], expectMinCount: 1 }, // live: 16 with NN=1
    { label: "Phoenix, AZ", bbox: [-112.1, 33.4, -112.0, 33.5], expectMinCount: 1 }, // live: 30
    { label: "Seattle, WA", bbox: [-122.35, 47.55, -122.25, 47.65], expectMinCount: 1 }, // live: 41
    { label: "Katy, TX (control)", bbox: [-95.9, 29.7, -95.8, 29.8], expectMinCount: 1 }, // live: 22
  ],
  },
  hpmsAadt: {
  fixtures: [
    { label: "Gwinnett Co. GA (the owner's probe box)", bbox: [-84.05, 33.9, -83.95, 34.0], expectMinCount: 1 }, // live: 27, sample AADT 31300
    { label: "Phoenix, AZ", bbox: [-112.1, 33.4, -112.0, 33.5], expectMinCount: 1 }, // live: 117
    { label: "Seattle, WA", bbox: [-122.35, 47.55, -122.25, 47.65], expectMinCount: 1 }, // live: 229
    { label: "Katy, TX (control)", bbox: [-95.9, 29.7, -95.8, 29.8], expectMinCount: 1 }, // live: 12
  ],
  },
  aadtCo: {
  fixtures: [
    { label: "Denver AADT stations", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Fort Collins (Larimer) AADT stations", point: [-105.0844, 40.5853], expectMinCount: 1 },
    { label: "Greeley (Weld) AADT stations", point: [-104.7091, 40.4233], expectMinCount: 1 },
    { label: "Greeley (Weld)", point: [-104.7091, 40.4233], expectMinCount: 1 }, // B209505 · live 2026-08-06: 4
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 6
  ],
  },
  cdpheCleanups: {
  fixtures: [
    { label: "Denver VCUP sites", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Colorado Springs VCUP sites", point: [-104.8214, 38.8339], expectMinCount: 1 },
    { label: "Fort Collins (Larimer) VCUP sites", point: [-105.0844, 40.5853], expectMinCount: 1 },
    { label: "Colorado Springs (El Paso, CO)", point: [-104.8214, 38.8339], expectMinCount: 1 }, // B209505 · live 2026-08-06: 24
    { label: "Grand Junction (Mesa)", point: [-108.5506, 39.0639], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
  ],
  },
  cdpheSuperfund: {
  fixtures: [
    // Rocky Flats / Standley Lake area, Jefferson–Broomfield line — the state's best-known site.
    { label: "Rocky Flats area Superfund extent", bbox: [-105.25, 39.85, -105.05, 39.94], expectMinCount: 1 },
    // Commerce City — the owner's own market, and it is ringed by Superfund: Rocky Mountain
    // Arsenal, Sand Creek, Woodbury Chemical and ASARCO Globeville all sit here. This is the
    // single most decision-relevant Colorado environmental fixture in the registry.
    { label: "Commerce City Superfund cluster (RMA / Sand Creek / Woodbury)", bbox: [-104.98, 39.78, -104.78, 39.86], expectMinCount: 1 },
    { label: "Uravan / western Colorado (CDPHE site)", point: [-108.7481, 38.3681], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "Aurora / Denver metro (CDPHE site)", point: [-104.7097, 39.6542], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  cdpheBrownfields: {
  fixtures: [
    { label: "Fort Collins (Larimer) brownfields", point: [-105.0844, 40.5853], expectMinCount: 1 },
    { label: "eastern plains (CDPHE brownfield)", point: [-102.2679, 39.3045], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "southwestern Colorado (CDPHE brownfield)", point: [-108.5881, 37.342], expectMinCount: 1 }, // B209505 · live 2026-08-06: 2
  ],
  },
  mhfdBoundary: {
  fixtures: [
    { label: "Commerce City inside MHFD", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Denver inside MHFD", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Broomfield inside MHFD", point: [-105.0866, 39.9205], expectMinCount: 1 },
    { label: "Denver", point: [-104.9903, 39.7392], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "additional coverage point", point: [-104.9979, 39.8092], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
  ],
  },
  mhfdStreams: {
  fixtures: [
    { label: "Commerce City drainageways", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Aurora drainageways", point: [-104.7319, 39.7294], expectMinCount: 1 },
    { label: "Denver", point: [-104.9903, 39.7392], expectMinCount: 1 }, // B209505 · live 2026-08-06: 1
    { label: "additional coverage point", point: [-104.9979, 39.8092], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
  ],
  },
  mhfdWatersheds: {
  fixtures: [
    { label: "Commerce City watershed", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Denver watershed", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Denver", point: [-104.9903, 39.7392], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
    { label: "additional coverage point", point: [-104.9979, 39.8092], expectMinCount: 1 }, // B209505 · live 2026-08-06: 3
  ],
  },
  mhfdChannels: {
  fixtures: [
    { label: "Commerce City channels", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Denver channels", point: [-104.9903, 39.7392], expectMinCount: 1 },
    { label: "Denver", point: [-104.9903, 39.7392], expectMinCount: 1 }, // B209505 · live 2026-08-06: 10
    { label: "additional coverage point", point: [-104.9979, 39.8092], expectMinCount: 1 }, // B209505 · live 2026-08-06: 83
  ],
  },
  mhfdOutfalls: {
  fixtures: [
    { label: "Commerce City outfalls", point: [-104.9209, 39.8683], expectMinCount: 1 },
    { label: "Aurora / east Denver metro (MHFD)", point: [-104.7781, 39.7587], expectMinCount: 1 }, // B209505 · live 2026-08-06: 88
  ],
  },
  /* NEW-1 (B2528688, 2026-10-29) — the Colorado due-diligence family. Every count below was measured live 2026-10-29 (ECMC and Aurora through the planyr.io
   * /gis-proxy relay, everything else straight from ArcGIS Online); `expectMinCount` is deliberately a floor well under the measured count so a normal edit never
   * trips it, while a county-clipped or wrong service does. The ECMC floors are the ANTI-CLIP guard: Adams County's COGCC copy holds 711 wells in all of Weld,
   * the Greeley box alone holds 768 here. */
  ecmcWells: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 500 }, // live 2026-10-29: 768 wells (a county clip fails this)
    { label: "Windsor (Weld/Larimer)", bbox: [-104.95, 40.45, -104.85, 40.52], expectMinCount: 300 }, // live 2026-10-29: 638
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 25
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 2
  ],
  },
  ecmcFlowlines: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 300 }, // live 2026-10-29: 692 segments
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 200 }, // live 2026-10-29: 596
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 300 }, // live 2026-10-29: 722
  ],
  },
  ecmcLocations: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 200 }, // live 2026-10-29: 382 footprints
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 100 }, // live 2026-10-29: 205
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 5 }, // live 2026-10-29: 26
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 3
  ],
  },
  ecmcFacilities: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 40 }, // live 2026-10-29: 80 facilities (flowline points left off; 200 with them)
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 13 }, // live 2026-10-29: 26 (110 with flowline points)
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 1 (2 with flowline points)
  ],
  },
  cdpheRcraCa: {
  fixtures: [
    { label: "Denver", bbox: [-105.05, 39.70, -104.95, 39.78], expectMinCount: 6 }, // live 2026-10-29: 12
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 2
  ],
  },
  cdpheInstControls: {
  fixtures: [
    { label: "Commerce City", bbox: [-104.98, 39.78, -104.85, 39.88], expectMinCount: 10 }, // live 2026-10-29: 26
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 2
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  cdpheClosedLandfills: {
  fixtures: [
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 2 }, // live 2026-10-29: 5
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Fort Collins (Larimer)", bbox: [-105.12, 40.55, -105.02, 40.62], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  cdpheSolidWaste: {
  fixtures: [
    { label: "Commerce City", bbox: [-104.98, 39.78, -104.85, 39.88], expectMinCount: 20 }, // live 2026-10-29: 44
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 8 }, // live 2026-10-29: 15
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 2
  ],
  },
  drmsUndermined: {
  fixtures: [
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 6 }, // live 2026-10-29: 13 undermined-area polygons (Boulder–Weld coal field)
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 6 }, // live 2026-10-29: 13
    { label: "Colorado Springs", bbox: [-104.88, 38.78, -104.78, 38.88], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  cpwPrairieDog: {
  fixtures: [
    { label: "Fort Collins (Larimer)", bbox: [-105.12, 40.55, -105.02, 40.62], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Denver", bbox: [-105.05, 39.70, -104.95, 39.78], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Pueblo", bbox: [-104.65, 38.22, -104.55, 38.30], expectMinCount: 1 }, // live 2026-10-29: 2
  ],
  },
  cpwEagleNests: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 3 }, // live 2026-10-29: 6
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 2 }, // live 2026-10-29: 4
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  nrhpCo: {
  fixtures: [
    { label: "Denver", bbox: [-105.05, 39.70, -104.95, 39.78], expectMinCount: 100 }, // live 2026-10-29: 232
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 3 }, // live 2026-10-29: 7
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 3 }, // live 2026-10-29: 7
  ],
  },
  critHabitatCo: {
  fixtures: [
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 3 (Colorado River fish designations)
    { label: "Colorado Springs", bbox: [-104.88, 38.78, -104.78, 38.88], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  enterpriseZonesCo: {
  fixtures: [
    { label: "Denver", bbox: [-105.05, 39.70, -104.95, 39.78], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Grand Junction (Mesa)", bbox: [-108.62, 39.04, -108.5, 39.12], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Durango (La Plata)", bbox: [-107.92, 37.22, -107.82, 37.30], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  weldZoning: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 50 }, // live 2026-10-29: 101 districts
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 15 }, // live 2026-10-29: 36
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 5 }, // live 2026-10-29: 10
  ],
  },
  weldGrowthBoundary: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  weldIga: {
  fixtures: [
    { label: "Windsor (Weld/Larimer)", bbox: [-104.95, 40.45, -104.85, 40.52], expectMinCount: 2 }, // live 2026-10-29: 4
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 1 }, // live 2026-10-29: 3
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  weldAirportOverlay: {
  fixtures: [
    { label: "Greeley-Weld airport overlay (south)", bbox: [-104.66, 40.32, -104.62, 40.36], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Greeley-Weld airport overlay (north)", bbox: [-104.66, 40.44, -104.62, 40.48], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  weldOilGasAssessment: {
  fixtures: [
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 3 }, // live 2026-10-29: 7 county permit records
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 2 }, // live 2026-10-29: 5
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 1 }, // live 2026-10-29: 3
  ],
  },
  weldRoadRow: {
  fixtures: [
    { label: "Greeley (Weld)", bbox: [-104.78, 40.38, -104.65, 40.46], expectMinCount: 150 }, // live 2026-10-29: 357 right-of-way polygons
    { label: "Windsor (Weld/Larimer)", bbox: [-104.95, 40.45, -104.85, 40.52], expectMinCount: 80 }, // live 2026-10-29: 207
    { label: "Erie (Weld/Boulder)", bbox: [-105.07, 40.02, -105.0, 40.08], expectMinCount: 30 }, // live 2026-10-29: 85
  ],
  },
  adamsZoning: {
  fixtures: [
    { label: "Commerce City", bbox: [-104.98, 39.78, -104.85, 39.88], expectMinCount: 150 }, // live 2026-10-29: 336
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 20 }, // live 2026-10-29: 60
    { label: "Aurora", bbox: [-104.78, 39.66, -104.68, 39.76], expectMinCount: 3 }, // live 2026-10-29: 10
  ],
  },
  adamsAviation: {
  fixtures: [
    { label: "Commerce City", bbox: [-104.98, 39.78, -104.85, 39.88], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Aurora", bbox: [-104.78, 39.66, -104.68, 39.76], expectMinCount: 1 }, // live 2026-10-29: 1
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  adamsLandfills: {
  fixtures: [
    { label: "Commerce City", bbox: [-104.98, 39.78, -104.85, 39.88], expectMinCount: 40 }, // live 2026-10-29: 101 landfill / fill polygons
    { label: "Brighton (Adams/Weld)", bbox: [-104.85, 39.95, -104.75, 40.03], expectMinCount: 1 }, // live 2026-10-29: 4
  ],
  },
  auroraAirportNoise: {
  fixtures: [
    { label: "Aurora — Buckley / DEN contours", bbox: [-104.78, 39.70, -104.70, 39.74], expectMinCount: 2 }, // live 2026-10-29: 5
    { label: "Aurora — south (Centennial / Air and Space Port influence)", bbox: [-104.80, 39.58, -104.70, 39.64], expectMinCount: 1 }, // live 2026-10-29: 4
  ],
  },
  auroraBuckleyApz: {
  fixtures: [
    { label: "Aurora — Buckley runway ends", bbox: [-104.78, 39.70, -104.70, 39.74], expectMinCount: 2 }, // live 2026-10-29: 5
    { label: "Aurora — central (clear zone south end)", bbox: [-104.85, 39.68, -104.78, 39.73], expectMinCount: 1 }, // live 2026-10-29: 1
  ],
  },
  auroraZoning: {
  fixtures: [
    { label: "Aurora — north", bbox: [-104.85, 39.76, -104.75, 39.82], expectMinCount: 50 }, // live 2026-10-29: 182
    { label: "Aurora — south", bbox: [-104.80, 39.58, -104.70, 39.64], expectMinCount: 50 }, // live 2026-10-29: 225
  ],
  },
};

/* The fixtures for one registry key (both kinds), or an empty record. Pure. */
export function fixturesFor(key) {
  return SOURCE_FIXTURES[key] || {};
}

/* NEW-4 — the registry's PROSE, split off the runtime bundle for the same reason as the
 * fixtures above. `notes` and `tierReason` are documentation for whoever next has to reason
 * about a source; nothing in the running app reads either, and together they were ~15 KB of
 * strings shipped to every browser that opens a plan.
 *
 * `tierReason` is still ENFORCED — `tierProblems` takes it as a parameter, so a
 * `monitored-exception` row with no reason still fails the audit. The words just no longer
 * travel to the browser to prove it. */
export const SOURCE_DOCS = {
  ...HOUSTON_METRO_DOCS,
...FLORIDA_DOCS,
  ...OK_DOCS,
  ...TX_CITY_ZONING_DOCS,
  ...SUGARLAND_DOCS,
  ...FORTBEND_DOCS,
  ...WALLER_DOCS,
  ...NASHVILLE_BUFFER_DOCS,
  ...RUTHERFORD_DOCS,
  ...NASHVILLE_DOCS, // NEW-1/NEW-3 (Metro Nashville zoning sweep)
  flood: {
  notes: "Robust national service; the app's flood overlay rides the same MapServer.",
  },
  wetlands: {
  tierReason:
    "USFWS publishes NWI polygon-query only on this 'Test' folder; the production " +
    "Wetlands/MapServer root has an empty /layers and 500s on /query. Re-check for a " +
    "production queryable NWI endpoint periodically (tracked in BACKLOG / VERIFICATION).",
  notes: "Desktop screen only — NOT a jurisdictional delineation.",
  },
  oilgas: {
  notes:
    "RRC well points are schematic; historic/orphaned wells can be inaccurate or unmapped. " +
    "Load-tested to 20 concurrent polygon queries with 0 failures (more robust than the retired " +
    "Harris-County host). Retired source: www.gis.hctx.net/arcgishcpid/…/TXRRC/Wells.",
  },
  pipelines: {
  notes:
    "RRC T-4 permit routes are SCHEMATIC, deliberately low-resolution — never a surveyed " +
    "alignment. Retired source: www.gis.hctx.net/arcgishcpid/…/TXRRC/Pipelines.",
  },
  eiaGas: {
  tierReason:
    "EIA's own ArcGIS host (atlas.eia.gov) and geo.dot.gov are denied by the build sandbox's egress policy, so " +
    "EIA's service could not be verified live; this is Esri U.S. Federal Datasets' unmodified republication " +
    "(item 9833ca6c…, credited to EIA, 'Data modification: None'). Swap to EIA's own service once verifiable.",
  notes:
    "Major natural-gas TRANSMISSION only — no local distribution mains; gathering lines are not reliably mapped. " +
    "Schematic geometry (miles of error on some segments). Never a 'clear'.",
  },
  eiaPetroleum: {
  tierReason:
    "Same as eiaGas — Esri U.S. Federal Datasets republication of the EIA layer (item c745d9f4…); EIA's own host is egress-blocked.",
  notes:
    "Petroleum product lines (Colonial, Plantation, Kinder Morgan Central Florida…). Very schematic — Colonial is a handful of " +
    "vertices across Georgia. Never a 'clear'.",
  },
  eiaCrude: {
  tierReason:
    "Same as eiaGas — Esri U.S. Federal Datasets republication of the EIA layer (item bb2aee97…); EIA's own host is egress-blocked.",
  notes: "Crude trunk lines. None cross FL/GA as of 2026-09-30, so an empty answer there is expected and is still 'not confirmed'.",
  },
  eiaHgl: {
  tierReason:
    "Same as eiaGas — Esri U.S. Federal Datasets republication of the EIA layer (item 25e6c301…); EIA's own host is egress-blocked.",
  notes: "Hydrocarbon gas liquids lines. Only Dixie (Enterprise) crosses Georgia. Never a 'clear'.",
  },
  ccnWater: {
  notes:
    "PUCT water-CCN retail monopoly boundaries (TWDB-hosted, Dec 2023). A site inside a polygon " +
    "has a certificated water provider (obligated to serve); no polygon → well or a new CCN/petition. " +
    "STATUS separates an approved cert from a pending docket. Screening only — confirm with the utility/PUC.",
  },
  ccnSewer: {
  notes:
    "PUCT sewer-CCN retail monopoly boundaries, Harris County GIS re-serve (EPSG:2278). Regional " +
    "(Houston MSA) coverage — a far-out site reads 'no sewer CCN' because the layer doesn't reach it, " +
    "so this screen's absent state is an honest INFO note, never a green all-clear. Statewide-source " +
    "upgrade tracked as a live-verify item. Same MapServer also hosts the water CCN (layer 1). Screening only.",
  },
  lpst: {
  notes:
    "TCEQ Leaking Petroleum Storage Tank sites (a documented petroleum-UST release; REM_PROG = the " +
    "remediation-program status). A Phase I ESA PRE-SCREEN — a Phase I ESA / TCEQ records review is the " +
    "authoritative check. Historic/closed cases can be inaccurate or unmapped.",
  },
  epaCleanups: {
  notes:
    "EPA 'Cleanups in My Community' — Superfund (NPL/non-NPL) + RCRA corrective-action sites, FRS-derived. " +
    "MAP_SYMBOL_CODE distinguishes the program. A Phase I ESA PRE-SCREEN — a Phase I ESA is the authoritative check.",
  },
  growthFaults: {
  tierReason:
    "USGS SIM 2874 (the authoritative Houston fault dataset) publishes as a DOWNLOAD only; no live " +
    "authoritative REST endpoint exists and the USGS-derived AGOL copy is token-gated. We depend on the " +
    "University of Houston GIS republication (the full dataset, anonymously queryable) until we ingest the " +
    "USGS SIM 2874 shapefile to self-host — tracked in VERIFICATION.",
  notes:
    "Houston-area growth-fault surface traces (aseismic slow-slip faults that damage foundations, slabs, " +
    "and pavement over time). Community-hosted republication of USGS SIM 2874 — screening only; a " +
    "geotechnical / fault-specific study is the authoritative check. Prefer self-hosting the USGS shapefile.",
  },
  transmission: {
  notes:
    "HIFLD electric transmission lines (≥69 kV). A line crossing the parcel is a transmission " +
    "easement — no building under it, and towers/guy-wires eat usable area. Routes are schematic; " +
    "OWNER/VOLTAGE are withheld (0 / 'NOT AVAILABLE') on some redacted lines. Screening only — the " +
    "utility and a survey are the authoritative check.",
  },
  substations: {
  notes:
    "HIFLD electric substation points. The distance to the nearest is a SERVICE / interconnect " +
    "proxy for a heavy-power user, not a constraint. NAME is anonymized on redacted records and " +
    "MAX_VOLTAG is 0 where withheld. Screening only — confirm service/capacity with the utility.",
  },
  aadt: {
  notes:
    "TxDOT preliminary AADT count points (AADT_PRELIM). The nearest counted road's volume is an " +
    "access / visibility proxy — high traffic = good access/exposure but also congestion. Located_On " +
    "(road name) is blank on some records. Screening only.",
  },
  rail: {
  notes:
    "BTS/FRA rail-network lines (RROWNER1 = owning railroad reporting mark). A line adjacent or " +
    "crossing the site is a potential rail-served siding — confirm service/rates with the railroad. " +
    "Screening only; not a surveyed alignment or a confirmed spur right.",
  },
  airports: {
  notes:
    "FAA airports (TYPE_CODE: AD = airport, HP = heliport …). Distance to the nearest is a PROXY " +
    "for FAA Part 77 height-restriction surfaces near a public-use airport — NOT the computed Part " +
    "77 surfaces. A tall structure near an airport may require an FAA Form 7460 determination. Screening only.",
  },
  isd: {
  notes:
    "TEA school-district boundaries (SY 2022-23 edition), a TAXING / attendance boundary — " +
    "NOT a service network. Approximate, for general information; updated ~annually by TEA.",
  },
  mud: {
  notes:
    "District BOUNDARY, not proof of service. NB the layer also carries county-blanket " +
    "authorities (Coastal Water Authority, Port of Houston, river authorities) — consumers " +
    "must filter TYPE to the parcel-review district kinds (MUD/WCID/LID/DD/FWSD/SUD/WID) " +
    "or every Harris point reads as 'in a district'. detentionRules.js owns that filter. " +
    "Same service the jur_mud map overlay renders (layers.js reads this row).",
  },
  bkdd: {
  notes:
    "Single DISTRICT BOUNDARY polygon — a taxing/authority extent, not proof of service. " +
    "Additive to the county (district drainage/detention criteria ALSO apply); never a " +
    "replacement for the county floodplain ordinance. Boundary-source failure is an honest " +
    "'district membership unverified', never a silent no. Same feature the BKDD Quiddity " +
    "WebGIS viewer draws; the county-published AGOL layer is used because it's anonymously " +
    "queryable (the Quiddity Enterprise portal requires auth).",
  },
  hcfcdChannels: {
  notes:
    "HCFCD unit centerlines (UNIT_NO like 'W100-00-00'). Harris County only. Used by the " +
    "detention resolver as a nearest-channel ADJACENCY screen — proximity to a unit, never " +
    "a traced discharge path (that upgrade is B634).",
  },
  hcfcdWatersheds: {
  notes:
    "The 22 HCFCD watershed polygons (WTSHNAME e.g. 'BUFFALO BAYOU', WTSHUNIT 'W'). Feeds " +
    "the B635 watershed-keyed overlay rules (Addicks/Barker + Upper Cypress retention " +
    "context). The precise Upper-Cypress overflow boundary is a separate service " +
    "(HCFCD/CypressCreekOverflow) — flagged in detentionRules.js as the exact-boundary follow-up.",
  },
  fbcddWse02: {
  notes:
    "Feeds the drainage check's derivedWse02Ft (0.2% WSE engine seam, B770; code label B763) for " +
    "Fort Bend sites — screening only, DRAFT watershed-study values. B827: mosaic-first, " +
    "per-watershed fallback where the mosaic has a hole. Sampler: site-planner/lib/fbcdWse.js.",
  },
  nhdFlowline: {
  notes:
    "NetworkNHDFlowline (routed network). GNIS_NAME may be empty on unnamed reaches / artificial " +
    "paths — the sampler keeps the nearest with a name AND the nearest overall. Screening adjacency, " +
    "never a surveyed outfall alignment or a legal drainage easement.",
  },
  fbcddWse100: {
  notes:
    "Feeds the drainage check's derivedWse1pctFt (1% WSE engine seam, B807) for Fort Bend " +
    "sites — the unstudied-Zone-A pricing path. Screening only, DRAFT watershed-study values, " +
    "precedence LAST (never outranks effective-model data). Sampler: site-planner/lib/fbcdWse.js.",
  },
  femaEbfe: {
  notes:
    "B882 — the estimated-BFE source for FEMA Zone A / unstudied 'no published BFE' areas, " +
    "replacing the grade-@-Zone-A-boundary heuristic where InFRM covers the site (Region 6 only; " +
    "elsewhere the sampler returns null and the caller falls back to grade). Layer 20 = estimated " +
    "1% BFE raster, layer 24 = 0.2% (500-yr) WSE raster (NOT the 17/21 mosaic GROUP ids — see the " +
    "trap note above). SCREENING ONLY — an estimate, never a regulatory/published BFE; a sealed " +
    "H&H (Atlas-14) study + the reviewing agency set the final value. Read by /identify (not " +
    "/query), through the same-origin proxy. Sampler: site-planner/lib/ebfe.js.",
  },
  hcfcdMaapnext: {
  notes:
    "B882 — Harris County local-district estimated-WSE provider; OUTRANKS EBFE + effective-style " +
    "data in Harris (MAAPnext is enforced there). Screening only. NEW-1: the 1% / 0.2% WSE " +
    "ImageServer endpoints are now CONFIRMED (read from HCFCD's own AGOL item catalog) but the " +
    "HOST IS DOWN — see `outage`. The sampler short-circuits on a down row and reports an honest " +
    "'provider unavailable', never a silent null. Sampler: site-planner/lib/hcfcdWse.js; " +
    "resolver: lib/wseProviders.js.",
  },
  bkddStreams: {
  notes:
    "District stream/channel centerlines. Layer 121 in this SAME service is 'All Streams " +
    "(TNRIS)' (fields ftype, fcode) — a wider inventory, registered as bkddAllStreams. Do NOT " +
    "confuse 121 here with Boundaries/121 (MUD boundary).",
  },
  bkddAllStreams: {
  notes:
    "The TNRIS-sourced stream inventory the district republishes — an INVENTORY, never a " +
    "regulatory or engineered alignment. ftype/fcode decode via NHD_FTYPE (nhdFlowline.js).",
  },
  bkddEasements: {
  notes:
    "A district drainage easement is a HARD BUILDABLE-AREA CONSTRAINT, not decoration — the " +
    "width AND the recorded exhibit reference must reach the user, never just a line on the " +
    "map. TRAP (b): layers 0 and 5 of this service are named '…-OLD', and a sibling service " +
    "Easement_Current_updated/MapServer exists on the same host; 109 (+107) are the live-" +
    "confirmed current layers as of lastVerified. Screening only — the recorded instrument governs.",
  },
  bkddEasements107: {
  notes:
    "The companion 'BKDD Easements Current' layer to 109 — the district publishes the set " +
    "across both. Queried together by the drainage-context easement screen so a parcel " +
    "touching only one of the two still reports its easement.",
  },
  bkddSubwatersheds: {
  notes:
    "The district's own sub-watershed delineation — the BKDD analogue of HCFCD's watershed " +
    "polygons; names the basin a site drains to (e.g. 'Willow Fork').",
  },
  bkddFloodplainBfe: {
  notes:
    "District-published BFE lines (a FEMA DFIRM republication: `elev` ft, `v_datum` NAVD88, " +
    "`dfirm_id` the FIRM study). Rendered only; NOT wired into any WSE provider — see the field " +
    "note above for why the datum question is settled for this layer but not for BKDD's forms.",
  },
  bkddOutfalls: {
  notes: "Permitted stormwater outfall points published by the district. Screening only.",
  },
  bkddBoundary: {
  notes:
    "The district's OWN boundary publication — the point-in-district test that picks which " +
    "local drainage authority governs a site (live n=1 at Tsakiris 2026-07-29). Distinct from " +
    "the `bkdd` row above, which is Waller County's AGOL republication of the same district " +
    "(kept as the detention-tier membership source it already feeds). TRAP (a): 121 in THIS " +
    "service is a MUD boundary, not All Streams.",
  },
  bkddDmpFloodplain: {
  notes:
    "ADVISORY MODEL RESULTS, never regulatory: an Atlas-14 master-plan floodplain is not the " +
    "effective FIRM SFHA and must never be styled like one. Live 2026-07-29: n=0 at Tsakiris — " +
    "CORRECT (outside the study area), which is exactly why this row is studyArea-gated. " +
    "Companion layers in the same service: 20 Harvey floodplain, 17 10-yr, 5 Conveyance " +
    "Channel, 6 Proposed Channel Improvements, 4/10 Proposed Detention, 27 LiDAR.",
  },
  bkddDmpImprovements: {
  notes:
    "PROPOSED (unbuilt) district improvements — a planning intent, never an existing facility " +
    "and never a regulatory line. studyArea-gated like the floodplain row above.",
  },
  nhdHydro: {
  notes:
    "National hydrography INVENTORY — screening only, never a regulatory floodplain nor an " +
    "engineered channel capacity. ftype decodes to plain English via NHD_FTYPE " +
    "(site-planner/lib/nhdFlowline.js). Tier-3 fallback in the Flood & drainage group: it " +
    "answers 'is there a channel at this site at all?' where no district GIS exists.",
  },
  nhdHydroWaterbody: {
  notes:
    "The waterbody companion to nhdHydro — screening inventory only. Sibling large-scale " +
    "layers in the same service: 9 Area (wide-channel polygons), 2 Line. USGS renumbers NHD " +
    "sublayers occasionally (the FEMA-NFHL caveat class) — re-read /layers on any " +
    "lastVerified refresh and check the '- Large Scale' suffix, not just the index.",
  },
  cityCo: {
  notes:
    "The Colorado counterpart of the `city` row (TxGIO). Inside a polygon = inside a municipality; " +
    "outside = unincorporated county. A boundary means the municipality HAS JURISDICTION — never " +
    "proof it serves or will connect utilities.",
  },
  countyGa: {
  notes:
    "The Georgia counterpart of `county` / `countyCo`. DCA statewide counties (159, TIGER-derived). A point in NO polygon is " +
    "not in Georgia (the routing envelope also holds SC/AL/FL/NC/TN ground) — point-in-polygon decides, never the envelope.",
  },
  cityGa: {
  notes:
    "The Georgia counterpart of `city`. DCA municipal limits (538). Georgia has NO ETJ: outside a city's limits the county " +
    "governs. Consolidated governments publish under their consolidated names (Athens-Clarke County, Augusta-Richmond " +
    "County, Macon-Bibb County; Columbus is plain 'Columbus'). A boundary means the city HAS JURISDICTION — never proof it serves utilities.",
  },
  countyTn: {
  notes:
    "The Tennessee counterpart of `county` / `countyGa`. State of Tennessee (STS) statewide counties (95, TIGER attributes). A point " +
    "in NO polygon is not in Tennessee (the routing box also holds KY/VA/NC/GA/AL/MS/AR/MO ground) — point-in-polygon decides.",
  },
  cityTn: {
  notes:
    "The Tennessee counterpart of `city`. State of Tennessee (STS) city limits: 345 polygons, NAME only, edited 2026-03-18 — an " +
    "annexation after that date is not in it. Tennessee has NO ETJ: outside a city's limits the county governs. Nashville is the " +
    "Davidson 'balance' (the satellite cities are separate polygons); Lynchburg (Moore) and Hartsville (Trousdale) are the other two " +
    "consolidated governments. A city that crosses a county line is ONE polygon — the county always comes from `countyTn`. A boundary " +
    "means the city HAS JURISDICTION — never proof it serves utilities.",
  },
  roadTn: {
  notes:
    "The Tennessee counterpart of `road`. TDOT's Road Segment inventory (updated monthly): GOVT_CTRL says who owns/maintains each " +
    "segment (State / County / Municipal Highway Agency …). Local-road coverage is TDOT's — an honest 'Unknown' beats a wrong guess.",
  },
  drycleanersTn: {
  notes:
    "TDEC Division of Remediation's Drycleaner Environmental Response Program (DCERP): every drycleaner registered since 1996 (pick-up-only " +
    "shops are not on it), edited 2026-02-26. COMMENTS says whether TDEC has worked a release there (\"DCERP Response Site\") or only holds the " +
    "registration. A Phase I ESA flag — solvent (PCE) releases are the classic drycleaner contamination — never a finding about a neighbour.",
  },
  ms4Tn: {
  notes:
    "TDEC DWR's MS4 NPDES permit areas (88): the cities and counties whose own stormwater, post-construction and stream-buffer rules apply " +
    "ON TOP of the state's Construction General Permit. Inside an area, ask the permittee for its design manual; outside, the state CGP governs alone.",
  },
  wqaTn: {
  notes:
    "TDEC DWR 2026 Water Quality Assessment, stream assessment units (edited 2026-08-13). The spatial companion of the EPA-approved Tennessee " +
    "2026 List of Impaired and Threatened Streams; the cause of an impairment is in TDEC's Potential Sources table, not on the line.",
  },
  pwsTn: {
  notes:
    "TDEC DWR public water system service areas (447; edited 2024-10-01): the permitted system whose declared territory holds the point (PWSID, " +
    "owner type, population served, link to its Drinking Water Watch page). A territory, NOT proof of a main at the property line.",
  },
  snaTn: {
  notes:
    "TDEC Division of Natural Areas — State Natural Areas designated under the Natural Areas Preservation Act of 1971 (93; edited 2026-10-13). " +
    "A designated area is a hard constraint on the land itself; the cedar-glade areas around Christiana/Murfreesboro host federally listed plants.",
  },
  scenicTn: {
  notes:
    "TDEC Division of Natural Areas — State Scenic Rivers (Tennessee Scenic Rivers Act of 1968; 25 corridor polygons, edited 2023-09-13) with the " +
    "Act's river class. The corridor is a planning designation; the Act's management plan for the river governs what is allowed inside it.",
  },
  nrhpTn: {
  notes:
    "The Tennessee reading of the NPS National Register (Esri Federal Data copy; one point per listing — a district is one point, not its boundary). " +
    "The Tennessee Historical Commission's own inventory of recorded-but-unlisted sites is not public GIS, so an empty map is never proof of none.",
  },
  critHabitatTn: {
  notes:
    "USFWS final critical habitat read at Tennessee sites (mussels and fish in the Stones, Clinch, Holston and Duck systems; plants on the cedar glades). " +
    "It binds FEDERAL actions, not private land directly — but a Corps wetlands/stream permit is a federal action. USFWS IPaC is the authoritative species list.",
  },
  cemeteriesTn: {
  notes:
    "USGS GNIS recorded cemeteries read at Tennessee sites — INCOMPLETE by construction: an unrecorded family burial ground is not on it, so an empty " +
    "map is never proof of none. Tennessee law protects every known burial site; have the property surveyed and ask the county.",
  },
  dorSitesTn: {
  notes:
    "TDEC Division of Remediation's register of sites in a remediation program (825 OPEN sites): voluntary cleanup, State Superfund (state-funded or liable-party-funded), " +
    "EPA NPL and non-NPL, Department of Defense, pre-remedial evaluation and the drycleaner program. The register was last edited 2024-06-25, so a site opened since is " +
    "not on it. A flag for a Phase I ESA — pull TDEC's file — never a finding about a neighbour, and a missing site is not proof of none.",
  },
  landfillsTn: {
  notes:
    "TDEC's permitted Tennessee landfills (111 operating facilities, Class I–IV by the kind of waste accepted) with the TDEC site id, county and status. " +
    "A landfill beside the site is a flag (gas, leachate, truck traffic, a closed-cell buffer) — ask TDEC's Division of Solid & Hazardous Waste Management. " +
    "Closed and unpermitted dumps are NOT on it, so an empty map is never proof of none.",
  },
  thcSitesTn: {
  notes:
    "The Tennessee Historical Commission's recorded historic-sites survey (186,319 points): buildings and sites surveyed over decades, most of them NOT on the " +
    "National Register. The service says the paper-to-digital conversion is in progress, so the inventory is partial statewide — an empty map is never proof of " +
    "none. A flag to check with the Commission (Section 106 review applies where a federal permit is involved).",
  },
  nrhpBoundsTn: {
  notes:
    "National Register of Historic Places boundaries for Tennessee from the State Historic Preservation Office (2,047 polygons): the footprint of a listed " +
    "property or district, where the NPS point layer gives one point. Fixed-width padded text from the source is trimmed in the card.",
  },
  hsiGa: {
  notes:
    "Georgia EPD Hazardous Site Inventory (HSI) — sites with a release of a regulated substance above the reportable " +
    "quantity, Class and listing date per site. EPD publishes each site's own lat/long, so these are points, not a " +
    "geocode. A Phase I ESA PRE-SCREEN: a site on the list is a flag to pull the file, never a verdict on a neighbour.",
  },
  ustGa: {
  notes:
    "Georgia EPD's REGISTER of underground storage tank facilities (name, address, facility type, status). It is not a " +
    "release list: leak, corrective-action and closure status are not in the layer (edited 2022-10-17), so a facility on it " +
    "is a flag to pull EPD's UST Management Program file, never a finding of contamination.",
  },
  msDeqUst: {
  notes:
    "MDEQ's own MUSTER repository of UST facilities (11,913 statewide, open + closed). RELEASE_STATUS 'Open Release' marks a tank site with an unresolved release; the register does not say how much or where on the lot.",
  },
  msDeqGard: {
  notes:
    "MDEQ's uncontrolled-sites / CERCLA list (2,280 sites): state and federal status per site, program (brownfield, voluntary evaluation), main contaminant. Status codes are MDEQ's as published.",
  },
  msDeqLandfills: {
  notes:
    "905 permitted solid-waste facilities incl. closed and inactive: municipal landfills, industrial/special-waste landfills, rubbish sites, tire sites. Point per facility, not the waste footprint.",
  },
  msDeqSpa: {
  notes:
    "Delineated protection areas around public water-supply sources (1,243). Polygons carry only the public water system ID.",
  },
  msDeqMines: {
  notes:
    "MDEQ surface-mining permit boundaries (1,106). Includes released permits; the polygons carry the permit number and acres only.",
  },
  msDeqOgFields: {
  notes:
    "Generalized outlines of Mississippi's oil and gas fields (1,175). A producing-area outline, not a surface restriction.",
  },
  msOgbWells: {
  notes:
    "25,200 Board-regulated wells with type and status descriptions (producing, injection, plugged, orphaned…). The Board's own Data Explorer is not an open service; MARIS is the state clearinghouse copy.",
  },
  msNrcsEasements: {
  notes:
    "698 NRCS easement polygons (wetland reserve and similar). Boundaries are NRCS's aggregate and approximate.",
  },
  msDams: {
  notes:
    "6,870 state-inventoried dams with hazard class (High / Significant / Low), height, condition, and links to emergency action plans and inspection reports where MDEQ posts them.",
  },
  msDamInundation: {
  notes:
    "322 modeled dam-failure inundation areas. Only dams MDEQ has studied have one; a dam with no polygon is unstudied, not safe.",
  },
  ms303d: {
  notes:
    "233 impaired stream reaches with pollutant and basin. The four impaired lakes (polygon layer) are not included.",
  },
  msCounty: {
  notes:
    "The 82 Mississippi counties.",
  },
  msCity: {
  notes:
    "300 incorporated places; each carries the year its boundary was last updated (Boundary_U), which varies by city.",
  },
  msBrownfields: {
  notes:
    "EPA's ACRES brownfield properties (683 in Mississippi; layer refreshed 2026-10-21). Federal brownfield grant / cleanup properties — the state's own program sites are on the MDEQ contaminated-sites layer.",
  },
  msTribal: {
  notes:
    "BIA land area representations (boundaries of federally recognized reservations and trust lands). A representation, not a survey; the Choctaw LAR is one multi-part feature.",
  },
  msNrhp: {
  notes:
    "NPS National Register listings (1,100 in Mississippi), one point per listing. Mississippi's own HRI (MDAH) is not an open service; recorded-but-unlisted sites are not here.",
  },
  msCemeteries: {
  notes:
    "USGS GNIS cemeteries (National Map structures). Recorded cemeteries only: an unrecorded family burial ground is not on the layer, so an empty map is never proof of none.",
  },
  msCritHabitat: {
  notes:
    "USFWS final critical habitat for listed species in Mississippi (gopher frog, pearl darter, black pinesnake, sandhill crane, mussels…).",
  },
  msDesotoDrainage: {
  notes:
    "The county's drainage districts (6).",
  },
  msDesotoLevee: {
  notes:
    "The part of the Yazoo–Mississippi Delta Levee District in DeSoto County.",
  },
  msDesotoLomr: {
  notes:
    "FEMA Letters of Map Revision the county has mapped (7), with the FEMA case number and links.",
  },
  msDesotoLoma: {
  notes:
    "FEMA Letters of Map Amendment (655): a lot FEMA has removed from the mapped floodplain.",
  },
  msDesotoCemeteries: {
  notes:
    "166 cemeteries the county has located; 'Confirmed' says whether the location was field-verified.",
  },
  troutGa: {
  notes:
    "Georgia DNR trout streams (layer 1 `Trout_Stream`). The designated-trout-water lines the 50-ft buffer keys off; " +
    "EPD's rule on designated trout waters is the legal authority — DNR's mapping is the screening copy of it.",
  },
  mngwpd: {
  notes:
    "ARC's Metropolitan North Georgia Water Planning District outline. Inside it the District's model stream-buffer " +
    "ordinance (50 ft undisturbed + 25 ft impervious setback) is the typical local requirement — the county's own " +
    "adopted ordinance governs; confirm with the county. Point-in-polygon decides membership, never a county list.",
  },
  critHabitat: {
  notes:
    "USFWS final critical habitat polygons (ESA §7). Critical habitat binds FEDERAL actions, not private land directly — " +
    "but a Corps §404 permit is a federal action. Screening only; USFWS IPaC is the authoritative species list.",
  },
  gopherTortoiseGa: {
  notes:
    "Georgia DNR suitable-soils model for gopher tortoise (SSURGO map units scored into Tiers 1–3). A MODELED habitat " +
    "screen — not a survey and not an occurrence record. The gopher tortoise is a state-protected species in Georgia, " +
    "so a tortoise survey is the only real check.",
  },
  nrhp: {
  notes:
    "National Park Service National Register of Historic Places points (Esri Federal Data republication; the NPS server " +
    "itself was not reachable from the build sandbox). One point per listing, a district is not drawn as a boundary. " +
    "Georgia's own GNAHRGIS (SHPO) is login-only and is NOT used.",
  },
  cemeteries:
    {
    notes:
      "USGS GNIS cemeteries. INCOMPLETE: recorded cemeteries only — unrecorded family burial grounds are not on this " +
      "layer, so an empty result is never proof of none. A burial ground on the site is a hard constraint under Georgia " +
      "law, so the county and a survey are the real check.",
    },
  gaRecharge: {
  notes:
    "Georgia Geologic Survey Hydrologic Atlas 18 (1989), 'Most Significant Ground-Water Recharge Areas of Georgia', as EPD republishes it. Rule 391-3-16-.02 defines a significant recharge area BY this map; local governments adopt the protective ordinance, so the county's own recharge-area overlay governs. A modeled 1989 map: screening, not a site hydrogeology.",
  },
  gaPollutionSusc: {
  notes:
    "Hydrologic Atlas 20 (1992) DRASTIC pollution-susceptibility classes. Rule 391-3-16-.02 uses HIGH / AVERAGE / LOW only INSIDE a significant recharge area to scale its standards; outside one the class carries no state requirement. WATER polygons are withheld from the layer.",
  },
  gaProtectedRiver: {
  notes:
    "DCA's compiled protected-river lines (perennial streams averaging 400 cfs or more per USGS; O.C.G.A. 12-2-8, Rule 391-3-16-.04). The rule's corridor is 100 ft on both sides, measured horizontally from the uppermost part of the river bank. DCA's lines are a planning map, not a survey, and run through two reaches the rule EXCLUDES (the Chattahoochee under the Metropolitan River Protection Act; the tidal reaches under the Coastal Marshlands Protection Act). The Stream Buffers band is drawn from the centreline, so the true corridor starts at the top of the bank and the drawn band understates it.",
  },
  gaProtectedMountain: {
  notes:
    "DCA's analysis of land at or above 2,200 ft with 25% or steeper slope over at least 500 ft horizontally (O.C.G.A. 12-2-8 definition; Rule 391-3-16-.05). North Georgia only. Local governments apply the mountain-protection standards; the county's ordinance governs.",
  },
  gaCarbonate: {
  notes:
    "USGS SGMC generalised lithology 'Sedimentary, carbonate' for Georgia (limestone / dolomite at the surface). A proxy for karst-prone ground, NOT a sinkhole map: Georgia publishes no statewide sinkhole inventory. Mapped at about 1:500,000, and coastal-plain limestone buried under younger sediment is not shown — absence is no all-clear. Confirm with a geotechnical boring.",
  },
  gaSolidWaste: {
  notes:
    "EPD's solid-waste facility register: landfills (MSW, C&D, inert, industrial), transfer stations, composting, thermal, material recovery and others, each with permit number and operating status (Operating, Closed, In-Closure, Permit Applied For, etc.). Points are EPD's own coordinates.",
  },
  gaBrownfields: {
  notes:
    "EPD Brownfield Program properties (Georgia Hazardous Site Reuse and Redevelopment Act): points with the Limitation-of-Liability issue date, risk-reduction standard and acreage. Edited 2022-05-16 — newer closeouts are not in this copy.",
  },
  gaConservation: {
  notes:
    "DNR WRD's Georgia Conservation Lands (2023): fee-owned public lands, conservation easements (holder named) and covenants. An easement on a parcel binds the land. The polygons are DNR's aggregation of many holders' data; the recorded easement on the title commitment governs.",
  },
  gaDams: {
  notes:
    "EPD Safe Dams Program Class I and II dams (Class I: probable loss of life on failure; Class II: significant economic loss), republished by GEMA from EPD's 22 Nov 2019 file. Class III dams, and any dam built since, are not in it. A dam upstream of a site is a flood-risk flag, not a floodplain.",
  },
  gaImpaired: {
  notes:
    "EPD's 2024 305(b)/303(d) List of Waters, stream layer: reaches assessed 'Not Supporting' their designated use (Categories 4a/4b/4c/5). A listing is a water-quality classification of the reach, not a buffer. Updated every two years — a reach can be delisted or newly listed.",
  },
  gaOpportunityZones: {
  notes:
    "DCA's layer of Georgia's Qualified Opportunity Zone census tracts (IRC 1400Z-1, 2017 designation). Tract-level, federal designation; the investment rules are federal.",
  },
  gaJobTaxCredit: {
  notes:
    "DCA's 2026 county tiers for the Georgia job tax credit and related incentives ('Bottom 40' = the 40 lowest-ranked, least developed counties, then Tier 1 to Tier 4 = the most developed). The tier moves each year, and the credit per job depends on the tier and on the project; DCA's own list governs.",
  },
  gaMrpaCorridor: {
  notes:
    "Metropolitan River Protection Act (O.C.G.A. 12-5-440 et seq.) corridor, 2,000 ft either side of the Chattahoochee from Buford Dam to the downstream limit of Fulton/Douglas counties. ARC reviews every land-disturbing proposal inside it for consistency with the Chattahoochee Corridor Plan; the local government issues the permit. Published by ARC for the District.",
  },
  gaMrpaVegBuffer: {
  notes:
    "The corridor plan's 50-ft natural (undisturbed) vegetative buffer along the river and its impoundments, as ARC publishes it. Measured from the river bank; a survey governs.",
  },
  gaMrpaImpBuffer: {
  notes:
    "The corridor plan's 150-ft setback for structures and impervious surfaces from the river, as ARC publishes it. Measured from the river bank; a survey governs.",
  },
  gaMrpaTributaryBuffer: {
  notes:
    "The corridor plan's 35-ft undisturbed buffer along tributary streams inside the 2,000-ft corridor, as ARC publishes it.",
  },
  gaSwsw: {
  notes:
    "The small water supply watersheds (<100 sq mi upstream of a public intake or non-federal supply reservoir) of the 15-county Metropolitan North Georgia Water Planning District, delineated by the District for Rule 391-3-16-.01(7): 50-ft undisturbed buffer and 75-ft impervious setback outside the 7-mile reach. Only the District's counties are mapped here; elsewhere in Georgia a local government delineates its own.",
  },
  gaSwswProtected: {
  notes:
    "The 7-mile-upstream 'protected' portion of each small water supply watershed in the Metropolitan North Georgia Water Planning District, where the stricter 100-ft undisturbed buffer and 150-ft impervious setback apply (the District's ProtectedStreamBuffers description). District only.",
  },
  gaSpaldingZoning: {
  notes:
    "Spalding County's own zoning polygons: the unincorporated county and the town of Orchard Hill (the City of Griffin zones itself and is not in the layer; confirm any other city with the county). The county's description field disagrees with itself for several codes, so Planyr shows the zone CODE only; the Spalding County zoning ordinance defines each district. Edited 2025-08-11.",
  },
  gaRoadOwnership: {
  notes:
    "GDOT's own road-ownership layer (as of August 2022), published on the Georgia GIS Data Clearinghouse: State / County / City / Other owned. Ownership is who maintains and permits access to the road; a private or unlisted road reads 'Other'. Updated yearly by GDOT — a road built or transferred since is not in it. Entity codes are not shown (unreadable numbers).",
  },
  gaRareSpecies: {
  notes:
    "DNR Natural Heritage rare-species RECORDS, generalised to a quarter-quad cell (about 4 miles): the layer shows records with a federal status (Endangered / Threatened / Candidate) or state protection (Endangered / Threatened). A cell means 'recorded somewhere in this ~4-mile cell', never 'on the site', and an empty map is NOT an all-clear: unrecorded habitat is not on it. DNR's Natural Heritage review is the real check.",
  },
  gaMineral: {
  notes:
    "USGS MRDS / MAS-MILS mineral-resource records for Georgia (2005 digest): producers, past producers, plants, prospects and occurrences. A point per record with commodities; no boundary and no reclamation status. A past quarry or pit nearby is a voids / fill / blasting flag.",
  },
  gaBartowZoning: {
  notes:
    "Bartow County's zoning district polygons, as the county publishes them (county GIS server; the point-query endpoint errors intermittently, the envelope query the map uses does not). Cities appear as 'Incorporated' and are zoned by the city, not shown here. REZONING is the county's case reference; ZONINGTEXT is its free-text note (mostly ordinance ids). Both are shown as published.",
  },
  gaBartowWater: {
  notes:
    "Bartow County Water Department's water pipes (county GIS server; read through the planyr.io relay). Size and material are the STRING fields SIZE_D / MAT_D — the numeric DIAMETER / MATERIAL columns are empty on every row. County department only: Cartersville and Adairsville run their own systems and publish no GIS. The envelope query the map uses answers; the point-query endpoint errors intermittently.",
  },
  gaBartowSewer: {
  notes:
    "Bartow County Water Department's sanitary sewer pipes (county GIS server; read through the planyr.io relay): FORCEMAIN = Y marks a pressure main. County department only — the cities run their own systems.",
  },
  gaAllatoonaLake: {
  notes:
    "USACE Mobile District Shoreline Management Program lake boundaries; the row keeps Allatoona Lake (RPSUID 167791). The service describes the polygons as the NORMAL POOL water level — the water, not the Corps' fee-owned shore land (that is the allocation-areas layer). No flowage-easement layer is published; flowage easements are found on the title.",
  },
  gaAllatoonaShoreline: {
  notes:
    "USACE Allatoona Lake shoreline allocation areas (limited development · prohibited access · protected · public recreation · special use · to be determined) — the Corps-managed shore land and the use class the Shoreline Management Plan gives it. The service holds other Corps projects too; the row keeps Allatoona (RPSUID 167791).",
  },
  countyCa: {
  notes:
    "The California counterpart of `county` / `countyCo` / `countyGa`. CDT State Geoportal counties (58, one row per county). A point in NO " +
    "polygon is not in California (the routing envelope also holds NV/OR/AZ/Baja ground) — point-in-polygon decides, never the envelope.",
  },
  cityCa: {
  notes:
    "The California counterpart of `city`. CDT State Geoportal city boundaries (482 incorporated cities, land rows only). California cities " +
    "have NO ETJ: outside a city's limits the county governs. San Francisco is the one consolidated city-county. Spheres of influence " +
    "(LAFCO) are planning boundaries, not jurisdiction, and are deliberately not carried. A boundary means the city HAS JURISDICTION — " +
    "never proof it serves or will connect utilities.",
  },
  countyNj: {
  notes:
    "The New Jersey counterpart of `county` / `countyCa`. NJOGIS County Boundaries of NJ (hosted 3857; 21 counties). A point in NO polygon " +
    "is not in New Jersey (the routing outline also holds PA / DE / NY slivers across the rivers) — point-in-polygon decides, never the outline.",
  },
  cityNj: {
  notes:
    "The New Jersey counterpart of `city`. NJOGIS Municipal Boundaries of NJ (hosted 3857; 564 municipalities — city, borough, township, town, " +
    "village — tiling the WHOLE state: there is no unincorporated land and no ETJ). The municipality, not the county, is the zoning and " +
    "site-plan authority. A boundary means the municipality HAS JURISDICTION — never proof it serves or will connect utilities.",
  },
  countyNy: {
  notes:
    "The New York counterpart of `county` / `countyCa`. NYS ITS Geospatial Services 'NYS Civil Boundaries' Counties (62, running out over water to " +
    "the state line; the five NYC boroughs are each a county). A point in NO polygon is not in New York — point-in-polygon decides.",
  },
  cityNy: {
  notes:
    "NYS Civil Boundaries Cities (62; New York City is ONE polygon spanning its five counties). A New York city has no reach beyond its limits.",
  },
  townNy: {
  notes:
    "NYS Civil Boundaries Towns (933; includes the Town of Palm Tree). Towns tile all land outside the 62 cities; a village sits INSIDE a town and " +
    "a few villages straddle two. Outside a village the town (or city) approves zoning and site plans. A hamlet (Levittown, Brentwood…) is " +
    "a place name, not a government — it reads as its town.",
  },
  villageNy: {
  notes:
    "NYS Civil Boundaries Villages (532). A village's own board approves zoning and site plans for land inside it, over the town that holds it.",
  },
  consUs: {
  notes:
    "U.S. Census TIGERweb CONSOLIDATED cities (a city and its county governed as one: Indianapolis, Louisville/Jefferson County). Layer 4 holds only the 'balance' (fictitious) or " +
    "a nonfunctioning city for these, so this row is what names them. Active governments only (FUNCSTAT A/B/C/E).",
  },
  countyUs: {
  notes:
    "The national fallback county layer (U.S. Census TIGERweb) for every state with no state layer of its own wired. The state is decided by Planyr's own state boundaries, " +
    "never by this layer's box. Names are the bare BASENAME ('Orange'); a parish or borough still reads as the Census names it.",
  },
  cityUs: {
  notes:
    "U.S. Census TIGERweb INCORPORATED places for states with no state layer wired. Census-designated places (unincorporated communities) are not in this layer, and a " +
    "place whose FUNCSTAT is not an active government (A/B/C/E) is withheld. Names carry their legal type so a village and a town of one name stay distinct.",
  },
  cityTxFallback: {
  notes:
    "Asked ONLY when the TxGIO `city` row fails. U.S. Census TIGERweb Incorporated Places for Texas. It does NOT declare fullPurposeOnly: in Texas it carries Baytown's limited-purpose " +
    "annexation as 'Baytown city', so it declares mayIncludeLimitedPurpose and a city's own layer (Baytown, Fort Bend, Waller) always outranks it. The Census can lag a recent annexation.",
  },
  townUs: {
  notes:
    "U.S. Census TIGERweb county subdivisions that GOVERN (townships, towns, boroughs): FUNCSTAT A/B/C/E only. Statistical divisions (S, e.g. Florida's CCDs), " +
    "fictitious ones that sit under a place (F) and nonfunctioning ones (N) are withheld. A city outranks the township that holds the whole site (#38).",
  },
  countyOh: {
  notes:
    "The Ohio counterpart of `county` / `countyNj`. The State of Ohio's County Boundaries (land only; 88 counties). A point in NO polygon is not in Ohio " +
    "(the routing box also holds KY / IN / WV / PA / MI) — point-in-polygon decides, never the box.",
  },
  cityOh: {
  notes:
    "The State of Ohio's Municipal Boundaries (cities AND villages — the layer does not say which, so a name prints bare). Ohio has no ETJ; a city has no " +
    "reach beyond its limits, and land in none of them is governed by its township.",
  },
  townshipOh: {
  notes:
    "The State of Ohio's Township Boundaries. A township governs the land outside every municipality (zoning) with the county. Not a city: it prints " +
    "as '<Name> Township' and never takes a city colour.",
  },
  isdCo: {
  notes:
    "The Colorado counterpart of the `isd` row (TEA). A TAXING / attendance boundary, not a " +
    "service network — the same caveat as Texas.",
  },
  waterDistrictCo: {
  notes:
    "Colorado Title 32 water and/or sanitation special districts. The nearest Colorado analogue " +
    "to the Texas CCN rows, but weaker: it is a district BOUNDARY, not a certificated monopoly, " +
    "and a city-served site sits in none. Screening only — confirm with the provider.",
  },
  metroDistrictCo: {
  notes:
    "Colorado Title 32 metropolitan districts (the MUD analogue): infrastructure financing " +
    "districts that levy a mill against property inside them. A boundary, not proof of service. " +
    "Absence is normal and is NOT an all-clear on district debt — confirm against the title " +
    "commitment and the county assessor's mill levy sheet.",
  },
  roadCo: {
  notes:
    "CDOT on-system state highway routes. A hit means CDOT is the access-permitting authority; " +
    "NO hit means the frontage is a city or county road, NOT that there is no road. Never read " +
    "an empty answer as 'unmaintained'.",
  },
  ntaNationalNetwork: {
  notes:
    "FHWA's STAA National Network from the USDOT BTS National Transportation Atlas: the routes a 53-ft trailer may use. " +
    "The layer also holds NN = 0 segments (listed, but not on the network), so every read filters NN = 1. Data year " +
    "2018 (layer edited 2023-04-03). A federal reference, not a state permit status. AADT_COM / AADT_SINGL are truck counts.",
  },
  hpmsAadt: {
  notes:
    "FHWA HPMS 2022 traffic (AADT) and functional class on the National Highway System only (the service is a view " +
    "with NHS > 0). A road off the NHS has no line — a coverage gap, not low traffic. Some NHS segments carry no AADT.",
  },
  aadtCo: {
  notes:
    "CDOT AADT count stations, state highway system only. The nearest counted road's volume is " +
    "an access / visibility proxy. AADTTRUCKS gives the truck share directly. A site off the " +
    "state system has no nearby station — that is a data gap, not a low-traffic finding.",
  },
  cdpheCleanups: {
  notes:
    "CDPHE Voluntary Cleanup & Redevelopment Program sites. A Phase I ESA PRE-SCREEN — a Phase I " +
    "ESA and a CDPHE records review are the authoritative checks. Does NOT include petroleum " +
    "storage-tank releases (Division of Oil & Public Safety — not wired; see the note above).",
  },
  cdpheSuperfund: {
  notes:
    "CDPHE Superfund site BOUNDARIES (polygons — so a parcel can be tested for being inside one, " +
    "which the national EPA point layer cannot answer). A Phase I ESA PRE-SCREEN.",
  },
  cdpheBrownfields: {
  notes:
    "CDPHE brownfield properties — a known or perceived contamination constraint on redevelopment, " +
    "and often a grant/incentive opportunity. Screening only.",
  },
  mhfdBoundary: {
  notes:
    "The district's own boundary publication — a single polygon. Membership is what selects the " +
    "MHFD drainage regime (coloradoRegions.js). Additive to the county floodplain ordinance and " +
    "to the CWCB statewide floor; never a replacement for either.",
  },
  mhfdStreams: {
  notes:
    "MHFD's own drainageway centrelines — the Colorado analogue of the HCFCD channel row. " +
    "Screening adjacency, never a surveyed alignment or a conveyance capacity.",
  },
  mhfdWatersheds: {
  notes:
    "The district's own basin delineation — names the basin a site drains to. The MHFD analogue " +
    "of the HCFCD watershed polygons and of BKDD's sub-watersheds.",
  },
  mhfdChannels: {
  notes:
    "The district's built channel inventory, carrying owner / maintainer / jurisdiction per reach. " +
    "Screening only — the reviewing authority and a survey govern.",
  },
  mhfdOutfalls: {
  notes:
    "Existing storm outfall structures — the nearest one is where a site's release would " +
    "realistically tie in. The Colorado counterpart of the BKDD outfall row. Screening only.",
  },
  ecmcWells: {
  notes:
    "ECMC's own statewide well register (API spots) \u2014 NOT a county clip. Status is ECMC's two-letter code (PR producing, SI shut-in, TA temporarily abandoned, PA plugged and abandoned\u2026). A well record is a surface point, not the extent of its pad or flowlines.",
  },
  ecmcFlowlines: {
  notes:
    "Operator-submitted flowline registrations (Forms 12 / 44) \u2014 off-location flowlines, produced-water and crude transfer lines. Not every pipe is here (on-location lines and FERC/PHMSA gathering lines are not), so an empty map is never proof of none.",
  },
  ecmcLocations: {
  notes:
    "The surveyed footprint of each permitted oil-and-gas location (the pad, Form 2A), with ECMC's status. The footprint is what ECMC's setback rules are measured from.",
  },
  ecmcFacilities: {
  notes:
    "Tank batteries, compressor stations, gas plants, injection and disposal facilities, land-application sites registered with ECMC.",
  },
  cdpheRcraCa: {
  notes:
    "CDPHE's own tracking of RCRA corrective-action facilities: groundwater impact, off-site impact and plume length where known. A Phase I ESA pre-screen, not a clearance.",
  },
  cdpheInstControls: {
  notes:
    "Completed institutional controls (environmental covenants / notices of environmental use restrictions) filed with the county clerk \u2014 land-use restrictions that run with the land.",
  },
  cdpheClosedLandfills: {
  notes:
    "CDPHE's inventory of closed landfills; a flagged 'known or suspect release' is CDPHE's, not Planyr's.",
  },
  cdpheSolidWaste: {
  notes:
    "CDPHE Solid Waste Information System facilities: landfills, transfer stations, compost, recycling, asbestos, medical waste, impoundments.",
  },
  drmsUndermined: {
  notes:
    "DRMS Mine Subsidence Protection Program undermined areas with a 100 ft buffer (2023 statewide update). Hazard RATINGS exist only for parts of the Boulder\u2013Weld and Colorado Springs districts and are not on this row.",
  },
  cpwPrairieDog: {
  notes:
    "CPW's modelled probability (H / M / L) that black-tailed prairie dog colonies occur \u2014 a habitat screen, not a colony survey. Colonies drive burrowing-owl and black-footed-ferret survey requirements.",
  },
  cpwEagleNests: {
  notes:
    "CPW nest-site areas (active, inactive, destroyed, unknown). Bald and golden eagles are federally protected (Bald and Golden Eagle Protection Act); CPW and USFWS set the buffers and seasonal limits, not Planyr.",
  },
  nrhpCo: {
  notes:
    "The NPS National Register point layer (the same service as the Georgia row), shown in Colorado. A listing is one point; a district is one point, not its boundary.",
  },
  critHabitatCo: {
  notes:
    "USFWS final critical habitat (the same service as the Georgia row), shown in Colorado. Sparse in Colorado by nature.",
  },
  enterpriseZonesCo: {
  notes:
    "OEDIT's 19 Colorado Enterprise Zones for 2026-2035; a zone qualifies investment for state income-tax credits under C.R.S. 39-30-101 et seq. Eligibility is the program's, not the map's.",
  },
  weldZoning: {
  notes:
    "Weld County's zoning for unincorporated ground; municipalities zone their own ground.",
  },
  weldGrowthBoundary: {
  notes:
    "Weld County's urban growth boundaries for Brighton, Erie, Greeley, Lochbuie and Pierce.",
  },
  weldIga: {
  notes:
    "Municipal intergovernmental-agreement areas around 21 Weld towns, with the county's 'buffered' flag.",
  },
  weldAirportOverlay: {
  notes:
    "The county's Greeley-Weld airport overlay district.",
  },
  weldOilGasAssessment: {
  notes:
    "Weld County's own oil-and-gas location assessment permits (WOGLA) \u2014 a LOCAL land-use permit, separate from ECMC's well and location registers.",
  },
  weldRoadRow: {
  notes:
    "Weld County road right-of-way polygons with the status of how each was acquired and a width where recorded.",
  },
  adamsZoning: {
  notes:
    "Adams County's zoning districts; ground inside a city is labelled with the city's name, not a district.",
  },
  adamsAviation: {
  notes:
    "The county's aviation overlays: airport height, DIA 60 DNL noise, Front Range 60 DNL noise, airport influence zone.",
  },
  adamsLandfills: {
  notes:
    "The county's landfill and fill-site polygons: solid waste, inert fill, construction debris, sludge.",
  },
  auroraAirportNoise: {
  notes:
    "The city's published day-night-level contours and influence areas for Buckley SFB, Denver International, Centennial and Colorado Air and Space Port.",
  },
  auroraBuckleyApz: {
  notes:
    "Buckley Space Force Base clear zones and accident potential zones (APZ I / APZ II), north and south runway ends, as published by the city.",
  },
  auroraZoning: {
  notes:
    "Aurora's zoning districts as the city publishes them.",
  },
};

export function docsFor(key) {
  return SOURCE_DOCS[key] || {};
}
