// source-scan: one arm checks TeamPanel's JSX gating (no component-render environment in node); the
// listMembers arms run the real function against a mocked Supabase client.
// B2671376 — an empty roster that has not arrived (or failed) is not an empty team.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const rpc = vi.fn();
vi.mock("../src/shared/supabase/client.js", () => ({ supabase: { rpc: (...a) => rpc(...a) } }));
const { listMembers } = await import("../src/shared/supabase/teams.js");

describe("listMembers (B2671376, LOUD-FAILURE)", () => {
  it("throws when the roster RPC fails instead of answering 'nobody'", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(listMembers("t1")).rejects.toThrow(/list_team_members failed: boom/);
  });
  it("still maps a successful answer", async () => {
    rpc.mockResolvedValueOnce({ data: [{ user_id: "u", role: "admin", first_name: "A", last_name: "B", email: "a@b" }], error: null });
    expect(await listMembers("t1")).toEqual([{ userId: "u", role: "admin", firstName: "A", lastName: "B", email: "a@b", displayName: "A B" }]);
  });
});

describe("TeamPanel waits for the roster (B2671376)", () => {
  const src = readFileSync(new URL("../src/workspaces/site-planner/components/TeamPanel.jsx", import.meta.url), "utf8");
  it("the welcome card and the member count are gated on the roster for THIS team having arrived", () => {
    expect(src).toMatch(/const rosterReady = !!sel && rosterFor === sel;/);
    expect(src).toMatch(/const isNewTeam = rosterReady && isAdmin/);
    expect(src).toMatch(/rosterReady \? countsLine\(memberCount, sharedCount\) : rosterFailed \? "Couldn't load members" : "Loading members…"/);
    expect(src).toMatch(/onApply: \(teamId, m, i\) => \{[^}]*setRosterFor\(teamId\)/);
    expect(src).toMatch(/setRosterFor\(null\); setRosterFailed\(false\);\s*\n\s*loadRoster\(sel\)/);
  });
});
