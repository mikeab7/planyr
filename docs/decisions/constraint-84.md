# Constraint 84: how anything selected looks (2026-12-22, amended 2026-12-29)

## AMENDED 2026-12-29: POINTS ONLY, no outline. This section is the current rule; where the rest differs, this wins.

Owner, 2026-12-22, on his selected Grand Port tract boundary (a heavy closed line): **"the select of this boundary is way too
much. Like how big it ends up being, like something shows it selected on either side … It doesn't need to be that big."** He
picked option C, "Points only", of four on a page drawn by the real app (A down the middle of the line, recommended; B a snug
edge; D a soft glow), whose rule read "Small squares sit on corners and along long sides. No outline anywhere."

- **One rule for every kind** (site pieces, drawn shapes, lines, deeds, easements, measurements, text boxes, lots), one or many:
  small white squares with a blue edge ON the item's own line. So a selection is never bigger than the item, at any line weight
  or zoom. The item's own line keeps its real weight: selecting it no longer thickens it.
- Filled things still turn light blue; a shape with no fill and no hatch, and any open line, gets points and no tint.
- **Locked = grey points, no tint** (was grey dashes). It still stays put in a group drag.
- The squares are marks, not grips. One selected thing's real drag points are bigger and paint over them.
- Points: every corner and open end, then a side is halved, quartered… as it gets longer on screen, so zooming adds points and
  never slides one. A measurement has them on its corners only, because its side lengths are written along the sides.
- Three faults of the old outline went with it: a deed was highlighted as an OPEN line (both sides, its closing side missing);
  its gap used the typed line weight, though the drawn line thins as you zoom out; and up close it sat inside a thick line.

## As first built, 2026-12-22 (blue tint)

Owner, picking option B of four on an interactive page of the real app (Glow, Blue tint, Blue outline, Spotlight):
**"And yeah, let's ship blue tent. Ship blue tent."** (Blue tint.) His report: select all drew "skeleton-looking pieces of,
like, roads and whatnot … it just looks odd."

What he approved, and what is built (`components/SelectionHighlight.jsx`, `lib/selectionHighlight.js`):

- Everything selected turns light blue, "like selected text", inside a blue line with a white edge. The white edge keeps it
  readable on anything, a blue item included.
- Site pieces that touch (a building with its courts, trailer rows and parking, a road running into them) read as **one shape**.
  A road is its real pavement edge, never its centreline.
- Lines, measurements, clouds, easements and text boxes keep their own shape. A measurement takes in its number, a text box its
  arrows. Names and dimensions belong to their item and never get a box of their own.
- **One thing selected gets the same highlight, and that is the only time the drag points show.** With two or more there are no
  drag points and no add buttons. One selected site element still has its line on its own corners (constraint 69).
- **Locked = grey dashes and no tint**, to show it stays put. The building's lock speaks for what is attached to it.
- A tag at the bottom counts them: "12 selected · 3 locked". Hidden things are never highlighted. Lots and image overlays are
  not part of select all.
- In a group drag the highlight travels as one.
- While a selected item's own colour is being changed, the tint steps aside so the true colour shows (constraint 71); selecting
  it again brings the tint back. (Added in the build, not on the page; told to him with the result.)

**Amended the same day: a drawn shape with no fill gets the OUTLINE ONLY.** Owner, on a cloud at 0% fill: "now the cloud fill is
throwing me off a little bit because it just looks so odd … maybe there's a way where it can just select the outline of the cloud
as opposed to fill the cloud as well." Applies to clouds, polygons, rectangles, ellipses, area measurements and easements that
have no visible fill and no hatch, alone or in a group (`isHollow`, the same "is there anything inside" answer clicking uses,
constraint 61). Any fill or hatch, however faint, keeps the tint. Site pieces, lines and text boxes are unchanged.

Not chosen: A glow round the outside edge, C blue outline on every piece, D spotlight (dim the rest).

Speed: the site outline is built once per selection in plan feet and only its transform changes on a pan or zoom; a group drag
slides the held shape and rebuilds it once on release. Do not make either depend on the view.

Tests: `test/selectionHighlight.test.js`, e2e **selection-highlight**.
