import { describe, it, expect, vi } from "vitest";
import { pruneHistoryKey, KEEP_SNAPSHOTS } from "../src/workspaces/scheduler/lib/historyPrune.js";

// In-memory fake of the supabase builder over a rows array, with an RLS switch.
function fake(rows, { allowDelete = true, owner = "a" } = {}) {
  const sb = { rows, deletes: 0 };
  sb.from = () => {
    const q = { op: "select", f: {}, ord: null, rng: null };
    const run = () => {
      let r = sb.rows.filter(x => x.key === q.f.key);
      if (q.op === "delete") {
        sb.deletes++;
        if (!allowDelete) return Promise.resolve({ data: [], error: null });
        const hit = r.filter(x => x.user === owner && x.created_at <= q.f.lte);
        sb.rows = sb.rows.filter(x => !hit.includes(x));
        return Promise.resolve({ data: hit.map(x => ({ id: x.id })), error: null });
      }
      r = [...r].sort((x, y) => y.created_at - x.created_at);
      if (q.rng) r = r.slice(q.rng[0], q.rng[1] + 1);
      return Promise.resolve({ data: r.map(x => ({ created_at: x.created_at })), error: null });
    };
    const api = {
      select() { return api; }, delete() { q.op = "delete"; return api; },
      eq(_c, v) { q.f.key = v; return api; }, lte(_c, v) { q.f.lte = v; return api; },
      order() { return api; }, range(a, b) { q.rng = [a, b]; return api; },
      then(res, rej) { return run().then(res, rej); },
    };
    return api;
  };
  return sb;
}
const mk = (key, n, user = "a", idBase = 0) => Array.from({ length: n }, (_, i) => ({ id: idBase + i, key, user, created_at: 1000 - i }));

describe("pruneHistoryKey (B2671488)", () => {
  it("removes rows past the newest 120 and keeps the newest 120", async () => {
    const sb = fake(mk("s:1", 150));
    const r = await pruneHistoryKey(sb, "h", "s:1", { report: vi.fn() });
    expect(r).toEqual({ ok: true, deleted: 30 });
    expect(sb.rows.length).toBe(KEEP_SNAPSHOTS);
    expect(Math.min(...sb.rows.map(x => x.created_at))).toBe(1000 - 119);
  });
  it("leaves other schedules' versions alone", async () => {
    const sb = fake([...mk("s:1", 150), ...mk("s:2", 150, "a", 1000)]);
    await pruneHistoryKey(sb, "h", "s:1", { report: vi.fn() });
    expect(sb.rows.filter(x => x.key === "s:2").length).toBe(150);
  });
  it("a key at or under the limit loses nothing and deletes nothing", async () => {
    const sb = fake(mk("s:1", 120));
    const r = await pruneHistoryKey(sb, "h", "s:1", { report: vi.fn() });
    expect(r).toEqual({ ok: true, deleted: 0 });
    expect(sb.deletes).toBe(0);
    expect(sb.rows.length).toBe(120);
  });
  it("a delete blocked by RLS (0 rows back, no error) is REPORTED, once per key", async () => {
    const report = vi.fn(); const warned = new Set();
    const sb = fake(mk("s:1", 150), { allowDelete: false });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r1 = await pruneHistoryKey(sb, "h", "s:1", { report, warned });
    await pruneHistoryKey(sb, "h", "s:1", { report, warned });
    warn.mockRestore();
    expect(r1.ok).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0][0]).toBe("history-prune-blocked");
    expect(sb.rows.length).toBe(150);
  });
  it("an explicit error from the server is reported too", async () => {
    const report = vi.fn();
    const sb = { from: () => { const a = { select: () => a, eq: () => a, order: () => a, range: () => Promise.resolve({ data: null, error: { message: "boom" } }) }; return a; } };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await pruneHistoryKey(sb, "h", "k", { report });
    expect(r.ok).toBe(false);
    expect(report.mock.calls[0][0]).toBe("history-prune-failed");
  });
});
