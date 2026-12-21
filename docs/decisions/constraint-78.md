# Owner product constraint #78

78. **(2026-12-21) Overlays NEVER say whether they are scaled:** no map badge, no row line, no panel box, in any state.

Michael, 2026-12-21 (thread "Remove scaled status from overlays"), after a Goose Creek screenshot whose plan showed the bottom-left chip "● Scaled | county GIS":

> "Let's get rid of on the overlays where it says the thing isn't scaled. Let's just get rid of that altogether. And until we do the first scale, you can leave a warning maybe, or not a warning, like I don't want a banner, but like where you say not scaled. But the moment that we scale it in any form or use the auto scale … then you can say it's scaled. Actually, yeah, just get rid of any notes on whether it's scaled or not. I've changed my mind. Nothing."

His final answer is the last sentence: nothing, in any state. The intermediate idea (a quiet "not scaled" until the first scale, then "scaled") was withdrawn in the same message and is NOT built.

As built:
- **Map badge removed.** The Site Planner canvas no longer renders the bottom-left calibration badge in any of its four states ("Scaled · county GIS", "Scaled · calibrated · 1 px = …", "True scale · drawn in feet", "Not calibrated · click to calibrate"). Its placement and measurement plumbing (`calibPlace`, `calibBadgeRef`, `calibBadgeW`) went with it; the toasts and pills that cleared its lifted row now clear only the north arrow and scale bar (`canvasPillBottom` without `calibBottom`). `calibBadgePlacement` / `mapChromeCardStyle` stay in `lib/sheetFurniture.js` as tested pure helpers with no caller in the planner.
- **Overlays panel row:** `overlaySubline` never returns "not scaled" and never `warn: true`. An unscaled PDF reads like a scaled one ("" or "p. N"), an unscaled image reads "Image". An unscaled DXF no longer states its ASSUMED units as fact ("Drawing units · feet" only once it is scaled).
- **Overlays panel Placement:** the amber "This overlay is not scaled" box and the DXF "Units assumed: feet — use Trace a length to confirm." line are gone (`placementPlan` has no `notScaledBox`). An unscaled sheet shows the same scale buttons (Set scale · Trace a length · Match 2 points) and simply no "Scale 1" = …'" line, because its scale is a guess, never shown as a fact.
- **Unchanged:** every way to set a scale; the stored `unscaled` / `unitsAssumed` flags (they still decide whether a ratio is shown); the brief "Scale set to …" toast after the person sets a scale (feedback on their own action, not a status note); the Review Stitcher's own calibration line (a different feature, not an overlay); the amber paint on a MEASUREMENT drawn over a legacy uncalibrated map reference (a measurement-accuracy signal, not an overlay note).

Guards: `test/overlayPanelModel.test.js`, `test/overlaysPanelRender.test.js`, `test/sheetFurniture.test.js` ("constraint #78 — NO scale-status badge on the map"); harnesses `ui-audit/verify-overlays-panel-behaviour.mjs`, `verify-overlays-panel-layout.mjs`, `verify-overlays-panel-live.mjs` assert the absence.
