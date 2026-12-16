# Owner product constraint #68

68. **(2026-11-26; look B1 chosen 2026-11-30; restored 2026-12-16) On the Site Planner right tool rail a tool and its current setting sit together on the left; the ▾ stands alone on the right.**

Michael, 2026-11-26: "when it's road, it should be road like 26 foot, and that should be together, the road and the dimension, or the parking and the dimension … together on the left, and then the drop down should offer more options as opposed to the way that I've got it set up now." 2026-11-30: Measure keeps its symbol (not "Length/Polylength"); Building shows SL / CD, nothing for no docks; the rail stays today's width; B (divider between the halves) "makes the most sense" but must look refined, so the soft-divider-plus-thin-chevron version (B1) was built.

History: the first rail work (B2142832, 2026-10-05) put the size INSIDE the ▾ pill on the right. The redesign was mocked up on 2026-11-26 and 2026-11-30 but its thread ended with the B1/B2/B3 pick open and the prototype uncommitted, so it never shipped. Michael noticed 2026-12-16 ("I thought we had already moved…"); restored that day (B2671400).

- Left button: icon + name + setting, arms the tool; accessible name stays the plain name ("Road") so selectors and screen readers are unchanged. Right button: only the chevron, fixed box so every ▾ shares one column; its aria-label and tooltip say the setting in words.
- Not chosen: arrow in its own box (A), setting as an outlined dropdown chip (C), divider only on hover (B2), two pills on hover (B3).

Guards: `test/toolRailModel.test.js` (setting renders in the left button, never the ▾), e2e `tool-rail-values`, `measure-menu`.
