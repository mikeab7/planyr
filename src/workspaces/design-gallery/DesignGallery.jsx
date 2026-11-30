/* The `/design` gallery (NEW-4, docs/DESIGN.md) — every shared primitive, in every state, both
 * themes, side by side. Dev-facing only: NOT in the WORKSPACES registry (no header tab), reached
 * only by typing `#/design` (mirrors the `#/admin` pattern in src/app/route.js / Shell.jsx) and
 * lazy-loaded so it costs nothing on the shipped bundle until someone visits it.
 *
 * Point of the page: before drawing a new control, look here first (docs/DESIGN.md's hard rule
 * (b) — a new control is never invented at the call site). Each specimen is labeled with the
 * exact token/scale name it consumes, so a mismatch against what's actually in radius.js /
 * designTokens.js is visible at a glance, not just asserted in prose.
 *
 * The light/dark toggle here is LOCAL to this page (a `data-theme` wrapper around the gallery
 * content) — it does not touch the app's real ThemeProvider/localStorage, so visiting this page
 * can never change what the rest of the app renders in.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { Button, ToggleChip, SegmentedControl, RangeFields, RangeRow, Switch, IconButton, Field, Section, MenuItem, menuPanelStyle, CONTROL_RADIUS, PAD, FONT } from "../../shared/ui/controls.jsx";
import { RADIUS } from "../../shared/ui/radius.js";
import { MODULE_ACCENT } from "../../shared/ui/moduleAccent.js";
import { NO_AUTOFILL } from "../../shared/ui/noAutofill.js";
import NoticeCard from "../../shared/ui/NoticeCard.jsx";

/* ⛔ Deliberately NOT `import { STATUS_TOKENS } from "../../shared/ui/statusTokens.js"`, and NOT
 * `import { SPACE, FONT_SIZE, CONTROL_H } from "../../shared/ui/designTokens.js"` — this page is a
 * lazy route, and importing either module here made Rollup hoist it into a NEW shared chunk pulled
 * onto the Site route's plain load (bundle.siteRouteAllowlist went red: an unexpected
 * "statusTokens" chunk, then a "designTokens" one once that was fixed). Both modules previously had
 * exactly one consumer inside the Site route's eager graph, so they were inlined directly; adding
 * this lazy route as a SECOND consumer is what triggers Rollup to split them out. `radius.js` and
 * `moduleAccent.js` below are NOT mirrored — they're already shared by multiple eager consumers
 * (AppHeader.jsx et al.) and merged into an already-allowed chunk, so a second lazy consumer costs
 * nothing extra; measure before mirroring, don't mirror everything by reflex. Same trap as Notes
 * importing controls.jsx (see test/notesModule.test.js's header) — these are display-only preview
 * values, mirrored literally, with a guard (test/designGallery.test.js) asserting they can't
 * silently drift from the real files. */
const FONT_SIZE = { micro: 10, label: 10.5, control: 12, emphasis: 13, display: 14 }; // design-exempt: literal mirror of designTokens.js, guarded by test/designGallery.test.js
const SPACE = { xxs: 2, xs: 4, sm: 6, md: 8, lg: 10, xl: 12, xxl: 16 }; // design-exempt: literal mirror of designTokens.js, guarded by test/designGallery.test.js
const CONTROL_H = { sm: 22, md: 26, lg: 30, touch: 44 }; // design-exempt: literal mirror of designTokens.js, guarded by test/designGallery.test.js

const STATUS_PREVIEW = {
  pursuit:  { color: "#D85A30", glyph: "", dim: false }, // design-exempt: literal mirror of statusTokens.js, guarded by test/designGallery.test.js
  active:   { color: "#378ADD", glyph: "", dim: false }, // design-exempt: literal mirror of statusTokens.js, guarded by test/designGallery.test.js
  onhold:   { color: "#BA7517", glyph: "‖", dim: false }, // design-exempt: literal mirror of statusTokens.js, guarded by test/designGallery.test.js
  complete: { color: "#888780", glyph: "✓", dim: true }, // design-exempt: literal mirror of statusTokens.js, guarded by test/designGallery.test.js
  dead:     { color: "#888780", glyph: "✕", dim: true }, // design-exempt: literal mirror of statusTokens.js, guarded by test/designGallery.test.js
};

const MODULE_TEXT_TOKEN = {
  "site-planner": "--accent-site-text", "scheduler": "--accent-schedule-text", "doc-review": "--accent-review-text",
  "library": "--accent-library-text", "notes": "--accent-notes-text", "model": "--accent-model-text",
};
const MODULE_ON_ACCENT = {
  "site-planner": "--on-accent-site", "scheduler": "--on-accent-schedule", "doc-review": "--on-accent-review",
  "library": "--on-accent-library", "notes": "--on-accent-notes", "model": "--on-accent-model",
};

function Specimen({ label, tokens, children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 40 }}>{children}</div>
      <div style={{ fontSize: 10.5, color: "var(--text-tertiary)", lineHeight: 1.3, maxWidth: 180 }}>
        <div style={{ fontWeight: 600, color: "var(--text-secondary)" }}>{label}</div>
        {tokens && <code style={{ fontSize: 10 }}>{tokens}</code>}
      </div>
    </div>
  );
}

function Row({ title, children }) {
  return (
    <div style={{ marginBottom: 28 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: 12 }}>
        {title}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 22 }}>{children}</div>
    </div>
  );
}

function ScaleTable({ title, entries }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: "var(--text-primary)" }}>{title}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {entries.map(([name, value]) => (
          <div key={name} style={{
            display: "flex", alignItems: "center", gap: 6, padding: "4px 9px", borderRadius: CONTROL_RADIUS.control,
            border: "1px solid var(--border-default)", background: "var(--surface-raised)", fontSize: 11.5,
          }}>
            <code style={{ color: "var(--accent-site-text)" }}>{name}</code>
            <span style={{ color: "var(--text-secondary)" }}>{String(value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GalleryBody() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "32px 28px 80px" }}>
      <h1 style={{ fontSize: FONT_SIZE.display, fontWeight: 700, marginBottom: 4, color: "var(--text-primary)" }}>Design gallery</h1>
      <p style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)", marginBottom: 28, maxWidth: 640 }}>
        Every shared primitive from <code>src/shared/ui/controls.jsx</code>, in every state, in this
        theme. See <code>docs/DESIGN.md</code> for the full contract. Look here before writing a new
        control — if none of these fit, extend the primitive set, don't fork a local style.
      </p>

      <ScaleTable title="RADIUS (src/shared/ui/radius.js)" entries={Object.entries(RADIUS)} />
      <ScaleTable title="CONTROL_RADIUS (src/shared/ui/controls.jsx)" entries={Object.entries(CONTROL_RADIUS)} />
      <ScaleTable title="FONT_SIZE (src/shared/ui/designTokens.js)" entries={Object.entries(FONT_SIZE)} />
      <ScaleTable title="SPACE (src/shared/ui/designTokens.js)" entries={Object.entries(SPACE)} />
      <ScaleTable title="CONTROL_H (src/shared/ui/designTokens.js)" entries={Object.entries(CONTROL_H)} />

      <Row title="Button — variant × size × state">
        {["primary", "ghost", "danger"].flatMap((variant) => ["sm", "md", "lg"].map((size) => (
          <Specimen key={`${variant}-${size}`} label={`${variant} / ${size}`} tokens={`CONTROL_RADIUS.control, PAD.${size}, FONT.${size === "sm" ? "sm" : "md"}`}>
            <Button variant={variant} size={size}>Label</Button>
          </Specimen>
        )))}
        <Specimen label="ghost / active (pressed toggle)" tokens="active=true"><Button variant="ghost" active>Active</Button></Specimen>
        <Specimen label="primary / disabled" tokens="disabled=true"><Button disabled>Disabled</Button></Specimen>
        <Specimen label="danger / active" tokens="variant=danger active"><Button variant="danger" active>Danger active</Button></Specimen>
        <Specimen label="focus-visible (Tab to me)" tokens="the shared global focus ring"><Button>Tab here</Button></Specimen>
      </Row>

      <Row title="SegmentedControl — pick one of N">
        <Specimen label="two segments" tokens="CONTROL_RADIUS.control shell + nestedIn(md, 2) segments · SIZE.md height">
          <SegmentedControl options={[{ key: "a", label: "Map" }, { key: "b", label: "List" }]} value="a" onChange={() => {}} />
        </Specimen>
        <Specimen label="module accent" tokens="accent / onAccent pair">
          <SegmentedControl options={[{ key: "a", label: "Site Plan" }, { key: "b", label: "Hybrid" }]} value="b" onChange={() => {}} accent="var(--accent-food)" onAccent="var(--on-accent-food)" />
        </Specimen>
      </Row>
      <Row title="ToggleChip — active × rest">
        <Specimen label="rest" tokens="CONTROL_RADIUS.pill"><ToggleChip>Off</ToggleChip></Specimen>
        <Specimen label="active" tokens="accent fill"><ToggleChip active>On</ToggleChip></Specimen>
        <Specimen label="disabled (arrow cursor, never pointer)" tokens="cursor convention"><ToggleChip disabled>Off</ToggleChip></Specimen>
      </Row>

      <Row title="RangeFields — a Min–Max pair (either end may be blank)">
        <Specimen label="range" tokens="CONTROL_RADIUS.control · SIZE.sm height · FONT.md">
          <div style={{ width: 220 }}><RangeFields label="Size" min="100000" max="250000" unit="SF" onChange={() => {}} /></div>
        </Specimen>
        <Specimen label="at least (single)" tokens="min box + unit">
          <div style={{ width: 220 }}><RangeFields label="Power" single min="2000" unit="A" onChange={() => {}} /></div>
        </Specimen>
      </Row>

      <Row title="RangeRow — one line: label, Min, to, Max (Records filter panel)">
        <Specimen label="blank and active" tokens="fixed label column · accent border when a box has a value">
          <div style={{ width: 300 }}>
            <RangeRow label="Size SF" min="100000" max="" onChange={() => {}} />
            <RangeRow label="Year built" min="" max="" grouped={false} minPlaceholder="From" maxPlaceholder="To" onChange={() => {}} />
          </div>
        </Specimen>
      </Row>

      <Row title="Switch — applies the moment it flips">
        <Specimen label="off" tokens="--hover-ghost, --text-secondary"><Switch aria-label="Off specimen" /></Specimen>
        <Specimen label="on" tokens="--accent, --on-accent"><Switch checked aria-label="On specimen" /></Specimen>
      </Row>
      <Row title="IconButton — active × rest × size">
        <Specimen label="rest, 30px (default)" tokens="CONTROL_RADIUS.control"><IconButton>★</IconButton></Specimen>
        <Specimen label="active, 30px" tokens="accent fill"><IconButton active>★</IconButton></Specimen>
        <Specimen label="rest, 22px (size=22)" tokens="CONTROL_H.sm-scale"><IconButton size={22}>★</IconButton></Specimen>
        <Specimen label="disabled (arrow cursor, never pointer)" tokens="cursor convention"><IconButton disabled aria-label="Disabled specimen">★</IconButton></Specimen>
      </Row>

      <Row title="Field — label + control row">
        <Specimen label="Field" tokens="label 12px / --text-secondary">
          <div style={{ width: 220 }}><Field label="Setback (ft)"><input {...NO_AUTOFILL} style={{ width: 60 }} defaultValue="25" /></Field></div>
        </Specimen>
      </Row>

      <Row title="Section — collapsible group">
        <Specimen label={`Section (${collapsed ? "collapsed" : "open"} — click to toggle)`} tokens="CONTROL_RADIUS.panel">
          <div style={{ width: 260 }}>
            <Section title="Assumptions & method" collapsed={collapsed} accent="var(--accent)">
              <div style={{ fontSize: 12, cursor: "pointer" }} onClick={() => setCollapsed((c) => !c)}>Body content goes here.</div>
            </Section>
          </div>
        </Specimen>
      </Row>

      <Row title="MenuItem — inside menuPanelStyle">
        <Specimen label="Menu panel (CONTROL_RADIUS.panel) + items (CONTROL_RADIUS.control)" tokens="menuPanelStyle, MenuItem">
          <div style={{ ...menuPanelStyle, width: 200 }}>
            <MenuItem>Open…</MenuItem>
            <MenuItem active>Active row</MenuItem>
            <MenuItem>Duplicate</MenuItem>
          </div>
        </Specimen>
      </Row>

      <Row title="NoticeCard — every floating banner (src/shared/ui/NoticeCard.jsx), one per kind">
        <div data-testid="gallery-notices" style={{ display: "grid", gap: 10, justifyItems: "start" }}>
          <NoticeCard kind="undo" icon="trash" title="Deleted 3 parcels" detail="Parcel 1, Parcel 2, Parcel 3" action={{ label: "Undo all 3", onClick: () => {} }} onDismiss={() => {}} />
          <NoticeCard kind="undo" icon="trash" title="Deleted Parcel 2" action={{ label: "Undo", onClick: () => {} }} onDismiss={() => {}} />
          <NoticeCard kind="warn" icon="lock" title="You were signed out. Sign in to continue." action={{ label: "Sign in", onClick: () => {} }} onDismiss={() => {}} />
          <NoticeCard kind="error" title="This didn't save" detail="Building 2 may not have fully synced to the cloud earlier. It's saved on this device — please check it and try again if anything looks off online." action={{ label: "Retry", onClick: () => {} }} onDismiss={() => {}} dismissLabel="I've dealt with it" />
          <NoticeCard kind="info" icon="offline" title="Your changes are on this computer only" detail="The cloud is unreachable — they'll sync the next time you make a change or close this tab." onDismiss={() => {}} />
          <NoticeCard kind="notice" title="Someone else moved Building 1 while you were away." onDismiss={() => {}} />
        </div>
      </Row>
      <Row title="Status tokens (src/shared/ui/statusTokens.js) — deal stage, never a module accent">
        {Object.entries(STATUS_PREVIEW).map(([key, t]) => (
          <Specimen key={key} label={key} tokens={`color ${t.color}${t.glyph ? `, glyph "${t.glyph}"` : ""}`}>
            <div aria-hidden style={{
              width: 22, height: 22, borderRadius: CONTROL_RADIUS.pill, background: t.color, color: "#fff", // design-exempt: white glyph on a status dot, matching statusTokens.js's own map-pin convention
              display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700, opacity: t.dim ? 0.7 : 1,
            }}>{t.glyph}</div>
          </Specimen>
        ))}
      </Row>

      <Row title="Module accents (src/shared/ui/moduleAccent.js) — which workspace, never a status">
        {Object.entries(MODULE_ACCENT).map(([key, hex]) => (
          <Specimen key={key} label={key} tokens={`fill=${hex} · text var(${MODULE_TEXT_TOKEN[key]})`}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
              <Button style={{ background: hex, borderColor: hex, color: `var(${MODULE_ON_ACCENT[key]})` }}>Fill</Button>
              <span style={{ color: `var(${MODULE_TEXT_TOKEN[key]})`, fontSize: 12, fontWeight: 700 }}>Text</span>
            </div>
          </Specimen>
        ))}
      </Row>
    </div>
  );
}

export default function DesignGallery({ onExit }) {
  const [mode, setMode] = useState("light");
  // PORTAL TO document.body — same reason AnchoredMenu does (see its own header): an ancestor
  // between here and <body> traps interior z-index no matter how high you set it (measured: even
  // 999999 rendered UNDER the real Site Planner's map/header, nested plainly inside Shell's own
  // `position:absolute; inset:0; zIndex:1` wrapper). Escaping to body, `position:fixed`, is the
  // proven fix this codebase already uses for exactly this failure mode.
  return createPortal(
    <div style={{ position: "fixed", inset: 0, overflow: "auto", background: "var(--surface-page)", zIndex: 999999 }} data-theme={mode} data-testid="design-gallery">
      <div style={{
        position: "sticky", top: 0, zIndex: 1, display: "flex", alignItems: "center", gap: 10,
        padding: "10px 16px", background: "var(--chrome-bg-elev)", borderBottom: "1px solid var(--chrome-divider)",
      }}>
        <strong style={{ fontSize: 13, color: "var(--chrome-text)" }}>Design gallery</strong>
        <span style={{ fontSize: 11, color: "var(--chrome-muted)" }}>(dev-only — docs/DESIGN.md)</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          <ToggleChip active={mode === "light"} onClick={() => setMode("light")}>Light</ToggleChip>
          <ToggleChip active={mode === "dark"} onClick={() => setMode("dark")}>Dark</ToggleChip>
          {onExit && <Button variant="ghost" size="sm" onClick={onExit}>Exit</Button>}
        </div>
      </div>
      <GalleryBody />
    </div>,
    document.body,
  );
}
