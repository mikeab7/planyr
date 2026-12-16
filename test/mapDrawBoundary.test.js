/* Map Draw in place (owner ask 2026-12-16): the pure rules in lib/mapDrawBoundary.js, plus the MapFinder wiring that would
 * silently undo the feature (Draw going back to opening a blank plan, lot lines taking clicks while drawing, the view moving). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs"; // source-scan: guards the MapFinder wiring a pure test cannot see (Draw no longer opens a blank plan, click routing order, no view move)
import {
  drawClickAction, outlineCrossesItself, finishBlocker, drawnSelectionRecord, isDrawnRecord, selectionSummary,
  drawStatusText, drawTipText, drawTooFarOut, DRAW_ZOOM_NOTE, drawKeyAction, parcelOutlinesWanted, readShowParcels, writeShowParcels, SHOW_PARCELS_KEY,
  CLOSE_SNAP_PX, DUPLICATE_PX,
} from "../src/workspaces/site-planner/lib/mapDrawBoundary.js";
import { originKind } from "../src/workspaces/site-planner/lib/parcelOrigin.js";

// A flat projection: lat/lng straight to pixels, 1 unit = 1 px (the rule only ever compares screen distances).
const toPx = (p) => ({ x: p.lng, y: p.lat });
const P = (x, y) => ({ lat: y, lng: x });
const square = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];

describe("drawClickAction — what a click does while drawing", () => {
  it("the first click always adds", () => { expect(drawClickAction([], { x: 5, y: 5 }, toPx)).toBe("add"); });
  it("a click on the last corner again is a duplicate (a double-click's second click)", () => {
    expect(drawClickAction([P(0, 0), P(50, 0)], { x: 50 + DUPLICATE_PX - 1, y: 0 }, toPx)).toBe("duplicate");
  });
  it("a click near the FIRST corner closes once there are three corners", () => {
    expect(drawClickAction(square.slice(0, 3), { x: CLOSE_SNAP_PX - 2, y: 0 }, toPx)).toBe("close");
  });
  it("…but not with only two corners (it adds instead)", () => {
    expect(drawClickAction([P(0, 0), P(100, 0)], { x: 3, y: 5 }, toPx)).toBe("add");
  });
  it("a click just outside the snap ring adds a corner", () => {
    expect(drawClickAction(square.slice(0, 3), { x: CLOSE_SNAP_PX + 6, y: CLOSE_SNAP_PX + 6 }, toPx)).toBe("add");
  });
});

describe("finishBlocker / outlineCrossesItself", () => {
  it("needs three corners", () => {
    expect(finishBlocker([])).toMatch(/at least 3/);
    expect(finishBlocker([P(0, 0), P(1, 0)])).toMatch(/at least 3/);
    expect(finishBlocker(square.slice(0, 3))).toBeNull();
  });
  it("a plain square finishes; a bow-tie is refused with a plain sentence", () => {
    expect(outlineCrossesItself(square)).toBe(false);
    const bowtie = [P(0, 0), P(100, 100), P(100, 0), P(0, 100)];
    expect(outlineCrossesItself(bowtie)).toBe(true);
    expect(finishBlocker(bowtie)).toMatch(/crosses itself/);
  });
  it("a concave (L-shaped) outline is fine", () => {
    const L = [P(0, 0), P(100, 0), P(100, 40), P(40, 40), P(40, 100), P(0, 100)];
    expect(outlineCrossesItself(L)).toBe(false);
  });
});

describe("drawnSelectionRecord — the decide bar gets a county-lot-shaped record, marked Drawn", () => {
  const rec = drawnSelectionRecord(square, "abc");
  it("closed lon/lat ring + a matching highlight ring, no county facts", () => {
    expect(rec.key).toBe("drawn:abc");
    expect(rec.rings).toHaveLength(1);
    expect(rec.rings[0][0]).toEqual(rec.rings[0][rec.rings[0].length - 1]);
    expect(rec.rings[0][1]).toEqual([100, 0]); // [lon, lat]
    expect(rec.latlngsList[0][1]).toEqual([0, 100]); // [lat, lon]
    expect([rec.addr, rec.acct, rec.attrs, rec.county]).toEqual([null, null, null, null]);
  });
  it("is source 'drawn', which the planner's Parcels list reads as 'Drawn' (positive evidence, never a guess)", () => {
    expect(isDrawnRecord(rec)).toBe(true);
    expect(originKind({ points: [], source: rec.source })).toBe("drawn");
  });
  it("the summary says 'Drawn outline', a county selection still counts parcels", () => {
    expect(selectionSummary([rec], 12.345)).toBe("Drawn outline · 12.35 AC");
    expect(selectionSummary([{ key: "a" }, { key: "b" }], 3)).toBe("2 parcels · 3.00 AC");
    expect(selectionSummary([{ key: "a" }], NaN)).toBe("1 parcel · …");
  });
});

describe("drawKeyAction — Escape cancels, Backspace/Ctrl+Z undo, Enter finishes", () => {
  const base = { drawing: true, mapShown: true, typing: false, defaultPrevented: false };
  it("maps the keys", () => {
    expect(drawKeyAction({ ...base, key: "Escape" })).toBe("cancel");
    expect(drawKeyAction({ ...base, key: "Backspace" })).toBe("undo");
    expect(drawKeyAction({ ...base, key: "Delete" })).toBe("undo");
    expect(drawKeyAction({ ...base, key: "z", ctrl: true })).toBe("undo");
    expect(drawKeyAction({ ...base, key: "z", meta: true })).toBe("undo");
    expect(drawKeyAction({ ...base, key: "Enter" })).toBe("finish");
  });
  it("leaves every other key, a redo, typing, an off-map screen and a handled key alone", () => {
    expect(drawKeyAction({ ...base, key: "a" })).toBeNull();
    expect(drawKeyAction({ ...base, key: "z", ctrl: true, shift: true })).toBeNull();
    expect(drawKeyAction({ ...base, key: "Escape", typing: true })).toBeNull();
    expect(drawKeyAction({ ...base, key: "Escape", mapShown: false })).toBeNull();
    expect(drawKeyAction({ ...base, key: "Escape", defaultPrevented: true })).toBeNull();
    expect(drawKeyAction({ ...base, key: "Escape", drawing: false })).toBeNull();
  });
});

describe("parcelOutlinesWanted / Show parcels preference", () => {
  it("lot lines: always in Select parcels; in Draw only while Show parcels is ticked; never at rest", () => {
    expect(parcelOutlinesWanted({ selectMode: true })).toBe(true);
    expect(parcelOutlinesWanted({ drawMode: true, drawShowParcels: true })).toBe(true);
    expect(parcelOutlinesWanted({ drawMode: true, drawShowParcels: false })).toBe(false);
    expect(parcelOutlinesWanted({})).toBe(false);
  });
  it("defaults ON, round-trips OFF and back, and survives a storage that throws", () => {
    const mem = new Map();
    const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
    expect(readShowParcels(st)).toBe(true);
    writeShowParcels(st, false); expect(mem.get(SHOW_PARCELS_KEY)).toBe("0"); expect(readShowParcels(st)).toBe(false);
    writeShowParcels(st, true); expect(readShowParcels(st)).toBe(true);
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(readShowParcels(bad)).toBe(true);
    expect(() => writeShowParcels(bad, false)).not.toThrow();
  });
  it("tip words follow the pointer: click/double-click on a mouse, tap/Finish on a touch screen", () => {
    expect(drawTipText(0)).toMatch(/^Click/);
    expect(drawTipText(3)).toBe("Press Enter or click the first point to finish");
    expect(drawTipText(3)).not.toMatch(/double/i);
    expect(drawTipText(0, true)).toMatch(/^Tap/);
    expect(drawTipText(3, true)).toMatch(/Finish/);
  });
  it("too far out uses the SAME cutoff as Select parcels, says zoom in, and the click handler refuses before adding a corner", async () => {
    const { SELECT_MIN_ZOOM } = await import("../src/workspaces/site-planner/lib/selectParcelsHint.js");
    expect(drawTooFarOut(SELECT_MIN_ZOOM - 1)).toBe(true);
    expect(drawTooFarOut(SELECT_MIN_ZOOM)).toBe(false);
    expect(drawTooFarOut(null)).toBe(false);
    expect(drawTipText(0, false, true)).toBe("Zoom in to draw");
    expect(drawTipText(4, true, true)).toBe("Zoom in to draw");
    expect(DRAW_ZOOM_NOTE).toMatch(/Zoom in/);
    const src = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/const SELECT_MIN_ZOOM\s*=/); // one cutoff, owned by selectParcelsHint.js
    const h = src.slice(src.indexOf("drawClickRef.current = (e) =>"));
    expect(h.indexOf("drawTooFarOut(map.getZoom())")).toBeGreaterThan(-1);
    expect(h.indexOf("drawTooFarOut(map.getZoom())")).toBeLessThan(h.indexOf("drawClickAction("));
  });
  it("status words", () => {
    expect(drawStatusText(0)).toMatch(/first corner/);
    expect(drawStatusText(1)).toBe("Drawing… 1 point");
    expect(drawStatusText(4)).toBe("Drawing… 4 points");
  });
});

describe("MapFinder wiring (source scan)", () => {
  const mf = readFileSync(new URL("../src/workspaces/site-planner/MapFinder.jsx", import.meta.url), "utf8");
  it("the toolbar's Draw arms drawing in place; it no longer opens a blank plan", () => {
    const i = mf.indexOf('data-testid="map-toolbar-draw"');
    expect(i).toBeGreaterThan(-1);
    expect(mf.slice(Math.max(0, i - 300), i)).toMatch(/onClick=\{startDraw\}/);
  });
  it("while drawing every map click is a corner, routed BEFORE Select parcels' lot pick", () => {
    const a = mf.indexOf("if (drawModeRef.current) { drawClickRef.current");
    // the lot-pick branch is the FIRST `if (selectModeRef.current) {` that opens with a comment (its comment text changes: B2335056, then the 2026-12-16 continent-view note)
    const b = mf.search(/if \(selectModeRef\.current\) \{\n\s*(\/\/|\/\*)/);
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });
  it("lot lines follow outlinesWanted (not selectMode alone), and layer click cards / site pins yield while drawing", () => {
    expect(mf).toContain("}, [outlinesWanted]);");
    expect(mf).toContain("const sitesInert = selectMode || placingCompPin || drawMode ||");
    expect((mf.match(/identifyOk: \(\) => !selectModeRef\.current && !editingNoteRef\.current && !drawModeRef\.current/g) || []).length).toBe(2);
  });
  it("a double-click neither finishes nor zooms (owner 2026-12-16): zoom off while drawing and restored after, no dblclick finish", () => {
    expect(mf).toContain("map.doubleClickZoom.disable()");
    expect(mf).toContain("map.doubleClickZoom.enable()");
    expect(mf).not.toMatch(/map\.on\("dblclick"/);
  });
  it("the address box stays hidden while a drawn outline waits on the decide bar", () => {
    expect(mf).toContain("{!selectMode && !drawMode && !selected.some(isDrawnRecord) && (");
  });
  it("nothing in the Draw path moves the map", () => {
    const s = mf.indexOf("const startDraw = () => {");
    const e = mf.indexOf("/* B1399568/FINDING-B — `startBlankHere` is reachable");
    const block = mf.slice(s, e);
    expect(block.length).toBeGreaterThan(500);
    expect(block).not.toMatch(/\.(setView|flyTo|fitBounds|panTo|setZoom|flyToBounds)\(/);
  });
});
