// source-scan: reads the recorded Grand Port fixture JSON under test/fixtures, not src/ files
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { feetToLatLngPair } from "../src/workspaces/site-planner/lib/mapLock.js";
import { areaShare, ringsAsPolygons, esriPolygons, metresPerDegree } from "../src/workspaces/site-planner/lib/jurisdictionShare.js";

/* A sliver of misaligned boundary is not a second jurisdiction (owner, 2026-12-22, Grand Port "99% by area"). WIDTH and POSITION decide,
 * never percent alone: a thin ribbon hugging the site edge snaps; a real block, a mid-site corridor, a wide belt do not. */
const ref = [-95, 30];
const m = metresPerDegree(30);
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => [ref[0] + x / m.lon, ref[1] + y / m.lat]);
const poly = (...b) => ringsAsPolygons([box(...b)]);
const SITE = poly(0, 0, 1000, 1000);           // 1 km square = 100 ha

describe("edge slivers snap, real pieces never do", () => {
  it("a thin ribbon missing along the edge: 99.6% inside reads whole", () => {
    const r = areaShare(SITE, poly(-50, -50, 1050, 996), ref);
    expect(r.rawShare).toBeCloseTo(0.996, 3);
    expect(r.share).toBe(1);
    expect(r.sliverSnapped).toBe("out");
  });
  it("a thin ribbon INSIDE the clip along the edge reads as none", () => {
    const r = areaShare(SITE, poly(-50, 997, 1050, 1100), ref);
    expect(r.rawShare).toBeCloseTo(0.003, 3);
    expect(r.share).toBe(0);
    expect(r.sliverSnapped).toBe("in");
  });
  it("a REAL small overlap (a compact 2% block) stays visible", () => {
    const block = areaShare(SITE, poly(0, 0, 150, 150), ref);          // 2.25%, wide
    expect(block.share).toBeCloseTo(0.0225, 3);
    expect(block.sliverSnapped).toBe(null);
  });
  it("a belt wider than the width limit stays: 20 m deep strip is a real piece", () => {
    const r = areaShare(SITE, poly(-50, -50, 1050, 1000 - 20), ref);   // 2% , 20 m deep
    expect(r.share).toBeCloseTo(0.98, 2);
    expect(r.sliverSnapped).toBe(null);
  });
  it("a thin corridor through the MIDDLE is a real strip, not an edge sliver", () => {
    // clip = left half + right half with a 4 m gap down the middle
    const r = areaShare(SITE, poly(-50, -50, 498, 1050).concat(poly(502, -50, 1050, 1050)), ref);
    expect(r.rawShare).toBeCloseTo(0.996, 3);
    expect(r.sliverSnapped).toBe(null);
    expect(r.share).toBeCloseTo(0.996, 3);
  });
  it("a true split is untouched", () => {
    const r = areaShare(SITE, poly(-50, -50, 500, 1050), ref);
    expect(r.share).toBeCloseTo(0.5, 3);
    expect(r.sliverSnapped).toBe(null);
  });
  it("the raw share is always kept and noSliver restores the published number", () => {
    const r = areaShare(SITE, poly(-50, -50, 1050, 996), ref, { noSliver: true });
    expect(r.share).toBeCloseTo(0.996, 3);
  });
});

describe("Grand Port, recorded Baytown layer: 99.1% is a 13-ft ribbon, so the lot is wholly in the annexation", () => {
  const FIX = JSON.parse(fs.readFileSync("test/fixtures/jurisdictionAreas.json", "utf8"));
  const rec = FIX.sites.find((s) => s.site === "Grand Port");
  const p = rec.parcels.find((q) => q.id === "e1454605dvngtd");
  const ring = p.pts.split(",").map((s) => { const [x, y] = s.trim().split(" ").map(Number); const [la, lo] = feetToLatLngPair({ x, y }, rec.origin.lat, rec.origin.lon); return [lo, la]; });
  const clip = rec.answers.city_baytown.features.filter((f) => (f.attributes.FEATURE || f.attributes.NAME) === "LIMITED ANNEXATION").flatMap((f) => esriPolygons(f.geometry));
  it("snaps to whole, raw stays 99.1%", () => {
    const o = [rec.origin.lon, rec.origin.lat];
    const r = areaShare(ringsAsPolygons([ring]), clip, o);
    expect(r.rawShare * 100).toBeCloseTo(99.06, 1);
    expect(r.share).toBe(1);
  });
});
