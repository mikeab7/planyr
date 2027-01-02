/* Trip plans on the Food map (owner 2027-01-01): the pure rules in lib/tripPlans.js, the map's marked ring, and source guards. */
import { describe, it, expect } from "vitest";
// source-scan: the SQL policies and the "a plan never writes to food_experiences" promise cannot run in node; the text IS the rule.
import { readFileSync } from "node:fs";
import {
  validatePlanName, uniquePlanName, identKey, itemKey, findItem, hiddenExperienceIds, markedKeys, visibleExperiences,
  hideOthersTargets, planCounts, countsLine, markedRecords, ideaRows, ideasForPanel,
} from "../src/workspaces/food/lib/tripPlans.js";
import { buildExperiencePins, EXP_MARK_IMAGE, EXP_RING_IMAGE } from "../src/workspaces/food/lib/experiencePins.js";
import { manualPinKey } from "../src/workspaces/food/lib/pinKeys.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const exp = (id, name, status = "idea", kind = "trip") => ({ id, name, status, kind, lat: 1, lon: 2 });
const EXPS = [exp("a", "Moab"), exp("b", "Banff"), exp("c", "Zion", "going", "hike"), exp("p", "Boardwalk", "pass")];
const item = (id, plan_id, role, ident) => ({ id, plan_id, role, experience_id: null, place_id: null, custom_name: null, custom_lat: null, custom_lon: null, ...ident });
const ITEMS = [
  item(1, "P1", "marked", { experience_id: "a" }),
  item(2, "P1", "hidden", { experience_id: "b" }),
  item(3, "P1", "marked", { place_id: "fx-1" }),
  item(4, "P1", "marked", { custom_name: "Taco Truck", custom_lat: 29.7, custom_lon: -95.4 }),
  item(5, "P2", "hidden", { experience_id: "a" }),
  item(6, "P1", "hidden", { experience_id: "gone" }), // its experience was deleted: a ghost until the next load
];

describe("plan names", () => {
  const plans = [{ id: "P1", name: "Moab" }, { id: "P2", name: "Moab 2" }];
  it("a blank or taken name is refused with a message, never replaced", () => {
    expect(validatePlanName("   ", plans).ok).toBe(false);
    expect(validatePlanName("moab", plans)).toEqual({ ok: false, message: 'You already have a trip called "Moab".' });
    expect(validatePlanName("x".repeat(41), plans).ok).toBe(false);
  });
  it("a plan may keep its own name on rename, and spaces are tidied", () => {
    expect(validatePlanName(" MOAB ", plans, "P1")).toEqual({ ok: true, name: "MOAB" });
    expect(validatePlanName("Utah   in  April", plans)).toEqual({ ok: true, name: "Utah in April" });
  });
  it('"Plan this trip" finds a free name', () => {
    expect(uniquePlanName("Banff", plans)).toBe("Banff");
    expect(uniquePlanName("Moab", plans)).toBe("Moab 3");
    expect(validatePlanName(uniquePlanName("x".repeat(80), plans), plans).ok).toBe(true);
  });
});

describe("what a plan hides and marks", () => {
  it("keys meet the map's pin keys", () => {
    expect(identKey({ experience_id: "a" })).toBe("exp:a");
    expect(identKey({ place_id: "fx-1" })).toBe("place:fx-1");
    expect(itemKey(ITEMS[3])).toBe(manualPinKey("Taco Truck", 29.7, -95.4));
  });
  it("no plan open: nothing hidden, nothing ringed (the map is what it was before plans)", () => {
    expect(hiddenExperienceIds(ITEMS, null).size).toBe(0);
    expect(markedKeys(ITEMS, "")).toBe(null);
    expect(visibleExperiences(EXPS, hiddenExperienceIds(ITEMS, null))).toBe(EXPS);
  });
  it("hiding is PER PLAN: P1 hides Banff, P2 hides Moab, neither touches the other", () => {
    expect([...hiddenExperienceIds(ITEMS, "P1")].sort()).toEqual(["b", "gone"]);
    expect([...hiddenExperienceIds(ITEMS, "P2")]).toEqual(["a"]);
    expect(visibleExperiences(EXPS, hiddenExperienceIds(ITEMS, "P1")).map((e) => e.id)).toEqual(["a", "c", "p"]);
    expect(visibleExperiences(EXPS, hiddenExperienceIds(ITEMS, "P2")).map((e) => e.id)).toEqual(["b", "c", "p"]);
  });
  it("the open card's experience always draws, even when hidden", () => {
    expect(visibleExperiences(EXPS, hiddenExperienceIds(ITEMS, "P1"), "b").map((e) => e.id)).toEqual(["a", "b", "c", "p"]);
  });
  it("hiding never removes anything from the experiences themselves", () => {
    const before = JSON.stringify(EXPS);
    visibleExperiences(EXPS, hiddenExperienceIds(ITEMS, "P1")); ideaRows(EXPS, ITEMS, "P1"); hideOthersTargets(EXPS, ITEMS, "P1");
    expect(JSON.stringify(EXPS)).toBe(before);
  });
  it("marked keys cover experiences, restaurants and manual pins", () => {
    expect([...markedKeys(ITEMS, "P1")].sort()).toEqual(["exp:a", "place:fx-1", manualPinKey("Taco Truck", 29.7, -95.4)].sort());
  });
  it("a thing is found once per plan, whatever its role (so hide and mark never make two rows)", () => {
    expect(findItem(ITEMS, "P1", { experience_id: "b" }).id).toBe(2);
    expect(findItem(ITEMS, "P2", { experience_id: "b" })).toBeUndefined();
    expect(findItem(ITEMS, "P1", { place_id: "fx-1" }).id).toBe(3);
  });
  it('"Hide all the others" targets only what is on the map and neither marked nor already hidden', () => {
    expect(hideOthersTargets(EXPS, ITEMS, "P1")).toEqual(["c"]); // a marked, b hidden, p passed
    expect(hideOthersTargets(EXPS, ITEMS, "P2").sort()).toEqual(["b", "c"]);
  });
  it("counts skip a ghost item whose experience is gone", () => {
    expect(planCounts(ITEMS, "P1", EXPS)).toEqual({ marked: 3, hidden: 1 });
    expect(countsLine({ marked: 3, hidden: 1 })).toBe("3 marked · 1 trip idea hidden");
    expect(countsLine({ marked: 0, hidden: 0 })).toBe("0 marked");
    expect(countsLine({ marked: 1, hidden: 4 })).toBe("1 marked · 4 trip ideas hidden");
  });
  it("marked rows name each thing; a place still loading shows … rather than vanishing", () => {
    const rows = markedRecords(ITEMS, "P1", { experiences: EXPS, nameOfPlace: () => null });
    expect(rows.map((r) => [r.kind, r.name])).toEqual([["experience", "Moab"], ["place", "…"], ["manual", "Taco Truck"]]);
    expect(markedRecords(ITEMS, "P1", { experiences: EXPS, nameOfPlace: () => ({ name: "Fadi's", lat: 1, lon: 2 }) })[1].name).toBe("Fadi's");
  });
  it("the ideas list: marked, then shown, then hidden; passed places are left out", () => {
    expect(ideaRows(EXPS, ITEMS, "P1").map((r) => [r.exp.id, r.state])).toEqual([["a", "marked"], ["c", "shown"], ["b", "hidden"]]);
  });
});

describe("the map's ring for a marked experience", () => {
  it("a marked pin gets the quiet ring, the open one keeps the selection ring, an unmarked one gets neither", () => {
    const out = buildExperiencePins(EXPS, { selectedKey: "exp:c", marked: new Set(["exp:a", "exp:c"]) });
    const imgs = out.data.features.map((f) => f.properties.img);
    expect(imgs.filter((i) => i === EXP_MARK_IMAGE).length).toBe(1);
    expect(imgs.filter((i) => i === EXP_RING_IMAGE).length).toBe(1);
    expect(buildExperiencePins(EXPS, {}).data.features.some((f) => f.properties.img === EXP_MARK_IMAGE)).toBe(false);
  });
});

describe("source guards", () => {
  const sql = read("src/workspaces/food/db/food_trip_plans.sql");
  it("both tables are owner-only: RLS on, every policy `to authenticated`, no anon policy", () => {
    expect(sql).toMatch(/alter table public\.food_trip_plans enable row level security/);
    expect(sql).toMatch(/alter table public\.food_trip_plan_items enable row level security/);
    expect(sql).not.toMatch(/to anon|to public/);
    const policies = sql.match(/create policy[\s\S]*?;/g) || [];
    expect(policies.length).toBe(8);
    for (const p of policies) expect(p).toMatch(/to authenticated[\s\S]*\(select auth\.uid\(\)\) = user_id/);
  });
  it("an item can only hang off the SAME person's plan and the SAME person's experience", () => {
    expect(sql).toMatch(/foreign key \(plan_id, user_id\)\s+references public\.food_trip_plans \(id, user_id\) on delete cascade/);
    expect(sql).toMatch(/foreign key \(experience_id, user_id\)\s+references public\.food_experiences \(id, user_id\) on delete cascade/);
  });
  it("only an experience can be hidden, and a thing has one row per plan", () => {
    expect(sql).toMatch(/check \(role <> 'hidden' or experience_id is not null\)/);
    expect((sql.match(/create unique index if not exists food_trip_plan_items_plan_/g) || []).length).toBe(3);
  });
  it("a plan never writes to the experiences table (hiding is not deleting)", () => {
    for (const f of ["lib/tripPlanStore.js", "lib/useTripPlans.js", "lib/tripPlans.js"]) {
      expect(read(`src/workspaces/food/${f}`)).not.toMatch(/from\("food_experiences"\)|deleteExperience|updateExperience/);
    }
  });
  it("BUNDLE ISOLATION and no dialog boxes", () => {
    for (const f of ["lib/tripPlans.js", "lib/tripPlanStore.js", "lib/useTripPlans.js", "components/TripPanel.jsx", "components/TripControl.jsx"]) {
      const src = read(`src/workspaces/food/${f}`);
      expect(src).not.toMatch(/site-planner/);
      expect(src).not.toMatch(/window\.(confirm|prompt|alert)\(/);
    }
  });
});

describe("trip plans: the run-down list (from the list, or by area)", () => {
  const rows = [
    { exp: { id: "z", name: "Zion", lat: 37.2, lon: -113 }, state: "marked" },
    { exp: { id: "a", name: "Arches", lat: 38.7, lon: -109.6 }, state: "hidden" },
    { exp: { id: "b", name: "Banff", lat: 51.2, lon: -115.6 }, state: "shown" },
    { exp: { id: "n", name: "Nowhere", lat: null, lon: null }, state: "shown" },
  ];
  const utah = { south: 36, north: 42, west: -114, east: -109 };
  it("All lists everything by name only, so a row never jumps when its state changes", () => {
    expect(ideasForPanel(rows).map((r) => r.exp.id)).toEqual(["a", "b", "n", "z"]);
    expect(ideasForPanel(rows, { scope: "all", bounds: utah }).length).toBe(4);
  });
  it("In this map view keeps only what is inside the map's area", () => {
    expect(ideasForPanel(rows, { scope: "view", bounds: utah }).map((r) => r.exp.id)).toEqual(["a", "z"]);
    expect(ideasForPanel(rows, { scope: "view", bounds: { south: -60, north: -50, west: 0, east: 10 } })).toEqual([]);
    expect(ideasForPanel(rows, { scope: "view", bounds: null })).toEqual([]); // no map area known yet: nothing is claimed to be in it
  });
  it("a view that crosses the date line still works", () => {
    const fiji = [{ exp: { id: "f", name: "Fiji", lat: -17.7, lon: 178 }, state: "shown" }, { exp: { id: "s", name: "Samoa", lat: -13.8, lon: -172 }, state: "shown" }, ...rows];
    expect(ideasForPanel(fiji, { scope: "view", bounds: { south: -25, north: -5, west: 170, east: -165 } }).map((r) => r.exp.id)).toEqual(["f", "s"]);
  });
  it("does not reorder the caller's array", () => {
    const before = rows.map((r) => r.exp.id);
    ideasForPanel(rows);
    expect(rows.map((r) => r.exp.id)).toEqual(before);
  });
});
