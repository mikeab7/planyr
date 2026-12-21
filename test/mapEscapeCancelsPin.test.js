// source-scan: the wiring half reads MapFinder.jsx because this repo has no component-render environment; the rule half is pure.
// QA 2026-12-14 — Escape cancels an armed "Drop a pin" / place-a-comp click, like the bar's Cancel.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { escapeCancelsPinPlacing } from "../src/workspaces/site-planner/lib/useMapEscapeKeys.js";

describe("Escape cancels pin placing", () => {
  it("cancels only while armed, never a handled key, never while typing", () => {
    expect(escapeCancelsPinPlacing({ placing: true, defaultPrevented: false, typing: false })).toBe(true);
    expect(escapeCancelsPinPlacing({ placing: false, defaultPrevented: false, typing: false })).toBe(false);
    expect(escapeCancelsPinPlacing({ placing: true, defaultPrevented: true, typing: false })).toBe(false);
    expect(escapeCancelsPinPlacing({ placing: true, defaultPrevented: false, typing: true })).toBe(false);
  });
  it("MapFinder wires the hook to the same state the Cancel button clears", () => {
    const src = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");
    expect(src).toMatch(/const cancelPinPlacing = useCallback\(\(\) => \{ setPlacingCompPin\(false\); setPinDecideArmed\(false\); \}, \[\]\);/);
    expect(src).toMatch(/useMapEscapeKeys\(\{[^}]*placingPin: placingCompPin, cancelPinPlacing \}\)/);
    // The Cancel button clears exactly the same two pieces of state.
    expect(src).toMatch(/onClick=\{\(\) => \{ setPlacingCompPin\(false\); setPinDecideArmed\(false\); \}\}\s*data-testid="map-toolbar-cancel-pin"/);
  });
});
