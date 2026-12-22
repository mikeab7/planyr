/* topRowChip.js — ONE box for the buttons floating at the top right of the plan (3D · View ·
 * Imagery & Layers), so they are always the same height as each other.
 *
 * Owner, 2026-12-22: the vertical margin on View and Imagery & Layers "seems like a little much …
 * those could be thinned down". With a mouse the card stands at the shared `md` control height, the
 * same as a tool button in the rail beside it. On a phone or any touch screen it keeps its earlier,
 * taller box so it stays easy to tap. Text size, icons and side padding are the same in both.
 *
 * The number is the BUTTON inside a card that adds a 1px border top and bottom.
 */
import { CONTROL_H } from "../../../shared/ui/designTokens.js";

const CARD_BORDER = 2;
export const TOP_ROW_CARD_H = Object.freeze({ slim: CONTROL_H.md, touch: 34 });

/** Style for the button inside a top-row card. `roomy` = phone-shaped or touch. */
export function topRowChipBox(roomy) {
  return { boxSizing: "border-box", minHeight: (roomy ? TOP_ROW_CARD_H.touch : TOP_ROW_CARD_H.slim) - CARD_BORDER, padding: "0 11px" };
}
