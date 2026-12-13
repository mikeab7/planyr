/* SCRATCH DIAGNOSTIC (triage slice F) — never merged. Prints what the failing cases see. */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";

const log = (...a) => console.log("DIAG", ...a);

test("diag fullscreen f", async ({ page }) => {
  await page.goto("/");
  await openModule(page, "doc-review");
  await openModule(page, "site-planner");
  await page.evaluate(() => {
    window.__kd = [];
    window.addEventListener("keydown", (e) => { window.__kd.push({ key: e.key, dp: e.defaultPrevented, tgt: e.target.tagName + "#" + (e.target.getAttribute && (e.target.getAttribute("data-testid") || e.target.id || e.target.className || "")).toString().slice(0, 60) }); });
    window.__fsErr = [];
    const orig = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = function (...a) { window.__fsCalls = (window.__fsCalls || 0) + 1; const p = orig.apply(this, a); p.catch((e) => window.__fsErr.push(String(e))); return p; };
  });
  const before = await page.evaluate(() => ({ active: document.activeElement && (document.activeElement.tagName + "#" + (document.activeElement.getAttribute("data-testid") || "")), hasFocus: document.hasFocus(), headers: document.querySelectorAll("header").length, ce: [...document.querySelectorAll('[contenteditable="true"]')].filter((e) => e.getClientRects().length).length }));
  log("fs before", JSON.stringify(before));
  await page.keyboard.press("f");
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ fs: !!document.fullscreenElement, calls: window.__fsCalls || 0, errs: window.__fsErr, kd: window.__kd, on: document.querySelectorAll('header[data-fullscreen="on"]').length, refused: !!document.querySelector('[data-testid="fullscreen-refused"]') }));
  log("fs after", JSON.stringify(after));
  // second variant: no doc-review
  const p2 = await page.context().newPage();
  await p2.goto("/");
  await openModule(p2, "site-planner");
  await p2.evaluate(() => { window.__fsErr = []; const orig = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = function (...a) { window.__fsCalls = (window.__fsCalls || 0) + 1; const p = orig.apply(this, a); p.catch((e) => window.__fsErr.push(String(e))); return p; }; });
  await p2.keyboard.press("f");
  await p2.waitForTimeout(800);
  log("fs site-only", JSON.stringify(await p2.evaluate(() => ({ fs: !!document.fullscreenElement, calls: window.__fsCalls || 0, errs: window.__fsErr, active: document.activeElement && document.activeElement.tagName }))));
});

test("diag names header path", async ({ page }) => {
  const OTHER_GID = "g-namesother";
  await page.addInitScript(([gid]) => {
    if (localStorage.getItem("__seeded")) return;
    localStorage.setItem("__seeded", "1");
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ p9: { id: "p9", groupId: gid, site: "Existing Project", name: "Concept A", origin: null, updatedAt: Date.now(), parcels: [], els: [], measures: [], settings: {} } }));
  }, [OTHER_GID]);
  const dump = () => page.evaluate(() => {
    const m = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
    return Object.values(m).map((r) => ({ id: r.id, g: r.groupId, site: r.site, name: r.name }));
  });
  await page.goto(`/#/project/${OTHER_GID}/site`, { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="planner-canvas"]')).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-mode-active="true"]').getByTestId("project-crumb").first().click();
  await page.getByTestId("project-new").click();
  await expect(page.locator('[data-testid="planner-canvas"]:visible')).toBeVisible({ timeout: 15_000 });
  const gid = await page.evaluate(() => (location.hash.match(/project\/([^/]+)/) || [])[1]);
  log("names gid", gid, JSON.stringify(await dump()));
  await page.locator('[data-mode-active="true"]').getByTestId("project-crumb").first().click();
  await page.getByTestId(`project-row-${gid}`).hover();
  await page.getByTestId(`project-kebab-${gid}`).click();
  await page.getByTestId("project-rename").click();
  const input = page.getByRole("textbox", { name: /^Rename / });
  await input.fill("Header Path Name");
  await input.press("Enter");
  await page.waitForTimeout(1500);
  log("names after rename", JSON.stringify(await dump()));
  log("names crumb", await page.locator('[data-mode-active="true"]').getByTestId("project-crumb").first().innerText());
  await page.keyboard.press("Escape");
  await page.locator('button:has-text("File")').first().click();
  log("names after File", JSON.stringify(await dump()));
  await page.locator('button:has-text("Download PDF / pick frame")').click();
  await expect(page.locator('[data-testid="print-frame"]')).toBeVisible({ timeout: 15_000 });
  log("names after frame", JSON.stringify(await dump()));
  await page.locator('button:has-text("Continue")').click();
  await expect(page.locator('[data-testid="print-compose"]')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(3000);
  log("names after compose", JSON.stringify(await dump()));
  log("names compose head", (await page.locator('[data-testid="print-compose"]').innerText()).slice(0, 80));
  log("names crumb2", await page.locator('[data-mode-active="true"]').getByTestId("project-crumb").first().innerText());
});

test("diag draw double press", async ({ page }) => {
  const reqs = [];
  page.on("request", (r) => { if (!/localhost|127\.0\.0\.1/.test(r.url())) reqs.push(Date.now() + " " + r.url().slice(0, 110)); });
  await page.addInitScript(() => { window.__PLANYR_E2E = true; localStorage.removeItem("planarfit:currentSite:v1"); localStorage.setItem("planarfit:sites:v1", "{}"); });
  await page.goto("/#/site");
  const draw = page.getByTestId("map-toolbar-draw");
  await expect(draw).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.__vis = [];
    const t0 = performance.now();
    const tick = () => { const b = document.querySelector('[data-testid="map-toolbar-draw"]'); window.__vis.push([Math.round(performance.now() - t0), !!(b && b.getClientRects().length)]); if (performance.now() - t0 < 4000) requestAnimationFrame(tick); };
    document.addEventListener("click", () => requestAnimationFrame(tick), { capture: true, once: true });
  });
  const n0 = reqs.length;
  const t = Date.now();
  await draw.click();
  log("draw click returned after", Date.now() - t, "ms");
  await page.waitForTimeout(4500);
  const vis = await page.evaluate(() => window.__vis);
  const firstHidden = vis.find((v) => !v[1]);
  log("draw first hidden at", JSON.stringify(firstHidden), "samples", vis.length);
  log("draw reqs after click", JSON.stringify(reqs.slice(n0, n0 + 12)));
  log("draw center", await page.evaluate(() => location.hash));
});

test("diag model clipboard with permissions", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const m = await import("./lib/univerGrid.js");
  await m.openSpreadsheet(page, "e2e-diag-copy", { name: "ZZ diag (throwaway)" });
  await m.enter(page, 0, 0, "hello");
  await m.clickCell(page, 0, 0);
  await m.press(page, "Control+c");
  log("clip text", await page.evaluate(() => navigator.clipboard.readText().catch((e) => "ERR " + e)));
  await m.clickCell(page, 5, 3);
  await m.press(page, "Control+v");
  await page.waitForTimeout(1000);
  log("clip pasted", JSON.stringify(await m.value(page, 5, 3)));
});

test("diag model clipboard without permissions", async ({ page }) => {
  const m = await import("./lib/univerGrid.js");
  page.on("console", (c) => { if (/clipboard|NotAllowed/i.test(c.text())) log("console", c.text().slice(0, 200)); });
  await m.openSpreadsheet(page, "e2e-diag-copy2", { name: "ZZ diag (throwaway)" });
  await m.enter(page, 0, 0, "hello");
  await m.clickCell(page, 0, 0);
  await m.press(page, "Control+c");
  await m.clickCell(page, 5, 3);
  await m.press(page, "Control+v");
  await page.waitForTimeout(1000);
  log("noperm pasted", JSON.stringify(await m.value(page, 5, 3)));
});
