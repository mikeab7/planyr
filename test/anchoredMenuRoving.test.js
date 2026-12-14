// source-scan: JSX wiring (focus, key handler, z-order, which primitive renders) cannot run in node; this repo has no component-render environment. Live check on planyr.io covers behaviour.
/* QA pass 2026-12-14 (F4) — every AnchoredMenu (account menu, project switcher, rail flyouts) walks its rows with the
 * arrow keys, the same rule ContextMenu uses (`menuRoving.js`). Before this, typing in the project switcher's search
 * box left a keyboard user no way down into the results. Asserted on the source, like anchoredMenuScrimDismiss.test.js
 * (no lightweight mount path for a portal); the live check is the project switcher on planyr.io. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/shared/ui/AnchoredMenu.jsx", "utf8");

describe("AnchoredMenu roving focus", () => {
  it("uses the shared roving rule and row selector, not a private copy", () => {
    expect(src).toMatch(/import \{ MENU_ROW_SELECTOR, nextMenuIndex \} from "\.\/menuRoving\.js"/);
    expect(src).toMatch(/nextMenuIndex\(e\.key, rows\.indexOf\(document\.activeElement\), rows\.length\)/);
  });
  it("lets a one-line search box inside the menu hand ArrowDown to the rows, but keeps Home/End and number steps", () => {
    expect(src).toMatch(/\["text", "search", ""\]\.includes/);
    expect(src).toMatch(/e\.key === "Home" \|\| e\.key === "End" \|\| !oneLine/);
  });
  it("never steals arrows from a field outside the menu, and steps aside for a consumer that handled the key", () => {
    expect(src).toMatch(/!panel\.contains\(t\) && inField\) return/);
    expect(src).toMatch(/e\.defaultPrevented\) return/);
    // bubble phase, so the menu's own onKeyDown handlers run first
    expect(src).toMatch(/window\.addEventListener\("keydown", onKey\);\n    return \(\) => window\.removeEventListener\("keydown", onKey\);\n  \}, \[open\]\);/);
  });
});
