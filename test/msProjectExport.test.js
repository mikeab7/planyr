// Schedule → Microsoft Project XML (MSPDI) export: shared/schedule/engine/msProjectXml.js.
//
// The dates themselves are proven against a real re-implementation of Microsoft Project's scheduler by
// ui-audit/verify-msproject-roundtrip.mjs (MPXJ's MicrosoftScheduler, 870+ task date pairs, the real
// Grand Port structure included). This file pins what the file CONTAINS and its SHAPE: element order
// per Microsoft's mspdi_pj15.xsd, escaping, hierarchy, link codes and lags, constraints, resources,
// notes, the calendar, and the plain-English report, plus the three menu entry points.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import * as E from "./helpers/schedulerEngine.js";
import { fixtureProject, fixtureHolidays } from "./fixtures/msProjectSchedule.js";
import { sequencePageSource } from "./helpers/sequenceSource.js";

// ── a tiny strict XML reader (elements + text; enough to prove well-formedness and walk the tree) ──
const parseXml = xml => {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, "");
  const root = { name: "#root", kids: [], text: "" };
  const stack = [root];
  const re = /<(\/?)([A-Za-z][\w.-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m, last = 0;
  while ((m = re.exec(body))) {
    if (m.index !== last) throw new Error(`stray text at ${last}`);
    last = re.lastIndex;
    if (m[5] != null) { if (/[<>]/.test(m[5])) throw new Error("raw angle bracket"); stack[stack.length - 1].text += m[5]; continue; }
    const [, close, name, , selfClose] = m;
    if (close) { const top = stack.pop(); if (!top || top.name !== name) throw new Error(`mismatched </${name}>`); continue; }
    const node = { name, kids: [], text: "" };
    stack[stack.length - 1].kids.push(node);
    if (!selfClose) stack.push(node);
  }
  if (stack.length !== 1) throw new Error("unclosed element");
  if (/&(?!amp;|lt;|gt;|quot;|apos;)/.test(body)) throw new Error("bare ampersand");
  return root.kids[0];
};
const kid = (n, name) => n.kids.find(k => k.name === name);
const kidsOf = (n, name) => n.kids.filter(k => k.name === name);
const val = (n, name) => { const k = kid(n, name); return k ? k.text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&") : undefined; };

// Sequence orders from Microsoft's mspdi_pj15.xsd (as generated into MPXJ's JAXB binding, propOrder),
// trimmed to the elements this export can write. An element out of order fails to bind in strict readers.
const ORDER = {
  Project: ["SaveVersion", "UID", "Name", "GUID", "Title", "Subject", "Category", "Company", "Manager", "Author", "CreationDate", "Revision", "LastSaved", "ScheduleFromStart", "StartDate", "FinishDate", "FYStartDate", "CriticalSlackLimit", "CurrencyDigits", "CurrencySymbol", "CurrencyCode", "CurrencySymbolPosition", "CalendarUID", "DefaultStartTime", "DefaultFinishTime", "MinutesPerDay", "MinutesPerWeek", "DaysPerMonth", "DefaultTaskType", "DefaultFixedCostAccrual", "DefaultStandardRate", "DefaultOvertimeRate", "DurationFormat", "WorkFormat", "EditableActualCosts", "HonorConstraints", "EarnedValueMethod", "InsertedProjectsLikeSummary", "MultipleCriticalPaths", "NewTasksEffortDriven", "NewTasksEstimated", "SplitsInProgressTasks", "SpreadActualCost", "SpreadPercentComplete", "TaskUpdatesResource", "FiscalYearStart", "WeekStartDay", "MoveCompletedEndsBack", "MoveRemainingStartsBack", "MoveRemainingStartsForward", "MoveCompletedEndsForward", "BaselineForEarnedValue", "AutoAddNewResourcesAndTasks", "StatusDate", "CurrentDate", "MicrosoftProjectServerURL", "Autolink", "NewTaskStartDate", "NewTasksAreManual", "DefaultTaskEVMethod", "ProjectExternallyEdited", "ExtendedCreationDate", "ActualsInSync", "RemoveFileProperties", "AdminProject", "BaselineCalendar", "UpdateManuallyScheduledTasksWhenEditingLinks", "KeepTaskOnNearestWorkingTimeWhenMadeAutoScheduled", "OutlineCodes", "WBSMasks", "ExtendedAttributes", "Calendars", "Tasks", "Resources", "Assignments"],
  Task: ["UID", "GUID", "ID", "Name", "Active", "Manual", "Type", "IsNull", "CreateDate", "Contact", "WBS", "WBSLevel", "OutlineNumber", "OutlineLevel", "Priority", "Start", "Finish", "Duration", "DurationFormat", "Work", "Stop", "Resume", "ResumeValid", "EffortDriven", "Recurring", "OverAllocated", "Estimated", "Milestone", "Summary", "DisplayAsSummary", "Critical", "IsSubproject", "IsSubprojectReadOnly", "SubprojectName", "ExternalTask", "ExternalTaskProject", "EarlyStart", "EarlyFinish", "LateStart", "LateFinish", "StartVariance", "FinishVariance", "WorkVariance", "FreeSlack", "TotalSlack", "StartSlack", "FinishSlack", "FixedCost", "FixedCostAccrual", "PercentComplete", "PercentWorkComplete", "Cost", "OvertimeCost", "OvertimeWork", "ActualStart", "ActualFinish", "ActualDuration", "ActualCost", "ActualOvertimeCost", "ActualWork", "ActualOvertimeWork", "RegularWork", "RemainingDuration", "RemainingCost", "RemainingWork", "RemainingOvertimeCost", "RemainingOvertimeWork", "ACWP", "CV", "ConstraintType", "CalendarUID", "ConstraintDate", "Deadline", "LevelAssignments", "LevelingCanSplit", "LevelingDelay", "LevelingDelayFormat", "PreLeveledStart", "PreLeveledFinish", "Hyperlink", "HyperlinkAddress", "HyperlinkSubAddress", "IgnoreResourceCalendar", "Notes", "HideBar", "Rollup", "BCWS", "BCWP", "PhysicalPercentComplete", "EarnedValueMethod", "PredecessorLink", "ActualWorkProtected", "ActualOvertimeWorkProtected", "ExtendedAttribute", "Baseline", "OutlineCode"],
  PredecessorLink: ["PredecessorUID", "Type", "CrossProject", "CrossProjectName", "LinkLag", "LagFormat"],
  Calendar: ["UID", "GUID", "Name", "IsBaseCalendar", "IsBaselineCalendar", "BaseCalendarUID", "WeekDays", "Exceptions", "WorkWeeks"],
  WeekDay: ["DayType", "DayWorking", "TimePeriod", "WorkingTimes"],
  Exception: ["EnteredByOccurrences", "TimePeriod", "Occurrences", "Name", "Type", "Period", "DaysOfWeek", "MonthItem", "MonthPosition", "Month", "MonthDay", "DayWorking", "WorkingTimes"],
  Resource: ["UID", "GUID", "ID", "Name", "Type", "IsNull", "Initials", "Phonetics", "NTAccount", "MaterialLabel", "Code", "Group", "WorkGroup", "EmailAddress", "Hyperlink", "HyperlinkAddress", "HyperlinkSubAddress", "MaxUnits", "PeakUnits", "OverAllocated", "AvailableFrom", "AvailableTo", "Start", "Finish", "CanLevel", "AccrueAt", "Work", "RegularWork", "OvertimeWork", "ActualWork", "RemainingWork", "ActualOvertimeWork", "RemainingOvertimeWork", "PercentWorkComplete", "StandardRate", "StandardRateFormat", "Cost", "OvertimeRate", "OvertimeRateFormat", "OvertimeCost", "CostPerUse", "ActualCost", "ActualOvertimeCost", "RemainingCost", "RemainingOvertimeCost", "WorkVariance", "CostVariance", "SV", "CV", "ACWP", "CalendarUID", "Notes"],
  Assignment: ["UID", "GUID", "TaskUID", "ResourceUID", "PercentWorkComplete", "ActualCost", "ActualFinish", "ActualOvertimeCost", "ActualOvertimeWork", "ActualStart", "ActualWork", "ACWP", "Confirmed", "Cost", "CostRateTable", "CostVariance", "CV", "Delay", "Finish", "FinishVariance", "Hyperlink", "HyperlinkAddress", "HyperlinkSubAddress", "WorkVariance", "HasFixedRateUnits", "FixedMaterial", "LevelingDelay", "LevelingDelayFormat", "LinkedFields", "Milestone", "Notes", "Overallocated", "OvertimeCost", "OvertimeWork", "PeakUnits", "RateScale", "RegularWork", "RemainingCost", "RemainingOvertimeCost", "RemainingOvertimeWork", "RemainingWork", "ResponsePending", "Start", "Stop", "Resume", "StartVariance", "Summary", "SV", "Units", "UpdateNeeded", "VAC", "Work"],
  ExtendedAttribute: ["FieldID", "FieldName", "CFType", "Guid", "ElemType", "MaxMultiValues", "UserDef", "Alias", "Value"],
};
const checkOrder = (node, problems = []) => {
  const order = ORDER[node.name];
  if (order) {
    let at = -1;
    for (const k of node.kids) {
      const i = order.indexOf(k.name);
      if (i < 0) problems.push(`${node.name} has unknown child ${k.name}`);
      else if (i < at && !(k.name === order[at])) problems.push(`${node.name}: ${k.name} after ${order[at]}`);
      else at = Math.max(at, i);
    }
  }
  node.kids.forEach(k => checkOrder(k, problems));
  return problems;
};

const build = (over = {}) => {
  E.setHolidaySet(E.buildHolidaySet(fixtureHolidays));
  const p = fixtureProject();
  const tasks = E.recomputeSchedule(p.tasks, p.meetingBodies);
  const out = E.buildMsProjectXml({ ...p, tasks }, { holidays: fixtureHolidays, contacts: [{ name: "Amy Wolf", email: "amy@example.test" }],
    statusOf: t => ({ gray: "Not Started", yellow: "In Progress", green: "Complete" })[t.health], now: "2026-12-14", ...over });
  return { ...out, tasks, doc: parseXml(out.xml) };
};
const taskNode = (doc, uid) => kidsOf(kid(doc, "Tasks"), "Task").find(t => val(t, "UID") === String(uid));
const links = (doc, uid) => kidsOf(taskNode(doc, uid), "PredecessorLink").map(l => ({ pred: +val(l, "PredecessorUID"), type: +val(l, "Type"), lag: +val(l, "LinkLag"), fmt: +val(l, "LagFormat") }));

describe("Microsoft Project XML: shape", () => {
  beforeEach(() => E.setHolidaySet(E.buildHolidaySet(E.DEFAULT_HOLIDAYS)));

  it("is well-formed, in the MSPDI namespace, and every element sits where Microsoft's schema puts it", () => {
    const { xml, doc } = build();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"')).toBe(true);
    expect(xml).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
    expect(doc.name).toBe("Project");
    expect(checkOrder(doc)).toEqual([]);
  });

  it("escapes text and drops characters XML cannot hold", () => {
    expect(E.xmlText('a & b <c> "d"\u0001\u000B')).toBe("a &amp; b &lt;c&gt; &quot;d&quot;");
    const { doc } = build();
    expect(val(taskNode(doc, 2), "Notes")).toBe("2026-01-12: Signed by both parties & <escrow> opened");
  });

  it("keeps every row, its number, and the outline (level + 1.2.3 numbering, summaries)", () => {
    const { doc, tasks } = build();
    const rows = kidsOf(kid(doc, "Tasks"), "Task").filter(t => val(t, "UID") !== "0");
    expect(rows.map(t => +val(t, "ID"))).toEqual(tasks.map(t => t.id));
    const t8 = taskNode(doc, 8);
    expect(val(t8, "OutlineLevel")).toBe("3");
    expect(val(t8, "OutlineNumber")).toBe("2.1.2");
    expect(val(taskNode(doc, 5), "Summary")).toBe("1");
    expect(val(taskNode(doc, 7), "Summary")).toBe("0");
    expect(val(taskNode(doc, 0), "OutlineLevel")).toBe("0");
  });

  it("writes Planyr's dates: work 08:00–17:00 on its inclusive days, milestones at 17:00, durations in working days", () => {
    const { doc, tasks } = build();
    const t3 = tasks.find(t => t.id === 3), n3 = taskNode(doc, 3);
    expect(val(n3, "Start")).toBe(`${t3.start}T08:00:00`);
    expect(val(n3, "Finish")).toBe(`${t3.end}T17:00:00`);
    expect(val(n3, "Duration")).toBe(`PT${t3.duration * 8}H0M0S`);
    const n4 = taskNode(doc, 4), t4 = tasks.find(t => t.id === 4);
    expect(val(n4, "Milestone")).toBe("1");
    expect(val(n4, "Start")).toBe(`${t4.start}T17:00:00`);
    // a month-long task travels as its working-day count; the typed "2mo" rides in its own column
    const n8 = taskNode(doc, 8), t8 = tasks.find(t => t.id === 8);
    expect(val(n8, "Duration")).toBe(`PT${t8.duration * 8}H0M0S`);
    expect(kidsOf(n8, "ExtendedAttribute").map(a => val(a, "Value"))).toContain("2mo");
  });
});

describe("Microsoft Project XML: links", () => {
  it("maps FS / SS / FF / SF to Project's codes and keeps an ordinary working-day lag as typed", () => {
    const { doc } = build();
    expect(links(doc, 7)).toEqual([{ pred: 3, type: 3, lag: 10 * 480 * 10, fmt: 7 }]);     // 3SS+10d
    expect(links(doc, 13)).toEqual([{ pred: 12, type: 0, lag: 5 * 480 * 10, fmt: 7 }]);     // 12FF+5d
    expect(links(doc, 18)).toEqual([{ pred: 17, type: 1, lag: -5 * 480 * 10, fmt: 7 }]);    // 17FS-5d
    expect(links(doc, 21)[0].type).toBe(2);                                                 // 20SF
  });

  it("turns a MONTH lag into the elapsed days that land on Planyr's date (the 12FS+6MO case)", () => {
    const { doc, tasks } = build();
    const [l] = links(doc, 17);                                                             // 16SS+1mo, ordinary → ordinary
    const s16 = tasks.find(t => t.id === 16).start, s17 = tasks.find(t => t.id === 17).start;
    expect(l.fmt).toBe(8);
    expect(l.lag).toBe(E.dif(s16, s17) * 1440 * 10);
    // and the typed wording survives in the "Planyr links" column
    expect(kidsOf(taskNode(doc, 17), "ExtendedAttribute").map(a => val(a, "Value"))).toContain("16SS+1mo");
    expect(kidsOf(taskNode(doc, 15), "ExtendedAttribute").map(a => val(a, "Value"))).toContain("4FS+6mo, 9");
  });

  it("solves each link for Project's clock: into a milestone, out of one, every type, both signs", () => {
    // pred: an ordinary task Mon 2026-03-02 → Fri 2026-03-06 (5 working days)
    E.setHolidaySet(E.buildHolidaySet({}));
    const pred = { start: "2026-03-02", end: "2026-03-06", duration: 5 };
    const wd = (dep, ctx) => E.mspLink(dep, pred, ctx).lagDays;
    expect(wd({ type: "FS", lag: 0 }, {})).toBe(0);                                         // ordinary → ordinary: as typed
    expect(wd({ type: "FS", lag: 3 }, {})).toBe(3);
    expect(wd({ type: "FS", lag: -2 }, {})).toBe(-2);
    expect(wd({ type: "SS", lag: 4 }, {})).toBe(4);
    expect(wd({ type: "FF", lag: 2 }, { succDuration: 5 })).toBe(2);
    expect(wd({ type: "FS", lag: 0 }, { succMilestone: true })).toBe(1);                    // Planyr: milestone the NEXT working day
    expect(wd({ type: "SS", lag: 0 }, { predStartHour: 17 })).toBe(-1);                     // out of a milestone (17:00): same-day start
    expect(wd({ type: "SF", lag: 0 }, { succDuration: 3 })).toBe(1);                       // Planyr's SF finishes ON the pred's start day
    // a month lag into a milestone stays whole working days (keeps the milestone at 17:00)
    const mo = E.mspLink({ type: "FS", lag: 1, lagUnit: "month" }, pred, { succMilestone: true });
    expect(mo.lagFormat).toBe(7);
    expect(E.addBD(pred.end, mo.lagDays)).toBe(E.planyrLagTarget("FS", pred, { lag: 1, lagUnit: "month" }));
  });

  it("leaves out what Planyr ignores and says so: links typed on a summary row, links to a deleted row", () => {
    const { doc, report, stats } = build();
    expect(kidsOf(taskNode(doc, 5), "PredecessorLink")).toHaveLength(0);
    expect(links(doc, 12).map(l => l.pred)).toEqual([4]);                                   // 99 does not exist
    expect(stats.droppedSummaryLinks).toBe(1);
    expect(stats.droppedMissingLinks).toBe(1);
    expect(report.join(" ")).toMatch(/summary row/);
    expect(report.join(" ")).toMatch(/no longer exists/);
  });
});

describe("Microsoft Project XML: typed dates, meetings, people, notes, calendar", () => {
  it("holds what Planyr holds: SNET for an unlinked start, Must Start On for a pin over a link, Must Finish On for a locked finish", () => {
    const { doc } = build();
    expect(val(taskNode(doc, 22), "ConstraintType")).toBe("4");                             // no links → SNET
    expect(val(taskNode(doc, 19), "ConstraintType")).toBe("2");                             // pinned start + link → MSO
    expect(val(taskNode(doc, 19), "ConstraintDate")).toBe("2027-03-01T08:00:00");
    expect(val(taskNode(doc, 20), "ConstraintType")).toBe("3");                             // locked finish → MFO
    expect(val(taskNode(doc, 3), "ConstraintType")).toBe("0");                              // linked, unpinned → ASAP
    expect(val(taskNode(doc, 3), "Manual")).toBe("0");                                      // auto-scheduled: Project keeps the logic live
  });

  it("holds a meeting-calendar task and its agenda deadline on their current dates, and says why", () => {
    const { doc, report, tasks } = build();
    const t9 = tasks.find(t => t.id === 9);
    expect(val(taskNode(doc, 9), "ConstraintType")).toBe("4");
    expect(val(taskNode(doc, 9), "ConstraintDate")).toBe(`${t9.start}T17:00:00`);
    expect(val(taskNode(doc, 10), "ConstraintType")).toBe("4");
    expect(report[0]).toMatch(/meeting calendar/);
  });

  it("makes every owner a resource (e-mail from Contacts) assigned to their tasks; summaries get none", () => {
    const { doc } = build();
    const res = kidsOf(kid(doc, "Resources"), "Resource").filter(r => val(r, "UID") !== "0");
    expect(res.map(r => val(r, "Name"))).toEqual(["Michael", "Amy Wolf", "Title Co", "Civil Engineer", "GC", "Broker"]);
    expect(val(res[1], "EmailAddress")).toBe("amy@example.test");
    const asg = kidsOf(kid(doc, "Assignments"), "Assignment");
    const on3 = asg.filter(a => val(a, "TaskUID") === "3").map(a => +val(a, "ResourceUID"));
    expect(on3).toEqual([1, 2]);
    expect(asg.some(a => ["1", "5", "6", "11", "14"].includes(val(a, "TaskUID")))).toBe(false);
  });

  it("carries notes oldest-first with their dates, status in a Status column, and % complete with actuals", () => {
    const { doc } = build();
    expect(val(taskNode(doc, 22), "Notes")).toBe("2026-11-02: Two prospects touring\n2026-12-01: LOI from 3PL");
    const defs = kidsOf(kid(doc, "ExtendedAttributes"), "ExtendedAttribute").map(a => [val(a, "FieldName"), val(a, "Alias")]);
    expect(defs).toEqual([["Text1", "Status"], ["Text2", "Planyr links"], ["Text3", "Planyr duration"]]);
    const n2 = taskNode(doc, 2), n3 = taskNode(doc, 3);
    expect(kidsOf(n2, "ExtendedAttribute").map(a => val(a, "Value"))).toContain("Complete");
    expect(val(n2, "PercentComplete")).toBe("100");
    expect(val(n2, "ActualFinish")).toBeDefined();
    expect(val(n3, "PercentComplete")).toBe("40");
    expect(val(n3, "ActualDuration")).toBe("PT192H0M0S");                                  // 40% of 60 working days
    expect(val(n3, "RemainingDuration")).toBe("PT288H0M0S");
  });

  it("writes the working calendar: Mon–Fri 8–12 and 1–5, weekends off, every holiday the schedule turns on", () => {
    const { doc } = build();
    const cal = kid(kid(doc, "Calendars"), "Calendar");
    expect(val(cal, "Name")).toBe("Planyr Standard");
    const days = kidsOf(kid(cal, "WeekDays"), "WeekDay").filter(d => val(d, "DayType") !== "0");
    expect(days.map(d => val(d, "DayWorking"))).toEqual(["0", "1", "1", "1", "1", "1", "0"]);
    const ex = kidsOf(kid(cal, "Exceptions"), "Exception");
    const xmas = ex.find(e => val(kid(e, "TimePeriod"), "FromDate") === "2026-12-25T00:00:00");
    expect(val(xmas, "Name")).toBe("Christmas Day");
    expect(ex.some(e => val(e, "Name") === "MLK Day")).toBe(false);                         // off in these settings
  });

  it("the project's own row carries the report, so Project users can read what changed", () => {
    const { doc } = build();
    expect(val(taskNode(doc, 0), "Notes")).toMatch(/^Exported from Planyr on 2026-12-14\./);
    expect(val(taskNode(doc, 0), "Notes")).toMatch(/meeting calendar/);
  });

  it("an empty or undated schedule still makes a valid file, and says what has no dates", () => {
    const empty = E.buildMsProjectXml({ name: "Empty", tasks: [] }, { now: "2026-12-14" });
    expect(() => parseXml(empty.xml)).not.toThrow();
    const blank = E.buildMsProjectXml({ name: "B", tasks: [{ id: 1, name: "Untimed", start: "", end: "", duration: 0, predecessors: [], parentId: null, notes: [] }] }, { now: "2026-12-14" });
    expect(() => parseXml(blank.xml)).not.toThrow();
    expect(blank.report.join(" ")).toMatch(/no dates yet/);
  });
});

// source-scan: the three menu rows are the only way a person reaches the export; the click path itself is
// a postMessage into the page's iframe, which no unit test can drive.
describe("Microsoft Project export: where a person finds it", () => {
  it("is on the desktop Export menu (both the parent menu and the More-menu fallback rows)", () => {
    const src = readFileSync(new URL("../src/workspaces/scheduler/components/ScheduleToolbar.jsx", import.meta.url), "utf8");
    expect(src).toMatch(/label="Microsoft Project"[^\n]*mode: "msproject"/);
    expect(src).toMatch(/id: "export-msproject"[^\n]*mode: "msproject"/);
  });
  it("is on the standalone page's Export menu and the phone ⋯ menu, and the page routes the message", () => {
    const src = sequencePageSource();
    expect(src).toContain('data-testid="export-msproject-standalone"');
    expect(src).toContain('data-testid="export-msproject-mobile"');
    expect(src).toMatch(/m\.mode === "msproject"\) exportMsProject\(\)/);
  });
});
