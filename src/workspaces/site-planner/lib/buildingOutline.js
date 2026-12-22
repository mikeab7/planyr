/* buildingOutline — ONE footprint ring for a building TOGETHER WITH its corner bump-outs (NEW-1, 2026-10-19).
 *
 * A corner bump-out ("dog-ear", lib/dogEar.js) is stored as its own element — type "building", a `dogEar` tag,
 * `attachedTo` its host — and `dogEarGeom` keeps it flush against the host's corner, so the host rectangle and
 * its bump-out rectangles always touch along a shared edge. For every surface that treats the building as ONE
 * thing (the editable-PDF Polygon annotation is the first consumer) this module unions those rectangles into a
 * single outer ring, with the collinear corner the flush edge creates removed, so a 55′×60′ bump at each end of
 * a dock wall yields the eight-vertex outline a draughtsman would draw.
 *
 * Membership follows the grading layer's rule (lib/gradingMembership.js `isPadMember`): a bump-out is a pad
 * member of its host, never a building of its own — `bumpOutsOf` is the same test, read from the element list
 * at the point of use. Pure, no DOM, clipper-lib (this repo's polygon engine) under the same centi-foot grid
 * roadNetwork.js / pondOffset.js use.
 */
import ClipperLib from "clipper-lib";
import { isDogEarSide } from "./dogEar.js";
import { pointInRing } from "./ringMath.js";

const SCALE = 100;             // feet → centi-feet, matching roadNetwork.js / pondOffset.js / polyClip.js
const CLEAN_DELTA = SCALE * 0.01;
const finite = (v) => Number.isFinite(v);
const finiteBox = (e) => !!e && finite(e.cx) && finite(e.cy) && finite(e.w) && finite(e.h) && e.w > 0 && e.h > 0;
const rot2 = (x, y, deg) => { const r = ((deg || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return { x: x * c - y * s, y: x * s + y * c }; };

/** The four corners of a rect element, rotated about its centre — the same derivation siteGeometry.elCorners uses. */
export function rectCorners(el) {
  const hw = el.w / 2, hh = el.h / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => { const p = rot2(lx, ly, el.rot); return { x: el.cx + p.x, y: el.cy + p.y }; });
}

/** Every corner bump-out bonded to `host` in `els` (a real dock-wall side and a finite box; anything else is left alone). */
export function bumpOutsOf(els, host) {
  if (!host || host.type !== "building" || host.dogEar || host.points) return [];
  return (els || []).filter((x) => x && x.type === "building" && x.dogEar && x.attachedTo === host.id && isDogEarSide(x.dogEar.side) && finiteBox(x));
}

const toPath = (ring) => ring.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromPath = (path) => path.map((c) => ({ x: c.X / SCALE, y: c.Y / SCALE }));

/**
 * The building's outline including its bump-outs, as one ring in feet.
 *
 * Returns { ring, members, detached }:
 *   ring     — the host's own ring when it has no bump-outs (its stored `points`, else its four corners), otherwise
 *              the union's outer ring (collinear points dropped);
 *   members  — the ids of the bump-outs that are part of `ring`;
 *   detached — the ids of any bump-out the union could not join to the host (it does not touch it — a tampered
 *              record; dogEarGeom never produces one). Such a bump-out is NOT in `ring`; the caller decides what to
 *              say about it. LOUD by construction: never a silent drop.
 */
export function buildingOutlineRing(host, bumps) {
  const own = Array.isArray(host.points) && host.points.length >= 3 ? host.points.map((p) => ({ x: p.x, y: p.y })) : finiteBox(host) ? rectCorners(host) : [];
  const list = (bumps || []).filter(finiteBox);
  if (!own.length || !list.length) return { ring: own, members: [], detached: list.map((b) => b.id) };
  try {
    /* The union is taken in the HOST'S OWN FRAME (un-rotated about its centre). A bump-out shares the host's
       rotation, so there every piece is an axis-aligned rectangle and the shared edge snaps to the same
       centi-foot line on both sides; rounding the rotated world corners instead leaves hair gaps and the
       union comes back as separate pieces (measured at 33°). */
    const rot = host.rot || 0;
    const toLocal = (p) => { const q = rot2(p.x - host.cx, p.y - host.cy, -rot); return { x: q.x, y: q.y }; };
    const toWorld = (p) => { const q = rot2(p.x, p.y, rot); return { x: host.cx + q.x, y: host.cy + q.y }; };
    const clip = new ClipperLib.Clipper();
    const add = (ring) => {
      const path = ClipperLib.Clipper.CleanPolygon(toPath(ring.map(toLocal)), CLEAN_DELTA);
      if (path.length < 3) return;
      if (ClipperLib.Clipper.Area(path) < 0) path.reverse(); // one winding, or a counter-wound bump would SUBTRACT
      clip.AddPath(path, ClipperLib.PolyType.ptSubject, true);
    };
    add(own);
    /* A flush bump-out only SHARES an edge with the host, and Clipper may return edge-sharing pieces as separate rings (measured 2026-12-22: with a
       bump-out at all four corners one came back on its own). So one that touches is reached a foot INTO the host first; the union is the same shape. */
    const reach = (b) => {
      const ring = rectCorners(b), side = b.dogEar && b.dogEar.side, n = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[side];
      if (!n || host.points) return ring;
      const q = toLocal({ x: b.cx, y: b.cy }), along = n[0] ? host.w : host.h, deep = n[0] ? b.w : b.h;
      const gap = q.x * n[0] + q.y * n[1] - deep / 2 - along / 2;   // + = daylight between them, − = already inside
      if (gap > 0.1 || gap < -0.5) return ring;
      const into = Math.min(1, along / 2), cs = ring.map(toLocal), mid = q.x * n[0] + q.y * n[1];
      return cs.map((p) => (p.x * n[0] + p.y * n[1] < mid ? toWorld({ x: p.x - n[0] * into, y: p.y - n[1] * into }) : toWorld(p)));
    };
    list.forEach((b) => add(reach(b)));
    const merged = new ClipperLib.Paths();
    clip.Execute(ClipperLib.ClipType.ctUnion, merged, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    const outers = merged.filter((p) => ClipperLib.Clipper.Area(p) > 0);
    if (!outers.length) return { ring: own, members: [], detached: list.map((b) => b.id) };
    // The host's outline is the outer ring that holds the host's centre (a detached bump-out is its own outer).
    const origin = { X: 0, Y: 0 };
    let main = outers.find((p) => ClipperLib.Clipper.PointInPolygon(origin, p) !== 0) || outers.reduce((a, p) => (ClipperLib.Clipper.Area(p) > ClipperLib.Clipper.Area(a) ? p : a), outers[0]);
    main = ClipperLib.Clipper.CleanPolygon(main, CLEAN_DELTA); // drops the collinear corner the flush edge leaves
    const local = fromPath(main);
    const members = [], detached = [];
    for (const b of list) (pointInRing(toLocal({ x: b.cx, y: b.cy }), local) ? members : detached).push(b.id);
    return { ring: local.map(toWorld), members, detached };
  } catch (_) {
    return { ring: own, members: [], detached: list.map((b) => b.id) };
  }
}

/* ---------- the DRAWN picture: a building and its bump-outs paint as ONE shape (owner, 2026-12-22: the bump-out "should match the rest of the
 * building in terms of its outline, and it should look more seamless. I don't know why it's casting a shadow on the building"). ----------
 *
 * A bump-out is stored as its own element, usually created AFTER the truck court, so painting it as its own box gave it a line across the seam, a
 * shadow on its own building, and a full-width outline sitting on top of the court while the building's walls had half of theirs covered by it.
 * So the HOST paints the union ring at the host's place in the stack and a merged bump-out paints nothing (it keeps its own press target).
 * The one exception keeps "whatever I draw never gets lost" (constraint #10): when something else (a car lot, a strip, a road) was drawn between the
 * two and really covers the bump-out, the bump-out is `raised`: it repaints its own ground at its own place, still with no seam and no shadow.
 * Paving never needs that: it is already cut around every building (lib/pavingCarve.js). Derived from the element list, never stored. */
const RAISE_MIN_SQFT = 0.5, RAISE_MIN_THICK_FT = 0.1;
const boxOf = (ring) => ring.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
function covers(ring, bump) {
  if (!Array.isArray(ring) || ring.length < 3 || !ring.every((p) => p && finite(p.x) && finite(p.y))) return false;
  const own = rectCorners(bump), a = boxOf(own), b = boxOf(ring);
  if (b.x1 < a.x0 || b.x0 > a.x1 || b.y1 < a.y0 || b.y0 > a.y1) return false;
  const c = new ClipperLib.Clipper(), out = new ClipperLib.Paths();
  c.AddPath(toPath(own), ClipperLib.PolyType.ptSubject, true);
  c.AddPath(toPath(ring), ClipperLib.PolyType.ptClip, true);
  c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.some((p) => {   // a hair-thin overlap along a flush edge is rounding, not cover
    const area = Math.abs(ClipperLib.Clipper.Area(p)) / (SCALE * SCALE);
    const per = p.reduce((t, q, i) => { const n = p[(i + 1) % p.length]; return t + Math.hypot(n.X - q.X, n.Y - q.Y); }, 0) / SCALE;
    return area > RAISE_MIN_SQFT && per > 0 && (2 * area) / per > RAISE_MIN_THICK_FT;
  });
}

/**
 * How every building with bump-outs in `els` paints: { hosts, bumps }.
 *   hosts — Map<building id, ring in world feet (the union)>, only for a building with at least one joined bump-out;
 *   bumps — Map<bump-out id, "merged" | "raised">; a bump-out that is in neither (no host, a reshaped host, detached) paints as its own box.
 * `byZ` is the paint order's comparator, `ringOf` an element's drawn ring in feet.
 */
export function bumpOutPaintPlan(els, byZ, ringOf) {
  const hosts = new Map(), bumps = new Map(), byHost = new Map();
  for (const x of els || []) if (x && x.dogEar && x.attachedTo != null) byHost.set(x.attachedTo, true);
  if (!byHost.size) return { hosts, bumps };
  for (const host of els) {
    if (!host || !byHost.has(host.id)) continue;
    const mine = bumpOutsOf(els, host);
    if (!mine.length) continue;
    const { ring, members } = buildingOutlineRing(host, mine);
    if (!members.length) continue;
    hosts.set(host.id, ring);
    for (const b of mine) {
      if (!members.includes(b.id)) continue;
      const over = els.some((x) => x && x.type !== "building" && x.type !== "paving" && byZ(x, host) > 0 && byZ(x, b) < 0 && covers(ringOf(x), b));
      bumps.set(b.id, over ? "raised" : "merged");
    }
  }
  return { hosts, bumps };
}

/** A bump-out is painted by its building, so a building whose bump-out is in view is drawn even when its own box is not. */
export function withBumpHosts(drawn, all) {
  if (drawn === all) return drawn;
  const have = new Set(drawn.map((e) => e && e.id)), need = new Set();
  for (const e of drawn) if (e && e.dogEar && e.attachedTo != null && !have.has(e.attachedTo)) need.add(e.attachedTo);
  return need.size ? all.filter((e) => e && (have.has(e.id) || need.has(e.id))) : drawn;
}
