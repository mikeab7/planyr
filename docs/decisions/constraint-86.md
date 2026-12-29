# Constraint 86: a bump-out draws as part of its building (2026-12-22)

Owner, on Goose Creek (PIII - Walmart): **"I'm not sure why the bump out has separate outlines and has a shadow on it … it's got a
thicker outline. It should match the rest of the building in terms of its outline, and it should look more seamless. I don't know
why it's casting a shadow on the building."**

Why it looked that way: a corner bump-out is stored as its own element, usually created after the truck court. It painted its own
box on top of the court: a line across the seam, a shadow on its own building, and a full-width outline where the court covers half
of the building's own wall line.

What is built (`lib/buildingOutline.js` `bumpOutPaintPlan`, drawn by `components/elementRender.jsx`):

- The building paints one ring through itself and its bump-outs: one outline, one fill, one shadow. A bump-out paints nothing and
  keeps its own press target, so it is still selected, resized and deleted on its own. Nothing is stored.
- When something other than paving was drawn between the two and really covers the bump-out, the bump-out repaints its own ground at
  its own place (`raised`), still with no seam and no shadow, so it is never lost (constraint #10). Paving is already cut around it.
- The grey dock-wall line of the column grid is gone: it was thinner than the outline and dulled that wall.
- **The COLUMN LINE at the seam STAYS (owner 2026-12-29: "you've even eliminated the column line. That's not what you were supposed to do. Like
  everything else is right except for the elimination").** Removing the dock-wall line also removed the only line between the bump-out and the
  first bay. Seamless means no WALL and no shadow at the seam, never no column line: wherever a bump-out joins a building that shows its
  column grid, an ordinary interior column line runs across the opening, on every wall, and it goes away with the grid (`bumpSeam` in
  `components/elementRender.jsx`).
- The Map's drawing of a plan and the plan thumbnails use the same rule. Google Earth (KMZ) still exports a bump-out as its own piece.

Tests: `test/buildingOutline.test.js`, e2e **bump-out-seamless**, and real pixels at three zooms and in both PDF kinds with
`ui-audit/verify-bump-out-seamless.mjs` (works against planyr.io signed out).

**Editable PDF stacking (2026-12-22, B2671454 follow-up).** The building and its bump-outs are one annotation, so it has one place in the stack. A bump-out the building draws (`merged`) paints nothing and does not count toward that place; before, it carried the whole building up and the building printed a full wall line over a sidewalk or court that covers half of it on screen (older than PR 3360: the same on the build before it). A `raised` bump-out does count, so whatever was drawn between the building and it is cut out of the building's own drawing (`opaqueInk` in `lib/annotationExtract.js`). Checker, all 120 drawing orders in three layouts: `ui-audit/verify-pdf-stacking-parity.mjs [https://planyr.io]`.
