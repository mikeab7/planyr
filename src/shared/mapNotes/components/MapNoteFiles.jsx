/* MapNoteFiles — the Files part of the map-note card (NEW-1, 2026-12-16, owner-picked option A):
 * a "Files · N" heading with an "Attach file" link on its right, then one row per file (type tag,
 * name that opens it, size, ⋯ menu with Open / Download / Remove). With no files yet it is just the
 * Attach file link, so a plain text note looks as it did.
 *
 * Presentational: the LIST is the editor's draft (MapNoteEditor owns it, so Save / Cancel keep their
 * meaning); this component only raises intents. Removing asks once on the row's own line (never a
 * relabel in place, the editor's Delete rule), and a removed file shows an Undo line until Save.
 * Opening goes through a click handler that the editor wires to a short-lived link.
 */
import React, { useRef, useState } from "react";
import { Button, MenuItem } from "../../ui/controls.jsx";
import ContextMenu from "../../ui/ContextMenu.jsx";
import { RADIUS } from "../../ui/radius.js";
import { FONT_SIZE, SPACE } from "../../ui/designTokens.js";
import { NOTE_FILE_ACCEPT, noteFileTag, formatFileSize } from "../lib/mapNotes.js";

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

/**
 * props:
 *  files          the draft list (normalized entries)
 *  uploading      [{ tmpId, name }] still on their way up
 *  removed        { entry } | null — the last file removed this session (for Undo)
 *  disabled       the card is busy (saving / deleting)
 *  onPick(list)   the person picked or dropped files
 *  onOpen(entry, { download })
 *  onRemove(id) · onUndoRemove()
 */
export default function MapNoteFiles({ files, uploading = [], removed = null, disabled = false, onPick, onOpen, onRemove, onUndoRemove }) {
  const inputRef = useRef(null);
  const [menu, setMenu] = useState(null);          // { id, x, y }
  const [confirmId, setConfirmId] = useState(null);
  const count = files.length;
  const hasAny = count > 0 || uploading.length > 0;

  const pick = () => { if (!disabled) inputRef.current?.click(); };
  const menuEntry = menu ? files.find((f) => f.id === menu.id) : null;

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
            Files · {count}
          </span>
        )}
        <button
          type="button"
          onClick={pick}
          disabled={disabled}
          data-testid="map-note-attach"
          title="Attach a PDF, photo or drawing to this note"
          style={{
            ...LINKISH, display: "inline-flex", alignItems: "center", gap: SPACE.xs, marginLeft: hasAny ? 0 : undefined,
            minHeight: 32, padding: `0 ${SPACE.xxs}px`,
            fontSize: FONT_SIZE.emphasis, fontWeight: 600, color: "var(--accent-notes-text)", opacity: disabled ? 0.6 : 1,
          }}
        >
          <PaperclipIcon />Attach file
        </button>
      </div>

      {files.map((f) => (
        confirmId === f.id ? (
          <div key={f.id} data-testid="map-note-file-confirm" style={{ ...ROW, gap: SPACE.sm }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: FONT_SIZE.control, color: "var(--danger-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Remove {f.name}?
            </span>
            <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>Keep it</Button>
            <Button variant="danger" size="sm" data-testid="map-note-file-remove-confirm" onClick={() => { setConfirmId(null); onRemove?.(f.id); }}>Remove</Button>
          </div>
        ) : (
          <div key={f.id} data-testid="map-note-file" data-file-key={f.key} style={ROW}>
            <span style={TAG}>{noteFileTag(f.name, f.type)}</span>
            <button
              type="button"
              onClick={() => onOpen?.(f, { download: false })}
              title={`Open ${f.name}`}
              data-testid="map-note-file-open"
              style={{
                ...LINKISH, flex: 1, minWidth: 0, fontSize: FONT_SIZE.emphasis, color: "var(--text-primary)",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                textDecoration: "underline", textDecorationColor: "var(--border-strong)", textUnderlineOffset: 2,
              }}
            >
              {f.name}
            </button>
            <span style={{ flex: "none", fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>{formatFileSize(f.size)}</span>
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
          </div>
        )
      ))}

      {uploading.map((u) => (
        <div key={u.tmpId} data-testid="map-note-file-uploading" style={{ ...ROW, color: "var(--text-secondary)" }}>
          <span style={TAG}>{noteFileTag(u.name)}</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: FONT_SIZE.emphasis, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
          <span style={{ flex: "none", fontSize: FONT_SIZE.control }}>Uploading…</span>
        </div>
      ))}

      {removed && (
        <div data-testid="map-note-file-removed" style={{ display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: FONT_SIZE.control, color: "var(--text-secondary)" }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Removed {removed.entry.name}</span>
          <button type="button" onClick={() => onUndoRemove?.()} data-testid="map-note-file-undo"
            style={{ ...LINKISH, minHeight: 28, fontSize: FONT_SIZE.control, fontWeight: 600, color: "var(--accent-notes-text)" }}>
            Undo
          </button>
        </div>
      )}

      {menu && menuEntry && (
        <ContextMenu x={menu.x - 150} y={menu.y} minWidth={150} onClose={() => setMenu(null)} ariaLabel={`${menuEntry.name} actions`} testId="map-note-file-menu-panel">
          <MenuItem role="menuitem" onClick={() => { setMenu(null); onOpen?.(menuEntry, { download: false }); }}>Open</MenuItem>
          <MenuItem role="menuitem" onClick={() => { setMenu(null); onOpen?.(menuEntry, { download: true }); }}>Download</MenuItem>
          <MenuItem role="menuitem" data-testid="map-note-file-remove" style={{ color: "var(--danger-text)" }} onClick={() => { setConfirmId(menuEntry.id); setMenu(null); }}>Remove</MenuItem>
        </ContextMenu>
      )}
    </div>
  );
}
