# Owner product constraint #68

68. **(2026-12-16) A truck court (dock wall or end wall) and an end wall's trailer parking / road may be DRAGGED PAST the building's corner and stay there; deleting an end-wall truck court leaves what was beyond it in place, untied.**

Michael, 2026-12-16, on his Goose Creek Phase 2-3 Walmart plan: "If I delete the truck court and there's trailer parking after it, as in further from the building, that trailer parking should no longer be tied to the building, at least. And then also, it's not letting me drag the trailer parking up or down to like expand it past the building boundary." Then: "when I do drag it, it lets me drag it, but then it snaps back", and "now that I found it actually doesn't allow any truck court to go past the building wall. So let's fix that."

- A user resize that carries a piece's along-wall span past the building's own corner stamps `alongPast: true` with its `alongLen`/`alongAnchor`/`alongOff` (dock zones: `refitChildrenIn` via `spanPastWall`; end-wall flush pieces: `extentFieldsFor(…, { beyond: true })`). `anchoredAlongSpan({ beyond })` then keeps that span unclamped.
- Without the stamp nothing changed: a host that shrinks under a stored length still re-clamps it (B1123 / NEW-1 tests), and the court still sits on the clear bump-out face (B492). A later drag that ends inside the wall clears the stamp.
- The load-time heal `normalizeHostRuns` treats a stamped run as intent, never as another host's copied number.
- Deleting an end-wall court (`wallCourt`) from the panel bin, the canvas Delete key or a menu un-ties the flush pieces beyond it (`detachBeyondRemovedWallCourts`) and keeps their geometry; Undo restores the court and the ties.
- **Streets (owner 2026-12-16, "a street adjacent to the building, like on the end wall, I can't extend it further than the end wall itself"):** a road bonded to a building (dock-chain road, rear / end wall road) has round END handles whose old drag (`roadEnd`) wrote the box straight into the plan, so the wall relayout pulled it back to the wall. `startRoadEnd` now hands a bonded road to the ordinary along-the-wall edge drag (`startEdgeResize`), so it stamps `alongPast` like every other wall layer. A free / centerline road keeps the angle+length drag.

**AMENDED 2026-12-29 (PII - Walmart, the south trailer row, 1,907 ft on an 1,817 ft wall): "I don't know why … it shows length and then full wall, and then it says largest allowed is 817, which is not true. We don't need to have a largest allowed. And the feet is not centered on the 1907 like the rest of them are."**

- A length TYPED for any layer on any wall (truck court, trailer rows, walk, buffer, road, car parking) is taken as typed, longer or shorter than the wall: `assemblyOps.setDockLayerLengthIn` (dock walls) and `setWallKidLengthIn` (rear / end walls), one rule each. It is held from the end or centre it already had. Typing the length it would have by default puts it back on tracking its court / wall. The box's only ceiling is `MAX_DIM`, a typo guard.
- Walks and buffers on a rear / end wall may now run past the corner too, typed or dragged (`extentFieldsFor` / `wallKidExtent` with `beyond` for every kind). A typed court is no longer capped at the clear face between bump-outs; an untouched one still sits on it.
- The load / save heal used to drop a length within 6 ft of the court's as an "echo", so a typed 1,910 beside a 1,907 ft court went back by itself. A layer that carries an anchor (every length stamped since anchors exist) is an echo only when it is the court's own length in the court's own place (`layerIsChainEcho`).
- The "· full wall" / "Full wall" text and link are gone from the Length row. Typing the wall's length does the same thing.
- A length of 0 or less keeps the size the piece had and says "Kept N" (`NumInput keepBelowMin`); it used to collapse the piece to 1 ft.
- A note under a number box never moves the row's label or unit off the number (`[data-has-note]`, index.css).

Guards for this amendment: `test/typedWallLength.test.js`, e2e `typed-wall-length.spec.js`.

Guards: `test/wallCourt.test.js`, `test/zoneAlongAnchor.test.js`, e2e `truck-court-past-corner.spec.js`, `wall-court-end-wall.spec.js`.
