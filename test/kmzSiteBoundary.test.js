/* The SITE BOUNDARY in every exported Google Earth file is bright and heavy (owner 2026-12-22), and the plan's screen look is not touched. */
import { describe, it, expect } from "vitest";
import { siteToFeatures, buildKml } from "../src/workspaces/site-planner/lib/kmzExport.js";
import { siteOutlineRegions, siteOutlineRings } from "../src/workspaces/site-planner/lib/siteOutline.js";
import { SITE_BOUNDARY_COLOR, SITE_BOUNDARY_WIDTH, LOT_LINE_WIDTH } from "../src/shared/kml/siteBoundaryStyle.js";
import { siteRecordFeatures, buildKml as buildRecordKml } from "../src/shared/comps/lib/kmlExport.js";
import { siteRecordKmlFeatures } from "../src/shared/comps/lib/siteRecordKml.js";
import { LOOK_BUILTIN } from "../src/workspaces/site-planner/lib/parcelLook.js";

const ident = (p) => [p.x, p.y];
const box = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const lot = (id, ring, extra = {}) => ({ id, active: true, points: ring, ...extra });
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p.x * q.y - q.x * p.y; }, 0)) / 2;
const boundary = (parcels, els = []) => siteToFeatures({ parcels, els, settings: {} }, ident).filter((f) => f.folder.includes("Boundary"));
const heavy = (fs) => fs.filter((f) => f.geom === "line");

describe("site-plan KMZ: the boundary", () => {
  it("one lot: its polygon, plus one heavy bright line on the same corners", () => {
    const fs = boundary([lot("a", box(0, 0, 1000, 800), { addr: "123 Main" })]);
    expect(fs.map((f) => [f.geom, f.name])).toEqual([["polygon", "123 Main"], ["line", "Site boundary"]]);
    expect(heavy(fs)[0].coords).toEqual([[0, 0], [1000, 0], [1000, 800], [0, 800], [0, 0]]);
    expect(heavy(fs)[0].style).toMatchObject({ line: SITE_BOUNDARY_COLOR, lineWidth: SITE_BOUNDARY_WIDTH });
  });
  it("several touching lots: ONE heavy outline round all of them, light lines between", () => {
    const fs = boundary([lot("a", box(0, 0, 500, 800)), lot("b", box(500, 0, 1000, 800)), lot("c", box(0, 800, 1000, 1200))]);
    expect(fs.filter((f) => f.geom === "polygon").map((f) => f.style.lineWidth)).toEqual([LOT_LINE_WIDTH, LOT_LINE_WIDTH, LOT_LINE_WIDTH]);
    expect(heavy(fs)).toHaveLength(1);
    expect(LOT_LINE_WIDTH).toBeLessThan(SITE_BOUNDARY_WIDTH);
  });
  it("is the last thing in the file, so pavement on the property line cannot cover it", () => {
    const fs = siteToFeatures({ parcels: [lot("a", box(0, 0, 1000, 800))], els: [{ id: "p", type: "paving", cx: 500, cy: 20, w: 900, h: 40, rot: 0 }], settings: {} }, ident);
    expect(fs.at(-1).name).toBe("Site boundary");
  });
  it("a colour, weight or fill picked for the plan does not dim it, and is not written to", () => {
    const pc = lot("a", box(0, 0, 1000, 800), { stroke: "#0729cf", weight: 0.5, fill: "#ff8800", fillOpacity: 0.4 });
    const before = JSON.stringify(pc);
    const kml = buildKml("t", boundary([pc]));
    expect(kml).toContain(`<color>ff00ffff</color><width>${SITE_BOUNDARY_WIDTH}</width>`); // KML is aabbggrr: opaque yellow
    expect(kml).not.toMatch(/cf2907/i);
    expect(JSON.stringify(pc)).toBe(before);
    expect(LOOK_BUILTIN.boundary.weightPx).toBe(1.5); // the canvas default is its own
  });
  it("a lot switched off is not part of the outline; no lots means no boundary", () => {
    const fs = boundary([lot("a", box(0, 0, 500, 500)), lot("b", box(500, 0, 900, 500), { active: false })]);
    expect(Math.max(...heavy(fs)[0].coords.map((c) => c[0]))).toBe(500);
    expect(boundary([])).toEqual([]);
  });
});

describe("siteOutlineRegions", () => {
  it("closes survey slop between lots without trimming a corner", () => {
    const [r, ...rest] = siteOutlineRegions([box(0, 0, 500, 800), box(502, 0, 1000, 800)]);
    expect(rest).toEqual([]);
    expect(r.holes).toEqual([]);
    expect(area(r.outer)).toBeCloseTo(800000, -1);
    for (const c of [[0, 0], [1000, 0], [1000, 800], [0, 800]]) expect(r.outer.some((p) => Math.hypot(p.x - c[0], p.y - c[1]) < 0.05)).toBe(true);
  });
  it("keeps a needle-sharp corner", () => {
    const tip = { x: 4000, y: 100 };
    const [r] = siteOutlineRegions([[{ x: 0, y: 0 }, tip, { x: 0, y: 200 }], box(-500, 0, 0, 200)]);
    expect(r.outer.some((p) => Math.hypot(p.x - tip.x, p.y - tip.y) < 0.05)).toBe(true);
  });
  it("lots across a road stay two outlines", () => {
    expect(siteOutlineRegions([box(0, 0, 500, 500), box(560, 0, 1000, 500)])).toHaveLength(2);
    expect(boundary([lot("a", box(0, 0, 500, 500)), lot("b", box(560, 0, 1000, 500))]).filter((f) => f.geom === "line").map((f) => f.name)).toEqual(["Site boundary 1", "Site boundary 2"]);
  });
  it("an out-parcel in the middle is outlined too", () => {
    const ring = [box(0, 0, 900, 300), box(0, 600, 900, 900), box(0, 300, 300, 600), box(600, 300, 900, 600)];
    const rings = siteOutlineRings(ring);
    expect(rings).toHaveLength(2);
    expect(area(rings[1])).toBeCloseTo(90000, -1);
  });
  it("a hand-drawn boundary over the county lots, either winding, is one outline", () => {
    expect(siteOutlineRings([box(0, 0, 500, 500), box(500, 0, 1000, 500).reverse(), box(-1, -1, 1001, 501)])).toHaveLength(1);
  });
  it("raw state-plane coordinates survive", () => {
    const o = [3100000, 13800000];
    const [r] = siteOutlineRegions([box(o[0], o[1], o[0] + 500, o[1] + 500), box(o[0] + 500, o[1], o[0] + 900, o[1] + 500)]);
    expect(area(r.outer)).toBeCloseTo(450000, -1);
  });
  it("junk in, nothing out", () => {
    expect(siteOutlineRegions([null, [], [{ x: 0, y: 0 }], [{ x: NaN, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }]])).toEqual([]);
  });
});

describe("site-record KMZ (the Map's right-click) draws the same boundary", () => {
  const sq = [[-95.8, 29.8], [-95.79, 29.8], [-95.79, 29.81], [-95.8, 29.81]];
  it("the site's own lots", () => {
    const fs = siteRecordFeatures({ parcel: { rings: [{ ring: sq, name: "Lot" }], outline: [sq] }, comps: [] });
    expect(fs.filter((f) => f.geom === "line").map((f) => f.name)).toEqual(["Site boundary"]);
    expect(buildRecordKml("t", fs)).toContain(`<color>ff00ffff</color><width>${SITE_BOUNDARY_WIDTH}</width>`);
  });
  it("without a computed outline, every lot is still heavy", () => {
    const fs = siteRecordFeatures({ parcel: { rings: [{ ring: sq, name: "1" }, { ring: sq.map(([x, y]) => [x + 1, y]), name: "2" }] }, comps: [] });
    expect(fs.filter((f) => f.geom === "line")).toHaveLength(2);
  });
  it("a comp's own parcel, when the site has none drawn; the record's tint stays", () => {
    const comp = { id: "c", title: "Lease", compType: "lease", anchor: { kind: "parcel", lat: 29.805, lon: -95.795, parcelApn: "1", acreageAc: 20, parcelGeom: { type: "Polygon", coordinates: [[...sq, sq[0]]] } } };
    const fs = siteRecordKmlFeatures({ siteName: "S", comps: [comp] });
    const poly = fs.find((f) => f.geom === "polygon"), line = fs.find((f) => f.geom === "line");
    expect(poly.style.fill).toBeTruthy();
    expect(poly.style.line).toBe(SITE_BOUNDARY_COLOR);
    expect(line.style.lineWidth).toBe(SITE_BOUNDARY_WIDTH);
  });
});
