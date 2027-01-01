/* searchMatches — "the map shows only what the search box says" (owner 2026-12-31: "it should work like Google, where it'll
 * just only show the things on the map that line up with Capital Grill, or whatever is in the search bar").
 *
 * The search box owns the matching rows (SearchBox.jsx: saved places + the whole-snapshot search + live rows, one row per
 * restaurant). While there is a search, FoodMap draws THOSE rows and nothing else; an empty box brings every pin back. The same
 * rows feed the dropdown, so the list and the map can never disagree. Pure: no React, no Supabase, no map. */
import { isStrongMatch } from "./searchQuality.js";
import { normalizeName } from "./placeIdentity.js";
import { manualPinKey } from "./pinKeys.js";
import { haversineKm, inBounds, centerOf, fuzzyNameScore } from "./searchProximity.js";

/* Words that say WHAT KIND of place it is and are part of its name. searchQuality drops them as generic, so "the capital grill"
 * came down to "capital" alone and The Capital Pizza matched. Typed on purpose, they count when they tell two places apart.
 * ("restaurant", "place", "shop"... stay neutral: people add those to any name.) */
const KIND_WORDS = new Set(["grill", "grille", "bar", "house", "kitchen", "cafe"]);
const FILLER = new Set(["the", "and", "of", "a", "an", "restaurant", "place", "shop", "eatery", "diner", "drive", "thru"]);
const wordsOf = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const begins = (a, b) => a.startsWith(b) || b.startsWith(a);

/** Keep only the rows that also carry the kind word he typed ("grill"), when at least one row does. A row whose whole name is
 *  already inside what he typed ("Chili's" for "chilis grill") stays. With nothing to tell apart, every row stays. */
export function narrowByKindWord(query, rows) {
  const typed = wordsOf(query);
  const kinds = typed.filter((w) => KIND_WORDS.has(w));
  if (!kinds.length || typed.every((w) => KIND_WORDS.has(w) || FILLER.has(w))) return rows;
  const carries = (r) => { const hay = wordsOf(`${r.name} ${r.address || ""}`); return kinds.every((k) => hay.some((h) => h.length >= 3 && begins(h, k))); };
  const bare = (r) => { const own = wordsOf(r.name).filter((w) => !FILLER.has(w)); return own.length > 0 && own.every((w) => typed.some((t) => t === w || (w.length >= 3 && begins(t, w)))); };
  return rows.some(carries) ? rows.filter((r) => carries(r) || bare(r)) : rows;
}

/** When some rows really carry what he typed, drop the ones that only resemble it. The search is deliberately loose so a
 *  misspelling still finds the place, but that also let "Postino" match every "Post Oak ..." and "capital" match "Capitan" (live,
 *  2026-12-31). A row is CLOSE when every distinguishing typed word starts a word of its name or address, or its name is what he
 *  typed give or take a letter ("chik fila" keeps every Chick-fil-A). With no close row, the loose ones are the best there is. */
export function narrowToClose(query, rows) {
  const typed = wordsOf(query).filter((w) => !FILLER.has(w) && !KIND_WORDS.has(w));
  if (!typed.length) return rows;
  const close = (r) => {
    const hay = wordsOf(`${r.name} ${r.address || ""}`);
    return typed.every((w) => hay.some((h) => h.startsWith(w) || (w.length > 3 && w === `${h}s`))) || normalizeName(r.name).includes(normalizeName(query))
      || fuzzyNameScore(query, r.name) >= 0.8;
  };
  const kept = rows.filter(close);
  return kept.length ? kept : rows;
}

/** The one rule for which candidates count as matches, for the list and the map alike. */
export const narrowMatches = (query, rows) => narrowByKindWord(query, narrowToClose(query, rows));

/** Does this place's own name line up with what is typed? Punctuation-blind substring, or every distinguishing word with the
 *  search's own typo allowance ("capitl grill" finds a saved "Capital Grille"). */
export function nameLinesUp(query, place) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return true;
  const nq = normalizeName(q);
  if ((place.name || "").toLowerCase().includes(q) || (nq !== "" && normalizeName(place.name).includes(nq))) return true;
  return wordsOf(q).some((w) => w.length >= 3) && isStrongMatch(q, place.name, place.address);
}

const pinKeyOf = (r) => (r.kind === "manual" ? manualPinKey(r.name, r.lat, r.lon) : r.kind === "experience" ? `exp:${r.id}` : `place:${r.id}`);

/** What the map draws while searching. `own` are the key sets his own pins are kept by; `others` are the matching places he has
 *  never saved (the search rows, plus any loaded browse / live dot that lines up, so a street-level view is complete). */
export function searchPins({ query, rows: allRows, places = [], overpassPlaces = [] }) {
  const keys = new Set(allRows.map(pinKeyOf));
  const rows = allRows.filter((r) => r.kind !== "experience"); // an experience is drawn by its own square-pin layer, never as a food dot
  const others = rows.filter((r) => r.kind !== "manual" && r.lat != null && r.lon != null);
  const seen = new Set(others.map((r) => r.id));
  const loaded = [...places, ...overpassPlaces].filter((p) => !seen.has(p.id) && nameLinesUp(query, p));
  for (const p of narrowMatches(query, [...rows, ...loaded])) {
    if (p.kind || seen.has(p.id)) continue;
    // a second record of a restaurant that already has a row is not a second pin
    if (rows.some((r) => normalizeName(r.name) === normalizeName(p.name) && haversineKm(r, p) < 0.3)) continue;
    seen.add(p.id); others.push(p);
  }
  return { keys, others };
}

export const GROUP_KM = 60;      // one metro area: pressing Search frames the nearest town's matches, never Houston-to-Dallas
export const WIDE_VIEW_KM = 150; // a view wider than this shows its matches as specks, so Search zooms in on them

/** Where pressing Search should take the map: null = stay (a match is already on screen at a useful zoom), else the box
 *  { south, north, west, east } around the matches nearest to where he is looking. */
export function frameForMatches(rows, bounds) {
  const pts = (rows || []).filter((r) => r.lat != null && r.lon != null);
  if (!pts.length || !bounds) return null;
  const wide = haversineKm({ lat: bounds.south, lon: bounds.west }, { lat: bounds.north, lon: bounds.east }) > WIDE_VIEW_KM
    || Math.abs(bounds.east - bounds.west) > 90;
  if (!wide && pts.some((p) => inBounds(bounds, p))) return null;
  const center = centerOf(bounds);
  const nearest = pts.reduce((a, b) => (haversineKm(center, b) < haversineKm(center, a) ? b : a));
  const group = pts.filter((p) => haversineKm(nearest, p) <= GROUP_KM);
  const lats = group.map((p) => Number(p.lat)), lons = group.map((p) => Number(p.lon));
  return { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) };
}
