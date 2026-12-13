/* The statewide-layer lot notes (lib/statewideLot.js): where the lot came from and how old that copy is (#39/#40), one honest line for a lot the
 * state holds only as an outline, the one-time "owner and value are not published" fact, and the county auditor's link — hidden when it is dead (#45).
 * Renders NOTHING for a county row or a statewide layer that declares no `asOfField`. Module scope; theme tokens only; no DOM dependency. */
import { statewideLotNotes } from "../lib/statewideLot.js";

import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
export default function StatewideLotNote({ county, attrs, testId = "statewide-lot-note", style }) {
  const n = statewideLotNotes(county, attrs);
  if (!n) return null;
  const line = { marginTop: 3 };
  return (
    <div data-testid={testId} style={{ marginTop: 8, fontSize: FONT_SIZE.label, lineHeight: 1.45, color: "var(--text-secondary)", ...style }}>
      {n.source && <div data-testid={`${testId}-source`}>{n.source}</div>}
      {n.blank && <div data-testid={`${testId}-blank`} style={line}>{n.blank}</div>}
      {n.privacy && <div data-testid={`${testId}-privacy`} style={line}>{n.privacy}</div>}
      {n.auditor && (
        <div style={line}>
          <a data-testid={`${testId}-auditor`} href={n.auditor.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontWeight: 600 }}>{n.auditor.label} ↗</a>
        </div>
      )}
    </div>
  );
}
