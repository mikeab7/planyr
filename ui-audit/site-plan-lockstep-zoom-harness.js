/* Harness: the REAL Map (MapFinder) zoom stack — FREE_ZOOM_OPTIONS + attachFreeWheelZoom + lockstepZoomAnimation, installed exactly as
 * MapFinder.jsx installs them — with a site-plan overlay from rotatedImageLayer.js on it. The older site-plan-zoom-anim-harness ran a
 * PLAIN Leaflet map, which is not the case the owner sees (WRONG-CASE): the Map patches `_animateZoom` (lockstep), and that is where the
 * plan's `matrix()` transform was being rewritten. Ground truth: an L.marker at the plan's top-left corner. Each rAF samples the plan's
 * COMPUTED transform (animations included, i.e. what is painted) and the marker's position. */
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createRotatedImageLayer } from "/src/workspaces/site-planner/lib/rotatedImageLayer.js";
import { FREE_ZOOM_OPTIONS, attachFreeWheelZoom } from "/src/shared/map/freePinchZoom.js";
import { lockstepZoomAnimation } from "/src/shared/map/lockstepZoom.js";

const map = L.map("map", { ...FREE_ZOOM_OPTIONS, zoomAnimation: true, fadeAnimation: false, center: [29.9539, -95.4132], zoom: 16 });
attachFreeWheelZoom(L, map);
lockstepZoomAnimation(map);
// a tile layer so the lockstep has tile levels to move too (blank tiles: only transforms are under test)
const Blank = L.GridLayer.extend({ createTile() { const d = document.createElement("div"); d.style.outline = "1px solid #ccc"; return d; } });
new Blank().addTo(map);

const topLeft = L.latLng(29.958, -95.418), topRight = L.latLng(29.957, -95.408), bottomLeft = L.latLng(29.950, -95.4185);
const IMG_W = 1314, IMG_H = 791; // the owner's real Falcon plan raster size
const cv = document.createElement("canvas"); cv.width = IMG_W; cv.height = IMG_H;
const g = cv.getContext("2d"); g.fillStyle = "#e33"; g.fillRect(0, 0, IMG_W, IMG_H);
const layer = createRotatedImageLayer(map);
layer.setCorners({ topLeft, topRight, bottomLeft });
layer.setSize(IMG_W, IMG_H);
layer.setImage(cv.toDataURL());
layer.setOpacity(0.6);
layer.setVisible(true);
const marker2 = L.marker(topRight, { icon: L.divIcon({ className: "ref2", iconSize: [1, 1], iconAnchor: [0, 0], html: "" }), interactive: false }).addTo(map);
const marker = L.marker(topLeft, { icon: L.divIcon({ className: "ref", iconSize: [1, 1], iconAnchor: [0, 0], html: "" }), interactive: false }).addTo(map);

const img = () => map.getPane("sitePlanOverlayPane").querySelector("img");
const xy = (el) => { const t = getComputedStyle(el).transform; if (!t || t === "none") return null; const m = new DOMMatrixReadOnly(t); return { a: m.a, b: m.b, x: m.e, y: m.f }; };
const pane = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top }; };

/** Sample every frame for `ms` while `act()` drives the map; optional `jankMs` blocks the main thread right after the act
 * (a busy page — the Map's GIS layers, parcels, labels — makes Leaflet's 250 ms end timer fire late). */
async function record(act, ms = 700, jankMs = 0) {
  const samples = [];
  let run = true;
  const tick = () => {
    if (!run) return;
    const i = img(), m = marker.getElement();
    const a = xy(i), r = pane(m), ri = pane(i.parentNode);
    // compare in screen space: the image's top-left vs the marker's anchor
    const ib = i.getBoundingClientRect();
    const m2 = pane(marker2.getElement());
    const full = a && new DOMMatrixReadOnly(getComputedStyle(i).transform).transformPoint(new DOMPoint(IMG_W, 0));
    const err2 = full ? Math.hypot(ri.x + full.x - m2.x, ri.y + full.y - m2.y) : 0;
    if (a) samples.push({ err2, t: performance.now(), sx: a.a, inline: i.style.transform.slice(0, 40), ix: ri.x + a.x, iy: ri.y + a.y, mx: r.x, my: r.y, err: Math.max(err2, Math.hypot(ri.x + a.x - r.x, ri.y + a.y - r.y)), w: ib.width });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  act();
  if (jankMs) { setTimeout(() => { const e = performance.now() + jankMs; while (performance.now() < e); }, 200); }
  await new Promise((r) => setTimeout(r, ms));
  run = false;
  return samples;
}
window.__h = { map, L, record, ready: true };
