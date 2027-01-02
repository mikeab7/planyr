/* tripPlans — the PURE rules behind TRIP PLANS on the Food map (owner 2027-01-01: "plan a trip and start marking stuff ... have
 * all the trips you've offered and just be able to deselect it for while I'm planning that trip ... I don't want to delete a
 * potential trip entirely. I just want it to not show as I'm trying to plan this current one").
 * No React, no Supabase: unit-tested in test/foodTripPlans.test.js. The database seam is tripPlanStore.js, the state useTripPlans.js.
 *
 * WHAT A PLAN IS. A name, plus item rows that say one of two things about a place FOR THAT PLAN ONLY:
 *   marked   it is part of the plan: an experience (`exp:<id>`), a restaurant (`place:<id>`) or a manual pin
 *   hidden   this EXPERIENCE is not drawn on the map while this plan is the open one
 * Hiding never deletes and never changes the experience: close the plan (or open another) and it is back. A thing is marked OR
 * hidden in a plan, never both. Restaurants are never hidden by a plan.
 *
 * An item that points at an experience which no longer exists is IGNORED everywhere here (the database removes such rows by
 * cascade; between that and the next load the screen must not count or list a ghost). */
import { identityKey } from "./foodLists.js";
import { experienceKey, onMap } from "./experiences.js";

export const PLAN_NAME_MAX = 40;
export const cleanPlanName = (name) => String(name ?? "").replace(/\s+/g, " ").trim();
const nameKey = (name) => cleanPlanName(name).toLowerCase();

/** Is `name` acceptable for a plan? `exceptId` is the plan being renamed. A refusal is a message to show, never a silent default. */
export function validatePlanName(name, plans = [], exceptId = null) {
  const clean = cleanPlanName(name);
  if (!clean) return { ok: false, message: "Give the trip a name." };
  if (clean.length > PLAN_NAME_MAX) return { ok: false, message: `Keep the name under ${PLAN_NAME_MAX} characters.` };
  const clash = plans.find((p) => p.id !== exceptId && nameKey(p.name) === nameKey(clean));
  if (clash) return { ok: false, message: `You already have a trip called "${clash.name}".` };
  return { ok: true, name: clean };
}

/** A free name starting from `base` ("Moab", then "Moab 2", "Moab 3"): what "Plan this trip" on a card names the plan. */
export function uniquePlanName(base, plans = []) {
  const root = cleanPlanName(base).slice(0, PLAN_NAME_MAX - 4) || "Trip";
  const taken = new Set(plans.map((p) => nameKey(p.name)));
  if (!taken.has(nameKey(root))) return root;
  for (let n = 2; ; n += 1) { const cand = `${root} ${n}`; if (!taken.has(nameKey(cand))) return cand; }
}

/** An item row -> the identity it names: { experience_id } | { place_id } | { custom_* }. */
export function itemIdentity(row) {
  if (row.experience_id) return { experience_id: row.experience_id };
  if (row.place_id) return { place_id: row.place_id };
  return { custom_name: row.custom_name, custom_lat: row.custom_lat, custom_lon: row.custom_lon };
}
/** The one string that names a thing: `exp:<id>`, `place:<id>` or the manual pin key. The same keys the map draws pins under. */
export function identKey(ident) {
  if (!ident) return null;
  if (ident.experience_id) return experienceKey(ident.experience_id);
  return identityKey(ident);
}
export const itemKey = (row) => identKey(itemIdentity(row));

export const itemsOfPlan = (items = [], planId) => (planId ? items.filter((i) => i.plan_id === planId) : []);
export function findItem(items = [], planId, ident) {
  const key = identKey(ident);
  if (key == null) return undefined;
  return items.find((i) => i.plan_id === planId && itemKey(i) === key);
}

const liveIds = (experiences) => new Set((experiences || []).map((e) => e.id));
const alive = (item, ids) => !item.experience_id || ids.has(item.experience_id);

/** The experience ids this plan hides. Empty with no plan open: the map is then exactly what it was before plans existed. */
export function hiddenExperienceIds(items = [], planId) {
  return new Set(itemsOfPlan(items, planId).filter((i) => i.role === "hidden" && i.experience_id).map((i) => i.experience_id));
}
/** The pin keys this plan has marked (`exp:` / `place:` / `pin:`). null with no plan open. */
export function markedKeys(items = [], planId) {
  if (!planId) return null;
  return new Set(itemsOfPlan(items, planId).filter((i) => i.role === "marked").map(itemKey));
}

/** The experiences the map draws while this plan is open. `alsoId` (the open card) always draws, even when hidden, so a place
 *  reached through search or the List view is never a card with no pin. */
export function visibleExperiences(experiences = [], hidden = new Set(), alsoId = null) {
  return hidden.size ? experiences.filter((e) => !hidden.has(e.id) || e.id === alsoId) : experiences;
}

/** What one tap on "Hide all the others" hides: every experience on the map that this plan has neither marked nor already hidden. */
export function hideOthersTargets(experiences = [], items = [], planId) {
  const mine = new Map(itemsOfPlan(items, planId).filter((i) => i.experience_id).map((i) => [i.experience_id, i.role]));
  return experiences.filter((e) => onMap(e) && !mine.has(e.id)).map((e) => e.id);
}

/** { marked, hidden } for the plan's one-line summary. Ghost items are not counted. */
export function planCounts(items = [], planId, experiences = []) {
  const ids = liveIds(experiences);
  let marked = 0, hidden = 0;
  for (const i of itemsOfPlan(items, planId)) { if (!alive(i, ids)) continue; if (i.role === "hidden") hidden += 1; else marked += 1; }
  return { marked, hidden };
}
export function countsLine({ marked, hidden }) {
  const m = `${marked} marked`;
  return hidden ? `${m} · ${hidden} trip ${hidden === 1 ? "idea" : "ideas"} hidden` : m;
}

/** The plan's marked things as rows, in the order marked: { item, key, ident, kind: "experience" | "place" | "manual", name, lat, lon, exp }.
 *  `nameOfPlace(ident)` -> { name, lat, lon } | null for a snapshot place still loading (shown as "…", never dropped). */
export function markedRecords(items = [], planId, { experiences = [], nameOfPlace } = {}) {
  const byId = new Map(experiences.map((e) => [e.id, e]));
  const out = [];
  for (const item of itemsOfPlan(items, planId)) {
    if (item.role !== "marked") continue;
    const ident = itemIdentity(item);
    if (ident.experience_id) {
      const exp = byId.get(ident.experience_id);
      if (exp) out.push({ item, ident, key: identKey(ident), kind: "experience", name: exp.name, lat: exp.lat, lon: exp.lon, exp });
    } else if (ident.place_id) {
      const info = nameOfPlace?.(ident);
      out.push({ item, ident, key: identKey(ident), kind: "place", name: info?.name ?? "…", lat: info?.lat ?? null, lon: info?.lon ?? null });
    } else {
      out.push({ item, ident, key: identKey(ident), kind: "manual", name: ident.custom_name, lat: ident.custom_lat, lon: ident.custom_lon });
    }
  }
  return out;
}

/** Every experience that could be on the map, with where it stands in this plan: { exp, state: "marked" | "hidden" | "shown" }.
 *  Marked first, then shown, then hidden; by name inside each. Passed experiences are left out (they are off the map anyway). */
const STATE_RANK = { marked: 0, shown: 1, hidden: 2 };
export function ideaRows(experiences = [], items = [], planId) {
  const mine = new Map(itemsOfPlan(items, planId).filter((i) => i.experience_id).map((i) => [i.experience_id, i.role]));
  return experiences.filter(onMap)
    .map((exp) => ({ exp, state: mine.get(exp.id) || "shown" }))
    .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || String(a.exp.name).localeCompare(String(b.exp.name)));
}

/** The plan card's run-down list (owner 2027-01-02: fill a trip "location-wise" or "via list, just from the existing list").
 *  `scope` "view" keeps only the ideas inside the map's current bounds, so he moves the map to an area and sees what is there;
 *  "all" keeps every one. Sorted by NAME ONLY, so a row never jumps when he taps Add on it. Pure. */
export function ideasForPanel(rows = [], { scope = "all", bounds = null } = {}) {
  const inView = (e) => bounds && e.lat != null && e.lon != null && e.lat >= bounds.south && e.lat <= bounds.north
    && (bounds.west <= bounds.east ? e.lon >= bounds.west && e.lon <= bounds.east : e.lon >= bounds.west || e.lon <= bounds.east);
  return rows.filter((r) => scope !== "view" || inView(r.exp)).slice().sort((a, b) => String(a.exp.name).localeCompare(String(b.exp.name)));
}
