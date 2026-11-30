/* B2671348 part 2 (owner pick "C", 2026-11-30) — ON A SHORT, MOUSE-DRIVEN WINDOW THE HEADER IS ONE ROW.
 *
 * The owner's work laptop (high OS scaling + browser zoom) gives a window about 300 CSS px tall; the
 * header (row 1), the module tabs + module actions (row 2) and the Notes toolbar took 43% of it. Option C:
 * the module tabs become ONE switcher beside the project crumb and the module's actions join row 1, so
 * row 2 is not shown. Normal-height windows and touch devices are byte-for-byte unchanged.
 *
 * The browser proof is the width sweep (its 450-tall rows now run this layout) plus the resize sweep
 * recorded on the ledger item; this suite pins the rules that make it so by reading the real source.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const header = readFileSync(join(ROOT, "src/shared/ui/AppHeader.jsx"), "utf8");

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

  it("renders the module switcher beside the crumb and hides row 2 in both row-2 branches", () => {
    expect(header).toMatch(/\{shortMerge && <ModuleSwitcher modules=\{visibleModules\} activeId=\{module\} onSwitch=\{onSwitch\} \/>\}/);
    const hides = header.match(/data-header-row2="1" style=\{\{ position: "relative", \.\.\.\(merged \? \{ display: "none" \} : null\) \}\}/g) || [];
    expect(hides.length).toBe(2);
    // the module's actions render exactly once: inline when merged, in row 2 otherwise
    expect((header.match(/\{merged \? null : toolbarContent\}/g) || []).length).toBe(2);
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
});
