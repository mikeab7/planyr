import { describe, it, expect } from "vitest";
import * as E from "./helpers/schedulerEngine.js";

const ok = s => { const r = E.parsePredsChecked(s); expect(r.errors).toEqual([]); return r.preds; };

describe("predecessor lag units: months (the '12FS+6MO erased' bug)", () => {
  it("reads every month spelling, any case, with or without spaces", () => {
    for (const s of ["12FS+6MO", "12fs+6mo", "12 FS + 6 mo", "12FS+6mon", "12FS+6 Months", "12FS+6month"])
      expect(ok(s)).toEqual([{ id: 12, type: "FS", lag: 6, lagUnit: "month" }]);
  });
  it("every link type and sign", () => {
    for (const t of ["FS", "SS", "FF", "SF"]) {
      expect(ok(`3${t}+2mo`)).toEqual([{ id: 3, type: t, lag: 2, lagUnit: "month" }]);
      expect(ok(`3${t}-2mo`)).toEqual([{ id: 3, type: t, lag: -2, lagUnit: "month" }]);
    }
  });
  it("days, weeks, elapsed/calendar days", () => {
    expect(ok("3FS+4d")).toEqual([{ id: 3, type: "FS", lag: 4 }]);
    expect(ok("3FS+2w")).toEqual([{ id: 3, type: "FS", lag: 10 }]);
    expect(ok("3FS-1 week")).toEqual([{ id: 3, type: "FS", lag: -5 }]);
    expect(ok("3FS+9ed")).toEqual([{ id: 3, type: "FS", lag: 9, lagUnit: "calendar" }]);
    expect(ok("3FS+9CD")).toEqual([{ id: 3, type: "FS", lag: 9, lagUnit: "calendar" }]);
  });
  it("several predecessors in one cell", () => {
    expect(ok("1, 2SS+3d; 12FS+6mo")).toEqual([
      { id: 1, type: "FS", lag: 0 }, { id: 2, type: "SS", lag: 3 }, { id: 12, type: "FS", lag: 6, lagUnit: "month" }]);
  });
  it("unreadable text is reported, never silently dropped", () => {
    for (const s of ["12FS+6xx", "12FS+6.5mo", "12XX", "abc", "12FS+"]) {
      const r = E.parsePredsChecked(s);
      expect(r.errors.length).toBeGreaterThan(0);
      expect(r.errors[0]).toContain(s.split(/[,;]/)[0].trim());
    }
    const mixed = E.parsePredsChecked("1, bogus");
    expect(mixed.preds).toHaveLength(1);
    expect(mixed.errors).toHaveLength(1);
  });
  it("round-trips through fmtPreds (editing an existing lag shows what was typed)", () => {
    for (const s of ["12FS+6mo", "3SS-2mo", "4FF+10cd", "5FS+3d", "6SF-1d"]) expect(E.fmtPreds(ok(s))).toBe(s);
    expect(E.fmtPreds(ok("12FS+6MO"))).toBe("12FS+6mo");
    expect(ok(E.fmtPreds(ok("12FS+6mo, 2SS+3cd")))).toEqual(ok("12FS+6mo, 2SS+3cd"));
  });
  it("normPreds keeps the month unit (so a merge or reload cannot turn 6 months into 6 days)", () => {
    expect(E.normPreds([{ id: 1, type: "fs", lag: 6, lagUnit: "month" }])).toEqual([{ id: 1, type: "FS", lag: 6, lagUnit: "month" }]);
  });
  it("lagWords says it in plain English", () => {
    expect(E.lagWords({ lag: 6, lagUnit: "month" })).toBe("6 months");
    expect(E.lagWords({ lag: -1, lagUnit: "month" })).toBe("1 month");
    expect(E.lagWords({ lag: 5, lagUnit: "calendar" })).toBe("5 calendar days");
    expect(E.lagWords({ lag: 1 })).toBe("1 working day");
  });
});

describe("month lag dates: calendar months, then rolled to a working day", () => {
  const pred = { start: "2027-01-04", end: "2027-01-08" };      // Mon..Fri
  it("FS: next working day after the predecessor, plus whole months", () => {
    // next BD after Fri Jan 8 = Mon Jan 11; + 6 months = Jul 11 2027 (a Sunday) → Mon Jul 12
    expect(E.constrainedStartFrom(pred, { type: "FS", lag: 6, lagUnit: "month" }, 5)).toBe("2027-07-12");
    expect(E.constrainedStartFrom(pred, { type: "FS", lag: 1, lagUnit: "month" }, 5)).toBe("2027-02-11");
  });
  it("negative month lag, SS, FF, SF", () => {
    expect(E.constrainedStartFrom(pred, { type: "FS", lag: -1, lagUnit: "month" }, 5)).toBe("2026-12-11");
    expect(E.constrainedStartFrom(pred, { type: "SS", lag: 2, lagUnit: "month" }, 5)).toBe("2027-03-04");
    // FF: end = Mar 8 (Mon); 1-day task starts that day
    expect(E.constrainedStartFrom(pred, { type: "FF", lag: 2, lagUnit: "month" }, 1)).toBe("2027-03-08");
    expect(E.constrainedStartFrom(pred, { type: "SF", lag: 2, lagUnit: "month" }, 1)).toBe("2027-03-04");
  });
  it("month end clamps (Jan 31 + 1 month = Feb 28)", () => {
    const p = { start: "2027-01-29", end: "2027-01-29" };
    // next BD after Fri Jan 29 = Mon Feb 1; +1mo = Mar 1
    expect(E.constrainedStartFrom(p, { type: "FS", lag: 1, lagUnit: "month" }, 1)).toBe("2027-03-01");
  });
  it("day lags are unchanged", () => {
    expect(E.constrainedStartFrom(pred, { type: "FS", lag: 3 }, 5)).toBe("2027-01-14");
    expect(E.constrainedStartFrom(pred, { type: "FS", lag: 3, lagUnit: "calendar" }, 5)).toBe("2027-01-14");
  });
});
