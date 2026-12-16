# Owner product constraint #68

68. **(2026-12-16) A selected SITE ELEMENT is outlined ON ITS OWN BOUNDARY, never by a second rectangle around it.**

Michael, 2026-12-16, with a screenshot of a selected truck court on Building 1: "when I select an item, I don't understand why it gives me like effectively a second rectangle to select it. Like … for the truck court I've selected here, we can just use the boundary of the truck court. Same thing for car parking, trailer parking, building, etc., as opposed to creating a new outer rectangle."

- `elSelOutline` (SitePlanner.jsx) draws the blue outline through the element's own corners (`elCorners`) or its own ring (polygon elements), the same points the corner and edge grips sit on. No outward offset.
- The outline paints BEFORE `handleNodes` in the handle layer, so each grip stays a clean white square on top of the line.
- MARKUPS keep the B848720 outward gap (a blue line exactly on a user-coloured markup outline read as paint); a multi-selection already hugged each footprint (`selectionRingFeet`) and is unchanged.

Guards: `test/elementSelOutlineOnBoundary.test.js` (source + paint order), `e2e/selection-outline-on-boundary.spec.js` (every element type, square and rotated, grow, shrink and undo; a markup known-good arm that must still SEE its gap). B2671407.
