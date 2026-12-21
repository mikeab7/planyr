// source-scan: reads the Grand Port fixture JSON under test/fixtures, not src/ files
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  identifyJurisdiction, formatJurisdictionBadge, citySourcesForPoint, cityFallbackSourcesForPoint,
  CITY_FALLBACK_SOURCES, CITY_BACKUP_CAVEAT, dropShadowedBackup,
} from "../src/workspaces/site-planner/lib/jurisdiction.js";
import { declaredLimitClassing, classifyCityLimit } from "../src/workspaces/site-planner/lib/cityLimitClass.js";
import { feetToLatLngPair } from "../src/workspaces/site-planner/lib/mapLock.js";
import { replayAreas, freshCache } from "../ui-audit/lib/shapeReplay.js";

/* ⛔ TEXAS CITY-LIMITS BACKUP (2026-12-21): Census TIGERweb answers ONLY when the TxGIO `city` row fails, never outside Texas, never claims
 * full-purpose limits, and a city's own layer (Baytown) outranks it — so Grand Port never reads as full-purpose Baytown. */

const TX_URL = /Texas_City_Boundaries/;
const TIGER_URL = /tigerweb\.geo\.census\.gov.*MapServer\/4/;
const point = (attrsByPoint) => async (url) => {
  const u = new URL(url);
  if (TX_URL.test(url)) throw new Error("simulated TxGIO outage");
  if (TIGER_URL.test(url)) {
    const g = JSON.parse(u.searchParams.get("geometry"));
    const key = `${(+g.y).toFixed(3)},${(+g.x).toFixed(3)}`;
    return { features: (attrsByPoint[key] || []).map((a) => ({ attributes: a })) };
  }
  throw new Error("unexpected service: " + url);
};
const ask = (lat, lng, fetchJson) => identifyJurisdiction(lng, lat, { roles: ["city"], cache: freshCache(), fetchJson });

describe("the backup row's declaration", () => {
  const row = CITY_FALLBACK_SOURCES[0];
  it("declares may-include-limited, NOT fullPurposeOnly, and is never read as unknown", () => {
    expect(row.fullPurposeOnly).toBeUndefined();
    expect(declaredLimitClassing(row)).toMatchObject({ ok: true, kind: "may-include-limited" });
    expect(classifyCityLimit(row, { BASENAME: "Houston" }).id).toBe("full");
  });
  it("is routed only as a fallback for the TxGIO row, and only for a Texas point", () => {
    expect(cityFallbackSourcesForPoint(29.76, -95.37, "city").map((s) => s.id)).toEqual(["cityTxFallback"]);
    expect(cityFallbackSourcesForPoint(35.47, -97.52, "city")).toEqual([]);   // Oklahoma City
    expect(cityFallbackSourcesForPoint(39.74, -104.99, "city")).toEqual([]);  // Denver
    expect(citySourcesForPoint(29.76, -95.37).map((s) => s.id)).not.toContain("cityTxFallback"); // never asked alongside TxGIO
  });
});

describe("a failed TxGIO city fetch falls through to the Census row", () => {
  it("Houston: names the city, says the Census answered, and carries the caveat", async () => {
    const j = await ask(29.76, -95.37, point({ "29.760,-95.370": [{ BASENAME: "Houston", GEOID: "4835000" }] }));
    expect(j.city).toEqual(["Houston"]);
    expect(j.cityBackup.ids).toEqual(["cityTxFallback"]);
    expect(j.cityBackup.caveat).toBe(CITY_BACKUP_CAVEAT);
    const b = formatJurisdictionBadge(j);
    expect(b.text).not.toMatch(/Couldn't check city limits/);
    expect(b.governingCities).toEqual(["Houston"]);
    expect(b.cityBackupNote).toMatch(/Census/);
  });
  it("#38 — Brookshire city point is a city; the Brookshire-ETJ point is NOT a city (Census answers none)", async () => {
    const f = point({ "29.786,-95.952": [{ BASENAME: "Brookshire" }] });
    expect((await ask(29.786, -95.952, f)).city).toEqual(["Brookshire"]);
    const etj = await ask(29.78, -95.98, f);
    expect(etj.city).toEqual([]);
    expect(etj.sources.find((s) => s.id === "city").state).toBe("empty");   // answered "no city" — not "couldn't check"
  });
  it("when the Census fails too, and only then, it says 'Couldn't check city limits'", async () => {
    const dead = async () => { throw new Error("simulated outage"); };
    const j = await ask(29.76, -95.37, dead);
    expect(j.sources.find((s) => s.id === "city").state).toBe("failed");
    expect(formatJurisdictionBadge(j).text).toMatch(/Couldn't check city limits/);
    expect(formatJurisdictionBadge(j).cityBackupNote).toBeNull();
  });
  it("is never asked for a non-Texas point (Colorado keeps its own row)", async () => {
    const asked = [];
    await ask(39.74, -104.99, async (url) => { asked.push(url); return { features: [] }; });
    expect(asked.some((u) => TX_URL.test(u))).toBe(false);   // Colorado's own city row answered; no Texas row, no Census backup
    expect(cityFallbackSourcesForPoint(39.74, -104.99, "city")).toEqual([]);
  });
  it("a healthy TxGIO means the Census is never asked", async () => {
    const asked = [];
    const j = await ask(29.76, -95.37, async (url) => { asked.push(url); return { features: [{ attributes: { city_name: "Houston" } }] }; });
    expect(asked.every((u) => TX_URL.test(u))).toBe(true);
    expect(j.cityBackup).toBeUndefined();
  });
});

describe("a city's own layer outranks the backup (Grand Port)", () => {
  it("dropShadowedBackup removes a city the own layer already named, in any class", () => {
    expect(dropShadowedBackup(["Baytown", "Houston"], [["Baytown"]])).toEqual(["Houston"]);
  });

  const FIX = JSON.parse(fs.readFileSync(path.join(process.cwd(), "test/fixtures/jurisdictionAreas.json"), "utf8"));
  const rec = FIX.sites.find((s) => s.site === "Grand Port");
  const rings = rec.parcels.filter((p) => p.active !== "false").map((p) => p.pts.split(",").map((s) => {
    const [x, y] = s.trim().split(" ").map(Number);
    const [lat, lon] = feetToLatLngPair({ x, y }, rec.origin.lat, rec.origin.lon);
    return [lon, lat];
  }));
  /* TxGIO is down; the Census answers "Baytown" over the same ground Baytown's own layer draws (as the recording's polygons), exactly as measured 2026-12-20. */
  const backupFetch = (opts = {}) => {
    const inner = replayAreas(rec);   // the stand-in for the Census reuses Baytown's polygons, so an outage is simulated here, not inside the replay
    return async (url) => {
      if (opts.failBaytown && /City_of_Baytown_Citizen_Map.*FeatureServer\/12/.test(url)) throw new Error("simulated city_baytown outage");
      if (TX_URL.test(url)) throw new Error("simulated TxGIO outage");
      if (TIGER_URL.test(url)) {
        const r = await inner(url.replace(/https:\/\/tigerweb[^?]*/, "https://example.invalid/City_of_Baytown_Citizen_Map/FeatureServer/12/query"));
        return { features: r.features.map((f) => ({ attributes: { BASENAME: "Baytown" }, geometry: f.geometry })) };
      }
      return inner(url);
    };
  };
  const run = (opts) => identifyJurisdiction(rec.origin.lon, rec.origin.lat, {
    rings, ring: rings[0], roles: ["county", "city", "etj"], parcelIds: rec.parcels.filter((p) => p.active !== "false").map((p) => p.parcelId || p.id),
    cache: freshCache(), fetchJson: backupFetch(opts),
  });
  it("Grand Port with TxGIO down stays limited-purpose Baytown, never full-purpose", async () => {
    const j = await run();
    expect(j.city).toEqual([]);                                   // no full-purpose city
    expect((j.cityLimitedAreas || []).some((a) => a.name === "Baytown" && a.class === "limited")).toBe(true);
    const b = formatJurisdictionBadge(j);
    expect(b.text).not.toMatch(/City of Baytown limits/);
    expect(b.governingCities).toEqual([]);
  });
  it("if Baytown's own layer is ALSO down, the Census answer is used but carries the limited-purpose caveat", async () => {
    const j = await run({ failBaytown: true });
    expect(j.cityBackup).toBeTruthy();
    expect(formatJurisdictionBadge(j).cityBackupNote).toMatch(/limited-purpose/);
  });
});
