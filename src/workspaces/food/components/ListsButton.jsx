/* ListsButton — the list switcher (B2088288; one button since 2026-12-31, owner: "instead of Katy Quick plus something
 * else, make it 1 and just say lists"). ONE button that always reads "Lists" and opens a menu: All places · each list ·
 * "+ New list". It replaced a strip of one chip per list floating over the middle of the map.
 *
 * It floats on the map's top control row (FoodApp positions it), between the zoom stack and the basemap switch — never
 * in the header, so it cannot push the search field or the Map | List switch off screen. While a list is picked the
 * button is lit and that list's own card (ListPanel) names it.
 * The new-list name is an INLINE field in the menu (no dialog box) using the module's noAutofill tokens. */
import { useEffect, useRef, useState } from "react";
import { noAutofill } from "../lib/noAutofill.js";
import { dismissKeyboard, useCoarsePointer } from "../../../shared/ui/coarsePointer.js";
import { validateListName } from "../lib/foodLists.js";
import { validatePlanName } from "../lib/tripPlans.js";
import AnchoredMenu from "../../../shared/ui/AnchoredMenu.jsx";
import { Button, MenuItem, SIZE, Switch } from "../../../shared/ui/controls.jsx";
import { FOOD_TYPE } from "../lib/foodType.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { CONTROL_H, FONT_SIZE } from "../../../shared/ui/designTokens.js";

// 16px on a text field keeps iOS Safari from zooming the page when it takes focus.
export const IOS_NO_ZOOM = { fontSize: 16 }; // design-exempt: 16 keeps iOS from zooming the page on focus
// The same floating-panel edge shadow the place card and bottom sheet use (no shadow token exists).
export const PANEL_SHADOW = "0 6px 20px rgba(0,0,0,0.18)"; // design-exempt: shared floating-panel shadow, no token exists

export function Swatch({ color, size = 10 }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: size, height: size, borderRadius: RADIUS.pill, background: color, flex: "none" }} />;
}

function ListRow({ on, color, label, rowStyle, ...rest }) {
  return (
    <MenuItem role="menuitemradio" aria-checked={on} active={on} style={rowStyle} {...rest}>
      {color ? <Swatch color={color} /> : <span aria-hidden="true" style={{ width: 10, flex: "none" }} />}
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{label}</span>
      {on && <span aria-hidden="true" style={{ flex: "none", color: "var(--accent-food)" }}>✓</span>}
    </MenuItem>
  );
}

export default function ListsButton({ lists, selectedId, onSelect, onCreate, style, show = null, onShow, experienceCount = 0, plans = null, openPlanId = "", onOpenPlan, onCreatePlan }) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false); // false | "list" | "trip": which inline name field is open (one at a time)
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState(null);
  const anchorRef = useRef(null);
  const inputRef = useRef(null);
  const savingRef = useRef(false); // a second Enter while the first create is in flight must not make a second list
  const coarse = useCoarsePointer();
  useEffect(() => { if (creating) inputRef.current?.focus(); }, [creating]);

  const cancel = () => { setCreating(false); setDraft(""); setErr(null); };
  const close = () => { setOpen(false); cancel(); };
  const submit = async () => {
    if (savingRef.current) return;
    const trip = creating === "trip";
    const v = trip ? validatePlanName(draft, plans || []) : validateListName(draft, lists);
    if (!v.ok) { setErr(v.message); return; }
    savingRef.current = true;
    try {
      const res = await (trip ? onCreatePlan : onCreate)(v.name);
      if (res && res.ok === false) { setErr(res.message); return; }
      close();
    } finally { savingRef.current = false; }
  };
  const pick = (id) => { onSelect(id); close(); };
  const current = lists.find((l) => l.id === selectedId) || null;
  const plan = (plans || []).find((p) => p.id === openPlanId) || null;
  const pickPlan = (id) => { onOpenPlan?.(id); close(); };
  const rowStyle = { display: "flex", alignItems: "center", gap: 8, minHeight: coarse ? CONTROL_H.touch : SIZE.md.height };

  // The inline name field's shared behaviour (a list's and a trip's are the same field under two labels).
  const nameProps = {
    ref: inputRef, value: draft, enterKeyHint: "done",
    onChange: (e) => { setDraft(e.target.value); setErr(null); },
    onKeyDown: (e) => {
      if (e.key === "Enter") { if (draft.trim()) dismissKeyboard(); submit(); }
      else if (e.key === "Escape") { e.stopPropagation(); cancel(); anchorRef.current?.focus(); } // leaves the name field; a second Escape closes the menu
    },
    onBlur: () => { if (!draft.trim()) cancel(); },
    style: {
      width: "100%", boxSizing: "border-box", height: rowStyle.minHeight, padding: SIZE.md.padding, borderRadius: RADIUS.md,
      border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)", font: "inherit", ...IOS_NO_ZOOM,
    },
  };

  return (
    <>
      <Button
        ref={anchorRef} variant="ghost" active={!!current || !!plan} accent="var(--accent-food)" onAccent="var(--on-accent-food)"
        className="tap-target" data-testid="food-lists-button" aria-haspopup="menu" aria-expanded={open}
        aria-label={current ? `Lists, showing ${current.name}` : plan ? `Lists, planning ${plan.name}` : "Lists"} title={current ? `Showing ${current.name}` : plan ? `Planning ${plan.name}` : "Your restaurant lists and trip plans"}
        onClick={() => (open ? close() : setOpen(true))}
        style={{ flex: "none", height: SIZE.md.height, padding: SIZE.md.padding, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 6, ...style }}
      >
        Lists <span aria-hidden="true">▾</span>
      </Button>
      <AnchoredMenu open={open} onClose={close} anchorRef={anchorRef} placement="below-left" width={230} gap={6}>
        <div role="menu" aria-label="Lists and trip plans" data-testid="food-lists-menu">
          <ListRow on={!current && !plan} label="All places" rowStyle={rowStyle} onClick={() => pick("")} data-testid="food-list-chip-all" />
          {lists.map((l) => (
            <ListRow key={l.id} on={selectedId === l.id} color={l.color} label={l.name} rowStyle={rowStyle} onClick={() => pick(l.id)} data-testid="food-list-chip" data-list-id={l.id} />
          ))}
          <div style={{ borderTop: "1px solid var(--border-default)", marginTop: 4, paddingTop: 4 }}>
            {creating === "list" ? <input {...nameProps} data-testid="food-list-new-input" aria-label="New list label" placeholder="e.g. Lunch spots" {...noAutofill("list-label")} /> : (
              <MenuItem role="menuitem" onClick={() => { setDraft(""); setErr(null); setCreating("list"); }} data-testid="food-list-new" style={rowStyle}>
                <span aria-hidden="true" style={{ width: 10, flex: "none", textAlign: "center" }}>+</span>New list
              </MenuItem>
            )}
            {/* TRIP PLANS (2027-01-01): start one, or pick one up again. Opening a plan hides the trip ideas HE switched off for it,
                for as long as it is open; "All places" above (or Done on the plan's card) puts everything back. */}
            {plans && (
              <div data-testid="food-trips-menu" style={{ borderTop: "1px solid var(--border-default)", marginTop: 4, paddingTop: 4 }}>
                <div style={{ ...FOOD_TYPE.label, padding: "6px 10px 2px" }}>Trip plans</div>
                {plans.map((p) => (
                  <ListRow key={p.id} on={openPlanId === p.id} label={p.name} rowStyle={rowStyle} onClick={() => pickPlan(p.id)} data-testid="food-trip-chip" data-plan-id={p.id} />
                ))}
                {creating === "trip" ? <input {...nameProps} data-testid="food-trip-new-input" aria-label="New trip label" placeholder="e.g. Utah in April" {...noAutofill("trip-label")} /> : (
                  <MenuItem role="menuitem" onClick={() => { setDraft(""); setErr(null); setCreating("trip"); }} data-testid="food-trip-new" style={rowStyle}>
                    <span aria-hidden="true" style={{ width: 10, flex: "none", textAlign: "center" }}>+</span>Plan a trip
                  </MenuItem>
                )}
              </div>
            )}
            {/* What the map draws (2027-01-01): restaurants and experiences are switched on and off here, never by a second button on the map. */}
            {show && experienceCount > 0 && (
              <div data-testid="food-show-kinds" style={{ borderTop: "1px solid var(--border-default)", marginTop: 4, paddingTop: 4 }}>
                <div style={{ ...FOOD_TYPE.label, padding: "6px 10px 2px" }}>Show on the map</div>
                {[["food", "Restaurants", "var(--accent-food)", "var(--on-accent-food)"], ["experiences", "Experiences", "var(--accent-experience)", "var(--on-accent-experience)"]].map(([key, label, accent, onAccent]) => (
                  <MenuItem key={key} role="menuitemcheckbox" aria-checked={show[key]} onClick={() => onShow?.(key, !show[key])} data-testid={`food-show-${key}`} style={rowStyle}>
                    <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
                    <Switch checked={show[key]} decorative accent={accent} onAccent={onAccent} />
                  </MenuItem>
                ))}
              </div>
            )}
            {err && <div role="alert" data-testid="food-list-error" style={{ fontSize: FONT_SIZE.control, color: "var(--danger-text)", padding: "4px 10px" }}>{err}</div>}
          </div>
        </div>
      </AnchoredMenu>
    </>
  );
}
