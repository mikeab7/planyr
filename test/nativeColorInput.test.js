/* The OS colour picker's numbers on a wide-colour Mac (Michael, 2026-12-17: a fill colour-matched to the architect's
 * overlay "doesn't match correctly"). Chrome on macOS passes the colour panel's colour as the DISPLAY's numbers
 * (device RGB, Display P3 on every recent Mac screen) and the page paints them as sRGB. `nativeColor.js` translates
 * both ways on exactly that pairing; `NativeColorInput.jsx` is the only native colour input. */
// source-scan: "only one native colour input in src/" is a whole-tree property no unit can run; the behaviour itself is e2e native-color-p3.
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  srgbToP3Hex, p3ToSrgbHex, nativePickerIsP3, toNative, fromNative, __setNativeP3ForTest,
} from "../src/shared/ui/nativeColor.js";

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const near = (a, b, tol = 1) => rgb(a).every((v, i) => Math.abs(v - rgb(b)[i]) <= tol);

describe("sRGB ↔ Display P3", () => {
  it("the owner's case: the overlay green written in P3 numbers is what the Mac panel handed back", () => {
    // Overlay pixel measured on his screenshot: sRGB 125,149,94. The panel returned 131,148,98.
    expect(srgbToP3Hex("#7d955e")).toBe("#829464"); // 130,148,100: within 2 of what he got
    // and reading his picked value back as P3 lands within a couple of units of the overlay (was 6 off in red)
    const back = rgb(p3ToSrgbHex("#839462"));
    expect(Math.abs(back[0] - 125)).toBeLessThanOrEqual(2);
    expect(Math.abs(back[2] - 94)).toBeLessThanOrEqual(2);
  });
  it("greys, black and white are untouched", () => {
    for (const h of ["#000000", "#ffffff", "#808080", "#3a3a3a"]) {
      expect(srgbToP3Hex(h)).toBe(h);
      expect(p3ToSrgbHex(h)).toBe(h);
    }
  });
  it("round-trips everyday (not fully saturated) colours within two units", () => {
    // 8-bit P3 numbers cannot hold every sRGB colour exactly near a fully saturated edge (that is why
    // NativeColorInput maps an UNCHANGED value back to the stored colour rather than through the maths).
    for (let r = 34; r < 230; r += 17) for (let g = 34; g < 230; g += 17) for (let b = 34; b < 230; b += 17) {
      const h = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
      expect(near(p3ToSrgbHex(srgbToP3Hex(h)), h, 2), h).toBe(true);
    }
  });
  it("an out-of-sRGB P3 colour clips instead of wrapping", () => {
    expect(p3ToSrgbHex("#ff0000")).toBe("#ff0000");
    expect(p3ToSrgbHex("#00ff00")).toBe("#00ff00");
  });
  it("leaves anything that is not a 6-digit hex alone", () => {
    expect(srgbToP3Hex("red")).toBe("red");
    expect(p3ToSrgbHex("")).toBe("");
  });
});

describe("which browsers hand over P3 numbers", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  it("Chrome / Edge on a Mac with a P3 screen: yes", () => {
    expect(nativePickerIsP3({ userAgent: mac, p3: true })).toBe(true);
    expect(nativePickerIsP3({ brands: [{ brand: "Microsoft Edge" }], platform: "macOS", p3: true })).toBe(true);
  });
  it("same Mac on a plain (sRGB) screen: no", () => expect(nativePickerIsP3({ userAgent: mac, p3: false })).toBe(false));
  it("Safari / Firefox on a Mac: no (they colour-match the panel themselves)", () => {
    expect(nativePickerIsP3({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", p3: true })).toBe(false);
    expect(nativePickerIsP3({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0", p3: true })).toBe(false);
  });
  it("Windows Chrome and an iPad asking for the desktop site: no", () => {
    expect(nativePickerIsP3({ userAgent: mac.replace("Macintosh; Intel Mac OS X 10_15_7", "Windows NT 10.0; Win64; x64"), p3: true })).toBe(false);
    expect(nativePickerIsP3({ userAgent: mac, maxTouchPoints: 5, p3: true })).toBe(false);
  });
});

describe("toNative / fromNative", () => {
  afterEach(() => __setNativeP3ForTest(null));
  it("identity where the browser does not need it", () => {
    __setNativeP3ForTest(false);
    expect(toNative("#7d955e")).toBe("#7d955e");
    expect(fromNative("#839462")).toBe("#839462");
  });
  it("translates both ways where it does", () => {
    __setNativeP3ForTest(true);
    expect(toNative("#7d955e")).toBe("#829464");
    expect(fromNative("#829464")).toBe("#7d955e");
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
  it("every colour picker that used one now goes through it", () => {
    for (const f of ["src/shared/ui/ColorField.jsx", "src/shared/markup/PropertyPanel.jsx",
      "src/workspaces/site-planner/components/ParcelStylePanel.jsx", "src/workspaces/doc-review/docEditor/DocEditor.jsx"]) {
      expect(fs.readFileSync(f, "utf8"), f).toMatch(/<NativeColorInput\b/);
    }
  });
  it("the chip paints the stored colour, not the panel numbers", () => {
    expect(fs.readFileSync("src/index.css", "utf8")).toMatch(/\[data-native-color\]::-webkit-color-swatch \{ background-color: var\(--native-swatch\) !important; \}/);
    expect(fs.readFileSync("src/shared/ui/NativeColorInput.jsx", "utf8")).toMatch(/"--native-swatch": shown/);
  });
});
