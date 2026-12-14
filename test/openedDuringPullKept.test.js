import { describe, it, expect } from "vitest";
import fs from "node:fs";

// F7b — a plan the person opens (Draw, a project row) while "Loading your sites…" is showing must survive the
// post-sign-in cloud pull's resume step; it used to be reset to the bare map, orphaning the project it made.
// source-scan: the resume-vs-open race lives in applyUser's closure and cannot be driven in unit tests; a live check covers behaviour
const SP = fs.readFileSync("src/workspaces/site-planner/SitePlannerApp.jsx", "utf8");

describe("a plan opened during the cloud pull is kept", () => {
  it("goPlan records that the person opened a plan", () => {
    expect(SP).toMatch(/const goPlan = \(id\) => \{ openedPlanDuringPullRef\.current = true;/);
  });
  it("the pull window clears the flag when it starts", () => {
    const i = SP.indexOf("openedPlanDuringPullRef.current = false;");
    const j = SP.indexOf("setCloudLoading(true);", i);
    expect(i).toBeGreaterThan(0);
    expect(j - i).toBeLessThan(200);
  });
  it("the resume step checks it BEFORE resuming or resetting to the map", () => {
    const k = SP.indexOf("if (openedPlanDuringPullRef.current)");
    const r = SP.indexOf("else if (resumeId)", k);
    const m = SP.indexOf('else { setActiveSiteId(null); setMode("map"); }', r);
    expect(k).toBeGreaterThan(0);
    expect(r).toBeGreaterThan(k);
    expect(m).toBeGreaterThan(r);
  });
});
