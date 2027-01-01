/* experiencePins — experiences on the Food map as map data (owner 2027-01-01, option C). Pure except `drawPinImage`, which needs
 * a canvas and is only called by FoodMap in a browser.
 *
 * ONE GeoJSON source, ONE symbol layer drawn ABOVE the food dots. Each pin is a small picture made once per (kind, status):
 * a rounded SQUARE with the activity's symbol. Food stays round, so the shape alone tells the two apart.
 *   idea  = white square, violet edge and symbol          going = violet square, white symbol
 *   been  = violet square, white symbol, green tick        the SELECTED one is drawn larger with an accent ring behind it
 * A name is drawn under a pin only where it fits (the map's own label collision), never stacked over its neighbours. */
import { KINDS, kindOf, CHECK_PATH, EXPERIENCE_COLOR, EXPERIENCE_DONE_COLOR, experienceKey, onMap } from "./experiences.js";

export const EXP_SOURCE = "experiences";
export const EXP_LAYER = "experience-pins";
export const EXP_IMAGE_PX = 30;      // the square's drawn size on screen
export const EXP_TAP_RADIUS = 16;    // half of it, a hair generous: what a mouse has to land on
export const EXP_SELECTED_SCALE = 1.28;
export const EXP_RING_IMAGE = "exp-ring";
export const EXP_MARK_IMAGE = "exp-mark"; // the quieter ring under a pin that is MARKED for the open trip plan
export const PIN_STATUSES = ["idea", "going", "been"]; // "pass" is never drawn

export const pinImageId = (kind, status) => `exp-${kindOf(kind).key}-${PIN_STATUSES.includes(status) ? status : "idea"}`;

/** Every picture the layer can ask for: [{ id, kind, status }]. */
export function pinImageList() {
  return KINDS.flatMap((k) => PIN_STATUSES.map((status) => ({ id: pinImageId(k.key, status), kind: k.key, status })));
}

export function experienceLayerSpec() {
  return {
    id: EXP_LAYER, type: "symbol", source: EXP_SOURCE,
    layout: {
      "icon-image": ["get", "img"], "icon-size": ["get", "s"], "icon-allow-overlap": true, "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "o"], "symbol-z-order": "source",
      "text-field": ["get", "t"], "text-font": ["Noto Sans Medium"], "text-size": 12, "text-anchor": "top", "text-offset": [0, 1.45],
      "text-optional": true, "text-max-width": 9,
    },
    paint: { "text-color": "#ffffff", "text-halo-color": "rgba(18, 26, 38, 0.85)", "text-halo-width": 1.5 },
  };
}

/** The source's features + the tap targets. `shown(exp)` lets the search filter leave some out; the selected one always draws. */
export function buildExperiencePins(experiences, { selectedKey = null, shown = () => true, marked = null } = {}) {
  const features = [];
  const index = [];
  let selectedPos = null;
  const list = (experiences || []).filter((e) => e.lat != null && e.lon != null);
  for (const e of list) {
    const key = experienceKey(e.id);
    const isSelected = key === selectedKey;
    if (!isSelected && (!onMap(e) || !shown(e))) continue;
    const at = { type: "Point", coordinates: [Number(e.lon), Number(e.lat)] };
    const i = index.length;
    if (isSelected) {
      selectedPos = [Number(e.lat), Number(e.lon)];
      features.push({ type: "Feature", geometry: at, properties: { kind: "ring", img: EXP_RING_IMAGE, s: 1, o: 1e6, t: "" } });
    }
    else if (marked?.has(key)) features.push({ type: "Feature", geometry: at, properties: { kind: "mark", img: EXP_MARK_IMAGE, s: 1, o: i + 0.5, t: "" } });
    features.push({ type: "Feature", geometry: at, properties: { kind: "exp", i, id: e.id, img: pinImageId(e.kind, e.status), s: isSelected ? EXP_SELECTED_SCALE : 1, o: (isSelected ? 1e6 : 0) + i + 1, t: e.name, tip: e.name } });
    index.push({ id: e.id, lat: Number(e.lat), lon: Number(e.lon), radius: EXP_TAP_RADIUS * (isSelected ? EXP_SELECTED_SCALE : 1) });
  }
  return { data: { type: "FeatureCollection", features }, index, selectedPos };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw one pin picture at `ratio` device pixels per CSS pixel. Returns { width, height, data } for map.addImage. */
export function drawPinImage(doc, { kind, status, ratio = 2 }) {
  const size = EXP_IMAGE_PX + 8; // room for the soft shadow and the tick that hangs off the corner
  const canvas = doc.createElement("canvas");
  canvas.width = size * ratio; canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const x = 4, y = 4, w = EXP_IMAGE_PX;
  const filled = status !== "idea";
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
  roundRect(ctx, x, y, w, w, 7);
  ctx.fillStyle = "#ffffff"; ctx.fill(); // the white keyline every pin carries so it reads over any ground
  ctx.restore();
  roundRect(ctx, x + 2, y + 2, w - 4, w - 4, 5.5);
  ctx.fillStyle = filled ? EXPERIENCE_COLOR : "#ffffff"; ctx.fill();
  if (!filled) { ctx.lineWidth = 2; ctx.strokeStyle = EXPERIENCE_COLOR; roundRect(ctx, x + 3, y + 3, w - 6, w - 6, 4.5); ctx.stroke(); }
  // the symbol: a 24-box path centred at 18 px
  const g = 18;
  ctx.save();
  ctx.translate(x + (w - g) / 2, y + (w - g) / 2); ctx.scale(g / 24, g / 24);
  ctx.fillStyle = filled ? "#ffffff" : EXPERIENCE_COLOR;
  ctx.fill(new Path2D(kindOf(kind).path));
  ctx.restore();
  if (status === "been") {
    const r = 6.5, cx = x + w - 2, cy = y + 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2); ctx.fillStyle = EXPERIENCE_DONE_COLOR; ctx.fill();
    ctx.save(); ctx.translate(cx - 4, cy - 4); ctx.scale(8 / 24, 8 / 24); ctx.fillStyle = "#ffffff"; ctx.fill(new Path2D(CHECK_PATH)); ctx.restore();
  }
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: img.width, height: img.height, data: img.data };
}

/** The ring behind the selected pin (Food's own selection accent, so "this one is open" looks the same for both kinds). */
export function drawRingImage(doc, { accent, ratio = 2 }) {
  const size = Math.round(EXP_IMAGE_PX * EXP_SELECTED_SCALE) + 22;
  const canvas = doc.createElement("canvas");
  canvas.width = size * ratio; canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const inset = 3;
  roundRect(ctx, inset, inset, size - inset * 2, size - inset * 2, 13);
  ctx.globalAlpha = 0.28; ctx.fillStyle = accent; ctx.fill();
  ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeStyle = accent;
  roundRect(ctx, inset + 5, inset + 5, size - (inset + 5) * 2, size - (inset + 5) * 2, 10); ctx.stroke();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: img.width, height: img.height, data: img.data };
}

/** The ring under a pin MARKED for the open trip plan: the experience violet, thinner and tighter than the selection ring, so
 *  "part of this trip" and "the one that is open" never look the same. */
export function drawMarkImage(doc, { color, ratio = 2 }) {
  const size = EXP_IMAGE_PX + 16;
  const canvas = doc.createElement("canvas");
  canvas.width = size * ratio; canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  roundRect(ctx, 1.5, 1.5, size - 3, size - 3, 12);
  ctx.globalAlpha = 0.9; ctx.fillStyle = "#ffffff"; ctx.fill();
  ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeStyle = color;
  roundRect(ctx, 3, 3, size - 6, size - 6, 10.5); ctx.stroke();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: img.width, height: img.height, data: img.data };
}
