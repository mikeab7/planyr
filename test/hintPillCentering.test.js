import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { NOTICE_BOTTOM } from "../src/shared/ui/FloatingNotice.jsx";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("hint pills are centred through ONE shared component (owner 2026-12-16)", () => {
  const card = read("src/shared/ui/NoticeCard.jsx");
  it("HintPill is a flex row centred both ways, text centred when it wraps", () => {
    const i = card.indexOf("export function HintPill");
    const body = card.slice(i);
    expect(body).toMatch(/display: "flex"/);
    expect(body).toMatch(/alignItems: "center"/);
    expect(body).toMatch(/justifyContent: "center"/);
    expect(body).toMatch(/textAlign: "center"/);
  });
  it("the Select-parcels hint and the coverage-map hint both use it, not a bare block div", () => {
    expect(read("src/workspaces/site-planner/MapFinder.jsx")).toMatch(/<HintPill data-testid="select-parcels-tip"/);
    expect(read("src/workspaces/admin/ParcelCoverageSection.jsx")).toMatch(/<HintPill role="status" data-testid="parcel-coverage-hint"/);
  });
});

describe("bottom notices clear the map's coordinates/elevation chip", () => {
  it("the shared notice sits above the chip (chip bottom 8 + ~24 tall)", () => {
    expect(NOTICE_BOTTOM).toBeGreaterThanOrEqual(8 + 24);
  });
});
