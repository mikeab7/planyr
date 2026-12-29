/* lib/parkStack.js — a SPLIT car parking field still reads as ONE parking field.
 *
 * Owner, 2026-12-22: "when we split rows and everything … the way that it shows up is closer to this [the auto parking] than whatever it was previously …
 * Because before it was basically just squares." "Split rows/aisles" replaces a field with one `parking` rect per stall row and one `paving` rect per drive
 * aisle. Each piece then drew itself with no knowledge of the others: grey aisles, a full outline around every piece, a line across every stall's mouth, half
 * islands with a nose at the back, a width callout on every aisle, and — on a field a road trims — rows trimmed one at a time with the aisles left running over
 * the road.
 *
 * WHAT THIS DECIDES:
 *   • WHICH PIECES BELONG TOGETHER (`splitStacksOf`). Flush rows and aisles on one stacking line, same host / wall. Geometry decides; `sideParkPiece` (stamped by
 *     the split and the "+" ladder) says that a `paving` rect is an aisle and not somebody's truck court. An untagged paving rect (a split saved before the tag)
 *     counts only when it lies between two stall rows of its own width.
 *   • THE JOINED FIELD. A run of pieces with the same extent and the same stall layout is described as one rect field (`field`, never stored, never in `els`).
 *     Everything that asks "what does a road do to this field?" (roadJunctions, parkingApproach, parkingRoadTrim, siteMetrics) is asked of that field and the
 *     answer is handed back piece by piece (`sliceTrim`, `sliceClip`), so a split changes no stall, no island and no road edge.
 *   • WHAT EACH PIECE DRAWS (`pieceView`): which side a row opens on, which edges carry an outline, which islands run on into the next piece.
 *
 * The pieces stay separate elements: selected, moved, resized, locked and deleted one by one. A piece that is moved away simply leaves the run.
 * Pure: no React, no DOM. Tests: test/parkStack.test.js.
 */
import ClipperLib from "clipper-lib";
import { carStalls, carBandFronts } from "./siteGeometry.js";
import { isParkAisle } from "./parkAisle.js";
import { rot2 } from "./siteGeometry.js";
import { SPLIT_GAP_FT } from "./parkingConnect.js";
import { lotShapeOf, shapeForPiece } from "./lotShape.js";

const EPS = 0.5;             // flush / same extent, ft (as parking.freeParkStack)
const BAND_TOL = 3;          // a band this close to its piece's edge opens on that edge (an angled row is shallower than the stall depth its piece was cut to)
const SEAM_PAD = 0.3;        // a line on a seam is drawn by the pieces on both sides, so the later one's paving never hides half of it
const SC = 100;              // Clipper scale, the same as parkingRoadTrim's

const isRect = (e) => !!e && !e.points && Number.isFinite(e.cx) && Number.isFinite(e.cy) && e.w > 0 && e.h > 0;
const norm = (d) => ((d || 0) % 360 + 360) % 360;
const sameAngle = (a, b) => { const d = Math.abs(norm(a) - norm(b)); return Math.min(d, 360 - d) < 0.5; };
const ROLE = ["truckCourt", "forCourt", "forTrailer", "wallCourt", "dogEar", "oppSide", "sidewalkSide"];
const looseAisle = (e) => e.type === "paving" && !e.attachedTo && !Number.isFinite(e.sideParkPiece) && !ROLE.some((k) => e[k]);
const tagged = (e) => Number.isFinite(e.sideParkPiece);
const connects = (e) => !!(e.cfg && e.cfg.connect);
const cfgOf = (e, settings) => (e.cfg ? { ...settings, ...e.cfg } : settings || {});

/** the flush chains of split pieces on a plan: [[{ el, row, lo, hi, x0, x1 }]] in local order (lo = top edge, x along the rows, both in the chain's own frame) */
function chainsOf(els) {
  const cand = (els || []).filter((e) => isRect(e) && (e.type === "parking" || isParkAisle(e) || looseAisle(e)));
  if (cand.length < 2 || !cand.some((e) => e.type === "paving" || tagged(e))) return [];
  const seen = new Set(), out = [];
  for (const seed of cand) {
    if (seen.has(seed.id) || seed.type !== "parking") continue;
    const rows = [];
    for (const e of cand) {
      if (seen.has(e.id) || !sameAngle(e.rot, seed.rot) || (e.attachedTo || null) !== (seed.attachedTo || null) || (e.sideParkSide || null) !== (seed.sideParkSide || null)) continue;
      const l = rot2(e.cx - seed.cx, e.cy - seed.cy, -(seed.rot || 0));
      const over = Math.min(l.x + e.w / 2, seed.w / 2) - Math.max(l.x - e.w / 2, -seed.w / 2);
      if (over < 0.5 * Math.min(e.w, seed.w)) continue;
      rows.push({ el: e, row: e.type === "parking", lo: l.y - e.h / 2, hi: l.y + e.h / 2, x0: l.x - e.w / 2, x1: l.x + e.w / 2 });
    }
    rows.sort((a, b) => a.lo - b.lo);
    const at = rows.findIndex((r) => r.el.id === seed.id);
    let i0 = at, i1 = at;
    const tol = connects(seed) ? SPLIT_GAP_FT : EPS;              // a connected lot survives a nudge
    const flush = (a, b) => Math.abs(b.lo - a.hi) <= tol;
    while (i0 > 0 && flush(rows[i0 - 1], rows[i0])) i0--;
    while (i1 + 1 < rows.length && flush(rows[i1], rows[i1 + 1])) i1++;
    // an untagged paving rect is an aisle only between two stall rows of its own width
    const sameX = (a, b) => !!a && !!b && Math.abs(a.x0 - b.x0) < EPS && Math.abs(a.x1 - b.x1) < EPS;
    const ok = (i) => { const r = rows[i]; return !looseAisle(r.el) || (i > i0 && i < i1 && rows[i - 1].row && rows[i + 1].row && sameX(r, rows[i - 1]) && sameX(r, rows[i + 1])); };
    let a = at, b = at;
    while (a > i0 && ok(a - 1)) a--;
    while (b < i1 && ok(b + 1)) b++;
    const chain = rows.slice(a, b + 1);
    chain.forEach((r) => seen.add(r.el.id));
    if (chain.length > 1 && (chain.some((r) => !r.row) || chain.filter((r) => tagged(r.el)).length > 1)) out.push(chain);
  }
  return out;
}

const islandKey = (L) => (L.islands ? [...L.islands].sort((p, q) => p - q).join(",") : "");

/** What one piece of a chain draws. `above` / `below` are its flush neighbours (null = nothing there). */
function pieceView(m, above, below, settings) {
  const e = m.el, view = { kind: m.row ? "row" : "aisle", joinTop: false, joinBottom: false, edges: [!above, true, !below, true], edgeSpans: null, centre: false, seamTop: !!above, seamBottom: !!below };
  if (!m.row) {
    view.centre = !!(above && above.row && below && below.row);
    // the stretch of an aisle's long edge no neighbour covers is still the lot's edge
    const bare = (n) => { if (!n) return null; const s = []; if (n.x0 > m.x0 + EPS) s.push([0, n.x0 - m.x0]); if (n.x1 < m.x1 - EPS) s.push([n.x1 - m.x0, e.w]); return s; };
    view.edgeSpans = { top: bare(above), bottom: bare(below) };
    return view;
  }
  const s = cfgOf(e, settings), L = carStalls(e.w, e.h, s);
  const own = carBandFronts(L, s.flipDepth);
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const fronts = L.bands.map((b, i) => {
    const y1 = b.y + b.depth;
    if (L.aisles.some((a) => near(a.y0, y1) || near(a.y1, y1) || near(a.y0, b.y) || near(a.y1, b.y))) return own[i];
    const up = b.y < BAND_TOL ? above : null, dn = e.h - y1 < BAND_TOL ? below : null;
    if (up && !up.row !== !!(dn && !dn.row)) return !up.row ? "top" : "bottom";
    if (!up && dn && !dn.row) return "bottom";
    if (up && up.row && !(dn && dn.row)) return "bottom";
    if (dn && dn.row && !(up && up.row)) return "top";
    return own[i];
  });
  const angled = L.angle !== 90;
  const bands = L.bands.map((b, i) => (angled && fronts[i] !== own[i] ? { ...b, dir: -b.dir } : b));
  view.layout = { ...L, bands, fronts };
  const n = L.bands.length;
  const topBand = L.bands.findIndex((b) => b.y < EPS), botBand = L.bands.findIndex((b) => Math.abs(b.y + b.depth - e.h) < EPS);
  if (n && fronts[topBand] === "top") view.edges[0] = false;
  if (n && fronts[botBand] === "bottom") view.edges[2] = false;
  return view;
}

/** a row beside an aisle that turns its BACK to it: the aisle paints over half of that row's back line, so it draws the line too → { id, y, x, band, layout } | null */
function backOn(m, n, side, views) {
  if (!n || !n.row) return null;
  const L = views.get(n.el.id).layout, edge = side === "bottom" ? n.el.h : 0;
  const band = L.bands.findIndex((b, i) => Math.abs((side === "bottom" ? b.y + b.depth : b.y) - edge) < BAND_TOL && L.fronts[i] !== side);
  return band < 0 ? null : { id: n.el.id, y: side === "bottom" ? 0 : m.el.h, x: n.x0 - m.x0, band, layout: L };
}

/** the ends most of a run's depth shares: the lot's own ends, which a slid or shortened piece then misses or overshoots */
function extentOf(run) {
  const groups = [];
  for (const m of run) {
    const g = groups.find((q) => Math.abs(q.m.x0 - m.x0) < EPS && Math.abs(q.m.x1 - m.x1) < EPS), d = m.hi - m.lo;
    if (g) g.d += d; else groups.push({ m, d });
  }
  const best = groups.reduce((a, b) => (b.d > a.d + 1e-6 ? b : a)).m;
  return [best.x0, best.x1];
}

const cache = new WeakMap();
/**
 * ⛔ THE ONE ANSWER to "which pieces on this plan are one split parking field?" → {
 *   els     — `els` with every joined run replaced by its one field (the SAME array when the plan has no split field),
 *   views   — Map<pieceId, pieceView>,
 *   runs    — Map<fieldId, { field, members: [{ id, el, y0, y1, band0, bandN }] }>,
 *   fieldOf — Map<pieceId, fieldId> }.
 */
export function joinSplitFields(els, settings) {
  if (!Array.isArray(els)) return { els: els || [], views: new Map(), runs: new Map(), fieldOf: new Map() };
  const hit = cache.get(els);
  if (hit && hit.settings === settings) return hit.res;
  const views = new Map(), runs = new Map(), fieldOf = new Map();
  for (const chain of chainsOf(els)) {
    chain.forEach((m, i) => views.set(m.el.id, pieceView(m, chain[i - 1] || null, chain[i + 1] || null, settings)));
    chain.forEach((m, i) => { if (!m.row) views.get(m.el.id).backs = [backOn(m, chain[i - 1], "bottom", views), backOn(m, chain[i + 1], "top", views)].filter(Boolean); });
    let run = [], key = null;
    const joinedLot = chain.some((m) => m.row && connects(m.el));   // its pieces may have uneven ends: a row slid or shortened stays in the lot
    const close = () => { if (run.length > 1) addRun(run); run = []; key = null; };
    for (const m of chain) {
      const L = m.row ? views.get(m.el.id).layout : null;
      const k = L ? `${L.pitch}|${L.angle}|${(m.el.cfg && m.el.cfg.parkSetbackFt) ?? ""}|${joinedLot ? JSON.stringify([m.el.cfg && m.el.cfg.connect, m.el.cfg && m.el.cfg.islands]) : islandKey(L)}` : null;
      const first = run[0];
      if (first && ((!joinedLot && (Math.abs(first.x0 - m.x0) >= EPS || Math.abs(first.x1 - m.x1) >= EPS)) || (k != null && key != null && k !== key))) close();
      run.push(m);
      if (k != null) key = k;
    }
    close();
  }
  function addRun(run) {
    const f = run[0], l = run[run.length - 1], lead = run.find((m) => m.row);
    if (!lead) return;
    const [X0, X1] = extentOf(run), w = X1 - X0, uneven = run.some((m) => Math.abs(m.x0 - X0) >= EPS || Math.abs(m.x1 - X1) >= EPS);
    const h = l.hi - f.lo, off = rot2((X0 + X1) / 2 - (f.x0 + f.x1) / 2, (f.lo + l.hi) / 2 - (f.lo + f.hi) / 2, f.el.rot || 0);
    const splitBands = [], members = [];
    let islands = null;
    run.forEach((m, i) => {
      const y0 = m.lo - f.lo, v = views.get(m.el.id), band0 = splitBands.length;
      if (m.row) {
        v.layout.bands.forEach((b, bi) => splitBands.push({ y: y0 + b.y, depth: b.depth, dir: b.dir, front: v.layout.fronts[bi], ...(uneven ? { ext: [m.x0 - X0, m.x1 - X0] } : {}) }));
        if (v.layout.islands) islands = v.layout.islands;
        const prev = run[i - 1], next = run[i + 1];
        v.joinTop = !!(prev && prev.row && v.edges[0] === false);
        v.joinBottom = !!(next && next.row && v.edges[2] === false);
      }
      members.push({ id: m.el.id, el: m.el, y0, y1: y0 + m.el.h, dx: m.x0 - X0, band0, bandN: splitBands.length - band0 });
      v.y0 = y0; v.fieldH = h;
    });
    /* The strip of the lot each piece paints: its own depth, less a hair of overlap or plus a hair of gap where it was nudged. */
    members.forEach((m, i) => { m.c0 = i ? members[i - 1].c1 : m.y0; m.c1 = members[i + 1] ? Math.max(m.y1, members[i + 1].y0) : m.y1; });
    const parts = uneven ? members.map((m, i) => ({ row: run[i].row, x0: m.dx, x1: m.dx + m.el.w, y0: m.c0, y1: m.c1 })) : undefined;
    const id = `split:${f.el.id}`;
    const splitAisles = run.map((m, i) => (views.get(m.el.id).centre ? { y0: members[i].y0, y1: members[i].y1 } : null)).filter(Boolean);
    const field = { ...lead.el, id, type: "parking", cx: f.el.cx + off.x, cy: f.el.cy + off.y, w, h, rot: f.el.rot || 0, cfg: { ...(lead.el.cfg || {}), islands: undefined, splitBands, splitAisles, splitIslands: islands, splitIslandSpec: (lead.el.cfg || {}).islands, ...(parts ? { splitParts: parts } : {}) } };
    const outline = lotShapeOf(lead.el);                                   // the whole lot's outline, which every row carries in its own feet (lib/lotShape.js)
    if (outline) field.cfg.shape = { ...shapeForPiece(outline, X0 - lead.x0, f.lo - lead.lo), w, h };
    /* The run's aisles CONNECT as one lot (lib/parkingConnect.js): each row takes its own share of that layout, drives, planted corners and all. A piece pulled away
     * leaves the run, and what is left connects as the smaller lot it now is. */
    const F = field.cfg.connect ? carStalls(field.w, field.h, cfgOf(field, settings)) : null;
    if (F && F.connect) for (const m of members) {
      if (!m.bandN) continue;
      const v = views.get(m.id), bands = F.bands.slice(m.band0, m.band0 + m.bandN).map((b) => ({ ...b, y: b.y - m.y0, slots: b.slots.map((q) => ({ ...q, x0: q.x0 - m.dx, x1: q.x1 - m.dx })) }));
      Object.assign(v.layout, { bands, connect: F.connect, islandSpec: F.islandSpec, islands: new Set(bands.flatMap((b) => [...b.islands])), count: bands.reduce((t, b) => t + b.slots.filter((q) => q.kind === "stall").length, 0) });   // in place: an aisle's `backs` hold this same layout
    }
    runs.set(id, { field, members });
    members.forEach((m) => fieldOf.set(m.id, id));
  }
  let joined = els;
  if (runs.size) {
    const put = new Set();
    joined = [];
    for (const e of els) {
      const fid = e && fieldOf.get(e.id);
      if (!fid) joined.push(e);
      else if (!put.has(fid)) { put.add(fid); joined.push(runs.get(fid).field); }
    }
  }
  const res = { els: joined, views, runs, fieldOf };
  cache.set(els, { settings, res });
  return res;
}

/** the piece of a run a world point lies on, or nearest to */
export function memberAt(run, pt) {
  const f = run.field, y = rot2(pt.x - f.cx, pt.y - f.cy, -(f.rot || 0)).y + f.h / 2;
  let best = run.members[0], bd = Infinity;
  for (const m of run.members) { const d = Math.max(m.y0 - y, y - m.y1, 0); if (d < bd - 1e-9) { bd = d; best = m; } }
  return best;
}

/* ---------------- handing the joined field's answer back to its pieces ---------------- */

/** the stalls a road takes, for one stall-row piece: the joined field's clip in the piece's own band numbers */
export function sliceClip(clip, m, perBand, L, restored) {
  if (!clip) return null;
  const removed = clip.removed.filter((r) => r.band >= m.band0 && r.band < m.band0 + m.bandN).map((r) => ({ band: r.band - m.band0, k: r.k }));
  const base = L && L.connect ? L.bands.slice(m.band0, m.band0 + m.bandN).reduce((t, b) => t + b.slots.filter((q) => q.kind === "stall").length, 0) : perBand * m.bandN;
  const set = new Set(removed.map((r) => `${r.band}:${r.k}`)), back = sliceRestored(restored, m).filter((k) => !set.has(k)).length;
  return { base, removed, count: Math.max(0, base - removed.length + back), set, corridors: clip.corridors };
}

/** the island slots the trim gave back to stalls ("band:k"), in the piece's own band numbers */
const sliceRestored = (list, m) => (list || []).map((q) => q.split(":").map(Number)).filter(([b]) => b >= m.band0 && b < m.band0 + m.bandN).map(([b, k]) => `${b - m.band0}:${k}`);

/** a segment cut to the depth range [y0, y1] → [a, b] | null */
function cutToDepth(a, b, y0, y1) {
  let t0 = 0, t1 = 1;
  const dy = b.y - a.y;
  if (Math.abs(dy) < 1e-9) { if (a.y < y0 || a.y > y1) return null; }
  else {
    const p = (y0 - a.y) / dy, q = (y1 - a.y) / dy;
    t0 = Math.max(0, Math.min(p, q)); t1 = Math.min(1, Math.max(p, q));
    if (t1 - t0 < 1e-9) return null;
  }
  const at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + dy * t });
  return [at(t0), at(t1), t0];
}
/** the parts of polylines inside a piece (with the seam pad), in the piece's own frame, chained back into polylines so corners still join */
export function sliceLines(lines, m) {
  const out = [], dx = m.dx || 0, c0 = m.c0 ?? m.y0, c1 = m.c1 ?? m.y1;
  for (const line of lines || []) {
    let cur = null;
    for (let i = 0; i + 1 < line.length; i++) {
      const s = cutToDepth(line[i], line[i + 1], c0 - SEAM_PAD, c1 + SEAM_PAD);
      if (!s) { cur = null; continue; }
      const a = { x: s[0].x - dx, y: s[0].y - m.y0 }, b = { x: s[1].x - dx, y: s[1].y - m.y0 };
      const last = cur && cur[cur.length - 1];
      if (last && Math.hypot(last.x - a.x, last.y - a.y) < 1e-6) cur.push(b); else { cur = [a, b]; out.push(cur); }
    }
  }
  return out;
}
const ringLine = (r) => (r.length ? [...r, r[0]] : r);
const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));

/** the road trim of a joined field (parkingRoadTrim.roadTrimOf) as ONE piece's own trim: paving and planting cut to the piece, every line the joined field's own
 *  line (never the cut), so nothing marks the seam between two pieces. `piece: true` tells the renderer to draw `islandLines` / `outline` instead of ring strokes. */
export function sliceTrim(trim, m, w) {
  if (!trim) return null;
  const dx = m.dx || 0, c0 = m.c0 ?? m.y0, c1 = m.c1 ?? m.y1, far = w + 1e4;
  const slab = [toPath([{ x: -far, y: c0 }, { x: far, y: c0 }, { x: far, y: c1 }, { x: -far, y: c1 }])];
  const cut = (rings) => {
    if (!rings.length) return { rings: [], area: 0 };
    const c = new ClipperLib.Clipper(), out = new ClipperLib.Paths();
    c.AddPaths(rings.map(toPath), ClipperLib.PolyType.ptSubject, true);
    c.AddPaths(slab, ClipperLib.PolyType.ptClip, true);
    c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftNonZero);
    return { rings: out.filter((p) => p.length >= 3).map((p) => p.map((q) => ({ x: q.X / SC - dx, y: q.Y / SC - m.y0 }))), area: Math.abs(out.reduce((s, p) => s + ClipperLib.Clipper.Area(p), 0)) / (SC * SC) };
  };
  const paved = cut(trim.paved), lot = cut(trim.lot), islands = cut(trim.islands);
  const lines = [];
  for (const [a, b] of trim.lines) {
    const s = cutToDepth(a, b, c0, c1);
    if (s) lines.push([{ x: s[0].x - dx, y: s[0].y - m.y0 }, { x: s[1].x - dx, y: s[1].y - m.y0 }, s[2] * Math.hypot(b.x - a.x, b.y - a.y)]);   // [2] = how far along the whole line this part starts (its dashes run on)
  }
  return {
    piece: true, empty: !trim.lot.length, roadIds: trim.roadIds, crosses: [], removed: trim.removed.filter((r) => r.band >= m.band0 && r.band < m.band0 + m.bandN).map((r) => ({ band: r.band - m.band0, k: r.k })),
    restored: sliceRestored(trim.restored, m),
    paved: paved.rings, lot: lot.rings, islands: islands.rings, lines,
    islandLines: sliceLines(trim.islands.map(ringLine), m), outline: sliceLines(trim.lot.map(ringLine), m),
    islandTrees: (trim.islandTrees || []).filter((c) => { const y = (c.y0 + c.y1) / 2; return y >= c0 && y < c1; }).map((c) => ({ ...c, x0: c.x0 - dx, x1: c.x1 - dx, y0: c.y0 - m.y0, y1: c.y1 - m.y0 })),
    bufferPaths: trim.bufferPaths.map((p) => p.map((q) => ({ X: q.X - Math.round(dx * SC), Y: q.Y - Math.round(m.y0 * SC) }))),
    pavedArea: paved.area, lotArea: lot.area,
  };
}

/* ---------------- the split itself ---------------- */

/** The pieces a rect parking field splits into, taken from its OWN stall layout (so a flipped or angled field's rows stay exactly where they were drawn):
 *  [{ kind: "row" | "aisle", depth, cfg? }] from the top edge down, depths summing to `h`; [] when there is nothing to separate. */
export function splitPiecesOf(el, settings) {
  if (!isRect(el) || el.type !== "parking") return [];
  const s = cfgOf(el, settings), L = carStalls(el.w, el.h, s);
  if (!L.bands.length || !(L.rowDepth > 0)) return [];
  const fronts = carBandFronts(L, s.flipDepth), order = L.bands.map((b, i) => ({ b, i })).sort((p, q) => p.b.y - q.b.y);
  /* "% of lot" islands are worked out over the whole field; on a single row the same % lands somewhere else, so a row keeps the number of islands it has. */
  const isl = el.cfg && el.cfg.islands, spec = L.islandSpec;
  const islCfg = isl && isl.kind === "percent" && spec ? { islands: { ...isl, kind: "perRow", value: Math.round((L.islands ? L.islands.size : 0) / spec.width) } } : {};
  const out = [], outline = lotShapeOf(el);
  let at = 0;
  const gap = (d) => {
    if (d <= 1e-6) return;
    const last = out[out.length - 1];
    if (d < 6 && last) last.depth += d;                              // a sliver no car drives through stays with the row beside it (the total depth is kept)
    else if (d < 6) out.push({ kind: "sliver", depth: d });
    else out.push({ kind: "aisle", depth: d });
  };
  for (const { b, i } of order) {
    gap(b.y - at);
    const lead = out[out.length - 1] && out[out.length - 1].kind === "sliver" ? out.pop().depth : 0;
    const rev = (fronts[i] === "top") !== !!s.flipDepth;
    const cfg = { ...(el.cfg || {}), ...islCfg, ...(rev ? { rowRev: true } : {}), ...(outline ? { shape: shapeForPiece(outline, 0, at - lead) } : {}) };
    if (!rev) delete cfg.rowRev;
    out.push({ kind: "row", depth: b.depth + lead, ...(Object.keys(cfg).length ? { cfg } : {}) });
    at = b.y + b.depth;
  }
  gap(el.h - at);
  return out.length >= 2 ? out : [];
}

/** the field's own colours, outline, curb and place in the stack: every piece keeps them */
export function pieceLook(el) {
  const look = {};
  for (const k of ["fill", "stroke", "fillOpacity", "strokeOpacity", "strokeWidth", "curbW", "z"]) if (el[k] !== undefined) look[k] = el[k];
  return look;
}

/** A drive connected to the field stays connected, to the piece it lands on (its curb radius with it): `road` re-pointed, or `road` itself. `pieces` run from the top edge down. */
export function relinkDrive(road, field, pieces) {
  if (!road || road.type !== "road" || !Array.isArray(road.pts) || road.pts.length < 2 || !pieces.length) return road;
  const local = (q) => rot2(q.x - field.cx, q.y - field.cy, -(field.rot || 0));
  const away = (q) => { const l = local(q); return Math.hypot(Math.max(0, Math.abs(l.x) - field.w / 2), Math.max(0, Math.abs(l.y) - field.h / 2)); };
  let out = road;
  for (const k of ["driveTee", "driveTee2"]) if (road[k] && road[k].targetId === field.id) {
    const [p0, p1] = [road.pts[0], road.pts[road.pts.length - 1]], y = local(away(p0) <= away(p1) ? p0 : p1).y + field.h / 2;
    let at = 0;
    const hit = pieces.find((n) => (at += n.h) >= y) || pieces[pieces.length - 1];
    out = { ...out, [k]: { ...road[k], targetId: hit.id } };
  }
  return out;
}
