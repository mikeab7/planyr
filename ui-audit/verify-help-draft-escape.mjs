// verify-help-draft-escape.mjs — QA pass 2026-12-15: (1) an unsent "Report a problem" description survives Escape and a
// click on the map, and comes back when the control reopens; (2) Escape on the Help menu returns focus to its button.
// Usage: npx vite build && npx vite preview --port 4199 &  then  node ui-audit/verify-help-draft-escape.mjs [baseUrl]
import { chromium } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";

const base = process.argv[2] || "http://localhost:4199/";
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ["--no-sandbox"] } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
try {
  await page.goto(base + "#/site", { waitUntil: "domcontentloaded" });
  await assertMeasurable(page, "verify-help-draft-escape");
  const help = page.getByRole("button", { name: "Help and report a problem" });
  await help.waitFor({ timeout: 30000 });

  // (2) Escape on the open menu returns focus to the Help button.
  await help.click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  const focusLabel = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("aria-label"));
  check("Escape returns focus to the Help button", focusLabel === "Help and report a problem", `focus=${focusLabel}`);

  // (1a) Escape keeps the draft.
  await help.click();
  await page.getByText("Report a problem", { exact: true }).click();
  const box = page.locator('textarea[placeholder^="What happened"]');
  await box.fill("draft kept by escape");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("Escape closes the form", (await box.count()) === 0);
  await help.click();
  await page.waitForTimeout(100);
  const v1 = (await box.count()) ? await box.inputValue() : null;
  check("reopening goes straight back to the form with the draft", v1 === "draft kept by escape", `value=${JSON.stringify(v1)}`);

  // (1b) A click on the map keeps it too.
  await box.fill("draft kept by click-away");
  await page.mouse.click(700, 500);
  await page.waitForTimeout(300);
  check("click-away closes the form", (await box.count()) === 0);
  await help.click();
  await page.waitForTimeout(100);
  const v2 = (await box.count()) ? await box.inputValue() : null;
  check("click-away keeps the draft", v2 === "draft kept by click-away", `value=${JSON.stringify(v2)}`);

  // Reverse: an EMPTY form reopens to the menu, not the form.
  await box.fill("");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await help.click();
  await page.waitForTimeout(100);
  check("no draft → reopens to the menu", (await box.count()) === 0 && (await page.getByText("Keyboard shortcuts", { exact: true }).count()) > 0);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
