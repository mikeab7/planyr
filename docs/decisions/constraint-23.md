# Owner product constraint #23

_Backstory moved verbatim out of `/CLAUDE.md` (audit batch H, 2026-11-23). Nothing below was reworded, shortened or removed: the rule in force is still stated in `/CLAUDE.md`, and this file is the full text and history behind it._

---

23. **(2026-10-11) Parcel & setback styling is three objects, one default + one override, and weight is SCREEN PIXELS.** Only the
    parcel boundary, the setback line and the dimension labels are styleable (colour via the full native picker — any hex; weight
    1–6; dashed on/off; labels show · colour · size 8–16 pt). **Weight is screen pixels, constant across zoom** — a 2 px line stays
    2 px at any zoom; the boundary and setback ring never take a zoom factor. Resolution is parcel override → the user's workspace
    default (`profiles.prefs.parcelLook`, private) → built-in; "reset to workspace default" clears the override. A failed write
    reverts and says so — never a change that looks applied but isn't saved. **Out, do not build:** style presets, a no-build band,
    buildable-envelope styling, a swatch palette, a dash-pattern picker. The per-side label toggle waits on edge grouping (B2254145).
    (B2254144.)

**AMENDED 2026-12-17.** Owner: "When I try to change the line weight, it shows in 1px … we don't use fucking pixel, so I don't know why that's even a measurement to use. And then it's already kind of thick as it is, but I can't reduce it any, so I need to have that. And let's actually default it to a little bit thinner than what it is."
- The weight readout shows a bare number, no unit (matches constraint #29, "no unit on line weight"). Internally it is still screen pixels, constant across zoom.
- Range is now 0.25–6 (`LOOK_LIMITS.weightPx`, was 1–6); Standards → Parcels uses the same floor.
- Built-in defaults: boundary 2 → 1.5, setback 1.25 → 1 (`LOOK_BUILTIN`, `SETBACK_LINE`). Parcels or workspace defaults that already store a weight keep it.
- Root cause of "can't reduce it": a SELECTED parcel drew at max(3, weight), and a parcel is always selected while its page (where the style panel lives) is open, so every weight ≤ 3 looked identical. A selected lot now draws at its true weight; the vertex handles carry the selection (B619).
- The dark casing under the boundary / setback / paving lines was a flat +1.4, which kept a thin line looking heavy; it is now `casingWidth(w) = w + min(1.4, 0.7·w)` (unchanged at weight 2 and above).
- Prints: `printStrokeWidth` already scales the on-screen weight to paper (weight 2 → 0.6 pt) with a 0.32 pt floor, so a thinner line prints thinner down to that floor and never vanishes.
- Interplay with B2671417 (#3282, same day): the setback DASH is now a fixed long screen-pixel dash ("12 6" up to weight 2.4), so the thinner setback default keeps a long thin dash rather than a shorter one.
