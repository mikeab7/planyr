/* SCRATCH DIAGNOSTIC (triage slice F) — never merged. Prints what the flaky cases see. */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";
import { armUniverE2E, seedProject, waitForGrid, enter, clickCell, openPalette } from "./lib/univerGrid.js";

const log = (...a) => console.log("DIAG", ...a);

for (let k = 0; k < 3; k++) {
  test(`diag schedule iframe ${k}`, async ({ page }) => {
    page.on("console", (m) => { if (/error|warn/i.test(m.type())) log("sched console", k, m.type(), m.text().slice(0, 200)); });
    await page.goto("/");
    await openModule(page, "scheduler");
    const iframe = page.locator('iframe[src*="/sequence/"]');
    await expect(iframe).toBeAttached({ timeout: 20_000 });
    const t0 = Date.now();
    const snap = () => page.evaluate(() => {
      const f = document.querySelector('iframe[src*="/sequence/"]');
      const shell = document.querySelector('[data-testid="schedule-load-shell"]');
      return { hash: location.hash, vis: f && f.style.visibility, ah: f && f.getAttribute("aria-hidden"), shell: shell ? shell.innerText.replace(/\s+/g, " ").slice(0, 160) : null, loaded: (() => { try { return f.contentDocument && f.contentDocument.readyState; } catch (e) { return "x"; } })() };
    });
    log("sched first", k, JSON.stringify(await snap()));
    await openModule(page, "site-planner");
    await openModule(page, "scheduler");
    for (let i = 0; i < 40; i++) {
      const s = await snap();
      log("sched t", k, Date.now() - t0, JSON.stringify(s));
      if (s.vis === "visible") break;
      await page.waitForTimeout(500);
    }
  });
}

test("diag palette", async ({ page }) => {
  await armUniverE2E(page);
  await seedProject(page, "e2e-diag-palette", "ZZ diag palette (throwaway)");
  await page.goto(`/#/project/e2e-diag-palette/spreadsheet`);
  await waitForGrid(page);
  await enter(page, 0, 0, "hello");
  for (let i = 0; i < 12; i++) {
    await clickCell(page, i % 3, 0);
    await openPalette(page);
    const a = await page.evaluate(() => ({ ae: document.activeElement && (document.activeElement.tagName + "#" + (document.activeElement.getAttribute("data-testid") || document.activeElement.className || "").toString().slice(0, 50)) }));
    await page.keyboard.type("bold", { delay: 12 });
    const b = await page.evaluate(() => {
      const inp = document.querySelector('[data-testid="model-command-palette-input"]');
      const rows = [...document.querySelectorAll('[data-testid="model-command-palette"] [data-active], [data-testid="model-command-palette"] [role="option"]')];
      return { ae: document.activeElement && (document.activeElement.tagName + "#" + (document.activeElement.getAttribute("data-testid") || document.activeElement.className || "").toString().slice(0, 50)), val: inp && inp.value, rows: rows.length, first: rows[0] && rows[0].innerText.slice(0, 60) };
    });
    await page.waitForTimeout(250);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const open = await page.getByTestId("model-command-palette-input").count();
    log("palette", i, JSON.stringify({ before: a, typed: b, stillOpen: open }));
    if (open) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  }
});
