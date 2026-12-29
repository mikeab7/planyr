/* Revision-cloud markup geometry (NEW-1) — pure, unit-agnostic scallop math.
 *
 * A cloud is a closed polygon (its vertices `pts`, same shape as a Polygon markup) whose outline is
 * drawn as a chain of outward-bulging arcs instead of straight edges — the Bluebeam "revision cloud"
 * convention every architect/GC/consultant already reads. This module is the ONE place that turns a
 * vertex ring + an arc size into that outline. SitePlanner's PDF export clones the live SVG rather
 * than re-rendering (see `exportSheet.js`), so whatever this produces on screen is automatically what
 * prints — there is no second render path to keep in sync (PDF-PARITY).
 *
 * Arc size must be supplied in the SAME units as `pts` — feet, when called from the Site Planner
 * (never pixels: a cloud has to look identical at every canvas zoom and scale correctly against the
 * plan's scale bar). This module doesn't know or care which space it's in — the caller projects
 * feet→screen once (as it already does for every other markup kind) and passes the already-projected
 * points plus a screen-space radius; `cloudScallopPath` just turns points into a path string.
 */

import { distToSegment as distToSeg } from "./ringMath.js";
// Arc radius presets (feet). The Properties panel no longer shows Small/Medium/Large buttons (NEW-3,
// 2026-10-08); `medium` remains the DEFAULT arc for a new cloud.
export const CLOUD_ARC_PRESETS = { small: 1.5, medium: 3, large: 6 };
export const CLOUD_ARC_MIN_FT = 0.5;
export const CLOUD_ARC_MAX_FT = 30;
// NEW-3 (owner 2026-10-08) — the Properties arc-size stepper moves in 5 ft jumps (single feet make no
// visible difference); a typed value is still taken as typed, and an existing cloud keeps its arc.
export const CLOUD_ARC_STEP_FT = 5;
export const CLOUD_ARC_DEFAULT_FT = CLOUD_ARC_PRESETS.medium;

// NEW-1 (2026-11-06, owner: a cloud drawn round two ramps on a whole-site view "reads as a plain polygon").
// The arc size is stored in FEET (so a cloud scales with the plan), which at a whole-site zoom is a
// radius of about ONE pixel — the scallops are there but cannot be seen. So the DRAWN radius never goes
// below CLOUD_ARC_MIN_PX (in label-space px, i.e. what the owner sees; × the export frame's `labelK` on a
// printed sheet so the sheet matches the screen). Zoomed in far enough that the feet size is bigger, the
// stored feet size rules exactly as before.
export const CLOUD_ARC_MIN_PX = 5;
// A NEW cloud is born sized to read at the zoom it was drawn at (stored in feet, so it still scales).
export const CLOUD_ARC_TARGET_PX = 8;

/** The arc radius to DRAW, in canvas px. `rppf` = canvas px per foot; `labelK` = label-space → canvas px (1 on screen). */
export function cloudArcPx(arcFt, rppf, labelK = 1) {
  const feet = clampCloudArcFt(arcFt) * (rppf > 0 ? rppf : 0);
  return Math.max(feet, CLOUD_ARC_MIN_PX * (labelK > 0 ? labelK : 1));
}

/** The feet size a NEW cloud starts with at zoom `ppf` (px per foot): the usual default, or whatever
 *  makes the scallops CLOUD_ARC_TARGET_PX wide on screen if that is bigger — rounded to whole feet. */
export function cloudDefaultArcFt(ppf) {
  if (!(ppf > 0)) return CLOUD_ARC_DEFAULT_FT;
  return clampCloudArcFt(Math.max(CLOUD_ARC_DEFAULT_FT, Math.round(CLOUD_ARC_TARGET_PX / ppf)));
}

/** Clamp/validate a user-typed arc size to a sane real-world range; a bad value falls back to the
 *  default rather than drawing a degenerate (zero/negative/absurdly large) scallop. */
export function clampCloudArcFt(ft) {
  const n = Number(ft);
  if (!Number.isFinite(n)) return CLOUD_ARC_DEFAULT_FT;
  return Math.min(CLOUD_ARC_MAX_FT, Math.max(CLOUD_ARC_MIN_FT, n));
}

/* How many scallops fit one edge. Arcs are distributed EVENLY across the edge — never a run of
 * arcs at exactly the requested size plus one short leftover arc at the corner — by picking an arc
 * COUNT first (nearest whole number to edge/2·arcSize, at least 1) and dividing the edge length by
 * that count for the actual per-arc chord. The gap between the requested size and the real chord is
 * therefore spread thin across every arc on the edge instead of dumped on the last one — which is
 * what "remainder absorbed, so spacing reads even" means. */
export function edgeScallopCount(edgeLen, arcSize) {
  if (!(edgeLen > 0) || !(arcSize > 0)) return 0;
  return Math.max(1, Math.round(edgeLen / (2 * arcSize)));
}

/* n evenly-spaced points from a→b inclusive (n+1 points: both endpoints plus n-1 interior ones). */
function edgeScallopPoints(a, b, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push({ x: a.x + (b.x - a.x) * (i / n), y: a.y + (b.y - a.y) * (i / n) });
  return pts;
}

/* The scalloped outline of a closed ring, as an SVG path `d` string. `pts` is the polygon's real
 * vertices (≥3, any space — feet or already-projected screen px, see header); `arcSize` is a radius
 * in that same space. Every arc bulges OUTWARD: the sweep flag is decided ONCE from the ring's
 * overall signed area (not per-edge — a per-edge test flips sign on a self-touching concave corner,
 * which a per-ring test never sees because it looks at the whole loop's winding). A degenerate input
 * (< 3 usable points) returns "" so the caller can skip rendering rather than draw garbage; a very
 * short edge still gets exactly one arc sized to it (the loop is never broken into a straight
 * segment — a cloud is ALWAYS a closed ring of arcs, per spec). */
export function cloudScallopPath(pts, arcSize) {
  const ring = (pts || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (ring.length < 3) return "";
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    area2 += p.x * q.y - q.x * p.y;
  }
  const sweep = area2 >= 0 ? 1 : 0; // outward bulge; the opposite constant for a CW vs CCW-wound ring
  const r = arcSize > 0 ? arcSize : 1;
  let d = "";
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = edgeScallopCount(len, r) || 1;
    const seg = edgeScallopPoints(a, b, n);
    if (i === 0) d += `M ${seg[0].x} ${seg[0].y}`;
    for (let k = 1; k < seg.length; k++) d += ` A ${r} ${r} 0 0 ${sweep} ${seg[k].x} ${seg[k].y}`;
  }
  return d + " Z";
}

/* The same scalloped outline as points, `steps` per arc, for a caller that needs a shape rather than an SVG path (the
 * selection highlight). Same arcs as `cloudScallopPath`: like SVG, an arc whose chord is longer than its diameter is a half circle. */
export function cloudScallopRing(pts, arcSize, steps = 8) {
  const ring = (pts || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (ring.length < 3) return [];
  const area2 = ring.reduce((t, p, i) => { const q = ring[(i + 1) % ring.length]; return t + p.x * q.y - q.x * p.y; }, 0);
  const side = area2 >= 0 ? 1 : -1; // which way "outward" lies from an edge
  const size = arcSize > 0 ? arcSize : 1, out = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], len = Math.hypot(b.x - a.x, b.y - a.y);
    const seg = edgeScallopPoints(a, b, edgeScallopCount(len, size) || 1);
    for (let k = 1; k < seg.length; k++) {
      const p = seg[k - 1], q = seg[k], half = Math.hypot(q.x - p.x, q.y - p.y) / 2;
      if (!(half > 0)) continue;
      const r = Math.max(size, half), sag = Math.sqrt(r * r - half * half), th = Math.asin(Math.min(1, half / r));
      const ux = (q.x - p.x) / (2 * half), uy = (q.y - p.y) / (2 * half), nx = uy * side, ny = -ux * side; // n points outward
      const cx = (p.x + q.x) / 2 - nx * sag, cy = (p.y + q.y) / 2 - ny * sag;
      for (let j = 0; j < steps; j++) {
        const t = -th + (2 * th * j) / steps;
        out.push({ x: cx + r * (ux * Math.sin(t) + nx * Math.cos(t)), y: cy + r * (uy * Math.sin(t) + ny * Math.cos(t)) });
      }
    }
  });
  return out;
}

/* Ramer–Douglas–Peucker simplification for a freehand-drawn cloud outline: reduces a dense
 * pointer-move trail to a small vertex set the user can still reshape by hand afterward (the same
 * vertex idiom as every other editable path here), while keeping the drawn silhouette. `tol` is in
 * the same units as `pts`. Endpoints are always kept. Pure; no dependency on the ring being closed —
 * the caller closes the loop (a cloud is always a closed ring, per spec). */
export function simplifyPath(pts, tol) {
  const arr = (pts || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (arr.length < 3 || !(tol > 0)) return arr;
  const rdp = (list) => {
    if (list.length < 3) return list;
    const a = list[0], b = list[list.length - 1];
    let maxD = -1, idx = -1;
    for (let i = 1; i < list.length - 1; i++) {
      const d = distToSeg(list[i], a, b);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol) {
      const left = rdp(list.slice(0, idx + 1));
      const right = rdp(list.slice(idx));
      return [...left.slice(0, -1), ...right];
    }
    return [a, b];
  };
  return rdp(arr);
}

/** Cloud metadata defaults stamped on every newly-created cloud (Bluebeam parity: Subject/Comment/
 *  Status/Label/Layer + auto Author/Created/Modified). `now` and `author` are injected (never read
 *  from a clock/identity global here) so this stays pure and testable. */
export const CLOUD_STATUS_OPTIONS = ["None", "Accepted", "Rejected", "Cancelled", "Completed"];
export function cloudMetaDefaults(nowIso, author = "You") {
  return {
    subject: "Cloud",
    comment: "",
    author,
    createdAt: nowIso,
    modifiedAt: nowIso,
    status: "None",
    label: "",
    layer: "",
  };
}
