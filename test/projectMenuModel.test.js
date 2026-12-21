// source-scan: JSX wiring (which component both doors mount) cannot run in node; this repo has no component-render environment. Live check covers behaviour.
// The ONE project menu (owner 2026-12-14, option A): the row list is a pure model, rendered by ONE component
// (ProjectMenu.jsx) that BOTH doors use. Source-scan parts below: this repo has no component-render environment;
// the live check on planyr.io covers behaviour.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { buildProjectMenu, modelLabels, isProjectPinned, togglePinnedIds, deleteConfirmModel } from "../src/shared/ui/projectMenuModel.js";
import { describeShareResult } from "../src/workspaces/site-planner/lib/shareResultText.js";

const teams = [{ id: "t1", name: "HIP Houston" }, { id: "t2", name: "Bain" }];
const ALL = { status: true, dates: true, share: true, pin: true, rename: true, duplicate: true, delete: true };
const kinds = (m) => m.sections.flatMap((s) => s.rows.map((r) => r.kind));
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("projectMenuModel", () => {
  it("lists every row in one fixed order: status, dates, share, pin, rename, duplicate, delete", () => {
    const m = buildProjectMenu({ name: "Grand Port", status: "active", teams, can: ALL });
    expect(kinds(m)).toEqual(["status", "status", "status", "status", "status", "dates", "shareState", "shareScope", "team", "team", "pin", "rename", "duplicate", "delete"]);
    expect(m.title).toBe("Grand Port");
  });
  it("marks exactly the current status", () => {
    const m = buildProjectMenu({ name: "x", status: "onhold", can: ALL });
    const cur = m.sections[0].rows.filter((r) => r.current).map((r) => r.key);
    expect(cur).toEqual(["onhold"]);
  });
  it("has no ellipsis in any label (owner: no '…' after Rename, Deal dates or Delete project)", () => {
    const m = buildProjectMenu({ name: "x", teamId: "t1", teams, can: ALL });
    for (const l of modelLabels(m)) expect(l).not.toMatch(/…|\.\.\./);
    expect(modelLabels(m)).toEqual(expect.arrayContaining(["Rename", "Deal dates", "Delete project", "Pin to top", "Make private"]));
  });
  it("a team row carries just the team, a shared team shows on, and no row says 'Share'", () => {
    const m = buildProjectMenu({ name: "x", teamId: "t2", teams, can: ALL });
    const rows = m.sections.flatMap((s) => s.rows).filter((r) => r.kind === "team");
    expect(rows).toEqual([{ kind: "team", id: "t1", name: "HIP Houston", on: false }, { kind: "team", id: "t2", name: "Bain", on: true }]);
    expect(kinds(m)).toContain("makePrivate");
  });
  it("Make private appears only while shared (share then unshare round-trips the rows)", () => {
    const shared = buildProjectMenu({ name: "x", teamId: "t1", teams, can: ALL });
    const priv = buildProjectMenu({ name: "x", teamId: null, teams, can: ALL });
    expect(kinds(shared)).toContain("makePrivate");
    expect(kinds(priv)).not.toContain("makePrivate");
    expect(priv.sections.find((s) => s.id === "share").rows[0]).toMatchObject({ kind: "shareState", shared: false });
  });
  it("a non-owner sees a note instead of share actions; no teams means no share block", () => {
    const m = buildProjectMenu({ name: "x", owned: false, teams, can: ALL });
    expect(m.sections.find((s) => s.id === "share").rows).toEqual([{ kind: "note", text: "Shared by a teammate" }]);
    expect(buildProjectMenu({ name: "x", teams: [], can: ALL }).sections.some((s) => s.id === "share")).toBe(false);
  });
  it("while the team list is still loading the share block SAYS so instead of vanishing (V2671322)", () => {
    const m = buildProjectMenu({ name: "x", teams: [], teamsStatus: "loading", can: ALL });
    const share = m.sections.find((s) => s.id === "share");
    expect(share.rows).toHaveLength(1);
    expect(share.rows[0]).toMatchObject({ kind: "note", testId: "project-share-loading" });
    // the block keeps its place between Deal dates and Pin, so the menu does not reshuffle when it lands
    expect(m.sections.map((s) => s.id)).toEqual(["status", "dates", "share", "manage"]);
  });
  it("a team list that failed to load is said out loud, never an empty menu (LOUD-FAILURE)", () => {
    const m = buildProjectMenu({ name: "x", teams: [], teamsStatus: "failed", can: ALL });
    expect(m.sections.find((s) => s.id === "share").rows[0]).toMatchObject({ kind: "note", testId: "project-share-failed" });
    expect(m.sections.find((s) => s.id === "share").rows[0].text).toMatch(/Couldn't load your teams/);
  });
  it("loading/failed notes never appear where the door cannot share", () => {
    for (const teamsStatus of ["loading", "failed"]) {
      const m = buildProjectMenu({ name: "x", teamsStatus, can: { ...ALL, share: false } });
      expect(m.sections.some((s) => s.id === "share")).toBe(false);
    }
  });
  it("the menu reads teams from the shared store, not a per-open fetch that starts empty", () => {
    const menu = src("../src/shared/ui/ProjectMenu.jsx");
    expect(menu).toMatch(/const \{ myUid, myTeams, teamsStatus \} = useMyTeams\(\)/);
    expect(menu).toMatch(/teamsStatus,/);
    const hook = src("../src/workspaces/site-planner/lib/useMyTeams.js");
    expect(hook).toMatch(/useSyncExternalStore\(subscribeTeams/);
    expect(hook).not.toMatch(/useState\(\[\]\)/);
  });
  it("rows a door cannot do are absent, never disabled (Duplicate only where a real duplicate exists)", () => {
    const m = buildProjectMenu({ name: "x", teams, can: { ...ALL, duplicate: false, share: false, status: false } });
    expect(kinds(m)).not.toContain("duplicate");
    expect(kinds(m)).not.toContain("status");
    expect(kinds(m)).not.toContain("team");
  });
  it("pin then unpin round-trips, and an old plan-id pin counts and is cleared", () => {
    const proj = { id: "plan-2", groupId: "grp-1" };
    expect(isProjectPinned([], proj)).toBe(false);
    const pinned = togglePinnedIds(["a"], proj);
    expect(pinned).toEqual(["grp-1", "a"]);
    expect(isProjectPinned(pinned, proj)).toBe(true);
    expect(togglePinnedIds(pinned, proj)).toEqual(["a"]);
    // legacy pin stored under the representative plan's own id
    expect(isProjectPinned(["plan-2"], proj)).toBe(true);
    expect(togglePinnedIds(["plan-2", "a"], proj)).toEqual(["a"]);
  });
  it("delete box B (owner 2026-12-21): notes are ticked and deleted with the project by default", () => {
    const m = deleteConfirmModel({ name: "Cedar Bayou", census: { state: "ready", noteCount: 3, pageCount: 5 } });
    expect(m.intro).toBe("Everything ticked is deleted with “Cedar Bayou”. Untick anything you want to keep.");
    expect(m.rows.map((r) => [r.key, r.checked, r.locked])).toEqual([["plans", true, true], ["notes", true, false]]);
    expect(m.rows[1].detail).toBe("3 notes, 2 subpages");
    expect(m.confirmLabel).toBe("Delete everything");
    expect(m.opts).toEqual({ notes: "delete" });
    expect(m.footer).toBe("Restore from Recently deleted for 30 days.");
  });
  it("unticking Notes keeps them, says where they go, and the button says so", () => {
    const m = deleteConfirmModel({ name: "X", census: { state: "ready", noteCount: 1, pageCount: 1 }, keepNotes: true });
    expect(m.rows[1]).toMatchObject({ checked: false, detail: "1 note" });
    expect(m.confirmLabel).toBe("Delete project, keep notes");
    expect(m.opts).toEqual({ notes: "move-out" });
    expect(m.footer).toMatch(/^The note stays in Notes, under “Not in a project”\. /);
  });
  it("no notes → the short box, no list; an unreadable census is said, and notes are left alone", () => {
    const none = deleteConfirmModel({ name: "X", census: { state: "ready", noteCount: 0, pageCount: 0 } });
    expect(none.rows).toEqual([]);
    expect(none.confirmLabel).toBe("Delete");
    expect(none.opts).toEqual({ notes: "leave" });
    const failed = deleteConfirmModel({ name: "X", census: { state: "failed" } });
    expect(failed.notesUnknown).toBe(true);
    expect(failed.opts).toEqual({ notes: "leave" });
    expect(deleteConfirmModel({ name: "X", unsaved: true }).confirmLabel).toBe("Close");
  });
});

describe("share outcome wording (one for both doors)", () => {
  it("says what happened, never confuses already-shared with absent", () => {
    expect(describeShareResult({ ok: true, outcome: "already", matched: 3, plans: 3, foreign: 0, mismatched: 0 }, { teamId: "t1", label: "A", teamName: "Bain" }).kind).toBe("notice");
    expect(describeShareResult({ ok: true, outcome: "not-found" }, { teamId: "t1" }).kind).toBe("error");
    expect(describeShareResult({ ok: true, outcome: "changed", matched: 3, mismatched: 1 }, { teamId: null }).text).toMatch(/STILL shared/);
    expect(describeShareResult({ ok: false, error: "boom" }, {}).text).toBe("boom");
  });
});

describe("both doors render the one menu", () => {
  const map = src("../src/workspaces/site-planner/MapFinder.jsx");
  const crumb = src("../src/shared/ui/ProjectBreadcrumb.jsx");
  const menu = src("../src/shared/ui/ProjectMenu.jsx");
  it("the Map door and the header door mount ProjectMenu", () => {
    expect(map).toMatch(/<ProjectMenu\b/);
    expect(crumb).toMatch(/<ProjectMenu\b/);
    expect(crumb).toMatch(/lazy\(\(\) => import\("\.\/ProjectMenu\.jsx"\)\)/);
  });
  it("neither door keeps its own copy of a menu row", () => {
    const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const body of [code(map), code(crumb)]) {
      expect(body).not.toContain("Delete project…");
      expect(body).not.toContain("Rename…");
      expect(body).not.toContain("Deal dates…");
      expect(body).not.toContain("✓ Unshare");
    }
    expect(menu).not.toMatch(/Rename…|Deal dates…|Delete project…/);
  });
  it("Status and Deal dates are written by one function pair from both doors", () => {
    const app = src("../src/workspaces/site-planner/SitePlannerApp.jsx");
    expect(app).toMatch(/m\.setProjectStatus\(id, status, siteMetaHooks\)/);
    expect(crumb).toMatch(/m\.setProjectStatus\(id, st, metaHooks\)/);
    expect(crumb).toMatch(/m\.setProjectDates\(id, patch, metaHooks\)/);
  });
  it("one confirm everywhere: the shared Dialog, focus on Cancel, worded by the one model", () => {
    expect(menu).toMatch(/<Dialog onClose=\{onCancel\}/);
    expect(menu).toMatch(/<Button variant="secondary" autoFocus onClick=\{onCancel\}/);
    expect(menu).toContain("deleteConfirmModel(");
    expect(menu).not.toContain("project-delete-move-notes");
    expect(crumb).not.toMatch(/project-delete-confirm/);
  });
  it("pins read through the one helper, so a plan-id pin and a group-id pin are the same pin", () => {
    expect(map).toMatch(/togglePinnedIds\(pinnedIds, project\)/);
    expect(crumb).toMatch(/togglePinnedIds\(pinnedIds, project\)/);
  });
});
