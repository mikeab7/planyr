/* experienceStore — the Supabase seam for experiences on the Food map (db/food_experiences.sql). Kept beside foodStore.js, not
 * inside it, because it also speaks to STORAGE (the private `food-experience-photos` bucket), which nothing else in /food does.
 *
 *   food_experiences        one row per place he is considering / going to / has done. Owner-only RLS.
 *   food_experience_photos  one row per picture: where the file is, its caption, its credit, its order. Owner-only RLS.
 *   the bucket              private, one folder per user: <user id>/<experience id>/<random>.jpg
 *
 * A picture is never public. It is shown through a SIGNED link that lasts an hour, made in batches and remembered for the
 * session (`signedUrlsFor`), so opening a card asks once, not once per picture.
 *
 * LOUD-FAILURE: every function returns { data, error } and the caller shows the error; a picture whose file uploaded but whose
 * row was refused is taken back out of storage, so nothing is half-saved. */
import { supabase } from "./supabaseClient.js";
import { fitWithin, PHOTO_MAX_EDGE } from "./experiences.js";

export const PHOTO_BUCKET = "food-experience-photos";
const SIGN_SECONDS = 3600;
const SIGN_REFRESH_MS = (SIGN_SECONDS - 300) * 1000; // ask again a little before a link runs out

const off = () => ({ data: null, error: new Error("Supabase not configured") });

/* The session this device already holds (never auth.getUser(): that is a network trip before every write). RLS re-checks it. */
async function signedInUserId(message) {
  const { data } = await supabase.auth.getSession();
  const uid = data?.session?.user?.id;
  return uid ? { uid } : { error: new Error(message) };
}

export async function fetchAllExperiences() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase.from("food_experiences").select("*").order("created_at", { ascending: true });
  return { data: data || [], error };
}

export async function fetchAllExperiencePhotos() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase.from("food_experience_photos").select("*").order("position", { ascending: true }).order("created_at", { ascending: true });
  return { data: data || [], error };
}

export async function insertExperience(fields) {
  if (!supabase) return off();
  const { uid, error: authErr } = await signedInUserId("Sign in to save an experience");
  if (authErr) return { data: null, error: authErr };
  const { data, error } = await supabase.from("food_experiences").insert({ ...fields, user_id: uid }).select().single();
  return { data, error };
}

export async function updateExperience(id, patch) {
  if (!supabase) return off();
  const { data, error } = await supabase.from("food_experiences").update(patch).eq("id", id).select().single();
  return { data, error };
}

/** Removes the experience, its photo rows (cascade) and its stored files. Files go FIRST: a row without its file would show a
 *  broken picture, a file without its row is merely unreachable. A storage failure stops the delete and says so. */
export async function deleteExperience(id, photos = []) {
  if (!supabase) return off();
  const paths = photos.map((p) => p.storage_path).filter(Boolean);
  if (paths.length) {
    const { error: fileErr } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    if (fileErr) return { data: null, error: fileErr };
  }
  const { error } = await supabase.from("food_experiences").delete().eq("id", id);
  return { data: null, error };
}

/** Shrink a picked picture to at most PHOTO_MAX_EDGE on its long side and re-save it as a JPEG. A phone photo is several MB and
 *  far larger than any screen here; this is what is sent. Returns { blob, width, height }. Browser only. */
export async function shrinkImage(file, maxEdge = PHOTO_MAX_EDGE) {
  const bitmap = typeof createImageBitmap === "function"
    ? await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null)
    : null;
  const source = bitmap || await new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't a picture this browser can read.")); };
    img.src = url;
  });
  const w0 = source.width || source.naturalWidth, h0 = source.height || source.naturalHeight;
  const { width, height } = fitWithin(w0, h0, maxEdge);
  if (!width || !height) throw new Error("That picture is empty.");
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, width, height);
  bitmap?.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.84));
  if (!blob) throw new Error("Couldn't prepare that picture.");
  return { blob, width, height };
}

const randomName = () => {
  try { return crypto.randomUUID(); } catch (_) { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
};

/** Upload one prepared picture and record it. `meta`: { caption, credit, position, width, height }. */
export async function addExperiencePhoto(experienceId, blob, meta = {}) {
  if (!supabase) return off();
  const { uid, error: authErr } = await signedInUserId("Sign in to add a photo");
  if (authErr) return { data: null, error: authErr };
  const path = `${uid}/${experienceId}/${randomName()}.jpg`;
  const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (up.error) return { data: null, error: up.error };
  const { data, error } = await supabase.from("food_experience_photos")
    .insert({ user_id: uid, experience_id: experienceId, storage_path: path, caption: meta.caption || null, credit: meta.credit || null, position: meta.position ?? 0, width: meta.width ?? null, height: meta.height ?? null })
    .select().single();
  if (error) { await supabase.storage.from(PHOTO_BUCKET).remove([path]); return { data: null, error }; } // never a file with no row
  return { data, error: null };
}

export async function updateExperiencePhoto(id, patch) {
  if (!supabase) return off();
  const { data, error } = await supabase.from("food_experience_photos").update(patch).eq("id", id).select().single();
  return { data, error };
}

export async function deleteExperiencePhoto(photo) {
  if (!supabase) return off();
  const { error: fileErr } = await supabase.storage.from(PHOTO_BUCKET).remove([photo.storage_path]);
  if (fileErr) return { data: null, error: fileErr };
  const { error } = await supabase.from("food_experience_photos").delete().eq("id", photo.id);
  return { data: null, error };
}

/* Signed links, remembered for the session: path -> { url, at }. */
const signed = new Map();
export function cachedSignedUrl(path, now = Date.now()) {
  const hit = signed.get(path);
  return hit && now - hit.at < SIGN_REFRESH_MS ? hit.url : null;
}
/** Links for these paths: { [path]: url }. Only the ones not already held are asked for, in one request. */
export async function signedUrlsFor(paths, now = Date.now()) {
  const out = {};
  const need = [];
  for (const p of new Set(paths || [])) {
    const url = cachedSignedUrl(p, now);
    if (url) out[p] = url; else need.push(p);
  }
  if (!need.length || !supabase) return { data: out, error: null };
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(need, SIGN_SECONDS);
  if (error) return { data: out, error };
  for (const row of data || []) {
    if (row?.signedUrl && row.path) { signed.set(row.path, { url: row.signedUrl, at: now }); out[row.path] = row.signedUrl; }
  }
  return { data: out, error: null };
}
export function forgetSignedUrl(path) { signed.delete(path); }
