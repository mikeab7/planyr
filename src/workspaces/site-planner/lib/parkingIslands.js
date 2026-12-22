/* Parking islands (owner, 2026-12-16): planted, curbed islands that take the place of stalls in a car parking field.
 *
 * MANUAL ONLY. Michael: "I don't want anything automatically happening. I want to be able to give the input." A field has islands only when its own
 * `cfg.islands` says so; there is no plan-wide default, no city rule and no Standards value, so every field starts with none. Nothing here reads a
 * jurisdiction.
 *
 * The setting, stored on the field (`el.cfg.islands`), absent ⇒ none:
 *   { kind: "spacing" | "perRow" | "percent", value: number, ends: boolean, width?: 1..3 }
 *     spacing — `value` = the most stalls allowed in a run between two islands (Dallas writes its rule this way: 12)
 *     perRow  — `value` = islands in each row, the row-end ones included when `ends` is on
 *     percent — `value` = the islands' total area as a % of the field's footprint (Baytown writes its rule this way: 7% landscaped, half inside the lot)
 *     ends    — an island closes each row at both ends
 *     width   — island width in stalls (default 1)
 * Every stall row gets islands in the SAME columns, so a double-loaded bay's two rows line up across their aisle (the civil-plan look).
 *
 * The islands are part of the stall LAYOUT itself (`carStalls` applies them), so the drawing, the stall count, the Yield total, the PDF and every
 * road/drive clip read one answer. Pure: no React, no DOM. Tests: test/parkingIslands.test.js.
 */

export const ISLAND_KINDS = ["spacing", "perRow", "percent"];
export const ISLAND_WIDTH_MAX = 3;
/** the box's starting number when a kind is first picked in the panel (a starting point to type over, not a rule) */
export const ISLAND_KIND_DEFAULT = { spacing: 12, perRow: 4, percent: 5 };

/** the field's island setting, cleaned; null ⇒ no islands */
export function islandSpec(s) {
  const raw = s && s.islands;
  if (!raw || typeof raw !== "object" || !ISLAND_KINDS.includes(raw.kind)) return null;
  const value = Number(raw.value);
  if (!Number.isFinite(value) || value < 0) return null;
  const width = Math.max(1, Math.min(ISLAND_WIDTH_MAX, Math.round(Number(raw.width) || 1)));
  return { kind: raw.kind, value, ends: raw.ends !== false, width };
}

/**
 * The columns (stall slots) that are islands in a row of `n` slots.
 * @param n        slots in a row
 * @param spec     islandSpec(...) result
 * @param colArea  the area ONE island column takes across every row of the field (width·pitch·rowDepth·rows) — used by `percent` only
 * @param fieldArea the field's footprint (w·h) — used by `percent` only
 * @returns sorted array of island START slots; each island covers [start, start + spec.width - 1]
 */
export function islandStarts(n, spec, colArea = 0, fieldArea = 0) {
  if (!spec || !(n > 0)) return [];
  const W = spec.width;
  const out = [];
  const endsFit = spec.ends && n >= 2 * W + 1;              // room for both end islands AND at least one stall
  if (endsFit) out.push(0, n - W);
  const lo = endsFit ? W : 0, hi = endsFit ? n - W - 1 : n - 1;
  const m = hi - lo + 1;                                     // slots between the end islands
  if (m <= 0) return out.sort((a, b) => a - b);
  let k = 0;                                                 // interior islands
  if (spec.kind === "spacing") {
    const S = Math.max(1, Math.floor(spec.value));
    while ((m - k * W) / (k + 1) > S + 1e-9 && k * W < m) k++;
  } else if (spec.kind === "perRow") {
    k = Math.max(0, Math.round(spec.value) - (endsFit ? 2 : 0));
  } else if (spec.kind === "percent") {
    const need = (spec.value / 100) * fieldArea;
    const have = (endsFit ? 2 : 0) * colArea;
    k = colArea > 0 ? Math.max(0, Math.ceil((need - have) / colArea - 1e-9)) : 0;
  }
  k = Math.min(k, Math.floor((m - 1) / (W + 1)));            // every run keeps at least one stall
  const free = m - k * W;
  for (let i = 1; i <= k; i++) out.push(lo + Math.round((i * free) / (k + 1)) + (i - 1) * W);
  return out.sort((a, b) => a - b);
}

/** the set of island SLOTS in a row (every slot each island covers) */
export function islandSlotSet(n, spec, colArea, fieldArea) {
  const set = new Set();
  if (!spec) return set;
  for (const s0 of islandStarts(n, spec, colArea, fieldArea)) for (let j = 0; j < spec.width; j++) if (s0 + j < n) set.add(s0 + j);
  return set;
}

/** contiguous island spans in a row: [{ k0, k1 }] inclusive (two islands that touch read as one wider island) */
export function islandSpans(slots) {
  const ks = [...slots].sort((a, b) => a - b), out = [];
  for (const k of ks) {
    const last = out[out.length - 1];
    if (last && k === last.k1 + 1) last.k1 = k; else out.push({ k0: k, k1: k });
  }
  return out;
}

/** the planted area a `carStalls` layout's islands take (sq ft): every island slot in every row; 0 when it has none */
export function islandAreaOf(L) {
  if (!L || !L.islands || !L.islands.size) return 0;
  if (L.connect) return L.bands.reduce((t, b) => t + b.slots.reduce((u, q) => u + (q.kind === "island" ? (q.x1 - q.x0) * b.depth : 0), 0), 0);
  return L.islands.size * L.bands.length * L.pitch * L.rowDepth;
}

/** how many islands a layout has, one per row (the panel's readout); a planted corner or back-out cap is not one of the person's islands */
export function islandCountOf(L) {
  if (!L || !L.islands) return 0;
  if (L.connect) return L.bands.reduce((t, b) => t + b.slots.filter((q) => q.kind === "island" && !q.corner && !q.pad).length, 0);
  return L.islands.size * L.bands.length;
}

/**
 * The islands of a `carStalls` layout as drawn BLOCKS, in the field's local feet: [{ x0, x1, y0, y1, rows }].
 * Two stall rows that meet back to back (one row's far edge is the next row's near edge, no aisle between) share ONE island that runs
 * through both rows (owner, 2026-12-17: "islands back to back should run together"); touching island slots in a row read as one wider island.
 * `join` ({ top, bottom }, optional): the layout is one piece of a split field and the row it backs onto is the next piece: a block on that edge is flagged
 * `openTop` / `openBottom`, drawn without a nose or a curb there, and the next piece draws the other half.
 */
export function islandBlocks(L, join) {
  if (!L || !L.islands || !L.islands.size || !L.bands || !L.bands.length) return [];
  const spans = islandSpans(L.islands);
  const bands = [...L.bands].sort((a, b) => a.y - b.y);
  const groups = [];
  for (const b of bands) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.y1 - b.y) < 1e-6) { g.y1 = b.y + b.depth; g.rows++; } else groups.push({ y0: b.y, y1: b.y + b.depth, rows: 1, pitch: b.pitch });
  }
  const out = [];
  for (const g of groups) for (const { k0, k1 } of spans) out.push({ x0: k0 * g.pitch, x1: (k1 + 1) * g.pitch, y0: g.y0, y1: g.y1, rows: g.rows,
    ...(join && join.top && g === groups[0] ? { openTop: true } : {}), ...(join && join.bottom && g === groups[groups.length - 1] ? { openBottom: true } : {}) });
  return out;
}
