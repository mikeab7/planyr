/* stallInk — does every trailer stall line run the FULL depth of its stall? Shared by e2e/trailer-stall-lines-print.spec.js and
 * ui-audit/verify-trailer-stall-lines-print.mjs. It reads PIXELS (ink), never the line nodes' coordinates: in the 2026-12-22 report the
 * nodes were full length and a court-coloured strip painted over their court half (rule NO-ONE-OWNS-A-COMPOSITE: the guard is ink). */
import { decodePng } from "./pngDiff.mjs";

const lum = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * img.channels; if (img.channels === 1) return img.data[i]; return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; };
export const DEPTHS = Array.from({ length: 24 }, (_, i) => 0.04 + (i * 0.92) / 23);

/* a, b = the stall line's two ends in image pixels; across = the vector to a quarter stall away (clean paving). → the share of the depth carrying ink. */
export function inkShare(img, a, b, across, reach = 2, minDrop = 6) {
  const al = Math.hypot(across.x, across.y), u = { x: across.x / al, y: across.y / al };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };   // bare paving, a quarter stall either side of the line at mid-depth
  const ground = Math.max(lum(img, mid.x + across.x, mid.y + across.y), lum(img, mid.x - across.x, mid.y - across.y));
  let hit = 0;
  for (const t of DEPTHS) {
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    let dark = 255;
    for (let k = -reach; k <= reach; k += 0.5) dark = Math.min(dark, lum(img, p.x + u.x * k, p.y + u.y * k));
    if (ground - dark >= minDrop) hit++;
  }
  return hit / DEPTHS.length;
}

/* How dark the line between a row and its truck court prints, 0 (invisible) to 1 (as dark as a stall line). "Barely there" is constraint #73.
 * `edge` = [{ on, paved, out }] in image pixels: a point on the shared edge mid-stall, bare paving, and a point one foot past the edge (the search direction). */
export function edgeShade(img, edge, lines, reach = 6) {
  // a stall line's own ink: the darkest pixel within 2 of its middle (one exact pixel can land beside a hairline)
  const stall = Math.min(...lines.flatMap((l) => [-2, -1, 0, 1, 2].flatMap((i) => [-2, -1, 0, 1, 2].map((j) => lum(img, (l.a.x + l.b.x) / 2 + i, (l.a.y + l.b.y) / 2 + j)))));
  return Math.max(0, ...edge.map((e) => {
    const L = Math.hypot(e.out.x - e.on.x, e.out.y - e.on.y), u = { x: (e.out.x - e.on.x) / L, y: (e.out.y - e.on.y) / L }, ground = lum(img, e.paved.x, e.paved.y);
    let dark = 255;
    for (let k = -reach; k <= reach; k += 0.5) dark = Math.min(dark, lum(img, e.on.x + u.x * k, e.on.y + u.y * k));
    return (ground - dark) / (ground - stall);
  }));
}
export const EDGE_MAX = 0.6;   // the picked hairline (30% ink) sits well under this; the full-weight line it replaced reads 1

/* Mount one SVG string over the page and return where every wanted stall line falls, in page pixels.
 * rows: [{ id, w, h, tw, bands: [{ y, depth }], ks, court }] in feet (court = the local y of the side on the truck court, null = none), in the row's own frame. `focus` (a row id) zooms the drawing to that row's first stalls. */
export async function mountStalls(page, svg, rows, focus = null) {
  return page.evaluate(({ svg, rows, focus }) => {
    document.getElementById("__stallProbe")?.remove();
    const host = document.createElement("div"); host.id = "__stallProbe";
    host.style.cssText = "position:fixed;left:0;top:0;width:900px;height:700px;z-index:2147483647;background:#fff;overflow:hidden";
    host.innerHTML = svg; document.body.appendChild(host);
    const root = host.querySelector("svg"); root.removeAttribute("style"); root.setAttribute("width", 900); root.setAttribute("height", 700);
    root.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const place = (r) => {
      const g = [...root.querySelectorAll(`[data-el-id="${r.id}"]`)].find((n) => n.querySelector("rect")); if (!g) return null;
      const rect = g.querySelector("rect"), m = rect.getScreenCTM(), x0 = +rect.getAttribute("x"), y0 = +rect.getAttribute("y"), k = +rect.getAttribute("width") / r.w;
      const at = (fx, fy) => { const p = new DOMPoint(x0 + fx * k, y0 + fy * k).matrixTransform(m); return { x: p.x, y: p.y }; };
      return { at, lines: r.ks.flatMap((n) => r.bands.map((b) => { const a = at(n * r.tw, b.y), e = at(n * r.tw, b.y + b.depth), q = at((n + 0.25) * r.tw, b.y); return { k: n, a, b: e, across: { x: q.x - a.x, y: q.y - a.y } }; })),
        edge: r.court == null ? [] : [0, ...r.ks].map((n) => ({ on: at((n + 0.5) * r.tw, r.court), paved: at((n + 0.5) * r.tw, r.bands[0].y + r.bands[0].depth / 2), out: at((n + 0.5) * r.tw, r.court ? r.court + 1 : -1) })) };
    };
    if (focus) {
      const r = rows.find((x) => x.id === focus), p = place(r); if (!p) return null;
      const inv = root.getScreenCTM().inverse(), kx = Math.max(...r.ks) + 1;
      const pts = [[0, 0], [kx * r.tw, 0], [0, r.h], [kx * r.tw, r.h]].map(([x, y]) => { const q = p.at(x, y); return new DOMPoint(q.x, q.y).matrixTransform(inv); });
      const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      root.setAttribute("viewBox", `${Math.min(...xs) - w * 0.1} ${Math.min(...ys) - h * 0.1} ${w * 1.2} ${h * 1.2}`);
    }
    return Object.fromEntries(rows.map((r) => { const p = place(r); return [r.id, p && { lines: p.lines, edge: p.edge }]; }));
  }, { svg, rows, focus });
}
export const unmountStalls = (page) => page.evaluate(() => document.getElementById("__stallProbe")?.remove());

/* → { rowId: the WORST stall line's ink share, or "dark court edge" when the line at the truck court is not faint } for one drawing (a live-canvas clone or an export sheet). null = the row is not drawn. */
export async function stallInkOfSvg(page, svg, rows, shotDir = null) {
  const out = {};
  for (const r of rows) {
    const at = await mountStalls(page, svg, rows, r.id);
    if (!at || !at[r.id]) { out[r.id] = null; continue; }
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 900, height: 700 }, scale: "css", animations: "disabled", ...(shotDir ? { path: `${shotDir}-${r.id}.png` } : {}) });
    const img = decodePng(png);
    const { lines, edge } = at[r.id];
    out[r.id] = edgeShade(img, edge, lines) > EDGE_MAX ? "dark court edge" : Math.min(...lines.map((l) => inkShare(img, l.a, l.b, l.across, 3)));
  }
  await unmountStalls(page);
  return out;
}

/* The composed print page (paper, title block, lines at their printed weight) with nothing lifted into annotations. ⛔ Not __plannerExportSvg: that hook
 * builds the drawing WITHOUT a paper scale, so its lines are never thinned and it could not show this defect. */
export const printedSheetSvg = (page, o = {}) => page.evaluate(async (opt) => (await window.__plannerExportComposed({ annotate: false, ...opt })).sheetSvg, o);

/* The live canvas as an SVG string, exactly as drawn at this zoom. */
export const canvasSvg = (page) => page.evaluate(() => {
  const host = document.querySelector('[data-testid="planner-canvas"]');
  const svg = host.tagName.toLowerCase() === "svg" ? host : [...host.querySelectorAll("svg")].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  const c = svg.cloneNode(true); const b = svg.getBoundingClientRect();
  if (!c.getAttribute("viewBox")) c.setAttribute("viewBox", `0 0 ${b.width} ${b.height}`);
  return c.outerHTML;
});

/* ---- the scene: a truck court with a trailer row on it, at four rotations and on both of the court's long sides, plus rows with no court,
 * two rows with an aisle between, a deep stall, and two rows back to back. */
const TW = 12;
const rot = (p, d) => { const r = (d * Math.PI) / 180; return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) }; };
function group(tag, cx, cy, deg, { h = 45, cfg = {}, side = 1 } = {}) {
  const c = rot({ x: 0, y: side * (70 + h / 2) }, deg);
  return [
    { id: `C${tag}`, type: "paving", z: 3, cx, cy, w: 600, h: 140, rot: deg },
    { id: `T${tag}`, type: "trailer", z: 5, cx: cx + c.x, cy: cy + c.y, w: 600, h, rot: deg, cfg: { trailerL: 45, trailerW: TW, trailerAisle: 60, ...cfg } },
  ];
}
export const SCENE_ELS = [
  ...group("0", -900, -900, 0),
  ...group("0up", 0, -900, 0, { side: -1 }),
  ...group("37", 900, -800, 37),
  ...group("90", -1000, 0, 90),
  ...group("270", -500, 0, 270),
  ...group("180", 200, -200, 180),
  ...group("two", 100, 300, 0, { h: 150 }),                              // stall row · aisle · stall row
  ...group("deep", 1000, 200, 0, { h: 60, cfg: { trailerL: 60 } }),
  { id: "Tfree", type: "trailer", z: 5, cx: -900, cy: 900, w: 600, h: 45, rot: 0, cfg: { trailerL: 45, trailerW: TW } },
  ...group("bk", 300, 900, 0),
  { id: "Tbk2", type: "trailer", z: 6, cx: 300, cy: 900 + 70 + 67.5, w: 600, h: 45, rot: 0, cfg: { trailerL: 45, trailerW: TW } }, // back to back with Tbk
];
export const SCENE_ROWS = SCENE_ELS.filter((e) => e.type === "trailer").map((e) => ({
  id: e.id, w: e.w, h: e.h, tw: TW, ks: [1, 2, 3], court: e.id === "Tfree" || e.id === "Tbk2" ? null : e.id === "T0up" ? e.h : 0, bands: e.h === 150 ? [{ y: 0, depth: 45 }, { y: 105, depth: 45 }] : [{ y: 0, depth: e.h }],
}));
export const scenePlan = (id) => ({
  schemaVersion: 12, id, groupId: id, site: "ZZ-THROWAWAY trailer stall lines", name: "Plan 1", updatedAt: Date.now(), status: "active", data: { status: "active" },
  origin: { lat: 29.79, lon: -94.98 }, county: "harris", markups: [], measures: [], callouts: [], sheetOverlays: [], settings: {}, underlay: null,
  parcels: [{ id: "pc1", points: [{ x: -1600, y: -1400 }, { x: 1600, y: -1400 }, { x: 1600, y: 1300 }, { x: -1600, y: 1300 }] }], els: SCENE_ELS,
});
