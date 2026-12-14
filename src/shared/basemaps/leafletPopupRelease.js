/* Leaflet keeps a CLOSED popup as `map._popup` (QA 2026-12-14, B2671375).
 *
 * WHAT WENT WRONG. Leaflet 1.9.4 sets `map._popup` when a popup opens (`Popup.openOn`) and never
 * clears it when the popup closes. Its keyboard handler (Map.Keyboard `_onKeyDown`, listening on
 * `document` while the map has keyboard focus) treats Escape as "close the popup" whenever
 * `map._popup` is set — so after ANY layer card has opened once (a jurisdiction card, a flood
 * identify, an OSM pole), every later Escape on that map is "used" on an already-closed popup and
 * `DomEvent.stop` swallows it. Nothing on `window` hears Escape again: on planyr.io the Map's
 * "Drop a pin" mode and its "Pin dropped" bar stopped clearing on Escape (measured: the event
 * reached `document` bubble and never `window`; the stack ended in Leaflet's `_onKeyDown`).
 *
 * THE FIX. When a popup closes, forget it if it is still the map's current one. Leaflet only ever
 * reads `_popup` to close it or to auto-close it before opening another, so a `null` for a
 * closed popup changes nothing else. Installed once for every map via `L.Map.addInitHook`.
 * `forgetClosedPopup` is the pure rule (unit-tested in node without Leaflet). */

export function forgetClosedPopup(map, popup) {
  if (!map || !popup || map._popup !== popup) return false;
  map._popup = null;
  return true;
}

const INSTALLED = Symbol.for("planyr.leafletPopupRelease");

export function installLeafletPopupRelease(L) {
  if (!L || !L.Map || L.Map[INSTALLED]) return false;
  L.Map[INSTALLED] = true;
  L.Map.addInitHook(function addPopupRelease() {
    this.on("popupclose", (e) => { forgetClosedPopup(this, e && e.popup); });
  });
  return true;
}
