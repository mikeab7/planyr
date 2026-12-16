import { useState } from "react";
import { CONTROL_H, FONT_SIZE, SPACE } from "../../../shared/ui/designTokens.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { SegmentedControl, Switch } from "../../../shared/ui/controls.jsx";
import { TABULAR_NUMS, NUM_FONT } from "../../../shared/theme/typography.js";
import { commaInt as f0 } from "../../../shared/units/numberFormat.js";
import { SQFT_PER_ACRE } from "../../../shared/units/areaUnits.js";
import { NumInput } from "./NumInput.jsx";
import Collapse from "./Collapse.jsx";
import { MAX_DIM } from "../lib/plannerConstants.js";

/* TrailerPanel — the ONE Properties body for every rectangular trailer parking row (owner pick 2026-12-16, option A
 * "Rows counter", artifact "Trailer parking panel: four directions"): a free row, a rear / end wall row, a truck
 * court's trailer parking and a repeat row on a dock wall all render THIS, never one panel per kind.
 *
 * Top to bottom, the car-parking direction (memory: parking-panel-ux-direction): Trailers · Footprint · Acres with no
 * header · STALLS (Stall depth, Stall width, Drive lane when 2+ rows, Rows counter) · OVERALL (Length, Rotation for a
 * free row; the overall depth is NOT listed — owner 2026-12-16: "we should probably just not even list the depth") · DETAILS (End curb, Label) · GRADE (folded) · APPEARANCE · Pin / Delete. Units sit
 * OUTSIDE the boxes, every value box ends on one right edge (the VALUE column), ▲▼ steppers on every number.
 *
 * Presentational and module scope (MODULE-SCOPE-COMPONENTS): every number arrives computed (lib/trailerPanel.js) and
 * every change is a callback into the planner's own writers, so history, relayout and sync behave as before. */
export const TRAILER_VALUE_W = 96;
const UNIT_W = 22;
const rowGrid = { display: "grid", gridTemplateColumns: `minmax(0, 1fr) ${TRAILER_VALUE_W}px ${UNIT_W}px`, alignItems: "center", columnGap: SPACE.sm, minHeight: 32 };
const label = { fontSize: FONT_SIZE.control, color: "var(--text-secondary)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const unitStyle = { fontSize: FONT_SIZE.label, color: "var(--text-tertiary)" };

function Row({ name, children, unit, testid, title }) {
  return (
    <div style={rowGrid} data-trailer-row={testid} title={title}>
      <span style={label}>{name}</span>
      <span style={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{children}</span>
      <span style={unitStyle}>{unit || ""}</span>
    </div>
  );
}
function Head({ children, right, section }) {
  return (
    <div data-panel-section={section} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: SPACE.md, margin: `${SPACE.xl}px 0 ${SPACE.xs}px`, paddingBottom: SPACE.xs, borderBottom: "1px solid var(--border-default)" }}>
      <span style={{ fontSize: FONT_SIZE.label, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-primary)" }}>{children}</span>
      {right}
    </div>
  );
}
const Box = (props) => <NumInput boxed boxWidth={TRAILER_VALUE_W} {...props} />;
const linkBtn = { padding: 0, border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: FONT_SIZE.label, color: "var(--accent-site-text)", textDecoration: "underline", textUnderlineOffset: 2 };
const btn = (danger) => ({ height: CONTROL_H.md, padding: `0 ${SPACE.xl}px`, borderRadius: RADIUS.sm, cursor: "pointer", fontFamily: "inherit", fontSize: FONT_SIZE.control, fontWeight: 600,
  border: `1px solid ${danger ? "var(--danger-text)" : "var(--border-strong)"}`, background: "transparent", color: danger ? "var(--danger-text)" : "var(--text-primary)" });

function RowsCounter({ value, min = 1, max, onChange }) {
  const b = (d, dis, aria) => (
    <button type="button" aria-label={aria} data-testid={d < 0 ? "trailer-rows-minus" : "trailer-rows-plus"} disabled={dis} onClick={() => onChange(value + d)}
      style={{ width: 30, border: "none", background: "transparent", color: dis ? "var(--text-tertiary)" : "var(--text-primary)", cursor: dis ? "default" : "pointer", fontFamily: "inherit", fontSize: FONT_SIZE.display, fontWeight: 600, padding: 0 }}>{d < 0 ? "−" : "+"}</button>
  );
  return (
    <span role="group" aria-label="Rows" style={{ width: TRAILER_VALUE_W, height: CONTROL_H.md, display: "flex", alignItems: "stretch", boxSizing: "border-box", border: "1px solid var(--border-strong)", borderRadius: RADIUS.sm, overflow: "hidden", background: "var(--surface-field)" }}>
      {b(-1, value <= min, "One fewer row")}
      <span data-testid="trailer-rows" style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: FONT_SIZE.control, fontWeight: 700, color: "var(--text-primary)", fontVariantNumeric: TABULAR_NUMS, borderLeft: "1px solid var(--border-strong)", borderRight: "1px solid var(--border-strong)" }}>{value}</span>
      {b(1, value >= max, "One more row")}
    </span>
  );
}
function Stat({ k, v, testid }) {
  return (
    <div style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
      <div style={{ fontSize: FONT_SIZE.micro, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: SPACE.xxs }}>{k}</div>
      <div data-testid={testid} style={{ fontSize: FONT_SIZE.display, fontWeight: 700, color: "var(--text-primary)", fontFamily: NUM_FONT, fontVariantNumeric: TABULAR_NUMS, lineHeight: 1.1 }}>{v}</div>
    </div>
  );
}

export function TrailerPanel({ stats, shape, stalls, overall, details, grade, appearance, footer }) {
  const [confirm, setConfirm] = useState(false);
  const acres = stats.footprintSf / SQFT_PER_ACRE;
  return (
    <div data-testid="trailer-panel">
      <div style={{ display: "flex", padding: `${SPACE.xs}px 0 ${SPACE.lg}px`, borderBottom: "1px solid var(--border-default)" }}>
        <Stat k={stats.est ? "Trailers (est.)" : "Trailers"} v={f0(stats.count)} testid="trailer-stat-count" />
        <Stat k="Footprint" v={`${f0(stats.footprintSf)} SF`} testid="trailer-stat-sf" />
        <Stat k="Acres" v={(Math.round(acres * 100) / 100).toFixed(2)} testid="trailer-stat-acres" />
      </div>

      <Head section="stalls">Stalls</Head>
      <Row name="Stall depth" unit="ft" testid="stall-depth" title={shape.rows === 1 ? "One row: the stall depth is the row's depth" : undefined}>
        <Box testid="trailer-stall-depth" ariaLabel="Stall depth" value={shape.stallDepth == null ? "" : Math.round(shape.stallDepth * 100) / 100}
          placeholder={shape.mixedDepth ? "Mixed" : ""} min={8} max={200} step={1} coarse={5} onCommit={stalls.onStallDepth} />
      </Row>
      <Row name="Stall width" unit="ft" testid="stall-width">
        <Box testid="trailer-stall-width" ariaLabel="Stall width" value={shape.stallW} min={6} max={40} step={0.5} coarse={1} onCommit={stalls.onStallW} />
      </Row>
      {shape.rows > 1 && (
        <Row name="Drive lane" unit="ft" testid="drive-lane" title="Between each facing pair of rows">
          <Box testid="trailer-drive-lane" ariaLabel="Drive lane" value={Math.round(shape.lane * 100) / 100} min={0} max={200} step={1} coarse={5} onCommit={stalls.onLane} />
        </Row>
      )}
      <Row name="Rows" testid="rows"><RowsCounter value={shape.rows} max={shape.maxRows} onChange={stalls.onRows} /></Row>

      <Head section="size">Overall</Head>
      <Row name={overall.isFull != null ? <>Length{" "}{overall.isFull
        ? <span style={{ ...unitStyle }}>· full wall</span>
        : <button type="button" data-testid="trailer-full-wall" style={linkBtn} onClick={overall.onFullWall}>· full wall</button>}</> : "Length"} unit="ft" testid="length">
        <Box testid="trailer-length" ariaLabel="Length" value={Math.round(overall.length)} min={1} max={overall.maxLength || MAX_DIM} step={1} coarse={10} onCommit={overall.onLength} />
      </Row>
      {overall.rotation && (
        <Row name="Rotation" unit="°" testid="rotation">
          {overall.rotation.disabled
            ? <span title="Unlock this element to rotate it" style={{ width: TRAILER_VALUE_W, textAlign: "right", fontSize: FONT_SIZE.control, color: "var(--text-secondary)", fontVariantNumeric: TABULAR_NUMS }}>{Math.round(overall.rotation.value)} · pinned</span>
            : <Box testid="trailer-rotation" ariaLabel="Rotation" value={Math.round(overall.rotation.value)} min={-360} max={720} step={1} coarse={15}
                onCommit={(n) => overall.rotation.onCommit(((Math.round(n) % 360) + 360) % 360)} />}
        </Row>
      )}

      <Head section="details">Details</Head>
      <Row name="End curb" testid="curb" title="12″ takes trailer-tire and dolly abuse; drawn and counted in the area, the dimension still reads to the face of curb">
        <SegmentedControl aria-label="End curb" data-testid="trailer-curb" value={details.curb} onChange={details.onCurb} accent="var(--accent-site)" onAccent="var(--on-accent-site)"
          style={{ width: TRAILER_VALUE_W }} segmentStyle={{ flex: 1 }}
          options={[{ key: "6", label: "6″", testid: "trailer-curb-6", title: "6″ mono curb" }, { key: "12", label: "12″", testid: "trailer-curb-12", title: "12″ heavy curb" }]} />
      </Row>
      <Row name="Label on the plan" testid="label">
        <Switch checked={details.labelShown} onClick={details.onLabel} aria-label="Show this row's label on the plan" data-testid="trailer-label-toggle" accent="var(--accent-site)" onAccent="var(--on-accent-site)" />
      </Row>

      {grade && (
        <Collapse sectionId="trailer-grade" title="Grade" defaultOpen={false}>
          <Row name="Elevation" unit="ft" testid="elevation" title="Feet above sea level; blank = automatic">
            <Box testid="trailer-elevation" ariaLabel="Pad elevation" allowClear value={grade.elevation ?? ""} placeholder={grade.elevationAuto != null ? `auto ${grade.elevationAuto}` : "auto"} step={0.5} coarse={1}
              onCommit={(n) => grade.onElevation(Number.isFinite(n) ? n : null)} />
          </Row>
          <Row name="Slope" unit="%" testid="slope" title="Blank = the trailer parking band; feeds the earthwork numbers in Yield">
            <Box testid="trailer-slope" ariaLabel="Grading slope" allowClear value={grade.slope ?? ""} placeholder={grade.slopeAuto != null ? `auto ${grade.slopeAuto}` : "auto"} min={0} max={100} step={0.1} coarse={0.5}
              onCommit={(n) => grade.onSlope(Number.isFinite(n) ? n : null)} />
          </Row>
          {grade.notice && <div role="status" style={{ display: "flex", gap: SPACE.sm, fontSize: FONT_SIZE.label, color: "var(--warn-text)", lineHeight: 1.4, margin: `${SPACE.xs}px 0` }}><span aria-hidden="true">⚠</span><span>{grade.notice}</span></div>}
        </Collapse>
      )}

      <Head section="appearance" right={<span style={{ display: "flex", gap: SPACE.sm, alignItems: "baseline" }}>
        <button type="button" style={linkBtn} title="Use these colours for every new trailer parking row" onClick={appearance.onSetDefault}>Set as default</button>
        <span style={unitStyle}>·</span>
        <button type="button" style={linkBtn} title="Back to the type default" onClick={appearance.onReset}>Reset</button>
      </span>}>Appearance</Head>
      {appearance.body}

      <div style={{ display: "flex", gap: SPACE.md, marginTop: SPACE.xl, paddingTop: SPACE.lg, borderTop: "1px solid var(--border-default)" }}>
        <button type="button" data-testid="trailer-pin" aria-pressed={footer.pinned} onClick={footer.onPin} style={btn(false)} title="Pin in place: prevents accidental moves and edits">{footer.pinned ? "📌 Unpin" : "📌 Pin"}</button>
        <button type="button" data-testid="trailer-delete" onClick={() => (footer.removal ? setConfirm((c) => !c) : footer.onDelete())} style={btn(true)}>{footer.deleteLabel}</button>
      </div>
      {confirm && footer.removal && (
        <div data-testid="dock-remove-confirm" role="alertdialog" aria-label={footer.deleteLabel}
          style={{ marginTop: SPACE.md, padding: SPACE.xl, border: "1px solid var(--border-strong)", borderRadius: RADIUS.md, background: "var(--surface-raised)" }}>
          {footer.removal.copy && <div style={{ fontSize: FONT_SIZE.control, color: "var(--text-primary)", lineHeight: 1.45, marginBottom: SPACE.md }}>{footer.removal.copy}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: SPACE.lg, rowGap: SPACE.xs, fontSize: FONT_SIZE.label, marginBottom: SPACE.xl }}>
            <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>Now</span><span style={{ color: "var(--text-primary)" }}>{footer.removal.now}</span>
            <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>After</span><span style={{ color: "var(--text-primary)" }}>{footer.removal.after}</span>
          </div>
          <div style={{ display: "flex", gap: SPACE.md }}>
            <button type="button" data-testid="dock-confirm-remove" onClick={() => { setConfirm(false); footer.onDelete(); }} style={{ ...btn(true), background: "var(--danger-text)", color: "var(--on-accent)" }}>{footer.removal.confirmLabel}</button>
            <button type="button" data-testid="dock-confirm-cancel" onClick={() => setConfirm(false)} style={btn(false)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
