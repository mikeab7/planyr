/* MapNoteEditor — the small card that opens on a map note: read it, edit it, delete it.
 *
 * Deliberately SMALL. A map note is a short piece of text pinned to a place; a document belongs in
 * the Notes workspace (src/workspaces/notes), which this component does not import, link to, or
 * know about. See db/map_notes.sql's header for why that split is load-bearing rather than tidy.
 *
 * INLINE EDITOR, never a dialog box (owner rule, 2026-06-17: no window.prompt/confirm/alert). The
 * delete confirmation swaps the action row for a dedicated Confirm/Keep-it pair (NEW-1,
 * B1372144-HARDENING-1) rather than relabeling the Delete button in place — see that swap's own
 * comment below for why the relabel version could be misclicked into a silent no-op.
 *
 * LOUD-FAILURE — every save/delete failure is shown in the card, in the words the store handed
 * back, and the card STAYS OPEN with the user's text intact. Nothing here reports a success it did
 * not get: the parent's `onSaved` only ever runs on a row the server actually returned.
 *
 * ⛔ THERE IS NO SITE PICKER HERE, AND NONE SHOULD BE ADDED (NEW-2, 2026-09-24 — reversing the
 * dropdown this card used to carry). A note is pinned to a map location, not to a site, and the
 * dropdown offered every one of the account's sites regardless of where they actually were — "pick
 * a site" from a list of unrelated ones the owner reported as pointless. `projectId` stays on the
 * data model (db/map_notes.sql) purely so an already-linked note keeps whatever it was linked to;
 * this editor neither sets it on a new note nor offers a way to change it on an existing one. Do
 * not add a "create a site from this note" path either — that is exactly what B843792 does for
 * comps and exactly what this feature must not do.
 */
import React, { useEffect, useRef, useState } from "react";
import MapNoteFiles from "./MapNoteFiles.jsx";
import { uploadNoteFile, noteFileLink, removeNoteFileBytes } from "../lib/mapNoteFiles.js";
import { reportClientEvent } from "../../telemetry/clientErrors.js";
import { Button } from "../../ui/controls.jsx";
import { RADIUS } from "../../ui/radius.js";
import { FONT_SIZE, SPACE } from "../../ui/designTokens.js";
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, validateMapNote, mapNoteHeadline, normalizeNoteFiles, droppedNoteFileKeys, noteFileProblem, noteMapEntry, renameNoteEntry, renamedNoteMaps } from "../lib/mapNotes.js";

const INPUT_STYLE = {
  width: "100%", boxSizing: "border-box",
  background: "var(--surface-raised)", color: "var(--text-primary)",
  border: "1px solid var(--border-default)", borderRadius: RADIUS.sm,
  padding: `${SPACE.sm}px ${SPACE.md}px`, fontSize: FONT_SIZE.control, fontFamily: "inherit",
};

/**
 * props:
 *  - note            the note being edited: a saved row, or a fresh one from emptyMapNote(anchor)
 *  - saving/busy     handled internally; the parent only supplies the async actions
 *  - onSave(note)    → { data, error }  (parent calls insertMapNote/updateMapNote)
 *  - onDelete(id)    → { error }        (parent calls deleteMapNote — SOFT)
 *  - onClose()
 *  - targetLabel     { kind, text } — WHAT the note is attached to, by name (a saved site, a parcel's
 *                    address or account, a pin's coordinates). Replaces the old bare "On a parcel",
 *                    which left an owner on a phone unable to tell where the note was going.
 *  - compact         true while the on-screen keyboard is up: the Cancel / Save row moves up beside the
 *                    target name and the text box shrinks, so card AND target both fit in the sliver of
 *                    map the keyboard leaves. Same controls, same test ids — only their position moves.
 *  - maxHeight       px cap from the parent (map height minus keyboard); the card scrolls inside it
 *                    and the text box shrinks, so the thing being annotated stays visible above it.
 *  - onAttachMap({ onCreated(overlay), onAbandon(), onError(msg) })   "+ Attach ▾ → Map" (owner pick
 *                    2026-12-18): the parent opens the ordinary site-plan upload flow, placed at the
 *                    note's spot, and reports back once. Absent → the menu offers File only.
 *  - onCancelMap()   abandon a map still being chosen
 *  - mapState(entry) → { known, exists, visible } for a map row's eye
 *  - onRenameMaps([{ overlayId, name }]) → error sentence | null: after Save, rename those site plans
 *  - onShowMap(entry) / onHideMap(entry) → Promise<error sentence | null>
 */
export default function MapNoteEditor({
  note, onSave, onDelete, onClose, targetLabel = null, maxHeight = null, compact = false,
  onAttachMap = null, onCancelMap, mapState = null, onShowMap, onHideMap, onRenameMaps = null,
}) {
  const [title, setTitle] = useState(note?.title || "");
  const [body, setBody] = useState(note?.body || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  // NEW-1 (2026-12-16) — attached files. `files` is the DRAFT list: Save writes it with the note,
  // Cancel throws it away (and releases anything uploaded in this session that never got saved).
  const [files, setFiles] = useState(() => normalizeNoteFiles(note?.files));
  const [uploading, setUploading] = useState([]);
  const [renamed, setRenamed] = useState(null);     // { id, from, to } — Undo until Save/Cancel
  const [removed, setRemoved] = useState(null);     // { entry, index } — Undo until Save/Cancel
  const [dropping, setDropping] = useState(false);
  const [pendingMap, setPendingMap] = useState(false); // a map is being chosen in the Records panel
  const sessionKeysRef = useRef(new Set());         // uploaded by THIS card session, not yet saved
  const attachedMapsRef = useRef([]);               // maps attached in THIS session, as first named (for Save's plan rename)
  const bodyRef = useRef(null);
  const isNew = !note?.id;

  // Re-seed when the card is pointed at a DIFFERENT note (clicking a second marker while one is
  // open) — keyed on id so a re-render of the same note never stomps what the user is typing.
  useEffect(() => {
    setTitle(note?.title || ""); setBody(note?.body || "");
    setErr(""); setConfirmDel(false);
    setFiles(normalizeNoteFiles(note?.files)); setUploading([]); setRemoved(null); setRenamed(null); setPendingMap(false);
    attachedMapsRef.current = [];
  }, [note?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (isNew && bodyRef.current) bodyRef.current.focus(); }, [isNew]);

  // NEW-2 (2026-09-24) — `projectId` rides straight through from whatever the note already had
  // (null for a brand-new one); there is no control here that can change it. See the file header.
  const draft = { ...(note || {}), title, body, files, projectId: note?.projectId || null };
  const problems = validateMapNote(draft);
  const isUploading = uploading.length > 0;

  // A byte nothing lists any more is wasted space, not lost work — but it is never dropped
  // silently: a failed release is reported (LOUD-FAILURE; the note itself is already right).
  const release = async (keys, why) => {
    if (!keys.length) return;
    const { error } = await removeNoteFileBytes(keys);
    if (error) reportClientEvent("map-note-file-release", `${why}: ${error.message || error}`, { count: keys.length });
  };

  const attach = async (list) => {
    setErr("");
    let count = files.length + uploading.length;
    const jobs = [];
    for (const file of list) {
      const problem = noteFileProblem(file, count);
      if (problem) { setErr(problem); continue; }
      count += 1;
      const tmpId = `up${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      setUploading((u) => [...u, { tmpId, name: file.name }]);
      jobs.push((async () => {
        const res = await uploadNoteFile(file, { count: 0 });
        setUploading((u) => u.filter((x) => x.tmpId !== tmpId));
        if (res.error) { setErr(res.error.message || String(res.error)); return; }
        sessionKeysRef.current.add(res.data.key);
        setFiles((fs) => [...fs, res.data]);
      })());
    }
    await Promise.all(jobs);
  };

  const openFile = async (entry, { download = false } = {}) => {
    setErr("");
    // Open the tab INSIDE the click (a pop-up blocker refuses one opened after an await), then
    // point it at the short-lived link once it arrives. A download needs no tab.
    const tab = download ? null : window.open("", "_blank");
    const res = await noteFileLink(entry, { download });
    if (res.error) { try { tab?.close(); } catch (_) { /* already closed */ } setErr(res.error.message); return; }
    if (download) {
      const a = document.createElement("a");
      a.href = res.data; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
      return;
    }
    if (tab) { try { tab.opener = null; } catch (_) { /* cross-origin */ } tab.location.href = res.data; }
    else setErr(`Your browser blocked the new tab — allow pop-ups for planyr.io to open ${entry.name}.`);
  };

  // "Attach map": the site plan is chosen and placed with the ordinary flow (the Records panel),
  // centred on this note's spot; once its row exists it joins this note's list. Nothing is written
  // to the NOTE until Save, like a file. The plan itself is a normal site plan from that moment.
  const attachMap = () => {
    if (!onAttachMap || pendingMap) return;
    setErr(""); setPendingMap(true);
    onAttachMap({
      onCreated: (overlay) => {
        setPendingMap(false);
        if (!overlay || !overlay.id) return;
        const entry = noteMapEntry(overlay);
        attachedMapsRef.current = [...attachedMapsRef.current, entry];
        setFiles((fs) => (fs.some((f) => f.overlayId === overlay.id) ? fs : [...fs, entry]));
      },
      onAbandon: () => setPendingMap(false),
      onError: (msg) => { setPendingMap(false); if (msg) setErr(msg); },
    });
  };
  const cancelMap = () => { setPendingMap(false); onCancelMap?.(); };
  const showMap = async (entry) => { setErr(""); const msg = await onShowMap?.(entry); if (msg) setErr(msg); };
  const hideMap = async (entry) => { setErr(""); const msg = await onHideMap?.(entry); if (msg) setErr(msg); };

  const removeFile = (id) => {
    const index = files.findIndex((f) => f.id === id);
    if (index < 0) return;
    setRemoved({ entry: files[index], index });
    setFiles((fs) => fs.filter((f) => f.id !== id));
  };
  const renameEntry = (id, typed) => {
    const from = files.find((f) => f.id === id)?.name;
    const res = renameNoteEntry(files, id, typed);
    if (!res.changed) return;
    setFiles(res.files);
    setRenamed({ id, from, to: res.name });
  };
  const undoRename = () => {
    if (!renamed) return;
    setFiles((fs) => fs.map((f) => (f.id === renamed.id ? { ...f, name: renamed.from } : f)));
    setRenamed(null);
  };
  const undoRemove = () => {
    if (!removed) return;
    setFiles((fs) => { const next = [...fs]; next.splice(Math.min(removed.index, next.length), 0, removed.entry); return next; });
    setRemoved(null);
  };

  const close = () => {
    // Cancel / Escape: anything uploaded this session that the note never saved is released.
    const unsaved = [...sessionKeysRef.current];
    sessionKeysRef.current = new Set();
    if (unsaved.length) release(unsaved, "cancelled note card");
    if (pendingMap) onCancelMap?.();
    onClose?.();
  };

  const save = async () => {
    if (isUploading) { setErr("Wait for the files to finish uploading."); return; }
    if (pendingMap) { setErr("Finish placing the site plan first, or cancel it."); return; }
    if (problems.length) { setErr(problems[0]); return; }
    setBusy(true); setErr("");
    try {
      const res = await onSave(draft);
      if (res?.error) { setErr(res.error.message || String(res.error)); return; }
      // A map's name is its site plan's own name, so a renamed map renames the plan as well.
      const mapRenames = renamedNoteMaps([...normalizeNoteFiles(note?.files), ...attachedMapsRef.current], files);
      if (mapRenames.length && onRenameMaps) {
        const msg = await onRenameMaps(mapRenames);
        if (msg) { setErr(msg); return; }
      }
      // Saved. Only bytes that were NEVER saved anywhere are released: this session's uploads that
      // were removed again before Save. A file the note had BEFORE and the person removed keeps its
      // bytes — the soft-delete contract (docs/DATA.md §6): removing a listed file never destroys
      // data in the same click; a future purge may sweep keys no note lists.
      const before = [...sessionKeysRef.current].map((key) => ({ key, name: key }));
      const dropped = droppedNoteFileKeys(before, files);
      sessionKeysRef.current = new Set();
      if (dropped.length) release(dropped, "saved note");
      onClose?.();
    } catch (e) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };

  const confirmRemove = async () => {
    setBusy(true); setErr("");
    try {
      const res = await onDelete(note.id);
      if (res?.error) { setErr(res.error.message || String(res.error)); return; }
      onClose?.();
    } catch (e) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };

  // The action buttons are one fragment used in ONE of two places (bottom row, or — compact — the
  // header), so there is never a second copy of the Save / Cancel / Delete wiring.
  const actions = (
    <>
          {!isNew && (
            <Button variant="ghost" onClick={() => setConfirmDel(true)} disabled={busy} data-testid="map-note-delete"
              title="Delete this note" style={{ color: "var(--danger-text)" }}>
              Delete
            </Button>
          )}
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy || isUploading || pendingMap || problems.length > 0}
            accent="var(--accent-notes)" onAccent="var(--on-accent-notes)"
            data-testid="map-note-save"
            title={isUploading ? "Wait for the files to finish uploading" : pendingMap ? "Finish placing the site plan first" : problems.length ? problems[0] : `Save ${mapNoteHeadline(draft)}`}>
            {busy ? "Saving…" : isUploading ? "Uploading…" : pendingMap ? "Placing map…" : "Save"}
          </Button>
            </>
  );
  const confirmRow = (
    <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <span style={{ flex: 1, fontSize: FONT_SIZE.control, color: "var(--danger-text)" }}>Delete this note?</span>
          <Button variant="ghost" onClick={() => setConfirmDel(false)} disabled={busy}>Keep it</Button>
          <Button variant="danger" onClick={confirmRemove} disabled={busy} data-testid="map-note-delete-confirm">
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </div>
  );

  return (
    <div
      data-testid="map-note-editor"
      // Stop map gestures underneath: a drag inside the card must not pan the map behind it.
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      // A file dropped on the open card attaches to the note (the map's own drop — "Drop to add a
      // site plan" — must not also take it, so the drop stops here).
      onDragOver={(e) => { if (Array.from(e.dataTransfer?.types || []).includes("Files")) { e.preventDefault(); e.stopPropagation(); if (!dropping) setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }}
      onDrop={(e) => { const list = Array.from(e.dataTransfer?.files || []); if (!list.length) return; e.preventDefault(); e.stopPropagation(); setDropping(false); if (!busy) attach(list); }}
      style={{
        display: "flex", flexDirection: "column", gap: SPACE.sm,
        width: 300, maxWidth: "calc(100vw - 24px)",
        background: "var(--surface-raised)", color: "var(--text-primary)",
        border: "1px solid var(--border-default)", borderRadius: RADIUS.lg,
        ...(dropping ? { outline: "2px dashed var(--accent-notes)", outlineOffset: 2 } : null),
        boxShadow: "0 10px 30px rgba(28,25,20,0.22)", // design-exempt: shadow tint, matches the map's other floating panels (ContextMenu)
        padding: compact ? SPACE.md : SPACE.xl,
        ...(compact ? { gap: SPACE.xs } : null),
        ...(maxHeight ? { maxHeight, overflowY: "auto", overscrollBehavior: "contain" } : null),
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        <span style={{ width: SPACE.sm, height: SPACE.sm, borderRadius: RADIUS.pill, background: "var(--accent-notes)", flex: "none" }} />
        {!compact && (
          <span style={{ flex: 1, fontSize: FONT_SIZE.label, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-secondary)" }}>
            {isNew ? "New note" : "Note"}
          </span>
        )}
        <span
          data-testid="map-note-target"
          data-target-kind={targetLabel?.kind || note?.anchor?.kind || ""}
          title={targetLabel?.text ? `On ${targetLabel.text}` : undefined}
          style={{ fontSize: FONT_SIZE.control, fontWeight: 600, color: "var(--text-primary)", minWidth: 0, maxWidth: compact ? "46%" : "70%", flex: compact ? "1 1 auto" : undefined, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {targetLabel?.text
            ? `On ${targetLabel.text}`
            : (note?.anchor?.kind === "parcel" ? "On a parcel" : "Dropped pin")}
        </span>
        {compact && !confirmDel && (
          <span style={{ display: "flex", alignItems: "center", gap: SPACE.sm, flex: "none" }}>{actions}</span>
        )}
      </div>

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={NOTE_TITLE_MAX}
        placeholder="Title (optional)"
        aria-label="Note title"
        data-testid="map-note-title"
        style={INPUT_STYLE}
      />
      <textarea
        ref={bodyRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={NOTE_BODY_MAX}
        rows={compact ? 2 : maxHeight && maxHeight < 360 ? 3 : 5}
        placeholder="Type your note…"
        aria-label="Note text"
        data-testid="map-note-body"
        style={{ ...INPUT_STYLE, resize: "vertical", minHeight: compact ? 44 : maxHeight && maxHeight < 360 ? 56 : 84, lineHeight: 1.45 }}
      />

      <MapNoteFiles
        files={files}
        uploading={uploading}
        removed={removed}
        disabled={busy}
        onPick={attach}
        onOpen={openFile}
        onRemove={removeFile}
        onUndoRemove={undoRemove}
        renamed={renamed}
        onRename={renameEntry}
        onUndoRename={undoRename}
        onAttachMap={onAttachMap ? attachMap : null}
        pendingMap={pendingMap}
        onCancelMap={cancelMap}
        mapState={mapState}
        onShowMap={showMap}
        onHideMap={hideMap}
      />

      {err && (
        <div role="alert" data-testid="map-note-error" style={{ fontSize: FONT_SIZE.control, color: "var(--danger-text)" }}>{err}</div>
      )}

      {/* ⛔ CONFIRM IS A SEPARATE ROW, NEVER A RELABEL OF THE SAME BUTTON IN PLACE — the SitePlansSection
          kebab menu's "the menu swaps its OWN content for a confirm step rather than closing" pattern,
          copied here rather than reinvented, because the relabel version has a real hazard: "Delete"
          growing to "Delete — sure?" in a fixed-width row shrinks the flex spacer next to it, which
          shifts Cancel/Save left underneath wherever the user's second click lands. A miss there reads
          as "I clicked Delete and it just closed" with zero network traffic — exactly the reported
          defect, and exactly the class LOUD-FAILURE exists to prevent. Replacing the whole row means
          the second click can only ever land on a control that belongs to the confirm step itself. */}
      {confirmDel ? (
        confirmRow
      ) : compact ? null : (
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>{actions}</div>
      )}
    </div>
  );
}
