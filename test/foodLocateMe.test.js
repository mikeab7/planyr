// source-scan: pins that the Food map wires the ONE shared locate control (a wiring contract; the behaviour is covered by ui-audit/verify-food-locate-me.mjs)
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// The Food map reuses the ONE shared locate control (never a copy) and keeps it top-left under zoom.
describe("food map locate-me", () => {
  const food = readFileSync("src/workspaces/food/components/FoodMap.jsx", "utf8");
  const ctl = readFileSync("src/shared/map/locateControl.js", "utf8");
  it("uses the shared control, top-left, and tears it down", () => {
    expect(food).toMatch(/from "..\/..\/..\/shared\/map\/locateControlGL.js"/);
    expect(food).toMatch(/createLocateControlGL\(ml, map, \{/);
    expect(food).toMatch(/addControl\(locateCtl\.control, "top-left"\)/);
    expect(food).toMatch(/locateCtl\?\.destroy\(\)/);
  });
  it("shared control honours a position hook, defaulting to bottomleft", () => {
    expect(ctl).toMatch(/hooks\.position \|\| "bottomleft"/);
  });
  it("has its browser harness (ui-audit/verify-food-locate-me.mjs, run on demand against a preview build)", () => {
    expect(readFileSync("ui-audit/verify-food-locate-me.mjs", "utf8")).toMatch(/locate-me-btn/);
  });
  it("never imports site-planner (bundle isolation)", () => {
    expect(food).not.toMatch(/^import .*workspaces\/site-planner/m);
  });
});
