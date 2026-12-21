// The project menu's team list (live check V2671322, 2026-12-14): a read that has not finished is
// "loading", a read that failed with nothing to show is "failed", and a failed RE-read keeps the list
// already shown for the same account. Pure state rule; the store's fetch is exercised live.
import { describe, it, expect } from "vitest";
import { nextTeamsState } from "../src/workspaces/site-planner/lib/useMyTeams.js";

const loading = { status: "loading", uid: null, teams: [] };
const teams = [{ id: "t1", name: "HIP Houston" }];

describe("nextTeamsState", () => {
  it("a successful read is ready with the list", () => {
    expect(nextTeamsState(loading, { uid: "u1", teams })).toEqual({ status: "ready", uid: "u1", teams });
  });
  it("a successful read with no teams is ready-and-empty, not loading", () => {
    expect(nextTeamsState(loading, { uid: "u1", teams: [] })).toEqual({ status: "ready", uid: "u1", teams: [] });
  });
  it("a failed first read is failed, never ready-with-no-teams", () => {
    expect(nextTeamsState(loading, { uid: "u1", error: new Error("x") })).toEqual({ status: "failed", uid: "u1", teams: [] });
  });
  it("a failed re-read keeps the list already shown for the same account", () => {
    const ready = { status: "ready", uid: "u1", teams };
    expect(nextTeamsState(ready, { uid: "u1", error: new Error("x") })).toBe(ready);
  });
  it("a failed read for a DIFFERENT account never shows the previous account's teams", () => {
    const ready = { status: "ready", uid: "u1", teams };
    expect(nextTeamsState(ready, { uid: "u2", error: new Error("x") })).toEqual({ status: "failed", uid: "u2", teams: [] });
  });
});
