// source-scan: one arm checks that every module creating an L.map installs the fix; JSX map setup cannot run in node.
// B2671375 — Leaflet 1.9.4 keeps a closed popup as `map._popup`, and its keyboard handler then
// swallows every later Escape on that map. The rule: a closing popup that is still the map's current
// one is forgotten; anything else is left alone. The rule is pure; Leaflet's own source (pinned below) is the contract.
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { forgetClosedPopup, installLeafletPopupRelease } from "../src/shared/basemaps/leafletPopupRelease.js";

describe("forgetClosedPopup", () => {
  it("clears the map's popup when that popup closes", () => {
    const p = { id: 1 }; const map = { _popup: p };
    expect(forgetClosedPopup(map, p)).toBe(true);
    expect(map._popup).toBe(null);
  });
  it("leaves a newer popup alone (a close of the previous one, fired while opening the next)", () => {
    const old = { id: 1 }, cur = { id: 2 }; const map = { _popup: cur };
    expect(forgetClosedPopup(map, old)).toBe(false);
    expect(map._popup).toBe(cur);
  });
  it("is a no-op on missing inputs", () => {
    expect(forgetClosedPopup(null, {})).toBe(false);
    expect(forgetClosedPopup({ _popup: null }, null)).toBe(false);
  });
});

describe("installLeafletPopupRelease", () => {
  it("adds one init hook per Leaflet, wired to popupclose", () => {
    const hooks = [];
    const L = { Map: { addInitHook: (fn) => hooks.push(fn) } };
    expect(installLeafletPopupRelease(L)).toBe(true);
    expect(installLeafletPopupRelease(L)).toBe(false);
    expect(hooks).toHaveLength(1);
    const handlers = {}; const p = {};
    const map = { _popup: p, on: vi.fn((ev, fn) => { handlers[ev] = fn; }) };
    hooks[0].call(map);
    handlers.popupclose({ popup: p });
    expect(map._popup).toBe(null);
  });
  it("the stale-popup precondition still holds in the installed Leaflet (drop this fix if Leaflet starts clearing it)", () => {
    // source-scan: pins the upstream behaviour this workaround exists for, in node_modules, not src/.
    const popup = readFileSync(new URL("../node_modules/leaflet/src/layer/Popup.js", import.meta.url), "utf8");
    const kb = readFileSync(new URL("../node_modules/leaflet/src/map/handler/Map.Keyboard.js", import.meta.url), "utf8");
    expect(popup).toMatch(/map\._popup = this;/);
    expect(popup).not.toMatch(/map\._popup = null/);
    expect(kb).toMatch(/key === 27 && map\._popup && map\._popup\.options\.closeOnEscapeKey/);
  });
  it("every module that creates an L.map installs it", () => {
    const files = [];
    const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(jsx?|mjs)$/.test(n)) files.push(p); } };
    walk(new URL("../src", import.meta.url).pathname);
    const makers = files.filter((f) => /\bL\.map\(/.test(readFileSync(f, "utf8")) && !/lib\/roadRowBand\.js$|lib\/overlayPlacementHandles\.js$/.test(f));
    expect(makers.length).toBeGreaterThanOrEqual(4);
    for (const f of makers) expect(readFileSync(f, "utf8"), f).toMatch(/installLeafletPopupRelease\(L\);/);
  });
});
