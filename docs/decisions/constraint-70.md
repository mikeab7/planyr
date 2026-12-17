# Owner product constraint #70

70. **(2026-12-16) Dock doors draw as WALL MARKS, and a dock-wall exit stair takes a door slot every `dockStairEvery` feet.**

Michael, 2026-12-16: the Site Planner dock doors "are just kind of like shitty drawings". Four looks were drawn on the real app (artifact https://claude.ai/artifact/AuqBaEtv5uRhMrJcxsHTMZ): A wall marks, B leveler pits inside the wall, C a blue dock line with an "N dock doors" tag, D trailer outlines backed into each door. He picked A: "Okay, yeah, let's do A. I like the wall marks." Asked whether professional site plans stripe the truck court at each door, the answer was no (civil and broker plans leave the court blank; only trailer stalls are striped), and he said to scratch striping: he had only meant it for architectural renderings.

Then: "but we also need to account for like the stairs. Like figure out what the code is based on, or figure out how we normally do it. I think it's like about 1 every 100 feet. So we lose a dock door every once in a while." The building code does not set the spacing (IBC 1017.2 / 1017.2.2 cap exit-access travel distance at 250 ft, or 400 ft for a one-story sprinklered S-1/F-1 warehouse with at least 24 ft clear); the Grand Port civil set (C-13) shows a dock stair about every 110 ft. So the spacing is a plan-wide Standard.

- `lib/dockMarks.js` (pure): the seal outside the wall, never thinner than a few screen pixels; bumpers, the dashed overhead door inside the wall and stair treads only at the detail tier (one door module ≥ `DOCK_MARK_DETAIL_PX` across).
- `lib/dockStairs.js` (pure): `dockStairEveryOf(settings)` (missing → 100, ≤ 0 → none); `pickDockStairs` spreads floor(length / every) targets evenly, none at a corner, each taking the nearest free door slot. Applied inside `dockDoorRun` before drive-in ramps, so the building panel count, yield count and the KMZ export (`kmzExport` uses the same split) agree.
- `renderDockMarks` / `DockMarksNode` (elementRender.jsx) draw after the whole element paint stack, lifted tier included, so a truck court created after its building never covers them. Never clickable. Both the plain and reshaped (`footEdit`) footprints.
- Editable PDF: `annotationExtract` lifts each `data-dock-marks` group as family `dock-doors`, a Stamp with Subject "Dock doors" and no /Contents (#33), ordered after the court. It is not a member of the building annotation (that would straddle the court and flatten both).
- Standards → Buildings — structural grid → "Dock stairs every (ft)".
- NOT chosen: B, C, D; truck court striping.

Guards: `test/dockStairs.test.js`, `test/dockPlanCache.test.js` (the marks pass reads the resolved plan), `test/driveInRamp.test.js` (a ramp still removes its door). B2671409.
