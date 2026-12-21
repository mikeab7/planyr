/* mapNotes — the pure map-note model (NEW-1).
 *
 * Covers the three things a map note must get right and a comp already does: the row round-trip
 * (same anchor columns, same nullability), the validation that refuses an unsaveable note in
 * sentences rather than a Postgres constraint name, and the headline that can never be empty.
 *
 * Plus the ONE rule that separates a note from a comp, asserted rather than commented: nothing in
 * this module can produce, request or imply an owning site — B843792 makes every comp acquire one,
 * materializing a new tracked site when nothing matches, and a note must never do that.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  rowToMapNote, mapNoteToRow, emptyMapNote, mapNoteHeadline, mapNoteHasText,
  validateMapNote, sortMapNotesByRecency, NOTE_TITLE_MAX, NOTE_BODY_MAX,
  normalizeNoteFiles, safeStorageName, noteFileKey, noteFileTag, formatFileSize, noteFileProblem,
  mapNoteTooltip, droppedNoteFileKeys, NOTE_FILES_MAX, NOTE_FILE_MAX_BYTES, noteFileContentType,
  isNoteMap, noteMapEntry,
} from "../src/shared/mapNotes/lib/mapNotes.js";

const pinRow = {
  id: "n1", user_id: "u1", team_id: null, project_id: null,
  title: "Fence line", body: "Old fence sits ~10 ft inside the north line.",
  anchor_kind: "pin", lat: 29.78, lon: -95.81, county: "harris",
  parcel_apn: null, parcel_geom: null,
  created_at: "2026-09-08T10:00:00Z", updated_at: "2026-09-08T10:00:00Z",
};
const parcelRow = {
  ...pinRow, id: "n2", anchor_kind: "parcel", parcel_apn: "1234567",
  parcel_geom: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  project_id: "smabc123",
};

describe("rowToMapNote / mapNoteToRow: the anchor is a comp's, verbatim", () => {
  it("reads a pin row into the same anchor shape a comp uses", () => {
    const n = rowToMapNote(pinRow);
    expect(n.anchor).toEqual({ kind: "pin", lat: 29.78, lon: -95.81, county: "harris", parcelApn: null, parcelGeom: null });
    expect(n.title).toBe("Fence line");
    expect(n.projectId).toBeNull();
  });

  it("keeps a parcel row's identity snapshot so the shape draws without re-querying the county", () => {
    const n = rowToMapNote(parcelRow);
    expect(n.anchor.kind).toBe("parcel");
    expect(n.anchor.parcelApn).toBe("1234567");
    expect(n.anchor.parcelGeom.type).toBe("Polygon");
    expect(n.projectId).toBe("smabc123");
  });

  it("round-trips through mapNoteToRow without inventing or dropping a field", () => {
    const row = mapNoteToRow(rowToMapNote(parcelRow));
    expect(row.anchor_kind).toBe("parcel");
    expect(row.lat).toBe(parcelRow.lat);
    expect(row.parcel_apn).toBe("1234567");
    expect(row.project_id).toBe("smabc123");
    expect(row.body).toBe(parcelRow.body);
  });

  it("never writes user_id — the column defaults to auth.uid() and RLS checks it", () => {
    expect(Object.keys(mapNoteToRow(rowToMapNote(pinRow)))).not.toContain("user_id");
  });

  it("writes a blank title as NULL, not an empty string, and trims it", () => {
    expect(mapNoteToRow({ ...emptyMapNote({ kind: "pin", lat: 1, lon: 2 }), title: "   " }).title).toBeNull();
    expect(mapNoteToRow({ ...emptyMapNote({ kind: "pin", lat: 1, lon: 2 }), title: "  Gate  " }).title).toBe("Gate");
  });

  it("leaves project_id null when no site was picked — a note never acquires one", () => {
    expect(mapNoteToRow(emptyMapNote({ kind: "pin", lat: 1, lon: 2 })).project_id).toBeNull();
  });
});

describe("validateMapNote: refuses in sentences, never silently repairs", () => {
  const anchor = { kind: "pin", lat: 29.78, lon: -95.81 };

  it("passes a note with a body and a real anchor", () => {
    expect(validateMapNote({ ...emptyMapNote(anchor), body: "Culvert here" })).toEqual([]);
  });

  it("passes a title-only note (the title IS text)", () => {
    expect(validateMapNote({ ...emptyMapNote(anchor), title: "Gate" })).toEqual([]);
  });

  it("refuses a note with no text at all rather than writing a pin nobody can find", () => {
    expect(validateMapNote(emptyMapNote(anchor))).toContain("Type a note or attach a file or map before saving.");
  });

  it("refuses a note with no place", () => {
    expect(validateMapNote({ ...emptyMapNote(null), body: "x" })[0]).toMatch(/no place on the map/);
  });

  it("refuses a parcel anchor carrying no parcel — the DB check, said as a sentence", () => {
    const bad = { ...emptyMapNote({ kind: "parcel", lat: 1, lon: 2 }), body: "x" };
    expect(validateMapNote(bad)[0]).toMatch(/no parcel to draw/);
  });

  it("accepts a parcel anchor with EITHER an APN or a geometry (the DB check is an OR)", () => {
    expect(validateMapNote({ ...emptyMapNote({ kind: "parcel", lat: 1, lon: 2, parcelApn: "9" }), body: "x" })).toEqual([]);
    expect(validateMapNote({ ...emptyMapNote({ kind: "parcel", lat: 1, lon: 2, parcelGeom: {} }), body: "x" })).toEqual([]);
  });

  it("refuses an over-long title or body", () => {
    expect(validateMapNote({ ...emptyMapNote(anchor), title: "x".repeat(NOTE_TITLE_MAX + 1) }).join(" ")).toMatch(/title under/);
    expect(validateMapNote({ ...emptyMapNote(anchor), body: "x".repeat(NOTE_BODY_MAX + 1) }).join(" ")).toMatch(/note under/);
  });

  it("refuses a NaN coordinate — a pin at 'not a number' is not a place", () => {
    expect(validateMapNote({ ...emptyMapNote({ kind: "pin", lat: Number.NaN, lon: 2 }), body: "x" })[0]).toMatch(/no place/);
  });
});

describe("mapNoteHeadline: never empty, so a note can always be reopened", () => {
  it("prefers the title", () => expect(mapNoteHeadline(rowToMapNote(pinRow))).toBe("Fence line"));
  it("falls back to the body's first non-blank line", () => {
    expect(mapNoteHeadline({ title: "", body: "\n  Drainage ditch\nmore" })).toBe("Drainage ditch");
  });
  it("truncates a very long first line rather than returning a paragraph", () => {
    const h = mapNoteHeadline({ body: "y".repeat(200) });
    expect(h.length).toBe(NOTE_TITLE_MAX);
    expect(h.endsWith("…")).toBe(true);
  });
  it("names an empty note rather than returning an empty string", () => {
    expect(mapNoteHeadline({})).toBe("Untitled note");
    expect(mapNoteHasText({})).toBe(false);
  });
});

describe("sortMapNotesByRecency", () => {
  it("puts the most recently edited first and is stable on a tie", () => {
    const a = { id: "a", updatedAt: "2026-09-01T00:00:00Z" };
    const b = { id: "b", updatedAt: "2026-09-08T00:00:00Z" };
    const c = { id: "c", updatedAt: "2026-09-08T00:00:00Z" };
    expect(sortMapNotesByRecency([a, c, b]).map((n) => n.id)).toEqual(["b", "c", "a"]);
  });
  it("does not mutate its input", () => {
    const list = [{ id: "a", updatedAt: "2026-09-01T00:00:00Z" }, { id: "b", updatedAt: "2026-09-08T00:00:00Z" }];
    sortMapNotesByRecency(list);
    expect(list.map((n) => n.id)).toEqual(["a", "b"]);
  });
});

/* ⛔ THE RULE THAT SEPARATES A NOTE FROM A COMP, asserted on the real source rather than trusted to
 * a comment. B843792 made every comp acquire an owning site — creating a tracked one from the
 * comp's own location when nothing matched. A note must NEVER do that, and it must never reach the
 * Notes WORKSPACE's document store either. Both would be silent, and both would be discovered as
 * junk in the owner's sites list / notebook rather than as a failing test. */
describe("a map note creates nothing", () => {
  const files = [
    "src/shared/mapNotes/lib/mapNotes.js",
    "src/shared/mapNotes/lib/mapNotesStore.js",
    "src/shared/mapNotes/lib/mapNoteMarkerIcon.js",
    "src/shared/mapNotes/components/MapNoteEditor.jsx",
  ].map((f) => [f, readFileSync(new URL(`../${f}`, import.meta.url), "utf8")]);

  it("never calls the comp path's site-materialization helper", () => {
    for (const [f, src] of files) {
      expect(src, `${f} must not create an owning site`).not.toMatch(/resolveOrCreateTrackedSiteForComp|createTrackedSite/);
    }
  });

  it("never writes to the sites table or the Notes workspace's document stores", () => {
    for (const [f, src] of files) {
      expect(src, `${f} must not touch sites`).not.toMatch(/from\(["']sites["']\)/);
      // CODE, not prose — these files deliberately EXPLAIN the split in their headers, so strip
      // comments before asserting nothing actually reaches the Notes workspace's stores.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(code, `${f} must not read/write the Notes workspace's stores`).not.toMatch(/from\(["'](notes_pages|notes_trees|notes_images)["']\)/);
      expect(code, `${f} must not import the Notes workspace`).not.toMatch(/from\s+["'][^"']*workspaces\/notes/);
    }
  });

  it("keeps the SQL's project_id an optional reference with no default and no backfill", () => {
    const sql = readFileSync(new URL("../src/shared/mapNotes/db/map_notes.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/project_id\s+text references public\.sites\(id\) on delete set null/);
    expect(sql).not.toMatch(/insert into public\.sites/i);
  });
});

describe("map_notes.sql mirrors comps.sql's ownership, sharing and soft-delete shape", () => {
  const sql = readFileSync(new URL("../src/shared/mapNotes/db/map_notes.sql", import.meta.url), "utf8");

  it("is idempotent — safe to re-run in the SQL editor, like every other db/ file here", () => {
    expect(sql).toMatch(/create table if not exists public\.map_notes/);
    expect(sql).toMatch(/drop policy if exists/);
    expect(sql).toMatch(/drop trigger if exists/);
  });

  it("enables RLS and ships exactly the four comp policies", () => {
    expect(sql).toMatch(/alter table public\.map_notes enable row level security/);
    for (const verb of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql, `missing a policy ${verb}`).toContain(verb);
    }
  });

  it("shares team READ but keeps WRITE owner-only — never team_sharing's any-member-may-edit", () => {
    const update = sql.slice(sql.indexOf('create policy "update own map notes"'), sql.indexOf('create policy "delete own map notes"'));
    expect(update).toMatch(/user_id = \(select auth\.uid\(\)\)/);
    expect(update).not.toMatch(/is_team_member\(team_id\)\s*\)?\s*;/); // team membership only gates the team_id you may SET
    const select = sql.slice(sql.indexOf('create policy "select own or team map notes"'), sql.indexOf('create policy "insert own map notes"'));
    expect(select).toMatch(/is_team_member\(team_id\)/);
  });

  it("carries soft delete and the parcel-identity constraint", () => {
    expect(sql).toMatch(/deleted_at\s+timestamptz/);
    expect(sql).toMatch(/map_notes_parcel_anchor_has_identity/);
  });
});

/* NEW-1 (2026-12-16) — files attached to a note (option A). The list lives on the note row; the
 * bytes live under the uploader's own folder in the private bucket. */
// The browser side (upload, Open, Remove + Undo, Cancel releases, drop on the card, phone corner) is
// ui-audit/verify-map-note-files.mjs, run against a stub Supabase (B2671414).
describe("attached files", () => {
  const anchor = { kind: "pin", lat: 29.78, lon: -95.81 };
  const f = (k, extra = {}) => ({ id: k, key: `u1/map-notes/${k}/a.pdf`, name: `${k}.pdf`, size: 2048, type: "application/pdf", addedAt: "2026-12-16T00:00:00Z", ...extra });

  it("a row with no files column (old rows) reads as an empty list, and round-trips the list", () => {
    expect(rowToMapNote(pinRow).files).toEqual([]);
    const n = rowToMapNote({ ...pinRow, files: [f("a"), f("b")] });
    expect(n.files.map((x) => x.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(mapNoteToRow(n).files).toEqual(n.files);
    expect(emptyMapNote(anchor).files).toEqual([]);
  });

  it("drops entries that cannot be opened and fields it did not write", () => {
    const list = normalizeNoteFiles([f("a", { evil: "<script>" }), { name: "no key" }, { key: "k" }, null, "x", { key: "k2", name: "  b.jpg ", size: -4 }]);
    expect(list.map((x) => x.name)).toEqual(["a.pdf", "b.jpg"]);
    expect(list[0]).not.toHaveProperty("evil");
    expect(list[1].size).toBe(0);
    expect(normalizeNoteFiles("nope")).toEqual([]);
  });

  it("a files-only note is saveable; a note with neither text nor files is not", () => {
    expect(validateMapNote({ ...emptyMapNote(anchor), files: [f("a")] })).toEqual([]);
    expect(validateMapNote(emptyMapNote(anchor)).join(" ")).toMatch(/attach a file/);
  });

  it("refuses more than the cap", () => {
    const many = Array.from({ length: NOTE_FILES_MAX + 1 }, (_, i) => f(`f${i}`));
    expect(validateMapNote({ ...emptyMapNote(anchor), body: "x", files: many }).join(" ")).toMatch(/up to/);
  });

  it("keys put the uploader's uid first and never let a name climb out of its folder", () => {
    expect(noteFileKey("u1", "fid", "../../etc/passwd")).toBe("u1/map-notes/fid/passwd");
    expect(noteFileKey("u1", "fid", "C:\\Users\\m\\Falcon (concept) #2.pdf")).toBe("u1/map-notes/fid/Falcon _concept_ _2.pdf");
    expect(safeStorageName("")).toBe("file");
    expect(safeStorageName("...hidden")).toBe("hidden");
    expect(safeStorageName("x".repeat(300) + ".pdf").length).toBe(120);
  });

  it("tags and sizes read plainly", () => {
    expect(noteFileTag("Falcon site plan.PDF")).toBe("PDF");
    expect(noteFileTag("photo", "image/jpeg")).toBe("JPEG");
    expect(noteFileTag("noext", "")).toBe("FILE");
    expect(formatFileSize(500)).toBe("500 B");
    expect(formatFileSize(2048)).toBe("2 KB");
    expect(formatFileSize(2.4 * 1024 * 1024)).toBe("2.4 MB");
    expect(formatFileSize(35 * 1024 * 1024)).toBe("35 MB");
  });

  it("refuses an empty, an over-size or one-too-many file in a sentence, before any upload", () => {
    expect(noteFileProblem({ name: "a.pdf", size: 0 })).toMatch(/empty/);
    expect(noteFileProblem({ name: "big.pdf", size: NOTE_FILE_MAX_BYTES + 1 })).toMatch(/up to 50 MB/);
    expect(noteFileProblem({ name: "set.pdf", size: 35 * 1024 * 1024 })).toBeNull();
    expect(noteFileProblem({ name: "a.pdf", size: 10 }, NOTE_FILES_MAX)).toMatch(/up to/);
  });

  it("only types the bucket accepts, typed by extension (a browser often reports nothing for a DWG)", () => {
    expect(noteFileContentType({ name: "Site Plan.PDF", type: "" })).toBe("application/pdf");
    expect(noteFileContentType({ name: "base.dwg", type: "application/octet-stream" })).toBe("image/vnd.dwg");
    expect(noteFileContentType({ name: "IMG_0001", type: "image/jpeg" })).toBe("image/jpeg");
    expect(noteFileContentType({ name: "memo.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })).toBeNull();
    expect(noteFileProblem({ name: "memo.docx", size: 10 })).toMatch(/PDFs, photos/);
  });

  it("the marker tooltip counts files, and says nothing extra when there are none", () => {
    expect(mapNoteTooltip({ title: "Falcon development", files: [f("a"), f("b")] })).toBe("Falcon development · 2 files");
    expect(mapNoteTooltip({ title: "Falcon development", files: [f("a")] })).toBe("Falcon development · 1 file");
    expect(mapNoteTooltip({ title: "Gate" })).toBe("Gate");
  });

  it("only keys the save stopped listing are released (added and kept ones are not)", () => {
    expect(droppedNoteFileKeys([f("a"), f("b")], [f("b"), f("c")])).toEqual(["u1/map-notes/a/a.pdf"]);
    expect(droppedNoteFileKeys([], [f("a")])).toEqual([]);
  });
});

/* Owner pick 2026-12-18 ("ship a": one "+ Attach" menu, File / Map) — a MAP attachment is a site
 * plan laid on the ground; the note only points at its site_plan_overlays row. */
describe("attached maps", () => {
  const anchor = { kind: "pin", lat: 29.78, lon: -95.81 };
  const file = { id: "a", key: "u1/map-notes/a/a.pdf", name: "a.pdf", size: 10, type: "application/pdf", addedAt: null };
  const map = { id: "map-o1", kind: "map", overlayId: "o1", name: "Falcon concept site plan", addedAt: "2026-12-18T00:00:00Z" };

  it("a map entry survives normalize and the row round-trip next to a file", () => {
    const out = normalizeNoteFiles([file, map]);
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual(map);
    expect(isNoteMap(out[1])).toBe(true);
    expect(isNoteMap(out[0])).toBe(false);
    const row = mapNoteToRow({ ...emptyMapNote(anchor), body: "x", files: [file, map] });
    expect(rowToMapNote({ ...row, id: "n", user_id: "u", anchor_kind: "pin", lat: 29.78, lon: -95.81 }).files).toEqual([file, map]);
  });

  it("a map entry with no overlay id or name is dropped, and stray fields are never kept", () => {
    expect(normalizeNoteFiles([{ kind: "map", name: "x" }, { kind: "map", overlayId: "o2" }])).toEqual([]);
    expect(normalizeNoteFiles([{ kind: "map", overlayId: "o3", name: " Plan ", key: "evil", url: "https://x" }]))
      .toEqual([{ id: "map-o3", kind: "map", overlayId: "o3", name: "Plan", addedAt: null }]);
  });

  it("noteMapEntry names the map after the plan's title, then its file, never blank", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(noteMapEntry({ id: "o1", docTitle: "Falcon concept", sourceFileName: "f.pdf" }, now))
      .toEqual({ id: "map-o1", kind: "map", overlayId: "o1", name: "Falcon concept", addedAt: "2026-12-18T12:00:00.000Z" });
    expect(noteMapEntry({ id: "o2", docTitle: "", sourceFileName: "plan.pdf" }, now).name).toBe("plan.pdf");
    expect(noteMapEntry({ id: "o3" }, now).name).toBe("Site plan");
  });

  it("a note holding only a map can be saved", () => {
    expect(validateMapNote({ ...emptyMapNote(anchor), files: [map] })).toEqual([]);
  });

  it("the tooltip counts maps and files apart", () => {
    expect(mapNoteTooltip({ title: "Falcon", files: [map] })).toBe("Falcon · 1 map");
    expect(mapNoteTooltip({ title: "Falcon", files: [map, file, { ...file, id: "b", key: "k2" }] })).toBe("Falcon · 1 map, 2 files");
    expect(mapNoteTooltip({ title: "Falcon", files: [map, { ...map, id: "m2", overlayId: "o2" }] })).toBe("Falcon · 2 maps");
  });

  it("removing a map never releases any stored bytes (a map has none)", () => {
    expect(droppedNoteFileKeys([file, map], [file])).toEqual([]);
    expect(droppedNoteFileKeys([file, map], [map])).toEqual(["u1/map-notes/a/a.pdf"]);
  });
});

describe("notesByOverlayId (a plan names the note it is attached to)", () => {
  it("maps each attached plan to its note, title falling back to the body", async () => {
    const { notesByOverlayId } = await import("../src/shared/mapNotes/lib/mapNotes.js");
    const m = notesByOverlayId([
      { id: "n1", title: "Falcon", body: "", files: [{ kind: "map", overlayId: "ov1" }, { id: "f1", key: "k", name: "a.pdf" }] },
      { id: "n2", title: "", body: "Second\nline", files: [{ kind: "map", overlayId: "ov2" }, { kind: "map", overlayId: "ov1" }] },
      { id: "n3", files: null },
    ]);
    expect(m.get("ov1")).toEqual({ id: "n1", title: "Falcon" });
    expect(m.get("ov2")).toEqual({ id: "n2", title: "Second" });
    expect(m.has("k")).toBe(false);
    expect(m.size).toBe(2);
    expect(notesByOverlayId(null).size).toBe(0);
  });
});

describe("renameNoteEntry / renamedNoteMaps (rename from the note, 2026-12-18)", () => {
  const files = [
    { id: "f1", key: "u/map-notes/f1/plan.pdf", name: "plan.pdf", size: 1, type: "application/pdf" },
    { id: "map-ov1", kind: "map", overlayId: "ov1", name: "image002" },
  ];
  it("renames a file's display name only, keeping its key and its extension", async () => {
    const { renameNoteEntry } = await import("../src/shared/mapNotes/lib/mapNotes.js");
    const r = renameNoteEntry(files, "f1", "  Falcon site plan ");
    expect(r.changed).toBe(true);
    expect(r.files[0]).toEqual({ ...files[0], name: "Falcon site plan.pdf" });
    expect(renameNoteEntry(files, "f1", "Falcon.PDF").files[0].name).toBe("Falcon.PDF");
    expect(files[0].name).toBe("plan.pdf"); // the input list is never mutated
  });
  it("refuses a blank name, an unchanged name and an unknown id", async () => {
    const { renameNoteEntry } = await import("../src/shared/mapNotes/lib/mapNotes.js");
    expect(renameNoteEntry(files, "f1", "   ").changed).toBe(false);
    expect(renameNoteEntry(files, "f1", "plan").changed).toBe(false);
    expect(renameNoteEntry(files, "nope", "x").changed).toBe(false);
  });
  it("a map takes the name as typed (no extension added) and Save knows which plans to rename", async () => {
    const { renameNoteEntry, renamedNoteMaps } = await import("../src/shared/mapNotes/lib/mapNotes.js");
    const r = renameNoteEntry(files, "map-ov1", "Falcon concept");
    expect(r.files[1].name).toBe("Falcon concept");
    expect(renamedNoteMaps(files, r.files)).toEqual([{ overlayId: "ov1", name: "Falcon concept" }]);
    expect(renamedNoteMaps(files, files)).toEqual([]);
    expect(renamedNoteMaps(files, renameNoteEntry(files, "f1", "x").files)).toEqual([]);
    expect(renamedNoteMaps(files, [files[0], { ...files[1], overlayId: "ov9", name: "new" }])).toEqual([]);
  });
});
