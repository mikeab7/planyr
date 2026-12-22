# Constraint 84: what is selected is tinted blue (2026-12-22)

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
