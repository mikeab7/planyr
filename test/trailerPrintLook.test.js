/* B2671421 — trailer parking prints in the truck court's paving colours with a "barely there" dividing line
 * (owner pick A, then L3, 2026-12-18). Pure geometry + style answer; the render wiring is source-checked below and
 * the as-built sheet by ui-audit/verify-print-median-trailer-label.mjs.
 * // source-scan: the export-only gate (lf) and the divider helper live in elementRender.jsx; a rendered check needs the whole planner. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { trailerCourtSides, trailerPrintLook, DIVIDER_W_K, DIVIDER_OPACITY } from "../src/workspaces/site-planner/lib/trailerPrintLook.js";
import { elStyle } from "../src/workspaces/site-planner/lib/planStyle.js";

const court = { id: "C", type: "paving", cx: 0, cy: 390, w: 1885, h: 140, rot: 0 };
const rowN = { id: "T", type: "trailer", cx: 0, cy: 482.5, w: 1885, h: 45, rot: 0 };   // court edge at y=460 = row's top side
const rowS = { id: "U", type: "trailer", cx: 0, cy: 297.5, w: 1885, h: 45, rot: 0 };   // court edge at y=320 = row's bottom side

describe("trailerCourtSides — which side of a trailer row runs along a truck court", () => {
  it("a row north of the court shares its top side, the whole length", () => {
    const s = trailerCourtSides(rowN, [court, rowN]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ side: "top", courtId: "C" });
    expect(s[0].a).toBeCloseTo(0, 5); expect(s[0].b).toBeCloseTo(1885, 5);
  });
  it("a row south of the court shares its bottom side (reverse direction)", () => {
    expect(trailerCourtSides(rowS, [court]).map((x) => x.side)).toEqual(["bottom"]);
  });
  it("rotated 90° with its court, the shared side is still found in the row's own frame", () => {
    const rot = (e) => ({ ...e, cx: -e.cy, cy: e.cx, rot: 90 });
    const s = trailerCourtSides(rot(rowN), [rot(court)]);
    expect(s.map((x) => x.side)).toEqual(["top"]);
  });
  it("rotated 135°, same answer", () => {
    const r = (135 * Math.PI) / 180, R = (e) => ({ ...e, cx: e.cx * Math.cos(r) - e.cy * Math.sin(r), cy: e.cx * Math.sin(r) + e.cy * Math.cos(r), rot: 135 });
    expect(trailerCourtSides(R(rowN), [R(court)]).map((x) => x.side)).toEqual(["top"]);
  });
  it("a court shorter than the row shares only its own run", () => {
    const short = { ...court, w: 600, cx: -300 };
    const [s] = trailerCourtSides(rowN, [short]);
    expect(s.a).toBeCloseTo(342.5, 5); expect(s.b).toBeCloseTo(942.5, 5);
  });
  it("a court a gap away, a corner touch, or no court at all shares nothing", () => {
    expect(trailerCourtSides({ ...rowN, cy: 492.5 }, [court])).toEqual([]);
    expect(trailerCourtSides({ ...rowN, cx: 1885 + 2 }, [court])).toEqual([]);
    expect(trailerCourtSides(rowN, [])).toEqual([]);
  });
  it("a polygon trailer zone or a non-trailer gets nothing", () => {
    expect(trailerCourtSides({ ...rowN, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }, [court])).toEqual([]);
    expect(trailerCourtSides({ ...court, id: "Z" }, [court])).toEqual([]);
  });
  it("a polygon court works too", () => {
    const poly = { id: "P", type: "paving", points: [{ x: -942.5, y: 320 }, { x: 942.5, y: 320 }, { x: 942.5, y: 460 }, { x: -942.5, y: 460 }] };
    expect(trailerCourtSides(rowN, [poly]).map((x) => x.side)).toEqual(["top"]);
  });
});

describe("trailerPrintLook — the print colours", () => {
  const settings = {};
  it("takes the court's fill and edge grey and drops the trailer hatch", () => {
    const st = elStyle(rowN, settings);
    expect(st.pattern).toBeFalsy();   // B2671422: the built-in row has no diagonal hatch anywhere
    expect(st.fill).toBe(elStyle({ type: "paving" }, settings).fill);   // and is the paving grey by default
    const pave = elStyle(court, settings);
    const t = trailerPrintLook(st, trailerCourtSides(rowN, [court]), court, settings);
    expect(t.st.fill).toBe(pave.fill); expect(t.st.stroke).toBe(pave.stroke);
    expect(t.st.pattern).toBeNull();
    expect(t.sides).toHaveLength(1);
  });
  it("follows a recoloured court", () => {
    const c2 = { ...court, fill: "#c0c4c8", stroke: "#707880" };
    const t = trailerPrintLook(elStyle(rowN, settings), [], c2, settings);
    expect(t.st.fill).toBe("#c0c4c8"); expect(t.st.stroke).toBe("#707880");
  });
  it("no touching court → the plan's default paving colours, no hairline", () => {
    const t = trailerPrintLook(elStyle(rowN, settings), [], null, settings);
    expect(t.st.fill).toBe(elStyle({ type: "paving" }, settings).fill);
    expect(t.sides).toEqual([]);
  });
  it("a plan default (Set as standard) of another colour is a chosen fill too", () => {
    expect(trailerPrintLook(elStyle(rowN, { typeStyles: { trailer: { fill: "#e3d4b2" } } }), [], court, {})).toBeNull();
  });
  it("a trailer fill the person CHOSE prints as chosen (constraint #71)", () => {
    expect(trailerPrintLook(elStyle({ ...rowN, fill: "#123456" }, settings), [], court, settings)).toBeNull();
  });
  it("the dividing line is 'barely there' (L3)", () => {
    expect(DIVIDER_W_K).toBe(0.25); expect(DIVIDER_OPACITY).toBe(0.3);
  });
});

describe("wiring — export pass only", () => {
  const src = readFileSync(new URL("../src/workspaces/site-planner/components/elementRender.jsx", import.meta.url), "utf8");
  it("B2671422: the look applies on screen AND on the sheet (no export-only gate)", () => {
    expect(src).toMatch(/const tpl = el\.type === "trailer" \? trailerPrintLook\(/);
    expect(src).not.toMatch(/lf\.sheet && el\.type === "trailer"/);
    expect(src).toMatch(/const st = tpl \? tpl\.st : st0;/);
  });
  it("the neighbour record carries the court sides (once per model change, not per frame)", () => {
    expect(src).toMatch(/\.\.\.trailerCourtRecord\(el, list\)/);
  });
  it("the divider is drawn for each shared side", () => {
    expect(src).toMatch(/tpl\.sides\.forEach\(\(sd, i\) => parts\.push\(trailerDividerPx\(/);
  });
});
