/* MapNoteFiles — the attachments part of the map-note card. Owner pick 2026-12-18 ("ship a", the
 * second round of mockups): ONE "+ Attach ▾" link opens a small menu with File ("Kept with the note")
 * and Map ("Laid on the ground at its spot"); everything attached shares one list under an
 * "Attached · N" heading. A file row: type tag, name that opens it, size, ⋯ (Open / Download /
 * Remove). A map row: map icon, name that shows it on the map, an eye (show / hide on the map), ⋯
 * (Show on map / Hide on map / Remove from note). With nothing attached it is just the + Attach
 * link, so a plain text note looks as it did. Constraint #75.
 *
 * Presentational: the LIST is the editor's draft (MapNoteEditor owns it, so Save / Cancel keep their
 * meaning); this component only raises intents. Removing asks once on the row's own line (never a
 * relabel in place, the editor's Delete rule), and a removed file shows an Undo line until Save.
 * Opening goes through a click handler that the editor wires to a short-lived link.
 */
import React, { useRef, useState } from "react";
import { Button, MenuItem, menuPanelStyle } from "../../ui/controls.jsx";
import ContextMenu from "../../ui/ContextMenu.jsx";
import { RADIUS } from "../../ui/radius.js";
import { FONT_SIZE, SPACE } from "../../ui/designTokens.js";
import { NOTE_FILE_ACCEPT, NOTE_FILE_NAME_MAX, noteFileTag, formatFileSize, isNoteMap } from "../lib/mapNotes.js";

const ROW = {
  display: "flex", alignItems: "center", gap: SPACE.md,
  padding: `${SPACE.sm}px ${SPACE.md}px`, minHeight: 36,
  border: "1px solid var(--border-hairline)", borderRadius: RADIUS.sm, background: "var(--surface-field)",
};
const TAG = {
  flex: "none", fontSize: FONT_SIZE.micro, fontWeight: 700, letterSpacing: "0.04em",
  padding: `${SPACE.xxs}px ${SPACE.xs}px`, borderRadius: RADIUS.sm,
  border: "1px solid var(--border-default)", color: "var(--accent-notes-text)", background: "var(--surface-raised)",
};
const LINKISH = {
  background: "none", border: "none", padding: 0, margin: 0, font: "inherit", cursor: "pointer", textAlign: "left",
};

function PaperclipIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

function MapIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      <path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z" /><path d="M8 2v16M16 6v16" />
    </svg>
  );
}
function EyeIcon({ off = false }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  );
}

/**
 * props:
 *  files          the draft list (normalized entries: files and maps)
 *  uploading      [{ tmpId, name }] still on their way up
 *  removed        { entry } | null — the last item removed this session (for Undo)
 *  disabled       the card is busy (saving / deleting)
 *  onPick(list)   the person picked or dropped files
 *  onOpen(entry, { download })
 *  onRemove(id) · onUndoRemove()
 *  renamed        { id, from, to } | null — the last rename this session (for Undo)
 *  onRename(id, name) · onUndoRename()   rename from ⋯ or a right-click on the row (2026-12-18)
 *  onAttachMap()  start "Attach map" (absent → the + Attach link picks a file directly)
 *  pendingMap     a map is being chosen/placed in the Records panel
 *  onCancelMap()
 *  mapState(entry) → { known, exists, visible }
 *  onShowMap(entry) · onHideMap(entry)
 */
export default function MapNoteFiles({
  files, uploading = [], removed = null, disabled = false, onPick, onOpen, onRemove, onUndoRemove,
  renamed = null, onRename, onUndoRename,
  onAttachMap = null, pendingMap = false, onCancelMap, mapState = null, onShowMap, onHideMap,
}) {
  const inputRef = useRef(null);
  const [menu, setMenu] = useState(null);          // { id, x, y }
  const [attachMenu, setAttachMenu] = useState(null); // { x, y }
  const [confirmId, setConfirmId] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState("");
  const renameDoneRef = useRef(false); // Enter/Escape already finished; the blur that follows must not commit again
  const count = files.length;
  const hasAny = count > 0 || uploading.length > 0 || pendingMap;

  const pick = () => { if (!disabled) inputRef.current?.click(); };
  const openAttach = (e) => {
    if (disabled) return;
    if (!onAttachMap) { pick(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setAttachMenu({ x: r.right, y: r.bottom + 2 });
  };
  const menuEntry = menu ? files.find((f) => f.id === menu.id) : null;
  const stateOf = (f) => (mapState ? mapState(f) : { known: false, exists: true, visible: false });

  // Rename edits in place (no dialog box): Enter, Tab or clicking away keeps the new name, Escape keeps
  // the old one (EDITOR-EXIT-CONTRACT, text class). A file's name is selected up to its extension.
  const startRename = (f) => {
    if (disabled || !onRename) return;
    renameDoneRef.current = false;
    setRenameText(f.name || "");
    setRenamingId(f.id);
  };
  const finishRename = (commit) => {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const id = renamingId;
    setRenamingId(null);
    if (commit && id) onRename?.(id, renameText);
  };
  const openRowMenu = (e, f) => {
    if (disabled || renamingId === f.id) return;
    e.preventDefault();
    e.stopPropagation();
    setAttachMenu(null);
    setMenu({ id: f.id, x: e.clientX, y: e.clientY, at: "pointer" });
  };
  const renameInput = (f) => (
    <input
      autoFocus
      data-testid="map-note-file-rename-input"
      aria-label={`New name for ${f.name}`}
      value={renameText}
      maxLength={NOTE_FILE_NAME_MAX}
      onChange={(e) => setRenameText(e.target.value)}
      onFocus={(e) => {
        const v = e.target.value;
        const dot = isNoteMap(f) ? -1 : v.lastIndexOf(".");
        e.target.setSelectionRange(0, dot > 0 ? dot : v.length);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finishRename(true); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finishRename(false); }
      }}
      onBlur={() => finishRename(true)}
      style={{
        flex: 1, minWidth: 0, font: "inherit", fontSize: FONT_SIZE.emphasis, color: "var(--text-primary)",
        background: "var(--surface-raised)", border: "1px solid var(--accent-notes)", borderRadius: RADIUS.sm,
        padding: `${SPACE.xxs}px ${SPACE.xs}px`,
      }}
    />
  );
  const nameButton = (f, onClick, title, testId) => (renamingId === f.id ? renameInput(f) : (
    <button
      type="button"
      onClick={onClick}
      title={title}
      data-testid={testId}
      style={{
        ...LINKISH, flex: 1, minWidth: 0, fontSize: FONT_SIZE.emphasis, color: "var(--text-primary)",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        textDecoration: "underline", textDecorationColor: "var(--border-strong)", textUnderlineOffset: 2,
      }}
    >
      {f.name}
    </button>
  ));
  const dotsButton = (f) => (
    <button
      type="button"
      aria-label={`More for ${f.name}`}
      aria-haspopup="menu"
      data-testid="map-note-file-menu"
      disabled={disabled}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ id: f.id, x: r.right - 4, y: r.bottom + 2 }); }}
      style={{ ...LINKISH, flex: "none", width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", fontSize: FONT_SIZE.display, color: "var(--text-secondary)", borderRadius: RADIUS.sm }}
    >
      ⋯
    </button>
  );

  const fileRow = (f) => (
    <div key={f.id} data-testid="map-note-file" data-file-key={f.key} style={ROW} onContextMenu={(e) => openRowMenu(e, f)}>
      <span style={TAG}>{noteFileTag(f.name, f.type)}</span>
      {nameButton(f, () => onOpen?.(f, { download: false }), `Open ${f.name}`, "map-note-file-open")}
      <span style={{ flex: "none", fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>{formatFileSize(f.size)}</span>
      {dotsButton(f)}
    </div>
  );
  const mapRow = (f) => {
    const st = stateOf(f);
    const shown = st.known && st.exists && st.visible;
    return (
      <div key={f.id} data-testid="map-note-map" data-overlay-id={f.overlayId} data-map-shown={shown ? "1" : "0"} style={ROW} onContextMenu={(e) => openRowMenu(e, f)}>
        <span style={{ flex: "none", display: "inline-flex", color: "var(--accent-notes-text)" }}><MapIcon /></span>
        {nameButton(f, () => onShowMap?.(f), `Show ${f.name} on the map`, "map-note-map-open")}
        {st.known && !st.exists ? (
          <span style={{ flex: "none", fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>Not found</span>
        ) : (
          <button
            type="button"
            data-testid="map-note-map-eye"
            aria-pressed={shown}
            disabled={disabled}
            aria-label={shown ? `Hide ${f.name} on the map` : `Show ${f.name} on the map`}
            title={shown ? "Shown on the map — click to hide" : st.known ? "Hidden — click to show it on the map" : "Show it on the map"}
            onClick={() => (shown ? onHideMap?.(f) : onShowMap?.(f))}
            style={{ ...LINKISH, flex: "none", width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: RADIUS.sm, color: shown ? "var(--accent-notes-text)" : "var(--text-secondary)" }}
          >
            <EyeIcon off={st.known && !shown} />
          </button>
        )}
        {dotsButton(f)}
      </div>
    );
  };

  return (
    <div data-testid="map-note-files" style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={NOTE_FILE_ACCEPT}
        data-testid="map-note-file-input"
        style={{ display: "none" }}
        onChange={(e) => { const list = Array.from(e.target.files || []); e.target.value = ""; if (list.length) onPick?.(list); }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        {hasAny && (
          <span style={{ flex: 1, fontSize: FONT_SIZE.label, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-secondary)" }}>
            Attached · {count}
          </span>
        )}
        <button
          type="button"
          onClick={openAttach}
          disabled={disabled}
          data-testid="map-note-attach"
          aria-haspopup={onAttachMap ? "menu" : undefined}
          aria-expanded={onAttachMap ? !!attachMenu : undefined}
          title={onAttachMap ? "Attach a file, or a site plan laid on the map" : "Attach a PDF, photo or drawing to this note"}
          style={{
            ...LINKISH, display: "inline-flex", alignItems: "center", gap: SPACE.xs,
            minHeight: 32, padding: `0 ${SPACE.xxs}px`,
            fontSize: FONT_SIZE.emphasis, fontWeight: 600, color: "var(--accent-notes-text)", opacity: disabled ? 0.6 : 1,
          }}
        >
          {onAttachMap ? "+ Attach ▾" : <><PaperclipIcon />Attach file</>}
        </button>
      </div>

      {files.map((f) => (
        confirmId === f.id ? (
          <div key={f.id} data-testid="map-note-file-confirm" style={{ ...ROW, gap: SPACE.sm }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: FONT_SIZE.control, color: "var(--danger-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              title={isNoteMap(f) ? "The site plan stays in Records; only the note stops listing it." : undefined}>
              {isNoteMap(f) ? `Remove ${f.name} from this note?` : `Remove ${f.name}?`}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>Keep it</Button>
            <Button variant="danger" size="sm" data-testid="map-note-file-remove-confirm" onClick={() => { setConfirmId(null); onRemove?.(f.id); }}>Remove</Button>
          </div>
        ) : isNoteMap(f) ? mapRow(f) : fileRow(f)
      ))}

      {uploading.map((u) => (
        <div key={u.tmpId} data-testid="map-note-file-uploading" style={{ ...ROW, color: "var(--text-secondary)" }}>
          <span style={TAG}>{noteFileTag(u.name)}</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: FONT_SIZE.emphasis, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
          <span style={{ flex: "none", fontSize: FONT_SIZE.control }}>Uploading…</span>
        </div>
      ))}

      {pendingMap && (
        <div data-testid="map-note-map-pending" style={{ ...ROW, color: "var(--text-secondary)" }}>
          <span style={{ flex: "none", display: "inline-flex", color: "var(--accent-notes-text)" }}><MapIcon /></span>
          <span style={{ flex: 1, minWidth: 0, fontSize: FONT_SIZE.control, color: "var(--text-primary)" }}>Choose the site plan in the Records panel</span>
          <button type="button" onClick={() => onCancelMap?.()} data-testid="map-note-map-cancel"
            style={{ ...LINKISH, flex: "none", minHeight: 28, fontSize: FONT_SIZE.control, fontWeight: 600, color: "var(--accent-notes-text)" }}>
            Cancel
          </button>
        </div>
      )}

      {removed && (
        <div data-testid="map-note-file-removed" style={{ display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Removed {removed.entry.name}</span>
          <button type="button" onClick={() => onUndoRemove?.()} data-testid="map-note-file-undo"
            style={{ ...LINKISH, minHeight: 28, fontSize: FONT_SIZE.control, fontWeight: 600, color: "var(--accent-notes-text)" }}>
            Undo
          </button>
        </div>
      )}

      {renamed && (
        <div data-testid="map-note-file-renamed" style={{ display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Renamed {renamed.from} to {renamed.to}</span>
          <button type="button" onClick={() => onUndoRename?.()} data-testid="map-note-file-rename-undo"
            style={{ ...LINKISH, minHeight: 28, fontSize: FONT_SIZE.control, fontWeight: 600, color: "var(--accent-notes-text)" }}>
            Undo
          </button>
        </div>
      )}

      {attachMenu && (
        <ContextMenu panelStyle={menuPanelStyle} x={attachMenu.x - 240} y={attachMenu.y} minWidth={240} onClose={() => setAttachMenu(null)} ariaLabel="Attach to this note" testId="map-note-attach-menu">
          <MenuItem role="menuitem" data-testid="map-note-attach-file" onClick={() => { setAttachMenu(null); pick(); }}
            style={{ display: "flex", alignItems: "flex-start", gap: SPACE.md }}>
            <span style={{ display: "inline-flex", marginTop: SPACE.xxs }}><PaperclipIcon /></span>
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: 600 }}>File</span>
              <span style={{ fontSize: FONT_SIZE.control, fontWeight: 400, color: "var(--text-secondary)" }}>Kept with the note</span>
            </span>
          </MenuItem>
          <MenuItem role="menuitem" data-testid="map-note-attach-map" disabled={pendingMap} onClick={() => { setAttachMenu(null); onAttachMap?.(); }}
            style={{ display: "flex", alignItems: "flex-start", gap: SPACE.md }}>
            <span style={{ display: "inline-flex", marginTop: SPACE.xxs }}><MapIcon /></span>
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: 600 }}>Map</span>
              <span style={{ fontSize: FONT_SIZE.control, fontWeight: 400, color: "var(--text-secondary)" }}>Laid on the ground at its spot</span>
            </span>
          </MenuItem>
        </ContextMenu>
      )}

      {menu && menuEntry && (
        isNoteMap(menuEntry) ? (
          <ContextMenu panelStyle={menuPanelStyle} x={menu.at === "pointer" ? menu.x : menu.x - 170} y={menu.y} minWidth={170} onClose={() => setMenu(null)} ariaLabel={`${menuEntry.name} actions`} testId="map-note-file-menu-panel">
            <MenuItem role="menuitem" onClick={() => { setMenu(null); onShowMap?.(menuEntry); }}>Show on map</MenuItem>
            {stateOf(menuEntry).visible && (
              <MenuItem role="menuitem" onClick={() => { setMenu(null); onHideMap?.(menuEntry); }}>Hide on map</MenuItem>
            )}
            {onRename && <MenuItem role="menuitem" data-testid="map-note-file-rename" onClick={() => { setMenu(null); startRename(menuEntry); }}>Rename</MenuItem>}
            <MenuItem role="menuitem" data-testid="map-note-file-remove" style={{ color: "var(--danger-text)" }} onClick={() => { setConfirmId(menuEntry.id); setMenu(null); }}>Remove from note</MenuItem>
          </ContextMenu>
        ) : (
          <ContextMenu panelStyle={menuPanelStyle} x={menu.at === "pointer" ? menu.x : menu.x - 150} y={menu.y} minWidth={150} onClose={() => setMenu(null)} ariaLabel={`${menuEntry.name} actions`} testId="map-note-file-menu-panel">
            <MenuItem role="menuitem" onClick={() => { setMenu(null); onOpen?.(menuEntry, { download: false }); }}>Open</MenuItem>
            <MenuItem role="menuitem" onClick={() => { setMenu(null); onOpen?.(menuEntry, { download: true }); }}>Download</MenuItem>
            {onRename && <MenuItem role="menuitem" data-testid="map-note-file-rename" onClick={() => { setMenu(null); startRename(menuEntry); }}>Rename</MenuItem>}
            <MenuItem role="menuitem" data-testid="map-note-file-remove" style={{ color: "var(--danger-text)" }} onClick={() => { setConfirmId(menuEntry.id); setMenu(null); }}>Remove</MenuItem>
          </ContextMenu>
        )
      )}
    </div>
  );
}
