/* tripPlanStore — the Supabase seam for trip plans (db/food_trip_plans.sql). Every function returns { data, error } and the
 * caller shows the error (LOUD-FAILURE). Rules live in tripPlans.js, state in useTripPlans.js. */
import { supabase } from "./supabaseClient.js";

const off = () => ({ data: null, error: new Error("Supabase not configured") });
/* The session this device already holds (never auth.getUser(): that is a network trip before every write). RLS re-checks it. */
async function signedInUserId() {
  const { data } = await supabase.auth.getSession();
  const uid = data?.session?.user?.id;
  return uid ? { uid } : { error: new Error("Sign in to plan a trip") };
}

export async function fetchAllTripPlans() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase.from("food_trip_plans").select("*").order("created_at", { ascending: true });
  return { data: data || [], error };
}
export async function fetchAllTripPlanItems() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase.from("food_trip_plan_items").select("*").order("created_at", { ascending: true });
  return { data: data || [], error };
}
export async function createTripPlan(name) {
  if (!supabase) return off();
  const { uid, error: authErr } = await signedInUserId();
  if (authErr) return { data: null, error: authErr };
  const { data, error } = await supabase.from("food_trip_plans").insert({ name, user_id: uid }).select().single();
  return { data, error };
}
export async function updateTripPlan(id, patch) {
  if (!supabase) return off();
  const { data, error } = await supabase.from("food_trip_plans").update(patch).eq("id", id).select().single();
  return { data, error };
}
export async function deleteTripPlan(id) {
  if (!supabase) return off();
  const { error } = await supabase.from("food_trip_plans").delete().eq("id", id);
  return { data: null, error };
}
/** Insert item rows in ONE request. `rows`: [{ role, experience_id | place_id | custom_* }]. Returns the stored rows. */
export async function insertTripPlanItems(planId, rows) {
  if (!supabase) return off();
  const { uid, error: authErr } = await signedInUserId();
  if (authErr) return { data: null, error: authErr };
  const { data, error } = await supabase.from("food_trip_plan_items").insert(rows.map((r) => ({ ...r, plan_id: planId, user_id: uid }))).select();
  return { data: data || null, error };
}
export async function updateTripPlanItem(id, patch) {
  if (!supabase) return off();
  const { data, error } = await supabase.from("food_trip_plan_items").update(patch).eq("id", id).select().single();
  return { data, error };
}
export async function deleteTripPlanItems(ids) {
  if (!supabase) return off();
  if (!ids.length) return { data: null, error: null };
  const { error } = await supabase.from("food_trip_plan_items").delete().in("id", ids);
  return { data: null, error };
}
