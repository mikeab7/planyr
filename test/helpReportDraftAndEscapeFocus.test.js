// source-scan: JSX wiring (what closing the help control does to an unsent draft; where Escape sends focus) cannot run in node; this repo has no component-render environment. Live/headless check covers behaviour (ui-audit/verify-help-draft-escape.mjs).
// QA pass 2026-12-15 (every-workflow thread): (1) a typed "Report a problem" description was silently thrown away by
// Escape or a click on the map; (2) Escape closed every AnchoredMenu (Help, account, project switcher) but dropped focus
// on the page body instead of the button that opened it.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const help = readFileSync(new URL("../src/app/HelpReportControl.jsx", import.meta.url), "utf8");
const menu = readFileSync(new URL("../src/shared/ui/AnchoredMenu.jsx", import.meta.url), "utf8");

describe("Report a problem keeps an unsent draft", () => {
  it("closing clears the description ONLY when asked to (after a send)", () => {
    const close = help.match(/const closeAll = \(opts\) => \{[^\n]*\};/);
    expect(close, "closeAll").toBeTruthy();
    expect(close[0]).toMatch(/if \(clearDraft\) setDesc\(""\)/);
    expect(close[0].replace(/if \(clearDraft\) setDesc\(""\)/, "")).not.toMatch(/setDesc\(/);
  });
  it("only a sent/queued report clears the draft", () => {
    expect(help).toMatch(/setTimeout\(\(\) => closeAll\(\{ clearDraft: true \}\), \d+\)/);
    expect((help.match(/closeAll\(\{ clearDraft: true \}\)/g) || []).length).toBe(1);
  });
  it("reopening with a draft waiting goes straight back to the form", () => {
    expect(help).toMatch(/if \(desc\.trim\(\)\) \{ setCtx\(buildReportContext\(\)\); setView\("report"\); \} else setView\("menu"\);/);
  });
});

describe("Escape on an AnchoredMenu returns focus to its button", () => {
  it("focus inside the menu (or on nothing) goes back to the anchor; focus elsewhere is left alone", () => {
    expect(menu).toMatch(/const back = !a \|\| a === document\.body \|\| !!\(menuRef\.current && menuRef\.current\.contains\(a\)\);/);
    expect(menu).toMatch(/if \(e\.key === "Escape" && back\) refocusAnchor\(anchorRef\);/);
    expect(menu).toMatch(/function refocusAnchor\(anchorRef\) \{\n\s*setTimeout\(\(\) => \{ const anchor = anchorRef\?\.current;[^\n]*anchor\.focus\(\)/);
  });
  it("still reads onCloseRef so a re-rendering host keeps its Escape (B: Reviews menu)", () => {
    expect(menu).toMatch(/if \(e\.key === "Escape"\) onCloseRef\.current\?\.\(\);/);
  });
});
