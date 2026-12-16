/* useMyTeams — who is signed in, which teams they belong to, and the account's Sites-panel arrangement load; moved verbatim
 * out of MapFinder.jsx (audit batch L2). `myUid` also feeds the Comps rate-period load and the prefs writer back in MapFinder. */
import { useEffect, useSyncExternalStore } from "react";
import { listMyTeams, currentIdentity } from "./teams.js";
import { loadUserPrefs } from "./userPrefs.js";

/* ── the team list: ONE module-wide store (live check V2671322, 2026-12-14) ─────────────────────────
 * The project menu mounts this hook every time it opens, and each mount used to start from an EMPTY
 * list and fetch it again. The menu model hides "Share with team" while the list is empty, so the
 * first menu opened after a page load (seen on the Map's Sites list and in the Schedule and
 * Spreadsheet headers) silently had no sharing rows, and a failed fetch hid them for good. Now the
 * list lives here once: every mount re-reads it in the background (a team made or left elsewhere
 * shows on the next open), a later open draws the last list at once, and `teamsStatus` says
 * "loading" until the first read for this account lands and "failed" when a read failed with nothing
 * to show, so the menu can SAY so (LOUD-FAILURE). Kept in this file, not a new module, because a new
 * module re-splits the bundle and puts a new chunk on the Site route (perf-bundle-audit). */
let teamsState = { status: "loading", uid: null, teams: [] };
const teamsSubs = new Set();
let teamsInflight = null;
const setTeamsState = (next) => { teamsState = next; teamsSubs.forEach((fn) => fn()); };

/** Pure: the state after a read. A failed RE-read keeps a list already shown for the SAME account;
 *  a failure with nothing to show is "failed", never "ready, no teams". */
export function nextTeamsState(prev, result) {
  if (result.error) {
    if (prev.status === "ready" && prev.uid === result.uid) return prev;
    return { status: "failed", uid: result.uid, teams: [] };
  }
  return { status: "ready", uid: result.uid, teams: result.teams || [] };
}

/** Re-read the signed-in person's teams (one read at a time); resolves to the settled state. */
export function refreshMyTeams() {
  if (teamsInflight) return teamsInflight;
  teamsInflight = (async () => {
    let uid = null;
    try {
      ({ uid } = await currentIdentity());
      // Another account (or signed out) never shows the previous account's list while it loads.
      if (teamsState.uid !== uid && teamsState.status !== "loading") setTeamsState({ status: "loading", uid, teams: [] });
      const teams = uid ? await listMyTeams() : [];
      setTeamsState(nextTeamsState(teamsState, { uid, teams }));
    } catch (e) {
      setTeamsState(nextTeamsState(teamsState, { uid, error: e }));
    } finally {
      teamsInflight = null;
    }
    return teamsState;
  })();
  return teamsInflight;
}
const subscribeTeams = (fn) => { teamsSubs.add(fn); return () => teamsSubs.delete(fn); };
const teamsSnapshot = () => teamsState;

export function useMyTeams() {
  const ts = useSyncExternalStore(subscribeTeams, teamsSnapshot, teamsSnapshot);
  useEffect(() => { refreshMyTeams(); }, []);
  const myUid = ts.uid;
  const myTeams = ts.teams;
  const teamName = (id) => { const t = myTeams.find((x) => x.id === id); return t ? t.name : "a team"; };
  // A caller that just changed teams (made one, joined one) needs a read that STARTS after its change,
  // so a read already in flight is waited out and then a fresh one is made.
  const refreshTeams = async () => { if (teamsInflight) await teamsInflight; await refreshMyTeams(); };
  // B855952/B855953/B855954 — replace the local mirror with the real cross-device Sites-panel
  // arrangement once the account row loads (mirrors SitePlanner.jsx's identical `userPrefs` load).
  // Re-runs once `myUid` resolves from null → a real id (or stays null, signed out — the local
  // mirror / signed-out default is what `loadUserPrefs` already returns for that case).
  useEffect(() => {
    loadUserPrefs(myUid).then(() => { /* the load writes the shared mirror; subscribers re-render */ });
  }, [myUid]);
  return { myUid, myTeams, teamsStatus: ts.status, refreshTeams, teamName };
}
