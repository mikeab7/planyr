# Owner product constraint #81

81. **(2026-12-22) A trailer row's label is edged in the colour the row really paints, whatever that colour is.**

Michael, 2026-12-22 (thread "Make trailer parking label stand out"), about the one-line "50′ Trailer Parking · 150 trailers" label:

> "what can we do for the text that says 50-foot trailer parking 150 trailers? … right now it kind of just blends in with the trailer parking a little bit because there's gray lines dividing it. So it's just not the best look."

Four looks were shown on the real Goose Creek plan (screen light/dark, far/close, slanted, upright, short and back-to-back rows, and the printed sheet): A paving halo, B a gap in the stalls (recommended), C white chip, D dark tag. **He picked A:**

> "let's ship option A … I want to make sure that … the halo works for whatever the background color … if that changes ever, that should still work, right?"

As built (`lib/trailerLabelHalo.js`):
- Each letter gets a thin edge (half the font size, straddling the glyph) in the row's OWN fill, painted under the letters, so the stall lines stop just short of the text. The label's size, weight, position and wording are unchanged; the stall lines themselves are not softened (2026-12-18: "by lighter i only meant the dividing line").
- The colour is NEVER fixed. It is the fill the row actually paints, resolved exactly as the canvas resolves it (`trailerPrintLook` over `elStyle`): the touching truck court's grey, the plan default paving, a plan-wide trailer colour, or a fill the person chose on the row (#71). The ink (dark or white) is picked against that same fill, so a dark court gets white text with a dark edge.
- A faded fill carries its opacity onto the edge; a row with no solid fill (none, fully transparent, an unreadable colour) gets no edge and the plain label.
- Screen and PDF/PNG sheet are one render (PDF-PARITY).

NOT chosen: B gap in the stalls, C white chip, D dark tag. Car parking fields carry no canvas label (`NO_LABEL`), so this does not apply to them.

Guards: `test/trailerLabelHalo.test.js`. Mockup page: https://claude.ai/artifact/3sjnHx3iXUjSaN1rFSDmSf.
