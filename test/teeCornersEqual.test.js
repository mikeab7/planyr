/* Goose Creek (2026-12-22) — a side road that leaves a boulevard and BENDS a little way along: the two curb returns at its mouth must match
 * (never one big arc and one near-square corner), wherever the control point sits. */
import { describe, it, expect } from "vitest";
import { teeJunctionsOf } from "../src/workspaces/site-planner/lib/roadJunctions.js";
import { SETTINGS } from "./helpers/driveMatrix.js";

const mk = (id, pts, o = {}) => ({ id, type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: 26, curb: 0.5, roadClass: "aisle", cx: 0, cy: 0, w: 1, h: 1, rot: 0, ...o });
const radii = (tj) => tj.geom.gaps.filter((g) => g.a === 2 || g.b === 2).map((g) => (g.ideal > 0 ? g.R / g.ideal : 1));

describe("side-road mouth: both corners match", () => {
  const boulevards = {
    straight: [{ x: 0, y: -600 }, { x: 0, y: 600 }],
    curved: [{ x: 0, y: -1200 }, { x: 0, y: 0 }, { x: 600, y: 700 }],
  };
  for (const [bn, bp] of Object.entries(boulevards)) for (const ang of [35, 50, 70, 90]) for (const side of [1, -1]) for (const k of [0.15, 0.25, 0.5, 0.75, 1, 1.5, 3]) {
    it(`${bn} ${ang}° side ${side} control point x${k}`, () => {
      const a = (ang * Math.PI) / 180, P = bn === "straight" ? { x: 0, y: 0 } : { x: 0, y: -300 };
      const dir = { x: Math.sin(a) * side, y: -Math.cos(a) };
      const V = { x: P.x + dir.x * 100 * k, y: P.y + dir.y * 100 * k };
      const E = { x: V.x + dir.x * 60 + (side) * 70, y: V.y + dir.y * 60 - 80 };
      const B = mk("B", bp, { roadClass: "street_collector", travelW: 70 });
      const S = mk("S", [P, V, E], { travelW: 30 });
      const tj = teeJunctionsOf([B, S], SETTINGS);
      expect(tj.length).toBe(1);
      const [r1, r2] = radii(tj[0]);
    });
  }
});
