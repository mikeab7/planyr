import { describe, it, expect } from "vitest";
import { isPlausibleSiteLocation } from "../src/workspaces/site-planner/lib/placementSanity.js";

describe("isPlausibleSiteLocation", () => {
  it("accepts real US places", () => {
    expect(isPlausibleSiteLocation({ lat: 29.76, lon: -95.37 })).toBe(true);   // Houston
    expect(isPlausibleSiteLocation({ lat: 39.74, lng: -104.99 })).toBe(true);  // Denver, lng key
    expect(isPlausibleSiteLocation({ lat: 61.2, lon: -149.9 })).toBe(true);    // Anchorage
    expect(isPlausibleSiteLocation({ lat: 21.3, lon: -157.85 })).toBe(true);   // Honolulu
  });
  it("rejects the Pacific point from the owner's screenshot and other no-data spots", () => {
    expect(isPlausibleSiteLocation({ lat: 33.962622, lon: -127.110136 })).toBe(false);
    expect(isPlausibleSiteLocation({ lat: 0, lon: 0 })).toBe(false);
    expect(isPlausibleSiteLocation({ lat: 51.5, lon: -0.12 })).toBe(false);
  });
  it("rejects missing or non-finite anchors", () => {
    expect(isPlausibleSiteLocation(null)).toBe(false);
    expect(isPlausibleSiteLocation({ lat: NaN, lon: -95 })).toBe(false);
    expect(isPlausibleSiteLocation({})).toBe(false);
  });
});
