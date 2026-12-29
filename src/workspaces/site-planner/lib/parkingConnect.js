/* lib/parkingConnect.js — how a car parking lot's drive aisles CONNECT, and what sits in its corners (owner, 2026-12-22).
 *
 * Michael: "it seems like we should put a loop road because we don't want dead ends"; "we also need to account for … end spaces, like in corners … a shape that
 * juts out so that you can back out of the parking spot … right now we're showing a parking spot in like, you know, most of the corners"; and on how far apart the
 * cross aisles sit: "maybe we should just have that as a setting … maybe it defaults to 400 and then you can set it to 300 or something".
 *
 * The setting, stored on the lot (`el.cfg.connect`). ABSENT ⇒ the lot lays out exactly as it always did: a saved lot never changes on its own; only a lot drawn
 * from now on is stamped (`newLotConnect`), and an older one takes it when the person picks it in the panel.
 *   { ends: "drive" | "backout" | "none", every: feet | 0, open?: true }
 *     ends "drive"    a drive one aisle wide across both ends joins every aisle (a loop). No stall sits in the lot's corners: the outer rows stop at the drive and
 *                     the corner is planted, because a car there would back into the turn.
 *          "backout"  no end drive; every row stops at least BACKOUT_FT short of the lot's end and the aisle runs on to it, so the last car can back out and turn
 *                     (the "hammerhead back-up space … minimum five-foot deep" of the Angleton, Murphy and Terrell, Texas zoning codes).
 *          "none"     stalls run to the lot's edge. With cross aisles on this holds only when the person PICKED it (`open: true`); see LOOP BY RULE.
 *     every           the longest a row may run before a cross aisle breaks it; the aisles are spaced evenly. 0 = no cross aisles.
 * LOOP BY RULE (owner, 2026-12-29, the fourth time he asked: "why did we lose the loop right at the north … What keeps happening?"). His lot was stored
 * { ends: "none", every: 400 } by the first Cross aisles switch, which joined only the middle. It LOOKED looped because a road's setback cut its north end and the
 * road trim draws a drive there; typing a smaller setback took the cut away and the loop with it. So a lot with cross aisles has its end drives, whatever the
 * roads, setback or shape do: `connectSpec` reads "none" with cross aisles and no `open: true` as "drive". Nothing is rewritten in the saved plan.
 * What each lot really gets (`effectiveEnds`): a drive needs two aisles to join and a lot longer than SHORT_LOT_FT; otherwise "drive" gives a back-out space. A
 * single row with a lane beside it (the strip along a building) is a drive with parking on it, not a dead-end lot: nothing changes there.
 *
 * Pure. `connectLayout` is called by `siteGeometry.carStalls` itself, so the drawing, the count, the Yield total, the PDF and the road trims read one answer; the
 * paving, planting and centre lines come from `parkingRoadTrim.js`. Slots carry their own x here (`b.slots`), because a drive is not a whole number of stalls.
 * Tests: test/parkingConnect.test.js. */
import { islandSpec, islandSlotSet, islandStarts } from "./parkingIslands.js";

export const CROSS_EVERY_DEFAULT_FT = 400;
export const CROSS_EVERY_MIN_FT = 60;
export const BACKOUT_FT = 5;               // least aisle past the last stall at a closed end
export const SHORT_LOT_FT = 150;           // no longer than this ⇒ a back-out space instead of two end drives (the fire code asks for a turnaround past 150 ft)
export const MIN_GROUP_COLS = 4;           // fewest stall columns between two drives
export const END_KINDS = ["drive", "backout", "none"];
export const CONNECT_DEFAULT = Object.freeze({ ends: "drive", every: CROSS_EVERY_DEFAULT_FT });
/** a piece of a split lot nudged no further than this from its neighbour is still part of the lot (lib/parkStack.js) */
export const SPLIT_GAP_FT = 2;
const EPS = 0.01;

/** the lot's setting, cleaned; null ⇒ none stored (the lot keeps the old layout) */
export function connectSpec(s) {
  const raw = s && s.connect;
  if (!raw || typeof raw !== "object") return null;
  const every = Number(raw.every);
  const spec = { ends: END_KINDS.includes(raw.ends) ? raw.ends : "none", every: Number.isFinite(every) && every > 0 ? Math.max(CROSS_EVERY_MIN_FT, every) : 0 };
  if (spec.ends !== "none") return spec;
  if (raw.open === true) return { ...spec, open: true };
  return spec.every > 0 ? { ...spec, ends: "drive" } : spec;
}

/** the panel's Row ends pick. Open ends are only ever a deliberate choice, so that one is stamped and sticks; any other pick clears the stamp. */
export function withRowEnds(conn, ends) {
  return { ends, every: (conn && conn.every) || 0, ...(ends === "none" ? { open: true } : {}) };
}

/** what a lot drawn NOW is stamped with: the plan's own standard when one was saved, else both end drives and a cross aisle every 400 ft */
export const newLotConnect = (settings) => ({ ...(connectSpec({ connect: settings && settings.parkConnect }) || CONNECT_DEFAULT) });

/** the panel's Cross aisles switch. The first time a saved lot is given cross aisles it JOINS, ends included: a cross aisle on its own left every aisle dead-ending at the
 * lot's edge, and the loop he asked for never appeared (owner, 2026-12-22: "I thought it was supposed to loop up top"). A lot with a setting keeps the row ends he picked. */
export function withCrossAisles(conn, on, settings) {
  if (conn) return connectSpec({ connect: { ...conn, every: on ? newLotConnect(settings).every || CROSS_EVERY_DEFAULT_FT : 0 } });
  if (!on) return { ends: "none", every: 0 };
  const std = newLotConnect(settings);
  return { ends: std.ends === "none" ? CONNECT_DEFAULT.ends : std.ends, every: std.every || CROSS_EVERY_DEFAULT_FT };
}

/** what the panel offers a lot whose aisles still dead-end, or null: one never joined gets both; one with cross aisles whose row ends he opened himself can take the end drives back, at its own distance */
export function connectOffer(conn) {
  if (!conn) return { ...CONNECT_DEFAULT };
  return conn.ends === "none" && conn.every > 0 ? withRowEnds(conn, "drive") : null;
}

export const slotX0 = (b, k) => (b.slots ? b.slots[k].x0 : k * b.pitch);
export const slotX1 = (b, k) => (b.slots ? b.slots[k].x1 : (k + 1) * b.pitch);

/** the drive aisles a set of rows leaves: the ones between rows, plus a lane at the lot's own edge when it is a full aisle wide */
function lanesOf(bands, h, A, tol = EPS) {
  const rows = bands.map((b) => [b.y, b.y + b.depth]).sort((a, b) => a[0] - b[0]), out = [];
  let at = 0;
  for (const [y0, y1] of rows) { if (y0 - at >= A - tol) out.push({ y0: at, y1: y0 }); at = Math.max(at, y1); }
  if (h - at >= A - tol) out.push({ y0: at, y1: h });
  return out;
}

/** which end treatment the lot really gets */
export function effectiveEnds(spec, { lanes, rows, w }) {
  if (spec.ends === "none" || (lanes < 2 && rows < 2)) return "none";
  return spec.ends === "drive" && lanes >= 2 && w > SHORT_LOT_FT + EPS ? "drive" : "backout";
}

/**
 * Re-lay a 90° car lot's rows with its end drives, cross aisles and back-out spaces. `bands` are carStalls' own rows (mutated: `slots`, `n`, `islands`, `cross`).
 * Returns { count, islands, crosses:[{x0,x1,y0,y1,end:0|1|null}], ends, groups } or null when the setting changes nothing for this lot.
 */
export function connectLayout({ w, h, s, bands, pitch, rowDepth, aisle }) {
  const spec = connectSpec(s), A = +aisle;
  if (!spec || !(A > 0) || !bands.length) return null;
  const lanes = lanesOf(bands, h, A, s.splitBands ? SPLIT_GAP_FT + EPS : EPS);
  if (!lanes.length) return null;                                          // two rows back to back with every aisle deleted: nothing to connect
  let ends = effectiveEnds(spec, { lanes: lanes.length, rows: bands.length, w });
  const isl = islandSpec(s);
  const capped = !!(isl && isl.ends);                                      // the person's own row-end islands
  const crossable = spec.every > 0 && lanes.length >= 2;
  const plan = (kind) => {
    const endW = kind === "drive" ? A : kind === "backout" && !capped ? BACKOUT_FT : 0;
    for (let mids = 0; mids <= 40; mids++) {
      const run = w - 2 * endW - mids * A, cols = Math.floor(run / pitch + 1e-6);
      if (cols < (mids + 1) * MIN_GROUP_COLS) return null;
      const longest = Math.ceil(cols / (mids + 1)) * pitch;
      if (!crossable || longest <= spec.every + EPS) return { endW, mids, cols, slack: Math.max(0, run - cols * pitch) };
    }
    return null;
  };
  /* a spacing too tight to leave real groups of stalls falls back to the tightest one that does */
  const fit = (kind) => { const p = plan(kind); if (p || !crossable) return p; const every = spec.every; for (let e = every + 20; e < w + 20; e += 20) { spec.every = e; const q = plan(kind); if (q) { spec.every = every; return q; } } spec.every = every; return null; };
  let p = fit(ends);
  if (!p && ends === "drive") { ends = "backout"; p = fit(ends); }
  if (!p || (!p.mids && (ends === "none" || (ends === "backout" && capped)))) return null;   // row-end islands already leave the back-out space: nothing to re-lay

  const { mids, cols } = p, groups = mids + 1;
  /* Leftover under one stall: into the back-out spaces, else into the row-end islands, else shared by the drives. No drive then grows past what was typed unless
   * the lot has nothing planted to take it. */
  const inPads = ends !== "drive" && !capped, inIslands = !inPads && capped;
  const nDrives = (ends === "drive" ? 2 : 0) + mids;
  const pad = p.endW + (inPads ? p.slack / 2 : 0), extra = inIslands ? p.slack / groups : 0, driveW = A + (!inPads && !inIslands ? p.slack / nDrives : 0);
  const sizes = Array.from({ length: groups }, (_, i) => Math.floor(((i + 1) * cols) / groups) - Math.floor((i * cols) / groups));
  /* the zones along the row, in order: what every row looks like, and what an outer row does where a drive passes */
  const zones = [];
  let x = 0;
  const put = (kind, width, extra) => { zones.push({ kind, x0: x, x1: x + width, ...extra }); x += width; };
  if (ends === "drive") put("drive", driveW, { end: 0 }); else if (inPads && pad > EPS) put("pad", pad);
  sizes.forEach((n, i) => {
    put("group", n * pitch + extra, { n, i });
    if (i < mids) put("drive", driveW, { end: null });
  });
  if (ends === "drive") put("drive", w - x, { end: 1 }); else if (inPads && w - x > EPS) put("pad", w - x);

  const top = lanes[0].y0, bot = lanes[lanes.length - 1].y1;
  const near = (a, b) => Math.abs(a - b) < EPS;
  /* A row that a drive cuts ends in an ISLAND there, never a stall (owner, 2026-12-22: "against the loop road, there should just always be islands instead of parking spots.
   * And obviously that should get factored into the island requirement and reduce it"). With islands on, a lot looped at both ends lays them out as if "Island at each row
   * end" were ticked, so they count toward the setting; otherwise only the stall against the drive is planted. */
  const looped = ends === "drive", spec1 = isl && looped ? { ...isl, ends: true } : isl;
  const colArea = isl ? isl.width * pitch * rowDepth * bands.length : 0;
  /* a stretch between two drives has its own ends: an island wherever it meets a drive (and at the lot's edge when row-end islands are on), the rest even between them */
  const slotsIn = (n, l, r) => {
    if (!isl) return new Set([...(l ? [0] : []), ...(r ? [n - 1] : [])]);
    const sides = { l: l || spec1.ends, r: r || spec1.ends }, nEnds = (sides.l ? 1 : 0) + (sides.r ? 1 : 0);
    const share = isl.kind === "perRow" ? { ...spec1, value: Math.max(nEnds, Math.round(isl.value / groups)) } : spec1;   // "per row" stays per row, not per group
    return islandSlotSet(n, share, colArea, (w * h * n) / cols, sides);
  };
  /* An OUTER row is not cut by the cross aisles, so it is one stretch from end to end. A planted corner IS its end island (owner, 2026-12-29: "why do those north
   * islands take up 2 spaces?"), so no second one is put beside it. */
  const plantOuter = (slots) => {
    if (!isl) return;
    const open = slots.flatMap((q, k) => (q.kind === "stall" ? [k] : [])), n = open.length, W = isl.width;
    if (!n) return;
    const capped0 = slots[0].corner, area = w * h;
    const starts = capped0 ? islandStarts(n + 2 * W, { ...isl, ends: true }, colArea, area).map((k) => k - W).filter((k) => k >= 0 && k < n) : islandStarts(n, spec1, colArea, area);
    for (const k of starts) for (let j = 0; j < W && k + j < n; j++) slots[open[k + j]].kind = "island";
  };
  let count = 0;
  bands.forEach((b) => {
    const inner = b.y > top - EPS && b.y + b.depth < bot + EPS;               // between the outermost aisles: a drive passes through it
    const facesEdgeAisle = near(b.y + b.depth, top) || near(b.y, bot);        // the outer row the loop turns in front of
    const slots = [];
    for (const [i, z] of zones.entries()) {
      if (z.kind === "pad") { slots.push({ x0: z.x0, x1: z.x1, kind: "island", pad: true }); continue; }
      if (z.kind === "drive") {
        if (inner) { slots.push({ x0: z.x0, x1: z.x1, kind: "cross" }); continue; }
        if (z.end != null && facesEdgeAisle) { slots.push({ x0: z.x0, x1: z.x1, kind: "island", corner: true }); continue; }   // no stall in the turn
        const m = Math.max(1, Math.floor((z.x1 - z.x0) / pitch + 1e-6)), pw = (z.x1 - z.x0) / m;       // it faces the aisle straight across: stalls, sharing the width
        for (let j = 0; j < m; j++) slots.push({ x0: z.x0 + j * pw, x1: z.x0 + (j + 1) * pw, kind: "stall" });
        continue;
      }
      const planted = inner ? slotsIn(z.n, zones[i - 1]?.kind === "drive", zones[i + 1]?.kind === "drive") : new Set();
      for (let k = 0; k < z.n; k++) slots.push({ zone: z, kind: planted.has(k) ? "island" : "stall" });
    }
    if (!inner) plantOuter(slots);
    /* the leftover under one stall is shared by the stretch's islands, so no single island reads as two stalls deep; a stretch with none shares it among its stalls */
    for (const z of zones) {
      const mine = slots.filter((q) => q.zone === z), beds = mine.filter((q) => q.kind === "island").length;
      let at = z.x0;
      for (const q of mine) { q.x0 = at; at += pitch + (beds ? (q.kind === "island" ? extra / beds : 0) : extra / mine.length); q.x1 = at; delete q.zone; }
    }
    /* a piece of a split lot that was slid or shortened has no stall past its own ends; the lot's drives still pass there */
    if (b.ext) for (const q of slots) if (q.kind !== "cross" && (q.x0 < b.ext[0] - 0.5 || q.x1 > b.ext[1] + 0.5)) q.kind = "void";
    b.slots = slots; b.n = slots.length;
    b.islands = new Set(slots.flatMap((q, k) => (q.kind === "island" ? [k] : [])));
    b.cross = new Set(slots.flatMap((q, k) => (q.kind === "cross" || q.kind === "void" ? [k] : [])));
    count += slots.filter((q) => q.kind === "stall").length;
  });
  return {
    count, ends, groups: sizes, planted: !!isl || looped,
    islands: new Set(bands.flatMap((b) => [...b.islands])),
    crosses: zones.filter((z) => z.kind === "drive").map((z) => ({ x0: z.x0, x1: z.x1, y0: top, y1: bot, end: z.end })),
  };
}

/** one short line for the panel when the lot can't take what was picked (never a silent no-op); "" when it did. `L` = the lot's carStalls layout, `w` its length */
export function connectNote(s, L, w) {
  const spec = connectSpec(s);
  if (!spec || !L || (spec.ends === "none" && !spec.every)) return "";
  if (L.angle !== 90) return "Angled stalls can't be joined yet.";
  if (L.bands.length < 2) return "A single row has no aisles to join.";
  if (spec.ends !== "drive" || (L.connect && L.connect.ends === "drive")) return "";
  return L.aisles.length < 2 ? "One aisle: a back-out space at each end." : w <= SHORT_LOT_FT ? "Short lot: a back-out space at each end." : "Too tight for end drives: a back-out space.";
}
