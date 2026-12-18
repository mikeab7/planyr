# Owner product constraint #71

71. **(2026-12-17) A fill the person CHOSE paints as exactly that colour.**

Michael, 2026-12-17, Goose Creek / PII-III - Walmart: he used the colour picker's eyedropper to match an element's fill to the green fill of the architect's site plan overlay beneath it, and it did not match.

Cause (read from the code): the type textures are inked in FIXED colours over (landscape hatch lines, trailer diagonals, sidewalk dots) or instead of (the pond's radial water gradient at 80%) the fill, so over a chosen colour they darken or replace it. Fix: `elStyle` reports `hatch`/`pattern`/`cartoWater` only while the fill is still the built-in colour (`fillIsChosen`); a chosen fill, from the element, a project/account default or an eyedropper pick, paints flat at its own fill opacity (a pond also drops its water-surface tint; its ring outlines stay). Every consumer (canvas, print, KMZ, thumbnail) reads `elStyle`, so they agree.
