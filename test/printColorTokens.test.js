/* B2671412 — a road's boulevard median (and every token-coloured cross-section band) vanished from prints: the export clone
 * Live/print harness: ui-audit/verify-print-median-trailer-label.mjs (editable + flattened PDFs, light/dark, zoomed out).
 * carried `fill="var(--success-text)"`, which only resolves inside the live page. These pin the resolver and its wiring. */
// source-scan: pins that the export clone is resolved before anything reads it and that the band gate reads the sheet scale (wiring only; the behaviour is the resolver tests above and the harness).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolveVarsInValue, resolveCssVarsInTree } from "../src/workspaces/site-planner/lib/cssVarResolve.js";
import { BAND_FILL_TOKEN } from "../src/workspaces/site-planner/lib/roadCrossSection.js";
import { parseColor } from "../src/workspaces/site-planner/lib/pdfAnnotations.js";

const vars = { "--success-text": " #12722F", "--info-text": "#1D4ED8", "--alias": "var(--info-text)" };
const lookup = (n) => vars[n] || "";
const node = (attrs, children = []) => ({
  attrs: { ...attrs }, children,
  getAttribute(k) { return this.attrs[k] ?? null; },
  setAttribute(k, v) { this.attrs[k] = String(v); },
});

describe("resolveVarsInValue", () => {
  it("inlines a defined token", () => expect(resolveVarsInValue("var(--success-text)", lookup).value).toBe("#12722F"));
  it("uses the fallback for an undefined token", () => expect(resolveVarsInValue("var(--nope, #abc)", lookup).value).toBe("#abc"));
  it("handles a fallback that is a function colour", () => expect(resolveVarsInValue("var(--nope, rgb(1, 2, 3))", lookup).value).toBe("rgb(1, 2, 3)"));
  it("follows a token whose value is another token", () => expect(resolveVarsInValue("var(--alias)", lookup).value).toBe("#1D4ED8"));
  it("leaves an unresolvable token as it was and reports it", () => {
    const r = resolveVarsInValue("var(--nope)", lookup);
    expect(r.value).toBe("var(--nope)");
    expect(r.unresolved).toEqual(["--nope"]);
  });
  it("leaves a plain colour alone", () => expect(resolveVarsInValue("#fff", lookup).value).toBe("#fff"));
});

describe("resolveCssVarsInTree", () => {
  it("rewrites fill/stroke/style on every node, deep", () => {
    const leaf = node({ fill: "var(--success-text)", stroke: "var(--info-text)", style: "color: var(--success-text)" });
    const root = node({ fill: "none" }, [node({}, [leaf])]);
    const r = resolveCssVarsInTree(root, lookup);
    expect(leaf.attrs.fill).toBe("#12722F");
    expect(leaf.attrs.stroke).toBe("#1D4ED8");
    expect(leaf.attrs.style).toBe("color: #12722F");
    expect(r.changed).toBe(3);
    expect(r.unresolved).toEqual([]);
  });
  it("known-bad arm: the raw median token is NOT a colour the PDF writer can read, the resolved one is", () => {
    expect(parseColor(BAND_FILL_TOKEN.median)).toBeNull();
    const n = node({ fill: BAND_FILL_TOKEN.median });
    resolveCssVarsInTree(n, lookup);
    expect(parseColor(n.attrs.fill)).not.toBeNull();
  });
});

describe("wiring", () => {
  it("the export clone is resolved before anything reads it", () => {
    const src = readFileSync(new URL("../src/workspaces/site-planner/lib/exportSheet.js", import.meta.url), "utf8");
    const i = src.indexOf("resolveCssVarsInTree(clone, documentVarLookup())");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(src.indexOf("enforceMeasureValueOnSheet(clone)"));
  });
  it("the cross-section band gate reads the sheet's scale on an export pass", () => {
    const src = readFileSync(new URL("../src/workspaces/site-planner/components/elementRender.jsx", import.meta.url), "utf8");
    expect(src).toMatch(/const gatePpf = lfPpf \|\| ppf;/);
    expect(src).toMatch(/e\.band\.w \* gatePpf >= XSEC_BAND_FILL_MIN_PX/);
  });
});
