/* mapNotes — the pure shape of a map note: row <-> object mapping, display text, and validation.
 * No Leaflet, no Supabase, no React here, so every rule below is unit-testable (test/mapNotes.test.js).
 *
 * A map note is a short piece of text pinned to a place. It mirrors a comp's ANCHOR exactly
 * (shared/comps/lib/comps.js's rowToComp/compToRow, same field names, same nullability) and
 * replaces every deal column with one payload: `body` (the note) plus an optional `title`.
 *
 * ⛔ A NOTE NEVER CREATES A SITE. `projectId` is an OPTIONAL link to an already-existing site and
 * is null when there is none — see db/map_notes.sql's header for why this is the one place a note
 * deliberately departs from a comp (B843792 made every comp acquire an owning site, materializing
 * one when nothing matched; doing that per note would fill the sites list with junk).
 */

/** Longest a note's title may be. A title is a LABEL — the body is where text goes — and this is
 * also what keeps a marker tooltip to one line. Enforced by `validateMapNote`, not silently cut. */
export const NOTE_TITLE_MAX = 80;
/** Longest a note's body may be. A map note is short by definition; a document belongs in the
 * Notes workspace, which this module deliberately does not touch. */
export const NOTE_BODY_MAX = 2000;

export function rowToMapNote(r) {
  return {
    id: r.id,
    userId: r.user_id,
    teamId: r.team_id || null,
    projectId: r.project_id || null,
    title: r.title || "",
    body: r.body || "",
    anchor: {
      kind: r.anchor_kind,
      lat: Number(r.lat),
      lon: Number(r.lon),
      county: r.county || null,
      parcelApn: r.parcel_apn || null,
      parcelGeom: r.parcel_geom || null,
    },
    files: normalizeNoteFiles(r.files),
    deletedAt: r.deleted_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** The write shape. `user_id` is deliberately absent — the column defaults to auth.uid() and RLS
 * checks it, exactly as comps does, so a client can never claim another user's authorship. */
export function mapNoteToRow(note) {
  return {
    // A whitespace-only title is NO title — trim FIRST, then null. `"   " ? trim : null` writes an
    // empty string, which then reads back as a titled note with a blank label (caught by test).
    title: (note.title ? String(note.title).trim() : "") || null,
    body: note.body ? String(note.body) : "",
    team_id: note.teamId || null,
    project_id: note.projectId || null,
    anchor_kind: note.anchor?.kind,
    lat: note.anchor?.lat,
    lon: note.anchor?.lon,
    county: note.anchor?.county || null,
    parcel_apn: note.anchor?.parcelApn || null,
    parcel_geom: note.anchor?.parcelGeom || null,
    files: normalizeNoteFiles(note.files),
    updated_at: new Date().toISOString(),
  };
}

/** A blank note seeded with a just-placed anchor — the create path's starting value. */
export function emptyMapNote(anchor = null) {
  return { title: "", body: "", projectId: null, teamId: null, anchor: anchor || null, files: [] };
}

/** What the marker tooltip and any list row call this note. Falls back to the body's first line,
 * then to a named placeholder — never an empty string, so a note can always be found and reopened
 * even when the user saved it without typing anything (LOUD-FAILURE's spirit: an untitled note is
 * visibly untitled, never invisible). */
export function mapNoteHeadline(note) {
  const t = (note?.title || "").trim();
  if (t) return t;
  const firstLine = (note?.body || "").split("\n").map((s) => s.trim()).find(Boolean);
  if (firstLine) return firstLine.length > NOTE_TITLE_MAX ? `${firstLine.slice(0, NOTE_TITLE_MAX - 1)}…` : firstLine;
  return "Untitled note";
}

/** Which note each site plan is attached to: overlayId → { id, title }. A plan placed from a note's
 * "+ Attach → Map" names that note on its own Adjust panel and Records row (owner 2026-12-18: "it doesnt
 * seem to pair to the note"). First note wins when two point at the same plan. */
export function notesByOverlayId(notes) {
  const m = new Map();
  for (const n of notes || []) {
    for (const f of (n && n.files) || []) {
      if (isNoteMap(f) && f.overlayId && !m.has(f.overlayId)) m.set(f.overlayId, { id: n.id, title: mapNoteHeadline(n) });
    }
  }
  return m;
}

/** Whether this note carries any text at all. An anchor with no text is a pin with nothing on it —
 * the editor refuses to SAVE one rather than writing an empty row nobody can find later. */
export function mapNoteHasText(note) {
  return Boolean((note?.title || "").trim() || (note?.body || "").trim());
}

/* ── ATTACHED FILES (NEW-1, 2026-12-16 — option A: "Attach file" on a Files heading + a file list) ──
 * Owner: "I need to be able to add documents to … where I log a note … here I've got a site plan I
 * want to add, but I can't add it." A note now carries a list of files. The BYTES live in the private
 * `doc-review-files` bucket under the uploader's own folder (`<uid>/map-notes/…`, so the bucket's
 * existing own-folder policy covers them unchanged); the LIST lives on the note row itself
 * (`map_notes.files`, db/map_notes_files.sql) — one home, read and written with the note, never a
 * second copy in component state or another table. */

/** Most files one note may carry. A note is a short annotation, not a document folder. */
export const NOTE_FILES_MAX = 20;
/** Largest single file — the bucket's own ceiling (doc-review lib reviewStore.MAX_BYTES). A 35 MB
 * civil set fits. Refused in a sentence before any upload starts, never cut or squeezed. */
export const NOTE_FILE_MAX_BYTES = 50 * 1024 * 1024;

/** A stored attachment, cleaned: only the fields the app writes, and only entries that can be
 * opened. Two kinds share the one list (owner pick 2026-12-18, "+ Attach" menu, File / Map):
 *  - a FILE  {id, key, name, size, type, addedAt}: bytes in the private bucket under `key`;
 *  - a MAP   {id, kind: "map", overlayId, name, addedAt}: a site plan laid on the ground. The
 *    picture and its placement live in `site_plan_overlays` (the same record "Place a site plan"
 *    makes; constraint #11 — overlays converge in code, never in storage), so the note only points.
 * Anything else in the jsonb is dropped rather than trusted. */
export function normalizeNoteFiles(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const f of list) {
    if (!f || typeof f !== "object") continue;
    const name = typeof f.name === "string" ? f.name.trim() : "";
    if (!name) continue;
    const addedAt = typeof f.addedAt === "string" ? f.addedAt : null;
    if (f.kind === "map") {
      const overlayId = typeof f.overlayId === "string" ? f.overlayId : "";
      if (!overlayId) continue;
      out.push({ id: typeof f.id === "string" && f.id ? f.id : `map-${overlayId}`, kind: "map", overlayId, name, addedAt });
      continue;
    }
    const key = typeof f.key === "string" ? f.key : "";
    if (!key) continue;
    out.push({
      id: typeof f.id === "string" && f.id ? f.id : key,
      key, name,
      size: Number.isFinite(Number(f.size)) && Number(f.size) >= 0 ? Number(f.size) : 0,
      type: typeof f.type === "string" ? f.type : "",
      addedAt,
    });
  }
  return out;
}

/** True for a MAP attachment (a site plan on the ground), false for a stored file. */
export function isNoteMap(entry) { return !!entry && entry.kind === "map"; }

/** The map entry a freshly placed site plan becomes on the note. */
export function noteMapEntry(overlay, now = new Date()) {
  const name = String(overlay?.docTitle || overlay?.sourceFileName || "Site plan").trim() || "Site plan";
  return { id: `map-${overlay.id}`, kind: "map", overlayId: overlay.id, name, addedAt: now.toISOString() };
}

/** Longest name a note's file or map row keeps. */
export const NOTE_FILE_NAME_MAX = 200;

/** Rename one attached file or map in a note's draft list (owner 2026-12-18: "let me rename the file
 * from the note … on right click, I should also be able to rename"). Only the DISPLAY name changes: a
 * file's storage key stays put, so Open and Download still find the bytes. A blank name is refused
 * (the old one stays); a file renamed without an extension keeps its old one, so it still opens.
 * Answers { files, changed, name }. */
export function renameNoteEntry(files, id, typed) {
  const list = files || [];
  const i = list.findIndex((f) => f && f.id === id);
  if (i < 0) return { files: list, changed: false, name: null };
  const cur = list[i];
  let name = String(typed ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name) return { files: list, changed: false, name: cur.name };
  if (!isNoteMap(cur)) {
    const ext = /\.[A-Za-z0-9]{1,8}$/.exec(cur.name || "");
    if (ext && !/\.[A-Za-z0-9]{1,8}$/.test(name)) name += ext[0];
  }
  if (name.length > NOTE_FILE_NAME_MAX) name = name.slice(0, NOTE_FILE_NAME_MAX);
  if (name === cur.name) return { files: list, changed: false, name };
  const next = [...list];
  next[i] = { ...cur, name };
  return { files: next, changed: true, name };
}

/** The maps whose name changed between the saved list and the draft: [{ overlayId, name }]. A map's
 * name is its site plan's own name (one home), so Save renames the plan too. */
export function renamedNoteMaps(before, after) {
  const was = new Map();
  for (const f of before || []) if (isNoteMap(f) && f.overlayId) was.set(f.overlayId, f.name);
  const out = [];
  for (const f of after || []) {
    if (isNoteMap(f) && f.overlayId && was.has(f.overlayId) && was.get(f.overlayId) !== f.name) out.push({ overlayId: f.overlayId, name: f.name });
  }
  return out;
}

/** A file name made safe for a storage key: no folders, no control or reserved characters, not
 * empty, and not absurdly long. The DISPLAY name keeps the original; only the key is cleaned. */
export function safeStorageName(name) {
  const base = String(name || "").split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[^A-Za-z0-9._ -]+/g, "_").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  const capped = cleaned.length > 120 ? cleaned.slice(cleaned.length - 120) : cleaned;
  return capped || "file";
}

/** The storage key for one attached file. Uid FIRST, so the bucket's own-folder rule applies. */
export function noteFileKey(uid, fileId, name) {
  return `${uid}/map-notes/${fileId}/${safeStorageName(name)}`;
}

/** The short type tag shown on a file row: the extension, upper-cased (PDF, JPG, DWG…), else FILE. */
export function noteFileTag(name, type = "") {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || ""))?.[1];
  if (ext) return ext.toUpperCase();
  const sub = /^[a-z]+\/([a-z0-9.+-]+)$/i.exec(String(type || ""))?.[1];
  if (sub && sub.length <= 5) return sub.toUpperCase();
  return "FILE";
}

/** A human file size: "820 KB", "2.4 MB". */
export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** What the bucket accepts (storage.buckets.allowed_mime_types for `doc-review-files`, read
 * 2026-12-16): PDFs, JPG/PNG photos and CAD drawings. Keyed by extension because a browser often
 * reports "" or a generic type for a DWG/DXF; the upload sends THIS type, never the browser's guess. */
export const NOTE_FILE_TYPES = {
  pdf: "application/pdf",
  jpg: "image/jpeg", jpeg: "image/jpeg",
  png: "image/png",
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
};
/** The file picker's `accept` list (also what makes an iPhone hand over a JPEG, not a HEIC). */
export const NOTE_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.dwg,.dxf,application/pdf,image/jpeg,image/png";

/** The content type a picked file is stored as, or null when the bucket would refuse it. */
export function noteFileContentType(file) {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(String(file?.name || ""))?.[1]?.toLowerCase();
  if (ext && NOTE_FILE_TYPES[ext]) return NOTE_FILE_TYPES[ext];
  const t = String(file?.type || "").toLowerCase();
  return Object.values(NOTE_FILE_TYPES).includes(t) ? t : null;
}

/** Why a file the person picked cannot be attached (a sentence), or null when it can. Checked
 * BEFORE the upload so a refusal never costs a wait. `count` is how many the note already has. */
export function noteFileProblem(file, count = 0) {
  if (!file) return "No file was picked.";
  const name = String(file.name || "this file");
  if (!(Number(file.size) > 0)) return `${name} is empty.`;
  if (Number(file.size) > NOTE_FILE_MAX_BYTES) return `${name} is ${formatFileSize(file.size)}; a note can hold files up to ${formatFileSize(NOTE_FILE_MAX_BYTES)}.`;
  if (count >= NOTE_FILES_MAX) return `A note can hold up to ${NOTE_FILES_MAX} files and maps.`;
  if (!noteFileContentType(file)) return `${name} can't be attached. A note takes PDFs, photos (JPG, PNG) and drawings (DWG, DXF).`;
  return null;
}

/** The marker tooltip: the headline, plus what the note carries ("· 1 map, 2 files"). */
export function mapNoteTooltip(note) {
  const all = normalizeNoteFiles(note?.files);
  const maps = all.filter(isNoteMap).length, files = all.length - maps;
  const parts = [];
  if (maps) parts.push(`${maps} map${maps === 1 ? "" : "s"}`);
  if (files) parts.push(`${files} file${files === 1 ? "" : "s"}`);
  const head = mapNoteHeadline(note);
  return parts.length ? `${head} · ${parts.join(", ")}` : head;
}

/** The storage keys a SAVE stops pointing at (removed from the note) — safe to delete only AFTER
 * the save has landed, so a failed save never loses a file the note still lists. */
export function droppedNoteFileKeys(before, after) {
  const keys = (list) => normalizeNoteFiles(list).filter((f) => !isNoteMap(f)).map((f) => f.key);
  const keep = new Set(keys(after));
  return keys(before).filter((k) => !keep.has(k));
}

/** Every reason this note cannot be saved, as plain sentences (empty array = saveable). Returned
 * rather than thrown so the editor can show them inline; nothing here silently repairs the note. */
export function validateMapNote(note) {
  const out = [];
  const a = note?.anchor;
  if (!a || typeof a.lat !== "number" || typeof a.lon !== "number" || Number.isNaN(a.lat) || Number.isNaN(a.lon)) {
    out.push("This note has no place on the map yet.");
  } else if (a.kind !== "pin" && a.kind !== "parcel") {
    out.push("This note's anchor is not a pin or a parcel.");
  } else if (a.kind === "parcel" && !a.parcelApn && !a.parcelGeom) {
    // db/map_notes.sql's map_notes_parcel_anchor_has_identity, checked client-side too so the
    // failure reads as a sentence here instead of a Postgres constraint name from the network.
    out.push("This parcel anchor carries no parcel to draw.");
  }
  if (!mapNoteHasText(note) && !normalizeNoteFiles(note?.files).length) out.push("Type a note or attach a file or map before saving.");
  if (normalizeNoteFiles(note?.files).length > NOTE_FILES_MAX) out.push(`A note can hold up to ${NOTE_FILES_MAX} files and maps.`);
  if ((note?.title || "").trim().length > NOTE_TITLE_MAX) out.push(`Keep the title under ${NOTE_TITLE_MAX} characters.`);
  if ((note?.body || "").length > NOTE_BODY_MAX) out.push(`Keep the note under ${NOTE_BODY_MAX} characters.`);
  return out;
}

/** Newest-first by last edit — the order the map layer and any future list read in. Pure, total,
 * and stable for equal timestamps (falls back to id) so a re-render never reshuffles the list. */
export function sortMapNotesByRecency(notes) {
  return [...(notes || [])].sort((a, b) => {
    const ta = Date.parse(a?.updatedAt || a?.createdAt || "") || 0;
    const tb = Date.parse(b?.updatedAt || b?.createdAt || "") || 0;
    if (tb !== ta) return tb - ta;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
}
