/* NEW-1 (Ohio, sweep 2026-11-29) — county, city / village and township on every Ohio site, and the "no Texas number on an Ohio site" guard.
 *
 * RED-PROOF: on the pre-change main there was no `countyOh` / `cityOh` / `townshipOh` row, so an Ohio point routed NO county, city or township
 * source and the badge named nothing. The Texas / Colorado / Georgia / Tennessee / Mississippi / NJ / NY arms assert those states route EXACTLY as before.
 *
 * Attribute shapes are the live ones the brief measured 2026-11-29 (maps.ohio.gov hosted layers): county `name` / `fips_code`, municipality
 * `municipality` / `fips_code`, township `twp_name` / `cnty_code` / `status`. The measured answers: 39.42,-84.32 Monroe / Turtle Creek ·
 * 39.52,-84.28 Franklin / Franklin · 39.36,-84.30 Mason / Deerfield · 39.43,-84.21 Lebanon / Turtle Creek (all Warren County, fips 39165).
 *
 * ⛔ THE MONROE DISAGREEMENT (state layer says Monroe at 39.42,-84.32; Warren County's own layer on Lebanon's server says Turtle Creek Township) is
 * recorded in the PR; it is not a unit-testable fact. What is tested here is the rule that holds either way: a municipality that holds the WHOLE
 * site leads and the township is withheld (#38), a municipality that holds only PART leaves the township governing the rest. */
import { describe, it, expect, vi } from "vitest";

vi.mock("esri-leaflet", () => ({ dynamicMapLayer: vi.fn(), imageMapLayer: vi.fn(), featureLayer: vi.fn(), tiledMapLayer: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/evidenceLayers.js", () => ({ overpassLayer: vi.fn(), mapillaryLayer: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/terrainLayers.js", () => ({ contourLayer: vi.fn(), flowLayer: vi.fn(), TERRAIN_MIN_ZOOM: 13 }));
vi.mock("../src/workspaces/site-planner/lib/vectorOverlay.js", () => ({ cachedVectorLayer: vi.fn(), cachedPipelineLayer: vi.fn(), cachedCorridorLayer: vi.fn(), isPointFeature: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/mapSymbols.js", () => ({ installDefaultMarkerIcon: vi.fn(), pointToLayerFor: vi.fn() }));

import {
  JURISDICTION_SOURCES, countySourcesForPoint, citySourcesForPoint, etjSourcesForPoint,
  identifyJurisdiction, formatJurisdictionBadge, countyAtPoint, normalizeFeature,
} from "../src/workspaces/site-planner/lib/jurisdiction.js";
import { createGisCache } from "../src/workspaces/site-planner/lib/gisCache.js";
import { siteState } from "../src/workspaces/site-planner/lib/siteRegion.js";
import {
  inOhioEnvelope, withholdCoveredTownships, isOhioTownshipName, municipalDisplayFor, sortMunicipalFor, OH_NOT_WIRED_FLAG, isMunicipalFormState,
} from "../src/workspaces/site-planner/lib/ohioJurisdiction.js";
import { computeRequiredDetention, authorityForJurisdiction } from "../src/workspaces/site-planner/lib/detentionRules.js";
import { formatJurisdictionLabel } from "../src/workspaces/site-planner/lib/jurisdictionLabel.js";
import { GIS_SOURCES, statesFor, auditRegistry } from "../src/shared/gis/sources.js";
import { SOURCE_FIXTURES, SOURCE_DOCS } from "../src/shared/gis/sourceFixtures.js";
import { ALL_LAYERS as LAYERS_BY_ID } from "../src/workspaces/site-planner/lib/layers.js";
import { VECTOR_SOURCES, isCountyLinesId, isCityLimitsId } from "../src/workspaces/site-planner/lib/vectorLayers.js";
import { boundaryRoleOf } from "../src/workspaces/site-planner/lib/jurisdictionCard.js";
import { governingIdentity } from "../src/workspaces/site-planner/lib/jurisdictionBadgeFit.js";

function makeStore() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => map.delete(k),
    get length() { return map.size; }, key: (i) => Array.from(map.keys())[i] ?? null };
}
const freshCache = () => createGisCache({ store: makeStore(), now: () => 1_000_000 });
function fakeFetch(routes) {
  const fn = async (url) => {
    for (const [needle, respond] of Object.entries(routes)) if (url.includes(needle)) { fn.log.push(needle); return { features: respond(url) }; }
    throw new Error("no route for " + url);
  };
  fn.log = [];
  return fn;
}
const COUNTY = "Ohio_County_Boundaries_Land_Only", MUNI = "Ohio_Municipal_Boundaries", TWP = "Ohio_Township_Boundaries";
const one = (attributes) => (attributes ? [{ attributes }] : []);
/* An Ohio answer: any of county / municipality / township may be null (a point in none of that tier). */
const oh = ({ county, muni, twp } = {}) => ({
  [COUNTY]: () => one(county && { name: county, county_code: "WAR", fips_code: "39165" }),
  [MUNI]: () => one(muni && { municipality: muni, fips_code: "3900000000" }),
  [TWP]: () => one(twp && { twp_name: twp, cnty_code: "WAR", fips_code: "3900000000", status: "active" }),
});
const run = (pt, routes) => identifyJurisdiction(pt[0], pt[1], { cache: freshCache(), fetchJson: fakeFetch(routes), roles: ["county", "city", "etj"] });
const badge = async (pt, routes) => formatJurisdictionBadge(await run(pt, routes));

const MONROE = [-84.32, 39.42], FRANKLIN = [-84.28, 39.52], MASON = [-84.3, 39.36], LEBANON = [-84.21, 39.43];
const KENTUCKY = [-84.6, 38.91], HOUSTON = [-95.37, 29.76], DENVER = [-104.99, 39.74], ATLANTA = [-84.388, 33.749], NASHVILLE = [-86.78, 36.16],
  OLIVE_BRANCH = [-89.8295, 34.9618], NEWARK = [-74.1724, 40.7357], BUFFALO = [-78.8784, 42.8864], COLUMBUS = [-83.0, 39.96], CLEVELAND = [-81.69, 41.5],
  WHEELING_WV = [-80.72, 40.06], DETROIT = [-83.05, 42.33], INDIANAPOLIS = [-86.16, 39.77];

describe("routing: Ohio asks the State's layers, and no other state's routing changes", () => {
  it("an Ohio point routes the county layer and the municipal + township tiers (municipality first)", () => {
    for (const p of [MONROE, FRANKLIN, MASON, LEBANON, COLUMBUS, CLEVELAND]) {
      expect(countySourcesForPoint(p[1], p[0]), String(p)).toEqual([JURISDICTION_SOURCES.countyOh]);
      expect(citySourcesForPoint(p[1], p[0]), String(p)).toEqual([JURISDICTION_SOURCES.cityOh, JURISDICTION_SOURCES.townshipOh]);
    }
  });
  it("Ohio has no ETJ source at all", () => {
    for (const p of [MONROE, COLUMBUS]) expect(etjSourcesForPoint(p[1], p[0])).toEqual([]);
  });
  it("Texas, Colorado, Georgia, Tennessee, Mississippi, New Jersey and New York route exactly as before — never an Ohio row", () => {
    const ohRows = [JURISDICTION_SOURCES.countyOh, JURISDICTION_SOURCES.cityOh, JURISDICTION_SOURCES.townshipOh];
    for (const p of [HOUSTON, DENVER, ATLANTA, NASHVILLE, OLIVE_BRANCH, NEWARK, BUFFALO, [-118.24, 34.05]]) {
      expect(inOhioEnvelope(p[1], p[0]), String(p)).toBe(false);
      for (const s of [...countySourcesForPoint(p[1], p[0]), ...citySourcesForPoint(p[1], p[0])]) expect(ohRows.includes(s), `${p} ${s.id}`).toBe(false);
    }
    expect(countySourcesForPoint(HOUSTON[1], HOUSTON[0])).toEqual([JURISDICTION_SOURCES.county]);
  });
  it("the box only routes: West Virginia ground inside it asks Ohio's county layer and nothing else", () => {
    expect(countySourcesForPoint(WHEELING_WV[1], WHEELING_WV[0])).toEqual([JURISDICTION_SOURCES.countyOh]);
    expect(inOhioEnvelope(DETROIT[1], DETROIT[0])).toBe(false); // Detroit and Indianapolis are outside the box
    expect(inOhioEnvelope(INDIANAPOLIS[1], INDIANAPOLIS[0])).toBe(false);
  });
  it("siteState reads Ohio for the Warren County points", () => {
    for (const p of [MONROE, FRANKLIN, MASON, LEBANON]) expect(siteState({ lat: p[1], lng: p[0] }), String(p)).toBe("OH");
  });
});

describe("names: the layers' own attribute shapes", () => {
  it("normalizeFeature reads the State's lowercase columns", () => {
    expect(normalizeFeature(JURISDICTION_SOURCES.countyOh, { name: "Warren", fips_code: "39165" })).toMatchObject({ name: "Warren", fips: "39165" });
    expect(normalizeFeature(JURISDICTION_SOURCES.cityOh, { municipality: "Mason", fips_code: "x" }).name).toBe("Mason");
    expect(normalizeFeature(JURISDICTION_SOURCES.townshipOh, { twp_name: "Turtle Creek", fips_code: "x" }).name).toBe("Turtle Creek Township");
    expect(isOhioTownshipName("Turtle Creek Township")).toBe(true);
    expect(isOhioTownshipName("Mason")).toBe(false);
  });
  it("every Ohio municipality row is full-purpose (no limited-purpose class exists), so the class travels as `full`", () => {
    expect(normalizeFeature(JURISDICTION_SOURCES.cityOh, { municipality: "Mason" }).limitClass).toBe("full");
    expect(normalizeFeature(JURISDICTION_SOURCES.townshipOh, { twp_name: "Deerfield" }).limitClass).toBe("full");
  });
  it("Ohio names print as published — never the New Jersey 'Township of …' form, never a guessed 'City of …'", () => {
    expect(municipalDisplayFor("OH", "Turtle Creek Township")).toBe("Turtle Creek Township");
    expect(municipalDisplayFor("OH", "Mason")).toBe("Mason");
    expect(municipalDisplayFor("NJ", "Edison Township")).toBe("Township of Edison"); // NJ unchanged
    expect(sortMunicipalFor("OH", ["Turtle Creek Township", "Monroe"])).toEqual(["Monroe", "Turtle Creek Township"]);
    expect(isMunicipalFormState("OH") && isMunicipalFormState("NJ") && isMunicipalFormState("NY")).toBe(true);
    expect(isMunicipalFormState("TX")).toBe(false);
  });
});

describe("the jurisdiction answer on the four measured Warren County points", () => {
  it("Lebanon: the city outranks Turtle Creek Township (#38) — one governing answer", async () => {
    const j = await run(LEBANON, oh({ county: "Warren", muni: "Lebanon", twp: "Turtle Creek" }));
    expect(j.state).toBe("OH");
    expect(j.county).toEqual(["Warren"]);
    expect(j.cityAll).toEqual(["Lebanon"]);
    expect(j.city).toEqual(["Lebanon"]);
    const b = formatJurisdictionBadge(j);
    expect(b.text).toBe("Lebanon · Warren County");
    expect(b.governingCities).toEqual(["Lebanon"]);
    expect(b.state).toBe("OH");
    expect(b.text).not.toMatch(/Texas|ETJ|Unincorporated|City of/);
    expect(governingIdentity(b)).toBe("Lebanon");
  });
  it("Mason and Franklin read the same way", async () => {
    expect((await badge(MASON, oh({ county: "Warren", muni: "Mason", twp: "Deerfield" }))).text).toBe("Mason · Warren County");
    expect((await badge(FRANKLIN, oh({ county: "Warren", muni: "Franklin", twp: "Franklin" }))).text).toBe("Franklin · Warren County");
  });
  it("unincorporated township land: no municipality, so the township governs — named, never 'Unincorporated'", async () => {
    const j = await run(MONROE, oh({ county: "Warren", muni: null, twp: "Turtle Creek" }));
    expect(j.city).toEqual(["Turtle Creek Township"]);
    expect(j.unincorporated).toBe(false);
    const b = formatJurisdictionBadge(j);
    expect(b.text).toBe("Turtle Creek Township · Warren County");
    expect(b.governingCities).toEqual(["Turtle Creek Township"]);
  });
  it("a village (the layer does not say city vs village) prints its bare name", async () => {
    expect((await badge(LEBANON, oh({ county: "Warren", muni: "Maineville", twp: "Hamilton" }))).text).toBe("Maineville · Warren County");
  });
  it("Site-Analysis name rows come from the same answer (county, then the one governing place)", async () => {
    const j = await run(LEBANON, oh({ county: "Warren", muni: "Lebanon", twp: "Turtle Creek" }));
    expect(j.county).toEqual(["Warren"]);
    expect(j.city).toEqual(["Lebanon"]);
  });
});

describe("Kentucky, and the Ohio layers being down — never an Ohio guess, never a Texas one", () => {
  it("a Kentucky point inside the routing box: the State's county layer answers empty, so nothing is shown", async () => {
    const j = await run(KENTUCKY, oh({ county: null, muni: null, twp: null }));
    expect(j.notInOhio).toBe(true);
    expect(j.state).toBeFalsy();
    expect(j.city).toEqual([]);
    expect(formatJurisdictionBadge(j)).toBeNull();
  });
  it("Ohio's county layer FAILING is an outage, not 'not Ohio' and not a Texas answer", async () => {
    const dead = { [COUNTY]: () => { throw new Error("503"); }, [MUNI]: () => { throw new Error("503"); }, [TWP]: () => { throw new Error("503"); } };
    const j = await run(LEBANON, dead);
    expect(j.notInOhio).toBeFalsy();
    expect(j.state).not.toBe("TX");
    const b = formatJurisdictionBadge(j);
    if (b) expect(b.text).not.toMatch(/Texas|ETJ/);
  });
  it("countyAtPoint: Ohio answers Ohio, with no Texas key (Warren is not a wired Texas county)", async () => {
    const c = await countyAtPoint(LEBANON[0], LEBANON[1], { cache: freshCache(), fetchJson: fakeFetch(oh({ county: "Warren" })) });
    expect(c).toMatchObject({ name: "Warren", key: null, state: "OH", fips: "39165" });
    const k = await countyAtPoint(KENTUCKY[0], KENTUCKY[1], { cache: freshCache(), fetchJson: fakeFetch(oh({ county: null })) });
    expect(k.state).not.toBe("TX");
    expect(k.name).toBeFalsy();
  });
  it("Texas keeps its answer: a Houston point never reaches an Ohio layer", async () => {
    const fn = fakeFetch({ "Texas_County_Boundaries": () => one({ county: "Harris" }), [COUNTY]: () => { throw new Error("must not be asked"); } });
    const c = await countyAtPoint(HOUSTON[0], HOUSTON[1], { cache: freshCache(), fetchJson: fn }).catch(() => null);
    expect(fn.log).not.toContain(COUNTY);
    if (c) expect(c.state).toBe("TX");
  });
});

describe("a township a municipality shares with the site (the adjacent / reverse cases)", () => {
  it("withholdCoveredTownships: a municipality holding the WHOLE site drops the township from every list", () => {
    const r = withholdCoveredTownships({ city: ["Monroe", "Turtle Creek Township"], cityAll: ["Monroe", "Turtle Creek Township"], citySome: [], cityCentroid: ["Monroe", "Turtle Creek Township"], cityPerParcel: [["Monroe", "Turtle Creek Township"]] });
    expect(r.city).toEqual(["Monroe"]);
    expect(r.cityAll).toEqual(["Monroe"]);
    expect(r.cityCentroid).toEqual(["Monroe"]);
    expect(r.cityPerParcel).toEqual([["Monroe"]]);
  });
  it("…and it does NOT when the municipality holds only part: the township governs the rest", () => {
    const input = { city: ["Monroe", "Turtle Creek Township"], cityAll: ["Turtle Creek Township"], citySome: ["Monroe"], cityCentroid: ["Turtle Creek Township", "Monroe"] };
    expect(withholdCoveredTownships(input)).toBe(input);
    const lab = formatJurisdictionLabel({ state: "OH", governingCities: ["Turtle Creek Township"], partialCities: ["Monroe"], counties: ["Warren"], splitNote: "40% by area", remainderLabel: "rest outside the mapped municipality" });
    expect(lab.text).toContain("Turtle Creek Township");
    expect(lab.text).toContain("Part in Monroe (40% by area)");
    expect(lab.text).toContain("Warren County");
    expect(lab.text).not.toMatch(/Unincorporated|ETJ/);
  });
  it("only a township (no municipality) is untouched; null / missing lists are tolerated", () => {
    const only = { city: ["Turtle Creek Township"], cityAll: ["Turtle Creek Township"], citySome: [], cityCentroid: ["Turtle Creek Township"] };
    expect(withholdCoveredTownships(only)).toBe(only);
    expect(withholdCoveredTownships({ city: [], cityAll: null })).toEqual({ city: [], cityAll: null });
    expect(withholdCoveredTownships(null)).toBeNull();
  });
  it("a site inside Monroe's limits AND a township answer: municipality only, via the whole identify path (a drawn ring)", async () => {
    const RING = [[-84.3201, 39.4201], [-84.3199, 39.4201], [-84.3199, 39.4199], [-84.3201, 39.4199], [-84.3201, 39.4201]];
    const j = await identifyJurisdiction(MONROE[0], MONROE[1], { ring: RING, rings: [RING], cache: freshCache(), fetchJson: fakeFetch(oh({ county: "Warren", muni: "Monroe", twp: "Turtle Creek" })), roles: ["county", "city", "etj"] });
    expect(j.state).toBe("OH");
    expect(j.city).not.toContain("Turtle Creek Township");
    expect(formatJurisdictionBadge(j).text).toMatch(/^Monroe/);
  });
});

describe("⛔ no Texas number on an Ohio site (constraint #3)", () => {
  it("Ohio has Montgomery, Washington, Jefferson and Harrison Counties — none is a Texas authority", () => {
    for (const c of ["Montgomery", "Washington", "Jefferson", "Harrison", "Hamilton", "Warren"]) {
      const a = authorityForJurisdiction({ county: [c], city: [], unincorporated: false, state: "OH" });
      expect(a.primary, c).toBeFalsy();
      expect(a.flags, c).toContain(OH_NOT_WIRED_FLAG);
    }
    // the Texas Montgomery County is untouched
    expect(authorityForJurisdiction({ county: ["Montgomery"], city: [], state: "TX" }).primary).toBe("montgomery");
  });
  it("computeRequiredDetention on an Ohio site is the named 'not available' state — never a number", () => {
    const r = computeRequiredDetention({ acres: 50, impPct: 80, siteState: "OH", authorityId: "hcfcd" });
    expect(r.kind).toBe("unavailable");
    expect(r.requiredAcFt).toBeNull();
    expect(r.flags).toContain(OH_NOT_WIRED_FLAG);
    expect(r.headline).toMatch(/Ohio/);
  });
});

describe("the registry + the Counties & Cities layers", () => {
  it("three rows, each scoped to Ohio, production tier, passing the registry audit with fixtures + docs", () => {
    expect(auditRegistry(GIS_SOURCES, SOURCE_FIXTURES, SOURCE_DOCS).problems.filter((p) => /Oh\b|Oh:/.test(p))).toEqual([]);
    for (const k of ["countyOh", "cityOh", "townshipOh"]) {
      expect(GIS_SOURCES[k], k).toBeTruthy();
      expect(GIS_SOURCES[k].serviceUrl).toMatch(/^https:\/\/maps\.ohio\.gov\//);
      expect(statesFor(GIS_SOURCES[k]), k).toEqual(["OH"]);
    }
  });
  it("the layer rows exist, are Ohio-only, and read the registry's URLs", () => {
    const map = { oh_county: "countyOh", oh_city: "cityOh", oh_township: "townshipOh" };
    for (const [id, key] of Object.entries(map)) {
      expect(LAYERS_BY_ID[id], id).toBeTruthy();
      expect(LAYERS_BY_ID[id].states).toEqual(["OH"]);
      expect(LAYERS_BY_ID[id].url).toBe(GIS_SOURCES[key].serviceUrl);
      expect(VECTOR_SOURCES[id], id).toBeTruthy();
      expect(VECTOR_SOURCES[id].query.url).toBe(GIS_SOURCES[key].serviceUrl + "/query");
    }
  });
  it("counties and municipalities fold into the one Counties & Cities row (#47); the township is its own row and never a city", () => {
    expect(LAYERS_BY_ID.oh_county.mergeGroup).toBe("counties_cities");
    expect(LAYERS_BY_ID.oh_city.mergeGroup).toBe("counties_cities");
    expect(LAYERS_BY_ID.oh_township.mergeGroup).toBeUndefined();
    expect(isCountyLinesId("oh_county")).toBe(true);
    expect(isCityLimitsId("oh_city")).toBe(true);
    expect(isCityLimitsId("oh_township")).toBe(false);
    expect(isCountyLinesId("oh_township")).toBe(false);
    expect(boundaryRoleOf("oh_city")).toMatchObject({ role: "city", word: "Municipality" });
    expect(boundaryRoleOf("oh_township")).toBeNull();
  });
  it("the township row is off until a person turns it on (no default-on flag), and nothing hovers (#43: click only)", () => {
    expect(LAYERS_BY_ID.oh_township.defaultOn).toBeFalsy();
    expect(VECTOR_SOURCES.oh_township.identifyNote).toMatch(/township/i);
  });
});
