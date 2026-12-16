/* Every state that is NOT Texas or Colorado — the generic "not yet in Planyr" carrier and its per-authority rows.
 *
 * Planyr's detention engine models Texas rate-method criteria and (partly) Colorado. A positive answer for ANY other state (Georgia, Ohio, Florida, …)
 * has no modeled criteria, so the only honest output is the named "not available in <State> yet" state, never a Texas number (constraint #3) —
 * and, in the Drainage panel, ONE plain row per authority ("<name> · detention criteria not yet in Planyr" + Request criteria). Georgia, Tennessee,
 * California, New Jersey, New York and Ohio keep their own carriers (their flags and headlines are unchanged); every other state uses this one.
 *
 * Pure. No React, no DOM, no network. Node-testable. */
import { US_STATE_NAMES } from "./siteRegion.js";

export const STATE_NOT_WIRED_FLAG = "state-not-wired";
/* Flags the per-state carriers raise (Georgia, Tennessee, California, NJ, NY, Ohio and this generic one). Colorado's own flags are NOT in this set. */
export const NOT_WIRED_FLAGS = new Set(["georgia-not-wired", "tennessee-not-wired", "california-not-wired", "newjersey-not-wired", "newyork-not-wired", "ohio-not-wired", STATE_NOT_WIRED_FLAG]);

/* True for a positive answer in any state other than Texas and Colorado (the two states with modeled criteria). */
export const isOtherState = (state) => {
  const s = String(state || "").toUpperCase();
  return !!US_STATE_NAMES[s] && s !== "TX" && s !== "CO";
};
export const stateName = (state) => US_STATE_NAMES[String(state || "").toUpperCase()] || null;

export const stateDetentionHeadline = (state) => `Detention criteria not yet available in ${stateName(state)}`;
export const stateDetentionDetail = (state) =>
  "Planyr's detention engine models Texas rate-method criteria. " + `${stateName(state)} sets stormwater requirements through its own state program and each county, city, village or township's own rules, ` +
  "so there is no honest way to convert a Texas number. Nothing is shown rather than something wrong. Size detention with your engineer against the reviewing jurisdiction's requirements.";

const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/* Who sets detention on a site in `state`, one entry per authority, for the "criteria not yet in Planyr" rows. Reads the header badge
 * (`formatJurisdictionBadge`): the municipality (or township) that GOVERNS, plus any municipality holding PART of the site; with neither, the county.
 * `key` is the stable request key filed with the criteria request (never a Texas county key). */
export function stateDetentionAuthorities(badge, state) {
  if (!badge || badge.unresolved || badge.shape === "unknown") return [];
  const st = String(state || "").toLowerCase();
  const seen = new Set();
  const names = [...(badge.governingCities || []), ...(badge.partialCities || [])].map((n) => String(n == null ? "" : n).trim()).filter((n) => n && !seen.has(n) && seen.add(n));
  const list = names.length ? names : (badge.county ? [String(badge.county).trim()] : []);
  return list.map((label) => ({ key: `${st}:${slugOf(label)}`, label }));
}
