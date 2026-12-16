/* RailSplit.jsx — NEW-1 (right tool rail). Two module-scope pieces the Site Planner's right rail is
 * built from (MODULE-SCOPE-COMPONENTS: never define either inside SitePlanner's render body).
 *
 *  · RailHeading — small-caps label + a hairline rule that runs to the rail's right edge. ONE rule for
 *    every heading; its spacing numbers are `RAIL` in lib/toolRailModel.js and index.css's `.rail-hdr`
 *    mirrors them (the browser harness measures the page against the model, so they cannot drift).
 *  · RailSplit — a tool row with a flyout, laid out the way the owner chose (2026-11-26, "Road 24′":
 *    the tool and its current setting TOGETHER on the left, the ▾ alone on the right; 2026-11-30 look B1:
 *    a short soft divider and a thin chevron). The LEFT button carries icon + name + the setting ("Road
 *    24′", "Parking 9′×18′", "Building SL", Measure's mode icon) and arms the tool; the RIGHT button is
 *    only the ▾ and only opens the menu. Each half lights up on its own when pointed at. Every ▾ is
 *    one fixed box, so they form a single column down the rail whatever the setting's width. Armed =
 *    ONE flat rounded shape (both halves share the fill, no gap, no shadow, a faint divider between).
 *    The name button keeps its plain accessible name ("Road") so every selector and screen-reader
 *    habit is unchanged; the setting is spoken by the ▾'s own label.
 *    The setting never lives inside the ▾ button (owner rule; test/toolRailLayout).
 *
 * Styling note: the halves take the planner's own `rbtn(active, open)` style object from the caller
 * (one source for fill / ink / open-ring) and only adjust the caret's box here, so a change to the
 * row's look still happens in exactly one place.
 */
export function RailHeading({ children }) {
  return <div className="rail-hdr" data-rail-heading="1">{children}</div>;
}

export function RailSplit({
  icon, label, active, rowStyle, narrow,
  onMain, mainProps = {},
  onCaret, caretLabel, caretProps = {}, expanded,
  value, valueTitle, testid, pillTestid,
}) {
  // Signature budget (ui-inventory): the name button is the SAME shape as every plain rail row (the
  // row style already carries the 4px right padding), and the ▾ is the one other shape. The armed
  // "one flat shape" is painted by the wrapper (`.rail-split.on`, index.css) with both halves
  // transparent, so no half needs its own corner geometry.
  const main = { ...rowStyle, flex: 1, minWidth: 0, boxShadow: "none" };
  const caret = {
    ...rowStyle, flex: "none", width: narrow ? 44 : 24, boxShadow: "none", gap: 0, justifyContent: narrow ? "flex-end" : "center",
    // Caret centre is the same for every row (fixed box), so the ▾ column cannot shift.
    padding: narrow ? "0 15px 0 0" : 0,
  };
  return (
    <div className={`rail-split${active ? " on" : ""}`} data-rail-split={testid || undefined} style={{ display: "flex", gap: 0 }}>
      <button className={`rbtn rail-split-main${active ? " on" : ""}`} style={main} onClick={onMain} aria-expanded={expanded} data-testid={testid} aria-label={typeof label === "string" ? label : undefined} {...mainProps}>
        {icon}
        <span className="rail-main-text">{label}{value ? <>{" "}<span className="rail-main-val" data-rail-value="1">{value}</span></> : null}</span>
      </button>
      <button className={`rbtn rail-split-pill${active ? " on" : ""}`} style={caret} onClick={onCaret}
        aria-haspopup="menu" aria-expanded={expanded} aria-label={caretLabel} title={valueTitle || (caretLabel ? `${caretLabel} · more options` : undefined)}
        data-testid={pillTestid} data-rail-pill={value ? "value" : "plain"} {...caretProps}>
        <svg className="rail-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4.5 L6 7.5 L9 4.5" /></svg>
      </button>
    </div>
  );
}
