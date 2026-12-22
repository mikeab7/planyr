import { CONTROL_H, FONT_SIZE, SPACE } from "../../../shared/ui/designTokens.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { TABULAR_NUMS, NUM_FONT } from "../../../shared/theme/typography.js";
import { commaInt as f0 } from "../../../shared/units/numberFormat.js";
import { SQFT_PER_ACRE } from "../../../shared/units/areaUnits.js";
import { NumInput } from "./NumInput.jsx";
import { PARK_SETBACK_MAX_FT } from "../lib/parkingRoadTrim.js";

/* The pieces the car-parking and trailer-parking Properties panels share (owner, 2026-12-22, artifact "Car parking panel:
 * top three numbers", round 3: "this is great … ship everything else"). One file so the two panels can never drift:
 *
 *   ParkingStats — the top row: count · Area · Rows. Area is ONE line, acres then square feet in the same weight
 *     ("square feet shouldn't be bolded. Or it should be bolded … it should just be consistent"); Footprint and Acres are
 *     no longer two columns saying the same size twice. Rows is the number by itself, CENTRED under its label, with a
 *     small SQUARE − / + either side (same rectangular shape as every other box in the panel), and it replaces the old
 *     "Stall rows" / "Rows" line lower down. With `onRows` absent (several lots selected) Rows is a plain number.
 *   Row / Head / Box — the label · value · unit grid every value box ends on (one right edge, units OUTSIDE the box). */

export const PANEL_VALUE_W = 96;
const UNIT_W = 22;
const rowGrid = { display: "grid", gridTemplateColumns: `minmax(0, 1fr) ${PANEL_VALUE_W}px ${UNIT_W}px`, alignItems: "center", columnGap: SPACE.sm, minHeight: 32 };
const labelStyle = { fontSize: FONT_SIZE.control, color: "var(--text-secondary)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
export const unitStyle = { fontSize: FONT_SIZE.label, color: "var(--text-tertiary)" };
export const linkBtn = { padding: 0, border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: FONT_SIZE.label, color: "var(--accent-site-text)", textDecoration: "underline", textUnderlineOffset: 2 };

/* `data-field-group` keeps the row findable by the same label lookup the older spec-sheet rows used. */
export function Row({ name, children, unit, testid, title }) {
  return (
    <div style={rowGrid} data-field-group="1" data-panel-row={testid} title={title}>
      <span style={labelStyle}>{name}</span>
      <span style={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{children}</span>
      <span style={unitStyle}>{unit || ""}</span>
    </div>
  );
}

export function Head({ children, right, section }) {
  return (
    <div data-panel-section={section} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: SPACE.md, margin: `${SPACE.xl}px 0 ${SPACE.xs}px`, paddingBottom: SPACE.xs, borderBottom: "1px solid var(--border-default)" }}>
      <span style={{ fontSize: FONT_SIZE.label, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-primary)" }}>{children}</span>
      {right}
    </div>
  );
}

export const Box = (props) => <NumInput boxed boxWidth={PANEL_VALUE_W} {...props} />;

/* How far this lot's stalls stay from a road (owner, 2026-12-22; lib/parkingRoadTrim.js parkSetbackFor). `own` = the lot carries its own number; the line under
 * the box, only then, names the plan's number and goes back to it. */
export function SetbackRow({ value, standard, own, onCommit, onStandard, testidPrefix = "park" }) {
  return (
    <>
      <Row name="Setback from road" unit="ft" testid="road-setback" title="Clear distance from a road to the first stall, measured from the road's right-of-way line when it has one, else its curb">
        <Box testid={`${testidPrefix}-road-setback`} ariaLabel="Setback from road" value={value} min={0} max={PARK_SETBACK_MAX_FT} step={1} coarse={5} onCommit={onCommit} />
      </Row>
      {own && (
        <div style={{ display: "flex", justifyContent: "space-between", gap: SPACE.md, fontSize: FONT_SIZE.label, color: "var(--text-secondary)", margin: `${SPACE.xxs}px 0 ${SPACE.xs}px` }}>
          <span>Plan standard: {standard} ft</span>
          <button type="button" data-testid={`${testidPrefix}-road-setback-standard`} style={linkBtn} onClick={onStandard}>Use standard</button>
        </div>
      )}
    </>
  );
}

/* The Rows − / + squares: the panel's small-control height on a desktop; the phone sheet sets --stat-step to a touch size
 * (SitePlanner's scoped <style>), and the counter's grid follows the same variable so nothing overlaps. */
const STEP = `var(--stat-step, ${CONTROL_H.sm}px)`;
const statLabel = { fontSize: FONT_SIZE.micro, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: SPACE.xs, whiteSpace: "nowrap" };
const statValue = { height: STEP, display: "flex", alignItems: "center", justifyContent: "center", gap: SPACE.xs, fontSize: FONT_SIZE.emphasis, fontWeight: 700,
  color: "var(--text-primary)", fontFamily: NUM_FONT, fontVariantNumeric: TABULAR_NUMS, whiteSpace: "nowrap" };

function StepSquare({ dir, disabled, onClick, label, testid }) {
  return (
    <button type="button" data-stat-step="1" data-testid={testid} aria-label={label} title={label} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      style={{ width: STEP, height: STEP, minWidth: 0, minHeight: 0, padding: 0, boxSizing: "border-box", display: "grid", placeItems: "center",
        border: "1px solid var(--border-strong)", borderRadius: RADIUS.sm, background: "var(--surface-field)", fontFamily: "inherit", fontSize: FONT_SIZE.emphasis, fontWeight: 700, lineHeight: 1,
        color: disabled ? "var(--text-tertiary)" : "var(--text-primary)", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.55 : 1 }}>{dir < 0 ? "−" : "+"}</button>
  );
}

/** Acres to two places, the way every panel and the yield print them. */
export const acresText = (sf) => (Math.round((sf / SQFT_PER_ACRE) * 100) / 100).toFixed(2);

export function ParkingStats({ countLabel, count, est = false, areaSf, rows, onRows, minRows = 1, maxRows = Infinity, testidPrefix = "park", countTestid }) {
  const col = (flex, children) => <div style={{ flex: `${flex} 1 0`, minWidth: 0, textAlign: "center" }}>{children}</div>;
  return (
    <div data-testid={`${testidPrefix}-stats`} style={{ display: "flex", alignItems: "flex-start", gap: SPACE.md, padding: `${SPACE.xs}px 0 ${SPACE.lg}px`, borderBottom: "1px solid var(--border-default)" }}>
      {col(1, <>
        <div style={statLabel}>{est ? `${countLabel} (est.)` : countLabel}</div>
        <div style={statValue} data-testid={countTestid || `${testidPrefix}-stat-count`}>{f0(count)}</div>
      </>)}
      {col(1.9, <>
        <div style={statLabel}>Area</div>
        <div style={statValue} data-testid={`${testidPrefix}-stat-area`}>{acresText(areaSf)} AC / {f0(areaSf)} SF</div>
      </>)}
      {col(1.1, <>
        <div style={statLabel}>Rows</div>
        {onRows ? (
          <div role="group" aria-label="Rows" style={{ display: "inline-grid", gridTemplateColumns: `${STEP} 30px ${STEP}`, alignItems: "center", height: STEP }}>
            <StepSquare dir={-1} disabled={rows <= minRows} onClick={() => onRows(rows - 1)} label="Remove one row" testid={`${testidPrefix}-rows-minus`} />
            <span style={{ ...statValue, gap: 0 }} data-testid={`${testidPrefix}-rows`}>{rows}</span>
            <StepSquare dir={1} disabled={rows >= maxRows} onClick={() => onRows(rows + 1)} label="Add one row" testid={`${testidPrefix}-rows-plus`} />
          </div>
        ) : <div style={statValue} data-testid={`${testidPrefix}-rows`}>{typeof rows === "number" ? f0(rows) : rows}</div>}
      </>)}
    </div>
  );
}
