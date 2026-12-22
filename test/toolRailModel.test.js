/* NEW-1 (right tool rail) — the pure model behind the ▾ value pills and the heading spacing.
 * The pill, its hover tooltip and its screen-reader label are three renderings of ONE fact, so the
 * tests pin that they agree; the spacing test pins the owner's stated heading rule as numbers
 * (above clearly more than below; below a little LESS than the gap between two tools). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { plannerSource } from "./helpers/plannerSource.js";
import { fmtFeet, fmtStall, roadPill, parkingPill, buildingPill, dockGlyphKind, headingInkGaps, RAIL } from "../src/workspaces/site-planner/lib/toolRailModel.js";

describe("toolRailModel — values", () => {
  it("formats feet with the foot mark, no trailing .0, never 0", () => {
    expect(fmtFeet(36)).toBe("36′");
    expect(fmtFeet("30")).toBe("30′");
    expect(fmtFeet(28.5)).toBe("28.5′");
    expect(fmtFeet(28.04)).toBe("28′");
    expect(fmtFeet(0)).toBeNull();
    expect(fmtFeet("")).toBeNull();
    expect(fmtFeet(NaN)).toBeNull();
  });
  it("stall is W×D with foot marks on both", () => {
    expect(fmtStall(9, 18)).toBe("9′×18′");
    expect(fmtStall(9, null)).toBeNull();
  });
  it("road pill: preset, custom (its actual number) and cross-section (which wins)", () => {
    expect(roadPill({ roadWidth: "36" }).text).toBe("36′");
    expect(roadPill({ roadWidth: "28" }).text).toBe("28′");
    expect(roadPill({ roadWidth: "36", xsectionWidth: 52 }).text).toBe("52′");
    expect(roadPill({ roadWidth: "" })).toBeNull();
  });
  it("tooltip names what the value is; aria says it in words", () => {
    const r = roadPill({ roadWidth: "36" });
    expect(r.title).toBe("Road width: 36′ · ▾ to change");
    expect(r.aria).toBe("Road presets, current width 36 feet");
    const p = parkingPill({ kind: "car", stallW: 9, stallDepth: 18 });
    expect(p.text).toBe("9′×18′");
    expect(p.title).toBe("Parking stall: 9′ × 18′ · ▾ to change");
    expect(p.aria).toBe("Parking type, stall 9 by 18 feet");
  });
  it("trailer kind shows the trailer stall, not the car stall", () => {
    const p = parkingPill({ kind: "trailer", stallW: 9, stallDepth: 18, trailerW: 12, trailerL: 53 });
    expect(p.text).toBe("12′×53′");
    expect(p.title).toMatch(/^Trailer stall/);
  });
  it("a missing stall falls back to null (plain ▾), never a made-up number", () => {
    expect(parkingPill({ kind: "car" })).toBeNull();
  });
  it("building: dock layout → glyph kind, unknown → plain rectangle", () => {
    expect(dockGlyphKind("cross")).toBe("cross");
    expect(dockGlyphKind("single")).toBe("single");
    expect(dockGlyphKind("none")).toBe("none");
    expect(dockGlyphKind(undefined)).toBe("none");
    expect(buildingPill("cross").aria).toBe("Dock layout, current cross-dock, two sides");
  });
});

describe("toolRailModel — heading spacing", () => {
  const g = headingInkGaps();
  // Owner, 2026-12-22: the gap above a heading was wasteful; trim it, but keep the groups easy to tell apart.
  it("above a heading is clearly more than below it, but not a wasted strip", () => {
    const ratio = g.above / g.below;
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.6);
    // Button edge to heading box: at least twice the gap between two buttons, never three times.
    const box = RAIL.flexGap + RAIL.hdrMarginTop;
    expect(box).toBeGreaterThanOrEqual(2 * RAIL.flexGap);
    expect(box).toBeLessThan(3 * RAIL.flexGap);
  });
  it("below a heading is slightly LESS than the space between two tools (attached, not cramped)", () => {
    expect(g.below).toBeLessThan(g.toolToTool);
    expect(g.below / g.toolToTool).toBeGreaterThan(0.75);
  });
  it("the first heading's top gap is smaller than any later heading's", () => {
    expect(RAIL.hdrFirstMarginTop).toBeLessThan(RAIL.hdrMarginTop);
  });
});

describe("toolRailModel — index.css mirrors the model (they cannot drift)", async () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const rule = css.match(/\.rail-hdr \{([^}]*)\}/)[1];
  it("heading height + margins equal RAIL", () => {
    expect(rule).toContain(`height: ${RAIL.hdrH}px`);
    expect(rule).toContain(`margin: ${RAIL.hdrMarginTop}px 0 ${RAIL.hdrMarginBottom}px`);
    expect(css).toMatch(new RegExp(`\\.rail-scroll > \\.rail-hdr:first-child \\{ margin-top: ${RAIL.hdrFirstMarginTop}px; \\}`));
  });
  it("heading ink is the existing secondary chrome token and its rule is the rail border token", () => {
    expect(rule).toContain("color: var(--chrome-muted)");
    expect(css).toMatch(/\.rail-hdr::after \{[^}]*background: var\(--chrome-divider\)/);
  });
});

describe("toolRailModel — left inset: headings sit on the icon column; a thin scrollbar is declared", async () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  it("heading inset = 1px row border + the row's left padding (text starts where the icons do)", () => {
    expect(css).toMatch(/\.rail-hdr \{[^}]*padding: 0 0 0 var\(--rail-hdr-inset, 7px\)/);
    expect(RAIL.rowPadL + 1).toBe(7);
  });
  it("margins moved in from 12px/22px and the right gap is small and even", () => {
    expect(RAIL.padL + 1).toBeLessThanOrEqual(7);
    expect(RAIL.padL + 1 + RAIL.rowPadL + 1).toBeLessThanOrEqual(15);
    expect(RAIL.padR).toBeGreaterThan(0); expect(RAIL.padR).toBeLessThanOrEqual(8);
  });
  it("rail declares a thin, token-coloured scrollbar (not hidden)", () => {
    const r = css.match(/\.rail-scroll \{([^}]*)\}/)[1];
    expect(r).toContain("scrollbar-width: thin");
    expect(r).toContain("var(--rail-scroll-thumb)");
    expect(css).not.toMatch(/\.rail-scroll \{[^}]*scrollbar-width: none/);
    expect(css.match(/--rail-scroll-thumb:/g).length).toBe(2); // light + dark
  });
});

describe("tool rail: the setting sits LEFT with the tool name, the ▾ stands alone; look I — every tool the same button (owner constraint #74, 2026-11-26/30, 2026-12-18)", () => {
  const root = new URL("../", import.meta.url);
  const split = readFileSync(new URL("src/workspaces/site-planner/components/RailSplit.jsx", root), "utf8");
  const css = readFileSync(new URL("src/index.css", root), "utf8");
  const planner = plannerSource();
  it("Building says SL / CD, and nothing at all for no docks", () => {
    expect(buildingPill("single").text).toBe("SL");
    expect(buildingPill("cross").text).toBe("CD");
    expect(buildingPill("none").text).toBeNull();
  });
  it("the value renders inside the LEFT (arming) button and never inside the ▾ button", () => {
    const mainBlock = split.slice(split.indexOf("rail-split-main"), split.indexOf("rail-split-pill"));
    expect(mainBlock).toContain("rail-main-val");
    const caretBlock = split.slice(split.indexOf('className={`rbtn rail-split-pill'));
    expect(caretBlock).not.toMatch(/\{value \? <span/);
    expect(caretBlock).not.toContain("rail-main-val");
  });
  it("the setting is the name's OWN type: no size, weight or colour of its own (the rejected B1 was smaller and greyer)", () => {
    const val = css.match(/\.rail-main-val \{([^}]*)\}/)[1];
    expect(val).not.toMatch(/font-size|font-weight|color|opacity/);
    expect(css).not.toMatch(/\.rail-split-main[^{]*\.rail-main-val \{/);
  });
  it("look I: a plain tool and a split tool rest on the SAME fill; no divider inside the button", () => {
    expect(planner).toMatch(/background: active \? PAL\.ember : \(open \? "var\(--hover-chrome\)" : "var\(--rail-tool-fill\)"\)/);
    expect(css).toMatch(/\.rail-split \{[^}]*background: var\(--rail-tool-fill\)/);
    expect(css).not.toMatch(/\.rail-split-pill::before/);
    expect(css.match(/--rail-tool-fill:/g).length).toBe(2); // light + dark
    expect(split).toMatch(/width: narrow \? 44 : 20/);
  });
});

import { roadDrawSpec, roadDrawLabel } from "../src/workspaces/site-planner/lib/toolRailModel.js";
import { makeXSection, curbToCurbWidth, designatedRowFt } from "../src/workspaces/site-planner/lib/roadCrossSection.js";
describe("roadDrawSpec — the Road tool draws the designed section, not a stale width", () => {
  const xs = makeXSection([{ type: "travel", w: 60 }], 100);
  it("a cross-section wins over the plain width and reports its ROW", () => {
    const s = roadDrawSpec({ roadWidth: "30", xsection: xs, curbToCurb: curbToCurbWidth, designatedRow: designatedRowFt });
    expect(s).toEqual({ travelW: 60, rowFt: 100, fromSection: true });
  });
  it("clearing the section returns to the plain width (reverse direction)", () => {
    const s = roadDrawSpec({ roadWidth: "30", xsection: null, curbToCurb: curbToCurbWidth, designatedRow: designatedRowFt });
    expect(s).toEqual({ travelW: 30, rowFt: null, fromSection: false });
  });
  it("a branched road's own section outranks the tool's", () => {
    const s = roadDrawSpec({ roadWidth: "24", xsection: xs, seed: { xsection: makeXSection([{ type: "travel", w: 36 }]) }, curbToCurb: curbToCurbWidth, designatedRow: designatedRowFt });
    expect(s.travelW).toBe(36);
  });
  it("label says pavement width and ROW only when designated", () => {
    expect(roadDrawLabel({ travelW: 60, rowFt: 100, lengthFt: 125 })).toBe("60′ wide · 100′ ROW · 125′ long");
    expect(roadDrawLabel({ travelW: 30, rowFt: null, lengthFt: 125 })).toBe("30′ wide · 125′ long");
  });
});

describe("the Road tool's remembered section keeps its right-of-way across a reload (live finding 2026-12-16)", () => {
  it("makeXSection(stored.bands, stored.rowDesignFt, stored.rowShiftFt) round-trips the designated ROW", () => {
    const xs = makeXSection([{ type: "travel", w: 60 }], 100);
    const v = JSON.parse(JSON.stringify(xs));
    const back = makeXSection(v.bands, v.rowDesignFt, v.rowShiftFt);
    expect(designatedRowFt(back)).toBe(100);
  });
});
