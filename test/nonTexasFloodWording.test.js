import { describe, it, expect } from "vitest";
import { yieldVerdictStrip } from "../src/workspaces/site-planner/lib/yieldVerdicts.js";
import { navd88Note, NAVD88_NOTE } from "../src/workspaces/site-planner/lib/floodplainMitigation.js";
import { outsideFloodplainFfeNote, OUTSIDE_FLOODPLAIN_FFE_NOTE } from "../src/workspaces/site-planner/lib/buildability.js";
import { POND_FLOOD_NOTES } from "../src/workspaces/site-planner/lib/pondInspectorCopy.js";

// Texas-only wording (Houston subsidence, "county FFE rule") must never show on an Ohio site,
// and a Texas site must read exactly as before.
describe("non-Texas flood wording", () => {
  it("datum note: Texas (or unknown state) keeps the Houston line, every other state drops it", () => {
    expect(navd88Note("TX")).toBe(NAVD88_NOTE);
    expect(navd88Note(null)).toBe(NAVD88_NOTE);
    expect(NAVD88_NOTE).toMatch(/Houston/);
    for (const st of ["OH", "CO", "GA"]) { expect(navd88Note(st)).not.toMatch(/Houston|subsidence/); expect(navd88Note(st)).toMatch(/NAVD88.*NGVD29/); }
    expect(POND_FLOOD_NOTES.datumGeneric).not.toMatch(/Houston|subsidence/);
    expect(POND_FLOOD_NOTES.datum).toMatch(/Houston/);
  });
  it("outside-floodplain note: Texas unchanged, Ohio says no rule is modeled", () => {
    expect(outsideFloodplainFfeNote("TX")).toBe(OUTSIDE_FLOODPLAIN_FFE_NOTE);
    expect(outsideFloodplainFfeNote("OH")).not.toMatch(/county FFE rule applies/);
    expect(outsideFloodplainFfeNote("OH")).toMatch(/No floodplain FFE rule is modeled/);
  });
  it("Buildability row: Ohio never reads 'FFE rule not settled'; Texas still does", () => {
    const bb = { ffe: { status: "no_rule", outsideFloodplain: true }, flags: [] };
    const admin = { unresolved: false, split: true, unmodelledCandidates: [{ label: "Mason" }] };
    const ffe = (state) => yieldVerdictStrip({ siteStateId: state, buildability: bb, administrator: admin, floodChecked: true, req: null }).find((r) => r.key === "ffe");
    expect(ffe("OH").sentence).toBe("no FFE rule modeled");
    expect(ffe("TX").sentence).toBe("FFE rule not settled");
  });
});
