# Owner product constraint #65

65. **(2026-11-30) Deleting a Notes page asks ONLY when subpages would go too.** Michael reported the old inline confirm with a screenshot: dark red "Delete?" text, a red ✓ and a grey ✕ squeezed into the plum selected row of the page "Platting" — nearly unreadable (measured 1.2:1 in light, 1.8:1 in dark against the 4.5:1 text needs) and easy to misclick. Walking the workflow also found: the question cut the page's own name to "Platt…", named a subpage COUNT but never the pages, never went away on Escape / opening another page / clicking in the page (a later stray ✓ deleted the page), the Undo was a strip across the top of the window that pushed the page down with its button at the far right and vanished after 14 s, and Ctrl+Z did not bring a deleted page back.

Four directions were mocked on the real app in light and dark, laptop and phone (artifact https://claude.ai/artifact/3nK6JARLsJPQpQDaDHoHdP): A a readable question box under the row · B a card beside the row naming every subpage · C delete at once with Undo, never ask · **D ask only when subpages go**. He picked **D** on 2026-11-30.

The rule:
- A page with **no subpages** is deleted at once from the row menu's Delete — no question. The Undo rides on the app's ONE toast host (`useToast`, bottom centre, hover holds it), and Ctrl+Z restores it while no caret is in editable text and nothing else has been done since.
- A page **with subpages**: Delete opens that branch in the list (only the branches it had to open; Keep closes them again), tints every page that would go, and shows one strip under the branch — "These N pages go to the Bin" with **Delete N pages** (red fill) and **Keep**. Escape or a press anywhere outside the strip keeps them. Keep has focus, so a stray Enter deletes nothing.
- Every delete still goes to the Bin for 30 days with its full cascade (TOMBSTONE-DELETES); no browser dialog box (key decision).
- Do not bring back: a ✓/✕ inside the row, red text on the plum selection, a question that survives a click elsewhere, the strip across the top of the window.

Pure decision: `src/workspaces/notes/lib/notesDeletePlan.js` (`deletePlan`). Guards: `test/notesDeletePlan.test.js`; browser harness `ui-audit/verify-notes-page-delete.mjs` (light + dark, laptop + phone width).
