# Owner product constraint #61

61. **(2026-11-24) An UNFILLED, UNHATCHED shape is clickable ONLY on its visible outline.** Michael: "If something has no fill or hatch I shouldn't be able to click on it where fill / hatch would be, only on its visible part."

- Applies to closed markups (polygon, rect, ellipse, cloud) and area measurements; hover and right-click share the same hit area (the declarative `pointerEvents`).
- Any visible fill (even very low opacity) or a hatch keeps the whole interior clickable.
- Lock no longer matters. This supersedes the 2026-09-07 owner report that made every UNLOCKED unfilled shape grab by interior (B920/NEW-1); the earlier fix had said locked-only.
- Already outline-only before this change: parcels (B420), setbacks (grab band). Always filled (interior stays clickable): site elements (fill opacity floor), easements/encumbrances (hatch pattern).  [easements/encumbrances amended 2026-12-22, see below] Text boxes and callouts keep B142 (whole box).
- The Review module's shared picker (`src/shared/markup/hitTest.js`) was NOT changed; this constraint was given for the Site Planner canvas.
- Code: `grabsWholeBody` in `markupPick.js`, `measureGrabsInterior` in `measureHit.js`, `closedHitPE` in `SitePlanner.jsx`.

## Amended 2026-12-22 — encumbrances and easements follow the same rule
- Owner (Grand Port, Concept A): an encumbrance at 0% fill ("CCID 3 – Tract I", a boundary around the whole site) caught every press, drag and double-click in its empty inside. Encumbrances and easements had been exempted as "always filled"; they are not.
- Now `markupHitModel` reads `grabsWholeBody(encumbranceStyle(m))` / `grabsWholeBody(easementStyle(m))`, and the canvas sets `pointerEvents` "all" vs "stroke" off the same predicate. An untouched encumbrance/easement still carries its default hatch, so it still grabs by body.
- Both kinds keep the fat invisible grab band on their line (`MK_HIT_PX`). Spec: `e2e/unfilled-click-through.spec.js`; unit: `test/markupPick.test.js`.
- Not changed: parcels (outline-only already, B420); how wide the selection highlight looks (other thread).
