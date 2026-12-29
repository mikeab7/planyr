/* B2671462 — `coverer` (lib/parkingRoadTrim.js) must give EXACTLY the answer `areaOf(meet([rect], paths))` gave: it is only a shortcut for the stalls an edge does not
 * touch. Compared bit for bit on seeded random regions (convex, concave, with holes, abutting and collinear edges, empty, disjoint) and random stalls, many of them
 * snapped to the same grid as the region so rectangles touch edges, run along them and share corners. */
import { describe, it, expect } from "vitest";
import ClipperLib from "clipper-lib";
import { coverer } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";

const SC = 100;
const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
const rectRing = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
function slow(rect, paths) {
  const c = new ClipperLib.Clipper();
  c.AddPaths([toPath(rectRing(...rect))], ClipperLib.PolyType.ptSubject, true);
  if (paths.length) c.AddPaths(paths, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.reduce((s, p) => s + ClipperLib.Clipper.Area(p), 0) / (SC * SC);
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

describe("coverer = areaOf(meet([rect], paths)), exactly", () => {
  it("matches Clipper on seeded random regions and stalls", () => {
    const R = rng(20261222);
    let slowHits = 0, fastIn = 0, fastOut = 0;
    for (let trial = 0; trial < 160; trial++) {
      const g = R() < 0.5 ? 5 : 0.01;                                   // snapped to a coarse grid (edges touch stalls) or fine
      const snap = (v) => (g === 0.01 ? Math.round(v * 100) / 100 : Math.round(v / g) * g);
      const paths = [];
      const kind = Math.floor(R() * 5);
      if (kind === 0) { /* empty */ }
      else if (kind === 1) { const n = 3 + Math.floor(R() * 9); const ring = Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, r = 20 + R() * 60; return { x: snap(100 + Math.cos(a) * r), y: snap(100 + Math.sin(a) * r) }; }); paths.push(toPath(ring)); }
      else if (kind === 2) { paths.push(toPath(rectRing(snap(20), snap(20), snap(180), snap(180)))); const h = toPath(rectRing(snap(60), snap(60), snap(120), snap(130))); h.reverse(); paths.push(h); }   // a hole
      else if (kind === 3) { paths.push(toPath(rectRing(snap(10), snap(10), snap(90), snap(90)))); paths.push(toPath(rectRing(snap(90), snap(40), snap(170), snap(150)))); }   // abutting
      else { paths.push(toPath([{ x: snap(0), y: snap(100) }, { x: snap(200), y: snap(60) }, { x: snap(200), y: snap(140) }])); }   // a slanted wedge
      const cover = coverer(paths);
      for (let i = 0; i < 60; i++) {
        const x0 = snap(R() * 190 - 10), y0 = snap(R() * 190 - 10), w = snap(R() * 25) || g, h = snap(R() * 25) || g;
        const rect = [x0, y0, x0 + w, y0 + h];
        const want = slow(rect, paths), got = cover(...rect);
        expect(got).toBe(want);
        if (want === 0) fastOut++; else if (want === ((Math.round((x0 + w) * SC) - Math.round(x0 * SC)) * (Math.round((y0 + h) * SC) - Math.round(y0 * SC))) / (SC * SC)) fastIn++; else slowHits++;
      }
    }
    expect(fastIn).toBeGreaterThan(50); expect(fastOut).toBeGreaterThan(50); expect(slowHits).toBeGreaterThan(50);   // every branch was exercised
  });
  it("answers a degenerate rectangle and an empty region with 0", () => {
    expect(coverer([])(0, 0, 10, 10)).toBe(0);
    expect(coverer([toPath(rectRing(0, 0, 100, 100))])(5, 5, 5, 20)).toBe(0);
  });
});
