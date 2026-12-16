/* ═══ NEW-1 — THE ONE CANONICAL JURISDICTION LABEL, AND WHY THE SEPARATOR WAS THE BUG ════════════
 *
 * The owner's report (2026-08-09), on the Clay & Porter site: the header read
 * "Unincorporated / City of Houston ETJ", and his words were *"it would be just City of Houston
 * ETJ… like, it's either Unincorporated or it's COH ETJ."*
 *
 * ⛔ HE IS RIGHT ABOUT THE DISPLAY AND THE REASON MATTERS, SO IT IS ENCODED HERE RATHER THAN IN A
 * COMMENT SOMEWHERE ELSE. The two are NOT mutually exclusive. In Texas an extraterritorial
 * jurisdiction is BY DEFINITION the unincorporated band outside a city's corporate limits
 * (Local Gov't Code ch. 42), so land inside the City of Houston ETJ is NECESSARILY unincorporated.
 * The old label was therefore factually TRUE — it was REDUNDANT, not wrong. **Nothing in this
 * module makes the two mutually exclusive in the MODEL, and nothing downstream may**: the identify
 * still reports `cityContainment: "none"` on an ETJ site, `unincorporated` is still true, and the
 * detention/floodplain tiers still read those. Only the PRESENTATION changed: once an ETJ is named,
 * "Unincorporated" is implied and is not printed.
 *
 * ⛔ THE ACTUAL DEFECT, which is bigger than the redundancy: ONE SEPARATOR MEANT TWO OPPOSITE
 * THINGS. The old formatter joined every part with " / ":
 *     Clay & Porter   "Unincorporated / City of Houston · ETJ"        ← Houston GOVERNS platting here
 *     Bain / Tsakiris "Unincorporated / City of Katy · edge only"     ← Katy governs NOTHING here
 * A reader cannot tell those apart, and they are not the same kind of fact. One separator must not
 * mean both "this city regulates you" and "this city happens to be next door."
 *
 * ═══ THE GRAMMAR — three levels, and each level means exactly one thing ══════════════════════════
 *   `·`  separates SLOTS of the GOVERNING chain, always leading with the governing authority:
 *          <authority> · <ETJ> · <county> · <ISD>
 *   `+`  joins CO-EQUAL PEERS inside one slot (two cities that both hold the site, two counties,
 *        two ISDs). It reads as "and", never as "or".
 *   `—`  introduces the NON-GOVERNING tail: cities that merely touch the site, or that a failed
 *        containment lookup left unclassified. Nothing after this em dash regulates anything.
 *
 * ═══ THE SHAPES (the owner's, verbatim) — plus the two STATES that are not shapes ═════════════════
 *   1. in-city       "City of Houston · Harris County"
 *   2. etj           "City of Houston ETJ · Harris County"               (NOT "Unincorporated /
 *                                                                         City of Houston ETJ")
 *   3. unincorporated "Unincorporated · Harris County — touches City of Katy"
 *
 *   ⛔ THERE IS NO "CITY + ANOTHER CITY'S ETJ" SHAPE (owner, 2026-10-28, on Concept A: "it says Houston ETJ but then also says City of
 *   Sugar Land, and it can't be both"). An ETJ is the ground OUTSIDE every city's limits (Local Gov't Code ch. 42), so a site a city
 *   holds has no ETJ; the old "in-city-etj" shape described two published layers overlapping, not a place. City limits outrank any
 *   ETJ hit — `jurisdiction.js` withholds the ETJ, and `jurisdictionShapeOf` below refuses to print it even if a model hands one in.
 *
 *   The ETJ naming is deliberately asymmetric where an ETJ and another fact share a line: the LEAD slot carries the full formal
 *   "City of X ETJ" because it is the governing authority; a SECONDARY ETJ (a split site's remainder) is the qualifier "X ETJ".
 *
 *   `split` and `unknown` are not among the four because they are not shapes of a settled answer —
 *   they are the two states where there ISN'T one, and they predate this item (B280704 / B276753):
 *   a site straddling a city limit has TWO governing answers (both joined with `·`, because both
 *   really govern), and a failed containment lookup has none and may never let a city lead.
 *
 * ⛔ B689904 — A SECOND ETJ IS NEVER A CO-EQUAL PEER, so it does NOT use `+`'s "and, both apply"
 * reading. Local Gov't Code ch. 42 APPORTIONS an ETJ overlap between the two cities along a line —
 * a point on the tract is in at most one of them, never both. So `etjLeadText`/`etjSlotFor` say the
 * tract CROSSES the two names ("ETJ crosses City of Fulshear + City of Simonton") instead of naming
 * each "City of X ETJ" and joining with `+` as if either applied everywhere on the drawing. Caught on
 * the owner's Woods Road boundary, which genuinely has real (measured, not sliver) corners in both.
 *
 * Pure — no DOM, no network, no React. Unit-tested in test/jurisdictionLabel.test.js; the full
 * badge strings are pinned per shape against real recorded agency answers in
 * test/jurisdictionShapes.test.js. */

import { isNewYorkCity, nycBoroughOf } from "./njnyJurisdiction.js"; // NEW-1 (New Jersey + New York)
import { municipalDisplayFor, sortMunicipalFor } from "./ohioJurisdiction.js";
import { isTigerForm, COUNTY_NAME_HAS_NOUN_RE } from "./tigerJurisdiction.js"; // NEW-1 (Ohio) — state-aware municipal names

// The three separators, exported so no consumer re-types one and no test asserts a literal.
export const SLOT_SEP = " · ";   // governing chain:  ·
export const PEER_SEP = " + ";        // co-equal peers inside one slot
export const TOUCH_SEP = " — ";  // the non-governing tail:  —

export const JURISDICTION_SHAPES = Object.freeze([
  "in-city", "etj", "unincorporated", "split", "unknown",
]);

const list = (v) => (Array.isArray(v) ? v.filter((s) => s != null && s !== "").map(String) : []);

/* ⛔ NEW-1 — LIMITED-PURPOSE AND STRIP ANNEXATION GET THEIR OWN SLOT AND THEIR OWN NOUN.
 *
 * "City of Baytown" is the phrase a reader takes to mean the city's whole ordinance set, so it is
 * reserved for FULL-PURPOSE limits. Limited-purpose and strip annexation are named as what they
 * are — they are real, they belong on the badge, and they are not the same fact. The plain-English
 * explanation of each rides the info popover (`cityLimitClass.cityLimitGloss`), never the badge:
 * PANEL-BREVITY rule 3, a named state beats a sentence explaining the state. */
export const LIMIT_CLASS_NOUN = {
  limited: (name) => `${name} limited-purpose annexation`,
  strip: (name) => `${name} strip annexation`,
  unknown: (name) => `${name} city-limits layer, class not stated`,
};
// A share, as the badge says it. Null share (no area pass) prints nothing — a lot count is NOT a
// share and may never stand in for one (NEW-2).
export const shareNote = (share) => (share == null ? "" : `${Math.round(share * 100)}% by area`);

/* Which of the six the model is. Asked BEFORE any string is built, so the shape is a fact about
 * the jurisdiction rather than a description of the text that came out. */
export function jurisdictionShapeOf(model = {}) {
  const gov = list(model.governingCities);
  const part = list(model.partialCities);
  const etj = list(model.etjCities);
  if (model.cityUnresolved) return "unknown";
  if (part.length) return "split";
  /* ⛔ CITY LIMITS OUTRANK ANY ETJ (owner, 2026-10-28: "it says Houston ETJ but then also says City of Sugar Land, and it can't be
   * both"). An ETJ is the ground OUTSIDE every city's limits, so a site a city holds has no ETJ — the shape that used to be
   * "in-city-etj" described two published layers overlapping, not a place. `jurisdiction.js` withholds the ETJ before it gets here;
   * this is the same rule at the leaf, so a hand-built model cannot print the contradiction either. */
  if (gov.length) return "in-city";
  // NEW-2 (DFW gaps) — a disputed strip or an SB 2038 release area is an ETJ FINDING (the ground is marked as
  // ETJ ground by the publisher), never "unincorporated" and never a plain city's ETJ.
  if (etj.length || model.etjUndetermined || list(model.etjReleased).length) return "etj";
  return "unincorporated";
}

/* The governing slot — what regulates this land. Exactly one of five outcomes, in this order:
 * city limits · a straddle of them · an admitted failure · an ETJ · unincorporated. */
function leadFor(model, shape) {
  const gov = list(model.governingCities);
  const part = list(model.partialCities);
  const etj = list(model.etjCities);
  if (shape === "unknown") return "Couldn't check city limits";
  if (shape === "split" && isMuni(model)) {
    /* NEW-1 (New Jersey + New York) — a split in a state with NO unincorporated land and NO ETJ. A municipality that holds the WHOLE
     * site still leads (New York's town, when a village holds only part of the site), then each partial one is named with its share.
     * The remainder is named only when nothing else holds it — and it is never "unincorporated" or an ETJ. */
    const bare = String(model.splitNote || "").trim().replace(/^\((.*)\)$/, "$1");
    const note = bare ? ` (${bare})` : "";
    const heldAll = sortMunicipalFor(model.state, gov).map((c) => municipalDisplayFor(model.state, c));
    const partial = sortMunicipalFor(model.state, part).map((c) => `Part in ${municipalDisplayFor(model.state, c)}${note}`);
    return [...heldAll, ...partial, !gov.length ? model.remainderLabel : null].filter(Boolean);
  }
  if (shape === "split") {
    /* NEW-1/NEW-2 — the split lead names the CLASS and states the share as an AREA fraction. Both
     * halves are the item: "part in City of Baytown" gave no idea whether that is a third of the
     * site or a lot line, and it did not distinguish full-purpose limits (Goose Creek) from a
     * limited-purpose annexation (Grand Port), which are different amounts of authority. */
    // `splitNote` arrives either already parenthesised (the legacy lot count) or bare (the area
    // share). One pair of brackets, either way.
    const bare = String(model.splitNote || "").trim().replace(/^\((.*)\)$/, "$1");
    const note = [model.splitClass === "full" ? "full purpose" : null, bare].filter(Boolean).join(", ");
    const noun = (c) => (model.splitClass && model.splitClass !== "full"
      ? (LIMIT_CLASS_NOUN[model.splitClass] || LIMIT_CLASS_NOUN.unknown)(c)
      : `City of ${c} limits`);
    const cities = part.map((c) => `Part in ${noun(c)}${note ? ` (${note})` : ""}`).join(PEER_SEP);
    // The remainder is MEASURED upstream (B280704) — never assumed to be "unincorporated", because
    // at Goose Creek the other 8 of 14 lots sit inside Baytown's own ETJ, and calling ETJ land
    // unincorporated drops the city's floodplain standard out of the FFE comparison entirely.
    /* ⛔ B367298 — TWO SLOTS, NOT ONE PRE-JOINED STRING, and this is a fit bug rather than a wording
     * one. `slots` is what the header pill drops whole facts FROM; a split that hands it one string
     * containing its own " · " gives the shortener nothing to drop, so the pill fell back to a CSS
     * ellipsis and cut mid-word — measured on the owner's two longest labels (Goose Creek and
     * Tsakiris) at laptop widths. `jur` and `text` are unchanged: the caller joins these with the
     * same separator. Asserted in test/jurisdictionLabel.test.js. */
    return [cities, model.remainderLabel].filter(Boolean);
  }
  if (gov.length && isMuni(model)) {
    /* NEW-1 (New Jersey + New York) — the municipality is named with its TYPE, as the state names it ("Township of Edison",
     * "Borough of Fort Lee"), never "City of Edison". New York's chain is several governments, each its own slot:
     * village → town ("Village of Pleasantville · Town of Mount Pleasant"). The state is not appended. */
    return sortMunicipalFor(model.state, gov).map((c) => municipalDisplayFor(model.state, c));
  }
  if (gov.length) {
    /* NEW-1 (Georgia) — "City of X" (2026-12-16: the state suffix was dropped so every state reads the same). A consolidated city-county (Athens-Clarke, Augusta-Richmond,
     * Columbus-Muscogee, Macon-Bibb) is ONE government, so it is named as itself — never "City of
     * Athens-Clarke County" and never "city + unincorporated". */
    if (isGa(model)) {
      const isCons = (c) => !!(model.consolidated && sameName(c, model.consolidated.city));
      const named = gov.map((c) => (isCons(c) ? model.consolidated.label : `City of ${c}`));
      /* NEW-1 (Tennessee) — a Metro government names itself ("Metro Nashville-Davidson County"), so "(consolidated)" would only repeat it. */
      return `${named.join(PEER_SEP)}${gov.some(isCons) && !isTn(model) ? " (consolidated)" : ""}`;
    }
    return gov.map((c) => `City of ${c}`).join(PEER_SEP);
  }
  // ⛔ THE ITEM ITSELF: an ETJ leads, and "Unincorporated" is NOT printed beside it. An ETJ is
  // unincorporated land by definition, so the word adds nothing and reads as a contradiction.
  if (etj.length) return etjLeadText(etj);
  /* ⛔ NEW-2 (DFW gaps) — no city is named, and none is invented. "Undetermined" is the publisher's own word
   * for a strip two cities claim; the claimants stay in the structured result, not on the badge. */
  if (model.etjUndetermined) return "ETJ undetermined (disputed)";
  if (list(model.etjReleased).length) return releasedText(list(model.etjReleased));
  /* NEW-1 (New Jersey + New York) — no ETJ, and NO unincorporated land. A confirmed NJ / NY point that no municipal layer named is a
   * data gap (open water, a boundary seam), said as exactly that — never "Unincorporated", which is false in both states. */
  if (isMuni(model) && !isCensus(model)) return String(model.state).toUpperCase() === "OH" ? "No township found" : "No municipality found";
  /* NEW-1 (Tennessee) — a consolidated county (Davidson, Moore, Trousdale) has NO unincorporated land: a point in it that no city
   * polygon names is still inside the Metro government, and the lead says so ("Metro Lynchburg-Moore County, TN"). */
  if (isTn(model) && model.consolidated) return model.consolidated.label;
  /* NEW-1 (Georgia) — no ETJ exists there, and outside city limits the COUNTY governs, so the lead names
   * the county: "Unincorporated Gwinnett County, GA". Without a county (a failed lookup) it stays honest. */
  if (isGa(model) || isCensus(model)) {
    const cs = list(model.counties);
    return cs.length ? `Unincorporated ${cs.map(countyNoun).join(PEER_SEP)}, ${stateAbbr(model)}` : `Unincorporated, ${stateAbbr(model)}`;
  }
  /* ⛔ NEW-1 (DFW ETJ) — "Unincorporated" is a POSITIVE finding, and it is only made when the ETJ data
   * actually covers the point. Where it does not (or the lookup failed) the lead says what WAS
   * established — not in any city's limits — and the ETJ slot below says the rest. */
  if (model.etjUnavailable) return "Outside city limits";
  return "Unincorporated";
}

/* NEW-1 (Georgia, California) — a state-aware model carries `state: "GA" | "CA"` (set only on a point-in-polygon
 * confirmed site). Both are "no ETJ — the county governs outside city limits" states with the same label grammar, so
 * the one predicate (still named `isGa` for the call sites above) covers both and `stateAbbr` prints which. */
const isGa = (model) => ["GA", "CA", "TN", "MS"].includes(String(model.state || "").toUpperCase()); // NEW-1 (DeSoto MS) — Mississippi: no ETJ, the county governs outside the five cities // NEW-1 — Tennessee is the same "no ETJ, the county governs" grammar
const isTn = (model) => String(model.state || "").toUpperCase() === "TN";
/* NEW-1 (New Jersey + New York) — municipal-form states: every acre is in a municipality, there is no ETJ, the municipality's type
 * is part of its name, and the county slot never leads. Deliberately NOT folded into `isGa` (whose branches say "Unincorporated
 * <County>, GA"). */
const isMuni = (model) => ["NJ", "NY", "OH"].includes(String(model.state || "").toUpperCase()) || isCensus(model);
/* Every state answered by the Census fallback: printed names, but UNINCORPORATED IS REAL (the county governs), so no "No municipality found" data-gap line. */
const isCensus = (model) => isTigerForm(String(model.state || "").toUpperCase(), model.tiger);
const countyNoun = (c) => (COUNTY_NAME_HAS_NOUN_RE.test(String(c)) ? String(c) : `${c} County`);
const stateAbbr = (model) => String(model.state || "").toUpperCase();
const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/* ⛔ B689904 — TWO ETJs NAMED TOGETHER ARE NEVER CO-EQUAL PEERS. A point can be in at most one
 * city's ETJ (Local Gov't Code ch. 42 APPORTIONS an overlap between the two cities — it does not
 * let both apply); only a drawn TRACT can genuinely touch two, one on each side of the
 * apportionment line. `PEER_SEP` ("+") reads as "and, both apply" everywhere else it is used
 * (two cities that both hold the whole site, two counties) — using it here said exactly that about
 * an ETJ pair, which is the one thing that is never true. So a second name changes the VERB, not
 * just the join: "crosses X + Y", never "X ETJ + Y ETJ". */
/* NEW-2 — an SB 2038 release area: released OR petitioned, the layer does not say — so the badge says only that
 * the city's own layer marks the ground, and never that it is still (or no longer) ETJ. */
const releasedText = (cities) => `${cities.join(PEER_SEP)} ETJ release area (SB 2038)`;
function etjLeadText(etj) {
  if (etj.length > 1) return `ETJ crosses ${etj.map((c) => `City of ${c}`).join(PEER_SEP)}`;
  return `City of ${etj[0]} ETJ`;
}

/* The ETJ slot, which exists only when something ELSE already took the lead. When the ETJ IS the
 * lead (shape 3) this is empty by construction — printing it twice is the redundancy this item is
 * about, in a second costume. */
function etjSlotFor(model, shape) {
  const etj = shape === "in-city" ? [] : list(model.etjCities);   // a city that holds the site leaves no ETJ to name
  if (shape === "etj") {
    // NEW-2 — the lead already carries the first finding; a SECOND kind of finding gets its own slot.
    const extra = [];
    if (etj.length && model.etjUndetermined) extra.push("another ETJ claim undetermined (disputed)");
    if ((etj.length || model.etjUndetermined) && list(model.etjReleased).length) extra.push(releasedText(list(model.etjReleased)));
    return extra.length ? extra : null;
  }
  if (shape === "split") return null;               // the remainder label already names it
  // ⛔ B689904 — same apportionment rule as the lead form above, just without the "City of" repeat.
  if (etj.length > 1) return `ETJ crosses ${etj.join(PEER_SEP)}`;
  if (etj.length) return `${etj[0]} ETJ`;
  // "We could not check" and "there is no ETJ here" are OPPOSITE facts that imply different
  // floodplain rules (B209507). Silence is only ever the second one.
  // NEW-1 (DFW) — the coverage gap, stated in its own slot so the pill can drop it whole.
  if (model.etjUnavailable && shape === "unincorporated") return "ETJ data unavailable";
  if (model.etjUnresolved) return "Couldn't check ETJ";
  return null;
}

/* Format the whole label. Returns the pieces as well as the joined text, so a consumer that wants
 * one part (the county line, the tail) never has to split a string apart to get it — which is the
 * coupling NEW-2 exists to prevent. */
/* The limited-purpose / strip slot. It sits AFTER the ETJ because it is the weaker claim of the
 * two on land outside a city's limits — an ETJ is a defined statutory reach, a limited-purpose
 * annexation is a specific instrument whose scope has to be confirmed with the city. It is
 * omitted entirely when there is none, so no site that has never met one gains a character. */
function limitedSlotFor(model) {
  const areas = Array.isArray(model.limitedAreas) ? model.limitedAreas : [];
  if (!areas.length) return null;
  return areas.map((a) => {
    const noun = (LIMIT_CLASS_NOUN[a.class] || LIMIT_CLASS_NOUN.unknown)(String(a.name || "").replace(/^City of\s+/i, ""));
    const note = shareNote(a.share);
    return note ? `${noun} (${note})` : noun;
  }).join(PEER_SEP);
}

export function formatJurisdictionLabel(model = {}) {
  const shape = jurisdictionShapeOf(model);
  const slots = [leadFor(model, shape), etjSlotFor(model, shape), limitedSlotFor(model)]
    .flat()               // B367298 — a split lead is TWO governing slots; every other lead is one
    .filter(Boolean);
  const jur = slots.join(SLOT_SEP);

  const counties = list(model.counties);
  /* NEW-1 (New York) — New York City's five boroughs are each a county, and people say the borough: "Brooklyn (Kings County)". */
  const countyText = (c) => {
    /* NEW-1 (Tennessee) — inside a Metro government the county slot names the Metro ("Metro Nashville-Davidson County"), also beside a
     * satellite city such as Belle Meade, which is a city inside that county government. */
    if (isTn(model) && model.consolidated && sameName(c, model.consolidated.county)) return model.consolidated.label;
    const borough = isMuni(model) && String(model.state).toUpperCase() === "NY" && isNewYorkCity(list(model.governingCities)) ? nycBoroughOf(c) : null;
    return borough ? `${borough} (${c} County)` : countyNoun(c);
  };
  const county = counties.length
    ? counties.map(countyText).join(PEER_SEP)
    : model.countyUnresolved ? "Couldn't check county" : null;

  const isds = list(model.isds);
  const isd = model.isdOverride ? String(model.isdOverride) : (isds.length ? isds.join(PEER_SEP) : null);

  /* The tail. A city here regulates NOTHING on this site — it either merely brushes the boundary
   * (a frontage sliver) or a failed lookup left it unclassified. It is separated by the em dash
   * precisely so it can never be read as part of the governing answer, which is what " / " let
   * happen for a year. */
  const adjacent = list(model.adjacentCities);
  const unclassified = list(model.unclassifiedCities);
  const touchName = (c) => (isMuni(model) ? municipalDisplayFor(model.state, c) : `City of ${c}`);
  const touches = [
    adjacent.length ? `touches ${adjacent.map(touchName).join(", ")}` : null,
    unclassified.length ? `touches ${unclassified.map(touchName).join(", ")}, containment unchecked` : null,
  ].filter(Boolean);
  const tail = touches.length ? touches.join("; ") : null;

  /* NEW-1 (Georgia) — the county is already IN the lead when Georgia's county is the governing body
   * (unincorporated: "Unincorporated Gwinnett County, GA") or the city IS the county (consolidated), so
   * printing it again as its own slot would say the same thing twice. The `county` field is unchanged. */
  const countyInLead = (isGa(model) || isCensus(model)) && county && (
    (shape === "unincorporated" && counties.length > 0)
    || (model.consolidated && list(model.governingCities).some((c) => sameName(c, model.consolidated.city))));
  const chain = [jur, countyInLead ? null : county, isd].filter(Boolean).join(SLOT_SEP);
  const text = tail ? `${chain}${TOUCH_SEP}${tail}` : chain;
  /* NEW-2 (B371361) — `slots` is handed back, not just joined away. The header pill has to be able
   * to SHORTEN this line when the row is tight, and it must drop whole facts rather than characters
   * (a CSS ellipsis turns "Part in City of Baytown (6 of 14 lots)" into a different, wrong answer).
   * Returning the array it already built is the same rule as `governingCities`: nothing downstream
   * should have to take a rendered string apart. */
  return { shape, slots, jur, county, isd, tail, text };
}

/* ⛔ NEW-2 — THE STRUCTURED ACCESSOR, and the whole reason it is exported.
 *
 * `SitePlanner.jsx` used to derive the governing city by PARSING the formatted badge:
 *     (jurBadge?.jur || "").split(" / ")[0].replace(/^City of\s+/, "")
 * and handed the result to `assessAdministrator` as `cityLabel` — the signal that decides whether
 * a city's floodplain ordinance is even a CANDIDATE for the finished-floor elevation. Under the
 * grammar above that parse returns a multi-slot string whenever a second governing slot exists (a limited-purpose annexation, a split's remainder): no rule record matches it,
 * the city candidate silently vanishes, and the site is priced on the county's rule, which in flat
 * Harris/Fort Bend floodplain commonly sits 1–2 ft LOWER than the city's.
 *
 * So the label is now a LEAF: it is produced from the model and nothing reads back out of it.
 * `test/jurisdictionCoupling.test.js` proves this accessor survives every shape AND sweeps the
 * source tree for the banned parse. */
export function governingCityOf(badge) {
  if (!badge) return null;
  const gov = list(badge.governingCities);
  if (gov.length) return gov[0];
  // A city holding PART of the site is a real candidate — `resolveAdministrator` picks the
  // STRICTER rule, so including it can only raise the floor (B276753).
  const part = list(badge.partialCities);
  return part.length ? part[0] : null;
}
