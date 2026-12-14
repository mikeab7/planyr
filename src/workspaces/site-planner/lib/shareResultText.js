/* shareResultText.js — what to SAY after a share / make-private call (pure; moved out of MapFinder's
 * `doShare` so the Map door and the header door of the one project menu say identical things).
 *
 * Branches on the NAMED outcome, never on a row count (NEW-1: "0 rows changed" is not "0 rows exist" — an
 * already-shared project re-shared writes nothing and answers 0). LOUD-FAILURE: a half-landed write says
 * so, and a half-UNSHARE names the plans that are STILL shared.
 *
 * Returns { kind: "error" | "notice", text, refresh }. `refresh` = the caller should re-read the project list. */
export function describeShareResult(r, { teamId, label = "This project", teamName = "a team" } = {}) {
  if (!r || !r.ok) return { kind: "error", text: (r && r.error) || "Couldn't update sharing.", refresh: false };
  if (r.outcome === "not-found") {
    return { kind: "error", text: "This project isn't in the cloud yet — open it once to sync, then share.", refresh: false };
  }
  if (r.mismatched > 0) {
    return {
      kind: "error",
      text: teamId
        ? `Only part of this project was shared — ${r.mismatched} of ${r.matched} plans didn't take. Try again.`
        : `Only part of this project was made private — ${r.mismatched} of ${r.matched} plans are STILL shared. Try again.`,
      refresh: true,
    };
  }
  if (teamId && r.foreign > 0) {
    return { kind: "error", text: `Shared your ${r.matched} of ${r.plans} plans — the rest belong to a teammate and were left as they are.`, refresh: true };
  }
  return {
    kind: "notice",
    text: teamId
      ? `Shared “${label}”'s site plans with ${teamName} — Notes, Library, Review and Schedule stay private.`
      : `“${label}” is private again — its site plans are no longer shared.`,
    refresh: true,
  };
}

/** Run the share (or make-private when teamId is null) and describe the result. Heavy: loads the sharing
 *  library, so reach it from chrome only through a dynamic import. A chunk that fails to load reads as a
 *  failed share, never a silent success. */
export async function runShare(groupId, teamId, opts = {}) {
  const r = await import("./sharing.js").then(
    ({ shareProject, makeProjectPrivate }) => (teamId ? shareProject(groupId, teamId) : makeProjectPrivate(groupId)),
    (e) => ({ ok: false, error: `Couldn't load the sharing tools: ${(e && e.message) || "network error"}.` }),
  );
  return describeShareResult(r, { teamId, ...opts });
}
