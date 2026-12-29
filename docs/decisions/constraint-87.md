# Constraint 87: a truck turnaround is one circle you drag anywhere, and the paving follows (2026-12-22)

Owner, sending a civil drawing (a truck court that ends in a round bulb with a dashed "130' TRUCK SPIN" circle and a curb): **"I want to
be able to add this truck turn to my truck courts. And I'm wondering if maybe it's when you click on the truck court itself, a plus shows
up kind of how it does now. For the building."**

Round 2 (four options were too alike): **"how different are all of these really? Like maybe there's like a circle that I can manipulate
and like type in its dimension. And it just like auto accounts for the bump out."**

Round 3, his own rule: **"Walmart uses 130 feet, so that should definitely be an option … I should be able to click and drag it, honestly,
and it should be able to go into the trailer parking … if I drag it too far past the current parking, then it should just extend the
paving so that really it looks like a semicircle and then a rectangle … it should kind of track along the vertical line and even the
horizontal line."** Approved: **"I like where we're at with round 3. Let's implement."** Label: **"it shouldn't say … WB-67. … We just
need the 130-foot truck turn label."**

What is built (`lib/truckTurn.js`, drawn by `TruckTurnNode` in `components/elementRender.jsx`):

- Select a truck court (dock wall or end wall): an amber "+" sits just past each OPEN end (nothing paved or built right past it, no turn
  there yet). The "+" drops a 130' circle, mostly past the end, flush with the outer edge of the court + its trailer rows, lifted outward
  until the truck circle clears a corner bump-out or any building.
- Stored only on the court: `court.turns = [{ end, du, vw, d }]` (which end, how far past it, how far out from the wall side, diameter).
  It moves, rotates, saves, syncs and undoes with the court; a stretched court carries it out with its end.
- Drag the centre dot anywhere (over the trailer parking too); drag a grip to size it; type the diameter or Remove it in the court's
  Properties ("Truck turn"). One undo per gesture.
- The paving it lays is DERIVED: the truck circle + 5' all round; past the court's end a rectangle runs straight back to the court; out
  past the trailer rows a rectangle runs straight back to them (semicircle on a rectangle). Inside the court + trailer rows it adds
  nothing. Never over a building or bump-out. The trailer stalls under it drop out of every count (label, panel, Yield); the new paving
  joins the Yield paving total and the court's Area.
- Drawn in the court's own colour with a grey curb where it meets open ground, the dashed truck circle with a diameter line, and ONE
  label: "130′ TRUCK TURN" (no WB-67 line). The selection outline runs round court and turn as one shape (constraint #69).
- Flags, never fixes: runs into the building, a road, a pond, parking, other paving; crosses the property line or the paving setback.
- Prints as drawn; the editable PDF carries it as one "Truck turn" Stamp (never a member of the court: that would lift the court over its
  trailer row, B2671444); Google Earth (KMZ) gets the new paving under "Truck turn".

Not chosen: round 1's A–D (spin bulb, rounded end, squared pocket, WB-67-sized path) and round 2's hull fill (diagonal tapers) with its
"fits a WB-67" line. Reference: TxDOT Roadway Design Manual Table 4-1, WB-67 minimum design turning radius 44.8' (outside front wheel).

Tests: `test/truckTurn.test.js`.
