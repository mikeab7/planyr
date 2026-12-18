# Owner product constraint #75

75. **(2026-12-18) A Map note attaches things through ONE "+ Attach ▾" menu with two rows: File and Map.**

Michael, 2026-12-16 (thread "Attach documents to logged notes"): "I need to be able to add documents to a, like just where I log a note. Cause like here I've got a site plan I want to add, but I can't add it." Round 1 showed four layouts for attaching a file (A file list, B picture strip, C tabs, D A + Show on map); A was built and held. 2026-12-17: "make there be two options, attach file and attach map, mock up options on how to make it clean". Round 2 (all on the real note card): A one "+ Attach ▾" menu, B two links side by side, C two buttons + chips, D separate Maps and Files sections. 2026-12-18 he said "ship a".

As built (B2671414):
- **File** ("Kept with the note"): the bytes go to the private `doc-review-files` bucket under `<uid>/map-notes/<fileId>/<name>`; the note's `files` list holds `{id,key,name,size,type,addedAt}`. Open / Download / Remove with Undo; removing a saved file keeps its bytes (DATA.md soft-delete contract).
- **Map** ("Laid on the ground at its spot"): opens the ONE site-plan upload flow in the Records panel (`SitePlansSection`, the same flow as "Place a site plan"), centred on the note's spot. The note stores only a pointer `{id:"map-<overlayId>", kind:"map", overlayId, name, addedAt}`; the overlay row stays in `site_plan_overlays` (constraint #11: overlays converge in code, never storage). While the plan is being placed the note shows a pending row with Cancel and its Save waits.
- One shared list. A map row's eye shows/hides the site plan (the plan's own `visible`, through the one overlay write path); its name flies the map to it; ⋯ has Show / Hide / Remove from note.
- Removing a map from a note, or abandoning the note, leaves the site plan as an ordinary plan in Records (nothing is deleted).

NOT chosen: B (two links), C (buttons + chips), D (separate sections), and round 1's picture strip and tabs.

## Amended 2026-12-18 (later): pairing and Rename

Michael, after placing a plan from his Falcon note: "also i placed the site plan after clicking attach map on the falcon not but it doesnt seem to pair to the note". The pointer was stored, but after a reload the plan only drew once the Records tab had been opened, and nothing on the plan's side named the note. Now:
- The note list reads the plans its notes point at (once), so a note's plan draws on the Map and its row's eye knows its state without opening Records.
- The plan's Adjust panel and its Records row say "On note <title>"; the title opens that note (never swapping out a different note card that is open).

Michael, same day: "Also, let me rename the file from the note. Like where it offers me to delete. On right click, I should also be able to rename."
- Rename sits in every attached row's ⋯ menu next to Remove, and a right-click on the row opens the same menu (files and maps).
- The name edits in place (no dialog box): Enter, Tab or clicking away keeps it, Escape abandons it, a blank name is refused, and an Undo line stays until Save or Cancel.
- A file's display name changes only: its storage key stays, and a name typed without an extension keeps the old one.
- A map's name is its site plan's own name, so Save renames the plan too (one home for the name).

Guards: `test/mapNotes.test.js` (attached maps, `notesByOverlayId`, `renameNoteEntry`, `renamedNoteMaps`), `ui-audit/verify-map-note-files.mjs` (arms J–N, R; arm O is live-only because the stub has no Market record).
