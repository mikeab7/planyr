#!/usr/bin/env node
/* workflow-inventory.mjs — builds the rerunnable UI QA checklist (owner ask 2026-12-14: "list every
 * single workflow ... every individual thing ... and see where they break or where they're
 * inconsistent").
 *
 * INPUT  docs/testing/workflow-inventory/data/*.json — one file per slice of the app, each
 *        { module, surfaces: [{ surface, entry, elements: [{ name, kind, actions[], conditions[], source }] }] }.
 *        Built by reading the code (every rendered label / menu item / shortcut / gesture), not docs.
 *        A slice with the same `module` as another is merged into it.
 * INPUT  docs/testing/workflow-inventory/results/<module-slug>.json — the run ledger, ONE FILE PER MODULE
 *        (so parallel module runs never conflict): { "<rowId>": { status, date, by, evidence, note, ref } }.
 *        status ∈ pass | broken | inconsistent | blocked | n/a.
 * OUTPUT docs/testing/workflow-inventory/README.md (summary + how to run) and one checklist file per
 *        module, docs/testing/workflow-inventory/<module-slug>.md, one row per element × case.
 *
 * Rows:
 *   - per ELEMENT: "works" (does what its label says) + one row per declared action, plus
 *     "undo reverses it", "redo re-applies it" and "survives a reload" for every action that
 *     changes saved work, plus the REVERSE of each paired action (create↔delete, show↔hide…) — the
 *     owner's 2026-11-24 rule that every fix is tested in the reverse direction too.
 *   - per SURFACE: the cross-cutting cases (light theme, dark theme, phone width, empty state,
 *     long names, two tabs open, reload mid-action, keyboard only).
 * Row ids are stable slugs (module.surface.element.case) so results survive regeneration;
 * a row whose id no longer exists is reported as ORPHANED, never silently dropped.
 *
 * Usage: node ui-audit/workflow-inventory.mjs           # write the markdown
 *        node ui-audit/workflow-inventory.mjs --check   # fail if the markdown is stale or a source path is missing
 *        node ui-audit/workflow-inventory.mjs --next <module-slug> [n]  # print the next n untested rows (default 25)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "docs/testing/workflow-inventory");
const DATA = path.join(DIR, "data");
const RESULTS_DIR = path.join(DIR, "results");

const MUTATING = new Set(["create", "rename", "edit", "delete", "drag", "resize", "reorder", "paste", "duplicate",
  "rotate", "group", "lock", "indent", "outdent", "nest", "move", "upload", "import", "format", "rate", "dock-undock"]);
const REVERSE = { create: "delete", delete: "create (restore / undo)", lock: "unlock", group: "ungroup", indent: "outdent",
  outdent: "indent", open: "close", toggle: "toggle back", "multi-select": "deselect one / clear selection",
  copy: "paste", cut: "paste", resize: "resize smaller AND larger", drag: "drag back", upload: "delete the upload",
  import: "remove what was imported", "sign-in": "sign-out" };
const ACTION_TEXT = {
  open: "opens", close: "closes", create: "creates a new one", rename: "renames (empty name refused, long name fits)",
  edit: "edits and the new value sticks", delete: "deletes", undo: "Ctrl+Z / Undo reverses it", redo: "Redo re-applies it",
  drag: "drags", resize: "resizes", reorder: "reorders", copy: "copies", paste: "pastes", duplicate: "duplicates",
  "multi-select": "works on a multi-selection", toggle: "toggles", select: "selects", export: "exports a correct file",
  import: "imports", share: "shares", "sign-in": "signs in", "sign-out": "signs out", navigate: "navigates to the right place",
  "escape-dismiss": "Escape dismisses it", "outside-click-dismiss": "clicking outside dismisses it",
  "keyboard-nav": "reachable and usable by keyboard", zoom: "zooms", pan: "pans", rotate: "rotates", group: "groups",
  lock: "locks", snap: "snaps", indent: "indents", outdent: "outdents", nest: "nests", format: "formats",
  upload: "uploads", download: "downloads", move: "moves", rate: "rates", "dock-undock": "docks / floats",
};
const SURFACE_CASES = [
  ["theme-light", "Light theme: legible, nothing low-contrast, no raw white-on-white"],
  ["theme-dark", "Dark theme: legible, nothing stuck in light colours"],
  ["phone", "Phone width (WebKit, portrait + landscape): reachable, nothing clipped or overlapping"],
  ["empty", "Empty state: says what to do, no blank panel or error"],
  ["long-names", "Long names / long text: wraps or truncates cleanly, nothing overlaps"],
  ["two-tabs", "Two tabs open on the same project: a change in one shows in the other, no false conflict"],
  ["reload-mid", "Reload in the middle of an action: nothing lost, nothing duplicated"],
  ["keyboard", "Keyboard only: focus visible, Tab order sensible, Escape closes"],
];

export const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";

export function loadSlices() {
  const byModule = new Map();
  for (const f of fs.readdirSync(DATA).filter((f) => f.endsWith(".json")).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
    if (!byModule.has(j.module)) byModule.set(j.module, { module: j.module, files: [], surfaces: [] });
    const m = byModule.get(j.module);
    m.files.push(f);
    m.surfaces.push(...j.surfaces);
  }
  return [...byModule.values()];
}

export function buildRows(mod) {
  const ms = slug(mod.module);
  const seen = new Set();
  const uniq = (id) => { let u = id, i = 2; while (seen.has(u)) u = `${id}-${i++}`; seen.add(u); return u; };
  const surfaces = [];
  for (const s of mod.surfaces) {
    const ss = slug(s.surface);
    const rows = [];
    for (const e of s.elements || []) {
      const es = slug(e.name);
      const acts = [...new Set(e.actions || [])];
      const cases = [["works", `does what its label says`]];
      for (const a of acts) cases.push([a, ACTION_TEXT[a] || a]);
      if (acts.some((a) => MUTATING.has(a))) {
        if (!acts.includes("undo")) cases.push(["undo", "Ctrl+Z / Undo reverses the change"]);
        if (!acts.includes("redo")) cases.push(["redo", "Redo re-applies it"]);
        cases.push(["persists", "the change survives a reload"]);
      }
      for (const a of acts) if (REVERSE[a]) cases.push([`reverse-${a}`, `reverse direction: ${REVERSE[a]}`]);
      const base = uniq(`${ms}.${ss}.${es}`);
      for (const [c, text] of cases) rows.push({ id: `${base}.${c}`, element: e, caseText: text });
    }
    const sbase = uniq(`${ms}.${ss}.__surface`);
    for (const [c, text] of SURFACE_CASES) rows.push({ id: `${sbase}.${c}`, element: null, caseText: text });
    surfaces.push({ surface: s, rows });
  }
  return surfaces;
}

const ICON = { pass: "✅", broken: "❌", inconsistent: "⚠️", blocked: "⛔", "n/a": "➖" };
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

function renderModule(mod, results) {
  const surfaces = buildRows(mod);
  const all = surfaces.flatMap((s) => s.rows);
  const count = (st) => all.filter((r) => results[r.id]?.status === st).length;
  const out = [];
  out.push(`# ${mod.module} — workflow checklist`, "");
  out.push(`**Generated by \`node ui-audit/workflow-inventory.mjs\` from \`data/${mod.files.join("`, `data/")}\` + \`results/${slug(mod.module)}.json\` — do not hand-edit; record results in \`results/${slug(mod.module)}.json\`.**`, "");
  out.push(`${all.length} rows · ✅ ${count("pass")} · ❌ ${count("broken")} · ⚠️ ${count("inconsistent")} · ⛔ ${count("blocked")} · untested ${all.filter((r) => !results[r.id]).length}`, "");
  for (const { surface, rows } of surfaces) {
    out.push(`## ${surface.surface}`, "", `How to get there: ${surface.entry || "—"}`, "");
    out.push("| Element | Kind | Cases (row id = element id + \`.\` + case) | Source |", "|---|---|---|---|");
    const groups = [];
    for (const r of rows) {
      const base = r.id.slice(0, r.id.lastIndexOf("."));
      if (!groups.length || groups[groups.length - 1].base !== base) groups.push({ base, element: r.element, rows: [] });
      groups[groups.length - 1].rows.push(r);
    }
    for (const g of groups) {
      const e = g.element;
      const cases = g.rows.map((r) => {
        const res = results[r.id];
        const c = r.id.slice(g.base.length + 1);
        return `${res ? ICON[res.status] || res.status : "☐"} ${c}${res?.ref ? ` (${res.ref})` : ""}`;
      }).join(" · ");
      out.push(`| ${cell(e ? e.name : "(whole surface)")}${e && e.conditions?.length ? ` <br><sub>${cell(e.conditions.join("; "))}</sub>` : ""} <br><sub>\`${g.base}\`</sub> | ${cell(e ? e.kind : "surface")} | ${cell(cases)} | ${cell(e?.source || "")} |`);
    }
    out.push("");
  }
  return { md: out.join("\n"), total: all.length, ids: all.map((r) => r.id), counts: { pass: count("pass"), broken: count("broken"), inconsistent: count("inconsistent"), blocked: count("blocked") } };
}

function renderReadme(mods) {
  const out = [];
  out.push("# Workflow inventory — the rerunnable UI QA checklist", "");
  out.push("**Generated by `node ui-audit/workflow-inventory.mjs` — do not hand-edit this file; edit `data/*.json` (what exists) or `results/<module>.json` (what a run found).**", "");
  out.push("Every user-reachable control in Planyr, read out of the code (rendered labels, menu items, right-click menus, keyboard shortcuts, gestures, panels, notices), crossed with the cases a professional QA pass walks: does it work, every action it offers, undo / redo / reload for anything that changes saved work, the reverse direction of each action, and per screen: light theme, dark theme, phone width, empty state, long names, two tabs, reload mid-action, keyboard only.", "");
  out.push("| Module | Rows | ✅ pass | ❌ broken | ⚠️ inconsistent | ⛔ blocked | untested | Checklist |", "|---|---|---|---|---|---|---|---|");
  let T = 0;
  for (const m of mods) {
    T += m.total;
    const tested = m.counts.pass + m.counts.broken + m.counts.inconsistent + m.counts.blocked;
    out.push(`| ${m.module} | ${m.total} | ${m.counts.pass} | ${m.counts.broken} | ${m.counts.inconsistent} | ${m.counts.blocked} | ${m.total - tested} | [${m.file}](${m.file}) |`);
  }
  out.push("", `**${T} rows in total.**`, "");
  out.push("Case names: `works` = does what its label says; an action name (`open`, `delete`, `drag`…) = that action works; `undo` / `redo` / `persists` = for anything that changes saved work; `reverse-<action>` = the reverse direction (create↔delete, grow AND shrink, add AND remove); surface cases: `theme-light`, `theme-dark`, `phone`, `empty`, `long-names`, `two-tabs`, `reload-mid`, `keyboard`. Full wording: `node ui-audit/workflow-inventory.mjs --next <module>`.", "");
  out.push("## How to run a pass", "");
  out.push("1. **Never on real work.** Duplicate a real plan/project into a throwaway named `QA scratch <date>` (constraint #7, #15) and delete it at the end of the run, without asking. Signed-in checks use `e2e@planyr.test` (`ui-audit/lib/signedInSession.mjs`) or the owner's browser; logged-out rows can run against a local `npm run build && npm run preview`.");
  out.push("2. **Prove the build.** Read `/version.json` (cache `no-store`) in the same call as the first assertion (`docs/AGENT-RULES.md`).");
  out.push("3. **Walk one module at a time.** `node ui-audit/workflow-inventory.mjs --next <module-slug> 25` prints the next untested rows. For each row, do the action the way a person would (real clicks and keys, never a synthetic keystroke — SYNTHETIC-KEYS-DONT-EDIT), then the case.");
  out.push("4. **Record** each row in `results/<module-slug>.json` (one file per module, so parallel runs never conflict): `{ \"status\": \"pass|broken|inconsistent|blocked|n/a\", \"date\": \"YYYY-MM-DD\", \"by\": \"<session>\", \"evidence\": \"<screenshot path / spec / measurement>\", \"note\": \"…\", \"ref\": \"B#### / PR #\" }`. **broken** = does not do what it says; **inconsistent** = works but differs from the same action elsewhere in the app (name, place, shortcut, look); **blocked** = could not be reached (say why).");
  out.push("5. **File and fix.** Every ❌/⚠️ gets a `B#` (DEDUPE-FIRST) and is fixed under STANDING RULE #1, one PR per bug or tight group, verified live including the reverse and adjacent cases. A finding that is a design choice goes to the owner with mockups (interactive HTML, several real options) and is never fixed unilaterally.");
  out.push("6. **Regenerate** (`node ui-audit/workflow-inventory.mjs`) and commit `results/` + the markdown together.", "");
  out.push("## Keeping it true", "");
  out.push("When a control is added, renamed or removed, update the matching `data/*.json` element in the same PR. `--check` fails if a cited source file no longer exists or the markdown is stale. The data was first built 2026-12-14 by reading the code; line numbers in `source` are pointers (± a few lines), the path is checked.", "");
  out.push("Known thin spots of the first build (expand them when that module is walked): Properties-inspector sub-fields of Pond / Drainage / Yield are grouped by label group; Schedule's Settings / Automation / Contacts / Meeting calendars inner controls are grouped; Dashboard cards and Admin tables are summarised; Spreadsheet ribbon items come from Univer's own menu schema; dynamic GIS layer rows are listed as one pattern row.", "");
  return out.join("\n");
}

function main() {
  const argv = process.argv.slice(2);
  const results = {};
  if (fs.existsSync(RESULTS_DIR)) for (const f of fs.readdirSync(RESULTS_DIR).filter((f) => f.endsWith(".json"))) Object.assign(results, JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), "utf8")));
  const mods = loadSlices().map((m) => ({ ...m, file: `${slug(m.module)}.md`, ...renderModule(m, results) }));
  const allIds = new Set(mods.flatMap((m) => m.ids));

  if (argv[0] === "--next") {
    const m = mods.find((x) => slug(x.module) === argv[1] || x.file === `${argv[1]}.md`);
    if (!m) { console.error(`modules: ${mods.map((x) => slug(x.module)).join(", ")}`); process.exit(2); }
    const n = Number(argv[2] || 25);
    const rows = buildRows(m).flatMap((s) => s.rows.map((r) => ({ ...r, surface: s.surface }))).filter((r) => !results[r.id]).slice(0, n);
    for (const r of rows) console.log(`${r.id}\n   ${r.surface.entry} › ${r.element ? r.element.name : "(surface)"} — ${r.caseText}`);
    return;
  }

  const problems = [];
  for (const m of mods) for (const s of m.surfaces) for (const e of s.elements || []) {
    const p = String(e.source || "").split(":")[0];
    if (p && !p.startsWith("node_modules") && !fs.existsSync(path.join(ROOT, p))) problems.push(`missing source ${p} (${m.module} › ${s.surface} › ${e.name})`);
  }
  const orphans = Object.keys(results).filter((id) => !allIds.has(id));
  for (const o of orphans) problems.push(`orphaned result ${o} (its row no longer exists — move it to the renamed row)`);

  const outputs = [["README.md", renderReadme(mods)], ...mods.map((m) => [m.file, m.md])];
  if (argv[0] === "--check") {
    for (const [f, md] of outputs) {
      const cur = fs.existsSync(path.join(DIR, f)) ? fs.readFileSync(path.join(DIR, f), "utf8") : "";
      if (cur !== md + "\n") problems.push(`${f} is stale — run node ui-audit/workflow-inventory.mjs`);
    }
    if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
    console.log(`workflow inventory OK — ${allIds.size} rows`);
    return;
  }
  for (const [f, md] of outputs) fs.writeFileSync(path.join(DIR, f), md + "\n");
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  for (const m of mods) { const f = path.join(RESULTS_DIR, `${slug(m.module)}.json`); if (!fs.existsSync(f)) fs.writeFileSync(f, "{}\n"); }
  console.log(`wrote ${outputs.length} files, ${allIds.size} rows`);
  if (problems.length) console.log(`warnings:\n${problems.join("\n")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
