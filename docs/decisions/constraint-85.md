# Constraint 85: the building label (2026-12-22)

85. **(2026-12-22) Building labels: name in CAPS leads, one letter size per plan.**

Michael, 2026-12-22: "I think building itself should just be capitalized, all caps. And then maybe bigger than the other text
beside it … It should probably be consistent with all buildings on a plan."

Four looks were shown on the real app, on screen and on the printed sheet: A name leads (recommended), B title plate, C number
badge, D corner tag. **He picked A: "Ship A."** B, C and D were not chosen.

What he approved, and what is built (`lib/buildingLabel.js`, `components/BuildingLabel.jsx`):

- The name is bold capitals and the largest line. Square feet and building size sit under it, smaller and lighter in weight,
  never faded. With grading on, the floor elevation is the last line.
- **Every building on a plan gets the same letters**, whatever its size, at any zoom and on paper. A small building drops the
  size, then the square feet. When even the name does not fit, the whole label moves outside with a short line back.
- An outside label never sits on another building. Boxed in, it waits for a closer zoom.
- **The capitals are drawn only.** The stored name, the buildings table, the Yield panel and the Google Earth file still say
  "Building 1".
- A tilted building keeps a level label while it fits, otherwise the label runs along the building, always upright.
- The letters are edged in the building's own painted colour, and the ink is whichever of dark or white reads better on it.
- **Clear height is a choice, off by default**: "Building clear height" in the View menu, "Clear height" on the print screen.
- A sheet framed far out keeps the name at a readable size.

Tests: `test/buildingLabel.test.js`, e2e **building-label**.
