/* ReviewTrash — the ONE implementation of "delete a Library file → Recently deleted → restore / delete forever".
 *
 * Extracted from FileBrowser (NEW-F3 / NEW-4) so the project folder tree's list AND the no-project Home
 * (Recent + Unfiled) share it instead of Home growing a second copy (B2086368: Home had no delete at all, so a file
 * saved from Review with no project could never be removed). Everything here is soft-delete semantics:
 * `deleteReview` stamps deleted_at (row, markups and bytes all kept ~30 days), `restoreReview` clears it,
 * `purgeReview` is the only hard delete and sits behind a two-step confirm.
 *
 *   useReviewTrash({ titleOf, refresh }) → state + handlers (del / undoDelete / restoreRow / purgeRow)
 *   <TrashNotice>       — the loud failure / stranded-bytes rail (never a silent dead click)
 *   <UndoToast>         — ~10s "Moved … to Recently deleted · Undo"
 *   <RecentlyDeletedList> — the bin: Restore + Delete forever (two-step)
 *   <DeleteButton> + <RowDeleteMenu> — the ⋯ / right-click delete with its two-step confirm, for a Home / Reviews-menu row (44px target on coarse pointers)
 */
import { useEffect, useRef, useState } from "react";
import { deleteReview, restoreReview, purgeReview } from "../../doc-review/lib/reviewStore.js";
import { deleteReviewOutcome, deleteFailureEvent } from "../../doc-review/lib/deleteOutcome.js";
import { friendlySaveError } from "../../../shared/sitePlans/lib/overlayErrors.js";
import { RADIUS } from "../../../shared/ui/radius.js";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { useToast } from "../../../shared/ui/Toast.jsx";
import ContextMenu from "../../../shared/ui/ContextMenu.jsx";
import { menuPanelStyle, MenuItem } from "../../../shared/ui/controls.jsx";

export const FileTypeIcon = ({ kind }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", color: "var(--text-tertiary)" }}>
    {kind === "stitch"
      ? <><rect x="2" y="3" width="5.5" height="10" rx="1" /><rect x="8.5" y="3" width="5.5" height="10" rx="1" /></>
      : <><path d="M4 1.7h5l3 3v9.6H4z" /><path d="M9 1.7v3h3" /></>}
  </svg>
);

const tele = (ev) => { if (ev) import("../../../shared/telemetry/clientErrors.js").then((m) => m.reportClientEvent(ev.kind, ev.message, ev.extra)).catch(() => {}); };

/* `titleOf(id)` names the file for the undo toast; `refresh()` re-reads the caller's lists afterwards.
 * `surface` names the caller in telemetry ("library" | "reviews-menu") — NEW-1: the "Reviews ▾" menu
 * (doc-review/components/ReviewsBar.jsx) mounts this SAME hook, so there is one delete path. */
export function useReviewTrash({ titleOf, refresh, surface = "library" }) {
  const [pendingDel, setPendingDel] = useState(null);     // two-step arm for the ✕
  const [pendingPurge, setPendingPurge] = useState(null); // two-step arm for "Delete forever"
  const [delNotice, setDelNotice] = useState(null);
  const [undoDel, setUndoDel] = useState(null);           // { id, title }
  const undoTimer = useRef(null);
  // Rows on their way out (B2671485, click speed): hidden on the click, shown again if the write fails (the notice says why).
  // `gone` hides from the live lists, `goneBin` from Recently deleted.
  const [gone, setGone] = useState(() => new Set());
  const [goneBin, setGoneBin] = useState(() => new Set());
  const whileHidden = async (set, id, work) => {
    set((s) => new Set(s).add(id));
    try { await work(); } finally { set((s) => { const n = new Set(s); n.delete(id); return n; }); }
  };

  // Delete = move to Recently deleted (soft) — restorable for ~30 days. The pre-migration degrade path can still
  // hard-delete (r.soft absent); its cleanup failures stay loud (NEW-4).
  const del = async (id) => {
    setPendingDel(null);
    const title = titleOf(id) || "file";
    await whileHidden(setGone, id, () => delWrite(id, title));
  };
  const delWrite = async (id, title) => {
    const r = await deleteReview(id);
    // NEW-1 — the verdict is the shared `deleteReviewOutcome` (doc-review/lib/deleteOutcome.js), so
    // this hook and the Reviews ▾ menu read "it worked" identically: landed = soft + ≥1 row (B757
    // removed-count honesty → undo toast); failed = no result / error / 0 rows (never a silent
    // dead click, NEW-4) + a telemetry row; cleanup = a hard delete that stranded bytes.
    const out = deleteReviewOutcome(r);
    if (out.cleanup) setDelNotice(out.cleanup);
    if (out.landed) {
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setUndoDel({ id, title });
      undoTimer.current = setTimeout(() => setUndoDel(null), 10000);
    } else if (out.failed) {
      setDelNotice({ deleteFailed: true });
      tele(deleteFailureEvent(out, { surface, id }));
    }
    await refresh();
  };
  const undoDelete = async () => {
    const u = undoDel;
    setUndoDel(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    if (!u) return;
    await whileHidden(setGoneBin, u.id, async () => {
      const r = await restoreReview(u.id);
      if (!r.ok) setDelNotice({ restoreFailed: true }); // never silent (NEW-4)
      await refresh();
    });
  };
  const restoreRow = (id) => whileHidden(setGoneBin, id, async () => {
    const r = await restoreReview(id);
    if (!r.ok) setDelNotice({ restoreFailed: true });
    await refresh();
  });
  // "Delete forever" out of Recently deleted — the only user-facing hard delete (NEW-F3). A document with a site-plan
  // overlay still built from it REFUSES this outright (B972512-HARDENING) — a real failure, checked first.
  const purgeRow = async (id) => {
    setPendingPurge(null);
    await whileHidden(setGoneBin, id, async () => {
      const r = await purgeReview(id);
      if (!r || !r.ok) setDelNotice({ purgeBlocked: friendlySaveError(r && r.error) });
      else if (r.orphaned || r.cleanupFailed) setDelNotice({ orphaned: r.orphaned || 0, sharedKept: r.sharedKept || 0 });
      await refresh();
    });
  };
  return { gone, goneBin, pendingDel, setPendingDel, pendingPurge, setPendingPurge, delNotice, setDelNotice, undoDel, setUndoDel, del, undoDelete, restoreRow, purgeRow };
}

export function TrashNotice({ notice, onDismiss, style }) {
  if (!notice) return null;
  return (
    <div role="alert" data-testid="trash-notice" style={{ flex: "none", margin: "8px 12px 0", padding: "7px 10px", borderRadius: 7, display: "flex", alignItems: "center", gap: 8,
      border: "1px solid var(--warn-border)", background: "var(--warn-bg)", color: "var(--warn-text)", fontSize: 11.5, lineHeight: 1.45, ...style }}>
      <span style={{ flex: 1 }}>
        {notice.restoreFailed ? "Couldn’t restore that file — check your connection and try again from Recently deleted."
          : notice.deleteFailed ? "Couldn’t delete that file — it may already be deleted, or the cloud is unreachable. Refresh and try again."
          : notice.purgeBlocked ? notice.purgeBlocked
          : notice.purgeFailed ? "Couldn’t fully clear expired items from Recently deleted — anything left will be retried next time this list loads."
          : <>Deleted — but {notice.orphaned ? `${notice.orphaned} ` : ""}file{notice.orphaned === 1 ? "" : "s"} couldn’t be removed from storage, so a copy may linger. You can remove it directly in Google Drive.{notice.sharedKept ? ` ${notice.sharedKept} stored file${notice.sharedKept === 1 ? " was" : "s were"} kept because another drawing still uses ${notice.sharedKept === 1 ? "it" : "them"}.` : ""}</>}
      </span>
      <button onClick={onDismiss} title="Dismiss" aria-label="Dismiss" style={{ flex: "none", border: "none", background: "transparent", color: "var(--warn-text)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, fontWeight: 700, padding: 2 }}>✕</button>
    </div>
  );
}

/* The undo offer as an APP-level toast (audit I6): the same words, Undo and ✕ as `UndoToast`, raised
 * through the shell's one toast host instead of a box each Library surface mounts for itself. It
 * follows `undo` — shown while it is set, withdrawn when it clears or the surface unmounts. */
export function useUndoToast(undo, onUndo, onDismiss) {
  const { show, dismissByKey } = useToast();
  const cb = useRef({ onUndo, onDismiss });
  cb.current = { onUndo, onDismiss };
  useEffect(() => {
    if (!undo) { dismissByKey("trash-undo"); return undefined; }
    show({
      dedupeKey: "trash-undo", testId: "trash-undo", ttlMs: 10000,
      text: `Moved “${undo.title}” to Recently deleted.`,
      action: { label: "Undo", onClick: () => cb.current.onUndo?.() },
      onClose: () => cb.current.onDismiss?.(),
    });
    return undefined;
  }, [undo, show, dismissByKey]);
  useEffect(() => () => dismissByKey("trash-undo"), [dismissByKey]);
}

/* `style` overrides the floating placement — the Reviews ▾ menu (NEW-1) renders this INLINE in its
 * own panel (`position: "static"`), so an undo is offered where the delete was made. */
export function UndoToast({ undo, onUndo, onDismiss, style }) {
  if (!undo) return null;
  return (
    <div role="status" data-testid="trash-undo" style={{ position: "absolute", bottom: 14, right: 14, zIndex: 6, display: "flex", alignItems: "center", gap: 10,
      padding: "9px 14px", borderRadius: 9, background: "var(--surface-raised)", border: "1px solid var(--border-default)",
      boxShadow: "0 4px 16px rgba(0,0,0,0.18)", fontSize: FONT_SIZE.control, color: "var(--text-primary)", ...style }}>
      <span style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        Moved “{undo.title}” to Recently deleted.
      </span>
      <button onClick={onUndo} title="Put it right back"
        style={{ flex: "none", fontSize: 11.5, fontFamily: "inherit", fontWeight: 800, cursor: "pointer", borderRadius: 7, border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)", padding: "3px 12px" }}>Undo</button>
      <button onClick={onDismiss} title="Dismiss" aria-label="Dismiss" style={{ flex: "none", border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, fontWeight: 700, padding: 2 }}>✕</button>
    </div>
  );
}

/* The bin. Rows are soft-deleted doc_reviews — everything (markups, bytes, index) is still intact. */
export function RecentlyDeletedList({ rows, pendingPurge, setPendingPurge, onRestore, onPurge }) {
  return (
    <div data-testid="recently-deleted">
      <div style={{ fontSize: 11.5, color: "var(--text-secondary)", padding: "4px 4px 10px", lineHeight: 1.5 }}>
        Deleted files wait here about 30 days, then clear out on their own. Restore brings
        everything back — the drawing and your markups.
      </div>
      {rows.length === 0 && <div style={{ fontSize: 12.5, color: "var(--text-secondary)", padding: 12 }}>Nothing in Recently deleted.</div>}
      {rows.map((d) => (
        <div key={d.id} data-testid="deleted-row" data-review-id={d.id} style={{ border: "1px solid var(--border-default)", borderRadius: 8, padding: "8px 10px", marginBottom: 6, background: "var(--surface-raised)", display: "flex", alignItems: "center", gap: 9 }}>
          <FileTypeIcon kind={d.kind} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {d.title || d.item || d.sfile || "Untitled"}
            </span>
            <span style={{ display: "block", fontSize: FONT_SIZE.label, color: "var(--text-tertiary)", marginTop: 2 }}>
              Deleted {(() => { try { return new Date(d.deleted_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }); } catch (_) { return ""; } })()}
              {d.project ? ` · ${d.project}` : ""}
            </span>
          </span>
          <button onClick={() => onRestore(d.id)} title="Put this file back in the Library" data-testid="deleted-restore"
            style={{ flex: "none", fontSize: FONT_SIZE.label, fontFamily: "inherit", fontWeight: 700, cursor: "pointer", borderRadius: RADIUS.md, border: "1px solid var(--border-default)", background: "var(--surface-page)", color: "var(--text-primary)", padding: "3px 10px" }}>Restore</button>
          {pendingPurge === d.id ? (
            <span style={{ flex: "none", display: "flex", alignItems: "center", gap: 5, fontSize: FONT_SIZE.label, color: "var(--danger-text)", fontWeight: 700 }}>
              Delete forever — markups too?
              <button onClick={() => onPurge(d.id)} title="Permanently delete this file and its markups" aria-label="Confirm delete forever" data-testid="deleted-purge-confirm" style={{ border: "none", background: "transparent", color: "var(--danger-text)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, fontWeight: 700, padding: 2 }}>✓</button>
              <button onClick={() => setPendingPurge(null)} title="Cancel" aria-label="Cancel" style={{ border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, padding: 2 }}>✕</button>
            </span>
          ) : (
            <button onClick={() => setPendingPurge(d.id)} title="Permanently delete (cannot be undone)" data-testid="deleted-purge"
              style={{ flex: "none", fontSize: FONT_SIZE.label, fontFamily: "inherit", fontWeight: 600, cursor: "pointer", borderRadius: RADIUS.md, border: "1px solid var(--border-default)", background: "transparent", color: "var(--danger-text)", padding: "3px 8px" }}>Delete forever</button>
          )}
        </div>
      ))}
    </div>
  );
}

/* A file row's delete, the same way the Library file list does it (owner direction 2026-10-15: no inline ✕ on file rows,
 * delete lives in the row's ⋯ / right-click menu). NOT armed: a ⋯ that opens `RowDeleteMenu` through `onMenu(x, y)` (the row's own
 * onContextMenu calls the same `onMenu`). Armed (the menu's Delete was picked): the two-step confirm, on its OWN full-width line
 * so the file's name keeps all the room it had (a side-by-side confirm squeezed a long name down to its date — QA 2026-12-14). The
 * 44px coarse-pointer rule covers the ⋯ and the confirm buttons; `.file-row` supplies the hover-only ⋯ (index.css). */
export function DeleteButton({ id, armed, onCancel, onConfirm, onMenu, label = "file" }) {
  if (armed) {
    return (
      <span style={{ flex: "1 0 100%", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 5, fontSize: FONT_SIZE.label, color: "var(--text-secondary)", fontWeight: 700, whiteSpace: "nowrap" }}>
        Move to Recently deleted?
        <button className="trash-del" onClick={() => onConfirm(id)} title="Yes — move it (restorable ~30 days)" aria-label={`Yes, move “${label}” to Recently deleted`} data-testid="trash-confirm" autoFocus
          style={{ border: "none", background: "transparent", color: "var(--danger-text)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, fontWeight: 700, padding: 2 }}>✓</button>
        <button className="trash-del" onClick={onCancel} title="Cancel" aria-label="Cancel" style={{ border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontSize: FONT_SIZE.emphasis, padding: 2 }}>✕</button>
      </span>
    );
  }
  return (
    <button className="trash-del file-kebab" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu?.(r.left, r.bottom); }}
      aria-label={`More actions for “${label}”`} aria-haspopup="menu" title="More actions" data-testid="trash-kebab"
      style={{ flex: "none", border: "none", background: "transparent", cursor: "pointer", color: "var(--text-secondary)", fontSize: FONT_SIZE.display, fontWeight: 700, lineHeight: 1, padding: "2px 7px", borderRadius: RADIUS.md }}>⋯</button>
  );
}

/* The row's ⋯ / right-click menu: one item, Delete (which arms the confirm above). The shared ContextMenu primitive, like the file list's. */
export function RowDeleteMenu({ x, y, title, onClose, onDelete }) {
  return (
    <ContextMenu x={x} y={y} onClose={onClose} minWidth={190} zIndex={5000} className="" role="menu" ariaLabel={`Actions for ${title}`} testId="trash-row-menu" panelStyle={menuPanelStyle}>
      <div style={{ padding: "4px 10px 6px", fontSize: 11, fontWeight: 700, color: "var(--text-tertiary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 260 }}>{title}</div>
      <MenuItem role="menuitem" data-testid="trash-delete" autoFocus onClick={onDelete} style={{ color: "var(--danger-text)" }}>Delete…</MenuItem>
    </ContextMenu>
  );
}
