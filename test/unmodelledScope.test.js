import { describe, it, expect } from "vitest";
import { assessAdministrator } from "../src/workspaces/site-planner/lib/floodAdministrator.js";

// The "No rule on file for X" line said "part of this site" even for a site wholly inside X
// (Lebanon, Ohio). Scope is "part" only when the site straddles two authorities.
const rules = {};
const whole = { signals: { floodJurKey: null, county: "Warren", cityLabel: "Lebanon", etjLabel: null }, rules };

describe("unmodelledScope", () => {
  it("site entirely inside a city with no rule on file: whole site", () => {
    const a = assessAdministrator(whole);
    expect(a.unmodelledCandidates.map((u) => u.label)).toContain("Lebanon");
    expect(a.unmodelledScope).toBe("all");
    expect(a.unmodelledNote).not.toMatch(/part/);
    expect(a.unmodelledNote).toMatch(/administers this site/);
  });
  it("site straddling two jurisdictions: part of the site", () => {
    const a = assessAdministrator({ signals: { ...whole.signals, jurisdictionSplit: { city: "Lebanon", inCity: 6, tested: 14 } }, rules });
    expect(a.split).toBe(true);
    expect(a.unmodelledScope).toBe("part");
    expect(a.unmodelledNote).toMatch(/part of this site/);
  });
  it("township-only site (no city): nothing is unmodelled, no wording at all", () => {
    const a = assessAdministrator({ signals: { floodJurKey: null, county: "Warren", cityLabel: null, etjLabel: null }, rules });
    expect(a.unmodelledCandidates.map((u) => u.label)).not.toContain("Lebanon");
    expect(a.unmodelledNote).toBeNull();
  });
});
