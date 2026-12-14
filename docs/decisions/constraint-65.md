# Owner product constraint #65

65. **(2026-12-14) A comp record jumps to its map spot through ONE SMALL PIN ICON right after the comp's name.**

Michael, 2026-12-14: "The comp should have like an option to where it will like take me to where it is on the map." Four directions were mocked up on real planyr.io captures (https://claude.ai/artifact/YDUNhbRBntck3mzLaimjY8): A the address line becomes the link, B a "Show on map" button beside the record's menu, C the map follows whichever record opens, D a target button on every Records list row. His feedback: "one of them you take away a bunch of information, and I'm thinking we could just use a small one, a small button to get us there instead of taking up so much space." Four small variants followed (S1 pin after the name, S2 bordered pin by the type badge, S3 pin at the end of the address, S4 "Map" chip). **He chose S1: "lets do s1".**

The rule:
- One small round pin icon button directly after the comp's name in the record header (`data-testid="comp-show-on-map"`), hover note and accessible name "Show on map". It takes no width from any field.
- Shown only when the comp has a map point (`compHasMapPoint`); a comp with no location never shows a disabled jump.
- On press the map flies to the comp (zoom at least 17, `compJumpZoom`) and the pin is drawn in its existing selected size with a two-tone (white + dark) ring that reads on both light roofs and dark ground, with a short pulse (none under reduced motion).
- If the spot holds several comps the stack fans out with the target ringed.
- If the Comps layer is off, or a Records filter hides the comp, only that one pin is drawn and a notice says why (`COMP_JUMP_NOTE_TEXT`), with "Show all comps" for the layer case; the setting itself is never changed without his click.
- On a phone the Records panel folds away so the map shows, and a "Back to record" button reopens the record.
- NOT chosen: A, B, C, D, S2, S3, S4.

Code: `src/shared/comps/lib/compMapJump.js`, `CompsPanel.jsx` (`CompDetail` `onShowOnMap`), `MapFinder.jsx` (`showCompOnMap`, `drawnComps`). Guard: `test/compMapJump.test.js`.
