/* RatingSlider — THE one rating control in /food (NEW-2, 2026-10-11): a visit's Food, its Ambiance and
 * every dish's score. One readout pill, one Clear position (right of the readout), one tick row.
 *
 * ⛔ Still a NATIVE range input underneath (keyboard arrows move one step, screen readers get the role
 * and value for free, Playwright can .fill() it) — restyled in index.css (.food-rating-slider) so that:
 *  - the whole 48px row is the grab target while the visible track stays slim, and a press anywhere on it
 *    jumps the thumb there and drags on from that point;
 *  - the thumb travels exactly between inset(THUMB/2) ends, and the tick row uses the SAME inset, so each
 *    number is centred under the thumb's position for that value at every width (NEW-3);
 *  - no - / + buttons (owner: not needed).
 * The drag is driven by POINTER events on the wrapper (the native input is inert to the pointer, still the keyboard / screen-reader
 * / .fill() control): a touch commits nothing until it is known to be a sideways drag or a tap, so a vertical swipe scrolls the card
 * and can never clear or move the rating (lib/sliderGesture.js, 2026-12-05). A press on the thumb grabs it without jumping.
 * Scale: lib/ratingScale.js (1-10, step 0.25). Owner constraint #16. */
import { useRef, useState } from "react";
import { classifyTouch, grabOffset, valueForPointer } from "../lib/sliderGesture.js";
import { colorForRating, textColorForRating } from "../lib/ratingColor.js";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { chipBox } from "../lib/chipStyle.js";
import {
  RATING_MIN, RATING_MAX, RATING_STEP, RATING_TICKS, RATING_SLIDER_REST, THUMB_PX, ratingFraction,
} from "../lib/ratingScale.js";

export default function RatingSlider({
  value, onChange, label, isMobile = false,
  testIds = {}, // dish scoring keeps its own ids; the visit sliders use the defaults
}) {
  const ids = { root: "rating-slider-root", slider: "rating-slider", readout: "rating-slider-readout", clear: "rating-slider-clear", ...testIds };
  const active = value != null;
  const shown = active ? value : RATING_SLIDER_REST;
  const color = active ? (colorForRating(shown) || "var(--accent-food)") : "var(--border-default)";
  const rowPx = isMobile ? 52 : 44; // the whole row is the grab target (the thumb is centred in it by --rs-h)
  const g = useRef(null); // the gesture in flight: { id, touch, x, y, offset, locked, rect }
  const latest = useRef(value); latest.current = value;
  const [dragging, setDragging] = useState(false);
  const commit = (e, s) => {
    const v = valueForPointer(e.clientX, s.rect, s.offset);
    if (v === latest.current) return;
    if (latest.current != null && Math.floor(v) !== Math.floor(latest.current)) { try { navigator.vibrate?.(8); } catch { /* not everywhere */ } }
    latest.current = v; onChange(v);
  };
  const lock = (e, s) => { s.locked = true; setDragging(true); try { e.currentTarget.setPointerCapture(s.id); } catch { /* already gone */ } };
  const onPointerDown = (e) => {
    if (e.button > 0 || !e.isPrimary || e.target.closest?.("button")) return;
    const rect = e.currentTarget.querySelector("input").getBoundingClientRect();
    const s = { id: e.pointerId, touch: e.pointerType === "touch", x: e.clientX, y: e.clientY, offset: grabOffset(e.clientX, rect, latest.current), locked: false, rect };
    g.current = s;
    if (!s.touch) { lock(e, s); commit(e, s); } // a mouse / pen has no scroll to wait for
  };
  const onPointerMove = (e) => {
    const s = g.current; if (!s || e.pointerId !== s.id) return;
    if (s.locked) { commit(e, s); return; }
    const c = classifyTouch(e.clientX - s.x, e.clientY - s.y);
    if (c === "drag") { lock(e, s); commit(e, s); } else if (c === "scroll") g.current = null; // the card's gesture: nothing was committed
  };
  const onPointerUp = (e) => {
    const s = g.current; if (!s || e.pointerId !== s.id) return;
    if (!s.locked) commit(e, s); // a tap: rate where it landed
    g.current = null; setDragging(false);
  };
  const onPointerCancel = (e) => { const s = g.current; if (s && e.pointerId === s.id) { g.current = null; setDragging(false); } }; // keeps whatever a drag already set
  return (
    <div data-testid={ids.root} data-no-sheet-drag="">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", minHeight: 24 }}>
        <span
          aria-live="polite" data-testid={ids.readout} data-score-state={active ? "set" : "unset"} data-chip={active ? "" : undefined}
          style={{
            // NEW-3 (2026-10-23): the set readout is a chip — explicit height, text centred on both axes (lib/chipStyle.js).
            ...chipBox(active ? 20 : 14, active ? 8 : 0), fontSize: FONT_SIZE.emphasis, fontWeight: 700, verticalAlign: "baseline",
            color: active ? textColorForRating(shown) : "var(--text-tertiary)",
            background: active ? color : "transparent", borderRadius: 6,
          }}
        >
          {active ? `${shown} / ${RATING_MAX}` : "Not rated"}
        </span>
        {active && (
          <button type="button" onClick={() => onChange(null)} data-testid={ids.clear} style={{
            border: "none", background: "none", color: "var(--text-tertiary)", cursor: "pointer",
            font: "inherit", fontSize: FONT_SIZE.label, padding: "4px 0 4px 12px", textDecoration: "underline",
          }}>
            Clear
          </button>
        )}
      </div>
      <div className="food-rating-hit" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel} data-dragging={dragging ? "1" : "0"} style={{ position: "relative" }}>
      <input
        className="food-rating-slider" data-active={active ? "1" : "0"}
        type="range" min={RATING_MIN} max={RATING_MAX} step={RATING_STEP}
        value={shown} onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label} aria-valuetext={active ? `${shown} out of ${RATING_MAX}` : "not rated"}
        data-testid={ids.slider}
        style={{ "--rs-color": color, "--rs-frac": ratingFraction(shown), "--rs-thumb": `${THUMB_PX}px`, "--rs-h": `${rowPx}px`, height: rowPx }}
      />
      </div>
      <div aria-hidden="true" data-testid="rating-slider-ticks" style={{ position: "relative", height: 14, marginTop: -2 }}>
        {RATING_TICKS.map((t) => (
          <span key={t} data-tick={t} style={{
            position: "absolute", left: `calc(${THUMB_PX / 2}px + ${ratingFraction(t)} * (100% - ${THUMB_PX}px))`,
            transform: "translateX(-50%)", fontSize: FONT_SIZE.micro, lineHeight: "14px", color: "var(--text-tertiary)",
          }}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
