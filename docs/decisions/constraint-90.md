# Constraint 90: a car parking lot is shaped with points you drag, and its rows stay square (2026-12-29)

Owner, 2026-12-22, on the car lot beside the Goose Creek building: **"I'd like a way to kind of shape it how I want it. And so if we took it out of this rectangle and
instead added like control points and then made it a polygon, I think we could make more parking out of it … One that like curves along the road better. But I don't know
what the best way to do this without like breaking the software."** Shown working options, he picked **B: "Drag points, rows stay square. Built like Reshape on
buildings: drag, add or remove points, reset to a rectangle."** NOT chosen: A stretch the rectangle over the street, C turn the rows along the road, D a row of stalls
on the slanted edge.

What is built:

- **Reshape** on the lot's right-click menu and in its Properties panel. Drag a point; press the outline to add one; right-click a point (or Delete) to remove it;
  Escape puts a drag back; each move is one undo; **Reset to rectangle** in the same two places. A dragged point squares up with its neighbours when it is nearly there
  (Alt turns that off). An outline that would cross itself is held, and says so.
- **The lot stays a rectangle underneath** (`el.cfg.shape = { pts, w, h }`, lib/lotShape.js): the outline is an extra in the lot's own feet, scaled when the rectangle is.
  Resize, one more row, turn, duplicate, move with the building: all carry it. **No shape stored = nothing new runs; a saved lot never changes by itself.** Four points
  still on the four corners lay out exactly like the plain rectangle.
- **One answer for the stalls.** The ground outside a slanted side is kept clear the way a road's is (lib/parkingRoadTrim.js `shapeTrimOf` / `roadTrimOf`), so the drive
  along the edge, islands (#72), row ends (#83), the road setback (#63), the count, Yield and both PDFs follow it with no second engine.
- **Roads that end on the lot** (lib/lotReshape.js `roadsToOutline`) run on to the new pavement edge along their own last leg, up to the ordinary follow limit (#48); a
  road the lot grew OVER is cut back to the edge however far that is. A road meets the PAVEMENT, which the setback may hold back from the outline (`pavedEdgeOf`).
  The same for a RECTANGLE a street holds back: after Reset to rectangle, a resize toward the street, or a new setback, its driveway ends on the pavement
  (`roadsToPavement`; found on the live signed-in check 2026-12-29, where Reset left the driveway short of the lot).
- **Split rows** keep the whole lot's outline, so splitting changes no stall. A split lot has no points; Reshape on any row or aisle makes one lot of them first and
  says so.
- **While it is selected** its real points are the only squares on it, joined by a thin dashed guide. The guide is not a selection outline (#84 has none): pressing it adds
  a point, and at a road the pavement stops short of it, so without it the points float in the grass beside look-alike marks on the paving.
- **Attached to a building:** no point crosses the wall and at least one stays on it (the along-the-wall heal reads the rectangle).
- **A free-drawn car lot** is now laid out for real, rows along its longest side. One saved before this keeps its estimate and offers "Lay out stalls".
- A drag costs no layout: components/LotShapeHandles.jsx keeps the moving outline to itself and asks the plan once, on release (NO-PER-MOVE-WORK).

Guards: `test/lotShape.test.js`, `e2e/parking-shape.spec.js`, and every parking suite (a shape-less lot is unchanged).

**2026-12-29, the green box on the north road** ("why is this green box coming back on the road"): a drive entering a lot near its corner cuts a strip just inside the lot's face, past the corner, so its own end cannot run on beside the lot (`keepOut`, `roadJunctions.js`). The strip was cut from the drive's whole road cluster, so it bit the road running past the lot. `roadNetBuild.js` now leaves every other road, its curb returns and the drive's own earlier legs out of that strip; the outline still reads the whole strip so the passing road keeps its edge line. The Dec 22 fix covered only the other cutter (the lot's rectangle). Guard: `test/driveJoinKeepsRoadPaving.test.js`.
