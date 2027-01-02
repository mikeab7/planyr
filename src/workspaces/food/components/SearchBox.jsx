/* SearchBox — ONE control (owner, 2026-08-18: "do NOT build a filter panel... if you think one
 * is needed, say so and stop" — no facets, no sort controls, no distance slider here).
 *
 * Searches the WHOLE 100,000+-place, three-metro snapshot by name, never scoped to the current
 * viewport ("the entire point of search is finding a place you cannot see") — backed by
 * `food_places_search_by_name` (db/food.sql), a debounced trigram lookup over a GIN index.
 * Results are ordered nearest the visible map first (B2051664, lib/searchProximity.js); his own
 * places (manual pins + anywhere he's logged) carry a "Been here" mark and a small distance head
 * start, not an absolute first place.
 *
 * ⛔ THE RESULTS PANEL IS AN AnchoredMenu (fixed 2026-08-18, B632176 — read before ever going back
 * to a plain `position: absolute` div here). Shipped absolutely-positioned inside this
 * component's own DOM tree first; the owner's colleague measured it live and found the results
 * genuinely rendered, styled, and populated (five "Torchy's Tacos" matches in body.innerText)
 * but VISUALLY CLIPPED TO NOTHING — the header toolbar row is `overflow: hidden` (load-bearing
 * for its OWN layout), and a dropdown nested inside it is clipped the instant it grows past that
 * row's height, no matter how high its z-index goes (raising z-index cannot fix an ancestor
 * OVERFLOW clip — that's a completely different CSS mechanism). This repo already solved exactly
 * this class of bug once (`shared/ui/AnchoredMenu.jsx`, built for the Layers panel's RowInfo) —
 * a portal to `document.body`, positioned via `getBoundingClientRect` off the input, escapes
 * every ancestor's overflow/stacking context at once. Reused verbatim here, not reinvented.
 *
 * THE MAP FOLLOWS THE BOX (owner 2026-12-31, "work like Google"): the matching rows are reported up (`onMatches`) and the map
 * draws only those; the Search key closes this list and frames the matches (`onFrameMatches`); the ✕ clears the search and every
 * pin comes back. See lib/searchMatches.js.
 *
 * The dropdown (fly-to-and-open results, the live-Overpass fallback, the drop-a-pin escape
 * hatch) only matters in MAP view — there's a map to fly. In LIST view, this same input just
 * feeds FoodApp's shared `query` state straight into VisitList as a plain text filter over his
 * own visit history ("filter the list rather than fly the map") — no separate second search
 * box, no separate RPC call; `view === "list"` skips the snapshot lookup entirely.
 */
import { noAutofill } from "../lib/noAutofill.js";
import { chipBox } from "../lib/chipStyle.js";
import { useEffect, useMemo, useRef, useState } from "react";
import AnchoredMenu from "../../../shared/ui/AnchoredMenu.jsx";
import { rankSearchCandidates } from "../lib/searchQuality.js";
import { mergeSearchRows, normalizeName } from "../lib/placeIdentity.js";
import { narrowMatches, nameLinesUp } from "../lib/searchMatches.js";
import { experienceSearchRows, kindOf } from "../lib/experiences.js";
import { lookupPlaces } from "../lib/placeLookup.js";
import CloseX from "./CloseX.jsx";
import { currentKeyboardInset } from "../lib/keyboardInset.js";
import { isIosLike } from "../../../shared/ui/noAutofill.js";
import { rankByProximity } from "../lib/searchProximity.js";
import { createSearchSession, carryOverRows } from "../lib/searchSession.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { dismissKeyboard, isCoarsePointer } from "../../../shared/ui/coarsePointer.js";
import { SIZE, useListboxNav, listboxRowStyle } from "../../../shared/ui/controls.jsx";

const DEBOUNCE_MS = 120; // NEW-1: was 220 — the server answers in tens of ms now, so the wait should not be the slow part
const MIN_QUERY_LEN = 2;
const SHOWN_CAP = 10;
const IOS_ACCESSORY_PX = 56; // the ∧ ∨ ✓ bar iOS floats over the page just above its keyboard

// NEW-1 (food controls) — a standalone text field is `md` at the app's standalone-control height and
// padding (SIZE.md), exactly like the Button beside it in the toolbar — it was a 999 pill with its own
// padding, so it disagreed with its neighbour on shape AND padding. It takes the row's remaining width
// (flex, no fixed 220) so on a phone it can never run off the screen's right edge.
function fieldStyle() {
  return {
    boxSizing: "border-box", height: SIZE.md.height, padding: SIZE.md.padding, borderRadius: RADIUS.md,
    border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)",
    font: "inherit", fontSize: SIZE.md.fontSize,
  };
}

// Punctuation/case-blind: "daon" finds a manual pin saved as "DAO'N" or "DAO’N" (B2046224).
const nameMatches = (name, q) => (name || "").toLowerCase().includes(q) || (normalizeName(q) !== "" && normalizeName(name).includes(normalizeName(q)));

export default function SearchBox({
  query, onQueryChange, view, loggedIds, wishlistIds, existing, bounds,
  searchSnapshot, onSelectPlace, onSelectManualPin, onFlyTo,
  onRequestLiveSearch, overpassPlaces, onStartDropPinFor, onMatches, onFrameMatches, onListOpenChange,
  experiences = null, onSelectExperience, hiddenExperienceIds = null,
  onAddLookup = null, planName = "", focusRef = null, lookup = lookupPlaces,
}) {
  const [snapshotResults, setSnapshotResults] = useState([]);
  const [answeredFor, setAnsweredFor] = useState(""); // the (trimmed) query `snapshotResults` answers
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false); // the search itself errored: say so, never "No matches"
  const [retry, setRetry] = useState(0);
  const submittedRef = useRef(false); // Search was pressed; act on it once the answer is in
  const [open, setOpen] = useState(false);
  const [liveState, setLiveState] = useState("idle"); // idle | pending | done
  // "Look it up everywhere" (lib/placeLookup.js): any park, trail, town or hotel in the world, so he adds places himself.
  // ONLY on an explicit press, never as-you-type (the geocoder's fair-use rule). The answer belongs to the query it was asked for.
  const [look, setLook] = useState({ state: "idle", q: "", rows: [], adding: "" }); // idle | pending | done | failed
  const debounceRef = useRef(null);
  // NEW-1: one session per box — cancels the in-flight request on a newer keystroke, drops out-of-order
  // answers, and remembers recent answers (same query + same map centre) for instant repeats.
  const session = useMemo(() => createSearchSession({ run: searchSnapshot }), [searchSnapshot]);
  useEffect(() => () => session.cancel(), [session]);
  const inputRef = useRef(null); // AnchoredMenu's anchor — the portal positions off this
  // The plan card's "+ Add a place" puts the cursor here. A plain function call, so it runs INSIDE the tap (iOS raises the
  // keyboard only for a focus made during the gesture itself).
  useEffect(() => { if (!focusRef) return undefined; focusRef.current = () => { inputRef.current?.focus(); setOpen(true); }; return () => { focusRef.current = null; }; }, [focusRef]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  // The current map view's midpoint — breaks a chain search's identical-similarity ties by
  // distance instead of alphabetically (see foodStore.searchPlacesByName's header).
  const center = bounds ? { lat: (bounds.south + bounds.north) / 2, lon: (bounds.west + bounds.east) / 2 } : null;

  // Debounced whole-snapshot search — MAP view only; LIST view never fires this RPC at all.
  // A repeat of a recent query (same map centre) answers from the session cache with no wait and no
  // request. Otherwise the answer is awaited — but the dropdown never blanks meanwhile: his saved
  // places and the rows already loaded stay on screen (see `visibleSnapshot` below).
  useEffect(() => {
    if (view !== "map") return undefined;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (trimmed.length < MIN_QUERY_LEN) {
      session.cancel();
      setSnapshotResults([]); setAnsweredFor(""); setLoading(false); setFailed(false); setLiveState("idle");
      return undefined;
    }
    // B709697 — exclude the RPC's own weak/corrupted candidates and rank the rest (see
    // lib/searchQuality.js for why this is word-coverage + de-rank, not a similarity cutoff).
    // A place he's already logged or flagged never gets filtered out by this — the search box
    // must always resolve back to the exact place his own visit/flag history points at.
    const land = (data) => {
      const protectedIds = new Set([...(loggedIds || []), ...(wishlistIds || [])]);
      setSnapshotResults(rankSearchCandidates(trimmed, data || [], protectedIds));
      setAnsweredFor(trimmed);
      setFailed(false);
      setLoading(false);
    };
    setLiveState("idle");
    const cached = session.peek(trimmed, center);
    if (cached) { session.cancel(); land(cached); return undefined; }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      const { data, error, stale } = await session.search(trimmed, center);
      if (stale) return; // a newer keystroke already superseded this
      if (error) { if (answeredFor !== trimmed) setFailed(true); setLoading(false); return; } // a re-ask after a pan that fails keeps the answer already shown
      land(data);
    }, DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, view, session, bounds?.south, bounds?.north, bounds?.west, bounds?.east, retry]);

  // Rows to show NOW: once answered, the server's rows; while the next answer is pending, the rows
  // already loaded that still match what is typed — so typing never empties the list.
  const visibleSnapshot = carryOverRows(snapshotResults, answeredFor, trimmed, nameMatches);

  // A live-search press already fired (FoodApp's existing Overpass wiring, reused as-is) —
  // once its results land, filter them by the CURRENT query and fold matches in.
  const liveMatches = liveState === "done" ? (overpassPlaces || []).filter((p) => nameMatches(p.name, q)) : [];

  // ONE merged list across saved pins, snapshot rows and live rows, ordered by the CURRENT map
  // view (B2051664): a strong text match first, then in-view, then nearest the map centre
  // outward — a bias, never a filter (see lib/searchProximity.js). Recomputed every render from
  // the live `bounds`, so a pan re-ranks. His own places keep a small distance head start.
  // Every hand-dropped pin counts: visited, want-to-try, and the ones that are only on a list.
  const manualMatches = view === "map" && trimmed.length >= MIN_QUERY_LEN
    ? (existing || []).filter((e) => e.kind === "manual" && nameLinesUp(trimmed, e))
        .map(({ ref: p }) => ({ ...p, kind: "manual", mine: (p.visitIds || []).length > 0, wishlisted: !(p.visitIds || []).length && !p.listOnly }))
    : [];
  // His saved places that match by name are ALWAYS candidates, independent of the RPC: it returns a
  // capped pool (95 "Roadhouse" rows in the snapshot, 60 fetched), so a saved one can simply be absent.
  const savedPlaceRows = view === "map" && trimmed.length >= MIN_QUERY_LEN
    ? (existing || []).filter((e) => e.kind === "place" && nameLinesUp(trimmed, e))
        .map((e) => ({ ...e.ref, kind: "place", mine: !!loggedIds?.has(e.ref.id), wishlisted: !!wishlistIds?.has(e.ref.id) }))
    : [];
  const snapshotRanked = [...savedPlaceRows, ...visibleSnapshot.map((p) => ({ ...p, kind: "place", mine: loggedIds?.has(p.id), wishlisted: wishlistIds?.has(p.id) }))];
  // ONE row per restaurant (B2046224): a restaurant he already has (manual pin, or a place he's
  // logged/flagged) and the snapshot's own record of the same spot are the same row — the surviving
  // row is the one his visits hang off, so picking it opens the EXISTING restaurant. See
  // lib/placeIdentity.js for the match rule (normalised name + proximity, never name alone).
  const merged = mergeSearchRows({
    manualRows: manualMatches,
    snapshotRows: snapshotRanked,
    liveRows: liveMatches.map((p) => ({ ...p, kind: "live" })),
    existing: existing || [],
  });
  // His own EXPERIENCES that line up lead the list (they are his, and there are few): a trail or a trip is found by the same box.
  const expRows = view === "map" && trimmed.length >= MIN_QUERY_LEN && experiences?.length ? experienceSearchRows(trimmed, experiences) : [];
  // A trip plan can hide some experiences from the map. They are still FOUND here (tagged "Hidden in plan", after the shown ones)
  // so nothing seems lost, but they are not part of what the map draws or frames: the map never zooms to a pin that is not there.
  const expHidden = hiddenExperienceIds?.size ? expRows.filter((r) => hiddenExperienceIds.has(r.id)).map((r) => ({ ...r, hiddenInPlan: true })) : [];
  const expShown = expHidden.length ? expRows.filter((r) => !hiddenExperienceIds.has(r.id)) : expRows;
  const foodMatches = narrowMatches(trimmed, rankByProximity(trimmed, merged, bounds));
  const matches = [...expShown, ...foodMatches]; // all of them: what the map draws
  const results = [...expShown, ...expHidden, ...foodMatches].slice(0, SHOWN_CAP);

  const settled = !loading && !failed && trimmed.length >= MIN_QUERY_LEN;

  // Tell the map. Only a SETTLED answer changes what is drawn, so pins never blink out between keystrokes: until it lands the
  // map keeps the previous answer. A failed search and an empty box both mean "no filter".
  const searching = view === "map" && trimmed.length >= MIN_QUERY_LEN;
  const answered = settled && answeredFor === trimmed;
  const report = !searching || failed ? "off" : answered ? `${trimmed}\n${matches.map((m) => `${m.kind}:${m.id ?? m.key}`).sort().join("\n")}` : null;
  useEffect(() => {
    if (report === null) return;
    onMatches?.(report === "off" ? null : { query: trimmed, rows: matches });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  // The Search key: close the list and show the matches on the map. With no matches the list stays, because that is where
  // "search live" and "drop a pin" are.
  const showOnMap = () => {
    submittedRef.current = false;
    if (!matches.length) return;
    setOpen(false);
    onFrameMatches?.(matches);
  };
  useEffect(() => {
    if (submittedRef.current && answered) showOnMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, report]);
  const submit = () => {
    dismissKeyboard();
    if (!searching) return;
    submittedRef.current = true;
    if (answered) showOnMap();
  };
  const clear = () => {
    submittedRef.current = false;
    onQueryChange(""); setOpen(false); nav.reset();
    if (!isCoarsePointer()) inputRef.current?.focus(); // a phone must not get its keyboard back just for clearing
  };
  const showLiveOffer = view === "map" && settled && liveState === "idle" && results.length < 3 && bounds;
  const showNoResults = view === "map" && settled && results.length === 0 && liveState !== "pending";
  const showDropdown = view === "map" && open && trimmed.length >= MIN_QUERY_LEN;

  useEffect(() => { onListOpenChange?.(showDropdown); }, [showDropdown, onListOpenChange]);
  // On a phone the list ends where the keyboard begins and scrolls inside that, so its last rows are never stuck underneath.
  const [listRoom, setListRoom] = useState(null);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!showDropdown || !vv || !isCoarsePointer()) { setListRoom(null); return undefined; }
    const measure = () => {
      const box = inputRef.current?.getBoundingClientRect();
      const accessory = currentKeyboardInset() && isIosLike(navigator) ? IOS_ACCESSORY_PX : 0;
      if (box) setListRoom(Math.max(120, Math.round(vv.offsetTop + vv.height - accessory - box.bottom - 12)));
    };
    measure();
    vv.addEventListener("resize", measure); vv.addEventListener("scroll", measure);
    return () => { vv.removeEventListener("resize", measure); vv.removeEventListener("scroll", measure); };
  }, [showDropdown]);

  // The iPhone keyboard's own ✓ only blurs the field, which left the list lying over the map. It means "done typing", the same as
  // Search. A blur caused by touching something (a row, the map, the ✕) is that thing's business, and so is leaving the app.
  const lastPressRef = useRef(0);
  useEffect(() => {
    const note = () => { lastPressRef.current = performance.now(); };
    window.addEventListener("pointerdown", note, true);
    return () => window.removeEventListener("pointerdown", note, true);
  }, []);
  const onBlur = () => {
    if (!open || !isCoarsePointer() || performance.now() - lastPressRef.current < 700) return;
    setTimeout(() => { if (document.hasFocus() && document.activeElement !== inputRef.current) submit(); }, 0);
  };

  const selectPlace = (place) => {
    onSelectPlace(place);
    onFlyTo({ lat: place.lat, lon: place.lon });
    setOpen(false);
    dismissKeyboard(); // typing is finished: on a phone the keyboard must not cover the card that just opened
  };
  const selectExperience = (row) => {
    onSelectExperience?.(row.exp);
    setOpen(false);
    dismissKeyboard();
  };
  const choose = (p) => (p.kind === "experience" ? selectExperience(p) : p.kind === "manual" ? selectManual(p) : selectPlace(p));
  const selectManual = (pin) => {
    onSelectManualPin(pin);
    onFlyTo({ lat: pin.lat, lon: pin.lon });
    setOpen(false);
    dismissKeyboard();
  };
  // Up/Down/Enter/Escape over the suggestion rows — the app's ONE shared list behaviour (shared/ui/controls.jsx (useListboxNav)).
  // The two action buttons under the rows (live search, drop a pin) stay mouse/Tab-reachable and are not suggestions.
  const listboxId = useRef(`food-search-${Math.random().toString(36).slice(2)}`).current;
  const nav = useListboxNav({
    count: showDropdown ? results.length : 0, open: showDropdown, setOpen, listboxId,
    onCommit: (i) => { const p = results[i]; if (p) choose(p); },
  });

  const lookFor = trimmed.toLowerCase();
  const lookMine = look.q === lookFor ? look : { state: "idle", q: lookFor, rows: [], adding: "" };
  // Offered only once the ordinary answer has SETTLED: it sits under the rows, and a row arriving above it must never shove it
  // out from under a finger (a failed ordinary search still offers it: it is then the only way to find the place).
  const canLookUp = view === "map" && !!onAddLookup && trimmed.length >= MIN_QUERY_LEN && !loading;
  const runLookup = async () => {
    dismissKeyboard();
    setLook({ state: "pending", q: lookFor, rows: [], adding: "" });
    const { data, error } = await lookup(trimmed, center);
    setLook((cur) => (cur.q !== lookFor ? cur : error ? { state: "failed", q: lookFor, rows: [], adding: "" } : { state: "done", q: lookFor, rows: data, adding: "" }));
  };
  const addLookup = async (row) => {
    if (lookMine.adding) return;
    setLook((cur) => ({ ...cur, adding: row.id }));
    const ok = await onAddLookup(row);
    setLook(ok ? { state: "idle", q: "", rows: [], adding: "" } : (cur) => ({ ...cur, adding: "" })); // added: the next search starts clean
    if (ok) { setOpen(false); dismissKeyboard(); }
  };

  const runLiveSearch = () => {
    dismissKeyboard();
    setLiveState("pending");
    onRequestLiveSearch().finally(() => setLiveState("done"));
  };

  return (
    <div style={{ flex: "1 1 120px", minWidth: 0, maxWidth: 280, position: "relative" }}>
      <input
        ref={inputRef}
        type="search" value={query} data-testid="food-search-box"
        onChange={(e) => { submittedRef.current = false; onQueryChange(e.target.value); setOpen(true); nav.reset(); }}
        onKeyDown={(e) => { if (!nav.onKeyDown(e) && e.key === "Enter") submit(); }}
        {...nav.inputProps}
        onFocus={() => { nav.reset(); setOpen(true); }}
        onBlur={onBlur}
        onClick={() => setOpen(true)} // still focused after Search on a desktop: a click brings the list back
        className="food-search-input"
        placeholder={view === "map" ? (experiences?.length ? "Search places…" : "Search restaurants…") : "Filter your visits…"}
        style={{ ...fieldStyle(), width: "100%", ...(query ? { paddingRight: 34 } : null) }}
        aria-label="Search restaurants" {...noAutofill("place-search")} enterKeyHint="search"
      />
      {query && (
        <span className="food-search-clear"><CloseX onClick={clear} label="Clear search" testId="food-search-clear" size={36} style={{ color: "var(--text-secondary)" }} /></span>
      )}
      <AnchoredMenu
        open={showDropdown} onClose={() => setOpen(false)} anchorRef={inputRef}
        placement="below-left" width={280} gap={4}
        // hoverSafe: not a hover trigger, but its click-away semantics are exactly what a text
        // input needs — no full-viewport interactive backdrop covering the input itself, so
        // clicking back into the box to keep typing/reposition the cursor works normally
        // instead of being swallowed by the backdrop and closing the dropdown first.
        hoverSafe
        panelStyle={{
          background: "var(--surface-raised)", border: "1px solid var(--border-default)", borderRadius: RADIUS.lg,
          boxShadow: "0 10px 28px rgba(0,0,0,0.22)", padding: 6,
          ...(listRoom ? { maxHeight: listRoom, overflowY: "auto", overscrollBehavior: "contain", boxSizing: "border-box" } : null),
        }}
      >
        <div data-testid="food-search-results" id={listboxId} role="listbox" aria-label="Restaurant suggestions">
          {results.map((p) => { const i = results.indexOf(p); return (
            <button
              key={`${p.kind}:${p.id || p.key || p.name}`} type="button"
              {...nav.optionProps(i)}
              onClick={() => choose(p)} data-row-kind={p.kind}
              style={{
                display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, width: "100%",
                textAlign: "left", border: "none", borderRadius: RADIUS.sm, padding: "7px 8px",
                cursor: "pointer", font: "inherit", color: "var(--text-primary)",
                ...listboxRowStyle(i === nav.activeIndex, "var(--accent-food)", "var(--on-accent-food)"),
              }}
            >
              <span style={{ overflow: "hidden", minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.name}{p.kind === "live" && <span style={{ color: i === nav.activeIndex ? "inherit" : "var(--text-tertiary)" }}> (live search)</span>}
                </span>
                {/* THE CITY, so a chain search ("Torchy's") reads as distinct branches, not fifteen
                    identical rows (owner, 2026-08-18) — the full address already carries the city
                    and enough street to disambiguate within it; no separate city field needed. */}
                {p.address && (
                  <span style={{
                    display: "block", fontSize: 11, color: i === nav.activeIndex ? "inherit" : "var(--text-tertiary)",
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}>
                    {p.address}
                  </span>
                )}
              </span>
              {p.hiddenInPlan && (
                <span data-chip="" data-testid="food-search-hidden-tag" style={{
                  ...chipBox(18, 6), flex: "0 0 auto", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em",
                  color: "var(--text-secondary)", border: "1px solid var(--border-default)", borderRadius: RADIUS.sm,
                }}>
                  Hidden in plan
                </span>
              )}
              {p.kind === "experience" && (
                <span data-chip="" style={{
                  ...chipBox(18, 6), flex: "0 0 auto", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em",
                  color: "var(--on-accent-experience)", background: "var(--accent-experience)", borderRadius: RADIUS.sm,
                }}>
                  {kindOf(p.exp.kind).label}
                </span>
              )}
              {p.mine && (
                <span data-chip="" style={{
                  ...chipBox(18, 6), flex: "0 0 auto", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em",
                  color: i === nav.activeIndex ? "var(--accent-food)" : "var(--on-accent-food)",
                  background: i === nav.activeIndex ? "var(--on-accent-food)" : "var(--accent-food)", borderRadius: 999,
                }}>
                  Been here
                </span>
              )}
              {/* Want to try (B669312) — a place that's flagged AND visited reads as visited
                  (p.mine wins, same rule the map pins follow), so this only ever shows on its own.
                  Outlined, not filled, echoing the hollow map-pin treatment for the same flag. */}
              {!p.mine && p.wishlisted && (
                <span data-chip="" style={{
                  ...chipBox(18, 6), flex: "0 0 auto", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em",
                  color: "var(--accent-food)", background: "transparent", border: "1px solid var(--accent-food)",
                  borderRadius: 999,
                  // on the highlighted row (a solid accent fill) the outline chip flips to the on-accent ink so it never vanishes
                  ...(i === nav.activeIndex ? { color: "var(--on-accent-food)", borderColor: "var(--on-accent-food)" } : null),
                }}>
                  Want to try
                </span>
              )}
            </button>
          ); })}

          {/* NEW-1: BELOW the rows, so the arriving answer never shoves what he is looking at. */}
          {loading && <div style={{ padding: "8px 10px", fontSize: 12.5, color: "var(--text-tertiary)" }}>Searching…</div>}

          {failed && !loading && (
            <button
              type="button" onClick={() => setRetry((n) => n + 1)} data-testid="food-search-failed"
              style={{
                display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent",
                borderRadius: RADIUS.sm, padding: "7px 8px", cursor: "pointer", font: "inherit", fontSize: 12.5,
                fontWeight: 700, color: "var(--accent-food-text)",
              }}
            >
              Search didn't load. Try again
            </button>
          )}

          {/* ANY place in the world, one tap to add it. Always offered once something is typed: the rows above only know
              restaurants and what he already saved, so a park, a trail, a town or a hotel is found here. */}
          {canLookUp && lookMine.state !== "done" && (
            <button
              type="button" onClick={runLookup} disabled={lookMine.state === "pending"} data-testid="food-search-lookup" data-state={lookMine.state}
              style={{
                display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent", borderTop: results.length ? "1px solid var(--border-default)" : "none",
                borderRadius: 0, padding: "9px 8px", cursor: "pointer", font: "inherit", fontSize: 12.5, fontWeight: 700, color: "var(--accent-experience-text)",
              }}
            >
              {lookMine.state === "pending" ? "Looking everywhere…" : lookMine.state === "failed" ? "The lookup didn't load. Try again" : `Look up "${trimmed}" everywhere`}
              {lookMine.state === "idle" && <span style={{ display: "block", fontWeight: 400, fontSize: 11, color: "var(--text-secondary)" }}>Parks, trails, towns, hotels, anything with a name</span>}
            </button>
          )}
          {canLookUp && lookMine.state === "done" && (
            <div data-testid="food-search-lookup-results" style={{ borderTop: results.length ? "1px solid var(--border-default)" : "none", paddingTop: 4 }}>
              <div style={{ padding: "4px 8px 2px", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-secondary)" }}>
                Everywhere · tap to {planName ? "add to your trip" : "save as an idea"}
              </div>
              {lookMine.rows.length === 0 && <div data-testid="food-search-lookup-none" style={{ padding: "6px 8px", fontSize: 12.5, color: "var(--text-secondary)" }}>Nothing by that name. Try a fuller name, or drop a pin.</div>}
              {lookMine.rows.map((r) => (
                <button
                  key={r.id} type="button" onClick={() => addLookup(r)} disabled={!!lookMine.adding} data-testid="food-search-lookup-row" data-row-kind="lookup"
                  title={planName ? `Add to ${planName}` : "Save as an idea"}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%", minHeight: 44, textAlign: "left",
                    border: "none", background: "transparent", borderRadius: RADIUS.sm, padding: "5px 8px", cursor: "pointer", font: "inherit", color: "var(--text-primary)",
                  }}
                >
                  <span style={{ overflow: "hidden", minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
                    {r.address && <span style={{ display: "block", fontSize: 11, color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.address}</span>}
                  </span>
                  <span data-chip="" style={{
                    ...chipBox(24, 8), flex: "0 0 auto", fontSize: 11.5, fontWeight: 700,
                    color: "var(--on-accent-experience)", background: "var(--accent-experience)", borderRadius: RADIUS.pill,
                  }}>
                    {lookMine.adding === r.id ? "Adding…" : planName ? "+ Trip" : "+ Save"}
                  </span>
                </button>
              ))}
            </div>
          )}

          {!loading && showLiveOffer && (
            <button
              type="button" onClick={runLiveSearch} data-testid="food-search-live-fallback"
              style={{
                display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent",
                borderRadius: RADIUS.sm, padding: "7px 8px", cursor: "pointer", font: "inherit", fontSize: 12.5,
                fontWeight: 700, color: "var(--accent-food)",
              }}
            >
              Search live for "{trimmed}" nearby
            </button>
          )}
          {!loading && liveState === "pending" && (
            <div style={{ padding: "7px 8px", fontSize: 12.5, color: "var(--text-tertiary)" }}>Searching live…</div>
          )}

          {!loading && showNoResults && !(lookMine.state === "done" && lookMine.rows.length > 0) && (
            <div style={{ padding: "8px" }}>
              <div style={{ fontSize: 12.5, color: "var(--text-tertiary)", marginBottom: 6 }}>
                No matches{liveState === "done" ? ", even live" : ""} for "{trimmed}".
              </div>
              <button
                type="button" onClick={() => { dismissKeyboard(); onStartDropPinFor(trimmed); }} data-testid="food-search-drop-pin"
                style={{
                  display: "block", width: "100%", textAlign: "left", border: "1px dashed var(--border-default)",
                  borderRadius: RADIUS.sm, padding: "7px 8px", cursor: "pointer", font: "inherit", fontSize: 12.5,
                  fontWeight: 700, color: "var(--text-primary)", background: "transparent",
                }}
              >
                Drop a pin for "{trimmed}" — not in any dataset
              </button>
            </div>
          )}
        </div>
      </AnchoredMenu>
    </div>
  );
}
