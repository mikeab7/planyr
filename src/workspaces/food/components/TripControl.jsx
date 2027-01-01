/* TripControl — what a place's own card says about TRIP PLANS (see TripPanel / lib/tripPlans.js).
 *   TripPill            on a RESTAURANT card while a plan is open: "+ Trip" / "✓ On trip" (one tap marks or unmarks it).
 *   ExperienceTripRow   on an EXPERIENCE card, under its name so it shows without pulling the card up:
 *       no plan open        "Plan this trip"       starts a plan named after it and hides the other trip ideas for that plan
 *                           (in the card BODY, not the resting peek, so the resting card stays small)
 *       plan open           "+ Add to trip" / "✓ On this trip", and "Hide for this plan"
 *       hidden in the plan  "Hidden while you plan <name>" + "Show it"   (reached through search or the List view)
 * Nothing here deletes anything: hiding is per plan and ends when the plan is closed. */
import { Button } from "../../../shared/ui/controls.jsx";
import { RADIUS } from "../../../shared/ui/radius.js";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { chipBox } from "../lib/chipStyle.js";
import { FOOD_TYPE, COLUMN_X, GROUP_STEP } from "../lib/foodType.js";

const ACCENT = "var(--accent-experience)";
const ON_ACCENT = "var(--on-accent-experience)";

export function TripPill({ planName, on, onToggle, disabled }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} disabled={disabled} data-testid="food-trip-pill" data-chip="" data-on={on ? "1" : "0"}
      aria-label={on ? `On the trip ${planName}. Tap to take it off.` : `Add to the trip ${planName}`} title={on ? `On ${planName}` : `Add to ${planName}`}
      style={{
        ...chipBox(28, 10), flex: "none", gap: 4, margin: "0 0 0 auto", borderRadius: RADIUS.pill, font: "inherit", fontSize: FONT_SIZE.control, fontWeight: 700,
        border: `1px solid ${ACCENT}`, background: on ? ACCENT : "transparent", color: on ? ON_ACCENT : "var(--accent-experience-text)", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
      }}>
      <span aria-hidden="true">{on ? "✓" : "+"}</span> {on ? "On trip" : "Trip"}
    </button>
  );
}

export function ExperienceTripRow({ plan, state, onPlanThis, onMark, onUnmark, onHide, onShow, busy = false, flush = false }) {
  const box = { padding: `${flush ? 0 : GROUP_STEP - 6}px ${COLUMN_X}px 0`, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };
  const h = { minHeight: 36 };
  if (!plan) {
    return (
      <div data-testid="food-exp-trip-row" data-state="none" style={box}>
        <Button variant="ghost" onClick={onPlanThis} disabled={busy} data-testid="food-exp-plan-this" title="Start a plan for this trip. The other trip ideas are hidden while you plan it, never deleted." style={h}>Plan this trip</Button>
      </div>
    );
  }
  if (state === "hidden") {
    return (
      <div data-testid="food-exp-trip-row" data-state="hidden" style={box}>
        <span style={{ flex: "1 1 140px", minWidth: 0, ...FOOD_TYPE.caption, color: "var(--text-secondary)" }}>Hidden while you plan {plan.name}</span>
        <Button variant="ghost" onClick={onShow} data-testid="food-exp-trip-show" style={h}>Show it</Button>
      </div>
    );
  }
  const on = state === "marked";
  return (
    <div data-testid="food-exp-trip-row" data-state={state} style={box}>
      <Button variant={on ? "primary" : "ghost"} active={on} accent={ACCENT} onAccent={ON_ACCENT} onClick={on ? onUnmark : onMark} aria-pressed={on} data-testid="food-exp-trip-mark"
        title={on ? `On ${plan.name}. Tap to take it off.` : `Add to ${plan.name}`} style={h}>{on ? "✓ On this trip" : "+ Add to trip"}</Button>
      <Button variant="ghost" onClick={onHide} data-testid="food-exp-trip-hide" title={`Hide while you plan ${plan.name}. It is not deleted.`} style={h}>Hide for this plan</Button>
    </div>
  );
}
