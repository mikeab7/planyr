/* lib/lotShapeDrive.js — WHERE THE OUTER DRIVE OF A SHAPED CAR LOT RUNS along a side that is nearly parallel to its rows (owner, 2026-12-29).
 *
 * Michael, on a corner pulled a little off square: "this shouldn't really happen … this is ridiculous", and of the drive that swung outside a planted row: "expanding
 * the road". A slanted side used to be treated as a street: one more drive was laid along it, right behind the outer aisle, and whatever that drive touched was planted.
 * On a side that runs along the rows the outer aisle already IS that drive. So here the drive keeps to the places a drive can stand among the rows:
 *   • an aisle, in its own place ("aisle"), with the row outside it (when the lot has one) keeping every stall that still fits inside the outline; or
 *   • against the back of the row that is left, once the row outside it no longer fits ("back"), so the loop goes on without a planted strip in the middle of the lot.
 * It moves from one to the next on a ramp, and the ground beyond it is outside the lot (lawn), even inside the drawn outline.
 *
 * Several ways of doing that are offered; lib/parkingRoadTrim.js lays each one out and keeps the one with the most stalls, plain "follow the edge" among them. That is
 * also what makes a small drag a small change: the best of several answers never drops further than the gentlest of them.
 * Steep sides (across the rows) are not this file's: there the drive follows the edge and the rows stop at it. Pure. Tests: test/lotShapeDrive.test.js. */

export const ALONG_SLOPE = 0.35;       // a side at less than this rise over run runs along the rows
export const RAMP_SLOPE = 0.7;         // how fast the drive moves from one place to the next
const MEET_FT = 250, CLOSE_FT = 8, BRIEF_FT = 50;
const STEP = 2, MIN_SIDE_FT = 40, EPS = 0.05;

/** the outermost open ground on one side of the lot at each x: [{ x, y }] with `y` null where the column is closed. `up` = true for the y = 0 side. */
function edgeOf(rings, w, up) {
  const out = [], n = Math.max(2, Math.round(w / STEP));
  for (let i = 0; i <= n; i++) {
    const x = Math.min(Math.max((w * i) / n, 0.02), w - 0.02);
    let y = null;
    for (const r of rings) for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
      const a = r[k], b = r[j];
      if ((a.x > x) === (b.x > x)) continue;
      const v = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      if (y == null || (up ? v < y : v > y)) y = v;
    }
    out.push({ x: (w * i) / n, y });
  }
  return out;
}

/** the places a drive can stand, outermost first, seen from the y = h side: { at: the drive's outer edge, kind, need: how far out the open ground must reach, row } */
function standsOf(lay, h, up) {
  const m = (y) => (up ? h - y : y), A = lay.aisleW, out = [];
  const aisles = lay.aisles.map((a) => (up ? { y0: m(a.y1), y1: m(a.y0) } : a)).sort((p, q) => p.y0 - q.y0);
  const bands = new Map();
  for (const c of lay.cells) if (!bands.has(c.band)) bands.set(c.band, up ? { y0: m(c.y1), y1: m(c.y0), band: c.band } : { y0: c.y0, y1: c.y1, band: c.band });
  const near = (a, b) => Math.abs(a - b) < 0.01;
  for (const a of aisles) {
    const at = Math.min(a.y1, a.y0 + A), list = [...bands.values()], row = list.find((b) => near(b.y0, a.y1));
    out.push({ at, need: at, kind: "aisle", row: row ? row.band : null });
    if (row && list.some((b) => near(b.y0, row.y1))) out.push({ at: row.y1 + A, need: row.y1 + A, kind: "back", row: null });
  }
  return out.sort((p, q) => q.at - p.at);
}

/** where the drive's outer edge goes once its side turns away from the rows: straight on until it meets the slant, or, where the ground opens up instead, out to it on a ramp */
function runOn(e, i, dir, from, w) {
  const at = (k) => e[k] && e[k].y;
  let k = i + dir;
  if (!e[k]) return [{ x: dir < 0 ? -4000 : w + 4000, y: from.y }];
  let meets = false;
  for (let j = k; e[j] && Math.abs(e[j].x - from.x) < MEET_FT; j += dir) if (at(j) == null || at(j) <= from.y + EPS) { meets = true; break; }
  if (meets) return [{ x: dir < 0 ? -4000 : w + 4000, y: from.y }];
  const out = [];
  for (; e[k] && at(k) != null; k += dir) { const y = from.y + RAMP_SLOPE * Math.abs(e[k].x - from.x); if (y >= at(k)) { out.push({ x: e[k].x, y: at(k) + 0.01 }); break; } out.push({ x: e[k].x, y }); }
  return out;
}

/** a place held for only a few feet is not worth moving the drive for: it stays where it was, and follows the edge where the ground is short */
function steady(place, run) {
  for (let i = 0; i < place.length;) {
    let j = i;
    while (j + 1 < place.length && place[j + 1] === place[i]) j++;
    const L = place[i - 1], R = place[j + 1], next = !L ? R : !R ? L : L.at > R.at ? L : R;
    if (run[j].x - run[i].x < BRIEF_FT && next && place[i] && next.at > place[i].at) for (let k = i; k <= j; k++) place[k] = next;
    i = j + 1;
  }
}

/** Every way the outer drive could run along the lot's two long sides → [{ sides: [{ closed: [ring], row: [band], drive }] }]; `closed` = the ground beyond the drive (own feet),
 *  `rows` = the rows whose fitting stalls stay although they lie beyond it, `shifts` = how often it moves over. An empty list: no side of this lot runs along its rows. */
export function sideDrives({ lay, w, h, openRings, sides }) {
  const per = [];
  for (const up of [true, false]) {
    if (!sides[up ? "top" : "bottom"]) continue;
    const stands = standsOf(lay, h, up), m = (y) => (up ? h - y : y);
    if (!stands.length) continue;
    const e = edgeOf(openRings, w, up).map((q) => ({ x: q.x, y: q.y == null ? null : m(q.y) }));
    // the stretches of this side that run along the rows
    const runs = [];
    for (let i = 0, cur = null; i + 1 < e.length; i++) {
      const p = e[i], q = e[i + 1], ok = p.y != null && q.y != null && Math.abs(q.y - p.y) <= ALONG_SLOPE * (q.x - p.x) + 0.02;
      if (!ok) { cur = null; continue; }
      if (!cur) { cur = [p]; cur.i = i; runs.push(cur); }
      cur.push(q);
    }
    const mine = runs.filter((r) => r[r.length - 1].x - r[0].x >= MIN_SIDE_FT);
    if (!mine.length) continue;
    const ways = [];
    const lay1 = (allow) => {
      const closed = [], rows = new Set(); let shifts = 0;
      for (const run of mine) {
        const place = run.map((p) => stands.find((s) => s.need <= p.y + EPS && allow(s, p)) || null);
        if (!place.some(Boolean)) continue;
        steady(place, run);
        place.forEach((s, i) => { if (i && s !== place[i - 1]) shifts++; });
        const step = run.map((p, i) => (place[i] ? place[i].at : p.y));
        // each place is reached on a ramp that starts inside the ground of the deeper one, so the drive never leaves the lot on its way
        const y = [...step];
        for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] + RAMP_SLOPE * (run[i].x - run[i - 1].x));
        for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + RAMP_SLOPE * (run[i + 1].x - run[i].x));
        const line = run.map((p, i) => ({ x: p.x, y: y[i] })).filter((p, i, a) => i === 0 || i === a.length - 1 || Math.abs((p.y - a[i - 1].y) / (p.x - a[i - 1].x || 1) - (a[i + 1].y - p.y) / (a[i + 1].x - p.x || 1)) > 1e-6);
        const far = h + 4000, before = runOn(e, run.i, -1, line[0], w), after = runOn(e, run.i + run.length - 1, 1, line[line.length - 1], w);
        const all = [...before.reverse(), ...line, ...after];
        closed.push([...all, { x: all[all.length - 1].x, y: far }, { x: all[0].x, y: far }].map((p) => ({ x: p.x, y: m(p.y) })));
        place.forEach((s) => { if (s && s.row != null) rows.add(s.row); });
      }
      return closed.length ? { closed, rows: [...rows], shifts } : null;
    };
    const lows = new Set(mine.flatMap((r) => [Math.min(...r.map((p) => p.y))]));
    ways.push(lay1(() => true), lay1((s) => s.kind === "aisle"), lay1((s, p) => s.at > p.y - CLOSE_FT));   // the last one follows the edge where no place is close
    for (const low of lows) for (const s of stands.filter((q) => q.kind === "aisle" && q.need <= low + EPS).slice(0, 1)) ways.push(lay1((q) => q === s));
    const seen = new Set();
    per.push([null, ...ways.filter((q) => q && !seen.has(JSON.stringify(q)) && seen.add(JSON.stringify(q)))]);
  }
  if (!per.length) return [];
  return per.reduce((all, ways) => all.flatMap((a) => ways.map((b) => (b ? [...a, b] : a))), [[]]).filter((a) => a.length);
}
