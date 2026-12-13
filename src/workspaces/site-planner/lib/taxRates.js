/* taxRates.js — per-account taxing-unit rate table ("Taxing unit | Rate per $100" + Total).
 *
 * OWNER RULE: show the table only from a REAL per-account source (the CAD account's taxing
 * units + each unit's ADOPTED rate for a stated tax year). Partial unit lists understate the
 * total (a false number), so: complete per the source, or HIDDEN. Never a guess/average.
 *
 * FINDING (researched 2026-10-06 from the Claude Code sandbox) — written BEFORE the per-account API: Harris (B2158065) and
 *   Fort Bend (NEW-1, 2026-11-12) now render from /api/taxunits (see TAX_COVERAGE); the notes below are history for the rest.
 *   NO COUNTY WAS COVERED YET.
 *   Reachable: comptroller.texas.gov/taxes/property-tax/docs/<year>-{county,city,school-district,
 *   special-district}-rates-levies.xlsx (200; adopted rates BY UNIT NAME, not per account — already
 *   used by harrisTaxRates.js via /api/taxrates), and the ArcGIS Online parcel layers in counties.js.
 *   Blocked by egress policy (403 CONNECT): hcad.org, pdata/download.hcad.org, hctax.net,
 *   gis.hctx.net, fbcad.org, search.fbcad.org, mcad-tx.org — i.e. every CAD/tax-office site that
 *   publishes the account->unit legend and per-code rates.
 *   Per-account membership IS in three parcel services, as CAD unit CODES (complete per the CAD):
 *     Fort Bend  FBCAD_Public_Data  TAXUNITS  e.g. "D01,G01,M243,R50,S07,CAD"
 *     Galveston  GCAD parcels       ENTITIES   e.g. "C31, CAD, D02, GGA, J05, RFL, S18"
 *     Montgomery Tax_Parcel_view    taxingUnits e.g. "CAD,F06,GMO,HM1,JNH,MKM,SNC" (pYear reads 2027 — suspect)
 *   But a code is only a CAD-internal label. Nothing reachable maps code -> unit name -> adopted
 *   rate, and inferring it (D01 = "Drainage District 1"?) would be invention. So: hidden.
 *   Harris (HCAD GIS has no unit fields), Brazoria/Liberty/Austin (school/city/county fields exist
 *   but are null in sampled rows; no ESD/MUD/college), Chambers/Waller (service gave no fields /
 *   none known): incomplete or absent membership -> hidden.
 *   NOTE harrisTaxRates.js (existing ParcelTaxes panel) is a point-in-polygon estimate that states
 *   its own incompleteness; it is NOT a complete per-account list and is not used here.
 *
 * NEXT STEPS: Fort Bend / Galveston / Montgomery — from a network that can reach the CAD sites,
 *   download the entity legend (code, name) and the tax office's adopted-rate sheet, build
 *   lib/data/taxRates-<county>-<year>.json in the shape below, and register it in DATA_LOADERS.
 *   Harris — HCAD's yearly "Real_acct_owner"/jurisdiction code downloads (pdata.hcad.org) + the
 *   Harris County Tax Office rate sheet. Others — request the CAD's entity export.
 *
 * DATA FILE SHAPE: { county, year, source, sourceUrl, codeField,
 *   units: { "<CAD code>": { unit: "<name>", rate: <per $100> } } }
 * An account's codes come from parcel attrs[codeField] (comma separated). Any code missing from
 * `units` => the list is incomplete => null (hide).
 */
import { isTnTaxCounty, tnTaxTableFor } from "./tnTaxUnits.js";
import { millageTableFor } from "./georgiaMillage.js";
import bartowMillage from "./data/gaMillage-ga_bartow-2025.json";

export const r6 = (n) => Math.round(n * 1e6) / 1e6; // rates carry up to 6 decimals (0.004798) — 5 would corrupt the total

export const TAX_COVERAGE = {
  /* Tennessee (NEW-1/NEW-2, 2026-11-15): membership rides the county parcel layer's own attributes, so these two are
   * covered through lib/tnTaxUnits.js (a Tennessee lot never reaches the Texas paths below — owner constraint #3). */
  tn_rutherford: { covered: true, reason: "DistrictGroup (taxing district) + AccountType (class) on the county parcel layer; 2025 certified rates from the TN Comptroller Tax Aggregate Report. See lib/tnTaxUnits.js." },
  tn_davidson: { covered: true, reason: "TaxDist (USD / GSD / satellite city) on Metro's parcel layer; 2025 rates from the TN Comptroller. Berry Hill, improvement districts and unassigned lots stay hidden (no sourced levy). No class field, so no dollar estimate." },
  // `server: true` = rendered from /api/taxunits (taxUnitsClient.TAX_UNIT_COUNTIES), not from a static data file; `covered` stays the static-file flag.
  harris: { covered: false, server: true, reason: "Rendered from /api/taxunits: HCAD's own per-account unit list + adopted rates, from the precomputed Supabase index (B2158065). The static-file path here is unused for Harris." },
  fortbend: { covered: false, server: true, reason: "Rendered from /api/taxunits (NEW-1): membership = the FBCAD parcel layer's TAXUNITS codes; names + adopted rates = the Fort Bend County Tax Office rate portal, keyed by the same codes; the newest year in which every unit has a reported rate. An account with a unit the portal does not publish (e.g. M256, SM106) is incomplete and the table is hidden with the reason." },
  chambers: { covered: false, reason: "CCAD layer readable but carries no taxing-unit field; Location_Code (83 codes) has no published legend — hidden." },
  waller: { covered: false, reason: "No taxing-unit field in the wired source." },
  montgomery: { covered: false, reason: "Parcels carry taxingUnits codes but no reachable code legend/rates (mcad-tx.org blocked); layer's pYear reads 2027, so it needs a currency check." },
  brazoria: { covered: false, reason: "Only school/city/county fields (null in sampled rows); no ESD/MUD/college membership, so the list would be incomplete." },
  galveston: { covered: false, reason: "Parcels carry ENTITIES codes but no reachable code legend/rates." },
  liberty: { covered: false, reason: "Only school/city/county fields; incomplete membership." },
  austintx: { covered: false, reason: "Only school/city/county fields; incomplete membership." },
  /* NEW-1 (Bartow GA): the table is BUILT and tested (georgiaMillage.js + lib/data/gaMillage-ga_bartow-2025.json — mills on the
   * 40% assessed value, one Tax_District code → a list of levies) but the county stays HIDDEN until EVERY code's 2025 rates
   * are transcribed. Sourced for 2025: county incorporated / unincorporated, Bartow County Schools, Cartersville M&O + BID +
   * City Schools, Adairsville. NOT yet found: Emerson, Euharlee, Kingston, Taylorsville, White, the Cartersville parks bond,
   * Red Top Mtn CID — they are in GA DOR's 2025 millage PDF (dor.georgia.gov is blocked from the build sandbox; read it with
   * pdfplumber from a network that reaches it). District 12 (E Main Street TAD #1) also needs its base jurisdiction named.
   * Flip `covered` to true only when `pendingDistricts(bartowMillage)` is empty (test/georgiaMillage.test.js enforces it). */
  // Colorado (NEW-1, 2026-11-24): rendered by ParcelPage via lib/adamsCoTax.js — PIN → Property_Values (AREAID + MILLLEVY) → Tax_Districts authorities; shown only when they sum to the account's levy. `covered` stays the static-file flag.
  co_adams: { covered: false, server: true, reason: "Rendered from the county's own ArcGIS tables (lib/adamsCoTax.js): per-authority mill levies for the account's tax district, shown only when they add up exactly to the account's mill levy; otherwise hidden. Mills, primary levy only (the alternate levy's meaning is unconfirmed); no bill estimate." },
  /* DeSoto County MS (NEW-1, 2026-12-13): HIDDEN, nothing invented (owner constraint #4). The county layer (ms_desoto) carries a
   * Tax_District code on every lot, but the per-district levy list and the code legend ("1300", "7308" ...) were NOT reachable:
   * gis.desotocountyms.gov, desotocountyms.gov and inq.dsmgov.com are blocked from the build sandbox. The only sourced numbers
   * found (desotocounty.com/economic-development/taxes, rates effective 2025-10-01) are one all-in figure per city plus a county
   * AVERAGE across 80 taxing areas, which is not a district's levy list. To ship: read the Tax Collector / Board of Supervisors
   * millage schedule by district from a network that reaches desotocountyms.gov, build lib/data/msMillage-ms_desoto-<year>.json in
   * the georgiaMillage.js shape, add it to MILLAGE_DATA, and flip `covered` only when pendingDistricts() is empty. */
  ms_desoto: { covered: false, reason: "Every DeSoto lot carries a Tax_District code, but the county's per-district levy list and code legend are not yet sourced (only city-wide and county-average totals are published); hidden until each district's levies are transcribed from the county's own schedule." },
  ga_bartow: { covered: false, reason: "Bartow tax-district table built; 2025 millage not yet transcribed for Emerson, Euharlee, Kingston, Taylorsville, White, the Cartersville parks bond and Red Top Mtn CID (GA DOR 2025 digest PDF), and district 12's base jurisdiction is unnamed — hidden until complete." },
};

// Georgia counties whose table is a tax-DISTRICT code → levy list in MILLS (georgiaMillage.js), not the per-$100 CAD-unit shape.
export const MILLAGE_DATA = { ga_bartow: bartowMillage };

// county key -> () => import("./data/taxRates-<county>-<year>.json"). Empty until real data lands.
export const DATA_LOADERS = {};

const loaded = {};
export async function loadTaxTable(parcel, ctx = {}) {
  const county = ctx.county || parcel?.county || null;
  const ld = county && DATA_LOADERS[county];
  if (!ld) return null;
  if (!loaded[county]) loaded[county] = (await ld()).default;
  return taxTableFor(parcel, { county, data: loaded[county] });
}

/** Sync; `ctx.data` is a loaded data file. Null = hide. */
export function taxTableFor(parcel, ctx = {}) {
  const county = ctx.county || parcel?.county || null;
  if (isTnTaxCounty(county)) return tnTaxTableFor(parcel, county); // attribute-driven; never falls through to a Texas data file
  if (county && MILLAGE_DATA[county]) return millageTableFor(parcel, ctx.data || MILLAGE_DATA[county], { covered: ctx.covered ?? !!(TAX_COVERAGE[county] && TAX_COVERAGE[county].covered) });
  const data = ctx.data || loaded[county];
  if (!county || !data || !data.units || !data.codeField || !data.year || !data.source) return null;
  const raw = parcel?.attrs?.[data.codeField];
  if (raw == null || String(raw).trim() === "") return null;
  const codes = String(raw).split(",").map((c) => c.trim()).filter(Boolean);
  const rows = [];
  for (const c of codes) {
    if (c === "CAD") continue; // appraisal district itself levies nothing
    const u = data.units[c];
    if (!u || typeof u.rate !== "number" || !u.unit) return null; // incomplete list -> hide
    rows.push({ unit: u.unit, rate: u.rate });
  }
  if (!rows.length) return null;
  return { year: data.year, source: data.source, sourceUrl: data.sourceUrl || "", rows, total: r6(rows.reduce((s, r) => s + r.rate, 0)) };
}

export function taxTableForCombined(parcels, ctx = {}) {
  const tableOf = ctx.tableOf || ((p) => taxTableFor(p, ctx)); // B2158065: async per-account tables plug in here
  const per = (parcels || []).map((p) => { const t = tableOf(p); return { name: p?.label || p?.name || p?.acct || "Lot", t: t && t.held ? null : t }; }); // a PILOT-held lot has no total, so a combine that includes one hides
  if (!per.length || per.some((x) => !x.t || x.t.total == null)) return null; // a lot with no bill (a PILOT / IDB account) has no total, so a combine that includes one hides
  const totals = per.map((x) => x.t.total);
  const allShare = totals.every((t) => t === totals[0]);
  return { allShare, total: allShare ? totals[0] : null, perLot: per.map((x) => ({ name: x.name, total: x.t.total })) };
}
