import { describe, it, expect } from "vitest";
import fs from "node:fs";

// source-scan: the casing is JSX inside a 20k-line component; no pure seam to call, so guard the attribute text.
// A line at 0% opacity must vanish: its dark casing (halo) takes the same opacity as the line.
const src = fs.readFileSync("src/workspaces/site-planner/SitePlanner.jsx", "utf8");
const tag = (id) => src.split("\n").find((l) => l.includes(`data-testid="${id}"`)) || "";

describe("casing follows the line's opacity", () => {
  it("setback casing", () => expect(tag("setback-casing")).toContain("strokeOpacity={sbs.opacity}"));
  it("paving casing", () => expect(tag("paving-casing")).toContain("strokeOpacity={pc.sbOpacity ?? 1}"));
  it("parcel boundary casing", () => {
    const i = src.indexOf('data-testid="parcel-casing"');
    expect(src.slice(i, i + 300)).toContain("strokeOpacity={pc.strokeOpacity ?? 1}");
  });
});
