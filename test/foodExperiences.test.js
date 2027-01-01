/* Experiences on the Food map (owner 2027-01-01, option C + "a bigger photo that takes up the whole phone screen, like
 * width-wise. So not all vertically … where I can like scroll through the photos"). Pure rules + the source guards that keep
 * the privacy and layout promises. The browser proof is ui-audit/verify-food-experiences.mjs. */
// source-scan: the SQL policies, the private bucket and the signed-link rule cannot run in node; the text IS the privacy promise.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  KINDS, STATUSES, kindOf, statusOf, experienceKey, onMap, subline, factsLine, parseThings, thingsToText, experienceMatches,
  experienceSearchRows, walkOrder, stepInWalk, photoIndexAt, photoHeight, photoLine, cleanFields, listOrder, fitWithin, PHOTO_MAX_EDGE,
} from "../src/workspaces/food/lib/experiences.js";
import { buildExperiencePins, pinImageId, pinImageList, EXP_RING_IMAGE } from "../src/workspaces/food/lib/experiencePins.js";
import { searchPins } from "../src/workspaces/food/lib/searchMatches.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const E = (id, name, lat, lon, extra = {}) => ({ id, name, lat, lon, kind: "hike", status: "idea", ...extra });
const zion = E("z", "Zion Canyon", 37.2, -113.0, { region: "Utah" });
const bryce = E("b", "Bryce Canyon", 37.6, -112.2, { region: "Utah", kind: "trip" });
const moab = E("m", "Moab Jeep Week", 38.6, -109.5, { region: "Utah", kind: "jeep", status: "going" });
const skip = E("s", "Crowded Pier", 37.3, -113.1, { status: "pass" });
const all = [zion, bryce, moab, skip];

describe("kinds and statuses", () => {
  it("every kind has a label and a symbol; an unknown kind falls back to Other", () => {
    for (const k of KINDS) { expect(k.label).toBeTruthy(); expect(k.path.length).toBeGreaterThan(20); }
    expect(kindOf("nonsense").key).toBe("other");
  });
  it("four statuses, Idea the default; only Pass is off the map", () => {
    expect(STATUSES.map((s) => s.key)).toEqual(["idea", "going", "been", "pass"]);
    expect(statusOf(undefined).key).toBe("idea");
    expect(all.filter(onMap).map((e) => e.id)).toEqual(["z", "b", "m"]);
  });
  it("an experience key can never collide with a food pin key", () => {
    expect(experienceKey("abc")).toBe("exp:abc");
    expect(experienceKey("abc").startsWith("place:")).toBe(false);
  });
});

describe("card text", () => {
  it("subline = kind then region; facts = best time then cost, each only when present", () => {
    expect(subline(zion)).toBe("Hike · Utah");
    expect(subline({ kind: "bike" })).toBe("Bike");
    expect(factsLine({ best_time: "Late April", cost_note: "About $2,400 for two" })).toBe("Best Late April · About $2,400 for two");
    expect(factsLine({})).toBe("");
  });
  it("things to do: one per line, bullets and blanks dropped, and it round-trips", () => {
    expect(parseThings("- Overlook: 1 mi\n\n• E-bike the road\n  * Swim ")).toEqual(["Overlook: 1 mi", "E-bike the road", "Swim"]);
    expect(parseThings(thingsToText(["a", "b"]))).toEqual(["a", "b"]);
  });
  it("a photo's credit is never dropped, with or without a caption", () => {
    expect(photoLine({ caption: "Sunrise", credit: "A. Walker, CC BY-SA 4.0" })).toBe("Sunrise · Photo: A. Walker, CC BY-SA 4.0");
    expect(photoLine({ caption: null, credit: "C. Reyes, CC0" })).toBe("Photo: C. Reyes, CC0");
    expect(photoLine({ caption: "Mine" })).toBe("Mine");
  });
  it("cleanFields trims, nulls empties, and refuses an unknown kind or status", () => {
    const f = cleanFields({ name: "  Ride ", kind: "rocket", status: "maybe", region: " ", things_to_do: "a\nb", notes: " ok " });
    expect(f).toMatchObject({ name: "Ride", kind: "other", status: "idea", region: null, things_to_do: ["a", "b"], notes: "ok" });
  });
});

describe("the wide photo: as wide as the card, never tall", () => {
  it("a phone-wide picture is a wide landscape shape", () => {
    const h = photoHeight(393, 852);
    expect(h).toBeLessThanOrEqual(393 / 2 + 1);
    expect(h).toBeGreaterThan(150);
  });
  it("a short screen caps it (sideways phone), and it never collapses to nothing", () => {
    expect(photoHeight(360, 500)).toBe(150);
    expect(photoHeight(100, 300)).toBe(120);
  });
  it("which picture is showing follows the strip's scroll position", () => {
    expect(photoIndexAt(0, 393, 3)).toBe(0);
    expect(photoIndexAt(390, 393, 3)).toBe(1);
    expect(photoIndexAt(5000, 393, 3)).toBe(2);
    expect(photoIndexAt(100, 0, 3)).toBe(0);
  });
  it("an uploaded picture is shrunk to the long-edge limit and never enlarged", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: PHOTO_MAX_EDGE, height: Math.round(3000 * (PHOTO_MAX_EDGE / 4000)) });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("next / previous place", () => {
  it("walks nearest first from the one opened, never onto a passed place", () => {
    expect(walkOrder("z", all)).toEqual(["z", "b", "m"]);
  });
  it("steps forward and back and wraps round; nowhere to go = null", () => {
    const o = walkOrder("z", all);
    expect(stepInWalk(o, "z", 1)).toBe("b");
    expect(stepInWalk(o, "z", -1)).toBe("m");
    expect(stepInWalk(o, "m", 1)).toBe("z");
    expect(stepInWalk(["z"], "z", 1)).toBe(null);
  });
});

describe("search", () => {
  it("matches name, region or kind; every typed word must line up", () => {
    expect(experienceMatches("canyon", zion)).toBe(true);
    expect(experienceMatches("utah jeep", moab)).toBe(true);
    expect(experienceMatches("utah jeep", zion)).toBe(false);
    expect(experienceMatches("", zion)).toBe(true);
  });
  it("rows carry the experience and are keyed apart from restaurants on the map", () => {
    const rows = experienceSearchRows("canyon", all);
    expect(rows.map((r) => r.id)).toEqual(["z", "b"]);
    expect(rows[0]).toMatchObject({ kind: "experience", address: "Hike · Utah" });
    const pins = searchPins({ query: "canyon", rows: [...rows, { kind: "place", id: "p1", name: "Canyon Grill", lat: 1, lon: 1 }] });
    expect(pins.keys.has("exp:z")).toBe(true);
    expect(pins.others.map((o) => o.id)).toEqual(["p1"]); // an experience is never drawn as a food dot
  });
  it("List order: going, ideas, been, passed", () => {
    expect(listOrder([skip, zion, moab, { ...bryce, status: "been" }]).map((e) => e.id)).toEqual(["m", "z", "b", "s"]);
  });
});

describe("map pins", () => {
  it("one square per shown experience; a passed one only while its own card is open", () => {
    expect(buildExperiencePins(all).index.map((p) => p.id)).toEqual(["z", "b", "m"]);
    const open = buildExperiencePins(all, { selectedKey: "exp:s" });
    expect(open.index.map((p) => p.id)).toContain("s");
    expect(open.selectedPos).toEqual([37.3, -113.1]);
    expect(open.data.features.some((f) => f.properties.img === EXP_RING_IMAGE)).toBe(true);
  });
  it("a search that hides an experience keeps the open card's pin", () => {
    const out = buildExperiencePins(all, { selectedKey: "exp:z", shown: () => false });
    expect(out.index.map((p) => p.id)).toEqual(["z"]);
  });
  it("status changes the picture: idea, going and been are three different images, for every kind", () => {
    for (const k of KINDS) expect(new Set(["idea", "going", "been"].map((s) => pinImageId(k.key, s))).size).toBe(3);
    expect(pinImageList().length).toBe(KINDS.length * 3);
  });
});

describe("source guards", () => {
  const sql = read("src/workspaces/food/db/food_experiences.sql");
  it("both tables are owner-only: RLS on, every policy `to authenticated` on the row's own user, no anon policy", () => {
    expect(sql).toMatch(/alter table public\.food_experiences enable row level security/);
    expect(sql).toMatch(/alter table public\.food_experience_photos enable row level security/);
    expect(sql).not.toMatch(/to anon|to public/);
    const policies = sql.match(/create policy[\s\S]*?;/g) || [];
    expect(policies.length).toBe(12);
    for (const p of policies) expect(p).toMatch(/to authenticated/);
  });
  it("the photo bucket is PRIVATE and each person reaches only their own folder", () => {
    expect(sql).toMatch(/'food-experience-photos',\s*'food-experience-photos',\s*false/);
    expect((sql.match(/\(select auth\.uid\(\)\)::text = \(storage\.foldername\(name\)\)\[1\]/g) || []).length).toBeGreaterThanOrEqual(4);
  });
  it("a photo row can only hang off the SAME person's experience", () => {
    expect(sql).toMatch(/foreign key \(experience_id, user_id\)\s+references public\.food_experiences \(id, user_id\) on delete cascade/);
  });
  it("pictures are shown through short-lived signed links, never a public URL", () => {
    const store = read("src/workspaces/food/lib/experienceStore.js");
    expect(store).toMatch(/createSignedUrls/);
    expect(store).not.toMatch(/getPublicUrl/);
  });
  it("BUNDLE ISOLATION: nothing here imports from the Site Planner", () => {
    for (const f of ["lib/experiences.js", "lib/experienceStore.js", "lib/experiencePins.js", "lib/useExperiences.js", "components/ExperiencePanel.jsx"]) {
      expect(read(`src/workspaces/food/${f}`)).not.toMatch(/site-planner/);
    }
  });
  it("the picture strip scrolls sideways by itself and never takes the sheet's vertical pull", () => {
    const panel = read("src/workspaces/food/components/ExperiencePanel.jsx");
    expect(panel).toMatch(/touchAction: "pan-x"/);
    expect(panel).toMatch(/scrollSnapType: "x mandatory"/);
    expect(panel).not.toMatch(/window\.(confirm|prompt|alert)\(/);
  });
  it("the phone card opens at its LOW stop (picture + name), so the map stays in view", () => {
    expect(read("src/workspaces/food/components/ExperiencePanel.jsx")).toMatch(/initialSnap=\{isNew \? "half" : "peek"\}/);
  });
});
