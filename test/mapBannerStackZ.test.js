// source-scan: JSX wiring (focus, key handler, z-order, which primitive renders) cannot run in node; this repo has no component-render environment. Live check on planyr.io covers behaviour.
/* QA pass 2026-12-14 (F9) — the Map's bottom-left banner slot (share confirmation, sort/pin save warning, search error +
 * Try again) shares its left edge with the Sites panel, so it must sit in the ALERT band above the panel, never a bare
 * number under it. Source-asserted (MapFinder has no light mount path); the live check is the "…is no longer shared"
 * confirmation on planyr.io with the Sites panel open. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { MAP_CHROME_Z } from "../src/workspaces/site-planner/lib/mapChromeStack.js";

const src = readFileSync("src/workspaces/site-planner/MapFinder.jsx", "utf8");

describe("Map banner slot layering", () => {
  it("the alert band outranks the panel band", () => {
    expect(MAP_CHROME_Z.alert).toBeGreaterThan(MAP_CHROME_Z.panel);
  });
  it("the bottom-left banner slot uses the alert band", () => {
    const slot = src.match(/<div style=\{\{ position: "absolute", left: 12, top: narrow \? SEARCH_BAR_CLEARANCE_PX : 0, bottom: ZOOM_CONTROL_CLEARANCE_PX, maxWidth: 380, zIndex: ([^,]+),/);
    expect(slot, "banner slot not found — update this test with the slot's new shape").toBeTruthy();
    expect(slot[1]).toBe("MAP_CHROME_Z.alert");
  });
});
