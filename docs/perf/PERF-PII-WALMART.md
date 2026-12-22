# "PII - Walmart" — dragging a building took 0.3 s a frame (problem report bf1424d8, 2026-12-22 22:20Z)

**Report.** The owner pressed "something was slow" on `PII - Walmart` (site `smxy44ohgndk`, build `95cefa9`, no description). The capture arrived intact
(`public.problem_reports` bf1424d8 + 6 `event:perfcap` rows): ~286 s of tab life, **212 long tasks / 31.2 s blocked, worst 838 ms**, heap 553 MB, 58 edits.
Database health around it was clean (no 5xx, steady traffic): the cost was in the tab.

**Names, resolved.** Minified attributions (build `95cefa9`, source map): `_S` = React-DOM `dispatchDiscreteEvent` (a click / key / pointer-up and the render it
flushes), `Y` = the React scheduler's `performWorkUntilDeadline` (a render started by a pointer MOVE), `MessagePort.onmessage:SitePlanner:10` = `lib/runChunked.js:35`
(a grading slice). Most of the 31 s was `Y`: renders during drags.

**Cause.** `lib/parkingRoadTrim.js` (road-traced parking, constraint #63, reworked 12-21 and 12-22: drive along the road, loop, row-end islands) asked Clipper
"how much of this stall is inside the road's keep-out?" once per stall, three times over (~2,000 clips per trim), and the trim was computed **twice per pointer move**
(the drawing in `roadNetBuild`, the count in `siteMetrics`). The attached car lot moves with its building, so every frame of a building drag paid ~0.3 s.

**Fix.** (1) `coverer(paths)`: the same answer as `areaOf(meet([rect], paths))` bit for bit (`test/parkingCoverer.test.js`, seeded random regions incl. holes and
touching edges), cheap for the stalls no region edge touches; Clipper only for the few an edge crosses. (2) `roadTrimOf` is remembered per field object and settings
object, keyed on a hash of the road rings it looks at (`test/parkingTrimMemo.test.js`), so the drawing and the Yield share one answer.

**Measured** (`ui-audit/perf-pii-session.mjs`, the owner's plan fixture `ui-audit/fixtures/goose-creek-pii-walmart.json`, real pointer drags, Chromium on xvfb, his viewport and
pixel ratio; "blocked" = long-task ms):

| step | 12-18 build | 12-21 23:45 | `95cefa9` | fixed |
|---|---:|---:|---:|---:|
| building drag out and back | 2.3 s | 5.1 s | 5.6 - 8.9 s (worst task 590 ms) | 2.5 - 3.2 s (worst task 218 ms) |
| whole run, all steps | n/a | n/a | 17.5 s (worst 441 ms) | 5.3 s (worst 221 ms) |

Not reproduced: the 553 MB heap (a forced-GC heap after the same drags is ~35 MB; peak during a drag ~130 MB in both); that reading is mostly un-collected garbage and Chrome's own tile caches.

Re-run: build with `vite build --sourcemap`, serve it, `npm run perf:pii -- --label x --out f.json [--profile]`, then `node ui-audit/profile-callers.mjs f.cpuprofile <dist>` to see which of our
functions the Clipper / React time belongs to.
