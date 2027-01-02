/* The "my location" control for MapLibre maps (the /food globe). The SAME behaviour as the Leaflet one
 * (`locateControl.js`) — same state machine, same honest messages, same blue dot with a heading cone, same
 * accuracy circle in real ground metres — rebuilt on MapLibre's control and marker classes and the
 * browser's own geolocation (Leaflet's `map.locate` has no MapLibre twin). Pure pieces are shared:
 * locateHeading.js · locateButtonState.js · locateGeometry.js · locateMe.js. A fix on a phone is never
 * silently dropped: a vague first fix, a revoked permission and a timeout each say so through `onError`. */
import {
  shouldShowAccuracyCircle, formatAccuracyFt, locateErrorMessage,
  isAccuracyUsable, garbageAccuracyMessage, locateAvailability, locateUnavailableTooltip,
} from "./locateMe.js";
import { headingFromOrientation, resolveHeading, smoothHeading } from "./locateHeading.js";
import { nextLocateState, tapAction } from "./locateButtonState.js";
import { accuracyCircleVisible } from "./locateGeometry.js";

const ARROW_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18 -8l-8 18l-2 -8l-8 -2z"/></svg>';
const FIRST_FIX_TIMEOUT_MS = 10000;
const WATCHDOG_MS = 12000;
const HEADING_THROTTLE_MS = 80;
const GLIDE_MS = 600;
const MAX_FIX_ZOOM_GL = 16;            // Leaflet 17 → MapLibre 16
const BLUE = "#1A73E8";
const ACC_SOURCE = "locate-accuracy";
const ACC_LAYER = "locate-accuracy-fill";
const M_PER_PX_Z0 = 40075016.686 / 512; // ground metres per pixel at MapLibre zoom 0, equator

/* Pure: the circle-radius expression that keeps `accuracyM` metres as the map zooms (doubling per level). */
export function accuracyRadiusExpression(accuracyM, latDeg) {
  const px0 = accuracyM / (M_PER_PX_Z0 * Math.cos((latDeg * Math.PI) / 180));
  return ["interpolate", ["exponential", 2], ["zoom"], 0, px0, 24, px0 * 2 ** 24];
}

/* Pure: a lat/lng box ≈ ±accuracy metres round a fix. */
export function fixBounds(lat, lng, accuracyM) {
  const dLat = accuracyM / 111320;
  const dLng = accuracyM / (111320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return [[lng - dLng, lat - dLat], [lng + dLng, lat + dLat]];
}

/* maplibre = the maplibre module; hooks: { onNotice, onError, onFix, onStateChange, isAlive }.
 * Returns { control, button, getState, destroy } — add `control` with map.addControl(control, "top-left"). */
export function createLocateControlGL(maplibre, map, hooks = {}) {
  const onNotice = hooks.onNotice || (() => {});
  const onError = hooks.onError || (() => {});
  const onFix = hooks.onFix || (() => {});
  const onStateChange = hooks.onStateChange || (() => {});
  const isAlive = hooks.isAlive || (() => true);

  let state = "idle";
  let availability = "ready";
  let latest = null;            // { lat, lng, accuracy, coords }
  let orientHeading = null;
  let lastHeadingAt = 0;
  let marker = null, glideTimer = null, watchdog = null, watchId = null;
  let listening = false;

  const container = document.createElement("div");
  container.className = "maplibregl-ctrl maplibregl-ctrl-group maplibregl-ctrl-locate";
  const btn = document.createElement("button");
  btn.type = "button"; btn.setAttribute("data-testid", "locate-me-btn");
  btn.innerHTML = ARROW_SVG;
  container.appendChild(btn);

  const render = () => {
    const blocked = availability !== "ready";
    const tip = blocked ? locateUnavailableTooltip(availability) : ({
      idle: "Find my location", locating: "Finding your location…", following: "Following your location — tap to stop",
      located: "Re-center on my location",
    }[state] || "Find my location");
    btn.title = tip;
    btn.setAttribute("aria-label", blocked ? `Find my location — ${tip}` : tip);
    btn.setAttribute("data-locate-state", state === "idle" && blocked ? "blocked" : state);
    btn.setAttribute("aria-pressed", state === "following" ? "true" : "false");
    btn.style.opacity = blocked ? "0.4" : "";
    btn.style.cursor = blocked ? "default" : state === "locating" ? "progress" : "pointer";
    btn.style.animation = state === "locating" ? "locate-pulse 1s ease-in-out infinite" : "";
  };
  const setState = (event) => {
    const next = nextLocateState(state, event);
    if (next === state) return;
    state = next; render(); onStateChange(state);
  };
  const clearWatchdog = () => { if (watchdog) { clearTimeout(watchdog); watchdog = null; } };

  // ---- marker + accuracy circle ----
  const currentHeading = () => resolveHeading({ orientationHeading: orientHeading, coords: latest && latest.coords });
  const paintCone = () => {
    if (!marker) return;
    const cone = marker.getElement().querySelector(".locate-cone");
    if (!cone) return;
    const h = currentHeading();
    if (h == null) { cone.style.display = "none"; cone.removeAttribute("data-heading"); return; }
    cone.style.display = "block";
    cone.setAttribute("data-heading", String(Math.round(h)));
    cone.style.transform = `rotate(${h}deg)`;
  };
  const removeCircle = () => {
    try { if (map.getLayer(ACC_LAYER)) map.removeLayer(ACC_LAYER); if (map.getSource(ACC_SOURCE)) map.removeSource(ACC_SOURCE); } catch (_) { /* map gone */ }
  };
  const syncCircle = () => {
    if (!latest || !isAlive()) return;
    const show = shouldShowAccuracyCircle(latest.accuracy) && accuracyCircleVisible(latest.accuracy, latest.lat, map.getZoom() + 1);
    if (!show) { removeCircle(); return; }
    const data = { type: "Feature", geometry: { type: "Point", coordinates: [latest.lng, latest.lat] }, properties: {} };
    if (map.getSource(ACC_SOURCE)) {
      map.getSource(ACC_SOURCE).setData(data);
      map.setPaintProperty(ACC_LAYER, "circle-radius", accuracyRadiusExpression(latest.accuracy, latest.lat));
    } else {
      map.addSource(ACC_SOURCE, { type: "geojson", data });
      map.addLayer({
        id: ACC_LAYER, type: "circle", source: ACC_SOURCE,
        paint: { "circle-radius": accuracyRadiusExpression(latest.accuracy, latest.lat), "circle-color": BLUE, "circle-opacity": 0.14, "circle-stroke-color": BLUE, "circle-stroke-opacity": 0.55, "circle-stroke-width": 1, "circle-pitch-alignment": "map" },
      });
    }
  };
  const placeMarker = (first) => {
    if (!marker) {
      const el = document.createElement("div");
      el.className = "locate-marker";
      el.style.width = el.style.height = "64px";
      el.innerHTML = '<div class="locate-cone" style="display:none"></div><div class="locate-dot" data-testid="locate-dot"></div>';
      marker = new maplibre.Marker({ element: el, pitchAlignment: "viewport" }).setLngLat([latest.lng, latest.lat]).addTo(map);
    } else {
      const el = marker.getElement();
      if (!first) { el.classList.add("locate-glide"); clearTimeout(glideTimer); glideTimer = setTimeout(() => el.classList.remove("locate-glide"), GLIDE_MS); }
      marker.setLngLat([latest.lng, latest.lat]);
    }
    syncCircle(); paintCone();
  };
  const clearMarker = () => {
    clearTimeout(glideTimer);
    if (marker) { marker.remove(); marker = null; }
    removeCircle();
    latest = null; orientHeading = null;
  };

  // ---- heading sources ----
  const onOrientation = (e) => {
    const now = Date.now();
    if (now - lastHeadingAt < HEADING_THROTTLE_MS) return;
    const h = headingFromOrientation({ webkitCompassHeading: e.webkitCompassHeading, alpha: e.alpha, absolute: e.absolute === true || e.type === "deviceorientationabsolute" });
    if (h == null) return;
    lastHeadingAt = now;
    orientHeading = smoothHeading(orientHeading, h);
    paintCone();
  };
  const listen = () => {
    if (listening || typeof window === "undefined") return;
    listening = true;
    window.addEventListener("deviceorientationabsolute", onOrientation);
    window.addEventListener("deviceorientation", onOrientation);
  };
  const unlisten = () => {
    if (!listening) return;
    listening = false;
    window.removeEventListener("deviceorientationabsolute", onOrientation);
    window.removeEventListener("deviceorientation", onOrientation);
  };
  const requestCompass = () => {
    try {
      const DOE = typeof DeviceOrientationEvent !== "undefined" ? DeviceOrientationEvent : null;
      if (DOE && typeof DOE.requestPermission === "function") {
        const p = DOE.requestPermission();
        if (p && p.then) p.then((r) => { if (r === "granted") listen(); }).catch(() => {});
        return;
      }
    } catch (_) { /* silent — the cone is an enhancement */ }
    listen();
  };

  // ---- geolocation ----
  const stopWatch = () => { if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch (_) { /* gone */ } watchId = null; } };
  const stopTracking = (event) => { clearWatchdog(); stopWatch(); unlisten(); clearMarker(); setState(event); };
  const stopLocatingKeepIdle = () => { clearWatchdog(); stopWatch(); unlisten(); setState("stop"); };

  const zoomForFix = (f) => {
    try {
      const cam = map.cameraForBounds(fixBounds(f.lat, f.lng, f.accuracy * 2), { maxZoom: MAX_FIX_ZOOM_GL });
      if (cam && Number.isFinite(cam.zoom)) return Math.min(cam.zoom, MAX_FIX_ZOOM_GL);
    } catch (_) { /* fall through */ }
    return MAX_FIX_ZOOM_GL;
  };
  const onFound = (pos) => {
    if (state === "idle" || state === "blocked") return; // stale result after a cancel/stop
    const first = state === "locating";
    if (first) clearWatchdog();
    const accuracy = pos.coords.accuracy;
    if (!isAccuracyUsable(accuracy)) {
      if (first) { stopTracking("error"); onError(garbageAccuracyMessage(accuracy)); }
      return; // a vague mid-track update is simply not drawn
    }
    latest = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy, coords: { heading: pos.coords.heading, speed: pos.coords.speed } };
    placeMarker(first);
    if (first) {
      map.easeTo({ center: [latest.lng, latest.lat], zoom: zoomForFix(latest), duration: 600 });
      setState("found");
      if (!shouldShowAccuracyCircle(accuracy)) {
        const acc = formatAccuracyFt(accuracy);
        onError(acc ? `Location is approximate (accuracy ${acc}) — this looks like a network-based guess, not a GPS fix.` : "Location found, but its accuracy couldn't be read — treat it as approximate.");
      }
      onFix(pos);
    } else if (state === "following" && !map.isZooming?.()) { // mid-pinch or mid-glide: the next fix re-centres, never cut the zoom short
      map.easeTo({ center: [latest.lng, latest.lat], duration: 500 });
    }
  };
  const onLocError = (err) => {
    if (state === "idle" || state === "blocked") return;
    // Once tracking, a timeout (3) or a momentary "position unavailable" (2) is not a failure: the watch keeps retrying.
    if (state !== "locating" && err && (err.code === 3 || err.code === 2)) return;
    stopTracking("error");
    onError(locateErrorMessage(err && err.code));
  };
  const onDragStart = () => { if (state === "following") setState("panned"); };

  btn.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const action = tapAction(state);
    if (action === "cancel") { stopLocatingKeepIdle(); return; }
    if (action === "stop") { stopTracking("tap"); return; }
    if (action === "recenter") {
      if (latest) map.easeTo({ center: [latest.lng, latest.lat], zoom: Math.max(map.getZoom(), zoomForFix(latest)), duration: 500 });
      setState("tap");
      return;
    }
    if (availability !== "ready") { onNotice(locateUnavailableTooltip(availability)); return; }
    requestCompass(); // from the tap itself — iOS requires the gesture
    setState("tap");
    try {
      watchId = navigator.geolocation.watchPosition(onFound, onLocError, { enableHighAccuracy: true, timeout: FIRST_FIX_TIMEOUT_MS, maximumAge: 0 });
    } catch (_) {
      stopLocatingKeepIdle(); onError(locateErrorMessage()); return;
    }
    watchdog = setTimeout(() => {
      if (state !== "locating") return;
      stopLocatingKeepIdle(); onError(locateErrorMessage(3));
    }, WATCHDOG_MS);
  });

  map.on("dragstart", onDragStart);
  map.on("zoomend", syncCircle);

  const readEnv = (permissionState) => ({
    isSecureContext: typeof window === "undefined" || window.isSecureContext !== false,
    hasGeolocation: typeof navigator !== "undefined" && !!navigator.geolocation,
    permissionState,
  });
  availability = locateAvailability(readEnv(undefined));
  let detachPerm = () => {};
  if (typeof navigator !== "undefined" && navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "geolocation" }).then((status) => {
      if (!isAlive()) return;
      const onChange = () => { availability = locateAvailability(readEnv(status.state)); render(); };
      onChange();
      if (status.addEventListener) status.addEventListener("change", onChange); else status.onchange = onChange;
      detachPerm = () => { try { status.removeEventListener ? status.removeEventListener("change", onChange) : (status.onchange = null); } catch (_) { /* gone */ } };
    }).catch(() => {});
  }
  render();

  const control = { onAdd: () => container, onRemove: () => { container.remove(); } };
  return {
    control, button: btn, getState: () => state,
    destroy() {
      clearWatchdog(); detachPerm(); unlisten(); stopWatch(); clearTimeout(glideTimer);
      try { map.off("dragstart", onDragStart); map.off("zoomend", syncCircle); } catch (_) { /* map gone */ }
      if (marker) { marker.remove(); marker = null; }
    },
  };
}
