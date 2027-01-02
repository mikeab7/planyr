/* TripPanel — the open TRIP PLAN's own card on the map (owner 2027-01-01: "plan a trip and start marking stuff ... have all the
 * trips you've offered and just be able to deselect it for while I'm planning that trip ... I don't want to delete a potential
 * trip entirely"). It floats where a picked list's card floats (a plan and a list are never open together).
 *
 * "+ Add a place" puts the cursor in the search box, where "Look up … everywhere" finds any place and adds it in one tap.
 * Closed it is one line: the plan's name, what is marked and how many trip ideas are hidden, "Show all" when any are, Manage, Done.
 *   Done    = stop planning. The plan is kept (it is in the Lists menu) and every hidden trip idea is back on the map.
 * Open (Manage) it lists:
 *   On this trip      everything he marked (experiences, restaurants, dropped pins); tap a name to go to it, ✕ takes it off
 *   Your ideas        All | In this map view (move the map to an area and the list is what is there); + puts one on the trip.
 *                     Every experience also has a switch: on = drawn on the map for this plan, off = hidden FOR THIS PLAN ONLY.
 *                     "Hide all the others" and "Show all" do the lot in one tap. Nothing here deletes anything.
 *   Rename / Delete   delete asks once, inline (no dialog), and says what stays.
 * Pure rules: lib/tripPlans.js. */
import CloseX from "./CloseX.jsx";
import { useRef, useState } from "react";
import { Button, Switch, SegmentedControl, SIZE } from "../../../shared/ui/controls.jsx";
import { RADIUS } from "../../../shared/ui/radius.js";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { noAutofill } from "../lib/noAutofill.js";
import { validatePlanName, countsLine, ideasForPanel } from "../lib/tripPlans.js";
import { kindOf } from "../lib/experiences.js";
import { FOOD_TYPE } from "../lib/foodType.js";
import { IOS_NO_ZOOM, PANEL_SHADOW } from "./ListsButton.jsx";
import { KindBadge } from "./ExperiencePanel.jsx";

const ACCENT = "var(--accent-experience)";
const ON_ACCENT = "var(--on-accent-experience)";
const btn = { height: SIZE.md.height, padding: SIZE.md.padding, flex: "none" };
const nameBtn = { flex: 1, minWidth: 0, textAlign: "left", border: "none", background: "transparent", color: "var(--text-primary)", font: "inherit", fontSize: FONT_SIZE.emphasis, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "4px 0" };
const rowBox = { display: "flex", alignItems: "center", gap: 8, minHeight: 44, borderTop: "1px solid var(--border-default)" };
const KIND_WORD = { place: "Restaurant", manual: "Pin" };

export default function TripPanel({
  plan, plans, marked, ideas, counts, collapsed, onCollapsed, onDone, onRename, onDelete,
  onUnmark, onOpen, onToggleIdea, onHideOthers, onShowAll, onAddPlace, onToggleMark, bounds = null, error, style,
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [nameErr, setNameErr] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [scope, setScope] = useState("all"); // "all" | "view": the ideas list narrowed to what the map is showing now
  const committingRef = useRef(false); // Enter and the blur it causes both commit: only the first may run
  if (!plan) return null;

  const commitRename = async () => {
    if (committingRef.current) return;
    committingRef.current = true;
    try {
      const v = validatePlanName(draft, plans, plan.id);
      if (!v.ok) { setNameErr(v.message); return; }
      if (v.name !== plan.name) { const r = await onRename(plan.id, v.name); if (r && r.ok === false) { setNameErr(r.message); return; } }
      setRenaming(false); setNameErr(null);
    } finally { committingRef.current = false; }
  };
  const listed = ideasForPanel(ideas, { scope, bounds });
  const shownIdeas = ideas.filter((r) => r.state !== "hidden").length;
  const canHideMore = ideas.some((r) => r.state === "shown");

  return (
    <div
      data-testid="food-trip-panel" data-plan-id={plan.id}
      style={{ background: "var(--surface-raised)", border: "1px solid var(--border-default)", borderRadius: RADIUS.lg, boxShadow: PANEL_SHADOW, padding: "6px 10px", display: "flex", flexDirection: "column", minHeight: 0, color: "var(--text-primary)", ...style }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...FOOD_TYPE.label, color: "var(--accent-experience-text)" }}>Planning</div>
          <strong data-testid="food-trip-name" style={{ display: "block", fontSize: FONT_SIZE.emphasis, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{plan.name}</strong>
        </div>
        <Button variant="ghost" onClick={() => onCollapsed(!collapsed)} aria-expanded={!collapsed} data-testid="food-trip-toggle" style={btn}>{collapsed ? "Manage" : "Hide"}</Button>
        <Button onClick={onDone} accent={ACCENT} onAccent={ON_ACCENT} data-testid="food-trip-done" title="Stop planning. The plan is kept, and every hidden trip idea comes back." style={btn}>Done</Button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "0 12px", minHeight: 28, flexWrap: "wrap", flex: "none" }}>
        <span data-testid="food-trip-counts" style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>{countsLine(counts)}</span>
        {onAddPlace && (
          <button type="button" onClick={onAddPlace} data-testid="food-trip-add-place" title="Search for any place and add it to this trip" style={{ border: "none", background: "transparent", padding: "4px 0", minHeight: 28, font: "inherit", fontSize: FONT_SIZE.control, fontWeight: 700, color: "var(--accent-experience-text)", cursor: "pointer" }}>+ Add a place</button>
        )}
        {counts.hidden > 0 && (
          <button type="button" onClick={onShowAll} data-testid="food-trip-show-all-quick" style={{ border: "none", background: "transparent", padding: "4px 0", font: "inherit", fontSize: FONT_SIZE.control, fontWeight: 700, color: "var(--accent-experience-text)", cursor: "pointer", textDecoration: "underline" }}>Show all</button>
        )}
      </div>
      {error && <div role="alert" data-testid="food-trip-error" style={{ fontSize: FONT_SIZE.control, color: "var(--danger-text)", paddingBottom: 4 }}>{error}</div>}

      {!collapsed && (
        <div style={{ overflowY: "auto", minHeight: 0, display: "flex", flexDirection: "column", gap: 6, paddingBottom: 6 }}>
          <div style={{ ...FOOD_TYPE.label, paddingTop: 6 }}>On this trip</div>
          {marked.length === 0
            ? <div data-testid="food-trip-empty" style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>Nothing marked yet. Press “+ Add a place” to search for anywhere, or open a place on the map and press “Add to trip”.</div>
            : marked.map((m) => (
              <div key={m.key} data-testid="food-trip-marked-row" data-key={m.key} style={rowBox}>
                {m.kind === "experience" && <KindBadge kind={m.exp.kind} status={m.exp.status} size={20} />}
                <button type="button" onClick={() => onOpen(m)} title="Open on the map" style={nameBtn}>{m.name}</button>
                <span style={{ flex: "none", fontSize: FONT_SIZE.label, color: "var(--text-secondary)" }}>{m.kind === "experience" ? kindOf(m.exp.kind).label : KIND_WORD[m.kind]}</span>
                <CloseX onClick={() => onUnmark(m)} label={`Take ${m.name} off this trip`} testId="food-trip-unmark" />
              </div>
            ))}

          {ideas.length > 0 && (
            <>
              <div style={{ ...FOOD_TYPE.label, paddingTop: 8 }}>Your ideas · {shownIdeas} of {ideas.length} on the map</div>
              <SegmentedControl
                aria-label="Which ideas to list" data-testid="food-trip-scope" accent={ACCENT} onAccent={ON_ACCENT} value={scope} onChange={setScope}
                options={[{ key: "all", label: "All" }, { key: "view", label: "In this map view" }]}
              />
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Button variant="ghost" onClick={onHideOthers} disabled={!canHideMore} data-testid="food-trip-hide-others" title="Hide every trip idea that is not marked for this trip" style={btn}>Hide all the others</Button>
                <Button variant="ghost" onClick={onShowAll} disabled={counts.hidden === 0} data-testid="food-trip-show-all" style={btn}>Show all</Button>
              </div>
              <div style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>+ adds it to this trip. The switch hides it for this plan only; nothing is deleted.</div>
              {listed.length === 0 && <div data-testid="food-trip-scope-empty" style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>None of your ideas are in this part of the map. Move or zoom the map, or choose All.</div>}
              {listed.map(({ exp, state }) => (
                <div key={exp.id} data-testid="food-trip-idea-row" data-exp-id={exp.id} data-state={state} style={rowBox}>
                  <KindBadge kind={exp.kind} status={exp.status} size={20} />
                  <button type="button" onClick={() => onOpen({ kind: "experience", exp })} title="Open on the map" style={{ ...nameBtn, color: state === "hidden" ? "var(--text-secondary)" : "var(--text-primary)" }}>{exp.name}</button>
                  {onToggleMark && (
                    <button type="button" aria-pressed={state === "marked"} onClick={() => onToggleMark({ exp, state })} data-testid="food-trip-idea-mark" data-on={state === "marked" ? "1" : "0"}
                      aria-label={state === "marked" ? `${exp.name} is on this trip. Tap to take it off.` : `Add ${exp.name} to this trip`}
                      style={{ flex: "none", minWidth: 44, minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "none", background: "transparent", cursor: "pointer", padding: 0 }}>
                      <span aria-hidden="true" style={{ width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: RADIUS.pill, fontWeight: 700, fontSize: FONT_SIZE.emphasis, lineHeight: 1, border: `1px solid ${ACCENT}`, background: state === "marked" ? ACCENT : "transparent", color: state === "marked" ? ON_ACCENT : "var(--accent-experience-text)" }}>{state === "marked" ? "✓" : "+"}</span>
                    </button>
                  )}
                  <button type="button" role="switch" aria-checked={state !== "hidden"} aria-label={`Show ${exp.name} on the map`} onClick={() => onToggleIdea({ exp, state })} data-testid="food-trip-idea-switch"
                    style={{ flex: "none", minWidth: 44, minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "flex-end", border: "none", background: "transparent", cursor: "pointer", padding: 0 }}>
                    <Switch checked={state !== "hidden"} decorative accent={ACCENT} onAccent={ON_ACCENT} />
                  </button>
                </div>
              ))}
            </>
          )}

          <div style={{ borderTop: "1px solid var(--border-default)", paddingTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
            {renaming ? (
              <input
                autoFocus value={draft} aria-label="Trip label" data-testid="food-trip-rename-input" {...noAutofill("trip-label")}
                onChange={(e) => { setDraft(e.target.value); setNameErr(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") commitRename(); else if (e.key === "Escape") { e.stopPropagation(); setRenaming(false); setNameErr(null); } }}
                onBlur={commitRename}
                style={{ width: "100%", boxSizing: "border-box", height: SIZE.md.height, padding: SIZE.md.padding, borderRadius: RADIUS.md, border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)", font: "inherit", ...IOS_NO_ZOOM }}
              />
            ) : (
              <Button variant="ghost" onClick={() => { setDraft(plan.name); setNameErr(null); setRenaming(true); }} data-testid="food-trip-rename" style={{ ...btn, alignSelf: "flex-start" }}>Rename</Button>
            )}
            {nameErr && <div role="alert" data-testid="food-trip-name-error" style={{ fontSize: FONT_SIZE.control, color: "var(--danger-text)" }}>{nameErr}</div>}
            {confirmDelete ? (
              <div data-testid="food-trip-delete-confirm" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: FONT_SIZE.control }}>
                <span style={{ flex: "1 1 160px" }}>Delete this plan? Your places and trip ideas all stay.</span>
                <Button variant="danger" onClick={() => { setConfirmDelete(false); onDelete(plan.id); }} data-testid="food-trip-delete-yes" style={btn}>Delete plan</Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)} style={btn}>Keep</Button>
              </div>
            ) : (
              <Button variant="danger" onClick={() => setConfirmDelete(true)} data-testid="food-trip-delete" style={{ ...btn, alignSelf: "flex-start" }}>Delete plan…</Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
