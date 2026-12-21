# `src/shared/` — cross-workspace modules (folder pointer)
- **`schedule/engine/*` (audit batch J1, 2026-11-23) — the Schedule's rules engine, one copy.** Dates, predecessors, cascade, merge, owners, health, task-tree moves, load normalisation (`loadDocument`). The Schedule page's own modules (`src/workspaces/scheduler/page/*`, audit batch J3) import these by name; the repo-root build-sequence-page script bundles them into the committed Schedule page bundle that its HTML loads, and `engine/pageEntry.js` still publishes the engine's names (and `NOW` etc. as live accessors) as globals for the ui-audit harnesses. Edit a module, run `npm run build:sequence-page`; CI (`--check`) and the repo-root sequencePageBundle test fail on a stale bundle. Tests import the same modules through the repo-root test helper schedulerEngine. The four old paste-in copies, their sync scripts and the old ui-audit scheduler-engine mirror are deleted. **`msProjectXml.js` is the Microsoft Project (.xml, MSPDI) export** (Schedule ▸ Export ▸ Microsoft Project, desktop and phone): link lags are SOLVED so Project's re-schedule lands on Planyr's dates (its header says why); guards: the repo-root `test/` suite **msProjectExport**, and the date proof, the ui-audit harness **verify-msproject-roundtrip** (MPXJ's Project scheduler, needs Java) — run it after any change there.

Code used by more than one workspace. Keep edits here small and additive — a change ripples
into every consumer. Root rules in `/CLAUDE.md`; deep detail in `/docs/REFERENCE.md`.

**Subfolders**
- `supabase/` — the ONE Supabase client (`client.js`, imports only supabase-js; Food reaches it through its own thin re-export, never through site-planner) and `teams.js`. `geocode.js` (one level up) is the shared address geocoder. The old `site-planner/lib/{supabase,teams,geocode}.js` paths are one-line re-exports.
- `markup/` — the ONE shared markup/measure/selection engine. `tools.matrix.js` is the
  machine-checkable spec (**never edit it to make a test green** — fix the code). Pure modules:
  `geometry.js`, `markupModel.js`, `measure.js`, `hitTest.js`, `propertySchema.js`, `selection.js`,
  `markupStyle.js` (per-object style + kind-keyed fallback, shared by renderer + draft preview, B736);
  `textWrap.js` (callout text wrap + box-fit measurement — greedy word-wrap, force-break on an
  unbroken long word, `calloutBoxMetrics` sizes the box to the longest actual line; heuristic +
  real-`<canvas>` measurers, B909); renderers `MarkupRenderer.jsx`, `PropertyPanel.jsx`,
  `SelectionChrome.jsx`.
- `coordinates/` — the shared coordinate spine. `index.js` is the original hardcoded EPSG:2278 projection — **leave it alone, and never reach for it from new code**; `statePlaneCore.js` is the LEAN half (zones, the three projections, units, the point resolver, the site-local frame — **no county table**; point-only callers such as `overlayPlacement.js` and the site-planner's proximity screen import it so the 2,600-name table stays off the Site route's boot path) and `statePlane.js` the full county-first resolver on top of it (re-exports the core). Together they are the multi-zone engine: **every NAD83 SPCS zone in all 50 states (122)**, constants generated from EPSG into `statePlaneZones.js` + `statePlaneCounties.js` by `scripts/gen-state-plane-zones.py` (dev-time pyproj; **never hand-edit the data, never type a constant from memory**). Three projections — Lambert (the original code, untouched), Transverse Mercator (Karney n⁶) and Hotine Oblique Mercator A (Alaska zone 1) — each zone in its own legislated unit (`unit`; `unitInUsFt` rescales). `resolveZone({state, county, lat, lon})`: Alaska by meridian band, Hawaii by island, county-first from each zone's EPSG county list, single-zone states from the state alone, a flagged-coarse point fallback last; **never Texas by default** — no zone is `null` (or, for overlay placement and screening distances, an explicit site-local frame, `zone.local`). It reproduces `index.js` **bit-for-bit** for Texas South Central (the statePlane suite asserts it with `Object.is`); every county sits in the zone its STATE'S STATUTE assigns (owner rule 2026-10-29 — Montgomery TX is Texas Central, no legacy exceptions) and a `decided` assignment (Broomfield is the model) is allowed only where the statute is genuinely silent, with a `decisionNote` naming the gap (repo-root `test/` suite **statePlaneStatute**). A bare lat/lon resolves by the COUNTY the point is in first (the site-planner workspace's point-zone locator module, installed into `statePlaneCore.js` by that workspace's county-polygons loader once the polygons are resident) and only then by the coarse boxes. The statute cross-check is CLOSED (audit §10, B2494337): Texas and Kentucky verified here, the other 33 states by the owner's reading of the statutes; the statute-over-EPSG rows live in `scripts/gen-state-plane-zones.py` `STATUTE_OVERRIDES` (Lanier GA, Pulaski AR) and California's statutory Zone-6 offshore islands in `statePlaneCore.js` `CA_ISLAND_ZONE6`. Guard: **statePlaneStatuteCrossCheck**. Full account, per-state rules, decided assignments and the consumer audit: `docs/incidents/STATE-PLANE-AUDIT.md`. Guards: repo-root `test/` **statePlaneAllZones** (PROJ goldens for every zone, all 3,144 counties), **statePlane**, **proximityZone**. `scaleFactor.js` (NEW-4) reports the grid × elevation combined factor and detects a ground-coordinate survey; it deliberately never APPLIES the factor. **`statePlaneInput.js` (B2528672) is the ONE door for a grid coordinate a person typed or a file supplied: `gridInputToLatLon(zone, xy, unit)` has no default unit (AL/MO/HI/AK grids are METRES but their plats are usually US survey feet), `gridUnitFromPrj` reads a declared unit, `detectGridUnit` decides by position or asks with US survey feet preselected. No path uses it yet (audit §11 found none); guard: the repo-root `test/` suite **stateplaneInputUnit** fails if any other `src/` file calls `zoneToProject`/`gridToProject`.**
  **⛔ B290241/B290242 — `statePlane.js`'s FIRST production consumer is `deedAlign.gridConvergenceDeg`,
  and two things it learned the hard way.** (a) **A CONVERGENCE OR A DISTANCE MUST COME FROM THE
  SITE'S OWN ZONE** — γ = n·(λ − λ₀) is a function of the cone constant and central meridian, the two
  things that change when you leave the zone, so asking `index.js` (hardcoded EPSG:2278) for a
  Colorado bearing answered **−2.885°** where Colorado North answers **+0.378°**: 75 ft of deed drift
  across a 1,320 ft run, announced in a toast as a confident number. (b) **`slugCounty` STRIPS THE
  `co_` ROUTING PREFIX** — a plan persists `co_denver`, not `denver`, and without the strip
  `zoneForCounty` matched nothing and `resolveZone` fell through to the coarse point envelope, which
  this file's own comment says cannot separate the interleaved Front Range counties (Denver resolved
  to NORTH). Keep it in step with the Colorado regions module's slug (site-planner `lib/`). `resolveZone` returns an honest **null**
  outside every modelled zone and callers must refuse rather than rotate — 0 is a real answer here
  ("on the central meridian"), so it may never double as a sentinel. **Still unconsumed and worth
  knowing before you cite them as working:** `scaleFactor.js` (B290250) and, outside the deed path,
  the multi-zone engine — (B290247 is CLOSED: the proximity screen now measures on the site's own zone — B2478960.)
- `files/` — `fileDrag.js` (B2258464/B2258465) is THE file-drag tracker: armed once at app boot, it cancels the browser's default for any Files `dragover`/`drop` (so a dropped file is never opened/downloaded anywhere) and owns "is a file being dragged over the window" for every drop overlay (`useFileDragActive(visible)`; cleared by leave-window/drop/dragend/Esc/blur/mouse/pointer/hashchange/watchdog). Never add a per-pane enter/leave depth counter, and gate a window-level drop handler on the ACTIVE workspace, not just a mode (hidden workspaces stay mounted). Guard: repo-root `test/` **fileDragGuard**; ui-audit **verify-file-drag-overlays**. `chunkedUpload.js` (any-size chunked Drive upload via /api/uploads/* — pure chunk
  math + the retry/resume loop, B409 rework) + `uploadQueue.js` (the upload-tray queue model).
  `middleTruncate.js` — split a label into head + a PINNED tail, so a list of names that differ only
  at the end ("… - p1" … "- p32") stays readable when it doesn't fit; plain CSS ellipsis cuts exactly
  the distinguishing part. Rendered by `ui/MiddleTruncate.jsx` (flexbox, not measurement — correct at
  any width, through a rail drag or a zoom, with no measure/re-render loop).
  Pure PDF/sheet parsers: `titleBlockParse.js`, `sheetMeta.js`, `sheetTitleSet.js`
  (set-aware sheet-title refinement — cross-page boilerplate + known-project demotion, B659),
  `sheetGroups.js`, `sheetNotes.js`, `detailRefs.js`, `matchProject.js`, `sheetScale.js`,
  `matchLineFit.js`, `ocrMatchLines.js`. The B340 auto-assembly CV engines (pure; the browser extraction seam is
  dormant, verified live): `scaleBarRead.js` (graphic scale-bar → ft/unit), `edgeGeomMatch.js`
  (vector match-line edge fit), `legendUnion.js` (union sheet legends into the composite key).
  The **deed-import readers** that feed the Site Planner metes-and-bounds plotter: `docxText.js`
  (.docx + the `readDeedFile` dispatcher), `docText.js` (legacy binary .doc, OLE/CFB), and
  `pdfText.js` (PDF embedded text layer, lazily loaded). `docStructure.js` reads the SAME legacy .doc WITH its formatting
  (headings, bold/italic/underline, lists, tables) for the Review editor, on top of `docText.js`'s container + piece-table
  reader (`readWordFile`/`decodePieces`). `deedTextReflow.js` is the shared
  wrapped-line-rejoin pdfText.js and `deedOcr.js` both use.
  **⛔ B768160 — a SCANNED deed PDF (no text layer) is now handled too, via OCR, not just refused.**
  `pdfText.js`'s "looks scanned" error carries a `.scanned` marker; the Site Planner workspace's
  `readDeeds` routes that case to `deedOcr.js` (a lazy-loaded Tesseract engine — never a static
  import, so it and its canvas-render sibling `pdfRaster.js` (a SEPARATE setup from `pdfText.js`'s
  text-only one) never ride the boot bundle). `deedOcr.js` never plots from OCR output directly —
  it PRE-FILLS the same editable paste box, with low-confidence tokens highlighted
  (`ocrConfidence.js` + the workspace's own paste-box component) and a targeted repair pass
  (`deedOcrRepair.js`, pure/Node-tested — THENCE/COMMENCING/BEGINNING fuzzy correction, DMS
  punctuation, quadrant-glyph and doubled-degree-sign fixes, a lost-decimal-point distance flag).
  The closure error every deed path already computes is the SAFETY NET: when a plotted OCR'd
  traverse doesn't close, `ocrConfidence.culpritCalls` names the specific course(s) most likely at
  fault instead of just drawing a wrong polygon. **AUDIT-FIRST finding, worth knowing before
  touching the site-planner workspace's metes-and-bounds parser:** the real construct set a
  recorded deed exercises (curves with a chord bearing + radius/central-angle/arc, "passing at …
  for a total distance of", a parenthetical offset note, a monument "bears" tie call, SAVE AND
  EXCEPT, a numbered "following N courses" sub-list) was already handled correctly by the SAME
  parser every non-OCR path uses — proven against a construct-coverage fixture in the repo-root
  `test/` suite. What was genuinely missing was a wrapped-line REFLOW step for OCR text (a course
  that word-wraps across several printed lines splits into unparseable fragments unless rejoined
  first — `pdfText.js` already solved this for a text-layer PDF; `deedOcr.js` needed the same fix,
  now shared via `deedTextReflow.js`). Measured recognition (a synthetic degraded-scan fixture
  driven end to end in headless Chromium via the repo-root `ui-audit/` harness): 100% bearing
  recovery / 0.6 ft misclosure at a realistic photocopy-scan degradation level; a harsher stress
  level drops per-character accuracy sharply but the CLOSURE CHECK catches it loudly (900+ ft
  misclosure) rather than silently plotting a wrong boundary — which is the whole point of never
  auto-plotting OCR output.
- **`ui/controls.jsx` `Dialog` (audit I4) — the ONE modal shell:** portaled, Escape closes and stops, Tab trapped, focus restored, and the backdrop closes only when the press AND release land on it (owner constraint #54). Pure rules `dialogBackdropShouldClose` / `dialogTabTarget` in the same file (a separate module would become a Site-route chunk). First user: the planner's Set-location dialog; other hand-rolled dialogs migrate onto it as they are touched. Guard: repo-root `test/` **dialogRules**.
- **`ui/Toast.jsx` — ONE app-level toast host (audit I6).** The shell mounts `AppToastHost` once; any workspace raises a notice with `useToast().show({ text, action?, dedupeKey?, testId?, onClose?, ttlMs? })` instead of mounting its own floating box (Library's delete-undo uses it through `useUndoToast`). The per-surface `useToasts` + `ToastHost` stay for the planner's own stack. Guard: repo-root `test/` **appToastStore**.
- **⛔ `ui/AppHeader.jsx` + `ui/ProjectBreadcrumb.jsx` — NAVIGATION WINS, and it is the ROW-1 ZONE
  FLEXES that decide it (NEW-2). Read this before changing any of the three.** The owner could not
  switch plans on a laptop: *"the unincorporated / city of Houston / ETJ / Harris County chip is too
  big and it covers it."* He reproduced it — the pill overlapped the plan chip's box by a sliver,
  and `elementFromPoint` along the chip's right edge returned THE PILL'S TEXT SPAN for the last
  stretch of it, **the ▾ caret included**. **NOT a z-index or overlay problem** (the pill is
  `position: static`, `z-index: auto`): plain flex overflow. The cause was `left: flex 1 | centre:
  0 1 auto (max 40%) | right: flex 1` — basis-0 side zones take an EQUAL SHARE regardless of what
  they hold, so navigation was handed less than the breadcrumb needed while the pill sat under its
  cap and never shrank, and the centre's `overflow: hidden` clipped nothing because the pill was not
  over-wide *for its zone*. The rule is now one-directional: **LEFT `0 1 auto` (max 60%)** takes the
  width it needs and shrinks only after the centre has collapsed · **CENTRE `1 1 0%`** takes what is
  LEFT OVER, so its width never depends on its own content · **RIGHT `0 0 auto`** (the account
  controls were never the contended pair). **The stated cost: the badge is centred in the space that
  remains, not in the window.** `CRUMB_MIN_W` is the ONE floor both crumbs read — the site-planner's
  plan chip imports it, because two floors that can drift is how one of the pair becomes squeezable
  again — and the crumb ROW is shrinkable (`0 1 auto`): while it was `flex: none` the zone's
  `overflow: hidden` clipped the last crumb's caret off, the same lost click by another route. The
  phone layout is untouched (the row scrolls sideways there).
  **⛔ B384064 AMENDS THAT STATED COST — "the badge is centred in the space that remains, not in the
  window" WAS the behaviour and is no longer.** The owner: *"now the jurisdiction is not centered"* —
  measured on Clay & Porter at 1600 px, the chip's centre sat 94 px right of the window's, PERFECTLY
  centred inside a slot that was itself off-centre. **Not a regression from the label change (B367296):
  a leftover-space slot has always positioned the chip relative to the side groups, so the chip's
  position has always depended on the project and plan names — proven by measurement, the offset moves
  156.7 px with the BREADCRUMB and 0.0 px with the LABEL.** The centre slot is now taken OUT OF FLOW
  (`left: 50%` + `translateX(-50%)` in a `position: relative` row) — deliberately NOT by giving the two
  side groups an equal flex-basis, which is the exact rule B371361 removed. Its width is MEASURED
  (`ui/headerCenterFit.js`: `rowW − 2 × (max(leftW, rightW) + gap)`, read in a LAYOUT effect off a
  `ResizeObserver`), because out of flow nothing else stops it running back over the plan chip. **Three
  verdicts, never two:** `centered` · `tight` (a wide breadcrumb in a narrow window — back in flow,
  off-centre but readable, which beats a sliver) · `unmeasured` (LOUD-FAILURE, kept DISTINCT so a header
  that stopped measuring cannot hide behind a plausible-looking `tight`); `data-center-mode` publishes
  which is live. The in-flow slack is held by an inert spacer — a growing right zone would measure the
  whole remainder and poison its own bound. Guards: the repo-root `test/` suites
  **headerNavPriority** (source guards on all three flexes + the shared floor) and **headerCenterSlot**
  (the pure bound + all three verdicts + source guards), and the ui-audit harnesses
  **verify-header-center** (the {shortest, longest} label × {shortest, longest} breadcrumb matrix at
  four widths, mutation-proven — 41 of 86 checks red pre-fix) and **verify-header-nav-clickable** — a real `elementFromPoint` sweep of every point of each
  chip's box at 1024/1280/1440/1600, mutation-proven (201/201 points lost pre-fix at 1280 AND 1440).
  ⚠ A CENTRE-ONLY hit test passes on this defect; so does a short jurisdiction string at any width.
- **⛔ `keyboard/keyScope.js` — WHICH SURFACE OWNS THE KEYBOARD, and the correction B3297 made to it.**
  Read its header first; it holds the eight-arm measurement that produced the rule. The one thing to know
  before touching it: **a guard may only refuse a key the focused control can actually use.** A `<select>`
  is a `PICKER`, not a text field, and a range input is a `SLIDER` — neither does anything with Delete or
  Backspace, and both used to swallow them, which is how the owner ended up unable to delete a selected
  area measurement while its inspector was open. What each control consumes is declared in the planner's
  its key-contract module (`CONTROL_CONSUMES`, in the site-planner workspace's `lib/`), and everything not on that short list passes; B746/V258's
  undo-on-a-slider carve-out falls out of the rule rather than being a special case. **`TEXT_ENTRY_TAGS`
  is the one scope that keeps the whole keyboard and must stay that way** — it is the guard B464048 built
  to stop a Backspace destroying a building, and the ui-audit harness **verify-delete-key-scope** re-proves that defect dead
  on every run. The `FIELD` LATCH is likewise narrowed: `data-field-group` marks every value row, so a row
  whose only control is a slider or a dropdown is NOT a typing row.
  `isTextControl` (same file) is also the ONE predicate the app shell's global "?" Keyboard Shortcuts
  listener asks before opening — see the next bullet.
- **`keyboard/shortcutsData.js` + `platform.js` + `shortcutsPageBus.js` — the Keyboard Shortcuts page
  (NEW-1, 2026-09-12), rendered by the app shell's own lazy-loaded ShortcutsPage component.**
  `shortcutsData.js` is the ONE list that page reads: its Site section is DERIVED from the site-planner
  workspace's own key-contract module's `KEY_CONTRACT` (so it cannot drift from what that workspace's
  handler does); every other section's items carry an `evidence: [{file, pattern}]` pointer that the
  repo-root `test/` suite's shortcuts-page test re-checks against the real source on every run. Adding,
  changing or removing a shortcut anywhere in the app should update the matching entry here in the SAME
  commit — the guard catches drift/removal, not a silent addition. `platform.js` is the one
  Mac-vs-everyone-else chord formatter (`formatCombo`); `shortcutsPageBus.js` is the tiny open/close
  signal the "?" listener and the Help menu's "Keyboard shortcuts" row both call, so neither the page
  nor its callers need a prop threaded through every workspace.
- `theme/palette.js` — JS mirror of the CSS theme tokens (keep in sync; SVG/canvas can't use
  `var()`). `ui/statusTokens.js` — the single project-status palette source. `ui/controls.jsx` —
  shared control primitives (Button/ToggleChip/IconButton/Field/Section/MenuItem) + the one
  radius/padding/type scale; token-driven, an `accent` prop keeps each module's hue (B657-5B).
  `ui/Chip.jsx` + `ui/RowInfo.jsx` (NEW-COMPS-CARD, moved from site-planner/components/ — every
  consumer already spanned workspaces) — the small bordered status-chip primitive (tone
  amber/neutral, optional ⓘ popover) used by the Yield panel, Pond inspector and the Dashboard's
  Comps card.
  `ui/ColorField.jsx` + pure `ui/colorRecents.js` — the color control: a current-colour CHIP that
  opens a compact picker popover (palette grid → divider → RECENTLY USED, hidden when empty →
  a quiet "Custom…" row that opens the native OS wheel, the only way to reach an off-palette
  colour). The recents list is ONE shared, persisted MRU across every picker, and records exactly
  ONE entry per picking SESSION (`notePick`/`commitPick`) — the live wheel fires per shade, so
  recording each one used to fill the row with intermediates.
  **`ui/NativeColorInput.jsx` + pure `ui/screenColor.js` / `ui/colorSpace.js` (B2671419, 2026-12-18) — THE one
  `<input type="color">`, and a colour picked off the SCREEN lands on the colour really drawn there.** Chrome's
  eyedropper copies the screen's raw pixel (no colour management), which drifts from the page's colour on any screen
  that is not plain sRGB (Michael's overlay green 125,149,94 came back 131,148,98). The host registers what is on
  screen (`setScreenColorSource`; the planner: each drawn overlay's flat colours via the site-planner workspace's overlay-palette module
  + chosen fills) and a pick within `SNAP_LIMIT` (ΔE 3) of one, or of its wide-colour form, stores that colour; anything
  further is kept as picked; an unchanged value is never rewritten. Never add a raw colour input (repo-root `test/`
  **nativeColorInput**; e2e **screen-color-snap**).
  `ui/listboxNav.js` (pure rules) + `useListboxNav` in `ui/controls.jsx` (B2499520 — defined IN controls.jsx on purpose: a separate module shared by Site + Food becomes a new Site-route chunk and fails the allowlist) — **THE one behaviour of every typeahead suggestion list** (map address search, comp party names, Food restaurant search): Down enters at row 1 / Up at the last, both wrap, Enter commits a highlighted row, Escape closes, scroll-into-view, hover and keyboard share ONE highlight, `aria-activedescendant`. The highlight is a SOLID `--accent` fill + `--on-accent` ink (`listboxRowStyle`) — never a surface token on a surface (the owner's "I can't see it": white on white). A new suggestion list uses the hook; it never rolls its own arrows or highlight (repo-root `test/` **listboxNav**; e2e **address-suggest-keyboard**, red on the old highlight). Suggestions belong only where they obviously belong (addresses, contact info) — never on unique-value fields.
  `ui/menuBin.jsx` (NEW-1, 2026-11-04) — the shared skeleton of a switcher-with-a-bin dropdown: `MenuScroll` (THE one scrolling element, `minHeight: 0`), `MenuFooter` (never pushed out), `BinBackRow` ("‹ Back"); the project switcher AND the Site Planner plan menu (the Site Planner's PlanMenu component) both use it — a third dropdown of that shape uses it too, never a third copy. `ui/AnchoredMenu.jsx` — the portal-to-body clamped flyout (placement math is pure, unit-tested
  `ui/anchoredMenuPlacement.js` — `placeMenu`, which hides rather than corner-pins a
  zero-sized/`display:none` anchor, B734). `ui/FloatingPanel.jsx` +
  `ui/PanelChrome.jsx` + pure `ui/floatingPanel.js` — the NEW-1 poppable-panel primitive (a
  left-rail panel detached into a draggable card over the map; clamp/persist/pan-isolation math
  is pure + unit-tested, host wiring lives in the Site Planner workspace).
- `gis/` also holds the two newest cross-workspace pieces, both pure and both worth reading before you
  touch a county or the flood layer. **County ROUTING KEYS (B298403): normalise at the MAP, never at the
  call site.** Two production plans stored `"Harris"`; every `MAP[county]` lookup missed them and, because
  a missing key is `undefined` and every call site has a `|| fallback`, rendered a confident WRONG answer.
  So the county-keyed config maps are wrapped rather than each reader patched — patching readers one at a
  time is HOW the class existed. **⛔ Not the same vocabulary as `floodGroup.countyKey`**, which slugs a
  DISPLAY NAME to letters-only and would turn `co_larimer` into `colarimer`; here whitespace is REMOVED
  (the underscore is a state prefix), so `"Fort Bend"` → `fortbend`.
  **BAKED FEMA FLOOD TILES (B298400–B298402): the model, the drop rule, the tiles-vs-live decision, and the
  NFHL vintage stamp.** ⛔ THE LINE THAT MUST NOT MOVE: **a tile is a PICTURE, never a NUMBER** — tiles are
  generalised, so parcel-scale authority stays with the live FEMA query and the mitigation math never reads
  a tile. The fallback is a property of the pure decision function (every unavailable path answers `live`,
  with a reason), and the ABSENCE RULE differs by source: on tiles "no polygon" means *outside the mapped
  floodplain*, on the live layer it means *no effective flood map here* — opposite risk positions, decided
  in one place. Renderers live in the site-planner workspace; nothing here imports Leaflet.
- `folders/` — the canonical per-project folder tree (B650): `folderTemplate.js` (the one default
  12-category template) + `folderTree.js` (pure flatten / treeify / validate / seed-row builder).
  Shared by the Library editor + the server Drive-mirror; the server-side reconcile executor lives
  under `/server/storage/` and the mirror route under `/functions/api/`.
- `thoroughfare/` — the Thoroughfare-Plan data spine (B720–B721): `classification.js` (canonical
  road-class enum + `normalizeClassification` / `normalizeStatus`), `ingestTransform.js` (pure
  ArcGIS-feature → `thoroughfare_segments` row: crosswalk + Chapter-42 width resolution + WGS84 /
  EPSG:2278 EWKT geometry, reusing `../coordinates`), and `houston.js` (the City of Houston MTFP
  jurisdiction config — endpoint, field map, crosswalk, §42-122 ROW standards). Shared by the DB
  CHECK, ingestion (B721/B722; the runnable adapter lives under `server/ingest/`), the overlay
  legend (B723), and parcel analysis (B724). The Postgres schema lives under the site-planner
  workspace's `db/` folder.
- `storage/` — the device-storage tier (B1427–B1429), governed by /CLAUDE.md → **TIER-BY-REBUILDABILITY**.
  `storageCensus.js` is the per-TIER, per-CLASS census — localStorage bytes + `navigator.storage.estimate`,
  a key→class registry where **every class declares a rehydration source**, and tier-labelled telemetry
  facts. **⛔ The two tiers are NEVER summed** (~5 MB hard cap vs a gigabyte quota; conflating them is what
  mis-diagnosed the crisis). `storageReclaim.js` acts on those declarations and nothing else — it refuses
  the whole pass if a class claims to be reclaimable with no way back, so a reference image with no cloud
  copy survives any pressure (B474). `originStore.js` is a dependency-free IndexedDB accessor.
  **The StoragePanel component (the "Storage on this device" screen) is DELETED** — NEW-1 (2026-11-04, owner decision: retire) removed
  its one door (the Site planner plan menu's row), then the file and the perfRecorder guard that kept it. The "that felt slow"
  recordings have no screen; `telemetry/perfCaptureStore.js` is KEPT, bounded to three by its own writer, because the ui-audit
  harnesses verify-help-report-control / verify-perf-recorder / verify-capture-pipe read the full capture from it (its header
  names them) — remove it only together with a replacement source for those. Nothing in `src/` but the recorder imports it
  (repo-root `test/` **planMenuChrome**). The panel was never mountable from `AuthPanel` or the header gear: those land in the entry chunk every route downloads, and even a
  lazy stub there cost +0.8 KB on all four routes and breached the Notes route's ceiling in CI. **⛔ Nothing here may import a workspace module** — this is chrome on every
  route, so a module shared with the planner's boot path gets hoisted into a chunk every route downloads
  (measured: importing `gisCache` put 11.3 KB on a plain Site load and breached three bundle budgets).
  That is why the cache is cleared by NAMESPACE and told about it through a window event.
- `viewport/` — the ONE pan/zoom model both canvases drive. `viewportTransform.js` is the math
  (`worldToScreen`/`screenToWorld`/`zoomAround`/`pinchZoom`/`fitView`) — leave its semantics alone,
  the Site Planner and Markup both depend on them meaning the same thing.
  **`viewAnchor.js` (B1449) is the ANCHORED RENDER, and it is the generalisation of B1440's pan
  increment to a zoom.** Geometry is emitted at a HELD view and one group transform —
  `translate(tx ty) scale(k)`, `k = view.ppf / anchor.ppf` — carries it to where the live view wants
  it, so a gesture writes one attribute instead of re-emitting ~1,200 host elements. Three things to
  know before touching it: **(a)** the composition is EXACT and that is a proof, not a pixel diff
  (`anchoredEqualsDirect`, plus the repo-root `test/` suite **viewAnchor**); **(b)** at `k === 1` it emits B1440's
  byte-identical bare `translate` — the pan path is unchanged BY CONSTRUCTION and must stay so;
  **(c)** `ANCHOR_MAX_K` bounds how far the picture may scale before the caller re-bakes, because
  mid-gesture the strokes and type are the anchor's, scaled (the trade the owner accepted).
  `wheelZoomFactor` is the proportional wheel→zoom factor that replaced a sign-only `deltaY < 0 ?
  1.12 : 1/1.12` — a real mouse detent is preserved to the bit, a trackpad becomes continuous.
  **⛔ Its correctness is INVISIBLE AT REST** (`renderView.ppf === view.ppf` there), so the guard is the
  ui-audit gate **verify-midgesture-zoom** — `npm run perf:midzoom`, which fails unless the clean
  run is green AND both deliberate mutants go red.
- **`telemetry/` — error + performance reporting, and two rules worth knowing before you touch it.
  ⛔ FIRST: AUTOMATED RUNS DO NOT WRITE TO PRODUCTION (B270912).** `networkReportSuppression(win)` gates
  the NETWORK write only — the `_recent` ring, `pfTelemetry.recent()` and the IndexedDB capture store all
  still work under test, because several harnesses assert against exactly those. **The detector is
  `navigator.webdriver`, NOT `__PLANYR_E2E`**, and that is measured rather than stylistic: `docs/perf/PERF-PLAN-SWITCH.md`
  §1's "every performance harness sets it" is true of the ui-audit perf harnesses and **false of the e2e
  suite — 62 of 81 specs never set it**, including the top producer of three of the five loudest sources,
  so a flag-only gate would have silenced 19 specs and left every top row untouched. The flag is a second
  door; the gate FAILS OPEN (never silence a real user over a throwing property read). **⛔ The opt-in
  `__PLANYR_TELEMETRY_NETWORK` is not optional plumbing** — `verify-capture-pipe`, including the anti-rot
  arms that prove a BROKEN delivery is loud, runs under automation and would be disabled by its own fix;
  its five arms now guard both directions and are mutation-proven in both. A suppressed send is counted
  APART from an undelivered one (`delivery().suppressed`, `pfRec.state().suppressed`) and the owner's
  button has its own `local` state — an automated run must never claim the server is unreachable.
  **⛔ SECOND: THE SINK REPORTS ITS OWN OUTCOME (B265536); it used to swallow every write failure**, which made
  the recorder able to fail in total silence and made the owner's "that felt slow just now" button
  show ✓ for rows that never left the machine. `clientErrors.sink` returns `{ok, error, attempts}`,
  keeps `lastSend`/`delivery` on `window.pfTelemetry`, retries **once** (one, not a queue), never
  throws into the app, and **never reports its own failure through itself** — that is a loop over a
  broken pipe. `perfRecorderHandle` splits TAKEN from DELIVERED: `requestPerfCapture` answers the
  first, `perfCaptureDelivery` the second, and the button's ✓ waits for the second. `perfCapture.js`
  owns the privacy ALLOWLIST (never a denylist) and the encoder — whose frame floor is a LADDER, not
  a wall (B265541: on a real stall nearly every frame also costs an `fx` pair, and the old wall threw
  the whole episode away on exactly the captures worth having). Proof + what is still unproven:
  **⛔ NEW-2 (B1317824 ×2): a capture the one row had to trim travels as the main row plus CONTINUATION rows** (`perfCapture.encodeSupplements` — frames in chronological chunks, the whole counter curve, the shed tasks; `suppRows` on the main row says it continues; if even three frame rows cannot hold the track the window is centred on the WORST frame, never the tail). The recorder reports delivered only when EVERY row was, and `perfcap` rows have their own rate budget in `clientErrors.js`. Guard: the repo-root `test/` suite **captureSupplements**. Re-ordering what sheds first was tried three times and recurred each time — the row cannot hold a real stall at any order.
  `/docs/perf/CAPTURE-PIPE.md`; the layer-arm standing note: `/docs/perf/PERF-LAYERS.md`. Guards: the repo-root
  `test/` suites **capturePipe**, **perfRecorder**, **perfInstrument**, **clientErrors**, plus the
  ui-audit harness **verify-capture-pipe** (`npm run perf:capturepipe`), whose `rejected` arm is the
  anti-rot one — before B265536 it was un-failable.
  **⛔ THIRD: THE TABLE HAS RETENTION NOW, AND ITS RUN LOG IS NOT OPTIONAL DECORATION (B270913).**
  `client_errors_retention.sql` is the applied policy — **90 days** for an ordinary row, **365 days**
  for a perf capture whose `kind` is `"manual"` (the owner pressing "that felt slow just now" is the
  rarest and highest-value row in the table). Both numbers are chosen so the policy **deletes nothing
  today**: 0 of ~5,300 rows are older than 90 days. Which is exactly the trap — a job that silently
  never runs looks identical to one that correctly had nothing to delete, for months. So every run
  writes a row to `public.client_errors_retention_runs` **including a run that deleted nothing** (a
  0/0 row is an EMPTY report; no row at all is an ABSENT one), and
  `public.client_errors_retention_status` names which you have: `never-run` · `stale` · `ok`. **Do
  not "simplify" the insert behind an `if deleted > 0`** — that single change re-creates the entire
  failure mode. Two things to know if you touch the predicate: the manual classifier reads the
  encoder's literal output (`"kind":"manual"` in a `source='event:perfcap'` message) by REGEX rather
  than a `::jsonb` cast, because a cast raises and one malformed row would abort the whole nightly
  delete; and `prune_client_errors` is SECURITY **INVOKER** with EXECUTE revoked from
  `public`/`anon`/`authenticated`, because a definer-rights delete function is a hole. Guard: the
  repo-root `test/` suite **clientErrorsRetention**, which runs the SHIPPED `.sql` files verbatim
  against a real Postgres (PGlite, devDependency only) and mutation-checks both clauses.
  **⛔ AND THE FOLLOW-UP READER (B369536): `client_errors_retention_check.sql` is `select`-ONLY, and
  that is load-bearing.** V84560 proved the job FIRES (three unattended runs, all 0/0); nothing has
  yet proved the DELETE matches anything, because the first row is not eligible until **2026-09-18**.
  Until then "the delete works" and "the delete matches nothing" still read identically — the same
  indistinguishability one layer in. The reader answers it in one paste, and its sharpest column is
  `ordinary_missed`: any ordinary row older than 90 days **at the moment the last run ran** that is
  still here means the job fires and deletes nothing. **⛔ NEVER call `prune_client_errors()` by hand
  to "check on it"** — a hand-run writes a byte-identical row, manufacturing the very evidence the
  check is waiting for; that is why the reader contains no mutating statement and why an off-schedule
  deletion can never raise its verdict above `WAIT`. Guard: **clientErrorsRetentionCheck**, which
  produces all five verdicts from a seeded database and mutation-proves the FAIL one.
- **`prefs/` + `ui/InterfaceSettings.jsx` — SETTINGS THAT ARE ABOUT THE APP, NOT ABOUT A DRAWING
  (NEW-1/NEW-4).** `prefs/smoothZoom.js` owns the smooth-zoom preference: one key
  (`planarfit:smoothZoom` — the prefix stays, renaming it would silently reset the setting for
  anyone who turned it off), one default (ON), one writer, and a subscription that fires for a
  same-tab change AND for another tab on the device. It is a module rather than a prop **because
  the control lives outside the planner** (in the Settings modal the Shell mounts, and in the
  signed-out header gear) while the behaviour lives inside it — the planner subscribes and keeps
  the half only it can do, `disarmViewAnchor()` on turn-off. `ui/InterfaceSettings.jsx` is the ONE
  Interface section both Settings homes render (display theme + smooth zoom), so the two can never
  disagree; ⛔ there must be exactly one smooth-zoom switch in the app, counted in both directions
  by the repo-root `test/` suite **smoothZoomHome**. Dependency-free and small by construction —
  this lands in the entry chunk every route downloads.
- `comps/` — Leasing Comps (B711328): a comp (land sale / building sale / lease) is its own entity,
  never a project type — optionally references a project, never requires one, and is visible on the
  map regardless. `lib/comps.js` is the pure model (the $/SF derivations, the lease NNN/gross
  basis-normalization rule — never blended into one number — and the empty-field-hide render rule);
  `lib/compsStore.js` is the Supabase CRUD (`public.comps`, team-read/owner-write RLS — narrower than
  a shared site plan on purpose); `lib/compMarkerIcon.js` is the pure map-marker spec (constraint #79: `compPinState` → one teal diamond, fill = share leased, dashed = proposed, barricade rim = under construction; `components/CompPinGlyph.jsx` is that same pin in lists/menus/the pin key);
  **Single-record view (B2347456, owner-approved layout V1, 2026-10-19):** `CompDetail` is a sectioned spec sheet built on `ui/RecordSection.jsx` (one body size; only the section header is smaller; hairlines, no gray fills); `lib/comps.js` `compRecordSections` only SORTS `compFieldRows` into Deal / Building / Parties (never a second derivation; unknown keys fall into Deal; ISO dates here only). Its Documents section lives in `sitePlans/components/SitePlansSection.jsx` and is PORTALED into the comps panel's scroll area (`docsSlotRef` → `docsSlot`) so the record scrolls as one panel. No Site dropdown and no "Recently deleted" in the record, and none on the comps LIST either (NEW-1, 2026-10-20) — a deleted site-plan FILE restores from the Site Planner's plan menu, under that project's "Recently deleted" (`sitePlans/lib/deletedSitePlanFiles.js`; same soft-delete bin, no retention change). Guards: repo-root `test/` **compRecordLayout**; ui-audit **verify-comp-record-layout**.
  `components/CompsPanel.jsx` is the lazy-loaded side panel, self-contained (fetches its own data,
  current user and team list). Anchored by a pin drop OR a real parcel selection — wired into the
  Site Planner's map finder by REUSING its existing parcel-select flow, not a second identify
  pipeline. `db/comps.sql` — applied to production; `db/comps_lease_size.sql` — adds `lease_size_sf`
  (leased area, SF) to LEASE comps (B647824), applied; without it a lease comp's $/SF rate has no
  total rent and any cross-comp average can only be an unweighted mean — `summarizeLeaseComps`
  SF-weights each NNN/gross group when every comp in it has a size, falling back to the previous
  unweighted mean, explicitly flagged, when any comp in the group is missing it (never silently
  blends the two). `db/comps_lease_free_rent.sql` — adds `lease_free_rent_months` (B832385); once
  free rent exists, a comp's derived total is FACE rent only — never an effective/net-of-abatement
  figure, which the owner hasn't asked for. `leaseTotalAnnualRent` computes it; ⛔ NEW-2 (owner
  chat, 2026-09-08) removed its own row from `compFieldRows`' comp detail list (Rate, Leased SF and
  Net effective already carry the deal) — still read directly by `CompsPanel.jsx`'s `CompForm`, the
  live "$…/yr total (face)" preview under the Rate field while entering a lease comp.
  `db/comps_party_fields.sql` — adds `comp_party_provider` /
  `comp_party_acquirer` (B832390): ONE shared axis across all three comp types (never six
  per-type columns), labeled per type by `lib/comps.js`'s `partyLabels(compType)` — lease =
  Owner/Developer + Tenant, land = Seller + Buyer, building sale = Seller + Buyer/User.
  `db/comps_lease_opex.sql` — adds `lease_opex` (B843664, "add opex as an optional input"): a
  nullable $/SF/YR OpEx figure on LEASE comps only, never required. `lib/comps.js`'s
  `opexNormalizedRate` derives a SEPARATE gross/NNN-equivalent figure from it (rate + OpEx on an
  NNN comp ≈ gross; rate − OpEx on a gross comp ≈ NNN) — never blended into the existing $/SF/yr
  column or `netEffectiveLeaseRate`, and `summarizeLeaseComps`' NNN/gross average is untouched
  pending an owner decision on whether it should ever use this basis.
  Every migration in `db/` (incl. the party-fields/free-rent ones this bullet used to flag as
  unapplied) is live on production, confirmed by column read against project `lyeqzkuiwngunutlkkmi`.
  **`db/comps_site_plan_overlay_delete_reverts_to_pin.sql` (B1114992) fixes a real schema hazard:
  `comps_site_plan_overlay_id_fkey` was `ON DELETE SET NULL`, which wrote exactly the value
  `comps_parcel_anchor_has_identity` forbids for a `site_plan` anchor, aborting any real DELETE of
  a `site_plan_overlays` row a comp was still pinned to.** Fixed at the root, not guarded around:
  a `SECURITY DEFINER` `BEFORE DELETE` trigger detaches a pinned comp to a plain `'pin'` anchor at
  its already-current lat/lon (never a stale one — kept in sync by every placement move) in the
  same statement as the delete, and the FK's action is now the default `NO ACTION` as a safety
  net. A matching `soft_delete_site_plan_overlay` RPC does the identical detach for the app's
  ordinary (soft) "Delete site plan…" path, which never fires a DELETE trigger at all. This
  **replaced** B972512-HARDENING item 5's app-level `blockedByPinnedComps` block (which refused
  the delete outright — safe, but it contradicted its own confirm-dialog copy, which had always
  promised the comp "keeps their location but loses the link back"): deleting a site plan is now
  unconditional, comps included.
  `lib/partySuggest.js` is the pure party-name suggestion logic
  (`collectPartyNames`/`matchPartyNames` — loose substring match, suggests only, never forces or
  merges near-spellings) behind `components/PartyNameField.jsx`'s accessible combobox (B832391) —
  a separate SOURCE from the map toolbar's `PlaceSearchField` (that one drives a debounced
  network geocode; this one filters an in-memory array synchronously) over the SAME list behaviour,
  `useListboxNav` (B2499520 — below). `db/test/comps_rls.test.sql` is a self-rolling-back RLS proof, run live via the
  Supabase MCP.
  **Entry (B849232/B849233, 2026-09-01) — paste-into-the-grid, drafts reserved for import.**
  `lib/compParse.js` is the pure parser behind the create surface: one pasted prose line or a
  whole tab-delimited spreadsheet block both resolve through one generic-extraction step, each
  cell carrying a `null`/`"soft"`/`"blocking"` uncertainty verdict — soft when the guess is fully
  visible in the shown value (a k/m-suffixed number), blocking when it isn't (a lease rate with no
  stated period, 12x either way) — never resolved by inference, only refused with a reason.
  `components/CompEntryGrid.jsx` is the paste-box-over-a-row-grid UI (replaces the old
  one-comp-at-a-time create form) — a portaled overlay card, not the docked 232px rail, because
  that's the panel's REAL measured width (not the ~380px the feature was scoped against) and a
  multi-column grid needs more room than either widening the shared rail constant or a
  permanently-scrolled 232px card could give it without touching the site-planner map finder's
  own layout (owned this same week by a sibling site-plan-overlay session). `emptyDraft`/
  `draftToComp`/`compToDraft` moved from `CompsPanel.jsx` into `lib/comps.js` so the grid and the
  single-comp edit form (still reachable — editing one already-saved comp, as opposed to batch
  creation) share one conversion. Row-click-highlights-map and the "＋ Location" per-row map pick
  both reuse the SAME `pendingCompAnchor` single slot the map finder already threads through
  `CompsPanel`, plus one new small `onFocusAnchor` callback prop on `<CompsPanel>` (a
  `mapRef.current.flyTo` one-liner) — deliberately the map finder's only touch for this feature.
  **⛔ B986096 — FOUR OWNER-MEASURED HARDENING ROUNDS on `CompEntryGrid.jsx`/`compParse.js`, all
  fixed; read before touching either file.** (1) Shape detection: an ambiguous multi-line paste
  defaults to ONE record (`detectPasteShape` — spreadsheet → labeled-single-record → completeness
  fraction), because "one pasted line = one row" is wrong for the dominant real shape (a lease
  abstract spans many lines). `extractUnlabeledLine` tries every detector per line rather than
  returning after the first match — first-match-wins is per FIELD, never per LINE. (2) The entry
  card is NEVER a full-viewport modal — a backdrop blocks `elementFromPoint` on the very map
  buttons its own banner tells you to click; it's a small `position:fixed` draggable card only.
  (3) Field coverage: EVERY column in `comps.sql`/`comps_lease_escalation.sql` must be reachable
  somewhere on the card — audit the form against the schema before changing either.
  **(4) ⛔ ROUND 4 (owner rule, "STOP PATCHING THE GRID — the grid is the wrong container"): THE
  SHARED-COLUMN ROW GRID IS GONE.** One CARD per comp now, laid out for its own type only — a
  land card never renders lease-only fields. Every field carries a visible uppercase label (the
  shared `Field` primitive, `stacked`); a derived value (Annual rent, $/SF) is its own labelled
  READ-ONLY cell (`DerivedField`), never a floating unlabeled number. Corner-badge flag dots are
  GONE — a blocking problem is a full-width sentence with quick-resolve buttons
  (`BlockingPeriodNotice`), a soft one is its own amber sentence (`SoftNotices`, generic over
  whatever `compParse.js` flagged). Numbers display comma-formatted while resting and raw while
  focused (`NumberField`) — the stored draft value is untouched either way. **The commit path was
  ALSO rewritten, closing a real "one record, three rows" bug**: `onChange` is now a PLAIN state
  update — no more "parse on any embedded newline," which was the fragile mechanism a duplicate/
  fragmented browser event (or a repeated accidental paste) could fire more than once for what the
  user experienced as one action. There are exactly two commit paths now — a real clipboard
  `paste`, or an explicit Add-button/Ctrl+Enter action for hand-typed text — plus a `lastCommitRef`
  dedupe guard against a literal duplicate. A plain Enter inserts a literal newline like an
  ordinary textarea; it no longer commits anything. `detectCompType` also gained two lease-only
  signals that don't require an accompanying `/mo`/`/yr` — a bare `TI:`/`TI $` mention and a bare
  `$X/SF` figure — closing the "typed Land on text that says NNN, TI and months" class at its
  root, including for the per-line list shape, not just the single-record whole-text join.
  **⛔ ROUND 6 (owner rule, "should read more like an excel, thats hard on my eyes"): THE CARD
  LAYOUT IS ALSO GONE.** `CompEntryGrid.jsx` is now a real SPREADSHEET — plain-text cells on
  hairline gridlines (no input boxes at rest, an outline only on the selected/editing cell), a
  sticky two-row header (a group band over column labels), 31px rows, one frozen leading column
  (Title / Address), real keyboard grid nav (Tab/Shift-Tab/Enter/arrows/typing-replaces),
  fill-down (Ctrl/Cmd+D), Excel-style paste-and-spill into a selected cell, undo (Ctrl/Cmd+Z), and
  a summary footer row. The pure column model — `lib/compSheetColumns.js` — is the one place that
  decides which column means what per comp type; read ITS OWN header before touching either file,
  because it documents a mistake made TWICE in one session and the rule that closes the whole
  class: **EVERY column exists on EVERY row (a cell that doesn't apply renders grey with an em
  dash, never a different column set) AND a derived column's header must be a UNIT that is true
  for every row it is not greyed on — two comp types producing different units are two different
  columns, never one slot reused because it's usually empty.** (The first cut merged a lease's
  annualized rate and a sale's price/size into one "$/SF" slot; renaming the header fixed the
  words and left the conflation itself intact. There are TWO DERIVED columns now — Net Effective
  was removed from the sheet in ROUND 7 below: `$/SF or $/AC` — land/building sale, following the
  row's OWN recorded size unit, `landPricePerAreaUnit` in comps.js, never converted to SF first —
  and `$/SF/yr` — lease only, printing its NNN/GROSS basis inline, because a rate on a gross
  lease and one on an NNN lease are exactly as incomparable as each other.) EXECUTION and
  COMMENCEMENT are two real, separate date columns (`comp_date` / `lease_commencement_date`,
  `db/comps_lease_commencement.sql`) — **⛔ ROUND 7 REVERSED the round-6 "soft-flagged stand-in":
  a commencement-only paste now leaves `comp_date` genuinely EMPTY** (owner: comp_date drives
  every recency filter/sort, and the stand-in was fabricating a FUTURE execution date on his own
  real paste). `validateComp`'s existing "Executed date is required." is what asks for it now.
  `netEffectiveLeaseRate` (comps.js) is computed, never stored, from rate/term/escalation/
  free-rent/TI — it parses `lease_term`'s free text via `parseLeaseTermYears` and returns null
  (never a wrong number) when the term can't be read; still used by the comp DETAIL view
  (`compFieldRows`), just no longer a SHEET column (owner: "still remove"). A structured numeric
  term-months column (for reliable future sort/filter) is real follow-up work, deliberately not
  built this round.
  A lease comp records LEASED SF only (`lease_size_sf`) — a separate "whole building SF for
  context" field is a real, distinct idea, also deliberately not built this round.
  **⛔ ROUND 7 (B986096-HARDENING-7/8/9) — the sheet round 6 shipped was LIVE-TESTED and found
  COMPLETELY NON-EDITABLE, and the fix generalizes: read `CompEntryGrid.jsx`'s header before
  trusting any sandbox-only pass on this file again.** `onCellMouseDown` never called
  `gridRef.current?.focus()`, so DOM focus never left the paste textarea and every keystroke
  landed there instead of the grid — the owner's "type 2, it becomes 22" was two keystrokes
  accumulating in a never-blurred textarea, not a parser bug. **This passed every unit test, the
  build, eslint and the design-drift audit — none of those can see that a click never moved
  focus.** Also fixed the same pass: `kind:"select"` columns (Type/Unit/Per/Basis) now render a
  REAL `<select>` while editing (there were previously zero `<select>` elements anywhere in the
  dialog); dates display mm/dd/yy and accept flexible typed input (`lib/compDates.js`'s
  `formatDateDisplay`/`parseTypedDate` — a native `<input type=date>` cannot accept "June 1
  2027", so date cells are a plain text input with this parser on commit) while STORAGE stays
  ISO always; `compSheetColumns.js`'s `visibleColumnIndices(rows)` hides a column from the WHOLE
  SHEET when no current row's type uses it (Price/NOI/Cap never take up room on an all-lease
  sheet) — this is a DIFFERENT axis from "every column exists on every ROW", which is unchanged;
  the Location cell shows a real identity (`lib/compLocationText.js` — a reverse-geocoded
  address for a pin via the site-planner map finder's own address-geocoder module, which grew a
  `reverseGeocodeLatLon` sibling to its existing forward `geocodeAddress` (no new dependency),
  cached on the row and keyed to the anchor's own lat/lon so a re-anchor self-invalidates it; an
  APN for a parcel; a site-plan overlay's own title for a site_plan point — never one substituted
  for another) instead of a bare "Pin"/"2 parcels" confirmation. County derivation (the map
  finder's own `resolveCompCounty`, shared by the pin-drop AND site-plan-pin anchor paths) now
  LOGS and FLAGS (`comps.js`'s `anchorCountyFlag`, a soft sheet warning) a genuine resolution
  miss instead of silently persisting `county: null` forever — a comp has no load-time self-heal
  for this the way a planned site does. Cap rate + NOI on
  building sales (`bldg_noi`/`bldg_cap_rate`, `db/comps_cap_triangle.sql`) are a TRIANGLE — enter
  any two of {Price, NOI, Cap}, the third derives via `comps.js`'s `resolveCapTriangle` and
  renders read-only/tinted; all three given and disagreeing (>5bp) is flagged, never silently
  recomputed over. `bldg_cap_rate` is a DECIMAL FRACTION internally (0.0575), typed/shown as a
  percentage (5.75%) — deliberately different from `lease_escalation_pct`'s raw-percentage
  convention (3.5); the column's own get/set pair is the one place that conversion happens.
  **⛔ ROUND 8 (B986096-HARDENING-10) — round 7 passed every sandbox check AGAIN and the owner
  LIVE-TESTED it AGAIN (two reports), finding the sheet still slow and visually inconsistent —
  read this before touching column order/width/align/label or the click-to-edit model.**
  (1) **`compType` IS NOW `SHEET_COLUMNS[0]`, `frozen: true`, its own one-column `TYPE` group** —
  "choose deal first because it will inform the rest." Its `setValue` also defaults
  `landSizeUnit` to `"ac"` when switching to Land and nothing was chosen yet (never overwrites an
  existing choice); `spillPaste`'s row-extension path defaults a spilled-past-the-end blank row's
  Type to the row above's (batch-of-one-kind). (2) **ONE alignment rule, asserted GENERICALLY in
  the repo-root `test/` suite **compSheetColumns**, not per-column:** `kind` of `number`/`date`/`derived` → `align:
  "right"`; everything else → `"left"`. A column violating this is a test failure, not a style
  choice. `leaseTerm` used to render "126 mo" (a unit baked into a numeric cell, which is why it
  was left-aligned) — its `getValue`/`setValue` now convert to/from bare months
  (`monthsFromTermText`, module-private) at the cell boundary, mirroring `bldgCapRate`'s
  %-vs-fraction split, while the STORED `lease_term` field stays free text (a real term can be
  "10 yr + 2x5 options", which a bare-months field can't hold — a value that doesn't reduce to a
  leading number shows empty, never a wrong guess). (3) **A unit lives in the HEADER, never both
  places** — `Term (mo)`, `Free (mo)`, `Escal (%)`, `TI ($/SF)`, `Cap (%)` are the relabeled
  headers; `bldgCapRate`'s cell dropped its inline "%" to match. (4) **`cellPlaceholder` now
  ALWAYS returns `""`** — no more per-type party-role placeholder words ("Owner/Developer",
  "Tenant"); the em dash for a not-applicable cell is a SEPARATE mechanism (`cellState`'s `na`
  branch) and is untouched — kept, because blank-because-N/A must stay visually distinct from
  blank-because-unfilled. (5) **`emptyDraft`'s `leaseRatePeriod`/`leaseRateExpense` default to
  `""`, not `"annual"`/`"nnn"`** (`comps.js`) — a blank row must not pre-assert a basis; the
  existing "no period blocks the derived rate" gate only works because "unset" is now genuinely
  unset. (6) **Single click enters edit immediately** (`CompEntryGrid.jsx`'s `onCellMouseDown`
  now calls `beginEdit` for anything `cellState` reports `editable`, not just `setSelection`) —
  no more intermediate "selected but not editing" state, closing "four clicks for one value." A
  select-kind cell's dropdown OPENS on that same click via a feature-detected `.showPicker()` in
  the focus effect (now a `useLayoutEffect`, so it still runs inside the click's own user-gesture
  window — a plain `useEffect` risks firing after that window closes and `showPicker()` throwing).
  Tab/Enter after a commit lands the DESTINATION cell straight into edit mode too when it's
  editable (computed against the just-committed row, not the stale pre-commit `rows` closure).
  (7) **The sheet fits its container with ZERO horizontal scroll, COMPUTED rather than guessed —
  two hand-tuned static width budgets were each tried and both overflowed by 170-200px.**
  `computeFlexWidths(availableForFlex)` (pure, in `compSheetColumns.js`) divides whatever room is
  actually left over among the four `flexKey` columns (`title`, `partyProvider`, `partyAcquirer`,
  `notes`): Notes shrinks first, down to its own floor; only once it's at floor do the other three
  share the remaining squeeze, proportional to their own room, Title getting the largest share of
  any surplus. Every column has a floor it never crosses, even if that means the total exceeds a
  genuinely tiny container (an inherent limit, not a bug). `CompEntryGrid.jsx` measures the real
  available width via a `ResizeObserver` on the grid's own scrolling element (never assumed from
  `window.innerWidth` or replayed from the dialog's own CSS `calc()`), and `widthFor`/
  `frozenLeftOffsets` (also pure, also in `compSheetColumns.js`) turn that into each column's
  actual rendered width and the two frozen columns' (Type, Title) cumulative sticky `left` offset.
  Title/Landlord/Tenant cells additionally carry a `title=` attribute with the untruncated value.
  (8) Plain Enter now commits the paste box (was Ctrl/Cmd+Enter); the "Add" button is gone as no
  longer the required commit path; Shift+Enter still inserts a literal newline.
  **⛔ NONE OF THIS WAS LIVE-BROWSER VERIFIED WHEN SHIPPED** (no reachable browser at all, signed
  in or out, from the shipping session) — round 6 ALSO passed every sandbox check and was then
  found non-editable on first live use, so treat round 8 as unconfirmed until `VERIFICATION.md`'s
  `V556720` records a real pass, not as "probably fine because the tests are green."
  **⛔ ROUND 9 (B986096-HARDENING-11, owner correction, 2026-09-02) — round 8's Per/Basis fix
  (item 5 above) was HALF right and the owner corrected it.** Per (monthly vs annual) is unchanged
  — genuinely blank, no default, because both answers are common and a wrong guess is a silent
  12x error with no safe default. **Basis is different and was over-corrected**: this is an
  industrial product, industrial leases are overwhelmingly triple-net, and a gross deal is the
  exception a broker states explicitly — not the baseline. So `emptyDraft`'s `leaseRateExpense`
  now defaults to `"nnn"` (comps.js), `compSheetColumns.js`'s Type column defaults it to `"nnn"`
  on switching TO lease (mirroring the existing Land→AC default, only-if-unset), and
  `compParse.js`'s `genericToDraft` defaults a parsed lease row's basis to `"nnn"` when the pasted
  text named no basis at all. A gross-family term in the pasted text still wins outright —
  `BASIS_RE` now also catches the acronym/phrase forms the owner named (IG, MG, base year; "modified
  gross"/"industrial gross" were already caught by the bare "gross" alternative) — and the parser
  never resolves an EXPLICIT basis by inference, only ever a genuinely-unstated one by this
  business default. The `leaseRateExpense` "soft" flag that used to render "NNN vs gross wasn't
  given — check it." (a tooltip + a `ProblemsList` sentence) is GONE — the owner was explicit that
  a defaulted NNN gets no marker of any kind, rendered exactly like a typed value, so the flag and
  the default had to move together (a live soft flag would have kept showing the tooltip the
  default was supposed to remove).
  **⛔ ROUND 10 (B986096-HARDENING-12/13, owner P0 LIVE-TESTED the deployed sheet end to end for
  the FIRST time and found a comp could NOT be saved at all — the "no browser reachable" claim
  behind every prior round's disclosure was scoped too broadly; read this before trusting a future
  round's sandbox-only pass again.** `npm run dev` + this repo's own ui-audit fixture-seeding
  helpers (`readFixture`/`fixtureSeed`) reach this whole sheet signed-out with zero network
  egress — the prior "Chromium can't reach any external host" finding is real but is about
  EXTERNAL hosts; `localhost` was never separately tried. Every fix below is proven live by the
  repo-root `ui-audit/` harness **verify-comp-entry-p0** (`npm run verify:compentryp0`), not from
  code reading.
  **Five real defects, five fixes:** (1) the Location cell was a bare `<span>` (no button, no role,
  no tabindex; a DOUBLE click armed it with no visible sign a second click was needed) — now a real
  `<button>` that arms on the FIRST click and gets the repo's global `button:focus-visible` ring for
  free. (2) The map toolbar's "Drop a pin" is a SEPARATE arm mechanism from a row's own Location
  cell — a toolbar pick while a row still needed a location always APPENDED AN ORPHAN ROW; fixed by
  filling the topmost unlocated row first (`CompsPanel.jsx`'s `pendingAnchor` effect), and Location
  now auto-arms the map's own pin-drop mode too (`onArmMapPin`/`onDisarmMapPin`, threaded through
  the site-planner workspace's map finder) so a genuine two-click flow (Location, then the map)
  works — no separate toolbar step required. (3) **The real mechanism under "Enter discards, Tab commits":** a `<td>`'s content
  isn't natively focusable, so an un-prevented `mousedown` let the BROWSER'S OWN default
  focus-clearing action steal focus back from the just-mounted `<input>` inside the SAME click —
  the input's `onBlur` closed the edit before any typed character could land, and Tab only
  "worked" because ITS OWN native focus-move triggered the identical blur-commit by a different
  route. Fixed with `e.preventDefault()` on the cell's `mousedown` — standard for this class of
  click-to-edit grid bug. (4) The panel now DOCKS to the bottom edge (drag-to-resize, remembered
  height in `localStorage`) instead of floating over the top 72% of the map. (5) **A `<select>`
  cell's value change never committed until a SEPARATE blur/Tab** (which can itself get swallowed
  by the still-open native `.showPicker()` overlay) — so switching Type to Lease could silently
  leave the sheet on land columns with nowhere to enter rent. A select now commits the instant its
  value changes (`onSelectEditChange`) — picking an option IS the complete action, there's nothing
  further to type, unlike a text field mid-typing. **Keyboard nav was already fine and untouched**
  — `role="grid"` + an internal arrow-key model (Tab reaches the grid in 3 tabs from the paste box,
  arrows move a selection, Enter arms an action cell) already worked; the owner's own
  `querySelectorAll('button,[tabindex],...')` count undercounts this pattern by construction
  (same shape as Excel Online / Google Sheets), so it's recorded here as checked, not as a gap.
  **⛔ ROUND 11 (B986096-HARDENING-14, owner cycle-4 P0 LIVE-TEST) — A COMP SAVED FOR THE FIRST TIME
  (full round trip, Michael himself, signed in), plus four remaining Tier-0 items in his own priority
  order: "Enter commit, then focusable cells, then parcel and site-plan anchors, then the Edit
  round-trip."** Enter turned out to be a TEST-METHODOLOGY artifact, not an app bug: his own
  reproduction used a synthetic `KeyboardEvent` dispatched WITHOUT `bubbles: true` (the constructor's
  default), which never reaches the app's delegated keydown handling the way a real keypress does
  (SYNTHETIC-KEYS-DONT-EDIT) — the identical dispatch WITH `bubbles: true` committed correctly, and
  the app's own Enter-commit code is unchanged from ROUND 10 and already proven live via a REAL
  `page.keyboard.press("Enter")`. **Focusable cells (genuinely fixed):** `CompEntryGrid.jsx` now
  implements a real roving tabindex — the selected cell gets `tabIndex={0}`, every other cell
  `{-1}`, and a new effect gives the selected cell (or the Location cell's own `<button>`) real DOM
  focus, extending the existing selection-scroll-into-view effect. **A genuine side effect was caught
  before shipping:** naively focusing on every selection change also fires right after a paste
  creates rows — since `selection` changes then too, while DOM focus is still on the paste
  textarea — which would yank focus into the grid mid-paste and route a SECOND clipboard paste
  through the grid's own spill-paste instead of the textarea's smart-parse, breaking "paste several
  comps in a row." Fixed by gating the focus move on `gridRef.current?.contains(document.activeElement)`
  — it only steals focus when focus is ALREADY inside the grid (a click, an arrow/Tab press, or
  `finishEdit`'s own existing post-commit focus call), never when an external control like the paste
  textarea holds it. **Parcel and site-plan anchor kinds, and the Edit round-trip on a saved comp,
  are genuinely blocked, not un-investigated** — a parcel anchor needs a live external ArcGIS
  parcel-identify call (`Blocker: live-GIS`), a site-plan anchor needs a signed-in account with an
  already-placed overlay (`Blocker: auth` + `Blocker: real-data`), and confirming an edit persists
  needs a real signed-in write (`Blocker: auth`); the pure derivations and downstream rendering for
  all three were already solidly unit-tested before this round (the repo-root `test/` suites for the
  parcel-anchor derivation and for the location-text formatter) and the edit path's code was read and
  traces correctly — filed as new
  `VERIFICATION.md` steps rather than silently deferred. **Two minor fixes, same pass:** the comp
  LIST row's title, and the comp DETAIL view, both now show a comp's real Location (address / APN /
  plan title) as their identity when Title is blank — previously the list fell back to the deal's
  bare RATE, and the detail view showed no Location at all despite having a real, already-resolved
  one. `CompsPanel.jsx` gained its own `useCompLocationText` — mirrors `CompEntryGrid.jsx`'s Location
  logic (same `compLocationText.js` pure functions) but is a DELIBERATELY SEPARATE, self-contained
  cache — `CompEntryGrid.jsx`'s own reverse-geocode cache is a cycle-4 gate ("do not touch again
  except regression-checking") and this fix never touches that file.
  **⛔ ROUND 12 (B986096-HARDENING-15, owner cycle-5 P0) — ENTER ROOT-CAUSED AND GENUINELY FIXED
  AFTER 4 PRIOR ROUNDS, via the owner's own controlled Tab/blur/Enter isolation — read this before
  touching `onEditKeyDown`/`onEditBlur` or dismissing a future keyboard-commit report as a test
  artifact again.** His A/B/C test (Tab-keydown-alone commits, blur-alone discards, Enter-alone
  discards) looked like it disproved SYNTHETIC-KEYS-DONT-EDIT — "synthetic key events DO reach your
  handler, Tab proves it" — but Tab's own "commit" never goes through the keydown handler at all:
  React's `onKeyDown` is bubble-phase and root-delegated, so it needs the native keydown to actually
  BUBBLE to fire, and the `KeyboardEvent` constructor's own default is `bubbles: false`. Tab commits
  anyway because the browser's own DEFAULT ACTION for Tab (native focus-move to the next tabbable
  element) fires regardless of bubbling — default actions happen at dispatch time, independent of
  the bubble phase — and the resulting focus loss fires a genuine `focusout`, which bubbles
  UNCONDITIONALLY by spec no matter what caused it, landing on the SAME `onEditBlur` commit path a
  real blur uses. Enter has no such native side-effect to fall back on, so a non-bubbling dispatch
  genuinely never reaches anything. His own "a capture-phase listener confirmed the dispatch is
  observed" check is CONSISTENT with this, not a refutation: capture-phase dispatch reaches every
  ancestor on the way DOWN to the target regardless of `bubbles`; only the BUBBLE-phase return trip
  (which React's root-delegated listener depends on) is skipped. **The fix closes the class rather
  than re-adding an Enter branch a 5th time:** a plain native `addEventListener("keydown", …)` now
  sits directly on the editing input/select element (a ref-indirected handler, so it can't act on a
  stale `rows` closure mid-edit) — a listener on the TARGET fires at the DOM's AT_TARGET phase
  unconditionally, regardless of bubbling, so this catches Enter/Tab/Escape from ANY dispatch, real
  or synthetic. Zero behavior change for a genuine keypress (it still reaches the handler via normal
  bubbling too; `finishEdit`'s pre-existing `editHandledRef` guard absorbs the resulting harmless
  double-call). **Separately, a NEW "blur discards" finding — surfaced while the owner was
  validating his own A/B/C harness, correctly flagged as worse than Enter (silent data loss) — could
  NOT be reproduced under any realistic interaction tried this round** (a real click-away, a real
  map click, `execCommand` typing + a JS `.blur()` call, both as separate steps and synchronously);
  only a raw DOM-property-setter value assignment bypassing React's `onChange` entirely reproduced
  it, which is inconsistent with his own Tab run reading back the correctly-typed value — but the
  underlying class (a value entered without React ever observing it) was closed anyway, cheaply:
  `onEditBlur` now reads the input's own live DOM value at blur time rather than trusting only the
  tracked ref. Both proven live against his exact reproduction methodology (a non-bubbling dispatch
  + the same capture-phase confirmation check), not from code reading.
  **⛔ ROUND 13 (B986096-HARDENING-16, owner cycle-6 handoff) — ENTER + GRID KEYBOARD NAVIGATION ARE
  ESCALATED OFF THIS MODULE TO A DEDICATED ROOT-CAUSE SESSION — DO NOT TOUCH
  `onEditKeyDown`/`onGridKeyDown`/tabindex WIRING HERE.** Five consecutive deployed bundles reported
  Enter still broken, which is this repo's own STANDING RULE #3(C) trigger for escalating to a
  fresh root-cause hunt rather than a sixth attempt at the same class of fix — read that owner
  handoff in full before touching keyboard commit logic in this file again. What DID stay in scope
  and was reworked this round: **NEW-1 (blur discards)** — re-investigated far more exhaustively
  than ROUND 12, specifically closing the gap the owner's own three named click-away targets left:
  clicking the panel's own HEADER and FOOTER chrome (genuinely non-interactive `<div>`s, distinct
  from a cell click and a map click, never isolated separately before) both commit correctly, as
  does a zero-artificial-delay rapid-typist click-away (3 trials). Nine total realistic
  reproduction attempts across two rounds now find nothing — every one is a permanent regression
  check. **NEW-2/NEW-3 (parcel/site-plan anchor round trips)** — re-confirmed genuinely blocked;
  checked specifically for a workaround this round (the B629 Drive parcel-snapshot cache) and it
  doesn't help in this sandbox either, since hydrating it is itself a network call through
  infrastructure the local dev server doesn't run. **NEW-4 (edit round-trip)** — re-read
  `CompsPanel.jsx`'s `save()`, unchanged and still correct; still needs a live signed-in pass to
  CONFIRM, not because a defect is suspected. **NEW-5/NEW-6 (list-title/detail-view Location
  fallbacks)** — both were already shipped in ROUND 11, re-confirmed still correct this round.
  **⛔ ROUND 14 (B986096-HARDENING-17, the escalated root-cause session ROUND 13 handed off to) —
  A GENUINELY NEW DEFECT, FOUND BY GROUND-TRUTH INSTRUMENTED TRACING, NOT BY GUESSING. Read this
  before touching `onEditBlur`/`beginEdit`/`finishEdit` again.** Root-caused with temporary
  `console.log`s inside the three functions (removed after), not from reading the code — every
  prior round's reasoning about this class was structurally plausible and still missed it. The
  mechanism: Tab/Enter with a `moveDir` commits the current cell, then — per HARDENING-10's "land
  the next cell in edit mode" feature — immediately calls `beginEdit` on the DESTINATION cell,
  which resets the SHARED `editingRef`/`editHandledRef`/`editValueRef` refs to the new session.
  React then unmounts the OLD `<input>` (replaced by the new one), and the browser fires a native
  `blur` on it — but that fires AFTER `beginEdit` already repointed the shared refs. HARDENING-15's
  own stale-value safety net in `onEditBlur` (added to recover a value React's `onChange` never
  observed) then read the OLD input's leftover DOM text, saw it disagreed with the ALREADY-RESET
  `editValueRef`, wrote it back, and committed it — into whatever cell the refs NOW pointed at, not
  the one that was actually blurring. Measured live: typing "7/4/26" into Executed then pressing
  Tab landed "7,426" on Price (the auto-opened destination column) while Executed itself reverted
  to empty; the row-wise Enter equivalent (destination = next row, same column) is the same race.
  **This is why it survived five prior owner reports as "Enter/Tab discard": it needs the moveDir
  auto-reopen to land on a DIFFERENT, EDITABLE cell to manifest at all** — a single commit tested in
  isolation, or a destination that clamps back to the SAME cell (a one-row grid), never triggers a
  real unmount/blur and so never shows it. Fix: each cell's `onBlur` is now bound with the
  `(row, col)` it was rendered for (`SheetCell`'s own `rowIdx`/`colIdx` props) — `onEditBlur` checks
  that pair against the CURRENTLY active `editingRef.current` before doing anything, so a blur
  belonging to an already-superseded session is a pure no-op instead of committing into whatever
  replaced it. Guard: the repo-root `ui-audit/` harness **verify-comp-entry-p0**'s CYCLE 7 block, teeth-proven (reverting
  the fix turns it red: Executed stays at its pre-edit value, Price shows "7,426"; two live checks,
  single-row Tab-to-Price and two-row Enter-to-next-row, both now proven clean).
  **⛔ ROUND 15 (B986096-HARDENING-24, owner report 2026-09-02) — THE GRID'S TYPE SCALE HAD ONE
  UNGOVERNED CELL: the Location action `<button>`, `getComputedStyle`'d live at 16px against every
  other cell's 12px.** Root cause: `SheetCell`'s action-cell `<button>` spread `textStyle` (which
  carries `fontSize: 12`/`lineHeight: "31px"`) but then set a trailing `font: "inherit"` shorthand —
  in a JS style object later keys win, and the `font` shorthand resets ALL its longhands to inherit
  from the ancestor, discarding the spread values; the immediate `<td>`/`<tr>`/`<table>` chain sets
  no font-size of its own, so it climbed to the browser's 16px root default. A `<span>` never hits
  this (it inherits font naturally, no shorthand needed), which is why every other cell read
  correctly. Fixed by removing the clobbering `font: "inherit"` and adding two new module-scope
  constants, `CELL_FONT_SIZE`/`CELL_LINE_HEIGHT`, that `textStyle` and `inputStyle` both read now
  instead of each separately hardcoding `12` — one source, so it can't drift a second time. The row
  delete `✕` and the panel's own header Close `✕` (13px/14px, two independent hand-typed literals)
  now share one named `CLOSE_ICON_FONT_SIZE` token instead.
  **⛔ MOBILE LAYOUT (B1091712, owner rule 2026-09-03) — below `MOBILE_BREAKPOINT_PX`
  (`lib/compMobileLayout.js`), `CompEntryGrid.jsx` renders `components/CompEntryMobileSheet.jsx`
  INSTEAD of the table above — a transposed, one-comp-per-screen layout (pager + status dots, a
  sticky identity strip, fields grouped into sections per comp type, a jump sheet for the whole
  batch). The desktop table above the breakpoint is untouched. `compMobileLayout.js` is the pure
  half deciding which fields show in which section per comp type, filtered off `SHEET_COLUMNS`'
  own `appliesTo` — read its own header before changing field grouping. Every mutation on mobile
  still routes through `CompEntryGrid.jsx`'s own `commitRows`/undo stack (`commitFieldEdit`,
  `setRowToday`, `resolvePeriod` — all pre-existing, just exposed to the new component), so the
  two layouts can never hold two different ideas of what a "comp" is. The paste box is shared
  verbatim (`pasteBoxNode`, computed once, rendered in both branches) — mobile has no separate
  create surface; rows land on a phone the same way they do on desktop (paste, or a map pick).**
  **⛔ B2138081 (2026-10-05) REPLACED that phone layout with a REVIEW-FIRST one** — same component, same lifted `rows` / `onCommitField` / `onSetToday` / `onResolvePeriod` paths, new presentation: top bar (Cancel · New comp / Comp N of M ⌄ · ＋ Paste, the paste box now lives in a panel), a small header card (no hero number), grouped Deal / Rent / Parties / More details cards where every value is a mounted `<input>` with its unit INSIDE (no Unit row; `AC|SF`, `Monthly|Yearly`, `NNN|Gross`, `months|years` toggles — Term stores months, years ×12), and a sticky footer read-back + one Save. The pure half is `lib/compMobileSheetModel.js` (read-backs, Save copy, term unit, More-details set); `compMobileLayout.js` is still the breakpoint + the jump-sheet status text. Its live harness is the repo-root ui-audit one named verify-comp-sheet-review-first. **Follow-ups 2026-10-08 (B2161440–B2161443):** the header card is a `Lease|Land|Bldg sale` segmented control + the deal name typed in place (the native select and the Deal-group Name row are gone); a prefix/suffix hugs its value (input sized to its own text); the Rate toggles span the card in equal halves; Save copy comes from `rowBlocker` (the row's real `validateComp` error / blocking flag — land and building sale require only type + location, never size or price); a flag raised by a row's previous type no longer blocks it (`activeCellFlags`); a Price row is always a mounted input unless the triangle really derived a number (`rowFieldState`).
  **Round 3 (2026-10-19, B2341888–B2341898):** Tenant/Buyer + Landlord/Seller live in the Deal group (no Parties section); Rate is one row with tappable `/mo`·`/yr` and `NNN`·`Gross` pills (a rate under 2 / over 3 pre-picks monthly / yearly as a visible dashed GUESS — `compMobileSheetModel.js` `periodGuessStep`; a tap locks it); Term has one `mo`/`yr` pill; extras read `Details` + `Add more`; the read-back is hidden while empty; a blank deal name falls back to the Tenant/Buyer at save (`withTitleFallback`); Save is never disabled for a missing field — `saveTapPlan` saves the ready rows then scrolls to and flags the first not-ready row's blocker; `validateComp` asks for a rent period only when a rate is present; the type reads `Bldg Sale`, the date `Date signed` / `Closing date`.
  **⛔ ROUND 16 (B1125024/B1125025/B1125026, second-half adversarial review, 2026-09-03) —
  KEYBOARD/A11Y HARDENING, AND A LIVE OWNER RETRACTION MID-SESSION. Read before touching
  `onGridKeyDown`'s Tab branch, `finishEdit`'s reopen check, or either action-cell's tabIndex.**
  **THE RETRACTION, because it is the reusable lesson:** the round's own bug report first claimed
  "ZERO cells carry tabindex=0, no keyboard entry point exists" — re-measured mid-session and
  RETRACTED: that reading was taken with a cell editor mounted (the exact cycle-24 trap — a reading
  taken while an input is open is not final), the real per-cell roving anchor (exactly ONE
  `tabIndex="0"` cell at any moment, moving with selection) already existed and worked, and the fix
  must NEVER add a second one — two simultaneous anchors is worse than the reported bug. **⛔ THE
  INVARIANT THIS ROUND ENFORCES: EXACTLY ONE ELEMENT IN THE WHOLE GRID CARRIES `tabIndex="0"` AT
  ANY MOMENT, PROVEN BY A LIVE CENSUS, NOT ASSUMED FROM READING THE HANDLER.** What the retraction
  independently reconfirmed as real (and what an independent live re-measurement, done BEFORE
  trusting either version, also found on its own): the grid's own `<div role="grid">` wrapper
  carried `tabIndex={0}` — a SECOND, non-cell tab stop sitting in front of the active cell's own
  anchor, so Tab from the paste box landed there first rather than on a data cell. Fixed to
  `tabIndex={-1}` (still `.focus()`-able programmatically; still receives every bubbled keydown —
  nothing else changes). The Location column's roving anchor MOVED from its inner `<button>`
  (previously the only element conditionally at `tabIndex={selected?0:-1}` for that cell) onto the
  `<td>` itself, matching every other column uniformly — the button is now PERMANENTLY
  `tabIndex={-1}`, never an independent tab stop; reachable from the focused cell instead via the
  pre-existing focus-follows-selection effect (unchanged) and `onGridKeyDown`'s pre-existing
  Enter/typed-character activation (keyed on `selection`, not on `document.activeElement`). The
  delete ✕ button — previously with NO `tabIndex` attribute at all, hence unconditionally native-
  tabbable on every row regardless of selection — is `tabIndex={-1}` now; reachable instead via a
  new **Shift+Delete** shortcut (`removeSelectedRows`, same undo-covered `commitRows` path the
  mouse click already used) — which itself needed a focus-recovery call (`gridRef.current?.focus()`
  after committing) because removing the row holding DOM focus drops focus to `<body>`, taking
  Ctrl/Cmd+Z out of the grid's own `onKeyDown` reach entirely; caught by testing the shortcut
  end-to-end, not by reasoning about it. Tab/Shift+Tab used to wrap forever at the grid's own edges
  — in BOTH plain navigation (`onGridKeyDown`) and, separately, the editing commit-and-move path
  (`finishEdit`'s HARDENING-10 NEW-3 reopen, the MORE commonly hit one since a click/Enter already
  opens editing) — now let Tab through / skip the reopen at the genuine edge, purely additive
  alongside the pre-existing `samecell` guard, touching no other `moveDir` shape. ARIA finished:
  `scope="col"`/`scope="colgroup"` on every header `<th>`, an accessible name +
  `aria-rowcount`/`aria-colcount` on the grid, `aria-selected` on every cell. **None of this touches
  `onEditKeyDown`'s commit/blur machinery** — the five-regression Enter/Tab-discards class prior
  rounds closed stays exactly as HARDENING-15/17 left it. Guard: the ui-audit harness
  **verify-comp-entry-a11y-close** (27 live checks, incl. a per-scale tabindex census and a
  dispatch-directly-on-the-open-`<select>` technique for the Shift+Tab-backward case, which routes
  around a headless-Chromium quirk — a native OS picker popup swallows a synthetic keypress meant
  for the underlying element — verified as a TEST artifact, not an app defect, by reproducing the
  identical symptom against an untouched build). Same round: the Save button's
  `` `Save ${n || ""} comp...`.trim() `` produced a literal double space ("Save  comps") whenever `n`
  was 0 — `.trim()` never touches a mid-string gap — fixed via one shared `saveButtonLabel(n)` in
  `compSheetColumns.js` used by BOTH the desktop and mobile Save buttons (the mobile one had the
  identical bug, independently). And Close (header ✕ + footer button, both surfaces) used to
  silently discard every unsaved row with no prompt at all — now routes through `requestClose`,
  arming an inline (never `window.confirm`) "Discard N unsaved comps?" / Keep-editing prompt
  whenever the sheet holds rows, staying instant/silent when it's empty.
  **B2010352–B2010355 (KMZ export + paste notes):** `lib/siteRecordKml.js` is the PURE assembler behind
  the right-click "Export KMZ" (MapFinder only gathers inputs): the balloon is `compFieldRows` verbatim with
  Location first — adds no row of its own — and a comp is always one pin; its parcel outline rides with the comp (named
  "… — comp parcel") unless the site's own boundary is the same parcel (then drawn once, the site's);
  the record's map notes are a Notes folder of pins. `compLocationFor` (`compLocationText.js`) is the ONE
  Location resolver (panel + export; the APN is never a Location). `compParse.js` reads the unclaimed leftover
  per comma-segment: consumed type/connector words ("lease", "at", "executed") never reach Notes, a leading
  name becomes the Title.
  **Under construction (owner ask 2026-11-24) is a FOURTH `comp_type`, not a new table or module** (`db/comps_under_construction.sql`: the type + `uc_status`/`uc_delivery_kind`/`uc_start_date`/`uc_delivery_date`/`uc_preleased_pct`; same RLS, nothing restated). It reuses developer = `partyProvider`, tenant = `partyAcquirer`, size = `bldgSizeSf`, asking rate = the lease-rate fields (period still required). It has no executed date and never enters an average or the Dashboard Comps card (`dashboardCompsFetch`); orange dashed map marker; filterable by its own Type chip; a DELIVERED one converts in place to a lease or sale record from the record's ⋯ menu (`convertDeliveredComp`, executed date left blank). Pasted sheets use the grid's own headers (`compParse.js` HEADER_RULES). Guard: repo-root `test/` **compsUnderConstruction**. **The migration must be applied BEFORE the app deploys** (`SELECT_COLS` reads the new columns).
  **Available space (owner ask 2026-11-24, "we should also log vacancies") is a FIFTH `comp_type`, `available`** (`db/comps_available_space.sql`: the type + `av_kind` direct|sublease, `av_date`; same RLS). Landlord = `partyProvider`, listing broker = `partyAcquirer`, available SF = `leaseSizeSf`, building size = `bldgSizeSf`, asking rate = the lease-rate fields. Both supply types (`SUPPLY_TYPES`) have no executed date and never enter an average or the Dashboard Comps card. A building moves on in place with the record's Convert buttons/⋯ menu: under construction → available → lease / sale (`convertTargetsFor`, `convertDeliveredComp`; a listing broker never becomes a tenant). The map's Record info menu has ONE "Log supply" row (owner-approved shape) whose second pane picks the type; the choice rides on the anchor as `supplyType` and `CompsPanel` gives it its own new row via `draftWithType`. Purple hollow-centred marker. Guard: repo-root `test/` **compsAvailableSpace**.
  KML import (B849233) is a SEPARATE staging table, `db/comp_import_drafts.sql`
  (`public.comp_import_drafts`, owner-only RLS — no team visibility at all, unlike `comps` itself,
  until promoted) — `lib/kmlImport.js` is the pure, hand-rolled Placemark parser (a Point is a
  point; a Polygon becomes an area-weighted centroid, `polygonCentroid`, never a vertex average)
  feeding `lib/compDrafts.js` (row<->model) + `lib/compDraftsStore.js`
  (`promoteDraft` — the moment `comps`' strict constraints get enforced; a draft that fails them
  stays a draft, with the reason written back onto the row). `components/CompDraftsPanel.jsx` is
  the review/promote surface, reachable ONLY from the KML import button — hand entry never creates
  a row here. `db/test/comp_import_drafts_rls.test.sql` — the same self-rolling-back proof shape,
  9/9 passed live against production.
  **B2345504/B2345505 (2026-10-19):** `compParse.js` reads spreadsheet headers by RULE (`matchHeaderCell`, broker wording, unit hints, x/y → pin, unclaimed columns → Notes; fixtures in repo-root `test/fixtures/brokerLeaseComps/`), `lib/compFocus.js` (`resolveCompFocus`, NEW-1 2026-11-15) is the ONE rule for a "focus comp X" request (Dashboard Comps card / map pin): it WAITS while the list is still loading and is dropped only once the list is known — the old effect looked the id up in a still-empty list and cleared the request, so the card's click opened Records with nothing focused (repo-root `test/` **compFocus**; live ui-audit **verify-dashboard-comp-focus-live**). and `lib/compSavePrep.js` `prepareCompForSave` is the ONE county + tracked-site step every save path runs (single save, grid save, KML promote) — never call the site resolver from a save path directly.
  **⛔ B1165441 (NEW-2/NEW-3, adversarial review of B1156864/PR 1424) — every comp gets an owning
  site automatically, never a duplicate.** `CompsPanel.jsx`'s `save()` calls the site-planner
  workspace's storage module's `resolveOrCreateTrackedSiteForComp` whenever `draft.projectId` is
  unset — a dynamic import (this panel's own chunk must not pull in that module's whole
  site-model/geometry-healing/cloud-sync graph). `lib/compSiteMatch.js` is the pure matching rule it runs:
  location (0.5mi, same radius the one-time backfill used, against sites of EVERY role so a
  second deal on an already-tracked property attaches to it rather than minting a duplicate) then
  an exact normalized-title fallback (`shared/projects/projectModel.js`'s `normalizeProjectName`)
  — never blended into one score. A save that auto-attached to a MATCHED existing site (never a
  brand-new one) surfaces which site and how (`assignNotice` in `CompDetail`) so a wrong guess is
  reassignable via the existing Site dropdown rather than a silent duplicate.
  **Records search + filters (B2347488):** `lib/compsQuery.js` is the PURE engine (search tokens, filters, sort, chips, counts — no React, no network; search reads the address cache only and never geocodes), `lib/compsQueryPrefs.js` the per-device persistence, `components/CompsQueryBar.jsx` the presentational bar + inline filter panel. **Filter menu redesign (2026-10-23, B2347488 amended):** the panel's sections mirror the comp record (Type · Date signed · Location · Deal · Building/Land · Parties) and offer only fields the selected types store; `compsQuery.normalizeFilters` PRUNES filters the types can no longer show (`pruneForTypes` / `withTypes`), so chips list exactly what is applied; a comp missing a filtered value is silently excluded — NEVER called out (no "undated hidden", no "Include them"; the results line is `resultsLine` = "12 of 41 comps"). Ranges use the shared `RangeRow` (controls.jsx); the footer (Clear all · "Show N comps") is `position: sticky` inside the inline panel — never give the panel a scroller of its own. The filter state lives in `CompsPanel` above the list/detail views; the visible set rides `onVisibleCompsChange` to MapFinder's markers only (every other reader keeps ALL comps). Power / dock doors: `db/comps_power_docks.sql` (B2347489). ⛔ `compsStore.SELECT_COLS` must cover every column `compToRow` writes (B2347490 — `lease_opex` was missing and an edit wiped it); the repo-root `test/` suite **compsPowerDocks** fails otherwise.
- **`reports/` (B842866) — the problem-report submission model behind the global help/report
  control (the app shell's own help-control component, mounted on every route).**
  `reportsStore.js` is the whole thing: `buildReportContext` (the same privacy-allowlist
  discipline as the performance recorder's capture payload — route/build/viewport/browser/
  sanitised-plan-id/GIS-layer-keys only, never drawing geometry or names), `submitReport`
  (writes to `public.problem_reports` via the existing anon Supabase client; NEVER attaches an
  email to a signed-out row) and `retryQueuedReports` (LOUD-FAILURE: a report that can't reach
  the server queues to localStorage and retries on the next load rather than vanishing — the
  Shell calls it once at boot). `problem_reports.sql` is the migration: INSERT-only RLS for
  anon + authenticated (same discipline as `client_errors.sql` — no client SELECT policy, ever),
  read back only through `admin_list_problem_reports()`, a SECURITY DEFINER RPC gated on
  `is_admin()` (the admin workspace's reports section is the one reader). `test/` holds the
  live, self-rolling-back RLS proof (run via the Supabase MCP against production) — a non-admin
  signed-in user provably gets zero rows back from the admin RPC.
- `auth/` (B1160720–B1160722) — cross-cutting signup/auth hardening that isn't specific to the
  site-planner workspace's own client wrapper around Supabase Auth calls (which stays the one
  place that calls `supabase.auth.*`). `rateLimitCopy.js` holds the ONE message fragment shared
  between the Postgres trigger that enforces the server-side signup rate limit and the client
  code that detects it for best-effort telemetry — same "one constant across a boundary, pinned
  by a test" shape the site-planner workspace's own confirmation-email sender constants use.
  `db/signup_rate_limit.sql` — a BEFORE INSERT trigger on
  `auth.users` capping signups per hour/day (config-toggleable with one UPDATE statement,
  fails OPEN on any error so a bug here can never brick account creation); `db/test/` holds its
  self-rolling-back proof, including a mutation check (raising the cap lifts the block).
  **NEW-1 follow-up to B2619760 (B2625552) — three leaf modules, all in the entry chunk, all pure:** `authErrors.js` is the ONE place an auth failure becomes words (`classifyAuthError` by code → status → name, `AUTH_ERROR_KINDS` is the complete table, `friendlyAuthError` NEVER returns the server's string, an unknown error is a plain sentence + support@planyr.io; `validateAuthFields` says what is missing at submit; `MIN_PASSWORD_LENGTH` lives here); `authReturn.js` reads what an e-mail link said (`#error=…otp_expired`, `type=recovery`) at module load — the app entry imports it FIRST — before the router or supabase-js can erase it; `sessionIntent.js` tells a pressed Sign out from a session that died (`meta.lost`) from "a stored session not usable yet" (`meta.pending`) and rides on every `onAuthChange` callback as its third argument. Guards: repo-root `test/` **authErrors**, **authReturn**, **authSessionLoss**; e2e **auth-dead-ends** (with the shared fake-GoTrue mock in the e2e lib folder).
- `auth/apiAuth.js` (NEW-1, 2026-11-09) — THE one way the browser calls our own `/api/*` as the signed-in person: `getApiToken` (a token that is not about to expire; refreshes first when it is) and `authedFetch` / `authedFetchResponse` (on a 401 refresh the session ONCE and retry ONCE; a refused refresh is `signed-out`, an unreachable one `unreachable`, never a loop). Never write a second `getSession()` → `Bearer`: repo-root `test/` **apiAuthRefresh** fails on a src file that has both. **A dead sign-in is ONE sentence everywhere (NEW-1, 2026-11-10, after the Library Drive footer printed "Invalid or expired session (403)."):** `authedFetch` returns `signIn: true` (no session, a refused renewal, or a 401 that survived the retry) and `auth/signInText.js` (a dependency-free leaf, re-exported by `apiAuth.js`) owns the words — `signInMessage(action)` = "Your sign-in expired — sign in again to <action>.", `apiErrorText(status, serverError)` turns any non-ok answer into words (the server's refused-token text is recognised on any status). A surface never prints `jr.error` or `HTTP 401` for it; `authedFetchResponse` throws a `SignInError` for it so the uploader stops at once. Guard: repo-root `test/` **apiAuthSignInWording** (footer + share link + auto-filing + invite email/resend + uploader; red on c106025); live ui-audit **verify-api-auth-refresh-live** (case D). Deliberately NOT on it: the unload-time keepalive pushes (`optimisticUpsert`, `elementApi` — they must read a token synchronously) and the mailbox-proof call (handed the token of the session an emailed link just minted); `reviewStore.driveStreamSource` can only hand the PDF viewer a fresh token (the PDF viewer issues its own Range requests).
- `auth/panelDismiss.js` (NEW-1, 2026-11-08, root constraint #54) — WHEN THE SIGN-IN PANEL MAY CLOSE (`escapeMayClose`, `backdropMayClose`: pure), the list of every close/unmount path with whether the person asked, and the email-only draft (`saveDraft`/`readDraft`/`clearDraft`, sessionStorage, 5 min) that brings the panel back after a forced reload. The Escape listener on `AuthPanel`'s card replaced the old document-capture one — do not put a document-level Escape back. Guards: repo-root `test/` **authPanelClosePaths**; e2e **auth-panel-stays-open**.
- `auth/authLink.js` + `recoveryPending.js` (NEW-1, B2626128) — **"Planyr emails you a sign-in / reset link."** `authLink.js` is the pure rule set read by BOTH the Pages Function `email-link` under the repo-root `functions/` tree (mints + mails the link through the Workspace mailbox, existing accounts only, same reply either way, caps in `db/auth_email_link_caps.sql` that FAIL CLOSED) and the app shell's lazy AuthLinkLanding component (the page the link opens): token shape, `safeNextRoute`, the 8-hex `accountHint` (never the address), `landingPlan` (every state has a next step) and `classifyVerifyFailure`. The link goes to a Planyr PAGE and only its button press calls `verifyOtp` (mail scanners open links); `recoveryPending.js` keeps the non-dismissable set-new-password form coming back until done. Forgot password / "Email me a sign-in link" need no Turnstile; there is NO Supabase-mailer reset wrapper any more (guard: the repo-root `test/` suite **authLinkWiring**). Live gate: the repo-root ui-audit harness **verify-email-link-live** (V2070800).
- **`auth/signinHealth.js` + `authTelemetry.js` + `db/signin_health.sql` (NEW-1, 2026-11-02, after B2619760) — the sign-in ALARM.** Every gated auth call reports its outcome through ONE helper, `observeAuthCall(mode, email, () => supabase.auth.X(...))` (email → domain only, never a password; `Turnstile.jsx` reports blocked script / widget error / timeout); two outside-in sources — the FAST check (Planyr's own server every 15 min: `/api/ops/signin-heartbeat`, called by a Supabase pg_cron job, no secret) and the BROWSER check (the repo-root `scripts/` signin-health-check script on GitHub, best-effort: GitHub's scheduler delivers it every 5–8 h here, B2650848) — report through one core (`recordReport`, `/api/ops/signin-health` for GitHub via OIDC), which decides with the pure rules in `signinHealth.js` (a streak per source; `evaluateStops` = each source watches the other and emails once when it goes quiet) and emails the owner once per incident. **Only `auth-captcha-refused` can alarm from client events; wrong passwords and blocked scripts are counts.** Guard: the repo-root `test/` suite **authCallsCaptchaGate** (fails on a gated call without a token). Full runbook, thresholds and the failure-mode table: the repo-root `docs/` file SIGNIN-HEALTH.
- `turnstile/` (B1160720, widened by B2619760) — the ONE Cloudflare Turnstile widget behind Sign in, Sign up and Forgot password. `Turnstile.jsx` only reports (token / loading|ready|interactive|error / timeout); `captchaGate.js` (pure, unit-tested) decides WHEN a submit may send — send now, "Verifying…" then send by itself when the token lands, never a double submit, token spent + widget reset after EVERY attempt, timeout/error → plain words + Try again; `useCaptchaGate.js` binds it; `captchaCopy.js` turns any captcha refusal into plain words (the planner's auth wrapper runs every error through it). Never add a second widget or a per-mode token path. Guards: repo-root `test/` **captchaGate**, **authCaptcha**, **authPanelTurnstile**; e2e **auth-captcha**; live ui-audit **verify-auth-captcha-live**.
- `basemaps/` (B2018608) — the ONE basemap definition Food + the Site Plan map share: `basemaps.js` (registry, `SITE_PLAN_BASEMAP` (= the Site tab map) + `SATELLITE_BASEMAP` (Food default: photo only, no roads/labels) + `HYBRID_BASEMAP`, `siteStack(zoom)` (the one layer-stack + gate both read), `VECTOR_SOURCE` = the single swappable vector config, `densityTileOptions`, `IMAGERY_GRADE`), `vectorStyle.js` (pure Apple-like MapLibre style, written in Leaflet zoom), `vectorLabelLayer.js` (lazy MapLibre-in-Leaflet helper with raster fallback), and the city-name layer (`placeNames*.js`, `zoomTracker.js` — moved here, site-planner/lib keeps re-exports). **`mapCanvasHost.js` (2026-12-21) — the ONE full-window canvas the state/country lines and the city names share** (each layer registers a `prepare` painter, lines first; the canvas lives in the `placenames` pane, z 260, and is handed back at 1 px while no layer has ink). Two redrawn map-sized canvases cost about 120 MB of renderer + 45-90 MB of graphics memory EACH at a 2.15 pixel ratio; a layer that needs a full-window canvas joins this host instead of creating its own (repo-root `test/` **ownCanvasBudget**; e2e **own-canvas-budget**). Never fork a Food-only copy; the PDF export is never graded. Glyphs: `public/map-assets/fonts`.
- `map/steadyZoomLevels.js` (B2426464 ×2) — `holdNewZoomLevels(gridLayer)`: during a zoom animation a tile level built for the target zoom (or shown a moment ago) is hidden until the zoom lands and pruning is held, because Chromium starts a level's compositor transition late when it arrives already painted (our canvases, cached imagery) — the parcel lines slid off the imagery and snapped back. Apply BEFORE `addTo`; pair with `fadeAnimation: false`. `map/freePinchZoom.js`'s trackpad pinch moves like Leaflet's touch pinch (`_move` with `pinch: true`), never a view reset per frame. Guard: repo-root `test/` **steadyZoomLevels**; ui-audit **measure-parcel-zoom-slide**. `map/lockstepZoom.js` (B2426464 ×3) — `lockstepZoomAnimation(map)`: the map's CSS zoom transition is switched off and one rAF loop moves every `.leaflet-zoom-animated` element together on Leaflet's own curve (cubic-bezier(0,0,0.25,1), 0.25 s), handing each to Leaflet at its target before the end-of-zoom reset — no layer can start its zoom late on the compositor. A tile level built for the zoom starts where it would be at the zoom being left (`_setZoomTransform` at the start centre/zoom), so it is shown and drawn from the first frame; on a lockstep map `holdNewZoomLevels` therefore hides NOTHING and only holds the clearing of old tiles until a few frames after the last tile arrived (hiding made the browser draw a whole level at the reveal, and an old level was sometimes cleared first — a frame with no outline). Install once after the map is created (the Map view does). Guard: repo-root `test/` **lockstepZoom**.
- **`gis/sources.js` + `sourcePacks.js` (audit batch K stage 3, B2671306)** — `sources.js` is the eager core of the GIS source registry; the per-state rows are on-demand pack files (`sources<Name>.js`) merged into the same `GIS_SOURCES` by `sourcePacks.js` with the lazy layer file that reads them. Rules, guards and how to add a row: the site-planner `CLAUDE.md` section "GIS source packs". Tooling imports `sourcesAll.js` for the full registry.
- `projects/`, `profile/`, `cloud/`, `presence/`, `gis/`, `geometry/`, `placement/`.

**Convention:** shared logic is pure and unit-tested; per-host state/wiring stays in the workspace.

<!-- Keep this pointer current: if you rename/move/delete a key file in this folder, update the
     lines above in the same commit. The doc-pointer-audit check fails CI on a stale reference. -->
