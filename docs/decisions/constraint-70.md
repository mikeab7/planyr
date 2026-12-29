# Owner product constraint #70

70. **(2026-12-16) Dock doors draw as WALL MARKS, and a dock-wall exit stair takes a door slot every `dockStairEvery` feet.**

Michael, 2026-12-16: the Site Planner dock doors "are just kind of like shitty drawings". Four looks were drawn on the real app (artifact https://claude.ai/artifact/AuqBaEtv5uRhMrJcxsHTMZ): A wall marks, B leveler pits inside the wall, C a blue dock line with an "N dock doors" tag, D trailer outlines backed into each door. He picked A: "Okay, yeah, let's do A. I like the wall marks." Asked whether professional site plans stripe the truck court at each door, the answer was no (civil and broker plans leave the court blank; only trailer stalls are striped), and he said to scratch striping: he had only meant it for architectural renderings.

Then: "but we also need to account for like the stairs. Like figure out what the code is based on, or figure out how we normally do it. I think it's like about 1 every 100 feet. So we lose a dock door every once in a while." The building code does not set the spacing (IBC 1017.2 / 1017.2.2 cap exit-access travel distance at 250 ft, or 400 ft for a one-story sprinklered S-1/F-1 warehouse with at least 24 ft clear); the Grand Port civil set (C-13) shows a dock stair about every 110 ft. So the spacing is a plan-wide Standard.

- `lib/dockMarks.js` (pure): ~~the seal outside the wall, never thinner than a few screen pixels; bumpers, the dashed overhead door inside the wall and stair treads only at the detail tier~~ (superseded 2026-12-17, see the amendment below).
- `lib/dockStairs.js` (pure): `dockStairEveryOf(settings)` (missing → 100, ≤ 0 → none); `pickDockStairs` spreads floor(length / every) targets evenly, none at a corner, each taking the nearest free door slot. Applied inside `dockDoorRun` before drive-in ramps, so the building panel count, yield count and the KMZ export (`kmzExport` uses the same split) agree.
- `renderDockMarks` / `DockMarksNode` (elementRender.jsx) draw after the whole element paint stack, lifted tier included, so a truck court created after its building never covers them. Never clickable. Both the plain and reshaped (`footEdit`) footprints.
- Editable PDF: `annotationExtract` lifts each `data-dock-marks` group as family `dock-doors`, a Stamp with Subject "Dock doors" and no /Contents (#33), ordered after the court. It is not a member of the building annotation (that would straddle the court and flatten both).
- Standards → Buildings — structural grid → "Dock stairs every (ft)".
- NOT chosen: B, C, D; truck court striping.

Guards: `test/dockStairs.test.js`, `test/dockPlanCache.test.js` (the marks pass reads the resolved plan), `test/driveInRamp.test.js` (a ramp still removes its door). B2671409.

## Amendment 2026-12-17: "A · Fine lines"

Michael, 2026-12-17, on the shipped wall marks (PII-III Walmart copy, Goose Creek): "give me options on how the dock stairs and doors should look, this is better, but needs improvement", then with a whole-site screenshot: "like see how long they look when i zoom out, doesnt make sense". Cause: the seal was held at a minimum screen size (`DOCK_SEAL_MIN_PX`) and its lips nearly closed the gaps, so far out the doors became a heavy dashed band much deeper than any real dock seal. Four true-scale looks were rendered on the real app (laptop and phone, light and dark, five zooms; artifact https://claude.ai/artifact/U7MjJHNK8ZqzZGQS8utLTB): A fine lines, B grey seal band + safety-yellow stairs, C heavy broker dock wall with door knock-outs, D civil-sheet ticks with a man-door swing and nothing drawn far out. He picked **A · Fine lines**.

- `lib/dockMarks.js` (pure, wall coordinates): `dockMarkTier(doorOC, ppf)` = far (< `DOCK_MARK_FAR_PX` per door module) / mid / near (≥ `DOCK_MARK_DETAIL_PX`). Nothing is clamped to a screen size.
- Mid and near: each door an open bracket 2.5 ft deep on the wall face spanning the leaf; each stair a landing and a flight running ALONG the wall inside its own 12 ft door slot (SUPERSEDED same day: perpendicular, see the amendment below). Near adds the treads and a "down" arrow.
- Far: no per-door marks; one fine line 2.5 ft off the wall spanning the run, broken 4 ft either side of each stair, so the stair spacing still reads.
- Hooks: `data-dock-doors` (brackets), `data-dock-line` (far line), `data-dock-stairs`; the `data-dock-seals` hook is gone. The editable PDF still lifts the whole `data-dock-marks` group as one "Dock doors" Stamp; counts, yield and KMZ are unchanged (drawing only).
- NOT chosen (round 2): B, C, D.

## Amendment 2026-12-17 (later the same day): stairs run PERPENDICULAR to the wall

Owner, verbatim: "All right, so the dock stairs are showing as running like parallel to the length of the building, and that's not
how dock stairs on industrial buildings work because you would lose more space than you need to, so let's fix that."

- Each stair is now drawn STRAIGHT OUT from the dock wall: a 5 ft x 5 ft landing at the man door, then a 4 ft wide flight running
  7 ft out into the truck court (about 7 risers down from dock height). It uses 5 ft of wall instead of the whole 12 ft module.
  Near tier: treads run across the flight (parallel to the wall) and the "down" arrow points straight out. Far tier unchanged
  (the fine line breaks at each stair).
- The door count is unchanged: a stair still takes its door slot. With the default 9 ft doors at 12 ft on centre the gap between
  seals is 3 ft, too narrow for a stair, so it cannot slip between two doors. `lib/dockStairs.js` is untouched.
- Geometry constant `DOCK_STAIR` in `lib/dockMarks.js`; guard `test/dockStairs.test.js` ("runs STRAIGHT OUT from the wall").

## Amended 2026-12-22: doors must show on a print (B2671444)

Owner: "we're not showing doors on print, like when we print."

- Cause 1: a sheet judged the marks on the SCREEN's zoom tiers, so a whole-site Letter sheet drew the far-tier hairline, which lies on the
  building's own outline. A print now keeps one mark per door until a door module is under `SHEET_FAR_PT` on paper.
- Cause 2 (the default PDF, "Flatten markups" off): since the red dimensions got their own top pass (PR 3304) an element with a dimension was
  ordered above everything without one, so truck courts were written over the dock doors, drive-in ramps and bump-outs. The dimension pass no
  longer orders or pins its element (`bodyOf`, `lib/annotationExtract.js`).
- True scale still holds on the SCREEN, unchanged. On PAPER ONLY two floors apply at small scales: the mark stands `SHEET_DEPTH_PT` off the
  wall and leaves `SHEET_GAP_PT` to the next door; a sheet large enough prints true scale. A drive-in door marker uses the same depth floor.
- On paper a door is filled with the stairs' pale fill, so a dock wall with no truck court still reads over a dark aerial.
- Guards: `test/dockStairs.test.js`, `ui-audit/verify-print-dock-doors.mjs`.

## Amended 2026-12-29: the stair is copied from the architect's drawings, and has no arrow

Owner, verbatim: "on the stairs, I thought I already told you to remove the arrows, dock stairs, and then make them designed like they should
be. Like, normally there's like a 5-foot landing to the side or something, or I don't know, reference whatever architectural drawings you have
and just copy those dock stairs."

- Sources. **Grand Port Logistics, Powers Brown Architecture, 2026-06-23, sheet A203** (stairs S105, S113, S121; scaled off the 1/8 in plan rendered at 300 dpi,
  1/8" = 1'-0"): landing 9.4 ft along the wall and 5 ft out; the flight sits at one end of it, 4.5 ft over the stringers, first riser 5.9 ft and last
  riser 11.4 ft from the wall; 3 ft leaf swinging out; handrails one tread past the last riser; two bollards 14.4 ft out. **Mesa, same architect,
  sheet A435-A** gives the same stair as dimensions (read as text): 5'-0" landing, 8'-6" clear landing length holding the two 30x48 in
  rescue-assistance spaces, 4'-0" clear flight, 6 treads @ 11" = 5'-6", 11'-6" from the wall. No arrow is drawn on Grand Port's plan.
- Not a reversal of 2026-12-17: the flight still runs straight out; only the landing widened to the side, inside the door slot the stair
  already takes. Grand Port's own "typ dock stair panel" swaps exactly one 9 ft door for the stair, so door counts, yield and KMZ do not change.
- The landing's spare side is toward the start of the wall axis on every wall, the same compass side on both long walls as on sheet A101. It narrows
  or moves over (`stairSpan`) when a door, ramp, other stair or the end of the run is too close.
- `DOCK_STAIR` in `lib/dockMarks.js`. Hooks: `data-dock-stairs` (one L outline per stair), `data-dock-treads`, `data-dock-stair-fittings`. Treads and
  fittings appear once big enough to read, judged per surface (screen, sheet). The `arrows` output is gone.
- The slope arrow on a DRIVE-IN RAMP is a different mark and is unchanged.
- Guards: `test/dockStairs.test.js`, `ui-audit/verify-dock-stairs.mjs`.

- Approved: owner saw the comparison page (Grand Port plan beside the old and new stairs) and said "ship it", 2026-12-29. PR #3391, B2671472.
