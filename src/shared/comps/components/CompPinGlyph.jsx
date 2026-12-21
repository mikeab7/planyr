/* CompPinGlyph — the record's own map pin, small, for a list row, a menu row or a legend line, so the
 * symbol learned on the map is the one seen everywhere else (constraint #78). The SVG comes from the
 * ONE drawing (`compMarkerSvg`); it is a fixed, app-authored string with no user text in it. */
import { compMarkerSvg } from "../lib/compMarkerIcon.js";

export default function CompPinGlyph({ comp = null, type = null, state = null, size = 12, style }) {
  return (
    <span aria-hidden="true" data-comp-pin-glyph="1"
      style={{ display: "inline-flex", flex: "none", width: size, height: size, ...style }}
      dangerouslySetInnerHTML={{ __html: compMarkerSvg(comp || type, { size, state }) }} />
  );
}
