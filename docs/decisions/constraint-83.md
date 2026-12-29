# Owner product constraint #83

83. **(2026-12-22) New car lots JOIN their aisles; cross aisles = a loop.**

Michael, 2026-12-22:

> "it seems like we should put a loop road because we don't want dead ends. And then I think we also need to account for … end spaces, like in corners … where like normally you would need some sort of like hammerhead looking shape … so that you can back out of the parking spot … right now we're showing a parking spot in like, you know, most of the corners, even though you normally wouldn't design them there."

> "on the 300 versus 400, like maybe we should just have that as a setting … maybe it defaults to 400 and then you can set it to 300 or something."

> "Yeah, ship it … just go ahead and ship the cross [aisles] already."

As built (`lib/parkingConnect.js`; stored only as `el.cfg.connect = { ends, every }`):
- **A lot drawn from now on** gets a drive one aisle wide across both ends and a cross aisle wherever a row would run longer than 400 ft, spaced evenly. **A lot saved before this has no `connect` and lays out exactly as it did** until the person picks it in the panel (which shows the stall change first).
- **Corners:** where an end drive turns, the outer row's corner is planted, never a stall.
- **Where a drive does not fit** (one aisle, or a lot no longer than 150 ft) and for the "Back-out space" choice, the aisle runs at least 5 ft past the last stall (Angleton Sec. 28-101, Murphy Sec. 30.07.033 and Terrell, Texas: "minimum five-foot deep hammerhead back-up space").
- **Panel** (STALLS, under Islands): Row ends (Drive aisle · Back-out space · Stalls to the edge), Cross aisles on/off, "At most every" in feet. "Set as standard" saves it for new lots (`settings.parkConnect`).
- **A split lot connects as the one lot it is.** A piece nudged up to 2 ft, slid or shortened stays in the lot (the ends most of the rows share are the lot's ends); a piece pulled away leaves two lots. The setting is written to every row of the run.
- **Switching Cross aisles On for a saved lot joins its ends too** (`withCrossAisles`; Michael, 2026-12-22 on PII and PIII - Walmart: "I don't understand what happened to our loop road … I thought it was supposed to loop up top here … those islands don't make sense"). It used to store `ends: "none"`, so only the middle joined. A lot already saved that way keeps its layout; the panel offers it with the stall change (`connectOffer`). The link read "Join the ends" until 2026-12-29, when Michael said "no one knows what [that] means … it would be add end drive": it now reads **"Add end drive aisles"** (a lot never connected: "Connect the aisles"), and the Row ends choice reads "Drive aisle". It covers both ends of the rows; the two long sides already have an aisle.
- **A row a drive cuts ends in an island, never a stall** (Michael, 2026-12-22, about the loop: "against the loop road, there should just always be islands instead of parking spots. And obviously that should get factored into the island requirement and reduce it"), whatever the Islands setting, None included. On a lot looped at both ends those islands count toward the setting (laid out as if "Island at each row end" were ticked). Same rule as a road's own drive (constraint-63.md, constraint-72.md).
- **A road that clips only the lot's own end drive or cross aisle still trims the lot** (Goose Creek PIII, 2026-12-22: joining the ends put the loop, which holds no stalls, in the corner the angled road crosses, and the lot was painted under the road). `roadTrimOf` looks for the road in the lot's drives as well as its stalls, so the corner traces the road (constraint-63.md).
- A single row with a lane beside it (the strip along a building) and 45/60 degree stalls are unchanged.
- No code or design guide read sets a binding cross-aisle distance (Round Rock 300 ft, Albuquerque 400 ft, WSDOT 400 ft); 400 is the owner's default.
- **Amended 2026-12-29:** each stretch between two drives has its own end islands with the rest even between them, outer rows are one stretch, a planted corner is the row's end island, and the leftover length is shared by all the islands (constraint-72.md, 2026-12-29).
- **Amended 2026-12-29 (later): a lot with cross aisles ALWAYS has its end drives.** Michael, on PII - Walmart, the fourth time he asked: "why did we lose the loop right at the north … What keeps happening? Like the north loop road in the parking." The lot was stored `{ ends: "none", every: 400 }` by the first Cross aisles switch (joined the middle only). It looked looped only because the road's 70 ft setback cut its north end and the road trim draws a drive along a cut; at 20 ft nothing was cut and the ends were open again. `connectSpec` now reads `ends: "none"` with cross aisles as `"drive"`, so the loop no longer depends on a road, a setback or the lot's shape. **Open ends exist only when a person picks "Stalls to the edge"**, which stores `open: true` (`withRowEnds`) and sticks through every later edit. This replaces "a lot already saved that way keeps its layout": such a lot changes without a click. A lot with no cross aisles and no `connect` is still untouched.

Tests: `test/parkingConnect.test.js`, `test/parkingIslandsEven.test.js`.
