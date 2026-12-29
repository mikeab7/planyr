// source-scan: wiring pin only — the overlay JSX and the pre-remount flush live in a component that cannot render in node; the rule itself (loadingNoticeKind) is tested as a pure function.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadingNoticeKind } from "../src/workspaces/site-planner/lib/cloudLoadingView.js";

describe("Loading your sites… never grays out what is already on screen", () => {
  it("nothing loading → nothing", () => {
    expect(loadingNoticeKind({ cloudLoading: false, planOpen: true, siteCount: 5 })).toBe("none");
  });
  it("a plan on screen → small corner note, never the blocking dim", () => {
    expect(loadingNoticeKind({ cloudLoading: true, planOpen: true, siteCount: 0 })).toBe("corner");
  });
  it("cached sites already drawn → corner note", () => {
    expect(loadingNoticeKind({ cloudLoading: true, planOpen: false, siteCount: 3 })).toBe("corner");
  });
  it("a real first load with nothing to show keeps the centred message", () => {
    expect(loadingNoticeKind({ cloudLoading: true, planOpen: false, siteCount: 0 })).toBe("blocking");
  });
  it("SitePlannerApp routes the overlay through this one rule and flushes before the resume remount", () => {
    const src = readFileSync("src/workspaces/site-planner/SitePlannerApp.jsx", "utf8");
    expect(src).toContain("loadingNoticeKind(");
    expect(src).not.toMatch(/\{cloudLoading && \(\s*<div style=\{\{ position: "fixed", inset: 0/);
    const i = src.indexOf("setLoadEpoch((n) => n + 1);");
    expect(src.slice(i - 400, i)).toContain("flushAll()");
  });
});
