/* foodMapProbe — the read/drive handle browser harnesses get as `window.__foodMap` (set ONLY when `window.__PLANYR_E2E`).
 *
 * The Food map used to be Leaflet, and a dozen harnesses (ui-audit/verify-food-*.mjs, the e2e specs) were written against
 * its small, stable vocabulary: `latLngToContainerPoint`, `getZoom`, `setView`… This is that vocabulary over the MapLibre
 * globe, in LEAFLET ZOOM NUMBERS (what every harness already expects), so they keep working unchanged. `.gl` is the real
 * MapLibre map for anything new. Nothing in the app reads this. Pure: takes the map, touches nothing global. */
import { leafletToGl, glToLeaflet } from "../../../shared/basemaps/glBasemap.js";

const asLngLat = (ll) => (Array.isArray(ll) ? [ll[1], ll[0]] : [ll.lng ?? ll.lon, ll.lat]);

export function createFoodMapProbe(map) {
  const point = (p) => ({ x: p.x, y: p.y, distanceTo(o) { return Math.hypot(p.x - o.x, p.y - o.y); } });
  const container = () => map.getContainer();
  return {
    gl: map,
    getZoom: () => glToLeaflet(map.getZoom()),
    getMinZoom: () => glToLeaflet(map.getMinZoom()),
    getCenter: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    getSize: () => ({ x: container().clientWidth, y: container().clientHeight }),
    getContainer: () => container(),
    latLngToContainerPoint: (ll) => point(map.project(asLngLat(ll))),
    containerPointToLatLng: (p) => { const q = Array.isArray(p) ? { x: p[0], y: p[1] } : p; const c = map.unproject([q.x, q.y]); return { lat: c.lat, lng: c.lng }; },
    setView: (ll, z) => { map.jumpTo({ center: asLngLat(ll), ...(z != null ? { zoom: leafletToGl(z) } : null) }); },
    setZoom: (z) => { map.jumpTo({ zoom: leafletToGl(z) }); },
    flyTo: (ll, z, opts = {}) => { map.flyTo({ center: asLngLat(ll), ...(z != null ? { zoom: leafletToGl(z) } : null), ...(opts.duration != null ? { duration: opts.duration * 1000 } : null) }); },
    panBy: (off) => { map.panBy(off, { duration: 0 }); },
    invalidateSize: () => { map.resize(); },
    getBounds: () => { const b = map.getBounds(); return { getSouth: () => b.getSouth(), getNorth: () => b.getNorth(), getWest: () => b.getWest(), getEast: () => b.getEast() }; },
    on: (...a) => map.on(...a), off: (...a) => map.off(...a), once: (...a) => map.once(...a),
  };
}
