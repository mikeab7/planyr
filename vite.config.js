import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { transformSync } from "esbuild";
import { buildPage } from "./scripts/sequence-page-bundle.mjs";
import recomputeProbe from "./scripts/vite-plugin-recompute-probe.mjs";
import univerPrune from "./scripts/vite-plugin-univer-prune.mjs";
import spreadsheetPreload from "./scripts/vite-plugin-spreadsheet-preload.mjs";
import plannerPreload from "./scripts/vite-plugin-planner-preload.mjs";
import { UNSAFE_BUILDS } from "./src/app/unsafeBuilds.js";

// The Schedule page (audit batch J3) is committed as a readable bundle, public/sequence/page.js. Vite copies public/
// verbatim, so this minifies the COPY in the build output (a classic script: esbuild keeps top-level names, so
// nothing the harnesses or the shell reach for by name changes). A minify failure fails the build loudly.
function minifySequencePage() {
  let outDir = "dist";
  return {
    name: "minify-sequence-page",
    apply: "build",
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const file = path.join(outDir, "sequence", "page.js");
      if (!fs.existsSync(file)) throw new Error("minify-sequence-page: " + file + " is missing from the build output");
      const code = transformSync(fs.readFileSync(file, "utf8"), { loader: "js", minify: true, charset: "utf8" }).code;
      fs.writeFileSync(file, code);
      // Cache-bust by CONTENT. Cloudflare serves any .js with a 4-hour browser cache no matter what _headers says
      // (measured live 2026-12-14: /sequence/page.js came back max-age=14400 despite its no-cache rule), so an open
      // or returning tab kept running the PREVIOUS Schedule code for hours after a deploy, and an old tab re-saving a
      // newer schedule strips whatever the old code does not know (a "6mo" link lag became "6d"). A ?v=<hash> URL
      // is a new cache key exactly when the bytes change. Done on the build COPY only: the committed index.html and
      // the tests/harnesses that read it keep the plain tag.
      const htmlFile = path.join(outDir, "sequence", "index.html");
      const tag = '<script src="/sequence/page.js"></script>';
      const html = fs.readFileSync(htmlFile, "utf8");
      if (!html.includes(tag)) throw new Error("minify-sequence-page: the page.js script tag is missing from " + htmlFile);
      const v = createHash("sha1").update(code).digest("hex").slice(0, 10);
      fs.writeFileSync(htmlFile, html.replace(tag, `<script src="/sequence/page.js?v=${v}"></script>`));
    },
  };
}

// PDF.js (v6) renders correctly only when it can fetch its support assets at runtime:
// substitute fonts (non-embedded text), CMaps (CID/CJK fonts), an ICC profile (CMYK
// colour), and the WASM image decoders (JBIG2 scanned B&W, OpenJPEG/JPX scans). These
// ship as on-disk folders in pdfjs-dist/ and are NOT in the worker bundle. This plugin
// exposes them at `<base>pdfjs/<folder>/…` — served straight from node_modules in dev,
// emitted into the build output for production — so getDocument's *Url options resolve
// (see src/workspaces/doc-review/lib/pdf.js). Sourcing from node_modules keeps them in
// lock-step with the installed pdfjs-dist version (no committed, drift-prone copies).
const PDFJS_ASSET_DIRS = ["standard_fonts", "cmaps", "iccs", "wasm"];
function pdfjsAssets() {
  const pdfjsRoot = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const MIME = { ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript",
    ".bcmap": "application/octet-stream", ".pfb": "application/octet-stream", ".icc": "application/octet-stream" };
  return {
    name: "pdfjs-assets",
    // Dev: stream each requested file out of node_modules/pdfjs-dist.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || "").split("?")[0];
        const hit = reqPath.match(/\/pdfjs\/([^/]+)\/(.+)$/);
        if (!hit || !PDFJS_ASSET_DIRS.includes(hit[1])) return next();
        const rel = path.normalize(`${hit[1]}/${decodeURIComponent(hit[2])}`);
        if (rel.startsWith("..")) return next();
        const file = path.join(pdfjsRoot, rel);
        fs.readFile(file, (err, buf) => {
          if (err) return next();
          res.setHeader("Content-Type", MIME[path.extname(file)] || "application/octet-stream");
          res.end(buf);
        });
      });
    },
    // Build: emit every file under each folder into <outDir>/pdfjs/<folder>/ verbatim
    // (explicit fileName → no content hashing, so pdf.js's `${url}${name}` paths hold).
    generateBundle() {
      for (const dir of PDFJS_ASSET_DIRS) {
        const abs = path.join(pdfjsRoot, dir);
        let names = [];
        try { names = fs.readdirSync(abs); } catch { continue; }
        for (const name of names) {
          const f = path.join(abs, name);
          if (!fs.statSync(f).isFile()) continue;
          this.emitFile({ type: "asset", fileName: `pdfjs/${dir}/${name}`, source: fs.readFileSync(f) });
        }
      }
    },
  };
}

/* NEW-3 — per-chunk module attribution, written next to the manifest as
 * dist/.vite/chunk-modules.json. The Vite manifest knows the chunk GRAPH but nothing about
 * what is INSIDE a chunk, which is why a failing budget run could only ever say "this chunk
 * grew 20 KB" — a sentence that reads identically for a 20 KB feature and a 20 KB dependency
 * bump, and cost a local build to disambiguate every single time. Rollup already has the
 * answer in `chunk.modules`; this just writes it down. Free (no extra parse, no new
 * dependency) and inert at runtime — nothing in the app reads it.
 *
 * Module ids are made CWD-relative on purpose: the base-ref comparison builds the base commit
 * in a separate git worktree, and absolute paths would make every module look like it moved. */
function chunkModuleStats() {
  return {
    name: "chunk-module-stats",
    generateBundle(_options, bundle) {
      const out = {};
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type !== "chunk" || !fileName.endsWith(".js")) continue;
        const mods = {};
        for (const [id, info] of Object.entries(chunk.modules || {})) {
          const len = info?.renderedLength || 0;
          if (!len) continue;
          const rel = path.isAbsolute(id) ? path.relative(process.cwd(), id) : id;
          mods[rel.replace(/\\/g, "/")] = len;
        }
        out[fileName] = mods;
      }
      this.emitFile({ type: "asset", fileName: ".vite/chunk-modules.json", source: JSON.stringify(out) });
    },
  };
}

/* NEW-2 — the map/geometry vendor closure gets its own chunk.
 *
 * WHAT THIS DOES AND, JUST AS IMPORTANTLY, WHAT IT DOES NOT. It does NOT reduce
 * `siteRouteJsBytes`: the same bytes still download on a Site route, because the planner
 * needs leaflet at first paint and clipper at the road-network dissolve. Anyone reading this
 * as "the planner got lighter" has read it wrong. What it does buy is two real things:
 *   1. `largestChunkBytes` measures the biggest INDIVISIBLE unit the browser must parse and
 *      compile before anything runs. Splitting a 1.7 MB unit into two smaller ones lets that
 *      work interleave instead of blocking as one lump.
 *   2. CACHE INVALIDATION, which is the bigger everyday win. With one chunk, every planner
 *      edit re-hashes the file that also contains leaflet + clipper + esri-leaflet, so a
 *      returning user re-downloads ~310 KB of libraries that did not change. Split out, those
 *      bytes keep their hash across a release and come from cache.
 *
 * Deliberately NARROW. Only the map/geometry closure moves; react/react-dom stay in the
 * shared entry chunk (they are on EVERY route, so a separate chunk would add a request
 * without adding cache stability), and nothing app-owned moves at all. B1064's "do NOT reach
 * for manualChunks" note stands for what it was aimed at — using it to make a route budget
 * LOOK better without making the app faster — which is exactly why the honest limit is stated
 * above rather than claimed away.
 *
 * ⚠ THE TRAP THIS HIT, WRITTEN DOWN SO THE NEXT PERSON DOESN'T PAY FOR IT AGAIN. Rollup's
 * CommonJS interop helper (`\0commonjsHelpers.js`) is shared by every chunk that consumes a
 * CJS dependency. With default chunking it lives in the ENTRY chunk, which every route loads
 * anyway, so it is free. Adding a manual chunk makes that chunk entry-like for the purposes of
 * rollup's dependent-entry grouping, and because the helper is tiny it then gets merged into
 * the new chunk by `experimentalMinChunkSize` — at which point EVERY route statically imports
 * the map vendor chunk to reach a few hundred bytes of interop. Measured: Review 1248.9 →
 * 1557.1 KB, Library 675.1 → 983.3 KB, Scheduler 553.1 → 861.3 KB. That is a straight
 * regression on three routes, and it is invisible unless you look. Pinning the helper to its
 * own `cjs-interop` chunk breaks the merge: the helper stays shared and ~0.3 KB, and the map
 * bytes stay on the routes that actually use a map. */
/* B329408 — TWO vendor chunks, not one. The map itself (leaflet) is needed by every route that shows a map (the Site route, the Spreadsheet's
 * map, Food). The GEOMETRY / GIS closure — esri-leaflet (the ArcGIS layer client), clipper-lib (polygon dissolve / offset) and the terraformer
 * ArcGIS->GeoJSON converter — is needed only where a page draws GIS layers or does polygon math. Held together (as `map-vendor` was) Food
 * downloaded ~130 KB of clipper + esri-leaflet it never calls; split, it fetches only leaflet. Same bytes on the Site route, in one more file. */
const MAP_VENDOR = ["leaflet"];
const GEO_VENDOR = ["esri-leaflet", "clipper-lib", "@terraformer"];
function mapVendorChunk(id) {
  const norm = id.replace(/\\/g, "/");
  // Keep the shared CJS interop helper out of any vendor chunk — see the trap note above.
  if (/commonjsHelpers/.test(norm) && !norm.includes("node_modules")) return "cjs-interop";
  if (!norm.includes("node_modules")) return undefined;
  const after = norm.slice(norm.lastIndexOf("node_modules/") + "node_modules/".length);
  const pkg = after.startsWith("@") ? after.split("/").slice(0, 2).join("/") : after.split("/")[0];
  if (MAP_VENDOR.includes(pkg)) return "map-vendor";
  return GEO_VENDOR.includes(pkg) ? "geo-vendor" : undefined;
}

// Build identifier (short git SHA, timestamp fallback) baked into the bundle so the
// error-telemetry rows (B279) can be traced back to the exact deploy that produced them.
const BUILD_ID = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString().trim() || String(Date.now());
  } catch {
    return String(Date.now());
  }
})();

/* THE DEPLOY'S NAME, SERVED AS A TINY FILE THE APP CAN RE-READ (B1373).
 *
 * `__BUILD_ID__` tells a running tab which build IT is. It could not tell it which build the
 * SERVER now has, so a tab left open across a deploy had no way to know it was out of date —
 * and a build that predates a whole workspace simply has no tab for it and no route to it,
 * which is exactly how the owner's second machine showed no Notes tab and silently fell back
 * to Site. This emits `/version.json` = { build }, served no-store (see public/_headers), so
 * the app can ask "what is live now?" and compare. It is two dozen bytes and it is the only
 * thing that makes "it shipped" checkable from the browser.
 *
 * Emitted in BOTH dev and build: dev serves it from middleware (nothing is written to disk),
 * production writes it into dist/ next to index.html.
 *
 * B1517889 — ALSO carries `supersedes_unsafe`: the short-SHA ids of past builds known to carry a
 * defect serious enough to escalate `buildSkew.js`'s ordinary, dismissible notice into one that
 * re-arms rather than staying dismissed. Sourced from `src/app/unsafeBuilds.js` (append-only,
 * empty by default) so declaring a build unsafe is a deploy-time data change, never a code change
 * to this plugin. */
function buildStamp() {
  const unsafeBuilds = UNSAFE_BUILDS.map((u) => u.build).filter((b) => typeof b === "string" && b.trim());
  const body = () => `${JSON.stringify({ build: BUILD_ID, supersedes_unsafe: unsafeBuilds })}\n`;
  return {
    name: "planyr-build-stamp",
    configureServer(server) {
      server.middlewares.use("/version.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(body());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: body() });
    },
  };
}

// Most Esri ArcGIS services (ArcGIS Online + ArcGIS Server 10.1+) send permissive
// CORS headers, so the county parcel lookup normally works with direct browser
// fetches. If a particular county server blocks CORS, uncomment the matching proxy
// entry below and point that county's URL in src/lib/counties.js at the local path
// (e.g. "/gis-harris/HCAD/Parcels/MapServer/0").
function countyPolygonsVersion() {
  try { return createHash("sha1").update(fs.readFileSync(path.resolve("public/geo/county-polygons.json"))).digest("hex").slice(0, 10); }
  catch { return "dev"; }
}

export default defineConfig(({ command }) => ({
  // Absolute (root) asset paths. Production is Cloudflare Pages served at the domain
  // root (planyr.io) — root-absolute /assets/… URLs resolve identically on every page
  // and avoid the relative-path ambiguity that made a missing chunk easy to mis-serve
  // (B451). The retired GitHub Pages subfolder deploy is the only thing that needed the
  // old relative "./" base; set PLANYR_BASE if a subpath build is ever resurrected.
  base: command === "build" ? (process.env.PLANYR_BASE || "/") : "/",
  // Compile-time constant for error telemetry (B279); read via a typeof guard in
  // src/shared/telemetry/clientErrors.js (falls back to "dev" under dev/test).
  // __COUNTY_POLYGONS_V__ (audit batch E): content hash of public/geo/county-polygons.json, appended as ?v= to its URL so the
  // file can carry a long cache lifetime (a changed file = a new URL = a fresh fetch) instead of revalidating on every visit.
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID), __COUNTY_POLYGONS_V__: JSON.stringify(countyPolygonsVersion()) },
  // A Web Worker is bundled WITHOUT the app's plugins, so the Univer prune has to be named here too (lib/univerFormulaWorker.js
  // reaches the render engine through @univerjs/sheets; unpruned, the engine's lazy language files make the worker un-bundlable).
  worker: { plugins: () => [univerPrune()] },
  build: {
    // Emit dist/.vite/manifest.json — the chunk graph (per-chunk `imports` = static deps,
    // `dynamicImports` = lazy deps, plus each chunk's file name). The performance-budget
    // audit (NEW-8, ui-audit/perf-bundle-audit.mjs) walks it to compute what a given ROUTE
    // actually has to download, which is the number a budget should cap — a per-chunk size
    // table can't tell you that. Inert at runtime: nothing in the app reads the manifest,
    // and Cloudflare Pages just serves it as one more static file.
    manifest: true,
    rollupOptions: {
      output: {
        // NEW-2 — see mapVendorChunk above for what this buys and what it does not.
        manualChunks: mapVendorChunk,
      },
    },
  },
  plugins: [
    react(),
    /* NEW-1 — the VIEW-INDEPENDENT-ONCE detector's build-time instrumentation. Returns a plugin
     * with no hooks unless PLANYR_PROBE=1 is in the environment, so a production build is byte-for-
     * byte unaffected (asserted by test/recomputeProbe.test.js). Never enabled by `npm run build`. */
    recomputeProbe(),
    /* NEW-1 (B2587264) — drop the ~77 unused per-language hyphenation files Univer's render engine would otherwise emit. */
    univerPrune(),
    /* NEW-1 (B2604xxx) — a page opening ON the Spreadsheet starts fetching its chunks at t=0 instead of three hops later (see the plugin's header). */
    spreadsheetPreload(),
    /* B329408 — a page opening ON a plan starts fetching the plan editor's chunk at t=0 (it is its own chunk now; see the plugin's header). */
    plannerPreload(),
    pdfjsAssets(),
    minifySequencePage(),
    chunkModuleStats(),
    buildStamp(),
    // In dev, Vite's SPA fallback would serve the main index.html for /sequence/.
    // This plugin intercepts /sequence/ (and /sequence/index.html) and serves the
    // standalone scheduler HTML directly, matching production Cloudflare behavior.
    {
      name: "serve-sequence-standalone",
      configureServer(server) {
        const file = path.resolve("public/sequence/index.html");
        server.middlewares.use("/sequence", (req, res, next) => {
          const url = req.url ?? "";
          if (url === "/" || url === "" || url === "/index.html") {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(fs.readFileSync(file));
            return;
          }
          // The page's bundle is rebuilt from src/workspaces/scheduler/page/* on every request in dev, so an edit to a
          // page module shows on reload without running `npm run build:sequence-page` (the committed copy in public/ is
          // what the harnesses and the production build use; CI fails if it is stale).
          if (url.split("?")[0] === "/page.js") {
            res.setHeader("Content-Type", "text/javascript; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(buildPage());
            return;
          }
          next();
        });
      },
    },
    // The standalone marketing landing page (public/landing/index.html) is a
    // self-contained document with its own vendored GSAP/Three.js — same standalone
    // model as /sequence/. In dev, Vite's SPA fallback would otherwise serve the main
    // app index.html for a bare "/landing/" directory request; intercept it so the
    // landing page renders. Its assets (/landing/vendor/*) fall through to Vite's
    // static public/ serving. Production (Cloudflare Pages) serves it as a real static
    // file from dist/landing/, so no preview/prod config is needed.
    {
      name: "serve-landing-standalone",
      configureServer(server) {
        const file = path.resolve("public/landing/index.html");
        server.middlewares.use("/landing", (req, res, next) => {
          const url = req.url ?? "";
          if (url === "/" || url === "" || url === "/index.html") {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(fs.readFileSync(file));
            return;
          }
          next();
        });
      },
    },
    // The /privacy/ and /terms/ pages (B1344528) are standalone documents, same model as
    // /landing/ — self-contained HTML, no vendored assets. Same dev-server intercept for the
    // same reason: Vite's SPA fallback would otherwise serve the main app index.html for a
    // bare directory request. Production (Cloudflare Pages) serves each as a real static file
    // from dist/<name>/, so no preview/prod config is needed.
    {
      name: "serve-legal-pages-standalone",
      configureServer(server) {
        for (const name of ["privacy", "terms"]) {
          const file = path.resolve(`public/${name}/index.html`);
          server.middlewares.use(`/${name}`, (req, res, next) => {
            const url = req.url ?? "";
            if (url === "/" || url === "" || url === "/index.html") {
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.end(fs.readFileSync(file));
              return;
            }
            next();
          });
        }
      },
    },
  ],
  server: {
    host: true,
    proxy: {
      // "/gis-harris": {
      //   target: "https://www.gis.hctx.net/arcgis/rest/services",
      //   changeOrigin: true,
      //   secure: true,
      //   rewrite: (p) => p.replace(/^\/gis-harris/, ""),
      // },
      // "/gis-fortbend": {
      //   target: "https://gis.fbcad.org/serverarcgis2/rest/services",
      //   changeOrigin: true,
      //   secure: true,
      //   rewrite: (p) => p.replace(/^\/gis-fortbend/, ""),
      // },
    },
  },
}));
