/* B2671441 (owner, 2026-12-22) — a lot's colour fill is one more polygon on the plan: "It should just be consistent with
 * like other elements … It's just like another polygon effectively."
 *
 * So at every setting a map layer gives the SAME answer over a filled lot as over a building: under both, or over both.
 * FEMA is the hard case (one row, two pictures: the zones and their outlines). The export is stubbed: zones answer blue,
 * outlines answer red, both see-through and covering the whole view, so a point where the layer shows changes colour.
 * Arms: bare ground (known answer: the layer always shows) · the solid lot fill · the building. */
import { test, expect } from "@playwright/test";
import { openPlannerLayers, setLayer, openRowMenu } from "./lib/layersPanel.js";

const SITE = {
  schemaVersion: 12, id: "fill-one-order", groupId: "fill-one-order", site: "Fill One Order", name: "Fill One Order",
  updatedAt: 1783000000000, teamId: null, ownerId: null, scheduleProjectId: null, scheduleProjectName: null,
  origin: { lat: 29.6232, lon: -95.624 }, county: "fortbend", status: "active",
  parcels: [{ id: "p1", points: [{ x: 0, y: 0 }, { x: 1320, y: 0 }, { x: 1320, y: 1320 }, { x: 0, y: 1320 }], active: true, z: 0, fill: "#ffe600", fillOpacity: 1 }],
  underlay: null, parcelDrawings: [], sheetOverlays: [], settings: {},
  els: [{ id: "b1", type: "building", cx: 900, cy: 900, w: 500, h: 400, rot: 0, fill: "#8a8a8a" }],
};
const AT = { ground: { x: 660, y: 1420 }, fill: { x: 500, y: 450 }, building: { x: 960, y: 1000 } };

/** The colour on screen at a plan point (feet), read off a real screenshot. */
async function colourAt(page, ft) {
  const p = await page.evaluate((f) => {
    const svg = document.querySelector('[data-testid="planner-canvas"]');
    const n = (a) => parseFloat(svg.getAttribute(a)), vb = svg.getAttribute("viewBox").split(" ").map(Number), r = svg.getBoundingClientRect();
    return { x: r.left + ((f.x * n("data-view-ppf") + n("data-view-offx")) / vb[2]) * r.width, y: r.top + ((f.y * n("data-view-ppf") + n("data-view-offy")) / vb[3]) * r.height };
  }, ft);
  const shot = (await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y), width: 3, height: 3 } })).toString("base64");
  return page.evaluate(async (b64) => {
    const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode();
    const c = document.createElement("canvas"); c.width = c.height = 3; const x = c.getContext("2d"); x.drawImage(im, 0, 0);
    return [...x.getImageData(1, 1, 1, 1).data].slice(0, 3);
  }, shot);
}
const readAll = async (page) => ({ ground: await colourAt(page, AT.ground), fill: await colourAt(page, AT.fill), building: await colourAt(page, AT.building) });
const differs = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 12);
const showsOver = (now, base) => ({ fill: differs(now.fill, base.fill), building: differs(now.building, base.building) });

test("a map layer is under a filled lot AND the buildings, or over both, whatever is switched on or open", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/#/site-planner", { waitUntil: "load" });
  const png = await page.evaluate(() => {
    const mk = (c) => { const cv = document.createElement("canvas"); cv.width = cv.height = 64; const x = cv.getContext("2d"); x.fillStyle = c; x.fillRect(0, 0, 64, 64); return cv.toDataURL("image/png").split(",")[1]; };
    return { zones: mk("rgba(0,0,255,0.5)"), outlines: mk("rgba(255,0,0,0.5)") };
  });
  const asked = new Set();
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url()), ok = { status: 200, headers: { "access-control-allow-origin": "*" } };
    if (/\/export$/.test(u.pathname)) {
      const half = /show:27\b/.test(u.searchParams.get("layers") || "") ? "outlines" : "zones";
      asked.add(half);
      return r.fulfill({ ...ok, contentType: "image/png", body: Buffer.from(png[half], "base64") });
    }
    if (/NFHL/i.test(u.href) || /\/(MapServer|FeatureServer)\//i.test(u.href)) return r.fulfill({ ...ok, contentType: "application/json", body: JSON.stringify({ name: "NFHL", layers: [{ id: 27 }, { id: 28 }] }) });
    if (/\.(jpg|jpeg)(\?|$)/i.test(u.pathname) || /\/tile\//.test(u.pathname)) return r.abort();
    return r.continue();
  });
  await page.evaluate((s) => localStorage.setItem("planarfit:sites:v1", s), JSON.stringify({ [SITE.id]: SITE }));
  await page.reload({ waitUntil: "load" });
  await page.getByText("Fill One Order", { exact: false }).first().click();
  await expect(page.getByTestId("planner-canvas")).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1200);

  const landOpen = async () => (await page.getByTestId("parcels-panel").count()) + (await page.getByTestId("parcel-page").count()) > 0;
  const land = async (want) => { if ((await landOpen()) !== want) await page.locator('[data-rail-tab="parcel"]').click(); await expect.poll(landOpen).toBe(want); await page.waitForTimeout(900); };

  await land(false);
  await openPlannerLayers(page);
  await setLayer(page, "fema", false);
  await page.waitForTimeout(600);
  const base = await readAll(page);
  expect(base.fill, "the lot really is filled solid").toEqual([255, 230, 0]);

  await setLayer(page, "fema", true);
  await expect.poll(async () => differs((await readAll(page)).ground, base.ground), { timeout: 15000 }).toBe(true);
  await page.waitForTimeout(1500);
  expect([...asked].sort(), "both halves of the layer were drawn").toEqual(["outlines", "zones"]);

  expect(showsOver(await readAll(page), base), "Draw above plan OFF: under both").toEqual({ fill: false, building: false });
  await land(true);
  expect(showsOver(await readAll(page), base), "OFF with the Land panel open: still under both").toEqual({ fill: false, building: false });
  await land(false);

  const lift = async (on) => {
    const box = (await openRowMenu(page, "fema")).getByRole("checkbox", { name: /above plan/ });
    if ((await box.isChecked()) !== on) await box.click();
    await page.waitForTimeout(2500);
  };
  await openPlannerLayers(page);
  await lift(true);
  const over = await readAll(page);
  expect(showsOver(over, base), "ON: over both").toEqual({ fill: true, building: true });
  await land(true);
  const overLand = await readAll(page);
  expect(showsOver(overLand, base), "ON with the Land panel open: still over both").toEqual({ fill: true, building: true });
  // the WHOLE layer stayed put: neither its zones nor its outlines dropped out from over the lot
  expect(differs(overLand.fill, over.fill), "opening the Land panel changed how the layer covers the lot").toBe(false);
  expect(differs(overLand.building, over.building), "opening the Land panel changed how the layer covers the building").toBe(false);
  await land(false);

  await openPlannerLayers(page);
  await lift(false);
  expect(showsOver(await readAll(page), base), "back OFF: under both again").toEqual({ fill: false, building: false });
});
