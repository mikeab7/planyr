/* mapNoteFiles — the BYTES of files attached to a map note (NEW-1, 2026-12-16, option A).
 *
 * The LIST of a note's files lives on the note row (`map_notes.files`, read/written by
 * mapNotesStore.js with the rest of the note). This module only moves bytes: upload one file,
 * hand back a short-lived link to open or download it, and release bytes a saved note no longer
 * lists. Same private bucket as Review's source files and the site-plan rasters, with the uploader's
 * uid as the FIRST folder so the bucket's existing own-folder policy covers it unchanged; teammates
 * who can see a team-shared note read its files through db/map_notes_files.sql's narrow policy.
 *
 * LOUD-FAILURE: every call returns { data, error } with a plain-words error; nothing here reports a
 * success it did not get. `removeNoteFileBytes` returns its error too, so the caller can say that a
 * cleanup failed (the note itself is already right; an orphaned byte is wasted space, not lost work).
 */
import { supabase } from "../../../workspaces/site-planner/lib/supabase.js";
import { getUser } from "../../../workspaces/site-planner/lib/auth.js";
import { noteFileKey, noteFileProblem, noteFileContentType } from "./mapNotes.js";

export const BUCKET = "doc-review-files";
/** How long an open/download link works. Long enough to load a big PDF, short enough not to leak. */
export const LINK_SECONDS = 600;

const newFileId = () =>
  (globalThis.crypto?.randomUUID?.() || `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

/** Upload one picked File. `count` is how many files the note already lists (for the cap).
 * → { data: { id, key, name, size, type, addedAt }, error } */
export async function uploadNoteFile(file, { count = 0 } = {}) {
  const problem = noteFileProblem(file, count);
  if (problem) return { data: null, error: new Error(problem) };
  if (!supabase) return { data: null, error: new Error("Sign in to attach files.") };
  const user = await getUser();
  const uid = user && user.id;
  if (!uid) return { data: null, error: new Error("Sign in to attach files.") };
  const id = newFileId();
  const key = noteFileKey(uid, id, file.name);
  const { error } = await supabase.storage.from(BUCKET).upload(key, file, {
    contentType: noteFileContentType(file),
    upsert: false,
  });
  if (error) return { data: null, error: new Error(`${file.name} didn't upload: ${error.message || error}`) };
  return {
    data: { id, key, name: String(file.name || "file"), size: Number(file.size) || 0, type: noteFileContentType(file), addedAt: new Date().toISOString() },
    error: null,
  };
}

/** A short-lived link to the file. `download: true` makes the browser save it under its own name. */
export async function noteFileLink(entry, { download = false } = {}) {
  if (!supabase) return { data: null, error: new Error("Sign in to open attached files.") };
  if (!entry?.key) return { data: null, error: new Error("This file has no stored copy.") };
  const opts = download ? { download: entry.name || true } : undefined;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(entry.key, LINK_SECONDS, opts);
  if (error || !data?.signedUrl) return { data: null, error: new Error(`Couldn't open ${entry.name || "the file"}: ${error?.message || "no link came back"}`) };
  return { data: data.signedUrl, error: null };
}

/** Release bytes nothing lists any more: uploads abandoned by Cancel, files removed and then saved.
 * Only the uploader can remove them (own-folder policy). → { error } */
export async function removeNoteFileBytes(keys) {
  const list = (keys || []).filter(Boolean);
  if (!list.length) return { error: null };
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.storage.from(BUCKET).remove(list);
  return { error: error || null };
}
