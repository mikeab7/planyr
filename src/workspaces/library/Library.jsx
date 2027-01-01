/* Library — the project document library workspace.
 *
 * File storage used to live INSIDE Review (FileBrowser was Review's landing screen),
 * which overloaded a module whose job is marking up one drawing. The Library is now its
 * own top-level tab, and since the B650 unification it is ONE view per project (owner
 * call, 2026-07-05 — no Files/Folders tab split):
 *
 *   • LEFT — the project's REAL folder tree (FolderTree, embedded): the standard
 *     01. Hillwood … 12. Bldg Acq skeleton the user edits (add / rename / move / delete),
 *     mirrored one-way into Google Drive. Selecting a folder filters the file list.
 *   • RIGHT — the file list + drop zone + upload tray + "needs filing" holding area
 *     (FileBrowser in folder mode). Files display inside the SAME tree folders the server
 *     files their bytes into (Design → Drawings → discipline → Current/Archive), via one
 *     shared resolver — the screen and Drive can't disagree.
 *
 * Cross-project ("All projects") browsing keeps the classic derived category tree — a
 * folder tree belongs to one project. Clicking a file opens it in Review (cross-workspace,
 * via the Shell's onOpenReviewInDocReview intent).
 *
 * The file-storage data layer (reviewStore / auto-filing / file-facts index) stays in
 * doc-review/lib — it is project-scoped and canvas-independent, and both Review (canvas
 * persistence) and the Library (browsing/filing) legitimately share it. Lazy-loaded by
 * the shell, so opening Review never pulls the Library in and vice-versa.
 */
import { useProjectName } from "../../shared/names/names.js";
import { isFileDrag, dropWasHandled, markDropHandled } from "../../shared/files/fileDrag.js";
import { useCallback, useEffect, useRef, useState } from "react";
import AppHeader from "../../shared/ui/AppHeader.jsx";
import FileBrowser from "./components/FileBrowser.jsx";
import FolderTree from "./components/FolderTree.jsx";
import LibraryHome from "./components/LibraryHome.jsx";
import { autofilingProvider } from "../doc-review/lib/autofiling.js";
import { cloudReady, listProjects as listCloudProjects } from "../doc-review/lib/reviewStore.js";
import { onAuthChange, getUser } from "../site-planner/lib/auth.js";
import { listProjects as listLocalProjects } from "../../shared/projects/projects.js";
import { runOrganizer } from "./lib/organizerRun.js";
import { listPins, applyPendingPins, addPin, removePin, isPinned, subscribePins, migrateLocalPinsToCloud } from "../../shared/pins/pinStore.js";

// One-time account migration marker (B663): "this account's existing projects were organized
// into the standard tree on this device". Everything the migration does is idempotent server-
// side, so a fresh device re-running it is harmless — the marker only avoids wasted work.
const MIGRATE_KEY = (uid) => `planyr:treeMigrateV1:${uid}`;
// StrictMode double-mount / remount guard — PER ACCOUNT, so signing out and into a different
// account in the same tab still runs that account's one-time migration.
const migrationStartedFor = new Set();

// One-time "move this device's local pins into the cloud" marker (B675) — same per-account
// shape as MIGRATE_KEY. Pins used to live per-device in localStorage; the first time an
// account opens the Library signed-in, its local pins are copied up to the cloud `pins`
// table (non-destructive + idempotent) so they follow the account from then on.
const PINS_MIGRATE_KEY = (uid) => `planyr:pinsMigrateV1:${uid}`;
const pinsMigrationStartedFor = new Set();

export default function Library({
  shellModule, onShellSwitch, authControl, accountActive = false, onGoDashboard, onNewProject,
  onOpenReviewInDocReview,
  // NEW-1 (2026-11-09) — opens the app's sign-in panel; the organizer banner offers it when the cause is the sign-in.
  onOpenAuth,
  // The active project comes from the URL route (Work Item A) so it survives a module
  // switch; `projectId` is the route's Site-group id (null = pick-a-project), `crossProject`
  // is the all-projects browse mode, and `onNavigate` writes the hash to change either.
  projectId = null, onNavigate, crossProject = false,
  // ORG SCOPE (NEW-1) — the route's org flag, uniform with `projectId`/`crossProject`.
  org: orgScope = false, onSelectOrg,
  // Keep-alive: false while mounted but hidden. Returning revalidates the file list cheaply.
  isActive = true,
} = {}) {
  // Cloud-readiness drives whether the browser can list files (it lives in the account).
  // Re-checks on auth changes so a sign-in/out flips the surface without a reload.
  const [signedIn, setSignedIn] = useState(false);
  const [uid, setUid] = useState(null);
  useEffect(() => {
    let live = true;
    const r = () => cloudReady().then(async (v) => {
      if (!live) return;
      setSignedIn(v);
      try { const u = await getUser(); if (live) setUid((u && u.id) || null); } catch (_) { if (live) setUid(null); }
    });
    r();
    const off = onAuthChange(r);
    return () => { live = false; off && off(); };
  }, []);

  // Pinned folders/files (Library Home). One live list here feeds the ☆ toggles in the
  // folder tree + file cards AND the Home surface (which subscribes on its own too).
  const [pins, setPins] = useState([]);
  useEffect(() => {
    let live = true;
    // A cloud read failure REJECTS (distinct from an empty account) — keep the last-known
    // pins rather than blanking the ☆ state on a transient blip / offline tab-focus refetch.
    const load = (op) => (op ? Promise.resolve(live && setPins((cur) => applyPendingPins(cur, [op]))) : listPins(uid).then((p) => { if (live) setPins(p); }))
      .catch(() => { /* transient cloud read failure (already reported to telemetry): keep prior */ });
    load();
    const off = subscribePins(load);
    return () => { live = false; off(); };
  }, [uid]);
  // The star flips to the opposite of what is on screen (add / remove are both idempotent) — no read before it moves.
  const flipPin = useCallback((pin) => { (isPinned(pins, pin) ? removePin : addPin)(uid, pin); }, [uid, pins]);
  const onTogglePinFolder = useCallback((node) => flipPin({ type: "folder", id: node.id, projectId, label: node.name || "Folder" }), [flipPin, projectId]);
  const onTogglePinFile = useCallback((f) => flipPin({ type: "file", id: f.id, projectId: f.projectId || projectId || null, label: f.title || f.item || "Drawing" }), [flipPin, projectId]);

  // One-time local → cloud pin migration (B675), mirroring the B663 tree-migration marker.
  // The first time an account opens the Library signed-in, copy this device's local pins up
  // to the cloud so they follow the account. Non-destructive + idempotent (the store upserts),
  // so an interrupted run safely retries next open. The marker is written ONLY on a clean run
  // (failed === 0) AND only if the same account is still signed in (identity re-check).
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    (async () => {
      let mid = null;
      try { const u = await getUser(); mid = u && u.id; } catch (_) { /* keep null */ }
      if (!live || !mid || pinsMigrationStartedFor.has(mid)) return;
      let done = null;
      try { done = localStorage.getItem(PINS_MIGRATE_KEY(mid)); } catch (_) { done = null; }
      if (done) return;
      pinsMigrationStartedFor.add(mid);
      let res = { failed: 1 };
      try { res = await migrateLocalPinsToCloud(mid); } catch (_) { res = { failed: 1 }; }
      // Same-account re-check: a different account signing in mid-run must not get this
      // account's done-marker (mirrors the folders migration identity pin).
      let stillSame = false;
      try { const u = await getUser(); stillSame = !!u && u.id === mid; } catch (_) { stillSame = false; }
      if (res && res.failed === 0 && stillSame) {
        try { localStorage.setItem(PINS_MIGRATE_KEY(mid), new Date().toISOString()); } catch (_) { /* harmless re-run later */ }
      } else if (res && res.failed > 0) {
        // A partial/failed run left some pins only in the local bucket (invisible while
        // signed in, since listPins reads cloud-only). Release the in-session guard so a
        // remount / re-focus retries this account WITHOUT waiting for a full page reload.
        pinsMigrationStartedFor.delete(mid);
      }
    })();
    return () => { live = false; };
  }, [signedIn]);

  // Unified-view wiring: FolderTree publishes its rows up; FileBrowser places files by those
  // rows and publishes rolled-up per-folder counts back down. Selection filters the list.
  const [folderRows, setFolderRows] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState(null); // null = All files
  const [folderCounts, setFolderCounts] = useState(null); // Map folderId → n (null key = total)
  const onRowsChange = useCallback((rows) => setFolderRows(rows), []);
  const onFolderCounts = useCallback((counts) => setFolderCounts(counts), []);

  // Folder-row drops (B699): the tree's rows hand a raw drop event across to FileBrowser's
  // ingest pipeline through this ref (FileBrowser registers its handler on mount), and the
  // hovered-folder label rides state so the drop overlay pill can name the real target.
  const treeDropRef = useRef(null);
  const registerTreeDrop = useCallback((fn) => { treeDropRef.current = fn; }, []);
  const onTreeFileDrop = useCallback((folderId, e) => { treeDropRef.current?.(folderId, e); }, []);
  const [treeDragTarget, setTreeDragTarget] = useState(null);
  // Every rail click bumps this — even re-selecting the same folder — so FileBrowser can
  // clear an active search/holding view (a click that changes nothing reads as broken).
  const [navTick, setNavTick] = useState(0);
  const onSelectFolder = useCallback((id) => { setSelectedFolderId(id); setNavTick((t) => t + 1); }, []);

  // Selection is per project — switching projects resets to "All files".
  useEffect(() => { setSelectedFolderId(null); setFolderRows([]); setFolderCounts(null); }, [projectId]);

  // A pinned-folder click from Home lands in two steps: navigate to the folder's project,
  // then select the folder once its tree rows publish. The pending id rides a ref so the
  // reset effect above (which clears selection on the project change) can't wipe it.
  const pendingSelectRef = useRef(null);
  useEffect(() => {
    const want = pendingSelectRef.current;
    if (!want || !folderRows.length) return;
    pendingSelectRef.current = null;
    const row = folderRows.find((r) => r.id === want && !r.trashed);
    // Folder gone (deleted since it was pinned): fall to "All files" — the project still
    // opens, and the pin card on Home is where the user unpins it.
    setSelectedFolderId(row ? want : null);
  }, [folderRows]);
  const openPinnedFolder = useCallback(({ projectId: pid, folderId }) => {
    if (!pid || !folderId) return;
    pendingSelectRef.current = folderId;
    onNavigate?.({ projectId: pid, cross: false, org: false });
  }, [onNavigate]);

  // A selection must never point at a deleted/vanished folder (B662 review #6): deleting the
  // selected folder — or an ancestor — republishes rows without it; fall back to "All files"
  // instead of filtering the list by a ghost.
  useEffect(() => {
    if (selectedFolderId == null || !folderRows.length) return;
    const row = folderRows.find((r) => r.id === selectedFolderId);
    if (!row || row.trashed) setSelectedFolderId(null);
  }, [folderRows, selectedFolderId]);

  // ── One-time migration (B663, owner-requested): organize EVERY existing project into the
  // standard tree + move its already-uploaded files into the right Drive folders. Runs once
  // per account (marker), automatically, the first time the Library opens signed-in; honest
  // progress + a Retry on failure (LOUD-FAILURE — never a silent half-migration).
  const [migrate, setMigrate] = useState({ status: "idle", text: "", signIn: false });
  const runMigration = useCallback(async () => {
    // Pin the identity for the whole run (B663 review #9): the walk stops — and the done-
    // marker is never written — if a different account signs in mid-run.
    let uid = null;
    try { const u = await getUser(); uid = u && u.id; } catch (_) { /* keep null */ }
    if (!uid) return;
    const sameUser = async () => {
      try { const u = await getUser(); return !!u && u.id === uid; } catch (_) { return false; }
    };
    setMigrate({ status: "running", text: "Organizing your projects into folders…" });
    let projects = [];
    try { projects = await listCloudProjects(); } catch (_) { projects = []; }
    // Zero projects = either a truly empty account or a FAILED listing (listProjects swallows
    // errors into []). Either way there is nothing safe to celebrate and nothing was done —
    // do NOT write the permanent marker, do NOT claim success (B663 review #2). The next
    // Library open re-checks cheaply.
    if (!projects.length) { setMigrate({ status: "idle", text: "" }); return; }
    const out = await runOrganizer({
      projects, uid, checkIdentity: sameUser,
      markDone: (id) => { try { localStorage.setItem(MIGRATE_KEY(id), new Date().toISOString()); } catch (_) { /* full/blocked storage just means a harmless re-run later */ } },
      onProgress: ({ index, total, project, phase, mirrorDone, mirrorTotal, moved }) => {
        const step = `${index + 1} of ${total}`;
        const detail = phase === "mirror" && mirrorTotal ? ` — mirroring folders ${mirrorDone} of ${mirrorTotal}`
          : phase === "files" ? ` — moving files${moved ? ` (${moved})` : "…"}` : "";
        setMigrate({ status: "running", text: `Organizing ${project} (${step})${detail}` });
      },
    });
    if (out.status === "error") {
      // NEW-1 — plain words only (the technical lines go to telemetry, never the banner). The server has already
      // been asked twice by the time we get here (shared/auth/apiAuth.js refreshes the sign-in and retries once).
      const r = out.result;
      try { import("../../shared/telemetry/clientErrors.js").then((m) => m.reportClientEvent("library-organizer-failed", "one-time folder organizer did not finish", { authExpired: !!r.authExpired, errors: (r.errors || []).slice(0, 3) })).catch(() => {}); } catch (_) { /* telemetry never blocks the banner */ }
      // A sign-in problem must not leave this account marked "started": signing in again re-runs the organizer by itself.
      if (r.authExpired) migrationStartedFor.delete(uid);
    }
    setMigrate({ status: out.status, text: out.text, signIn: out.signIn });
  }, []);
  // Signing in (again) is the cure for an expired sign-in: re-check, and the effect below re-runs the organizer.
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => onAuthChange((event) => { if (event === "SIGNED_IN") setAuthTick((n) => n + 1); }), []);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    (async () => {
      let uid = null;
      try { const u = await getUser(); uid = u && u.id; } catch (_) { /* keep null */ }
      // Per-ACCOUNT session guard (not per component instance): a second account signing in
      // on the same mounted Library still gets its own one-time run (B663 review #6).
      if (!live || !uid || migrationStartedFor.has(uid)) return;
      let done = null;
      try { done = localStorage.getItem(MIGRATE_KEY(uid)); } catch (_) { done = null; }
      if (done) return;
      migrationStartedFor.add(uid);
      runMigration();
    })();
    return () => { live = false; };
  }, [signedIn, runMigration, authTick]);

  // The breadcrumb project name resolves from the local site list (instant; the per-user
  // cloud cache feeds it), falling back to the id. { id, name } | null.
  // ONE source of truth for the name (shared/names) — re-reads on every rename, from any door.
  const projectName = useProjectName(projectId, "");
  const libraryProject = projectId ? { id: projectId, name: projectName || "Untitled project" } : null;

  // Folder mode only makes sense with a project + signed in; FileBrowser gates its own
  // signed-out / pick-a-project states, so the rail simply doesn't mount there.
  const folderMode = !crossProject && !!projectId && signedIn;

  // A file dropped on the Library HOME (no project open, so no FileBrowser to take it) is refused
  // out loud — the browser's own drop action (a download) is already blocked by the shared guard,
  // and a silent no-op would read as the drop being lost (NEW-1).
  const atHome = signedIn && !projectId && !crossProject && !orgScope;
  const [homeDrop, setHomeDrop] = useState(null);
  useEffect(() => {
    if (!atHome || !isActive) { setHomeDrop(null); return undefined; }
    const h = (e) => {
      if (!isFileDrag(e) || dropWasHandled(e)) return;
      markDropHandled(e);
      const names = Array.from(e.dataTransfer?.files || []).map((f) => f.name).filter(Boolean);
      setHomeDrop(`Couldn't add ${names.length === 1 ? `“${names[0]}”` : names.length ? `${names.length} files` : "that"} — open a project first (pick one below), then drop it there.`);
    };
    window.addEventListener("drop", h);
    return () => window.removeEventListener("drop", h);
  }, [atHome, isActive]);

  return (
    <div data-testid="library-root" style={{ height: "100%", display: "flex", flexDirection: "column", background: "var(--surface-page)", position: "relative" }}>
      <AppHeader
        module={shellModule || "library"}
        onSwitch={onShellSwitch}
        onDashboard={onGoDashboard}
        currentProject={libraryProject}
        cross={crossProject}
        // ORG SCOPE (NEW-1) — the crumb reads "Organization" while this is true.
        org={orgScope}
        onSelectOrg={onSelectOrg}
        // cross:false is load-bearing: navigate() MERGES with the live route, and
        // buildHash DROPS projectId while cross is true — without it, picking a project
        // from the breadcrumb in "All projects" mode was a silent no-op. org:false clears
        // Organization the same way when a real project is picked instead.
        onSelectProject={(id) => onNavigate?.({ projectId: id, cross: false, org: false })}
        onNewProject={onNewProject}
        authControl={authControl}
        accountActive={accountActive}
        // The Library is a file browser with per-file / per-row operations and NO single-active-
        // editor read-only lock — two tabs can both use it safely — so the B313 "only one tab can
        // edit; the others are read-only until you take over editing there" banner is FALSE here and
        // must not show. (multiEditOk = the caller supports concurrent editing; see AppHeader.)
        multiEditOk
      />

      {homeDrop && (
        <div role="alert" data-testid="library-home-drop-notice" style={{
          flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "6px 14px", fontSize: 12,
          borderBottom: "1px solid var(--warn-border)", color: "var(--warn-text)", background: "var(--warn-bg)",
        }}>
          <span style={{ flex: 1, minWidth: 0 }}>{homeDrop}</span>
          <button onClick={() => setHomeDrop(null)} title="Dismiss" style={{ flex: "none", border: "none", background: "none", color: "var(--warn-text)", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>✕</button>
        </div>
      )}

      {migrate.status !== "idle" && (
        <div role={migrate.status === "error" ? "alert" : "status"} style={{
          flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "6px 14px", fontSize: 12,
          borderBottom: "1px solid var(--border-default)",
          color: migrate.status === "error" ? "var(--danger-text)" : migrate.status === "done" ? "var(--text-secondary)" : "var(--text-secondary)",
          background: "var(--surface-raised)",
        }}>
          <span>{migrate.status === "running" ? "↻" : migrate.status === "done" ? "✓" : "⚠"}</span>
          <span style={{ flex: 1, minWidth: 0 }}>{migrate.text}</span>
          {migrate.status === "error" && migrate.signIn && onOpenAuth && (
            <button onClick={onOpenAuth} data-testid="library-organizer-signin" style={{ flex: "none", border: "none", background: "none", color: "var(--accent-library-text)", cursor: "pointer", font: "inherit", fontWeight: 700 }}>Sign in</button>
          )}
          {migrate.status === "error" && (
            <button onClick={runMigration} style={{ flex: "none", border: "none", background: "none", color: "var(--accent-library-text)", cursor: "pointer", font: "inherit", fontWeight: 700 }}>Retry</button>
          )}
          {migrate.status === "done" && (
            <button onClick={() => setMigrate({ status: "idle", text: "" })} title="Dismiss" style={{ flex: "none", border: "none", background: "none", color: "var(--text-tertiary)", cursor: "pointer", fontSize: 13 }}>✕</button>
          )}
        </div>
      )}

      <div data-testid={folderMode ? "library-unified" : undefined} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {signedIn && !projectId && !crossProject && !orgScope ? (
          // The Library HOME (owner request, 2026-07-05): pinned folders/files + recent
          // drawings + project cards — replaces the bare "pick a project" dead end.
          <LibraryHome
            uid={uid}
            active={isActive}
            onOpenFile={(row) => onOpenReviewInDocReview?.(row)}
            onOpenHistory={(row) => onOpenReviewInDocReview?.(row, { history: true })}
            onOpenFolder={openPinnedFolder}
            onPickProject={(id) => onNavigate?.({ projectId: id, cross: false, org: false })}
          />
        ) : (
        <FileBrowser
          projectId={projectId}
          projectName={projectName}
          signedIn={signedIn}
          isActive={isActive}
          cross={crossProject}
          orgScope={orgScope}
          indexProvider={autofilingProvider}
          // Click a file → open it in Review (cross-workspace). The Shell intent switches the
          // tab AND hands Review the row, which DocReview's docIntent effect consumes on mount.
          onOpenReview={(row) => onOpenReviewInDocReview?.(row)}
          onOpenHistory={(row) => onOpenReviewInDocReview?.(row, { history: true })}
          onNavigate={onNavigate}
          folderMode={folderMode}
          folderRows={folderRows}
          selectedFolderId={selectedFolderId}
          onFolderCounts={onFolderCounts}
          pinnedFileIds={new Set(pins.filter((p) => p.type === "file").map((p) => p.id))}
          onTogglePinFile={onTogglePinFile}
          registerTreeDrop={registerTreeDrop}
          treeDragTarget={treeDragTarget}
          navTick={navTick}
          folderRail={folderMode ? (
            <FolderTree
              embedded
              projectId={projectId}
              signedIn={signedIn}
              onOpenAuth={onOpenAuth}
              projectName={projectName}
              selectedId={selectedFolderId}
              onSelect={onSelectFolder}
              onRowsChange={onRowsChange}
              fileCounts={folderCounts}
              pinnedIds={new Set(pins.filter((p) => p.type === "folder").map((p) => p.id))}
              onTogglePin={onTogglePinFolder}
              onFileDrop={onTreeFileDrop}
              onDragTarget={setTreeDragTarget}
            />
          ) : null}
        />
        )}
      </div>
    </div>
  );
}
