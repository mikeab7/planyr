/* Owner pick "B: Panel card" (2026-11-30): every floating banner is the shared NoticeCard, and the banner stack is
 * centred on the MAP, not the window ("align the banner centered on the map"). */
// source-scan: the last block pins wiring (which banners use the shared card, which surfaces register as the anchor) that cannot run in node; e2e/notification-position.spec.js drives the placement in a browser.
import { describe, it, expect } from "vitest";
import { plannerSource } from "./helpers/plannerSource.js";
import { mapFinderSource } from "./helpers/mapFinderSource.js";
import { readFileSync } from "node:fs";
import { noticeLook } from "../src/shared/ui/NoticeCard.jsx";
import { noticeCenter } from "../src/shared/ui/FloatingNotice.jsx";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("noticeLook — each kind has its own tinted square", () => {
  it("maps every kind to theme tokens, never a literal colour", () => {
    for (const k of ["undo", "notice", "warn", "error", "info"]) {
      const l = noticeLook(k);
      expect(l.kind).toBe(k);
      expect(l.tileBg).toMatch(/^var\(--/);
      expect(l.tileFg).toMatch(/^var\(--/);
    }
  });
  it("warn and error read as different things", () => {
    expect(noticeLook("warn").tileBg).not.toBe(noticeLook("error").tileBg);
    expect(noticeLook("warn").glyph).not.toBe(noticeLook("error").glyph);
  });
  it("an unknown kind falls back to the neutral notice; an icon override wins only if it exists", () => {
    expect(noticeLook("bogus").kind).toBe("notice");
    expect(noticeLook("undo", "trash").glyph).toBe("trash");
    expect(noticeLook("undo", "nope").glyph).toBe("undo");
  });
});

describe("noticeCenter — banners centre on the map", () => {
  const VW = 1600;
  it("with no map on screen, centres on the window (Schedule, Notes, Library…)", () => {
    expect(noticeCenter([], VW)).toMatchObject({ x: 800, anchored: false });
    expect(noticeCenter([{ left: 0, width: 0, height: 0 }], VW)).toMatchObject({ x: 800, anchored: false });
  });
  it("with a left panel and a right tool list open, centres on the canvas between them", () => {
    const c = noticeCenter([{ left: 400, width: 1000, height: 700 }], VW, 420);
    expect(c.anchored).toBe(true);
    expect(c.x).toBe(900);
    expect(c.maxWidth).toBe(984);              // never wider than the map
  });
  it("a hidden (kept-alive) workspace's map is ignored; the visible one wins", () => {
    const c = noticeCenter([{ left: 400, width: 1000, height: 700 }, { left: 0, width: 0, height: 0 }], VW, 300);
    expect(c.x).toBe(900);
  });
  it("never pushes the banner off the window edge", () => {
    const c = noticeCenter([{ left: 1500, width: 200, height: 500 }], VW, 184);
    expect(c.x + 92).toBeLessThanOrEqual(VW - 8);
  });
});

describe("the old one-off banner looks are gone", () => {
  it("no countdown bar on the undo toast", () => {
    const t = read("src/shared/ui/Toast.jsx");
    expect(t).not.toMatch(/data-toast-countdown|planyr-toast-drain/);
    expect(t).toMatch(/<NoticeCard/);
  });
  it("the Site Planner's top-of-window banners now float at the bottom with the rest", () => {
    const s = read("src/workspaces/site-planner/SitePlannerApp.jsx");
    expect(s).not.toMatch(/position: "fixed", top: /);
    expect(s).not.toMatch(/#1f2a44|#7c2d12/);
    expect(s).toMatch(/data-testid="cloud-write-failure-banner"/);
  });
  it("the project switcher's notice is no longer the navy box", () => {
    expect(read("src/shared/ui/ProjectBreadcrumb.jsx")).not.toMatch(/#1f2a44/);
  });
  it("both map surfaces register as the banner anchor", () => {
    expect(plannerSource()).toMatch(/useNoticeAnchor\(svgRef\)/);
    expect(mapFinderSource()).toMatch(/useNoticeAnchor\(elRef\)/);
  });
});
