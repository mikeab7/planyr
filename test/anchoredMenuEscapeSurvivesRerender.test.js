/* QA 2026-12-14 (review-library) — Escape never closed the Reviews menu in Review. The bubble-phase
 * Escape listener listed `onClose` in its effect deps; every consumer passes an inline arrow and Review's
 * own Escape handling re-renders the host, so the listener was torn down and re-added BEFORE the event
 * reached `window` (a listener removed mid-dispatch is skipped). Guard: the Escape effect must read
 * `onCloseRef`, never a bare `onClose` dependency. Source-level, like anchoredMenuScrimDismiss.test.js. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// source-scan: a portal + effect-driven component with no lightweight mount path in this suite (see anchoredMenuScrimDismiss.test.js); live proof is the Review Escape check.
const src = readFileSync("src/shared/ui/AnchoredMenu.jsx", "utf8");

describe("AnchoredMenu Escape listener", () => {
  it("calls onCloseRef.current and does not depend on a bare onClose", () => {
    const i = src.indexOf('e.key === "Escape") onCloseRef.current?.()');
    expect(i).toBeGreaterThan(0);
    const tail = src.slice(i, i + 400);
    // anchorRef (a ref object) joined the deps on 2026-12-15 for the focus-return; onClose must still never be one.
    expect(tail).toMatch(/\}, \[open, swallowOutsidePress(, anchorRef)?\]\);/);
    expect(tail).not.toMatch(/\[open, swallowOutsidePress[^\]]*onClose/);
  });
});
