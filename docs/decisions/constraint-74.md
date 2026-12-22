# Owner product constraint #74

74. **(2026-11-26; look B1 chosen 2026-11-30; restored 2026-12-16; look I chosen 2026-12-18) On the Site Planner right tool rail a tool and its current setting sit together on the left in the name's own type; every tool is the SAME filled button, and a tool with choices has its ▾ inside that button's right end.**

Michael, 2026-11-26: "when it's road, it should be road like 26 foot, and that should be together, the road and the dimension, or the parking and the dimension … together on the left, and then the drop down should offer more options as opposed to the way that I've got it set up now." 2026-11-30: Measure keeps its symbol (not "Length/Polylength"); Building shows SL / CD, nothing for no docks; the rail stays today's width; B (divider between the halves) "makes the most sense" but must look refined, so the soft-divider-plus-thin-chevron version (B1) was built.

History: the first rail work (B2142832, 2026-10-05) put the size INSIDE the ▾ pill on the right. The redesign was mocked up on 2026-11-26 and 2026-11-30 but its thread ended with the B1/B2/B3 pick open and the prototype uncommitted, so it never shipped. Michael noticed 2026-12-16 ("I thought we had already moved…"); restored that day (B2671400).

- Left button: icon + name + setting, arms the tool; accessible name stays the plain name ("Road") so selectors and screen readers are unchanged. Right button: only the chevron, fixed box so every ▾ shares one column; its aria-label and tooltip say the setting in words.
- Not chosen: arrow in its own box (A), setting as an outlined dropdown chip (C), divider only on hover (B2), two pills on hover (B3).

**2026-12-16, B1 rejected.** Built as PR 3245 (held draft). Michael: "it's literally a different font color. It's aligned differently … it's not even clear that … 24 foot is an option within road." The setting was smaller, greyer and sat lower than the name. Round 1 (A plain "Road 24′", B outlined tag, C second line, D dropdown box) was "funky": "if I see parking and then a box of 9x18 and then a drop-down caret, I see 3 items. When really, I think I should see 2 items." Round 2 (E filled button + bare ▾ outside, F outlined split button, G two outlined boxes, H corner mark) was rejected 2026-12-18: "now the detention pond button looks different from the easement button."

**2026-12-18, look I chosen ("ship I").** Round 3 offered I (every tool the same filled button, ▾ inside), J (same thin outline), K (plain until pointed at), L (one card per section).
- Every rail tool, with or without a ▾, rests on the same fill (`--rail-tool-fill`), same width and edges. A split row's wrapper carries the fill; both halves are transparent on it and each lights up on its own when pointed at. No divider.
- The setting uses the name's own size, weight, colour and baseline (`.rail-main-val` sets none of its own).
- Armed: the whole button is accent. Menu open: one ring round the whole button.
- The menus print the same token at the row's right end: SL / CD on the Dock layout rows, the car stall in the Car parking header, the trailer stall on the Trailer parking row.
- Rows sit a little apart so each reads as a button (rail gap 3 → 9; heading margins reduced by the same amount so headings keep their place).
- Not chosen: J, K, L.

Guards: `test/toolRailModel.test.js` (setting renders in the left button, never the ▾; the setting has no type of its own; plain and split tools share one fill; no divider), e2e `tool-rail-values` (Pond and Road same fill and edges, setting in the name's type, one ring, menu tokens), `measure-menu`.

**2026-12-22, space above a group heading trimmed.** Michael: "there's a little bit too much space below measure and markup … It seems like wasteful almost. But we don't need to reduce it a ton." The empty strip between the last button of a group and the next heading (Site Elements, Markup) came down by about a third (`RAIL.hdrMarginTop` 19 → 10, mirrored by `.rail-hdr`); it is still clearly wider than the gap between two buttons, and the same at every heading. Nothing else in the rail changed.

**2026-12-22, View and Imagery & Layers slimmed.** Michael: "Even like view and imagery in layers, like the margin vertically on those seems like a little much. I feel like those could be thinned down." With a mouse the plan's top-right buttons (3D, View, Imagery & Layers) stand at the shared medium control height, about the same as a rail tool, and all exactly equal; on a phone or touch screen they keep the taller box. Text, icons and widths unchanged. `lib/topRowChip.js`, `test/topRowChip.test.js`.
