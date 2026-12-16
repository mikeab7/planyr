# Library workspace — folder pointer

The one and only file browser (B496). Internal id `library`, route `#/library`, teal accent
`--accent-library`. Browse projects → disciplines → files; clicking a file opens it in **Review**
via the Shell `onOpenReviewInDocReview` intent.

**Files**
- `Library.jsx` — workspace root (lazy chunk). Since B662 the per-project surface is ONE unified
  view (no Files/Folders tabs): the folder tree as the left rail + the file list on the right.
  With no project selected it renders the HOME surface (B668), not a pick-a-project note.
- `components/LibraryHome.jsx` — the landing Home (B668): Pinned folder/file cards + Recent
  drawings + project cards. Backed by the shared pin store (`/src/shared/pins/`, per-device,
  swap-ready API) and the recents list (`/src/shared/recents/`); ☆ pin toggles live on
  FolderTree rows + file cards. Tree expansion persists per project via the shared persisted
  id-set helper in `/src/shared/ui/` (B665 — collapsed by default).
- `components/ReviewTrash.jsx` (B2086368) — the ONE delete → Recently deleted → restore / delete-forever implementation (`useReviewTrash`, `DeleteButton` (a ⋯ kebab, never an inline ✕: owner 2026-10-15; its menu is `RowDeleteMenu`, the confirm sits on its own line), `RecentlyDeletedList`, `TrashNotice`, `UndoToast`); FileBrowser AND LibraryHome (Recent + Unfiled rows, the no-project view) both consume it — never write a second copy.
- shared `filingTarget` module in `/src/shared/folders/` (B2262880) — the ONE placement rule (`resolvePlacement`: explicit stored `folderId` wins, discipline resolver only as fallback) shared by the list, the File picker's suggestions and the server Drive move; a non-drawing category never resolves to Design › Drawings. The tray's "Needs filing" row is reconciled against the facts by `reconcileQueueWithFacts` (B2262881). Guard: repo-root `test/` **libraryFileTarget**.
- `lib/fileMove.js` + `lib/renameFile.js` (B2268416/B2268417) — pure move rules (`FILE_MOVE_TYPE` drag payload, `moveDecision`, `disciplineForMove`, `fileMenuItems`) and the one title write. A file row is draggable onto a FolderTree folder and has a ⋯ / right-click menu (shared `ContextMenu`) in place of the old ✕; drag, "Move to…" and the File picker all end in `fileReviewIntoProject`. Guard: repo-root `test/` **libraryFileMove**; live: ui-audit **verify-library-file-move-live**.
- `lib/fileIntoProject.js` — `fileReviewIntoProject` (takes the picked `folderId`), the ONE "put this file into a project" step (re-point review → mirror file index → move the Drive copy); used by FileBrowser's Needs-filing row AND Home's **Unfiled** section (files saved from Review with no project; `UnfiledCard` = Open + Move to project…).
- `lib/trackedSites.js` (B2252576/B2252577) — pure: `trackedSitesWithFiles` (the **Record-only sites** section on Home — tracked sites are left out of `listProjects()` ON PURPOSE, so their files had no door; fed by the shared projects module's `listTrackedProjects()`, filter untouched) and `rowFileProblem` ("No file is attached" on a row with no `sfile`). Home's rows wait for the first full read (nothing may be inserted above a row after it paints — a press aimed at it would land on a heading); an Open that does not leave the Library says so and records `library-open-no-response`. Guards: the repo-root `test/` suite **libraryOpenAndTracked**; live: the ui-audit harness **verify-library-open-and-tracked**.
- Spreadsheet files (NEW-1): an Excel/CSV row opens in the **Spreadsheet** tab, not Review — `FileBrowser.isSheetFile` + the Shell's `openReviewInDocReview` branch + the "Open in Spreadsheet" menu label (`fileMenuItems({ sheetRow })`). The rules live in `src/workspaces/model/CLAUDE.md`.
- `lib/fileTypeTag.js` — DOC/DOCX/TXT/PDF tag on Home cards (B2084481). Home + FileBrowser re-read on the shared `libraryChanged` signal (B2084480).
- `components/FileBrowser.jsx` — the filing machinery (search + sort toolbar, badged list,
  whole-pane drop target, upload tray, needs-filing, refile/share/delete — the facet chips and
  bottom drop card were removed in B697/B699). `folderMode` swaps its left column for the real
  folder tree and filters the list by the selected folder (files place via the shared
  `resolveDrawingTarget`, superseded → 02. Archive); folder drops preserve the dropped subfolder
  structure (`matchDropPathToFolder`; unmatched → Needs filing). Cross-project browsing keeps
  the classic category tree (route-only since B700 — no in-pane "All projects" button).
- `components/FolderTree.jsx` — the per-project standard folder tree editor (B650): right-click
  → New folder / rename (inline) / move / delete with an enumerated delete-safety confirmation
  (header "＋ Category" buttons removed, B698); rows are drop targets (B699); the rail foot shows
  the honest Drive-mirror status — "Synced · N min ago" / progress / not-connected / loud error
  (B701). `embedded` mode = the unified view's left rail (selection, per-folder counts,
  publishes rows up).
- `lib/organizerRun.js` (NEW-1, 2026-11-09) — one run of the one-time organizer, pure: `runOrganizer` writes the done-marker exactly when the walk finished clean for the same account, and returns the banner state (`signIn: true` offers the app's sign-in). The banner is PLAIN WORDS only — no project name, no status code (`folders.js` `ORGANIZER_SIGNIN_EXPIRED` / `organizerFailureMessage`; technical lines go to telemetry). Every `/api/folders` call goes through the shared `apiAuth` helper under `src/shared/auth/` (fresh token; one refresh + one retry on 401) — never a bare `fetch` with a Bearer. A sign-in problem stops the walk and un-marks the account so signing in re-runs it. Guard: repo-root `test/` **apiAuthRefresh**.
- `lib/folders.js` — the folder-index store: reads/writes the tree in Supabase (`project_folders`,
  own-row RLS) and triggers the one-way Google Drive mirror via `/api/folders` (loops the server's
  20-op chunks with progress — the B662 502 fix). Also the B663 one-time organizer
  (`migrateAllProjects`/`migrateProjectFiles`): seeds every existing project + moves pre-tree
  Drive files into their tree folders; auto-runs once per account from `Library.jsx` (banner).

**Data layer:** file browsing imports `reviewStore` / `autofiling` / `fileIndex` from
`/src/workspaces/doc-review/lib/` cross-workspace. The **folder tree (B650)** adds its own index:
the `project_folders` table (SQL under `/src/workspaces/doc-review/db/`), the shared template +
tree logic in `/src/shared/folders/`, and the server-side Drive mirror at `/functions/api/folders.js`
(reconcile executor under `/server/storage/`). Root rules in `/CLAUDE.md`.

<!-- Keep this pointer current: if you rename/move/delete a key file in this folder, update the
     lines above in the same commit. The doc-pointer-audit check fails CI on a stale reference. -->
- **Drive sync status belongs to ITS project (B2540739):** `FolderTree` stays mounted across a project switch, so a mirror run goes through `lib/driveSyncRun.js` `runDriveSync` — tagged with its project, its progress / verdict reach the screen only while that project is shown (`shownProjectRef`), and a project change clears the pending sync timer. Never write `setDrive` from a sync callback directly. Guard: repo-root `test/` **libraryDriveSyncSwitch**.
- **The Drive footer's dead-sign-in state (NEW-1, 2026-11-10):** `runDriveSync` reads `authExpired` FIRST — a dead sign-in is a red footer "Your sign-in expired — sign in again to sync." with a **Sign in** action (`DriveBadge` `onSignIn` ← `Library.jsx` `onOpenAuth`, `data-testid="library-drive-signin"`), never "Google Drive isn't connected" (the `skipped` flag signed-out results also carry) and never the server's string. `FolderTree.askDelete` likewise treats it as a failed check, not "Drive is off" (a folder is never called empty without being looked at). Guard: repo-root `test/` **apiAuthSignInWording**.
