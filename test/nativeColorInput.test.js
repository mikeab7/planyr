// source-scan: "only one native colour input in src/" is a whole-tree property no unit can run; the behaviour itself is e2e native-color-p3.
/* A colour picked off the screen lands on the colour really drawn there (B2671419; Michael, 2026-12-17: a fill
 * colour-matched to the architect's overlay "doesn't match correctly"). His overlay green is sRGB 125,149,94; the
 * eyedropper returned 131,148,98 (that green in his screen's own numbers). */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { srgbToP3Hex, p3ToSrgbHex, deltaE, rgbOf } from "../src/shared/ui/colorSpace.js";
import { snapTarget, snapPicked, paletteFromPixels, setScreenColorSource, storedPick, SNAP_LIMIT } from "../src/shared/ui/screenColor.js";
import { plannerScreenColors } from "../src/workspaces/site-planner/lib/overlayPalette.js";

const OVERLAY = "#7d955e", PICKED = "#839462";

describe("colour maths", () => {
  it("the owner's pick is the overlay green in wide-colour numbers", () => {
    expect(srgbToP3Hex(OVERLAY)).toBe("#829464");
    expect(deltaE(rgbOf(PICKED), rgbOf(OVERLAY))).toBeGreaterThan(3);   // visibly off when laid edge to edge
    expect(deltaE(rgbOf(PICKED), rgbOf(srgbToP3Hex(OVERLAY)))).toBeLessThan(1.5);
  });
  it("greys are untouched; out-of-gamut clips", () => {
    for (const h of ["#000000", "#ffffff", "#808080"]) { expect(srgbToP3Hex(h)).toBe(h); expect(p3ToSrgbHex(h)).toBe(h); }
    expect(p3ToSrgbHex("#ff0000")).toBe("#ff0000");
  });
});

describe("snap a pick to what is on screen", () => {
  it("his pick lands exactly on the overlay green", () => expect(snapPicked(PICKED, [OVERLAY])).toBe(OVERLAY));
  it("an exact screen pixel (plain sRGB screen) also lands on it", () => expect(snapPicked("#7e955e", [OVERLAY])).toBe(OVERLAY));
  it("a deliberately different colour is kept exactly as picked", () => {
    expect(snapPicked("#c0392b", [OVERLAY])).toBe("#c0392b");
    expect(snapPicked("#6f8a52", [OVERLAY])).toBe("#6f8a52"); // a darker green, clearly a different colour
  });
  it("nothing on screen: unchanged", () => { expect(snapPicked(PICKED, [])).toBe(PICKED); expect(snapPicked(PICKED, null)).toBe(PICKED); });
  it("several colours: the nearest wins", () => {
    expect(snapTarget(PICKED, ["#2a2a2a", "#7a925b", OVERLAY])).toBe(OVERLAY);
    expect(snapTarget("#5f6a4c", ["#5d6b4a", OVERLAY])).toBe("#5d6b4a");
  });
  it("the limit is a few just-noticeable steps, no more", () => expect(SNAP_LIMIT).toBeLessThanOrEqual(3));
  it("not a hex: unchanged", () => expect(snapPicked("red", [OVERLAY])).toBe("red"));
});

describe("palette of an image", () => {
  it("keeps flat fills, drops anti-aliased edge shades and transparency", () => {
    const px = [];
    const put = (rgb, n, a = 255) => { for (let i = 0; i < n; i++) px.push(...rgb, a); };
    put([125, 149, 94], 6000); put([255, 255, 255], 3000); put([120, 140, 90], 5); put([0, 0, 0], 2000, 0);
    expect(paletteFromPixels(new Uint8ClampedArray(px))).toEqual(["#7d955e", "#ffffff"]);
  });
});

describe("the planner's on-screen colours", () => {
  it("drawn overlays only (hidden ones and the map snapshot are not), then chosen fills", () => {
    const got = plannerScreenColors({ overlays: [{ src: "x-hidden", visible: false }, { src: "x-map", fromMap: true }], els: [{ fill: "#123456" }], parcels: [{}], markups: [] });
    expect(got).toEqual(["#123456"]);
  });
  it("the registry feeds the input's stored value, and unregisters", () => {
    const off = setScreenColorSource(() => [OVERLAY]);
    expect(storedPick(PICKED)).toBe(OVERLAY);
    off();
    expect(storedPick(PICKED)).toBe(PICKED);
  });
});

describe("one native colour input", () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  it("no raw <input type=\"color\"> outside NativeColorInput.jsx", () => {
    const code = (f) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    const bad = walk("src").filter((f) => /\.(jsx?|tsx?)$/.test(f) && !f.endsWith("NativeColorInput.jsx"))
      .filter((f) => /<input\b[^>]*\btype=\{?["']color["']/.test(code(f)) || /\.type\s*=\s*["']color["']/.test(code(f)));
    expect(bad).toEqual([]);
  });
  it("every colour picker goes through it", () => {
    for (const f of ["src/shared/ui/ColorField.jsx", "src/shared/markup/PropertyPanel.jsx",
      "src/workspaces/site-planner/components/ParcelStylePanel.jsx", "src/workspaces/doc-review/docEditor/DocEditor.jsx"]) {
      expect(fs.readFileSync(f, "utf8"), f).toMatch(/<NativeColorInput\b/);
    }
  });
});
