import { describe, it, expect } from "vitest";
import { ohioDetentionAuthorities } from "../src/workspaces/site-planner/lib/ohioJurisdiction.js";
import { yieldVerdictStrip } from "../src/workspaces/site-planner/lib/yieldVerdicts.js";
import { computeRequiredDetention } from "../src/workspaces/site-planner/lib/detentionRules.js";

const ohReq = computeRequiredDetention({ acres: 10, impPct: 80, siteState: "OH", authorityId: null });
const strip = (badge) => yieldVerdictStrip({ req: ohReq, siteStateId: "OH", stateAuthorities: ohioDetentionAuthorities(badge), floodChecked: true });
const det = (rows) => rows.filter((r) => String(r.key).startsWith("det"));

describe("Ohio detention: one row per authority, criteria not yet in Planyr", () => {
  it("site wholly inside Lebanon: ONE row naming Lebanon, a Request criteria action, no N/A and no figure", () => {
    const rows = det(strip({ governingCities: ["Lebanon"], partialCities: [], county: "Warren County" }));
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe("Lebanon");
    expect(rows[0].sentence).toBe("detention criteria not yet in Planyr");
    expect(rows[0].pill).toBeNull();
    expect(rows[0].requestCriteria).toMatchObject({ countyKey: "oh:lebanon", countyLabel: "Lebanon", family: "detention", buttonLabel: "Request criteria →" });
    expect(JSON.stringify(rows[0])).not.toMatch(/N\/A|Ohio detention/);
  });
  it("site straddling two authorities: each gets its own row and its own request key", () => {
    const rows = det(strip({ governingCities: ["Turtle Creek Township"], partialCities: ["Monroe"], county: "Warren County" }));
    expect(rows.map((r) => r.label)).toEqual(["Turtle Creek Township", "Monroe"]);
    expect(new Set(rows.map((r) => r.requestCriteria.countyKey)).size).toBe(2);
  });
  it("township-only site (no municipality): the township's own row", () => {
    const rows = det(strip({ governingCities: ["Turtle Creek Township"], partialCities: [], county: "Warren County" }));
    expect(rows.map((r) => r.label)).toEqual(["Turtle Creek Township"]);
  });
  it("no municipality or township answer: the county's row", () => {
    expect(ohioDetentionAuthorities({ governingCities: [], partialCities: [], county: "Warren County" }).map((a) => a.label)).toEqual(["Warren County"]);
  });
  it("badge still loading or failed: no authority rows, the Ohio state row stays", () => {
    expect(ohioDetentionAuthorities(null)).toEqual([]);
    expect(ohioDetentionAuthorities({ unresolved: true, governingCities: ["X"] })).toEqual([]);
    const rows = det(strip(null));
    expect(rows).toHaveLength(1);
    expect(rows[0].sentence).toMatch(/Ohio detention/);
  });
  it("a Texas site is untouched (no authority rows)", () => {
    const rows = yieldVerdictStrip({ req: null, siteStateId: "TX", stateAuthorities: null, floodChecked: true });
    expect(rows.every((r) => !String(r.key).startsWith("det-oh"))).toBe(true);
  });
});
