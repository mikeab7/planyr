import { commaInt as f0 } from "../../../shared/units/numberFormat.js";
// Trailer parking rows — the pure rules the canvas label, the Properties fields and the draw tool share.
//
// (NEW-1/NEW-2/NEW-3, owner chat block 2026-10-06.) Three things about one object:
//
//  1. THE LABEL. Every row carries its own "<depth>′ Trailer Parking / <n> trailers" label, and the count
//     is the point of it — so the count is the line the label keeps when a row is too shallow for two.
//  2. HIDING IT. `labelHidden` is a per-row, label-only flag — the element twin of a parcel's `chipHidden`
//     ("Hide acreage label"). It is NOT `noLabel`: that is a bond ROLE tag (bondRemap's HOST_ROLE_TAGS) which
//     the copy and heal paths strip when a host goes missing, so a user's choice stored there would quietly
//     come back. Hiding a label never touches the row's geometry, its count, or any yield number.
//  3. THE STALL SPEC. A free-drawn row used to take the plan-wide stall depth (53′) with no way to change it
//     per row, so a 50′-deep row held no stall at all and read as "the tool won't let me draw 50′". The
//     depth / width / drive lane are now per-row overrides in `el.cfg` (resolved over Standards by cfgOf),
//     and a row drawn shallower than the standard stall adopts the drawn depth as its stall depth.
//
// Pure — no React, no DOM — so each rule is unit-tested in Node.

/* A sanity floor, deliberately far below any real trailer stall (a 20′ box trailer is the shortest thing
 * anyone parks): it exists to stop a typo (0, 1) from producing a thousand stalls, never to enforce 53′.
 * The plan-wide Standards fields already accept any value from 1 up and are left as they are. */
export const TRAILER_FIELD_MIN = { trailerL: 8, trailerW: 6, trailerAisle: 0 };

const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

/* The two-line label and which line survives a shallow strip. Line 0 is the stall depth + name, line 1 the
 * count; `keepLine: 1` tells the label engine the count is the last line it may drop. */
export function trailerRowLabel({ depthFt, count, est = false, name = "Trailer Parking", rowDepths = null } = {}) {
  // Building panel v3 — a zone whose rows differ in depth names each ("60/55′ Trailer Parking"); equal rows read as before.
  const mixed = Array.isArray(rowDepths) && rowDepths.length > 1 && rowDepths.some((d) => Math.round(d) !== Math.round(rowDepths[0]));
  const depthText = mixed ? `${rowDepths.map((d) => f0(d)).join("/")}′` : `${f0(depthFt)}′`;
  const lines = [`${depthText} ${name}`, `${f0(count)} trailers${est ? " (est)" : ""}`];
  // NEW-2 (2026-12-16) — the same two lines as ONE: what a thin, zoomed-out row shows when it has no room to stack them.
  return { lines, keepLine: 1, oneLine: lines.join(" · ") };
}

/* NEW-1 (2026-12-16) — STACKED ROWS. Two trailer rows drawn back to back (a 45′ row against another 45′ row) have
 * centres only one row-depth apart, and zoomed out that is closer than a label is tall, so the label engine kept
 * one row's label and hid the other's: "two rows, one name". `trailerStackGroups` finds the rows that sit in one
 * stack — same rotation, same orientation, facing edges within TOUCH_FT of each other or overlapping, and sharing
 * most of their length — so the canvas can name the pair once, with the TOTAL, whenever it cannot name both.
 * Pure: takes plain element rects, returns Map(id -> [ids of its whole stack, in input order]) for stacks of 2+. */
const STACK_TOUCH_FT = 6;
const STACK_ROT_TOL = 0.5;
export function trailerStackGroups(els, { minOverlapFrac = 0.5 } = {}) {
  const rows = (els || []).filter((e) => e && e.type === "trailer" && !e.points && [e.cx, e.cy, e.w, e.h].every(Number.isFinite) && e.w > 0 && e.h > 0);
  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const angDiff = (a, b) => { const d = Math.abs((((a || 0) - (b || 0)) % 180) + 180) % 180; return Math.min(d, 180 - d); };
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const A = rows[i], B = rows[j];
      if (angDiff(A.rot, B.rot) > STACK_ROT_TOL) continue;
      const aWide = A.w >= A.h, bWide = B.w >= B.h;
      if (aWide !== bWide) continue;
      const rad = (-(A.rot || 0) * Math.PI) / 180, ca = Math.cos(rad), sa = Math.sin(rad);
      const dx = B.cx - A.cx, dy = B.cy - A.cy;
      const lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;      // B's centre in A's own frame
      const [u, v, aLen, aSh, bLen, bSh] = aWide ? [lx, ly, A.w, A.h, B.w, B.h] : [ly, lx, A.h, A.w, B.h, B.w];
      if (Math.abs(v) < Math.min(aSh, bSh) * 0.4) continue;       // same row, not a neighbour
      if (Math.abs(v) - (aSh + bSh) / 2 > STACK_TOUCH_FT) continue; // a real gap: two separate fields
      const overlap = Math.min(aLen / 2, u + bLen / 2) - Math.max(-aLen / 2, u - bLen / 2);
      if (overlap < Math.max(minOverlapFrac * Math.min(aLen, bLen), 0.5)) continue;         // side by side, not stacked
      parent.set(find(A.id), find(B.id));
    }
  }
  const byRoot = new Map();
  for (const r of rows) { const k = find(r.id); if (!byRoot.has(k)) byRoot.set(k, []); byRoot.get(k).push(r.id); }
  const out = new Map();
  for (const ids of byRoot.values()) if (ids.length > 1) for (const id of ids) out.set(id, ids);
  return out;
}

/* The ONE label that stands for a whole stack: the depth(s) and name, then the TOTAL and how many rows it is. */
export function trailerStackLabel({ depths, count, est = false, name = "Trailer Parking", rows } = {}) {
  const base = trailerRowLabel({ depthFt: (depths && depths[0]) || 0, count, est, name, rowDepths: depths && depths.length > 1 ? depths : null });
  const countLine = `${f0(count)} trailers${est ? " (est)" : ""} · ${rows} rows`;
  const lines = [base.lines[0], countLine];
  return { lines, keepLine: 1, oneLine: lines.join(" · ") };
}

/* Is this element's label switched off — by the structural role tag or by the user's own choice? */
export const elementLabelHidden = (el) => !!(el && (el.noLabel || el.labelHidden));

/* The patch that flips the user's choice. `null` clears the key so an untouched row stays byte-identical. */
export const labelHiddenPatch = (el) => ({ labelHidden: elementLabelHidden({ labelHidden: el && el.labelHidden }) ? null : true });

/* Merge one stall-spec value into a row's `cfg`. Returns the new cfg, or `null` when the value is not a
 * finite number at or above that field's sanity floor (the caller leaves the row alone and says why). */
export function trailerCfgPatch(cfg, key, value) {
  const min = TRAILER_FIELD_MIN[key];
  const n = num(value);
  if (min == null || !Number.isFinite(n) || n < min) return null;
  return { ...(cfg || {}), [key]: n };
}

/* When a row is DRAWN shallower than the plan's standard stall depth it could never hold a stall (a 50′ row
 * at a 53′ standard counted zero), so it adopts the drawn depth as its stall depth — recorded on the row,
 * visible and editable in Properties. Returns a cfg to stamp, or null to leave the row on Standards. */
export function drawnTrailerCfg({ depthFt, standardDepthFt }) {
  const d = num(depthFt), std = num(standardDepthFt);
  if (!Number.isFinite(d) || !Number.isFinite(std)) return null;
  if (d >= std || d < TRAILER_FIELD_MIN.trailerL) return null;
  return { trailerL: Math.round(d * 100) / 100 };
}
