/* Team workspaces I/O (team feature) — read/write teams, membership, and invites in
 * public.teams / public.team_members / public.team_invites (see db/teams.sql). Pure async
 * functions (no React); the Team panel calls these. Mirrors cloudSync.js / profile.js in shape:
 * reuses the app's existing anon Supabase client + auth session — no new client, no keys, no
 * service-role in the browser. RLS scopes everything (you only ever see teams you're in).
 *
 * Roles: 'admin' (manage members + invites) | 'member' (do project work, can't manage people).
 * Invites are keyed by email so you can invite someone who has no account yet — the invite waits
 * and activates when they sign up (signup trigger). Someone who ALREADY has an account answers the
 * invite from the account menu (Accept / Decline — src/app/teamInvites.js); nothing joins them silently.
 */
import { supabase } from "./client.js";

const lower = (s) => (s == null ? "" : String(s)).trim().toLowerCase();
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower(s));

// The signed-in user's id + email (for "an invite addressed to me" checks). Null when signed
// out. Best-effort — never throws.
//
// NEW-1 (a project-open perf report — a cold load fired auth/v1/user SIX times, ~1050ms
// aggregate, for the SAME already-known identity) — `getSession()` reads the session Supabase
// already holds locally (from storage / its own in-memory cache) and costs no network round
// trip; `supabase.auth.getUser()` re-verifies the JWT against the auth SERVER on every call.
// This function is called by several independently-mounted components (MapFinder, SitePlanner,
// CompsPanel, SitePlansSection, sharing.js) to answer nothing more sensitive than "who is signed
// in right now" — every subsequent read/write is still authorized server-side by RLS regardless
// of what this returns, so re-verifying the token here on every call buys nothing but latency.
export async function currentIdentity() {
  if (!supabase) return { uid: null, email: null };
  try {
    const { data } = await supabase.auth.getSession();
    const u = data && data.session && data.session.user;
    return { uid: u ? u.id : null, email: u ? lower(u.email) : null };
  } catch (_) { return { uid: null, email: null }; }
}

// A Supabase error meaning an RPC isn't deployed yet (DB not migrated to that function).
const isMissingFunction = (error) => {
  const msg = String((error && error.message) || "").toLowerCase();
  return (error && error.code === "PGRST202") || msg.includes("could not find the function") ||
    (msg.includes("function") && msg.includes("does not exist"));
};

// Create a team and make the creator its first admin. Returns { ok, teamId, error }.
// Preferred path: the create_team RPC (SECURITY DEFINER) does both inserts atomically and
// bypasses RLS — required because a plain INSERT ... .select() on public.teams is blocked by
// the "members read team" SELECT policy (the creator isn't a member yet). Falls back to the
// legacy two-step insert only when the RPC isn't deployed, so an un-migrated DB still degrades.
export async function createTeam(name) {
  if (!supabase) return { ok: false, error: "Cloud not configured." };
  const { uid } = await currentIdentity();
  if (!uid) return { ok: false, error: "Sign in to create a team." };
  const clean = (name == null ? "" : String(name)).trim();
  if (!clean) return { ok: false, error: "Give the team a name." };

  const rpc = await supabase.rpc("create_team", { p_name: clean });
  if (!rpc.error && rpc.data) return { ok: true, teamId: rpc.data };
  if (rpc.error && !isMissingFunction(rpc.error)) {
    return { ok: false, error: rpc.error.message || "Couldn't create the team." };
  }

  // Legacy fallback (RPC not yet in this DB): two-step insert.
  const { data, error } = await supabase.from("teams").insert({ name: clean, created_by: uid }).select("id").single();
  if (error || !data) return { ok: false, error: (error && error.message) || "Couldn't create the team." };
  const teamId = data.id;
  const { error: mErr } = await supabase.from("team_members").insert({ team_id: teamId, user_id: uid, role: "admin", added_by: uid });
  if (mErr) return { ok: false, error: mErr.message, teamId }; // team exists but membership failed — surface it
  return { ok: true, teamId };
}

// Teams the signed-in user belongs to, with their own role in each. Newest first.
// Returns [{ id, name, role, created_by, created_at }]. Throws on a real fetch error (caller
// distinguishes "no teams" from "offline"), matching cloudList.
//
// Preferred path: the list_my_teams RPC (SECURITY DEFINER) joins team_members→teams server-side,
// immune to PostgREST's embedded-join relationship cache (which can transiently 404 right after
// the tables change, making a just-created team vanish). Falls back to the embedded join only
// when the RPC isn't deployed yet.
const mapTeamRows = (rows) => (rows || [])
  .map((r) => ({ id: r.id, name: r.name, role: r.role, created_by: r.created_by, created_at: r.created_at }))
  .sort((a, b) => (new Date(b.created_at || 0)) - (new Date(a.created_at || 0)));

const schemaNotReady = (error) => {
  const msg = String((error && error.message) || "").toLowerCase();
  return /does not exist|schema cache|could not find|relationship/i.test(msg) ||
    error.code === "42P01" || error.code === "42703" || error.code === "PGRST200";
};

export async function listMyTeams() {
  if (!supabase) return [];
  const { uid } = await currentIdentity();
  if (!uid) return [];

  const rpc = await supabase.rpc("list_my_teams");
  if (!rpc.error) return mapTeamRows(rpc.data);
  if (!isMissingFunction(rpc.error)) {
    if (schemaNotReady(rpc.error)) return []; // tables not migrated yet → "no teams"
    throw new Error(rpc.error.message || "couldn't load teams");
  }

  // Legacy fallback (RPC not deployed): embedded join. RLS returns only teams I'm in.
  const { data, error } = await supabase
    .from("team_members")
    .select("role, team:teams(id, name, created_by, created_at)")
    .eq("user_id", uid);
  if (error) {
    if (schemaNotReady(error)) return [];
    throw new Error(error.message || "couldn't load teams");
  }
  return mapTeamRows((data || [])
    .filter((r) => r && r.team)
    .map((r) => ({ id: r.team.id, name: r.team.name, role: r.role, created_by: r.team.created_by, created_at: r.team.created_at })));
}

// Roster of a team (name + email + role), via the SECURITY DEFINER RPC so we don't open
// profiles to teammates. Returns [{ userId, role, firstName, lastName, email, displayName }].
export async function listMembers(teamId) {
  if (!supabase || !teamId) return [];
  const { data, error } = await supabase.rpc("list_team_members", { p_team: teamId });
  // QA 2026-12-14 (B2671376) — LOUD-FAILURE: a failed roster read used to return [] and the Team
  // panel then said "0 members" with the new-team welcome, as if the team were empty. Throw so the
  // caller says it could not load (TeamPanel's roster loader shows its error; editorNames falls back).
  if (error) throw new Error(`list_team_members failed: ${error.message || error.code || "unknown error"}`);
  return (data || []).map((r) => {
    const name = [r.first_name, r.last_name].filter(Boolean).join(" ").trim();
    return { userId: r.user_id, role: r.role, firstName: r.first_name || null, lastName: r.last_name || null,
      email: r.email || null, displayName: name || r.email || "Teammate" };
  });
}

// Open invites for a team — admins only (RLS): not yet accepted, including ones the invitee DECLINED
// (so the inviter sees that outcome; accepted ones leave this list and appear in the roster). Returns
// [{ id, email, role, createdAt, lastSentAt, declinedAt }]. lastSentAt (db/team_invite_email.sql) and
// declinedAt (db/team_invite_inbox.sql) are null when never emailed / not declined — or when that
// migration hasn't been run yet, in which case the column is simply not asked for, so the roster
// still loads.
export async function listInvites(teamId) {
  if (!supabase || !teamId) return [];
  const q = (cols) => supabase.from("team_invites").select(cols)
    .eq("team_id", teamId).is("claimed_at", null).order("created_at", { ascending: false });
  let { data, error } = await q("id, email, role, created_at, claimed_at, last_sent_at, declined_at");
  if (error) ({ data, error } = await q("id, email, role, created_at, claimed_at, last_sent_at"));
  if (error) ({ data, error } = await q("id, email, role, created_at, claimed_at"));
  if (error) return [];
  return (data || []).map((r) => ({ id: r.id, email: r.email, role: r.role, createdAt: r.created_at, lastSentAt: r.last_sent_at || null, declinedAt: r.declined_at || null }));
}

// Ask the server to email this pending invite (NEW-1). The server throttles (one send per invite
// per minute) and holds the provider key; the browser only sends the bearer token.
// Returns { ok, throttled?, retryAfterSeconds?, error? } — never throws.
export async function sendInviteEmail(teamId, email) {
  if (!supabase || !teamId) return { ok: false, error: "Cloud not configured." };
  try {
    // Lazy on purpose: this module rides the Site route, and a static import would add the helper as its own chunk to a plain Site load.
    const { authedFetch, signInMessage, apiErrorText } = await import("../auth/apiAuth.js");
    const r = await authedFetch("/api/team/invite-email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ teamId, email: lower(email) }),
    }, { client: supabase });
    // NEW-1 (2026-11-10): a dead sign-in is said in plain words, never the server's "Invalid or expired session (403)." or "HTTP 401".
    if (r.signIn) return { ok: false, signIn: true, error: signInMessage("send the invitation email") };
    if (!r.resp) return { ok: false, error: "Couldn't reach Planyr — check your connection." };
    const resp = r.resp;
    let jr = {}; try { jr = await resp.json(); } catch (_) { /* keep */ }
    if (resp.ok && jr.ok) return { ok: true };
    if (resp.status === 429) return { ok: false, throttled: true, retryAfterSeconds: jr.retryAfterSeconds || 60, error: "Just sent — try again in a minute." };
    return { ok: false, error: apiErrorText(resp.status, jr.error, { action: "send the invitation email" }) };
  } catch (e) { return { ok: false, error: (e && e.message) || "Network error." }; }
}

// Invite a person by email (admin action) and email them. The email is lower-cased; one open invite per
// team+email (unique constraint). If they already have an account the invite waits in their account
// menu for Accept / Decline; if not, the signup trigger adds them when they register. Returns { ok, error }.
export async function inviteByEmail(teamId, email, role = "member") {
  if (!supabase || !teamId) return { ok: false, error: "Cloud not configured." };
  const e = lower(email);
  if (!isEmail(e)) return { ok: false, error: "Enter a valid email address." };
  const r = role === "admin" ? "admin" : "member";
  // NEW-1 (invite inbox): inviting someone who DECLINED starts a fresh invite. team_invites has no
  // UPDATE policy (so the upsert below could not reset the declined row), but an admin may delete it.
  // Best-effort: on a database without declined_at this matches nothing / errors harmlessly.
  await supabase.from("team_invites").delete().eq("team_id", teamId).eq("email", e).not("declined_at", "is", null);
  const { error } = await supabase.from("team_invites").upsert(
    { team_id: teamId, email: e, role: r }, { onConflict: "team_id,email" });
  if (error) return { ok: false, error: error.message };
  // NEW-1: the row is saved either way; the email is a separate step whose failure is reported
  // (emailed:false) without undoing the invite.
  const sent = await sendInviteEmail(teamId, e);
  return { ok: true, emailed: sent.ok, emailError: sent.ok ? null : sent.error };
}

// Resend a PENDING invite's email (admin action). Creates NO row — the invite already exists; this
// only asks the server to send the email again (server-throttled, see sendInviteEmail).
// Returns { ok, throttled?, error? }.
export async function resendInvite(teamId, email) {
  if (!isEmail(email)) return { ok: false, error: "Enter a valid email address." };
  return sendInviteEmail(teamId, email);
}

// Change a member's role (admin action). Returns { ok, error }.
export async function setRole(teamId, userId, role) {
  if (!supabase || !teamId || !userId) return { ok: false, error: "missing args" };
  const r = role === "admin" ? "admin" : "member";
  const { error } = await supabase.from("team_members").update({ role: r }).eq("team_id", teamId).eq("user_id", userId);
  return { ok: !error, error: error ? error.message : null };
}

// Remove a member (admin action). Returns { ok, error }.
export async function removeMember(teamId, userId) {
  if (!supabase || !teamId || !userId) return { ok: false, error: "missing args" };
  const { error } = await supabase.from("team_members").delete().eq("team_id", teamId).eq("user_id", userId);
  return { ok: !error, error: error ? error.message : null };
}

// Cancel a pending invite (admin action). Returns { ok, error }.
export async function cancelInvite(inviteId) {
  if (!supabase || !inviteId) return { ok: false, error: "missing args" };
  const { error } = await supabase.from("team_invites").delete().eq("id", inviteId);
  return { ok: !error, error: error ? error.message : null };
}

// Leave a team (self). Returns { ok, error }.
export async function leaveTeam(teamId) {
  if (!supabase || !teamId) return { ok: false, error: "missing args" };
  const { uid } = await currentIdentity();
  if (!uid) return { ok: false, error: "Not signed in." };
  const { error } = await supabase.from("team_members").delete().eq("team_id", teamId).eq("user_id", uid);
  return { ok: !error, error: error ? error.message : null };
}

// Rename a team (admin action). Relies on the "admins update team" RLS policy. Returns { ok, error }.
export async function renameTeam(teamId, name) {
  if (!supabase || !teamId) return { ok: false, error: "missing args" };
  const clean = (name == null ? "" : String(name)).trim();
  if (!clean) return { ok: false, error: "Give the team a name." };
  const { error } = await supabase.from("teams").update({ name: clean }).eq("id", teamId);
  return { ok: !error, error: error ? error.message : null };
}

// Delete a team (admin action). Relies on the "admins delete team" RLS policy. FK cascades remove
// memberships + invites; shared projects revert to private (team_id → null, on delete set null), so
// no project data is lost. Returns { ok, error }.
export async function deleteTeam(teamId) {
  if (!supabase || !teamId) return { ok: false, error: "missing args" };
  const { error } = await supabase.from("teams").delete().eq("id", teamId);
  return { ok: !error, error: error ? error.message : null };
}
