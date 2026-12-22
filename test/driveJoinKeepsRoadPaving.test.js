/* Goose Creek (2026-12-22) — a drive that joins a road-traced parking field must not eat the PAVING of the other roads that run under the field's rectangle.
 * Root cause: the drive's cluster was cut by the field's FULL rectangle (roadNetBuild padCut); the boulevard it tees into lies under that rectangle, so its
 * paving vanished (cream patch with straight edges). The cut is now the field's real, road-traced outline. */
import { describe, it, expect } from "vitest";
import { makeField, SETTINGS, netOf, fieldWorld } from "./helpers/driveMatrix.js";
import { roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import ClipperLib from "clipper-lib";

const SC = 100;
const P = (r) => r.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
function area(op, a, b) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(a.map(P), ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(b.map(P), ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(op, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.reduce((s, p) => s + Math.abs(ClipperLib.Clipper.Area(p)), 0) / (SC * SC);
}
const mk = (id, pts, extra = {}) => {
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return { id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 26, curb: 0.5, roadClass: "aisle", cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), rot: 0, ...extra };
};

describe("a drive joining a road-traced field", () => {
  it("leaves the road it tees into fully paved under the field's rectangle", async () => {
    const f = makeField({ w: 470, h: 120, cx: 235, cy: 60 });
    const W = fieldWorld(f);
    const boulevard = mk("B", [W(40, -100), W(40, 240)], { travelW: 40 });           // runs UNDER the field's left end
    const drive = mk("D", [W(40, -60), W(200, 0)], { travelW: 26, driveTee: { targetId: "F", kind: "parking", returnR: 15, flare: 0 } });
    const alone = await netOf([f, boulevard], SETTINGS);
    const joined = await netOf([f, boulevard, drive], SETTINGS);
    const rect = [[W(0, 0), W(470, 0), W(470, 120), W(0, 120)]];
    const strip = [roadStripRing(boulevard, SETTINGS)];
    const paved = (net) => net.regions.flatMap((r) => (r.region && r.region.outer ? [r.region.outer] : []));
    const inRect = area(ClipperLib.ClipType.ctIntersection, strip, rect);
    expect(inRect).toBeGreaterThan(100);
    const before = area(ClipperLib.ClipType.ctIntersection, paved(alone.net), rect);
    const after = area(ClipperLib.ClipType.ctIntersection, paved(joined.net), rect);
    expect(after).toBeGreaterThan(before - 1);   // the drive adds paving there, never removes the boulevard's
  });
});

const ST0 = { ...SETTINGS, parkSetbackFt: 0 };   // keep-back 0: a lapping road trims nothing
describe("a drive joining an UNTRIMMED field beside a road that overlaps its rectangle", () => {
  it("leaves the road's paving over the rectangle's top edge (the missing patch on the north road)", async () => {
    const f = makeField({ w: 300, h: 120, cx: 150, cy: 60 });
    const W = fieldWorld(f);
    const north = mk("N", [W(-60, -12.5), W(400, -12.5)], { travelW: 26 });           // its south edge laps into the field's top
    const boulevard = mk("B", [W(-60, -100), W(-60, 240)], { travelW: 40 });
    const drive = mk("D", [W(-60, 60), W(0, 60)], { travelW: 26, driveTee: { targetId: "F", kind: "parking", returnR: 15, flare: 0 } });
    const rect = [[W(0, 0), W(300, 0), W(300, 120), W(0, 120)]];
    const paved = (net) => net.regions.flatMap((r) => (r.region && r.region.outer ? [r.region.outer] : []));
    const before = area(ClipperLib.ClipType.ctIntersection, paved((await netOf([f, north, boulevard], ST0)).net), rect);
    const after = area(ClipperLib.ClipType.ctIntersection, paved((await netOf([f, north, boulevard, drive], ST0)).net), rect);
    expect(before).toBeGreaterThan(20);
    expect(after).toBeGreaterThan(before - 1);
  });
});
