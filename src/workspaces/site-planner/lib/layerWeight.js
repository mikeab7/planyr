/* NEW-4 — THE PLAN IS THE SUBJECT. EVERY GIS LAYER IS REFERENCE, AND REFERENCE RECEDES.
 *
 * The owner's report, verbatim: with ten layers on, "the site plan is buried… nothing recedes
 * and the plan the owner is designing is the least legible thing on his own screen." He named
 * the cause exactly: *they are all shouting at the same volume.*
 *
 * He was right, and it was measurable. Before this module the shipped default opacities were
 * 0.95 (faults, traffic counts, rail, airports, EPA cleanups, road authority), 0.9 (oil & gas
 * wells, LPST), 0.85 (county / city / ISD boundaries, NHD flowlines) — eighteen of twenty-two
 * layers inside a 0.10 band, chosen one at a time, months apart, each defensible alone. There
 * was no model, so there was nothing to be inconsistent WITH.
 *
 * This is that model, and it is deliberately about DECISION IMPACT rather than geometry. Role
 * (area / line / point) already decides ORDER — that is `mapStack.js`, and it is a different
 * question with a different answer. This decides VOLUME:
 *
 *   • CONSTRAINT — it can stop you building, or it takes land: floodplain, drainage easements,
 *     pipelines and their corridors, faults, wetlands. Loudest, because being unable to see one
 *     is the expensive mistake.
 *   • REFERENCE — a fact you look up when you want it: utilities, cleanups, wells, rail.
 *     Quieter than the plan by construction.
 *   • CONTEXT — orientation furniture: jurisdiction and district boundaries, traffic counts,
 *     airports, hydrography inventory. Quietest; it should read as a wash you can ignore.
 *
 * ⛔ THE CEILINGS ARE ENFORCED, NOT SUGGESTED. `hierarchyProblems` is a CI guard
 * (test/layerHierarchy.test.js) that fails the build when any layer's shipped default breaks
 * its tier's ceiling, or when a layer has no declared tier at all. A markdown rule would have
 * rotted the same way the first eighteen defaults did — one reasonable exception at a time.
 *
 * ⛔ THIS IS A DEFAULT, NEVER A CAP ON THE USER. Every row keeps its own opacity control
 * (B1206) and its own "Show above plan" lift (B1205); a user who turns a layer up to 100% gets
 * 100%. What the model owns is where things START, which is the only thing the owner was ever
 * complaining about — he never asked for a layer he had already turned up.
 *
 * Pure: no React, no Leaflet, no DOM.
 */

import { OK_LAYER_TIERS } from "./oklahomaStatic.js"; // NEW-1 (Oklahoma screening)

export const TIERS = ["constraint", "reference", "context"];

/* Opacity ceiling per tier. A layer may ship QUIETER than its ceiling (several do — a big
 * translucent wash like the FEMA zones or the MUD boundaries would be overbearing at its
 * ceiling); it may never ship LOUDER. */
export const TIER_MAX_OPACITY = { constraint: 1, reference: 1, context: 1 };
/* ⛔ SUPERSEDED 2026-10-29 (owner, B2507060, constraint #42): the opacity ceilings above used to be 0.85 / 0.55 / 0.4 ("reference recedes").
 * The owner reversed it — every layer now STARTS at 100% ("at lower defaults it isn't clear the layer is even there") — so the opacity
 * ceilings are all 1 and layers.js sets every row's default to 1. The tiers stay: they still govern STROKE WEIGHT below and the ordering
 * language elsewhere. Do not lower an opacity ceiling again without a new owner decision. */

/* Stroke-weight ceiling per tier, in the same units the layer configs use. The second half of
 * "shouting at the same volume": a 3 px reference centreline reads louder than a 1.5 px
 * constraint line whatever the opacity is, so weight has to be governed alongside it. */
export const TIER_MAX_WEIGHT = { constraint: 3, reference: 2, context: 1.6 };

/* ⛔ THE TIER IS DECLARED PER LAYER, NEVER INFERRED.
 *
 * Inference was tried and rejected: `group` is a PANEL taxonomy (where a row is listed) and
 * `role` is a STACKING fact (which pane it paints into). Neither answers "would not seeing this
 * cost the owner money". Oil & gas wells and drainage easements are both in the same group and
 * are not remotely the same kind of fact.
 *
 * A layer missing from this table fails the CI guard. That is on purpose: adding a layer is
 * exactly the moment to decide how loud it should be, and the moment it is cheapest. */
export const LAYER_TIER = {
  // ---- CONSTRAINT: it can stop you building, or it takes land off the site ----
  fema: "constraint",              // the floodplain — the single most expensive thing to miss
  wetlands: "constraint",          // a 404 permit is a schedule-killer
  txrrc_pipe: "constraint",        // a pipeline crossing the tract
  txrrc_pipe_easement: "constraint", // …and the easement it carries
  eia_gas: "constraint",           // NEW-1 — FL/GA approximate pipelines: same constraint, lower certainty
  eia_petroleum: "constraint",
  eia_crude: "constraint",
  eia_hgl: "constraint",
  faults: "constraint",            // a growth fault under a slab
  bkdd_easements: "constraint",    // a district easement IS a hard buildable-area constraint
  hcfcd_row: "constraint",         // channel right-of-way, same
  bkdd_drainage: "constraint",     // district streams / BFE / sub-watersheds
  bkdd_dmp: "constraint",          // master-plan floodplains (advisory, but land-taking if adopted)
  mhfd_drainage: "constraint",     // NEW-2 — the Colorado district tier
  mhfd_easements: "constraint",

  // ---- REFERENCE: a fact you look up when you want it ----
  txrrc_wells: "reference",
  env_lpst: "reference",
  env_cleanups: "reference",
  co_env_cleanups: "reference",    // NEW-2
  ccn_service: "reference",
  jur_mud: "reference",
  co_water_districts: "reference", // NEW-2
  coh_water: "reference",
  coh_ww: "reference",
  coh_storm: "reference",
  coh_hydrants: "reference",
  osm_hydrants: "reference",
  osm_power: "reference",
  hifld_tx: "reference",
  hifld_substations: "reference",
  bts_rail: "reference",
  mapillary: "reference",
  // Judgment calls worth naming, because both look like "context" and are not:
  // WHO MAINTAINS the frontage road decides who permits the access, and whether there is
  // a channel at all is a drainage FACT (it is the universal fallback where no district
  // publishes GIS — B1078). Neither is orientation furniture.
  jur_road_authority: "reference",
  nhd_flowlines: "reference",
  // Georgia screening (NEW-1)
  ga_hsi: "reference",             // a listed release site — a pull-the-file flag
  ga_nrhp: "reference",
  ga_cemeteries: "reference",
  ga_crit_habitat: "reference",    // binds federal actions, not the parcel directly
  ga_ust: "reference",             // NEW-1 (B2095744) — a facility register; a Phase I flag, not a stop
  ga_gopher_tortoise: "reference", // a modeled habitat screen
  ga_trout: "reference",           // the designation; the BUFFER it triggers is the constraint below
  soil_bedrock: "reference",
  bts_truck_network: "reference",  // B2081249 — federal truck-route reference
  hpms_aadt: "reference",          // B2081249 — federal traffic volumes       // B2081251 — shallow rock is a cost flag (excavation, trenching), not a stop
  ga_stream_buffers: "constraint", // 25/50/75 ft of land taken off each side of a stream
  // Georgia due-diligence gaps (NEW-1, 2026-10-29) — constraint = it takes land or binds the parcel; reference = a fact you look up; context = orientation / incentive wash
  ga_protected_rivers: "constraint",     // the 100 ft protected-river buffer is land taken off each bank
  ga_protected_mountains: "constraint",  // O.C.G.A. 12-2-8 mountain protection limits clearing and grading on the slope
  ga_mrpa_corridor: "constraint",        // the Metropolitan River Protection Act corridor — ARC review of every land-disturbing proposal
  ga_mrpa_buffer_150: "constraint",      // 150 ft structure / impervious setback
  ga_mrpa_buffer_50: "constraint",       // 50 ft undisturbed river buffer
  ga_mrpa_buffer_35: "constraint",       // 35 ft undisturbed tributary buffer
  ga_conservation: "constraint",         // an easement or covenant binds the land; protected neighbours limit access and buffers
  ga_recharge: "reference",              // a county ordinance, adopted locally, restricts some uses here
  ga_gw_susceptibility: "reference",
  ga_swsw: "reference",                  // the watershed; the buffers it triggers are the county's
  ga_swsw_protected: "reference",
  ga_karst: "reference",                 // a geologic-map proxy — a geotechnical boring is the real check
  ga_solid_waste: "reference",           // a neighbouring landfill: Phase I, odour, methane
  ga_brownfields: "reference",
  ga_dams: "reference",
  ga_impaired_streams: "reference",
  ga_spalding_zoning: "reference",       // county zoning — a look-up, like the DeSoto zoning row
  ga_road_ownership: "reference",        // who permits the driveway — a look-up
  ga_rare_species: "reference",          // generalised ~4 mi records; DNR review is the check
  ga_mineral: "reference",               // a 2005 register of pits and quarries
  ga_bartow_zoning: "reference",         // county zoning — a look-up, like the DeSoto and Spalding rows
  ga_bartow_water: "reference",          // NEW-2: the county water department's mains — a look-up, like the Olive Branch water rows
  ga_bartow_sewer: "reference",          // NEW-2: the county water department's sewer — a look-up
  ga_allatoona_lake: "reference",        // NEW-3: the lake at normal pool — a fact you look up
  ga_allatoona_shoreline: "constraint",  // NEW-3: Corps-managed shore land — no private use without a Corps permit; it takes land off the table
  ga_opportunity_zones: "context",       // a tax-incentive wash
  ga_jtc_tiers: "context",
  // DeSoto County MS / Olive Branch (B2507057): utilities are reference — look-up facts, never louder than the plan
  ms_ob_water_main: "reference",
  ms_ob_hydrants: "reference",
  // Chambers County (B2671240, 2026-11-12): zoning and the utility networks are look-ups; the Master Drainage Plan is a consultant's PROPOSAL (watersheds, potential ponds, improvements, culverts), so it is orientation, never louder than the plan.
  tx_mb_zoning: "reference", tx_baytown_zoning: "reference",
  tx_mb_water_main: "reference", tx_mb_hydrants: "reference", tx_mb_sewer_gravity: "reference", tx_mb_sewer_force: "reference", tx_mb_lift_stations: "reference",
  tx_mb_storm_main: "reference", tx_mb_storm_culverts: "reference", tx_mb_storm_outfalls: "reference",
  tx_mb_plan_watershed_cherry: "context", tx_mb_plan_subbasins_cherry: "context", tx_mb_plan_watershed_cotton: "context", tx_mb_plan_watershed_hackberry: "context",
  tx_mb_plan_watershed_smith: "context", tx_mb_plan_watershed_oldriver: "context", tx_mb_plan_watershed_cedar: "context", tx_mb_plan_grand_parkway: "context",
  tx_mb_plan_ponds: "context", tx_mb_plan_cherry_detention: "context", tx_mb_plan_cotton_detention: "context",
  tx_mb_plan_cherry_improvements: "context", tx_mb_plan_cotton_improvements: "context", tx_mb_plan_culverts: "context",
  // City of Sugar Land (NEW-1, 2026-11-02): a height zone around the airport binds the parcel; the rest are look-ups or orientation / incentive wash.
  sl_airport_zoning: "constraint",
  sl_thoroughfare: "reference",
  harris_mtfp: "reference",         // NEW-1 (2026-11-12): the City of Houston thoroughfare plan — a fact you look up
  has_airport_tiers: "constraint",   // NEW-2: the City regulates building height by airport tier
  tx_evac_zones: "reference",        // NEW-3: an insurance / emergency-planning flag, not the floodplain
  sl_zoning: "reference",
  richmond_zoning: "reference", fulshear_zoning: "reference", fulshear_zoning_newer: "reference", stafford_zoning: "reference", webster_zoning: "reference", webster_pd: "reference", katy_zoning: "reference", katy_flu: "reference", katy_thoroughfare: "reference", // NEW-1 (Texas city zoning) — the same tier as Sugar Land's
  sl_public_land: "reference",
  sl_hydrants: "reference",
  sl_water_lines: "reference", sl_sewer_gravity: "reference", sl_sewer_laterals: "reference", sl_sewer_force: "reference", // NEW-1 (2026-11-06): Sugar Land water and sewer network
  sl_water_valves: "reference", sl_water_control_valves: "reference", sl_manholes: "reference", sl_cleanouts: "reference",
  sl_lift_stations: "reference", sl_wwtp: "reference", sl_water_plants: "reference", sl_water_wells: "reference",
  // NEW-1 (Fort Bend County, 2026-11-12)
  fb_levees: "constraint", fb_brazos_inundation: "constraint", fb_brazos_floodplain: "constraint", fb_mtp_proposed: "constraint",
  fb_lid: "reference", fb_dev_agreements: "reference",
  fb_tirz: "context", fb_mmd: "context",
  // Waller County (NEW-1, 2026-11-24): the thoroughfare plan and the conservation land bind the parcel; the service areas and districts are look-ups; the county floodway buffer is a constraint drawn by the county.
  waller_thoroughfare: "constraint", waller_cpc_easements: "constraint", waller_cpc_owned: "constraint", waller_floodway_buffer: "constraint",
  waller_ccn: "reference", waller_mud: "reference",
  // Metro Nashville (NEW-1, 2026-11-12): zoning, overlays, the downtown code and PUDs are look-ups; the NashvilleNext policy is planning-intent wash.
  tn_nash_zoning: "reference", tn_nash_overlays: "reference", tn_nash_dtc: "reference", tn_nash_pud: "reference", tn_nash_ccm: "context",
  sl_flu: "context",
  sl_zoning_cup: "context",
  sl_zoning_exception: "context",
  sl_zoning_variance: "context",
  sl_capital_projects: "context",
  sl_tirz: "context",
  sl_available_sites: "context",
  sl_dev_projects: "context",
  ms_ob_water_service: "reference",
  ms_ob_sewer_gravity: "reference",
  ms_ob_sewer_force: "reference",
  ms_ob_manholes: "reference",
  ms_ob_lift_stations: "reference",
  ms_ob_wwtp: "reference",
  ms_ob_sewer_service: "reference",
  ms_ob_gas_main: "reference",
  ms_dcrua_main: "reference",
  ms_dcrua_structures: "reference",
  ms_desoto_zoning: "reference",
  tn_rz_murfreesboro: "reference", // NEW-1 (Rutherford County TN zoning) — a look-up wash under the plan, like every zoning row
  tn_rz_smyrna: "reference",
  tn_rz_lavergne: "reference",
  tn_rz_county: "reference",
  ms_psc_electric: "reference",
  ms_psc_gas: "reference",
  ms_psc_water: "reference",
  ms_psc_sewer: "reference",
  ms_dcrua_easements: "reference",
  ms_dcrua_service_area: "reference",
  // Colorado due-diligence layers (B2528688): a legal restriction or a physical stop is a constraint; a look-up fact is reference; a boundary is context.
  co_ecmc_flowlines: "constraint",  // a registered (or abandoned) line across the tract
  co_undermined: "constraint",      // ground over old mine workings
  co_inst_controls: "constraint",   // a recorded land-use restriction that runs with the land
  co_superfund: "constraint",
  co_ecmc_wells: "reference",
  co_ecmc_locations: "reference",
  co_ecmc_facilities: "reference",
  co_rcra_ca: "reference",
  co_closed_landfills: "reference",
  co_solid_waste: "reference",
  co_prairie_dog: "reference",
  co_eagle_nests: "reference",
  co_crit_habitat: "reference",
  co_nrhp: "reference",
  co_weld_ogla: "reference",
  co_adams_landfills: "reference",
  co_weld_zoning: "reference",
  co_adams_zoning: "reference",
  co_aurora_zoning: "reference",
  co_weld_airport: "reference",
  co_adams_aviation: "reference",
  co_aurora_noise: "reference",
  co_aurora_apz: "reference",
  co_weld_row: "reference",

  // Florida due-diligence layers (B2452976)
  fl_wellfield_broward: "reference", // a use restriction to confirm with the county, not a land-taking line
  fl_wellfield_miamidade: "reference",
  fl_erp_sfwmd: "reference",         // permitted footprints around / on the site — look-up context
  fl_conservation_lands: "reference",
  fl_contamination_sites: "reference", // a tracked cleanup — a pull-the-file flag (Phase I), like the Georgia HSI
  fl_brownfield_areas: "reference",
  fl_institutional_controls: "constraint", // a recorded use restriction on the land
  fl_sinkhole_reports: "reference",
  fl_sinkhole_areas: "reference",
  fl_outstanding_florida_waters: "reference",
  fl_panther_consultation: "reference",
  fl_eagle_nesting: "reference",
  fl_fll_noise: "reference",
  fl_sfwmd_canals: "reference",
  fl_sfwmd_row_permits: "constraint",   // a canal / levee right-of-way takes land off the site
  fl_sfwmd_conservation_easements: "constraint", // an easement takes land off the site
  fl_udb_miamidade: "reference",
  fl_sis_highways: "reference",      // a state designation to confirm with FDOT
  fl_evac_zones: "reference",        // an insurance / comp-plan flag, not the floodplain
  fl_natural_lands_broward: "reference",
  fl_wetlands_broward: "constraint", // a wetland takes land off the site and brings a county license
  fl_drainage_districts_broward: "reference",

  // ---- CONTEXT: orientation furniture ----
  jur_county: "context",
  co_enterprise_zones: "context",   // B2528688
  co_weld_ugb: "context",
  co_weld_iga: "context",
  ms_ob_planning_area: "context",   // B2507059 — a planning line
  ms_desoto_city: "context",
  ms_desoto_flu: "context",
  ms_desoto_thoroughfare: "context",
  ms_desoto_future_subd: "context",
  /* NEW-1 (Mississippi due-diligence layers) — declared per layer, never inferred. */
  ms_county_state: "context",
  ms_city: "context",
  ms_tribal: "constraint",          // federal / tribal jurisdiction — county zoning does not govern on it
  ms_deq_gard: "constraint",        // a cleanup site can stop or reprice a deal
  ms_deq_ust: "constraint",
  ms_epa_brownfields: "reference",
  ms_deq_landfills: "constraint",
  ms_deq_mines: "reference",
  ms_ogb_wells: "constraint",       // an orphaned or plugged well on the site is a setback / re-entry issue
  ms_deq_og_fields: "reference",
  ms_deq_spa: "reference",
  ms_nrcs_easements: "constraint",  // a federal easement bars development on its area
  ms_nrhp: "reference",
  ms_cemeteries: "constraint",
  ms_crit_habitat: "constraint",
  ms_303d: "reference",
  ms_dams: "reference",
  ms_dam_inundation: "reference",
  ms_desoto_drainage: "constraint", // a drainage district can review and restrict work in its channels
  ms_desoto_levee: "constraint",
  ms_desoto_lomr: "reference",
  ms_desoto_loma: "reference",
  ms_desoto_cemeteries: "constraint",
  jur_city: "context",
  jur_etj: "context",
  jur_isd: "context",
  co_city: "context",              // NEW-2
  ga_county: "context",
  tn_county: "context",            // B2507065 (NEW-10)
  ms_county: "context",            // NEW-1 (Georgia)
  ga_city: "context",
  fl_county: "context",            // NEW-1 (Florida)
  fl_city: "context",
  fl_wmd: "context",
  ca_county: "context",            // NEW-1 (California)
  ca_city: "context",
  oh_county: "context",            // NEW-1 (Ohio)
  oh_city: "context",
  oh_township: "context",
  nj_county: "context",            // NEW-1 (New Jersey + New York)
  nj_city: "context",
  ny_county: "context",
  ny_city: "context",
  ny_town: "context",
  ny_village: "context",
  // Tennessee (B2521584): the county / city lines are orientation furniture; every other Tennessee row is a look-up fact — a flag to pull a file,
  // never louder than the plan (the computed buffer bands, when present, are the constraint)
  tn_city: "context",
  tn_ms4: "reference",
  tn_wqa: "reference",
  tn_pws: "reference",
  tn_drycleaners: "reference",
  tn_sna: "reference",
  tn_scenic: "reference",
  tn_nrhp: "reference",
  tn_nrhp_bounds: "reference",
  tn_thc_sites: "reference",
  tn_landfills: "reference",
  tn_remediation: "reference",
  tn_stream_buffers: "constraint", // 30 ft of land taken off each side of a stream (the Georgia buffer row is the same class)
  tn_cemeteries: "reference",
  tn_crit_habitat: "reference",
  // Metro Nashville (NEW-1 / NEW-2): the water-quality buffers take land off a site (stormwater rules forbid building in them); the pending / preliminary flood maps are not adopted, so a look-up fact until they are.
  nash_stream_buffer: "constraint",
  nash_pond_buffer: "constraint",
  nash_wetland_buffer: "constraint",
  nash_floodway_buffer: "constraint",
  nash_flood_pending: "reference",
  nash_flood_preliminary: "reference",
  co_isd: "context",
  co_metro_districts: "context",
  co_road: "context",
  txdot_aadt: "context",
  co_aadt: "context",
  faa_airports: "context",
  ...OK_LAYER_TIERS, // NEW-1 (Oklahoma screening) — oklahomaLayers.js
};

/* Terrain is exempt from the VOLUME ceilings — it is the ground the plan sits on, and a contour
 * is a hairline whose whole job is to be readable where it crosses a building (that is the B1205
 * rule: line layers draw OVER the elements precisely so a building never hides the ground under
 * it). Fading contours to a context wash would undo that.
 *
 * ⛔ Exempt from the CEILINGS is NOT the same as exempt from the SWEEP, and conflating the two
 * was a real bug in the first cut of this module: the owner asked for a control that "leaves the
 * plan and the basemap", and contours are neither. They are an overlay he turned on and may want
 * off in the same click as everything else. The basemap needs no exemption at all — it is a
 * separate segmented control, not a member of the overlay registry. */
export const EXEMPT_IDS = new Set(["elevation", "contours", "flowdir", "ga_slope", "aerial", "basemap"]); // ga_slope: a terrain wash, same family as the elevation shading

export const tierOf = (id) => LAYER_TIER[id] || null;
export const isExempt = (id) => EXEMPT_IDS.has(id);

/* The default opacity a layer should SHIP with: its own declared default, clamped to its tier's
 * ceiling. A layer with no tier (or an exempt one) is returned untouched — the CI guard is what
 * makes the missing-tier case impossible, not a silent fallback here. Pure. */
export function defaultOpacityFor(id, declared) {
  const d = typeof declared === "number" && isFinite(declared) ? declared : 0.85;
  if (isExempt(id)) return d;
  const tier = tierOf(id);
  if (!tier) return d;
  return Math.min(d, TIER_MAX_OPACITY[tier]);
}

/* Same for a vector layer's stroke weight. Pure. */
export function defaultWeightFor(id, declared) {
  const w = typeof declared === "number" && isFinite(declared) ? declared : null;
  if (w == null || isExempt(id)) return w;
  const tier = tierOf(id);
  if (!tier) return w;
  return Math.min(w, TIER_MAX_WEIGHT[tier]);
}

/* ⛔ AGENCY-DRAWN LABELS ARE OFF BY DEFAULT.
 *
 * The owner's specific complaint — numbered well labels painted at full opacity straight across
 * his buildings — is a LABEL problem, not an opacity one: fading a label just makes an
 * illegible number sit on the building instead of a legible one. Two mechanisms, and both are
 * needed because we do not control every renderer:
 *
 *   1. A server-rendered (`kind: "dynamic"`) layer MUST pin its sublayers. `layers: null` sends
 *      no `layers=show:` at all, which tells the agency to render EVERY default-visible sublayer
 *      — and agency services routinely publish a separate LABEL sublayer beside the data one
 *      (the RRC's layer 0 is literally "Well Number", drawn at parcel zoom). Pinning is the only
 *      way to say "the data, not the annotation". `unpinnedDynamicLayers` is the CI guard.
 *   2. A vector layer we render ourselves declares `labelZoom` — and a POINT layer gets no
 *      standing label at all; its answer comes from hover / click identify, which is where an
 *      answer about one specific well belongs.
 * Pure. */
export function unpinnedDynamicLayers(layers = {}) {
  return Object.entries(layers)
    .filter(([, cfg]) => cfg && cfg.kind === "dynamic"
      && !(Array.isArray(cfg.layers) && cfg.layers.length)
      // An ACKNOWLEDGED exception, same discipline as the GIS registry's `monitored-exception`
      // tier: a config may stay unpinned only by declaring, in words, why its sublayer ids
      // cannot be read. Today that is exactly one layer (Fort Bend's contour service sends no
      // CORS headers and its catalog is unreachable from the build sandbox), and guessing at
      // ids would be worse than the annotation risk. The string is required, so the exception
      // can never be taken silently.
      && !cfg.sublayersUnpinned)
    .map(([id]) => id);
}

/* The CI guard. Returns a list of problem strings (empty = the hierarchy holds). Pure. */
export function hierarchyProblems(layers = {}) {
  const problems = [];
  for (const [id, cfg] of Object.entries(layers)) {
    if (!cfg || isExempt(id)) continue;
    const tier = tierOf(id);
    if (!tier) {
      problems.push(`${id}: no declared tier. Add it to LAYER_TIER as "constraint" (it can stop you building / takes land), "reference" (a fact you look up) or "context" (orientation furniture) — deciding this when the layer is added is the whole point.`);
      continue;
    }
    if (!TIERS.includes(tier)) { problems.push(`${id}: unknown tier "${tier}".`); continue; }
    const maxO = TIER_MAX_OPACITY[tier];
    if (typeof cfg.opacity === "number" && cfg.opacity > maxO + 1e-9) {
      problems.push(`${id}: default opacity ${cfg.opacity} exceeds the "${tier}" ceiling ${maxO}. Reference data must recede — the plan is the subject.`);
    }
    const maxW = TIER_MAX_WEIGHT[tier];
    if (typeof cfg.weight === "number" && cfg.weight > maxW + 1e-9) {
      problems.push(`${id}: default weight ${cfg.weight} exceeds the "${tier}" ceiling ${maxW}.`);
    }
  }
  for (const id of unpinnedDynamicLayers(layers)) {
    problems.push(`${id}: a server-rendered layer with no pinned \`layers\` — the agency will render EVERY default-visible sublayer, including any LABEL sublayer (e.g. the RRC's layer 0 "Well Number"). Pin the data sublayer ids explicitly.`);
  }
  return problems;
}

/* Which layers "turn all reference layers off" clears: EVERYTHING in the overlay registry.
 *
 * Deliberately not `EXEMPT_IDS` — see the note there. The basemap is not in this registry (it is
 * its own segmented Off/Aerial/USGS control), so "leaves the plan and the basemap" is satisfied
 * by construction, and terrain goes off with the rest because the owner turned it on the same
 * way he turned everything else on. Derived from the live registry rather than a baked list, so
 * a layer added tomorrow is swept the day it lands. Pure. */
export function sweepableLayerIds(layers = {}) {
  return Object.keys(layers);
}
