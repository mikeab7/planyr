import { CONTROL_H, FONT_SIZE, SPACE } from "../../../shared/ui/designTokens.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { SegmentedControl } from "../../../shared/ui/controls.jsx";
import { TABULAR_NUMS } from "../../../shared/theme/typography.js";
import { commaInt as f0 } from "../../../shared/units/numberFormat.js";
import Collapse from "./Collapse.jsx";
import { ROAD_SELECT_STYLE } from "./PropFields.jsx";
import { ParkConnectRows } from "./ParkConnectRows.jsx";
import { MAX_DIM } from "../lib/plannerConstants.js";
import { Row, Head, Box, ParkingStats, SetbackRow, PANEL_VALUE_W, unitStyle, linkBtn } from "./parkingPanelParts.jsx";

/* CarParkingPanel — the ONE Properties body for a rectangular car parking lot (owner, 2026-12-22, artifact "Car parking
 * panel: top three numbers", round 3, "ship everything else"; constraint #82). Same layout as TrailerPanel:
 *
 *   Stalls · Area · Rows (shared ParkingStats; Rows is the − n + counter, so there is no "Stall rows" line below) ·
 *   STALLS (Stall depth, Stall width, Drive aisle, Setback from road, the near-edge Stalls | Aisle switch, Islands) · OVERALL (Length,
 *   Width, Rotation, with ° OUTSIDE the box like ft) · GRADE (folded, Slope) · APPEARANCE · Pin / Reshape (or Reset to rectangle) / Split rows / Delete.
 *
 * Gone on purpose: the "Module" line, the "Stall rows" line, the basis line + "Standards ↗" (a ⚙ beside ✕ replaces
 * it), the "Standards → Colors" line, the ADA tick and Pad elevation (owner, 2026-11-24, "only Slope makes sense";
 * both still show while a lot already carries one, so a stored value can be cleared, never stranded).
 * The near-edge switch is NEUTRAL grey, not the site green ("the button for near edge doesn't need to be green").
 * Islands keep every control constraint #72 promises (kind, value, ends, readout).
 *
 * Presentational and module scope (MODULE-SCOPE-COMPONENTS): every number arrives computed and every change is a
 * callback into the planner's own writers (history, relayout and sync unchanged). */

const btn = (danger) => ({ height: CONTROL_H.md, padding: `0 ${SPACE.xl}px`, borderRadius: RADIUS.sm, cursor: "pointer", fontFamily: "inherit", fontSize: FONT_SIZE.control, fontWeight: 600,
  border: `1px solid ${danger ? "var(--danger-text)" : "var(--border-strong)"}`, background: "transparent", color: danger ? "var(--danger-text)" : "var(--text-primary)" });
const WIDE_W = PANEL_VALUE_W + 30;
const checkLabel = { display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: FONT_SIZE.control, color: "var(--text-primary)", cursor: "pointer", minHeight: 32 };

export const ISLAND_KIND_LABEL = { spacing: ["Most stalls in a run", ""], perRow: ["Islands per row", ""], percent: ["Islands as % of lot", "%"] };

export function CarParkingPanel({ stats, stalls, nearEdge, islands, connect, setback, overall, grade, appearance, footer }) {
  const isl = islands;
  const islLab = isl.kind !== "none" ? ISLAND_KIND_LABEL[isl.kind] : null;
  return (
    <div data-testid="car-parking-panel">
      <ParkingStats countLabel="Stalls" count={stats.count} areaSf={stats.areaSf}
        rows={stats.rows} minRows={stats.minRows ?? 1} onRows={stats.onRows} testidPrefix="park" />

      <Head section="stalls" right={<button type="button" style={linkBtn} title="Make this lot's stall depth, stall width, drive aisle, road setback, row ends and cross aisles the plan standard for new parking" onClick={stalls.onSetStandard}>Set as standard</button>}>Stalls</Head>
      <Row name="Stall depth" unit="ft" testid="stall-depth">
        <Box testid="park-stall-depth" ariaLabel="Stall depth" value={stalls.stallDepth} min={8} max={60} step={1} coarse={5} onCommit={stalls.onStallDepth} />
      </Row>
      <Row name="Stall width" unit="ft" testid="stall-width">
        <Box testid="park-stall-width" ariaLabel="Stall width" value={stalls.stallW} min={6} max={30} step={0.5} coarse={1} onCommit={stalls.onStallW} />
      </Row>
      <Row name="Drive aisle" unit="ft" testid="drive-aisle">
        <Box testid="park-drive-aisle" ariaLabel="Drive aisle" value={stalls.aisle} min={0} max={80} step={1} coarse={5} onCommit={stalls.onAisle} />
      </Row>
      <SetbackRow {...setback} />
      <Row name={nearEdge.label} testid="near-edge" title={nearEdge.title}>
        <SegmentedControl aria-label={nearEdge.label} data-testid="park-near-edge" value={nearEdge.flipped ? "aisle" : "stalls"} onChange={(k) => nearEdge.onChange(k === "aisle")}
          accent="var(--surface-selected)" onAccent="var(--text-primary)"
          style={{ width: WIDE_W }} segmentStyle={{ flex: 1 }}
          options={[
            { key: "stalls", label: "Stalls", testid: "park-near-edge-stalls", disabled: nearEdge.disabled, title: nearEdge.disabled ? nearEdge.disabledReason : `Stalls ${nearEdge.where}` },
            { key: "aisle", label: "Aisle", testid: "park-near-edge-aisle", disabled: nearEdge.disabled, title: nearEdge.disabled ? nearEdge.disabledReason : `Aisle ${nearEdge.where}` },
          ]} />
      </Row>
      <Row name="Islands" testid="islands">
        <select data-testid="park-islands-kind" aria-label="Parking islands" style={{ ...ROAD_SELECT_STYLE, width: WIDE_W, flex: "0 0 auto" }} value={isl.kind} onChange={(e) => isl.onKind(e.target.value)}>
          <option value="none">None</option>
          <option value="spacing">Stalls between islands</option>
          <option value="perRow">Islands per row</option>
          <option value="percent">% of lot as islands</option>
        </select>
      </Row>
      {islLab && (
        <Row name={islLab[0]} unit={islLab[1]} testid="islands-value">
          <Box testid="park-islands-value" ariaLabel="Island setting" value={isl.value} min={isl.kind === "percent" ? 0.1 : 1} max={isl.kind === "percent" ? 50 : 500} step={isl.kind === "percent" ? 0.5 : 1}
            onCommit={(n) => { if (Number.isFinite(n) && n > 0) isl.onValue(n); }} />
        </Row>
      )}
      {islLab && (
        <label style={checkLabel}>
          <input type="checkbox" data-testid="park-islands-ends" checked={isl.ends} onChange={(ev) => isl.onEnds(ev.target.checked)} /> Island at each row end
        </label>
      )}
      {islLab && (
        <div data-testid="park-islands-readout" style={{ display: "flex", justifyContent: "space-between", gap: SPACE.md, fontSize: FONT_SIZE.label, color: "var(--text-primary)", margin: `${SPACE.xxs}px 0 ${SPACE.xs}px`, fontVariantNumeric: TABULAR_NUMS }}>
          <span><b>{f0(isl.count)}</b> island{isl.count === 1 ? "" : "s"} · <b>{f0(isl.sf)}</b> SF</span>
          <span><b>{isl.pctOfLot}%</b> of lot</span>
        </div>
      )}

      {connect && <ParkConnectRows {...connect} />}

      <Head section="size">Overall</Head>
      <Row name="Length" unit="ft" testid="length">
        <Box testid="park-length" ariaLabel="Length" keepBelowMin value={Math.round(overall.length)} min={1} max={MAX_DIM} step={1} coarse={10} onCommit={overall.onLength} />
      </Row>
      <Row name="Width" unit="ft" testid="width">
        <Box testid="park-width" ariaLabel="Width" keepBelowMin value={Math.round(overall.width)} min={1} max={MAX_DIM} step={1} coarse={10} onCommit={overall.onWidth} />
      </Row>
      <Row name="Rotation" unit="°" testid="rotation">
        {overall.rotation.disabled
          ? <span title="Unlock this element to rotate it" style={{ width: PANEL_VALUE_W, textAlign: "right", fontSize: FONT_SIZE.control, color: "var(--text-secondary)", fontVariantNumeric: TABULAR_NUMS }}>{Math.round(overall.rotation.value)} · pinned</span>
          : <Box testid="park-rotation" ariaLabel="Rotation" value={Math.round(overall.rotation.value * 100) / 100} min={-360} max={720} step={1} coarse={15}
              onCommit={(n) => overall.rotation.onCommit(((n % 360) + 360) % 360)} />}
      </Row>

      <Collapse sectionId="park-grade" title="Grade" defaultOpen={grade.accessible || grade.elevation != null}>
        <Row name="Slope" unit="%" testid="slope" title="Blank = the parking band; feeds the earthwork numbers in Yield">
          <Box testid="park-slope" ariaLabel="Grading slope" allowClear value={grade.slope ?? ""} placeholder={grade.slopeAuto != null ? `auto ${grade.slopeAuto}` : "auto"} min={0} max={100} step={0.1} coarse={0.5}
            onCommit={(n) => grade.onSlope(Number.isFinite(n) ? n : null)} />
        </Row>
        {grade.elevation != null && (
          <Row name="Pad elevation" unit="ft" testid="elevation" title="A stored elevation on this lot; clear the box to go back to automatic">
            <Box testid="park-elevation" ariaLabel="Pad elevation" allowClear value={grade.elevation} placeholder="auto" step={0.5} coarse={1}
              onCommit={(n) => grade.onElevation(Number.isFinite(n) ? n : null)} />
          </Row>
        )}
        {grade.accessible && (
          <label style={checkLabel} title="This lot is graded at the accessible (ADA) 2% cap; untick to grade it like ordinary parking">
            <input type="checkbox" data-testid="park-ada" checked onChange={() => grade.onAccessible(false)} /> Accessible (ADA) parking
          </label>
        )}
      </Collapse>

      <Head section="appearance" right={<span style={{ display: "flex", gap: SPACE.sm, alignItems: "baseline" }}>
        <button type="button" style={linkBtn} title="Use these colours for every new car parking lot" onClick={appearance.onSetDefault}>Set as default</button>
        <span style={unitStyle}>·</span>
        <button type="button" style={linkBtn} title="Back to the type default" onClick={appearance.onReset}>Reset</button>
      </span>}>Appearance</Head>
      {appearance.body}

      <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.md, marginTop: SPACE.xl, paddingTop: SPACE.lg, borderTop: "1px solid var(--border-default)" }}>
        <button type="button" data-testid="park-pin" aria-pressed={footer.pinned} onClick={footer.onPin} style={btn(false)} title="Pin in place: prevents accidental moves and edits">{footer.pinned ? "📌 Unpin" : "📌 Pin"}</button>
        {footer.shaped
          ? footer.onResetShape && <button type="button" data-testid="park-reset-shape" onClick={footer.onResetShape} style={btn(false)} title="Discard the shape and go back to a rectangle">Reset to rectangle</button>
          : footer.onReshape && <button type="button" data-testid="park-reshape" onClick={footer.onReshape} style={btn(false)} title="Shape this lot with points you drag on the plan; its rows stay square">Reshape</button>}
        {footer.onSplit && <button type="button" data-testid="split-parking" onClick={footer.onSplit} style={btn(false)} title="Explode this lot into its individual stall rows and drive aisles">Split rows</button>}
        <button type="button" data-testid="park-delete" onClick={footer.onDelete} style={btn(true)}>Delete element</button>
      </div>
    </div>
  );
}
