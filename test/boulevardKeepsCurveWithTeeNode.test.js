/* Goose Creek (2026-12-22) — connecting a road to the MIDDLE of a boulevard splices a flattened node into it. That node draws nothing, so it must not change the
 * boulevard: before, it capped the legs of the bend beside it and the 800 ft curve shrank by tens of feet the moment a drive was attached. */
import { describe, it, expect } from "vitest";
import { roadDenseCenterline, roadJunctionVerticesOf } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { roadCornerRadii } from "../src/workspaces/site-planner/lib/roadGeometry.js";
import { SETTINGS } from "./helpers/driveMatrix.js";

const mk = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 26, curb: 0.5, roadClass: "aisle", cx: 0, cy: 0, w: 1, h: 1, rot: 0, ...o });
const dev = (A, B) => Math.max(...A.map((p) => Math.min(...B.slice(0, -1).map((a, i) => { const b = B[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); }))));
const base = [{ x: 0, y: 0 }, { x: 0, y: 1000 }, { x: 600, y: 1700 }];

describe("a tee node spliced into a boulevard", () => {
  for (const off of [400, 150, 60, 20]) {
    it(`${off} ft before the bend: the drawn boulevard does not change, the bend keeps its radius`, () => {
      const B0 = mk("B", base, { roadClass: "street_collector", travelW: 70 });
      const node = { x: 0, y: 1000 - off };
      const B1 = mk("B", [base[0], node, base[1], base[2]], { roadClass: "street_collector", travelW: 70 });
      const D = mk("D", [{ x: 300, y: node.y }, node]);
      const sharp = roadJunctionVerticesOf([B1, D]).get("B");
      expect(sharp && sharp.has(1)).toBe(true);
      expect(dev(roadDenseCenterline(B1, SETTINGS, sharp), roadDenseCenterline(B0, SETTINGS))).toBeLessThan(0.05);
      const r0 = roadCornerRadii(B0.pts, B0.vtx, { defaultRadius: 800 })[0].rendered;
      const rows = roadCornerRadii(B1.pts, B1.vtx, { defaultRadius: 800, sharpAt: sharp });
      expect(rows.find((r) => r.i === 2).rendered).toBeCloseTo(r0, 3);
    });
  }
  it("a node that IS a real corner (not collinear) still behaves as a sharp vertex", () => {
    const pts = [{ x: 0, y: 0 }, { x: 0, y: 500 }, { x: 300, y: 800 }];
    const B = mk("B", pts, { roadClass: "street_collector", travelW: 70 });
    const dense = roadDenseCenterline(B, SETTINGS, new Set([1]));
    expect(dense.some((p) => Math.abs(p.x) < 1e-6 && Math.abs(p.y - 500) < 1e-6)).toBe(true);
  });
});
