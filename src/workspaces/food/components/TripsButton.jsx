/* TripsButton — start a trip plan, or pick one up, straight from the map (owner 2027-01-02: "I should be able to plan a trip
 * outside of the trip card"). It sits beside the Lists button on the map's top row.
 *
 * Its menu: every plan (✓ on the open one) · "+ Plan a trip" (an INLINE name field, no dialog box) · "Stop planning" while one
 * is open. With no plans yet the menu opens straight on the name field: a first trip is "Trips", type, Enter. A new plan starts
 * EMPTY; places are added from its card ("+ Add a place", the ideas list) or from any place's own card.
 * Lit in the experience colour while a plan is open. On the narrowest phones it is the trip symbol alone (`COMPACT_QUERY`), so it
 * never reaches the Satellite | Hybrid switch.
 *
 * ⚠ The owner asked on 2026-12-31 for ONE button there ("make it 1 and just say lists"). This second button was the coordinator's
 * pick on 2027-01-02, shown to the owner for his OK beside the one-button alternative; see the Food folder pointer. */
import { useEffect, useRef, useState } from "react";
import { noAutofill } from "../lib/noAutofill.js";
import { dismissKeyboard, useCoarsePointer } from "../../../shared/ui/coarsePointer.js";
import { validatePlanName } from "../lib/tripPlans.js";
import { kindOf } from "../lib/experiences.js";
import AnchoredMenu from "../../../shared/ui/AnchoredMenu.jsx";
import { Button, MenuItem, SIZE } from "../../../shared/ui/controls.jsx";
import { RADIUS } from "../../../shared/ui/radius.js";
import { CONTROL_H, FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { IOS_NO_ZOOM } from "./ListsButton.jsx";

const ACCENT = "var(--accent-experience)";
const ON_ACCENT = "var(--on-accent-experience)";
export const COMPACT_QUERY = "(max-width: 359px)";

function useCompact() {
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(COMPACT_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(COMPACT_QUERY);
    if (!mq) return undefined;
    const on = () => setCompact(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return compact;
}

export default function TripsButton({ plans = [], openPlanId = "", onOpenPlan, onCreatePlan, style }) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState(null);
  const anchorRef = useRef(null);
  const inputRef = useRef(null);
  const savingRef = useRef(false); // a second Enter while the first create is in flight must not make a second plan
  const coarse = useCoarsePointer();
  const compact = useCompact();
  useEffect(() => { if (creating) inputRef.current?.focus(); }, [creating]);

  const plan = plans.find((p) => p.id === openPlanId) || null;
  const cancel = () => { setCreating(false); setDraft(""); setErr(null); };
  const close = () => { setOpen(false); cancel(); };
  const toggle = () => { if (open) { close(); return; } setOpen(true); if (!plans.length) setCreating(true); }; // no plans yet: straight to the name
  const submit = async () => {
    if (savingRef.current) return;
    const v = validatePlanName(draft, plans);
    if (!v.ok) { setErr(v.message); return; }
    savingRef.current = true;
    try {
      const res = await onCreatePlan(v.name);
      if (res && res.ok === false) { setErr(res.message); return; }
      close();
    } finally { savingRef.current = false; }
  };
  const rowStyle = { display: "flex", alignItems: "center", gap: 8, minHeight: coarse ? CONTROL_H.touch : SIZE.md.height };

  return (
    <>
      <Button
        ref={anchorRef} variant="ghost" active={!!plan} accent={ACCENT} onAccent={ON_ACCENT}
        className="tap-target" data-testid="food-trips-button" data-compact={compact ? "1" : "0"} aria-haspopup="menu" aria-expanded={open}
        aria-label={plan ? `Trips, planning ${plan.name}` : "Trips"} title={plan ? `Planning ${plan.name}` : "Plan a trip, or pick one up"}
        onClick={toggle}
        style={{ flex: "none", height: SIZE.md.height, padding: compact ? "0 9px" : SIZE.md.padding, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 6, ...style }}
      >
        {compact
          ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d={kindOf("trip").path} fill="currentColor" /></svg>
          : <>Trips <span aria-hidden="true">▾</span></>}
      </Button>
      <AnchoredMenu open={open} onClose={close} anchorRef={anchorRef} placement="below-left" width={230} gap={6}>
        <div role="menu" aria-label="Trip plans" data-testid="food-trips-menu">
          {plans.map((p) => (
            <MenuItem key={p.id} role="menuitemradio" aria-checked={openPlanId === p.id} active={openPlanId === p.id} style={rowStyle} onClick={() => { onOpenPlan?.(p.id); close(); }} data-testid="food-trip-chip" data-plan-id={p.id}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{p.name}</span>
              {openPlanId === p.id && <span aria-hidden="true" style={{ flex: "none", color: "var(--accent-experience-text)" }}>✓</span>}
            </MenuItem>
          ))}
          <div style={plans.length ? { borderTop: "1px solid var(--border-default)", marginTop: 4, paddingTop: 4 } : null}>
            {creating ? (
              <input
                ref={inputRef} value={draft} enterKeyHint="done" data-testid="food-trip-new-input" aria-label="New trip label" placeholder="Call it, e.g. Utah in April" {...noAutofill("trip-label")}
                onChange={(e) => { setDraft(e.target.value); setErr(null); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { if (draft.trim()) dismissKeyboard(); submit(); }
                  else if (e.key === "Escape") { e.stopPropagation(); if (plans.length) { cancel(); anchorRef.current?.focus(); } else close(); }
                }}
                onBlur={() => { if (!draft.trim() && plans.length) cancel(); }}
                style={{ width: "100%", boxSizing: "border-box", height: rowStyle.minHeight, padding: SIZE.md.padding, borderRadius: RADIUS.md, border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)", font: "inherit", ...IOS_NO_ZOOM }}
              />
            ) : (
              <MenuItem role="menuitem" onClick={() => { setDraft(""); setErr(null); setCreating(true); }} data-testid="food-trip-new" style={rowStyle}>
                <span aria-hidden="true" style={{ width: 10, flex: "none", textAlign: "center" }}>+</span>Plan a trip
              </MenuItem>
            )}
            {creating && !err && <div style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)", padding: "4px 10px 0" }}>It starts empty. Add places from its card.</div>}
            {plan && !creating && (
              <MenuItem role="menuitem" onClick={() => { onOpenPlan?.(""); close(); }} data-testid="food-trip-stop" style={rowStyle}>
                <span aria-hidden="true" style={{ width: 10, flex: "none" }} />Stop planning
              </MenuItem>
            )}
            {err && <div role="alert" data-testid="food-trip-menu-error" style={{ fontSize: FONT_SIZE.control, color: "var(--danger-text)", padding: "4px 10px" }}>{err}</div>}
          </div>
        </div>
      </AnchoredMenu>
    </>
  );
}
