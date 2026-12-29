/* NEW-1 (2026-11-24, owner: "curve off and trace the road … a proper design") — lib/parkingRoadTrim.js: a road that CUTS a car or trailer field trims it to
 * the road. Runs the real pipeline (roadNetSteps via netOf, and siteMetrics), never a hand-copied solver. The adjacent cases the owner asked for are here:
 * straight and curved roads, either side and the end, rotation, moving the road / field (the trim recomputes), the right-of-way, trailers, the count, the area. */
import { describe, it, expect } from "vitest";
import { makeField, SETTINGS, netOf, fieldWorld } from "./helpers/driveMatrix.js";
import { roadTrimOf, stallFieldLayout, rowRingOf, clipSegmentToRings, parkSetbackFor, ownParkSetback, withParkSetback, END_ISLAND_SHARE, PARK_SETBACK_DEFAULT_FT, PARK_SETBACK_MAX_FT, TRIM_TOUCH_FRACTION, MIN_RUN_CAR, DRIVE_CLEAR_FT } from "../src/workspaces/site-planner/lib/parkingRoadTrim.js";
import { siteMetrics } from "../src/workspaces/site-planner/lib/siteMetrics.js";
import { roadStripRing } from "../src/workspaces/site-planner/lib/siteGeometry.js";
import { splitPiecesOf } from "../src/workspaces/site-planner/lib/parkStack.js";
import ClipperLib from "clipper-lib";

/** a centerline road through local points of field `f` (a polyline; `curve(t)` sampled densely reads as a curve) */
function roadThrough(f, localPts, o = {}) {
  const W = fieldWorld(f);
  const pts = localPts.map((p) => W(p.x, p.y));
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  const r = { id: o.id || "R", type: "road", z: 1, pts, vtx: pts.map(() => ({})), travelW: o.travelW ?? 26, curb: 0.5, roadClass: "aisle",
    cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), rot: 0 };
  if (o.row) r.xsection = { rowDesignFt: o.row };
  if (o.parkSetbackFt != null) r.parkSetbackFt = o.parkSetbackFt;
  return r;
}
const sample = (fn, x0, x1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / n; return { x, y: fn(x) }; });
const bend = (x) => (x < 230 ? -40 : -40 + ((x - 230) / 240) ** 2 * 90);   // runs along the top face, then curves down into the far end
const FIELD = { w: 470, h: 120, cx: 235, cy: 60 };                        // two modules: aisles at local y 18..42 and 78..102

const SC = 100;
const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
function overlapArea(cellRing, rings) {
  const c = new ClipperLib.Clipper();
  c.AddPath(toPath(cellRing), ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(rings.map(toPath), ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.reduce((s, p) => s + Math.abs(ClipperLib.Clipper.Area(p)), 0) / (SC * SC);
}
const keptCells = (f, trim) => { const gone = new Set(trim.removed.map((r) => `${r.band}:${r.k}`)); return stallFieldLayout(f, SETTINGS).cells.filter((c) => !gone.has(`${c.band}:${c.k}`)); };
const cellRing = (c) => [{ x: c.x0, y: c.y0 }, { x: c.x1, y: c.y0 }, { x: c.x1, y: c.y1 }, { x: c.x0, y: c.y1 }];
const outers = (rings) => (rings || []).filter((r) => ClipperLib.Clipper.Orientation(toPath(r)));
function clip(type, a, b) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(a.map(toPath), ClipperLib.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b.map(toPath), ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.map((p) => p.map((q) => ({ x: q.X / SC, y: q.Y / SC })));
}
const union = (rings) => clip(ClipperLib.ClipType.ctUnion, rings, []);
const difference = (a, b) => clip(ClipperLib.ClipType.ctDifference, a, b);
const areaOf = (rings) => rings.reduce((s, r) => s + ClipperLib.Clipper.Area(toPath(r)), 0) / (SC * SC);
const inRings = (p, rings) => { let i = false; for (const r of rings) for (let a = 0, b = r.length - 1; a < r.length; b = a++) if ((r[a].y > p.y) !== (r[b].y > p.y) && p.x < ((r[b].x - r[a].x) * (p.y - r[a].y)) / (r[b].y - r[a].y) + r[a].x) i = !i; return i; };

describe("a road that only SKIMS a field", () => {
  it("with the keep-back at 0: a road lapping a foot over the outer row leaves the field exactly as it was (no trim, no clip, the full count)", async () => {
    const st0 = { ...SETTINGS, parkSetbackFt: 0 };
    const f = makeField(FIELD), r = roadThrough(f, [{ x: -80, y: -13.5 + 1 }, { x: 560, y: -13.5 + 1 }]);
    const { net } = await netOf([f, r], st0);
    expect(net.parkTrims.has("F")).toBe(false);
    expect(siteMetrics([f, r], [], [], st0).stalls).toBe(stallFieldLayout(f, st0).count);
  });
  it("with the default keep-back the same road plants the row it laps (no car overhangs the road)", async () => {
    const f = makeField(FIELD), r = roadThrough(f, [{ x: -80, y: -13.5 + 1 }, { x: 560, y: -13.5 + 1 }]);
    const { net } = await netOf([f, r]);
    expect(net.parkTrims.get("F").removed.every((c) => c.band === 0)).toBe(true);
  });
});

describe("a curve that cuts one end — every rotation", () => {
  for (const rot of [0, 90, 23, 200]) {
    it(`rot ${rot}: whole stalls only, all reachable, one drive along the road, and the drawing, the count and the Yield agree`, async () => {
      const f = makeField({ ...FIELD, rot }), r = roadThrough(f, sample(bend, -80, 560));
      const { net } = await netOf([f, r]);
      const trim = net.parkTrims.get("F"), clip = net.stallClips.get("F");
      expect(trim).toBeTruthy();
      expect(clip.count).toBe(clip.base - clip.removed.length);
      expect(trim.crosses).toEqual([]);                                      // the square connecting aisle is retired (owner 2026-12-21, option B)
      expect(outers(trim.drives).length).toBe(1);
      // no kept stall sits under the road's pavement by more than the touch tolerance (field-local frame)
      const F = fieldWorld(f), c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
      const toLocal = (p) => { const dx = p.x - f.cx, dy = p.y - f.cy; return { x: c * dx + s * dy + f.w / 2, y: -s * dx + c * dy + f.h / 2 }; };
      void F;
      const strip = roadStripRing(r, SETTINGS).map(toLocal);
      for (const k of keptCells(f, trim)) expect(overlapArea(cellRing(k), [strip]) / ((k.x1 - k.x0) * (k.y1 - k.y0))).toBeLessThanOrEqual(TRIM_TOUCH_FRACTION + 1e-9);
      // every kept stall facing an aisle has paved aisle across its whole width in front of it
      const lay = stallFieldLayout(f, SETTINGS);
      for (const k of keptCells(f, trim)) {
        const a = lay.aisles.find((q) => Math.abs(q.y0 - k.y1) < 0.01 || Math.abs(q.y1 - k.y0) < 0.01);
        if (!a) continue;
        const yc = (a.y0 + a.y1) / 2;
        for (const x of [k.x0 + 0.5, (k.x0 + k.x1) / 2, k.x1 - 0.5]) expect(inRings({ x, y: yc }, trim.paved), `stall ${k.band}:${k.k} faces paved aisle at ${x}`).toBe(true);
      }
      // Yield = drawn count; paved area is less than the rect (the islands are landscape, the part under the road is the road's)
      const m = siteMetrics([f, r], [], [], SETTINGS);
      expect(m.stalls).toBe(clip.count);
      expect(m.trimmedCounts.get("F")).toBe(clip.count);
      expect(trim.pavedArea).toBeLessThan(f.w * f.h);
    });
  }
  it("the same layout at every rotation (the trim is computed in the field's own frame)", async () => {
    const counts = [];
    for (const rot of [0, 90, 23, 200]) { const f = makeField({ ...FIELD, rot }); const { net } = await netOf([f, roadThrough(f, sample(bend, -80, 560))]); counts.push(net.stallClips.get("F").count); }
    expect(new Set(counts).size).toBe(1);
  });
});

describe("no orphan stalls: a row the trim breaks keeps only runs of a few stalls or more", () => {
  it("curve and diagonal: every kept run in a broken band is at least MIN_RUN_CAR long", async () => {
    for (const fn of [bend, (x) => -30 + (x - 300) * 0.6]) {
      const f = makeField(FIELD), { net } = await netOf([f, roadThrough(f, sample(fn, -80, 560))]);
      const trim = net.parkTrims.get("F"), lay = stallFieldLayout(f, SETTINGS);
      const gone = new Set(trim.removed.map((q) => `${q.band}:${q.k}`));
      const bands = [...new Set(lay.cells.map((c) => c.band))];
      for (const b of bands) {
        const ks = lay.cells.filter((c) => c.band === b).map((c) => !gone.has(`${b}:${c.k}`));
        if (ks.every(Boolean)) continue;
        let run = 0;
        for (const kept of [...ks, false]) { if (kept) run++; else { if (run) expect(run, `band ${b}`).toBeGreaterThanOrEqual(MIN_RUN_CAR); run = 0; } }
      }
    }
  });
});

describe("the drive along the road (owner 2026-12-21: \"It should be B\")", () => {
  const A = SETTINGS.aisle;
  it("every drive aisle runs into the drive, no kept stall sits on it, and there is no bare pavement (only stalls, aisles and the drive are paved)", async () => {
    for (const fn of [bend, (x) => -30 + (x - 300) * 0.6]) {
      const f = makeField(FIELD), { net } = await netOf([f, roadThrough(f, sample(fn, -80, 560))]);
      const trim = net.parkTrims.get("F"), lay = stallFieldLayout(f, SETTINGS), kept = keptCells(f, trim);
      expect(outers(trim.drives).length).toBe(1);
      for (const k of kept) expect(overlapArea(cellRing(k), trim.drives) / ((k.x1 - k.x0) * (k.y1 - k.y0)), `stall ${k.band}:${k.k} on the drive`).toBeLessThanOrEqual(TRIM_TOUCH_FRACTION + 1e-9);
      // each aisle's paved centre line reaches the drive from the open (left) end
      for (const a of lay.aisles) {
        const yc = (a.y0 + a.y1) / 2;
        let x = 1;
        while (x < f.w && inRings({ x, y: yc }, trim.paved) && !inRings({ x, y: yc }, trim.drives)) x += 1;
        expect(inRings({ x, y: yc }, trim.drives), `aisle at ${yc} reaches the drive`).toBe(true);
      }
      // no empty pavement wedge: the paved area is the stalls + aisles + drive, give or take the rounded island noses
      const used = union([...kept.map(cellRing), ...lay.aisles.map((a) => [{ x: 0, y: a.y0 }, { x: f.w, y: a.y0 }, { x: f.w, y: a.y1 }, { x: 0, y: a.y1 }]), ...trim.drives]);
      const bare = areaOf(difference(trim.paved, used));
      expect(bare, "bare pavement").toBeLessThan(0.01 * trim.pavedArea);
      // the leftover corners are planted islands
      expect(trim.islands.length).toBeGreaterThan(0);
    }
  });
  it("an aisle's dashed line STOPS at the drive's near edge and never enters the collector drive (owner 2026-12-21), and no kept stall reaches into the drive", async () => {
    const crossesInside = (a, b, c, d) => { const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x); if (Math.abs(den) < 1e-12) return false;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den, u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den; return t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99; };
    const cases = [[bend, 0], [(x) => -30 + (x - 300) * 0.6, 0], [(x) => -30 + (x - 300) * 0.6, 23], [(x) => 150 - (x - 150) * 0.6, 0], [(x) => -30 + (x - 300) * 1.2, 90], [bend, 200]];
    for (const [fn, rot] of cases) {
      const f = makeField({ ...FIELD, rot }), { net } = await netOf([f, roadThrough(f, sample(fn, -80, 560))]);
      const trim = net.parkTrims.get("F"), lay = stallFieldLayout(f, SETTINGS);
      const ycs = lay.aisles.map((a) => (a.y0 + a.y1) / 2);
      const isAisle = ([a, b]) => Math.abs(a.y - b.y) < 1e-6 && ycs.some((y) => Math.abs(y - a.y) < 1e-6);
      const aisleLines = trim.lines.filter(isAisle), driveLines = trim.lines.filter((l) => !isAisle(l));
      expect(aisleLines.length, `rot ${rot}: aisle lines`).toBeGreaterThan(0);
      expect(driveLines.length, `rot ${rot}: drive line`).toBeGreaterThan(0);
      // where the drive TURNS INTO an aisle (owner 2026-12-22, the loop: "the striping should join"), that aisle's line runs on to the drive's centre line
      // and ends exactly on one of its ends: one road, one corner
      const driveEnds = driveLines.flat();
      const joins = (e) => driveEnds.some((q) => Math.hypot(q.x - e.x, q.y - e.y) < 0.05);
      let joined = 0;
      for (const [a, b] of aisleLines) {
        for (const [c, d] of driveLines) expect(crossesInside(a, b, c, d), `rot ${rot}: aisle line at y ${a.y.toFixed(1)} crosses the drive line`).toBe(false);
        if (joins(a) || joins(b)) { joined++; continue; }
        // no part of the line runs inside the drive
        for (let t = 0.05; t < 1; t += 0.1) expect(inRings({ x: a.x + (b.x - a.x) * t, y: a.y }, trim.drives), `rot ${rot}: aisle line at y ${a.y.toFixed(1)} runs into the drive`).toBe(false);
        // each end is at the field's open end, at an island, or ON the drive's near edge (not short of it either)
        for (const e of [a, b]) {
          const atEdge = e.x < 0.5 || e.x > f.w - 0.5;
          const out = e === a ? -0.5 : 0.5;
          const onDrive = inRings({ x: e.x + out, y: e.y }, trim.drives);
          const onIsland = !inRings({ x: e.x + (e === a ? -0.5 : 0.5), y: e.y }, trim.paved);   // a run that ends at a planted island, not at the drive
          expect(atEdge || onDrive || onIsland, `rot ${rot}: aisle line end (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) stops in mid-pavement`).toBe(true);
        }
      }
      expect(joined, `rot ${rot}: the drive's line joins the aisle it turns into`).toBeGreaterThan(0);
      // a stall whose striping would run into the drive is not a stall (owner 2026-12-21: "2 of the last parking spots shouldn't be parking spots")
      for (const k of keptCells(f, trim)) expect(overlapArea(cellRing(k), trim.drives), `rot ${rot}: stall ${k.band}:${k.k} reaches into the drive`).toBeLessThanOrEqual(0.01);
    }
  });
  it("a row never ends in a stall against the loop drive: its last stall is planted and joins the corner beside it, and nothing else that fits a stall is planted (owner 2026-12-22, PII Walmart: \"against the loop road, there should just always be islands instead of parking spots\"; this replaces the same night's keep-every-stall rule)", async () => {
    const slopes = [bend, (x) => -30 + (x - 300) * 0.6, (x) => 150 - (x - 150) * 0.6, (x) => -30 + (x - 300) * 1.2];
    let ends = 0;
    for (const fn of slopes) for (const rot of [0, 23, 90]) for (const cfg of [undefined, { islands: { kind: "spacing", value: 8, ends: true } }, { islands: { kind: "perRow", value: 3, ends: true } }, { islands: { kind: "percent", value: 5, ends: false } }]) {
      const f = makeField({ ...FIELD, rot, cfg }), { net } = await netOf([f, roadThrough(f, sample(fn, -80, 560))]);
      const trim = net.parkTrims.get("F"); if (!trim?.drives?.length) continue;
      const tag = `rot ${rot} islands ${cfg ? cfg.islands.kind : "off"}`;
      const lay = stallFieldLayout(f, SETTINGS), gone = new Set(trim.removed.map((q) => `${q.band}:${q.k}`));
      const at = new Map(lay.cells.map((c) => [`${c.band}:${c.k}`, c]));
      const onDrive = (c) => !!c && overlapArea(cellRing(c), trim.drives) > 0.01;
      const restored = new Set(trim.restored || []);
      const isKept = (c) => !!c && (c.island ? restored.has(`${c.band}:${c.k}`) : !gone.has(`${c.band}:${c.k}`));
      for (const c of lay.cells) {
        if (!isKept(c)) continue;
        expect(overlapArea(cellRing(c), trim.drives), `${tag}: stall ${c.band}:${c.k} reaches into the drive`).toBeLessThanOrEqual(0.01);
        for (const d of [-1, 1]) {
          if (!onDrive(at.get(`${c.band}:${c.k + d}`))) continue;
          // the row ends in an island: at least END_ISLAND_SHARE of a stall of planting stands between it and the drive (owner 2026-12-29: one island, not two stalls' worth)
          const e = d > 0 ? c.x1 : c.x0, bed = { x0: Math.min(e, e + d * END_ISLAND_SHARE * lay.pitch - 0.05 * d), x1: Math.max(e, e + d * END_ISLAND_SHARE * lay.pitch), y0: c.y0, y1: c.y1 };
          expect(overlapArea(cellRing(bed), trim.drives), `${tag}: stall ${c.band}:${c.k} ends its row against the drive`).toBeLessThanOrEqual(0.05);
        }
      }
      const roadPts = sample(fn, -80, 560, 2000);
      const clearOfRoad = (c) => roadPts.every((q) => Math.hypot(Math.max(c.x0 - q.x, 0, q.x - c.x1), Math.max(c.y0 - q.y, 0, q.y - c.y1)) > 13.5 + PARK_SETBACK_DEFAULT_FT + 0.5);
      for (const c of lay.cells) {
        if (c.island || !gone.has(`${c.band}:${c.k}`) || !clearOfRoad(c) || onDrive(c)) continue;
        // a planted whole stall clear of the road is at a row's end (a drive-touching cell within the next few slots of its row), never one lost mid-row
        const nearEnd = [1, 2, 3].some((j) => onDrive(at.get(`${c.band}:${c.k - j}`)) || onDrive(at.get(`${c.band}:${c.k + j}`)));
        // …or a stall whose back-out (the aisle across its mouth) runs into the road's keep-out ("a truck backing up into it … would overhang into the street")
        const mouth = lay.aisles.filter((a) => Math.abs(a.y0 - c.y1) < 0.01 || Math.abs(a.y1 - c.y0) < 0.01).map((a) => ({ x0: c.x0, x1: c.x1, y0: a.y0, y1: a.y1 }));
        const backOut = !mouth.length || mouth.some((m) => !clearOfRoad(m));
        // …or a stall with no paved aisle across its mouth (stranded beyond the drive: nothing drives up to it)
        const stranded = mouth.every((m) => overlapArea(cellRing(m), trim.paved) < 0.5 * (m.x1 - m.x0) * (m.y1 - m.y0));
        if (stranded) continue;
const turnAt = (n) => n && !clearOfRoad(n), swing = mouth.some((m) => overlapArea(cellRing({ ...m, x0: m.x0 - MIN_RUN_CAR * lay.pitch, x1: m.x1 + MIN_RUN_CAR * lay.pitch }), trim.drives) > 0.01);
        if (swing && [1, 2, 3].some((j) => turnAt(at.get(`${c.band}:${c.k - j}`)) || turnAt(at.get(`${c.band}:${c.k + j}`)))) continue;   // the corner stall of an outer row, where the loop turns in front of it (and a stub it leaves)
        if (trim.islandTrees.some((t) => t.x0 === c.x0 && t.y0 === c.y0) && !nearEnd) continue;   // one of the person's islands, spread evenly over the row that is left
        expect(nearEnd || backOut, `${tag}: stall ${c.band}:${c.k} was planted away from any row end`).toBe(true);
        if (nearEnd) ends++;
      }
    }
    expect(ends).toBeGreaterThan(0);
  });
  it("the row-end islands count toward the lot's island setting: a column of the person's islands goes back to stalls only when every row still meets it, and the count says so", async () => {
    const fn = (x) => -30 + (x - 300) * 0.6;
    let any = 0;
    for (const rot of [0, 23]) for (const islands of [{ kind: "percent", value: 2, ends: false }, { kind: "perRow", value: 2, ends: false }, { kind: "spacing", value: 12, ends: true }]) {
      const f = makeField({ ...FIELD, rot, cfg: { islands } }), road = roadThrough(f, sample(fn, -80, 560));
      const { net } = await netOf([f, road]);
      const trim = net.parkTrims.get("F"), clip = net.stallClips.get("F");
      const lay = stallFieldLayout(f, SETTINGS);
      const restored = trim.restored || [];
      any += restored.length;
      const removed = new Set(trim.removed.map((q) => `${q.band}:${q.k}`));
      expect(clip.count, `${islands.kind} rot ${rot}`).toBe(lay.count - removed.size + restored.length);
      for (const k of restored) expect(lay.cells.find((c) => `${c.band}:${c.k}` === k).island, "the person's islands never move: only one of theirs goes back").toBe(true);
    }
    expect(any, "some setting gave a column back").toBeGreaterThan(0);
  });
  it("the drive runs from the outermost aisle on one side to the outermost aisle on the other and turns into each (owner 2026-12-22, the loop): it never runs off the field into a dead end", async () => {
    const steep = (x) => -30 + (x - 300) * 1.2;                           // crosses the field from its top face to its bottom face
    const f = makeField(FIELD), { net } = await netOf([f, roadThrough(f, sample(steep, 150, 560))]);
    const lay = stallFieldLayout(f, SETTINGS);
    const ys = net.parkTrims.get("F").drives.flat().map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(Math.min(...lay.aisles.map((a) => a.y0)), 1);
    expect(Math.max(...ys)).toBeCloseTo(Math.max(...lay.aisles.map((a) => a.y1)), 1);
  });
  it("the loop's turns are soft (owner 2026-12-22, \"hard ass angles … soften those. A little bit.\"): no dashed line and no paving edge along the drive turns sharply, and no stall is lost to it", async () => {
    const ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)))));
    const cases = [[(x) => -30 + (x - 300) * 0.6, { w: 470, h: 120, cx: 235, cy: 60 }], [(x) => 330 + (x - 300) * -1.1, { w: 470, h: 240, cx: 235, cy: 120 }], [(x) => -30 + (x - 300) * 1.2, { w: 470, h: 120, cx: 235, cy: 60 }]];
    for (const [fn, dims] of cases) for (const rot of [0, 23]) {
      const f = makeField({ ...dims, rot }), { net } = await netOf([f, roadThrough(f, sample(fn, -80, 560))]);
      const trim = net.parkTrims.get("F");
      // dashed lines: wherever two lines meet end to end, they continue within a few degrees (the turn is spread along a curve)
      const L = trim.lines;
      let joins = 0;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) for (const ei of [0, 1]) for (const ej of [0, 1]) {
        const v = L[i][ei];
        if (Math.hypot(v.x - L[j][ej].x, v.y - L[j][ej].y) > 0.05) continue;
        const o1 = L[i][1 - ei], o2 = L[j][1 - ej];
        joins++;
        expect(ang({ x: v.x - o1.x, y: v.y - o1.y }, { x: o2.x - v.x, y: o2.y - v.y }), `rot ${rot}: a hard turn in the dashed line at (${v.x.toFixed(1)}, ${v.y.toFixed(1)})`).toBeLessThan((10 * Math.PI) / 180);
      }
      expect(joins, `rot ${rot}: the loop's lines join`).toBeGreaterThan(0);
      // paving: every corner of the pavement where the drive meets an edge turns softly too
      for (const r of trim.paved.filter((q) => ClipperLib.Clipper.Orientation(toPath(q)))) {
        for (let i = 0; i < r.length; i++) {
          const pv = r[(i - 1 + r.length) % r.length], v = r[i], nv = r[(i + 1) % r.length];
          const u1 = { x: v.x - pv.x, y: v.y - pv.y }, u2 = { x: nv.x - v.x, y: nv.y - v.y };
          const t = ang(u1, u2), cross = u1.x * u2.y - u1.y * u2.x;
          if (t < (15 * Math.PI) / 180 || cross <= 0 || Math.hypot(u1.x, u1.y) < 2 || Math.hypot(u2.x, u2.y) < 2) continue;   // a visible corner: both legs at least 2 ft
          const bis = { x: u2.x / Math.hypot(u2.x, u2.y) - u1.x / Math.hypot(u1.x, u1.y), y: u2.y / Math.hypot(u2.x, u2.y) - u1.y / Math.hypot(u1.x, u1.y) }, bl = Math.hypot(bis.x, bis.y) || 1;
          expect(inRings({ x: v.x + (bis.x / bl) * 2, y: v.y + (bis.y / bl) * 2 }, trim.drives), `rot ${rot}: a hard paving corner on the drive at (${v.x.toFixed(1)}, ${v.y.toFixed(1)})`).toBe(false);
        }
      }
    }
  });
  it("where the drive reaches an END of the field it turns along that end as a cross aisle through to the last aisle, toward the stalls, and the lines meet at both corners", async () => {
    const f = makeField({ w: 470, h: 240, cx: 235, cy: 120 });          // four aisles
    const { net } = await netOf([f, roadThrough(f, sample((x) => 330 + (x - 300) * -1.1, 150, 560))]);   // enters the far end, leaves through the bottom side
    const trim = net.parkTrims.get("F"), lay = stallFieldLayout(f, SETTINGS);
    expect(trim).toBeTruthy();
    const xs = trim.drives.flat().map((p) => p.x), ys = trim.drives.flat().map((p) => p.y);
    expect(Math.max(...xs)).toBeCloseTo(f.w, 1);
    expect(Math.min(...ys)).toBeCloseTo(Math.min(...lay.aisles.map((a) => a.y0)), 1);   // the cross aisle reaches the last aisle on the stall side
    // every aisle connects: its centre line meets the drive or the cross aisle
    const ycs = lay.aisles.map((a) => (a.y0 + a.y1) / 2);
    for (const yc of ycs) {
      let x = 1;
      while (x < f.w && inRings({ x, y: yc }, trim.paved) && !inRings({ x, y: yc }, trim.drives)) x += 1;
      expect(inRings({ x, y: yc }, trim.drives), `aisle at ${yc} reaches the drive / cross aisle`).toBe(true);
    }
    // the cross aisle's line starts ON the drive's line and ends ON the last aisle's line
    const vertical = trim.lines.filter(([a, b]) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) > 1);
    expect(vertical.length).toBe(1);
    const ends = trim.lines.filter((l) => l !== vertical[0]).flat();
    for (const e of vertical[0]) expect(ends.some((q) => Math.hypot(q.x - e.x, q.y - e.y) < 0.05), `cross-aisle line end (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) meets another line`).toBe(true);
  });
  it("its width is one drive aisle", async () => {
    const f = makeField(FIELD), r = roadThrough(f, [{ x: 300, y: -120 }, { x: 300, y: 240 }]), { net } = await netOf([f, r]);
    const d = outers(net.parkTrims.get("F").drives);
    const xs = d[0].map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(A, 0);
  });
  it("a road straight through the middle keeps both halves, each with its own drive alongside the road", async () => {
    const f = makeField(FIELD), { net } = await netOf([f, roadThrough(f, [{ x: 240, y: -120 }, { x: 240, y: 240 }])]);
    const trim = net.parkTrims.get("F"), d = outers(trim.drives);
    expect(d.length).toBe(2);
    const mid = d.map((r) => r.reduce((s, p) => s + p.x, 0) / r.length).sort((a, b) => a - b);
    expect(mid[0] < 240 && mid[1] > 240).toBe(true);
    const kept = keptCells(f, trim);
    expect(kept.some((c) => c.x1 < 200) && kept.some((c) => c.x0 > 280)).toBe(true);
  });
  it("the road at the other end gives the mirror image: the same count", async () => {
    const n = stallFieldLayout(makeField(FIELD), SETTINGS).cells.filter((c) => c.band === 0).length * SETTINGS.stallW;   // mirror about the stall grid, not the rect
    const fn = (x) => -30 + (x - 300) * 0.6, mirror = (x) => fn(n - x);
    const f1 = makeField(FIELD), f2 = makeField(FIELD);
    const a = await netOf([f1, roadThrough(f1, sample(fn, -80, 560))]), b = await netOf([f2, roadThrough(f2, sample(mirror, -90, 550))]);
    expect(b.net.stallClips.get("F").count).toBe(a.net.stallClips.get("F").count);
    expect(outers(b.net.parkTrims.get("F").drives).length).toBe(1);
  });
  it("a single-aisle field gets no drive (there is nothing to connect)", async () => {
    const f = makeField({ w: 200, h: 60, cx: 100, cy: 30 }), { net } = await netOf([f, roadThrough(f, sample((x) => -30 + (x - 120) * 0.8, -80, 300))]);
    const trim = net.parkTrims.get("F");
    expect(trim.crosses).toEqual([]);
    expect(trim.drives || []).toEqual([]);
  });
  it("a scrap of stalls stranded across the road is dropped, not given a drive of its own", async () => {
    const f = makeField(FIELD), { net } = await netOf([f, roadThrough(f, sample((x) => -30 + (x - 300) * 0.6, -80, 560))]);
    const trim = net.parkTrims.get("F");
    expect(outers(trim.drives).length).toBe(1);
    expect(trim.lot.filter((r) => ClipperLib.Clipper.Orientation(toPath(r))).length).toBe(1);   // one piece of lot
  });
});

describe("moving the road or the field recomputes the trim (nothing is stored)", () => {
  it("road moved clear → the field is whole again; field moved back into it → trimmed again", async () => {
    const f = makeField(FIELD), r = roadThrough(f, sample(bend, -80, 560));
    expect((await netOf([f, r])).net.parkTrims.has("F")).toBe(true);
    const away = { ...r, pts: r.pts.map((p) => ({ x: p.x, y: p.y - 300 })) };
    expect((await netOf([f, away])).net.parkTrims.has("F")).toBe(false);
    const fMoved = { ...f, cy: f.cy - 300 };
    expect((await netOf([fMoved, away])).net.parkTrims.has("F")).toBe(true);
    expect(f.trim === undefined && f.removed === undefined).toBe(true);   // the element itself never carries the answer
  });
});

describe("the right-of-way", () => {
  it("a designated ROW keeps every kept stall out of the whole ROW band, and widening it re-trims", async () => {
    const f = makeField(FIELD);
    const base = roadThrough(f, sample(bend, -80, 560));
    const narrow = (await netOf([f, base])).net.stallClips.get("F").count;
    const withRow = roadThrough(f, sample(bend, -80, 560), { row: 70 });
    const { net } = await netOf([f, withRow]);
    const trim = net.parkTrims.get("F");
    expect(net.stallClips.get("F").count).toBeLessThan(narrow);
    const c = 1, s = 0; void c; void s;
    const toLocal = (p) => ({ x: p.x - f.cx + f.w / 2, y: p.y - f.cy + f.h / 2 });
    const row = rowRingOf(withRow, SETTINGS).map(toLocal);
    for (const k of keptCells(f, trim)) expect(overlapArea(cellRing(k), [row]) / ((k.x1 - k.x0) * (k.y1 - k.y0))).toBeLessThanOrEqual(TRIM_TOUCH_FRACTION + 1e-9);
    const wider = roadThrough(f, sample(bend, -80, 560), { row: 100 });
    expect((await netOf([f, wider])).net.stallClips.get("F").count).toBeLessThan(net.stallClips.get("F").count);
  });
  it("an invalid ROW (narrower than the road's own bands) is ignored, exactly as the canvas draws no ROW line for it", () => {
    const f = makeField(FIELD);
    const r = roadThrough(f, sample(bend, -80, 560));
    r.xsection = { bands: [{ type: "travel", w: 20 }, { type: "travel", w: 20 }], rowDesignFt: 20 };
    expect(rowRingOf(r, SETTINGS)).toBeNull();
  });
});

describe("trailer parking gets the same treatment", () => {
  it("a curve through the end of a trailer field drops the trailers it touches or cuts off, and the count follows", async () => {
    const tset = { ...SETTINGS, trailerW: 12, trailerL: 53, trailerAisle: 60 };
    const t = { id: "T", type: "trailer", z: 0, cx: 300, cy: 83, w: 600, h: 166, rot: 0 };
    const r = roadThrough(t, sample((x) => (x < 300 ? -40 : -40 + ((x - 300) / 300) ** 2 * 140), -80, 700));
    const { net } = await netOf([t, r], tset);
    const clip = net.stallClips.get("T"), lay = stallFieldLayout(t, tset);
    expect(net.parkTrims.has("T")).toBe(true);
    expect(clip.base).toBe(lay.count);
    expect(clip.count).toBeLessThan(lay.count);
    expect(siteMetrics([t, r], [], [], tset).trailers).toBe(clip.count);
  });
});

describe("parking keeps back from a road (owner: \"keep parking 5 feet off of roads … a plan-wide setting\")", () => {
  // the road runs ALONGSIDE the top face, its curb a little clear of the outer row
  const along = (f) => roadThrough(f, [{ x: -80, y: -16 }, { x: 560, y: -16 }]);
  it("one plan-wide number: default 5 ft, the plan's value wins, 0 is a real answer, junk falls back to the default; the road's class plays no part", () => {
    expect(PARK_SETBACK_DEFAULT_FT).toBe(5);
    expect(parkSetbackFor({ roadClass: "aisle" }, {})).toBe(5);
    expect(parkSetbackFor({ roadClass: "public" }, {})).toBe(5);
    expect(parkSetbackFor({}, { parkSetbackFt: 12 })).toBe(12);
    expect(parkSetbackFor({}, { parkSetbackFt: 0 })).toBe(0);
    expect(parkSetbackFor({}, { parkSetbackFt: -3 })).toBe(5);
    expect(parkSetbackFor({ parkSetbackFt: 40 }, { parkSetbackFt: 3 })).toBe(3);   // a stale per-road value from the 2026-11-24 build is ignored
  });
  it("a road alongside plants the outer row by default; set to 0 the field is whole again; the Yield follows the drawing", async () => {
    const f = makeField(FIELD), full = stallFieldLayout(f, SETTINGS).count;
    const st5 = { ...SETTINGS, parkSetbackFt: 5 }, st0 = { ...SETTINGS, parkSetbackFt: 0 };
    const five = await netOf([f, along(f)], st5);
    const trim = five.net.parkTrims.get("F");
    expect(trim).toBeTruthy();
    expect(five.net.stallClips.get("F").count).toBeLessThan(full);
    expect(trim.removed.every((c) => c.band === 0)).toBe(true);          // only the row facing the road
    const zero = await netOf([f, along(f)], st0);
    expect(zero.net.parkTrims.has("F")).toBe(false);
    expect(siteMetrics([f, along(f)], [], [], st5).stalls).toBe(five.net.stallClips.get("F").count);
  });
});

describe("a lot's own setback (owner 2026-12-22: \"I should be able to edit that more. And it should be like an input\")", () => {
  const along = (f, y = -16, id = "R", o = {}) => roadThrough(f, [{ x: -80, y }, { x: 560, y }], { id, ...o });
  const own = (f, ft, cfg = {}) => ({ ...f, cfg: { ...(f.cfg || {}), ...cfg, parkSetbackFt: ft } });
  const count = async (els, st = SETTINGS) => {
    const { net } = await netOf(els, st);
    const F = els.find((e) => e.id === "F"), clip = net.stallClips.get("F");
    const n = clip ? clip.count : stallFieldLayout(F, st).count, m = siteMetrics(els, [], [], st);
    expect(F.type === "trailer" ? m.trailers : m.stalls).toBe(n);           // the Yield counts what is drawn
    return n;
  };
  it("the lot's number wins over the plan's, 0 is a real answer, junk and absent follow the plan", () => {
    const st = { parkSetbackFt: 12 };
    expect(parkSetbackFor({ cfg: { parkSetbackFt: 20 } }, st)).toBe(20);
    expect(parkSetbackFor({ cfg: { parkSetbackFt: 0 } }, st)).toBe(0);
    for (const v of [undefined, null, "", "x", -4]) { expect(parkSetbackFor({ cfg: { parkSetbackFt: v } }, st)).toBe(12); expect(ownParkSetback({ cfg: { parkSetbackFt: v } })).toBe(null); }
    expect(parkSetbackFor({ cfg: null }, st)).toBe(12);
  });
  it("more setback never adds a stall, less never loses one, and each value equals the plan-wide answer for the same number", async () => {
    const f = makeField(FIELD);
    for (const road of [along(f), roadThrough(f, sample(bend, -80, 560))]) {
      let last = Infinity;
      for (const ft of [0, 3, 5, 10, 20, 40, 80, PARK_SETBACK_MAX_FT]) {
        const n = await count([own(f, ft), road]);
        expect(n).toBe(await count([f, road], { ...SETTINGS, parkSetbackFt: ft }));
        expect(n).toBeLessThanOrEqual(last);
        last = n;
      }
      expect(last).toBe(0);                                                 // the whole lot is inside the largest setback: empty, not broken
    }
  });
  it("no kept stall is nearer than the setback, from the curb and from the right-of-way line", async () => {
    const f = own(makeField(FIELD), 15);
    for (const [road, edge] of [[along(f), -16 + 13.5], [along(f, -40, "R", { row: 80 }), 0]]) {
      const { net } = await netOf([f, road]);
      expect(Math.min(...keptCells(f, net.parkTrims.get("F")).map((c) => c.y0))).toBeGreaterThanOrEqual(edge + 15 - 0.05);
    }
  });
  it("covers every road beside the lot, and moving the plan's number leaves this lot alone", async () => {
    const f = own(makeField(FIELD), 5), roads = [along(f), along(f, 120 + 16, "R2")];
    const bands = (net) => new Set(net.parkTrims.get("F").removed.map((r) => r.band));
    expect(bands((await netOf([f, ...roads])).net).size).toBe(2);
    expect(await count([f, ...roads], { ...SETTINGS, parkSetbackFt: 40 })).toBe(await count([f, ...roads]));
    expect(await count([own(f, 0), ...roads], { ...SETTINGS, parkSetbackFt: 40 })).toBe(stallFieldLayout(f, SETTINGS).count);
  });
  it("a lot whose aisles join, and a trailer row, take it too", async () => {
    const j = makeField(FIELD);
    j.cfg = { connect: { ends: "drive", every: 0 } };
    expect(await count([own(j, 30), along(j)])).toBeLessThan(await count([own(j, 0), along(j)]));
    const t = { ...makeField({ w: 480, h: 166, cx: 240, cy: 83 }), type: "trailer" }, ts = { ...SETTINGS, trailerW: 12, trailerL: 53, trailerAisle: 60 };
    expect(await count([own(t, 30), along(t)], ts)).toBeLessThan(await count([own(t, 0), along(t)], ts));
  });
  it("a split lot answers as the one lot it was; going back to the standard leaves no trace", async () => {
    const f = own(makeField(FIELD), 25), road = along(f);
    let y = 0;
    const pieces = splitPiecesOf(f, SETTINGS).map((p, i) => { const e = { id: `p${i}`, type: p.kind === "aisle" ? "paving" : "parking", cx: f.cx, cy: f.cy - f.h / 2 + y + p.depth / 2, w: f.w, h: p.depth, rot: 0, sideParkPiece: i, ...(p.cfg ? { cfg: p.cfg } : {}) }; y += p.depth; return e; });
    const total = (els) => siteMetrics([...els, road], [], [], SETTINGS).stalls;
    expect(total(pieces)).toBe(await count([f, road]));
    const ids = new Set(pieces.map((p) => p.id)), back = withParkSetback(pieces, ids, null);
    expect(back.every((p) => !p.cfg || !("parkSetbackFt" in p.cfg))).toBe(true);
    expect(back.filter((p) => p.type === "paving")).toEqual(pieces.filter((p) => p.type === "paving"));
    expect(total(withParkSetback(back, ids, 25))).toBe(total(pieces));
  });
});

describe("primitives", () => {
  it("clipSegmentToRings returns the inside pieces of a segment (even-odd, holes respected)", () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], hole = [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }];
    const pcs = clipSegmentToRings({ x: -5, y: 5 }, { x: 15, y: 5 }, [sq, hole]);
    expect(pcs.length).toBe(2);
    expect(pcs[0][0].x).toBeCloseTo(0, 6); expect(pcs[0][1].x).toBeCloseTo(4, 6); expect(pcs[1][0].x).toBeCloseTo(6, 6); expect(pcs[1][1].x).toBeCloseTo(10, 6);
  });
  it("a free-drawn field has no stall layout and is never trimmed", () => {
    expect(roadTrimOf(makeField({ ...FIELD, shape: "poly" }), SETTINGS, [], () => null)).toBeNull();
  });
});

describe("a road-trimmed field still plants a tree in each of the owner's islands (constraint #72)", () => {
  it("islandTrees lists the owner's kept island cells and the row-end islands, each inside the planting", async () => {
    const f = { ...makeField(FIELD), cfg: { islands: { kind: "spacing", value: 8 } } };
    const { net } = await netOf([f, roadThrough(f, sample(bend, -30, 500))]);
    const trim = net.parkTrims.get("F");
    const lay = stallFieldLayout(f, SETTINGS);
    expect(lay.cells.some((c) => c.island)).toBe(true);
    expect(trim.islandTrees.length).toBeGreaterThan(0);
    for (const t of trim.islandTrees) {
      // a stall's own slot, or the leftover ground beside the last stall when that alone is island-sized
      expect(lay.cells.some((c) => c.x0 === t.x0 && c.y0 === t.y0 && c.x1 === t.x1 && c.y1 === t.y1) || (t.x1 - t.x0 >= END_ISLAND_SHARE * lay.pitch - 0.06 && t.x1 - t.x0 <= lay.pitch + 1e-6 && lay.cells.some((c) => c.y0 === t.y0 && (Math.abs(c.x1 - t.x0) < 1e-6 || Math.abs(c.x0 - t.x1) < 1e-6)))).toBe(true);
      expect(inRings({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 }, trim.islands)).toBe(true);
    }
  });
  it("a trimmed field with no islands plants a tree only in its row-end islands", async () => {
    const f = makeField(FIELD);
    const { net } = await netOf([f, roadThrough(f, sample(bend, -30, 500))]);
    const trim = net.parkTrims.get("F"), gone = new Set(trim.removed.map((q) => `${q.band}:${q.k}`));
    const lay = stallFieldLayout(f, SETTINGS);
    for (const t of trim.islandTrees) {
      const c = lay.cells.find((q) => q.x0 === t.x0 && q.y0 === t.y0 && q.x1 === t.x1);
      if (!c) { expect(t.x1 - t.x0).toBeGreaterThanOrEqual(END_ISLAND_SHARE * lay.pitch - 0.06); continue; }   // the leftover ground is the island
      expect(gone.has(`${c.band}:${c.k}`)).toBe(true);
      expect(overlapArea(cellRing(c), trim.drives)).toBeLessThanOrEqual(0.01);
    }
  });
});
