# One shared full-window canvas for the Map's hand-drawn layers (2026-12-21)

**Rule.** The Map's state/country lines (`adminBoundaryLayer.js`) and city names (`placeNamesLayer.js`) draw into ONE canvas owned by `src/shared/basemaps/mapCanvasHost.js`. A new layer that needs a full-window canvas joins that host (`joinCanvasHost(map, id, order, prepare)`); it never creates its own.

**Why.** Michael's Chrome tab read about 1.1 GB. Measured in a cloud Chromium at a 2.15 pixel ratio with stand-in tiles: most of the creep with zooming and panning is Chrome's own reclaimable tile caching (a bare Leaflet page with none of our code does the same, and gives it back under memory pressure). Our own fixed cost was the Map's two redrawn full-window canvases: each held about 120 MB of renderer memory plus 45 to 90 MB of graphics memory (shrinking both to 1 px took the tab from 520 MB to 290 MB). Merging them saved about 220 MB in the same rig (start 561 to 439 MB renderer, after zoom and pan 1138 to 1031, after forced memory pressure 837 to 707; graphics 374 to 269). Turning the sharper (retina) tiles off was measured too and saves only about 12%, so tile sharpness is NOT a lever and was not touched.

**Contract.** A painter's `prepare(ts)` returns `{ ink, busy, paint(ctx, size), finish() }`. The host sizes and clears the canvas only while some layer has ink and hands it back at 1 px otherwise (zoom 14 and up, a hidden map), runs painters in `order` (lines 0, names 1) inside `ctx.save()/restore()`, and runs every `finish()` after painting. The canvas lives in the `placenames` pane (z 260); the state-line pane (z 250) stays as that layer's data-attribute and zoom-clock host and holds no canvas.

**Picture.** Identical to the two-canvas version except where a name overlaps a line: one canvas blends them instead of compositing two, a rounding-level difference (worst channel 3 of 255, 0.17% of map-landing pixels). The map-landing baselines were re-authored by CI for that reason.

Guards: repo-root `test/` **ownCanvasBudget**, **rasterTrackerTeardownGuards**; e2e **own-canvas-budget** (asserts ONE canvas); ui-audit **verify-admin-boundaries**, **verify-place-names**.
