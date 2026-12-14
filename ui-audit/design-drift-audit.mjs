#!/usr/bin/env node
/* design-drift-audit.mjs — the CI guard behind docs/DESIGN.md (NEW-2).
 *
 * WHY THIS EXISTS. The 2026-07-06 design-language convergence pass normalized control radius to
 * 8 app-wide and built src/shared/ui/controls.jsx; it closed with "a full component-swap is
 * optional future polish" — and that deferral is exactly why the owner is now looking at multiple
 * different radii on the main menu again. Tokens and primitives already exist (radius.js,
 * designTokens.js, controls.jsx, moduleAccent.js, statusTokens.js) but nothing PREVENTS a session
 * from hand-rolling `borderRadius: 6` in a new panel, so every new feature adds its own dialect.
 * This is the guard: modeled directly on ui-audit/contrast-audit.mjs (a pure `auditAll()` scanning
 * real source, consumed by a vitest test that's already a required `npm test` step in build.yml).
 *
 * WHAT IT FLAGS, in any `src/**\/*.{js,jsx}` file outside the declared token layer and the declared
 * drawing-surface list (see docs/DESIGN.md — "Canvas/SVG boundary" and "The token layer"):
 *   - hex   — any raw `#rgb`/`#rrggbb`/`#rrggbbaa` color literal, or a raw `rgb()`/`rgba()` literal.
 *             Zero tolerance: a color can never respond to a theme change if it isn't a token, so
 *             there is no "close enough" case the way there is for a numeric scale.
 *   - radius — a raw `borderRadius`/`border-radius` numeric literal that is NOT one of RADIUS's
 *             values (imported from radius.js, never re-typed here). A literal that already equals
 *             a token's pixel value (e.g. `borderRadius: 8`) is not flagged by this check — that is
 *             real but softer debt (docs/DESIGN.md's radius section, exception 3) for NEW-3's
 *             inventory to find and mechanically repoint; this guard targets the VISIBLE drift the
 *             owner actually reported (a genuinely off-scale corner), not the import-vs-literal nit.
 *   - fontSize — a raw `fontSize`/`font-size` numeric literal that is NOT one of FONT_SIZE's values
 *             (imported from designTokens.js).
 *
 * ESCAPE HATCH: an inline `// design-exempt: <reason>` comment on the flagged line. Every exemption
 * — both this per-line kind and the file-level drawing-surface/token-layer kind — is returned in the
 * report and PRINTED by the CLI, so the exempt list stays visible instead of quietly accumulating
 * (the NEW-2 brief's explicit requirement).
 *
 * ⛔ WHY THIS IS A RATCHET, NOT A ZERO-TOLERANCE GATE (mirrors scripts/verification-queue-audit.mjs
 * exactly — same shape, same reason). A sweep at the time this guard was written found 996 raw
 * hex/rgba literals across 81 files outside the drawing-surface list: real, pre-existing chrome
 * debt (dark-themed modals reimplementing a whole palette, hardcoded toast colors, a locally
 * duplicated status palette). Failing the build on all of it on day one would either never land, or
 * land red and train everyone to ignore it — the exact failure CLAUDE.md's own note on this item
 * warns about ("a guard checked in red trains everyone to ignore it"). So `--check` reads a
 * checked-in ceiling (ui-audit/design-drift-ceiling.json) and fails ONLY if a count exceeds it —
 * new drift is blocked from day one, today's debt is inherited honestly, and every fix lowers the
 * ceiling in the same commit via `--write-ceiling`.
 *
 * USAGE:
 *   node ui-audit/design-drift-audit.mjs                → print the report table + every exemption
 *   node ui-audit/design-drift-audit.mjs --json          → machine-readable report
 *   node ui-audit/design-drift-audit.mjs --check         → CI gate; exit 1 if counts exceed the ceiling
 *   node ui-audit/design-drift-audit.mjs --write-ceiling → (re)write the ceiling to the CURRENT counts
 */
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, relative, sep } from "node:path";
import { RADIUS } from "../src/shared/ui/radius.js";
import { FONT_SIZE } from "../src/shared/ui/designTokens.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const SRC = join(REPO, "src");
const CEILING = join(HERE, "design-drift-ceiling.json");

/* ---------------------------------------------------------------------------------------------
 * THE TOKEN LAYER — these files DEFINE the numbers everything else consumes, so a literal in them
 * is the source of truth, not a violation. Kept as an exact-path allowlist (never a glob) so the
 * list stays reviewable — see docs/DESIGN.md "The token layer".
 * ------------------------------------------------------------------------------------------- */
export const TOKEN_LAYER_FILES = [
  "src/shared/ui/moduleAccent.js",
  "src/shared/ui/statusTokens.js",
  "src/shared/brand/tokens.js",
  "src/shared/ui/radius.js",
  "src/shared/ui/designTokens.js",
  "src/shared/theme/palette.js",
  "src/shared/ui/controls.jsx",
];

/* ---------------------------------------------------------------------------------------------
 * THE DRAWING-SURFACE LAYER — plan geometry, map markers, and print/export sheets. Colors here
 * represent DRAWN CONTENT, not app chrome, and are not governed by this scale — see docs/DESIGN.md
 * "Canvas/SVG boundary" for the reasoning behind each entry (incl. the stated, not hidden,
 * limitation on SitePlanner.jsx, which still mixes some chrome into the same file pending the
 * B287058 decomposition). A file NOT on this list is still counted — nothing here is a silent
 * carve-out for "most of it is canvas anyway".
 * ------------------------------------------------------------------------------------------- */
export const DRAWING_SURFACE_FILES = [
  "src/workspaces/site-planner/SitePlanner.jsx",
  // B1064 — code extracted from SitePlanner.jsx keeps the file's standing exemption, so a pure move cannot change what this
  // audit counts (the Yield/Drainage panels and NumInput were exempt as part of it; holding them to the chrome standard is a
  // separate decision, not a side effect of a refactor).
  "src/workspaces/site-planner/components/elementRender.jsx",
  "src/workspaces/site-planner/components/NumInput.jsx",
  "src/workspaces/site-planner/components/YieldDrainagePanels.jsx",
  "src/workspaces/site-planner/components/yieldPanelParts.jsx", // audit batch L3
  "src/workspaces/site-planner/components/drainageBlocks.jsx", // audit batch L3
  "src/workspaces/site-planner/lib/planRenderHelpers.jsx",
  // Audit batch G1 — pieces moved verbatim out of SitePlanner.jsx keep its exemption.
  "src/workspaces/site-planner/components/PropFields.jsx",
  "src/workspaces/site-planner/components/WallRows.jsx",
  "src/workspaces/site-planner/components/PlannerIcons.jsx",
  "src/workspaces/site-planner/components/PondInspector.jsx", // audit batch G5
  "src/workspaces/site-planner/components/MarkupInspector.jsx", // audit batch G5
  "src/workspaces/site-planner/components/InspectorHeaders.jsx", // audit batch G5
  "src/workspaces/site-planner/components/BuildingInspectorSections.jsx", // audit batch G2
  "src/workspaces/site-planner/components/RoadInspectorSections.jsx", // audit batch G2
  "src/workspaces/site-planner/components/ElementInspectors.jsx", // audit batch G5
  "src/workspaces/site-planner/components/LeftPanelBody.jsx", // audit batch G6
  "src/workspaces/site-planner/components/PlannerContextMenus.jsx", // audit batch G6
  "src/workspaces/site-planner/lib/plannerConstants.js",
  "src/workspaces/site-planner/lib/floodFootprintMemo.js",
  "src/workspaces/site-planner/lib/plannerShared.js",
  "src/workspaces/site-planner/lib/layers.js",
  "src/workspaces/site-planner/lib/desotoLayers.js", // B2507057 — registry rows of the same kind as layers.js: map ink for drawn utility lines
  "src/workspaces/site-planner/lib/floridaLayers.js", // B2452976 — registry rows of the same kind as layers.js: map ink for drawn hazard / jurisdiction layers
  "src/workspaces/site-planner/lib/oklahomaLayers.js", // NEW-1 (Oklahoma screening) — registry rows of the same kind as layers.js: map ink for drawn wells, cleanup sites, dams, tribal areas and protected waters
  "src/workspaces/site-planner/lib/desotoZoning.js", // B2507058 — zone-class map ink (a zoning wash), not chrome
  "src/workspaces/site-planner/lib/sugarLandLayers.js", // NEW-1 (City of Sugar Land) — registry rows of the same kind as layers.js / desotoLayers.js: map ink for drawn washes, lines and points (the legend colours), not chrome
  "src/workspaces/site-planner/lib/houstonMetroLayers.js", // NEW-1/2/3 (Houston-metro sweep, 2026-11-12) — registry rows of the same kind as layers.js / sugarLandLayers.js: map ink for the thoroughfare-plan classes (the City's own renderer colours), the nine airport tiers and the evacuation zones, plus their legend swatches — not chrome
  "src/workspaces/site-planner/lib/sugarLandZoning.js", // NEW-1 (City of Sugar Land) — zone-family map ink (a zoning wash), the sibling of desotoZoning.js
  "src/workspaces/site-planner/lib/txCityZoning.js", // NEW-1 (Texas city zoning: Richmond, Fulshear, Stafford) — zone-family map ink (a zoning wash), the sibling of sugarLandZoning.js
  "src/workspaces/site-planner/lib/rutherfordZoning.js", // NEW-1 (Rutherford County TN, 2026-11-12) — zone-family map ink (a zoning wash), the sibling of desotoZoning.js / sugarLandZoning.js
  "src/workspaces/site-planner/lib/sugarLandThoroughfare.js", // NEW-1 (City of Sugar Land) — the thoroughfare-class line ink (map ink and legend read one table), not chrome
  "src/workspaces/site-planner/lib/sugarLandUtilities.js", // NEW-1 (City of Sugar Land water / sewer, 2026-11-06) — the water / sewer line and point ink (map ink and legend read one table), not chrome
  "src/workspaces/site-planner/lib/mississippiLayers.js", // B2539744 — registry rows of the same kind as layers.js / desotoLayers.js: map ink for drawn points, lines and washes (the legend colours), not chrome
  "src/workspaces/site-planner/lib/tennesseeLayers.js", // B2521584 — registry rows of the same kind as layers.js: map ink for drawn Tennessee layers
  "src/workspaces/site-planner/lib/tennesseeStreamBuffers.js", // B2521584 — the drawn buffer-band ink, not chrome
  "src/workspaces/site-planner/lib/coloradoLayers.js", // B2528688 — registry rows of the same kind as layers.js: map ink (well status, flowline, zoning washes), and the legend swatches built from the SAME tables — not chrome
  "src/workspaces/site-planner/lib/georgiaLayers.js", // NEW-1 (Georgia due-diligence gaps) — registry rows of the same kind as layers.js: map ink for drawn layers
  "src/workspaces/site-planner/lib/vectorLayers.js",
  "src/workspaces/site-planner/lib/planStyle.js",
  "src/workspaces/site-planner/lib/easements.js",
  "src/workspaces/site-planner/lib/mitigationHeatmap.js",
  "src/workspaces/site-planner/lib/jurisdiction.js",
  "src/workspaces/site-planner/lib/printSheet.js",
  "src/workspaces/notes/lib/notesPrint.js",
  // NEW-1 (2026-10-29) — the Notes paste-options drawings and the table-as-picture renderer. The first is OUR
  // illustration of Word's/Excel's Paste Options icons (a clipboard plus a mark; fixed art, owner-approved from a
  // mockup, with a dark-theme twin for the few ink colours via custom properties); the second rasterises a table
  // onto PAPER (light page, dark ink) for a picture that must read the same in either theme — an export surface,
  // the same reasoning as notesPrint.js above. Neither is app chrome.
  "src/workspaces/notes/components/PasteIcons.jsx",
  "src/workspaces/notes/lib/notesTablePicture.js",
  "src/workspaces/food/lib/ratingColor.js",
  "src/workspaces/food/lib/foodPins.js", // Food globe — the pin ink painted into the MapLibre style (the same palette the old Leaflet markers used), map ink not chrome
  "src/shared/basemaps/glBasemap.js", // Food globe — the colour of space and of the ground behind imagery inside the map style, map ink not chrome
  "src/shared/map/locateControlGL.js", // Food globe — the blue "you are here" dot drawn on the map (Google's own blue, as the Leaflet control did), map ink not chrome
  "src/shared/theme/familyInk.js",
  // B711329 — a KML/KMZ export renders in GOOGLE EARTH, a third-party app with no access to our
  // CSS custom properties, so its feature colors and placemark-balloon inline styles can never be
  // theme tokens — the same reasoning that exempts printSheet.js above (an export/print surface,
  // not app chrome). Its sibling site-planner/lib/kmzExport.js carries the identical untokenized
  // boundary color but predates this exemption list and isn't retroactively added here — pre-
  // existing debt this item didn't touch, left for its own session.
  "src/shared/comps/lib/kmlExport.js",
  "src/workspaces/site-planner/lib/chambersLayers.js", // B2671240 (Chambers County) — registry rows of the same kind as layers.js / desotoLayers.js: map ink for drawn utility lines, drainage-plan washes and points
  "src/workspaces/site-planner/lib/montBelvieuZoning.js", // B2671240 — zone-family map ink (a zoning wash), the sibling of sugarLandZoning.js
  "src/workspaces/site-planner/lib/baytownZoning.js", // B2671240 — zone-family map ink (a zoning wash), the sibling of sugarLandZoning.js
];

// The Schedule page (audit batch J3) moved from public/sequence/index.html into src/workspaces/scheduler/page/. It is a
// standalone iframe with its own stylesheet and hand-typed colours / sizes / radii that were never counted (the old file
// sat outside src/). Counting them now would jump the ceiling for code nobody touched, so the folder is exempt as a whole
// until the page adopts the shared tokens (owner-approved 2026-11-24; tracked as B2671325, which removes this line; the grid / Gantt / Task Report ROW colours are already tokens).
const LEGACY_PAGE_DIR = "src/workspaces/scheduler/page/";
const EXEMPT_FILES = new Set([...TOKEN_LAYER_FILES, ...DRAWING_SURFACE_FILES]);

const RADIUS_VALUES = new Set(Object.values(RADIUS));
const FONT_SIZE_VALUES = new Set(Object.values(FONT_SIZE));

const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const RGB_RE = /rgba?\([^)]*\)/g;
const RADIUS_PROP_RE = /border-?[Rr]adius\s*:\s*["'`]?(\d+(?:\.\d+)?)(?:px)?\b/g;
const FONT_PROP_RE = /font-?[Ss]ize\s*:\s*["'`]?(\d+(?:\.\d+)?)(?:px)?\b/g;
const EXEMPT_COMMENT_RE = /\/\/\s*design-exempt:\s*(.+?)\s*$/;

function walk(dir, onFile) {
  for (const name of readdirSync(dir).sort()) {
    if (name === "node_modules" || name === ".git" || name === "dist") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, onFile);
    else if (/\.(jsx?|tsx?)$/.test(name)) onFile(full);
  }
}

function relPath(absPath) {
  return relative(REPO, absPath).split(sep).join("/");
}

// Scan one file's text for all three kinds. Returns { violations: [...], exemptions: [...] }.
export function scanFile(rel, text) {
  const violations = [];
  const exemptions = [];
  const lines = text.split("\n");

  const record = (kind, lineNo, snippet, detail) => {
    const line = lines[lineNo - 1] || "";
    const exemptMatch = line.match(EXEMPT_COMMENT_RE);
    const entry = { file: rel, line: lineNo, kind, snippet: snippet.trim(), detail };
    if (exemptMatch) exemptions.push({ ...entry, reason: exemptMatch[1].trim() });
    else violations.push(entry);
  };

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    for (const m of line.matchAll(HEX_RE)) record("hex", lineNo, line, m[0]);
    for (const m of line.matchAll(RGB_RE)) record("hex", lineNo, line, m[0]);
    for (const m of line.matchAll(RADIUS_PROP_RE)) {
      const val = parseFloat(m[1]);
      if (!RADIUS_VALUES.has(val)) record("radius", lineNo, line, `${m[0]} (${val} not in RADIUS scale)`);
    }
    for (const m of line.matchAll(FONT_PROP_RE)) {
      const val = parseFloat(m[1]);
      if (!FONT_SIZE_VALUES.has(val)) record("fontSize", lineNo, line, `${m[0]} (${val} not in FONT_SIZE scale)`);
    }
  });

  return { violations, exemptions };
}

export function scanRepo({ root = SRC } = {}) {
  const allViolations = [];
  const allExemptions = [];
  const exemptFiles = new Set();
  walk(root, (absPath) => {
    const rel = relPath(absPath);
    if (EXEMPT_FILES.has(rel) || rel.startsWith(LEGACY_PAGE_DIR)) { exemptFiles.add(rel); return; }
    const text = readFileSync(absPath, "utf8");
    const { violations, exemptions } = scanFile(rel, text);
    allViolations.push(...violations);
    allExemptions.push(...exemptions);
  });
  return { violations: allViolations, exemptions: allExemptions, exemptFiles: [...exemptFiles].sort() };
}

export function auditAll() {
  const { violations, exemptions, exemptFiles } = scanRepo();
  const counts = { hex: 0, radius: 0, fontSize: 0 };
  for (const v of violations) counts[v.kind]++;
  return { violations, exemptions, exemptFiles, counts, total: violations.length };
}

function loadCeiling() {
  if (!existsSync(CEILING)) return null;
  return JSON.parse(readFileSync(CEILING, "utf8"));
}

function writeCeiling(report) {
  const ceiling = {
    hexCeiling: report.counts.hex,
    radiusCeiling: report.counts.radius,
    fontSizeCeiling: report.counts.fontSize,
    writtenAt: new Date().toISOString().slice(0, 10),
    note: "Ratchet ceiling for ui-audit/design-drift-audit.mjs --check (same shape as " +
      "scripts/verification-queue-ceiling.json). Regenerate with " +
      "`node ui-audit/design-drift-audit.mjs --write-ceiling` after a session genuinely lowers a " +
      "count — never raise it to silence a real regression.",
  };
  writeFileSync(CEILING, JSON.stringify(ceiling, null, 2) + "\n");
  return ceiling;
}

export function checkCeiling(report, ceiling) {
  const problems = [];
  if (!ceiling) {
    problems.push("No ui-audit/design-drift-ceiling.json — run --write-ceiling once to establish a baseline.");
    return { ok: false, problems };
  }
  for (const [kind, key] of [["hex", "hexCeiling"], ["radius", "radiusCeiling"], ["fontSize", "fontSizeCeiling"]]) {
    if (report.counts[kind] > ceiling[key]) {
      const offenders = report.violations.filter((v) => v.kind === kind).slice(0, 10)
        .map((v) => `${v.file}:${v.line}`).join(", ");
      problems.push(
        `${kind} drift grew: ${report.counts[kind]} > ceiling ${ceiling[key]}. ` +
        `New/moved offenders (first 10): ${offenders || "(see full report)"}`
      );
    }
  }
  return { ok: problems.length === 0, problems };
}

function printReport(report) {
  console.log(`design-drift-audit — ${report.total} violation(s) across scanned src/**/*.{js,jsx}`);
  console.log(`  raw hex/rgb literals:      ${report.counts.hex}`);
  console.log(`  off-scale borderRadius:    ${report.counts.radius}`);
  console.log(`  off-scale fontSize:        ${report.counts.fontSize}`);
  console.log(`  files exempted (token layer + drawing surface): ${report.exemptFiles.length}`);
  for (const f of report.exemptFiles) console.log(`    · ${f}`);
  console.log(`  inline // design-exempt: comments honored: ${report.exemptions.length}`);
  for (const e of report.exemptions) console.log(`    · ${e.file}:${e.line} [${e.kind}] ${e.snippet} — ${e.reason}`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const report = auditAll();
  if (process.argv.includes("--write-ceiling")) {
    const ceiling = writeCeiling(report);
    console.log(`ui-audit/design-drift-ceiling.json written — hex=${ceiling.hexCeiling}, radius=${ceiling.radiusCeiling}, fontSize=${ceiling.fontSizeCeiling}.`);
  } else if (process.argv.includes("--check")) {
    const { ok, problems } = checkCeiling(report, loadCeiling());
    if (!ok) {
      console.error("Design-drift ceiling check FAILED:\n" + problems.map((p) => "  • " + p).join("\n"));
      process.exit(1);
    }
    console.log(`Design-drift ceiling check passed (hex ${report.counts.hex}, radius ${report.counts.radius}, fontSize ${report.counts.fontSize} — all ≤ ceiling).`);
  } else if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
}
