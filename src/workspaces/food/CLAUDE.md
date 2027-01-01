# Food workspace — folder pointer

`/food` (B568400) — a private, personal place-tracker, completely unrelated to the Site
Planner. The owner: track the places he's eaten, on a map, click a pin to log what he had,
rate it, note the cost. Internal id `food`, route `#/food`, chili-red accent `--accent-food`.

**⛔ BUNDLE ISOLATION is this module's one hard rule.** Nothing under `src/workspaces/food/`
may import from `src/workspaces/site-planner/` — not the Supabase client, not a util, nothing.
That's why `lib/supabaseClient.js` reaches the ONE shared client (the shared Supabase client module, which imports only supabase-js — audit batch I1) and never the site-planner one: an edge into site-planner would hoist this module's bytes onto the Site route, and the owner was
explicit that a restaurant tracker may not cost that route a single byte. `FoodApp.jsx` is its
own `React.lazy` entry in the app Shell's workspace registry, measured separately forever as
`foodRouteJsBytes` (the bundle-metrics module's `ROUTE_KEYS`).

**Data has two very different shapes, and the RLS split follows the shape:**
- `food_places` — the reference snapshot. **Public read, service-role write only** (same
  design as the site-planner's `thoroughfare_segments` reference table) — loaded once (not a
  live API call) from Overture Maps' open Places dataset by `scripts/load-food-places.py`,
  filtered to the registered metros (`METROS` in the script: Houston, Dallas-Fort Worth, Austin, Maui, Philadelphia MS, Tahiti, Bora Bora, Tulum, Joao Pessoa; a new town is ONE config row, then load its CSV into production, see `db/food_places_philadelphia_ms.sql` and `db/food_places_tahiti_bora_bora.sql` for the pattern) and to the `food_and_drink` taxonomy group. A town outside every metro box shows no snapshot pins (only the live OpenStreetMap search + manual pins). Re-run that script
  once or twice a year to refresh it; it is documented in its own header, including why it's
  Python and not Node (remote GeoParquet row-group pruning needs pyarrow's column stats).
- `food_visits` — the owner's own log (rating, cost, what he had, notes). **Owner-only RLS**,
  the exact own-row shape as the site-planner's `profiles`/user-prefs tables
  (`(select auth.uid()) = user_id`, `to authenticated`, no anon policy at all). Deliberately
  **not** covered by the site-planner's default-team-sharing path (B326416) — this table has no
  `project_id` and joins nothing team-shaped, so it's exempt by construction. Proven with a
  self-rolling-back SQL test (`db/test/food_rls.test.sql`): anon sees zero visits, a second
  signed-in user sees zero of the owner's visits and can't update them either.
- `food_dishes` (B1873008, 2026-09-27) — per-dish ratings on a visit: name, course, score
  (numeric(3,1), HALF-point steps, 1.0–10.0 — the owner's own original scale, distinct from
  `food_visits.rating`'s later-widened quarter-point steps), order_again, price_cents, note.
  Owner-only RLS, own-row, the same four-policy shape as `food_visits`. `place_id` is
  **denormalised from the visit by a DB trigger** (`food_dishes_before_write()`) — never trusted
  from the client, and it raises loudly on a forged/cross-user `visit_id` rather than writing a
  wrong value. `food_visits.rating`/`what_i_had`/`what_was_good` are **never touched** by this
  table — a dish's score is its own; see `lib/dishAggregates.js`'s own header. Also finally wires
  up `food_dish_wishlist`'s UI (auto-marks a matching open entry done on save) — the piece NEW-3
  below deliberately held back.
- A **manual pin** ("no dataset has the taco truck") is a `food_visits` row with `place_id`
  null and `custom_name`/`custom_lat`/`custom_lon` set — never a row minted in `food_places`,
  which stays service-role-write-only. `lib/foodStore.js`'s `manualPinsFromVisits` groups a
  user's manual visits by (name, rounded lat/lon) so a second visit at the same spot is a
  click on the same pin, not a new one.
- `food_wishlist` (B669312) — a THIRD table: "want to try" flags. Owner-only RLS, own-row, same
  shape as `food_visits`. A flag can't live on `food_places` (no `user_id`) and can't be a
  `food_visits` row (a want-to-try place has zero visits by definition — a row there would
  corrupt every visit count/average). One row per (user, place) or (user, manual pin), enforced
  by a unique index, not just the UI. The flag clears automatically the moment a real visit is
  logged (`FoodApp.jsx`'s `submitVisit`). The "flagged" state is a plain client-side Set built
  from one small bulk fetch (`fetchAllWishlist`), exactly like `loggedPlaceIds` already is for
  visits — no RPC join, so `food_places_in_bounds_sampled`/`food_places_search_by_name` are
  untouched.
- `food_dish_wishlist` (NEW-3, 2026-08-23) — a FOURTH table: DISH-level "want to try" on a place
  he's already visited (place-level `food_wishlist` above is meaningless once visited — the
  panel hides that toggle then; a dish list replaces it). Owner-only RLS, own-row, PLUS an update
  policy (unlike `food_wishlist`) since striking a dish "done" is an in-place update. Many rows
  per place (one per dish), unique per (user, place, dish) case/whitespace-insensitive.
  `lib/foodStore.js`'s `fetchAllDishWishlist`/`addDishWishlist`/`removeDishWishlist`/
  `markDishDone`/`dishWishlistByPlaceId`/`dishWishlistByManualKey` — data layer + RLS shipped and
  proven (`db/test/food_rls.test.sql` tests 12-16); the VisitPanel UI wiring is now shipped by
  B1873008 (above) — saving a real dish under "Dishes" auto-marks a matching open entry done.
- **Fallback for what the snapshot misses:** `lib/overpass.js` queries OpenStreetMap's
  Overpass API — free, no key. Cached per bbox for the session and **never called from a
  pan/zoom handler**, only from an explicit "search live for more here" press (`FoodMap.jsx`)
  — the fair-use ask is "don't hammer it", and an automatic re-query on every drag would.

**Files**
- `FoodApp.jsx` — workspace root (lazy chunk). Owns view state (map/list), the visit CRUD
  flow, and the manual-pin drop flow. No projects, no cross-workspace navigation — this module
  is deliberately outside the Site Planner's project model.
- `components/FoodMap.jsx` — MapLibre GLOBE (owner 2026-12-08, "just go for the globe thing"; no tilt, no terrain; flattens to the ordinary map at street level), pins are one GeoJSON source drawn by `lib/foodPins.js`, `lib/foodMapProbe.js` is the Leaflet-vocabulary test shim (`window.__foodMap`, zoom in Leaflet numbers; `.gl` is the real map), shared pieces (in src/shared: the GL basemap style builder, the aerial tile protocol that repairs gray placeholder tiles, the lazy MapLibre loader, the GL locate control); browser harness is the verify-food-globe script in ui-audit; basemap = Satellite (photo only, default) or Hybrid, defined in the shared basemaps registry under src/shared/ (NEW-1/B2025280 — never inline a tile URL here)
  (not SVG — the snapshot query can return up to ~2,000 points). Logged vs not-yet-logged vs
  manual pins are three distinct colors, per the brief.
- `db/food_browse_qualify_gis_operator.sql` + `db/test/food_browse_rpc.test.sql` (B2079808) — the browse RPC's PostGIS operator must stay `OPERATOR(extensions.&&)` under its pinned search_path (a bare `&&` broke every browse call); a failed browse shows "Couldn't load restaurants here — Retry" and logs to `client_errors` via `foodStore.reportBrowseError` (food's own client, never shared telemetry).
- `components/VisitPanel.jsx` — click a pin, see past visits, log another. A right-side panel,
  never a dialog box (`window.prompt`/`confirm` are banned app-wide).
- `components/VisitList.jsx` — every visit, searchable by name, sortable by date/rating/cost.
- `components/DishesSection.jsx` (B1873008; rewritten 2026-10-20, see the restaurant panel redesign entry below) — the place-detail dish list
  (sectioned by eat-again), its inline "+ Add a dish" row, and the `DishSheet`. Also mounts inside an editing `VisitCard` for
  the "add dishes under this visit" flow.
- `lib/keyboardInset.js`, `lib/draftDishes.js`, `lib/noAutofill.js` (B2057920, "Food on a phone") — the
  covered-by-keyboard height from `visualViewport` (BottomSheet lifts by it), the dishes typed into a
  NEW visit before it exists (`FoodApp.submitVisit` writes the visit then each dish, all-or-nothing),
  and the non-standard `x-food-*` autocomplete token + non-contact `name` props every free-text field spreads (a source sweep in
  foodPhone.test fails a field that doesn't, or whose name/placeholder/aria-label reads as a contact field). ⛔ B2046224 ×2:
  the layout height comes from a fixed-position probe, NEVER `innerHeight` (on iOS it moves both ways). ⛔ ×3: while a
  field has focus the sheet pins to the VISUAL viewport's own box (no layout-height math can open a map gap), hangs a
  sheet-coloured skirt under itself, tucks "Log a visit" and every sticky bar (`data-typing`), reveals the field's whole
  `data-edit-card`; the map host is `isolation: isolate` so map controls never draw over it. The PICTURE harness —
  full app, iOS keyboard + accessory bar drawn, GAP/CARD/CONTROLS/OVERLAY asserted, screenshots — is
  verify-food-ios-screens (ui-audit); verify-food-ios-keyboard is the fixture-page check. There is NO "What I had" input any more; old
  visits' saved `what_i_had` text stays readable and is never rewritten. Visit Food/Ambiance ratings are ONE quarter-step
  slider (1-10) on every device — `lib/ratingScale.js`, `## Owner product constraints` #16 (never tap buttons); the dish score is
  also one slider on a phone. Open forms (`data-sheet-form`) hide the "Log a visit" bar; the sheet's drag engine + release rule are
  `BottomSheet.jsx` + `lib/bottomSheetSnap.js`; harness: verify-food-rating-and-sheet (ui-audit). Phone harness:
  verify-food-visit-phone (ui-audit) + its food-panel fixture page.
- `lib/phoneLayout.js` + `components/SideDock.jsx` (B2046224 ×4, `## Owner product constraints` #17) — a phone held SIDEWAYS (one query: landscape + short + touch) gets the place card as a RIGHT-docked side panel instead of the bottom sheet, `AppHeader`'s opt-in `singleRow` (one compact header row), and `FoodMap`'s `landscape`/`sidePanelPx` props: a pick centres its pin in the map LEFT of the card (`frameSelected`, exact on a fresh pick, only-if-hidden after a rotation), the chip stack and basemap toggle sit in the visible part, controls clear the notch. The card measures its own width and tells the map (`onSideWidthChange`) and the global help button (`bottomSheetTracker.publishSideDockWidth`) so nothing sits on its "Log a visit" bar (the bar is the LAST item and the content fills the card, so it is always on the card's bottom edge). Keyboard up: the card pins to the visual viewport like the sheet. Harness: verify-food-landscape (ui-audit; WebKit iPhone 15/SE landscape + portrait + rotation, Chromium for injected safe-area insets; red on main, green on the fix; `--live=<url>` logged out and `--signed-in=<url>` as the test account for a deployed build).
- `lib/draftStore.js` (V1476080 step 6, found live 2026-10-08) — the panel-owned draft store (`createDraftStore`, `DraftStoreContext`, `useDraftField`): `VisitPanel` returns a DIFFERENT parent per layout (SideDock / BottomSheet / desktop rail), so rotating the phone REMOUNTS the card and used to wipe a half-typed visit, edit and add-a-dish row. The form fields and the open dish row are `useDraftField` (a `useState` that reads/writes the store); an explicit Cancel or opening a form clears its key; the store dies with the panel. Focus is not carried (the keyboard closes, the text stays). Guards: the foodDraftStore unit test + verify-food-visit-phone arm 6 (red on main); the deployed-site check is verify-food-signed-in-live.
- `components/CloseX.jsx` (NEW-4, 2026-10-11) — THE one close / remove ✕ in /food: a bare glyph, no circle, 44-square touch target; the place card Close, the dish-row remove, the dish editor close and the list-row remove all render it. `components/BottomSheet.jsx` (NEW-3/NEW-5, 2026-10-11): content is `touch-action: pan-y` + `overflow-x: hidden` and a sideways nudge is put back and recorded (`foodStore.reportSheetSideways`, source `food:sheet-sideways`); drag = 56-high handle zone + the header (`data-sheet-grab`) + the list when at its top (2px tolerance), starting from the DRAWN height; a rating slider is never a drag start. The new-visit dish rows carry the Yes/Maybe/No `OrderAgainControl` (exported from `DishesSection.jsx`); there is no "What was good" input any more (saved text stays read-only). Harness: verify-food-visit-sheet-touch (ui-audit; Chromium + CDP touch, known-answer arm; WebKit is not installable in the sandbox).
- **Visit sheet header / chips / form order (NEW-1..6, B2444752–B2444757, 2026-10-23)** — `BottomSheet.jsx`: the handle's TOUCH zone is still 56 (`HANDLE_ZONE_PX`) but its bar sits at the TOP and the zone's lower `HANDLE_OVERLAP_PX` (32) overlaps the header (negative margin), so the title starts ~28 below the sheet's top edge; `handleHeight()` counts only the layout part; the touch path treats the top 56 as a grab whatever is under it (a visible rating slider still wins). The ✕ rides the title's FIRST line (`PanelHeader` flex-start). `lib/chipStyle.js` (`chipBox`) is the ONE box for every pill / badge / readout (explicit height, `inline-flex` centred, `line-height:1`, horizontal padding only, `data-chip`) — never a baseline-aligned `inline-flex` + `minHeight` again. `lib/textEntry.js` (`opensKeyboard`) keys the sheet's / dock's `typing` state: a focused rating slider is NOT typing (it un-pinned the Save row). `VisitForm` order: Food, Ambiance, dishes, Date, Cost, Notes, Would return, actions (one form serves new / edit / manual pin). The Date field is `.food-date-input` (global stylesheet). Guards: the foodVisitSheetLayout unit test; harness verify-food-visit-sheet-layout (ui-audit; WebKit + Chromium, iPhone 15 + Pro Max, ink measured from pixels, known-answer arm) next to verify-food-visit-sheet-touch.
- **Place card type scale / one left edge / one add-a-dish (NEW-1 / NEW-2, B2449744 / B2449745, 2026-10-27)** — `lib/foodType.js` is the ONE place for the card's text and spacing: four sizes (title 20 · body 13 · caption 12 · ONE caps label 10.5 bold, secondary colour), `COLUMN_X` 16, `GROUP_STEP` 16, `ITEM_STEP` 4; `components/SectionLabel.jsx` is the one section header (What to order · Maybe · Skip ▾ · Visits; a collapsible one is a 44-tall button, chevron on the same right edge as every row's ›, `font: inherit` BEFORE the label size or a `<button>` draws the browser's 16). The red dot HANGS in the gutter (absolute) so every block starts on one edge; dish rows are flat (no inset box); a visit row = quiet date + bold scores (`restaurantPanel.visitRowParts`). A new text style on the card is a new entry in `foodType.js`, never a literal at the call site. While a visit form (new or edit) is open `VisitPanel` passes `hideAdd` to `DishesSection`, so exactly ONE add-a-dish control is on screen. Guards: the foodPlaceCardType unit test; harness verify-food-place-card-type (ui-audit; fixture `makeFixture({ aburi: true, dishes: true })`; WebKit + Chromium × 393 / 430 + desktop; `--live` seeds the same card on the test account).
- `lib/sliderGesture.js` (2026-12-05, replaced the old scroll-guard hook) — the rating slider's gesture rules. The old guard let the native range commit on touch-start, then PUT BACK the pre-touch value on a vertical drift (null for an unrated slider = the rating vanished). Now `RatingSlider` drives the drag from POINTER events on a wrapper (`.food-rating-hit`, the input is `pointer-events:none` but stays the keyboard / .fill() control): a touch commits nothing until it is a sideways drag (locks + captures) or a tap (rates where it landed); a vertical swipe is the browser's (pointercancel) and nothing was committed, so nothing is reverted. A press on the thumb grabs it without a jump; the thumb grows while dragging. Guards: the foodSliderGesture unit test + verify-food-slider-touch-stick (ui-audit) (Chromium CDP touch; iOS Safari's own behaviour is a real-finger step).
- `components/RatingSlider.jsx` (NEW-2, 2026-10-11) — THE one rating control: Food, Ambiance and every dish score (`ScoreMeter.jsx` is a
  thin wrapper that adds the "Score" caption and the dish test ids). Native range input restyled by the `.food-rating-slider` rules in the global stylesheet:
  1-10, step 0.25, whole row is the grab target, thumb + tick row share one inset so each tick is centred under its value, no -/+.
  Pure scale math in `lib/ratingScale.js`. Guards: the foodRatingSlider unit test + verify-food-rating-slider (ui-audit, Chromium 390 wide).
- **Taps answer at once (2027-01-01, owner: "it almost seems like it doesn't log it for a second")** — `FoodApp` puts a write on screen BEFORE the request (visit + dishes, want-to-try, list membership, deletes), swaps in the row the write RETURNS (no re-reads), and rolls back out loud on failure. A new visit closes its form on tap with "Saving visit…" (`onAccepted`); a refusal reopens it with the drafts, or — card already closed — shows the `food-save-failed` retry bar. Writers take the user id from `getSession()`, never `getUser()` (a network call per write); a visit's dishes are ONE `insertDishes`. Harness: verify-food-tap-speed (ui-audit).
- `lib/foodStore.js` — the one seam to Supabase: place/visit queries, visit CRUD, the manual-
  pin grouping and the logged-id set the map colors pins by. Also the dish CRUD (`fetchAllDishes`/
  `insertDish`/`updateDish`/`deleteDish`) — every write strips any client-supplied `place_id`,
  since the DB trigger is the only source of truth for it.
- `lib/dishSuggest.js` + `components/DishesSection.jsx` `DishNameField` (B2268434, 2026-10-17) — a dish is a first-class thing on the place page: TAP a dish row = its DISH SHEET (since 2026-10-20 — history when rated 2+, the full note, Delete at the bottom; the kebab is gone). Adding or re-rating never needs a visit: a rating given from the page hangs off the most recent visit but is dated by `food_dishes.rated_on` (nullable date; null = the visit's own `visited_on` — `dishAggregates.dishDate` is the ONE answer to "when was this scored"); ratings of one dish are grouped by case/space-blind name, latest wins, the rest are history. The name field offers dishes already saved here (misspelling-tolerant, `fuzzyNameScore`) and picking one fills the exact name + carries its note/eat-again; a RENAME (`FoodApp.saveDish` → `updateDishes`) rewrites every rating row of the dish, never just the latest. The log-a-visit dish rows get the same suggestions + a Note field (B2268435); a dish note is shown on one truncated line on the row and in full in the panel.
- Save lands on the page (B2268433): a confirmed visit save CLOSES the form (`VisitPanel.handleSaved`), scrolls the card to the top and shows "✓ Visit saved · N dishes · Edit visit" (`FoodApp.savedNotice`, 7 s); a brand-new pin opens as its manual pin instead of closing; an edit shows "✓ Changes saved". Never a cleared form inviting another visit. Harness (live, test account): verify-food-dishes-phone (ui-audit).
- `components/BottomSheet.jsx` drag engine (B2243588 ×2, 2026-10-17): the finger moves a TRANSFORM written straight to the element (box made as tall as the tallest stop + `RUBBER_CAP` once at drag start via `flushSync`; no render, no layout, no map re-render per move), release converts back to a plain height and glides to the resolved stop; past an end stop it rubber-bands (`dragVisibleHeight`); the header is `touch-action:none`; with the KEYBOARD UP the sheet follows a pull down and a real pull/flick puts the keyboard away (it used to ignore the finger entirely — the likely "doesn't move" report); a drag the sheet did not follow leaves a `food:sheet-stuck` row (`foodStore.reportSheetStuck`). Harness: verify-food-sheet-drag (ui-audit; WebKit synthetic touch + Chromium CDP touch, `--live`).
- **Restaurant panel redesign (NEW-1 / NEW-2, B2365312 / B2365313, owner-approved mockup 2026-10-20)** — `lib/restaurantPanel.js` (pure: `formatRating` = `dishAggregates.formatScore`, the ONE rating formatter — 8.25 / 8.0 / 9.5 everywhere; `dishSections` = WHAT TO ORDER (yes) · MAYBE (maybe / unanswered) · Skip (no, collapsed), each by score; `dishSubline` = note / "Was 7.5 · up from last time" / "Add a note"; `visitRowLabel`, `visitsToShow` (2 + "Show N more")), `lib/formatPlace.js` `formatCuisine` (drops "Restaurant"), `db/food_place_prefs.sql` (the PRICE LEVEL column is stored but HIDDEN everywhere since 2026-12-29, B2671470 — never show $ signs again without a looked-up source; one row per restaurant — a user-owned table because `food_places` is service-role-write-only; `foodStore.fetchAllPlacePrefs` / `upsertPlacePref`; FoodApp writes it optimistically and REVERTS + says so on failure), `components/DishesSection.jsx` (the dish list IS the order — no "The order" card, Copy, Sort or per-row ⋮; `DishSheet` = back / Done, editable name, the one slider, Yes · Maybe · No, note, history only with 2+ ratings, Delete at the bottom), `components/VisitPanel.jsx` (name + plain ✕ on one line, "<cuisine> · <city>", grey "<street> · Directions", score pills + "+ List" pill (`AddToListControl variant="pill"`), compact one-line visits with Delete inside the edit form, "Log a visit" the LAST item + sticky on every layout). Guards: the foodRestaurantPanel unit test; harnesses verify-food-restaurant-panel (ui-audit, `--live`; WebKit iPhone 15 + SE, portrait + landscape) and verify-food-dishes-phone (ui-audit, `--live`; the dish flow through the sheet).
- **Sheet height and the pinned bar (2026-12-25, owner screenshot after logging Phat Eatery)** — the sheet's height is content + `chromeHeight()` (handle + the bottom SAFE AREA; without the inset the last visit hid behind "Log a visit" on every real iPhone, invisible in WebKit-on-Linux where the inset is 0). The lowest stop includes the bar. The sticky header paints `HEADER_SKIRT` over whatever follows it: a boxed block right under the header starts lower than that. Harness: verify-food-saved-card (ui-audit; Chromium with an injected safe area, `--live`).
- **One dish form (2026-12-25)** — `DishFields` in `components/DishesSection.jsx` is the ONLY place a dish's name, score, eat-again and note are entered: a row in the visit form, "+ Add a dish" and the dish sheet all render it (a new door must too). The sheet only edits: "Rate again" is gone (owner), a new rating comes from logging a visit or "+ Add a dish". No Course / Price boxes (nothing ever displayed them; stored values are kept through a re-rate). Harness: verify-food-one-dish-form (ui-audit).
- `lib/dishAggregates.js` (B1873008) — pure reads over already-fetched `food_dishes` rows: latest-
  score-wins grouping, "best dish here," "the order," a visit's own mean dish score. No Supabase
  import, no write call — the one file that proves a dish score can never overwrite a visit rating.
- `lib/foodLists.js` + `lib/pinKeys.js` + `components/ListChips.jsx` / `ListPanel.jsx` / `AddToListControl.jsx` + `db/food_lists.sql` (NEW-1 / B2088288) — NAMED RESTAURANT LISTS ("Lunch @ Work"). A grouping orthogonal to status: `food_lists` + `food_list_items` (place_id OR manual pin, unique per list; owner-only RLS; a composite (list_id, user_id) FK so nobody can add to another user's list; delete cascades on list_id only). Status is DERIVED (`statusOf`: visit = been, `food_wishlist` = want, else unmarked) and never stored; "Been" is a read-only tag, "Want to try" toggles the existing wishlist. The pure logic (name uniqueness, identity collapse through `canonicalIdentity`, picker rows, emphasis keys) has no Supabase import; `pinKeys.js` is the one manual-pin key. The chip strip + the selected list's card FLOAT on the map (never in the header — it must not push the search field or Map|List off screen; steps aside on an upright phone while a place card is open). Map emphasis (`FoodMap` `emphasisKeys`): on-list pins grow + ring + always-on name, his other saved pins one size down, pin colour is the rating ramp and is never touched, browse dots untouched; with All selected the map is unchanged. A restaurant is never created from a typed name. Harness: verify-food-lists (ui-audit) + the shared foodListsKit rows inside verify-food-phone / verify-food-landscape; the fixture's list/wishlist tables are stateful.
- `lib/overpass.js` — the Overpass fallback (see above).
- `lib/searchQuality.js` (B709696/B709697, 2026-08-23) — filters/ranks the whole-snapshot search
  RPC's candidates before they reach the dropdown: a word-coverage "strong match" gate (so a
  query with no real match shows the no-match state instead of ten fuzzy-similarity results),
  registry-name and confidence de-ranking, corrupted-concatenated-address exclusion, and
  near-duplicate (same real-world spot, multiple sources) collapse. Pure JS, no Supabase import —
  see its own header for the production-measured reasoning behind every threshold.
- `lib/placeIdentity.js` (B2046224) — pure "is this a restaurant he ALREADY has?": normalised-name
  (case/apostrophes/punctuation/diacritics-blind) AND within 300 m — never name alone (chains) or distance
  alone. `mergeSearchRows` gives the search dropdown ONE row per restaurant (a snapshot hit that is really
  his manual pin shows as the pin), `findExisting` backs `FoodApp.openPlace`, and `addressKey` (B2070432) makes same name + same street address one place even when a source geocoded it kilometres off; `canonicalIdentity` is the
  SAVE-PATH GUARD every visit save and want-to-try flag resolves through, so no route mints a second record.
- Phone behaviour (B2046224): the toolbar is exactly one screen wide on a narrow viewport (search field flexes,
  pin button reads "Pin") so focusing it can't scroll the header row; `FoodMap`'s flyTo has NO horizontal shift on a
  phone (the panel is a bottom sheet) and re-centres above the sheet once it reports its height. Real-browser proof:
  the verify-food-phone harness in the repo-root ui-audit folder (WebKit iPhone descriptors + its foodFixture helper, a fully mocked signed-in
  Supabase — build with `VITE_SUPABASE_URL=https://plnrtestfood123456.supabase.co VITE_SUPABASE_ANON_KEY=fixture-anon`).
- `lib/searchSession.js` (B2069808) — the search box's request side: cancels the in-flight RPC on a newer query (AbortController), drops out-of-order answers, caches per query + map centre; `carryOverRows` keeps already-loaded rows on screen while the next answer is pending. Pure JS. The RPC body is `food_places_search_by_name_fast` (distance only on rows that can make the cut — see db/food.sql).
- `lib/searchProximity.js` (B2051664) — orders the merged search list (saved + snapshot + live) nearest the visible map first (B2070432: his saved places that really match LEAD, wherever the map looks): text band (exact name/address on top) → in-view → distance from centre, with a small head start for his own places. A bias, never a filter; client-side because the RPC has no viewport parameter. Pure JS. B2155616: also a typo-tolerant name score (`fuzzyNameScore`) so a misspelled query still ranks the nearby real place first; the RPC pool also carries the 40 nearest candidates. B2155616 ×2 (2026-10-11): `nameEquivalent` — rows whose WHOLE name is the query up to punctuation/doubled letters (or one edit for 7+ letter queries, or a branded chain location starting with it) form ONE top group where in-view/distance decide, so a far stray spelled like the typo can't lead; city-only/registry rows sort last inside it. Live check: the repo-root ui-audit typo-search harness (verify-food-typo-search, 22 cases incl. far-exact controls).
- `lib/warmSearch.js` (B2021648) — once per page load: preconnect to Supabase, resolve the auth session, one throwaway search, so the FIRST real search isn't the slow one. Fire-and-forget.
- `lib/supabaseClient.js` — a thin re-export of the shared client. See BUNDLE ISOLATION above.
- `db/food.sql` — the applied migration (production, `lyeqzkuiwngunutlkkmi`). `db/test/food_rls.test.sql` — the RLS proof.

**Explicitly out of scope** — do not build, do not scaffold: photo upload, sharing/social,
other people's reviews, recommendations, any AI, offline/PWA mode. If a future ask needs one of
these, it's a new decision, not an extension of this module.
- the shared dismissKeyboard helper (shared ui, coarsePointer module) (2026-12-25, "close the keyboard after I pick a result") — on a TOUCH device (`pointer: coarse` only; a mouse keeps focus for keyboard-only use) the focused text field is blurred when typing is clearly finished: picking a search result, the Search key, "Drop a pin"/live search, a finger starting to drag the map, Log/Save/Cancel on the visit form, a dish's Save/Cancel (NOT "save and add another"), Enter in the new-list boxes. Never call it where he is still typing. Harness: ui-audit verify-food-keyboard-dismiss (WebKit phone + desktop Chromium; checks focus, not the real iOS keyboard).
