/* The plan's top-right buttons (3D · View · Imagery & Layers) share one box: slim with a mouse,
 * taller on phone/touch (owner, 2026-12-22). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { plannerSource } from "./helpers/plannerSource.js";
import { topRowChipBox, TOP_ROW_CARD_H } from "../src/workspaces/site-planner/lib/topRowChip.js";
import { TOP_RIGHT_ROW_RESERVE_PX } from "../src/workspaces/site-planner/lib/mapChromeStack.js";

// source-scan: pins that all three buttons take their box from the one helper; rendering SitePlanner whole is an e2e job
const read = (p) => readFileSync(new URL(`../src/workspaces/site-planner/${p}`, import.meta.url), "utf8");

describe("topRowChip", () => {
  it("is slimmer with a mouse than on touch, with the same side padding", () => {
    const slim = topRowChipBox(false), touch = topRowChipBox(true);
    expect(slim.minHeight).toBeLessThan(touch.minHeight);
    expect(slim.padding).toBe(touch.padding);
  });
  it("never outgrows the band the zoom stack keeps clear", () => {
    expect(10 + TOP_ROW_CARD_H.touch).toBeLessThanOrEqual(TOP_RIGHT_ROW_RESERVE_PX);
  });
  it("all three buttons take their box from it, and all three are told about touch", () => {
    expect(read("components/View3dButton.jsx")).toContain("...topRowChipBox(roomy)");
    expect(read("components/ViewMenu.jsx")).toContain("...topRowChipBox(roomy)");
    const planner = plannerSource();
    expect(planner).toContain("...topRowChipBox(narrow || coarsePointer)");
    expect(planner.match(/roomy=\{narrow \|\| coarsePointer\}/g).length).toBe(2);
  });
});
