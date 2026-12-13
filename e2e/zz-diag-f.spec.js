/* SCRATCH DIAGNOSTIC (triage slice F) — never merged. Prints what the flaky cases see. */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";
import { armUniverE2E, seedProject, waitForGrid, enter, clickCell, openPalette } from "./lib/univerGrid.js";

const log = (...a) => console.log("DIAG", ...a);

for (let k = 0; k < 3; k++) {
  test(`diag schedule iframe ${k}`, async ({ page }) => {
    page.on("console", (m) => { if (/error|warn/i.test(m.type())) log("sched console", k, m.type(), m.text().slice(0, 200)); });
    page.on("response", (r) => { if (r.status() >= 400) log("sched http", k, r.status(), r.url().slice(0, 140)); });
    await page.addInitScript(() => {
      window.__msgs = [];
      window.addEventListener("message", (e) => { try { const d = e.data || {}; window.__msgs.push([Math.round(performance.now()), d.type, d.section, d.activeId || d.aPid || null, d.projects ? d.projects.length : null]); } catch (_) {} });
    });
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
      if (s.vis === "visible" || i === 39) {
        log("sched top msgs", k, JSON.stringify(await page.evaluate(() => window.__msgs.slice(-25))));
        const fr = page.frames().find((f) => f.url().includes("/sequence/"));
        if (fr) log("sched frame msgs", k, JSON.stringify(await fr.evaluate(() => (window.__msgs || []).slice(-25)).catch((e) => String(e))));
        log("sched screen", k, JSON.stringify(await page.evaluate(() => document.querySelector("main, #root").innerText.replace(/\s+/g, " ").slice(0, 300))));
        break;
      }
      await page.waitForTimeout(500);
    }
  });
}

