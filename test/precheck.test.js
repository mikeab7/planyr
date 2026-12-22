/* scripts/precheck.mjs — the browser-spec picker must keep catching the 2026-12-22 misses. PR 3333 and PR 3334 each changed
 * parking code; three parking specs (car-parking-spec-sheet-controls, parking-islands, multi-props-stall-totals) went red on main
 * and nothing ran them, because a PR's required check runs only e2e/critical-contracts.json. The pick is a name heuristic, so this
 * pins the two real diffs: if a rename or a cap change stops selecting those specs, this fails. */
import { describe, it, expect } from "vitest";
import { selectE2e } from "../scripts/precheck.mjs";

const SP = "src/workspaces/site-planner";
const PR3334 = [`${SP}/SitePlanner.jsx`, `${SP}/components/CarParkingPanel.jsx`, `${SP}/components/ParkConnectRows.jsx`, `${SP}/components/elementRender.jsx`,
  `${SP}/lib/parkStack.js`, `${SP}/lib/parkingApproach.js`, `${SP}/lib/parkingConnect.js`, `${SP}/lib/parkingIslands.js`, `${SP}/lib/parkingRoadTrim.js`,
  `${SP}/lib/roadNetBuild.js`, `${SP}/lib/siteGeometry.js`, `${SP}/lib/siteMetrics.js`, "test/parkingConnect.test.js", "CLAUDE.md"];
const PR3333 = [`${SP}/SitePlanner.jsx`, `${SP}/components/CarParkingPanel.jsx`, `${SP}/components/MultiPropsInspector.jsx`, `${SP}/components/TrailerPanel.jsx`,
  `${SP}/components/parkingPanelParts.jsx`, `${SP}/lib/multiProps.js`, "test/multiProps.test.js"];
const THREE = ["e2e/car-parking-spec-sheet-controls.spec.js", "e2e/parking-islands.spec.js", "e2e/multi-props-stall-totals.spec.js"];

describe("precheck picks the browser specs a change can break", () => {
  for (const [name, files] of [["PR 3334", PR3334], ["PR 3333", PR3333]]) {
    it(`${name}: the three parking specs that went red are picked, within the cap`, () => {
      const { picked } = selectE2e(files, { max: 16 });
      expect(picked.length).toBeLessThanOrEqual(16);
      for (const s of THREE) expect(picked, s).toContain(s);
    });
  }
  it("a changed e2e spec is always picked first", () => {
    const { picked } = selectE2e(["e2e/trailer-row-repeat.spec.js", `${SP}/lib/parkingIslands.js`], { max: 3 });
    expect(picked[0]).toBe("e2e/trailer-row-repeat.spec.js");
  });
  it("a docs-only or test-only change picks no browser spec", () => {
    expect(selectE2e(["docs/AGENT-RULES.md", "test/x.test.js"]).picked).toEqual([]);
  });
  it("what is skipped is returned, never silently dropped", () => {
    const { picked, skipped, candidates } = selectE2e(PR3334, { max: 4 });
    expect(picked).toHaveLength(4);
    expect(picked.length + skipped.length).toBe(candidates);
  });
});
