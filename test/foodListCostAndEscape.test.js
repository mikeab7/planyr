// source-scan: wiring pin only — the component wiring cannot run in node (no component-render environment); the behaviour is verified live on planyr.io after deploy.
// QA 2026-12-14 — (1) the List table's Cost column reads the place's PRICE LEVEL, the same value the card draws as "$$$";
// (2) the first Escape in the search box belongs to the search box, not to the open place card.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { priceLevelForRow, priceLevelText } from "../src/workspaces/food/lib/restaurantPanel.js";
import { escapeBelongsToSearch } from "../src/workspaces/food/lib/searchEscape.js";

const el = (attrs, value = "") => ({ getAttribute: (k) => attrs[k] ?? null, value });

describe("priceLevelForRow", () => {
  const prefs = [{ place_id: "p1", price_level: 4 }, { place_id: "p2", price_level: null }, { place_id: "p3", price_level: "2" }];
  it("finds the level for the matching restaurant", () => {
    expect(priceLevelForRow(prefs, (p) => p.place_id === "p1")).toBe(4);
    expect(priceLevelText(priceLevelForRow(prefs, (p) => p.place_id === "p1"))).toBe("$$$$");
  });
  it("null for unset, unknown, out of range, or no prefs", () => {
    expect(priceLevelForRow(prefs, (p) => p.place_id === "p2")).toBeNull();
    expect(priceLevelForRow(prefs, (p) => p.place_id === "zz")).toBeNull();
    expect(priceLevelForRow([{ place_id: "x", price_level: 9 }], () => true)).toBeNull();
    expect(priceLevelForRow(undefined, () => true)).toBeNull();
  });
  it("coerces the numeric-as-string PostgREST shape", () => {
    expect(priceLevelForRow(prefs, (p) => p.place_id === "p3")).toBe(2);
  });
  it("the table reads priceLevel for both the cell and the Cost sort", () => {
    const list = readFileSync("src/workspaces/food/components/VisitList.jsx", "utf8");
    expect(list).toContain("priceLevelText(v.priceLevel)");
    expect(list).toMatch(/cost: \{ label: "Cost", get: \(v\) => \(v\.priceLevel == null/);
  });
});

describe("escapeBelongsToSearch", () => {
  const box = (value, expanded) => el({ "data-testid": "food-search-box", "aria-expanded": expanded ? "true" : "false" }, value);
  it("true while the search box has text or an open list", () => {
    expect(escapeBelongsToSearch(box("chik", false))).toBe(true);
    expect(escapeBelongsToSearch(box("", true))).toBe(true);
  });
  it("false once it is empty and closed (the next Escape reaches the card), and for any other target", () => {
    expect(escapeBelongsToSearch(box("", false))).toBe(false);
    expect(escapeBelongsToSearch(el({ "data-testid": "other" }, "text"))).toBe(false);
    expect(escapeBelongsToSearch(null)).toBe(false);
  });
});
