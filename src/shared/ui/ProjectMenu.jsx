/* ProjectMenu — THE project menu (owner decision 2026-12-14, option A: "make them one full menu
 * identical everywhere"). Rendered by BOTH doors — the Map's Sites list / marker right-click
 * (MapFinder.jsx) and the header's project switcher ⋯ / right-click in every other module
 * (ProjectBreadcrumb.jsx) — so the rows, their order, their words, their icons, the Deal dates popover
 * and the delete confirmation are one implementation. The row list itself is the pure
 * `projectMenuModel.js`; this file only draws it and routes a click to the door's `actions`.
 *
 * ⛔ Chrome code reaches this file ONLY through `React.lazy` (ProjectBreadcrumb.jsx): the breadcrumb is
 * on every route's boot chunk, and the menu is needed only after someone opens it.
 *
 * The door supplies what only it can do (each is one writer, never a copy):
 *   actions.setStatus(id, status)      actions.setDates(id, patch)
 *   actions.share(project, teamId)     → Promise (teamId null = make private)
 *   actions.togglePin(project)         actions.rename(project)
 *   actions.duplicate(project)         actions.remove(project, { notes })
 * and `can` names which rows exist here (Duplicate only where a real duplicate exists).
 *
 * Delete is ONE confirmation everywhere (the shared Dialog), worded by `deleteConfirmModel` (projectMenuModel.js):
 * a ticked list (Site plans locked on, Notes ticked) when the project has notes; `notes` is "delete" (bin them
 * with the project), "move-out" (unticked: file them under "Not in a project") or "leave" (none / unknown).
 */
import { useEffect, useRef, useState } from "react";
import ContextMenu from "./ContextMenu.jsx";
import { Button, Dialog } from "./controls.jsx";
import { RADIUS } from "./radius.js";
import { FONT_SIZE } from "./designTokens.js";
import { statusToken } from "./statusTokens.js";
import { MENU_LAYER_ATTR } from "./menuLayers.js";
import { STATUS_META } from "../../workspaces/site-planner/lib/siteStatus.js";
import DealDatesForm from "../../workspaces/site-planner/components/DealDatesForm.jsx";
import { useMyTeams } from "../../workspaces/site-planner/lib/useMyTeams.js";
import { buildProjectMenu, isProjectPinned, deleteConfirmModel } from "./projectMenuModel.js";
import { activeUid, DELETED_RETENTION_DAYS } from "../projects/projects.js";

/* ── icons (module scope; stroke/currentColor so each row owns its colour) ───────────────────────── */
const Svg = ({ children, size = 13, viewBox = "0 0 24 24", fill = "none", sw = 2 }) => (
  <svg width={size} height={size} viewBox={viewBox} fill={fill} stroke={fill === "none" ? "currentColor" : "none"}
    strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", display: "block" }}>{children}</svg>
);
const PencilIcon = () => <Svg><path d="M4 20h4L20 8l-4-4L4 16z" /><path d="M14.5 5.5L18.5 9.5" /></Svg>;
const DuplicateIcon = () => <Svg><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></Svg>;
const PinIcon = ({ filled }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", display: "block" }}>
    <path d="M12 17v5" /><path d="M9 10.5V4h6v6.5l2 3.5H7z" />
  </svg>
);
const TrashIcon = () => <Svg><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></Svg>;
const CalendarIcon = () => <Svg viewBox="0 0 16 16" sw={1.5}><rect x="2" y="3" width="12" height="11" rx="1.5" /><path d="M2 6.5h12M5 1.5v3M11 1.5v3" /></Svg>;
const ShareGlyph = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style={{ flex: "none", display: "block" }}>
    <circle cx="5.5" cy="6" r="2.4" /><circle cx="11" cy="6.6" r="1.9" />
    <path d="M1.6 13c0-2.1 1.7-3.4 3.9-3.4S9.4 10.9 9.4 13z" />
    <path d="M9.7 9.8c1.9.1 3.3 1.2 3.3 3.2h-2.2c0-1.2-.4-2.3-1.1-3.2z" />
  </svg>
);

const rowStyle = (extra) => ({
  display: "flex", alignItems: "center", gap: 9, width: "100%", textAlign: "left", padding: "7px 12px",
  border: "none", background: "transparent", color: "var(--text-primary)", cursor: "pointer",
  fontFamily: "inherit", fontSize: FONT_SIZE.control, fontWeight: 600, ...extra,
});
const slot = { width: 15, height: 15, flex: "none", display: "grid", placeItems: "center", lineHeight: 0 };
const hairline = { borderTop: "1px solid var(--border-default)", margin: "4px 0" };
const micro = { fontSize: FONT_SIZE.label, color: "var(--text-secondary)" };
const hoverOn = (e) => { if (!e.currentTarget.disabled) e.currentTarget.style.background = "var(--hover-ghost)"; };
const hoverOff = (e, bg = "transparent") => { e.currentTarget.style.background = bg; };

/* ── the delete confirmation — ONE, for every door ───────────────────────────────────────────────── */
function useNoteCensus(projectId, enabled) {
  const [census, setCensus] = useState(null); // { state, noteCount, pageCount } | null
  useEffect(() => {
    if (!enabled) { setCensus(null); return undefined; }
    let live = true;
    setCensus({ state: "loading" });
    (async () => {
      try {
        // A dynamic import for a hard reason: the notes storage tier must not ride a route that never uses it.
        const notes = await import("../../workspaces/notes/lib/notesProjectLink.js");
        const c = notes.projectNotes(activeUid(), projectId);
        if (live) setCensus(c.unknown ? { state: "failed" } : { state: "ready", ...c });
      } catch (_) { if (live) setCensus({ state: "failed" }); }
    })();
    return () => { live = false; };
  }, [projectId, enabled]);
  return census;
}

function DeleteConfirm({ project, onCancel, onDelete, z }) {
  const census = useNoteCensus(project.groupId || project.id, !project.unsaved);   // notes are filed by GROUP id
  const [keepNotes, setKeepNotes] = useState(false);
  const m = deleteConfirmModel({ name: project.name, unsaved: project.unsaved, census, keepNotes, days: DELETED_RETENTION_DAYS });
  const loading = !project.unsaved && (!census || census.state === "loading");
  /* ⛔ B1358128 — the delete confirmation is a layer ABOVE the header's project dropdown: marking the backdrop as a
   * menu layer is what keeps a press inside it from reading as "outside" and closing the dropdown (whose close clears
   * this menu's own target — the exact path that once turned Delete into a silent no-op). */
  return (
    <Dialog onClose={onCancel} label="Delete this project?" z={z} width="min(380px, 92vw)" padding={20} testId="project-delete-dialog"
      backdropProps={{ [MENU_LAYER_ATTR]: z }}>
      <div style={{ fontSize: FONT_SIZE.display, fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>Delete this project?</div>
      <div style={{ fontSize: FONT_SIZE.control, color: "var(--text-secondary)", lineHeight: 1.5, marginBottom: 16 }}>
        <div data-testid="project-delete-intro">{m.intro}</div>
        {m.rows.length ? (
          <div data-testid="project-delete-list" style={{ margin: "8px 0" }}>
            {m.rows.map((r) => (
              <label key={r.key} data-testid={`project-delete-row-${r.key}`} data-checked={r.checked ? "1" : "0"}
                {...(r.count != null ? { "data-note-count": r.count } : {})}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderTop: "1px solid var(--border-default)", color: "var(--text-primary)", cursor: r.locked ? "default" : "pointer" }}>
                <input type="checkbox" checked={r.checked} disabled={r.locked} data-testid={`project-delete-tick-${r.key}`}
                  title={r.locked ? "The project's plans always go with it" : undefined}
                  onChange={() => { if (r.key === "notes") setKeepNotes((k) => !k); }}
                  style={{ accentColor: "var(--danger-text)", margin: 0, width: 15, height: 15, flex: "none" }} />
                <span style={{ fontWeight: 600, flex: "0 0 84px" }}>{r.label}</span>
                <span style={{ color: "var(--text-secondary)" }}>{r.detail}</span>
              </label>
            ))}
          </div>
        ) : null}
        {m.footer ? <div data-testid="project-delete-footer">{m.footer}</div> : null}
        {m.notesUnknown ? (
          <div data-testid="project-delete-notes-unknown" style={{ marginTop: 8, color: "var(--warn-text)", fontWeight: 600 }}>
            Couldn’t check whether any notes are filed here, so any there are stay in Notes.
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <Button variant="secondary" autoFocus onClick={onCancel} data-testid="project-delete-cancel">Cancel</Button>
        <Button variant="danger" data-testid="project-delete-confirm" disabled={loading} onClick={() => onDelete(m.opts)}>{m.confirmLabel}</Button>
      </div>
    </Dialog>
  );
}

/* ── the menu ─────────────────────────────────────────────────────────────────────────────────────── */
export default function ProjectMenu({ x, y, zIndex = 4200, project, pinnedIds = [], can = {}, actions, onClose, testId = "project-manage-menu" }) {
  const [mode, setMode] = useState("menu");          // "menu" | "dates" | "delete"
  const [busy, setBusy] = useState(false); // false, or the share row that was clicked
  const [dates, setDates] = useState(project);       // live copy of the three date fields while the popover is open
  const { myUid, myTeams, teamsStatus } = useMyTeams();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const done = () => closeRef.current?.();

  const owned = !project.ownerId || project.ownerId === myUid;
  const menu = buildProjectMenu({
    name: project.name,
    status: project.status,
    teamId: project.teamId,
    owned,
    teams: myTeams,
    teamsStatus,
    pinned: isProjectPinned(pinnedIds, project),
    can,
  });
  const teamName = (id) => (myTeams.find((t) => t.id === id) || {}).name || "a team";

  const act = (fn) => { done(); fn(); };

  if (mode === "delete") {
    return (
      <DeleteConfirm project={project} z={zIndex + 200} onCancel={done}
        onDelete={(opts) => { done(); actions.remove(project, opts); }} />
    );
  }
  if (mode === "dates") {
    return (
      <ContextMenu key="dates" x={x} y={y} onClose={done} width={220} zIndex={zIndex} ariaLabel="Deal dates" testId="project-dates-popover"
        panelStyle={{ background: "var(--surface-raised)", border: "1px solid var(--border-default)", borderRadius: RADIUS.lg, boxShadow: "0 14px 40px rgba(0,0,0,0.28)", padding: "4px 0 8px" }}>
        <DealDatesForm site={dates} onChange={(patch) => { actions.setDates(project.id, patch); setDates((d) => ({ ...d, ...patch })); }} />
      </ContextMenu>
    );
  }

  const renderRow = (r, i) => {
    switch (r.kind) {
      case "status": {
        const t = statusToken(r.key);
        return (
          <button key={`s-${r.key}`} role="menuitemradio" aria-checked={r.current} data-testid={`project-status-${r.key}`}
            onClick={() => act(() => actions.setStatus(project.id, r.key))}
            onMouseEnter={hoverOn} onMouseLeave={(e) => hoverOff(e, r.current ? "var(--surface-selected)" : "transparent")}
            style={rowStyle({ background: r.current ? "var(--surface-selected)" : "transparent", fontWeight: r.current ? 700 : 500, textDecoration: t.struck ? "line-through" : "none" })}>
            <span style={{ ...slot, borderRadius: RADIUS.pill, border: `1.5px solid ${t.color}`, background: t.hollow ? "var(--surface-raised)" : t.color, color: t.hollow ? t.color : "var(--on-accent)", fontSize: FONT_SIZE.micro, lineHeight: 1 }}>{t.glyph}</span>
            <span style={{ flex: 1 }}>{STATUS_META[r.key]?.label || r.key}</span>
            {r.current && <span style={{ color: "var(--accent)", fontWeight: 800 }}>✓</span>}
          </button>
        );
      }
      case "dates":
        return (
          <button key="dates" role="menuitem" data-testid="project-dates" title="Set this deal's feasibility, LOI and closing dates"
            onClick={(e) => { e.stopPropagation(); setDates(project); setMode("dates"); }}
            onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle()}>
            <span style={slot}><CalendarIcon /></span><span style={{ flex: 1 }}>Deal dates</span>
          </button>
        );
      case "note":
        return <div key={`n-${i}`} data-testid={r.testId} role={r.testId === "project-share-failed" ? "alert" : undefined} style={{ ...micro, padding: "6px 12px" }}>{r.text}</div>;
      case "shareState":
        return (
          <div key="share-state">
            {/* THE MENU STATES ITS CURRENT STATE BEFORE IT OFFERS AN ACTION (owner: "options still pop up to
                share it, so it makes it seem like it hasn't been"). */}
            <div style={{ ...micro, fontSize: FONT_SIZE.label, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "4px 12px 2px" }}>{r.shared ? "Sharing" : "Share with team"}</div>
            <div data-testid="project-share-state" style={{ display: "flex", alignItems: "center", gap: 7, padding: "1px 12px 5px", fontSize: FONT_SIZE.control, color: r.shared ? "var(--accent)" : "var(--text-secondary)", fontWeight: r.shared ? 700 : 500 }}>
              {r.shared && <ShareGlyph size={12} />}
              <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.shared ? `Shared with ${teamName(r.teamId)}` : "Private — only you can see this"}</span>
            </div>
          </div>
        );
      case "shareScope":
        // WHAT gets shared, stated before the click: site plans only; Notes/Library/Review/Schedule have no team column.
        return <div key="share-scope" style={{ ...micro, padding: "0 12px 6px", lineHeight: 1.35 }}>Shares this project's site plans (the drawings) — Notes, Library, Review and Schedule stay private.</div>;
      case "team":
        return (
          <button key={`t-${r.id}`} role="menuitemcheckbox" aria-checked={r.on} disabled={busy} data-testid={`project-share-team-${r.id}`}
            title={r.on ? `Stop sharing with ${r.name}` : `Share this project with ${r.name}`}
            onClick={() => { setBusy(r.id); Promise.resolve(actions.share(project, r.on ? null : r.id, { teamName: r.name })).finally(() => { setBusy(false); done(); }); }}
            onMouseEnter={hoverOn} onMouseLeave={(e) => hoverOff(e, r.on ? "var(--surface-selected)" : "transparent")}
            style={rowStyle({ background: r.on ? "var(--surface-selected)" : "transparent", fontWeight: r.on ? 700 : 500, ...(busy ? { cursor: "progress", opacity: busy === r.id ? 1 : 0.55 } : null) })}>
            <span style={{ ...slot, color: "var(--accent)" }}><ShareGlyph /></span>
            <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
            {busy === r.id ? <span style={{ fontSize: FONT_SIZE.label, color: "var(--text-secondary)" }}>Saving…</span> : r.on && <span style={{ color: "var(--accent)", fontWeight: 800 }}>✓</span>}
          </button>
        );
      case "makePrivate":
        return (
          <button key="make-private" role="menuitem" disabled={busy} data-testid="project-make-private" title="Pull this project back to private — teammates lose access"
            onClick={() => { setBusy("private"); Promise.resolve(actions.share(project, null)).finally(() => { setBusy(false); done(); }); }}
            onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle({ color: "var(--text-secondary)", fontWeight: 600, ...(busy ? { cursor: "progress" } : null) })}>
            <span style={{ width: 15, flex: "none" }} /><span style={{ flex: 1 }}>{busy === "private" ? "Making private…" : "Make private"}</span>
          </button>
        );
      case "pin":
        return (
          <button key="pin" role="menuitem" data-testid="project-pin"
            title={r.pinned ? "Remove this project from the top of the list" : "Pin this project to the top of the list"}
            onClick={() => act(() => actions.togglePin(project))} onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle()}>
            <span style={slot}><PinIcon filled={r.pinned} /></span><span style={{ flex: 1 }}>{r.label}</span>
          </button>
        );
      case "rename":
        return (
          <button key="rename" role="menuitem" data-testid="project-rename" title="Rename this project"
            onClick={() => act(() => actions.rename(project))} onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle()}>
            <span style={slot}><PencilIcon /></span><span style={{ flex: 1 }}>{r.label}</span>
          </button>
        );
      case "duplicate":
        return (
          <button key="duplicate" role="menuitem" data-testid="project-duplicate" title="Make a copy of this project's schedule"
            onClick={() => act(() => actions.duplicate(project))} onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle()}>
            <span style={slot}><DuplicateIcon /></span><span style={{ flex: 1 }}>{r.label}</span>
          </button>
        );
      case "delete":
        return (
          <button key="delete" role="menuitem" data-testid="project-delete" title="Delete this project and all its plans"
            onClick={() => setMode("delete")} onMouseEnter={hoverOn} onMouseLeave={hoverOff} style={rowStyle({ color: "var(--danger-text)" })}>
            <span style={slot}><TrashIcon /></span><span style={{ flex: 1 }}>{r.label}</span>
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <ContextMenu x={x} y={y} onClose={done} width={200} zIndex={zIndex} className="" role="menu" ariaLabel="Project actions" testId={testId}
      panelStyle={{ background: "var(--surface-raised)", border: "1px solid var(--border-default)", borderRadius: RADIUS.lg, boxShadow: "0 14px 40px rgba(0,0,0,0.28)", padding: "4px 0" }}>
      <>
        <div data-testid="project-menu-title" style={{ ...micro, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "6px 12px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{menu.title}</div>
        {menu.sections.map((s, si) => (
          <div key={s.id} data-menu-section={s.id}>
            {si > 0 && <div style={hairline} />}
            {s.rows.map(renderRow)}
          </div>
        ))}
      </>
    </ContextMenu>
  );
}
