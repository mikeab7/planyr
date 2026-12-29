import { describe, it, expect } from "vitest";
import { mergeHeader } from "../src/workspaces/site-planner/lib/headerMerge.js";
import { buildPrintMemo, usablePrintMemo } from "../src/workspaces/site-planner/lib/printMemo.js";

const frame = { cx: 100, cy: 100, wFt: 400, hFt: 300 };
const ext = { cx: 100, cy: 100, w: 200, h: 200 };
describe("printMemo — remember the last downloaded PDF box", () => {
  it("builds a memo and rejects a bad frame", () => {
    expect(buildPrintMemo({ frame, paper: "tabloid", orient: "portrait", scale: 40 })).toEqual({ frame, paper: "tabloid", orient: "portrait", scale: 40, fitToFramePage: false });
    expect(buildPrintMemo({ frame: null })).toBe(null);
    expect(buildPrintMemo({ frame: { ...frame, wFt: 0 } })).toBe(null);
    expect(buildPrintMemo({ frame: { ...frame, cx: NaN } })).toBe(null);
  });
  it("an explicit scale and fit-to-page are exclusive", () => {
    expect(buildPrintMemo({ frame, scale: 40, fitToFramePage: true }).fitToFramePage).toBe(false);
    expect(buildPrintMemo({ frame, fitToFramePage: true }).fitToFramePage).toBe(true);
  });
  it("is usable when it still touches the plan, partly or fully", () => {
    const m = buildPrintMemo({ frame });
    expect(usablePrintMemo(m, ext)).toBe(m);
    expect(usablePrintMemo(buildPrintMemo({ frame: { ...frame, cx: 290 } }), ext)).not.toBe(null); // edge overlap
  });
  it("falls back (null) when it no longer touches the plan, nothing remembered, or no extent", () => {
    expect(usablePrintMemo(buildPrintMemo({ frame: { ...frame, cx: 5000 } }), ext)).toBe(null);
    expect(usablePrintMemo(undefined, ext)).toBe(null);
    expect(usablePrintMemo({}, ext)).toBe(null);
    expect(usablePrintMemo(buildPrintMemo({ frame }), null)).toBe(null);
  });
  it("two tabs: a download in one never overwrites another tab's newer setting (and vice versa) — per-key header merge", () => {
    const m = buildPrintMemo({ frame });
    const base = { settings: { setback: 25 } };
    // I downloaded (printMemo added); the other tab changed setback meanwhile
    const r = mergeHeader(base, { settings: { setback: 25, printMemo: m } }, { settings: { setback: 40 } });
    expect(r.merged.settings).toEqual({ setback: 40, printMemo: m });
    expect(r.conflicts).toEqual([]);
    // the other tab downloaded, I changed setback
    const r2 = mergeHeader(base, { settings: { setback: 30 } }, { settings: { setback: 25, printMemo: m } });
    expect(r2.merged.settings).toEqual({ setback: 30, printMemo: m });
  });
});
