# Owner product constraint #64

64. **(2026-11-30) On a short, mouse-driven window the header is ONE row.**

Michael, 2026-11-28, with a photo of his work laptop (high OS scaling plus browser zoom, a window only a few hundred CSS px tall): "let's fix the sizing … this is clearly not right … this header for just like, you know, undo, redo is massive on this computer screen, on this laptop screen." The header (row 1), the module tabs + module actions (row 2) and the Notes toolbar took 43% of that window.

Four options were rendered on the real app at his laptop size, a normal laptop and a big monitor, light and dark, in an interactive comparison (https://claude.ai/artifact/7DP2Ro85NK1YpBwGEnaMNR):
- A: keep three rows, make each smaller. Not chosen.
- B: module tabs become icons. Not chosen (still clipped controls at his size).
- **C: module tabs become one switcher beside the project crumb; the module's actions join row 1; row 2 is not shown. CHOSEN** — 2026-11-30: "ship c".
- D: the Notes formatting bar moves into the header. Not chosen (cut off a dozen buttons).

The rule:
- Triggered by window HEIGHT and a FINE (mouse) pointer, `SHORT_CHROME_QUERY = "(max-height: 640px) and (pointer: fine)"` in `src/shared/ui/AppHeader.jsx`. Never by width alone; a touch device keeps the finger-sized two-row layout.
- Normal-height windows are byte-for-byte unchanged. Food's own one-row mode and routes without module tabs are untouched (`shortChromeOn = shortChrome && showModuleTabs && !singleRow`).
- The switcher (`ModuleSwitcher`) lists every visible module, is a real menu (`aria-haspopup="menu"`) and warms a module on hover/press like the tabs.
- The inline actions fold by their OWN measured room through `PriorityToolbar` (labels → icons → More), never the phone layout.
- The place-name badge shortens or hides; it is never shown sliced, and it cannot flip-flop (it reappears only when the room it needed is free).
- The crumb trail is clipped to its own box and squeezes in steps with the same remembered-need rule: (1) the middle crumb becomes "…" (the phone rule), (2) the home crumb shows its icon only (the logo also goes home), (3) every crumb may ellipsise below the shared crumb floor. The inline actions always keep room for their centre group and More button. Found by the width sweep on the first CI run (Schedule's More sat under the switcher's caret).

Guards: `test/shortChromeHeader.test.js`; `ui-audit/verify-width-sweep.mjs` (its short heights run this layout). Backlog B2671348.
