# Setback ring corners (B2671480, 2026-12-29)

Goose Creek "PIII - Walmart", Parcel 2 · A: the north setback line ran 25 ft past the east one at the NE corner.
Cause (read from the real plan): the parcel ring has a 0.14 ft jog at that corner. An offset of an edge shorter
than its setback is pushed past its own ends, so the ring ran BACKWARDS along it (hook + overshoot).

Rule in `lib/parcelOffset.js` `buildOffsetRing`:
- an edge under 0.05 ft (repeated point, ring repeating its first point) is skipped; the corner is mitered between the real edges either side;
- two edges running the same way with the same setback are one line (no double point);
- a ring edge pointing opposite to the parcel edge it came from is replaced by the point where its neighbours meet (`dropInvertedEdges`);
- different setbacks on a straight joint still step (bevel) as before.
`edgeRuns.js` and `setbackChips.js` give a zero-length edge the previous bearing so it cannot split a side or stack a second chip.
Setback distances and which sides have one are untouched. Real parcel buildable area moved 2 sq ft of 4.39M.
Guard: `test/setbackCorners.test.js` (includes the real 16-point ring). KMZ carries no setback lines.
