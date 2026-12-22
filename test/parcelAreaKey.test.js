import { describe, it, expect } from "vitest";
import { parcelAreaKey } from "../src/workspaces/site-planner/lib/parcelAreaKey.js";

const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
const base = [{ id: "a", points: sq, stroke: "#000" }, { id: "b", points: sq, active: false }];

describe("parcelAreaKey", () => {
  it("does not change for a colour / weight / name / opacity edit", () => {
    const k = parcelAreaKey(base);
    expect(parcelAreaKey([{ ...base[0], stroke: "#f00", sbColor: "#0f0", weight: 3, name: "x", fillOpacity: 0.5 }, base[1]])).toBe(k);
  });
  it("changes when the outline, active flag, id or exceptions change", () => {
    const k = parcelAreaKey(base);
    expect(parcelAreaKey([{ ...base[0], points: [...sq.slice(0, 3), { x: 0, y: 11 }] }, base[1]])).not.toBe(k);
    expect(parcelAreaKey([{ ...base[0], active: false }, base[1]])).not.toBe(k);
    expect(parcelAreaKey([{ ...base[0], id: "z" }, base[1]])).not.toBe(k);
    expect(parcelAreaKey([{ ...base[0], exceptions: [{ pts: sq }] }, base[1]])).not.toBe(k);
    expect(parcelAreaKey([base[0]])).not.toBe(k);
  });
  it("treats a missing active flag as active", () => {
    expect(parcelAreaKey([{ id: "a", points: sq }])).toBe(parcelAreaKey([{ id: "a", points: sq, active: true }]));
  });
});
