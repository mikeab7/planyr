// source-scan: reads MapFinder.jsx to pin the "a phone held sideways is a phone" map-chrome rule.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");

/* 2026-12-15, WebKit iPhone 15 / 15 Pro Max landscape: wider than the 760 phone breakpoint, so the
 * map got the desktop chrome. The Layers card opened by default over the search box, "Select
 * parcels", Draw, Drop a pin and Help; with it shut, the centred pill was squeezed between the two
 * side panels to "Sele… D.. Dr…". One query now decides "phone" for the map's chrome. */
describe("MapFinder — a phone held sideways gets the phone map chrome", () => {
  const m = src.match(/const LAYERS_START_CLOSED_QUERY = "([^"]+)"/);
  it("the phone query covers narrow screens AND short touch screens, not short desktop windows", () => {
    expect(m).toBeTruthy();
    expect(m[1]).toContain("(max-width: 760px)");
    expect(m[1]).toMatch(/\(max-height: 500px\) and \(pointer: coarse\)/);
    expect(m[1]).not.toMatch(/pointer: fine/);
  });
  it("narrow mode, the Layers default and the Sites default all read that one query", () => {
    expect(src).toMatch(/useState\(\(\) => \{ try \{ return window\.matchMedia\(LAYERS_START_CLOSED_QUERY\)\.matches; \} catch \(_\) \{ return false; \} \}\)/);
    expect(src).toMatch(/mq = window\.matchMedia\(LAYERS_START_CLOSED_QUERY\)/);
    expect(src).toMatch(/return !window\.matchMedia\(LAYERS_START_CLOSED_QUERY\)\.matches/);
    expect(src).toMatch(/if \(window\.matchMedia\(LAYERS_START_CLOSED_QUERY\)\.matches\) return false;/);
    expect(src).not.toMatch(/matchMedia\("\(max-width: 760px\)"\)/);
  });
  it("the open Layers card on a phone is bounded to the map and scrolls (a sideways phone is short)", () => {
    expect(src).toMatch(/top: 60, right: 8,[\s\S]{0,400}maxHeight: panelMaxHeight\(\{ topPx: 60/);
  });
});

/* B2671388, 2026-12-15: on laptop-width desktop windows (1024 to 1280 wide, the owner's 1191 laptop
 * included) and an iPad held sideways, the open Layers card covered the right end of the centred
 * search pill ("Drop a pin"). The pill is now measured into the gap between the two corner panels,
 * stays window-centred when it fits, and is re-measured only on resize, never per pan or zoom. An
 * iPad held upright (coarse pointer, up to 900 wide) gets the phone chrome. */
describe("MapFinder — the desktop search pill sits in the gap between the corner panels (B2671388)", () => {
  it("a touch screen up to tablet-portrait width counts as phone chrome", () => {
    const m = src.match(/const LAYERS_START_CLOSED_QUERY = "([^"]+)"/);
    expect(m[1]).toMatch(/\(max-width: 900px\) and \(pointer: coarse\)/);
  });
  it("the pill lane is measured from the real Sites and Layers panel edges", () => {
    expect(src).toMatch(/const \[pillLane, setPillLane\] = useState\(null\)/);
    expect(src).toContain("host.querySelector(\"[data-testid='map-sites-panel']\")");
    expect(src).toContain("host.querySelector(\"[data-testid='map-layers-panel']\")");
    expect(src).toMatch(/getBoundingClientRect\(\)\.right - hr\.left \+ GAP/);
    expect(src).toMatch(/getBoundingClientRect\(\)\.left - hr\.left - GAP/);
    expect(src).toMatch(/new ResizeObserver\(measure\)/);
  });
  it("the lane is re-measured on layout changes only, never on view moves", () => {
    const dep = src.match(/setPillLane\(\(prev\)[\s\S]{0,900}?\}, \[([^\]]+)\]\);/);
    expect(dep).toBeTruthy();
    expect(dep[1]).not.toMatch(/\b(view|center|zoom|bounds)\b/);
  });
  it("the toolbar uses the measured lane and keeps the old centred fallback", () => {
    expect(src).toMatch(/ref=\{toolbarRef\}/);
    expect(src).toMatch(/left: pillLane\.centre, transform: "translateX\(-50%\)", maxWidth: pillLane\.room/);
    expect(src).toMatch(/left: "50%", transform: "translateX\(-50%\)", maxWidth: "calc\(100% - 540px\)"/);
  });
});
