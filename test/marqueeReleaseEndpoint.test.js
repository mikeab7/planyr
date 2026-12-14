// source-scan: the release endpoint is wiring inside a 24k-line component; the live drag-box check (verify on planyr.io) drives the real behaviour.
// Select-multiple box: the release must use the endpoint written by the last pointer move
// (drag.current.b), never only React state, which lags a fast flick (found by QA 2026-12-14).
import { describe, it, expect } from "vitest";
import fs from "node:fs";

const src = fs.readFileSync("src/workspaces/site-planner/SitePlanner.jsx", "utf8");

describe("marquee release endpoint", () => {
  it("the move handler records the endpoint on the drag ref", () => {
    expect(src).toMatch(/d\.mode === "marquee"\) \{ d\.b = fp;/);
  });
  it("the release reads the drag ref before React state", () => {
    expect(src).toMatch(/const end = d\.b \?\? marquee\?\.b \?\? d\.a;/);
    expect(src).not.toMatch(/Math\.min\(d\.a\.x, marquee\?\.b\.x/);
  });
});
