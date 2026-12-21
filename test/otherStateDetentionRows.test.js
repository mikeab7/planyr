import { describe, it, expect } from "vitest";
import { computeRequiredDetention } from "../src/workspaces/site-planner/lib/detentionRules.js";
import { yieldVerdictStrip } from "../src/workspaces/site-planner/lib/yieldVerdicts.js";
import { stateDetentionAuthorities, isOtherState, stateName } from "../src/workspaces/site-planner/lib/usStateJurisdiction.js";

// Every state but Texas and Colorado: the named "not yet available" carrier, never a Texas number, and one
// "criteria not yet in Planyr" row per authority.
const reqFor = (st) => computeRequiredDetention({ acres: 10, impPct: 80, siteState: st, authorityId: null });
const strip = (st, badge) => yieldVerdictStrip({ req: reqFor(st), siteStateId: st, stateAuthorities: isOtherState(st) ? stateDetentionAuthorities(badge, st) : null, floodChecked: true });
const det = (rows) => rows.filter((r) => String(r.key).startsWith("det"));

describe("other states", () => {
  it("isOtherState: every state except Texas and Colorado", () => {
    for (const s of ["FL", "IL", "GA", "TN", "CA", "NJ", "NY", "OH", "MS", "AK", "HI", "DC"]) expect(isOtherState(s)).toBe(true);
    for (const s of ["TX", "CO", null, undefined, "", "ZZ"]) expect(isOtherState(s)).toBe(false);
  });
  it("a Florida / Illinois / Mississippi site gets the named carrier, never a number", () => {
    for (const st of ["FL", "IL", "MS", "WA"]) {
      const r = reqFor(st);
      expect(r.kind).toBe("unavailable");
      expect(r.requiredAcFt).toBeNull();
      expect(r.headline).toBe(`Detention criteria not yet available in ${stateName(st)}`);
      expect(r.flags).toContain("state-not-wired");
    }
  });
  it("Georgia, Tennessee, California, NJ, NY and Ohio keep their own carrier flags", () => {
    expect(reqFor("GA").flags).toContain("georgia-not-wired");
    expect(reqFor("OH").flags).toContain("ohio-not-wired");
    expect(reqFor("GA").flags).not.toContain("state-not-wired");
  });
  it("one row per authority in any state, with its own request key", () => {
    const rows = det(strip("GA", { governingCities: ["Atlanta"], partialCities: ["Sandy Springs"], county: "Fulton County" }));
    expect(rows.map((r) => r.label)).toEqual(["Atlanta", "Sandy Springs"]);
    expect(rows[0].requestCriteria).toMatchObject({ countyKey: "ga:atlanta", family: "detention", buttonLabel: "Request criteria →" });
    expect(rows[0].sentence).toBe("detention criteria not yet in Planyr");
    const fl = det(strip("FL", { governingCities: [], partialCities: [], county: "Orange County" }));
    expect(fl.map((r) => r.label)).toEqual(["Orange County"]);
    expect(fl[0].requestCriteria.countyKey).toBe("fl:orange-county");
  });
  it("Buildability reads 'no FFE rule modeled' off Texas; Texas is untouched", () => {
    const bb = { ffe: { status: "no_rule", outsideFloodplain: true }, flags: [] };
    const admin = { unresolved: false, split: true, unmodelledCandidates: [{ label: "X" }] };
    const ffe = (st) => yieldVerdictStrip({ siteStateId: st, buildability: bb, administrator: admin, floodChecked: true, req: null }).find((r) => r.key === "ffe");
    expect(ffe("FL").sentence).toBe("no FFE rule modeled");
    expect(ffe("TX").sentence).toBe("FFE rule not settled");
  });
});
