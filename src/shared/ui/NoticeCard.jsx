/* NoticeCard — THE look of every floating, app-level banner (owner pick "B: Panel card", 2026-11-30).
 *
 * Owner, rejecting the first redesign (2026-11-26): "you have white text next to white text … we can just do so
 * much better." Four directions were mocked over real planyr.io captures (artifact 9CHkR2p8WT7zoUSUdzoRLD); he
 * picked B, "the panel card": a card that looks like Planyr's own floating panels (Parcels, Imagery & Layers),
 * a small tinted square on the left that says what KIND of message it is, a bold title, a quieter detail line,
 * ONE solid accent button, and a ✕. No countdown bar ("that red bar at the bottom that doesn't go all the way").
 *
 * Position is NOT this component's job — FloatingNotice owns where a banner sits (bottom, centred on the map).
 * This owns only what a banner looks like, so the app has one banner dialect instead of nine.
 *
 * kind: "undo" | "notice" (neutral) | "warn" | "error" | "info". The kind sets the square's tint and default
 * icon; `icon` overrides the glyph ("trash", "undo", "warn", "error", "info", "lock", "offline", "tabs").
 * Hierarchy is weight + size + the token ladder, never faded text (key decision: theming). */
import { Button } from "./controls.jsx";
import { RADIUS } from "./radius.js";
import { FONT_SIZE, SPACE } from "./designTokens.js";

const TILE = {
  undo: ["var(--notice-tile)", "var(--text-secondary)"],
  notice: ["var(--notice-tile)", "var(--text-secondary)"],
  warn: ["var(--warn-bg)", "var(--warn-text)"],
  error: ["var(--danger-bg)", "var(--danger-text)"],
  info: ["var(--accent-model-soft)", "var(--accent-model-text)"],
};
const DEFAULT_ICON = { undo: "undo", notice: "info", warn: "warn", error: "error", info: "info" };

const PATHS = {
  trash: <><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 7v4M9.2 7v4" /></>,
  undo: <><path d="M5 3 2 6l3 3" /><path d="M2.5 6H10a3.5 3.5 0 0 1 0 7H7" /></>,
  warn: <><path d="M8 1.8 1.2 13.8h13.6Z" /><path d="M8 6.2v3.4M8 11.6v.1" /></>,
  error: <><circle cx="8" cy="8" r="6.3" /><path d="M8 4.6v4.2M8 11.2v.1" /></>,
  info: <><circle cx="8" cy="8" r="6.3" /><path d="M8 7.4v4M8 4.8v.1" /></>,
  lock: <><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
  offline: <><path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6.9 2.6 2.6 0 0 1 .2 5.1Z" /><path d="M2 2l12 12" /></>,
  tabs: <><rect x="2" y="4.5" width="9" height="9" rx="1.5" /><path d="M5 4.5V3.5A1.5 1.5 0 0 1 6.5 2h6A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H11" /></>,
};

// Pure: the tile colours and glyph for a kind (unit-tested; an unknown kind falls back to the neutral notice).
export function noticeLook(kind, icon) {
  const k = TILE[kind] ? kind : "notice";
  const glyph = icon && PATHS[icon] ? icon : DEFAULT_ICON[k];
  return { kind: k, tileBg: TILE[k][0], tileFg: TILE[k][1], glyph };
}

export function NoticeGlyph({ name }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{PATHS[name] || PATHS.info}</svg>
  );
}

const cardStyle = {
  display: "flex", alignItems: "center", gap: SPACE.lg, boxSizing: "border-box",
  background: "var(--surface-raised)", color: "var(--text-primary)",
  border: "1px solid var(--border-strong)", borderRadius: RADIUS.lg, boxShadow: "var(--notice-shadow)",
  padding: `${SPACE.sm + 3}px ${SPACE.md}px ${SPACE.sm + 3}px ${SPACE.sm + 3}px`,
  pointerEvents: "auto", maxWidth: "100%", textAlign: "left", fontFamily: "inherit", lineHeight: 1.3,
};
const xStyle = {
  flex: "none", width: 28, height: 28, display: "grid", placeItems: "center", cursor: "pointer",
  background: "transparent", color: "var(--text-tertiary)", border: "none", borderRadius: RADIUS.sm,
  fontFamily: "inherit", fontSize: FONT_SIZE.emphasis, fontWeight: 800, padding: 0, lineHeight: 1,
};

/** One banner. `title` is the bold line, `detail` the quieter one under it, `action` = { label, onClick, testId,
 *  title }, `onDismiss` adds the ✕ (its accessible name is `dismissLabel`). `children` render after the action button
 *  (for a banner that needs a second button). Extra props (role, data-testid, mouse handlers) go on the card. */
export default function NoticeCard({ kind = "notice", icon, title, detail, action, onDismiss, dismissLabel = "Dismiss", dismissTestId, style, children, role = "status", ...rest }) {
  const look = noticeLook(kind, icon);
  return (
    <div role={role} data-notice-kind={look.kind} style={{ ...cardStyle, ...style }} {...rest}>
      <span aria-hidden="true" style={{ flex: "none", width: 32, height: 32, borderRadius: RADIUS.md, display: "grid", placeItems: "center", background: look.tileBg, color: look.tileFg }}>
        <NoticeGlyph name={look.glyph} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <span data-notice-title="1" style={{ fontSize: FONT_SIZE.emphasis, fontWeight: 650, color: "var(--text-primary)", overflowWrap: "anywhere" }}>{title}</span>
        {detail ? <span data-toast-detail="1" style={{ fontSize: FONT_SIZE.control, fontWeight: 500, color: "var(--text-tertiary)", overflowWrap: "anywhere" }}>{detail}</span> : null}
      </span>
      {action ? (
        <Button type="button" data-testid={action.testId} title={action.title} onClick={action.onClick}
          style={{ flex: "none", whiteSpace: "nowrap", fontWeight: 700, boxShadow: "none" }}>{action.label}</Button>
      ) : null}
      {children}
      {onDismiss ? (
        <button type="button" aria-label={dismissLabel} title={dismissLabel} data-testid={dismissTestId} onClick={onDismiss} style={xStyle}>✕</button>
      ) : null}
    </div>
  );
}

/* HintPill — the small one-line guidance pill that floats over a surface ("Click lots to add or remove", "Use Ctrl +
 * scroll to zoom"). Owner 2026-12-16: the text sat off-centre in its pill. Cause: the text lived in an inline-flex span
 * inside a plain block, so the line box added descender space under it and the icon + text rode high. This is a flex
 * row (icon + text centred on the same line, text centred when it wraps), so every hint pill shares ONE centring.
 * Position is FloatingNotice's job (or the caller's `style` for an absolutely placed pill). */
export function HintPill({ icon = null, children, style, ...rest }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "center", gap: 6, boxSizing: "border-box",
      padding: "7px 12px", fontSize: FONT_SIZE.control, lineHeight: 1.3, textAlign: "center", ...style,
    }} {...rest}>
      {icon}
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}
