/* moduleLoaderTheme — pure theming for the assembling loader (B224).
 *
 * One animation engine, a per-module skin + accent. Kept React-free so the skin
 * resolution is unit-testable and shared cleanly: ModuleLoader.jsx renders the
 * visuals, this decides which grammar + accent + label each module gets.
 */
import { MODULE_ACCENT } from "./moduleAccent.js";

// Only reveal once a load crosses a perceptible delay — fast loads don't flash.
export const SHOW_DELAY_MS = 250;

// Per-module skin: which grammar to draw + the caption.
export const LOADER_SKINS = {
  // B1340512/NEW-1 — the "Stack" mark (the three plates of the brand mark settling
  // into place) replaced the old drawn-parcel skeleton. No caption by design — see
  // ModuleLoader.jsx's StackMark. `label` stays unset here on purpose: ModuleLoader
  // falls back to a generic caption for screen readers only, never rendered on screen.
  "site-planner": { kind: "stack" },
  "scheduler":    { kind: "gantt", label: "Assembling schedule…" },
  "doc-review":   { kind: "gantt", label: "Loading review…" },
  "library":      { kind: "gantt", label: "Opening library…" },  // B524: was hitting the generic "Loading…" fallback
  "notes":        { kind: "gantt", label: "Opening notes…" },
  "model":        { kind: "gantt", label: "Opening spreadsheet…" }, // B1166768 — user-facing name is "Spreadsheet"
  // ⛔ NO "food" ENTRY (NEW-2) — /food is unlisted; it gets the generic "Loading…" fallback
  // below rather than a named skin, consistent with not naming it anywhere in this file.
  // ⛔ NO "dashboard" ENTRY EITHER (B1213312) — every LOADER_SKINS key must have a matching
  // MODULE_ACCENT entry (test/moduleLoaderTheme.test.js's "no drift" guard), and the Dashboard
  // isn't a themed workspace (no module accent of its own — see moduleAccent.js). It gets the
  // generic "Loading…" fallback below, same as any other unlisted id.
};

const FALLBACK = "#e8590c";

/** Resolve a module id to { accent, kind, label }. Unknown ids fall back to the
 *  neutral Stack skin + default accent — never throws, never blank. */
export function resolveLoaderTheme(module) {
  // Unlisted ids (food, dashboard, anything new) get the neutral Stack mark, never a
  // module's own skeleton: the Gantt belongs to Schedule-family modules only (B-food-loader).
  const skin = LOADER_SKINS[module] || { kind: "stack", label: "Loading…" };
  return { accent: MODULE_ACCENT[module] || FALLBACK, kind: skin.kind, label: skin.label };
}
