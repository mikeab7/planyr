/* experiences — the PURE rules for experiences on the Food map (owner 2027-01-01: trips, Jeep trails, hikes, bike rides; option C,
 * "a bigger photo that takes up the whole phone screen, like width-wise ... where I can like scroll through the photos").
 * No React, no Supabase, no map: unit-tested in test/foodExperiences.test.js.
 *
 * HOW THE TWO KINDS OF PIN ARE TOLD APART. Food stays a round dot in the rating colours. An experience is a SQUARE carrying a
 * symbol, in violet, so the shape still says which is which where the colours are hard to read against the ground.
 *   white square, violet symbol = an idea he is considering      filled violet = he is going      filled + a green tick = he has been
 *   passed = off the map (it stays in the List view, where it can be brought back)
 *
 * Colours are literals on purpose, exactly like lib/foodPins.js: a map paint value and a canvas have no CSS cascade. The
 * matching CSS tokens for the card are --accent-experience / --accent-experience-text / --on-accent-experience (index.css). */
import { normalizeName } from "./placeIdentity.js";
import { haversineKm } from "./searchProximity.js";

export const EXPERIENCE_COLOR = "#6A3FB5"; // = --accent-experience
export const EXPERIENCE_DONE_COLOR = "#1D9E75"; // the "been" tick: the same green a visited restaurant falls back to

/* The symbols are Material Design Icons (Pictogrammers, Apache License 2.0, https://pictogrammers.com/library/mdi/):
 * image-filter-hdr, hiking, car-pickup, bike, kayaking, binoculars, star. Path data unchanged, 24 x 24 box. */
export const KINDS = Object.freeze([
  { key: "trip", label: "Trip", path: "M14,6L10.25,11L13.1,14.8L11.5,16C9.81,13.75 7,10 7,10L1,18H23L14,6Z" },
  { key: "hike", label: "Hike", path: "M17.47 8.67H19V23H17.47V12.6C16.67 12.44 15.92 12.14 15.21 11.71S13.9 10.78 13.39 10.2L12.77 13.27L15 15.47V23H13V17L10.76 14.8L8.89 23H6.73C6.73 23 9.86 7.22 9.89 7.09C10 6.61 10.22 6.24 10.59 6C10.96 5.73 11.33 5.6 11.71 5.6C12.1 5.6 12.46 5.69 12.79 5.87C13.13 6.04 13.39 6.29 13.58 6.61L14.64 8.24C14.93 8.78 15.32 9.25 15.81 9.63S16.86 10.3 17.47 10.5V8.67M8.55 5.89L7.4 5.65C6.83 5.5 6.31 5.62 5.84 5.94C5.38 6.26 5.1 6.7 5 7.28L4.19 11.26C4.16 11.55 4.22 11.81 4.38 12.05C4.54 12.29 4.75 12.42 5 12.46L7.21 12.89L8.55 5.89M13 1C11.9 1 11 1.9 11 3S11.9 5 13 5 15 4.11 15 3 14.11 1 13 1Z" },
  { key: "jeep", label: "Jeep", path: "M16,6H10.5V10H1V15H3A3,3 0 0,0 6,18A3,3 0 0,0 9,15H15A3,3 0 0,0 18,18A3,3 0 0,0 21,15H23V12C23,10.89 22.11,10 21,10H19L16,6M12,7.5H15.5L17.46,10H12V7.5M6,13.5A1.5,1.5 0 0,1 7.5,15A1.5,1.5 0 0,1 6,16.5A1.5,1.5 0 0,1 4.5,15A1.5,1.5 0 0,1 6,13.5M18,13.5A1.5,1.5 0 0,1 19.5,15A1.5,1.5 0 0,1 18,16.5A1.5,1.5 0 0,1 16.5,15A1.5,1.5 0 0,1 18,13.5Z" },
  { key: "bike", label: "Bike", path: "M5,20.5A3.5,3.5 0 0,1 1.5,17A3.5,3.5 0 0,1 5,13.5A3.5,3.5 0 0,1 8.5,17A3.5,3.5 0 0,1 5,20.5M5,12A5,5 0 0,0 0,17A5,5 0 0,0 5,22A5,5 0 0,0 10,17A5,5 0 0,0 5,12M14.8,10H19V8.2H15.8L13.86,4.93C13.57,4.43 13,4.1 12.4,4.1C11.93,4.1 11.5,4.29 11.2,4.6L7.5,8.29C7.19,8.6 7,9 7,9.5C7,10.13 7.33,10.66 7.85,10.97L11.2,13V18H13V11.5L10.75,9.85L13.07,7.5M19,20.5A3.5,3.5 0 0,1 15.5,17A3.5,3.5 0 0,1 19,13.5A3.5,3.5 0 0,1 22.5,17A3.5,3.5 0 0,1 19,20.5M19,12A5,5 0 0,0 14,17A5,5 0 0,0 19,22A5,5 0 0,0 24,17A5,5 0 0,0 19,12M16,4.8C17,4.8 17.8,4 17.8,3C17.8,2 17,1.2 16,1.2C15,1.2 14.2,2 14.2,3C14.2,4 15,4.8 16,4.8Z" },
  { key: "water", label: "Water", path: "M22 23V21C20.58 21.05 19.21 20.9 18 20C16.23 21.25 13.77 21.25 12 20C10.23 21.25 7.77 21.25 6 20C4.79 20.9 3.42 21.05 2 21V23C3.38 23.05 4.79 22.94 6 22.25C7.84 23.25 10.16 23.25 12 22.25C13.84 23.25 16.16 23.25 18 22.25C19.21 22.94 20.62 23.05 22 23M23.39 17.21C21.13 16.29 18.3 15.56 15.66 15.22L19.36 6.88L20.67 6.41L22 3.41L18.8 2L17.5 4.95L18 6.27L16.31 9.97L13.5 11.47L11 10.2C10.95 10.14 10.86 10.09 10.74 10.06C9.82 9.73 8.77 10.32 8.5 11.23L7.13 15.41C6.59 15.18 1.25 16.97 .915 17.12L0 17.47C1.33 18.04 2.2 18.39 3.94 18.88C4.75 18.63 5.44 18.09 6 17.47C7.5 19.42 10.5 19.42 12 17.47C13.5 19.42 16.5 19.42 18 17.47C18.56 18.09 19.25 18.63 20.06 18.88L22.95 17.91L24 17.47L23.39 17.21M14.06 15.08C13.07 15 12.06 15 11.06 15L11.77 12.83L13.5 13.77L15 12.92L14.06 15.08M14 7.5C14 8.61 13.11 9.5 12 9.5S10 8.61 10 7.5 10.9 5.5 12 5.5 14 6.4 14 7.5Z" },
  { key: "view", label: "Sight", path: "M11,6H13V13H11V6M9,20A1,1 0 0,1 8,21H5A1,1 0 0,1 4,20V15L6,6H10V13A1,1 0 0,1 9,14V20M10,5H7V3H10V5M15,20V14A1,1 0 0,1 14,13V6H18L20,15V20A1,1 0 0,1 19,21H16A1,1 0 0,1 15,20M14,5V3H17V5H14Z" },
  { key: "other", label: "Other", path: "M12,17.27L18.18,21L16.54,13.97L22,9.24L14.81,8.62L12,2L9.19,8.62L2,9.24L7.45,13.97L5.82,21L12,17.27Z" },
]);
export const CHECK_PATH = "M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z"; // mdi check
export const KIND_KEYS = Object.freeze(KINDS.map((k) => k.key));
export const kindOf = (key) => KINDS.find((k) => k.key === key) || KINDS[KINDS.length - 1];

export const STATUSES = Object.freeze([
  { key: "idea", label: "Idea", long: "Thinking about it" },
  { key: "going", label: "Going", long: "Going" },
  { key: "been", label: "Been", long: "Been" },
  { key: "pass", label: "Pass", long: "Passed on it" },
]);
export const STATUS_KEYS = Object.freeze(STATUSES.map((s) => s.key));
export const statusOf = (key) => STATUSES.find((s) => s.key === key) || STATUSES[0];

/** The key an experience's pin, its card and the map's selection share. */
export const experienceKey = (id) => `exp:${id}`;

/** Passed places leave the map (they stay in the List view). */
export const onMap = (exp) => exp.status !== "pass";

/** The one line under the name: "Hike · Utah". */
export function subline(exp) {
  return [kindOf(exp.kind).label, (exp.region || "").trim()].filter(Boolean).join(" · ");
}
/** The facts line: "Best April 13 to 17 · About $2,440 for two". Empty when neither is known. */
export function factsLine(exp) {
  const best = (exp.best_time || "").trim();
  return [best ? `Best ${best}` : "", (exp.cost_note || "").trim()].filter(Boolean).join(" · ");
}

/** A typed block, one thing per line, to the stored list (blank lines and leading bullets dropped, 40 at most). */
export function parseThings(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean).slice(0, 40);
}
export const thingsToText = (list) => (Array.isArray(list) ? list : []).join("\n");

/** Does what is typed in the search box line up with this experience? Name, region or kind, punctuation-blind, every word. */
export function experienceMatches(query, exp) {
  const words = normalizeWords(query);
  if (!words.length) return true;
  const hay = normalizeWords(`${exp.name || ""} ${exp.region || ""} ${kindOf(exp.kind).label}`);
  return words.every((w) => hay.some((h) => h.startsWith(w) || (w.length >= 4 && h.includes(w))));
}
function normalizeWords(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
}
export const sameName = (a, b) => normalizeName(a) === normalizeName(b);

/** Search rows for the experiences that match, in the shape SearchBox's rows have (kind "experience", its region as the address). */
export function experienceSearchRows(query, experiences) {
  return (experiences || []).filter((e) => experienceMatches(query, e))
    .map((e) => ({ kind: "experience", id: e.id, name: e.name, address: subline(e), lat: e.lat, lon: e.lon, status: e.status, exp: e }));
}

/** The order "next place" and "previous place" walk: starting at `fromId`, then every other shown experience nearest first.
 *  Frozen when a card opens (FoodApp), so stepping forward and back is the same road both ways. */
export function walkOrder(fromId, experiences) {
  const shown = (experiences || []).filter(onMap);
  const from = shown.find((e) => e.id === fromId);
  if (!from) return shown.map((e) => e.id);
  return [from, ...shown.filter((e) => e.id !== fromId).sort((a, b) => haversineKm(from, a) - haversineKm(from, b))].map((e) => e.id);
}
/** The id `step` places along the walk from `currentId` (wraps round). null when there is nowhere to go. */
export function stepInWalk(order, currentId, step) {
  const i = (order || []).indexOf(currentId);
  if (i < 0 || order.length < 2) return null;
  return order[(i + step + order.length) % order.length];
}

/** Which photo is showing in a sideways strip: the one whose left edge is nearest the strip's scroll position. */
export function photoIndexAt(scrollLeft, slideWidth, count) {
  if (!(slideWidth > 0) || !(count > 0)) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(scrollLeft / slideWidth)));
}

/** The photo's height for a card `width` wide: a wide landscape picture (2:1), never more than `maxShare` of the screen's height
 *  ("not all vertically, because I don't want it to become too massive"). */
export const PHOTO_ASPECT = 2;
export function photoHeight(width, viewportHeight, maxShare = 0.3) {
  const natural = width / PHOTO_ASPECT;
  const cap = viewportHeight > 0 ? viewportHeight * maxShare : natural;
  return Math.round(Math.max(120, Math.min(natural, cap)));
}

/** The text under a picture: its caption, then who took it. A credit is licence-required, so it is never dropped. */
export function photoLine(photo) {
  const credit = (photo?.credit || "").trim();
  return [(photo?.caption || "").trim(), credit ? `Photo: ${credit}` : ""].filter(Boolean).join(" · ");
}

/** The fields a form hands the store, cleaned: trimmed text, null for empty, a known kind and status. */
export function cleanFields(f) {
  const t = (v) => { const s = String(v ?? "").trim(); return s === "" ? null : s; };
  return {
    name: String(f.name || "").trim(),
    kind: KIND_KEYS.includes(f.kind) ? f.kind : "other",
    status: STATUS_KEYS.includes(f.status) ? f.status : "idea",
    region: t(f.region), summary: t(f.summary), best_time: t(f.best_time), cost_note: t(f.cost_note), details: t(f.details), notes: t(f.notes),
    things_to_do: Array.isArray(f.things_to_do) ? f.things_to_do : parseThings(f.things_to_do),
  };
}

/** Sort for the List view: going first, then ideas, been, passed; by name inside each. */
const STATUS_RANK = { going: 0, idea: 1, been: 2, pass: 3 };
export function listOrder(experiences) {
  return [...(experiences || [])].sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) || String(a.name).localeCompare(String(b.name)));
}

/** Longest side a picture is shrunk to before it is sent, and the size it comes out at. Pure so the maths is tested. */
export const PHOTO_MAX_EDGE = 1600;
export function fitWithin(width, height, maxEdge = PHOTO_MAX_EDGE) {
  const long = Math.max(width, height);
  if (!(long > 0)) return { width: 0, height: 0 };
  const k = long > maxEdge ? maxEdge / long : 1;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
