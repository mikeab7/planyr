// source-scan: wiring pin only — the component wiring cannot run in node (no component-render environment); the behaviour is verified live on planyr.io after deploy.
// QA 2026-12-14 — (1) the price level ($…$$$$) and the List Cost column were REMOVED 2026-12-29 (B2671470);
// (2) the first Escape in the search box belongs to the search box, not to the open place card.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { escapeBelongsToSearch } from "../src/workspaces/food/lib/searchEscape.js";

const el = (attrs, value = "") => ({ getAttribute: (k) => attrs[k] ?? null, value });

describe("no price level anywhere (B2671470, 2026-12-29)", () => {
  it("the list has no Cost column or sort, the card no $ control, FoodApp no price wiring", () => {
    const list = readFileSync("src/workspaces/food/components/VisitList.jsx", "utf8");
    const panel = readFileSync("src/workspaces/food/components/VisitPanel.jsx", "utf8");
    const app = readFileSync("src/workspaces/food/FoodApp.jsx", "utf8");
    expect(list).not.toMatch(/priceLevel|>Cost</);
    expect(list).not.toMatch(/label: "Cost"/);
    expect(panel).not.toMatch(/PriceLevelControl|food-price-level|onSetPriceLevel/);
    expect(app).not.toMatch(/priceLevel|setPriceLevel|onSetPriceLevel/);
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
