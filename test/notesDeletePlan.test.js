/* Owner constraint #65 (2026-11-30): deleting a Notes page asks ONLY when subpages would go too. */
// source-scan: the last block guards that the old ✓/✕ inline confirm and the top-of-page undo strip stay gone.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addPage, emptyTree, deleteNode, restoreNode, findPage } from "../src/workspaces/notes/lib/notesModel.js";
import { deletePlan, deleteQuestion, deleteButtonLabel, deletedToastText, branchesToClose } from "../src/workspaces/notes/lib/notesDeletePlan.js";

function build() {
  let t = emptyTree();
  const add = (title, parentId) => { const r = addPage(t, { title, parentId }); t = r.tree; return r.pageId; };
  const platting = add("Platting");
  const comments = add("Plat comments", platting);
  const checklist = add("Final plat checklist", platting);
  const deep = add("Deep note", comments);
  const contacts = add("Contacts");
  return { t, platting, comments, checklist, deep, contacts };
}

describe("deletePlan: ask only when more than the page goes", () => {
  it("a page with no subpages does not ask", () => {
    const { t, contacts } = build();
    const p = deletePlan(t, contacts);
    expect(p.ask).toBe(false);
    expect(p.ids).toEqual([contacts]);
    expect(p.count).toBe(1);
    expect(p.open).toEqual([]);
  });

  it("a page with subpages asks, and names every page at every depth, itself first", () => {
    const { t, platting, comments, checklist, deep } = build();
    const p = deletePlan(t, platting);
    expect(p.ask).toBe(true);
    expect(p.ids[0]).toBe(platting);
    expect(new Set(p.ids)).toEqual(new Set([platting, comments, checklist, deep]));
    expect(p.count).toBe(4);
  });

  it("opens exactly the branches that hold doomed pages, so every doomed row is on screen", () => {
    const { t, platting, comments } = build();
    expect(new Set(deletePlan(t, platting).open)).toEqual(new Set([platting, comments]));
  });

  it("a leaf deep in a branch does not ask either", () => {
    const { t, deep } = build();
    expect(deletePlan(t, deep).ask).toBe(false);
  });

  it("matches what the delete really takes (the Bin entry's cascade)", () => {
    const { t, platting } = build();
    const plan = deletePlan(t, platting);
    const { entry } = deleteNode(t, platting);
    expect(new Set(entry.pageIds)).toEqual(new Set(plan.ids));
  });

  it("delete then restore puts every page back (the Undo path)", () => {
    const { t, platting, deep } = build();
    const { tree: gone, entry } = deleteNode(t, platting);
    expect(findPage(gone, deep)).toBeNull();
    const back = restoreNode(gone, entry.id).tree;
    expect(findPage(back, deep)?.page?.id).toBe(deep);
    expect(findPage(back, platting)?.page?.id).toBe(platting);
  });

  it("an unknown page is nothing to delete", () => {
    const { t } = build();
    expect(deletePlan(t, "nope")).toBeNull();
  });
});

describe("the words", () => {
  it("states how many pages go, counting the page itself", () => {
    expect(deleteQuestion(3)).toBe("These 3 pages go to the Bin");
    expect(deleteButtonLabel(3)).toBe("Delete 3 pages");
    expect(deleteButtonLabel(1)).toBe("Delete page");
  });

  it("the Undo toast names the page and counts only the OTHER pages as subpages", () => {
    expect(deletedToastText("Contacts", 1)).toBe("Deleted “Contacts”. It is in the Bin for 30 days.");
    expect(deletedToastText("Platting", 2)).toBe("Deleted “Platting” and 1 subpage. They are in the Bin for 30 days.");
    expect(deletedToastText("Platting", 3)).toBe("Deleted “Platting” and 2 subpages. They are in the Bin for 30 days.");
    expect(deletedToastText("", 1)).toMatch(/^Deleted “Untitled page”/);
  });
});

describe("Keep leaves the list as it was", () => {
  it("closes only the branches the question opened, never one the person opened", () => {
    expect(branchesToClose(["a", "b", "c"], new Set(["b"]))).toEqual(["a", "c"]);
    expect(branchesToClose(["a"], ["a"])).toEqual([]);
    expect(branchesToClose([], new Set())).toEqual([]);
  });
});

describe("source guards: the old inline confirm is gone", () => {
  const tree = readFileSync(join(process.cwd(), "src/workspaces/notes/components/NotesTree.jsx"), "utf8");
  const notes = readFileSync(join(process.cwd(), "src/workspaces/notes/Notes.jsx"), "utf8");
  it("no ✓ / ✕ confirm squeezed into the row", () => {
    expect(tree).not.toMatch(/function ConfirmDelete\b/);
    expect(tree).not.toMatch(/"Delete\?"/);
  });
  it("the rail decides through deletePlan", () => {
    expect(tree).toMatch(/deletePlan\(/);
  });
  it("the Undo rides on the app's one toast host, not a strip across the top", () => {
    expect(notes).not.toMatch(/function UndoBar\b/);
    expect(notes).toMatch(/useToast\(\)/);
  });
});
