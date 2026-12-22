/* siteOutline — the outside edge of a whole site: its lots fused into one outline per touching group. For the exported
 * Google Earth file, where the site boundary is drawn heavier than the lines between lots.
 *
 * Not `polyClip.mergeParcelRings`: that one makes a new parcel RECORD, so it refuses lots that do not all touch and lots
 * that ring an out-parcel. A drawing must accept both: separate groups each get an outline, and an out-parcel is a hole
 * (its edge IS the site's edge). Pure geometry; feet in, feet out. */
import ClipperLib from "clipper-lib";

const SCALE = 1000; // milli-feet, the grid polyClip's merge uses
// Survey slop between neighbouring lots that still reads as one shared line. Far under any road or alley.
export const OUTLINE_GAP_FT = 4;
const MIN_HOLE_SQFT = 100; // smaller is slop where lots meet, not an out-parcel
const MITER = 10; // keeps sharp lot corners sharp through the grow + shrink

const isRing = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

const union = (paths) => {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return tree;
};
const offset = (paths, ft) => {
  const o = new ClipperLib.ClipperOffset(MITER, 0.25 * SCALE);
  o.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  o.Execute(out, ft * SCALE);
  return out;
};

/** Lot rings ([{x,y}…] in feet) → [{ outer, holes }], one per touching group. [] when nothing usable came in. */
export function siteOutlineRegions(rings) {
  const list = (rings || []).filter(isRing);
  if (!list.length) return [];
  if (list.length === 1) return [{ outer: list[0], holes: [] }]; // one lot IS the outline, vertex for vertex
  // Work around the first lot's corner: clipper's fast integer range is too small for raw state-plane feet.
  const org = { x: list[0][0].x, y: list[0][0].y };
  const paths = list.map((r) => {
    const p = r.map((q) => ({ X: Math.round((q.x - org.x) * SCALE), Y: Math.round((q.y - org.y) * SCALE) }));
    if (!ClipperLib.Clipper.Orientation(p)) p.reverse();
    return p;
  });
  const grown = offset(ClipperLib.Clipper.PolyTreeToPaths(union(paths)), OUTLINE_GAP_FT / 2);
  const closed = offset(grown, -OUTLINE_GAP_FT / 2);
  // The lots themselves go back in, so the close only ever ADDS the slivers between them and never trims a corner.
  const tree = union([...paths, ...closed]);
  const back = (path) => ClipperLib.Clipper.CleanPolygon(path, 0.05 * SCALE).map((q) => ({ x: q.X / SCALE + org.x, y: q.Y / SCALE + org.y }));
  const sqft = (path) => Math.abs(ClipperLib.Clipper.Area(path)) / (SCALE * SCALE);
  const out = [];
  const walk = (node) => {
    for (const child of node.Childs()) {
      const holes = child.Childs().filter((h) => sqft(h.Contour()) >= MIN_HOLE_SQFT);
      const outer = back(child.Contour());
      if (outer.length >= 3) out.push({ outer, holes: holes.map((h) => back(h.Contour())).filter((h) => h.length >= 3) });
      holes.forEach(walk); // a lot sitting inside an out-parcel is its own outline
    }
  };
  walk(tree);
  return out;
}

/** The same outline as a flat list of rings to draw: every outer edge, then every out-parcel edge. */
export const siteOutlineRings = (rings) => {
  const regions = siteOutlineRegions(rings);
  return [...regions.map((r) => r.outer), ...regions.flatMap((r) => r.holes)];
};
