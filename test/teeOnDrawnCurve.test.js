/* Goose Creek (2026-12-22) — a road teed into a boulevard INSIDE one of its 800 ft arcs: the drawn line is off the stored polyline there, so the junction used to be
 * built at the stored point (no curb returns, no opening: the drive just butted in). It is now built on the drawn line. */
import { describe, it, expect } from "vitest";
import { teeJunctionsOf } from "../src/workspaces/site-planner/lib/roadJunctions.js";
import { roadDenseCenterline } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { SETTINGS } from "./helpers/driveMatrix.js";

const mk = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 26, curb: 0.5, roadClass: "aisle", cx: 0, cy: 0, w: 1, h: 1, rot: 0, ...o });
const dist = (p, line) => Math.min(...line.slice(0, -1).map((a, i) => { const b = line[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); }));

describe("a tee inside a boulevard's arc", () => {
  for (const at of [850, 900, 950, 1050, 1100]) {
    it(`at ${at}: both curb returns, node on the drawn line`, () => {
      const B = mk("B", [{ x: 0, y: 0 }, { x: 0, y: 1000 }, { x: 600, y: 1700 }], { roadClass: "street_collector", travelW: 70 });
      const t = (at - 1000) / 700, P = at <= 1000 ? { x: 0, y: at } : { x: 600 * t, y: 1000 + 700 * t };
      const D = mk("D", [{ x: P.x + 300, y: P.y - 60 }, P]);
      const tj = teeJunctionsOf([B, D], SETTINGS);
      expect(tj.length).toBe(1);
      expect(tj[0].geom.wedges.length).toBe(2);
      expect(dist(tj[0].T, roadDenseCenterline(B, SETTINGS))).toBeLessThan(0.6);
    });
  }
  it("a straight boulevard is untouched (node stays at the stored point)", () => {
    const B = mk("B", [{ x: 0, y: 0 }, { x: 0, y: 1000 }], { roadClass: "street_collector", travelW: 70 });
    const D = mk("D", [{ x: 300, y: 500 }, { x: 0, y: 500 }]);
    const tj = teeJunctionsOf([B, D], SETTINGS);
    expect(tj[0].T).toEqual({ x: 0, y: 500 });
  });
});

import { drawnTeeNode } from "../src/workspaces/site-planner/lib/roadJunctions.js";
import { planRoadConnect, findRoadConnect } from "../src/workspaces/site-planner/lib/roadGeometry.js";

describe("the drag preview of a connect (display only)", () => {
  const B = () => mk("B", [{ x: 0, y: 0 }, { x: 0, y: 1000 }, { x: 600, y: 1700 }], { roadClass: "street_collector", travelW: 70 });
  it("ring/end land on the DRAWN line, on the dragged road's own axis; straight hosts give none", () => {
    const host = B(), stored = { x: 0, y: 900 }, other = { x: 300, y: 840 };
    const dn = drawnTeeNode(host, stored, { x: other.x - stored.x, y: other.y - stored.y }, SETTINGS, undefined);
    expect(dn).toBeTruthy();
    expect(dist(dn.node, roadDenseCenterline(host, SETTINGS))).toBeLessThan(0.6);
    // collinear with the drive's axis (stored point → other end)
    const cr = (dn.node.x - stored.x) * (other.y - stored.y) - (dn.node.y - stored.y) * (other.x - stored.x);
    expect(Math.abs(cr) / Math.hypot(other.x - stored.x, other.y - stored.y)).toBeLessThan(1e-6);
    const straight = mk("S", [{ x: 0, y: 0 }, { x: 0, y: 1000 }], { roadClass: "street_collector", travelW: 70 });
    expect(drawnTeeNode(straight, { x: 0, y: 500 }, { x: 300, y: 0 }, SETTINGS, undefined)).toBeNull();
  });
  it("what a release SAVES ignores where the preview drew the end: same plan whether the live end sat on the line or on the curve", () => {
    const host = B(), cand = findRoadConnect({ x: 40, y: 900 }, null, [{ ...host, halfW: 35 }], { tolFt: 10, allowInterior: true });
    expect(cand && cand.kind).toBe("interior");
    const mk2 = (end) => ({ id: "D", pts: [{ x: 300, y: 840 }, end], vtx: [{}, {}], travelW: 26, curb: 0.5, roadClass: "aisle" });
    const a = planRoadConnect(mk2({ x: 0, y: 900 }), 1, host, cand, 25, {});
    const b = planRoadConnect(mk2({ x: 17, y: 905 }), 1, host, cand, 25, {});   // a displaced preview end
    expect(b.moving).toEqual(a.moving);
    expect(b.target).toEqual(a.target);
  });
});
