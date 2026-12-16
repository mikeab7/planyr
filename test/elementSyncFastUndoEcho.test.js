import { describe, it, expect } from "vitest";
import { createElementSync } from "../src/workspaces/site-planner/lib/elementSync.js";

// Fast delete→Ctrl+Z and add→Ctrl+Z in ONE tab must never show "also just edited in another tab":
// the realtime echo of our OWN write (tombstone or create row, stamped with our uid) lands while the
// undo's opposite op is pending, which used to fire `remote-while-dirty`.
const tick = () => new Promise((r) => setTimeout(r, 0));
const mk = (id, kind = "el") => ({ id, type: kind === "el" ? "paving" : "markup", cx: 0, cy: 0, w: 10, h: 10, z: 0 });
const ok = (ops) => ({ ok: true, results: ops.map((o) => ({ id: o.id, status: "ok", rev: (o.expected || 0) + 1 })) });

function make({ gate } = {}) {
  const events = [];
  let clock = 1000;
  const commits = [];
  const s = createElementSync({
    siteId: "s", selfUid: "me", now: () => clock, setTimer: () => 1, clearTimer: () => {}, onEvent: (e) => events.push(e),
    commit: async (ops) => { commits.push(ops); if (gate) await gate(ops); return ok(ops); },
  });
  return { s, events, commits };
}
const bad = (events) => events.filter((e) => e.type === "remote-while-dirty" || e.type === "remote-upsert" || e.type === "remote-delete");

for (const kind of ["el", "markup"]) {
  describe(`fast undo echo (${kind})`, () => {
    it("delete then undo: own tombstone echo after the delete acked raises no conflict", async () => {
      let release; const g = new Promise((r) => { release = r; });
      const E = mk("e1", kind);
      const { s, events } = make({ gate: async (ops) => { if (ops[0].op === "delete") await g; } });
      s.seed([{ kind, id: "e1", data: E, rev: 5, z_index: 0 }]);
      const col = kind === "el" ? "els" : "markups";
      s.reconcile({ [col]: [] }, {}); s.flushGesture(); await tick();      // delete on the wire
      s.allowResurrect([{ kind, id: "e1" }]);
      s.reconcile({ [col]: [E] }, {}); s.flushGesture(); await tick();     // Ctrl+Z immediately
      release(); await tick(); await tick();                               // delete acked at rev 6
      s.applyRemoteRow({ kind, id: "e1", data: E, rev: 6, z_index: 0, deleted_at: "2026-12-14T00:00:00Z", deleted_by: "me" });
      expect(bad(events)).toEqual([]);
    });

    it("add then undo: own create echo while the delete is pending raises no conflict", async () => {
      let release; const g = new Promise((r) => { release = r; });
      const E = mk("e9", kind);
      const { s, events } = make({ gate: async (ops) => { if (ops[0].op !== "delete") await g; } });
      const col = kind === "el" ? "els" : "markups";
      s.seed([]);
      s.reconcile({ [col]: [E] }, {}); s.flushGesture(); await tick();     // create on the wire
      s.reconcile({ [col]: [] }, {}); s.flushGesture(); await tick();      // undo → delete queued
      s.applyRemoteRow({ kind, id: "e9", data: E, rev: 1, z_index: 0, updated_by: "me" }); // echo races the ack
      release(); await tick(); await tick();
      s.applyRemoteRow({ kind, id: "e9", data: E, rev: 1, z_index: 0, updated_by: "me" });
      expect(bad(events)).toEqual([]);
    });

    it("a FOREIGN tombstone while our re-create is pending still warns", async () => {
      const E = mk("e1", kind);
      const { s, events } = make();
      s.seed([{ kind, id: "e1", data: E, rev: 5, z_index: 0 }]);
      const col = kind === "el" ? "els" : "markups";
      s.reconcile({ [col]: [{ ...E, cx: 3 }] }, {});                       // dirty direct edit
      s.applyRemoteRow({ kind, id: "e1", data: E, rev: 6, z_index: 0, deleted_at: "2026-12-14T00:00:00Z", deleted_by: "someone-else" });
      expect(events.length).toBeGreaterThan(0);
    });
  });
}

describe("fast undo echo — real second tab still warns, rapid cycles stay quiet", () => {
  it("same-account OTHER tab deletes at a higher rev while we hold a direct pending edit → warns", async () => {
    const E = mk("e1");
    const { s, events } = make();
    s.seed([{ kind: "el", id: "e1", data: E, rev: 5, z_index: 0 }]);
    s.reconcile({ els: [{ ...E, cx: 3 }] }, {});
    s.applyRemoteRow({ kind: "el", id: "e1", data: E, rev: 6, z_index: 0, deleted_at: "2026-12-14T00:00:00Z", deleted_by: "me" });
    expect(events.some((e) => e.type === "remote-while-dirty")).toBe(true);
  });

  it("delete/undo/redo/undo in quick succession, echoes interleaved, raises nothing", async () => {
    const E = mk("e1");
    const { s, events } = make();
    s.seed([{ kind: "el", id: "e1", data: E, rev: 5, z_index: 0 }]);
    let rev = 5;
    for (let i = 0; i < 4; i++) {
      s.reconcile({ els: [] }, {}); s.flushGesture(); await tick();
      rev++; s.applyRemoteRow({ kind: "el", id: "e1", data: E, rev, z_index: 0, deleted_at: "x", deleted_by: "me" });
      s.allowResurrect([{ kind: "el", id: "e1" }]);
      s.reconcile({ els: [E] }, {}); s.flushGesture(); await tick(); await tick();
      rev++; s.applyRemoteRow({ kind: "el", id: "e1", data: E, rev, z_index: 0, updated_by: "me" });
    }
    expect(bad(events)).toEqual([]);
  });
});

describe("add then undo while the create is in flight (ghost row)", () => {
  for (const kind of ["el", "markup"]) {
    it(`${kind}: the acked create is followed by a delete — the server keeps no ghost`, async () => {
      let release; const g = new Promise((r) => { release = r; });
      const E = mk("n1", kind);
      const { s, commits, events } = make({ gate: async (ops) => { if (ops[0].op !== "delete") await g; } });
      const col = kind === "el" ? "els" : "markups";
      s.seed([]);
      s.reconcile({ [col]: [E] }, {}); s.flushGesture(); await tick();
      s.reconcile({ [col]: [] }, {}); s.flushGesture(); await tick();
      release(); await tick(); await tick(); await tick(); s.flushGesture(); await tick(); await tick();
      const ops = commits.flat().map((o) => `${o.op}:${o.id}`);
      expect(ops).toContain("create:n1");
      expect(ops).toContain("delete:n1");
      expect(bad(events)).toEqual([]);
    });
  }

  it("add, undo, redo while in flight: the element is on the canvas at the ack, so NO delete is sent", async () => {
    let release; const g = new Promise((r) => { release = r; });
    const E = mk("n2");
    const { s, commits } = make({ gate: async (ops) => { if (ops[0].op !== "delete") await g; } });
    s.seed([]);
    s.reconcile({ els: [E] }, {}); s.flushGesture(); await tick();
    s.reconcile({ els: [] }, {}); s.flushGesture(); await tick();
    s.reconcile({ els: [E] }, {}); s.flushGesture(); await tick();
    release(); await tick(); await tick(); await tick(); s.flushGesture(); await tick(); await tick();
    expect(commits.flat().map((o) => `${o.op}:${o.id}`)).not.toContain("delete:n2");
  });
});
