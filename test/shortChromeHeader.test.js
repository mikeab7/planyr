/* B2671348 part 2 (owner pick "C", 2026-11-30) — ON A SHORT, MOUSE-DRIVEN WINDOW THE HEADER IS ONE ROW.
 *
 * The owner's work laptop (high OS scaling + browser zoom) gives a window about 300 CSS px tall; the
 * header (row 1), the module tabs + module actions (row 2) and the Notes toolbar took 43% of it. Option C:
 * the module tabs become ONE switcher (beside the logo since the 2026-12-14 amendment) and the module's actions join row 1, so
 * row 2 is not shown. Normal-height windows and touch devices are byte-for-byte unchanged.
 *
 * The browser proof is the width sweep (its 450-tall rows now run this layout) plus the resize sweep
 * recorded on the ledger item; this suite pins the rules that make it so by reading the real source.
 */
// source-scan: the short-window header is media-query + layout wiring that cannot run in node; the width sweep drives it in a real browser.
import { describe, it, expect } from "vitest";
import { srcRead } from "./helpers/srcRead.js";

const header = srcRead("src/shared/ui/AppHeader.jsx");

describe("short-window chrome (owner pick C)", () => {
  it("is keyed on window HEIGHT and a FINE pointer, never on width alone", () => {
    const m = header.match(/export const SHORT_CHROME_QUERY = "([^"]+)"/);
    expect(m, "SHORT_CHROME_QUERY must be exported").toBeTruthy();
    expect(m[1]).toMatch(/max-height:\s*\d+px/);
    expect(m[1]).toMatch(/pointer:\s*fine/);
    expect(m[1]).not.toMatch(/width/);
  });

  it("never applies to Food's own one-row mode or a route without module tabs", () => {
    expect(header).toMatch(/const shortChromeOn = shortChrome && showModuleTabs && !singleRow;/);
  });

  it("renders the module switcher right after the logo (owner pick A, 2026-12-14) and hides row 2 in both row-2 branches", () => {
    expect(header).toMatch(/\{\(shortMerge \|\| phoneSwitcher\) && <ModuleSwitcher modules=\{visibleModules\} activeId=\{module\} onSwitch=\{onSwitch\} compact=\{phoneSwitcher && !shortMerge\} \/>\}/);
    // exactly one switcher, placed after the logo's BrandMark and BEFORE the crumb trail
    const sw = header.indexOf("<ModuleSwitcher ");
    expect(header.indexOf("<ModuleSwitcher ", sw + 1)).toBe(-1);
    expect(sw).toBeGreaterThan(header.indexOf("<BrandMark size={19}"));
    expect(sw).toBeLessThan(header.indexOf("<ProjectBreadcrumb"));
    const hides = header.match(/data-header-row2="1" data-row2-empty=\{row2Bare \? "1" : undefined\} style=\{\{ position: "relative", \.\.\.\(merged \|\| row2Bare \? \{ display: "none" \} : null\) \}\}/g) || [];
    expect(hides.length).toBe(2);
    // the module's actions render exactly once: inline when merged, in row 2 otherwise
    expect((header.match(/\{merged \? null : toolbarContent\}/g) || []).length).toBe(2);
  });

  it("phones get the same dropdown, icon + ▾ only, INSTEAD of the row of module tabs (owner, 2026-12-18)", () => {
    expect(header).toMatch(/const phoneSwitcher = narrow && showModuleTabs && !singleRow;/);
    // both row-2 branches drop the tab zone on a phone; the tabs render nowhere else
    expect((header.match(/\{showModuleTabs && !phoneSwitcher && \(/g) || []).length).toBe(2);
    expect((header.match(/\{tabStrip\}/g) || []).length).toBe(2);
    const sw = header.slice(header.indexOf("function ModuleSwitcher("), header.indexOf("function ModuleTabStrip("));
    expect(sw).toMatch(/compact \? null : <span>\{active\.label\}<\/span>/); // name hidden, glyph + ▾ kept
    expect(sw).toMatch(/aria-label=\{`\$\{active\.label\} — switch module`\}/); // still named for screen readers
    expect(sw).toMatch(/className=\{compact \? "tap-target" : undefined\}/); // finger-sized tap area
    expect(sw).toMatch(/data-active-module=\{active\.id\}/);
    // with no tabs, an action-less phone row 2 folds away instead of showing an empty band
    expect(header).toMatch(/const row2Bare = phoneSwitcher && row2Empty;/);
    expect(header).toMatch(/new MutationObserver\(check\)/);
  });

  it("the switcher lists every visible module and is a real menu", () => {
    const sw = header.slice(header.indexOf("function ModuleSwitcher("), header.indexOf("function ModuleTabStrip("));
    expect(sw).toMatch(/data-testid="module-switcher"/);
    expect(sw).toMatch(/aria-haspopup="menu"/);
    expect(sw).toMatch(/modules\.map\(\(m\) =>/);
    expect(sw).toMatch(/prefetchModule\(m\.id\)/); // same warm-on-intent as the tabs
  });

  it("the inline toolbar folds by its OWN measured room, not the phone layout", () => {
    expect(header).toMatch(/shortChromeOn \? \{ width: inlineBudget, narrow: false \}/);
  });

  it("the place-name badge shortens or hides, never shows sliced, and cannot flip-flop", () => {
    expect(header).toMatch(/bw\.scrollWidth > bw\.clientWidth \+ 1\) \{ badgeNeedRef\.current = bw\.scrollWidth;/);
    expect(header).toMatch(/>= badgeNeedRef\.current\) \{ badgeHiddenRef\.current = false;/);
  });

  it("reserves the inline zone's floor (centre group + More) so the toolbar never runs under the switcher", () => {
    // CI red on the first push: Schedule's More sat under the switcher's caret (the zone was basis 0 / min 0).
    expect(header).toMatch(/const floor = 12 \+ cw \+ 2 \+ Math\.max\(mw, INLINE_MORE_FLOOR\);/);
    expect(header).toMatch(/justifyContent: "flex-end", overflow: "hidden", minWidth: inlineMin/);
  });

  it("clips the crumb trail to its own box and squeezes it in steps, never slicing it over the switcher", () => {
    expect(header).toMatch(/<ShortCrumbClip on=\{shortMerge\} clipRef=\{crumbClipRef\} squeeze=\{crumbTight\}>/);
    expect(header).toMatch(/shortCompact=\{shortMerge \? crumbTight : 0\}/);
    expect(header).toMatch(/if \(lvl < 5 && clip\.scrollWidth > clip\.clientWidth \+ 1\)/);
    expect(header).toMatch(/clip\.clientWidth \+ spare >= crumbNeedRef\.current\[lvl - 1\]/);
    const crumb = srcRead("src/shared/ui/ProjectBreadcrumb.jsx");
    expect(crumb).toMatch(/const crumbCompact = crumbCompactMeasured \|\| \(shortCompact >= 1 && !!planSlot\);/);
    expect(crumb).toMatch(/\{homeIconOnly \? null : homeLabel\}/);
    expect(crumb).toMatch(/\{homeHidden \? null : \(<>/);
    expect(header).toMatch(/display: squeeze >= 5 \? "none" : "flex"/); // hidden whole, never sliced
    expect(srcRead("src/index.css")).toMatch(/\[data-short-crumb-clip="3"\] button \{ min-width: 0 !important; max-width: 100% !important; \}/);
  });
});

describe("row2HasContent (phone row-2 fold)", async () => {
  const { row2HasContent } = await import("../src/shared/ui/AppHeader.jsx");
  const fake = (text, hit) => ({ textContent: text, querySelector: () => (hit ? {} : null) });
  it("an empty toolbar slot is empty; text or any control is content", () => {
    expect(row2HasContent(null)).toBe(false);
    expect(row2HasContent(fake("  \n ", false))).toBe(false);
    expect(row2HasContent(fake("Automation", false))).toBe(true);
    expect(row2HasContent(fake("", true))).toBe(true); // an icon-only button
  });
});
