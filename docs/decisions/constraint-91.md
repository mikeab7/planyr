# Constraint 91: a road enters a car lot at its aisle's width, and every curb is one line (2026-12-29)

Owner, 2026-12-22, on Goose Creek phase 2: **"I've got a 30-foot road … but when it connects into the auto parking, its like throat is bigger than even the drive
islands, which obviously doesn't make a ton of sense … it needs to account for all the angles that it could come in at, and different drive aisle widths."** On the
narrowing: **"the rate of change is just kind of off. Like, it should be smoother."** 2026-12-29, with two close-ups: **"fix these entrance lines … you might need to
go back to the drawing board on how you draw these."**

## The entrance (lib/driveEntry.js, shape in lib/driveEntryShape.js)

- Where a road ends on a rectangular car lot it is re-aimed to arrive square and narrowed to the aisle's width. The narrowing happens INSIDE its turn: each curb is
  straight, ONE arc, straight. A road that already arrives straight eases over a long run. Never a separate taper piece.
- It lines up with the aisle on an end, or with a drive across the lot when one is near; through a row of stalls it takes whole stalls and gets an island each side; at a
  lot corner it sits flush, never leaving a sliver.
- A corner is rounded only where there is open pavement to turn into; beside a row the curbs run on into the islands.
- **The road stays where it was drawn.** A corner drawn close to the lot keeps its distance from it; when the turn cannot fit there the road keeps its plain end
  rather than move (Tsakiris Concept A: the fire lane beside the building had been swung 40 ft off its line).
- DERIVED, never stored: `roadShapesOf(els, settings)` is the one answer, delivered as `trim.entry`; drawing, count, Yield and both PDFs read it.
- A lot shaped by its own points (constraint #90) keeps the plain opening and its own way in.

## The curb (lib/roadCorners.js, lib/roadNetBuild.js)

- The pavement is put together first (roads, corners, openings), then **the curb is the finished pavement's own edge, drawn once.** The old way drew a stripe per road
  and per corner and hid the overlaps; that is what left steps, hooks and doubled lines. `roadNet.stripes` is gone; do not bring back per-road curb stripes.
- Corners are true arcs tangent to both edges (`cornerPatches`), on the thousandth of a foot, at every angle, on straight and curving roads, beside medians.
- At a lot the curb is cut along the lot's edge and tapers into the lot's own curb (`finishCurbs`).
- One curb weight for screen and paper (`exportStyle.curbLine`): true scale with a floor, never dependent on the zoom the print was made from.

Guards: `test/driveEntry.test.js` (every side, angle, width, turned lots, dragged past both corners), `test/roadCorners.test.js`, `test/junctionLinework.test.js`,
e2e **road-enters-car-lot**, **road-junction-linework**, **road-junction-deco-seam**.

Browser checks, run on demand against a local build: `ui-audit/verify-road-junction-cleanup.mjs`; signed in on the live app: `ui-audit/verify-junction-linework-live.mjs`,
`ui-audit/verify-junction-deco-live.mjs`.

**Speed (2026-12-29).** Finely drawn arcs made dragging the PII building twice as slow until the clips that never touch a drive were answered without Clipper
(`clipPolylineOutside`), corner arcs were drawn at a hundredth of a foot, and a lot looked only at the stretch of road beside it. Check a drag of a building with a
road-traced lot against the live app before drawing anything here more finely.

**The lot's side of the join (2026-12-29).** The lot's own curb is a paler band than a road's, so even one unbroken curb line looked as if it stopped where it met the lot. The side of a
car lot a road opens on is now drawn by the road, in the road's curb colour and weight, on to the lot's corner (`roadNetBuild.lotCurbsOf`); the lot leaves that side to it. Its other sides are unchanged.

**Lots shaped by their own points (2026-12-29, #90; Michael: "you understand the issue with it expanding the road the way it did, right?").** The first version left a shaped lot on the plain opening, so
a 40 ft road met the side at an angle, spread to about 50 ft and ran into the corner point. A shaped lot now gets the same entrance on any of its sides, slanted or not: square to that side
(`lotShape.edgeAt`, `driveEntry.landing`), the aisle's width, kept off the corner points. A corner near a point keeps as much curve as there is edge for, and a drawn bend that would make an S with the
turn is run straight past when that moves the road 12 ft or less.

**The road and the lot's own drive are one line of travel (2026-12-29, PIII; Michael: "Why can't you get the road entrance to like coordinate with the entrance … into the employee parking?").** The ROAD
gives, never the lot: its last stretch shifts over so its centre line is the drive's, at the drive's width; its far end and the stalls stay. Landing beside a lot's corner:
- its outer curb runs on in line with the lot's curb, and the side of the lot round that corner is drawn by the road too (`lotCurbsOf`, `lip` in `placeOpening`), so it is one curb;
- the pavement goes right out to the corner (`withOpenings`): no rounded notch and no strip of planting above the opening;
- the stall row ends in one whole planted island. A flat side of a shaped lot (#90) opens through its row exactly as a plain lot's does; only a slanted side is cut by `openEntries`.
A road too short to carry its turn eases over instead of falling back to the plain, spreading end.

**No line crosses an island (2026-12-29).** A stall row that ends at an island beside a way in takes no end stripe there (`besideIsland`, the same rule #72 has for the lot's own islands), and the lot's outline is the ground it was laid out on, never paving and islands joined back up: that left hairline slits the outline then drew across the trees. `test/parkingLotOutline.test.js`.
