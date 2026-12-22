// B2671435 recurrence (2026-12-22): "the halo around the lettering for trailer parking doesn't really appear when
// you print it". The sheet's stroke retarget (exportStyle.printStrokeWidth) thinned label halos like drawn lines:
// a trailer label's halo printed at under half its screen share of the letters, a pond label's at about a third.
// A haloed label now stamps its halo as a fraction of its own font size and the print pass rebuilds it from that.
import { describe, it, expect } from "vitest";
import { srcRead } from "./helpers/srcRead.js";
import { haloEm, haloWidthForPrint } from "../src/workspaces/site-planner/lib/labelHalo.js";
import { printStrokeWidth } from "../src/workspaces/site-planner/lib/exportStyle.js";
import { trailerLabelHalo } from "../src/workspaces/site-planner/lib/trailerLabelHalo.js";
import { plannerSource } from "./helpers/plannerSource.js";

describe("haloEm / haloWidthForPrint", () => {
  it("stamps the halo as a share of the font size and rebuilds it at any printed size", () => {
    const h = trailerLabelHalo({ fill: "#d5d9de", opacity: 1 }, 11);
    const em = haloEm(true, h.strokeWidth, 11);
    expect(Number(em)).toBeCloseTo(0.5, 4);
    // letter, tabloid, full-size: the font changes size on paper, the halo keeps its share of it
    for (const fs of [8.555, 5.9, 3.826, 20]) expect(haloWidthForPrint(em, fs) / fs).toBeCloseTo(0.5, 4);
  });
  it("stamps nothing for a label without a halo or with nonsense inputs", () => {
    expect(haloEm(false, 3, 11)).toBeUndefined();
    expect(haloEm(true, 0, 11)).toBeUndefined();
    expect(haloEm(true, 3, 0)).toBeUndefined();
    expect(haloEm(true, NaN, 11)).toBeUndefined();
    expect(haloWidthForPrint(undefined, 10)).toBeNull();
    expect(haloWidthForPrint("0.5", 0)).toBeNull();
  });
  it("the old path really did shrink it (the regression this guards)", () => {
    // the measured letter sheet: font 8.555 units, authored halo 4.278, sheet scale ≈ 0.882 centi-in/unit (measured: printed 2.02)
    const retargeted = printStrokeWidth(4.278, 0.882);
    expect(retargeted / 8.555).toBeLessThan(0.3);
    expect(haloWidthForPrint(haloEm(true, 4.278, 8.555), 8.555) / 8.555).toBeCloseTo(0.5, 3);
  });
});

describe("wiring", () => {
  it("the print pass rebuilds a stamped halo before the drafting-weight retarget", () => {
    // source-scan: the retarget runs inside buildExportSvg on a live DOM clone; the ORDER (stamp before retarget) is the guard
    const src = srcRead("src/workspaces/site-planner/lib/exportSheet.js");
    const iStamp = src.indexOf('getAttribute("data-halo-em")');
    const iRetarget = src.indexOf("printStrokeWidth(parseFloat(cur), sheetScale)");
    expect(iStamp).toBeGreaterThan(0);
    expect(iRetarget).toBeGreaterThan(iStamp);
    expect(src).toMatch(/haloWidthForPrint\(haloEmAttr, parseFloat\(node\.getAttribute\("font-size"\)\)\)/);
  });
  it("every haloed element label stamps its share as on screen", () => {
    const src = plannerSource();
    expect(src).toMatch(/data-halo-em=\{haloEm\(haloOn, d\.trailerHalo \? hs\.strokeWidth : hs\.strokeWidth \* labelK, dfs\)\}/);
  });
});
