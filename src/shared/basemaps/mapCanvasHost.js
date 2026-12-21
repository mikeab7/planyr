/* ONE full-window canvas for every hand-drawn map layer (2026-12-21, "fix Planyr's high Chrome memory use").
 *
 * WHY. The Map's state/country lines and its city names each owned a map-sized canvas. A map-sized canvas that
 * is redrawn as the map moves costs far more than its pixel count (Chrome keeps extra copies of a changing
 * canvas): measured in a cloud Chromium at a 2.15 pixel ratio, each of the two held about 120 MB of renderer
 * memory plus 45 to 90 MB of graphics memory, and between them they were nearly the whole fixed cost of
 * opening the Map (sizing them to 1 px took the tab from 520 MB to 290 MB). They share a stacking spot (the lines
 * sit directly under the names) so they share a canvas too: this host owns the canvas, the pane and ONE frame
 * loop, and each layer registers a painter that draws in a fixed order (lines first, names over them).
 *
 * THE CONTRACT. A layer registers `{ prepare(ts) }`. `prepare` does everything that needs no pixels (zoom
 * tracker frame, layout, fades, stamping its own pane's data attributes) and returns
 *   { ink, busy, paint(ctx, size), finish() }
 * `ink` — has something to draw this frame; `busy` — wants another frame; `paint` is called only when the
 * canvas is allocated and cleared; `finish` runs after paint (or when nothing was painted) for bookkeeping
 * that must follow the drawing. The canvas holds pixels only while at least one layer has ink, and is handed
 * back (1 x 1) otherwise — the same release the two canvases each did on their own (e2e own-canvas-budget).
 *
 * The canvas lives in the "placenames" pane (z-index 260), where the city names always were; the state-line
 * pane (z-index 250) stays as the layer's data-attribute / zoom-clock host but holds no canvas.
 *
 * Pure DOM + Leaflet, no data: imported only by the two lazily-loaded layers, never on the boot path. */
import L from "leaflet";

export const HOST_PANE = "placenames";
export const HOST_PANE_Z = 260;

const hosts = new WeakMap();

function createHost(map) {
  if (!map.getPane(HOST_PANE)) {
    const p = map.createPane(HOST_PANE);
    p.style.zIndex = String(HOST_PANE_Z);
    p.style.pointerEvents = "none";
  }
  const pane = map.getPane(HOST_PANE);
  const canvas = L.DomUtil.create("canvas", "", pane);
  canvas.style.pointerEvents = "none";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const painters = new Map();  // id → { order, prepare }
  let raf = 0, destroyed = false;

  const frame = (ts) => {
    raf = 0;
    if (destroyed) return;
    // The map was torn down under a queued frame (Food Map → List → Map): Leaflet has dropped its panes.
    if (!map._mapPane) { teardown(); return; }
    const t = typeof ts === "number" ? ts : performance.now();
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    const hiddenMap = !map.getContainer().clientWidth;
    const preps = [...painters.values()].sort((a, b) => a.order - b.order).map((p) => p.prepare(t));
    const ink = !hiddenMap && preps.some((p) => p && p.ink);
    if (!ink) {
      if (canvas.width !== 1 || canvas.height !== 1) { canvas.width = 1; canvas.height = 1; canvas.style.width = "0px"; canvas.style.height = "0px"; }
    } else {
      const w = Math.round(size.x * dpr), h = Math.round(size.y * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w; canvas.height = h;
        canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
      }
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, size.x, size.y);
      for (const p of preps) {
        if (!p || !p.ink || !p.paint) continue;
        ctx.save();
        try { p.paint(ctx, size); } finally { ctx.restore(); }
      }
    }
    let busy = false;
    for (const p of preps) { if (p && p.finish) p.finish(); if (p && p.busy) busy = true; }
    if (busy) schedule();
  };
  const schedule = () => { if (!raf && !destroyed) raf = requestAnimationFrame(frame); };
  const teardown = () => {
    destroyed = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    try { canvas.remove(); } catch (_) { /* map already torn down */ }
    hosts.delete(map);
  };
  return {
    ctx, schedule,
    drawSync(ts) { if (raf) { cancelAnimationFrame(raf); raf = 0; } frame(ts); }, // headless checks: draw NOW, on the caller's frame
    add(id, order, prepare) { painters.set(id, { order, prepare }); schedule(); },
    remove(id) {
      painters.delete(id);
      if (painters.size === 0) { teardown(); return; }
      schedule();   // the remaining layers redraw onto a freshly cleared canvas
    },
    canvas,
  };
}

/* Register a painter on this map's shared canvas. Returns the handle a layer uses to ask for a frame, draw
 * synchronously, measure text (the shared context) and let go. */
export function joinCanvasHost(map, id, order, prepare) {
  let host = hosts.get(map);
  if (!host) { host = createHost(map); hosts.set(map, host); }
  host.add(id, order, prepare);
  return {
    ctx: host.ctx,
    canvas: host.canvas,
    schedule: host.schedule,
    drawSync: host.drawSync,
    leave() { const h = hosts.get(map); if (h === host) host.remove(id); },
  };
}
