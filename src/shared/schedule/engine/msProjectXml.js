// src/shared/schedule/engine/msProjectXml.js
//
// Export ONE schedule as Microsoft Project XML (MSPDI, "Microsoft Project Data Interchange", the .xml
// file Microsoft Project opens natively through File → Open, and that ProjectLibre, GanttProject,
// Smartsheet and Primavera's importer also read). Pure: no React, no DOM; the page passes the schedule,
// the holiday settings and a status-label function in, and gets back the XML text plus a plain-English
// list of what could not be carried over (shown to the person after the download, LOUD-FAILURE).
//
// The goal is that the file OPENS IN PROJECT SHOWING THE SAME DATES the person sees in Planyr, with the
// logic (links, lags, hierarchy) live, so Project can keep scheduling it. How each Planyr concept lands:
//
//   tasks / hierarchy   → one Project task per row, same ID number, OutlineLevel/OutlineNumber from the
//                         parent chain; a row with children is a Summary (Project rolls it up itself).
//   dates / durations   → Start 08:00, Finish 17:00 on Planyr's inclusive working days; Duration = the
//                         working-day count Planyr already resolves (months/years/calendar-day durations
//                         are exported as that count; the typed value rides in the "Planyr duration" column).
//   predecessors        → PredecessorLink with the same type (FS/SS/FF/SF). Working-day lags are Project
//                         working-day lags (identical arithmetic). Month and calendar-day lags become
//                         ELAPSED-day lags sized so Project lands on Planyr's date (Project has no true
//                         calendar month: its "mo" is a fixed 20 working days); the typed text ("12FS+6mo")
//                         rides in the "Planyr links" column so the intent is never lost.
//   typed dates (pins)  → a start pin with no live predecessor → Start No Earlier Than (same behaviour);
//                         a start pin that overrides a predecessor → Must Start On (Planyr's "hard-coded,
//                         may stop following its predecessor"); a locked finish → Must Finish On.
//   meeting-calendar    → Project has no meeting calendars: the task is held on today's resolved meeting
//   & deadline rows       date with Start No Earlier Than, and the report says so.
//   owners              → work Resources (contact e-mail carried), assigned 100% to the task.
//   notes               → the task's Notes, oldest first, each line dated.
//   status (health)     → custom column Text1, renamed "Status".
//   % complete          → PercentComplete on leaf tasks (Project rolls summaries up itself).
//   calendar            → one base calendar "Planyr Standard": Mon–Fri 8–12, 1–5, Sat/Sun off, and every
//                         holiday the schedule's settings turn on, as named exceptions.
//
// Element ORDER follows Microsoft's mspdi_pj15.xsd sequences (checked by test/msProjectExport.test.js
// against the propOrder MPXJ generated from that schema). Times carry no zone, as MSPDI expects.
import { HOLIDAY_DEFS, addBD, addD, dif, difBD, fdLocal } from "./calendar.js";
import { addCalendarMonths, fmtPreds, normPreds, rollForwardToWorkday, taskDurUnit, taskDurValue } from "./predecessors.js";
import { sortByVisualOrder } from "./tasks.js";
import { ownerListOf } from "./owners.js";
import { effectivePercentComplete } from "../healthEngine.js";

const NS = "http://schemas.microsoft.com/project";
const MIN_PER_DAY = 480;                       // 8-hour working day (MSPDI default)
// Custom-field ids (Project's internal FieldID for Text1..Text3).
export const MSP_FIELD = { Text1: 188743731, Text2: 188743734, Text3: 188743737 };
// PredecessorLink/Type codes: 0 FF · 1 FS · 2 SF · 3 SS.
export const MSP_LINK_TYPE = { FF: 0, FS: 1, SF: 2, SS: 3 };
// LagFormat codes: 7 = working days ("d"), 8 = elapsed days ("ed").
export const MSP_LAG_FORMAT = { days: 7, edays: 8 };
// ConstraintType codes: 0 ASAP · 2 Must Start On · 3 Must Finish On · 4 Start No Earlier Than.
export const MSP_CONSTRAINT = { ASAP: 0, MSO: 2, MFO: 3, SNET: 4 };

// XML 1.0 forbids most control characters outright (a pasted e-mail can carry them); drop them, then escape.
export const xmlText = v => String(v == null ? "" : v)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isIso = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const at = (iso, hhmm) => `${iso}T${hhmm}:00`;
// MSPDI durations are ISO-8601 hours: 3 working days → PT24H0M0S.
export const mspDuration = workDays => `PT${Math.max(0, Math.round(workDays * 8))}H0M0S`;

// ── Links: land on Planyr's date, whatever Project's clock conventions ─────────────────────────────
// Planyr counts in whole days; Project counts in clock instants (work runs 08:00–17:00, a milestone sits
// at 17:00 of its day, the way Project itself places a linked milestone). So a link's lag is SOLVED, not
// copied: D is the date Planyr's own arithmetic gives the successor's driving point (its start for
// FS/SS, its finish for FF/SF — constrainedStartFrom's rules), and the lag is whatever moves Project's
// anchor instant to the instant that displays D. For an ordinary working-day lag between two ordinary
// tasks this is the typed number unchanged; it differs only where the two tools' conventions differ
// (a link into or out of a milestone, an SF link), and the typed text always rides in "Planyr links".
export const planyrLagTarget = (type, pred, dep) => {
  const base = type === "FS" ? addBD(pred.end, 1) : (type === "SS" || type === "SF") ? pred.start : pred.end;
  const n = dep.lag || 0;
  if (dep.lagUnit === "month") return rollForwardToWorkday(addCalendarMonths(base, n));
  if (dep.lagUnit === "calendar") return addD(base, n);
  return addBD(base, n);
};

// Project's anchor for a link: the predecessor's FINISH (FS/FF) or START (SS/SF), as {day, hour}.
// A milestone's start and finish are both 17:00 of its day; a summary starts at its earliest child's
// start instant (17:00 when every child starting that day is a milestone).
const anchorOf = (type, pred, predStartHour) => {
  if (type === "FS" || type === "FF") return { day: pred.end, hour: 17 };
  return { day: pred.start, hour: predStartHour === 17 ? 17 : 8 };
};

// One link → {type, linkLag (tenths of a minute, MSPDI's unit), lagFormat, lagDays, typedLag}.
//   ctx.predStartHour — 17 when the predecessor STARTS at 17:00 in Project (a milestone, or a summary
//                       whose earliest child is one), else 8
//   ctx.succMilestone — the successor is a 0-day milestone
//   ctx.succDuration  — the successor's working-day count. Planyr turns an FF/SF link into a START
//                       (constrainedStartFrom) and then re-reads the duration from that start, so for a
//                       month/year task the finish is NOT the link's date; Project constrains the FINISH.
//                       The finish Project must see is therefore the end of a span of that many working
//                       days from Planyr's start.
// Working-day lags stay working days (LagFormat 7); month and calendar-day lags become ELAPSED days
// (LagFormat 8) on FS/SS links: Project has no calendar month (its "mo" is a fixed 20 working days).
export const mspLink = (dep, pred, ctx = {}) => {
  const type = MSP_LINK_TYPE[dep.type] != null ? dep.type : "FS";
  const code = MSP_LINK_TYPE[type];
  // Month / calendar-day lags travel as ELAPSED days on FS and SS links (they still read like calendar
  // time in Project). On FF and SF links they travel as working days: Project measures those against a
  // finish, where an elapsed lag ending in a weekend is resolved differently from Planyr's roll-forward,
  // and only whole working days land exactly (measured, ui-audit/verify-msproject-roundtrip.mjs).
  // A link INTO a milestone is always whole working days too: that keeps the milestone at 17:00, the
  // instant its own successors are measured from (an elapsed lag from an 08:00 anchor would park it at
  // 08:00, and everything after it would start a day early).
  const elapsed = !!(dep.lag && (dep.lagUnit === "month" || dep.lagUnit === "calendar")) && (type === "FS" || type === "SS") && !ctx.succMilestone;
  if (!pred || !isIso(pred.start) || !isIso(pred.end)) {
    // Nothing to measure from: the plain equivalent (a month ≈ 30 elapsed days).
    const n = elapsed ? (dep.lagUnit === "month" ? dep.lag * 30 : dep.lag) : (dep.lag || 0);
    return { type: code, linkLag: n * (elapsed ? 1440 : MIN_PER_DAY) * 10, lagFormat: elapsed ? MSP_LAG_FORMAT.edays : MSP_LAG_FORMAT.days, lagDays: n, typedLag: dep.lag || 0 };
  }
  const finishDriven = type === "FF" || type === "SF";
  let D = planyrLagTarget(type, pred, dep);
  if (finishDriven && !ctx.succMilestone && (ctx.succDuration || 0) > 1) {
    const start = addBD(D, 1 - ctx.succDuration);                       // constrainedStartFrom's FF/SF start
    D = addBD(start, ctx.succDuration - 1);                              // the finish Project derives from it
  }
  const A = anchorOf(type, pred, ctx.predStartHour);
  if (!elapsed) {
    // Working days. Every instant here is the END of a working day: an 08:00 anchor is the end of the
    // working day before it. The successor shows D when the result is the end of day Y, where
    // Y = D for a finish or a milestone, and Y = the working day before D for an ordinary start.
    const aDay = A.hour === 17 ? A.day : addBD(A.day, -1);
    const Y = finishDriven || ctx.succMilestone ? D : addBD(D, -1);
    const n = difBD(aDay, Y);
    return { type: code, linkLag: n * MIN_PER_DAY * 10, lagFormat: MSP_LAG_FORMAT.days, lagDays: n, typedLag: dep.lag || 0 };
  }
  // Elapsed days: the result instant is (A.day + N, A.hour).
  let n;
  if (finishDriven) n = A.hour === 17 ? dif(A.day, D) : dif(A.day, D) + 1;
  else if (ctx.succMilestone) n = dif(A.day, D);
  else n = A.hour === 17 ? dif(A.day, D) - 1 : dif(A.day, D);
  return { type: code, linkLag: n * 1440 * 10, lagFormat: MSP_LAG_FORMAT.edays, lagDays: n, typedLag: dep.lag || 0 };
};

// Holidays the schedule's settings turn on, by name, for every year the schedule touches (± a margin).
export const holidayExceptions = (holidays, fromYear, toYear) => {
  const out = [];
  const on = holidays && typeof holidays === "object" ? holidays : {};
  for (let y = fromYear; y <= toYear; y++) {
    HOLIDAY_DEFS.forEach(h => { if (on[h.k]) { const d = h.fn(y); if (isIso(d)) out.push({ date: d, name: h.label }); } });
  }
  const seen = new Set();
  return out.filter(x => (seen.has(x.date) ? false : (seen.add(x.date), true))).sort((a, b) => (a.date < b.date ? -1 : 1));
};

const durationUnitWords = { mo: "mo", y: "y", cd: "cd", w: "w", d: "d" };

/**
 * Build the MSPDI document for one schedule.
 * @param {object} project   the schedule ({ name, tasks, meetingBodies? })
 * @param {object} [opts]
 *   holidays   settings.holidays (key → on/off); default none
 *   contacts   settings.contacts ([{name,email}]) — e-mails for the resources
 *   statusOf   (task) → status label (the grid's health label); omitted → no Status column
 *   title      the file's title (defaults to project.name)
 *   now        "YYYY-MM-DD" (CreationDate / CurrentDate); default today
 * @returns {{ xml: string, report: string[], stats: object }}
 */
export const buildMsProjectXml = (project, opts = {}) => {
  const now = opts.now || fdLocal(new Date());
  const title = String(opts.title || (project && project.name) || "Planyr Schedule");
  const all = sortByVisualOrder((project && Array.isArray(project.tasks) ? project.tasks : []).filter(t => t && typeof t === "object"));
  const byId = {}; all.forEach(t => { byId[t.id] = t; });
  const parentIds = new Set(all.filter(t => t.parentId != null && byId[t.parentId]).map(t => t.parentId));
  const report = [];
  const stats = { tasks: all.length, links: 0, monthLags: 0, calendarLags: 0, droppedSummaryLinks: 0, droppedAncestorLinks: 0, droppedMissingLinks: 0, retimedLinks: 0, weekendEnds: 0, undated: 0, meetingHeld: 0, mso: 0, mfo: 0, resources: 0, notes: 0 };

  // Outline level + number from the parent chain (visual order is already parent-before-children).
  const level = {}, outline = {}, childCount = {};
  all.forEach(t => {
    const p = t.parentId != null && byId[t.parentId] ? t.parentId : null;
    level[t.id] = p == null ? 1 : (level[p] || 1) + 1;
    const key = p == null ? "root" : p;
    childCount[key] = (childCount[key] || 0) + 1;
    outline[t.id] = (p == null ? "" : outline[p] + ".") + childCount[key];
  });
  const isAncestor = (ancId, id) => {
    let p = byId[id] && byId[id].parentId; const seen = new Set([id]);
    while (p != null && byId[p] && !seen.has(p)) { if (p === ancId) return true; seen.add(p); p = byId[p].parentId; }
    return false;
  };

  // The clock hour each task STARTS at in Project: a milestone 17:00, a working task 08:00, a summary
  // the earliest of its children's (so a summary whose first child is a milestone starts at 17:00).
  const kids = {}; all.forEach(t => { if (t.parentId != null && byId[t.parentId]) (kids[t.parentId] = kids[t.parentId] || []).push(t); });
  const hourMemo = {};
  const startHour = (id, seen = new Set()) => {
    if (hourMemo[id] != null) return hourMemo[id];
    const t = byId[id]; if (!t || seen.has(id)) return 8; seen.add(id);
    let h;
    if (kids[id]) {
      const dated = kids[id].filter(k => isIso(k.start));
      const first = dated.reduce((a, k) => (!a || k.start < a ? k.start : a), "");
      h = first && dated.filter(k => k.start === first).every(k => startHour(k.id, seen) === 17) ? 17 : 8;
    } else h = isIso(t.start) && (Number(t.duration) || 0) === 0 ? 17 : 8;
    return (hourMemo[id] = h);
  };

  // Resources: every distinct owner name, in first-seen order; e-mail from the contacts list.
  const contactEmail = {};
  (Array.isArray(opts.contacts) ? opts.contacts : []).forEach(c => { if (c && c.name) contactEmail[String(c.name).trim().toLowerCase()] = c.email || ""; });
  const resources = []; const resUid = {};
  all.forEach(t => ownerListOf(t).forEach(n => {
    const k = String(n).trim().toLowerCase(); if (!k || resUid[k]) return;
    resUid[k] = resources.length + 1; resources.push({ uid: resources.length + 1, name: String(n).trim(), email: contactEmail[k] || "" });
  }));
  stats.resources = resources.length;

  const dated = all.filter(t => isIso(t.start) && isIso(t.end));
  const minStart = dated.reduce((a, t) => (!a || t.start < a ? t.start : a), "") || now;
  const maxEnd = dated.reduce((a, t) => (!a || t.end > a ? t.end : a), "") || now;
  const holidays = holidayExceptions(opts.holidays, +minStart.slice(0, 4) - 1, +maxEnd.slice(0, 4) + 2);

  const statusOn = typeof opts.statusOf === "function";
  const L = [];
  const el = (name, v) => `<${name}>${xmlText(v)}</${name}>`;
  L.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`);
  L.push(`<Project xmlns="${NS}">`);
  L.push(el("SaveVersion", 14), el("Name", title + ".xml"), el("Title", title), el("Author", "Planyr"),
    el("CreationDate", at(now, "08:00")), el("ScheduleFromStart", 1), el("StartDate", at(minStart, "08:00")),
    el("FinishDate", at(maxEnd, "17:00")), el("CalendarUID", 1), el("DefaultStartTime", "08:00:00"),
    el("DefaultFinishTime", "17:00:00"), el("MinutesPerDay", MIN_PER_DAY), el("MinutesPerWeek", MIN_PER_DAY * 5),
    el("DaysPerMonth", 20), el("DefaultTaskType", 1), el("DurationFormat", 7), el("HonorConstraints", 1),
    el("NewTasksEffortDriven", 0), el("WeekStartDay", 0), el("CurrentDate", at(now, "08:00")), el("NewTasksAreManual", 0));
  // Custom columns (definitions): Status · Planyr links · Planyr duration.
  L.push("<ExtendedAttributes>");
  const defs = [];
  if (statusOn) defs.push(["Text1", "Status"]);
  defs.push(["Text2", "Planyr links"], ["Text3", "Planyr duration"]);
  defs.forEach(([f, alias]) => L.push(`<ExtendedAttribute>${el("FieldID", MSP_FIELD[f])}${el("FieldName", f)}${el("Alias", alias)}</ExtendedAttribute>`));
  L.push("</ExtendedAttributes>");

  // Calendar: the Planyr working-day calendar (Mon–Fri, holidays off). Both the legacy WeekDay
  // exceptions (DayType 0) and the Project 2007+ <Exceptions> are written, as Project itself does.
  const workTimes = `<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>`;
  L.push("<Calendars><Calendar>", el("UID", 1), el("Name", "Planyr Standard"), el("IsBaseCalendar", 1), el("IsBaselineCalendar", 0), el("BaseCalendarUID", -1), "<WeekDays>");
  for (let d = 1; d <= 7; d++) {
    const working = d >= 2 && d <= 6;
    L.push(`<WeekDay>${el("DayType", d)}${el("DayWorking", working ? 1 : 0)}${working ? workTimes : ""}</WeekDay>`);
  }
  holidays.forEach(h => L.push(`<WeekDay>${el("DayType", 0)}${el("DayWorking", 0)}<TimePeriod>${el("FromDate", at(h.date, "00:00"))}${el("ToDate", at(h.date, "23:59"))}</TimePeriod></WeekDay>`));
  L.push("</WeekDays>");
  if (holidays.length) {
    L.push("<Exceptions>");
    holidays.forEach(h => L.push(`<Exception>${el("EnteredByOccurrences", 0)}<TimePeriod>${el("FromDate", at(h.date, "00:00"))}${el("ToDate", at(h.date, "23:59"))}</TimePeriod>${el("Occurrences", 1)}${el("Name", h.name)}${el("Type", 1)}${el("DayWorking", 0)}</Exception>`));
    L.push("</Exceptions>");
  }
  L.push("</Calendar></Calendars>");

  // Tasks. UID 0 is the project summary row Project always carries.
  L.push("<Tasks>");
  const summaryRowAt = L.length;   // filled in at the end, once the report (its Notes) is known
  L.push("");
  const assignments = [];
  const meetingHeldNames = [], weekendNames = [], undatedNames = [], summaryLinkNames = [], missingLinkNames = [];
  all.forEach(t => {
    const summary = parentIds.has(t.id);
    const hasDates = isIso(t.start) && isIso(t.end);
    const dur = Math.max(0, Number(t.duration) || 0);
    if (!summary && hasDates && dur > 0 && addBD(addBD(t.end, -1), 1) !== t.end) { stats.weekendEnds++; weekendNames.push(t.name || `#${t.id}`); }
    const milestone = !summary && hasDates && dur === 0;
    const parts = [];
    parts.push(el("UID", t.id), el("ID", t.id), el("Name", t.name || ""), el("Manual", 0), el("Type", 1),
      el("OutlineNumber", outline[t.id]), el("OutlineLevel", level[t.id]));
    if (hasDates) {
      parts.push(el("Start", at(t.start, milestone ? "17:00" : "08:00")), el("Finish", at(milestone ? t.start : t.end, "17:00")),
        el("Duration", mspDuration(milestone ? 0 : dur)), el("DurationFormat", 7));
    } else { stats.undated++; undatedNames.push(t.name || `#${t.id}`); }
    parts.push(el("EffortDriven", 0), el("Milestone", milestone ? 1 : 0), el("Summary", summary ? 1 : 0));
    if (!summary) {
      // Progress, in the fields Project itself writes: % complete plus the actual/remaining split of the
      // duration, an ActualStart once begun and an ActualFinish when done (without these Project and
      // MPXJ's scheduler treat the task as having no progress model at all).
      const pct = Math.max(0, Math.min(100, Math.round(effectivePercentComplete(t, all) || 0)));
      const d0 = milestone || !hasDates ? 0 : dur;
      const doneDays = Math.round(d0 * pct) / 100;
      parts.push(el("PercentComplete", pct));
      if (hasDates && pct > 0) parts.push(el("ActualStart", at(t.start, milestone ? "17:00" : "08:00")));
      if (hasDates && pct >= 100) parts.push(el("ActualFinish", at(milestone ? t.start : t.end, "17:00")));
      parts.push(el("ActualDuration", mspDuration(doneDays)), el("RemainingDuration", mspDuration(d0 - doneDays)));
    }

    // Links first (their survival decides the constraint below).
    const links = [];
    normPreds(t.predecessors).forEach(dep => {
      const pred = byId[dep.id];
      if (summary) { stats.droppedSummaryLinks++; if (!summaryLinkNames.includes(t.name)) summaryLinkNames.push(t.name || `#${t.id}`); return; }
      if (!pred) { stats.droppedMissingLinks++; missingLinkNames.push(t.name || `#${t.id}`); return; }
      if (isAncestor(dep.id, t.id)) { stats.droppedAncestorLinks++; return; }
      const lk = mspLink(dep, pred, { predStartHour: startHour(pred.id), succMilestone: milestone, succDuration: dur });
      if (lk.lagFormat === MSP_LAG_FORMAT.days && !(dep.lagUnit === "month" || dep.lagUnit === "calendar") && lk.lagDays !== (dep.lag || 0)) stats.retimedLinks++;
      if (dep.lagUnit === "month" && dep.lag) stats.monthLags++;
      if (dep.lagUnit === "calendar" && dep.lag) stats.calendarLags++;
      links.push(`<PredecessorLink>${el("PredecessorUID", dep.id)}${el("Type", lk.type)}${el("CrossProject", 0)}${el("LinkLag", lk.linkLag)}${el("LagFormat", lk.lagFormat)}</PredecessorLink>`);
    });
    stats.links += links.length;

    // Constraint: hold what Planyr holds.
    if (!summary && hasDates) {
      const startClock = milestone ? "17:00" : "08:00";
      const meetingHeld = !!(t.meetingBound || t.deadlineForTaskId != null);
      if (t.pinnedEnd) { parts.push(el("ConstraintType", MSP_CONSTRAINT.MFO), el("ConstraintDate", at(t.end, "17:00"))); stats.mfo++; }
      else if (meetingHeld) { parts.push(el("ConstraintType", MSP_CONSTRAINT.SNET), el("ConstraintDate", at(t.start, startClock))); stats.meetingHeld++; meetingHeldNames.push(t.name || `#${t.id}`); }
      else if (t.pinnedStart && links.length) { parts.push(el("ConstraintType", MSP_CONSTRAINT.MSO), el("ConstraintDate", at(t.start, startClock))); stats.mso++; }
      else if (!links.length) parts.push(el("ConstraintType", MSP_CONSTRAINT.SNET), el("ConstraintDate", at(t.start, startClock)));
      else parts.push(el("ConstraintType", MSP_CONSTRAINT.ASAP));
    } else parts.push(el("ConstraintType", MSP_CONSTRAINT.ASAP));

    const notes = (Array.isArray(t.notes) ? t.notes : []).filter(n => n && String(n.text || "").trim());
    if (notes.length) {
      stats.notes += notes.length;
      parts.push(el("Notes", notes.map(n => (isIso(n.date) ? `${n.date}: ` : "") + String(n.text).trim()).join("\n")));
    }
    parts.push(...links);
    const ext = [];
    if (statusOn) { const s = opts.statusOf(t); if (s) ext.push([MSP_FIELD.Text1, s]); }
    const predText = fmtPreds(t.predecessors);
    if (predText) ext.push([MSP_FIELD.Text2, predText]);
    if (!summary) {
      const u = taskDurUnit(t);
      if (u !== "d") ext.push([MSP_FIELD.Text3, `${taskDurValue(t)}${durationUnitWords[u] || u}`]);
    }
    ext.forEach(([id, v]) => parts.push(`<ExtendedAttribute>${el("FieldID", id)}${el("Value", v)}</ExtendedAttribute>`));
    L.push(`<Task>${parts.join("")}</Task>`);

    if (!summary) ownerListOf(t).forEach(n => {
      const r = resUid[String(n).trim().toLowerCase()]; if (!r) return;
      assignments.push({ task: t, res: r, work: milestone || !hasDates ? 0 : dur });
    });
  });
  L.push("</Tasks>");

  L.push("<Resources>");
  L.push(`<Resource>${el("UID", 0)}${el("ID", 0)}${el("Type", 1)}${el("IsNull", 0)}</Resource>`);
  resources.forEach(r => L.push(`<Resource>${el("UID", r.uid)}${el("ID", r.uid)}${el("Name", r.name)}${el("Type", 1)}${el("IsNull", 0)}${r.email ? el("EmailAddress", r.email) : ""}${el("MaxUnits", "1.00")}${el("CalendarUID", -1)}</Resource>`));
  L.push("</Resources>");
  L.push("<Assignments>");
  assignments.forEach((a, i) => {
    const t = a.task, dated2 = isIso(t.start) && isIso(t.end);
    L.push(`<Assignment>${el("UID", i + 1)}${el("TaskUID", t.id)}${el("ResourceUID", a.res)}${el("ActualWork", mspDuration(0))}${dated2 ? el("Finish", at(a.work ? t.end : t.start, "17:00")) : ""}${el("RemainingWork", mspDuration(a.work))}${dated2 ? el("Start", at(t.start, a.work ? "08:00" : "17:00")) : ""}${el("Units", 1)}${el("Work", mspDuration(a.work))}</Assignment>`);
  });
  L.push("</Assignments>");
  L.push("</Project>");

  // What did not translate (plain English, shown after the download).
  const listNames = arr => { const u = [...new Set(arr)]; return u.slice(0, 3).map(n => `"${n}"`).join(", ") + (u.length > 3 ? ` and ${u.length - 3} more` : ""); };
  if (stats.meetingHeld) report.push(`${stats.meetingHeld} task${stats.meetingHeld === 1 ? " follows" : "s follow"} a meeting calendar, which Project doesn't have, so ${stats.meetingHeld === 1 ? "it is" : "they are"} held on ${stats.meetingHeld === 1 ? "its" : "their"} current date${stats.meetingHeld === 1 ? "" : "s"} (${listNames(meetingHeldNames)}).`);
  if (stats.monthLags) report.push(`${stats.monthLags} month lag${stats.monthLags === 1 ? " was" : "s were"} turned into calendar-day lags that land on the same dates (Project's "month" is a fixed 20 working days). The original wording is in the "Planyr links" column.`);
  if (stats.retimedLinks) report.push(`${stats.retimedLinks} link${stats.retimedLinks === 1 ? " has" : "s have"} a one-day different lag in Project, because Project times milestones and start-to-finish links differently; the dates still match. The original wording is in the "Planyr links" column.`);
  if (stats.weekendEnds) report.push(`${stats.weekendEnds} calendar-day task${stats.weekendEnds === 1 ? " ends" : "s end"} on a weekend or holiday; Project shows ${stats.weekendEnds === 1 ? "it" : "them"} finishing on the working day before (${listNames(weekendNames)}).`);
  if (stats.droppedSummaryLinks) report.push(`Predecessors typed on ${new Set(summaryLinkNames).size} summary row${new Set(summaryLinkNames).size === 1 ? "" : "s"} were left out, because Planyr ignores them too (${listNames(summaryLinkNames)}).`);
  if (stats.droppedMissingLinks) report.push(`${stats.droppedMissingLinks} predecessor${stats.droppedMissingLinks === 1 ? "" : "s"} pointed at a row that no longer exists and ${stats.droppedMissingLinks === 1 ? "was" : "were"} left out (${listNames(missingLinkNames)}).`);
  if (stats.droppedAncestorLinks) report.push(`${stats.droppedAncestorLinks} predecessor${stats.droppedAncestorLinks === 1 ? "" : "s"} naming the row's own parent ${stats.droppedAncestorLinks === 1 ? "was" : "were"} left out (Planyr ignores them as well).`);
  if (stats.undated) report.push(`${stats.undated} task${stats.undated === 1 ? " has" : "s have"} no dates yet; Project will place ${stats.undated === 1 ? "it" : "them"} at the project start (${listNames(undatedNames)}).`);
  report.push("Row colours, icons, automation rules and meeting calendars stay in Planyr.");
  // The project's own summary row (Project shows it as row 0) carries the same notes, so the person who
  // opens the file in Project can read what changed without having seen the toast.
  const projectNote = [`Exported from Planyr on ${now}.`, ...report].join("\n");
  L[summaryRowAt] = `<Task>${el("UID", 0)}${el("ID", 0)}${el("Name", title)}${el("Type", 1)}${el("OutlineNumber", 0)}${el("OutlineLevel", 0)}${el("Start", at(minStart, "08:00"))}${el("Finish", at(maxEnd, "17:00"))}${el("Summary", 1)}${el("Notes", projectNote)}</Task>`;
  return { xml: L.join("\n"), report, stats };
};
