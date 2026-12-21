// Delete box "B" (owner 2026-12-21): a project's notes go to the Notes bin WITH the project and come back
// with it. Pure leaf, so the tree in and the tree out are the whole contract.
import { describe, it, expect } from "vitest";
import { binProjectNotes, restoreProjectNotes, projectNoteCensus } from "../src/workspaces/notes/lib/notesProjectFiling.js";

const pg = (id, title, extra = {}, pages = []) => ({ id, title, createdAt: 1, updatedAt: 1, pages, ...extra });
const fixture = () => ({
  v: 3,
  pages: [
    pg("a", "Coordination", { projectId: "gp" }, [pg("a1", "Bonding")]),
    pg("loose", "Loose", { projectId: null }),
    pg("b", "Load study", { projectId: "gp" }),
    pg("other", "Other project", { projectId: "op" }),
  ],
  trash: [{ id: "tr_hand", kind: "page", node: pg("h", "Binned by hand"), parentId: null, index: 0, projectId: "gp", title: "Binned by hand", deletedAt: 5, pageIds: ["h"] }],
});

describe("binProjectNotes — the notes go with the project", () => {
  it("bins every root of the project, subtrees whole, tagged withProject, and nothing else", () => {
    const { tree, binned, pageIds } = binProjectNotes(fixture(), "gp", { at: 1000 });
    expect(binned).toBe(2);
    expect(pageIds.sort()).toEqual(["a", "a1", "b"]);
    expect(tree.pages.map((p) => p.id)).toEqual(["loose", "other"]);
    const tagged = tree.trash.filter((e) => e.withProject === "gp");
    expect(tagged).toHaveLength(2);
    for (const e of tagged) {
      // the exact entry shape the Notes bin already lists, restores and purges
      expect(e).toMatchObject({ kind: "page", parentId: null, projectId: "gp", deletedAt: 1000 });
      expect(e.node && e.pageIds.length).toBeTruthy();
    }
    expect(projectNoteCensus(tree, "gp").noteCount).toBe(0);
  });
  it("leaves the input tree untouched and is a no-op for a project with no notes", () => {
    const t = fixture();
    const before = JSON.stringify(t);
    binProjectNotes(t, "gp");
    expect(JSON.stringify(t)).toBe(before);
    expect(binProjectNotes(t, "none").binned).toBe(0);
    expect(binProjectNotes(t, null).binned).toBe(0);
  });
});

describe("restoreProjectNotes — and come back with it", () => {
  it("restores exactly the tagged entries, in their old order, filed under the project", () => {
    const binned = binProjectNotes(fixture(), "gp", { at: 1000 }).tree;
    const { tree, restored } = restoreProjectNotes(binned, "gp");
    expect(restored).toBe(2);
    expect(tree.pages.map((p) => p.id)).toEqual(["a", "loose", "b", "other"]);
    expect(tree.pages.find((p) => p.id === "a").pages[0].id).toBe("a1");
    expect(tree.pages.filter((p) => p.projectId === "gp").map((p) => p.id)).toEqual(["a", "b"]);
    // a note the person binned by hand stays in the bin
    expect(tree.trash.map((e) => e.id)).toEqual(["tr_hand"]);
  });
  it("reverse direction: delete → restore → delete again round-trips cleanly", () => {
    const once = restoreProjectNotes(binProjectNotes(fixture(), "gp", { at: 1 }).tree, "gp").tree;
    const twice = binProjectNotes(once, "gp", { at: 2 });
    expect(twice.binned).toBe(2);
    expect(restoreProjectNotes(twice.tree, "gp").tree.pages.map((p) => p.id)).toEqual(["a", "loose", "b", "other"]);
  });
  it("restoring a different project, or one with nothing tagged, changes nothing", () => {
    const binned = binProjectNotes(fixture(), "gp").tree;
    expect(restoreProjectNotes(binned, "op").restored).toBe(0);
    expect(restoreProjectNotes(fixture(), "gp").restored).toBe(0);
  });
});

// Measured live 2026-12-21: the tag was dropped by `migrate` (every read of the tree), so once any Notes
// window re-saved the tree, restoring the project found nothing to bring back. Round-trip through the
// real read path and the real sync merge, not in-memory trees.
import { migrate } from "../src/workspaces/notes/lib/notesModel.js";
import { mergeTrees } from "../src/workspaces/notes/lib/notesCloud.js";
describe("the withProject tag survives the real read path and the sync merge", () => {
  it("bin → stored JSON → migrate → restore brings the notes back", () => {
    const { tree } = binProjectNotes(fixture(), "gp", { at: 1000 });
    const reread = migrate(JSON.parse(JSON.stringify(tree)));
    expect(reread.trash.filter((e) => e.withProject === "gp")).toHaveLength(2);
    const { tree: back, restored } = restoreProjectNotes(reread, "gp");
    expect(restored).toBe(2);
    expect(back.pages.filter((p) => p.projectId === "gp").map((p) => p.id).sort()).toEqual(["a", "b"]);
  });
  it("a sync merge keeps the tag, so the other computer can restore them too", () => {
    const { tree } = binProjectNotes(fixture(), "gp", { at: 1000 });
    const merged = mergeTrees(migrate(fixture()), migrate(JSON.parse(JSON.stringify(tree))));
    expect(restoreProjectNotes(migrate(merged), "gp").restored).toBe(2);
  });
});

// Rule 1b, measured live 2026-12-21: restoring a deleted project put its note back, but the next sync
// merged against the account's copy (which still held the bin entry) and "delete wins" binned it again.
import { restoreNode } from "../src/workspaces/notes/lib/notesModel.js";
describe("a restore newer than the bin entry survives the sync merge (rule 1b)", () => {
  const binned = () => migrate(JSON.parse(JSON.stringify(binProjectNotes(fixture(), "gp", { at: 1000 }).tree)));
  const live = (t) => t.pages.map((p) => p.id);
  it("project restore: local restored, server still binned → stays restored, entry gone", () => {
    const server = binned();
    const local = migrate(JSON.parse(JSON.stringify(restoreProjectNotes(binned(), "gp", { at: 2000 }).tree)));
    for (const [a, b] of [[local, server], [server, local]]) {
      const m = migrate(mergeTrees(a, b));
      expect(live(m)).toEqual(expect.arrayContaining(["a", "b"]));
      expect(m.trash.some((e) => e.withProject === "gp")).toBe(false);
      expect(m.trash.some((e) => e.id === "tr_hand")).toBe(true);   // an unrelated bin entry is untouched
    }
  });
  it("a delete made AFTER the restore still wins", () => {
    const restored = restoreProjectNotes(binned(), "gp", { at: 2000 }).tree;
    const reDeleted = binProjectNotes(restored, "gp", { at: 3000 }).tree;
    const m = migrate(mergeTrees(migrate(restored), migrate(reDeleted)));
    expect(live(m)).not.toContain("a");
    expect(live(m)).not.toContain("b");
  });
  it("the Notes bin's own Restore gets the same protection", () => {
    const server = migrate(fixture());   // tr_hand is binned on the server
    const local = migrate(JSON.parse(JSON.stringify(restoreNode(migrate(fixture()), "tr_hand", { at: 9 }).tree)));
    const m = migrate(mergeTrees(local, server));
    expect(live(m)).toContain("h");
    expect(m.trash.some((e) => e.id === "tr_hand")).toBe(false);
  });
});
