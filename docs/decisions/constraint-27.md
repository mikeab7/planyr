# Owner product constraint #27

_Backstory moved verbatim out of `/CLAUDE.md` (audit batch H, 2026-11-23). Nothing below was reworded, shortened or removed: the rule in force is still stated in `/CLAUDE.md`, and this file is the full text and history behind it._

---

27. **(2026-10-20) While the Parcels tool is up, the parcels are the TOP of the drawing.** Michael, verbatim: "When I click the parcels tool, the parcels should show above anything that I've got on the screen. Like if I click add county lots, that should show above anything else." "Up" = the Land panel open (docked or floating), Pick county lots, Draw / Split / Combine / Edit corners — one function, `mapStack.parcelsOnTop`. Both the county lots on offer and the plan's own lots (fill, outline, selection weight, setback ring, chips) paint over buildings, markups, callouts, references and every GIS layer, and a press follows that order (in Pick county lots a click on a lot covered by something picks the LOT). It is RENDER ORDER only: nothing stored, no saved layer order touched, no new control, and closing the tool restores the fixed model; the PDF/PNG sheet always shows the normal order. Parcels still never move outside Edit parcels. Do not make it permanent, add a toggle, or reorder saved layers. (B2370480.)

## AMENDED 2026-12-16 — the parcel FILL stays under the elements
Michael: "I just filled a parcel and I tried putting some of my building elements above it, and the layering or ordering feature doesn't work with that. The parcel seems to take precedent in terms of order, regardless of whether I do Control Shift bracket."
Cause: filling a parcel opens the Land panel, which turns `parcelsOnTop` on, and the whole parcel group (fill included) moved above every element, so Bring Forward on a building did nothing visible.
Rule now: the colour fill is drawn by its own group (`parcelFillNodes`, `data-testid="parcel-fills"`) in the NORMAL slot under the setback ring and elements, in every mode. Only outline, casing, setback ring, grab strokes and the blue pick tint go to the top. Render order only; nothing stored.

## AMENDED 2026-12-22 — the parcel FILL stays under the map layers too
Michael: "it looks like the fill is going on top of the layers … I already have the option to draw above plan, but it's kind of inconsistent though … if I didn't have that on, the parcel fill was going over it. So I don't think it should work like that. It should be more consistent."
Cause: the fill painted after the GIS area band, so a filled lot tinted (or, solid, hid) the flood zones unless that layer was lifted with "Draw above plan".
Rule now: aerial, then default-band overlays, then the parcel fill, then GIS area layers, then the lot's lines, then site elements. "Draw above plan" only decides layer versus site elements; it never changes how a layer looks over a lot. The tier is `parcelFill` in `lib/mapStack.js`. The PDF follows by construction. Guards: `test/gisFillOverReference.test.js`, e2e **gis-fill-over-reference**.
