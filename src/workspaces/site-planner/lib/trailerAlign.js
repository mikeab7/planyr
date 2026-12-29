/* lib/trailerAlign.js — AN ATTACHED TRAILER ROW TAKES ITS STALL LINES FROM THE ROW IT TOUCHES (owner 2026-12-29, "they should probably line up").
 *
 * THE CAUSE: every row lays its stalls out from its OWN left end (`trailerStalls`: stall k starts at k × stall width), so two rows of different
 * length / offset (a 146-trailer row with a shorter 72 row attached under its right-hand part) put their stripes at different places along the shared edge.
 *
 * THE RULE: rows that touch (same rotation, facing edges within a few feet, overlapping along their length: `trailerStackGroups`) form one stack; the LONGEST
 * row is the anchor and keeps its own grid; every other row's first stall starts at `cfg.colPhase` feet in, so its lines fall exactly on the anchor's.
 * Rows with a different stall width cannot line up and are left alone. A row that touches nothing carries no phase.
 *
 * `colPhase` is a DERIVED cache (like a drive-in ramp's box): `alignTrailerRows` re-derives it at the element-write seam and after every settled write,
 * identity-stable when nothing changes. Pure: plain element objects in, the same array (or a new one) out.
 */
import { trailerStackGroups } from "./trailerRows.js";

const PHASE_EPS = 0.005;
const mod = (a, m) => ((a % m) + m) % m;

export function trailerColPhases(els, defaultTw = 12) {
  const rows = (els || []).filter((e) => e && e.type === "trailer" && !e.points && e.w >= e.h && !e.hidden);
  const out = new Map();
  const groups = trailerStackGroups(rows, { minOverlapFrac: 0 });
  const seen = new Set();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const twOf = (e) => { const v = Number(e.cfg && e.cfg.trailerW); return v > 0 ? v : defaultTw; };
  for (const ids of groups.values()) {
    const key = [...ids].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const members = ids.map((id) => byId.get(id)).filter(Boolean);
    const anchor = members.slice().sort((a, b) => b.w - a.w || (String(a.id) < String(b.id) ? -1 : 1))[0];
    const tw = twOf(anchor);
    const dir = (e) => { const r = ((e.rot || 0) * Math.PI) / 180; return { x: Math.cos(r), y: Math.sin(r) }; };
    const d = dir(anchor);
    const leftU = (e) => { const a = dir(e); return (e.cx - (a.x * e.w) / 2) * d.x + (e.cy - (a.y * e.w) / 2) * d.y; };
    const u0 = leftU(anchor);
    for (const e of members) {
      if (e === anchor || twOf(e) !== tw) continue;
      const a = dir(e), same = a.x * d.x + a.y * d.y > 0;
      let p = mod(same ? u0 - leftU(e) : leftU(e) - u0, tw);
      p = Math.round(p * 1000) / 1000;
      if (p < PHASE_EPS || tw - p < PHASE_EPS) p = 0;
      if (p > 0) out.set(e.id, p);
    }
  }
  return out;
}

/** The elements with every trailer row's `cfg.colPhase` brought up to date. Returns `els` itself when nothing changes. */
export function alignTrailerRows(els, defaultTw = 12) {
  if (!Array.isArray(els) || !els.some((e) => e && e.type === "trailer")) return els;
  const want = trailerColPhases(els, defaultTw);
  let changed = false;
  const next = els.map((e) => {
    if (!e || e.type !== "trailer") return e;
    const have = e.cfg && Number.isFinite(+e.cfg.colPhase) ? +e.cfg.colPhase : 0;
    const w = want.get(e.id) || 0;
    if (Math.abs(have - w) < 1e-6) return e;
    changed = true;
    const cfg = { ...(e.cfg || {}) };
    if (w > 0) cfg.colPhase = w; else delete cfg.colPhase;
    const { cfg: _drop, ...rest } = e;
    return Object.keys(cfg).length ? { ...rest, cfg } : rest;
  });
  return changed ? next : els;
}
