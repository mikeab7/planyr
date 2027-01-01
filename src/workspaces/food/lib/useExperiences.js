/* useExperiences — everything FoodApp needs to know about the signed-in person's EXPERIENCES (trips, hikes, Jeep trails, rides):
 * the rows, their photos, short-lived picture links, and the writes. ONE home for this state (FoodApp holds none of it); every
 * write shows at once and is taken back, with the reason, if the cloud refuses it (LOUD-FAILURE: never a silent catch).
 * Pure rules live in experiences.js, the Supabase seam in experienceStore.js. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAllExperiences, fetchAllExperiencePhotos, insertExperience, updateExperience, deleteExperience,
  shrinkImage, addExperiencePhoto, updateExperiencePhoto, deleteExperiencePhoto, signedUrlsFor, forgetSignedUrl,
} from "./experienceStore.js";

const SHOW_KEY = "planarfit:food:show"; // { food, experiences } — which kinds the map draws (per browser; nothing personal in it)
function readShow() {
  try { const v = JSON.parse(localStorage.getItem(SHOW_KEY) || "null"); return { food: v?.food !== false, experiences: v?.experiences !== false }; } catch (_) { return { food: true, experiences: true }; }
}
const say = (err, fallback) => (err && err.message) || fallback;
const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.created_at || "").localeCompare(String(b.created_at || ""));

export function useExperiences({ accountActive }) {
  const [experiences, setExperiences] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [urls, setUrls] = useState({});
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [show, setShowState] = useState(readShow); // stale-ok: a per-browser view choice with ONE owner and one writer (setShow below); nothing else reads or writes the key
  const photosRef = useRef(photos); photosRef.current = photos;
  const expRef = useRef(experiences); expRef.current = experiences;

  const reload = useCallback(async () => {
    if (!accountActive) { setExperiences([]); setPhotos([]); setUrls({}); return; }
    const [e, p] = await Promise.all([fetchAllExperiences(), fetchAllExperiencePhotos()]);
    if (e.error || p.error) { console.error("[food] experiences failed to load", e.error || p.error); setError("Your experiences didn't load. Reload the page to try again."); return; }
    setExperiences(e.data); setPhotos(p.data);
  }, [accountActive]);
  useEffect(() => { reload(); }, [reload]);

  const setShow = useCallback((key, on) => {
    setShowState((s) => {
      const next = { ...s, [key]: on };
      try { localStorage.setItem(SHOW_KEY, JSON.stringify(next)); } catch (_) { /* a private window: the choice just lasts this visit */ }
      return next;
    });
  }, []);

  const photosByExp = useMemo(() => {
    const m = new Map();
    for (const p of [...photos].sort(byPosition)) { if (!m.has(p.experience_id)) m.set(p.experience_id, []); m.get(p.experience_id).push(p); }
    return m;
  }, [photos]);
  const photosFor = useCallback((id) => photosByExp.get(id) || [], [photosByExp]);

  /** Ask for picture links for these experiences (the open one and its neighbours). Links last an hour and are remembered. */
  const wantPhotos = useCallback(async (ids) => {
    const paths = (ids || []).flatMap((id) => (photosByExp.get(id) || []).map((p) => p.storage_path));
    if (!paths.length) return;
    const { data, error: err } = await signedUrlsFor(paths);
    if (err) { console.error("[food] photo links failed", err); setError("Some photos didn't load."); }
    if (data && Object.keys(data).length) setUrls((u) => ({ ...u, ...data }));
  }, [photosByExp]);

  const create = useCallback(async (fields) => {
    setPending(true); setError(null);
    const { data, error: err } = await insertExperience(fields);
    setPending(false);
    if (err || !data) { setError(say(err, "That didn't save. Try again.")); return null; }
    setExperiences((l) => [...l, data]);
    return data;
  }, []);

  const update = useCallback(async (id, patch) => {
    const before = expRef.current.find((e) => e.id === id);
    if (!before) return false;
    setError(null);
    setExperiences((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    const { data, error: err } = await updateExperience(id, patch);
    if (err) {
      setExperiences((l) => l.map((e) => (e.id === id ? before : e)));
      setError(say(err, "That change didn't save."));
      return false;
    }
    if (data) setExperiences((l) => l.map((e) => (e.id === id ? data : e)));
    return true;
  }, []);

  const remove = useCallback(async (id) => {
    const mine = photosRef.current.filter((p) => p.experience_id === id);
    setPending(true); setError(null);
    const { error: err } = await deleteExperience(id, mine);
    setPending(false);
    if (err) { setError(say(err, "That didn't delete. Try again.")); return false; }
    mine.forEach((p) => forgetSignedUrl(p.storage_path));
    setExperiences((l) => l.filter((e) => e.id !== id));
    setPhotos((l) => l.filter((p) => p.experience_id !== id));
    return true;
  }, []);

  const addPhotos = useCallback(async (id, files) => {
    setPhotoBusy(true); setError(null);
    let position = Math.max(-1, ...photosRef.current.filter((p) => p.experience_id === id).map((p) => p.position ?? 0)) + 1;
    let failed = 0, firstErr = null;
    for (const file of files) {
      try {
        const { blob, width, height } = await shrinkImage(file);
        const { data, error: err } = await addExperiencePhoto(id, blob, { position, width, height });
        if (err || !data) { failed += 1; firstErr = firstErr || err; continue; }
        position += 1;
        const link = await signedUrlsFor([data.storage_path]);
        if (link.data) setUrls((u) => ({ ...u, ...link.data }));
        setPhotos((l) => [...l, data]);
      } catch (e) { failed += 1; firstErr = firstErr || e; }
    }
    setPhotoBusy(false);
    if (failed) { console.error("[food] photo upload failed", firstErr); setError(`${failed === files.length ? "Those photos" : `${failed} of ${files.length} photos`} didn't upload. ${say(firstErr, "")}`.trim()); }
    return failed === 0;
  }, []);

  const updatePhoto = useCallback(async (photo, patch) => {
    setPhotos((l) => l.map((p) => (p.id === photo.id ? { ...p, ...patch } : p)));
    const { error: err } = await updateExperiencePhoto(photo.id, patch);
    if (err) { setPhotos((l) => l.map((p) => (p.id === photo.id ? photo : p))); setError(say(err, "That photo change didn't save.")); return false; }
    return true;
  }, []);

  const makeFirstPhoto = useCallback(async (photo) => {
    const lowest = Math.min(0, ...photosRef.current.filter((p) => p.experience_id === photo.experience_id).map((p) => p.position ?? 0));
    return updatePhoto(photo, { position: lowest - 1 });
  }, [updatePhoto]);

  const removePhoto = useCallback(async (photo) => {
    setPhotos((l) => l.filter((p) => p.id !== photo.id));
    const { error: err } = await deleteExperiencePhoto(photo);
    if (err) { setPhotos((l) => [...l, photo]); setError(say(err, "That photo didn't delete.")); return false; }
    forgetSignedUrl(photo.storage_path);
    return true;
  }, []);

  return {
    experiences, photos, photosFor, urls, wantPhotos, error, setError, pending, photoBusy, show, setShow,
    create, update, remove, addPhotos, updatePhoto, makeFirstPhoto, removePhoto, reload,
  };
}
