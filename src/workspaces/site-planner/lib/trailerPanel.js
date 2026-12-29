// Trailer parking Properties panel (option A, "Rows counter") — the pure rules behind it.
//
// Owner, 2026-12-16: "we have depth and then stall depth. Like those are two of the same things." Today a trailer row
// carries TWO depth numbers: the element's own depth (`h`, what the Depth box and a drag change) and the stall depth
// (`cfg.trailerL`). For a single row they are the same idea and drifted apart (a 45′ row labelled "50′ Trailer
// Parking"); for a field of several rows the overall depth is just rows × stall depth + the drive lanes. So the panel
// now asks for ONE depth (Stall depth) and a ROW COUNT, and the overall depth is worked out from them.
//
// Two families of trailer row, one set of words:
//  - DOCK-CHAIN rows (a truck court's trailer parking, or a repeat row added on a dock wall): their shape lives in the
//    zone fields `trailerRows` / `trailerAisleFt` / `zd` / `trailerRowDepths`, resolved by wallRows.trailerSpec, and the
//    side relayout draws them. Their writers return a ZONE patch (applyZonePatch semantics: undefined drops a key).
//  - FREE rows (drawn on the plan) and rear / end WALL rows (`wallTrailer`): their shape is `h` + `cfg`
//    (`trailerL`, `trailerAisle`, `single`), drawn by siteGeometry.trailerStalls. Their writers return { h, cfg }.
//
// Pure — no React, no DOM — so every rule is unit-tested in Node (test/trailerPanel.test.js).
import { STALL_FIT_EPS } from "./stallFit.js";
import { trailerSpec, trailerPatchRows, trailerPatchAisle, zdAfterRowDepth, TRAILER_MAX_ROWS, TRAILER_MIN_ROW_DEPTH } from "./wallRows.js";

/** The most rows the counter offers on a free / wall row (a dock-chain row keeps the building panel's own 1–4). */
export const FREE_TRAILER_MAX_ROWS = 12;

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);

/** True for a trailer row whose shape is a dock-chain zone (the side relayout owns its depth). */
export const isChainTrailer = (el) => !!el && el.type === "trailer" && !el.points && !el.wallTrailer
  && (!!el.forCourt || (!!el.prevZone && !!el.noFit && !!el.stackSide && !!el.attachedTo));

/** The number of stall rows a FREE field of depth `h` draws (the same band · lane · band pattern trailerStalls lays). */
export function rowsForDepth(h, stallDepth, lane) {
  const tl = num(stallDepth, 0), ai = Math.max(0, num(lane, 0)), H = num(h, 0);
  if (!(tl > 0) || !(H > 0)) return 1;
  const mod = 2 * tl + ai;
  const mods = Math.floor((H + STALL_FIT_EPS) / mod);
  const extra = H - mods * mod >= tl - STALL_FIT_EPS ? 1 : 0;
  return Math.max(1, mods * 2 + extra);
}

/** rows × stall depth + one drive lane per facing pair — the depth `rows` rows take. */
export const depthForRows = (rows, stallDepth, lane) => {
  const r = Math.max(1, Math.round(num(rows, 1)));
  return r * num(stallDepth, 0) + Math.floor(r / 2) * Math.max(0, num(lane, 0));
};

/** The depth a trailer row's LABEL and Stall depth box read: a single striped row IS its own depth (`h`), so a row
 *  dragged to 45′ reads 45′ even when its stored stall depth still says 50′; any other row reads its stall depth. */
export function trailerStallDepthOf(el, cfg) {
  const c = cfg || {};
  if (el && !el.points && c.single && Number.isFinite(el.h) && el.h > 0) return el.h;
  return c.trailerL;
}

/**
 * What the panel shows for one trailer row.
 * @param el        the element
 * @param cfg       its resolved stall spec (cfgOf(el): Standards merged under el.cfg)
 * @param defaultAisle the plan's drive-lane standard (settings.trailerAisle)
 * @returns {{ chain, rows, maxRows, stallDepth, mixedDepth, stallW, lane, depth, used, spare }}
 *   stallDepth is null when a dock row's rows differ in depth (mixedDepth: true).
 */
export function trailerShape(el, cfg, defaultAisle = 60) {
  const c = cfg || {};
  const dflt = num(defaultAisle, 60);
  if (isChainTrailer(el)) {
    const s = trailerSpec(el, dflt);
    const mixed = s.rowDepths.some((d) => Math.round(d) !== Math.round(s.rowDepths[0]));
    const depth = num(el.h, s.total);
    return { chain: true, rows: s.rows, maxRows: TRAILER_MAX_ROWS, stallDepth: mixed ? null : s.rowDepth, mixedDepth: mixed,
      stallW: num(c.trailerW, 12), lane: s.aisle, depth, used: s.total, spare: 0 };
  }
  const h = num(el && el.h, 0);
  const laneStored = num(c.trailerAisle, 0);
  if (c.single) {
    return { chain: false, rows: 1, maxRows: FREE_TRAILER_MAX_ROWS, stallDepth: h, mixedDepth: false, stallW: num(c.trailerW, 12),
      lane: laneStored > 0 ? laneStored : dflt, depth: h, used: h, spare: 0 };
  }
  const tl = num(c.trailerL, 53);
  const rows = rowsForDepth(h, tl, laneStored);
  const used = depthForRows(rows, tl, laneStored);
  return { chain: false, rows, maxRows: FREE_TRAILER_MAX_ROWS, stallDepth: tl, mixedDepth: false, stallW: num(c.trailerW, 12),
    lane: laneStored > 0 ? laneStored : dflt, depth: h, used, spare: Math.max(0, Math.round((h - used) * 100) / 100) };
}

/**
 * A FREE / WALL row's new { h, cfg } after changing rows, stall depth or drive lane (any subset). The depth is always
 * rebuilt from the three, so it can never disagree with them again (any spare depth a drag left is dropped).
 * `ownCfg` is el.cfg (the row's own overrides) — only it is rewritten, Standards stay the default for everything else.
 * Returns null for a value under the sanity floor (the caller says so out loud).
 */
export function freeTrailerPatch(el, cfg, change, defaultAisle = 60) {
  const cur = trailerShape(el, cfg, defaultAisle);
  const rows = Math.max(1, Math.min(FREE_TRAILER_MAX_ROWS, Math.round(num(change.rows, cur.rows))));
  const sd = num(change.stallDepth, cur.stallDepth);
  const lane = Math.max(0, num(change.lane, cur.lane));
  if (!(sd >= TRAILER_MIN_ROW_DEPTH)) return null;
  const own = { ...((el && el.cfg) || {}) };
  if (rows === 1) {
    own.trailerL = sd; own.single = true;
    return { h: sd, cfg: own };
  }
  own.trailerL = sd; own.trailerAisle = lane; own.single = false;
  return { h: depthForRows(rows, sd, lane), cfg: own };
}

/** A DOCK-CHAIN row's zone patch for the same three changes (one at a time; the caller relays the side out). */
export function chainTrailerPatch(el, change, defaultAisle = 60) {
  const dflt = num(defaultAisle, 60);
  if (change.rows != null) return trailerPatchRows(el, change.rows, dflt);
  if (change.lane != null) return trailerPatchAisle(el, change.lane, dflt);
  if (change.stallDepth != null) {
    const sd = num(change.stallDepth, NaN);
    if (!(sd >= TRAILER_MIN_ROW_DEPTH)) return null;
    // One depth for EVERY row: per-row depths (set in the building panel) collapse back to the single-depth form.
    return { trailerRowDepths: undefined, zd: zdAfterRowDepth({ ...el, trailerRowDepths: undefined }, sd, dflt) };
  }
  return null;
}

/** The one-line arithmetic under the overall depth: "53 + 60 + 53". Empty for a single row. */
export function depthSumText(shape) {
  if (!shape || shape.rows < 2 || shape.stallDepth == null) return "";
  const parts = [];
  for (let i = 0; i < shape.rows; i++) {
    parts.push(String(Math.round(shape.stallDepth)));
    if (i % 2 === 0 && i + 1 < shape.rows) parts.push(String(Math.round(shape.lane)));
  }
  return parts.join(" + ");
}
