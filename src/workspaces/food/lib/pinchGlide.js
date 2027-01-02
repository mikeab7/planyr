/* pinchGlide — what a two-finger pinch on the Food map feels like (owner 2027-01-01: "feels slow to zoom out quite a bit",
 * "a lot to zoom all over the world").
 *
 *   GLIDE     a quick pinch keeps zooming after the fingers lift and slows to a stop (MapLibre's own zoom momentum is well under
 *             one level). A pinch that had stopped, or nearly, before the lift stays exactly where it was left.
 *   FAR OUT   zooming OUT moves further per pinch the further out the map already is. Zooming in is always 1:1.
 *
 * One-finger panning, the wheel, the + / − buttons, double-tap and every programmatic flight are MapLibre's own, untouched.
 *
 * How, with public MapLibre API only (a listener that runs BEFORE MapLibre's on the same touch):
 *  - The far-out boost is a function of how far the fingers have closed since the pinch STARTED (`boostedTravel`), not of the
 *    direction of each little move, so closing and re-opening the fingers lands back where it began and a held pinch cannot
 *    creep. It is fed through `touchZoomRotate.setZoomRate`, one value per touch move.
 *  - People lift one finger a moment before the other. MapLibre measures momentum at the LAST lift, when the zoom is already
 *    over, and loses it; here the speed is taken at the FIRST lift and used if the other finger follows promptly.
 *  - Touching the map catches the glide. The tap that caught a fast glide does not also open whatever pin was passing by.
 * Zooms here are the map's own (MapLibre) numbers; the boost range is given in the app's Leaflet numbers and converted. */
import { leafletToGl } from "../../../shared/basemaps/glBasemap.js";

export const BOOST = { near: leafletToGl(12), far: leafletToGl(4), max: 1.6 }; // 1x at city scale and closer, `max` from continent scale out
export const GLIDE = {
  tau: 0.25,          // seconds: how slowly the speed dies away (travel = speed * tau)
  minSpeed: 1,        // levels per second at the lift; slower is a careful pinch and does not glide
  maxSpeed: 12,
  stopSpeed: 0.05,    // the glide is over when it is this slow
  window: 80,         // ms of finger travel before the lift the speed is measured over
  liftGap: 200,       // ms the second finger may trail the first
  strayPx: 14,        // the trailing finger moved further than this: it is a pan, not a lift
  catchSpeed: 0.8,    // a touch that stops a glide faster than this only stops it
};
const PINCH_THRESHOLD = 0.1; // MapLibre's own: less travel than this is not a pinch
const STEP = 0.02;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* Zoom levels per level of finger travel when zooming out from `zoom`. */
export function zoomOutRate(zoom) {
  return 1 + (BOOST.max - 1) * clamp((BOOST.near - zoom) / (BOOST.near - BOOST.far), 0, 1);
}

/* Zoom change for a pinch that began at `startZoom` with the fingers now at `travel` levels (log2 of the spread ratio). */
export function boostedTravel(startZoom, travel) {
  if (!(travel < 0)) return travel || 0;
  let moved = 0, left = -travel;
  while (left > 0) {
    const d = Math.min(STEP, left);
    moved -= d * zoomOutRate(startZoom + moved);
    left -= d;
  }
  return moved;
}

/* Speed (levels/s, signed) at `liftTime`, from [{ t, z }]. Time the fingers were held still before the lift counts, so it lowers the speed. */
export function releaseSpeed(samples, liftTime) {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let i = samples.length - 2;
  while (i > 0 && samples[i - 1].t >= liftTime - GLIDE.window) i--;
  const dt = liftTime - samples[i].t;
  return dt > 0 ? (last.z - samples[i].z) / (dt / 1000) : 0;
}

/* The furthest out a globe really goes with `lat` in the middle. MapLibre keeps the BALL one size, so its zoom number there is lower than
 * `getMinZoom()` away from the equator; the plain number would sit ABOVE the current zoom and aim the glide backwards. */
export const globeFloor = (minZoom, lat) => minZoom + Math.log2(Math.max(0.05, Math.cos((lat * Math.PI) / 180)));

/* The glide for a lift at `speed`, or null. Near a zoom limit it brakes sooner instead of hitting a wall. */
export function planGlide({ speed, zoom, minZoom, maxZoom }) {
  if (!(Math.abs(speed) >= GLIDE.minSpeed)) return null;
  const v = clamp(speed, -GLIDE.maxSpeed, GLIDE.maxSpeed);
  const target = clamp(zoom + v * GLIDE.tau, minZoom, maxZoom);
  const travel = target - zoom;
  if (!(travel * Math.sign(v) >= 0.02)) return null; // at, or already past, the limit in that direction: a glide has nowhere to go
  const tau = travel / v;
  const seconds = tau * Math.log(Math.abs(v) / GLIDE.stopSpeed);
  const total = 1 - Math.exp(-seconds / tau);
  return {
    zoom: target,
    duration: seconds * 1000,
    easing: (k) => (k >= 1 ? 1 : (1 - Math.exp((-k * seconds) / tau)) / total),
    speedAt: (ms) => Math.abs(v) * Math.exp(-ms / 1000 / tau),
  };
}

const prefersReducedMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } };

/* Wire it to a MapLibre map. Returns { willGlide(), detach() }; `willGlide` is true between the lift and the glide's first frame,
 * so a listener can ignore the `moveend` of the pinch itself and wait for the glide's. */
export function attachPinchGlide(map) {
  const box = map.getContainer(), surface = map.getCanvasContainer(), canvas = map.getCanvas();
  const rateOf = (r) => map.touchZoomRotate.setZoomRate(r);
  let pinch = null;   // { ids, startSpread, startZoom, travel, moved, active, samples, mid }
  let lifted = null;  // { speed, mid, t, id, x, y } — one finger is up, the other may follow
  let pending = 0;    // the animation frame the glide starts on
  let glide = null;   // { plan, t0 } while gliding
  let swallowClickUntil = 0;

  const touchesOf = (e) => Array.from(e.touches).filter((t) => surface.contains(t.target));
  const pairOf = (touches, ids) => { const a = touches.find((t) => t.identifier === ids[0]), b = touches.find((t) => t.identifier === ids[1]); return a && b ? [a, b] : null; };
  const spread = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const middle = ([a, b]) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
  const cancelPending = () => { if (pending) cancelAnimationFrame(pending); pending = 0; };
  const endPinch = () => { pinch = null; rateOf(1); };

  const onStart = (e) => {
    const touches = touchesOf(e);
    if (!touches.length) return;
    cancelPending(); lifted = null;
    if (glide) {
      if (glide.plan.speedAt(performance.now() - glide.t0) > GLIDE.catchSpeed) swallowClickUntil = e.timeStamp + 600;
      glide = null;
      map.stop();
    }
    if (pinch || touches.length < 2) return;
    const pair = [touches[0], touches[1]];
    pinch = { ids: pair.map((t) => t.identifier), startSpread: spread(pair), startZoom: map.getZoom(), travel: 0, moved: 0, active: false, samples: [{ t: e.timeStamp, z: 0 }], mid: middle(pair) };
  };

  const onMove = (e) => {
    if (!pinch) {
      if (lifted) { const t = touchesOf(e).find((x) => x.identifier === lifted.id); if (t && Math.hypot(t.clientX - lifted.x, t.clientY - lifted.y) > GLIDE.strayPx) lifted = null; }
      return;
    }
    const pair = pairOf(touchesOf(e), pinch.ids);
    if (!pair) return;
    const d = spread(pair);
    if (!(d > 0) || !(pinch.startSpread > 0)) return;
    const travel = Math.log2(d / pinch.startSpread), moved = boostedTravel(pinch.startZoom, travel), step = travel - pinch.travel;
    // MapLibre multiplies this same move's finger travel by the rate, which makes its zoom change exactly `moved - pinch.moved`.
    rateOf(Math.abs(step) > 1e-6 ? (moved - pinch.moved) / step : 1);
    pinch.travel = travel; pinch.moved = moved; pinch.mid = middle(pair);
    if (Math.abs(travel) >= PINCH_THRESHOLD) pinch.active = true;
    pinch.samples.push({ t: e.timeStamp, z: moved });
    if (pinch.samples.length > 40) pinch.samples.shift();
  };

  const start = ({ speed, mid }, originalEvent) => {
    const plan = planGlide({ speed, zoom: map.getZoom(), minZoom: globeFloor(map.getMinZoom(), map.getCenter().lat), maxZoom: map.getMaxZoom() });
    if (!plan) { pending = 0; if (!map.isMoving()) map.fire("moveend", { originalEvent }); return; } // already at the limit: release whoever is waiting on willGlide
    // Keep the ground that was between the fingers between them; beside the globe there is no ground, so use the middle of the map.
    const r = canvas.getBoundingClientRect(), p = [mid.x - r.left, mid.y - r.top];
    const around = map.unproject(p), back = map.project(around);
    const onGround = Math.hypot(back.x - p[0], back.y - p[1]) < 2;
    map.easeTo({ zoom: plan.zoom, duration: plan.duration, easing: plan.easing, ...(onGround ? { around } : null) }, { originalEvent });
    pending = 0; // after easeTo: it ends MapLibre's own momentum, whose `moveend` is not the end of this movement either
    const mine = { plan, t0: performance.now() };
    glide = mine;
    map.once("moveend", () => { if (glide === mine) glide = null; });
  };

  let ready = null; // set by onEnd, taken by onEndAfter in the same dispatch
  const onEnd = (e) => {
    ready = null;
    const touches = touchesOf(e);
    if (pinch && !pairOf(touches, pinch.ids)) {
      const speed = pinch.active ? releaseSpeed(pinch.samples, e.timeStamp) : 0;
      const rest = touches.find((t) => pinch.ids.includes(t.identifier));
      lifted = Math.abs(speed) >= GLIDE.minSpeed && !prefersReducedMotion()
        ? { speed, mid: pinch.mid, t: e.timeStamp, id: rest?.identifier, x: rest?.clientX, y: rest?.clientY } : null;
      endPinch();
    }
    if (touches.length || !lifted) return;
    const l = lifted;
    lifted = null;
    if (e.timeStamp - l.t <= GLIDE.liftGap) ready = l;
  };
  // Bubble phase, so MapLibre has already asked for the frame in which it closes the gesture (and starts its own short momentum):
  // this frame callback runs right after that one and takes over.
  const onEndAfter = (e) => {
    const l = ready;
    ready = null;
    if (!l) return;
    cancelPending();
    pending = requestAnimationFrame(() => start(l, e));
  };
  const onCancel = () => { if (pinch) endPinch(); lifted = null; ready = null; cancelPending(); };
  const onClick = (e) => { if (e.timeStamp < swallowClickUntil && surface.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } swallowClickUntil = 0; };

  const opts = { capture: true, passive: true };
  const on = [["touchstart", onStart], ["touchmove", onMove], ["touchend", onEnd], ["touchend", onEndAfter, { passive: true }], ["touchcancel", onCancel], ["click", onClick, { capture: true }]];
  for (const [type, fn, o] of on) box.addEventListener(type, fn, o || opts);
  return {
    willGlide: () => !!pending,
    detach() { cancelPending(); for (const [type, fn, o] of on) box.removeEventListener(type, fn, o || opts); },
  };
}
