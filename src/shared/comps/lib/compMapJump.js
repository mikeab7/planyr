/* compMapJump — NEW-1 (owner pick "S1", 2026-12-14: "the comp should have an option to take me to
 * where it is on the map"). The pure half of "Show on map": which comp pins the map draws once a
 * record asked to be shown, and what the map has to SAY about it. Leaflet-free, unit-tested
 * (test/compMapJump.test.js); MapFinder owns the flying and the drawing.
 *
 * The rule: the comp you jumped to is ALWAYS drawn, even when the Comps layer switch is off or a
 * Records filter hides it, and the map says so with a one-line note. The person's own setting is
 * never changed behind their back (the note offers the one click that changes it). */

const hasPoint = (c) => !!(c && c.anchor && Number.isFinite(c.anchor.lat) && Number.isFinite(c.anchor.lon));

/** The comps the map's comp layer draws. `mapComps` is the Records-filtered list, `comps` the full one. */
export function drawnCompsFor({ showCompsLayer, mapComps, comps, shownCompId }) {
  const base = showCompsLayer ? (mapComps || []) : [];
  if (!shownCompId || base.some((c) => c && c.id === shownCompId)) return base;
  const shown = (comps || []).find((c) => c && c.id === shownCompId);
  return hasPoint(shown) ? [...base, shown] : base;
}

/** Why the shown comp would otherwise be hidden: "layer" (Comps switched off), "filter" (a Records
 *  filter leaves it out), or null (it would have shown anyway). Layer wins: it hides everything. */
export function compJumpNote({ showCompsLayer, mapComps, shownCompId }) {
  if (!shownCompId) return null;
  if (!showCompsLayer) return "layer";
  return (mapComps || []).some((c) => c && c.id === shownCompId) ? null : "filter";
}

/** The plain words for each note (PANEL-BREVITY: one line, the fix is the button beside it). */
export const COMP_JUMP_NOTE_TEXT = {
  layer: "Comps are off on the map, showing just this one.",
  filter: "Your Records filters hide this comp, showing it anyway.",
};

/** The zoom a jump lands at: close enough to see the building, never zooming OUT from a closer view. */
export const compJumpZoom = (currentZoom) => Math.max(Number.isFinite(currentZoom) ? currentZoom : 0, 17);
