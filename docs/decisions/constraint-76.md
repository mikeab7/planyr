# Owner product constraint #76

76. **(2026-12-18) Every measurement END is a 45° DIAGONAL SLASH, never a bar across the line.**

Michael, 2026-12-18 (thread "Use diagonal ticks on measurement ends"), with a screenshot of a truck court's red 140′ depth dimension whose ends were short bars square across the line: "And then make the ticks for measurements diagonal instead of like in line parallel. Just like, and this goes for all measurements. So there, I think that's the better way to do it, so you can clearly see like what the boundary is. You know what I'm talking about? … just the endpoints of a measurement."

As built:
- One geometry, `src/shared/markup/dimensionTicks.js`: `endSlashTicks(pts, half)` puts a slash at 45° to the run, centred on each END point; both ends lean the same way, as drafted. An interior corner of a multi-segment length is not an end and gets none.
- Site Planner Measure tool: a Length / Path length wears the slashes on the canvas as well as on an exported sheet (before, only the sheet had them; the canvas showed nothing at the ends unless selected). Area and Count are not lengths and get none.
- Site Planner element dimensions (the red number on a building, paving, truck court, road): both ends are slashes (`DIM_SLASH_HALF` = 6 label px, a touch longer than the old ±4 bar so the slash reads as clearly; sized by the same zoom→font scale as the number).
- Review: distance and path-length markups end in slashes (interior corners keep their dot); the Dimension markup's witness ticks are slashes; the Stitcher's distance measure too.
- Editable PDF: a length measurement is written with `/LE [/Slash /Slash]`, so a viewer that rebuilds the line from its dictionary (Bluebeam, Acrobat after an edit) keeps slashed ends; the appearance already carries the drawn 45° ticks.

Guards: `test/dimensionTicks.test.js`, `test/measureSheet.test.js`.
