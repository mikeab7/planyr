/* The Food map shows only what the search box says (owner 2026-12-31, "it should work like Google"). */
import { describe, it, expect } from "vitest";
import { narrowByKindWord, narrowMatches, nameLinesUp, searchPins, frameForMatches } from "../src/workspaces/food/lib/searchMatches.js";

const names = (rows) => rows.map((r) => r.name);
const N = (...list) => list.map((name, i) => ({ id: `p${i}`, kind: "place", name, lat: 29.7 + i / 100, lon: -95.4 }));

describe("narrowByKindWord", () => {
  it("the owner's own search: every Capital Grille stays, The Capital Pizza goes", () => {
    expect(names(narrowByKindWord("The capital grill", N("The Capital Grille", "The Capital Grill", "The capital pizza")))).toEqual(["The Capital Grille", "The Capital Grill"]);
  });
  it("a half-typed kind word changes nothing yet", () => {
    expect(narrowByKindWord("the capital gri", N("The Capital Grille", "The capital pizza"))).toHaveLength(2);
  });
  it("the plain brand name survives a typed kind word; no row with the word keeps every row", () => {
    expect(names(narrowByKindWord("chilis grill", N("Chili's Grill & Bar", "Chili's")))).toEqual(["Chili's Grill & Bar", "Chili's"]);
    expect(narrowByKindWord("fadis grill", N("Fadi's Mediterranean"))).toHaveLength(1);
  });
  it("'restaurant' is neutral, and a query of only kind words is left alone", () => {
    expect(narrowByKindWord("fadis restaurant", N("Fadis Restaurant LLC", "Fadi's Mediterranean Grill"))).toHaveLength(2);
    expect(narrowByKindWord("the bar", N("The Bar", "Barnaby's"))).toHaveLength(2);
  });
});

describe("narrowMatches — look-alikes drop once something really matches (found live, 2026-12-31)", () => {
  const keep = (q, ...list) => names(narrowMatches(q, N(...list)));
  it("Postino, whole or half typed, never brings Post Oak along", () => {
    for (const q of ["Postino", "Postin"]) expect(keep(q, "Postino Heights", "Postino", "Sushi On Post Oak", "The Post Café")).toEqual(["Postino Heights", "Postino"]);
  });
  it("capital is not Capitan", () => expect(keep("the capital grill", "The Capital Grille", "El Capitan Seafood & Mexican Grill")).toEqual(["The Capital Grille"]));
  it("a misspelling keeps the real chain even when a stray is spelled like the typo", () => {
    expect(keep("chik fila", "Chik Fila", "Chick-fil-A", "Chik-fil-a")).toHaveLength(3);
    expect(keep("whataburgr", "Whataburger", "Whataburger #12")).toHaveLength(2);
    expect(keep("capitl grille", "The Capital Grille")).toHaveLength(1);
  });
  it("apostrophes, plurals, a street and a city still match", () => {
    expect(keep("fadis", "Fadi's Mediterranean Grill", "Fadis Kitchen")).toHaveLength(2);
    expect(keep("tacos", "Torchy's Tacos", "Taco Bell")).toHaveLength(2);
    expect(names(narrowMatches("fadis westheimer", [{ name: "Fadi's", address: "8383 Westheimer Rd" }, { name: "Fadi's", address: "4738 Beechnut St" }]))).toHaveLength(1);
  });
  it("when nothing is close the loose matches stay", () => expect(keep("postinoo", "Post Oak Grill")).toHaveLength(1));
});

describe("nameLinesUp", () => {
  it("is punctuation-blind, allows a slight misspelling, and rejects an unrelated name", () => {
    expect(nameLinesUp("daon", { name: "DAO'N" })).toBe(true);
    expect(nameLinesUp("capitl grill", { name: "Capital Grille" })).toBe(true);
    expect(nameLinesUp("dao", { name: "Dairy Queen" })).toBe(false);
    expect(nameLinesUp("the", { name: "Torchy's Tacos" })).toBe(false);
    expect(nameLinesUp("bb", { name: "Torchy's Tacos" })).toBe(false);
  });
});

describe("searchPins", () => {
  const pin = { kind: "manual", key: "k", name: "DAO'N", lat: 29.738, lon: -95.53 };
  it("keeps his pins by key and adds matching dots already loaded, never a second pin for one restaurant", () => {
    const places = [{ id: "snap", name: "DAO'N", lat: 29.7382, lon: -95.53 }, { id: "far", name: "DAO'N", lat: 30.2, lon: -95.5 }, { id: "x", name: "Torchy's Tacos", lat: 29.74, lon: -95.4 }];
    const { keys, others } = searchPins({ query: "daon", rows: [pin], places });
    expect(keys.size).toBe(1);
    expect(others.map((p) => p.id)).toEqual(["far"]);
  });
  it("no rows and no matching dots draws nothing", () => {
    expect(searchPins({ query: "zzqx", rows: [], places: N("Torchy's Tacos") }).others).toEqual([]);
  });
});

describe("frameForMatches", () => {
  const houston = { south: 29.6, north: 29.9, west: -95.7, east: -95.3 };
  const hou = { lat: 29.75, lon: -95.45 }, woodlands = { lat: 30.15, lon: -95.47 }, dallas = { lat: 32.79, lon: -96.8 };
  it("stays put when a match is already on screen", () => expect(frameForMatches([hou, dallas], houston)).toBeNull());
  it("frames the nearest town's matches, not Houston to Dallas", () => {
    const b = frameForMatches([dallas, hou, woodlands], { south: 29.0, north: 29.2, west: -95.5, east: -95.3 });
    expect([b.south, b.north]).toEqual([29.75, 30.15]);
  });
  it("from a whole-world or whole-state view it zooms in even though every match is on screen", () => {
    expect(frameForMatches([hou, dallas], { south: 25, north: 35, west: -105, east: -92 })).not.toBeNull();
    expect(frameForMatches([hou], { south: -85, north: 85, west: -180, east: 180 })).not.toBeNull();
  });
  it("no matches, no move", () => expect(frameForMatches([], houston)).toBeNull());
});
