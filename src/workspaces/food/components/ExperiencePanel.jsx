/* ExperiencePanel — the PHOTO CARD for an experience on the Food map (owner 2027-01-01, option C with his change: "for the photo
 * card at the bottom, it should maybe be like a bigger photo that takes up the whole phone screen, like width-wise. So not all
 * vertically, because I don't want it to like become too massive, but where I can like scroll through the photos").
 *
 * WHAT HE SEES. On a phone the card is the bottom sheet: ONE wide landscape picture, edge to edge, of moderate height, with the
 * name under it. The map stays visible above.
 *   · swipe the picture sideways      = this place's OTHER pictures (dots and "2 / 4" say where he is, each with its caption + credit)
 *   · the ‹ › beside the name         = the previous / next PLACE (nearest first from the one he opened; the map follows)
 *   · pull the card up                = the rest: status, best time, cost, what there is to do, his notes, Edit, Add photos
 *   · pull it down, or ✕              = put it away
 * Two different things move two different ways on purpose, so a sideways swipe never jumps to another place by surprise.
 * Sideways the phone docks it on the right (SideDock, constraint #17); on a computer it is the same right-hand rail the
 * restaurant card uses, with arrows on the picture because a mouse cannot swipe.
 *
 * THE SIDEWAYS SWIPE INSIDE THE SHEET. BottomSheet's content is vertical-only and puts back any sideways scroll of ITS box. The
 * picture strip is its own scroll container (`overflow-x`, `touch-action: pan-x`), so the browser pans it natively; a vertical
 * pull that starts on the picture still belongs to the sheet (the strip allows no vertical pan of its own).
 *
 * One form (`ExperienceForm`) adds and edits. No dialog boxes: Delete is a two-step button in the form. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import BottomSheet, { FORM_OPEN_CSS } from "./BottomSheet.jsx";
import SideDock from "./SideDock.jsx";
import CloseX from "./CloseX.jsx";
import SectionLabel from "./SectionLabel.jsx";
import { useLandscapePhone } from "../lib/phoneLayout.js";
import { FOOD_TYPE, COLUMN_X, GROUP_STEP, ITEM_STEP } from "../lib/foodType.js";
import { directionsUrl } from "../lib/directions.js";
import { escapeBelongsToSearch } from "../lib/searchEscape.js";
import { noAutofill } from "../lib/noAutofill.js";
import {
  KINDS, STATUSES, kindOf, statusOf, subline, factsLine, photoHeight, photoIndexAt, photoLine, thingsToText, cleanFields,
} from "../lib/experiences.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { publishSideDockWidth } from "../../../shared/ui/bottomSheetTracker.js";
import { dismissKeyboard, useCoarsePointer } from "../../../shared/ui/coarsePointer.js";
import { Button, SegmentedControl, FloatingToolbar, FloatingToolButton, FloatingToolLabel } from "../../../shared/ui/controls.jsx";

const MOBILE_BREAKPOINT = "(max-width: 760px)"; // the same breakpoint VisitPanel and FoodMap use for "phone"
const ACCENT = "var(--accent-experience)";
const ON_ACCENT = "var(--on-accent-experience)";
const INPUT_FONT_PX = 16; // design-exempt: iOS Safari's focus-zoom threshold — below 16 px the page zooms on every field tap
// The strip hides its scrollbar (the dots say where he is); WebKit needs the pseudo-element, the rest take scrollbar-width.
const STRIP_CSS = `[data-exp-strip]{scrollbar-width:none}[data-exp-strip]::-webkit-scrollbar{display:none}`;

function useIsMobile() {
  const [mobile, setMobile] = useState(() => { try { return window.matchMedia(MOBILE_BREAKPOINT).matches; } catch (_) { return false; } });
  useEffect(() => {
    let mq;
    try { mq = window.matchMedia(MOBILE_BREAKPOINT); } catch (_) { return undefined; }
    const on = () => setMobile(mq.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => (mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on));
  }, []);
  return mobile;
}

function fieldStyle() {
  return {
    width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: RADIUS.md,
    border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)",
    font: "inherit", fontSize: INPUT_FONT_PX, fontWeight: 400, lineHeight: 1.35, minHeight: 44, minWidth: 0, maxWidth: "100%", display: "block",
  };
}

export function KindGlyph({ kind, size = 16, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true" focusable="false" style={{ flex: "none", display: "block" }}>
      <path d={kindOf(kind).path} />
    </svg>
  );
}

/* The square that stands for an experience wherever a row needs one (search results, the List view, the card): the pin's own
 * look. `status` idea = outlined, anything else = filled. */
export function KindBadge({ kind, status = "idea", size = 22 }) {
  const filled = status !== "idea";
  return (
    <span aria-hidden="true" data-exp-badge="" style={{
      flex: "none", width: size, height: size, boxSizing: "border-box", borderRadius: RADIUS.sm, display: "inline-flex", alignItems: "center", justifyContent: "center",
      background: filled ? ACCENT : "var(--surface-raised)", border: `1.5px solid ${ACCENT}`, color: filled ? ON_ACCENT : "var(--accent-experience-text)",
    }}>
      <KindGlyph kind={kind} size={Math.round(size * 0.64)} />
    </span>
  );
}

/* ── The picture strip ─────────────────────────────────────────────────────────────────────────────────────────── */
function PhotoStrip({ exp, photos, urls, onAddPhotos, busy }) {
  const boxRef = useRef(null);
  const stripRef = useRef(null);
  const fileRef = useRef(null);
  const coarse = useCoarsePointer();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const vh = typeof window !== "undefined" ? (window.visualViewport?.height || window.innerHeight) : 0;
  const height = width ? photoHeight(width, vh) : 200;
  const count = photos.length;
  const at = Math.min(index, Math.max(0, count - 1));
  const go = useCallback((i) => {
    const el = stripRef.current;
    if (!el || !count) return;
    const next = Math.max(0, Math.min(count - 1, i));
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    setIndex(next);
  }, [count]);
  // A different place: back to its first picture.
  useEffect(() => { setIndex(0); if (stripRef.current) stripRef.current.scrollLeft = 0; }, [exp?.id]);
  // Desktop: ← / → step through the pictures when no field has the keyboard.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      go(at + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, at]);
  const pick = () => fileRef.current?.click();
  const fileInput = onAddPhotos ? (
    <input
      ref={fileRef} type="file" accept="image/*" multiple hidden data-testid="food-exp-photo-input"
      onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ""; if (files.length) onAddPhotos(files); }}
    />
  ) : null;

  if (!count) {
    return (
      <div ref={boxRef} data-testid="food-exp-photo-empty" style={{
        height: Math.min(height, 150), display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8,
        background: "var(--surface-page)", borderTop: "1px solid var(--border-default)", borderBottom: "1px solid var(--border-default)", color: "var(--text-secondary)",
      }}>
        {fileInput}
        <KindGlyph kind={exp?.kind} size={28} color="var(--accent-experience-text)" />
        {onAddPhotos
          ? <Button variant="ghost" onClick={pick} disabled={busy} data-testid="food-exp-add-first-photo" style={{ minHeight: 36 }}>{busy ? "Adding…" : "Add photos"}</Button>
          : <span style={{ ...FOOD_TYPE.caption }}>No photos yet</span>}
      </div>
    );
  }
  const current = photos[at];
  const line = photoLine(current);
  return (
    <div ref={boxRef} data-testid="food-exp-photos" data-photo-index={at} data-photo-count={count} style={{ position: "relative", height, background: "var(--surface-page)", overflow: "hidden" }}>
      <style>{STRIP_CSS}</style>
      {fileInput}
      <div
        ref={stripRef} data-exp-strip="" data-testid="food-exp-strip"
        onScroll={(e) => setIndex(photoIndexAt(e.currentTarget.scrollLeft, e.currentTarget.clientWidth, count))}
        style={{
          display: "flex", height: "100%", overflowX: "auto", overflowY: "hidden", scrollSnapType: "x mandatory", overscrollBehaviorX: "contain",
          touchAction: "pan-x", WebkitOverflowScrolling: "touch",
        }}
      >
        {photos.map((p, i) => (
          <div key={p.id} data-testid="food-exp-slide" style={{ flex: "0 0 100%", height: "100%", scrollSnapAlign: "start", scrollSnapStop: "always" }}>
            {urls[p.storage_path]
              ? <img src={urls[p.storage_path]} alt={p.caption || exp?.name || ""} draggable={false} loading={i > 1 ? "lazy" : undefined} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", userSelect: "none" }} />
              : <div role="status" aria-label="Loading photo" style={{ width: "100%", height: "100%" }} />}
          </div>
        ))}
      </div>
      {/* Over the picture: fixed dark chrome (it has to read over any photograph), the same skin the crop tool's floating bar uses. */}
      {count > 1 && (
        <FloatingToolbar style={{ position: "absolute", top: 8, right: 8, padding: 2, pointerEvents: "none" }}>
          <FloatingToolLabel data-testid="food-exp-photo-count" style={{ fontVariantNumeric: "tabular-nums" }}>{at + 1} / {count}</FloatingToolLabel>
        </FloatingToolbar>
      )}
      {count > 1 && !coarse && (
        <>
          <FloatingToolbar style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", padding: 2, visibility: at > 0 ? undefined : "hidden" }}>
            <FloatingToolButton aria-label="Previous photo" title="Previous photo" data-testid="food-exp-photo-prev" onClick={() => go(at - 1)}>‹</FloatingToolButton>
          </FloatingToolbar>
          <FloatingToolbar style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", padding: 2, visibility: at < count - 1 ? undefined : "hidden" }}>
            <FloatingToolButton aria-label="Next photo" title="Next photo" data-testid="food-exp-photo-next" onClick={() => go(at + 1)}>›</FloatingToolButton>
          </FloatingToolbar>
        </>
      )}
      {(line || count > 1) && (
        <div style={{
          position: "absolute", left: 0, right: 0, bottom: 0, padding: "22px 12px 8px", pointerEvents: "none",
          background: "linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.72))", color: "#FFFFFF", // design-exempt: caption over a photograph — fixed light-on-dark, no theme token applies
          display: "flex", alignItems: "flex-end", gap: 10,
        }}>
          <span data-testid="food-exp-photo-line" style={{ flex: 1, minWidth: 0, ...FOOD_TYPE.caption, lineHeight: 1.3 }}>{line}</span>
          {count > 1 && (
            <span aria-hidden="true" data-testid="food-exp-dots" style={{ flex: "none", display: "flex", gap: 5, paddingBottom: 4 }}>
              {photos.map((p, i) => (
                <span key={p.id} style={{ width: 6, height: 6, borderRadius: RADIUS.pill, background: "#FFFFFF", opacity: i === at ? 1 : 0.45 }} /> // design-exempt: position dots over a photograph
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/* ── The header under the picture: name, ‹ › for the next place, ✕ ─────────────────────────────────────────────── */
function StepButton({ label, testId, onClick, children }) {
  return (
    <button type="button" aria-label={label} title={label} data-testid={testId} onClick={onClick} style={{
      flex: "none", width: 40, height: 44, margin: "-10px 0", padding: 0, border: "none", background: "none", color: "var(--text-secondary)", cursor: "pointer",
      display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, lineHeight: 1, // design-exempt: a bare chevron glyph, no label beside it
    }}><span aria-hidden="true">{children}</span></button>
  );
}

function CardHeader({ exp, onClose, onStep, canStep }) {
  const facts = factsLine(exp);
  return (
    <div data-sheet-grab="" style={{ padding: `${GROUP_STEP - 4}px ${COLUMN_X}px 0` }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
        <div data-testid="food-exp-title" style={{ flex: 1, minWidth: 0, ...FOOD_TYPE.title, color: "var(--text-primary)", overflowWrap: "anywhere" }}>{exp.name}</div>
        {canStep && <StepButton label="Previous place" testId="food-exp-prev-place" onClick={() => onStep(-1)}>‹</StepButton>}
        {canStep && <StepButton label="Next place" testId="food-exp-next-place" onClick={() => onStep(1)}>›</StepButton>}
        <CloseX onClick={onClose} label="Close" testId="food-exp-close" style={{ margin: "-10px -8px -10px 0" }} />
      </div>
      <div data-testid="food-exp-subline" style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 6, ...FOOD_TYPE.body, color: "var(--text-secondary)" }}>
        <KindBadge kind={exp.kind} status={exp.status} size={18} />
        <span style={{ minWidth: 0 }}>{subline(exp)}{exp.status !== "idea" ? ` · ${statusOf(exp.status).long}` : ""}</span>
      </div>
      {facts && <div data-testid="food-exp-facts" style={{ marginTop: 2, ...FOOD_TYPE.body, color: "var(--text-primary)", fontWeight: 600 }}>{facts}</div>}
    </div>
  );
}

function Para({ children, testId }) {
  return <p data-testid={testId} style={{ margin: 0, padding: `0 ${COLUMN_X}px`, ...FOOD_TYPE.body, lineHeight: 1.5, color: "var(--text-primary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</p>;
}

/* ── Add / edit: ONE form ──────────────────────────────────────────────────────────────────────────────────────── */
function Labeled({ label, children }) {
  return (
    <label style={{ display: "block", ...FOOD_TYPE.label }}>
      <span style={{ display: "block", marginBottom: ITEM_STEP }}>{label}</span>
      {children}
    </label>
  );
}

function PhotoRow({ photo, url, first, onUpdate, onDelete, onMakeFirst }) {
  const [caption, setCaption] = useState(photo.caption || "");
  const [credit, setCredit] = useState(photo.credit || "");
  const commit = (key, value) => { if ((photo[key] || "") !== value.trim()) onUpdate(photo, { [key]: value.trim() || null }); };
  return (
    <div data-testid="food-exp-photo-row" data-edit-card="" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <div style={{ flex: "none", width: 84, height: 56, borderRadius: RADIUS.sm, overflow: "hidden", background: "var(--surface-page)", border: "1px solid var(--border-default)" }}>
        {url && <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
        <input value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={() => commit("caption", caption)} placeholder="Caption" aria-label="Photo caption" {...noAutofill("photo-caption")} style={fieldStyle()} />
        <input value={credit} onChange={(e) => setCredit(e.target.value)} onBlur={() => commit("credit", credit)} placeholder="Who took it (credit)" aria-label="Photo credit" {...noAutofill("photo-credit")} style={fieldStyle()} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!first && <Button variant="ghost" size="sm" onClick={() => onMakeFirst(photo)} data-testid="food-exp-photo-first" style={{ minHeight: 32 }}>Make first</Button>}
          <Button variant="ghost" size="sm" onClick={() => onDelete(photo)} data-testid="food-exp-photo-remove" style={{ minHeight: 32 }}>Remove photo</Button>
        </div>
      </div>
    </div>
  );
}

function ExperienceForm({ initial, isNew, pending, onSubmit, onCancel, onDelete, onMove, photos, urls, onUpdatePhoto, onDeletePhoto, onMakeFirstPhoto, onAddPhotos, photoBusy }) {
  const [f, setF] = useState(() => ({
    name: initial?.name || "", kind: initial?.kind || "hike", status: initial?.status || "idea", region: initial?.region || "",
    best_time: initial?.best_time || "", cost_note: initial?.cost_note || "", summary: initial?.summary || "",
    things: thingsToText(initial?.things_to_do), details: initial?.details || "", notes: initial?.notes || "",
  }));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState(null);
  const fileRef = useRef(null);
  const set = (key) => (e) => { setF((s) => ({ ...s, [key]: e.target.value })); setProblem(null); };
  const save = () => {
    if (!f.name.trim()) { setProblem("Give it a name first."); return; }
    dismissKeyboard();
    onSubmit(cleanFields({ ...f, things_to_do: f.things }));
  };
  return (
    <div data-sheet-form="" data-testid="food-exp-form" style={{ padding: `${GROUP_STEP}px ${COLUMN_X}px ${GROUP_STEP}px`, display: "grid", gap: GROUP_STEP - 4 }}>
      <div data-edit-card="">
        <Labeled label="Name">
          <input
            value={f.name} onChange={set("name")} autoFocus={isNew} placeholder="What is it? (a trail, a trip, a ride)" data-testid="food-exp-name"
            {...noAutofill("exp-label")} enterKeyHint="done" autoCapitalize="words" style={{ ...fieldStyle(), fontWeight: 700 }}
          />
        </Labeled>
      </div>
      <div>
        <div style={{ ...FOOD_TYPE.label, marginBottom: ITEM_STEP }}>What kind</div>
        <div role="group" aria-label="What kind" data-testid="food-exp-kinds" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {KINDS.map((k) => {
            const on = f.kind === k.key;
            return (
              <button key={k.key} type="button" aria-pressed={on} data-testid={`food-exp-kind-${k.key}`} onClick={() => setF((s) => ({ ...s, kind: k.key }))} style={{
                display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 10px", borderRadius: RADIUS.md, cursor: "pointer", font: "inherit", ...FOOD_TYPE.body, fontWeight: 600,
                border: `1px solid ${on ? ACCENT : "var(--border-default)"}`, background: on ? ACCENT : "var(--surface-raised)", color: on ? ON_ACCENT : "var(--text-primary)",
              }}>
                <KindGlyph kind={k.key} size={16} />{k.label}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <div style={{ ...FOOD_TYPE.label, marginBottom: ITEM_STEP }}>Where it stands</div>
        <SegmentedControl
          aria-label="Where it stands" accent={ACCENT} onAccent={ON_ACCENT} value={f.status} onChange={(v) => setF((s) => ({ ...s, status: v }))}
          options={STATUSES.map((s) => ({ key: s.key, label: s.label, testid: `food-exp-form-status-${s.key}` }))}
          style={{ display: "flex", width: "100%", height: 40 }} segmentStyle={{ flex: 1 }}
        />
      </div>
      <div data-edit-card=""><Labeled label="Where (state, park, area)"><input value={f.region} onChange={set("region")} placeholder="e.g. Utah" {...noAutofill("exp-area")} style={fieldStyle()} /></Labeled></div>
      <div data-edit-card=""><Labeled label="Best time to go"><input value={f.best_time} onChange={set("best_time")} placeholder="e.g. late April" {...noAutofill("exp-when")} style={fieldStyle()} /></Labeled></div>
      <div data-edit-card=""><Labeled label="Cost"><input value={f.cost_note} onChange={set("cost_note")} placeholder="e.g. About $2,400 for two" {...noAutofill("exp-cost")} style={fieldStyle()} /></Labeled></div>
      <div data-edit-card=""><Labeled label="What it is"><textarea value={f.summary} onChange={set("summary")} rows={2} placeholder="A line about the place" {...noAutofill("exp-summary")} style={{ ...fieldStyle(), resize: "vertical" }} /></Labeled></div>
      <div data-edit-card=""><Labeled label="Things to do (one per line)"><textarea value={f.things} onChange={set("things")} rows={4} placeholder={"Canyon Overlook: 1 mi\nE-bike the canyon road"} {...noAutofill("exp-things")} style={{ ...fieldStyle(), resize: "vertical" }} /></Labeled></div>
      <div data-edit-card=""><Labeled label="Good to know"><textarea value={f.details} onChange={set("details")} rows={3} {...noAutofill("exp-details")} style={{ ...fieldStyle(), resize: "vertical" }} /></Labeled></div>
      <div data-edit-card=""><Labeled label="My notes"><textarea value={f.notes} onChange={set("notes")} rows={3} placeholder="What you think of it" {...noAutofill("exp-notes")} style={{ ...fieldStyle(), resize: "vertical" }} /></Labeled></div>

      {!isNew && (
        <div>
          <div style={{ ...FOOD_TYPE.label, marginBottom: ITEM_STEP }}>Photos</div>
          <div style={{ display: "grid", gap: 12 }}>
            {photos.map((p, i) => (
              <PhotoRow key={p.id} photo={p} url={urls[p.storage_path]} first={i === 0} onUpdate={onUpdatePhoto} onDelete={onDeletePhoto} onMakeFirst={onMakeFirstPhoto} />
            ))}
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ""; if (files.length) onAddPhotos(files); }} />
            <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={photoBusy} data-testid="food-exp-form-add-photos" style={{ minHeight: 40, justifySelf: "start" }}>{photoBusy ? "Adding…" : "Add photos"}</Button>
          </div>
        </div>
      )}
      {isNew && <div style={{ ...FOOD_TYPE.caption, color: "var(--text-secondary)" }}>Save it first, then add photos.</div>}

      {problem && <div role="alert" style={{ ...FOOD_TYPE.caption, color: "var(--danger-text)" }}>{problem}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Button accent={ACCENT} onAccent={ON_ACCENT} onClick={save} disabled={pending} data-testid="food-exp-save" style={{ minHeight: 44, padding: "0 18px" }}>{pending ? "Saving…" : isNew ? "Save experience" : "Save changes"}</Button>
        <Button variant="ghost" onClick={() => { dismissKeyboard(); onCancel(); }} data-testid="food-exp-cancel" style={{ minHeight: 44 }}>Cancel</Button>
        {!isNew && onMove && <Button variant="ghost" onClick={onMove} data-testid="food-exp-move" style={{ minHeight: 44 }}>Move the pin</Button>}
      </div>
      {!isNew && onDelete && (
        <div style={{ borderTop: "1px solid var(--border-default)", paddingTop: GROUP_STEP - 4 }}>
          {confirmDelete ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Button variant="danger" onClick={onDelete} data-testid="food-exp-delete-confirm" style={{ minHeight: 44 }}>Yes, delete it and its photos</Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)} style={{ minHeight: 44 }}>Keep it</Button>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)} data-testid="food-exp-delete" style={{ minHeight: 44 }}>Delete this experience</Button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── The panel ─────────────────────────────────────────────────────────────────────────────────────────────────── */
export default function ExperiencePanel({
  exp, isNew = false, photos = [], urls = {}, onClose, onStep, canStep = false,
  onCreate, onUpdate, onDelete, onSetStatus, onMove,
  onAddPhotos, onUpdatePhoto, onDeletePhoto, onMakeFirstPhoto, photoBusy = false,
  pending = false, error = null, notice = null, kindSwitch = null,
  onSheetHeightChange, onSideWidthChange, tucked = false, tripControl = null, tripControlInPeek = false,
}) {
  const narrowPhone = useIsMobile();
  const landscape = useLandscapePhone();
  const isMobile = narrowPhone && !landscape;
  const [editing, setEditing] = useState(false);
  const peekRef = useRef(null);
  const [peekHeight, setPeekHeight] = useState(260);
  const railRef = useRef(null);
  const onDesktopRail = !landscape && !isMobile;
  useEffect(() => {
    const el = railRef.current;
    if (!onDesktopRail || !el) return undefined;
    const report = () => publishSideDockWidth(Math.round(el.getBoundingClientRect().width));
    report();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(report) : null;
    ro?.observe(el);
    window.addEventListener("resize", report);
    return () => { ro?.disconnect(); window.removeEventListener("resize", report); publishSideDockWidth(0); };
  }, [onDesktopRail]);

  // Escape: leaves the form first, otherwise puts the card away, exactly like the ✕.
  useEffect(() => {
    const onKey = (e) => { if (e.key !== "Escape" || escapeBelongsToSearch(e.target)) return; if (editing && !isNew) setEditing(false); else onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, editing, isNew]);

  // The sheet's lowest stop is exactly the picture + the name block. Re-measured after every render (the same number is a no-op).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (peekRef.current) setPeekHeight(peekRef.current.offsetHeight + GROUP_STEP); });

  const submitEdit = useCallback(async (fields) => { const ok = await onUpdate(exp.id, fields); if (ok) setEditing(false); }, [onUpdate, exp?.id]);
  const mapsUrl = exp ? directionsUrl(exp.lat, exp.lon) : null;
  const things = useMemo(() => (Array.isArray(exp?.things_to_do) ? exp.things_to_do : []), [exp?.things_to_do]);
  const alert = error ? (
    <div role="alert" data-testid="food-exp-error" style={{ margin: `${GROUP_STEP - 4}px ${COLUMN_X}px 0`, padding: "8px 10px", borderRadius: RADIUS.md, background: "var(--danger-bg, rgba(220,38,38,0.1))", color: "var(--danger-text, var(--danger))", ...FOOD_TYPE.caption }}>{error}</div>
  ) : null;

  let body;
  if (isNew) {
    body = (
      <div ref={peekRef} data-testid="food-experience-panel" data-exp-new="">
        <div data-sheet-grab="" style={{ padding: `4px ${COLUMN_X}px 0`, display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0, ...FOOD_TYPE.title, color: "var(--text-primary)" }}>New pin</div>
          <CloseX onClick={onClose} label="Close" testId="food-exp-close" style={{ margin: "-10px -8px -10px 0" }} />
        </div>
        {kindSwitch && <div style={{ padding: `${GROUP_STEP - 4}px ${COLUMN_X}px 0` }}>{kindSwitch}</div>}
        {alert}
        {onCreate
          ? <ExperienceForm isNew pending={pending} onSubmit={onCreate} onCancel={onClose} photos={[]} urls={{}} />
          : <Para>Sign in to save an experience.</Para>}
      </div>
    );
  } else {
    body = (
      <div data-testid="food-experience-panel" data-exp-id={exp.id}>
        <div ref={peekRef}>
          <PhotoStrip exp={exp} photos={photos} urls={urls} onAddPhotos={onAddPhotos} busy={photoBusy} />
          <CardHeader exp={exp} onClose={onClose} onStep={onStep} canStep={canStep && !editing} />
          {/* While a plan is open the add / hide buttons must be reachable without pulling the card up; with none open
              the offer to start one waits in the body so the resting card stays small (constraint #92: not massive). */}
          {!editing && tripControlInPeek && tripControl}
        </div>
        {notice && <div role="status" data-testid="food-exp-notice" style={{ margin: `${GROUP_STEP - 4}px ${COLUMN_X}px 0`, ...FOOD_TYPE.caption, fontWeight: 700, color: "var(--success-text)" }}>{notice}</div>}
        {alert}
        {editing ? (
          <ExperienceForm
            initial={exp} pending={pending} onSubmit={submitEdit} onCancel={() => setEditing(false)}
            onDelete={onDelete ? () => onDelete(exp.id) : undefined} onMove={onMove ? () => onMove(exp.id) : undefined}
            photos={photos} urls={urls} onUpdatePhoto={onUpdatePhoto} onDeletePhoto={onDeletePhoto} onMakeFirstPhoto={onMakeFirstPhoto} onAddPhotos={onAddPhotos} photoBusy={photoBusy}
          />
        ) : (
          <div style={{ paddingBottom: GROUP_STEP + 4, display: "grid", gap: GROUP_STEP - 2, marginTop: GROUP_STEP }}>
            {!tripControlInPeek && tripControl}
            {onSetStatus && (
              <div style={{ padding: `0 ${COLUMN_X}px` }}>
                <SegmentedControl
                  aria-label="Where it stands" data-testid="food-exp-status" accent={ACCENT} onAccent={ON_ACCENT} value={exp.status} onChange={(v) => onSetStatus(exp.id, v)}
                  options={STATUSES.map((s) => ({ key: s.key, label: s.label, title: s.long, testid: `food-exp-status-${s.key}` }))}
                  style={{ display: "flex", width: "100%", height: 40 }} segmentStyle={{ flex: 1 }}
                />
                {exp.status === "pass" && <div style={{ marginTop: 6, ...FOOD_TYPE.caption, color: "var(--text-secondary)" }}>Passed places leave the map. They stay in the List view.</div>}
              </div>
            )}
            {exp.summary && <Para testId="food-exp-summary">{exp.summary}</Para>}
            {things.length > 0 && (
              <div>
                <SectionLabel>Things to do</SectionLabel>
                <ul data-testid="food-exp-things" style={{ margin: 0, padding: `0 ${COLUMN_X}px 0 ${COLUMN_X + 18}px`, ...FOOD_TYPE.body, lineHeight: 1.5, color: "var(--text-primary)" }}>
                  {things.map((t, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{t}</li>)}
                </ul>
              </div>
            )}
            {exp.details && <div><SectionLabel>Good to know</SectionLabel><Para>{exp.details}</Para></div>}
            {exp.notes && <div><SectionLabel>My notes</SectionLabel><Para testId="food-exp-notes">{exp.notes}</Para></div>}
            <div style={{ padding: `0 ${COLUMN_X}px`, display: "flex", gap: 8, flexWrap: "wrap" }}>
              {onUpdate && <Button variant="ghost" onClick={() => setEditing(true)} data-testid="food-exp-edit" style={{ minHeight: 40 }}>Edit</Button>}
              {onAddPhotos && photos.length > 0 && <AddPhotosButton onAddPhotos={onAddPhotos} busy={photoBusy} />}
              {mapsUrl && <a href={mapsUrl} target="_blank" rel="noopener noreferrer" data-testid="food-exp-directions" style={{ display: "inline-flex", alignItems: "center", minHeight: 40, padding: "0 12px", ...FOOD_TYPE.body, fontWeight: 600, color: "var(--text-primary)", textDecoration: "none", border: "1px solid var(--border-default)", borderRadius: RADIUS.md }}>Directions</a>}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (landscape) return <SideDock tucked={tucked} onWidthChange={onSideWidthChange}>{body}</SideDock>;
  if (isMobile) {
    return (
      <BottomSheet open onDismiss={onClose} initialSnap={isNew ? "half" : "peek"} peekHeight={peekHeight} onHeightChange={onSheetHeightChange} tucked={tucked}>
        {body}
      </BottomSheet>
    );
  }
  return (
    <div ref={railRef} data-testid="food-visit-panel" data-food-panel="" style={{
      position: "absolute", top: 0, right: 0, bottom: 0, width: 340, maxWidth: "90vw", // the same rail as the restaurant card (FoodMap's PANEL_WIDTH)
      background: "var(--surface-raised)", borderLeft: "1px solid var(--border-default)",
      boxShadow: "-8px 0 24px rgba(0,0,0,0.18)", zIndex: 600, display: "flex", flexDirection: "column", overflowY: "auto", // design-exempt: the same panel-edge shadow as VisitPanel's rail (no shadow token exists)
    }}>
      <style>{FORM_OPEN_CSS}</style>
      {isNew ? <div style={{ paddingTop: GROUP_STEP - 4 }}>{body}</div> : body}
    </div>
  );
}

function AddPhotosButton({ onAddPhotos, busy }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ""; if (files.length) onAddPhotos(files); }} />
      <Button variant="ghost" onClick={() => ref.current?.click()} disabled={busy} data-testid="food-exp-add-photos" style={{ minHeight: 40 }}>{busy ? "Adding…" : "Add photos"}</Button>
    </>
  );
}
