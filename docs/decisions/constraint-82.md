# Owner product constraint #82

82. **(2026-12-22) Car and trailer parking panels open with ONE row: count · Area (AC / SF, one weight) · Rows − n +.**

Michael, 2026-12-22 (thread "Improve car parking menu's top numbers"), on the car parking Properties panel's old top row (Stalls · Footprint · Acres):

> "acres and footprint should be like, let's figure out how to put those top three up there. Because footprint and acres are the same thing … So it needs to be 3 at minimum. So the 7 rows, we could do 7 rows instead."

> "instead of footprint, it would have been area, and then like 1.838 or 1.83 AC / whatever the square footage is … maybe the number should be by itself, but then the plus or minus should still be there."

Round 2 he asked: "the rows should be centered … I don't like that we're taking up a whole row of space just with the 79,000 square feet … the plus and minus beside the rows, that should be in some sort of rectilinear shape to match everything else." Round 3 (artifact "Car parking panel: top three numbers"): "this is great … the button for near edge doesn't need to be green … square feet shouldn't be bolded. Or it should be bolded … it should just be consistent … ship everything else."

As built:
- **Top row (car AND trailer):** `Stalls|Trailers · Area · Rows`. Area is ONE line, `1.83 AC / 79,920 SF`, acres and square feet in the SAME weight and colour. Rows is the number alone, centred under its label, with a small SQUARE − and + either side (the panel's small-control shape, never round chips). One component: `components/parkingPanelParts.jsx` `ParkingStats`.
- **Car panel order** (`components/CarParkingPanel.jsx`): top row · STALLS (Stall depth, Stall width, Drive aisle, the near-edge Stalls | Aisle switch, Islands) · OVERALL (Length, Width, Rotation) · Grade (folded, Slope) · APPEARANCE · Pin / Split rows / Delete element. A ⚙ beside ✕ opens the parking Standards.
- **Removed:** the Module line, the Stall rows line (the top row's counter replaces it; the trailer panel's Rows line too), the Footprint and Acres columns, the basis line + "Standards ↗", the "Standards → Colors" line, the Aisle side picture cards (now the switch). ADA and Pad elevation leave the panel ("only Slope makes sense", 2026-11-24) but still show, with Grade unfolded, on a lot that already stores one, so a stored value can be cleared.
- **Units sit outside the boxes,** Rotation's ° included ("the degree on rotation … we gotta put that where it should go").
- **The near-edge switch is neutral grey, never the site green.** Its wording ("Near edge" / "Next to building") is still OPEN: a separate options round was promised.
- **Several lots of one kind selected:** the same top row with totals (Rows a plain number; "—" when a drawn lot's rows are unknown). Car and trailer together keep one total line per kind.
- **Phone sheet:** a boxed number grows to the touch height as one piece (its digits were cut off before, in the trailer panel too), and the Rows squares grow to a touch size.

Guards: `test/carParkingPanel.test.js`, `test/multiProps.test.js` (stall totals), e2e `car-parking-spec-sheet-controls`, `parking-islands`, `panel-layout-a-everywhere`.
