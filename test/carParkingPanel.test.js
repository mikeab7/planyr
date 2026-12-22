/* Constraint #82 (owner, 2026-12-22, artifact "Car parking panel: top three numbers", round 3 "ship everything else"):
 * the car AND trailer parking Properties panels open with ONE top row — count · Area · Rows — where Area is one line
 * "1.83 AC / 79,920 SF" in ONE weight, and Rows is the number by itself, centred, with square − / + beside it. The car
 * panel lists STALLS before OVERALL, has no Module or Stall rows line, puts ° outside the Rotation box, and its near-edge
 * Stalls | Aisle switch is neutral grey, never the site green. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ParkingStats, acresText } from "../src/workspaces/site-planner/components/parkingPanelParts.jsx";
import { CarParkingPanel } from "../src/workspaces/site-planner/components/CarParkingPanel.jsx";
import { plannerSource } from "./helpers/plannerSource.js";

// source-scan: #82 pins wiring (the ⚙ door, growParking by the difference, the neutral switch accent) that a render cannot see
const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
const noop = () => {};
const props = (over = {}) => ({
  stats: { count: 280, areaSf: 79920, rows: 7, onRows: noop },
  stalls: { stallDepth: 18, stallW: 9, aisle: 24, onStallDepth: noop, onStallW: noop, onAisle: noop, onSetStandard: noop },
  nearEdge: { label: "Near edge", where: "along this lot's near edge", title: "t", flipped: false, onChange: noop, disabled: false, disabledReason: "Stall rows on both edges — nothing to swap at this depth." },
  islands: { kind: "none", value: null, ends: true, count: 0, sf: 0, pctOfLot: "0.0", onKind: noop, onValue: noop, onEnds: noop },
  overall: { length: 360, width: 222, onLength: noop, onWidth: noop, rotation: { value: 0, disabled: false, onCommit: noop } },
  grade: { slope: null, slopeAuto: null, onSlope: noop, elevation: null, onElevation: noop, accessible: false, onAccessible: noop },
  appearance: { onSetDefault: noop, onReset: noop, body: null },
  footer: { pinned: false, onPin: noop, onSplit: noop, onDelete: noop },
  ...over,
});
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("ParkingStats — the shared top row", () => {
  it("count · Area on ONE line (acres / square feet) · Rows", () => {
    const html = renderToStaticMarkup(h(ParkingStats, { countLabel: "Stalls", count: 280, areaSf: 79920, rows: 7, onRows: noop }));
    expect(text(html)).toContain("Stalls 280 Area 1.83 AC / 79,920 SF Rows − 7 +");
  });
  it("square feet is the SAME weight and colour as acres (one text node, no lighter span)", () => {
    const html = renderToStaticMarkup(h(ParkingStats, { countLabel: "Stalls", count: 1, areaSf: 79920, rows: 1, onRows: noop }));
    const area = html.match(/data-testid="park-stat-area"[^>]*>([^<]*)</);
    expect(area && area[1]).toBe("1.83 AC / 79,920 SF");
  });
  it("Rows: − disabled at the minimum, + disabled at the maximum, steps by one each way", () => {
    const seen = [];
    const el = ParkingStats({ countLabel: "Trailers", count: 1, areaSf: 1, rows: 3, maxRows: 3, onRows: (n) => seen.push(n), testidPrefix: "trailer" });
    const html = renderToStaticMarkup(el);
    expect(html).toMatch(/data-testid="trailer-rows-plus"[^>]*disabled=""/);
    expect(html).not.toMatch(/data-testid="trailer-rows-minus"[^>]*disabled=""/);
    const one = renderToStaticMarkup(h(ParkingStats, { countLabel: "Stalls", count: 1, areaSf: 1, rows: 1, onRows: noop }));
    expect(one).toMatch(/data-testid="park-rows-minus"[^>]*disabled=""/);
  });
  it("without onRows (several lots selected) Rows is a plain number, and an unknown total shows a dash", () => {
    expect(text(renderToStaticMarkup(h(ParkingStats, { countLabel: "Stalls", count: 379, areaSf: 110520, rows: 10 })))).toContain("Rows 10");
    const d = renderToStaticMarkup(h(ParkingStats, { countLabel: "Stalls", count: 1, areaSf: 1, rows: "—" }));
    expect(d).not.toMatch(/rows-minus/);
    expect(text(d)).toContain("Rows —");
  });
  it("acres read to two places", () => {
    expect(acresText(79920)).toBe("1.83");
    expect(acresText(0)).toBe("0.00");
  });
});

describe("CarParkingPanel — layout (#82)", () => {
  const html = renderToStaticMarkup(h(CarParkingPanel, props()));
  const t = text(html);
  it("STALLS comes before OVERALL; no Module line, no Stall rows line, no Footprint/Acres columns, no basis line", () => {
    expect(t.indexOf("Stall depth")).toBeLessThan(t.indexOf("Overall"));
    expect(t.indexOf("Islands")).toBeLessThan(t.indexOf("Overall"));
    for (const gone of ["Module", "Stall rows", "Footprint", "Acres", "Standards ↗", "Standards → Colors", "Aisle side", "Pad elev."]) expect(t).not.toContain(gone);
  });
  it("the overall size reads Length / Width, and Rotation's ° sits OUTSIDE the box like ft", () => {
    expect(t).toMatch(/Length .*ft Width .*ft Rotation .*°/);
    expect(html).toMatch(/Rotation<\/span><span[^>]*>[\s\S]*?<\/span><span[^>]*>°<\/span>/);
  });
  it("the near-edge switch is neutral grey, never the site green", () => {
    const src = read("../src/workspaces/site-planner/components/CarParkingPanel.jsx");
    const seg = src.slice(src.indexOf('data-testid="park-near-edge"'), src.indexOf("options={[", src.indexOf('data-testid="park-near-edge"')));
    expect(seg).toContain('accent="var(--surface-selected)"');
    expect(seg).not.toContain("accent-site");
  });
  it("a whole-module depth disables both halves and each names the reason", () => {
    const off = renderToStaticMarkup(h(CarParkingPanel, props({ nearEdge: { ...props().nearEdge, disabled: true } })));
    const halves = [...off.matchAll(/<button[^>]*data-testid="park-near-edge-(stalls|aisle)"[^>]*>/g)].map((m) => m[0]);
    expect(halves).toHaveLength(2);
    for (const b of halves) { expect(b).toMatch(/disabled=""/); expect(b).toMatch(/nothing to swap/); }
  });
  it("islands keep every control #72 promises once a kind is picked", () => {
    const on = renderToStaticMarkup(h(CarParkingPanel, props({ islands: { ...props().islands, kind: "spacing", value: 12, count: 4, sf: 800, pctOfLot: "1.0" } })));
    for (const id of ["park-islands-kind", "park-islands-value", "park-islands-ends", "park-islands-readout"]) expect(on).toContain(`data-testid="${id}"`);
    expect(html).not.toContain('data-testid="park-islands-value"');
  });
  it("ADA and pad elevation show only while a lot already carries them (never stranded)", () => {
    expect(html).not.toContain("park-ada");
    expect(html).not.toContain("park-elevation");
    const legacy = renderToStaticMarkup(h(CarParkingPanel, props({ grade: { ...props().grade, accessible: true, elevation: 101.5 } })));
    expect(legacy).toContain("park-ada");
    expect(legacy).toContain("park-elevation");
  });
  it("footer is Pin · Split rows · Delete element (Split only when the lot can split)", () => {
    expect(t).toMatch(/Pin Split rows Delete element/);
    expect(text(renderToStaticMarkup(h(CarParkingPanel, props({ footer: { ...props().footer, onSplit: null } }))))).not.toContain("Split rows");
  });
});

describe("planner wiring (#82)", () => {
  const SP = plannerSource();
  it("the car parking branch renders CarParkingPanel, with the ⚙ beside ✕ going to the parking Standards", () => {
    expect(SP).toMatch(/selEl\.type === "parking" \? \(\(\) => \{[\s\S]{0,400}?Car parking Properties/);
    expect(SP).toMatch(/data-testid="parking-standards"[\s\S]{0,400}?jumpToStandards\("parking"\)/);
  });
  it("Rows steps through growParking by exactly the difference (one undo step per press)", () => {
    expect(SP).toMatch(/onRows: \(n\) => growParking\(selEl, n - rows\)/);
  });
  it("TrailerPanel uses the same ParkingStats row and has no separate Rows line", () => {
    const TP = read("../src/workspaces/site-planner/components/TrailerPanel.jsx");
    expect(TP).toMatch(/<ParkingStats countLabel="Trailers"/);
    expect(TP).not.toMatch(/<Row name="Rows"/);
    expect(TP).not.toMatch(/Footprint/);
  });
});
