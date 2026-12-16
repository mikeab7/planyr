// AUDIT BATCH G2 — the whole-plan restores share ONE function, the element seam has a named home, and the two "latest value" flavours stay distinct.
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { plannerSource } from "./helpers/plannerSource.js";
import { seamElements } from "../src/workspaces/site-planner/lib/elsSeam.js";
import { useLatestRender, useLatestEffect } from "../src/workspaces/site-planner/lib/useLatest.js";

const src = plannerSource();
describe("replacePlanContents is the only whole-plan restore", () => {
  it("is defined once and used by undo/redo, take-over, version restore and seed adoption", () => {
    expect(src.match(/const replacePlanContents = /g)).toHaveLength(1);
    expect(src.match(/replacePlanContents\(/g).length).toBeGreaterThanOrEqual(4);
  });
  it("no other place spells the whole-plan setters out in a row (the definition itself + the Standards 'Undo', which restores three collections, not the plan)", () => {
    expect(src.match(/setParcels\([^)]*\); setElsRaw\([^)]*\); setMeasures\(/g)?.length || 0).toBe(2);
  });
  it("guards every collection with `|| []`, deletedIds only when asked", () => {
    const body = src.match(/const replacePlanContents = [\s\S]*?\n  \};/)[0];
    for (const k of ["parcels", "els", "measures", "callouts", "markups", "sheetOverlays", "deletedIds"]) expect(body).toContain(`c.${k} || []`);
    expect(body).toContain("if (withDeleted)");
  });
});

describe("seamElements", () => {
  const ctx = (extra = {}) => ({ restrip: undefined, rampSeatCtx: () => ({ dockSidesOf: () => [], dockHeightIn: 48, onDrop() {}, runOf: () => null }), dockSidesOf: () => [], dockIn: 48, ...extra });
  it("applies a value or an updater and returns the elements", () => {
    const prev = [{ id: "a", type: "paving", cx: 0, cy: 0, w: 10, h: 10, rot: 0, z: 0 }];   // a plan's elements always carry z (B1788912)
    expect(seamElements(prev, (p) => p, ctx())).toEqual(prev);
    const next = seamElements(prev, [...prev, { id: "b", type: "paving", cx: 50, cy: 0, w: 10, h: 10, rot: 0 }], ctx());
    expect(next.map((e) => e.id)).toEqual(["a", "b"]);
  });
  /* NEW-1 (2026-12-13) — the canvas guard that used to be the only z stamp is deferred mid-gesture, so a drag-drawn element committed on
     pointer-up stayed z-less (painted as z 0, under everything) in a logged-out tab. The seam stamps it on top as it is written. */
  it("a newly written element with no z lands ON TOP of everything already drawn, and nothing else is re-stamped", () => {
    const prev = [{ id: "r1", type: "road", z: 0 }, { id: "r2", type: "road", z: 1024 }];
    const next = seamElements(prev, (p) => [...p, { id: "b", type: "building", cx: 0, cy: 0, w: 10, h: 10, rot: 0 }], ctx());
    expect(next.find((e) => e.id === "b").z).toBeGreaterThan(1024);
    expect(next.find((e) => e.id === "r1").z).toBe(0);
    expect(next.find((e) => e.id === "r2").z).toBe(1024);
  });
  it("a write where every element already has a z comes back untouched (no churn)", () => {
    const prev = [{ id: "a", type: "paving", z: 0 }];
    const written = [{ id: "a", type: "paving", z: 0 }, { id: "b", type: "paving", z: -2048 }];   // a deliberate send-to-back z survives
    expect(seamElements(prev, written, ctx())).toBe(written);
  });
});

describe("useLatest", () => {
  it("both flavours return a ref holding the value (render flavour at once)", () => {
    let r1, r2;
    const C = () => { r1 = useLatestRender(7); r2 = useLatestEffect(9); return null; };
    renderToStaticMarkup(createElement(C));
    expect(r1.current).toBe(7);
    expect(r2.current).toBe(9);
  });
});
