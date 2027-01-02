// source-scan: the last block reads SearchBox.jsx as text to pin the fair-use rule (the geocoder is never called as-you-type).
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { lookupUrl, isStreet, kindForLookup, fromNominatim, nearSame, lookupPlaces, _clearLookupCache, LOOKUP_LIMIT, SAME_PLACE_KM } from "../src/workspaces/food/lib/placeLookup.js";

const ARCHES = { osm_type: "relation", osm_id: 9001, lat: "38.7331", lon: "-109.5925", name: "Arches National Park", display_name: "Arches National Park, Grand County, Utah, United States", category: "boundary", type: "national_park", address: { county: "Grand County", state: "Utah", country: "United States" } };

describe("placeLookup: look a place up everywhere", () => {
  beforeEach(() => _clearLookupCache());

  it("builds a whole-world request with no map-view bias, and drops ordinary streets", () => {
    const u = new URL(lookupUrl("  banff "));
    expect(u.hostname).toBe("nominatim.openstreetmap.org");
    expect(u.searchParams.get("q")).toBe("banff");
    expect(Number(u.searchParams.get("limit"))).toBeGreaterThan(LOOKUP_LIMIT);
    expect(u.searchParams.get("viewbox")).toBeNull(); // a Houston view must not put "Banff Street, Houston" above Banff
    expect(u.searchParams.get("countrycodes")).toBeNull();
    expect(isStreet({ category: "highway", type: "residential" })).toBe(true);
    expect(isStreet({ category: "highway", type: "path" })).toBe(false);
    expect(isStreet({ category: "boundary", type: "national_park" })).toBe(false);
  });

  it("guesses the kind, and says other when unsure", () => {
    expect(kindForLookup({ category: "boundary", type: "national_park" })).toBe("trip");
    expect(kindForLookup({ category: "place", type: "town" })).toBe("trip");
    expect(kindForLookup({ category: "highway", type: "path" })).toBe("hike");
    expect(kindForLookup({ category: "natural", type: "peak" })).toBe("hike");
    expect(kindForLookup({ category: "highway", type: "cycleway" })).toBe("bike");
    expect(kindForLookup({ category: "natural", type: "beach" })).toBe("water");
    expect(kindForLookup({ category: "waterway", type: "anything" })).toBe("water");
    expect(kindForLookup({ category: "tourism", type: "viewpoint" })).toBe("view");
    expect(kindForLookup({ category: "tourism", type: "hotel" })).toBe("other");
    expect(kindForLookup({})).toBe("other");
  });

  it("turns a geocoder row into a listable, saveable row", () => {
    const r = fromNominatim(ARCHES);
    expect(r).toMatchObject({ kind: "lookup", id: "lookup:relation/9001", name: "Arches National Park", lat: 38.7331, lon: -109.5925, expKind: "trip", region: "Grand County, Utah, United States" });
    expect(r.address).toBe("National park · Grand County, Utah, United States");
    expect(fromNominatim({ ...ARCHES, name: "", display_name: "Moab, Utah" }).name).toBe("Moab");
    expect(fromNominatim({ ...ARCHES, lat: "x" })).toBeNull();
    expect(fromNominatim({ lat: "1", lon: "2" })).toBeNull();
    // the region never repeats the place's own name
    expect(fromNominatim({ lat: "1", lon: "2", name: "Utah", category: "boundary", type: "administrative", addresstype: "state", address: { state: "Utah", country: "United States" } })).toMatchObject({ region: "United States", typeWord: "State" });
  });

  it("recognises a place he already saved (same name, close by) and nothing else", () => {
    const row = fromNominatim(ARCHES);
    const here = { id: "a", name: "arches national park", lat: 38.74, lon: -109.59 };
    const far = { id: "b", name: "Arches National Park", lat: 30, lon: -95 };
    const other = { id: "c", name: "Canyonlands", lat: 38.7331, lon: -109.5925 };
    expect(nearSame(row, [far, other, here])).toBe(here);
    expect(nearSame(row, [far, other])).toBeNull();
    expect(nearSame(row, [])).toBeNull();
    expect(SAME_PLACE_KM).toBeGreaterThan(0);
  });

  it("answers, de-duplicates and caches; a failure is an error, never an empty answer", async () => {
    let calls = 0;
    const ok = async () => { calls++; return { ok: true, json: async () => [{ lat: "29.7", lon: "-95.4", name: "Arches Street", category: "highway", type: "residential" }, ARCHES, { ...ARCHES, osm_id: 9009 }, { lat: "1", lon: "2" }] }; };
    const a = await lookupPlaces("Arches", { lat: 38, lon: -109 }, { fetchImpl: ok });
    expect(a.error).toBeNull();
    expect(a.data.map((r) => r.name)).toEqual(["Arches National Park"]);
    const b = await lookupPlaces("arches", { lat: 38.2, lon: -109.1 }, { fetchImpl: ok });
    expect(b.cached).toBe(true);
    expect(calls).toBe(1);
    const down = await lookupPlaces("zion", null, { fetchImpl: async () => ({ ok: false, status: 503 }) });
    expect(down.data).toEqual([]);
    expect(down.error).toMatch(/didn't load/);
    const thrown = await lookupPlaces("bryce", null, { fetchImpl: async () => { throw new Error("offline"); } });
    expect(thrown.error).toMatch(/didn't load/);
    // a failure is not remembered: the retry asks again
    const again = await lookupPlaces("zion", null, { fetchImpl: ok });
    expect(again.error).toBeNull();
    expect((await lookupPlaces("  ", null, { fetchImpl: ok })).data).toEqual([]);
  });

  it("the search box only looks up on a press (the geocoder's fair-use rule)", () => {
    const src = readFileSync(new URL("../src/workspaces/food/components/SearchBox.jsx", import.meta.url), "utf8");
    const calls = src.match(/\blookup\(/g) || [];
    expect(calls.length).toBe(1);
    expect(src).toMatch(/const runLookup = async \(\) => \{[\s\S]*?await lookup\(trimmed, center\)/);
    expect(src).toMatch(/onClick=\{runLookup\}/);
    expect(src).not.toMatch(/useEffect\([^)]*runLookup/);
  });
});
