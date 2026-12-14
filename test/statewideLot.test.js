/* Ohio statewide lots (sweep 2026-11-29, NEW-1/NEW-2): the card says where the lot came from and how old that copy is (#39/#40), a bare
 * auditor link is hidden (#45), an outline-only lot says so once, and the padded situs column is searchable. Fixtures are the real rows
 * the sweep measured (Warren County, Lebanon / Turtlecreek / Franklin box). */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ParcelInfoCard from "../src/workspaces/site-planner/components/ParcelInfoCard.jsx";
import { statewideAsOf, statewideSourceLine, isBlankStatewideLot, statewideAuditorLink, statewideLotNotes, paddedAddressPattern } from "../src/workspaces/site-planner/lib/statewideLot.js";
import { buildParcelWhere } from "../src/workspaces/site-planner/lib/parcelQuery.js";
import { COUNTIES_MAP } from "../src/workspaces/site-planner/lib/counties.js";

const BARE = "https://auditor.warrencountyohio.gov/PropertySearch/Summary/Index?account_nbr=";
const BLANK_IDS = ["12064890090", "08254100070", "16363280010", "08191250100", "08322760061", "07041020120", "12022000110", "08252850150", "13341540130", "11012900220"];
const blank = (id) => ({ LocalParcelID: id, StateParcelID: id, County: "Warren", CAMADataSite: BARE, LandArea: null, SitusAddressAll: null, StateLUC: null, CurrentTo: 1691989200000 });
const COMPLETE = { LocalParcelID: "16302530020", StateParcelID: "16302530020", County: "Warren", CAMADataSite: BARE + "1110659", LandArea: 1.0, SitusAddressAll: "305  LAKEVIEW DR  MASON 45040", StateLUC: "510: Res-Single Family", CurrentTo: 1691989200000 };
const html = (attrs, extra = {}) => renderToStaticMarkup(createElement(ParcelInfoCard, { info: { status: "found", county: "oh_statewide", addr: "305 Lakeview Dr", acct: attrs.LocalParcelID, acres: 1.02, attrs, ...extra } }));

describe("Ohio data date (NEW-1)", () => {
  it("reads the row's own CurrentTo", () => {
    expect(statewideAsOf("oh_statewide", COMPLETE)).toBe("2023-08");
    expect(statewideSourceLine("oh_statewide", COMPLETE)).toBe("Shown from Ohio’s statewide parcel layer, data as of August 2023.");
  });
  it("a county refreshed later shows its own later date", () => {
    expect(statewideAsOf("oh_statewide", { CurrentTo: Date.UTC(2026, 4, 3) })).toBe("2026-05");
  });
  it("null / zero / junk / future → date not published, never a guess", () => {
    for (const v of [null, undefined, "", 0, "abc", Date.now() + 10 * 864e5]) {
      expect(statewideAsOf("oh_statewide", { CurrentTo: v })).toBeNull();
      expect(statewideSourceLine("oh_statewide", { CurrentTo: v })).toBe("Shown from Ohio’s statewide parcel layer, date not published.");
    }
  });
  it("rows that declare no asOfField (a county row, another state) get nothing", () => {
    expect(statewideSourceLine("fortbend", COMPLETE)).toBeNull();
    expect(statewideLotNotes("nv_statewide", COMPLETE)).toBeNull();
    expect(COUNTIES_MAP.oh_statewide.asOfField).toBe("CurrentTo");
  });
  it("is not in the copy table (statewide rows are absent from parcelCopies on purpose)", async () => {
    const { PARCEL_COPIES } = await import("../src/workspaces/site-planner/lib/parcelCopies.js");
    expect(PARCEL_COPIES.oh_statewide).toBeUndefined();
  });
});

describe("Ohio outline-only lots (NEW-2)", () => {
  it("bare auditor prefix is not a link; the auditor's search page is offered instead", () => {
    const a = statewideAuditorLink("oh_statewide", blank(BLANK_IDS[0]));
    expect(a).toMatchObject({ href: "https://auditor.warrencountyohio.gov/PropertySearch/", search: true });
    expect(a.label).toBe("Look up on the Warren County Auditor’s site");
  });
  it("a filled link is kept (reverse case)", () => {
    expect(statewideAuditorLink("oh_statewide", COMPLETE)).toEqual({ href: BARE + "1110659", label: "Open the Warren County Auditor’s record" });
  });
  /* 2026-12-14 regression: valid links with NO query string were hidden. Shapes below are the three the layer publishes; Franklin (path-style record) and
   * Cuyahoga (county search/landing page) were the two live-check found vanishing. Warren is the only county that publishes the dead bare-prefix shape. */
  it.each([
    ["Franklin", "https://audr-apps.franklincountyohio.gov/PropertySearch/parcel/010-000001-00", "Open the Franklin County Auditor’s record", false],
    ["Franklin", "https://audr-apps.franklincountyohio.gov/PropertySearch?pin=010-000001-00", "Open the Franklin County Auditor’s record", false],
    ["Cuyahoga", "https://myplace.cuyahogacounty.gov", "Look up on the Cuyahoga County Auditor’s site", true],
    ["Cuyahoga", "https://myplace.cuyahogacounty.gov/", "Look up on the Cuyahoga County Auditor’s site", true],
    ["Hamilton", "https://wedge.hcauditor.org/view/re/0010001000100", "Open the Hamilton County Auditor’s record", false],
    ["Summit", "https://fiscaloffice.summitoh.net/index.php/property-search?parcel=1&x=", "Look up on the Summit County Auditor’s site", false], // trailing value empty AND not Warren-shaped → hidden below
  ])("%s: a link with no query / a filled query survives", (county, url, label, search) => {
    const a = statewideAuditorLink("oh_statewide", { County: county, CAMADataSite: url });
    if (county === "Summit") { expect(a).toBeNull(); return; }
    expect(a).toEqual({ href: url, label, ...(search ? { search: true } : {}) });
  });
  it("full-detail AND blank lots keep a valid no-query link (every shape)", () => {
    for (const url of ["https://audr-apps.franklincountyohio.gov/PropertySearch/parcel/010-000001-00", "https://myplace.cuyahogacounty.gov"]) {
      expect(statewideAuditorLink("oh_statewide", { ...COMPLETE, County: "X", CAMADataSite: url }).href).toBe(url);
      expect(statewideAuditorLink("oh_statewide", { ...blank("1"), County: "X", CAMADataSite: url }).href).toBe(url);
      expect(html({ ...COMPLETE, CAMADataSite: url })).toContain(url);
      expect(html({ ...blank("1"), CAMADataSite: url })).toContain(url);
    }
  });
  it("an unknown-shaped bare link is hidden, never shown dead", () => {
    expect(statewideAuditorLink("oh_statewide", { County: "X", CAMADataSite: "https://example.gov/rec?id=" })).toBeNull();
    expect(statewideAuditorLink("oh_statewide", { CAMADataSite: null })).toBeNull();
  });
  it("all ten sampled blank lots are detected; the complete lot is not", () => {
    for (const id of BLANK_IDS) expect(isBlankStatewideLot("oh_statewide", blank(id))).toBe(true);
    expect(isBlankStatewideLot("oh_statewide", COMPLETE)).toBe(false);
    expect(isBlankStatewideLot("oh_statewide", { ...COMPLETE, SitusAddressAll: null, StateLUC: "  " })).toBe(false); // one detail present → not blank
  });
  it("card for a blank lot: one honest line, outline acreage labelled, no empty rows, no dead link, source + privacy once", () => {
    const h = html(blank(BLANK_IDS[0]));
    expect(h).toContain("has no details for this lot");
    expect(h).toContain("Acreage (measured from outline)");
    expect(h).toContain("data as of August 2023");
    expect(h).toContain("Owner and value are not published");
    expect(h).not.toContain("account_nbr=\"");
    expect(h).toContain("https://auditor.warrencountyohio.gov/PropertySearch/");
    expect((h.match(/has no details/g) || []).length).toBe(1);
  });
  it("card for a complete lot (reverse): real link, plain acreage label, no blank line", () => {
    const h = html(COMPLETE);
    expect(h).toContain("account_nbr=1110659");
    expect(h).toContain("Acreage (measured)");
    expect(h).not.toContain("outline");
    expect(h).not.toContain("has no details");
    expect(h).toContain("data as of August 2023");
  });
  it("blank lot with no measurable outline shows no acreage row rather than 0", () => {
    expect(html(blank(BLANK_IDS[1]), { acres: null })).not.toMatch(/Acreage/);
  });
});

describe("Ohio search fields (NEW-2)", () => {
  it("declares the id and address columns", () => {
    expect(COUNTIES_MAP.oh_statewide).toMatchObject({ idField: "LocalParcelID", addrField: "SitusAddressAll", addrPadded: true });
  });
  it("padded situs: typed words match across runs of spaces", () => {
    expect(paddedAddressPattern("  305   Lakeview Dr ")).toBe("305%Lakeview%Dr");
    const w = buildParcelWhere({ meta: { fields: [] }, mode: "address", value: "305 Lakeview Dr", addrField: "SitusAddressAll", addrPadded: true });
    expect(w).toBe("UPPER(SitusAddressAll) LIKE UPPER('%305%Lakeview%Dr%')");
  });
  it("other counties keep their exact LIKE (reverse)", () => {
    expect(buildParcelWhere({ meta: { fields: [] }, mode: "address", value: "305 Lakeview Dr", addrField: "SITUS" })).toBe("UPPER(SITUS) LIKE UPPER('%305 Lakeview Dr%')");
  });
  it("id search uses LocalParcelID", () => {
    expect(buildParcelWhere({ meta: { fields: [{ name: "LocalParcelID", type: "esriFieldTypeString" }] }, mode: "id", value: "16302530020", idField: "LocalParcelID" })).toContain("LocalParcelID");
  });
});
