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

## Amendment 2026-12-14 — the switcher moves next to the logo; the crumbs lose their blank space

Owner, 2026-12-14, with a screenshot of the Schedule header on his laptop: "The schedule drop down where I can switch between the modules should go … to the right of the planner icon. And then also, like, master schedule and grand port shouldn't have as much blank space to the right of them, like before that slash goes."

Four options were rendered from the real header code at laptop, smaller-laptop, phone and tall-window sizes, light and dark, in an interactive comparison (https://claude.ai/artifact/AX3WbAs6NChuzqJCa7tLVj):
- **A: today's labelled chip (module icon + name + ▾, in the module's colour) moved right after the logo. CHOSEN** — "ship a".
- B: the module name as an unboxed title ("planyr | Schedule ▾"). Not chosen.
- C: an icon-only launcher. Not chosen.
- D: every module as an inline icon, no menu. Not chosen.

The rule now:
- In the short-window one-row header the `ModuleSwitcher` renders immediately after the logo button and before the crumb trail; it no longer carries its own "/" separator. Being outside the crumb clip, it is never squeezed with the crumbs.
- Every breadcrumb segment (project crumb, Schedule crumb, Site plan chip) shares one padding, `CRUMB_PAD = "0 5px 0 8px"` (`ProjectBreadcrumb.jsx`): the right side used to be 12, which left visible blank space between the ▾ and the next "/". The Schedule crumb also dropped its flat `CRUMB_MIN_W` min-width for the name-following `crumbFloor`. The click area is unchanged (`tap-target` floors it).
- Tall windows keep the row-2 module tabs; only the crumb spacing changes there. Phones are unchanged except the crumb spacing (whether phones get a switcher was left open).

Guards: `test/shortChromeHeader.test.js` (switcher after the BrandMark and before the breadcrumb, exactly once), `test/crumbScope.test.js` (one `CRUMB_PAD` on all three segments, no flat floor on the Schedule crumb).


## Amendment 2026-12-18 — phones get the dropdown too (B2671348)

Owner, answering whether phones get the switcher: "Phones should have the switcher or like a drop down, but we don't need to list it left to right of all the tools. But our phones have a drop down, so we don't waste all that space."

- On the narrow (phone) layout, `phoneSwitcher = narrow && showModuleTabs && !singleRow` renders the SAME `ModuleSwitcher` right after the logo in its `compact` form (module icon + ▾, `tap-target` 44x44 hit box, accessible name "<Module> — switch module"). The sideways-scrolling row of module tabs is not rendered on phones.
- With the tabs gone, row 2 holds only the module's own actions; when there are none (`row2HasContent` false, watched by a MutationObserver) row 2 folds away and returns as soon as an action renders.
- Food's own one-row mode and routes without module tabs are unchanged; desktop and tablet widths keep the tab row (or the short-window one-row header).
- Fixed alongside: on a coarse pointer the header's row-height halo (`[data-header-zone] button::after`) no longer applies to `.tap-target` buttons, whose own centred box combined with it slid a crumb's hit area half its width to the left, over the dropdown.
- Tests: `test/shortChromeHeader.test.js`; e2e helper `openModule` uses the dropdown where there are no tabs.
