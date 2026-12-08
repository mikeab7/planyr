/* loadMaplibre — the ONE lazy import of MapLibre GL for the maps that ARE MapLibre (the /food globe).
 * ~800 KB, so it is `import()`ed on first use and never rides an entry bundle. Sets the worker file
 * explicitly (B2671297: MapLibre 6 otherwise looks for a file the build never emitted) and registers the
 * aerial tile protocol. Resolves to the maplibre module. */
import { registerAerialProtocol } from "./aerialProtocol.js";

let loading = null;
export function loadMaplibre() {
  if (!loading) {
    loading = (async () => {
      const [mod, { default: workerUrl }] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ]);
      const ml = mod.default && mod.default.Map ? mod.default : mod;
      if (typeof ml.setWorkerUrl === "function") ml.setWorkerUrl(workerUrl);
      registerAerialProtocol(ml);
      return ml;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}
