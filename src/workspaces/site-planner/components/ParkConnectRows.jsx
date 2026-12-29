import { useEffect, useState } from "react";
import { FONT_SIZE, SPACE } from "../../../shared/ui/designTokens.js";
import { SegmentedControl } from "../../../shared/ui/controls.jsx";
import { TABULAR_NUMS } from "../../../shared/theme/typography.js";
import { commaInt as f0 } from "../../../shared/units/numberFormat.js";
import { ROAD_SELECT_STYLE } from "./PropFields.jsx";
import { CROSS_EVERY_MIN_FT } from "../lib/parkingConnect.js";
import { MAX_DIM } from "../lib/plannerConstants.js";
import { Row, Box, PANEL_VALUE_W, linkBtn } from "./parkingPanelParts.jsx";

/* How a car lot's aisles connect (owner, 2026-12-22; lib/parkingConnect.js), under Islands in the STALLS section: what sits at the row ends, whether cross aisles
 * break long rows, and the longest a row may run between them (400 ft unless he types another). A lot saved before this keeps its layout; `offer` shows what
 * joining its aisles would do to the count BEFORE anything changes. Presentational, module scope. */
const WIDE_W = PANEL_VALUE_W + 30;
const small = { fontSize: FONT_SIZE.label, color: "var(--text-secondary)", margin: `${SPACE.xxs}px 0 ${SPACE.xs}px`, fontVariantNumeric: TABULAR_NUMS };

function ConnectOffer({ now, signature, action, compute, onApply }) {
  const [next, setNext] = useState(null);
  useEffect(() => {                                   // worked out once the lot sits still, never on a drag move
    setNext(null);
    const t = setTimeout(() => setNext(compute()), 300);
    return () => clearTimeout(t);
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  if (next == null || next === 0) return null;
  return (
    <div data-testid="park-connect-offer" style={{ ...small, display: "flex", justifyContent: "space-between", gap: SPACE.md }}>
      <span>{f0(now)} stalls now, <b style={{ color: "var(--text-primary)" }}>{f0(now + next)}</b> with them</span>
      <button type="button" data-testid="park-connect-apply" style={linkBtn} title="Add a drive aisle across both ends of the rows, so no aisle dead-ends, and a cross aisle where the rows run long" onClick={onApply}>{action}</button>
    </div>
  );
}

export function ParkConnectRows({ ends, every, disabled, note, offer, onEnds, onCross, onEvery }) {
  return (
    <>
      <Row name="Row ends" testid="row-ends" title="What sits at the two ends of the rows">
        <select data-testid="park-row-ends" aria-label="Row ends" disabled={disabled} style={{ ...ROAD_SELECT_STYLE, width: WIDE_W, flex: "0 0 auto" }} value={ends} onChange={(e) => onEnds(e.target.value)}>
          <option value="drive">Drive aisle</option>
          <option value="backout">Back-out space</option>
          <option value="none">Stalls to the edge</option>
        </select>
      </Row>
      <Row name="Cross aisles" testid="cross-aisles" title="Break long rows with an aisle across them">
        <SegmentedControl aria-label="Cross aisles" data-testid="park-cross-aisles" value={every > 0 ? "on" : "off"} onChange={(k) => onCross(k === "on")}
          accent="var(--surface-selected)" onAccent="var(--text-primary)" style={{ width: WIDE_W }} segmentStyle={{ flex: 1 }}
          options={[{ key: "off", label: "Off", testid: "park-cross-aisles-off", disabled }, { key: "on", label: "On", testid: "park-cross-aisles-on", disabled }]} />
      </Row>
      {every > 0 && (
        <Row name="At most every" unit="ft" testid="cross-aisle-every" title="The longest a row may run before a cross aisle; the aisles are spaced evenly">
          <Box testid="park-cross-aisle-every" ariaLabel="Cross aisle at most every" value={every} min={CROSS_EVERY_MIN_FT} max={MAX_DIM} step={10} coarse={50} onCommit={(n) => { if (Number.isFinite(n) && n > 0) onEvery(n); }} />
        </Row>
      )}
      {note && <div data-testid="park-connect-note" style={small}>{note}</div>}
      {offer && <ConnectOffer {...offer} />}
    </>
  );
}
