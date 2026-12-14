/* Statewide-layer lot notes (Ohio first) — what the parcel card says about WHERE a statewide-layer lot came from and how old it is.
 *
 * Owner constraints that bind: #39 (say where the lot came from), #40 (a copy says so with its data date; NEVER guess a date),
 * #45 (clean card: no empty rows, no dead links, short labelled links), #34 (a gap says why). LOUD-FAILURE: an unreadable date says
 * "date not published", it is never a quiet blank.
 *
 * The registry row (`counties.js` COUNTIES_MAP) declares what a statewide layer publishes about itself:
 *   asOfField   the per-ROW attribute holding the data date in epoch ms (Ohio: `CurrentTo`) — read per lot, so a county the state
 *               refreshed later shows its own later date. Never a hard-coded date.
 *   sourceName  how the line names the layer ("Ohio’s statewide parcel layer").
 *   statewideNotes  extra one-time facts true of every lot in the layer (Ohio: owner and value are not in the public view).
 * Statewide rows are deliberately NOT in parcelCopies.js (that table is for county rows someone else published).
 * Pure; no DOM. Shared by the address-search card, the identify result and the parcel page so they cannot drift. */
import { COUNTIES_MAP } from "./counties.js";
import { formatCopyAsOf } from "./parcelCopies.js";

const asRow = (county) => (county && COUNTIES_MAP[county]) || null;

/* The data date of ONE row as "YYYY-MM" (UTC), or null when the layer declares no date field, the row's value is empty/zero/unreadable,
 * or it lies in the future. Never a guess. */
export function statewideAsOf(county, attrs, now = Date.now()) {
  const f = asRow(county)?.asOfField;
  if (!f || !attrs) return null;
  const key = Object.keys(attrs).find((k) => k.toLowerCase() === f.toLowerCase());
  const raw = key == null ? null : attrs[key];
  if (raw == null || raw === "") return null;
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms <= 0 || ms > now + 86400000) return null;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/* "Shown from Ohio’s statewide parcel layer, data as of August 2023." / "… (date not published)." — null for a row with no `asOfField`. */
export function statewideSourceLine(county, attrs, now) {
  const row = asRow(county);
  if (!row || !row.asOfField || !row.sourceName) return null;
  const when = formatCopyAsOf(statewideAsOf(county, attrs, now));
  return `Shown from ${row.sourceName}, ${when ? `data as of ${when}` : "date not published"}.`;
}

const present = (v) => v != null && String(v).replace(/\s+/g, " ").trim() !== "" && !/^(null|none|n\/a)$/i.test(String(v).trim());
const get = (attrs, k) => { const key = attrs && Object.keys(attrs).find((n) => n.toLowerCase() === k.toLowerCase()); return key == null ? null : attrs[key]; };

/* A lot the statewide layer holds only as an outline: every detail column the row's registry entry lists (`detailFields`) is empty. */
export function isBlankStatewideLot(county, attrs) {
  const fields = asRow(county)?.detailFields;
  if (!fields || !attrs) return false;
  return fields.every((f) => !present(get(attrs, f)));
}

/* The county auditor's link carried by the row (`auditorLinkField`, Ohio `CAMADataSite`). Ohio's counties publish THREE shapes, and only one is dead:
 *   1. a query link whose LAST value is empty (`…/Summary/Index?account_nbr=`, 46,003 Warren lots) — DEAD, hidden (#45);
 *   2. a query link with its value filled — kept as the lot's record;
 *   3. a link with NO query at all (a path-style record such as Franklin's, or a county search/landing page such as Cuyahoga's) — VALID, kept.
 * (2026-12-14 regression: v1 required something after a `?`, so shape 3 vanished.) A dead Warren-shaped prefix is swapped for the auditor's own search
 * page derived from that same prefix. A root-only URL (no path) is a search/landing page and is labelled as one. The county name comes from the row's `County`. */
export function statewideAuditorLink(county, attrs) {
  const row = asRow(county);
  const f = row?.auditorLinkField;
  const raw = f && attrs ? get(attrs, f) : null;
  if (!present(raw)) return null;
  const url = String(raw).trim();
  if (!/^https?:\/\/[^/\s]+/i.test(url)) return null;
  const county_ = String(get(attrs, "County") ?? "").trim();
  const who = county_ ? `${county_} County Auditor` : "county auditor";
  const q = url.indexOf("?");
  if (q < 0) {
    const path = url.replace(/^https?:\/\/[^/]+/i, "").replace(/#.*$/, "");
    const landing = path === "" || path === "/";
    return { href: url, label: landing ? `Look up on the ${who}’s site` : `Open the ${who}’s record`, ...(landing ? { search: true } : {}) };
  }
  const params = url.slice(q + 1).replace(/#.*$/, "").split("&").filter(Boolean);
  const last = params[params.length - 1] || "";
  const dead = !last.includes("=") ? false : last.slice(last.indexOf("=") + 1).trim() === ""; // the trailing value is the record id; nothing after `=` is a dead link
  if (!dead) return { href: url, label: `Open the ${who}’s record` };
  const m = /^(https?:\/\/[^/]+\/PropertySearch\/)Summary\/Index\?/i.exec(url); // the auditor's own search page, derived from the row's own bare prefix
  return m ? { href: m[1], label: `Look up on the ${who}’s site`, search: true } : null;
}

/* Everything the card needs in one call: { source, blank, privacy, auditor, blankLot } — each null/false when it does not apply. */
export function statewideLotNotes(county, attrs, now) {
  const row = asRow(county);
  if (!row || !row.asOfField) return null;
  const blankLot = isBlankStatewideLot(county, attrs);
  return {
    source: statewideSourceLine(county, attrs, now),
    blankLot,
    blank: blankLot ? `${row.sourceName.replace(/^./, (c) => c.toUpperCase())} has no details for this lot — only its outline. Ask the county auditor for the rest.` : null,
    privacy: row.statewideNotes || null,
    auditor: statewideAuditorLink(county, attrs),
  };
}

/* The padded-situs search: Ohio stores "305  LAKEVIEW DR  MASON 45040" (runs of spaces), so a typed "305 Lakeview Dr" never matched a plain LIKE. Collapse the typed
 * text to single-spaced tokens joined by `%` so it matches the padded form as well. */
export function paddedAddressPattern(value) {
  return String(value ?? "").trim().split(/\s+/).filter(Boolean).join("%");
}
