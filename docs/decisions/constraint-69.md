# Owner product constraint #69

69. **(2026-12-16) A selected SITE ELEMENT is outlined ON ITS OWN BOUNDARY, never by a second rectangle around it.**

Michael, 2026-12-16, with a screenshot of a selected truck court on Building 1: "when I select an item, I don't understand why it gives me like effectively a second rectangle to select it. Like … for the truck court I've selected here, we can just use the boundary of the truck court. Same thing for car parking, trailer parking, building, etc., as opposed to creating a new outer rectangle."

- `elSelOutline` (SitePlanner.jsx) draws the blue outline through the element's own corners (`elCorners`) or its own ring (polygon elements), the same points the corner and edge grips sit on. No outward offset.
- The outline paints BEFORE `handleNodes` in the handle layer, so each grip stays a clean white square on top of the line.
- MARKUPS keep the B848720 outward gap (a blue line exactly on a user-coloured markup outline read as paint); a multi-selection already hugged each footprint (`selectionRingFeet`) and is unchanged.

Guards: `test/elementSelOutlineOnBoundary.test.js` (source + paint order), `e2e/selection-outline-on-boundary.spec.js` (every element type, square and rotated, grow, shrink and undo; a markup known-good arm that must still SEE its gap). B2671407.

**AMENDED 2026-12-22: paving that reaches over a bump-out is traced AROUND it.** Michael, with a screenshot of a selected truck court on PII-III - Walmart whose box took in the corner bump-out: "it should maybe add … either 2 or 3 points, whatever it needs to make it look like the thing is tracing all the way around the bump out, but actually all the way back to the edge … that corner should still show up, but it should just kind of draw around it."

- `pavingOutlineOf` (`lib/pavingCarve.js`) is the paving's boundary less the buildings over it, the shape its fill already has. Derived, nothing stored; a building edge within `OUTLINE_SNAP_FT` of the paving's own edge counts as that edge, and a strip under `OUTLINE_STRIP_FT` left outside a bump-out is not traced, so there is never a doubled line.
- The court is still one rectangle: its four corner grips stay put (one now sits on the bump-out's outer corner), the side grip moves to the part of the side that still shows, and each turn gets a small dot. The dots are marks, not grips; the bump-out's own grips size it.
- Single and multi selection read the same answer. Trailer and car rows are not cut by a bump-out, so their outline is unchanged.

Guards: `test/pavingCarve.test.js`, `e2e/paving-off-bump-out.spec.js`.

**Amended 2026-12-22 (constraint 84):** the line is unchanged for one selected element; under it sits the blue tint and a white
edge. Several selected elements are one merged tinted shape instead of an outline each. A locked element is grey dashes.
CLAUDE.md's wording was shortened the same day; his full words were "we can just use the boundary of the truck court … as opposed
to creating a new outer rectangle".

**Amended 2026-12-29 (constraint 84, "Points only"):** the blue line itself is gone. What marks a selected element is a set of small
points, and they sit on this same boundary: its own corners, around a bump-out. `elSelOutline`, the separate turn dots and the
markups' outward gap (B848720) were removed; a drawn shape's points sit on its own line too, which never repaints its colour.
