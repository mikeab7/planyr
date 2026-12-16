import { describe, it, expect } from "vitest";
import { sanitizeCredit, compactEntries } from "../src/shared/map/compactAttribution.js";

describe("compact map credits", () => {
  it("drops keyboard-mash chunks but keeps real credits", () => {
    expect(sanitizeCredit("W.B.R. Assessor, vcbcvbxcvbxcbxcvbxcvb, Assumption Parish Assessor's Office")).toBe("W.B.R. Assessor, Assumption Parish Assessor's Office");
  });
  it("keeps an email or URL chunk and linked credits untouched", () => {
    expect(sanitizeCredit("Contact nysgis@its.ny.gov, Cook County")).toBe("Contact nysgis@its.ny.gov, Cook County");
    expect(sanitizeCredit('<a href="x">Leaflet</a>')).toBe('<a href="x">Leaflet</a>');
  });
  it("lists each live credit once, in order, skipping removed ones", () => {
    expect(compactEntries({ "Esri": 1, "Cook County": 2, "Gone": 0, " Esri ": 1 })).toEqual(["Esri", "Cook County"]);
  });
});
