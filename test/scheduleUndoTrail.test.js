import { describe, it, expect } from "vitest";
import { canon, trailRows, nextDifferent, TRAIL_DAYS } from "../src/workspaces/scheduler/page/undoTrail.js";

const DAY = 86400000;
const now = Date.parse("2026-12-16T12:00:00Z");
const iso = (daysAgo) => new Date(now - daysAgo * DAY).toISOString();

describe("canon", () => {
  it("ignores key order (jsonb reorders keys)", () => {
    expect(canon({ a: 1, b: [{ y: 2, x: 1 }] })).toBe(canon({ b: [{ x: 1, y: 2 }], a: 1 }));
  });
  it("tells different values apart", () => {
    expect(canon({ a: 1 })).not.toBe(canon({ a: 2 }));
    expect(canon([1, 2])).not.toBe(canon([2, 1]));
  });
});

describe("trailRows", () => {
  it("keeps the last week only, newest first, and drops conflict artefacts", () => {
    const rows = [
      { id: 1, label: "auto", created_at: iso(8) },
      { id: 2, label: "auto", created_at: iso(6) },
      { id: 3, label: "stale-block", created_at: iso(1) },
      { id: 4, label: "pre-undo", created_at: iso(0.5) },
      { id: 5, label: "safety-block", created_at: iso(0.2) },
    ];
    expect(TRAIL_DAYS).toBe(7);
    expect(trailRows(rows, now).map(r => r.id)).toEqual([4, 2]);
  });
  it("a failed read (null) is an empty trail", () => { expect(trailRows(null, now)).toEqual([]); });
});

describe("nextDifferent", () => {
  const snap = (n) => JSON.stringify({ tasks: [{ id: 1, name: "v" + n }] });
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const values = { a: snap(3), b: snap(3), c: snap(1) };
  const fetchValue = async (r) => values[r.id];
  it("skips versions equal to the current one and returns the first different one", async () => {
    const cur = canon(JSON.parse(snap(3)));
    const r = await nextDifferent(rows, 0, cur, fetchValue);
    expect(r.row.id).toBe("c");
    expect(r.idx).toBe(3);
  });
  it("walks further back on the next step (grow AND shrink: the pointer only moves older)", async () => {
    const r1 = await nextDifferent(rows, 0, canon(JSON.parse(snap(9))), fetchValue);
    expect(r1.row.id).toBe("a");
    const r2 = await nextDifferent(rows, r1.idx, canon(JSON.parse(snap(3))), fetchValue);
    expect(r2.row.id).toBe("c");
    const r3 = await nextDifferent(rows, r2.idx, canon(JSON.parse(snap(1))), fetchValue);
    expect(r3.none).toBe(true);
  });
  it("reports a failed read instead of pretending there is nothing earlier", async () => {
    const r = await nextDifferent(rows, 0, "x", async () => null);
    expect(r.failed).toBe(true);
    expect(r.idx).toBe(0);
  });
  it("skips unreadable or malformed snapshots", async () => {
    const r = await nextDifferent([{ id: "x" }, { id: "y" }], 0, "none", async (row) => (row.id === "x" ? "{oops" : snap(5)));
    expect(r.row.id).toBe("y");
  });
});
