/* foodFixture — a fully-mocked, signed-in /food session for browser harnesses. NOTHING here talks
 * to the real Supabase project or touches the owner's food list: every request to the fixture
 * Supabase origin is answered from the in-memory fixture below, and every write (POST/PATCH/DELETE
 * on food_visits) is RECORDED into `state.writes`, never sent anywhere. Build the app with
 *   VITE_SUPABASE_URL=https://plnrtestfood123456.supabase.co VITE_SUPABASE_ANON_KEY=fixture-anon
 * so the client points at the mocked origin (same pattern as e2e/new1-team-plan-count.spec.js).
 *
 * The fixture holds the shapes the owner's real phone walk hit (B2046224):
 *   · DAO'N       — saved as a MANUAL pin AND present in the place snapshot ~40 m away (the duplicate)
 *   · Dao'n-style spelling variants of the same pair (curly apostrophe / lower case) via `variant`
 *   · Fadi's Mediterranean Grill — a snapshot restaurant he has NEVER saved, ~9 km from the map's start
 *   · Torchy's Tacos ×2 — a real chain: two genuinely different branches, must stay two rows
 */
// FOOD_FIXTURE_HOST: point the same mock at a DEPLOYED bundle's Supabase host, so a cloud box with no test login can still drive the live build (every call is answered here).
export const SUPABASE_HOST = process.env.FOOD_FIXTURE_HOST || "plnrtestfood123456.supabase.co";
// What the mocked geocoder knows (Nominatim jsonv2 shape). None of these is in the experiences fixture except by name test below.
export const LOOKUP_ROWS = [
  { place_id: 1, osm_type: "relation", osm_id: 9001, lat: "38.7331", lon: "-109.5925", name: "Arches National Park", display_name: "Arches National Park, Grand County, Utah, United States", category: "boundary", type: "national_park", address: { county: "Grand County", state: "Utah", country: "United States" } },
  { place_id: 2, osm_type: "way", osm_id: 9002, lat: "38.7436", lon: "-109.4993", name: "Delicate Arch Trail", display_name: "Delicate Arch Trail, Grand County, Utah, United States", category: "highway", type: "path", address: { county: "Grand County", state: "Utah", country: "United States" } },
  { place_id: 3, osm_type: "node", osm_id: 9003, lat: "38.5733", lon: "-109.5498", name: "Hoodoo Moab Hotel", display_name: "Hoodoo Moab Hotel, Moab, Utah, United States", category: "tourism", type: "hotel", address: { town: "Moab", state: "Utah", country: "United States" } },
];
export const STORAGE_KEY = `sb-${SUPABASE_HOST.split(".")[0]}-auth-token`;
export const FIXTURE_UID = "00000000-0000-4000-8000-00000000f00d";

export const START = { lat: 29.7604, lon: -95.3698 }; // downtown Houston (the map's default centre)
export const DAON_AT = { lat: 29.7380, lon: -95.5300 };

function authSession() {
  const now = Math.floor(Date.now() / 1000);
  const iso = new Date().toISOString();
  return {
    access_token: "fixture-access-token", token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    refresh_token: "fixture-refresh-token",
    user: { id: FIXTURE_UID, aud: "authenticated", role: "authenticated", email: "fixture@example.test",
      email_confirmed_at: iso, phone: "", confirmed_at: iso, last_sign_in_at: iso,
      app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: iso, updated_at: iso },
  };
}

/** variant: "plain" (DAO'N / DAO'N) · "case" (manual "dao'n" vs snapshot "DAO'N") · "curly" (manual "DAO’N"). */
/** `aburi: true` adds Aburi Sushi (2800 Southwest Fwy) with one past visit — the place the owner's
 *  real-iPhone screenshot was taken on (B2046224 ×3) — for verify-food-ios-screens. Off by default
 *  so every other harness's counts are unchanged. */
export const ABURI_ID = "fx-aburi";
// Experiences (2027-01-01): three of his places near the fixture's start, with 3 / 1 / 0 photos, one of each status on the map.
export const EXP_IDS = { zion: "00000000-0000-4000-8000-0000000e0001", bend: "00000000-0000-4000-8000-0000000e0002", trail: "00000000-0000-4000-8000-0000000e0003", passed: "00000000-0000-4000-8000-0000000e0004", moab: "00000000-0000-4000-8000-0000000e0005", banff: "00000000-0000-4000-8000-0000000e0006" };
function makeExperiences(withTrips = false) {
  const e = (id, name, kind, status, lat, lon, extra = {}) => ({ id, user_id: FIXTURE_UID, name, kind, status, lat, lon, region: "Texas", summary: null, best_time: null, cost_note: null, details: null, things_to_do: [], notes: null, source: null, created_at: "2026-12-30T12:00:00Z", updated_at: "2026-12-30T12:00:00Z", ...extra });
  const experiences = [
    e(EXP_IDS.zion, "Zion Canyon Overlook", "hike", "idea", START.lat + 0.03, START.lon - 0.05, { region: "Utah", summary: "Red walls a half mile high, with a river at the bottom.", best_time: "Late April", cost_note: "About $2,400 for two", things_to_do: ["Canyon Overlook: 1 mi", "E-bike the canyon road"], details: "The catch: shuttle lines by ten." }),
    e(EXP_IDS.bend, "Big Bend Jeep Loop", "jeep", "going", START.lat - 0.03, START.lon + 0.04),
    e(EXP_IDS.trail, "Buffalo Bayou Ride", "bike", "been", START.lat + 0.012, START.lon + 0.02),
    e(EXP_IDS.passed, "Crowded Boardwalk", "view", "pass", START.lat - 0.01, START.lon - 0.02),
    // `trips: true` (verify-food-trip-plans): two whole-trip ideas, the kind "Plan this trip" hides from one another.
    ...(withTrips ? [e(EXP_IDS.moab, "Moab", "trip", "idea", START.lat + 0.05, START.lon + 0.06, { region: "Utah" }), e(EXP_IDS.banff, "Banff", "trip", "idea", START.lat - 0.05, START.lon - 0.06, { region: "Alberta" })] : []),
  ];
  const ph = (n, expId, position, caption, credit) => ({ id: `00000000-0000-4000-8000-0000000f000${n}`, user_id: FIXTURE_UID, experience_id: expId, storage_path: `${FIXTURE_UID}/${expId}/fx-${n}.jpg`, caption, credit, position, width: 1600, height: 900, created_at: `2026-12-30T12:0${n}:00Z` });
  const experiencePhotos = [
    ph(1, EXP_IDS.zion, 0, "The overlook at sunrise", "A. Walker, CC BY-SA 4.0"), ph(2, EXP_IDS.zion, 1, "The river trail", "B. Stone, CC BY 2.0"), ph(3, EXP_IDS.zion, 2, null, "C. Reyes, CC0"),
    ph(4, EXP_IDS.bend, 0, "Old Ore Road", "D. Lane, CC BY 2.0"),
  ];
  return { experiences, experiencePhotos };
}
const FX_COLORS = ["#B5533C", "#3C6FB5", "#3C9B6A", "#8A5BB5", "#B5963C", "#3CA3B5"];
function fixturePhotoSvg(path) {
  const n = [...path].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const label = path.split("/").pop().replace(/\.jpg$/, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="${FX_COLORS[n % FX_COLORS.length]}"/><circle cx="1250" cy="240" r="110" fill="#fff" fill-opacity=".55"/><path d="M0 900 L420 380 L760 700 L1080 300 L1600 900Z" fill="#000" fill-opacity=".3"/><text x="60" y="130" font-family="sans-serif" font-size="84" font-weight="700" fill="#fff">${label}</text></svg>`;
}

export function makeFixture({ variant = "plain", aburi = false, dishes = false, experiences: withExperiences = false, trips: withTrips = false } = {}) {
  const manualName = variant === "case" ? "dao'n" : variant === "curly" ? "DAO’N" : "DAO'N";
  const places = [
    { id: "fx-daon", name: "DAO'N", lat: DAON_AT.lat + 0.00035, lon: DAON_AT.lon, category: "restaurant", cuisine: "asian", address: "1 Fixture Way, Houston, TX 77077", brand: null, source: "fixture", source_licence: "x", metro: "houston", confidence: 0.95 },
    { id: "fx-fadis", name: "Fadi's Mediterranean Grill", lat: 29.6800, lon: -95.4600, category: "restaurant", cuisine: "mediterranean", address: "2 Fixture Way, Houston, TX 77036", brand: null, source: "fixture", source_licence: "x", metro: "houston", confidence: 0.97 },
    { id: "fx-torchys-a", name: "Torchy's Tacos", lat: 29.7400, lon: -95.4000, category: "restaurant", cuisine: "mexican", address: "3 Fixture Way, Houston, TX 77002", brand: "Torchy's", source: "fixture", source_licence: "x", metro: "houston", confidence: 0.97 },
    { id: "fx-torchys-b", name: "Torchy's Tacos", lat: 29.7700, lon: -95.4300, category: "restaurant", cuisine: "mexican", address: "4 Fixture Way, Houston, TX 77007", brand: "Torchy's", source: "fixture", source_licence: "x", metro: "houston", confidence: 0.97 },
  ];
  const visits = [{
    id: "00000000-0000-4000-8000-0000000000a1", user_id: FIXTURE_UID, place_id: null,
    custom_name: manualName, custom_lat: DAON_AT.lat, custom_lon: DAON_AT.lon,
    visited_on: "2026-09-01", rating: "8.5", rating_ambiance: null, cost: null, what_i_had: "noodles", what_was_good: null, notes: null,
    created_at: "2026-09-01T12:00:00Z", updated_at: "2026-09-01T12:00:00Z",
  }];
  if (aburi) {
    places.push({ id: ABURI_ID, name: "Aburi Sushi", lat: 29.7392, lon: -95.4151, category: "sushi_restaurant", cuisine: "sushi", address: "2800 Southwest Fwy, Houston, TX 77098", brand: null, source: "fixture", source_licence: "x", metro: "houston", confidence: 0.97 });
    visits.push({
      id: "00000000-0000-4000-8000-0000000000b1", user_id: FIXTURE_UID, place_id: ABURI_ID,
      custom_name: null, custom_lat: null, custom_lon: null,
      visited_on: "2026-09-20", rating: "8.75", rating_ambiance: "8", cost: "64.20", what_i_had: null, what_was_good: "the aburi salmon", notes: null,
      created_at: "2026-09-20T12:00:00Z", updated_at: "2026-09-20T12:00:00Z",
    });
  }
  // `dishes: true` (needs `aburi`): the place card as the owner's iPhone screenshot showed it — an undated second visit ("No date") and one
  // dish in each group (WHAT TO ORDER / MAYBE / SKIP) so every section label, the Skip chevron and "+ Add a dish" are on screen (NEW-1/NEW-2, 2026-10-27).
  const dishRows = [];
  if (aburi && dishes) {
    visits.push({
      id: "00000000-0000-4000-8000-0000000000b2", user_id: FIXTURE_UID, place_id: ABURI_ID,
      custom_name: null, custom_lat: null, custom_lon: null,
      visited_on: null, rating: "7.5", rating_ambiance: "7.5", cost: null, what_i_had: null, what_was_good: null, notes: null,
      created_at: "2026-09-21T12:00:00Z", updated_at: "2026-09-21T12:00:00Z",
    });
    const d = (n, name, score, order_again, note = null) => ({ id: `00000000-0000-4000-8000-0000000000d${n}`, user_id: FIXTURE_UID, visit_id: "00000000-0000-4000-8000-0000000000b1", place_id: ABURI_ID, name, course: null, score, order_again, price_cents: null, note, rated_on: null, created_at: `2026-09-20T12:0${n}:00Z`, updated_at: `2026-09-20T12:0${n}:00Z` });
    dishRows.push(d(1, "Aburi Salmon Nigiri", "9.5", "yes", "ask for the extra torch"), d(2, "Miso Soup", "7", "yes"), d(3, "Edamame", "8", null), d(4, "Udon", "4.5", "no"));
  }
  // lists / listItems / wishlist (NEW-1 / B2088288): in-memory, stateful, so a harness can drive the real list UI.
  const exp = withExperiences ? makeExperiences(withTrips) : { experiences: [], experiencePhotos: [] };
  return { places, visits, dishes: dishRows, writes: [], manualName, lists: [], listItems: [], wishlist: [], tripPlans: [], tripPlanItems: [], ...exp, files: {} };
}

export async function installFixture(page, state, { e2e = true } = {}) {
  await page.addInitScript(([key, session, flag]) => {
    try { window.localStorage.setItem(key, JSON.stringify(session)); } catch (_) {}
    if (flag) window.__PLANYR_E2E = true; // exposes window.__foodMap (read-only camera reads)
  }, [STORAGE_KEY, authSession(), e2e]);
  await page.routeWebSocket(/.*/, (ws) => { try { ws.close(); } catch (_) {} });
  await page.route("**/*", async (route) => {
    const req = route.request();
    let u; try { u = new URL(req.url()); } catch (_) { return route.continue(); }
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return route.continue();
    if (process.env.FOOD_FIXTURE_HOST && u.hostname === "planyr.io") return u.pathname.startsWith("/api/") ? route.abort() : route.continue(); // the deployed bundle itself; its server functions stay out of a mocked run
    if (u.hostname === "nominatim.openstreetmap.org") { // the "look it up everywhere" geocoder: canned, stateful, can be made to fail
      state.lookupCalls = (state.lookupCalls || 0) + 1;
      if (state.failLookup) return route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "down" });
      const q = (u.searchParams.get("q") || "").toLowerCase();
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify((state.lookup || LOOKUP_ROWS).filter((r) => r.name.toLowerCase().includes(q))) });
    }
    if (u.hostname !== SUPABASE_HOST) return route.abort(); // tiles / GIS / fonts: blocked, deterministic
    const path = u.pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (path === "/auth/v1/user") return json(authSession().user);
    if (path.startsWith("/auth/v1/")) return json({});
    if (path === "/rest/v1/rpc/food_places_in_bounds_sampled") {
      const b = JSON.parse(req.postData() || "{}");
      const rows = state.places.filter((p) => p.lat >= b.p_south && p.lat <= b.p_north && p.lon >= b.p_west && p.lon <= b.p_east);
      return json(rows.map((p) => ({ ...p, total_matched: rows.length })));
    }
    if (path === "/rest/v1/rpc/food_places_search_by_name") {
      const b = JSON.parse(req.postData() || "{}");
      const q = (b.p_query || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const rows = state.places.filter((p) => p.name.toLowerCase().replace(/[^a-z0-9]/g, "").includes(q));
      return json(rows.map((p) => ({ ...p, sim: 1, distance_km: 1 })));
    }
    if (path === "/rest/v1/food_places") {
      const ids = (u.searchParams.get("id") || "").replace(/^in\.\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, ""));
      return json(state.places.filter((p) => ids.includes(p.id)));
    }
    if (path === "/rest/v1/food_visits") {
      if (req.method() === "GET") return json(state.visits);
      if (req.method() === "POST") {
        const body = JSON.parse(req.postData() || "{}");
        state.writes.push({ method: "POST", table: "food_visits", body });
        const row = { id: `00000000-0000-4000-8000-${String(state.writes.length).padStart(12, "0")}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
        state.visits = [row, ...state.visits];
        return json(row, 201);
      }
      state.writes.push({ method: req.method(), table: "food_visits", body: req.postData() });
      if (req.method() === "PATCH") { // PostgREST hands the edited row back (.select().single()), and the app puts THAT on screen
        const id = (u.searchParams.get("id") || "").replace(/^eq\./, "");
        state.visits = state.visits.map((v) => (v.id === id ? { ...v, ...JSON.parse(req.postData() || "{}"), updated_at: new Date().toISOString() } : v));
        return json(state.visits.find((v) => v.id === id) || {});
      }
      return json([]);
    }
    // Named restaurant lists + the want-to-try flag: a tiny stateful PostgREST (id=eq.<id> filters, unique list name,
    // composite-owner FK and ON DELETE CASCADE modelled the way db/food_lists.sql defines them).
    // Experiences + their private photo bucket: stateful rows, and a storage stand-in (upload, signed links, the picture itself, remove).
    const EXP_TABLES = { "/rest/v1/food_experiences": "experiences", "/rest/v1/food_experience_photos": "experiencePhotos" };
    if (EXP_TABLES[path]) {
      const key = EXP_TABLES[path];
      state[key] = state[key] || [];
      const idEq = (u.searchParams.get("id") || "").replace(/^eq\./, "");
      if (req.method() === "GET") return json(state[key]);
      const body = req.postData() ? JSON.parse(req.postData()) : {};
      state.writes.push({ method: req.method(), table: path.split("/").pop(), id: idEq || undefined, body });
      if (state.failExperienceWrites) return json({ code: "42501", message: "fixture: write refused" }, 403);
      if (req.method() === "POST") {
        const row = { id: `00000000-0000-4000-9100-${String(Date.now() % 1e9).padStart(9, "0")}${String((state._seq = (state._seq || 0) + 1)).padStart(3, "0")}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
        state[key] = [...state[key], row];
        return json(row, 201);
      }
      if (req.method() === "PATCH") {
        state[key] = state[key].map((r) => (r.id === idEq ? { ...r, ...body, updated_at: new Date().toISOString() } : r));
        return json(state[key].find((r) => r.id === idEq) || null);
      }
      if (req.method() === "DELETE") {
        state[key] = state[key].filter((r) => r.id !== idEq);
        if (key === "experiences") state.experiencePhotos = (state.experiencePhotos || []).filter((p) => p.experience_id !== idEq); // ON DELETE CASCADE
        if (key === "experiences") state.tripPlanItems = (state.tripPlanItems || []).filter((i) => i.experience_id !== idEq); // ON DELETE CASCADE
        return json([]);
      }
    }
    // Trip plans (db/food_trip_plans.sql): stateful; unique plan name, one row per (plan, thing), cascade from the plan and from an experience.
    const TRIP_TABLES = { "/rest/v1/food_trip_plans": "tripPlans", "/rest/v1/food_trip_plan_items": "tripPlanItems" };
    if (TRIP_TABLES[path]) {
      const key = TRIP_TABLES[path];
      state[key] = state[key] || [];
      const f = u.searchParams.get("id") || "";
      const ids = f.startsWith("in.") ? f.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")) : [f.replace(/^eq\./, "")];
      if (req.method() === "GET") return json(state[key]);
      const body = req.postData() ? JSON.parse(req.postData()) : {};
      state.writes.push({ method: req.method(), table: path.split("/").pop(), ids, body });
      if (state.failTripWrites) return json({ code: "42501", message: "fixture: write refused" }, 403);
      const now = new Date().toISOString();
      const mint = () => `00000000-0000-4000-9200-${String(Date.now() % 1e9).padStart(9, "0")}${String((state._seq = (state._seq || 0) + 1)).padStart(3, "0")}`;
      if (req.method() === "POST") {
        if (key === "tripPlans") {
          if (state.tripPlans.some((p) => p.name.trim().toLowerCase() === String(body.name).trim().toLowerCase())) return json({ code: "23505", message: 'duplicate key value violates unique constraint "food_trip_plans_user_name_uidx"' }, 409);
          const row = { id: mint(), created_at: now, updated_at: now, ...body };
          state.tripPlans = [...state.tripPlans, row];
          return json(row, 201);
        }
        const rows = (Array.isArray(body) ? body : [body]).map((r) => ({ id: mint(), created_at: now, experience_id: null, place_id: null, custom_name: null, custom_lat: null, custom_lon: null, ...r }));
        const same = (a, b) => a.plan_id === b.plan_id && a.experience_id === b.experience_id && a.place_id === b.place_id && a.custom_name === b.custom_name;
        if (rows.some((r) => state.tripPlanItems.some((x) => same(x, r)))) return json({ code: "23505", message: "duplicate key value violates unique constraint" }, 409);
        state.tripPlanItems = [...state.tripPlanItems, ...rows];
        return json(rows, 201);
      }
      if (req.method() === "PATCH") {
        state[key] = state[key].map((r) => (ids.includes(r.id) ? { ...r, ...body, updated_at: now } : r));
        return json(state[key].find((r) => ids.includes(r.id)) || null);
      }
      if (req.method() === "DELETE") {
        state[key] = state[key].filter((r) => !ids.includes(r.id));
        if (key === "tripPlans") state.tripPlanItems = (state.tripPlanItems || []).filter((i) => !ids.includes(i.plan_id)); // cascade
        return json([]);
      }
    }
    const BUCKET = "food-experience-photos";
    if (path === `/storage/v1/object/sign/${BUCKET}` && req.method() === "POST") {
      const { paths = [] } = JSON.parse(req.postData() || "{}");
      return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/${BUCKET}/${p}?token=fx`, error: null })));
    }
    if (path.startsWith(`/storage/v1/object/sign/${BUCKET}/`) && req.method() === "GET") {
      const key = decodeURIComponent(path.slice(`/storage/v1/object/sign/${BUCKET}/`.length));
      return route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: fixturePhotoSvg(key) });
    }
    if (path.startsWith(`/storage/v1/object/${BUCKET}/`) && req.method() === "POST") {
      const key = decodeURIComponent(path.slice(`/storage/v1/object/${BUCKET}/`.length));
      state.files = { ...(state.files || {}), [key]: (req.postDataBuffer() || Buffer.alloc(0)).length };
      state.writes.push({ method: "UPLOAD", table: BUCKET, path: key, bytes: state.files[key] });
      return json({ Key: `${BUCKET}/${key}`, Id: "fx" });
    }
    if (path === `/storage/v1/object/${BUCKET}` && req.method() === "DELETE") {
      const { prefixes = [] } = JSON.parse(req.postData() || "{}");
      for (const k of prefixes) if (state.files) delete state.files[k];
      state.writes.push({ method: "REMOVE", table: BUCKET, paths: prefixes });
      return json(prefixes.map((name) => ({ name })));
    }
    const LIST_TABLES = { "/rest/v1/food_lists": "lists", "/rest/v1/food_list_items": "listItems", "/rest/v1/food_wishlist": "wishlist" };
    if (LIST_TABLES[path]) {
      const key = LIST_TABLES[path];
      state[key] = state[key] || [];
      const idEq = (u.searchParams.get("id") || "").replace(/^eq\./, "");
      if (req.method() === "GET") return json(state[key]);
      const body = req.postData() ? JSON.parse(req.postData()) : {};
      if (req.method() === "POST") {
        const row = { id: `00000000-0000-4000-9000-${String(Date.now() % 1e9).padStart(9, "0")}${String((state._seq = (state._seq || 0) + 1)).padStart(3, "0")}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
        if (key === "lists" && state.lists.some((l) => l.name.trim().toLowerCase() === String(row.name).trim().toLowerCase())) {
          return json({ code: "23505", message: 'duplicate key value violates unique constraint "food_lists_user_name_uidx"' }, 409);
        }
        state[key] = [...state[key], row];
        state.writes.push({ method: "POST", table: path.split("/").pop(), body });
        return json(row, 201);
      }
      if (req.method() === "PATCH") {
        state[key] = state[key].map((r) => (r.id === idEq ? { ...r, ...body, updated_at: new Date().toISOString() } : r));
        state.writes.push({ method: "PATCH", table: path.split("/").pop(), body });
        return json([]);
      }
      if (req.method() === "DELETE") {
        state[key] = state[key].filter((r) => r.id !== idEq);
        if (key === "lists") state.listItems = (state.listItems || []).filter((i) => i.list_id !== idEq); // cascade on list_id ONLY
        state.writes.push({ method: "DELETE", table: path.split("/").pop(), id: idEq });
        return json([]);
      }
    }
    // food_dishes: stateful (insert / id=eq.<id> and id=in.(…) edits and deletes), place_id filled from the visit like the DB trigger does.
    if (path === "/rest/v1/food_dishes") {
      state.dishes = state.dishes || [];
      if (req.method() === "GET") return json(state.dishes);
      const f = u.searchParams.get("id") || "";
      const ids = f.startsWith("in.") ? f.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")) : [f.replace(/^eq\./, "")];
      const body = req.postData() ? JSON.parse(req.postData()) : {};
      state.writes.push({ method: req.method(), table: "food_dishes", ids, body });
      const now = new Date().toISOString();
      const one = (rows) => json(/vnd\.pgrst\.object/.test(req.headers().accept || "") ? rows[0] : rows, req.method() === "POST" ? 201 : 200);
      if (req.method() === "POST") { // one dish, or the whole array a new visit sends in one insert
        const rows = (Array.isArray(body) ? body : [body]).map((dish, i) => ({ id: `00000000-0000-4000-a000-${String(state.writes.length * 100 + i).padStart(12, "0")}`, user_id: FIXTURE_UID, course: null, score: null, order_again: null, price_cents: null, note: null, rated_on: null, created_at: now, updated_at: now, ...dish, place_id: state.visits.find((v) => v.id === dish.visit_id)?.place_id ?? null }));
        state.dishes = [...state.dishes, ...rows];
        return one(rows);
      }
      if (req.method() === "PATCH") { state.dishes = state.dishes.map((r) => (ids.includes(r.id) ? { ...r, ...body, updated_at: now } : r)); return one(state.dishes.filter((r) => ids.includes(r.id))); }
      if (req.method() === "DELETE") { state.dishes = state.dishes.filter((r) => !ids.includes(r.id)); return json([]); }
    }
    if (path.startsWith("/rest/v1/")) return json([]); // dish wishlist, place prefs: empty
    return json({});
  });
}
