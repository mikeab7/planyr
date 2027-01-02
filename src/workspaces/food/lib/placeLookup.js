/* placeLookup — "look it up everywhere": find ANY named place in the world (a park, a trail, a town, a hotel, a lake) so he can
 * add it to his ideas or to the trip he is planning himself, in seconds, without asking anyone to import it
 * (owner 2027-01-02: "I need to be able to add places all the time and very easily and quickly. And I can't really do that
 * because I have to tell you").
 *
 * The ordinary search box only knows the restaurant snapshot (three metros) plus his own places. This is the other door:
 * OpenStreetMap's Nominatim geocoder. Free, no key, no account.
 *
 * FAIR USE (Nominatim's usage policy), respected the ways a browser can:
 *   1. NEVER AS-YOU-TYPE. The policy forbids autocomplete. `lookupPlaces` is called only from an explicit press of the
 *      "Look up … everywhere" row in SearchBox, never from a keystroke or a pan.
 *   2. CACHED per session by query: a repeat never re-hits the network.
 *   3. The request identifies itself by the Origin / Referer the browser sends for planyr.io (JS cannot set User-Agent).
 * LOUD-FAILURE: a failed lookup returns `{ error }`, which the box shows as "didn't load, try again", never as "nothing found".
 *
 * Pure parts (lookupUrl, isStreet, kindForLookup, fromNominatim, nearSame) are exported for the unit test. */
import { normalizeName } from "./placeIdentity.js";
import { haversineKm } from "./searchProximity.js";

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
export const LOOKUP_LIMIT = 6;
export const SAME_PLACE_KM = 2; // a saved experience this close with the same name IS this place: open it, never make a second

const cache = new Map(); // key -> rows

export function lookupUrl(query) {
  // NO map-view bias, on purpose: a trip is somewhere else. Measured 2027-01-02 from a Houston view, a bias listed "Banff
  // Street, Houston" above Banff and a Texas pond above Lake Louise; the geocoder's own world-importance order gets them right.
  // Asks for more than it shows because ordinary streets are dropped (`isStreet`).
  const p = new URLSearchParams({ format: "jsonv2", addressdetails: "1", limit: String(LOOKUP_LIMIT + 6), dedupe: "1", q: String(query || "").trim() });
  return `${ENDPOINT}?${p.toString()}`;
}

const TRAIL_WAYS = new Set(["path", "footway", "track", "trailhead", "cycleway", "bridleway", "steps", "pedestrian", "rest_area", "services"]);
/** An ordinary street ("Banff Street") is never what a trip search means; a trail or a track is. */
export const isStreet = (row) => (row?.category || row?.class) === "highway" && !TRAIL_WAYS.has(row?.type);

const HIKE = new Set(["path", "footway", "track", "trailhead", "peak", "hiking", "bridleway", "volcano", "ridge", "saddle", "cliff", "cave_entrance", "valley"]);
const WATER = new Set(["water", "bay", "beach", "river", "stream", "waterfall", "marina", "spring", "hot_spring", "lake", "reservoir", "strait", "cape", "coastline"]);
const SIGHT = new Set(["viewpoint", "attraction", "museum", "artwork", "monument", "memorial", "castle", "ruins", "archaeological_site", "theme_park", "zoo", "aquarium", "gallery", "arch", "rock", "geyser"]);
const AREA = new Set(["national_park", "protected_area", "park", "nature_reserve", "administrative", "city", "town", "village", "hamlet", "state", "county", "country", "island", "region", "suburb", "neighbourhood"]);

/** Which of his experience kinds a looked-up place most likely is. A guess he can change on the card; "other" when unsure. */
export function kindForLookup(row) {
  const cls = row?.category || row?.class || "", type = row?.type || "";
  if (type === "cycleway" || (cls === "route" && type === "bicycle")) return "bike";
  if (HIKE.has(type) || (cls === "route" && (type === "hiking" || type === "foot"))) return "hike";
  if (WATER.has(type) || cls === "waterway") return "water";
  if (SIGHT.has(type) || cls === "historic") return "view";
  if (AREA.has(type) || cls === "place" || cls === "boundary") return "trip";
  return "other";
}

const words = (s) => String(s || "").replace(/_/g, " ").trim();
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** One Nominatim row → the row the search box lists and FoodApp saves. Null when it has no usable name or spot. */
export function fromNominatim(row) {
  const lat = Number(row?.lat), lon = Number(row?.lon);
  const a = row?.address || {};
  const name = String(row?.name || String(row?.display_name || "").split(",")[0] || "").trim();
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const town = a.city || a.town || a.village || a.hamlet || a.county || null;
  const region = [town, a.state || a.province || a.region, a.country].filter((v, i, l) => v && v !== name && l.indexOf(v) === i).join(", ") || null;
  const typeWord = cap(words(row.type === "administrative" || row.type === "yes" ? (row.addresstype || row.category || row.class) : row.type)) || null;
  return {
    kind: "lookup",
    id: `lookup:${row.osm_type || "x"}/${row.osm_id ?? row.place_id ?? `${lat},${lon}`}`,
    name, lat, lon, region, typeWord,
    address: [typeWord, region].filter(Boolean).join(" · ") || null, // the row's second line
    expKind: kindForLookup(row),
  };
}

/** The saved experience that already IS this looked-up place (same name, punctuation-blind, within SAME_PLACE_KM), or null. */
export function nearSame(row, experiences) {
  const n = normalizeName(row?.name);
  if (!n) return null;
  return (experiences || []).find((e) => normalizeName(e.name) === n && e.lat != null && e.lon != null && haversineKm({ lat: e.lat, lon: e.lon }, { lat: row.lat, lon: row.lon }) <= SAME_PLACE_KM) || null;
}

/** Look a name up everywhere. `{ data: rows[], error: null }` or `{ data: [], error: "…" }`; never throws. */
export async function lookupPlaces(query, _center, { fetchImpl = typeof fetch !== "undefined" ? fetch : null } = {}) {
  const q = String(query || "").trim();
  if (!q) return { data: [], error: null };
  const key = q.toLowerCase();
  if (cache.has(key)) return { data: cache.get(key), error: null, cached: true };
  try {
    const resp = await fetchImpl(lookupUrl(q), { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`lookup answered ${resp.status}`);
    const json = await resp.json();
    const seen = new Set();
    const rows = (Array.isArray(json) ? json : []).filter((r) => !isStreet(r)).map(fromNominatim).filter((r) => {
      if (!r) return false;
      const k = `${normalizeName(r.name)}|${r.lat.toFixed(2)},${r.lon.toFixed(2)}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, LOOKUP_LIMIT);
    cache.set(key, rows);
    return { data: rows, error: null };
  } catch (err) {
    console.error("[food] place lookup failed", err);
    return { data: [], error: "The lookup didn't load. Try again." };
  }
}

export const _clearLookupCache = () => cache.clear(); // tests only
