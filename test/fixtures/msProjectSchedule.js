// A development schedule shaped like the owner's real ones (Grand Port-style industrial build): three
// levels of summaries, every link type, working-day / calendar-day / MONTH lags (the "+6MO" case),
// typed start dates (one overriding its predecessor), a locked finish, a meeting-calendar task and its
// deadline row, milestones, month and calendar-day durations, several owners per task, dated notes,
// a predecessor typed on a summary row (Planyr ignores it) and one naming a deleted row.
// Dates are NOT hand-typed: test/msProjectExport.test.js runs the real recompute over these inputs.
const t = (id, name, o = {}) => ({
  id, _sid: `fx${id}`, name, start: o.start || "", end: o.end || "", duration: o.dur ?? 0,
  durValue: o.dur ?? 0, durUnit: o.unit || "d", predecessors: o.preds || [], health: o.health || "gray",
  percentComplete: o.pct || 0, parentId: o.parent ?? null, responsibleParty: o.owners || [], cost: "",
  notes: o.notes || [], isExpanded: true, meetingBound: !!o.meetingBound, ...(o.extra || {}),
});

export const MEETING_BODY = {
  id: "mb-council", name: "Baytown City Council",
  recurrence: [{ positions: [2, 4], weekday: 4, months: "all", anchor: null }],
  agendaLeadBD: 10,
};

export const fixtureProject = () => ({
  id: "p-fixture", name: "Grand Port Phase II (fixture)", meetingBodies: [MEETING_BODY],
  tasks: [
    t(1, "Acquisition", {}),
    t(2, "PSA executed", { parent: 1, start: "2026-01-12", dur: 0, health: "green", pct: 100, extra: { pinnedStart: true },
      notes: [{ id: 1, date: "2026-01-12", text: "Signed by both parties & <escrow> opened" }] }),
    t(3, "Feasibility period", { parent: 1, dur: 60, preds: [{ id: 2, type: "FS", lag: 0 }], owners: ["Michael", "Amy Wolf"], health: "yellow", pct: 40 }),
    t(4, "Closing", { parent: 1, dur: 0, preds: [{ id: 3, type: "FS", lag: 30, lagUnit: "calendar" }], owners: ["Title Co"] }),
    t(5, "Entitlements", { preds: [{ id: 2, type: "FS", lag: 0 }] }),          // predecessor typed on a SUMMARY row
    t(6, "Platting", { parent: 5 }),
    t(7, "Preliminary plat submittal", { parent: 6, dur: 10, preds: [{ id: 3, type: "SS", lag: 10 }], owners: ["Civil Engineer"] }),
    t(8, "City review", { parent: 6, dur: 2, unit: "mo", preds: [{ id: 7, type: "FS", lag: 0 }] }),
    t(9, "Council approval", { parent: 6, dur: 0, preds: [{ id: 8, type: "FS", lag: 0 }], meetingBound: true,
      extra: { meetingBodyId: "mb-council" } }),
    t(10, "Agenda packet due", { parent: 6, dur: 0, extra: { deadlineForTaskId: 9 } }),
    t(11, "Utility district", { parent: 5 }),
    t(12, "MUD creation", { parent: 11, dur: 30, unit: "cd", preds: [{ id: 4, type: "FS", lag: 0 }, { id: 99, type: "FS", lag: 0 }] }),
    t(13, "Lift station approval", { parent: 11, dur: 15, preds: [{ id: 12, type: "FF", lag: 5 }] }),
    t(14, "Construction", {}),
    t(15, "Mobilize", { parent: 14, dur: 0, preds: [{ id: 4, type: "FS", lag: 6, lagUnit: "month" }, { id: 9, type: "FS", lag: 0 }] }),
    t(16, "Sitework", { parent: 14, dur: 3, unit: "mo", preds: [{ id: 15, type: "FS", lag: 0 }], owners: ["GC", "Civil Engineer"] }),
    t(17, "Tilt walls", { parent: 14, dur: 25, preds: [{ id: 16, type: "SS", lag: 1, lagUnit: "month" }], owners: ["GC"] }),
    t(18, "Roof", { parent: 14, dur: 20, preds: [{ id: 17, type: "FS", lag: -5 }], owners: ["GC"] }),
    t(19, "Lender inspection", { parent: 14, start: "2027-03-01", dur: 1, preds: [{ id: 17, type: "FS", lag: 0 }], extra: { pinnedStart: true } }),
    t(20, "Certificate of occupancy", { parent: 14, start: "2027-12-15", end: "2027-12-15", dur: 0, preds: [{ id: 18, type: "FS", lag: 10 }], extra: { pinnedEnd: true } }),
    t(21, "Punch list", { parent: 14, dur: 10, preds: [{ id: 20, type: "SF", lag: 0 }], owners: ["GC"] }),
    t(22, "Lease-up", { start: "2027-06-01", dur: 1, unit: "y", owners: ["Broker"], notes: [{ id: 2, date: "2026-11-02", text: "Two prospects touring" }, { id: 3, date: "2026-12-01", text: "LOI from 3PL" }] }),
  ],
});

export const fixtureHolidays = { newYearsDay: true, memorialDay: true, independence: true, laborDay: true, thanksgiving: true, christmasEve: true, christmas: true };
