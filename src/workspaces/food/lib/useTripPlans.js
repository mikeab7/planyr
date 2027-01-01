/* useTripPlans — everything FoodApp needs to know about the signed-in person's TRIP PLANS: the plans, their item rows, which plan
 * is OPEN on this browser, and the writes. ONE home for this state (FoodApp holds none of it). Every write shows at once and is
 * taken back, with the reason, if the cloud refuses it (LOUD-FAILURE: never a silent catch).
 * Pure rules live in tripPlans.js, the Supabase seam in tripPlanStore.js. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAllTripPlans, fetchAllTripPlanItems, createTripPlan, updateTripPlan, deleteTripPlan,
  insertTripPlanItems, updateTripPlanItem, deleteTripPlanItems,
} from "./tripPlanStore.js";
import { validatePlanName, uniquePlanName, findItem, itemsOfPlan, hideOthersTargets } from "./tripPlans.js";

const OPEN_KEY = "planarfit:food:trip"; // the id of the plan being worked on, per browser (nothing personal in it)
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) || ""; } catch (_) { return ""; } };
const say = (err, fallback) => (err && err.message) || fallback;
const isTemp = (id) => String(id || "").startsWith("optimistic-");

export function useTripPlans({ accountActive, experiences }) {
  const [plans, setPlans] = useState([]);
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenIdState] = useState(readOpen); // stale-ok: a per-browser view choice with ONE owner and one writer (setOpen below); nothing else reads or writes the key
  const [error, setError] = useState(null);
  const itemsRef = useRef(items); itemsRef.current = items;
  const plansRef = useRef(plans); plansRef.current = plans;
  const expRef = useRef(experiences); expRef.current = experiences;
  const tempRef = useRef(0);

  const reload = useCallback(async () => {
    if (!accountActive) { setPlans([]); setItems([]); setLoaded(false); return; }
    const [p, i] = await Promise.all([fetchAllTripPlans(), fetchAllTripPlanItems()]);
    if (p.error || i.error) { console.error("[food] trip plans failed to load", p.error || i.error); setError("Your trip plans didn't load. Reload the page to try again."); return; }
    setPlans(p.data); setItems(i.data); setLoaded(true);
  }, [accountActive]);
  useEffect(() => { reload(); }, [reload]);

  const setOpen = useCallback((id) => {
    setOpenIdState(id || "");
    setError(null);
    try { if (id) localStorage.setItem(OPEN_KEY, id); else localStorage.removeItem(OPEN_KEY); } catch (_) { /* a private window: the choice just lasts this visit */ }
  }, []);
  // The plan this browser remembered may have been deleted on another device: once the plans are in, a stale id is dropped.
  const openPlan = useMemo(() => plans.find((p) => p.id === openId) || null, [plans, openId]);
  useEffect(() => { if (loaded && openId && !openPlan) setOpen(""); }, [loaded, openId, openPlan, setOpen]);

  /* ── item writes ─────────────────────────────────────────────────────────────────────────────────────────────── */
  const addRows = useCallback(async (planId, rows, failMessage) => {
    if (!rows.length) return true;
    const temps = rows.map((r) => ({ ...r, id: `optimistic-${++tempRef.current}`, plan_id: planId }));
    const tempIds = new Set(temps.map((t) => t.id));
    setError(null);
    setItems((l) => [...l, ...temps]);
    const { data, error: err } = await insertTripPlanItems(planId, rows);
    if (err || !data) { setItems((l) => l.filter((i) => !tempIds.has(i.id))); setError(say(err, failMessage)); return false; }
    setItems((l) => [...l.filter((i) => !tempIds.has(i.id)), ...data]);
    return true;
  }, []);
  const setRole = useCallback(async (row, role, failMessage) => {
    if (isTemp(row.id)) { setError("Still saving. Try that again in a moment."); return false; }
    setError(null);
    setItems((l) => l.map((i) => (i.id === row.id ? { ...i, role } : i)));
    const { data, error: err } = await updateTripPlanItem(row.id, { role });
    if (err) { setItems((l) => l.map((i) => (i.id === row.id ? row : i))); setError(say(err, failMessage)); return false; }
    if (data) setItems((l) => l.map((i) => (i.id === row.id ? data : i)));
    return true;
  }, []);
  const dropRows = useCallback(async (rows, failMessage) => {
    if (!rows.length) return true;
    if (rows.some((r) => isTemp(r.id))) { setError("Still saving. Try that again in a moment."); return false; }
    const ids = new Set(rows.map((r) => r.id));
    setError(null);
    setItems((l) => l.filter((i) => !ids.has(i.id)));
    const { error: err } = await deleteTripPlanItems([...ids]);
    if (err) { setItems((l) => [...l, ...rows]); setError(say(err, failMessage)); return false; }
    return true;
  }, []);

  /** Mark a place as part of the plan. `ident`: { experience_id } | { place_id } | { custom_name, custom_lat, custom_lon }. */
  const mark = useCallback((planId, ident) => {
    const row = findItem(itemsRef.current, planId, ident);
    if (row) return row.role === "marked" ? Promise.resolve(true) : setRole(row, "marked", "Couldn't add that to the trip.");
    return addRows(planId, [{ ...ident, role: "marked" }], "Couldn't add that to the trip.");
  }, [addRows, setRole]);
  const unmark = useCallback((planId, ident) => {
    const row = findItem(itemsRef.current, planId, ident);
    return row && row.role === "marked" ? dropRows([row], "Couldn't take that off the trip.") : Promise.resolve(true);
  }, [dropRows]);
  /** Hide an experience while this plan is open. A marked one stops being marked (one row, its role changes). */
  const hide = useCallback((planId, experienceId) => {
    const row = findItem(itemsRef.current, planId, { experience_id: experienceId });
    if (row) return row.role === "hidden" ? Promise.resolve(true) : setRole(row, "hidden", "Couldn't hide that.");
    return addRows(planId, [{ experience_id: experienceId, role: "hidden" }], "Couldn't hide that.");
  }, [addRows, setRole]);
  const show = useCallback((planId, experienceId) => {
    const row = findItem(itemsRef.current, planId, { experience_id: experienceId });
    return row && row.role === "hidden" ? dropRows([row], "Couldn't bring that back.") : Promise.resolve(true);
  }, [dropRows]);
  const hideOthers = useCallback((planId) => addRows(
    planId, hideOthersTargets(expRef.current, itemsRef.current, planId).map((id) => ({ experience_id: id, role: "hidden" })), "Couldn't hide the other trip ideas.",
  ), [addRows]);
  const showAll = useCallback((planId) => dropRows(
    itemsOfPlan(itemsRef.current, planId).filter((i) => i.role === "hidden"), "Couldn't bring the trip ideas back.",
  ), [dropRows]);

  /* ── plan writes ─────────────────────────────────────────────────────────────────────────────────────────────── */
  /** Make a plan and open it. `seedExperienceId`: "Plan this trip" on a card: that place is marked and every other TRIP
   *  (kind "trip": a hike or a sight he pinned near it stays) is hidden for this plan. -> { ok, plan } | { ok: false, message }. */
  const create = useCallback(async (name, { seedExperienceId = null, auto = false } = {}) => {
    const wanted = auto ? uniquePlanName(name, plansRef.current) : name;
    const v = validatePlanName(wanted, plansRef.current);
    if (!v.ok) return { ok: false, message: v.message };
    const { data, error: err } = await createTripPlan(v.name);
    if (err || !data) {
      const message = /duplicate|unique/i.test(err?.message || "") ? `You already have a trip called "${v.name}".` : say(err, "Couldn't start that trip.");
      return { ok: false, message };
    }
    setPlans((l) => [...l, data]);
    setOpen(data.id);
    if (seedExperienceId) {
      const others = expRef.current.filter((e) => e.id !== seedExperienceId && e.status !== "pass" && e.kind === "trip").map((e) => ({ experience_id: e.id, role: "hidden" }));
      await addRows(data.id, [{ experience_id: seedExperienceId, role: "marked" }, ...others], "The trip was started, but the other trip ideas couldn't be hidden.");
    }
    return { ok: true, plan: data };
  }, [addRows, setOpen]);

  const rename = useCallback(async (id, name) => {
    const v = validatePlanName(name, plansRef.current, id);
    if (!v.ok) return { ok: false, message: v.message };
    const before = plansRef.current.find((p) => p.id === id);
    setPlans((l) => l.map((p) => (p.id === id ? { ...p, name: v.name } : p)));
    const { data, error: err } = await updateTripPlan(id, { name: v.name });
    if (err) { setPlans((l) => l.map((p) => (p.id === id ? before : p))); return { ok: false, message: say(err, "Couldn't rename that trip.") }; }
    if (data) setPlans((l) => l.map((p) => (p.id === id ? data : p)));
    return { ok: true };
  }, []);

  const remove = useCallback(async (id) => {
    setError(null);
    const { error: err } = await deleteTripPlan(id);
    if (err) { setError(say(err, "Couldn't delete that trip.")); return false; }
    setPlans((l) => l.filter((p) => p.id !== id));
    setItems((l) => l.filter((i) => i.plan_id !== id)); // the database removed them by cascade
    if (openId === id) setOpen("");
    return true;
  }, [openId, setOpen]);

  return { plans, items, openPlan, setOpen, error, setError, create, rename, remove, mark, unmark, hide, show, hideOthers, showAll, reload };
}
