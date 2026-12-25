import { describe, it, expect, vi, afterEach } from "vitest";
import { opensKeyboardEl, dismissKeyboard } from "../src/shared/ui/dismissKeyboard.js";

const el = (tagName, extra = {}) => ({ tagName, blur: vi.fn(), ...extra });
const withCoarse = (coarse) => vi.stubGlobal("window", { matchMedia: () => ({ matches: coarse }) });
afterEach(() => vi.unstubAllGlobals());

describe("dismissKeyboard", () => {
  it("knows which elements open a keyboard", () => {
    expect(opensKeyboardEl(el("INPUT", { type: "search" }))).toBe(true);
    expect(opensKeyboardEl(el("INPUT", { type: "text" }))).toBe(true);
    expect(opensKeyboardEl(el("TEXTAREA"))).toBe(true);
    expect(opensKeyboardEl(el("INPUT", { type: "range" }))).toBe(false);
    expect(opensKeyboardEl(el("BUTTON"))).toBe(false);
    expect(opensKeyboardEl(null)).toBe(false);
  });
  it("blurs a focused text field on a touch device", () => {
    withCoarse(true);
    const f = el("INPUT", { type: "search" });
    expect(dismissKeyboard({ activeElement: f })).toBe(true);
    expect(f.blur).toHaveBeenCalledOnce();
  });
  it("never blurs with a mouse (keyboard-only desktop use keeps focus)", () => {
    withCoarse(false);
    const f = el("INPUT", { type: "search" });
    expect(dismissKeyboard({ activeElement: f })).toBe(false);
    expect(f.blur).not.toHaveBeenCalled();
  });
  it("leaves a focused slider or button alone on touch", () => {
    withCoarse(true);
    const s = el("INPUT", { type: "range" });
    expect(dismissKeyboard({ activeElement: s })).toBe(false);
    expect(s.blur).not.toHaveBeenCalled();
  });
});
