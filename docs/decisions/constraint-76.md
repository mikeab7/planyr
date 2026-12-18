# Owner product constraint #76

76. **(2026-12-18) A divided road's MEDIAN rounds out at each end and is held by a grey curb line.**

Michael, 2026-12-18 (thread "Round boulevard median ends with curb", with a screenshot of his PII-III Walmart plan in Baytown, a 4-lane boulevard with side roads teeing in): "The median in a divided boulevard should, round out at the end and then have a gray line to signify the curved line that holds the median."

Before this, the median band was a flat tint clipped to the road's decoration domain (`roadDeco.js`), so it stopped on a SQUARE cut with no edge wherever it ended (a junction throat, the road's own end, a taper).

As built:
- The median is the band cut to where the road's decoration may paint, then OPENED by its own half-width (`lib/medianNose.js`, `roundedMedianRings`): straight edges are unchanged, every end comes back as a half-circle whose tip sits on the old cut. A junction opening keeps its full width; the nose never pokes into the crossing. Where the band narrows (a taper) the median ends where it is still full width. A piece shorter than it is wide draws nothing.
- Outlined in the ROAD'S OWN curb colour and curb weight (the road style's stroke, `curbStrokePx(roadCurbWidth(el))`), so it reads as the same curb as the road's outer edge and follows a restyled road.
- Drawn last among the band fills so no lane fill covers its curb line. Screen and sheet are one render; the editable and flattened PDFs both carry it (PDF-PARITY).
- Cached per band-edge array (VIEW-INDEPENDENT-ONCE): a pan or zoom never re-runs the clipper.

Guards: `test/medianNose.test.js`, e2e **median-round-nose**, `ui-audit/verify-print-median-trailer-label.mjs` (the sheet's median path carries a real fill AND stroke colour).
