/* FoodApp — the /food workspace root. A private place-tracker: browse food places on a map,
 * click one to log a visit (rating, cost, what you had, notes), or drop a pin for the taco
 * truck no dataset has. A list view sorts everywhere you've been by rating, cost or date.
 *
 * Deliberately small — this is the whole interaction surface the module asks for, and no more:
 * pan/zoom, pins, click-to-log, a list, search, manual pins. No photos, no sharing, no AI, no
 * offline mode (see the module's CLAUDE.md pointer for why each of those is out).
 *
 * ⛔ BUNDLE ISOLATION — this file and everything under src/workspaces/food/ must import
 * NOTHING from src/workspaces/site-planner. Even Supabase gets its own three-line client
 * (lib/supabaseClient.js) instead of reusing site-planner's, so this route's bundle can never
 * grow because a planner file changed.
 */
import { warmSearchPath } from "./lib/warmSearch.js";
import { supabase, SUPABASE_ORIGIN } from "./lib/supabaseClient.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppHeader, { useNarrow } from "../../shared/ui/AppHeader.jsx";
import FoodMap from "./components/FoodMap.jsx";
import VisitPanel from "./components/VisitPanel.jsx";
import VisitList from "./components/VisitList.jsx";
import SearchBox from "./components/SearchBox.jsx";
import {
  supabaseConfigured, fetchPlacesInBounds, reportBrowseError, BROWSE_ERROR_MESSAGE, fetchAllVisits, fetchPlacesByIds,
  insertVisit, insertDishes, updateVisit, deleteVisit, manualPinsFromVisits, loggedPlaceIds, avgRatingByPlaceId,
  searchPlacesByName, fetchAllWishlist, addWishlist, removeWishlist, wishlistedPlaceIds,
  manualWishlistFromRows, manualGroupKey, manualPinKey,
  fetchAllDishes, insertDish, updateDish, updateDishes, deleteDish,
  fetchAllDishWishlist, markDishDone,
  fetchAllLists, fetchAllListItems, createList, updateList, deleteList, addListItem, removeListItem,
} from "./lib/foodStore.js";
import { withVisitDate, matchingOpenDishWishlist } from "./lib/dishAggregates.js";
import { canReuseBrowse } from "./lib/browseReuse.js";
import { searchOverpass } from "./lib/overpass.js";
import { existingRestaurants, findExisting, canonicalIdentity } from "./lib/placeIdentity.js";
import ListsButton from "./components/ListsButton.jsx";
import ExperiencePanel from "./components/ExperiencePanel.jsx";
import { useExperiences } from "./lib/useExperiences.js";
import { experienceKey, onMap as experienceOnMap, walkOrder, stepInWalk, cleanFields } from "./lib/experiences.js";
import { nearSame } from "./lib/placeLookup.js";
import TripsButton from "./components/TripsButton.jsx";
import ListPanel from "./components/ListPanel.jsx";
import TripPanel from "./components/TripPanel.jsx";
import { TripPill, ExperienceTripRow } from "./components/TripControl.jsx";
import { useTripPlans } from "./lib/useTripPlans.js";
import {
  hiddenExperienceIds, markedKeys as tripMarkedKeys, visibleExperiences, planCounts, markedRecords, ideaRows, findItem as findTripItem, itemsOfPlan,
} from "./lib/tripPlans.js";
import { EXPERIENCE_COLOR } from "./lib/experiences.js";
import AddToListControl from "./components/AddToListControl.jsx";
import {
  validateListName, nextListColor, nextListPosition, identityKey, itemIdentity, toListIdentity, findItem, listIdsFor,
  emphasisKeys as listEmphasisKeys, memberRecords, pickerRows as buildPickerRows,
} from "./lib/foodLists.js";
import { RADIUS } from "../../shared/ui/radius.js";
import { FONT_SIZE } from "../../shared/ui/designTokens.js";
import { useLandscapePhone } from "./lib/phoneLayout.js";
import { Button, SegmentedControl, SIZE } from "../../shared/ui/controls.jsx";

// A tapped button must LOOK tapped while the finger is on it (the app-wide half-pixel nudge is invisible on a phone).
const PRESS_CSS = `[data-food-root] button:active:not(:disabled),[data-food-root] [role="button"]:active{opacity:.55}[data-food-root] [data-testid="food-log-visit-btn"]:disabled{opacity:.6}`;
// The same order fetchAllVisits returns: newest visit date first, undated last.
const sortVisits = (rows) => [...rows].sort((a, b) => (b.visited_on || "").localeCompare(a.visited_on || ""));

export default function FoodApp({ shellModule, onShellSwitch, onGoDashboard, authControl, accountActive, userId }) {
  const narrow = useNarrow(); // phone width — the toolbar must fit ONE screen (B2046224)
  const landscape = useLandscapePhone(); // phone held sideways: one-row header, place card docks to the right (B2046224 ×4)
  const [view, setView] = useState("map"); // "map" | "list"
  const [bounds, setBounds] = useState(null);
  const [places, setPlaces] = useState([]);
  const [placesCap, setPlacesCap] = useState({ capped: false, totalMatched: 0 });
  const [placesError, setPlacesError] = useState(null); // browse RPC failure — shown on the map, never silent
  const [placesRetry, setPlacesRetry] = useState(0);
  const [overpassPlaces, setOverpassPlaces] = useState([]);
  const [visits, setVisits] = useState([]);
  const [wishlist, setWishlist] = useState([]); // "want to try" flags (B669312) — food_wishlist rows
  const [dishes, setDishes] = useState([]); // per-dish ratings (B1873008) — food_dishes rows
  const [dishWishlist, setDishWishlist] = useState([]); // dish-level "want to try" (NEW-3) — food_dish_wishlist rows
  const [dishPending, setDishPending] = useState(false);
  const [savedNotice, setSavedNotice] = useState(null); // {visitId, at, kind, dishes} — what the open place card confirms after a save (VisitPanel)
  // Named restaurant lists (NEW-1 / B2088288) — a grouping orthogonal to status; see lib/foodLists.js.
  const [lists, setLists] = useState([]);
  const [listItems, setListItems] = useState([]);
  const [listPlaceNames, setListPlaceNames] = useState({}); // id -> {name, lat, lon} for places that are ONLY on a list
  const [selectedListId, setSelectedListId] = useState(""); // "" = All (the map is exactly what it was before lists)
  const [listMode, setListMode] = useState("members"); // "members" | "add" (the picker)
  const [listFilter, setListFilter] = useState("all");
  const [listCollapsed, setListCollapsed] = useState(true);
  const [listError, setListError] = useState(null);
  const [placeNames, setPlaceNames] = useState({}); // id -> {name, lat, lon}
  const [selected, setSelected] = useState(null); // {kind:'place'|'manualPin'|'newPin', ...}
  const [pinMode, setPinMode] = useState(false);
  const [pending, setPending] = useState(false);
  // A visit write (new or edited) that failed after its card had gone — kept, with everything typed, until he retries or discards it.
  const [failedSave, setFailedSave] = useState(null); // {label, message, retry}
  const savingVisitRef = useRef(false); // a second Save while the first is in flight must never write a second visit
  // Which opening of the place card is on screen: a save that finishes after the card was closed or switched must not act on the new one.
  const cardGenRef = useRef(0);
  const [error, setError] = useState(null);
  const [manualDraftName, setManualDraftName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [flyToTarget, setFlyToTarget] = useState(null);
  const flyNonceRef = useRef(0);
  const [searchMatches, setSearchMatches] = useState(null); // { query, rows } while searching — the map draws only these (lib/searchMatches.js)
  const [searchListOpen, setSearchListOpen] = useState(false); // phone: the place card steps out of sight while the results list is up
  const [frameTarget, setFrameTarget] = useState(null); // { rows, nonce } — Search was pressed: show the matches
  const frameMatches = useCallback((rows) => setFrameTarget((t) => ({ rows, nonce: (t?.nonce || 0) + 1 })), []);
  // EXPERIENCES (2027-01-01) — trips, hikes, Jeep trails, rides: his own square pins beside the food dots. All of their state lives
  // in useExperiences; here is only WHICH one is open. It is separate from `selected` (a restaurant card) and the two never show together.
  const exps = useExperiences({ accountActive });
  const [openExpId, setOpenExpId] = useState(null);
  const [newPinKind, setNewPinKind] = useState("food"); // a freshly dropped pin: "food" | "experience"
  const [movingExpId, setMovingExpId] = useState(null); // "Move the pin": the next map tap re-places this experience
  const [expNotice, setExpNotice] = useState(null);
  const searchFocusRef = useRef(null); // SearchBox hands its "put the cursor in me" here; the plan card's "+ Add a place" calls it
  // TRIP PLANS (2027-01-01) — a plan he is working on hides the trip ideas he switched off FOR THAT PLAN and rings what he marked.
  // All of it lives in useTripPlans; nothing about an experience or a restaurant is changed by a plan.
  const trips = useTripPlans({ accountActive, experiences: exps.experiences });
  const tripPlan = trips.openPlan;
  const [tripCollapsed, setTripCollapsed] = useState(true);
  const tripHidden = useMemo(() => hiddenExperienceIds(trips.items, tripPlan?.id), [trips.items, tripPlan]);
  const tripMarked = useMemo(() => tripMarkedKeys(trips.items, tripPlan?.id), [trips.items, tripPlan]);
  // What the map may draw and what ‹ › walks: everything, minus what the open plan hides.
  const planExperiences = useMemo(() => visibleExperiences(exps.experiences, tripHidden), [exps.experiences, tripHidden]);
  const walkRef = useRef([]); // the order ‹ › step through, frozen when a card is opened from the map / search / list
  // NEW-1 (2nd owner block, 2026-08-23) — the map's own bottom-anchored notices (zoom-gate,
  // capped, "search live for more here") need to sit above the mobile bottom sheet's REAL current
  // top edge, not a static guess — BottomSheet already tracks its own height precisely (peek/half/
  // full, mid-drag); VisitPanel forwards it up via onSheetHeightChange. 0 whenever no panel is
  // open (desktop never opens a sheet at all — VisitPanel's right-rail branch never calls this).
  const [sheetHeightPx, setSheetHeightPx] = useState(0);
  const [sidePanelPx, setSidePanelPx] = useState(0); // width of the side-docked card (landscape phone), 0 when none
  // NEW-1 (2026-08-27 owner block) — a monotonic id for optimistic visit rows, mirroring
  // flyNonceRef's own pattern. Never collides with a real row's uuid (a distinct "optimistic-N"
  // shape), so filtering it back out on rollback can never accidentally remove a real visit.
  const optimisticIdRef = useRef(0);

  // B2021648 — once per page load, take the cold-start steps off the first search (lib/warmSearch.js).
  useEffect(() => {
    if (!supabaseConfigured()) return;
    warmSearchPath({ supabase, search: searchPlacesByName, doc: document, origin: SUPABASE_ORIGIN });
  }, []);

  // Places in the current map viewport — public read, works signed out too.
  // B2559168 (disk I/O): a move INTO an area the last uncapped answer already covered is served from
  // what is on the map (lib/browseReuse.js) instead of another database call; capped, failed and
  // Retry answers always go to the database.
  const lastBrowseRef = useRef(null);
  useEffect(() => {
    if (!bounds) return;
    if (canReuseBrowse(lastBrowseRef.current, bounds, placesRetry)) return;
    let cancelled = false;
    fetchPlacesInBounds(bounds).then(({ data, capped, totalMatched, error }) => {
      if (cancelled) return;
      if (error) {
        lastBrowseRef.current = null;
        reportBrowseError(error);
        setPlacesError(BROWSE_ERROR_MESSAGE);
        return; // keep the pins already drawn; the notice says the new view didn't load
      }
      lastBrowseRef.current = { bounds, capped, retry: placesRetry };
      setPlacesError(null);
      setPlaces(data);
      setPlacesCap({ capped, totalMatched });
    });
    return () => { cancelled = true; };
  }, [bounds, placesRetry]);

  // The signed-in user's own visit log.
  const reloadVisits = useCallback(async () => {
    if (!accountActive) { setVisits([]); return; }
    const { data } = await fetchAllVisits();
    setVisits(data);
  }, [accountActive]);
  useEffect(() => { reloadVisits(); }, [reloadVisits]);

  // The signed-in user's "want to try" flags (B669312) — a separate table from visits (see
  // foodStore.js's header comment on food_wishlist for why a flag can't live on either
  // food_places or food_visits).
  const reloadWishlist = useCallback(async () => {
    if (!accountActive) { setWishlist([]); return; }
    const { data } = await fetchAllWishlist();
    setWishlist(data);
  }, [accountActive]);
  useEffect(() => { reloadWishlist(); }, [reloadWishlist]);

  // Per-dish ratings (B1873008) — every dish the signed-in user has ever logged, fetched in full
  // like every other small personal table in this module (visits, wishlist, dish wishlist).
  const reloadDishes = useCallback(async () => {
    if (!accountActive) { setDishes([]); return; }
    const { data } = await fetchAllDishes();
    setDishes(data);
  }, [accountActive]);
  useEffect(() => { reloadDishes(); }, [reloadDishes]);

  // Dish-level "want to try" (NEW-3, 2026-08-23) — the data layer already existed; this item
  // finally wires it up (see this module's CLAUDE.md pointer for why it was deliberately held
  // back until there was a real "save a dish" flow to auto-clear it from).
  const reloadDishWishlist = useCallback(async () => {
    if (!accountActive) { setDishWishlist([]); return; }
    const { data } = await fetchAllDishWishlist();
    setDishWishlist(data);
  }, [accountActive]);
  useEffect(() => { reloadDishWishlist(); }, [reloadDishWishlist]);

  const reloadLists = useCallback(async () => {
    if (!accountActive) { setLists([]); setListItems([]); return; }
    const [l, i] = await Promise.all([fetchAllLists(), fetchAllListItems()]);
    if (l.error || i.error) { setListError((l.error || i.error).message || "Couldn't load your lists."); return; }
    setLists(l.data); setListItems(i.data);
  }, [accountActive]);
  useEffect(() => { reloadLists(); }, [reloadLists]);

  // A name/lat/lon lookup for every place he's logged OR flagged (which can be well outside
  // whatever the map currently shows) — the union of both tables' place_ids, one batch fetch.
  useEffect(() => {
    if (!accountActive) { setPlaceNames({}); return; }
    const ids = [...new Set([
      ...visits.filter((v) => v.place_id).map((v) => v.place_id),
      ...wishlist.filter((w) => w.place_id).map((w) => w.place_id),
    ])];
    if (!ids.length) { setPlaceNames({}); return; }
    let cancelled = false;
    fetchPlacesByIds(ids).then(({ data }) => {
      if (cancelled) return;
      setPlaceNames(Object.fromEntries(data.map((r) => [r.id, r])));
    });
    return () => { cancelled = true; };
  }, [accountActive, visits, wishlist]);

  // Names for places that are on a list but neither visited nor flagged — kept OUT of `placeNames`, which
  // drives `loggedPlaces` (everything in it draws as a visited pin).
  useEffect(() => {
    const ids = [...new Set([...listItems, ...trips.items].filter((i) => i.place_id).map((i) => i.place_id))].filter((id) => !placeNames[id]);
    if (!accountActive || !ids.length) { setListPlaceNames({}); return undefined; }
    let cancelled = false;
    fetchPlacesByIds(ids).then(({ data }) => { if (!cancelled) setListPlaceNames(Object.fromEntries(data.map((r) => [r.id, r]))); });
    return () => { cancelled = true; };
  }, [accountActive, listItems, trips.items, placeNames]);

  const loggedIds = useMemo(() => loggedPlaceIds(visits), [visits]);
  const manualPins = useMemo(() => manualPinsFromVisits(visits), [visits]);
  const avgRatings = useMemo(() => avgRatingByPlaceId(visits), [visits]);
  // Every place he's logged, anywhere — independent of the current map viewport, per the
  // redesign's "his places are always visible, at every zoom level." Carries avgRating so
  // the map can colour the pin along the 1-10 ramp.
  const loggedPlaces = useMemo(
    // Only places he has actually VISITED: `placeNames` also holds flagged (want-to-try) places, which draw as
    // hollow rings via wishlistPlaces — mapping them here too drew every flagged place a second time as a filled dot.
    () => Object.values(placeNames).filter((p) => loggedIds.has(p.id)).map((p) => ({ ...p, avgRating: avgRatings.get(p.id) })),
    [placeNames, avgRatings, loggedIds]
  );

  // "Want to try" (B669312) — flagged places/pins, EXCLUDING anything already visited (a place
  // that's flagged and also visited must read as visited, never as want-to-try; the auto-clear
  // in submitVisit below keeps this true in steady state, this filter keeps it true even if a
  // clear hasn't landed yet). Manual pins matched by the same rounded (name, lat, lon) key
  // manualPinsFromVisits already groups visited manual pins by.
  const wishlistIds = useMemo(() => wishlistedPlaceIds(wishlist), [wishlist]);
  const manualWishlistAll = useMemo(() => manualWishlistFromRows(wishlist), [wishlist]);
  const manualPinKeys = useMemo(() => new Set(manualPins.map((p) => p.key)), [manualPins]);
  const wishlistPlaces = useMemo(
    () => [...wishlistIds].filter((id) => !loggedIds.has(id)).map((id) => placeNames[id]).filter(Boolean),
    [wishlistIds, loggedIds, placeNames]
  );
  const wishlistManualPins = useMemo(
    () => manualWishlistAll.filter((p) => !manualPinKeys.has(p.key)),
    [manualWishlistAll, manualPinKeys]
  );

  // Everything he already HAS, flat — the one list search-merge, open-existing and the save guard all
  // match against (B2046224; lib/placeIdentity.js).
  const nameOfPlace = useCallback((ident) => placeNames[ident.place_id] || listPlaceNames[ident.place_id] || null, [placeNames, listPlaceNames]);
  // Restaurants he has ONLY put on a list (no visit, no flag) — part of "what he already has" so a second search
  // row of the same restaurant resolves onto the record already on the list (one membership, never two).
  const listOnlyPlaces = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const i of [...listItems, ...trips.items]) {
      if (!i.place_id || loggedIds.has(i.place_id) || wishlistIds.has(i.place_id) || seen.has(i.place_id)) continue;
      seen.add(i.place_id);
      const p = listPlaceNames[i.place_id];
      if (p) out.push(p);
    }
    return out;
  }, [listItems, trips.items, loggedIds, wishlistIds, listPlaceNames]);
  const listOnlyManualPins = useMemo(() => {
    const drawn = new Set([...manualPinKeys, ...wishlistManualPins.map((p) => p.key)]);
    const out = new Map();
    for (const i of [...listItems, ...trips.items]) {
      if (i.place_id || i.experience_id) continue;
      const key = manualGroupKey(i.custom_name, i.custom_lat, i.custom_lon);
      if (drawn.has(key) || out.has(key)) continue;
      out.set(key, { key, name: i.custom_name, lat: i.custom_lat, lon: i.custom_lon, visitIds: [], listOnly: true });
    }
    return [...out.values()];
  }, [listItems, trips.items, manualPinKeys, wishlistManualPins]);
  const existing = useMemo(
    () => existingRestaurants({ manualPins, wishlistManualPins, loggedPlaces, wishlistPlaces, listManualPins: listOnlyManualPins, listPlaces: listOnlyPlaces }),
    [manualPins, wishlistManualPins, loggedPlaces, wishlistPlaces, listOnlyManualPins, listOnlyPlaces]
  );

  const visitsForSelected = useMemo(() => {
    if (!selected) return [];
    if (selected.kind === "place") return visits.filter((v) => v.place_id === selected.place.id);
    // B2095123: match by the pin's own (name, lat, lon) key against the LIVE visits, never by the
    // `visitIds` snapshot taken when the pin was selected — a visit logged while the panel is open
    // (optimistic or reloaded) is not in that snapshot and so never appeared until a reselect.
    if (selected.kind === "manualPin") {
      const key = manualGroupKey(selected.pin.name, selected.pin.lat, selected.pin.lon);
      return visits.filter((v) => !v.place_id && manualGroupKey(v.custom_name, v.custom_lat, v.custom_lon) === key);
    }
    return [];
  }, [selected, visits]);

  // Per-dish ratings (B1873008) scoped to whatever place/pin is currently selected — dishes are
  // matched by VISIT MEMBERSHIP, never by place_id alone, so this works identically for a
  // snapshot place (real place_id) and a manual pin (place_id always null): both already resolve
  // to a visitIds list above. `visitsById` attaches each dish's own visit date for "latest wins"
  // ordering (dishAggregates.js's withVisitDate) without a second query.
  const visitsById = useMemo(() => new Map(visits.map((v) => [v.id, v])), [visits]);
  const dishesForSelected = useMemo(() => {
    if (!visitsForSelected.length) return [];
    const ids = new Set(visitsForSelected.map((v) => v.id));
    return withVisitDate(dishes.filter((d) => ids.has(d.visit_id)), visitsById);
  }, [dishes, visitsForSelected, visitsById]);

  // Outstanding (not-yet-struck-done) food_dish_wishlist names for the currently selected place/
  // pin — the dish-name autocomplete's suggestion source, and what a saved dish name is matched
  // against to auto-clear the wishlist entry (see saveDish below).
  const openDishWishlistNamesForSelected = useMemo(() => {
    if (!selected) return [];
    return dishWishlist
      .filter((w) => !w.done)
      .filter((w) => (selected.kind === "place" ? w.place_id === selected.place.id
        : selected.kind === "manualPin" ? !w.place_id && manualGroupKey(w.custom_name, w.custom_lat, w.custom_lon) === manualGroupKey(selected.pin.name, selected.pin.lat, selected.pin.lon)
          : false))
      .map((w) => w.dish_name);
  }, [selected, dishWishlist]);

  // List view rows: every logged visit, PLUS every flagged-but-unvisited place (B669312 — "flagged
  // places appear there [in the list]"). A wishlist-only row carries no visit facts (rating/cost/
  // date all null, matching how the table already renders a visit that never set them) and
  // `isWishlist: true`, which VisitList's own shortlist filter chip reads.
  const listRows = useMemo(() => {
    // NEW-1: the list's "Had" column shows the dishes rated at each visit; old visits that only
    // have the saved free-text `what_i_had` fall back to it in VisitList (nothing is lost).
    const dishNamesByVisit = new Map();
    for (const d of dishes) {
      if (!dishNamesByVisit.has(d.visit_id)) dishNamesByVisit.set(d.visit_id, []);
      dishNamesByVisit.get(d.visit_id).push(d.name);
    }
    const visitRows = visits.map((v) => ({
      ...v,
      dishNames: (dishNamesByVisit.get(v.id) || []).join(", "),
      placeName: v.place_id ? (placeNames[v.place_id]?.name || "…") : v.custom_name,
      isWishlist: false,
    }));
    const wishlistOnlyRows = wishlist
      .filter((w) => (w.place_id ? !loggedIds.has(w.place_id) : !manualPinKeys.has(manualGroupKey(w.custom_name, w.custom_lat, w.custom_lon))))
      .map((w) => ({
        id: `wish:${w.id}`, place_id: w.place_id,
        custom_name: w.custom_name, custom_lat: w.custom_lat, custom_lon: w.custom_lon,
        placeName: w.place_id ? (placeNames[w.place_id]?.name || "…") : w.custom_name,
        rating: null, rating_ambiance: null, cost: null, visited_on: null, what_i_had: null, what_was_good: null,
        isWishlist: true,
      }));
    return [...visitRows, ...wishlistOnlyRows];
  }, [visits, dishes, wishlist, placeNames, loggedIds, manualPinKeys]);

  const openManualPin = useCallback((pin) => { setSelected({ kind: "manualPin", pin }); setError(null); }, []);
  const openExp = exps.experiences.find((e) => e.id === openExpId) || null;
  const { wantPhotos, setError: setExpError } = exps;
  const showExperience = useCallback((exp, { keepWalk = false, fly = true } = {}) => {
    if (!exp) return;
    if (!keepWalk) walkRef.current = walkOrder(exp.id, visibleExperiences(exps.experiences, tripHidden, exp.id));
    setSelected(null); setOpenExpId(exp.id); setExpNotice(null); setExpError(null); setView("map");
    if (fly && exp.lat != null && exp.lon != null) { flyNonceRef.current += 1; setFlyToTarget({ lat: exp.lat, lon: exp.lon, nonce: flyNonceRef.current }); }
  }, [exps.experiences, tripHidden, setExpError]);
  const stepExperience = useCallback((step) => {
    const nextId = stepInWalk(walkRef.current, openExpId, step);
    const next = exps.experiences.find((e) => e.id === nextId);
    if (next) showExperience(next, { keepWalk: true });
  }, [openExpId, exps.experiences, showExperience]);
  // Picture links for the open card and the places one step either side, so stepping never opens onto a blank picture.
  useEffect(() => {
    if (!openExpId) return;
    wantPhotos([openExpId, stepInWalk(walkRef.current, openExpId, 1), stepInWalk(walkRef.current, openExpId, -1)].filter(Boolean));
  }, [openExpId, wantPhotos]);
  // A restaurant card opening puts the experience card away (one card at a time).
  useEffect(() => { if (selected) setOpenExpId(null); }, [selected]);
  const closeExperience = useCallback(() => { setOpenExpId(null); setSheetHeightPx(0); setSidePanelPx(0); }, []);
  const createExperience = useCallback(async (fields) => {
    if (!selected || selected.kind !== "newPin") return;
    const made = await exps.create({ ...fields, lat: selected.lat, lon: selected.lon });
    if (made) {
      walkRef.current = walkOrder(made.id, [...planExperiences, made]); setSelected(null); setOpenExpId(made.id);
      // Made while a trip is being planned: it is part of that trip ("plan a trip and start marking stuff").
      const onTrip = tripPlan ? await trips.mark(tripPlan.id, { experience_id: made.id }) : false;
      setExpNotice(onTrip ? `Saved and added to ${tripPlan.name}. Add photos whenever you like.` : "Saved. Add photos whenever you like.");
    }
  }, [selected, exps, planExperiences, tripPlan, trips]);
  // A place looked up "everywhere" in the search box (lib/placeLookup.js): ONE tap saves it as an idea where it really is,
  // puts it on the trip being planned, and opens its card. A place he already saved there is opened, never made twice.
  const addLookupPlace = useCallback(async (row) => {
    const had = exps.experiences.find((e) => e.source === row.id) || nearSame(row, exps.experiences);
    const made = had || await exps.create({ ...cleanFields({ name: row.name, kind: row.expKind, status: "idea", region: row.region }), lat: row.lat, lon: row.lon, source: row.id });
    if (!made) { setExpError("That place didn't save. Try again."); return false; }
    const onTrip = tripPlan ? await trips.mark(tripPlan.id, { experience_id: made.id }) : false;
    if (tripPlan && tripHidden.has(made.id)) await trips.show(tripPlan.id, made.id);
    setSearchQuery("");
    walkRef.current = walkOrder(made.id, [...planExperiences.filter((e) => e.id !== made.id), made]);
    setSelected(null); setOpenExpId(made.id); setView("map");
    flyNonceRef.current += 1; setFlyToTarget({ lat: made.lat, lon: made.lon, nonce: flyNonceRef.current });
    setExpNotice(onTrip ? `${had ? "Already in your ideas. Added" : "Saved and added"} to ${tripPlan.name}.` : had ? "Already in your ideas." : "Saved to your ideas. Edit it to change the kind or add photos.");
    return true;
  }, [exps, tripPlan, trips, tripHidden, planExperiences, setExpError]);
  const deleteExperienceById = useCallback(async (id) => { if (await exps.remove(id)) closeExperience(); }, [exps, closeExperience]);
  const startMoveExperience = useCallback((id) => { setMovingExpId(id); setOpenExpId(null); setSheetHeightPx(0); setPinMode(true); }, []);
  // B2046224 — opening a snapshot place that is really a restaurant he ALREADY has (a manual pin, or
  // a place he's logged under another record) opens THAT one, so its past visits show and a save
  // lands on the existing record instead of minting a second.
  const openPlace = useCallback((place) => {
    const hit = findExisting(place, existing);
    if (hit?.kind === "manual") { setSelected({ kind: "manualPin", pin: hit.ref }); setError(null); return; }
    if (hit?.kind === "place" && hit.ref.id !== place.id) { setSelected({ kind: "place", place: { ...place, ...hit.ref, address: place.address ?? hit.ref.address } }); setError(null); return; }
    setSelected({ kind: "place", place }); setError(null);
  }, [existing]);
  const dropPin = useCallback((lat, lon) => {
    if (movingExpId) { // "Move the pin" on an experience: this tap is its new spot
      const id = movingExpId;
      setMovingExpId(null); setPinMode(false);
      exps.update(id, { lat, lon }).then((ok) => { if (ok) setExpNotice("Pin moved."); });
      setOpenExpId(id);
      return;
    }
    setSelected({ kind: "newPin", lat, lon });
    // manualDraftName is NOT reset here — startDropPinFor (below) may have pre-seeded it from
    // a search box's no-results state; togglePinMode (below) is what clears it for the plain
    // "Drop a pin" toolbar entry.
    setPinMode(false);
    setError(null);
  }, [movingExpId, exps]);
  const selectedIdKey = !selected ? "" : selected.kind === "place" ? `place:${selected.place.id}` : selected.kind === "manualPin" ? manualPinKey(selected.pin.name, selected.pin.lat, selected.pin.lon) : "new-pin";
  const shownKeyRef = useRef("");
  if (shownKeyRef.current !== selectedIdKey) { shownKeyRef.current = selectedIdKey; cardGenRef.current += 1; }

  // iOS Safari only paints a button's pressed state (:active) when the page listens for touches — see PRESS_CSS.
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

  const closePanel = useCallback(() => { setSelected(null); setSheetHeightPx(0); }, []);

  // Toolbar's plain "Drop a pin" button: blank name, exactly as before.
  const togglePinMode = useCallback(() => {
    if (!pinMode) setManualDraftName("");
    setMovingExpId(null);
    setPinMode((m) => !m);
  }, [pinMode]);

  // Search box's no-results escape hatch: pre-seed the name he already typed and jump straight
  // to "click the map" (owner, 2026-08-18: "the manual drop-a-pin path should be reachable from
  // a no-results state, because sometimes the answer is that the place simply is not in any
  // dataset").
  const startDropPinFor = useCallback((name) => {
    setManualDraftName(name);
    setView("map");
    setPinMode(true);
    setSearchQuery("");
  }, []);

  // Search result selected — fly the map to it (FoodMap watches flyToTarget.nonce so
  // re-selecting the SAME result twice in a row still flies).
  const flyTo = useCallback(({ lat, lon }) => {
    flyNonceRef.current += 1;
    setFlyToTarget({ lat, lon, nonce: flyNonceRef.current });
  }, []);

  const strikeDishWish = useCallback(async (id) => {
    const { error: err } = await markDishDone(id, true);
    if (!err) setDishWishlist((w) => w.map((x) => (x.id === id ? { ...x, done: true } : x)));
  }, []);

  // "Want to try" on / off: the button flips on the tap; a refused write flips it back and says so.
  const flipWish = useCallback(async (flagged, entry, fail) => {
    const tempId = `optimistic-${++optimisticIdRef.current}`;
    if (String(flagged?.id || "").startsWith("optimistic-")) return; // the first tap is still saving
    setWishlist((w) => (flagged ? w.filter((x) => x.id !== flagged.id) : [{ ...entry, id: tempId }, ...w]));
    const { data, error: err } = flagged ? await removeWishlist(flagged.id) : await addWishlist(entry);
    if (err) {
      setWishlist((w) => (flagged ? [flagged, ...w] : w.filter((x) => x.id !== tempId)));
      fail(err);
      return;
    }
    if (!flagged) setWishlist((w) => w.map((x) => (x.id === tempId ? data : x)));
  }, []);

  // B668194 — returns whether the save actually succeeded, so VisitForm can clear its own
  // fields ONLY on a confirmed write (see VisitPanel.jsx's header comment) rather than leaving
  // stale text sitting in the boxes, or clearing it before a failed save is even known about.
  // INSTANT (2027-01-01, owner: "it almost seems like it doesn't log it for a second"): the visit and its dishes are on screen,
  // marked "Saving…", before the first request leaves; `onAccepted` closes the form in that same beat. Two writes, no re-reads.
  // A failed write takes them off again and gives him everything back (the form reopens; if the card is gone, a retry bar).
  const submitVisit = useCallback(async (allFields, opts = {}) => {
    const at = opts.retry ? opts.retry.selected : selected;
    if (!at || savingVisitRef.current) return false;
    const typedName = opts.retry ? opts.retry.manualName : manualDraftName;
    // NEW-1 (Food on a phone): a new visit now carries its DISHES. They are not columns of
    // food_visits — peeled off here and written to food_dishes once the visit exists (a dish needs
    // its visit's id). `fields` is exactly what the visit row stored before.
    const { dishes: draftDishes = [], ...fields } = allFields;
    setError(null); setFailedSave(null);
    if (at.kind === "newPin" && !typedName.trim()) {
      setError("Give this place a name first.");
      return false;
    }
    // B2046224 — the SAVE-PATH GUARD: whatever the selection says, the write lands on the restaurant
    // he already has when one matches (canonicalIdentity), so no route can mint a second record for
    // the same place. A manual identity always carries place_id:null; a place identity carries no
    // custom_* — exactly the two shapes the table already holds.
    const ident = canonicalIdentity(at, typedName.trim() || "Unnamed place", existing);
    const payload = { place_id: null, ...ident, ...fields };
    const gen = cardGenRef.current;
    const sameCard = () => gen === cardGenRef.current;
    savingVisitRef.current = true;
    setPending(true);
    // NEW-1 (2026-08-27 owner block) — OPTIMISTIC add: the visits list, the scores, the dish list and the map pin are all memoized
    // off this state, so they change in the same beat as the tap. Rolled back on a failed write — never a phantom visit.
    const optimisticId = `optimistic-${++optimisticIdRef.current}`;
    const optimisticVisit = { ...payload, id: optimisticId, created_at: new Date().toISOString() };
    const optimisticDishes = draftDishes.map((d, i) => ({ ...d, id: `${optimisticId}-dish-${i}`, visit_id: optimisticId, created_at: optimisticVisit.created_at }));
    if (at.kind === "place" && payload.place_id === at.place.id) setPlaceNames((m) => (m[at.place.id] ? m : { ...m, [at.place.id]: at.place }));
    setVisits((v) => [optimisticVisit, ...v]);
    setDishes((d) => [...optimisticDishes, ...d]);
    // A new dropped pin keeps its form up until the write lands (its card only exists once it is a saved pin).
    if (at.kind !== "newPin") {
      setSavedNotice({ visitId: optimisticId, at: Date.now(), kind: "new", dishes: draftDishes.length, saving: true });
      opts.onAccepted?.();
    }
    const dropOptimistic = () => {
      setDishes((d) => d.filter((x) => x.visit_id !== optimisticId));
      setSavedNotice(null);
      savingVisitRef.current = false;
      setPending(false);
    };
    const failed = (message) => {
      if (sameCard()) { setError(message); return; }
      const label = at.kind === "place" ? at.place.name : at.kind === "manualPin" ? at.pin.name : typedName;
      setFailedSave({ label, message, retry: { fields: allFields, target: { selected: at, manualName: typedName } } });
    };

    const { data: savedVisit, error: err } = await insertVisit(payload);
    if (err) {
      dropOptimistic();
      setVisits((v) => v.filter((x) => x.id !== optimisticId)); // rollback — never a phantom visit
      failed(err.message || "Couldn't save that visit.");
      return false;
    }
    // The dishes, all-or-nothing from the person's side (LOUD-FAILURE): one insert, and if it fails the just-created visit is
    // removed again with everything still typed, so a retry can't leave a half-logged visit or a duplicate.
    let written = [];
    if (draftDishes.length) {
      const { data: rows, error: dishErr } = await insertDishes(draftDishes.map((d) => ({ ...d, visit_id: savedVisit.id })));
      if (dishErr) {
        const { error: undoErr } = await deleteVisit(savedVisit.id);
        dropOptimistic();
        setVisits((v) => v.filter((x) => x.id !== optimisticId));
        if (undoErr) await reloadVisits();
        failed(undoErr
          ? `A dish didn't save (${dishErr.message || "unknown error"}) and the visit couldn't be undone — check this place's visits before saving again.`
          : `A dish didn't save (${dishErr.message || "unknown error"}), so nothing was logged. Your entries are still here — try Save again.`);
        return false;
      }
      written = rows || [];
    }
    // The server's own rows replace the optimistic ones — never a duplicate, and no second trip to read them back.
    setVisits((v) => sortVisits(v.map((x) => (x.id === optimisticId ? savedVisit : x))));
    setDishes((d) => [...written, ...d.filter((x) => x.visit_id !== optimisticId)]);
    setSavedNotice({ visitId: savedVisit.id, at: Date.now(), kind: "new", dishes: draftDishes.length });
    savingVisitRef.current = false;
    setPending(false);
    // A brand-new pin now exists as a manual pin: land on ITS page (the saved visit and its dishes), never close the card.
    if (at.kind === "newPin" && sameCard()) {
      if (payload.place_id) setSelected(null);
      else setSelected({ kind: "manualPin", pin: { name: payload.custom_name, lat: payload.custom_lat, lon: payload.custom_lon, visitIds: [savedVisit.id] } });
    }
    // A saved dish whose name matches an open "want to try" dish at this place strikes it done
    // (same rule saveDish applies to a dish added from place detail). Background bookkeeping: the visit is already saved.
    const identity = payload.place_id
      ? { placeId: payload.place_id }
      : { customName: payload.custom_name, customLat: payload.custom_lat, customLon: payload.custom_lon };
    for (const row of written) {
      const match = matchingOpenDishWishlist(dishWishlist, identity, row?.name, manualGroupKey);
      if (match) await strikeDishWish(match.id);
    }
    // First visit at a flagged place clears the flag automatically (B669312, owner: "do not
    // prompt") — it's no longer a want-to-try once he's actually been. Matched by place_id, or
    // by the manual pin's own (name, lat, lon) key for a dropped/manual pin.
    const clearedWish = payload.place_id
      ? wishlist.find((w) => w.place_id === payload.place_id)
      : wishlist.find((w) => !w.place_id && manualGroupKey(w.custom_name, w.custom_lat, w.custom_lon) === manualGroupKey(payload.custom_name, payload.custom_lat, payload.custom_lon));
    if (clearedWish) setWishlist((w) => w.filter((x) => x.id !== clearedWish.id));
    if (clearedWish) await removeWishlist(clearedWish.id);
    return savedVisit.id; // truthy = confirmed save (VisitForm only checks truthiness)
  }, [selected, manualDraftName, reloadVisits, wishlist, existing, dishWishlist, strikeDishWish]);

  // "Want to try" toggle (B669312) — one click on, one click off, working for a snapshot place,
  // an existing manual pin, or a brand-new dropped pin not yet saved anywhere (which needs a
  // name first, same validation submitVisit already applies to a newPin).
  const toggleWishlist = useCallback(async () => {
    if (!selected || !accountActive) return;
    setError(null);
    if (selected.kind !== "newPin" || manualDraftName.trim()) {
      // B2046224 — same guard as submitVisit: flag the restaurant he already has, never a twin.
      const ident = canonicalIdentity(selected, manualDraftName.trim(), existing);
      const fail = (err) => setError(err.message || "Couldn't update that flag.");
      if (ident.place_id) {
        const flagged = wishlist.find((w) => w.place_id === ident.place_id);
        if (selected.kind === "place" && ident.place_id === selected.place.id) setPlaceNames((m) => (m[ident.place_id] ? m : { ...m, [ident.place_id]: selected.place }));
        await flipWish(flagged, { place_id: ident.place_id }, fail);
      } else {
        const key = manualGroupKey(ident.custom_name, ident.custom_lat, ident.custom_lon);
        const flagged = wishlist.find((w) => !w.place_id && manualGroupKey(w.custom_name, w.custom_lat, w.custom_lon) === key);
        await flipWish(flagged, { custom_name: ident.custom_name, custom_lat: ident.custom_lat, custom_lon: ident.custom_lon }, fail);
      }
    } else { setError("Give this place a name first."); return; }
  }, [selected, accountActive, wishlist, manualDraftName, flipWish, existing]);

  // ── Named restaurant lists (NEW-1 / B2088288) ─────────────────────────────────────────────
  const selectedList = useMemo(() => lists.find((l) => l.id === selectedListId) || null, [lists, selectedListId]);
  // What the map rings: the picked list's members, or (a list and a plan are never open together) what the open trip plan has marked.
  const emphasis = useMemo(() => (selectedList ? listEmphasisKeys(listItems, selectedList.id) : tripMarked), [listItems, selectedList, tripMarked]);
  const statusCtx = useMemo(() => ({
    loggedIds, visitedManualKeys: manualPinKeys, wishlistIds, wishlistManualKeys: new Set(manualWishlistAll.map((p) => p.key)),
  }), [loggedIds, manualPinKeys, wishlistIds, manualWishlistAll]);
  const members = useMemo(
    () => (selectedList ? memberRecords(listItems, selectedList.id, { nameOf: nameOfPlace, statusCtx }) : []),
    [listItems, selectedList, nameOfPlace, statusCtx]
  );
  // The list's members that nothing else draws — handed to the map ONLY while the list is selected.
  const mapListPlaces = useMemo(() => (emphasis ? listOnlyPlaces.filter((p) => emphasis.has(`place:${p.id}`)) : undefined), [emphasis, listOnlyPlaces]);
  const mapListManualPins = useMemo(() => (emphasis ? listOnlyManualPins.filter((p) => emphasis.has(manualPinKey(p.name, p.lat, p.lon))) : undefined), [emphasis, listOnlyManualPins]);
  const pickerRows = useMemo(() => {
    if (!selectedList || listMode !== "add") return [];
    const place = (p) => ({ ident: { place_id: p.id }, name: p.name, lat: p.lat, lon: p.lon });
    const pin = (p) => ({ ident: { custom_name: p.name, custom_lat: p.lat, custom_lon: p.lon }, name: p.name, lat: p.lat, lon: p.lon });
    return buildPickerRows({ been: [...loggedPlaces.map(place), ...manualPins.map(pin)], want: [...wishlistPlaces.map(place), ...wishlistManualPins.map(pin)] }, listItems, selectedList.id, listFilter === "none" ? "all" : listFilter)
      .map((r) => ({ ...r, status: r.status === "want" ? "want" : r.status }));
  }, [selectedList, listMode, loggedPlaces, manualPins, wishlistPlaces, wishlistManualPins, listItems, listFilter]);

  const failList = useCallback((err, fallback) => { setListError(err?.message || fallback); return false; }, []);

  const createListNamed = useCallback(async (name) => {
    const v = validateListName(name, lists);
    if (!v.ok) return { ok: false, message: v.message };
    const { data, error: err } = await createList({ name: v.name, color: nextListColor(lists), position: nextListPosition(lists) });
    if (err) return { ok: false, message: /duplicate|unique/i.test(err.message || "") ? `You already have a list called "${v.name}".` : (err.message || "Couldn't make that list.") };
    await reloadLists();
    setListError(null);
    return { ok: true, list: data };
  }, [lists, reloadLists]);
  const createAndSelect = useCallback(async (name) => {
    const r = await createListNamed(name);
    if (r.ok) { setSelectedListId(r.list.id); setListMode("members"); setListCollapsed(false); }
    return r;
  }, [createListNamed]);
  const renameListTo = useCallback(async (id, name) => {
    const v = validateListName(name, lists, id);
    if (!v.ok) return { ok: false, message: v.message };
    const { error: err } = await updateList(id, { name: v.name });
    if (err) return { ok: false, message: err.message || "Couldn't rename that list." };
    await reloadLists();
    return { ok: true };
  }, [lists, reloadLists]);
  const recolorList = useCallback(async (id, color) => {
    const { error: err } = await updateList(id, { color });
    if (err) { failList(err, "Couldn't change that colour."); return; }
    await reloadLists();
  }, [reloadLists, failList]);
  const removeList = useCallback(async (id) => {
    const { error: err } = await deleteList(id);
    if (err) { failList(err, "Couldn't delete that list."); return; }
    setSelectedListId((cur) => (cur === id ? "" : cur)); // deleting the selected list falls back to All — never a blank map
    setListMode("members");
    await reloadLists();
  }, [reloadLists, failList]);

  const addIdentToList = useCallback(async (listId, rawIdent, candidate) => {
    const ident = toListIdentity(rawIdent, candidate);
    if (!ident) { setListError("Couldn't add that place — it has no location."); return false; }
    if (findItem(listItems, listId, ident)) { setListError(null); return true; } // already on it: one membership, never two
    const position = listItems.filter((i) => i.list_id === listId).length;
    const tempId = `optimistic-${++optimisticIdRef.current}`;
    setListError(null);
    setListItems((items) => [...items, { ...ident, id: tempId, list_id: listId, position }]); // the tap shows at once
    const { data, error: err } = await addListItem(listId, ident, position);
    if (err) { setListItems((items) => items.filter((i) => i.id !== tempId)); return failList(err, "Couldn't add that to the list."); }
    setListItems((items) => items.map((i) => (i.id === tempId ? data : i)));
    return true;
  }, [listItems, failList]);
  const removeItemRow = useCallback(async (item) => {
    if (String(item.id).startsWith("optimistic-")) return false; // still being added
    setListError(null);
    setListItems((items) => items.filter((i) => i.id !== item.id));
    const { error: err } = await removeListItem(item.id);
    if (err) { setListItems((items) => [...items, item]); return failList(err, "Couldn't remove that from the list."); }
    return true;
  }, [failList]);

  // The selected place/pin on the place card → the one identity a membership is stored under.
  const identForSelected = useCallback(() => {
    if (!selected) return null;
    if (selected.kind === "newPin" && !manualDraftName.trim()) { setError("Give this place a name first."); return null; }
    const ident = canonicalIdentity(selected, manualDraftName.trim(), existing);
    const cand = selected.kind === "place" ? selected.place : selected.kind === "manualPin" ? selected.pin : { name: manualDraftName.trim(), lat: selected.lat, lon: selected.lon };
    return ident && { ident, cand };
  }, [selected, manualDraftName, existing]);
  const toggleSelectedOnList = useCallback(async (listId) => {
    const got = identForSelected();
    if (!got) return;
    setError(null);
    const ident = toListIdentity(got.ident, got.cand);
    const row = ident && findItem(listItems, listId, ident);
    if (row) await removeItemRow(row); else await addIdentToList(listId, got.ident, got.cand);
  }, [identForSelected, listItems, removeItemRow, addIdentToList]);
  const listIdsForSelected = useMemo(() => {
    if (!selected) return new Set();
    if (selected.kind === "newPin" && !manualDraftName.trim()) return new Set();
    const ident = canonicalIdentity(selected, manualDraftName.trim(), existing);
    const cand = selected.kind === "place" ? selected.place : selected.kind === "manualPin" ? selected.pin : { name: manualDraftName.trim(), lat: selected.lat, lon: selected.lon };
    return listIdsFor(listItems, toListIdentity(ident, cand));
  }, [selected, manualDraftName, existing, listItems]);

  // While the picker is open, tapping a map pin or choosing a search row ADDS it to the list instead of opening it.
  const picking = !!selectedList && listMode === "add";
  const pickPlace = useCallback((place) => {
    const ident = canonicalIdentity({ kind: "place", place }, null, existing);
    return addIdentToList(selectedList.id, ident, place);
  }, [existing, selectedList, addIdentToList]);
  const pickManual = useCallback((pin) => addIdentToList(selectedList.id, { custom_name: pin.name, custom_lat: pin.lat, custom_lon: pin.lon }, pin), [selectedList, addIdentToList]);
  // ── Trip plans: open / close, and what the open plan's card shows ─────────────────────────────────────────────────
  const openTripPlan = useCallback((id) => {
    trips.setOpen(id);
    if (id) { setSelectedListId(""); setListMode("members"); setListError(null); setTripCollapsed(true); setView("map"); }
  }, [trips]);
  const createTripAndOpen = useCallback(async (name) => {
    const r = await trips.create(name);
    if (r.ok) { setSelectedListId(""); setListMode("members"); setTripCollapsed(false); setView("map"); }
    return r;
  }, [trips]);
  const tripCounts = useMemo(() => planCounts(trips.items, tripPlan?.id, exps.experiences), [trips.items, tripPlan, exps.experiences]);
  const tripMarkedRows = useMemo(() => (tripPlan ? markedRecords(trips.items, tripPlan.id, { experiences: exps.experiences, nameOfPlace }) : []), [trips.items, tripPlan, exps.experiences, nameOfPlace]);
  const tripIdeas = useMemo(() => (tripPlan ? ideaRows(exps.experiences, trips.items, tripPlan.id) : []), [exps.experiences, trips.items, tripPlan]);
  // The open experience card's standing in the open plan: "marked" | "hidden" | "shown".
  const openExpTripState = !tripPlan || !openExpId ? null : (findTripItem(trips.items, tripPlan.id, { experience_id: openExpId })?.role || "shown");
  const planThisTrip = useCallback(async (exp) => {
    const r = await trips.create(exp.name, { seedExperienceId: exp.id, auto: true });
    if (!r.ok) { setExpError(r.message); return; }
    setSelectedListId(""); setListMode("members"); setTripCollapsed(true);
    walkRef.current = [exp.id];
    setExpNotice(`Planning ${r.plan.name}. Your other trip ideas are hidden while you plan it. Nothing was deleted.`);
  }, [trips, setExpError]);
  // The restaurant card's "+ Trip" pill: the SAME identity a list membership is stored under (never a twin of a place he already has).
  const tripIdentForSelected = useMemo(() => {
    if (!tripPlan || !selected) return null;
    if (selected.kind === "newPin" && !manualDraftName.trim()) return null;
    const ident = canonicalIdentity(selected, manualDraftName.trim(), existing);
    const cand = selected.kind === "place" ? selected.place : selected.kind === "manualPin" ? selected.pin : { name: manualDraftName.trim(), lat: selected.lat, lon: selected.lon };
    return toListIdentity(ident, cand);
  }, [tripPlan, selected, manualDraftName, existing]);
  const selectedOnTrip = !!(tripIdentForSelected && findTripItem(trips.items, tripPlan.id, tripIdentForSelected)?.role === "marked");
  const toggleSelectedOnTrip = useCallback(async () => {
    if (!tripPlan) return;
    if (!tripIdentForSelected) { setError("Give this place a name first."); return; }
    setError(null);
    if (selected?.kind === "place" && tripIdentForSelected.place_id) setListPlaceNames((m) => (m[selected.place.id] || placeNames[selected.place.id] ? m : { ...m, [selected.place.id]: selected.place }));
    const ok = selectedOnTrip ? await trips.unmark(tripPlan.id, tripIdentForSelected) : await trips.mark(tripPlan.id, tripIdentForSelected);
    if (!ok) setError("That didn't save. Try again.");
  }, [tripPlan, tripIdentForSelected, selectedOnTrip, trips, selected, placeNames]);
  const onPickPlace = picking ? pickPlace : openPlace;
  const onPickManual = picking ? pickManual : openManualPin;
  // Adding to a list from the search box: the search has done its job, so the map goes back to showing the whole list.
  const onSearchPick = (pick) => (rec) => { pick(rec); if (picking) setSearchQuery(""); };

  // "Want to try" from a list row — a food_wishlist row, same add/remove the place card uses.
  const toggleWantFor = useCallback(async (rec) => {
    const ident = rec.ident;
    const flagged = ident.place_id
      ? wishlist.find((w) => w.place_id === ident.place_id)
      : wishlist.find((w) => !w.place_id && manualGroupKey(w.custom_name, w.custom_lat, w.custom_lon) === manualGroupKey(ident.custom_name, ident.custom_lat, ident.custom_lon));
    setListError(null);
    await flipWish(flagged, ident, (err) => failList(err, "Couldn't update that flag."));
  }, [wishlist, flipWish, failList]);
  const openMember = useCallback((rec) => {
    if (rec.lat == null || rec.lon == null) return;
    if (rec.ident.place_id) openPlace({ id: rec.ident.place_id, name: rec.name, lat: rec.lat, lon: rec.lon });
    else openManualPin({ name: rec.name, lat: rec.lat, lon: rec.lon, visitIds: [] });
    flyTo({ lat: rec.lat, lon: rec.lon });
  }, [openPlace, openManualPin, flyTo]);

  const stillSaving = useCallback((id) => {
    if (!String(id || "").startsWith("optimistic-")) return false;
    setError("Still saving — try that again in a moment.");
    return true;
  }, []);

  const removeVisit = useCallback(async (id) => {
    if (stillSaving(id)) return;
    const original = visits.find((v) => v.id === id);
    setVisits((v) => v.filter((x) => x.id !== id)); // gone on the tap
    const { error: err } = await deleteVisit(id);
    if (err) {
      if (original) setVisits((v) => sortVisits([original, ...v]));
      setError(err.message || "Couldn't delete that visit.");
    }
  }, [visits, stillSaving]);

  // NEW (2026-08-28 owner block, verbatim: "I should be able to edit previous visits") — the
  // SAME optimistic/rollback shape submitVisit above already uses: the edited fields land on the
  // card/aggregates/pin in the SAME beat as pressing Save (everything downstream is memoized off
  // this `visits` state), and a failed write reverts to the EXACT pre-edit row rather than leaving
  // an unsaved value on screen. `updateVisit` (lib/foodStore.js) was already written and imported
  // here but never wired to anything — a plain PostgREST `.update()`, which fires the
  // `food_visits_touch_updated_at` trigger (db/food.sql) on every write. That trigger IS this
  // table's "op-envelope" equivalent: a DB-enforced, client-unspoofable `updated_at` timestamp
  // that makes an edit attributable/auditable exactly like the site-planner's `operationEnvelope.js`
  // does for site_elements — just proportionate to a single-owner table with no multi-writer
  // collision surface to correlate, and reached with zero new schema (this table already had it)
  // rather than importing site-planner's own envelope module, which BUNDLE ISOLATION forbids
  // (see this workspace's CLAUDE.md) and which solves a concurrency problem this table doesn't have.
  const editVisit = useCallback(async (id, fields) => {
    if (stillSaving(id)) return false;
    setPending(true); setError(null); setFailedSave(null);
    const gen = cardGenRef.current;
    const original = visits.find((v) => v.id === id);
    setVisits((v) => v.map((x) => (x.id === id ? { ...x, ...fields } : x)));
    const { data, error: err } = await updateVisit(id, fields);
    setPending(false);
    if (err) {
      setVisits((v) => v.map((x) => (x.id === id ? original : x))); // rollback to the exact pre-edit row
      const message = err.message || "Couldn't save that edit.";
      if (gen === cardGenRef.current) setError(message);
      else setFailedSave({ label: original?.custom_name || placeNames[original?.place_id]?.name, message, retry: { editId: id, fields } });
      return false;
    }
    setVisits((v) => sortVisits(v.map((x) => (x.id === id ? data : x)))); // the server-confirmed row, no re-read
    setSavedNotice({ visitId: id, at: Date.now(), kind: "edit" });
    return true;
  }, [visits, placeNames, stillSaving]);

  // Save a dish — insert (fields.visit_id set, no id) or edit-in-place (fields.id set). Returns
  // a boolean like submitVisit/editVisit above, for DishesSection's own save-then-clear/reopen
  // logic. On a successful NEW dish, matches it against any OPEN food_dish_wishlist row for the
  // same place/pin (case/whitespace-insensitive dish name) and marks that row done — the brief's
  // own "saving a dish whose name matches an open wishlist entry marks it done" rule. Never
  // touches food_visits.rating — this is the one function in this module that writes food_dishes,
  // and it writes nothing else.
  const saveDish = useCallback(async (fields) => {
    if (stillSaving(fields.id || fields.visit_id)) return false;
    setDishPending(true); setError(null);
    const { id, ...rest } = fields;
    // ONE SOURCE OF TRUTH for a dish's name: a rename reaches EVERY rating of that dish at this place (its history), or the older rows
    // would split off as a second dish. (Case/spacing-blind, the same rule the grouping uses.)
    if (id && rest.name) {
      const old = dishesForSelected.find((d) => d.id === id);
      const key = (n) => (n || "").trim().toLowerCase();
      if (old && rest.name !== old.name) {
        const ids = dishesForSelected.filter((d) => key(d.name) === key(old.name)).map((d) => d.id);
        const { data: renamed, error: renameErr } = await updateDishes(ids, { name: rest.name });
        if (renameErr) { setDishPending(false); setError(renameErr.message || "Couldn't rename that dish."); return false; }
        setDishes((d) => d.map((x) => renamed?.find((r) => r.id === x.id) || x));
      }
    }
    const { data, error: err } = id ? await updateDish(id, rest) : await insertDish(rest);
    setDishPending(false);
    if (err) { setError(err.message || "Couldn't save that dish."); return false; }
    // The returned row IS the saved dish — put it on screen now instead of reading every dish back.
    setDishes((d) => (id ? d.map((x) => (x.id === id ? data : x)) : [data, ...d]));
    if (!id && selected) {
      const identity = selected.kind === "place"
        ? { placeId: selected.place.id }
        : selected.kind === "manualPin"
          ? { customName: selected.pin.name, customLat: selected.pin.lat, customLon: selected.pin.lon }
          : null;
      const match = identity && matchingOpenDishWishlist(dishWishlist, identity, data?.name, manualGroupKey);
      if (match) strikeDishWish(match.id);
    }
    return true;
  }, [selected, dishWishlist, dishesForSelected, stillSaving, strikeDishWish]);


  const removeDish = useCallback(async (id) => {
    if (stillSaving(id)) return;
    const original = dishes.find((d) => d.id === id);
    setDishes((d) => d.filter((x) => x.id !== id));
    const { error: err } = await deleteDish(id);
    if (err) {
      if (original) setDishes((d) => [original, ...d]);
      setError(err.message || "Couldn't delete that dish.");
    }
  }, [dishes, stillSaving]);

  const retryFailedSave = useCallback(() => {
    const r = failedSave?.retry;
    if (!r) return;
    const label = failedSave.label;
    if (savingVisitRef.current) return; // another visit is mid-save; the bar stays until he presses again
    setFailedSave(null);
    if (r.editId) {
      updateVisit(r.editId, r.fields).then(({ error: err }) => {
        if (err) setFailedSave({ label, message: err.message || "Couldn't save that edit.", retry: r });
        else reloadVisits();
      });
    } else {
      // The retry belongs to no open card, so if it fails again submitVisit puts it straight back on this bar.
      submitVisit(r.fields, { retry: r.target });
      cardGenRef.current += 1;
    }
  }, [failedSave, submitVisit, reloadVisits]);

  const searchHere = useCallback(async () => {
    if (!bounds) return;
    const { data, error: err } = await searchOverpass(bounds);
    if (err) { setError("Live search failed — try again in a moment."); return; }
    setOverpassPlaces(data);
  }, [bounds]);

  // NEW-2 — VisitPanel now builds its own header (name/category-city/directions) from the raw
  // place fields, rather than FoodApp pre-joining a subtitle string; a manual/new pin has no
  // category or address (never did), so those come through null and VisitPanel's own guards
  // simply don't render those lines.
  const panelPlace = selected?.kind === "place"
    ? { name: selected.place.name, category: selected.place.category, address: selected.place.address, lat: selected.place.lat, lon: selected.place.lon }
    : selected?.kind === "manualPin"
      ? { name: selected.pin.name, category: null, address: null, lat: selected.pin.lat, lon: selected.pin.lon }
      : selected?.kind === "newPin"
        ? { name: null, category: null, address: null, lat: selected.lat, lon: selected.lon }
        : null;

  // Identifies the currently-selected PLACE or MANUAL PIN the exact same way across the map's
  // pin-highlight, the list's row-highlight, and the panel's own key (B634976) — owner, 2026-08-19: "it's
  // not exactly clear once a spot is selected... give the selected pin its own state" and "the
  // selected row highlights too." A manual pin is keyed by NAME ONLY (not the lat/lon-qualified
  // key `manualPinsFromVisits` groups by) because a plain visit ROW (in the list) only carries
  // `custom_name` — matching this repo's existing precedent of disambiguating manual pins by
  // name alone (see the List `onSelect` handler below, unchanged by this item).
  const selectedKey = selected?.kind === "place" ? `place:${selected.place.id}`
    : selected?.kind === "manualPin" ? manualPinKey(selected.pin.name, selected.pin.lat, selected.pin.lon)
    : null;
  const shownKey = openExp ? experienceKey(openExp.id) : selectedKey;
  const mapExperiences = useMemo(
    () => (exps.show.experiences ? visibleExperiences(exps.experiences, tripHidden, openExpId).filter((e) => experienceOnMap(e) || e.id === openExpId) : exps.experiences.filter((e) => e.id === openExpId)),
    [exps.show.experiences, exps.experiences, openExpId, tripHidden],
  );
  const openTripRow = useCallback((rec) => {
    if (rec.kind === "experience") { showExperience(rec.exp); return; }
    if (rec.lat == null || rec.lon == null) return;
    if (rec.ident.place_id) openPlace({ id: rec.ident.place_id, name: rec.name, lat: rec.lat, lon: rec.lon });
    else openManualPin({ name: rec.name, lat: rec.lat, lon: rec.lon, visitIds: [] });
    flyTo({ lat: rec.lat, lon: rec.lon });
  }, [showExperience, openPlace, openManualPin, flyTo]);
  const newPinSwitch = accountActive && selected?.kind === "newPin" ? (
    <SegmentedControl
      aria-label="What is this pin" data-testid="food-newpin-kind" accent={newPinKind === "experience" ? "var(--accent-experience)" : "var(--accent-food)"} onAccent={newPinKind === "experience" ? "var(--on-accent-experience)" : "var(--on-accent-food)"}
      value={newPinKind} onChange={setNewPinKind}
      options={[{ key: "food", label: "Restaurant", testid: "food-newpin-kind-food" }, { key: "experience", label: "Experience", testid: "food-newpin-kind-experience" }]}
      style={{ display: "flex", width: "100%", height: 40 }} segmentStyle={{ flex: 1 }}
    />
  ) : null;
  const cardOpen = !!selected || !!openExp;

  // B651872 (×3) — a place selected from search (never visited, never flagged) draws ONLY from
  // the bounds-scoped reference snapshot (`places`, refetched on 'moveend' once the flight
  // lands) — everything else the map always draws (his own logged/manual/wishlist places) is
  // NOT bounds-gated. So right after a search jump, before that refetch lands, the selected
  // place has no pin at all to attach its highlight to. Passed through so FoodMap can draw ONE
  // fallback pin for it — see FoodMap.jsx's marker-redraw effect.
  const selectedPlaceInfo = selected?.kind === "place"
    ? { lat: selected.place.lat, lon: selected.place.lon, name: selected.place.name }
    : null;

  // Whether the CURRENTLY SELECTED place/pin is flagged (B669312) — drives the panel's toggle
  // button state, the one thing that has to be "obvious at a glance" per the brief.
  const wishlistedForSelected = useMemo(() => {
    if (!selected) return false;
    if (selected.kind === "place") return wishlistIds.has(selected.place.id);
    const name = selected.kind === "manualPin" ? selected.pin.name : manualDraftName;
    const lat = selected.kind === "manualPin" ? selected.pin.lat : selected.lat;
    const lon = selected.kind === "manualPin" ? selected.pin.lon : selected.lon;
    if (!name) return false;
    return manualWishlistAll.some((p) => p.key === manualGroupKey(name, lat, lon));
  }, [selected, wishlistIds, manualWishlistAll, manualDraftName]);

  return (
    <div data-food-root="" style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0, background: "var(--surface-page)", position: "relative" }}>
      <style>{PRESS_CSS}</style>
      <AppHeader
        module={shellModule || "food"}
        onSwitch={onShellSwitch}
        onDashboard={onGoDashboard}
        authControl={authControl}
        accountActive={accountActive}
        // B651873 — /food is a standalone, unlisted easter egg (B575952), not a page inside the
        // planner's product: removing "Food" from AppHeader's own MODULES list (B575952) still
        // left the OTHER five workspace tabs (Site/Schedule/Review/Library/Notes) rendering on
        // this route, which is exactly the "sitting inside the planner's chrome" look the owner
        // rejected. Row 1 (wordmark + account controls) is untouched — that's the minimal header
        // this route is supposed to keep.
        showModuleTabs={false}
        singleRow={landscape}
        multiEditOk
        toolbarContent={
          // NEW-1 (food controls) — ONE row that fits its slot (width 100%, min-width 0) so the search
          // field takes whatever the Map/List switch and the pin button leave, instead of a fixed
          // width that ran off a phone's right edge. The switch is the shared SegmentedControl (the same
          // one the basemap toggle on the map uses) and the pin button is the shared Button — no
          // hand-built control in this row.
          <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minWidth: 0 }}>
            <SegmentedControl
              aria-label="View" accent="var(--accent-food)" onAccent="var(--on-accent-food)"
              options={[{ key: "map", label: "Map" }, { key: "list", label: "List" }]} value={view} onChange={setView}
            />
            {view === "map" && (
              <Button
                variant="ghost" active={pinMode} onClick={togglePinMode} aria-pressed={pinMode}
                accent="var(--accent-food)" onAccent="var(--on-accent-food)"
                title="Drop a pin: a restaurant that is not on the map, or an experience (a trail, a trip, a ride)" aria-label="Drop a pin for a place not on the map"
                style={{ flex: "none", height: SIZE.md.height, padding: SIZE.md.padding, whiteSpace: "nowrap" }}
              >
                {pinMode ? (narrow ? "Tap map" : "Click the map…") : (narrow ? "Pin" : "Drop a pin")}
              </Button>
            )}
            <SearchBox
              query={searchQuery} onQueryChange={setSearchQuery} view={view}
              loggedIds={loggedIds} wishlistIds={wishlistIds} existing={existing} bounds={bounds}
              searchSnapshot={searchPlacesByName} onSelectPlace={onSearchPick(onPickPlace)} onSelectManualPin={onSearchPick(onPickManual)}
              onFlyTo={flyTo} onRequestLiveSearch={searchHere} overpassPlaces={overpassPlaces}
              onStartDropPinFor={startDropPinFor} onMatches={setSearchMatches} onFrameMatches={frameMatches} onListOpenChange={setSearchListOpen}
              experiences={exps.experiences} onSelectExperience={showExperience} hiddenExperienceIds={tripHidden}
              onAddLookup={accountActive ? addLookupPlace : null} planName={tripPlan?.name || ""} focusRef={searchFocusRef}
            />
          </div>
        }
      />

      {failedSave && (
        <div role="alert" data-testid="food-save-failed" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "6px 16px", fontSize: FONT_SIZE.control, background: "var(--danger-bg, rgba(220,38,38,0.1))", color: "var(--danger-text, var(--danger))" }}>
          <span style={{ flex: "1 1 200px", minWidth: 0 }}>Your visit{failedSave.label ? ` to ${failedSave.label}` : ""} didn't save. {failedSave.message}</span>
          <Button variant="ghost" onClick={retryFailedSave} data-testid="food-save-retry">Try again</Button>
          <Button variant="ghost" onClick={() => setFailedSave(null)} data-testid="food-save-discard">Discard</Button>
        </div>
      )}

      {!supabaseConfigured() && (
        <div role="status" style={{ padding: "6px 16px", fontSize: 12.5, color: "var(--warn-text)", background: "var(--warn-bg)" }}>
          Not connected to the cloud in this build — places will show, but visits can't be saved.
        </div>
      )}
      {/* Sideways the card itself already says "Sign in to log a visit here", and a phone has ~300 px of height: no banner row. */}
      {supabaseConfigured() && !accountActive && !landscape && (
        <div role="status" style={{ padding: "6px 16px", fontSize: 12.5, color: "var(--text-secondary)", background: "var(--surface-raised)", borderBottom: "1px solid var(--border-default)" }}>
          Sign in to log visits — browsing the map works either way.
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, position: "relative", display: "flex" }}>
        {view === "map" ? (
          <FoodMap
            places={places}
            placesCapped={placesCap.capped}
            placesTotalMatched={placesCap.totalMatched}
            placesError={placesError}
            onRetryPlaces={() => setPlacesRetry((n) => n + 1)}
            loggedPlaces={loggedPlaces}
            loggedIds={loggedIds}
            manualPins={manualPins}
            wishlistPlaces={wishlistPlaces}
            wishlistManualPins={wishlistManualPins}
            overpassPlaces={overpassPlaces}
            onSelectPlace={onPickPlace}
            onSelectManualPin={onPickManual}
            emphasisKeys={emphasis}
            emphasisColor={selectedList?.color || (tripPlan ? EXPERIENCE_COLOR : null)}
            listPlaces={mapListPlaces}
            listManualPins={mapListManualPins}
            pinMode={pinMode}
            onDropPin={dropPin}
            onViewChanged={setBounds}
            onRequestSearchHere={searchHere}
            flyToTarget={flyToTarget}
            searchMatches={searchMatches} frameTarget={frameTarget} viewBounds={bounds}
            selectedKey={shownKey}
            selectedPlaceInfo={selectedPlaceInfo}
            sheetHeightPx={sheetHeightPx}
            landscape={landscape}
            sidePanelPx={sidePanelPx}
            experiences={mapExperiences} onSelectExperience={(id) => showExperience(exps.experiences.find((e) => e.id === id))} showFood={exps.show.food} markedExperienceKeys={tripMarked}
          />
        ) : (
          <VisitList
            experiences={exps.experiences} onSelectExperience={showExperience} hiddenExperienceIds={tripHidden} planName={tripPlan?.name || null}
            visits={listRows} query={searchQuery} selectedKey={shownKey}
            onSelect={(v) => {
              // Selecting from the LIST centres the map on it too (owner, 2026-08-19: "centre it
              // in the visible map... applies to selecting from search AND from the list") — the
              // map isn't mounted while in List view, but flyToTarget is honoured on FoodMap's
              // next mount (its fly effect runs on mount whenever a target is already set), so
              // switching to Map view afterward lands already centred, no second click needed.
              if (v.place_id && placeNames[v.place_id]) {
                const p = placeNames[v.place_id];
                openPlace({ id: v.place_id, name: p.name, lat: p.lat, lon: p.lon });
                if (p.lat != null && p.lon != null) flyTo({ lat: p.lat, lon: p.lon });
              } else if (!v.place_id) {
                const pin = { name: v.custom_name, lat: v.custom_lat, lon: v.custom_lon, visitIds: visits.filter((x) => !x.place_id && manualGroupKey(x.custom_name, x.custom_lat, x.custom_lon) === manualGroupKey(v.custom_name, v.custom_lat, v.custom_lon)).map((x) => x.id) };
                openManualPin(pin);
                if (pin.lat != null && pin.lon != null) flyTo({ lat: pin.lat, lon: pin.lon });
              }
            }}
          />
        )}

        {/* B2088288 — the "Lists" button + the picked list's card FLOAT on the map (never in the header, so they cannot push
            the search field or the Map | List switch off screen). The button shares the map's TOP control row on every
            screen: right of the zoom stack, left of the basemap switch. Sideways the card stays beside the docked place
            card; on an upright phone the list's card steps aside while a place card is open (the pin is centred in the thin
            strip of map above the sheet, exactly where it would sit). The picked list and its emphasis stay. */}
        {accountActive && view === "map" && (
          <div
            data-testid="food-lists-overlay"
            style={{
              position: "absolute", zIndex: 520, pointerEvents: "none", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6,
              top: 10,
              left: landscape ? "calc(56px + env(safe-area-inset-left, 0px))" : 56,
              right: landscape ? (sidePanelPx ? sidePanelPx + 10 : "calc(10px + env(safe-area-inset-right, 0px))") : narrow ? 10 : (cardOpen ? 350 : 10) + 190,
              maxHeight: "calc(100% - 70px)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
              <ListsButton lists={lists} selectedId={selectedListId} onSelect={(id) => { setSelectedListId(id); setListMode("members"); setListError(null); setListCollapsed(true); trips.setOpen(""); }} onCreate={async (name) => { const r = await createAndSelect(name); if (r?.ok) trips.setOpen(""); return r; }}
                style={{ pointerEvents: "auto" }}
                show={exps.show} onShow={exps.setShow} experienceCount={exps.experiences.length} />
              {/* Trips has its own button (2027-01-02): a plan is started straight from the map, empty, with no card open. */}
              <TripsButton plans={trips.plans} openPlanId={tripPlan?.id || ""} onOpenPlan={openTripPlan} onCreatePlan={createTripAndOpen} style={{ pointerEvents: "auto" }} />
            </div>
            {tripPlan && !selectedList && !(narrow && !landscape && cardOpen) && (
              <TripPanel
                plan={tripPlan} plans={trips.plans} marked={tripMarkedRows} ideas={tripIdeas} counts={tripCounts}
                collapsed={tripCollapsed} onCollapsed={setTripCollapsed} onDone={() => openTripPlan("")}
                onRename={trips.rename} onDelete={trips.remove} error={trips.error}
                onAddPlace={() => { setView("map"); searchFocusRef.current?.(); }}
                bounds={bounds} onToggleMark={({ exp, state }) => (state === "marked" ? trips.unmark(tripPlan.id, { experience_id: exp.id }) : trips.mark(tripPlan.id, { experience_id: exp.id }))}
                onUnmark={(m) => trips.unmark(tripPlan.id, m.ident)} onOpen={openTripRow}
                onToggleIdea={({ exp, state }) => (state === "hidden" ? trips.show(tripPlan.id, exp.id) : trips.hide(tripPlan.id, exp.id))}
                onHideOthers={() => trips.hideOthers(tripPlan.id)} onShowAll={() => trips.showAll(tripPlan.id)}
                style={{ pointerEvents: "auto", width: "100%", boxSizing: "border-box", maxWidth: 360 }}
              />
            )}
            {selectedList && !(narrow && !landscape && cardOpen) && (
              <ListPanel
                list={selectedList} lists={lists} members={members} pickerRows={pickerRows}
                mode={listMode} onMode={setListMode} filter={listFilter} onFilter={setListFilter}
                collapsed={listCollapsed} onCollapsed={setListCollapsed}
                onRename={renameListTo} onRecolor={recolorList} onDelete={removeList}
                onRemoveMember={(m) => removeItemRow(m.item)} onAddRow={(r) => addIdentToList(selectedList.id, r.ident, r)}
                onToggleWant={toggleWantFor} onOpenMember={openMember} error={listError}
                style={{ pointerEvents: "auto", width: "100%", boxSizing: "border-box", maxWidth: 360 }}
              />
            )}
          </div>
        )}

        {openExp && !selected && (
          <ExperiencePanel
            key={experienceKey(openExp.id)} exp={openExp} photos={exps.photosFor(openExp.id)} urls={exps.urls}
            onClose={closeExperience} onStep={stepExperience} canStep={walkRef.current.length > 1}
            onUpdate={exps.update} onDelete={deleteExperienceById} onSetStatus={(id, status) => exps.update(id, { status })} onMove={startMoveExperience}
            onAddPhotos={(files) => exps.addPhotos(openExp.id, files)} onUpdatePhoto={exps.updatePhoto} onDeletePhoto={exps.removePhoto} onMakeFirstPhoto={exps.makeFirstPhoto} photoBusy={exps.photoBusy}
            pending={exps.pending} error={exps.error || trips.error} notice={expNotice} tucked={searchListOpen}
            onSheetHeightChange={setSheetHeightPx} onSideWidthChange={setSidePanelPx}
            tripControlInPeek={!!tripPlan}
            tripControl={(
              <ExperienceTripRow
                plan={tripPlan} state={openExpTripState} flush={!tripPlan} onPlanThis={() => planThisTrip(openExp)}
                onMark={() => trips.mark(tripPlan.id, { experience_id: openExp.id })} onUnmark={() => trips.unmark(tripPlan.id, { experience_id: openExp.id })}
                onHide={() => trips.hide(tripPlan.id, openExp.id)} onShow={() => trips.show(tripPlan.id, openExp.id)}
              />
            )}
          />
        )}
        {selected?.kind === "newPin" && newPinKind === "experience" && accountActive && (
          <ExperiencePanel
            key="new-experience" isNew exp={null} onClose={closePanel} onCreate={createExperience} kindSwitch={newPinSwitch}
            pending={exps.pending} error={exps.error} tucked={searchListOpen}
            onSheetHeightChange={setSheetHeightPx} onSideWidthChange={setSidePanelPx}
          />
        )}
        {selected && !(selected.kind === "newPin" && newPinKind === "experience" && accountActive) && (
          <VisitPanel
            kindSwitch={newPinSwitch}
            key={selected.kind === "place" ? `place:${selected.place.id}` : selected.kind === "manualPin" ? manualPinKey(selected.pin.name, selected.pin.lat, selected.pin.lon) : "new-pin"}
            place={panelPlace}
            pastVisits={visitsForSelected}
            onClose={closePanel}
            onSubmitVisit={accountActive ? submitVisit : undefined}
            onDeleteVisit={removeVisit}
            onEditVisit={accountActive ? editVisit : undefined}
            savedNotice={savedNotice} tucked={searchListOpen}
            pending={pending}
            error={error || (!accountActive ? "Sign in to log a visit here." : null)}
            manualNameEditable={selected.kind === "newPin"}
            manualName={manualDraftName}
            onManualNameChange={setManualDraftName}
            wishlisted={wishlistedForSelected}
            onToggleWishlist={accountActive ? toggleWishlist : undefined}
            onSheetHeightChange={setSheetHeightPx}
            onSideWidthChange={setSidePanelPx}
            dishesWithDate={dishesForSelected}
            onSaveDish={accountActive ? saveDish : undefined}
            onDeleteDish={removeDish}
            dishPending={dishPending}
            openDishWishlistNames={openDishWishlistNamesForSelected}
            listsControl={accountActive ? (<>
              {tripPlan && <TripPill planName={tripPlan.name} on={selectedOnTrip} onToggle={toggleSelectedOnTrip} />}
              <AddToListControl variant="pill" pillStyle={tripPlan ? { margin: 0 } : null} lists={lists} onListIds={listIdsForSelected} onToggle={toggleSelectedOnList} onCreate={async (name) => {
                const r = await createListNamed(name);
                if (r.ok) await toggleSelectedOnList(r.list.id);
                return r;
              }} />
            </>) : null}
          />
        )}
      </div>
    </div>
  );
}
