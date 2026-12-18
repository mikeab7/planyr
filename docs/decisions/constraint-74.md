# Owner product constraint #74

74. **(2026-12-18) A Map note attaches things through ONE "+ Attach ▾" menu with two rows: File and Map.**

Michael, 2026-12-16 (thread "Attach documents to logged notes"): "I need to be able to add documents to a, like just where I log a note. Cause like here I've got a site plan I want to add, but I can't add it." Round 1 showed four layouts for attaching a file (A file list, B picture strip, C tabs, D A + Show on map); A was built and held. 2026-12-17: "make there be two options, attach file and attach map, mock up options on how to make it clean". Round 2 (all on the real note card): A one "+ Attach ▾" menu, B two links side by side, C two buttons + chips, D separate Maps and Files sections. 2026-12-18 he said "ship a".

As built (B2671414):
- **File** ("Kept with the note"): the bytes go to the private `doc-review-files` bucket under `<uid>/map-notes/<fileId>/<name>`; the note's `files` list holds `{id,key,name,size,type,addedAt}`. Open / Download / Remove with Undo; removing a saved file keeps its bytes (DATA.md soft-delete contract).
- **Map** ("Laid on the ground at its spot"): opens the ONE site-plan upload flow in the Records panel (`SitePlansSection`, the same flow as "Place a site plan"), centred on the note's spot. The note stores only a pointer `{id:"map-<overlayId>", kind:"map", overlayId, name, addedAt}`; the overlay row stays in `site_plan_overlays` (constraint #11: overlays converge in code, never storage). While the plan is being placed the note shows a pending row with Cancel and its Save waits.
- One shared list. A map row's eye shows/hides the site plan (the plan's own `visible`, through the one overlay write path); its name flies the map to it; ⋯ has Show / Hide / Remove from note.
- Removing a map from a note, or abandoning the note, leaves the site plan as an ordinary plan in Records (nothing is deleted).

NOT chosen: B (two links), C (buttons + chips), D (separate sections), and round 1's picture strip and tabs.

Guards: `test/mapNotes.test.js` (attached maps), `ui-audit/verify-map-note-files.mjs` (arms J–M).
