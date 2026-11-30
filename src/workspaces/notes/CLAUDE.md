# Notes workspace — folder pointer

A note-taking module with exactly **TWO CONCEPTS: a project, and PAGES THAT CAN HOLD
SUBPAGES.** Internal id `notes`, route `#/notes`, magenta-plum accent `--accent-notes`. A
**top-level page belongs to a project** (or to the named "Not in a project" home); a subpage's
project is its root's, derived. Root rules in `/CLAUDE.md`.

> **⛔ SUPERSEDED — the four-level `project › notebook › section › page` model is GONE (B1420,
> 2026-08-05), and this note exists so a future session does not rebuild it from a stale
> comment.** The owner decided it himself: *"so i dont need a project to have multiple
> notebooks i dont think, like grand port being its own notebook is great as long as i can
> have subpages there."* **The project IS the notebook.** There is no notebook layer to pick
> and no separate species called a "section" — "Entitlements" is not a different KIND of
> thing from "Bonding", it is simply a page that has pages under it, and **anything can have
> children at any depth**. That is precisely what OneNote structurally cannot do, so do not
> reintroduce the distinction by the back door: no `kind` field, no depth ceiling, no
> "container" flag. `addNotebook` / `addSection` / `moveSection` / `moveNotebook` /
> `setNotebookProject` / `visibleNotebooks` / `notebooksInScope` / `notebookToMarkdown` are
> all deleted. The one-way migration off the old shape is the ONLY code that may mention a
> notebook or a section; its rules are written out in the header of `lib/notesModel.js`.

> **⛔ READ `docs/NOTES-CARRY-FORWARD.md` BEFORE THIS FILE.** This pointer says what each file IS;
> that one says what will WASTE YOUR SESSION — the eight instrument traps that have each produced a
> confident false finding about working code, the fixture that finds real bugs (simplifying it
> hides them), the storage keys and the standing SQL health check, and the three recurring bug
> families. It also carries the standing instruction: **default to a NEW session per task, on
> Sonnet**, and continue an existing one only when it holds a rig that file cannot replace.
> **A new trap or bug family goes in there in the same commit that finds it.**

**The decision everything else follows from:** the **document model** (ProseMirror JSON) is what
persists — never Markdown. Markdown cannot express a merged table cell, a text colour, a font
size, a highlight or a checked task, so storing it would cap the editor at what Markdown can
spell. Markdown is an **export**, and an honest one: `docToMarkdown` returns the list of
constructs that needed an HTML fallback so the UI can name them.

**The second decision, and it is just as load-bearing:** a page's **pictures are not in the
document**. Notes live in localStorage, which is a few megabytes for the whole origin — base64
would let *two phone photos* exhaust it and break every save in every note after that. So the
document holds an image **ID** and the bytes live in **IndexedDB**, behind the same one storage
seam. Do not "simplify" an image back into the document model.

**A PAGE BELONGS TO A PROJECT — and nothing can become unreachable (B1374, amended by B1420).**
Created inside a project it is filed there with no extra step; created from the Dashboard it
belongs to no project. **Inside a project the rail shows that project's pages and nothing else,
with NO project badge on any row** — everything on screen belongs to where you are standing, so
a badge has nothing to say. **The Dashboard is the all-projects view**: every project's pages,
grouped under the project's name, no-project group last, and that heading is the ONE place a
project label belongs. It is one click from the header crumb on every screen, which is what
keeps B1374's "nothing can become unreachable" guarantee true now that the in-rail scope switch
is gone. The full rule, including what migrates and how the filing rides the cloud sync, is
written out in the header of `lib/notesStore.js`; read it there rather than re-deriving it.

**Files**
- `Notes.jsx` — workspace root (lazy chunk). Owns the TREE, the BIN, search, export, print, the
  PROJECT LIST (loaded honestly — see B1419/B482 in its header), and the storage-error banner.
  It also **persists the one-way migration** on the first load that sees the old four-level
  shape, so the new shape rides the cloud tree blob rather than being re-derived forever. Three
  load-bearing details: the editor is pulled by `lazy()` **from this
  file** so the tree paints before the engine downloads; `<NoteEditor key={activePageId}>` — the
  remount per page is a bug fix, not a style choice; and the print serializer is reached by a
  **dynamic** `import()` only, because it pulls the schema and the schema pulls the engine.
- `components/NotesTree.jsx` — the left rail, in three views (**Pages · Recent · Bin**). ONE
  row component at every depth — there is no notebook row and no section row. The **header
  block is TWO rows** (B1420): search + a quiet `＋ Page`, then the view tabs. What went, and
  must not creep back: the full-width primary-filled "New notebook" button (loudest thing in
  the panel, for one of the rarest actions), the project/all **scope switch** (the Dashboard is
  the all-projects view and its crumb is already on screen), the Bin tab's permanent **count**
  (it lives inside the Bin view, where it is the point), and the per-row **timestamp column**
  (now the row's hover title; Recent is where recency is the point). The rail **opens the path
  to the current page and leaves the rest collapsed**, and never auto-collapses a branch you
  opened. A row shows its **name and nothing else**: New subpage / Rename / Move / Make a copy /
  Belongs to / Export / Print / Delete live on a **right-click menu** (B1367), reachable from the keyboard
  with the context-menu key or Shift+F10; **dragging a row onto another files it under that
  page**, and onto a project's group heading lifts it back to the top level. Rename is still an
  inline field (Enter commits, Esc cancels), delete asks ONLY when subpages would go too
  (owner constraint #64, `lib/notesDeletePlan.js`: a lone page goes at once with an Undo on the app
  toast and Ctrl+Z; a branch opens, tints every doomed page and shows one "Delete N pages" / Keep
  strip, Escape or a click elsewhere keeps) and still bins — **no `window.prompt`/`confirm`/
  `alert` anywhere** (house rule). The row's key handler answers Enter/Space, Left/Right and the
  menu keys and **nothing else** — Delete and Backspace are permanently unhandled here (B1366),
  because hovering is not intent. Esc in the search box clears the query.
- `components/NoteEditor.jsx` — one page: title, toolbar, find bar, document. (Audit batch L1: its stylesheet is `noteEditorCss.js`, the find/zoom/page-setup bars `NoteEditorBars.jsx`, the paste flyout `PasteOptions.jsx`, the mini toolbar `MiniBar.jsx`, the right-click menu `DocMenu.jsx`, the E2E hook `useNoteE2EHook.js`; source-scan tests read them all through the `noteEditorSource()` test helper.) The sheet is
  **left-aligned, not centred** (B1369 — centring read as "my text is over on the right" on a
  wide monitor), and the whole pane is a **mat that forwards a press to the caret** (B1368 —
  clicking below or beside the text used to do nothing). **The only module on this route that
  imports the React editor binding.** Its header documents the two bugs the live
  checks caught (a page switch inside the save debounce losing the last edit; reopening a note with
  a table crashing on `setContent` against a torn-down instance) — read it before changing the save
  path. There must never be a "sync content on pageId change" effect; the search effect there is
  decorations-only and guards `isDestroyed`, which is the bar any new effect has to clear.
  **⛔ `onUpdate` GATES ON `hasUserInputRef` (B1662464) — a load-time schema settle (default attrs,
  `TrailingNode`'s trailing paragraph) is a real doc-changed transaction with zero keystrokes, and
  it used to be saved, `touchPage`d and version-snapshotted exactly like a real edit ("opening a
  note writes to it"). `hasUserInputRef` is set only by a genuine `isTrusted` DOM event; see
  `docs/NOTES-CARRY-FORWARD.md` §5 entry 17 before touching `onUpdate`, the periodic version
  snapshot, or the forced close-snapshot.**
  **⛔ FOUR MEANINGS NOW COMPETE FOR ONE PRESS ON THE MAT** (B1597760/B1597761): a press that does
  not travel PLACES · a press that travels PANS the canvas · a press that travels with Shift held
  draws the marquee · a press that starts on one of the sheet's four edge grips resizes the page.
  **A drag that starts on a box's content (table, picture, text) also pans (NEW-1/B2156912) — deferred, selects nothing; see §7 of the carry-forward file and the verify-notes-drag-pan harness under ui-audit/.**
  The order matters — distance first, modifier second — and it is written out as a table in
  `docs/NOTES-CARRY-FORWARD.md` §7. **Read that before adding a fifth claimant.** The decisions are
  pure and live in `lib/notesMarquee.js`; only the wiring is here.
- **A TABLE NEVER SITS ON A BOX'S EDGE (2026-11-30, owner report: dragging the bottom of a table both stretched its last row and moved the box).** A box whose last child is a table gets a 14 px bottom margin (`noteEditorCss.js`, mirrored in `notesPrint.js`), and `rowLineAt` (`lib/notesTableRowHeight.js`) declines any press that lands on the box's move band, so one press does one thing. Guard: **verify-notes-table-edge** (a `build` step with the box-edge gate; every side, corner, column line, undo, `THEME=dark`, `ZOOM=0.8|1.25`).
- `components/NoteToolbar.jsx` — the formatting bar. **Standing rule (NOTES-TOOLBAR-STATE):
  every control reports the SELECTION, or reports nothing** — uniform shows the real value,
  a caret shows what the next character gets, a genuinely mixed range shows blank (value
  controls) or `aria-pressed="mixed"` (toggles). *"Default" is a guess.* Every readout comes
  from `lib/notesMixedSelection.js`; a control that grows its own mixed-check is a defect. And
  what it reports is the **resolved value**, never the presence of a mark
  (`lib/notesResolvedValue.js`) — a category label like "Default", "Size" or "Spacing" standing
  in for a real name is the bug, not the fallback.
  Order on the row is **Word's** — Font name, Font size, then Block style (which carries a
  standing "Style" caption so two adjacent dropdowns cannot be mistaken for each other; it
  used to hold the leading slot and was read as the font picker).
- **`lib/notesBlankPaper.js` — IS THIS THE SECOND PRESS OF A GENUINE DOUBLE-CLICK ON BLANK PAPER? (B1393 lineage, superseded by NEW-1, 2026-09-22.)** PURE. `isBlankDoublePress` reconstructs the press pair rather than trusting native `dblclick` alone (carry-forward traps 31/32) — this survives because the sandbox that runs every placement harness genuinely cannot always raise a native double-click from two separate down/up pairs. **⛔ `pressIsBesideLine`/`pressPastLineEnd` (the flow-text "beside a line" mechanism B1393's five rounds built, formerly in `components/NoteEditor.jsx`) ARE GONE, DELETED RATHER THAN LEFT UNUSED** — the owner removed flow text from the page entirely ("I just want the double-click thing"), so there is no line left for a press to be beside. Read `docs/NOTES-CARRY-FORWARD.md` §5 family 19 for the retired mechanism's own record before assuming it still exists. **Touch placement lands the FIRST LETTER under the finger (B1960480 ×2): `touchBoxOrigin` here, plus `touchPlaceGuardRef`/gap-fold in `NoteEditor.jsx`; guard `verify-notes-touch-landing` (WebKit) + the repo-root `test/` suite **notesTouchLanding**.** Guard: **verify-notes-in-sheet-placement** under `ui-audit/` (rendered position vs. click coordinates, real `page.mouse.dblclick()`, known-good arms that VOID the run) — rewritten for the boxes-only model in the same commit that retired the mechanism.
- **`lib/notesFlowMigration.js` — AN OLD PAGE'S FLOW BODY → ONE BOX, ON READ, NEVER ON WRITE (NEW-1, 2026-09-22).** PURE. `migrateFlowBody` bundles every top-level child that is not a `noteAnchor`/`noteSketch` (and is not the one trailing structural paragraph — see `notesAnchorNode.js`'s own header) into a single new box anchored at the sheet's top-left, in document order, leaving every existing anchor/sketch exactly where it is. Runs once, in `NoteEditor.jsx`'s `initialDoc` computation, before `useEditor` — never inside a transaction, so `hasUserInputRef` (B1662464) still gates the first save on a real edit. A boxes-only document is a no-op, same object reference.
- **`lib/notesReadingOrder.js` — TOP-LEVEL BOXES/SKETCHES, TOP TO BOTTOM THEN LEFT TO RIGHT (NEW-1, 2026-09-22).** PURE, zero dependencies. `sortTopLevelForReading` reorders a document's top-level array by each box's own `x`/`y` — used by the Markdown exporter (`notesMarkdown.js`) and the print/HTML exporter (`notesDocHtml.js`) so the exported SOURCE order matches how a person reads the page, even though a printed box still paints at its own absolute CSS position (PDF-PARITY, unchanged). A single-box document — every migrated flow-body page — sorts to itself unchanged, which is what keeps a migration's Markdown export byte-identical to its pre-migration export.
- **`lib/notesBoxClipboard.js` — COPYING A BOX IS NOT COPYING TEXT (NEW-1, 2026-11-15, B2671288 · constraint 58 in `/CLAUDE.md`).** PURE except one plugin. A box copy (boxes selected, no text selection, no caret in an entered box) puts the boxes on the clipboard as a `data-planyr-boxes` attribute on the HTML (`encodeBoxPayload` / `decodeBoxPayload` / `boxesForCopy`) next to the ordinary content HTML + plain text, and `NoteEditor.jsx` draws Excel's moving dashed outline (`data-copied`, painted in the transaction pass like `data-selected`) until Esc / a new copy / an edit (a paste is not one). `pasteBoxCopy` claims the paste before the loose-paste and armed-paste routes (they stand down via `carriesBoxCopy`) and makes NEW boxes in one transaction (`pasteNoteAnchors`, `updateSelection:false`): `planBoxPaste` places them (armed spot · offset from the source one step further per repeat · in place on another page), `mediaRefs`/`remapMedia` + the image store give a picture box bytes of its own on another page. With the caret inside another box's text the paste-options tab is kind `box` (`pasteSetFor`): Keep Source Formatting / Keep Text Only. `copyScopePlugin` (`transformCopied` + `unwrapCopiedSlice`) takes the box frame out of EVERY text copy or cut — measured before it existed: a partial copy named `noteAnchor` + x/y in `data-pm-slice`, and Ctrl+A put every `.planyr-anchor` div on the clipboard. Guards: repo-root `test/` **notesBoxClipboard**; **verify-notes-box-copy** (a required `build` step). Read the carry-forward file's 2026-11-15 entry before touching it.
- **`lib/notesSelectAll.js` — CTRL+A BELONGS TO THE THING YOU ARE IN (NEW-1, 2026-11-15, B2671293 · constraint 59 in `/CLAUDE.md`, owner-approved PowerPoint behaviour).** `selectAllTarget` (pure: the caret's box's text; in a table cell cell text → whole table → box text; never another box) + the `NoteSelectAll` keymap (priority 200 — the engine's own `Mod-a` is the whole-document selection that made the old behaviour); `selectAllScope` (pure) decides who owns the key, and `NoteEditor.jsx`'s one window capture handler takes the "no caret in a box" case (a box selected by its outline, or blank paper → every box selected as boxes, so Ctrl+C copies them as boxes). Guards: repo-root `test/` **notesSelectAll**; **verify-notes-select-all** (a required `build` step). Read the carry-forward file's 2026-11-15 Ctrl+A entry before touching it.
- **`lib/notesAnchorNest.js` · `lib/notesBoxClear.js` + `lib/notesBoxClearPlugin.js` · `lib/notesChipPlace.js` — NOTHING DRAWS ON TOP OF ANYTHING AFTER AN EDIT (B2671237 / B2671238, owner report 2026-11-12 "pasting a line into a box makes it overlap the box below").** Three independent causes, all measured: **(1) a box inside a box** — a real copy of text in a box carries `data-pm-slice="… [noteAnchor,{x,y,…}]"`, and pasting it into another box re-created the wrapper, so the receiving box held a box drawn at the source's x/y from ITS corner (indented, over the neighbours): `notesAnchorNest.js` makes a box only ever a direct child of the document (an `appendTransaction` in `NoteAnchor` so it shares the paste's undo step, plus `unnestDoc` on read for pages that already stored one); **(2) growth** — a box's height is its words, so any added line covered whatever sat below: `notesBoxClear.js` (PURE: rectangles in, new y's out) + `notesBoxClearPlugin.js` push what a user edit NEWLY covers just clear, cascading, as one appended transaction (one Ctrl+Z, stored on the node, survives reload). **⛔ NARROWED 2026-11-15 (NEW-2, B2671289, constraint 57): only growth from a box's OWN WORDS pushes; a box he PLACED (a drop, a resize, a nudge, a pasted box — its stored x / y / width / height changed in a user edit, `placedBetween`) may cover anything and nothing moves.** It never touches an overlap the person already had, never acts after undo/redo / sync / version restore / on open / mid-gesture (a pinned drag cursor is the one signal every gesture raises), and the paste offer is NOT retired by it (`planyrBoxClear` meta); **(3) the paste-options tab** was placed under the caret with no idea what was there — `notesChipPlace.js` keeps the historic spot when clear, else the nearest spot that covers no text. Guards: repo-root `test/` **notesAnchorNest**, **notesBoxClear**, **notesChipPlace**; the **verify-notes-no-overlap** harness under ui-audit/ (17 actions × overlap / one Ctrl+Z / reload; red on main; its engine is the notesOverlap module under ui-audit/lib/) and section 7 of the **verify-notes-engine-live** harness. Read the carry-forward file's 2026-11-12 entry before touching any of it.
- `lib/notesFontFamily.js` — "is this the same typeface?" Compare by `familyKey`, never by the
  raw stack string.
- `lib/notesPasteInherit.js` — pushes an INHERITED font/size down onto the run that holds the
  text, and strips the CSS non-values (`inherit` and friends), on paste only. Why a `parseHTML`
  ancestor walk is not enough is in its header.
- `lib/notesResolvedValue.js` — **a control reports the RESOLVED VALUE, never whether a mark is
  stored.** `inherit` is not a colour; an absent font mark is still a font. One black spelled
  three ways must read as one colour, and "Default" is not the name of a typeface.
- `components/IntegrityBanner.jsx` — the bar for the two findings nothing could previously mention (a note in two projects; a note that had lost its place). **The recovered-notes list scrolls inside a fixed ceiling (`LIST_MAX_PX`) — the bar is in flow above the page and must never be as tall as the count** (see the carry-forward file's 2026-11-11 entry). **Its own lazy chunk** — it renders only when something is actually wrong, so its bytes have no business on the rail's first paint.
- **`components/ConflictNotice.jsx` — THE COMPACT NOTICE (NEW-3 of the follow-up brief, amending
  B842624).** The owner: *"it shouldn't just pop up with this massive banner, i should be able to
  click something that takes me to this but on full screen for review."* One line of text plus a
  "Review changes →" button, `role="alert"`, inline and never floated (docs/DESIGN.md's floating-
  notifications rule names this module's `role="alert"` blocks as chrome that must not move) —
  it owns the open/closed state for `ConflictReview.jsx` and carries NO resolve choices itself,
  on purpose: stacking a second decision surface on the notice would undo the point of it being
  small. **Its own lazy chunk**, same reasoning as `IntegrityBanner.jsx` — a real conflict is rare
  and the diff engine has no business on the route's critical path.
- **`components/ConflictReview.jsx` — THE FULL-SCREEN REVIEW.** Opens on a REDLINE
  (`components/NoteRedline.jsx` + `lib/notesRedline.js`) by default — the owner's ask, *"wouldn't a
  redline be better, so I can see the differences over each other"* — with the original two-card
  `components/ConflictSideBySide.jsx` one toggle away for a rewrite big enough that two
  independent columns read easier. This is the ONLY place either resolve button lives; closing
  (Esc / the "✕ Decide later" button) never resolves anything, it just returns to the compact
  notice — see B849106 and the repo-root `test/` suite **notesConflictDefer** for the proof that
  the SAME conflict, with both copies intact, reappears on a real reload.
  ⛔ **NEITHER CHOICE DESTROYS THE COPY IT DISCARDS, AND THAT IS SYMMETRIC.** B1391 only
  protected "Use the other" (parked this window's text first); "Keep this one" force-pushed
  straight over the other window's already-saved text with nothing kept. `Notes.jsx`'s
  `handleConflict` now parks whichever body is ABOUT to be discarded — read fresh via
  `notesConflictFor(pageId)` at click time, never off a stale render closure — for BOTH buttons.
  ⛔ **SUPERSEDED TWICE OVER (B849104) — the buttons are no longer fixed strings at all.** Round
  one had two DIFFERENT verbs ("Keep this one" / "Use the other") for one mechanical action; round
  two "fixed" that by making both read the IDENTICAL "Keep this version" — and the owner came right
  back: *"the two buttons... say the same thing... doing opposite things."* The button text is now
  computed from `lib/notesVersionOrder.js`'s recency ordering ("Keep the newer version" / "Keep the
  older version", with a window-based fallback only when neither copy's edit time is known) —
  `notesConflictLine` no longer mints button text at all. `aria-label` still separately names the
  window, for a screen reader.
  ⛔ **AND THE REDLINE'S DIFF DIRECTION WAS BOUND TO THE WRONG AXIS (B849105) — data-safety, not
  cosmetic.** `buildRedline` used to always treat `localDoc` as "revised" (green/added) — i.e.
  whichever copy this browser tab happens to hold — regardless of which one was actually edited
  more recently. The owner hit exactly the case that breaks: his older tab's copy still had a
  table his newer tab had already converted to text (B649377), and the panel showed "Table —
  added", backwards from what really happened. `ConflictReview.jsx` now orders the two copies by
  recency FIRST and always passes the newer one as revised, so "added"/"removed" reads as a true
  old → new story whenever recency is knowable — see `lib/notesVersionOrder.js`'s header for the
  full mechanism and the ledger's `done` folder (`npm run ledger -- show <id>`)'s B1076177 for the reproduction.
  ⛔ **AND THE LEGEND ONLY DOCUMENTED HALF THE ENCODINGS THE RENDERER EMITS (B849107).**
  `NoteRedline.jsx`'s whole-block insert/delete already got a tint + border; an OPAQUE block (a
  table) additionally carried a text suffix ("— added"/"— removed") but a whole PLAIN-TEXT
  paragraph did not — colour and shape only, a WCAG 1.4.1 gap the owner hit directly. Fixed with a
  shared `ChangeTag` ("+ Added"/"− Removed") used identically on every whole-block change, and a
  rebuilt legend that is STICKY (stays on screen once scrolled into a long note), states the
  old→new direction with real timestamps, covers both the inline underline/strikethrough AND the
  block-level tag encoding, and states the CONSEQUENCE of each ("keeping the older version loses
  it") rather than bare set membership. Two-round screenshot critique loop recorded in
  `docs/incidents/notes-conflict-critique.md` — round 2 caught a real doubled-article grammar bug in the
  edit-time-unknown fallback sentence, fixed by `rolePhrase()` (a mid-sentence-safe phrase form,
  separate from the heading-form `roleLabel()`, so no caller ever wraps a label in its own
  external article again).
  ⛔ **AND AN OPAQUE BLOCK NOW SHOWS ITS OWN CONTENT, NOT JUST ITS TYPE NAME (B1077680, a
  follow-up brief after PR #1363/B1076176-9 made the panel legible enough for the owner to see
  what it was STILL not telling him).** *"if we're going to show that we removed a table, why
  are we not showing the table."* A removed/added table used to render as the bare word "Table"
  in a tinted pill; `NoteRedline.jsx`'s `OpaqueContent` now renders the real thing for every
  opaque kind except the two that genuinely have nothing more to show (a divider; an attachment,
  whose one fact — its filename — is already in the label): a **real `<table>`** (rows, cells,
  bold header cells, merged-cell colspan/rowspan), a **box's (`noteAnchor`) actual content**
  (recursed via `PlainNode` — text or a picture, per that node's own design), a **sketch's box
  labels**, and a **picture's real thumbnail** once its bytes load. A picture's bytes are not in
  the document (they live in IndexedDB), so `ConflictReview.jsx` loads them asynchronously once
  the review is actually open — never on the compact notice's mount — via a new `images` prop
  threaded to both views. **B1077681 fixed the twin bug this exposed in side by side**: it used
  to diff `docToText(doc)` (a plain-text flatten built for search), which cannot tell "a table"
  from "the same words typed as running text" — the owner's exact case rendered two
  IDENTICAL-looking panes with no table anywhere ("here's the side by side but where is the
  table"). `lib/notesRedline.js`'s `buildComparison()` now derives `panes.newer`/`panes.older`
  (two fully-formatted block trees — kept text + insertions / kept text + deletions) from the
  SAME alignment the unified redline uses, and `ConflictSideBySide.jsx` renders each pane through
  the SAME `NoteRedline` component the unified view does — real structure survives in both views,
  so the two panes can only look alike when the documents genuinely do. **B1077682 checked the
  reported side-by-side clipping at the owner's exact viewport (1600 CSS px) and could not
  reproduce it** — reported as most likely his screenshot being cropped, not a real defect; see
  that item in the ledger's `done` folder (`npm run ledger -- show <id>`) for the full headless proof.
  ⛔ **B842944–B842948 (owner redlines, five in one screenshot on his own LIVE conflict, 2026-09-03)
  — A FOLLOW-UP LAYER, not a rebuild.** None of the redlines touched the redline direction, the
  key's existence, or decide-later; all stayed. **B842944/NEW-1** — *"why are both copies safe? …
  i dont care to keep an old copy that much"* / *"isnt that wasted space"* — resolving a conflict no
  longer creates a sibling page at all. `Notes.jsx`'s `handleConflict` now parks the discarded copy
  in THIS PAGE'S OWN version history via `snapshotPage` (`lib/notesVersions.js`, pinned + forced),
  reusing the toolbar's existing History control rather than inventing a new concept; it falls back
  to the old sibling-copy behaviour — immediately BINNED, never left live — only if IndexedDB
  genuinely refuses the write. The reassurance sentence is rewritten to match
  (`notesConflictKeptLine()`, `lib/notesStore.js`) and demoted from a `--warn-bg` banner to a quiet
  caption below the buttons. **B842945/NEW-2** — *"this header somehow splits the documents"*: the
  version bar + legend used to be `position: sticky` INSIDE the scrolling pane, which reserves its
  layout space only ONCE at its original flow position, so the pinned copy painted OVER content that
  had since scrolled up underneath it (his exact case: "jerry@broadacrellc.com" / "M: (832)
  309-0891" occluded). Fixed structurally — the bar is now DOCKED, its own `flex: 0 0 auto` sibling
  ABOVE the scrolling pane, never inside it, so `overflow-y: auto` clips content to the pane's own
  box and content can never reach the space the header occupies. **B842946/NEW-3** — *"the
  explanation is way too wordy"*: the legend used to spell out a full consequence sentence per mark
  ("keeping the older version loses it") — a PRIOR brief's own instruction, right in spirit and
  wrong in execution — replaced with two short fragments naming what each mark MEANS (`Struck-through
  or − Removed = the older version only. Underlined or + Added = the newer version only.`).
  **B842947/NEW-4** — *"these buttons blend in too much"* (both clusters): every hand-rolled
  `<button>` in the panel now matches the shared control primitives' `Button`(primary/ghost)/
  `ToggleChip` shape-for-shape — `PrimaryButton`/`GhostButton`/`ModeChip`, MIRRORED locally rather
  than imported (same reasoning `NoteToolbar.jsx` already documents for its own `RADIUS`:
  importing the shared primitives module from Notes risks hoisting a shared chunk onto other
  routes and breaking the Site-route chunk allowlist the perf-bundle audit enforces).
  **B842948/NEW-5** — *"spacing is weird here"*: the footer used to spread the two choices to
  opposite ends of the full-width bar with each label floating above its own outlined pill;
  `KeepButton` now merges a Keep action's label AND its timestamp into the ONE filled button, and
  the two sit centered, close together, as a pair. Critique-loop screenshots (both themes ×
  desktop/narrow, plus a deliberately-injected long-note stress render proving the exact reported
  lines now scroll cleanly under the docked header) judged against the six-question bar in
  `docs/incidents/notes-conflict-critique.md`; proof lives in the notes conflict-review verification
  harness under `ui-audit/` (62 checks).
- `lib/notesVersionOrder.js` — PURE: `orderConflictVersions()` decides which of the two
  conflicting copies is NEWER (both timestamps known and different), returning `{comparable,
  newer, older}` with `which: "mine"|"theirs"` on each side so a caller can still wire the right
  resolve callback. `comparable: false` (a tie, or either timestamp missing) is a real return
  value a caller MUST check before rendering "newer"/"older" in a word a person reads — see its
  own header for why an unranked pair must never be labelled as ranked.
- `lib/notesRedline.js` — PURE: flattens a document's raw ProseMirror JSON into leaf blocks
  (paragraph/heading/code, plus an OPAQUE node — a picture/attachment/sketch/box/table — carrying
  its real content through to the renderer — EXCEPT a box (`noteAnchor`), which is a WRAPPER whose paragraphs are walked like a blockquote's (B2671222: a real page is one box, so an opaque box made the per-paragraph merge unreachable); diffing INSIDE the other opaque kinds stays out of scope, and
  it says so rather than silently mishandling it), block-matches the two sides with
  `lib/notesConflictDiff.js`'s `lcsAlign` (the shared LCS primitive both files now use — one DP,
  not two copies), and runs a WORD-level diff (marks preserved) inside a matched pair so a
  one-word edit inside a long paragraph reads as one underlined/struck-through word, never the
  whole paragraph replaced twice over. **`buildRedline()`** returns the one merged tree the
  redline view renders; **`buildComparison()`** (B1077681) runs the identical alignment ONCE and
  additionally returns `panes.newer`/`panes.older` — two independently-nested trees for
  `ConflictSideBySide.jsx` — so the two views are structurally guaranteed to agree.
- `components/ConflictSideBySide.jsx` — the original B842624 two-card layout, now
  `ConflictReview`'s secondary view. **Since B1077681 it no longer runs its own word-highlight
  diff over `docToText`** (a plain-text flatten that could not tell a table from the same words
  as running text, and produced two identical-looking panes on exactly that case) — each card now
  renders its `buildComparison()` pane through `NoteRedline.jsx`, the SAME renderer the unified
  redline view uses, so real formatting (a table, a picture, a list) shows in both views.
  `lib/notesConflictDiff.js`'s capped word-level LCS (line-level, then a linear prefix/suffix
  fallback so it can never build an unbounded table on an outsized document) is still the shared
  primitive `notesRedline.js`'s `lcsAlign` calls — it just no longer has a second caller here.
- `components/NoteToolbar.jsx` — formatting bar, **grouped by frequency**: what you reach for while
  writing on the row, the long tail behind **More**. Every active state is read from
  `editor.isActive(...)`, never mirrored into React state; every control cancels `mousedown` so the
  caret survives a click. Holds the module's only literal colours — the text/highlight **content**
  palette, which must not be theme tokens. Text colour and highlight draw **different glyphs**
  (B1370 — they were the same "A" twice); **font size is on the row**, not in More (B1371 — a
  control nobody can find is one that does not exist); and the table button opens a
  **drag-to-size grid** (B1372), never a fixed 3×3 and never a dialog. It re-declares the two shared control radii locally
  instead of importing the shared `shared/ui/controls` primitives: that import makes the bundler
  hoist a third shared chunk onto the **Site** route and the perf audit goes red.
  **Below the phone breakpoint (`narrow`, B849633) it is ONE compact scrollable row —
  Undo/Redo/Bold/Italic/Bullet/Numbered/Link — with everything else in a fixed bottom sheet
  (`OverflowMenu`'s `big` mode), never the wrapped multi-row column it used to become on a
  phone. Every control that moves between the row and the sheet is defined ONCE as a JSX
  variable and placed in exactly one of the two spots — never duplicated.
- **⛔ FINGER-SIZED ≠ NARROW (B2671348, 2026-11-28).** Tap size follows the INPUT (`useCoarsePointer`, the shared ui coarse-pointer module): a mouse-driven window under the 760 px breakpoint (a laptop at high scaling + browser zoom — the owner's work laptop) gets 28 px controls packed left, never the stretched 44 px phone row. The toolbar's fold is three MEASURED levels (`level` 0 full · 1 compact · 2 essentials + More), stepping down only when the rendered row overflows its own bar; never go back to a width guess (the compact row needs ~853 px and hid controls at every window from 761 to ~1200 wide). Inside a TABLE a mouse keeps the table buttons on the essentials row (the style chips step into More; the row scrolls, never hides them) — caught by `verify-notes-table-copy-paste`.
- **PHONE DRILL-IN (B849632/B849635).** Below the same breakpoint, `Notes.jsx` shows the
  page list (`NotesTree`) OR the open page/bin-peek reader, never both — `showList`/
  `showDetail` are two INDEPENDENT conditions (not each other's negation: both are always
  true on desktop, where the two-pane layout is unchanged). A phone-only "‹ Notes" control
  (`mobileShowList`) is the one way back; opening a page anywhere (a row, a search/quick-open
  hit, a task, a new page) clears it. `useNarrow()` is the shared AppHeader module's existing
  760px breakpoint hook (`src/shared/ui/`), exported and reused rather than a third one.
- **⛔ A PURGE IS A TOMBSTONED FACT, NOT AN ABSENCE (B357011, then B364016) — read this before
  touching the bin or the merge.** He emptied the bin; the cloud tree went to **rev 991** with one
  entry. A tab still on **rev 966** with unpushed edits reloaded, came back with **all 23 entries**,
  and **pushed the resurrection up as rev 992**, overwriting the good state. The cause is
  structural: the tree merge is a **UNION**, in which an addition wins and a deletion is the
  ABSENCE of an entry — and absence loses to any copy that still has one. `purgeTrashEntry` records
  the entry id and every page id it named in a tombstone ledger carried IN THE TREE, and **rule 0**
  of `mergeTrees` honours it before every other rule. Four things not to undo:
  1. **Rule 0 runs FIRST.** Rule 1 lifts a live node out when a bin entry names it, and a
     resurrected entry would do exactly that to a page somebody had since restored.
  2. **It shares rule 5's body**, so a child added under a purged parent afterwards is still
     RESCUED — B342992's defect must not arrive through the new door.
  3. **An entry is filtered by the ids it NAMES, not only its own.** Two devices deleting the same
     note mint two DIFFERENT entry ids, so purging one leaves the other still naming pages whose
     bytes are destroyed. That is the zombie state, and only the fuzz found it.
  4. **⛔ RULE 0 IS UNCONDITIONAL — it must run on BOTH paths that adopt a tree (B391072 ×3).** The
     seed MERGES when this device owes an edit and ADOPTS WHOLESALE when it does not, and rule 0
     lived only in the merge. The adopt path took the server's tree with no filter at all and
     discarded this device's ledger in the same breath, so any client holding a pre-purge tree
     could put a purged page back and every other device would adopt it. Measured: absent at tree
     rev 1061, back in the LIVE list at 1211, gone again at 1274 — a rule that heals itself
     eventually is a rule that is conditional. The adopt path is now a merge against a local side
     that is nothing but the LEDGER, so it reuses rules 0 and 5 rather than growing a second copy,
     and a filtered result is pushed back up.
  5. **AND A LIVE PAGE WHOSE BODY THE SERVER SAYS IS PURGED IS LIFTED OUT AND TOMBSTONED** — its
     children rescued — because a note that cannot be opened, restored or explained must not render.
  6. **⛔ `migrate` MUST PASS `raw.tombs` THROUGH — this is the one that shipped broken (B364016).**
     It built a fresh object and then asked *that* object for its tombstones, so the ledger was
     destroyed on every read, and every read goes through `migrate`. Rule 0 was correct and
     completely inert: purge a page, reload, and it came back **in the LIVE list** as a note with
     nothing in it, then pushed to the cloud.
  **⛔ AND THE REASON NOTHING CAUGHT THAT: the tests never went through storage.** The whole suite,
  including a 6,000-merge fuzz, worked on in-memory trees — so a purge-then-RELOAD on ONE client was
  not a case anybody had. Every case now round-trips through the real store and the fuzz reloads
  between rounds. The zombie clean-up accepts the server's `purged_at` as its ONLY evidence ("no
  body on this device" is a different claim). Guards: the repo-root `test/` suite **notesBinPurge**,
  mutation-proven in both directions.
  - **AND A DIFFERENCE THAT IS ONLY LITTER IS NOT A DISAGREEMENT (B364018).** A conflict prompt
    appeared on a note nobody had edited, because the one-time clean-up had removed ten empty blocks
    on one device and not yet on the other. `judgeConflict` discounts empty blocks — the CLEAN copy
    wins and is pushed — while a real edit, an edit made inside a block, and a block holding a
    picture all still raise one.
- **⛔ THE STORED TREE IS NEVER STALER THAN THE SCREEN (B400176) — read this before touching how the
  tree is saved.** The rail renders from React state; the cloud sync reads `localStorage`. `Notes.jsx`
  wrote the stored copy on a **400 ms debounce**, so for that window the two disagreed — and the sync
  does not merely READ that copy, it decides from it. `seed()` asks `sync.treeDirty` (only true once
  `writeTree` has run) to decide whether this device owes anything, concludes it is CLEAN inside the
  window, and **adopts the account's tree wholesale** over the top; `pushPending` pushes
  `readTreeRaw()`, so the edit is skipped rather than merely late. Reported as a renamed note leaving
  the sidebar until a reload; the same window loses a brand-new page outright (measured with a real
  keyboard: rail 3, disk 2). So **`persistTree` writes through** — the debounce delayed a LOCAL write
  while the network push was already debounced separately inside `writeTree`, so removing it costs no
  traffic, and the per-keystroke cost is measured rather than argued
  (the **measure-tree-write** harness under `ui-audit/`: 0.007 ms on his notebook, 1.167 ms on one fifty times its size,
  against a 2 ms budget). **And every tree mutator reads `treeNow()`, never the render's `tree`** —
  fourteen of sixteen closed over a stale copy. Guards: the repo-root `test/` suite **notesTreeWriteThrough** (two real
  store instances, the loss demonstrated then each op proven to survive a seed), the headless
  **verify-notes-rename-live** under `ui-audit/` (real keyboard), and a source guard in **notesModule** that
  pins the shape — a reintroduced timer looks correct to every test that waits before reading.
  - **AND THE NAME COMES FROM WHOEVER TYPED IT LAST, NOT FROM WHOEVER IS LOCAL (B342996 ×2).**
    `mergeTrees` rule 3 was an unconditional "the local title wins", justified by the merge only
    running when this device owes an edit — which says nothing about ANOTHER page's name, or about
    which name is newer. A rename therefore could not travel between two machines in either
    direction: the stale side reverted it AND pushed the old name back up. ⛔ **PLACEMENT IS
    DELIBERATELY UNCHANGED** — parent and sibling order stay on rule 4 (local wins), which the
    reachability fuzz and the project-integrity suites are built around.
  - **⛔ AND A RENAME HAS ITS OWN CLOCK, SEPARATE FROM THE EDIT CLOCK (B342996 ×3, owner decision).**
    The first fix made `renameNode` stamp `updatedAt`, because that was the only stamp a node had.
    It works for the merge and lies to the reader: `updatedAt` is what the page header renders as
    **Last edited**, so a note nobody had written a word in for months claimed it was edited today
    because somebody fixed its title. There are now THREE independent stamps, each answering exactly
    one question — `updatedAt` (the TEXT changed; rendered; moved only by `touchPage`), `renamedAt`
    (the TITLE changed) and `filedAt` (the PROJECT changed). The last two are never rendered and are
    read only to settle their own conflict. ⛔ **ABSENT IS OLDEST, NEVER NEWEST**: every node written
    before these fields existed has neither, and reading a missing stamp as "just now" would let a
    machine that has never renamed anything win every disagreement by default. With neither side
    stamped the old rule stands (local wins) and `mergeTrees` says so.
    ⛔ **AND THE DEFECT THIS FOUND, which was nowhere near the merge:** `migratePageNode` rebuilds
    every node from a NAMED FIELD LIST and every read of the tree goes through it, so the two new
    stamps were written correctly, **destroyed on the next read**, and the merge then compared two
    absent stamps, called it a tie and kept local — indistinguishable from the old behaviour, in
    total silence. **If you add a per-node field, add it to `migratePageNode` in the SAME commit.**
- **⛔ A NODE VIEW'S CLOSURE `node` IS THE NODE AS IT WAS BUILT — never read `node.attrs` in a handler
  (B400177).** `update(next)` re-styles the element and does NOT rebind `node`, so the width handle,
  which measured from `num(node.attrs.x)`, resized against the box's OLD left edge once the box had
  been dragged: a drag asking for 90 more produced 34 LESS. Live geometry (`getBoundingClientRect`)
  cannot go stale, so that is what both handles ask, and the move drag's two dead `node.attrs` reads
  were deleted rather than left as a trap. The handle also keeps its GRAB OFFSET now, like the move
  drag does — without it the right edge re-seated under the cursor on press (asked 90, got 86). ⛔ It
  was found by DRIVING the control with a real mouse after it was reported as "present but not
  behaviour-verified"; the shipping test had located it in the DOM and never used it.
- **⛔ A BOX IS A THING YOU SELECT, ONENOTE-STYLE — and nothing appears on hover (B434416/B434418).**
  The owner: *"if I click on the box, I should be able to just press delete, but it doesn't seem like
  I can ever even click on the box."* Measured, and he was exactly right: after a press the element
  carried the class `planyr-anchor` and **nothing else**. There was no such thing as a selected box,
  so Delete had nothing to act on and every affordance had to hang off the pointer being over it.
  **Press 1 SELECTS** (the caret does not enter — the box is the thing you have hold of) · **press 2
  ENTERS it** · **Escape backs out to selected** · **Escape again deselects** · arrows nudge, Delete
  removes in one undoable step, click-away clears. A press on empty page still places a new box.
  ⛔ Two traps this cost, both invisible to a confirming test: the selection ring is an attribute on
  an element the EDITOR owns, so blurring rebuilt the node view and dropped it (it is repainted on
  every transaction now); and the key rule was bound in TWO places, so one Escape ran it twice and
  left editing *and* deselected in the same keystroke.
- **⛔ A GESTURE COMMITS ITS OWN RECORD, NEVER `dom.style` (B434417) — read this before touching any
  drag here.** Resize committed `parseFloat(dom.style.width)` at pointer-up. The DOM is not the
  gesture's memory: anything that re-renders the node view between the last move and the release
  rewrites that style from the node's CURRENT attrs, after which the fallback wrote the 180px
  default. On his signed-in account a sync tick does exactly that. **Measured on his account:
  rendered 300, stored 180, 180 after a reload** — so the box went on rendering at the size he
  dragged to and the change evaporated on reload. His word for it was *"dog shit"*, and the reason
  is that it looked like it worked. The MOVE drag had the identical `dom.style.left` hazard and was
  fixed in the same pass. ⛔ **AND THE HARNESS THAT SHIPPED IT WAS GREEN AND DID READ STORAGE** — it
  passed because a signed-out sandbox has nothing that re-renders mid-gesture. The check was right
  and its CONDITIONS were unreachable; `verify-notes-box-selection` now forces that re-render on
  every run.
- **⛔ A BOX IS MOVED BY ITS BORDER — THE STRIPED GRIP IS RETIRED (B2426788, owner decision 2026-10-27, CLAUDE.md constraint #37).**
  Four `.planyr-anchor-edge` strips (notesAnchorNode.js) straddle the outline — 5 px out, the line, 3 px in, inside the box's own padding so
  no letter is covered — with the `move` cursor, an accent-coloured thickening on hover (an INSET shadow, no reflow), and a drag that
  moves the box or the whole selection whether or not the caret is inside it. A click on the band only SELECTS (`focusFromMat`'s band
  branch; the pointer capture retargets the `mousedown` to the box, so the node view flags the press with `data-edge-press`); the resize
  handles paint above it and keep their spots; a drag from the MIDDLE of a box still pans. On touch a SELECTED box's band reaches further
  outward only. Guards: the **verify-notes-box-edge** harness and its touch twin under `ui-audit/`; read carry-forward trap 48 before touching it.
- **SELECT SEVERAL BOXES AND MOVE THEM TOGETHER (B421494, `lib/notesMarquee.js`).** A press on blank
  page already meant "place a box", so one gesture had to learn two meanings: the boundary is
  DISTANCE and it is decided at **mouse-UP** — deciding at mouse-down is impossible and deciding at
  first-move is worse, because a one-pixel tremor would silently change what the gesture meant.
  Proven at 0px, 1px and either side of the threshold, on both axes and diagonally. Boxes it TOUCHES
  are caught; Shift toggles; a group drag applies ONE delta clamped against the whole set's bounding
  box (clamping per box DEFORMS the arrangement); arrows nudge; Delete removes all of it as one undo
  step. ⛔ Placement now completes on mouse-UP, which flipped a row in **verify-press-drive**'s
  documented table — that harness exists so a change to what drivers may rely on is announced rather
  than discovered.
- **⛔ THE SYSTEMATIC SWEEP — the **sweep-notes** harness under `ui-audit/`; run it before believing this module is
  well.** The owner asked for it by name: *"you need to loop and debug everything about this
  module."* It ENUMERATES controls from the DOM rather than listing them (a list rots the day
  somebody adds a control), asks six GENERIC questions of everything — does it throw · does Ctrl+Z
  restore the document byte-for-byte · does redo re-apply · does a toggle toggle · does anything
  paint outside the sheet · does the stored copy agree with the screen — and NAMES what it did not
  cover. Its first run found five real defects: a delete button buried under its own box's text
  (**B421488** — visible, labelled, unclickable, and invisible to every existing check because they
  clicked through an element handle rather than a pixel), a box delete that could not be undone
  (**B421489**), a box hanging off the page with unreachable controls (**B421490**), *"Edited 2 Jul
  2025 ago"* on every note older than two months (**B421491**), and the History panel crushing the
  page to a 156px sliver (**B421492**). ⛔ **A SWEEP THAT REPORTS NOTHING IS A FAILED SWEEP** and it
  says so in its own output.
- **A BOX CAN BE DELETED AND RESIZED, AND A PRESS THAT DOES NOT MOVE WRITES NOTHING (B391073).** A
  box had a grab handle and no way to remove it and no way to change its width; both are now on the
  box, both revealed by SELECTING it (B434418 moved them off hover), and neither reaches paper. ⛔ **Only the
  WIDTH is settable** — a box's height is its words, and a fixed height can only be honoured by
  clipping them. ⛔ **A press with no movement commits nothing at all** — not a transaction, not an
  undo frame — and the drag keeps its grab offset and re-reads the editor's box on every move, so a
  page scrolling underneath the gesture cannot move the box. Both were removed as candidate causes
  of a reported click-jump that could NOT be reproduced with a real mouse (25/25 across three window
  sizes); the item is instrumented rather than closed.
- **A TITLE MAY BE BLANK WHILE YOU TYPE AND MAY NEVER SETTLE BLANK (B391074).** `renameNode` used to
  coerce a blank name to the default, and the title field is a CONTROLLED input that writes on every
  keystroke — so backspacing a name to nothing wrote the default straight back and you could not
  clear the field. The default now lands on COMMIT (`commitTitle`, when the field is left) and the
  rail shows a dimmed placeholder (`displayTitle`) that is never written back.
- **A SKETCH NEVER GOES INSIDE AN ANCHORED BOX (B391075).** Measured: inside one it gets 156 px, and
  its own three buttons are ~190 px of content, so they spilled outside the panel — the "labels
  overlap their own buttons" report — with the drawing's words squeezed to one character a line. A
  box's width is a choice about a column of TEXT. `boxSelection` places the sketch after the box, and
  the panel additionally cannot overflow whatever container it is in.
- **⛔ "SINGLE" WAS 1.65, SO THE CONTROL LOOKED INERT (B532640/B532641, owner report 2026-08-14).**
  He asked *"is this a line spacing issue?"* and he was right twice over. **(a)** Measured: 15px
  text in a **24.75px** line box — a ratio of **1.65**, where Word and OneNote call ~**1.15**
  single. The loosest setting in the control's own list was also its DEFAULT, so picking "Single"
  changed nothing. The scale is rebased (`Default · Single=1.15 · 1.15→1.3 · 1.5 · Double`) and
  every named value above Single is asserted looser than it. Rows went **24.75 → 17.25px**, about
  30% less vertical space per line. ⛔ **Existing notes REFLOW tighter, deliberately, and he was
  told** — the alternative (stamping 1.65 onto every old paragraph to freeze them) writes a
  setting nobody chose into thousands of blocks. **(b) ⛔ AND THE CSS LOOKED CORRECT THE WHOLE
  TIME, which is why reading it never found this:** the stylesheet already used a proportional
  multiplier, but the size a person picks lands on an **inline span** while the **block** stays at
  the default — and a block's line box can never be shorter than its own font's **strut**. So a
  paragraph whose every word was 11px still rendered at 24.75px. **Bigger text grew the row; smaller
  text could not shrink it.** The block now carries its own size when its runs all agree
  (`blockFontSize`, applied by `deriveBlockSizes` as an **appendTransaction** so it holds for every
  document, not only for text typed today). Measured after: 11px paragraph → **12.64px** row, where
  proportional is 12.65; mixed sizes on one line still take the **tallest run**. Instrument:
  **measure-notes-spacing** under `ui-audit/`, which reports RENDERED ROW HEIGHTS — the owner's
  instruction was *"verify with a measurement, not by eye."* ⛔ The number lives ONCE, as `SINGLE`;
  the print sheet **interpolates the literal** because paper has no theme and the round-two suite
  rightly forbids a CSS custom property in it. **⛔ AND NO BACKTICKS IN A COMMENT INSIDE
  `PRINT_CSS`** — it is a template literal, one backtick ends the string and the module stops
  parsing. Sixth time in this repo.
- **⛔ AND ONE ACTION FOR A WHOLE NOTE: COMFORTABLE / COMPACT (B532642).** His goal was *"save
  space and see more information on screen"*, which a per-paragraph control makes him do a line at
  a time. ⛔ **THE DENSITY LIVES ON THE DOCUMENT, NOT ON THE TREE**, through ProseMirror's own
  `setDocAttribute` — so it is saved, synced, printed and exported for free, exactly as this
  module's stated principle promises, and it touches NO tree code. That is the whole reason it was
  safe: it was first deferred on the ground that it needed a per-note field (tree schema,
  `migratePageNode`, the cloud merge — the very thing that caused B342996 ×3 the same day), and
  that reasoning turned out to be wrong about the mechanism. **A blocker that dissolves when you
  check it was never a blocker.** Measured end to end: a row 17.25 → 15.30px, still 15.30 after a
  reload, and the printed sheet carries it with no CSS custom property.
- **⛔ A NEW LINE CONTINUES THE ONE ABOVE IT (NEW-ENTER-INHERIT, `lib/notesEnterInherit.js`).**
  *"it doesn't seem like when I start a new line, it carries the formatting."* He named the cause
  and was right: ProseMirror asks `defaultBlockAt` for the new node when the caret is at the END of
  a block, and a default block has default attributes. **Measured before a line was written:** block
  `fontSize` 22 → null, run `fontSize` 22px → null, marks `bold+textStyle` → none, colour → null —
  so BOTH tiers were lost, not just the block one he suspected. ⛔ **The shape is why it read as
  intermittent:** a split in the MIDDLE or at the START keeps everything; only a split at the END
  loses it, which is the one people do constantly. The rule is registered at priority 200 (above
  the list keymap, so it can run the split it displaces and repair it in the SAME transaction — two
  dispatches would mean the first Ctrl+Z strips formatting off a line and leaves it there), and it
  **DECLINES** for a range split, a caret that is not at the end, a code block, and an **empty
  block** — that last one being the *leave the list* case the owner named as not-to-break.
  - **⛔ AND THE FIX WAS COMPLETE AND INVISIBLE UNTIL TWO THINGS IN `deriveBlockSizes` STOPPED
    UNDOING IT.** The handler ran, the chain returned `true`, and the attributes were still null —
    because that housekeeping pass runs one transaction later, saw a brand-new **empty** block,
    decided its runs disagreed, and wrote `null` over the size the split had just inherited, while
    ProseMirror cleared the stored marks in the same breath. So: an empty block now KEEPS the size
    it was given (its declared size is a statement about the next character, and it is what gives
    the caret its height before anything is typed), and the pass hands `storedMarks` back. **A pass
    that only means to adjust a block attribute must not also decide what the next keystroke looks
    like.** Found by probing whether the handler ran at all rather than by re-reading it.
  - **AND A LINE BREAK IS NOT A RUN.** `hardBreak` was pushed as `{fontSize: null}`, which reads as
    "the runs disagree", so **Shift+Enter** silently reset its own paragraph's line box to the
    default height while every word kept its size — a formatting bug wearing a spacing bug's
    clothes. Harness: **audit-notes-enter-inherit** (38 checks, real keys, judged on the stored
    document, both tiers printed side by side); decision unit-tested in `test/notesEnterInherit.js`.
- **LINE-SPACING POPOVER (NEW-1/NEW-2, B2556416/B2556417, 2026-10-30):** the toolbar's spacing button opens a panel whose choices are `SPACING_LINE_OPTIONS` in `lib/notesSpacing.js` — **0.8 / 0.9 / 1.0 / 1.15 / 1.50 / 2.0**, a 3 × 2 grid — with Before and After steppers on their own lines (side by side they overran the 216 px content box and the After "+" hung outside the panel). Every toolbar dropdown must stay inside itself and on screen from 390 to 1500 px wide; guard: the **verify-notes-spacing-popover-selection** harness under `ui-audit/`.
  **A SELECTED OR EDITING BOX PAINTS NO FILL (NEW-3, B2556418)** — border and handles only; editing is the heavier border. Guard: the repo-root `test/` suite **notesSelectionNoFill**.
- `lib/notesSpacing.js` — **HOW FAR APART THE LINES ARE (B391076).** A BLOCK property on paragraph
  and heading, never a text style: half a line cannot be one-and-a-half spaced. Written into the
  markup by one attribute (three that each wrote `style` would overwrite one another), so it saves,
  syncs and prints with no second stylesheet. ⛔ The control is **one glyph wide** because the
  formatting row is full at a laptop width and a normal-width select re-broke the no-wrap guard —
  PANEL-BREVITY, paid for rather than added.
- `lib/notesModel.js` — PURE page-tree schema + every structural op, page **timestamps**, the
  project filing (`pagesInScope` · `projectGroups` · `setPageProject` · `projectOfPage`), the
  **bin**, and **the one-way migration off the superseded four-level shape — read its header
  before touching anything here.** `movePage` is the ONE move (reorder · nest · lift to top) and
  it REFUSES a move into a page's own subtree. `deleteNode` is a SOFT delete: it lifts the node
  into `tree.trash`, computes the FULL cascade of its whole SUBTREE at every depth
  (TOMBSTONE-DELETES) and stamps it on the entry; `restoreNode` / `purgeTrashEntry` /
  `expiredTrashIds` are the rest of the 30-day lifecycle.
- `lib/notesStore.js` — **the ONE storage seam.** Keys `planyr:notes:tree:v1:<scope>`,
  `planyr:notes:page:v1:<scope>:<pageId>` and (B1291) `planyr:notes:sync:v1:<scope>`, scope = user id
  or `local`. The tree holds no bodies, so a keystroke's autosave never rewrites every note.
  Also the image API and the **ceilings** (`MAX_IMAGE_BYTES`, `MAX_NOTEBOOK_IMAGE_BYTES`), enforced
  HERE so no intake path can bypass them, and `purgePages` — the ONE place a note's bytes are
  actually destroyed (body **and** images). **Read its header for `ROWS-CANONICAL-ON-SEED`, the
  Notes edition** — which copy of a note wins is written down there, not left to accident.
  Also (NEW-1) `readNoteTemplates`/`writeNoteTemplates` — see the templates bullet below.
- **TEMPLATES (NEW-1, 2026-09-11) — real per-account records now, not a hardcoded registry.**
  `lib/notesTemplates.js` is the PURE shape (seed content — Project Contacts + Asset
  Information — and every structural op: create/rename/re-body/duplicate/delete), one blob
  at `planyr:notes:templates:v1:<scope>` via `notesStore.js`'s `readNoteTemplates`/
  `writeNoteTemplates`, seeded once per scope on first read and NEVER re-seeded (an account
  that deletes every template stays empty). `components/TemplateManager.jsx` is the "Manage
  templates" full-screen panel (its own lazy chunk, opened from the ▾ beside ＋ Page) —
  reuses the real `NoteEditor` for the body via two new optional props on that component,
  `loadDoc`/`saveDoc` (default to the ordinary `readPage`/`writePage(pageId, …)` for every
  existing caller), so there is no second editor. A template is NOT a page-tree node — it
  never appears in search/Quick Open/tasks/duplicates/reachability, and it carries no
  version history — but a pasted picture DOES survive: `Notes.jsx` threads
  `tpl:<templateId>` ids into the same image-orphan sweep pages use. Creating a page from a
  template titles the page after the template (`createPage`'s existing `title` option).
  Device-local only for now (a stated limit, not an oversight — see notesKeys.js's
  `TEMPLATES_KEY_BASE`); cross-device sync is real, separate follow-up work.
- **⛔ NOTHING MAY EXIST WITHOUT A HOME — the reachability guarantee, and the two merge holes
  that broke it (B342992).** A real note went unreachable in the owner's account: 215 revisions
  of Bain meeting notes, healthy in storage AND in the cloud, with **no node in either tree and
  nothing in the bin naming it.** Not destroyed — unreachable, which is worse, because nothing
  could say so. Root cause was **`mergeTrees`, twice**, and neither hole is visible in a
  hand-read (both were found by a randomised sweep):
  1. **A DELETE TOOK MORE THAN IT NAMED.** The merge lifted out every id in a bin entry and
     returned BEFORE recursing — so a page the *other* device had added under the deleted
     parent was neither kept live nor carried into the bin. **Rule 5** now says a delete's scope
     is exactly the ids its entry names; anything else is RESCUED to the top level of its
     branch's project and reported through `onRescue`.
  2. **THE OTHER SIDE'S COPY WAS LOOKED UP BY POSITION.** Re-parenting a page on one device made
     the merge blind to that page's copy on the other, and every child it had gained there went
     with it — **no bin involved at all**. Counterparts are now found by **id, anywhere in the
     tree**.
  Belt to those braces: `sweepOrphans` refuses to destroy a body that still has words in it,
  `unreachableNotes` looks for the property being violated on every load, and `adoptUnreachable`
  heals it — **guessing nothing**, which is why there is deliberately **no title-keyed
  "Recovered" container** (see the next bullet). Guards: the repo-root `test/` suite
  **notesReachability** (minimal cases + a 6,000-merge property across five seeds) and the
  headless **verify-notes-project-integrity**. Recovery lives in `lib/notesScan.js` + `adoptUnreachable` (`lib/notesModel.js`).
- **⛔ AND A TITLE IS NEVER LOAD-BEARING FOR IDENTITY OR REACHABILITY.** Asked directly — *is the
  note unreachable BECAUSE it has no title?* — and the answer is **no**, proven across five falsy
  values and eleven paths. The reason every node in his live tree carries a title is not a filter
  eating the empty ones: **no path can mint one**, and since B342992 that is true at the one
  constructor (`makePage`) rather than at each caller, which is what let `"   "` through. Nothing
  here may key, index, dedupe or drop on a title. Identity is the id.
- **A BLOCK THAT STAYS WHERE YOU PUT IT (B342993, `lib/notesAnchorNode.js`).** Double-click blank
  space and a **real positioned node** lands at the point pressed — its position is two numbers on
  the node, so it cannot crawl as you type, cannot leak alignment onto the next paragraph, leaves
  no padding paragraphs, and rides the document into storage, sync and the PDF. **Read that file's
  header before touching it**: this is the FOURTH round, and the previous check passed on the wrong
  property. It inserts **before the document's last block**, deliberately — appending leaves a
  blank line ProseMirror restores and cannot be deleted away. Proof is geometric, in
  **verify-notes-anchor-zoom**: the rendered rect against the clicked coordinates.
  - **⛔ AND THE FIFTH ROUND (B350000/B350001) KILLED THREE MORE WAYS IT MOVED, all of them
    measured on the owner's own window rather than argued.** (a) **NO CLAMPING BAND.** Everything
    right of about the three-quarter mark was pushed flush to the right margin — a click at
    x=1010 and a click at x=900 both produced a block at x=884, a silent slide of up to 126 px,
    and the clamped number was WRITTEN TO STORAGE. The left edge is the thing he chose, so it is
    kept unconditionally and the WIDTH is spent instead (`placeAnchor`). There was a second floor
    hiding under the first: a `min-width: 120px` in the stylesheet, which quietly undid the
    narrowing — a placement rule and a stylesheet floor cannot both own the width. (b) **NO
    VERTICAL NUDGE:** a click at y=470 landed at 461; there is now no vertical clamp at all and
    the page grows to hold the block (`anchorExtent`). (c) **THE GESTURE USED TO MOVE THE EDGE IT
    THEN MEASURED AGAINST** — the first press of a double-click below the last line adds a line
    (that is what clicking under text means everywhere else), which pushed the content's bottom
    edge down, so the double-click decided it was on content and declined: no block, and the
    added line left behind. The question is now asked against the document as the person FOUND
    it (`matBottomRef`). His own acceptance test is the guard: a 20 px sweep across the full
    width, asserting stored left equals click x minus editor left at every step, with the same
    exactness demanded vertically and the result read back out of storage.
  - **AND A PRESS INSIDE A BLOCK IS CONTENT (B350004).** His original complaint — *"it keeps
    wanting to just go to wherever there is text on the left"* — was still live and was NOT the
    same bug: the mat's "is this blank space?" test measures the last FLOW child, and an anchored
    block is out of flow, so every block below the text was, to the mat, empty page. It swallowed
    the press and sent the caret to the end of the document. Verified as a REAL failure with a
    real mouse in a foreground tab before it was touched, and re-verified after.
  - **⛔ AND THE SIXTH ROUND COLLAPSED THE TWO GESTURES INTO ONE (B357008/B357009), because the
    "intermittency" had a mechanical explanation and it was ONE bug, not two.** *(a)* A
    double-click committed an **empty** block the instant it was pressed — five presses with
    nothing typed produced five nodes in storage, all surviving a reload. *(b)* An empty block
    draws nothing and **still occupies its box and still takes the press**, so the second attempt
    at a spot you already tried lands inside the first attempt's invisible leftover and appears
    to do nothing. That is the whole of *"it works intermittently"*: it fails exactly where you
    already tried once and gave up. *(c)* A single click in open page sent the caret to the
    nearest text position, which on a mostly-empty page is a LONG JUMP — *"it goes still goes all
    the way to the left."*
    **So: an empty block is PROVISIONAL** (`lib/notesAnchorPrune.js` — the editor drops one when
    the caret leaves, on blur and on Escape; `writePage` prunes it so a crash or a closed tab
    cannot carry one out either), **it is VISIBLY outlined while it exists**, and **a press in
    blank space places the caret where you pressed** — with the nearest-text-position path kept
    only for a press genuinely beside a line, measured against where that position actually is.
    **There is no separate double-click handler any more**, and that removal is the point: one
    gesture, one rule, no invisible document state choosing between them. Guards: the repo-root
    `test/` suite **notesAnchorPrune** and the soak harness **verify-notes-anchor-soak** (three
    window sizes including his ~520-tall one; presses that type nothing must leave the stored
    document BYTE-IDENTICAL).
  - **⛔ AND DRIVE IT WITH A REAL MOUSE — A SYNTHETIC CLICK REACHES NOTHING HERE (B364017).** The
    placement is on `mousedown`, and a synthetic `click`/`dblclick` produces no `mousedown` at
    all, so it does nothing while the right element is under the cursor and the editor is
    focused. That cost a false *"the gesture has regressed to nothing"* report on a build where
    the real mouse worked 32 times out of 32. This is **SYNTHETIC-KEYS-DONT-EDIT on the mouse**:
    use the press driver **pressFeature** under `ui-audit/lib/`, and **verify-press-drive** re-measures the whole verdict
    table every run, so the day the wiring moves again it says so rather than a harness reporting
    a working feature as broken.
  - **⛔ THE SEVENTH ROUND (B1273296, NOTES-PAGE-GROWTH, owner report 2026-09-06) — THE PAGE-GROWS
    RULE REGRESSED, IT DID NOT NEVER SHIP.** His words: *"I thought we had an edit to where, like,
    if I type outside of the note… it would just expand the page… but it's not doing it."* AUDIT-
    FIRST found he was right on both counts: B421490 (NEW-RIGHT-EDGE, above) DID ship "the page
    grows to hold a box that overflows," and it regressed the moment B1203504 gave the page its
    own narrower, centred CARD (`note-sheet`, 580px) separate from the wide PANE around it
    (`note-mat`) — `anchorExtentX`'s own "does this need more room" comparison kept reading the
    PANE's width (nearly the whole window) as "the room," which was correct before B1203504 and
    silently wrong after: a box could overflow the visible white page while sitting comfortably
    inside the much wider grey pane, so the grow condition never fired. Measured on his own
    production note: a box needing 751px against a 923px pane (no growth) while the 580px page it
    had to fit inside was 251px short. **Fixed by giving the grow DECISION its own denominator**
    — the page's natural width, computed from the pane's width and the sheet's fixed layout
    constants, never from anything this effect itself writes (the same anti-feedback-loop
    reasoning B421490 already used, just re-pointed at the right target). `fitAnchorBox`'s OWN
    denominator (the pane, for keeping a box's handles reachable under the Outline panel) was
    LEFT ALONE — a first draft of this fix pointed it at the narrower page too, and
    **measure-notes-right-edge**'s own drag section caught the spring-back immediately (a box
    dragged to 660px committed, then the very next measure clamped its RENDER back to 256px).
    Two different questions, two different rooms; conflating them was the second, narrower bug
    inside the first one.
    ⛔ **AND CENTRING A GROWN PAGE SHIFTS ITS OWN LEFT EDGE — a second, invisible-to-the-eye defect
    caught only by re-measuring the real gesture.** Centring redistributes a wider sheet's extra
    width onto BOTH edges, so placing one box near the margin measurably shifted the WHOLE PAGE
    (title included) 48px left in the same gesture that grew it 96px wider — "the page jumped,"
    not "the page grew," the exact class VIEWPORT-STABLE forbids. Fixed by left-aligning the sheet
    the moment anything has grown it, not only once a grown page outgrows the whole pane.
    ⛔ **LEGACY OFF-PAGE DATA IS REPAIRED, NOT LEFT.** His own scratch anchor (junk text
    "assdsasasssada") was stored at `y: -21` — above the origin no live placement/drag/resize path
    can produce today, evidence of data from before those floors existed. `repairOffPageAnchors`
    (new editor command, mirrors `ensureNoteAnchorIds`'s "bookkeeping, outside the undo history"
    shape exactly) clamps any such anchor back onto the page using the SAME `moveAnchorPoint`
    floor a drag already enforces, on every load — non-destructive (repositions only, never
    touches content/width/identity) and durable (writes through a real transaction, survives a
    reload, proven).
    ⛔ **AND THE ACTUAL PRINT BUTTON HAD ITS OWN, SEPARATE, MISSED CALL SITE.** PDF-PARITY meant
    mirroring the same grow rule into `lib/notesPrint.js`'s `.sheet` (`anchorExtentX`/`anchorExtent`
    moved to the tiptap-free `notesBoxResize.js` so the PURE print module could import them
    without pulling `@tiptap/core` in). The pure-function tests passed from the first commit —
    they call `buildPrintDocument` directly. Driving the REAL toolbar Print button
    (**verify-notes-page-growth** §6) found `NoteEditor.jsx`'s own `printPage` — a
    SEPARATE function from `Notes.jsx`'s tree-print handler, used by the toolbar's single-page
    Print button — never passed a `doc` at all, so the real button never grew a single sheet.
    Caught only by driving the app, not by trusting the unit suite. Guard:
    **verify-notes-page-growth**, whose §6 now drives that exact button end to end and reads the
    hidden print iframe's rendered attributes directly, so a second missed call site says so
    rather than passing silently.
    ⛔ **TWO PRE-EXISTING, UNRELATED FAILURES FOUND WHILE VERIFYING, filed separately as B1273298**
    (**verify-notes-anchor-zoom** §9's 20px sweep, **verify-notes-anchor-soak**'s multi-press
    soak) — confirmed via `git stash` to fail identically with none of this round's changes
    applied. Out of scope for this round; do not re-diagnose them as caused by it.
  - **⛔ THE EIGHTH ROUND (B1273296 ×2 + B1370544–B1370549, NOTES-FREE-PLACEMENT, owner report
    2026-09-08) — THE PAGE GREW ON TWO EDGES AND WAS CLAMPED ON THE OTHER TWO, AND THE SEVENTH
    ROUND'S OWN STATED RULE IS WHAT DID IT.** His words: *"super buggy just to begin with, only
    works on the right, not the left, and also the text size of the notebook page header is
    massive."* Round 7 above chose *"the page's own top-left corner is a FIXED ORIGIN"* and
    implemented left and up as FLOORS; he measured the consequence in one gesture (a box dragged
    434px past the left edge landed at `left: 4px` with the page still 580 wide, while the same
    drag rightward grew it 580 → 1212 and shrank it back). **That rule is retired.** The floors are
    gone from `moveAnchorPoint`, `placeAnchor`, `resizeBox` and `moveSelection`; two new pure
    functions **`anchorExtentLeft`/`anchorExtentTop`** are the twins of `anchorExtentX`/
    `anchorExtent`, and their ABSENCE was the bug — nothing ever asked how far past the left/top
    origin anything reached, so clamping was the only answer available. **Growth is extra PADDING
    on the sheet, never a rewrite of anybody's coordinates**, which is what makes it migration-free
    and what makes placing something level with the TITLE fall out of it (B1370545) instead of
    needing a new frame of reference. `repairOffPageAnchors` is **deleted** — with negative
    coordinates legal it would drag his boxes off their spot on every load. Growing left is
    compensated against the measured `offsetLeft`/`offsetTop` delta in a layout effect so the words
    do not slide under the reader (VIEWPORT-STABLE (a) — round 7 paid for that once already).
    Also in this round: **the whole box body drags** and the grip is a 12×20 affordance visible on
    hover (B1370544 — the grip drags unconditionally too, so a box you are typing in stays
    movable); **an empty note's discard is announced with a working Undo** rather than being
    silent (B1370546); **the mat accepts the create gesture everywhere off the page** — the
    reported "invisible reach limit" was measured and is not a distance at all, it is the press's
    HEIGHT against a line of text (B1370547); the **title is a RATIO of the body size** (2.05×
    desktop / 1.75× phone, ≈31/26px) rather than a fixed 42/34 (B1370549); and the print sheet
    grows left and up too, with a real PDF measured rather than reasoned about (B1370548 — a grown
    page is SCALED to the paper's width, proven off a PDF content stream, not clipped).
    Guards: **verify-notes-free-placement** (the eight-direction table, shrink-back, two boxes at
    once, one gesture across the whole page, phone width, the title band, the body drag, the
    discard notice, the mat sweep with a KNOWN-GOOD ARM, and the title's own ratio) and
    **verify-notes-print-free-placement** (the real Print button plus a rendered PDF).
  - **⛔ THE NINTH ROUND (B1273296 ×3 + B1385024–B1385026, owner report 2026-09-08, second block of
    the day) — AND THE MODEL FOR PLACEMENT CHANGED, WHICH DELETED MACHINERY RATHER THAN ADDING ANY.**
    **(a) A PRESS ARMS A CARET AND CREATES NOTHING; THE FIRST CHARACTER MAKES THE NOTE** and grows
    the page. His words: *"just because I click outside of the page, it shouldn't automatically open
    the page up to it. Only once I actually type something."* This RETIRES the reason four earlier
    rounds exist — an empty block that draws nothing and still takes the press (B357008), the prune
    at the storage seam, the outline that stopped it being invisible, and the discard toast
    (B1370546) — because none of them is needed once the node is not committed too early. The toast
    is REMOVED (B1385025); the one path that can still empty a box (deleting its words) is unchanged
    and silent, which is stated on the item rather than papered over.
    **(b) THE PAGE'S LEFT EDGE IS PINNED** where centring would put an ungrown page, and growth only
    extends rightward. Three rules have stood here and the first two each fixed one defect by
    causing another — read the bug-family entry `-1` in `docs/NOTES-CARRY-FORWARD.md` before
    touching it.
    **(c) NO PRESS MOVES THE VIEW** (B1385026): every press-driven `focus()` declines
    `scrollIntoView`, and the growth compensation treats a gutter change as a re-base rather than a
    shift to hide (it was scrolling the page sideways on every load).
    ⛔ **AND THE ROUND-2 FIX WAS DEPLOYED AND WRONG, PROVEN BY CHUNK CONTENT rather than by a hash**
    — the owner refused a guess between "wrong" and "not deployed", and that is the right bar: a
    stale cached `index.html` named an entry chunk whose own chunks 404ed. Guards:
    **verify-notes-pending-caret** (the whole model, red-proofed at 24 assertions) and
    **verify-notes-left-margin-reachable** (every case starts from an ALREADY-GROWN page — the
    variable the round-2 harness never wrote down).
- **⛔ THE PAGE SITS ON A BLUEBEAM-STYLE WORKSPACE — `lib/notesViewport.js` (NEW-1/NEW-2,
  2026-09-21). THIS REPLACES THE OLD CSS-`zoom` TEXT-SIZE LIB, WHICH IS DELETED.** Owner: *"the canvas should
  act like bluebeam where I can zoom far in and out, and move it to wherever via zoom."* The
  sheet is an absolutely-positioned card on an UNBOUNDED workspace, and ONE transform on the
  `note-workspace` layer places everything: `translate(−x, −y) scale(z)`, `transform-origin: 0 0`,
  so `screen = workspace × z − view`. **`view.x` is `scrollLeft` without the clamp** — same sign,
  same units — which is why every computation that used to reason in scroll terms kept its
  arithmetic when `note-mat` went to `overflow: hidden`.
  **Zoom is ANCHORED AT THE CURSOR** (10%–800%; the site planner's own rule, reused not
  reinvented): **a PLAIN wheel zooms at the pointer (B1983600 — matches the site plan; `wheelIntent`
  in `lib/notesViewport.js` is the decision table), Shift+wheel and a mostly-sideways swipe pan**,
  and a wheel over something that scrolls itself (a wide table) is left native; middle-mouse and
  space+drag pan from anywhere, pinch and Ctrl+wheel zoom, Ctrl+= / Ctrl+− / Ctrl+0 (100%) / Ctrl+9 (fit the page) — and
  the browser's own zoom is `preventDefault`ed for all of them. The view is a **ref**, written
  straight onto the layer's `transform` by `applyView()` and re-asserted in a layout effect, so a
  pan re-renders NOTHING (VIEW-INDEPENDENT-ONCE by construction) and no other render can drop it.
  **⛔ A note OPENS AT FULL PAGE WIDTH on every device, every time (owner, 2026-10-04, B2078593)** —
  a saved view may NOT decide how a page opens (his phone opened a page at 55% off a view left in
  its own localStorage while his desktop framed it differently). The view is kept **in memory only,
  per page, for the life of the tab** (`readNoteView`/`writeNoteView` in `lib/notesStore.js`; leaving
  a page and returning in one session restores it; a reload re-frames) and NOTHING is written to
  storage; views an older build stored (`planyr:notes:view:v1:*`) are deleted on first look. The opening
  zoom is `openingZoom` (a pure function of viewport + page, both edges on screen on every device).
  The opening framing follows the page only until the first size-stable pass or the first thing the
  person does, whichever comes first — a page that re-centres itself later is "the whole page jumped."
  - **⛔ WHAT WENT, AND WHY IT IS A REPLACEMENT RATHER THAN AN ADDITION.** That module scaled
    the sheet with CSS `zoom` while the sheet kept `width: 100%` of the pane, so zooming made the
    letters bigger and the page stayed the same width on screen: **the text RE-WRAPPED.** That is
    a reading-size control and a useful one, but it is the opposite of Bluebeam, where the PAGE
    gets bigger, the line breaks never change and you move around it. Two zooms on one gesture is
    what that file's own header already argued against for the browser's zoom, so it was replaced,
    not stacked. Ctrl+wheel/=/−/0 all still work; they move the canvas now.
  - **⛔ AND THE ZOOM WAS NEVER THE POINT — IT IS THE COORDINATE SYSTEM THE WIDTH FEATURE NEEDED.**
    See the page-width entry below.
- **⛔ SET A PAGE'S OWN WIDTH BY HAND — FOURTH ROUND, AND THE MECHANISM IS DELETED RATHER THAN
  TUNED (NEW-2, 2026-09-21).** Reported buggy four times (B1740688 content shift · B1775312 judder
  · B1801040 left-grip creep · this round, *"the notebook expansion is still so buggy also, try
  ten different ways of expanding"*). Every previous fix worked the same way: the sheet lived in a
  SCROLLER, so its on-screen position was `gutter − scrollLeft` and BOTH terms moved when its
  width changed, which meant holding the words still required actively COMPENSATING — writing
  `scrollLeft` by the measured layout shift every frame. **A scroll is a BOUNDED resource**; when
  the content is narrower than the pane there is no overflow, the write is silently clamped, and
  the words slide by exactly what could not be spent. Round 2 double-applied that compensation
  (judder); round 3 found it clamped at zero (creep). Same mechanism, two directions —
  NOTES-CARRY-FORWARD §5 family −1's *"a fix whose justification is the defect the previous fix
  caused"* exactly.
  **The page has TWO stored numbers now**: `pageWidth` (the writing COLUMN — what that attribute
  has always meant, so nothing migrates) and **`pageMarginLeft`** (the blank paper to its left,
  new, default 0, and it SURVIVES A RELOAD, which the React ref it replaces did not). A left-edge
  drag moves `sheetX` out and `sheetPadLeft` in by the same amount, so the body's workspace
  position `sheetX + sheetPadLeft` is **arithmetically invariant** and the view is neither read
  nor written. There is nothing to compensate, so there is nothing to double-apply or clamp — the
  three shipped defects are not fixed so much as made unrepresentable. Pure decisions:
  `leftEdgeDrag` / `rightEdgeDrag` / `sheetWidthFor` in `lib/notesPageWidth.js` (`matSidePads` and
  `leftWidthGripPad`, the two compensation functions, are **deleted**). **The edge you did not
  grab never moves**, and a left-edge NARROW past the blank paper squeezes the column and takes
  the words with it — returned explicitly as `contentShift`, because a caller that has to infer it
  gets it wrong. Gone with the scroller: `matPadX`, `matSidePads`, `matReachWidth`,
  `MAT_EXTRA_RIGHT`/`MAT_EXTRA_BOTTOM`, `boxGestureActive`, the grip auto-scroll, and the
  growth-compensation layout effect.
  - **⛔ THE GUARD IS **verify-notes-width-matrix** under `ui-audit/`, AND WHAT MAKES IT DIFFERENT FROM
    THE THREE HARNESSES THAT WENT GREEN OVER A LIVE DEFECT IS COVERAGE, NOT ASSERTIONS.** Every
    previous arm started from a page at or above the natural card width, where the mat has no
    slack by construction — so none of them could reach the variable that fails. This one starts
    below it (440 / 505 / 560), at a device pixel ratio of 2.15, at 67% and 150% zoom, scrolled
    and panned, with boxes either side of the column, and with the gesture shape varied (many
    small moves · a flick · a reversal · a release off-window). It samples EVERY FRAME (judder and
    creep are both invisible to a before/after pair), asserts max deviation AND net displacement
    AND no jump on release AND that the page never outruns the pointer AND that the opposite edge
    holds, and it carries both arms DRIVER-SCROLL-IS-NOT-APP-SCROLL §6 asks for: a **known-good**
    arm that VOIDS the run if a deliberate pan does not register, and a **mutation** arm
    (`--baseline=<url>`) that reproduces B1801040's own measured numbers (+140px at a 440 page,
    +75 at 505) on the pre-fix build. Measured with ONE instrument: `origin/main` **16/46**, this
    round **46/46**.
- **A COPY NEVER CHANGES PROJECT — four files, one rule.** A note was copied into an unrelated
  pursuit and nobody was told; it was found by hand a week later under a "from a project you
  deleted" heading. **A page's `projectId` is a property of the PAGE, never of whoever happens to
  be looking at it.** So `copyPageWithin` (`lib/notesModel.js`) is the ONE copy op and **takes no
  project argument at all** — the copy lands as the source's next sibling wearing the source
  root's project, or it is REFUSED and named. There is deliberately no way to say "put the copy
  over there", because a caller that could would eventually pass the project it happens to be
  showing. **"Make a copy" on a row (B1832304, "copy a notebook") is `copyPageTree` — the
  page's WHOLE SUBTREE, top node through `copyPageWithin` — plus `notesStore.js`'s
  `duplicatePageTree`, which copies every body and re-keys every picture/file to NEW ids owned by
  the copy (`remapAssetIds`): a copy that shared an asset id would lose it when the source is
  purged. All-or-nothing; guards: the repo-root `test/` suite **notesCopyNotebook** and the headless
  **verify-notes-copy-notebook** under `ui-audit/`.** The conflict park in `Notes.jsx` goes through it and **says so on screen at the moment
  it happens**. Guards: the repo-root `test/` suites **notesProjectIntegrity** (the decisions) and
  **notesTwoClientConflict** (two real store instances against an in-memory server that owns `rev`
  like the deployed trigger — the resulting store, the exact page count AND every page's project),
  plus the headless harness **verify-notes-project-integrity** under `ui-audit/`. All three are
  mutation-proven: reverting the copy op to take a viewer's project turns 9 rows red with the exact
  reported fingerprint.
  - `lib/notesDuplicates.js` — PURE detector: word-pair Dice similarity over normalised text.
    ⛔ Same project is never a finding (copying inside a project is ordinary), an empty page is
    never a finding, and **the BIN counts** — both real copies were binned before anyone looked.
  - `lib/notesScan.js` — the storage half, **lazily imported** (nothing on the rail's first paint
    needs it): `scanNoteDuplicates` and `unreachableNotes`. The second answers a defect found in
    the owner's own account — a body whose tree node had gone, swept off the device on every load
    and re-downloaded on every sync, reachable from nowhere. `sweepOrphans` now **refuses to
    destroy a body that still has words in it** and reports what it kept.
    - **⛔ A FINDING IS ONLY REPORTED IF SOMEBODY CAN ACT ON IT (B350003).** The bar told him
      *"One note appears in 2 different projects… “Coordination” in Grand Port · “Page 1” in a
      project that no longer exists (in the bin)"* — one copy already binned, the other's project
      deleted a week earlier. **Nothing to do, and Dismiss the only exit**, which is how you teach
      somebody to dismiss the one that will one day be real. So `scanNoteDuplicates` no longer
      walks the bin and drops copies in projects that are gone; the PURE detector
      (`notesDuplicates.js`) is unchanged and still compares whatever it is handed, because a
      deliberate forensic pass over everything is a different question from a banner. A finding
      can also now be ENDED from the bar — keep this one, or keep both and stop being told
      (`duplicateKey`, remembered per account). ⛔ An unknown project list passes `null`, never
      `[]`: "the lookup failed" and "there are no projects" are opposite facts, and letting the
      first wear the second's clothes would silently suppress a real finding.
    - **⛔ A SIMILARITY SCORE IS NOT PROOF, AND "NO NODE" IS NOT ALWAYS "LOST" (NEW-1, the
      notes-reconciler-stale-index fix, 2026-09-08 — read `docs/NOTES-CARRY-FORWARD.md` §5.11
      before touching either half of this).** `unreachableNotes` now takes `{ binned }`
      (`pageId → deletedAt`, from `notesStore.knownBinnedPages()`) so a body the SERVER already
      marks deleted is never resurrected to the live page list — an interrupted 30-day purge
      (`purgePages`'s cloud call is fire-and-forget) can leave exactly that shape, and the old
      unconditional "recover to live" is what produced a real "these are the same note" finding
      against a page that was correctly deleted. A known-binned orphan now goes through
      `adoptDeletedOrphans` (`notesModel.js`) instead: a normal bin entry if still inside its
      30 days, or an outright purge if the window already passed. And `IntegrityBanner.jsx`'s
      one-click "Keep only…" buttons — which BIN a real note — now render only for a
      byte-identical (`identical: true`) match; a near-duplicate gets the informational "not
      confirmed" wording and no destructive button.
  - **THE BIN YOU CAN JUDGE (B350002, `collectBinFacts` in `lib/notesStore.js`).** Twenty-one
    entries, sixteen of them called "Untitled page", showing a name and a countdown and nothing
    else — so the only way to find out what one WAS, was to restore it into the live tree and
    delete it again. Each row now carries the WORDS (borrowed from the first page in the cascade
    that has any), the project it came from, when it went and how big it is; **"Read it" opens it
    read-only without restoring it**; and one action clears the empty ones. ⛔ **The row and the
    reader are ONE walk** (B357012): DEV COORDINATION is a container with no row in `notes_pages`
    at all, its words live in its child, and the list read the child while the reader opened the
    parent — so the row said "656 characters" and Read it showed a bare heading. `collectBinFacts`
    now builds the preview, the count and the reader's page list from the same reads, and the
    reader renders every page in the entry that has words. ⛔ Four project
    states, not two: a live project · "Not in a project" · one that no longer exists · and an
    entry binned before the bin recorded where a page came from, which says so rather than
    claiming the note belonged nowhere.
    ⛔ **AND "GONE" MEANS DESTROYED, NEVER "NEVER WRITTEN" (NEW-2, reopened 2026-08-28).** `gone`
    used to fire on `!anyStored` alone — no body on this device — which is also exactly true of a
    page created and binned before its first autosave ever ran. That page showed *"Its writing
    was permanently deleted and cannot be brought back"* about writing that never existed. The
    fix reads the TREE, not the body: `updatedAt !== createdAt` for at least one page in the
    cascade is proof a write actually landed at some point (`touchPage`, stamped only by
    `Notes.jsx`'s `handleSaved`, never by a keystroke); without that proof, absence reads as
    "empty", never "gone". Full mechanism: `docs/NOTES-CARRY-FORWARD.md` §5.7.
  - `lib/notesProjectFiling.js` + `lib/notesProjectLink.js` + `lib/notesKeys.js` — "what is this
    project holding?", answerable from a route where Notes is **not mounted**, because the thing
    that deletes a project is the shared header breadcrumb. The account is passed in EXPLICITLY
    (reading whatever scope happened to be set would answer with the signed-out tree). ⛔ All three
    are **leaves**, and that is measured, not stylistic: routing that dynamic import through
    `notesStore.js` cost the Notes route 12 KB and through `notesModel.js` 9 KB.
- `lib/notesCloud.js` — **the cloud tier UNDER the seam (B1291), and the only file that may talk to
  Supabase.** The store's public surface did not change when sync landed; this is what grew behind
  it, reached by a cached dynamic `import()` for the same bundle reason as the image DB. Two halves:
  the PURE decisions (`mergeTrees` · `planPageSeed` · `planImageSync` · `planAdoption`) and the
  transport, which takes the client as a parameter so a test can hand it a fake. **`rev` is
  server-owned** — a `notes_touch_rev` trigger bumps it, so a push sends the GUARD `.eq("rev", base)`
  and never a rev of its own; zero rows back is a CONFLICT, never a retry. Nothing hard-deletes:
  `deleted_at` = binned (body intact, so a restore works on the other machine), `purged_at` = gone.
  **⛔ `mergeSyncState` COULD RESURRECT A PAGE'S OWN `dirty` FLAG FOREVER (B1055088) — read
  `docs/NOTES-CARRY-FORWARD.md` §5.8 before touching this function.** Its blind
  `dirty: mine.dirty || disk.dirty` couldn't tell a genuine sibling window's still-pending edit
  from THIS SAME WINDOW's own stale pre-push disk snapshot, so a page ever edited never actually
  left the dirty set — proved on unmodified code with no sibling at all, one page's server `rev`
  climbing 1→2→3→4→5 across four idle `refreshNotesSync()` calls. Fixed by honouring disk's
  `dirty` only when disk's own `rev` is at least as current as `mine`'s. The ledger also grew a
  fourth per-page fact, `auto` (a write with no per-document user intent — `sweepEmptyAnchors`'s
  litter cleanup today), so an automatic rewrite adopts a moved server row in silence instead of
  naming a conflict over content nobody touched; route any FUTURE automatic body rewrite through
  the same `auto` path, never straight through `writePage`.
  ⛔ **AND `pushPending` (`notesStore.js`) COULD RACE ITSELF, IN ONE WINDOW, WITH NO SIBLING
  ANYWHERE (B1865408, 2026-09-23).** It is reached from two triggers with no lock between them —
  `schedulePush`'s own debounce timer, and `seed`'s own tail call, reached the instant `busy` is
  cleared (BEFORE that call resolves, not after). A page created and typed into while the
  workspace's own initial full seed is still a real network round trip in flight could have both
  land while the other is mid-push: for a page's FIRST-EVER push that is a duplicate-key race on
  the INSERT, and the loser could fall through to the whole-document banner over a note this SAME
  window wrote to itself — one user, one window, "created moments ago," exactly as reported.
  `pushPending` is now a reentrancy-safe wrapper (the real work moved to `pushOnce`): a call
  arriving while one is already running defers (`pushQueued`) instead of reaching the network,
  and the in-flight call drains any deferred work once it finishes. **A second, narrower gap
  found in the same pass:** a push's success handler used to clear `dirty` off the `doc` it
  captured BEFORE its own awaited network call — so a local edit landing on the SAME page while
  that push was in flight got marked "synced" even though local storage already held more than
  the server had just received, and would sit there un-pushed until an unrelated later edit
  happened to touch the page again. Fixed by comparing against a FRESH `readPage(id)` (`notesCloud.js`'s
  `sameDoc`) before clearing dirty. Red-proven against unmodified code by a dedicated repo-root
  test spec (`notesPushReentrancy`, under `test/`), which drives the real store through a
  manually-gated fake network so the interleaving is deterministic rather than a matter of luck —
  see `docs/NOTES-CARRY-FORWARD.md` §1 entry 45 for the two instrument traps building that test
  cost (a debounce timer armed before `cloudClient` exists is a silent no-op; fake timers do not
  reliably drive fake-indexeddb's own internal async chain).
- **`lib/notesBlockMerge.js` — THE PER-PARAGRAPH MERGE (NEW-1, "like we do on the site planner…
  both the edits go in").** PURE 3-way diff3-style merge over `flattenBlocks`' output
  (`notesRedline.js` — the SAME flattener the redline view uses, extended for this: every leaf
  now carries its own untouched `node` and every wrapper its own raw `attrs`, so a merge can
  rebuild an exact document rather than re-deriving one from decomposed runs). Needs a real
  BASE document — the last copy local and server are PROVEN to have agreed on — never guesses
  one from just the two current copies (two-way diffing cannot tell "only I touched this" from
  "we both changed the same original into two different things"). Two ranges cluster into one
  region only on a GENUINE overlap (`<`, never `<=` — a pure insertion sharing only a boundary
  point with a neighbouring edit is not a disagreement, found by this file's own two-client
  test after an early `<=` produced false conflicts on exactly that shape). A cluster touched
  by only one side applies silently; one touched by both is a real conflict UNLESS both sides
  produced byte-identical results — and even then, a side's own contribution to an overlapping
  cluster is filled with the ORIGINAL base blocks wherever that side's own hunks don't reach
  (found the same way: naively concatenating only "this side's own replacement blocks" for a
  wider union silently dropped a paragraph neither side had touched). Returns `null` when it
  cannot run at all — the caller (`notesStore.js`) falls back to the pre-existing whole-document
  pick-one banner, which is the CORRECT outcome, not a failure. `notesStore.js` supplies the
  merge base from a dedicated IndexedDB store (`notesImageDb.js`'s `mergeBase`, see below) and
  narrows the SAME `ConflictNotice`/`ConflictReview` UI to just the disputed region by feeding
  it `mineDoc`/`theirsDoc` — both already carrying every non-conflicting edit from both sides —
  instead of the raw two originals, so no new UI was needed. **Confirmed, not assumed:** Site
  Planner's per-tab-session journal namespacing (B846) has no Notes equivalent to port — Notes'
  cross-tab coordination already goes through `notesCloud.js`'s server-owned `rev` +
  `mergeSyncState`, and the Silvestri "Utility" banner was that system correctly detecting a
  real divergence at whole-document granularity, not a namespacing bug. Derived-write
  protection (Site Planner's `isDirectEdit`/`direct` tag) is likewise already covered here by
  `hasUserInputRef` (B1662464, `NoteEditor.jsx`) gating what ever reaches `dirty` in the first
  place.
- `db/notes_cloud_sync.sql` — the APPLIED DDL, committed as a record (production, 2026-07-31,
  migration `notes_cloud_sync_b1291`). Three own-row-RLS tables + the private `notes-images` bucket.
- `lib/notesImageDb.js` — the raw IndexedDB tier under the image store, and the local CACHE in front
  of the cloud bucket. Nothing else may import it. **v3 (NEW-1) adds the `mergeBase` store** — ONE
  row per page, `<scope>:<pageId>`, always overwritten, holding the last document local and server
  are proven to agree on (`notesStore.js`'s `recordMergeBase`/`mergeBaseFor`/`forgetMergeBases`).
  TIER-BY-REBUILDABILITY: it is a cache, not data — losing it only costs the ability to merge
  silently next time, never a note's own words.
- `lib/notesImageIntake.js` — a pasted/dropped file → a downscaled, re-encoded data URL. GIF and
  SVG pass through untouched (a canvas would silently flatten them).
- `lib/notesImageNode.js` — the `noteImage` schema node + the paste/drop plugin + the node view
  that draws the **visible broken-image state** when the bytes are gone. **A DROP lands where it
  was dropped** (see the picture-canvas entry below); a PASTE stays at the caret, unchanged.
- **⛔ A PICTURE IS A CANVAS OBJECT, AND THE BOX WAS GENERALISED RATHER THAN COPIED
  (NEW-PICTURE-CANVAS).** *"I feel like I should just be able to drop a picture in there and move
  it around, like, however I want to, like a proper canvas."* The owner also wrote the design
  instruction: `noteAnchor` is a box at an (x, y) with a width that happened to hold TEXT, so it
  now holds **CONTENT** — text or a picture — and press-to-place, the selection ring, the drag
  grip, Delete, the right-click menu, undo, the stored round trip, the sync and the tombstone
  cascade all come free and stay consistent. **There is still exactly ONE placed node and ONE
  placement command.** Four things worth knowing before touching it:
  1. **`h: null` MEANS "the content decides"**, and renders nothing — so no existing note is
     rewritten and a text box behaves exactly as it did (the `indent` discipline, again). Only a
     box whose single child is a `noteImage` may carry a number.
  2. **⛔ THE BUG THAT MADE THE WHOLE FEATURE INERT WAS ONE GUARD CLAUSE IN `NoteEditor.jsx`.**
     `if (el.closest(".planyr-sketch-host, .planyr-note-image, .planyr-note-file")) return;`
     predates a picture ever being INSIDE a box, so every press on a picture box returned before
     the selection logic — the box was never selected, and every handle is gated on the selection,
     so all eight were painted, correctly placed, correctly labelled and **completely dead**. Every
     unit test passed and every DOM reading said the control was there. What said otherwise was
     eight harness rows reading `400×200 → 400×200`.
  3. **⛔ AND `overflow: hidden` ON THE BOX CLIPS ITS OWN HANDLES.** They straddle the border box
     by design (that is what makes them grabbable), so clipping the anchor leaves them laid out —
     `getBoundingClientRect` returns a sensible square in a sensible place — but not hit-testable:
     `elementFromPoint` at a handle's own centre answers the EDITOR. Clip the picture
     (`.planyr-anchor-content`), never the frame. Both of these are CHROME-NEVER-EATS-A-PRESS
     inverted — not chrome swallowing a press, but the box swallowing its own chrome.
  4. **A drop outside the sheet is not a case**: ProseMirror runs `posAtCoords` first and returns
     before `handleDrop` when it is null, so only a drop ON the editor can reach the app.
  Harness: **measure-notes-picture-canvas** (30 checks, real files through a real `DataTransfer`,
  every verdict the STORED document, and a **vacuity guard** that exits non-zero rather than
  scoring geometry it never measured). Guards: the repo-root `test/` suites **notesBoxResize** (the
  pure rule) and **notesPictureCanvas** (the four properties that were true only by inheritance —
  the prune must not eat a picture box, the purge cascade must reach a nested picture, Markdown
  must carry it AND name the lost position, and a note with no pictures must round-trip
  byte-identical).
- `lib/notesBoxResize.js` — **the placed box's geometry: the floors, the edge pad, and the pure
  rule for resizing from any of its eight handles.** Corners hold the ratio, edges stretch,
  **Shift inverts that**, and left/top handles move the anchor as well as the size — Bluebeam's
  convention, which the owner named. ⛔ The invariant is stated once, structurally: **the edges you
  are not holding do not move** — every result is derived from the FIXED edges rather than by
  adding deltas to `x` and `w` independently, which is how a west drag past the floor comes to
  slide the box across the page with a frozen width. ⛔ It also owns `ANCHOR_WIDTH` /
  `ANCHOR_MIN_WIDTH` / `ANCHOR_EDGE_PAD`, which MOVED here from `notesAnchorNode.js` (which
  re-exports them, so nothing else changed): a resize must honour the same floor a placement does,
  and the two files importing each other would be a cycle while each holding its own copy is the
  two-sources-of-truth bug that caused B539648. ⛔ `handlesFor` is a PRODUCT rule, not a mechanical
  one: a picture box offers all eight, a **text box offers east and west only**, because a text
  box's height is its words (B391073) and what north/south should mean on one is an open question
  with the owner (B539650).
- **SET A PAGE'S OWN WIDTH BY HAND (B1561104, `lib/notesPageWidth.js`).** A `pageWidth` DOC
  attribute — `null` (Fit to content) · a number (a pinned sheet width, Narrow/Normal/Wide, or a
  completed edge-drag) · the literal `"full"` — set through `setDocAttribute`, the same mechanism
  `density` already uses, so it rides storage/sync/print/export for free. **A pin is a FLOOR: it
  replaces the unpinned 580 baseline that feeds `sheetGrowWidth`, never the baseline `matPadX`
  (the page's left gutter) is centred against** — read `docs/NOTES-CARRY-FORWARD.md` §5-1's own
  addendum before touching either baseline; the first draft of this feature fed the pin into
  `naturalSheetWidth` and reproduced NOTES-PAGE-GROWTH's "centring splits the new width across
  both edges" jump from scratch. The two edge grips (`NoteEditor.jsx`, desktop-only) drive the
  SAME stored number: a right-edge drag grows `sheetGrowWidth` directly (the left edge already
  cannot move for that); a left-edge drag ALSO scrolls the mat by the same amount the width grew,
  so the two numbers moving together make the right edge hold on screen. A drag's own live floor
  is a SEPARATE ref (`widthContentFloorRef`) holding only genuine box/table overflow with the pin
  subtracted back out — flooring it against `sheetGrowWidth` itself made narrowing an existing pin
  silently do nothing (§5-14 of the carry-forward file). `NoteToolbar.jsx`'s page-menu control is
  a `FormatMenu`, beside Zoom/History/Print/Markdown. `notesPrint.js`'s `pageWidthPinExtentPx`
  folds a numeric pin into the same `growPx` an overhanging box/table already computes (PDF-PARITY);
  `"full"` deliberately does not widen paper.
  - **⛔ AND "FULL WIDTH" COULD READ NARROWER THAN "WIDE" (B1566928, owner report 2026-09-11).** The
    three fixed presets (Narrow/Normal/Wide) **ignore the pane entirely, by design** — that is the
    correct, tested behaviour of `resolvePresetPx`, not the bug. "Full width" was the one preset
    computed the OPPOSITE way, as `paneWidth - gutter`, with no floor — so on a window only a little
    wider than Wide's own fixed 900, that pane-relative number landed BELOW 900 and the last row of
    the menu read as a step down from the one above it. Measured live at the owner's own ~1190px
    window: Wide 900, Full width 874. `FULL_WIDTH_FLOOR` (derived from `PAGE_WIDTH_PRESETS` itself,
    never a second literal 900) now floors "full" at the widest fixed preset — below that floor it
    deliberately overflows the pane, reaching `note-mat`'s already-scrolling `overflow: auto` rather
    than a new mechanism. Narrow/Normal/Wide, the stored attribute, and `pageWidthLabel` are all
    untouched. ⛔ **A stale doc-comment from PR #1662 also claimed a NUMERIC pin "never returns wider
    than the pane" — never true (the pre-existing test asserted the opposite on purpose) — corrected
    in the same pass rather than left to mislead the next reader.**
- **SET A PAGE'S OWN HEIGHT BY HAND (B1586784, `lib/notesPageHeight.js`) — the vertical twin of
  the width pin above, owner decision 2026-09-12: "If the sides are draggable the top and bottom
  should too."** Same shape, deliberately smaller: a `pageHeight` DOC attribute, `null` (Fit to
  content) or a number (a pinned floor) — **no preset ladder, no `"full"`**, since the owner did
  not ask for one. Two new grips (`note-page-height-grip-top`/`-bottom`, desktop-only) feed the
  SAME stored number the width grips' shape already established: growth is always downward
  (`dom.style.minHeight`, the same property the unpinned "max(46vh, need)" default already wrote
  to), and the bottom edge grows it directly. A drag's own live floor (`heightContentFloorRef`) is
  `need` alone, never the current pin, for the exact reason `widthContentFloorRef` is (§5-1 of the
  carry-forward file).
  - **⛔ THE TOP EDGE TAKES TWO ROUNDS TO GET RIGHT AND HAS NOW HAD THEM (B1605664, then B1605664
    ×2) — `topEdgeCompensation` in `lib/notesPageHeight.js` is the whole rule, read it there.**
    GROWING scrolls `note-mat` (the width feature's left-edge algebra, transposed — the room it
    needs was just created by the taller page). SHRINKING cannot: that needs `scrollTop` to go
    negative and a note page opens at 0, where the browser silently clamps it — so shrinking opens
    real space ABOVE the page instead, as `note-sheet`'s own `margin-top` (`sheetTopPad`).
    ⛔ **THE PAGE, NOT THE BODY.** Round 1 put that offset on `dom` as a `transform`, which slid
    the TEXT down inside a page whose own edges never moved — and the harness, which measured
    `note-body`, called it green. `note-sheet` is a flex item of `note-mat`, so a margin there
    never collapses and never clamps. Read §25 of the carry-forward file before measuring anything
    about a page edge.
  - **AND THE EDGE YOU DRAGGED STAYS GRABBABLE WHEN YOU LET GO (B1609184)** — a top-edge grow can
    scroll the edge, and the grip on it, clean out of the mat's visible box. `scrollToReach` gives
    back the least scroll that brings the whole grip back, at RELEASE only, and nothing at all when
    it is already in view.
  - **⛔ AND `box.bottom` STOPPED MEANING "WHERE THE FLOW ENDS" THE MOMENT A PIN COULD SET IT PAST
    REAL CONTENT.** `focusFromMat`'s "click below → caret at end" branch (B1550976) used to compare
    against `box.bottom` because that was always identical to the last real line's own bottom edge
    — a height pin (or the pre-existing unpinned 46vh floor) can now leave genuine blank canvas
    *inside* `dom`'s own box, and a native click there does not reliably place a caret. The fix is
    **narrower than it looks**: the boundary only moves to the document's real end
    (`editor.view.coordsAtPos(doc.content.size)`) while `pageHeight != null` — routing EVERY case
    through it, the first draft's mistake, broke **verify-notes-anchor-zoom**'s own "double-click
    in the unpinned 46vh blank area places a new block" behaviour, which must stay exactly as it
    was.
  - `notesPrint.js`'s `pageHeightPinExtentPx` folds a numeric pin into the SAME `sheetCss`
    computation the width pin's `pageWidthPinExtentPx` already contributes to (`min-height` on
    `.sheet`), never a second mechanism. `NoteToolbar.jsx`'s "Page height" `FormatMenu` sits
    beside "Page width"; its one option is "Fit to content" — the pin's own way back.
- **⛔ SKETCH MODE IS RETIRED (NEW-2, 2026-09-22) — READ THIS BEFORE `lib/notesSketchModel.js`
  OR `lib/notesArrows.js`.** The owner, the same day NEW-1 shipped: *"I don't care for the sketch
  boxes at all... it'd be better if I just had a free canvas to play with."* The interactive
  sketch canvas — its own schema node, its own node view, its own double-click/drag surface —
  is GONE, deleted rather than hidden: the old sketch node view, its interactive editor and its
  SVG drawing builder no longer exist as files, and the schema no longer declares a `noteSketch`
  node at all. There is now **one canvas and one box model**: every placed thing is a
  `noteAnchor` (see `lib/notesAnchorNode.js` below), and an arrow connects two of THEM directly.
  - `lib/notesSketchModel.js` — kept, TRIMMED to only what one caller still needs:
    `migrateSketchesToBoxes` (`lib/notesFlowMigration.js`) has to read an old page's stored
    `noteSketch` JSON — including the even-older `outline`+`positions` shape — and convert it to
    real boxes + arrows, on read, so no stored document can reach the (now sketch-less) schema
    still carrying one. `normalizeSketch` (with its legacy-outline migration) and `layoutSketch`
    are what migration calls; `edgePoint` is re-exported by `lib/notesArrows.js` for the new
    arrows, unchanged, because the geometry (where a ray from centre to centre crosses a
    rectangle's border) is identical for a sketch's own box and a `noteAnchor`. Every EDIT
    function the interactive canvas used (`addBox`/`updateBox`/`moveBox`/`removeBox`/`addLink`/
    `removeLink`/`boxAt`/`nextSpot`/`outlineFromSketch`) is deleted with it — migration only ever
    READS a sketch, once, never authors or arranges one.
  - `lib/notesArrows.js` — **arrows between rich-text boxes, on the DOCUMENT** (a doc attribute,
    `doc.attrs.arrows`, the same mechanism `density`/`pageWidth` already use — so an arrow
    persists, syncs, prints and exports with no new plumbing). `normalizeArrows` is the ONE
    reader (drops a dangling/self/duplicate arrow, same defensiveness `normalizeSketch` always
    had); `addArrow`/`removeArrow` are the pure edits, `addArrow` REFUSED WITH A REASON
    (LOUD-FAILURE) rather than silently doing nothing; `cascadeRemoveArrows` is
    TOMBSTONE-DELETES for arrows — called from `lib/notesAnchorNode.js`'s own box-delete paths
    (`dropEmptyAnchors`/`removeNoteAnchor`/`removeNoteAnchors`) so no caller can delete a box
    around it. Two ways to connect two boxes, both wired in `components/NoteEditor.jsx` /
    `lib/notesAnchorNode.js`: **drag from a box's own connect-dot onto another box** (the node
    view — a direct command dispatch, no React round trip needed since it is local to two DOM
    elements), and **click-to-connect** (`NoteToolbar.jsx`'s ↗ Arrow button — click the source
    box, click the destination, arrow created, mode exits; Escape or a press on bare canvas
    cancels — carried over from PR #1812/B1834032, now pointed at `noteAnchor` boxes directly
    instead of boxes inside a sketch).
  - **Non-destructive migration, in `lib/notesFlowMigration.js`'s `migrateSketchesToBoxes`:** a
    page holding one or more `noteSketch` nodes opens with each sketch's boxes converted to real
    `noteAnchor` boxes at the SAME relative layout (`layoutSketch`'s own geometry), the same
    text, placed clear of the flow-migration bundle and stacked vertically if there is more than
    one sketch; sketch links become `{from,to}` arrows on the SAME converted ids
    (`mig_<sketch-box-id>`, minted deterministically since arrows need real ids before any later
    `ensureNoteAnchorIds` backfill could run). Nothing is rewritten in storage until the user
    edits (the same `hasUserInputRef` gate NEW-1's flow migration already relies on).
  - **⛔ SUPERSEDED, and the history is kept rather than deleted:** the interactive-canvas rule
    that used to stand here — *"the CANVAS owns everything: each box owns its own text and its
    own position, and the arrows are an explicit list of `{from,to}` box references"* — itself
    replaced an even older *"the OUTLINE owns content, the CANVAS owns only position"* rule
    (B1400 as first shipped, 2026-08-03; project doc `claude/decision-2026-08-03-notes-sketch-
    mode-outline-owns-content-canvas-owns-position.md`). Both are gone as authoring surfaces;
    `normalizeSketch` still migrates either shape, once, on read.
- `lib/notesBlockKeys.js` — **Backspace at the START of a block takes ONE predictable step, at
  EVERY block boundary** (B36051, then B291536 which made it true everywhere rather than in one
  place — **its header carries the full table of what the key does at each boundary; read that
  before touching it**). The first report: a pasted, right-aligned line in the middle of an
  Outlook signature merged into the spacer paragraph above it on one keypress, so *"a whole
  chunk moves to the left"*. The recurrence — *"the backspace still acts funny in certain
  spots"* — was LISTS, where one press un-nested an item AND merged it, or merged upward, left
  an empty orphan bullet and re-levelled a child. And the boundary nobody had looked at was
  worse than either: one press at the start of a paragraph following a **picture deleted the
  picture**. So it is a table now, not a special case: `blockStartAction` is PURE and decides
  which single step applies (unit-tested by the repo-root `test/` suite **notesBlockKeys**), and it claims the
  key at a priority ABOVE Tiptap's `ListKeymap` — whose Backspace runs once per list type over a
  `forEach` that does not stop at the first one to act, and which dissolved BOTH levels of a
  mixed checklist/bullet list in one press. Driven end to end by the
  headless harness **verify-notes-backspace** under `ui-audit/`, which asserts the resulting document TREE for every
  boundary and is mutation-proven.
  - **⛔ B1260000 (owner's iPhone) — the table can be exactly right and still miss a press, because
    `addKeyboardShortcuts` only sees `keydown`.** An EMPTY top-level bullet carrying a NESTED,
    non-empty child deleted the paragraph above the list on his phone; the decision table already
    had the right answer and reproduces it correctly on desktop (Chromium AND real WebKit) via
    either a real keydown or that keydown fully disabled — so the defect lives specifically in
    iOS Safari's documented gap where its software keyboard deletes backward via a `beforeinput`
    that does not reliably carry a `keydown` a keymap can intercept. `addProseMirrorPlugins()`
    now asks the SAME `blockStartAction` question from a `handleDOMEvents.beforeinput` hook and
    prevents the platform's own edit before it runs — a pure backstop, inert on a normal desktop
    keydown. Proven reachable and correct via a real keypress with `keydown` alone disabled, and
    red/green-proven independently of `keydown` entirely by the headless harness
    **verify-notes-backspace-beforeinput** under `ui-audit/` (a synthetic, untrusted `beforeinput`
    dispatch via a new `window.__noteEditor.dispatchBeforeInput()` test hook — nothing but the
    plugin can act on it). Not reachable from a real iPhone in this sandbox — see `VERIFICATION.md`
    → **V916800**.
  - **⛔ THE TABLE HAD NO ROW FOR TAB'S `indent` ATTRIBUTE (B1656403, found sweeping the list/indent
    surface after B1656400's vertical-drop fix).** Every row above answers from REAL structural
    depth; an item indented only by `lib/notesListIndent.js`'s flat attribute is structurally an
    ordinary item, so Backspace at its start skipped straight to `list-item-to-paragraph` —
    losing the level AND its list-item status in one press, not the one visible step this table
    otherwise guarantees. `blockStartAction` now checks `readIndent(container.attrs) > 0` before
    its structural `nested` branch and returns `outdent-indent-attr`, which runs the same
    `shiftIndent(-1)` Shift+Tab uses — checked first so it also wins for a compound item that is
    BOTH really nested and wearing the attribute (the "Tab again" case).
- `lib/notesTablePaste.js` — **tables pasted from OneNote/Word/Excel/Sheets/Outlook (NEW-1, B2142464).** PURE: `tableOwnsClipboard` (a table beats the picture beside it), `parseTabular`/`rowsToTableHtml` (plain tab-separated text → grid), `normalizeTableMarkup` (empty cells, bordered one-column `keep`), `fillEmptyCells`, `tableShape`/`tableBoxWidth` (a pasted table's box is sized from its columns counted WITH merged spans — B2142464 ×3; every paste landing re-runs it through one `uiEvent === "paste"` hook). **A new box starts wide and shrinks to its words on click-out (B2248944, `fit` attr on `noteAnchor` + `fitWidthFor`/`growWidthFor` in `lib/notesBoxResize.js`; legacy and hand-resized boxes are never touched; guard: the verify-notes-box-width harness under ui-audit/) — read `docs/NOTES-CARRY-FORWARD.md`'s box-width entry before touching it.** Its header lists the five measured causes; guard: the verify-notes-table-paste harness under ui-audit/ plus the clipboard fixtures under test/fixtures/clipboard-tables.
- `lib/notesOfficeStyle.js` — **Office's class-written and `<font>` text formatting, turned into marks on paste (NEW-1, B2671191).** Excel names a whole-cell format by CLASS (`.xl65 { font-weight:700; color:#C00000 }` in the head `<style>`) and Outlook/Word-for-web write `<font color= face=>`; the parser read neither, so a bold header / red cell / coloured run arrived plain. `normalizeOfficeStyle` (DOM, run from `transformPastedHTML` after the list conversion, paste only) wraps affected text in `<b> <i> <u> <s>` and a colour `<span>` — semantic elements on purpose: a `<span style="font-weight">` makes an EMPTY textStyle mark that *Merge Formatting* then strips. Only mark-bearing declarations are read (never the Calibri 11 Excel repeats on every cell). It writes **no background** — a foreign table's shading is imported only by the paste-options that ask for it (`notesPasteModes.js`). Guard: the clipboard bank (`docs/notes-editor.md` §6); repo-root `test/` **notesPasteBank**.
- `lib/notesOfficeLists.js` — **a Word / OneNote OUTLINE arrives as a real nested list, its table under its bullet (NEW-1 / NEW-2, 2026-10-30).** Word has no list element on the clipboard: a bullet is a `<p style="mso-list:l0 level2">` that starts with the bullet drawn as TEXT (`o` in Courier New, `§` in Wingdings, a private-use glyph) in an `mso-list:Ignore` span — which pasted as a literal character, with no level. `convertOfficeLists` (DOM, run from `transformPastedHTML` before the source-table read) drops the marker spans, rebuilds `<ul>/<ol>` by level (`planOutline`, pure: blank paragraphs and tables do not break a run), puts a table INSIDE the list item whose text its left edge lines up with (else after the list), reads numbered vs bulleted from the marker / `@list`, handles hanging-indent glyph markers with no `mso-list` (OneNote shapes), and turns ≥2 consecutive tab-aligned paragraphs into a table (Word writes the tab as `mso-tab-count`, which flattens to spaces). ⛔ `isMarkerColumn` (`notesTablePaste.js`): a Word list's `text/plain` is a clean 2-column grid ("1.<tab>Entitlements") and the TSV fallback used to turn a pasted numbered list into a TABLE — a grid whose first column is all list markers is a list, and the fallback stands down whenever the html already gave a list. Safety net: if the clipboard's html held real tables and the parsed slice holds none, `rescueDroppedTables` rebuilds them from the cells and reports `notes-paste-table-rescued` (tag/class/style-property NAMES only, never text). Guards: repo-root `test/` **notesOfficeLists**; **verify-notes-list-paste** under `ui-audit/` (fixtures in `test/fixtures/clipboard-lists`, SYNTHETIC models of Word/OneNote markup — 19 of 38 red on main). **NEW-1 (2026-11-12, Outlook outline): a Word list that came THROUGH A BROWSER (Outlook on the web / new Outlook / any Chromium) has NO `mso-list` — Chromium rebuilds every style attribute from its own property table — so each item is a hanging-indent paragraph that starts with its number as TEXT + eight non-breaking spaces. `takeTextMarker` reads exactly that (negative text-indent AND a numbered/lettered marker AND a wide gap), cuts the marker and gap and not one more character, takes the level from the legal number's depth (`1.1.1`) or the rank of the left margin (`marginLeftIn` reads Chromium's `margin: a b c d` shorthand), and drops marker-only paragraphs (Word keeps a number on an empty list paragraph; they were the owner's blank `1.` items, in his counts 1/2/1/2). `classifyMarker` now reads `1.1.` as a number, not a bullet; the paragraph's `class` is kept so Word's document font (in `<style>`) still resolves. Fixtures: `test/fixtures/clipboard-bank/outlook-nested-*` (Word desktop) and `owa-recopy-*` (the same, re-copied out of Chromium with a real Ctrl+C).**
- `lib/notesCaretSnapback.js` — **a click that leaves the caret in another block is REPORTED, not fixed (NEW-3, 2026-11-12; the owner's "I click the line above and the caret jumps back" did not reproduce).** Pure verdict + structure-only report; `NoteEditor.jsx` wires it as a read-only mousedown/mouseup recorder (`notes-snapback`, ≤ 1 per 5 min, never a character of the note). Guards: repo-root `test/` **notesCaretSnapback**; the **verify-notes-caret-snapback** harness under `ui-audit/` (a required `build` step; a forced snap-back must be recorded or the run is VOID) and **verify-notes-click-after-paste-live** (signed in, real Ctrl+V — the reproduction attempt).
- `lib/notesUndoCarry.js` — **EACH PAGE KEEPS ITS OWN UNDO HISTORY ACROSS A PAGE SWITCH (B2671278, NEW-1, 2026-11-13).** The editor is keyed by page id (unchanged), so a switch used to start the next editor with an empty history. When a page's editor goes away its undo + redo stacks are packed as plain data (step JSON text, step maps, selection bookmarks) into a tiny in-memory table; when the page is opened again they are revived against the NEW editor's schema and handed to the history plugin by a meta-only transaction (one effect in `NoteEditor.jsx`, right after `useEditor`). ⛔ Steps travel as JSON because every Tiptap editor builds its OWN schema — the raw history object looks carried and then silently restores nothing for any step that holds nodes (a deleted box). ⛔ A fingerprint of the document the history was saved against must match the reopened page, else the history is DISCARDED (another tab / version restore / conflict choice / read-time migration) — never replayed. Caps: 5 other pages · 50 steps per page (undo and redo each) · 200 KB of steps per page. In memory only: gone on reload, never synced. It leans on prosemirror-history's internal state shape (pinned by the repo-root `test/` suite **notesUndoCarry**; an upgrade that moves it fails there). Guard: the **verify-notes-undo-carry** harness under `ui-audit/` (a required `build` step; real keys and mouse; known-good arms VOID the run). Signed-in twin on planyr.io: **verify-notes-undo-carry-live** (V2671272, passed 2026-11-15; not a build step). Read the carry-forward file's 2026-11-13 entry before touching it.
- **THE PASTE TAB GOES AWAY WHEN STALE (2026-11-25).** The tab is placed once in mat pixels, so a zoom or pan stranded it mid-air (owner screenshot). `setView` in `NoteEditor.jsx` retires the offer on any view change after a 700 ms grace (the post-paste caret reveal is part of the paste); a press off the tab and a caret key (arrows/Home/End/Page) retire it too; edits, undo and a page switch already did. Guard: **verify-notes-paste-stale** under `ui-audit/` (red on the old build).
- **PASTE-OPTION LIVE PREVIEW (NEW-2, 2026-11-12).** Hovering a paste option, or arrowing to it, shows the paste in that form in place (`previewPasteMode` / `restorePreview` in `NoteEditor.jsx`): the same transform a pick runs, as a transaction kept out of the undo history (`addToHistory:false`) and out of every save (`pastePreview` meta, skipped in `onUpdate` and in the version-snapshot timer). Leaving the menu, Escape, an outside press or a retired offer restore the document EXACTLY from a snapshot; a pick takes the preview off first, so its one undo step reverses from the applied state. ⛔ The menu does NOT follow the preview (it is anchored to the APPLIED paste's end): a menu that chased the previewed height slid out from under the pointer, fired mouseleave, restored the paste and slid back — a flicker loop, measured in the first build. Picture is not previewed (async, stores an image); touch has no hover. Guard: the **verify-notes-paste-preview** harness under `ui-audit/` (a required `build` step; mutation-checked for the history and the save).
- `lib/notesFakeBullets.js` — **a note pasted BEFORE the Office-list fix holds "bullets" that are text, and Enter after one did nothing (NEW-1 of the 2026-10-30 follow-up).** The old paste stored a Word outline as paragraphs whose text begins with the glyph (`o` / `§` / a square) + a wide gap, so there was no list for Enter to continue. `normalizeFakeBullets` (pure JSON, run from `NoteEditor.jsx`'s `initialDoc` after the two migrations — on read, never a transaction, saved on the first real edit) turns runs of such paragraphs into real nested `bulletList` / `orderedList`: lossless (same words, marks, order, kind, level; the glyph + gap are dropped because Planyr draws the bullet), level from the glyph class kept within one step of the line above, empty lines between items ride inside the item above. ⛔ Never touches typed text: the signal is the WIDE gap (≥ 2 spaces / nbsp / a tab for a glyph; ≥ 4 for a bare `o` / `q`; **≥ 3 for a number or letter**) — a typed "• item" or "- item" has one space or no glyph in the set. **A marker with no glyph is one letter or a real Roman numeral to 39 (`Mr.` `No.` `mix.` are words) and a LONE numbered / lettered paragraph is never converted — only a run of two, or a number beside a glyph bullet (B2557985 ×2: the first version deleted "Mr." from "Mr.  Jones will review.").** Guards: repo-root `test/` **notesFakeBullets**; **verify-notes-list-enter** under `ui-audit/`.
- `lib/notesTableClipboard.js` — **a table already on the page copies / cuts / pastes (NEW-1, B2155520).** TSV `text/plain` for tables, whole-table cut that removes the table (and its box, one undo step), `selectWholeTable` (toolbar "Select table"), `contentOfBoxes` (Ctrl+C/X on a SELECTED box, wired in `NoteEditor.jsx`). Guard: the verify-notes-table-copy-paste harness under ui-audit/ (required `build` step) + the repo-root `test/` suite **notesTableClipboard**.
- `lib/notesTableMultiSelect.js` — **Ctrl+click adds cells to a table's selection (B2530690).** `MultiCellSelection` is a `CellSelection` subclass whose `ranges` hold EVERY selected cell, so formatting (marks, alignment), the `selectedCell` highlight, Delete and cell fill (`notesTableFill.js` reads `multiCellPositions`) reach all of them with no per-command code; the range logic is the shared the shared range-selection module (`shared/selection/rangeSelection`) (the Spreadsheet's), translated to the table's row/column grid (a merged cell counts as its whole span). It only claims a Ctrl/Cmd press on a cell while the editor HAS FOCUS (an entered box) — stage 1 of select-then-enter blurs the editor, and this native handler runs BEFORE the mat's React `focusFromMat`, so it cannot lean on that handler's `preventDefault`. A plain click / arrow / typing replaces the selection (collapses); copy, cut, paste and the table-STRUCTURE toolbar buttons (rows, columns, merge, header row, delete/select table) refuse with "This action won’t work on multiple selections." through the `planyr-notes-notice` DOM event → `onPrintNotice`. Guards: the repo-root `test/` suite **notesTableMultiSelect**; the **verify-notes-table-multiselect** harness under `ui-audit/` (real Control-held clicks, judged on the stored document; runs against a local server or signed in on planyr.io — deliberately NOT a required gate, like the Spreadsheet's Ctrl+click harness).
- `lib/notesTableRowStyle.js` — **a size reaches EMPTY cells, typing into one keeps it, and a new row / column takes its neighbour's (B2671184 / B2671185).** `sizeEmptyBlocks` (size on the empty BLOCK), `seedMark` (bold / colour / font remembered on an empty block), `adoptEmptyBlockSize` (the first text typed into a sized/seeded block that was empty takes it — runs BEFORE `deriveBlockSizes` or the derivation resets it), `rowCarryPlugin` (rows/cells INSERTED by a transaction copy the source row's/column's size and the row's height; skips undo, paste, drop). Guards: repo-root `test/` **notesTableSize**; **verify-notes-table-size** under `ui-audit/` (+ `-live` signed in).
- `lib/notesTableRowHeight.js` — **drag the line under a row to set its height (B2671186).** `rowHeight` on `tableRow` (a MIN height; null = auto), the `NoteTableRow` node view (its `ignoreMutation` is what lets the live preview survive), the `planyr-row-resize` cursor class (the pan claim in `NoteEditor.jsx` and the Ctrl+click multi-select both decline on it, like `resize-cursor`), AutoFit on double-click, whole-row selections resize together, a drag back to the text's height stores nothing.
- `lib/notesPastePlain.js` — **paste JUST the text** (B36051), Word's "Keep Text Only". ⛔ The
  DEFAULT PASTE IS UNCHANGED — the owner asked for an *option*, so this WATCHES the paste
  (`handlePaste` returns false) rather than intercepting it. Two ways in: **Ctrl/Cmd+Shift+V**,
  and the **paste-options chip** that appears at the paste point after a paste that actually
  carried formatting (plus the same choice on the document's right-click menu). Plain means
  plain: every mark dropped, every block reduced to a paragraph, and **paragraph breaks kept**
  so a multi-line paste does not collapse into one line. Pure and unit-tested —
  `plainTextToContent` / `sliceCarriesFormatting` / `textOfNode` / `tidyPastedFragment` touch
  no DOM. **THREE MODES, Word's** (amendment 3): `source` (the default, unchanged) · `merge`
  (drops fonts, point sizes, colours, highlights and alignment; KEEPS bold, italic, underline,
  links, lists and headings) · `text` (Ctrl+Shift+V). Picking one re-transforms the just-pasted
  RANGE in place as one undo step — it never re-pastes. ⛔ **Collapsing `&nbsp;`-only spacer
  paragraphs and unwrapping single-column layout tables is STRUCTURAL SANITISATION, not
  formatting, so it happens in `transformPasted` and applies to ALL THREE modes** — that
  structure is broken input, not a style choice. And a multi-block paste with the caret in a
  list lands AFTER the list, never nested inside the item (an Outlook signature four levels
  deep inside one bullet is the report it closes).
- **THE PASTE MENU TAKES THE KEYBOARD ON A LONE CTRL TAP (NEW-1, 2026-11-10).** `components/NoteEditor.jsx`'s key effect: Control arms, any other key / press / Ctrl+wheel disarms, the Control KEYUP opens the flyout and moves DOM focus into it (roving tabindex; arrows / Home / End / Tab move, Enter picks, K/M/T pick by letter); Escape is consumed and the caret is handed back (`closePasteMenu`, `applyPasteMode`); the menu stops pointer / wheel / contextmenu events natively so nothing under it hears a press. `lib/notesPasteInherit.js` (`pushDownInherited`) wraps text whose font / size / colour is declared on a BLOCK (a real Chrome copy) in a span, and `lib/notesOfficeStyle.js` reads Word's class-held font (`p.MsoNormal`) and highlighter — spreadsheet cells are deliberately excluded. Read the carry-forward file's section of that date before touching either. Guards: the **verify-notes-paste-menu** harness and **verify-notes-paste-bank** under `ui-audit/` (fixtures captured by **capture-chrome-copy**), the repo-root `test/` suite **notesPasteMenu**.
- **OFFICE-STYLE PASTE OPTIONS (B2494096, NEW-1, 2026-10-29) — the badge is Word's / Excel's own, with two SETS.** `components/NoteEditor.jsx`'s `PasteOptions` (a bordered "(Ctrl) ▾" tab → a square flyout, "Paste Options:", tooltip name + key on hover/focus, light-blue pressed state, key letters pick) is driven by `lib/notesPasteModes.js`: `pasteSetFor(offer)` picks the set — **text** K · M · T, **table** (Excel's) Paste K M W Transpose · Paste Values V E · Other R Picture(U) — and `applyPasteModeToTr` puts the paste back to `baseDoc` (`revertToBase`) THEN applies the option, so every pick is one undo step and choosing twice never compounds. `lib/notesPastePlain.js` captures the source table's shading and column widths from the clipboard HTML (`readSourceTables` in `lib/notesTablePaste.js` — ⛔ Excel names a fill by CLASS, not inline) and hands the extension's facts to the badge; `lib/notesTablePicture.js` draws a table to a PNG (the layout's own rectangles + text lines painted onto a canvas, paper-white — no `<foreignObject>`, which taints in Safari); `components/PasteIcons.jsx` holds the owner-approved drawings (full-height clipboard under every mark; dark-theme twins; halo = the surface). Guards: the repo-root `test/` suite **notesPasteModes** and the **verify-notes-paste-options** harness under `ui-audit/`. Read the carry-forward file's "Paste options" section before touching it.
- **⛔ WHY TAB "SOMETIMES DOESN'T WORK", ANSWERED WITH A MEASUREMENT (B454480).** The report was one
  word — *"sometimes"* — so it was INSTRUMENTED rather than guessed at: **audit-notes-tab** under
  `ui-audit/` drives a real Tab in fourteen contexts on a fixture shaped like his own note (a
  bulleted list with a nested sub-list and an autolinked email in it), captures the caret's node
  chain and depth at the moment of the press, and judges by the STORED document. **Tab is right in
  every context but one, and that one was structural: a bullet tucks under the bullet ABOVE it, and
  the first bullet has none.** All three failing rows were that same fact — the first top-level
  bullet, the first bullet of the nested list, and a range whose start is a first item. ⛔ The
  instrument itself needed correcting
  twice before it could be believed: it could not tell *"did nothing"* from *"moved the caret"* (so
  it called Tab-between-table-cells a defect), and its node column read `p` for all twenty-eight
  rows because `closest` with a selector list returns the NEAREST match. The measured table is
  pinned, so any change to Tab announces itself.
- **⛔ TYPING AND FORMATTING, ATTACKED (B454481) — and what it actually found.** **audit-notes-formatting**
  under `ui-audit/` applies · removes · re-applies · undoes every mark, block conversion, alignment,
  list type, link and spacing setting, at a caret AND across a selection, **judged on the STORED
  document** — plus his hardest ask, twenty mixed operations undone back to a byte-identical
  document. **Sixty checks, and nothing wrong with the app.** ⛔ What it did find is SIX defects in
  ITSELF, every one of which produced a confident false report: a fixture that put marks on the
  paragraph instead of the text node (20 findings), reads that raced the 600 ms save debounce (16
  findings — the wait now lives INSIDE the reader so a caller cannot skip it), a baseline compared
  against hand-authored seed bytes rather than the editor's own serialisation (11), a spacing option
  that was the DEFAULT (3), a colour swatch that was "Default", i.e. REMOVE (2), and a fingerprint
  that recorded `level` and `textAlign` but not `lineHeight`, so it was blind to the property it was
  judging (3). ⛔ **A fingerprint blind to the property under test is worse than no fingerprint** —
  it returns a confident wrong answer. Read that file's header before adding a case to it.
- **⛔ AND WHAT TAB DOES ON A FIRST ITEM, SETTLED (NEW-TAB, owner decision 2026-08-13): TAB CHANGES
  THE LEVEL OF THE CURRENT ITEM; IT NEVER CREATES A NODE THE USER DID NOT TYPE.** The three
  `nothing` rows above are now an indent. Where real nesting can happen it still does, unchanged;
  where it cannot, the item's own `indent` attribute goes up by one — same nodes, same order, same
  parents, one number different. **The option that was refused, so it is not re-proposed:** mint an
  empty parent bullet and sink into it. It gets the picture right and puts a bullet with no words
  in it into the document, which then has to be exported, printed, counted, outlined, searched and
  deleted by hand — the litter this module has spent six rounds removing. Shift+Tab is `n − 1`, and
  at `n === 0` the attribute renders NOTHING, so an indent/outdent pair leaves the stored document
  **byte-identical** (asserted, on the bytes, in both halves of the guard). Markdown carries the
  level as indentation, which is how Markdown spells nesting, so the export is not lossy.
  See `lib/notesListIndent.js` (the rule) and `lib/notesIndentLevel.js` (the pure reader, split out
  because the Markdown exporter is on the static path and may not pull the engine).
- `lib/notesListIndent.js` — the `indent` attribute on `listItem`/`taskItem` and the two keys that
  move it. **Registered ABOVE the list keymap** (priority 200) and declines whenever
  `can().sinkListItem(...)` says real nesting is possible — that `can()` IS the boundary between the
  two mechanisms. Above rather than below because an item sitting at level 2 by attribute is, to
  ProseMirror, an ordinary first item, so `liftListItem` would lift it clean out of its list while
  it still owed two outdents.
  - **⛔ TAB'S VERTICAL DROP (B1656400, owner report 2026-09-15): the CSS, not this file, was
    wrong.** *"if I press tab again, it indents it further, but then drops it down… it's literally
    at a different height."* `sinkListItem`'s real nesting wraps the item in a brand-new `<ul>`/
    `<ol>`, and the generic `ul, ol { margin: 1em 0 0 0 }` rule (`components/NoteEditor.jsx`'s
    `EDITOR_CSS`) — meant to space a list away from a preceding paragraph — landed on that nested
    list too, so a sunk item sat 15px below its parent instead of the ordinary 6px sibling gap. A
    second Tab (this file's attribute path) adds no further vertical change of its own; the drop is
    already there after the first press. Fixed with one override,
    `.ProseMirror li > ul, .ProseMirror li > ol { margin-top: var(--note-list-gap, 2px) }`,
    mirrored into `lib/notesPrint.js` (PDF-PARITY, density-aware). Guard:
    **verify-notes-list-indent-height** under `ui-audit/`.
  - **⛔ AND THE ATTRIBUTE WAS INVISIBLE TO ENTER AND BACKSPACE (B1656402/B1656403, found sweeping
    this surface after B1656400).** An item wearing the attribute alone is, structurally, an
    ordinary item — so Enter on an empty one and Backspace at the start of one both skipped "give
    the level back" and went straight to leaving the list / losing list-item status, instead of the
    one-visible-step convention real nesting already gets right. Fixed with a new `Enter` binding
    here (`emptyIndentableAt` + `shiftIndent(-1)`, same priority-200 rung as Shift+Tab) and a new
    `readIndent(container.attrs) > 0` check in `lib/notesBlockKeys.js`'s `blockStartAction`, checked
    BEFORE its structural `nested` branch — both reuse `shiftIndent(-1)`, so there is still exactly
    one place that decrements `indent`.
- `lib/notesIndentLevel.js` — the pure half: `readIndent`, the ceiling, and the markup
  (`margin-left` **on the item**, so the bullet moves with its words). Renders nothing at level 0,
  which is the clause the byte-identical round-trip rests on.
- **⛔ AND ONE KEYPRESS BELONGS TO THE CARET WHENEVER THERE IS ONE (B519681, `lib/notesKeyScope.js`).**
  The owner: *"the direction keys on my keyboard arent working."* His prior was right in shape and
  one level off in detail. The box-nudge binding (B421494) is on the `window`, armed only while a
  box selection exists, and it declined for `input, textarea, select` — **the document is a
  contenteditable DIV, which is none of those**, and was excluded deliberately on the argument that
  clicking into the document clears the box selection on the way. **Measured: it does not.** With a
  box selected and the caret then in ordinary flow text, every arrow moved the BOX and left the
  caret alone — reachable in three clicks, and invisible once you have looked away from the selected
  box, which is the whole profile of an intermittent input bug. ⛔ **The guard is the PROPERTY, not a
  key list** (his instruction, after the second leak): every global `keydown` binding in this module
  must ask `keysBelongToTheCaret()`, asserted by a SOURCE SWEEP in the repo-root `test/` suite
  **notesKeyScope**, so the next binding somebody adds is covered by construction. Exemptions are
  named individually with a reason and are checked to still exist. The behavioural half is
  **audit-notes-arrows** under `ui-audit/` — 7 contexts × 14 keys, real keystrokes, four independent
  observations per press (caret · box · document · scroll) plus `defaultPrevented` read off the real
  event. ⛔ The marquee case the window binding exists for is UNAFFECTED and that is measured, not
  assumed: the press that starts a band is `preventDefault`ed, so focus is on `<body>` and there is
  no caret to own the key.
- **⛔ AND AN ANCESTOR IS NOT A SELECTION (B519680) — a REGRESSION IN B512672, reported by the owner
  with a screenshot an hour after it merged.** *"I'm trying to press shift tab to promote MUD
  ATTORNEY … but it takes Dustin O'Neal, the phone number, and the email with it."* Those three are
  not its descendants, they are its **nephews** — which is the tell, because only an ANCESTOR moving
  can drag a branch that sits beside the pressed line. Cause: `itemsInSelection` asked
  `doc.nodesBetween(from, to)` for every `listItem`, and **`nodesBetween` visits every node whose
  range CONTAINS the position**, so a collapsed caret in a level-three bullet returned that bullet
  AND its parent AND its grandparent. Measured before any fix: Tab on one line produced
  `Active [indent=1]` **and `MUD 377 [indent=1]`**. The rule now: **an item moves when the selection
  is inside ITS OWN text, not merely somewhere beneath it** — collect TEXTBLOCKS and map each to its
  NEAREST indentable ancestor. **Structure only, never geometry** (he asked for that explicitly,
  having noticed the odd line out carries a smaller font). ⛔ **The coverage hole is the more useful
  finding:** all 17 cases passed before AND after the fix, because every one used a FLAT list where
  an item has no indentable ancestor — depth was the variable that mattered and nothing had any.
  Fixture and diff harness: **diagnose-notes-outdent** under `ui-audit/`.
  - **⛔ AND A SIBLING DEFECT IN THE SAME WALK, ONE LEVEL LATER (B1136400): FINDING THE RIGHT ITEMS
    IS NOT ENOUGH — BUMPING EVERY ONE OF THEM INDEPENDENTLY STILL DOUBLE-COUNTS A REAL CHAIN.**
    Owner: *"I highlighted the contacts thing… it's made the distance between indents bigger."*
    B519680 fixed WHICH items a selection touches (nearest ancestor only); this bug is about what
    happens once several of those items are themselves real ancestor/descendant of EACH OTHER.
    `margin-left` on a real-nested `<li>` carries its whole subtree with it (that is what real
    nesting IN THE DOM means), so giving a real ancestor AND its real descendant their own
    identical `indent` bump in the same Select-All+Tab doubles the visual step at every level the
    selection spans — measured live: a 22.5px step became 45px, then kept doubling with every
    further Tab. Fix: `itemsInSelection` now drops any hit whose node range falls inside ANOTHER
    hit's range — only the outermost item in each real chain gets bumped; its real descendants
    ride that shift for free, exactly as they already do structurally. Proven to make a single
    caret on the middle item and a whole-chain selection converge on the identical result.
    Same pass also retired `indentAttrs`'s inline `margin-left` for `data-indent` + one stylesheet
    table (`indentCssRules`, mirrored into `EDITOR_CSS` and `PRINT_CSS`) — not the root cause, but
    the owner asked for it by name and it costs nothing to also be true. Existing stored documents
    are NOT rewritten; Shift+Tab now reliably walks back any stray old over-indent one level at a
    time. New pure cases in the repo-root `test/` suite **notesListIndent** reproduce his exact
    three-level chain.
- `lib/notesKeyScope.js` — the one predicate above, plus the measured two states it separates.
  ⛔ **AND `UNGATED_KEYS` — ESCAPE IS NEVER GATED (B539653), which is a rule rather than a hole.**
  The gate exists so a binding cannot steal a key the person typing NEEDS; a caret has no use for
  Escape. Gating it broke the two-stage box gesture: Escape #1 backs out of editing, Escape #2
  deselects — and **after #1 the editor still HOLDS FOCUS** (measured at every step:
  `activeElement` is the ProseMirror div, `isContentEditable` true), so #2 was declined forever
  and a box could not be deselected from the keyboard. ⛔ The FIRST attempt assumed the blur had
  landed and only required focus inside the selection's own host; it changed nothing, because
  focus never left. **Reasoning about the state twice cost two builds; probing it took one.** It
  does not reopen B434418's "handled twice" — the mat's Escape was deleted then, so there is still
  exactly one handler.
- **⛔ RIGHT-CLICK IS WORD'S MENU, AND NOTHING DESTRUCTIVE SITS UNDER THE POINTER (B539651).** *"the
  delete option shouldn't just be shown, like, anytime I click on the box… I should only be able to
  use the keystroke to delete or a right click and then delete option. And then the right click
  should have the normal formatting option, like it's a Word document or an email… Just copy
  Word."* The delete × is **gone from the box**; selecting one shows the ring and the resize handle
  and nothing else. Delete/Backspace still removes it, and `Delete this box` is last and separated
  on the box's right-click menu. **The items are a TABLE, not markup**, which is what lets the
  document menu and the box menu be one component — a box's menu is the document's PLUS its own
  action, because right-clicking a box is still right-clicking inside text. ⛔ Every row cancels
  `mousedown` or the command acts on a selection the menu already stole, and that failure is
  SILENT. ⛔ Cut/copy go through the browser's own editing command deliberately: the async
  Clipboard API needs a permission a menu click cannot ask for, and a refusal there is a silent
  no-op — `execCommand` reports, so a refusal names the shortcut that always works. Harness:
  **verify-notes-context-menu**, 26 checks, real right-clicks, judged on the stored document.
- **⛔ AND A HANDLE THAT DID NOT DRAG IS TRANSPARENT (B539652)** — CHROME-NEVER-EATS-A-PRESS clause
  4 in its purest form. The resize handle only EXISTS once the box is selected, so press 1 of the
  two-stage gesture summons it and press 2, at the same point, lands on chrome that was not there
  when the gesture began: type into box A, then B, then A again, and the markers come back in the
  wrong boxes. **The fix is at the RESOLVER (clause 5)**: a press on the handle that did not drag
  forwards to the box and puts the caret where it landed. A press that DID drag is a resize and is
  untouched. It was PRE-EXISTING and proven so — the same check failed identically with the day's
  other changes stashed out — and closing it took `verify-notes-anchor-zoom` to **40/40** for the
  first time.
- **⛔ THE RIGHT EDGE GROWS THE PAGE; IT DOES NOT CRUSH THE BOX (B539648).** He photographed a box
  rendering *"literally one character wide"* against the right margin, and **named the cause as an
  instruction of his own**: when the block used to JUMP LEFT he asked for *"if it will not fit,
  NARROW the block to the space available."* Right about not sliding, **wrong about narrowing with
  no floor** — `ANCHOR_MIN_WIDTH` was 32 px, about two characters, so a press near the margin left
  a few pixels and the box became them. The floor is **160 px** now (≈20 characters, close to the
  180 default), and past it **the page grows sideways and scrolls** — `anchorExtentX`, the
  horizontal twin of `anchorExtent`, whose ABSENCE was the bug: vertically the sheet had always
  stretched to hold a block past the bottom, horizontally there was no equivalent, so the only way
  to keep a block on the sheet was to squeeze it. The resize drag is no longer capped at the page
  edge either. ⛔ **His original acceptance test is untouched and still passes** — the LEFT EDGE is
  never moved; raising the floor spends the PAGE's width, never the block's position. ⛔ **And the
  room is measured from the SCROLLER, never from the editor's own width** — reading `dom.clientWidth`
  makes a real feedback loop (fit narrows → extent widens → the wider element becomes "the room"),
  and it SETTLED on a stable wrong number rather than oscillating, which is worse because it looks
  correct. Instrument: **measure-notes-right-edge** under `ui-audit/`, running his own sweep.
- **⛔ RIGHT-CLICK IS WORD'S *TWO* MENUS NOW (B590016/B590017).** *"there's too many things… there's
  one menu that's the typical menu with cut, copy, paste, whatever. And then there's another menu
  that kind of goes horizontal that has text size, text colour, bold italic underline
  strikethrough."* A floating horizontal **mini-toolbar** (icons, no shortcut labels) sits above a
  vertical list of **commands only**: Cut · Copy · Paste ▸ · Link… · Delete this box. **Fourteen
  rows → four.** Every shortcut still works; they simply stop being printed twice, which is what let
  the list grow past the screen. ⛔ **Where it goes is MEASURED, not guessed** — the old rule was
  `top: min(at.y, innerHeight - 420)`, a hard-coded estimate of the menu's own height, so a taller
  menu ran off the bottom and the row that fell off was the last one: `Delete this box`, behind his
  taskbar. `placeMenu` is pure, takes the measured size of the WHOLE assembly (strip included),
  flips above the pointer when it will not fit below, and prefers `visualViewport` because on a
  maximised window that already excludes the taskbar. Mutation-proven: the 420 guess fails 7 tests
  and 2,046 placements in the property sweep. Harness: **verify-notes-menu-layout**.
- `lib/notesFormatPalette.js` — the text colours, highlights, fonts and sizes. **The module's ONLY
  literal colours, and they are CONTENT, not chrome** — a colour written into a document must mean
  the same thing in every theme and every export. They moved out of `NoteToolbar.jsx` when the
  mini-toolbar started offering the same choices: two copies is how a bar and a menu come to
  disagree about what "Teal" is. `NoteToolbar.jsx` is now pure chrome and the guard says so.
- **⛔ GRABBING ONE OF SEVERAL SELECTED BOXES MOVES THEM ALL (B590018).** The group drag
  (`beginGroupDrag`, B421494) was correct and **unreachable**: it is wired to the MAT's press
  handler, and the grip calls `preventDefault()` on `pointerdown`, which suppresses the
  compatibility `mousedown` the mat listens for — so the one control built for moving a box was the
  single path the group drag could not see. The grip now reads the live selection **from the DOM**
  (`[data-selected="1"]` — the same attribute the ring is painted with, so what moves is what he can
  see is selected) and moves the set through the existing `moveSelection` rule: ONE delta, ONE undo
  frame. ⛔ **An instrument note worth keeping:** `page.mouse.click` silently ignores a `modifiers`
  option (it belongs to `locator.click`), which made every Shift+click replace the selection and
  produced a confident false report that the group drag was broken.
- `lib/notesSaveState.js` — **ONE SAVE INDICATOR, WHERE EVERY OTHER MODULE PUTS IT (B539649).** He
  photographed two: a `SAVED` pill in the note header and a sync line in a footer under the rail,
  while the app-wide `CloudSyncBadge` said the same thing in `AppHeader` Row-1. *"Literally, all the
  modules should show that save icon in the exact same place."* The Site Planner, the Scheduler and
  Doc Review had all retired their local chips for that badge; **Notes was the one module that never
  did.** Both local surfaces are gone and this normaliser feeds the shared badge, in the same shape
  as doc-review's `docSaveState`. ⛔ **LOUD-FAILURE survives the footer's removal** — the storage
  line still decides the wording once, in `notesStorageLine`, and now rides the badge's `saveDetail`
  instead of being painted twice. Measured: Notes and the Site Planner render it at the identical
  position. **Library feeds nothing and that is right** — a file browser has no document to save.
- `lib/notesTabKey.js` — **Tab belongs to the DOCUMENT while the caret is in it** (B1392, and
  B1392 ×2 which made it true in EVERY context rather than usually — **its header carries the
  full table of what Tab does in each one; read that before touching it**, and note that the
  destructive case it closed was a selected picture or sketch being REPLACED by a tab
  character). A
  low-priority FALLBACK: the indent extension, the table's next-cell and the list's
  indent/outdent are all asked first and still win; this catches only what they decline — a plain
  paragraph, an empty page — which is where Tab used to escape into Chrome's toolbar mid-sentence. It keeps
  a deliberate keyboard-trap escape: **Escape releases the next Tab**, and the editor's accessible
  name says so.
- `lib/notesSearchHighlight.js` — search marking as ProseMirror **decorations** (never marks: it
  must not write into the document), plus stepping between matches.
- `lib/notesMarkdown.js` — PURE Markdown export (`pageToMarkdown` carries a branch out with
  **nesting as heading depth**, lossless for content; past Markdown's six levels the heading
  clamps and a trail line states where the page sits, which the exporter REPORTS) + `docToText`
  (what body search reads) +
  `imageIdsInDoc` (the one answer to "which pictures does this page need?").
- `lib/notesDocHtml.js` — document → HTML through the **editor's own** `DOMSerializer`, so the
  print sheet cannot drift from the screen (PDF-PARITY by construction, not by discipline).
- `lib/notesPrint.js` — the print/PDF sheet: pure document builder + the hidden-iframe driver.
  There is no section heading to print any more, so paper carries each page's **trail** — the
  same "where does this sit?" the rail shows by indentation (PDF-PARITY). Its
  CSS is a deliberate mirror of `NoteEditor.jsx`'s `EDITOR_CSS`; change one, change both.
- `lib/notesTime.js` — how a note's age is written, once. `null` means unknown and renders as
  nothing — a migrated page never claims a time it does not have.
- `lib/notesExtensions.js` — the ONE declaration of what a note may contain.

**TIER 1 — the table stakes (NEW-1…NEW-7).** Seven features the category treats as given, all
landed together. What each one is, and the ONE decision inside it that is not obvious:
- `lib/notesSlashMenu.js` + `components/NoteSlashMenu.jsx` — **type `/` and name the block**
  (NEW-1). ⛔ The whole feature is a rule about when NOT to fire: the `/` must be at the start of
  the block or after whitespace, and what follows must have no spaces and stay short — which is
  what makes `and/or`, `w/o`, `24/7` and every pasted URL inert. It is a **reading of the
  document**, recomputed per transaction, so backspacing past the `/` simply stops matching and
  leaves the character the user typed exactly where it was; there is no marker node to clean up.
  ↑↓/Enter/Esc are claimed above the default keymap.
- `lib/notesQuickOpen.js` + `components/QuickOpen.jsx` — **Ctrl/⌘+K jumps to a note by name**
  (NEW-2). AUDIT-FIRST: **Ctrl+K was unbound** in this repo — the toolbar's link control is a
  button opening an inline field, with no shortcut — so nothing was displaced. FUZZY over titles
  (a subsequence, so `gpent` reaches Grand Port › Entitlements), falling **through to the existing
  full-text index** for body hits; nothing is re-indexed. Title hits always precede body hits. The
  shortcut is printed in the rail's search placeholder, because a keyboard affordance nobody can
  discover is one that does not exist. Lazy-loaded — it costs a note nothing until pressed.
- `lib/notesVersions.js` + `components/NoteHistory.jsx` — **version history with restore**
  (NEW-3). The bin protects a note somebody DELETED; this protects one somebody MANGLED.
  ⛔ **Restoring CREATES a version and destroys nothing** — the state being left is snapshotted
  and pinned first, so restoring the wrong one is itself undoable (`planRestore`, pure).
  Retention is denser-recent / coarser-older and the NEWEST row is pinned unconditionally.
  ⛔ Snapshots live in **IndexedDB, never localStorage** (TIER-BY-REBUILDABILITY), and are
  **device-local in this version** — a stated limit, not an oversight; it needs no schema change
  and cannot fight the server-owned `rev`.
  ⛔ **ON A PHONE IT NEVER JOINS THE ROW EITHER (B1215536) — the same defect B1203505 fixed for
  `NoteOutline`, CONFIRMED LIVE rather than assumed from the similarity.** Measured at 375px
  before the fix: `note-mat` shrank to 107px, this panel's own `note-sheet` child still rendered
  at its full 260px `minWidth`, clipped to whatever `note-mat`'s own `overflow:auto` scroller
  showed at rest — no page-level `document.scrollWidth` overflow (the mat's own scroller absorbs
  it), but the same practical symptom: body text effectively unreadable past the mat's shrunk
  edge. Fixed the same way: below the shared phone breakpoint the panel renders as a
  `position: fixed` overlay drawn OVER the document instead of docking beside it. Unlike
  `NoteOutline`, this needed no NEW floating toggle — the toolbar's existing History button is
  already the open/close control on every width. The combined harness that found and proved both
  fixes — **verify-notes-outline-history-phone**, under `ui-audit/` — is the one to extend if a
  THIRD panel ever joins this row.
- **⛔ THE TASKS ROLL-UP (formerly the `notesTasks` library, its own file under `lib/`) IS
  REMOVED (toolbar-rebuild follow-up NEW-4, owner decision).** It used to show every unticked
  checklist line across every note in the rail's third view; the toolbar rebuild (NEW-8)
  removed its Pages/Tasks toggle first, leaving it wired up with no on-screen trigger, and
  Michael's call once that was pointed out was to delete the whole roll-up rather than leave it
  waiting for a trigger that was never coming back. Gone with it: that library, `NotesTree.jsx`'s
  `TaskGroup`/`TaskList`, and `notesStore.js`'s `collectOpenTasks`/`toggleNoteTask`/
  `openTaskCount`. **The IN-NOTE checklist is untouched** — the ☑ toolbar button, the
  `taskItem`/`taskList` schema nodes, ticking a box while writing, and Markdown export of a
  checklist all still work exactly as before; only the cross-page rollup is gone.
  `registerOpenNoteDoc` (on the store) survives for a different reason — Version History's
  restore still needs to hand a whole-document replace through the open editor rather than
  write behind its back.
- `lib/notesAttachNode.js` + `lib/notesFileMeta.js` — **any file, not just pictures** (NEW-5).
  ⛔ It rides the PICTURE tier — same IndexedDB store, same cloud table, same bucket, same purge
  cascade — rather than a second blob tier. The account-side change is one migration,
  `db/notes_attachments.sql`. `assetIdsInDoc` (not `imageIdsInDoc`) is what every delete path must
  ask, or a deleted page leaves its files behind forever. It survives Markdown (embedded under a
  size cap, NAMED above it) and Print (name · type · size).
- `lib/notesOutline.js` + `components/NoteOutline.jsx` — **the note's headings, as navigation**
  (NEW-6). PURE over the document; its `pos` values restate ProseMirror's own size rule and the
  unit test resolves every one against the real schema. **Absent, not empty**, when there are no
  headings. It sits to the RIGHT of a left-aligned sheet, so showing it cannot shift the text.
  ⛔ **ON A PHONE IT NEVER JOINS THAT ROW AT ALL (B1203505).** Found in B1203504's own phone
  screenshot, pre-existing and independent of that item's changes: the docked rail (open OR
  collapsed) sits BESIDE the mat in a row with no `overflow` of its own, so on a real phone the
  mat's available width dropped below `note-sheet`'s own `minWidth: 260` floor and the sheet's
  LEFT edge — the actual words — clipped off-screen ("No Density F[ield]" cut to "lo Density
  F"). Below the shared `narrow` breakpoint the component now renders a `position: fixed`
  floating toggle instead of joining the row (zero row-width cost by construction), opening the
  same rows in a `position: fixed` panel drawn OVER the document; picking a heading closes it.
  `outlineOpen` defaults to closed on a phone (`!narrow`) so opening a note never launches an
  unasked full-screen takeover. **`NoteHistory.jsx` had the identical gap, filed separately as
  B1215536 (this session's own real number — an earlier draft of this note cited a wrong
  placeholder, B1203506, which names no real item) and fixed the same session, below.**
- `lib/notesCalloutNode.js` + `lib/notesToggleNode.js` — **callouts and foldable sections**
  (NEW-7). A callout stores a TONE NAME, never a colour, so screen / paper / Markdown each draw
  it their own way — and the five tones are GitHub's five, so the export is `> [!NOTE]` rather
  than an HTML approximation. A toggle is the browser's own `<details>`; the document owns the
  fold as an attribute, and ⛔ **`docToHtml` opens every one before serialising**, so a folded
  section can never print as missing text.
- `db/notes_attachments.sql` — the migration NEW-5 needs: relax the `notes-images` bucket's
  image-only MIME list and add `name` + `kind` to `notes_images`. Same "committed as a record"
  discipline as `notes_cloud_sync.sql`.
- **⛔ WIDENING A TABLE COLUMN USED TO SQUEEZE ITS NEIGHBOURS — B1554272/B1554273, owner report
  2026-09-11 (`lib/notesTableWidth.js` + `lib/notesTableColumns.js`).** `@tiptap/extension-table`
  writes a resized column's width onto THAT column alone — the squeeze was never ProseMirror
  doing pairwise compensation, it was the table's own node view only setting an explicit rendered
  width once EVERY column has one; the moment even one column is still unset the table falls back
  to filling its container, and an untouched column gets whatever is left over after the explicit
  ones are subtracted, clamped at Tiptap's own tiny 25px default (one character per line). Fix:
  once a table has ANY explicitly resized column, `normalizeTableColumnWidths` gives every OTHER
  column an explicit width too — defaulted (`TABLE_DEFAULT_COL_WIDTH`, 160) if it was never
  touched, floored (`TABLE_COL_MIN_WIDTH`, 100 — "wide enough for a short word on one line") if it
  was dragged or stored below the floor — so the table's own rendered width becomes the
  deterministic SUM of its columns and the browser never has anything left to reconcile against
  the sheet. An UNTOUCHED table is left alone, still dividing the available width evenly. An
  extended `NoteTable` node (`notesExtensions.js`) also raises `cellMinWidth` (the resize plugin's
  OWN drag floor) to the same `TABLE_COL_MIN_WIDTH`.
  ⛔ **TWO DEFENCES, not one — read `notesTableColumns.js`'s own header before touching either.**
  (a) An `appendTransaction` plugin on `NoteTableColumns` runs the repair on every LIVE edit,
  folded into the SAME transaction/history entry as its trigger — this is what makes undo/redo of
  a resize revert (or reapply) the dragged column AND its auto-filled siblings TOGETHER, in one
  press. A first version ran the repair from a `useEffect` on every `docTick` instead, and undo
  silently stopped working: reverting a drag left the OTHER columns explicit (from a separate,
  history-exempt transaction), which read as "touched, one column null" and re-triggered the same
  repair, refilling the very column the owner had just undone. (b) `normalizeTableColumnWidths`
  (a plain ProseMirror command, the same shape `notesListIndent.js`'s `shiftIndent` uses) runs
  ONCE on editor MOUNT — never on `docTick` — because `appendTransaction` never fires for Tiptap's
  initial `setContent`, so a table that is opened and never edited needs this separate path. **This
  IS the NEW-2 recovery**: an already-broken stored table (the owner's "Permitting" table, columns
  down to one character) repairs itself the moment the note is opened, with no action from him —
  chosen over a manual "fit to content" button because it needs none.
  ⛔ **A SECOND, INDEPENDENT BUG, found verifying "undo/redo of a resize as a single step":**
  `Table`'s own `addNodeView()` returns `null` whenever `resizable: true`, so `<colgroup><col>`
  elements are patched ONLY by the live-drag preview — an undo/redo/repair correctly reverted the
  STORED document (proven off `editor.getJSON()`) while the rendered `<col>` styles stayed exactly
  as they were. A SECOND bug in the library's own `updateColumns` compounded it (sets only the ONE
  CSS property the current state wants, never clears the other, so a stale `width:` always beat a
  freshly-added `min-width:`). Fixed with `NoteTableView` — now a SUBCLASS of the library's exported
  `TableView` that clears the stale property after every build/update (Tiptap 3.33 builds `options.View` itself, so it is wired as
  `NoteTable.configure({ View: NoteTableView })` in `notesExtensions.js`; the old `addNodeView` override is gone). `TableCell`/
  `TableHeader`/`TableRow` still ride in directly from the package.
  The sheet-growth half reuses the EXISTING page-growth path rather than a second mechanism:
  `NoteEditor.jsx`'s growth-measurement effect folds each table's own rendered right edge into the
  same `anchorExtentX` call an overhanging box already used, and `notesPrint.js`'s
  `pageTableExtentPx` mirrors it purely (off the stored colwidth attrs, no DOM) for PDF-PARITY —
  driven through the real toolbar Print button, not just the pure builder.
- **⛔ SELECTING ACROSS TABLE CELLS "JUMPED AND FLASHED" — A CHROME REFLOW, NOT A SELECTION BUG
  (B649376, reopened 2026-08-28, owner report, Silvestri "Utility" table).** *"When I click and
  highlight stuff, it just jumps and flashes."* Measured with a real drag: `NoteToolbar`'s Table
  button group only renders once the caret is inside a table, so the toolbar grows an extra row
  the instant you press down in a cell (38.9px → 74.8px) — and because the toolbar is a SIBLING
  of the scrollable mat in the same flex column, the mat's own top edge (the table included)
  slides by that exact delta under a pointer that has not moved. The native selection never got
  the chance to extend across cells; it stayed collapsed and hopped between wrong text nodes,
  some outside the table, on every mousemove.
  ⛔ **THE FIRST FIX SHIPPED, PASSED ITS OWN GUARD, AND STILL REACHED PRODUCTION BROKEN.** It used
  a `ResizeObserver` alone to fold the toolbar's measured delta into the mat's own `transform`
  (VIEWPORT-STABLE) — **not `scrollTop`**, which the very first attempt used and which silently
  no-ops on a note too short to have scroll slack (this fixture: a signature-block table near the
  top of a short page). But a `ResizeObserver` callback is a PASSIVE, after-the-fact mechanism,
  not the synchronous layout effect the rule actually calls for — a `requestAnimationFrame`
  sampler (the shipped guard only sampled every ~45ms and never caught this) found a genuine
  one-frame gap: the frame where the toolbar first measures taller still has the transform empty
  and the content already down by the full delta, corrected only on the NEXT frame. **The fix
  that held:** measure `inTable` inline (the same boolean the toolbar itself renders on) and
  compensate in a `useLayoutEffect` keyed on it — guaranteed to run in the SAME commit as the
  toolbar's extra row, before paint. The `ResizeObserver` stays only as a fallback for other
  causes of the same resize (a window resize, a webfont load), sharing one height baseline so the
  two paths never double-count. Proven to hold at MAXIMUM SCROLL too (an owner-named condition:
  scrollTop pinned with zero slack left, the exact case the original `scrollTop` attempt failed
  under) and in the MIRROR direction (leaving the table, the toolbar shrinking — content moves
  the other way). Full numbers and the frame-race mechanics: `docs/NOTES-CARRY-FORWARD.md` §5.4.
  Guard, and the known-good control arm (plain paragraphs, must already work):
  **verify-notes-table-select** (now six sections: the drag itself, the frame-by-frame race
  check, max-scroll in both directions, and a plain paragraph's own rect after the table).
- **"CONVERT TABLE TO TEXT" (NEW-2 / B649377, `lib/notesTableToText.js`).** What he actually
  wanted: the four lines of contact detail an Outlook signature wraps in a table, OUT of the
  table. Right-click a table → each row becomes a paragraph, or a SIBLING LIST ITEM at the same
  level when the table is the only content of a list item (his exact case) — one transaction,
  one undo step, every cell's marks (bold, links) carried straight through. ⛔ **The paste HALF
  of this ask was already shipped** — `notesPastePlain.js`'s `isLayoutTable` unwraps a
  single-column table into plain lines on every paste already; this command is for a table that
  predates that fix or arrived some other way. Two bugs found chasing this, both now guarded
  (see `docs/NOTES-CARRY-FORWARD.md` §5 families 5–6 for the full mechanism): a custom command
  that mutated its own `state.tr` instead of the one Tiptap hands a single (`editor.commands.x()`)
  call, which reported `true` and changed nothing; and a right-click's caret placement being
  ASYNC — `editor.state.selection` lags the real click by one `selectionchange` tick, so the
  document menu was reading where the caret used to be. Fixed by resolving the click position by
  hand in `onContextMenu`. Guard: **verify-notes-table-to-text**. The broader sweep —
  copy/paste, row/column ops, merge/split, header toggle, Tab-out-of-the-last-cell, a table
  nested in a list vs. top-level, a table inside a positioned box — is
  **sweep-notes-table** (32 checks, all green; the app's own table plumbing was
  already solid — both bugs above were in the surrounding chrome/wiring, not prosemirror-tables).
  ⛔ **AND ITS OWN "32 GREEN, NO GAPS" WAS WRONG (NEW-3, 2026-08-28) — four specific gaps the owner
  named after re-testing: merge/split on a genuinely multi-column table (the sweep only ever
  merged an edge-to-edge 2-column table, so a merge could never be checked against an untouched
  neighbour column, and never covered a ROWSPAN/vertical merge); what actually lands on the
  SYSTEM clipboard on copy (read back from the OS clipboard's `text/html` entry, not just what
  this app's own paste path can reconstruct); a REAL Outlook-shaped clipboard paste (MSO wrapper
  markup, a conditional-comment XML block, a NESTED single-column layout table, a live mailto
  link — the shipped regression test used a hand-authored `<table><tr><td>` with none of that);
  and a table inside a positioned box exercised beyond row-add (delete-row, and "Convert table to
  text" from inside the box).** All 22 closed clean — guard: **verify-notes-table-gaps**.

- **`lib/notesTableFill.js` — A HEADER ROW ON ANY ROW, BOLD TELLING THE TRUTH IN IT, AND CELL FILL (NEW-1/NEW-2, B2456096/B2456097, 2026-10-28).** The `NoteTableFill` extension: `toggleHeaderRows` acts on the CARET'S row(s) (Tiptap's own `toggleHeaderRow` is `toggleHeader("row")`, hard-wired to ROW 0 — a header row anywhere else could never be undone); a `background` attr on `tableCell`/`tableHeader` (`null` | solid hex | `"transparent"` = "No fill" on a header row), rendered as inline `background-color` + `data-cell-fill` (what Notes reads back; a foreign table's backgrounds are NOT imported); `setCellFill` (CellSelection, else the caret cell's whole row); `boldTruth` (the B button is lit in a header cell — header text is bold by CSS, not by mark). Palette `TABLE_FILLS` + `FILL_INK` live in `notesFormatPalette.js`. UI: `FillPopover` + the "Header row" button in `NoteToolbar.jsx`'s table group (so the phone More sheet gets them for free), `tableMenuItems` in the right-click menu. ⛔ A stray header row is a header row PUSHED DOWN by Row ↑ — NOT header-ness copied into a new row (measured). Guards: the repo-root `test/` suite **notesTableFill** + the **verify-notes-table-fill** harness under `ui-audit/` (CI gate).

**Guards that will fail the build if you break them** (the `notesModule` suite under `test/`): the
eight-place workspace registration checklist · theme-token-only chrome in the three JSX surfaces ·
no dialog boxes · the editor split (nothing on the static path imports `@tiptap/*`, and the print
serializer only by dynamic import) · `indexedDB` reached only through `notesImageDb.js` · the image
ceilings living on the store · the mirrored control-radius scale still matching the shared
`controls` primitives · every schema node and mark having a case in the exporter · the delete
cascade and the bin round trip · the project a page belongs to (the Shell binds the account to
the project store; the header is handed its project; no caption describes a failed lookup as
data) · this pointer. The structural collapse itself is driven end to end against the owner's
own reported data in the headless notes harness under `ui-audit/`, §25 — migration, idempotence, the two-notebook
merge, nesting, re-parenting, drag-to-nest, the subtree delete and restore, and the
PANEL-BREVITY before/after for the whole rail.
