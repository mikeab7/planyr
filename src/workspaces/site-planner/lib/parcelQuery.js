/* Shared parcel ID/address lookup (B244/B245).
 *
 * `buildParcelWhere` is the ONE place a parcel-search SQL where-clause is built, so a
 * county's own CAD query and the statewide-backup (TxGIO) query are constructed
 * identically — same field-name validation, same county scoping. `lookupParcels`
 * orchestrates the primary → statewide fallback: when a county's own server is
 * UNAVAILABLE (timeout / HTTP / ArcGIS error — a typed ParcelFetchError), it retries
 * the all-Texas TxGIO layer scoped to that one county, so a search still answers and
 * can't leak into a neighbouring county.
 */
import { resolveLayerUrl, getLayerInfo, queryFeatures, queryDistinctValues } from "./arcgis.js";
import { COUNTIES, COUNTIES_MAP, detectField, statewideFallbackFor, STATEWIDE_PARCEL_LAYER, pointOrderByForUrl, stackRuleForUrl } from "./counties.js";
import { ensureParcelStatesForKeys } from "./parcelStateTables.js";
import { collapseStacked } from "./parcelStack.js";
import { recordSourceResult } from "./sourceHealth.js";
import { isPlaceholderValue, countyRecord, composeSitus, situsAddress } from "./appraisal.js";
import { findColumn, hasAddrParts } from "./addrParts.js";
import { normalizeIdFor } from "./tnParcelId.js";
import { paddedAddressPattern } from "./statewideLot.js";

// A field name gets interpolated into the where-clause and may come from a live (or a
// user-pasted) layer's metadata, so it must be a plain identifier — reject anything
// else so a hostile/compromised endpoint can't inject SQL that escapes the county
// scope (B47).
export const okField = (f) => /^[A-Za-z0-9_.]+$/.test(f || "");

/* Street TYPES and directionals a typed address ends / starts with. A layer that keeps the type or the direction in its OWN column holds
 * "AMERICAN PETROLEUM" in the name column and "RD" in the type column, so a typed "American Petroleum Rd" must not ask the NAME column for the
 * type as well. Only stripped when the county declares that column (`sfx` / `dir`), and a name containing the type still matches, because
 * the LIKE is a contains-match on what is left. */
const STREET_TYPES = new Set(["ST","STREET","RD","ROAD","AVE","AVENUE","DR","DRIVE","LN","LANE","BLVD","BOULEVARD","PKWY","PARKWAY","HWY","HIGHWAY","CT","COURT","WAY","PL","PLACE","CIR","CIRCLE","TRL","TRAIL","LOOP","PIKE","TER","TERRACE","PASS","RUN","XING","CROSSING","FWY","FREEWAY","EXPY","EXPRESSWAY"]);
const DIRECTIONS = new Set(["N","S","E","W","NE","NW","SE","SW","NORTH","SOUTH","EAST","WEST"]);

/* NEW-1..4 (2026-11) — the ONE where-builder for a split-situs county. Splits a leading house number off the typed text and ANDs the
 * number column with the street LIKE; a bare street searches the name column only; a bare number searches the number column only. A
 * layer that does not carry the declared name column (the CAD renamed it) returns null so the caller falls back to the single address
 * column; one that lacks only the NUMBER column searches by street alone. The column names are the county row's BARE declarations
 * (a joined layer's prefixed field accepts its bare name in `where`); the number column's TYPE comes from the live metadata. Pure. */
export function addressWhereFromParts({ fields, parts, value }) {
  if (!hasAddrParts(parts)) return null;
  const list = fields || [];
  const names = list.map((f) => f && f.name).filter(Boolean);
  const live = (bare) => (bare && okField(bare) && (!names.length || findColumn(names, bare)) ? bare : null);
  const nameCol = live(parts.name);
  if (!nameCol) return null;
  const numCol = live(parts.num);
  const typed = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!typed) return null;
  let num = null, street = typed;
  const m = typed.match(/^(\d+)[A-Za-z]?\s+(\S.*)$/);
  if (m) { num = m[1]; street = m[2]; } else if (/^\d+$/.test(typed)) { num = typed; street = ""; }
  if (street) {
    let toks = street.toUpperCase().split(" ");
    if (parts.sfx && toks.length > 1 && STREET_TYPES.has(toks[toks.length - 1])) toks = toks.slice(0, -1);
    if (parts.dir && toks.length > 1 && DIRECTIONS.has(toks[0])) toks = toks.slice(1);
    street = toks.join(" ");
  }
  const clauses = [];
  if (num && numCol) {
    const f = list.find((x) => x && findColumn([x.name], parts.num));
    const numeric = f && /integer|double|single|oid|smallinteger/i.test(f.type || "");
    clauses.push(numeric ? `${numCol} = ${Number(num)}` : `${numCol} = '${num}'`);
  } else if (num && !street) return null; // a bare number with no number column to ask — let the single-column fallback try
  if (street) clauses.push(`UPPER(${nameCol}) LIKE UPPER('%${street.replace(/'/g, "''")}%')`);
  return clauses.length ? clauses.join(" AND ") : null;
}

/* The situs line for a county's parcel — the composer when the county declares split columns, else the generic ladder. The ONE answer
 * for every surface that stamps or compares an address (map Add parcel, planner quick-add, the address-snap). */
export function situsFor(county, attrs) {
  const c = COUNTIES[county] || COUNTIES_MAP[county];
  return (c?.addrParts && composeSitus(attrs, c.addrParts)) || situsAddress(attrs);
}

/* NEW-1 (Meriwether GA, 2026-11) — the LIKE pattern body for an id search. A county may store its parcel number SPACE-PADDED
 * ("023    012", "004    016 001") while the card collapses the spaces ("023 012"), so a typed "023 012" never matched. The typed id is cut
 * into tokens on whitespace and punctuation (space - . / , _ #) and the tokens are matched IN ORDER with anything between them
 * (`023%012`), so "023 012", "023-012" and the padded form all find the same lot. A single token is left as typed — unless the county
 * row declares `idSpread` (a padded id column), where a run of 4+ letters/digits is also matched across ANY gap ("023012" → `0%2%3%0%1%2`).
 * `tokens: false` (a county with its own id normaliser, TN) keeps the typed value verbatim. Pure; the caller escapes quotes. */
export function idLikePattern(v, { tokens = true, spread = false } = {}) {
  const typed = String(v ?? "").trim();
  if (!tokens) return typed;
  const toks = typed.split(/[\s\-.\/,_#]+/).filter(Boolean);
  if (toks.length >= 2) return toks.join("%");
  if (spread && toks.length === 1 && /^[A-Za-z0-9]{4,}$/.test(toks[0])) return toks[0].split("").join("%");
  return toks.length === 1 ? toks[0] : typed;
}

/* Build the where-clause for one search. `meta` is the layer's live field metadata
 * (used to pick equality-vs-LIKE for a numeric id field and to confirm the scope
 * field exists). Throws a plain Error for a config problem (missing/odd field name) —
 * distinct from a ParcelFetchError, so a caller can tell "bad query" from "server
 * down". */
export function buildParcelWhere({ meta, mode, value, idField, addrField, addrParts = null, scopeWhere, idTokens = true, idSpread = false, addrPadded = false }) {
  if (idField && !okField(idField)) throw new Error("Unexpected parcel-ID field name on this layer.");
  if (addrField && !okField(addrField)) throw new Error("Unexpected address field name on this layer.");
  const v = String(value ?? "").trim();
  const esc = v.replace(/'/g, "''");
  const fields = meta?.fields || [];
  let where;
  if (mode === "id") {
    if (!idField) throw new Error("No account/parcel-id field on this layer — try an address search.");
    const fld = fields.find((f) => f.name === idField);
    const numeric = fld && /integer|double|single|oid|smallinteger/i.test(fld.type);
    if (numeric && /^\d+$/.test(v)) where = `${idField} = ${v}`;
    else {
      const pat = idLikePattern(v, { tokens: idTokens, spread: idSpread });
      where = `UPPER(${idField}) LIKE UPPER('%${pat.replace(/'/g, "''")}%')`;
    }
  } else {
    /* A county whose situs is split across columns (lib/addrParts.js) is searched on those columns; the single `addrField` LIKE is the
     * fallback when none is declared or the layer no longer carries the declared ones. */
    const byParts = addrParts ? addressWhereFromParts({ fields, parts: addrParts, value: v }) : null;
    if (byParts) where = byParts;
    else {
      if (!addrField) throw new Error("No address field on this layer — try an account/ID search.");
      // addrPadded (Ohio statewide, "305  LAKEVIEW DR  MASON 45040"): match the typed words in order across any run of spaces (lib/statewideLot.js).
      where = `UPPER(${addrField}) LIKE UPPER('%${addrPadded ? paddedAddressPattern(v).replace(/'/g, "''") : esc}%')`;
    }
  }
  // Statewide layers (TxGIO covers all 254 counties) need a county scope or an
  // ID/address search could match a like-named/numbered parcel in another county.
  // Apply it only when the scope's field actually exists on this layer, so a
  // single-county override URL pasted in the box is left untouched (self-healing).
  if (scopeWhere) {
    const scopeField = scopeWhere.split("=")[0].replace(/[()]/g, "").trim().toLowerCase();
    if (fields.some((f) => (f.name || "").toLowerCase() === scopeField))
      where = `(${scopeWhere}) AND (${where})`;
  }
  return where;
}

/* Which field a search runs on. DETECTION WINS by default — the layer's own live field names beat a
 * hand-typed hint, so a hint can never send a query to a column the service no longer has. A county
 * row may PIN its id hint (`pinIdField: true`) for the rare layer whose detected id column is the
 * wrong one: Jackson County GA's first ID-shaped column is `PIN`, a short partial ("006A") that
 * matches several lots, while the full number is `PARCEL_NO`; and Rockdale County GA's `Address` holds
 * only the house number ("1620"), while `BOA_Addres` holds the whole situs line (`pinAddrField: true`,
 * the same pin for the address search). A pin is honoured ONLY when the hinted
 * column actually exists on the layer, so it degrades to detection instead of failing the search. */
export function resolveSearchField(fields, kind, hint, pinned) {
  if (pinned && hint && (fields || []).some((f) => f && f.name === hint)) return hint;
  return detectField(fields, kind) || hint;
}

/* ⛔ B1875248 (third-pass recurrence, 2026-09-24) — the DISPLAYED "Account / ID" value for an
 * identified parcel (the address-search card, the planner hand-off) must resolve the SAME column an
 * ID search would run on — `resolveSearchField` above, honoring a county's `idField`/`pinIdField` —
 * never a separate ad hoc regex. MapFinder.jsx used to keep its own local id-shaped-column regex
 * (which additionally matched a bare "objectid") purely to pick the display value; on a WinGAP-export
 * GA layer whose OBJECTID/OBJECTID_1/FID column sits ahead of the real parcel number in field order,
 * that second regex showed the county's own internal row number (0, -1, 64810…) while the search path
 * (a different function entirely) already queried the right column — the card and the search
 * silently disagreed. `attrs` is a raw identify-hit attribute bag, keyed by field name; returns the
 * resolved field's value as a string, or null when nothing id-shaped is present or the value is a
 * placeholder ("Null", ""...). */
const SURROGATE_ID_RE = /^(objectid|fid|oid|objectid_?\d+)$/i;
export function idAttrFor(county, attrs) {
  if (!attrs) return null;
  const fields = Object.keys(attrs).map((name) => ({ name }));
  /* NEW-2 (California) — a STATEWIDE source lives only in COUNTIES_MAP (it has no per-county config row), so its
   * pinned id column has to be read from there too: without this, `ca_statewide`'s pin was inert and the card
   * showed the layer's OBJECTID row number as the parcel's account id. */
  const c = COUNTIES[county] || COUNTIES_MAP[county];
  let field = resolveSearchField(fields, "id", c?.idField, !!c?.pinIdField);
  /* NEW-2 (Kentucky, 2026-10-21) — a layer built from a JOIN (Scott County's Georgetown-Scott Planning service) returns its
   * columns TABLE-PREFIXED ("gscrep.DBO.Parcels_P.GIS_MapID"), so the configured `idField` ("GIS_MapID") is not a key of the
   * attribute bag and the card showed no parcel id at all (measured live on planyr.io 2026-10-21, V1747776). When the resolved
   * column is not an exact key, take the key whose LAST dotted segment is that column. */
  if (field && !(field in attrs)) {
    const want = String(field).toLowerCase();
    const k = Object.keys(attrs).find((n) => n.replace(/^.*\./, "").toLowerCase() === want);
    if (k) field = k;
  }
  /* B2194740 — a layer's own ROW NUMBER (OBJECTID/FID) is never a parcel's account. The detector falls back to
   * it when no id-shaped column matches (measured on real rows: Bernalillo NM `UPC`, Macomb MI `TAX_ID`, whose
   * stored account was "1"); the county record's resolvers know more column spellings, so ask them, and store
   * NOTHING rather than a surrogate when they find none. */
  if (field && SURROGATE_ID_RE.test(String(field).replace(/^.*\./, ""))) {
    const rec = countyRecord(attrs, { idField: c?.idField }).account;
    return rec || null;
  }
  if (!field || !(field in attrs) || isPlaceholderValue(attrs[field])) return null;
  return String(attrs[field]);
}

// Run one ID/address query against a single layer; returns the matched features plus
// the resolved layer + detected field names (so the caller can import a result).
async function queryOneLayer(rawUrl, { mode, value, idHint, addrHint, addrParts, scopeWhere, idTokens, idSpread, addrPadded, pinId, pinAddr, timeoutMs }) {
  const layerUrl = await resolveLayerUrl(rawUrl, { timeoutMs });
  const meta = await getLayerInfo(layerUrl, { timeoutMs });
  const idField = resolveSearchField(meta.fields, "id", idHint, pinId);
  const addrField = resolveSearchField(meta.fields, "address", addrHint, pinAddr);
  const where = buildParcelWhere({ meta, mode, value, idField, addrField, addrParts, scopeWhere, idTokens, idSpread, addrPadded });
  // NEW-1 (Iowa second pass) — a layer that stacks rows on one lot (counties.js `pointOrderBy`) is asked newest-first, and one lot is listed once.
  const orderBy = pointOrderByForUrl(layerUrl);
  /* NEW-1/2/3 (stacked rows, lib/parcelStack.js) — a layer that returns several rows for one lot declares `dedupeBy`; the search then lists a LOT once. Bartow (`distinct`) asks the server for the distinct
   * PARCELIDs first and fetches one row per id, so ten copies of one lot never fill the ten-result window (an address search matched 249 rows over 68 lots); the others fetch a wider window and collapse it. */
  const stack = stackRuleForUrl(layerUrl);
  if (stack) {
    let feats = null;
    if (stack.distinct && okField(stack.by)) {
      try {
        const keys = await queryDistinctValues(layerUrl, { where, field: stack.by, count: 10, timeoutMs });
        const lots = await Promise.all(keys.map((k) => queryFeatures(layerUrl, { where: typeof k === "number" ? `${stack.by} = ${k}` : `${stack.by} = '${String(k).replace(/'/g, "''")}'`, count: 1, outSR: 4326, timeoutMs })));
        feats = lots.map((l) => l[0]).filter(Boolean);
      } catch (e) { if (e && e.unavailable) throw e; feats = null; } // the distinct ask is an optimisation: a refusal falls back to the wide window below
    }
    if (!feats) feats = collapseStacked(await queryFeatures(layerUrl, { where, count: 100, outSR: 4326, timeoutMs, ...(orderBy ? { orderBy } : {}) }), stack).slice(0, 10);
    return { feats, layerUrl, idField, addrField };
  }
  let feats = await queryFeatures(layerUrl, { where, count: 10, outSR: 4326, timeoutMs, ...(orderBy ? { orderBy } : {}) }); // lon/lat → importFeature projects via the shared 365223 model (B57c)
  if (orderBy && idField) {
    const seen = new Set();
    feats = feats.filter((f) => { const k = String((f.attributes || {})[idField]); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  return { feats, layerUrl, idField, addrField };
}

/* Look up parcels for a county, with automatic statewide fallback. Tries the primary
 * (the configured CAD, or a user-pasted override URL); on a genuine source outage
 * (ParcelFetchError) for a county that hasn't been overridden, retries the statewide
 * TxGIO layer scoped to that county. Records the primary's circuit-breaker health.
 * Returns { feats, layerUrl, idField, addrField, backup, backupCounty }. A config
 * error (no id field, bad field name) is rethrown as-is — it isn't an outage. */
export async function lookupParcels({ county, lookupUrl, mode, value, timeoutMs }) {
  /* Batch K stage 2 — a saved county key's state table loads on demand; the lookup waits for it so `COUNTIES[county]` below is the row, not a miss. A failed load is already
   * loud (parcelStateTables.js) and the lookup then proceeds exactly as an unknown county always did. */
  try { await ensureParcelStatesForKeys([county]); } catch (_e) { /* reported by parcelStateTables */ }
  /* NEW-2 (TN, 2026-10-21) — an id typed with spaces / dots / dashes in any mix is rebuilt into the form the county stores it in, so
   * "156 027.00 000" finds `156-027.00-000`. Only a county that declares an `idNormalizer` is touched, and only an id search. */
  if (mode === "id" && COUNTIES[county]?.idNormalizer) value = normalizeIdFor(COUNTIES[county].idNormalizer, value);
  try {
    const row = COUNTIES[county] || COUNTIES_MAP[county]; // a statewide composite (oh_statewide) lives only in COUNTIES_MAP and still declares its search hints
    const r = await queryOneLayer(lookupUrl, {
      mode, value,
      idHint: row?.idField,
      addrHint: row?.addrField,
      addrParts: row?.addrParts,
      scopeWhere: row?.scopeWhere,
      idTokens: !COUNTIES[county]?.idNormalizer,
      idSpread: !!row?.idPadded,
      addrPadded: !!row?.addrPadded,
      pinId: !!row?.pinIdField,
      pinAddr: !!row?.pinAddrField,
      timeoutMs,
    });
    recordSourceResult(county, true);
    return { ...r, backup: false, backupCounty: null };
  } catch (err) {
    if (!(err && err.unavailable)) throw err; // a real config/validation error — not an outage
    recordSourceResult(county, false);
    // Only auto-fall-back when the user is on the county's default source (don't
    // override a hand-pasted URL) and a statewide stand-in exists for this county.
    const isDefaultUrl = isDefaultLookupUrl(county, lookupUrl);
    const fb = isDefaultUrl ? statewideFallbackFor(county) : null;
    if (!fb) throw err;
    const r = await queryOneLayer(fb.layerUrl, {
      mode, value, idHint: fb.idField, addrHint: fb.addrField, scopeWhere: fb.scopeWhere, timeoutMs,
    });
    return { ...r, backup: true, backupCounty: fb.countyName, backupLabel: fb.label };
  }
}

/* NEW-2 (Tennessee, all 95 counties) — a lookup whose where-clause the caller has already built from a PARSED id (tnParcelId.js `linkWhere` / Shelby's PAID), run on one layer with the
 * same health bookkeeping as `lookupParcels`. No field detection and no statewide fallback: the clause names the columns it needs, and a source that does not answer is `unavailable`
 * (a typed ParcelFetchError), never an empty list. Returns { feats, layerUrl }. */
export async function lookupParcelsWhere({ county, lookupUrl, where, timeoutMs }) {
  const layerUrl = await resolveLayerUrl(lookupUrl, { timeoutMs });
  try {
    const feats = await queryFeatures(layerUrl, { where, count: 50, outSR: 4326, timeoutMs });
    recordSourceResult(county, true);
    return { feats, layerUrl };
  } catch (err) {
    if (err && err.unavailable) recordSourceResult(county, false);
    throw err;
  }
}

// Is the lookup URL still the county's configured default (not a user override)?
export function isDefaultLookupUrl(county, lookupUrl) {
  const c = COUNTIES[county];
  if (!c) return false;
  const def = (c.layerUrl || c.serviceUrl || "").replace(/\/+$/, "");
  const cur = String(lookupUrl || "").trim().replace(/\/+$/, "");
  return cur === def || cur === STATEWIDE_PARCEL_LAYER.replace(/\/+$/, "");
}
