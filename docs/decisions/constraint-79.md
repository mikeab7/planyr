# Owner product constraint #79

79. **(2026-12-21) Comp and supply pins follow a building through its life: ONE teal diamond whose FILL means only how leased it is; a proposed building has a DASHED outline, a building under construction wears a yellow-and-black BARRICADE RIM, and the pin stays the size it has always been.**

## What the owner decided, in order

- 2026-11-27, four colour directions shown on real planyr.io map captures (A Ripen, B Fill up, C Two families, D Heat). 2026-12-14: he picked **B, "Fill up"**: every building is the same teal and how full the diamond is shows how leased it is.
- 2026-12-14, on the first under-construction look (a striped fill): "the fill seems off on the under construction". The stripes read as a partly leased building. **The fill means ONLY leased / pre-leased, never construction.** Same message: a sale "should just be a sale comp": a plain navy square with no fill meaning.
- 2026-12-21: "I like proposed with dashed outline. That makes sense. That's intuitive." And for under construction: "we could use an insignia or something, or like some sort of actual marker for under construction ... like a picture within a picture, like a hammer, or I mean that's just an idea".
- 2026-12-21, round 1 (tower crane over the pin, hard hat on the top corner, barricade rim, hammer on a corner badge; eight more ideas drawn and cut): "Ooh, I like the barricade [rim], actually. Let's do that. Or I guess either D. But like, let's improve the hammer icon ... should we put the hammer in the center of the icon? ... you could combine the barricade rim in some way."
- 2026-12-21, round 2 (1 rim alone, 2 tape on the top edges only, 3 rim + centre hammer, 4 rim + hammer badge, 5 centre hammer, 6 redrawn hammer badge, 7 work-zone sign): **"Okay, I like item 1. Let's do that. But let's not make them much bigger than today's [pins]. I mean, honestly, yeah, they should be the same size as today's [pins]."**

Mockups: https://claude.ai/artifact/G9agSGtRVzLmqw4wjZhnAu (colour directions) and https://claude.ai/artifact/K8pc3nEN2csgubKVpUkFuu (under-construction mark, rounds 1 and 2).

## The rule

| Record | Pin |
|---|---|
| Under construction, status Planned | white diamond, DASHED teal outline |
| Under construction (any status but Planned / Delivered) | diamond with the yellow-and-black barricade rim |
| Available space, or an under-construction record marked Delivered | white diamond, heavy solid teal outline |
| Lease | solid teal diamond |
| Building sale | plain navy square |
| Land sale | sand triangle |

- **Fill = share leased or pre-leased, and nothing else.** Under construction / proposed / delivered: `ucPreleasedPct`. Available space: the share of the building NOT on the market (`1 - leaseSizeSf / bldgSizeSf`) when both sizes are known, otherwise empty (nothing is claimed). A share strictly between empty and full is held inside `PARTIAL_FILL_BAND` so a sliver never reads as empty or full.
- **Size: 14 resting, 17 selected (B1628912), unchanged.** Nothing is drawn outside the pin's own box: the barricade rim replaces the outline, it is not added around it.
- One teal for every building record (`PIN.building`). `compMarkerColor` (parcel outline, KML tint) follows: teal for under construction / available / lease, navy for a sale, brown for land.
- The same drawing is the dot in the Records list, the supply record's badge, the Log supply menu rows, and the pin key behind the ⓘ on the Comps row of Imagery & Layers › Your Data.

## Not chosen (do not bring back without a new decision)

Colour directions A, C, D. A striped or hatched construction FILL. The little flag, the inner dashed ring, a dashed "tape" outline in teal. Tower crane, hard hat, hammer in the centre, hammer on a corner badge, rim + hammer combinations, tape on the top edges only, the work-zone sign. A pin larger than today's.

## Code and guards

`src/shared/comps/lib/compMarkerIcon.js` (`compPinState`, `compMarkerSvg`, `PIN`, `PIN_LEGEND`), `src/shared/comps/components/CompPinGlyph.jsx`, the pin key in `LayerPanel.jsx` (`SimpleCheckRow` `pinKey`). Tests: `test/compMarkerIcon.test.js`.

**Pin key button (2026-12-21):** the ⓘ on the Comps row takes the row caret's box (`ROW_END_BTN` in `LayerPanel.jsx`) so the Map landing surface stays inside its control-signature budget; do not give it its own padding or height.

## Amended 2026-12-21 (later): records on one spot sit side by side, no count badge (B2671434)

Michael, after seeing the new pins live: "I don't like the 2 on the map … It just kind of throws everything off. And really, you could just put them next to each other because they're really not any different from like a zoomed out lens."

- A stack made ONLY of comp / supply records draws as a tight row centred on the true point (`rowOffset`, `ROW_STEP`, at most `ROW_MAX` across, then a second line). Every member is visible and clickable; no count badge, no fan, no tether.
- This relaxes B2671329's "every pin on its own coordinate" for comps only: the row is one pin-width per step, so the drift against the aerial is about half a pin (the 2026-11-24 complaint was a 38 px nudge).
- A stack that holds a site pin or a note keeps the count badge and the fan: those pins are several times bigger and would cover each other in a row. Not asked for, not changed.
- Code: `src/workspaces/site-planner/lib/pinCluster.js` (`isCompRow`, `rowOffset`, `pinPlacement`). Guard: `test/pinCluster.test.js`.
