/* County, city and township names in EVERY state (2026-12-16) — the U.S. Census fallback for every state with no state layer of its own wired.
 * RED-PROOF: before this change an Illinois / Florida / Pennsylvania point routed NO county, city or township source and the badge named nothing.
 * Attribute shapes are the live TIGERweb ones measured 2026-12-16 (BASENAME / NAME / LSADC / FUNCSTAT). */
import { describe, it, expect, vi } from "vitest";

vi.mock("esri-leaflet", () => ({ dynamicMapLayer: vi.fn(), imageMapLayer: vi.fn(), featureLayer: vi.fn(), tiledMapLayer: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/evidenceLayers.js", () => ({ overpassLayer: vi.fn(), mapillaryLayer: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/terrainLayers.js", () => ({ contourLayer: vi.fn(), flowLayer: vi.fn(), TERRAIN_MIN_ZOOM: 13 }));
vi.mock("../src/workspaces/site-planner/lib/vectorOverlay.js", () => ({ cachedVectorLayer: vi.fn(), cachedPipelineLayer: vi.fn(), cachedCorridorLayer: vi.fn(), isPointFeature: vi.fn() }));
vi.mock("../src/workspaces/site-planner/lib/mapSymbols.js", () => ({ installDefaultMarkerIcon: vi.fn(), pointToLayerFor: vi.fn() }));

import { JURISDICTION_SOURCES, countySourcesForPoint, citySourcesForPoint, etjSourcesForPoint, identifyJurisdiction, formatJurisdictionBadge, normalizeFeature }
  from "../src/workspaces/site-planner/lib/jurisdiction.js";
import { createGisCache } from "../src/workspaces/site-planner/lib/gisCache.js";
import { tigerStateFor, tigerPlaceName, tigerCountyName, TIGER_STATES, isTigerForm } from "../src/workspaces/site-planner/lib/tigerJurisdiction.js";
import { formatJurisdictionLabel } from "../src/workspaces/site-planner/lib/jurisdictionLabel.js";
import { GIS_SOURCES, auditRegistry } from "../src/shared/gis/sources.js";
import { SOURCE_FIXTURES, SOURCE_DOCS } from "../src/shared/gis/sourceFixtures.js";

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => m.delete(k), get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] ?? null }; };
const run = (pt, routes) => identifyJurisdiction(pt[0], pt[1], {
  cache: createGisCache({ store: store(), now: () => 1_000_000 }),
  fetchJson: async (url) => { for (const [n, r] of Object.entries(routes)) if (url.includes(n)) return { features: r().map((attributes) => ({ attributes })) }; throw new Error("no route " + url); },
  roles: ["county", "city", "etj"],
});
const COUNTY = "State_County/MapServer/1", PLACE = "MapServer/4", SUB = "MapServer/1/", CONS = "MapServer/3";
const ORLANDO = [-81.3792, 28.5383], NAPERVILLE = [-88.1473, 41.7508], HANOVER = [-72.2896, 43.7022], RURAL_IL = [-89.2, 40.1], BATON_ROUGE = [-91.15, 30.45];

describe("routing — Planyr's own state boundaries decide, and wired states never change", () => {
  it("an Illinois / Florida / New Hampshire point routes the Census county, place and township rows", () => {
    for (const p of [ORLANDO, NAPERVILLE, HANOVER]) {
      expect(countySourcesForPoint(p[1], p[0]), String(p)).toEqual([JURISDICTION_SOURCES.countyUs]);
      expect(citySourcesForPoint(p[1], p[0]), String(p)).toEqual([JURISDICTION_SOURCES.consUs, JURISDICTION_SOURCES.cityUs, JURISDICTION_SOURCES.townUs]);
      expect(etjSourcesForPoint(p[1], p[0])).toEqual([]);
    }
  });
  it("Texas, Colorado, Georgia, Tennessee, California, New Jersey, New York, Ohio and DeSoto MS never route a Census row", () => {
    const us = [JURISDICTION_SOURCES.countyUs, JURISDICTION_SOURCES.cityUs, JURISDICTION_SOURCES.townUs];
    for (const p of [[-95.37, 29.76], [-104.99, 39.74], [-84.388, 33.749], [-86.78, 36.16], [-118.24, 34.05], [-74.1724, 40.7357], [-78.8784, 42.8864], [-84.21, 39.43], [-89.8295, 34.9618]]) {
      expect(tigerStateFor(p[1], p[0]), String(p)).toBeNull();
      for (const s of [...countySourcesForPoint(p[1], p[0]), ...citySourcesForPoint(p[1], p[0])]) expect(us.includes(s), `${p} ${s.id}`).toBe(false);
    }
  });
  it("Mississippi outside DeSoto County is Census-answered (not left out); DeSoto keeps its own source", () => {
    expect(tigerStateFor(32.3, -90.18)).toBe("MS"); // Jackson
    expect(tigerStateFor(34.9618, -89.8295)).toBeNull(); // Olive Branch (DeSoto)
  });
  it("every state but the eight wired ones is a Census state (43 of them, DC included)", () => {
    expect(TIGER_STATES.length).toBe(43);
    for (const s of ["TX", "CO", "GA", "TN", "CA", "NJ", "NY", "OH"]) expect(TIGER_STATES.includes(s)).toBe(false);
  });
});

describe("names print the way people say them", () => {
  it("a city is bare, a village / town / borough carries its type, a township suffixes it, a statistical code prints bare", () => {
    expect(tigerPlaceName({ BASENAME: "Orlando", LSADC: "25" })).toBe("City of Orlando");
    expect(tigerPlaceName({ BASENAME: "Salt Lake City", LSADC: "25" })).toBe("City of Salt Lake City");
    expect(tigerPlaceName({ BASENAME: "Louisville/Jefferson County", NAME: "Louisville/Jefferson County metro government", LSADC: "MT" })).toBe("Louisville/Jefferson County metro government");
    expect(tigerPlaceName({ BASENAME: "Milford", LSADC: "47" })).toBe("Village of Milford");
    expect(tigerPlaceName({ BASENAME: "Hanover", LSADC: "43" })).toBe("Town of Hanover");
    expect(tigerPlaceName({ BASENAME: "Aldan", LSADC: "21" })).toBe("Borough of Aldan");
    expect(tigerPlaceName({ BASENAME: "Naperville", LSADC: "44" })).toBe("Naperville Township");
    expect(tigerPlaceName({ BASENAME: "Ann Arbor", LSADC: "49" })).toBe("Ann Arbor Township");
    expect(tigerPlaceName({ BASENAME: "Anchorage", LSADC: "37" })).toBe("Anchorage");
    expect(tigerPlaceName({ BASENAME: "" })).toBeNull();
  });
  it("a county is the bare name; a parish or borough keeps the Census's own noun", () => {
    expect(tigerCountyName({ BASENAME: "Orange", NAME: "Orange County", LSADC: "06" })).toBe("Orange");
    expect(tigerCountyName({ BASENAME: "East Baton Rouge", NAME: "East Baton Rouge Parish", LSADC: "15" })).toBe("East Baton Rouge Parish");
  });
  it("the label never says 'Parish County'", () => {
    const l = formatJurisdictionLabel({ state: "LA", tiger: true, counties: ["East Baton Rouge Parish"], governingCities: ["City of Baton Rouge"], etjCities: [] });
    expect(l.text).toBe("City of Baton Rouge · East Baton Rouge Parish");
  });
});

describe("identify + badge — the same grammar in every state", () => {
  const fl = (county, place, sub, cons) => ({
    [COUNTY]: () => (county ? [{ BASENAME: county, NAME: county + " County", LSADC: "06", GEOID: "12095" }] : []),
    [CONS]: () => (cons ? [{ BASENAME: cons[0], NAME: cons[1], LSADC: cons[2], GEOID: "1836003" }] : []),
    [PLACE]: () => (place ? [{ BASENAME: place, LSADC: "25", GEOID: "1253000" }] : []),
    [SUB]: () => (sub ? [{ BASENAME: sub[0], LSADC: sub[1], GEOID: "1209592" }] : []),
  });
  it("Orlando, FL: 'Orlando · Orange County', the state, and the Census as the source", async () => {
    const j = await run(ORLANDO, fl("Orange", "Orlando", null));
    expect(j.state).toBe("FL"); expect(j.tiger).toBe(true);
    const b = formatJurisdictionBadge(j);
    expect(b.text).toBe("City of Orlando · Orange County");
    expect(b.text).not.toMatch(/ETJ|Texas/);
  });
  it("unincorporated land is REAL: no place → 'Unincorporated <County> County, FL', never a data-gap line", async () => {
    const j = await run(ORLANDO, fl("Orange", null, null));
    const b = formatJurisdictionBadge(j);
    expect(b.text).toBe("Unincorporated Orange County, FL");
    expect(b.text).not.toMatch(/No municipality|No township/);
  });
  it("a township only (rural Illinois): the township governs, with the county", async () => {
    const j = await run(RURAL_IL, fl("Tazewell", null, ["Pekin", "44"]));
    expect(formatJurisdictionBadge(j).text).toBe("Pekin Township · Tazewell County");
  });
  it("a city outranks the township that holds the whole site (#38): Naperville, not 'City of Naperville + Naperville Township'", async () => {
    const j = await run(NAPERVILLE, fl("DuPage", "Naperville", ["Naperville", "44"]));
    expect(formatJurisdictionBadge(j).text).toBe("City of Naperville · DuPage County");
  });
  it("a town in New Hampshire reads 'Town of Hanover · Grafton County'", async () => {
    const j = await run(HANOVER, fl("Grafton", null, ["Hanover", "43"]));
    expect(formatJurisdictionBadge(j).text).toBe("Town of Hanover · Grafton County");
  });
  it("a CONSOLIDATED city (Indianapolis) is named from the consolidated layer, and its township is withheld (#38)", async () => {
    const j = await run([-86.1581, 39.7684], fl("Marion", null, ["Center", "44"], ["Indianapolis", "Indianapolis city", "25"]));
    expect(j.state).toBe("IN");
    expect(formatJurisdictionBadge(j).text).toBe("City of Indianapolis · Marion County");
  });
  it("Louisville/Jefferson County prints the Census's own legal name, not 'City of'", async () => {
    const j = await run([-85.7585, 38.2527], fl("Jefferson", null, null, ["Louisville/Jefferson County", "Louisville/Jefferson County metro government", "MT"]));
    expect(formatJurisdictionBadge(j).text).toBe("Louisville/Jefferson County metro government · Jefferson County");
  });
  it("a failed Census lookup is an outage, never a guess and never Texas", async () => {
    const boom = async () => { throw new Error("503"); };
    const j = await identifyJurisdiction(ORLANDO[0], ORLANDO[1], { cache: createGisCache({ store: store(), now: () => 1_000_000 }), fetchJson: boom, roles: ["county", "city"] });
    expect(j.state).toBe("FL");
    const b = formatJurisdictionBadge(j);
    if (b) expect(b.text).not.toMatch(/Texas|ETJ/);
  });
  it("normalizeFeature builds the printed name from the Census attributes", () => {
    expect(normalizeFeature(JURISDICTION_SOURCES.townUs, { BASENAME: "Hanover", LSADC: "43", GEOID: "x" }).name).toBe("Town of Hanover");
    expect(normalizeFeature(JURISDICTION_SOURCES.countyUs, { BASENAME: "Orange", NAME: "Orange County", LSADC: "06" }).name).toBe("Orange");
  });
});

describe("the live query asks for the columns the name needs", () => {
  it("every Census row lists LSADC and NAME in its field map (the service returns only the columns requested — a unit stub that returns every column hid this)", () => {
    for (const k of ["countyUs", "consUs", "cityUs", "townUs"]) {
      expect(JURISDICTION_SOURCES[k].fields.type, k).toBe("LSADC");
      expect(JURISDICTION_SOURCES[k].fields.fullName, k).toBe("NAME");
    }
  });
  it("identify requests those columns in its outFields", async () => {
    const urls = [];
    await identifyJurisdiction(NAPERVILLE[0], NAPERVILLE[1], { cache: createGisCache({ store: store(), now: () => 1_000_000 }), fetchJson: async (u) => { urls.push(String(u)); return { features: [] }; }, roles: ["county", "city"] });
    const q = decodeURIComponent(urls.join(" "));
    expect(q).toMatch(/LSADC/); expect(q).toMatch(/BASENAME/);
  });
});

describe("registry — rows, withheld statistical areas, full-purpose", () => {
  it("the three rows exist, are production, and ask only active governments", () => {
    for (const k of ["countyUs", "cityUs", "townUs"]) { expect(GIS_SOURCES[k].tier).toBe("production"); expect(GIS_SOURCES[k].states.includes("TX")).toBe(false); }
    for (const k of ["cityUs", "townUs"]) expect(GIS_SOURCES[k].where).toBe("FUNCSTAT IN ('A','B','C','E')");
    expect(GIS_SOURCES.cityUs.fullPurposeOnly).toBe(true);
  });
  it("the registry audit has no complaint about them", () => {
    const issues = auditRegistry(GIS_SOURCES, SOURCE_FIXTURES, SOURCE_DOCS).problems.filter((i) => /countyUs|cityUs|townUs/.test(JSON.stringify(i)));
    expect(issues).toEqual([]);
  });
  it("isTigerForm: Mississippi needs the flag (DeSoto keeps its own grammar)", () => {
    expect(isTigerForm("MS", false)).toBe(false); expect(isTigerForm("MS", true)).toBe(true); expect(isTigerForm("FL", false)).toBe(true); expect(isTigerForm("TX", false)).toBe(false);
  });
});
