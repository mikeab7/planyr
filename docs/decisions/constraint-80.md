# Owner product constraint #80

80. **(2026-12-21) Street classes HOLD their curves (a point stops at the limit); aisles and truck drives stay free.**

Michael, 2026-12-21 (thread "Keep boulevard curves drivable while editing"), about the main boulevard through Goose Creek phase II-III (the Walmart plans):

> "for the boulevard, the main boulevard that runs through it, I need to make sure that it curves correctly. And so I want, like, when I go to edit it again, for it to not let me place it in a way that it won't curve correctly."

Four editing behaviours were shown on an interactive page built from the real plan (A stops at the limit, B neighbouring points give way, C warn and offer a Fix, plus today). **He picked A · Stops at the limit.** Later the same day:

> "40 miles per hour is the posted speed limit … every road type should have its own minimum."

As built (`lib/roadCurveHold.js`, classes in `lib/roadClasses.js`):
- Three street classes carry `holdCurves: true`, a centerline `minRadius` and a `reverseTangent` (straight required between two bends turning opposite ways): **Local street 300 ft, Boulevard / collector 800 ft, Arterial 2,000 ft, each with 100 ft between S-bends.** Source: City of Baytown Code Sec. 109-76(c)(1)-(2) (Goose Creek sits in Baytown's ETJ, where ULDC 1.13.B.2 applies Article 4, and ULDC 4.23.C sends curve design to Ch. 109). Baytown's 800 ft collector clears TxDOT Roadway Design Manual Table 4-4's 762 ft for a 40 mph low-speed urban street (AASHTO method 2, normal crown), so it covers the 40 mph posted boulevard. A 45 mph design (about 1,039 ft) is common practice, not a Baytown or TxDOT requirement; neither sets a design speed above the posted limit in the sections read (Baytown 109-76 gives radii by street class only; TxDOT 6.1.2 ties design speed to the anticipated target speed). Every value is editable per plan in Setup → Roads.
- **Parking aisles, truck drives, fire lanes, Public / collector (the older speed-based class) and Custom do NOT hold**: they turn as tightly as before. Nothing guesses a class from a road's width yet (Michael called that "a secondary problem"; not built).
- **Drag:** a control point goes where the pointer goes until a bend near it would fall short; then it STOPS at the furthest point along the drag that still holds, and the bearing chip reads "· curve limit". It is never snapped back after release (owner rule 2026-11-10). The fence is measured from where the drag started: a bend already short may get better, never worse. A snap-connect weld onto another road is not fenced. A junction vertex (another road tees in) is not a bend.
- **Draw a branch of a street:** the next point stops turning at the limit, keeping its distance.
- **Delete a point:** refused with a message when the bend left behind would fall short; the key is consumed so the whole road is never deleted instead.
- **Set the class:** every bend asks for at least the class radius in the same undo step; points never move. A bend whose legs are too short to hold it keeps the curve it can draw and is NOT flagged (no ring, no warning: "it should just let me be wrong", 2026-10-16; a ring was built and pulled before merge, not to be added without his say).
- The bend arithmetic is the renderer's own (`roadCornerRadii`), so "holds 800 ft" means the drawn pavement is an 800 ft curve.

Measured on his real plan (read-only, not changed): the boulevard is two road elements, both "Auto drive aisle", so every bend drew at 25 ft. At 800 ft every bend of the curving piece fits with today's points (223 ft of straight between the reverse pair). At 1,039 ft bends 5 and 6 fall short (they share a 133 ft leg, cap about 920 ft).

NOT chosen: B (neighbours give way), C (warn + Fix). Earlier owner direction stays for every other class: the hidden radius review (`lib/roadRadiusFeature.js`, "it should just let me be wrong", 2026-10-16) is unchanged.

Guards: `test/roadCurveHold.test.js`.
