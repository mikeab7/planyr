# A sliver of misaligned boundary is not a second jurisdiction (2026-12-22)

Owner report (Grand Port, Concept A): the header read "City of Baytown ETJ +2" and the details said "99% by area". He asked for the stray 1% to stop reading as another jurisdiction, and for it to be prevented in general ("it's just 1").

What was true (measured against the City of Baytown's own published layers, read live 2026-12-22, and the recorded fixture):
- The "+2" is the pill's count of facts it hid to fit: "Baytown limited-purpose annexation (99% by area)" and "Chambers County". Not two jurisdictions, not errors.
- The lot (Chambers CAD prop 53773, 100.2 ac, Kilgore Pkwy) is 100% inside Baytown's ETJ layer and 99.06% inside the limited-purpose annexation polygons. The missing 0.94% (3,793 m², 0.94 ac) is one ribbon along the lot's north edge, at most about 4 m (13 ft) wide: the annexation line and the parcel line are the same line digitised twice, a few feet apart.

Rule (code: `snapSliverShare` / `isEdgeSliver` in `lib/jurisdictionShare.js`): width and position decide, never percent alone. Snap only when the minority side is thin (an opening by 6 m removes it), hugs the site edge (nothing deeper than 6 m inside), and is under 3% of the site. A real small block, a belt 20 m deep, a corridor through the middle and every true split are untouched. `rawShare` is always kept.

Not changed on purpose: the pill's "+N" wording (a UI change, owner-gated to a design round).
