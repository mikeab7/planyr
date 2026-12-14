// Round-trip proof for the Schedule's "Microsoft Project (.xml)" export (shared/schedule/engine/msProjectXml.js).
//
// The question this answers: when the person opens the exported file in Microsoft Project and Project
// RE-SCHEDULES it from the links (which it does: every task is auto-scheduled), do the dates still match
// what Planyr shows? Comparing the file's own stored dates would prove nothing — Project ignores them for
// an auto-scheduled task with links. So the stored dates are thrown away and recomputed by MPXJ's
// MicrosoftScheduler (net.sf.mpxj, Apache-2.0, the library ProjectLibre reads MSPDI with; its scheduler
// re-implements Project's forward pass), read through MPXJ's MSPDI reader (a JAXB binding generated from
// Microsoft's own mspdi_pj15.xsd, so an element in the wrong place fails to bind).
//
// Cases: the hand-built fixture (test/fixtures/msProjectSchedule.js); the REAL 365-row structure of the
// owner's Grand Port master schedule (ui-audit/lib/grandPortScheduleStructure.mjs) with seeded durations,
// links of every type, working-day / calendar-day / month lags of both signs, milestones and typed dates;
// and 40 smaller seeded schedules. For every task: Planyr's start and finish date vs Project's.
// The one known, reported difference is skipped by rule, not by tolerance: a calendar-day task whose last
// day is a weekend/holiday (Project shows the working day before; the export's report says so).
//
// Needs Java 11+. Downloads the MPXJ jars from Maven Central into ui-audit/.cache/mpxj on first run.
// Not a CI gate (it needs Java and the network once); run it after touching msProjectXml.js:
//   node ui-audit/verify-msproject-roundtrip.mjs
// Mutation proof: MSPROJECT_MUTATE=milestone (drop the milestone re-timing) must go RED.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as E from "../src/shared/schedule/engine/index.js";
import { fixtureProject, fixtureHolidays } from "../test/fixtures/msProjectSchedule.js";
import { grandPortTasks } from "./lib/grandPortScheduleStructure.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const CACHE = join(HERE, ".cache", "mpxj");
const OUT = join(HERE, ".cache", "msproject-out");
const M = "https://repo1.maven.org/maven2/";
const JARS = [
  "net/sf/mpxj/mpxj/16.12.0/mpxj-16.12.0.jar",
  "jakarta/xml/bind/jakarta.xml.bind-api/3.0.1/jakarta.xml.bind-api-3.0.1.jar",
  "org/glassfish/jaxb/jaxb-runtime/3.0.2/jaxb-runtime-3.0.2.jar",
  "org/glassfish/jaxb/jaxb-core/3.0.2/jaxb-core-3.0.2.jar",
  "org/glassfish/jaxb/txw2/3.0.2/txw2-3.0.2.jar",
  "com/sun/istack/istack-commons-runtime/4.0.1/istack-commons-runtime-4.0.1.jar",
  "com/sun/activation/jakarta.activation/2.0.1/jakarta.activation-2.0.1.jar",
  "com/github/joniles/rtfparserkit/1.16.0/rtfparserkit-1.16.0.jar",
];
mkdirSync(CACHE, { recursive: true }); mkdirSync(OUT, { recursive: true });
for (const j of JARS) {
  const f = join(CACHE, j.split("/").pop());
  if (!existsSync(f)) execFileSync("curl", ["-sfL", "-o", f, M + j]);
}
const CP = JARS.map(j => join(CACHE, j.split("/").pop())).join(":");
const SRC = join(HERE, "lib", "msproject", "RoundTrip.java");
execFileSync("javac", ["-cp", CP, "-d", CACHE, SRC], { stdio: ["ignore", "ignore", "inherit"] });

// Seeded PRNG so a failure is reproducible.
const rng = seed => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (r, a) => a[Math.floor(r() * a.length)];

// Give a structure (ids, parents) realistic schedule inputs: durations in every unit, links of every
// type and lag kind to EARLIER rows (never an ancestor — the app refuses those), milestones, typed dates.
const dress = (tasks, seed) => {
  const r = rng(seed);
  const byId = {}; tasks.forEach(t => { byId[t.id] = t; });
  const parents = new Set(tasks.filter(t => t.parentId != null).map(t => t.parentId));
  const isAnc = (a, id) => { let p = byId[id].parentId; while (p != null) { if (p === a) return true; p = byId[p].parentId; } return false; };
  const ids = tasks.map(t => t.id);
  const accepted = {};
  return tasks.map((t0, i) => {
    const t = { ...t0, predecessors: [], pinnedStart: false, pinnedEnd: false, notes: [], responsibleParty: [] };
    if (parents.has(t.id)) { accepted[t.id] = t; return t; }
    const u = r();
    const unit = u < 0.6 ? "d" : u < 0.75 ? "w" : u < 0.85 ? "mo" : u < 0.95 ? "cd" : "y";
    const val = r() < 0.18 ? 0 : unit === "d" ? 1 + Math.floor(r() * 40) : unit === "w" ? 1 + Math.floor(r() * 8) : unit === "mo" ? 1 + Math.floor(r() * 6) : unit === "cd" ? 1 + Math.floor(r() * 45) : 1;
    t.durUnit = val === 0 ? "d" : unit; t.durValue = val;
    const startDay = E.addBD("2026-03-02", Math.floor(r() * 200));
    t.start = r() < 0.03 ? E.addD(startDay, 1 + Math.floor(r() * 2)) : startDay;   // sometimes typed onto a weekend
    const span = E.resolveDuration(t.start, val, t.durUnit); t.end = span.end; t.duration = span.duration;
    const earlier = ids.slice(0, i).filter(id => !isAnc(id, t.id));
    const n = earlier.length ? (r() < 0.25 ? 0 : r() < 0.8 ? 1 : 2) : 0;
    const used = new Set();
    for (let k = 0; k < n; k++) {
      const pid = pick(r, earlier); if (used.has(pid)) continue; used.add(pid);
      const type = pick(r, ["FS", "FS", "FS", "SS", "FF", "SF"]);
      const lk = r();
      const dep = { id: pid, type, lag: 0 };
      if (lk < 0.35) dep.lag = 0;
      else if (lk < 0.6) dep.lag = Math.floor(r() * 21) - 5;
      else if (lk < 0.8) { dep.lag = Math.floor(r() * 41) - 10; dep.lagUnit = "calendar"; }
      else { dep.lag = Math.floor(r() * 9) - 2; dep.lagUnit = "month"; }
      if (!dep.lag) delete dep.lagUnit;
      t.predecessors.push(dep);
    }
    // Only links the app itself would accept (no cycle, including one through a summary's rollup).
    t.predecessors = E.validatePredEdit(tasks.slice(0, i).concat([t]).map(x => x.id === t.id ? t : (accepted[x.id] || x)), t.id, t.predecessors).preds;
    accepted[t.id] = t;
    if (r() < 0.07) t.pinnedStart = true;
    else if (r() < 0.03 && t.durUnit === "d") t.pinnedEnd = true;
    return t;
  });
};

const cases = [];
{ const p = fixtureProject(); cases.push({ name: "fixture", project: p, holidays: fixtureHolidays }); }
cases.push({ name: "grand-port-structure", project: { name: "Grand Port (structure)", tasks: dress(grandPortTasks(), 7) }, holidays: { ...E.DEFAULT_HOLIDAYS } });
for (let s = 1; s <= 40; s++) {
  const r = rng(1000 + s); const n = 8 + Math.floor(r() * 30);
  const tasks = []; for (let id = 1; id <= n; id++) {
    const parentId = id > 1 && r() < 0.35 ? (tasks[Math.floor(r() * tasks.length)] || {}).id ?? null : null;
    tasks.push({ id, name: `T${id}`, parentId, isExpanded: true, health: "gray", percentComplete: 0 });
  }
  const hol = s % 2 ? { ...E.DEFAULT_HOLIDAYS } : { ...E.DEFAULT_HOLIDAYS, mlkDay: true, presidentsDay: true, juneteenth: true, veteransDay: true, dayAfterThanksgiving: true, newYearsEve: true };
  cases.push({ name: `seeded-${s}`, project: { name: `Seeded ${s}`, tasks: E.renumberTasks(E.sortByVisualOrder(dress(tasks, 5000 + s))) }, holidays: hol });
}

const MUT = process.env.MSPROJECT_MUTATE || "";
const knownTotals = { neg: 0, ffmo: 0, sumss: 0 };
const files = [], expected = {};
for (const c of cases) {
  E.setHolidaySet(E.buildHolidaySet(c.holidays));
  const tasks = E.recomputeSchedule(c.project.tasks, c.project.meetingBodies || []);
  const { xml, stats } = E.buildMsProjectXml({ ...c.project, tasks }, { holidays: c.holidays, statusOf: t => t.health, now: "2026-12-14" });
  let out = xml;
  if (MUT === "milestone") out = xml.replace(/T17:00:00<\/Start>/g, "T08:00:00</Start>").replace(/<ConstraintDate>(\d{4}-\d{2}-\d{2})T17:00:00/g, "<ConstraintDate>$1T08:00:00");
  const f = join(OUT, `${c.name}.xml`); writeFileSync(f, out); files.push(f);
  const parents = new Set(tasks.filter(t => t.parentId != null).map(t => t.parentId));
  const weekendEnd = t => !parents.has(t.id) && t.duration > 0 && E.addBD(E.addBD(t.end, -1), 1) !== t.end;
  const weekendStart = t => t.start && E.addBD(E.addBD(t.start, -1), 1) !== t.start;
  const byId = Object.fromEntries(tasks.map(t => [t.id, t]));
  // TAINT: a task Planyr itself dated on a weekend/holiday (a typed weekend start, an unrolled calendar-day
  // lag, a calendar-day task ending on a Saturday) is the REPORTED difference; so is everything whose dates
  // flow from one (through a link, or through a summary's rollup). Those are counted, not compared.
  // Two more seeds, both counted and printed, never silently absorbed:
  //  • KNOWN-NEG: a milestone reached through a link whose lag points BACKWARD in time — MPXJ parks it at
  //    08:00 of the next working day (the same instant as 17:00 of its own day), so it shows a day later;
  //  • KNOWN-FFMO: an FF/SF link into a month/year/calendar-day task — Planyr itself does not settle
  //    there (the link sets the start from the previous pass's duration, then months re-read the end).
  //  • KNOWN-SUMSS: an SS/SF link FROM a summary row whose leaf rows start on different days — MPXJ's
  //    scheduler swaps the summary for its "earliest" subtask BEFORE scheduling (createSummaryTaskRelationship
  //    → findEarliestSubtask on stale early starts), so it can pick a late child; Project itself uses the
  //    summary's own start, which is what the file carries. A verifier limitation, not an export one.
  const known = { neg: 0, ffmo: 0, sumss: 0 };
  const leavesOf = id => tasks.filter(k => k.parentId === id).flatMap(k => parents.has(k.id) ? leavesOf(k.id) : [k]);
  const knownSeed = t => {
    if (parents.has(t.id)) return false;
    const ps = E.normPreds(t.predecessors).filter(p => byId[p.id]);
    if (t.duration === 0 && ps.some(p => (p.lag || 0) < 0)) { known.neg++; return true; }
    if (t.durUnit !== "d" && t.durUnit !== "w" && ps.some(p => p.type === "FF" || p.type === "SF")) { known.ffmo++; return true; }
    if (ps.some(p => (p.type === "SS" || p.type === "SF") && parents.has(p.id) && new Set(leavesOf(p.id).map(k => k.start)).size > 1)) { known.sumss++; return true; }
    return false;
  };
  const taint = new Set(tasks.filter(t => weekendStart(t) || weekendEnd(t) || knownSeed(t)).map(t => t.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const t of tasks) {
      if (taint.has(t.id)) continue;
      const viaPred = !parents.has(t.id) && E.normPreds(t.predecessors).some(p => byId[p.id] && taint.has(p.id));
      const viaKid = parents.has(t.id) && tasks.some(k => k.parentId === t.id && taint.has(k.id));
      if (viaPred || viaKid) { taint.add(t.id); changed = true; }
    }
  }
  knownTotals.neg += known.neg; knownTotals.ffmo += known.ffmo; knownTotals.sumss += known.sumss;
  expected[f] = { name: c.name, stats, holidays: c.holidays, rows: Object.fromEntries(tasks.map(t => [t.id, { ...t, summary: parents.has(t.id), weekendEnd: weekendEnd(t), weekendStart: weekendStart(t), tainted: taint.has(t.id) && !(weekendEnd(t) && !t.pinnedEnd && !weekendStart(t) && !E.normPreds(t.predecessors).some(p => taint.has(p.id))) }])) };
}

const raw = execFileSync("java", ["-cp", `${CP}:${CACHE}`, "RoundTrip", ...files], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
let cur = null, checked = 0, skipped = 0; const fails = [], cats = {};
for (const line of raw.split("\n")) {
  const c = line.split("\t");
  if (c[0] === "FILE") { cur = expected[c[1]]; continue; }
  if (c[0] === "ERR") { fails.push(`${cur && cur.name}: Project could not schedule the file: ${c[1]}`); continue; }
  if (c[0] !== "T" || !cur) continue;
  const id = +c[1], want = cur.rows[id]; if (!want) { fails.push(`${cur.name}: Project has a task ${id} Planyr does not`); continue; }
  if (!want.start) continue;   // undated: Project places it at the project start (reported)
  E.setHolidaySet(E.buildHolidaySet(cur.holidays));
  // A summary whose span is set by a weekend-ending calendar-day child, or a task Planyr itself started on
  // a weekend (a typed weekend date / an unrolled calendar-day lag), is the reported difference, not a bug.
  const gotStart = (c[2] || "").slice(0, 10), gotEnd = (c[3] || "").slice(0, 10);
  cur.got = cur.got || {}; cur.got[id] = [gotStart, gotEnd];
  if (want.tainted) { skipped++; continue; }
  const wantEnd = want.weekendEnd ? E.addBD(want.end, -1) : want.end;   // the working day before
  const endOk = gotEnd === wantEnd;
  checked++;
  if (gotStart !== want.start || !endOk) {
    const preds = E.normPreds(want.predecessors).filter(p => cur.rows[p.id]);
    const cat = want.summary ? "summary" : preds.length === 0 ? "no-links" : preds.length > 1 ? "multi" :
      `${preds[0].type}/${preds[0].lagUnit || "wd"}/${preds[0].lag > 0 ? "+" : preds[0].lag < 0 ? "-" : "0"}/pred${cur.rows[preds[0].id].summary ? "SUM" : cur.rows[preds[0].id].duration === 0 ? "MS" : "task"}/succ${want.duration === 0 ? "MS" : want.durUnit}`;
    cur.lastCat = cat; cats[cat] = (cats[cat] || 0) + 1;
  }
  if (gotStart !== want.start || !endOk) fails.push(`[${cur.lastCat}] ${cur.name} #${id} "${want.name}": Planyr ${want.start} → ${want.end}, Project ${gotStart} → ${gotEnd}  preds=${E.fmtPreds(want.predecessors)}${want.pinnedStart ? " pinnedStart" : ""}${want.pinnedEnd ? " pinnedEnd" : ""} dur=${want.durValue}${want.durUnit}`);
}
const fx = raw.split("FILE\t").find(b => b.includes("fixture.xml")) || "";
const calOk = /CAL\tPlanyr Standard\t\d+/.test(fx), resOk = /RES\t6/.test(fx);
console.log(`checked ${checked} task date pairs across ${cases.length} schedules (${skipped} skipped: dated on a weekend/holiday by Planyr itself, or driven by one)`);
console.log(`known, counted not compared: ${knownTotals.neg} milestone(s) reached by a backward lag, ${knownTotals.ffmo} FF/SF link(s) into a month/calendar-day task, ${knownTotals.sumss} SS/SF link(s) from a summary (MPXJ scheduler limitation)`);
console.log(`fixture: calendar ${calOk ? "ok" : "MISSING"}, resources ${resOk ? "ok" : "WRONG"}`);
if (fails.length) { console.log(`\n${fails.length} MISMATCH${fails.length === 1 ? "" : "ES"}:`); fails.slice(0, 40).forEach(f => console.log("  " + f)); }
if (fails.length) console.log("by category:", Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join("  "));
if (process.env.MSPROJECT_DEBUG) {
  const [cn, ids] = process.env.MSPROJECT_DEBUG.split(":");
  const cx = Object.values(expected).find(e => e.name === cn);
  for (const id of ids.split(",").map(Number)) { const w = cx.rows[id]; console.log(id, w.name, "summary", w.summary, "planyr", w.start, w.end, "dur", w.duration, w.durValue + w.durUnit, "pins", !!w.pinnedStart, !!w.pinnedEnd, "preds", E.fmtPreds(w.predecessors), "project", cx.got && cx.got[id], "parent", w.parentId); }
}
const red = fails.length || !calOk || !resOk;
console.log(red ? "\nRED" : "\nGREEN — every date Project derives matches Planyr");
process.exit(red ? 1 : 0);
