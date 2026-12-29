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

/* Goose Creek (2026-12-29) — "why is this green box coming back on the road": a drive entering a lot near its corner cut a strip past that corner out of its whole
 * road cluster, so the road running past the lot lost a rectangle of paving. Every side, both corners, turned or not, plain and shaped, several gaps and setbacks. */
describe("a drive entering near a lot's corner never bites the road running past that corner", () => {
  const S0 = SETTINGS;
  const missing = (net, rings, inside) => {   // paving `rings` own outside the lot that nothing paints
    const own = new ClipperLib.Paths(), c = new ClipperLib.Clipper();
    c.AddPaths(rings.map(P), ClipperLib.PolyType.ptSubject, true); c.AddPaths([inside].map(P), ClipperLib.PolyType.ptClip, true);
    c.Execute(ClipperLib.ClipType.ctDifference, own, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const d = new ClipperLib.Clipper(), out = new ClipperLib.Paths();
    d.AddPaths(own, ClipperLib.PolyType.ptSubject, true);
    for (const r of net.regions) d.AddPaths([r.region.outer, ...(r.region.holes || [])].map(P), ClipperLib.PolyType.ptClip, true);
    d.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
    return out.reduce((s, q) => s + Math.abs(ClipperLib.Clipper.Area(q)), 0) / (SC * SC);
  };
  const scene = ({ side, near, gap, rot, shaped, setback }) => {
    // a lot whose entered face is `side`; the drive meets it near one end (`near`), the past road runs along the neighbouring side `gap` ft off
    const wide = side === "l" || side === "r", L = 300, D = 240, w = wide ? D : L, h = wide ? L : D;
    const f = makeField({ w, h, cx: 0, cy: 0, rot });
    f.cfg = { ...(f.cfg || {}), parkSetbackFt: setback, ...(shaped ? { shape: { w, h, pts: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h - 1 }, { x: w - 1, y: h }, { x: 0, y: h }] } } : {}) };
    const W = fieldWorld(f), run = L, s = near === "start" ? 22 : run - 22, past = near === "start" ? -gap - 20.5 : run + gap + 20.5;
    const at = (t, out) => (side === "l" ? W(-out, t) : side === "r" ? W(w + out, t) : side === "t" ? W(t, -out) : W(t, h + out));   // t along the face, out away from the lot
    const spine = mk("B", [at(near === "start" ? L : 0, 180), at(s, 180), at(past, 180)], { travelW: 40 });
    const pastRoad = mk("N", [at(past, 180), at(past, -200)], { travelW: 40 });
    const drive = mk("D", [at(s, 180), at(s, 0)], { travelW: 40, driveTee: { targetId: f.id, kind: "parking", returnR: 15, flare: 0 } });
    return { f, spine, pastRoad, drive, ring: [W(0, 0), W(w, 0), W(w, h), W(0, h)] };
  };
  for (const side of ["l", "r", "t", "b"]) for (const near of ["start", "end"]) for (const rot of [0, 88.5]) {
    it(`side ${side}, ${near} corner, turned ${rot}`, async () => {
      for (const shaped of [false, true]) for (const gap of [2, 12, 30]) for (const setback of [0, 5, 20]) {
        const k = scene({ side, near, gap, rot, shaped, setback }), { net } = await netOf([k.f, k.spine, k.pastRoad, k.drive], S0);
        expect(net.regions.length).toBeGreaterThan(0);
        expect(missing(net, [roadStripRing(k.spine, S0), roadStripRing(k.pastRoad, S0)], k.ring), JSON.stringify({ shaped, gap, setback })).toBeLessThan(8);
      }
    });
  }
  it("…nor out of the drive's own earlier leg, when it comes along one side and hooks into the next", async () => {
    const f = makeField({ w: 300, h: 240, cx: 0, cy: 0 }), W = fieldWorld(f);
    const drive = mk("D", [W(250, -24), W(-60, -24), W(-60, 20), W(0, 20)], { travelW: 26, driveTee: { targetId: f.id, kind: "parking", returnR: 15, flare: 0 } });
    const { net } = await netOf([f, drive], S0);
    const leg = roadStripRing({ ...drive, pts: [W(250, -24), W(2, -24)], vtx: [{}, {}] }, S0);
    expect(missing(net, [leg], [W(0, 0), W(300, 0), W(300, 240), W(0, 240)])).toBeLessThan(8);
  });
  it("still draws the passing road's edge line along the lot's corner", async () => {
    const k = scene({ side: "l", near: "start", gap: 12, rot: 0, shaped: true, setback: 20 }), { net } = await netOf([k.f, k.spine, k.pastRoad, k.drive], S0);
    const W = fieldWorld(k.f), len = net.regions.flatMap((r) => r.edge).reduce((t, l) => t + l.slice(1).reduce((q, b, i) => { const a = l[i], y = W(0, -12).y; return q + (Math.abs(a.y - y) < 0.1 && Math.abs(b.y - y) < 0.1 ? Math.max(0, Math.min(Math.max(a.x, b.x), W(60, 0).x) - Math.max(Math.min(a.x, b.x), W(0, 0).x)) : 0); }, 0), 0);
    expect(len).toBeGreaterThan(59);
  });
});
