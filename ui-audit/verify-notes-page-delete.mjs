/* verify-notes-page-delete — owner constraint #64 (2026-11-30, pick "D" over four mockups):
 * DELETING A NOTES PAGE ASKS ONLY WHEN SUBPAGES WOULD GO TOO.
 *
 * Drives the real app (real mouse, real keys) and judges the STORED tree, never the paint alone:
 *   • a page with no subpages goes at ONCE, the app's undo toast names it, Undo and Ctrl+Z bring it back,
 *     and Ctrl+Z after anything else does NOT (it must never reach back past later work);
 *   • a page WITH subpages opens its branch, tints EVERY page that would go (a deep one included), and
 *     shows one strip "These N pages go to the Bin" / "Delete N pages" / Keep, with Keep focused;
 *   • Escape, Keep, a click on another page and a click in the page all keep, and Keep closes only the
 *     branches the question opened (a branch the person opened stays open);
 *   • Delete N pages takes the whole cascade to the Bin; the toast counts only the OTHER pages;
 *   • the selected (plum) row is tinted like the others — never red text on plum — and the strip's text
 *     and both buttons clear WCAG AA in light AND dark; the phone width gets the same flow from the ⋯
 *     button with tap-size buttons.
 * Known-good arms: the rows under test exist before each delete, and the stored tree is read back after
 * every step, so a run that never reached the list cannot pass.
 *
 *   npx vite --port 5179 --strictPort &  BASE_URL=http://localhost:5179/ node ui-audit/verify-notes-page-delete.mjs */
import { chromium, devices } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";

const BASE = process.env.BASE_URL || "http://localhost:4173/";
const EXEC = process.env.PW_CHROME || "/opt/pw-browsers/chromium";
const TREE_KEY = "planyr:notes:tree:v1:local";
const failures = [];
const ok = (l, c, d) => { console.log(`${c ? "✓" : "⛔"} ${l}${d !== undefined ? ` — ${d}` : ""}`); if (!c) failures.push(l); };
const pg = (id, title, pages = []) => ({ id, title, createdAt: 1, updatedAt: 1, projectId: null, pages });
const TREE = { v: 3, tombs: [], trash: [], pages: [
  pg("plat", "Platting", [pg("cmts", "Plat comments", [pg("deep", "Deep note")]), pg("check", "Final plat checklist")]),
  pg("perm", "Permitting"),
  pg("cont", "Contacts"),
] };
const BRANCH = ["plat", "cmts", "deep", "check"];
const EMPTY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Preliminary plat" }] }] };

async function open(browser, { theme, phone }) {
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13"] } : { viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("   PAGEERROR", String(e.message).slice(0, 160)));
  await page.goto(`${BASE}#/notes`, { waitUntil: "domcontentloaded" });
  await assertMeasurable(page, "verify-notes-page-delete");
  await page.evaluate(([tk, tree, doc, th]) => {
    localStorage.clear();
    localStorage.setItem("planyr.theme", th);
    localStorage.setItem(tk, JSON.stringify(tree));
    for (const id of ["plat", "cmts", "deep", "check", "perm", "cont"]) localStorage.setItem(`planyr:notes:page:v1:local:${id}`, JSON.stringify(doc));
    localStorage.setItem("planyr:notes:activePage:v1:local", "plat");
  }, [TREE_KEY, TREE, EMPTY, theme]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await pacedWait(page, 1500);
  return { ctx, page };
}
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), TREE_KEY);
const live = (t, id) => { const w = (ps) => (ps || []).some((p) => p.id === id || w(p.pages)); return w(t?.pages); };
const row = (page, id) => page.locator(`[data-testid="notes-row-${id}"]`).first();
const strip = (page, id) => page.locator(`[data-testid="notes-del-${id}"]`);
const toast = (page) => page.locator('[data-testid="notes-undo-bar"]');
const expanded = (page, id) => row(page, id).getAttribute("aria-expanded");
const showList = async (page) => {
  const back = page.locator('[data-testid="notes-mobile-back"]:visible').first();
  if (await back.count()) { await back.click(); await pacedWait(page, 400); }
};
async function pickDelete(page, id, phone) {
  if (phone) {
    await showList(page);
    await page.locator(`[data-testid="notes-row-more-${id}"]`).first().click();
  } else {
    await row(page, id).click({ button: "right" });
  }
  await pacedWait(page, 250);
  await page.locator(`[data-testid="notes-menu-rm-${id}"]`).click();
  await pacedWait(page, 400);
}
// WCAG contrast of an element's text against its own (or nearest painted ancestor's) background.
const contrastOf = (loc) => loc.evaluate((el) => {
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bgEl = el; let bg = getComputedStyle(bgEl).backgroundColor;
  while (bgEl && (rgb(bg)[3] === 0 || bg === "transparent")) { bgEl = bgEl.parentElement; bg = bgEl ? getComputedStyle(bgEl).backgroundColor : "rgb(255,255,255)"; }
  const a = lum(rgb(getComputedStyle(el).color)); const b = lum(rgb(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});

async function run(browser, opts) {
  const tag = `${opts.phone ? "phone" : "laptop"} ${opts.theme}`;
  const { ctx, page } = await open(browser, opts);
  try {
    if (opts.phone) await showList(page);
    ok(`[${tag}] the list is on screen (known-good arm)`, await row(page, "cont").count() === 1 && live(await stored(page), "cont"));

    // ---- a lone page: no question, toast Undo, Ctrl+Z ----
    await pickDelete(page, "cont", opts.phone);
    ok(`[${tag}] a page with no subpages goes at ONCE — no question`, !live(await stored(page), "cont") && await page.locator("[data-delete-strip]").count() === 0);
    ok(`[${tag}] ...the app's undo toast names it`, /Deleted “Contacts”\. It is in the Bin for 30 days\./.test(await toast(page).innerText().catch(() => "")));
    await toast(page).getByRole("button", { name: "Undo" }).click(); await pacedWait(page, 500);
    ok(`[${tag}] ...Undo puts it back`, live(await stored(page), "cont"));
    if (!opts.phone) {
      await pickDelete(page, "cont");
      await page.keyboard.press("Control+z"); await pacedWait(page, 500);
      ok(`[${tag}] Ctrl+Z right after the delete brings it back`, live(await stored(page), "cont"));
      await pickDelete(page, "cont");
      await page.keyboard.press("ArrowDown"); await page.keyboard.press("Control+z"); await pacedWait(page, 400);
      ok(`[${tag}] Ctrl+Z after doing something else does NOT reach back`, !live(await stored(page), "cont"));
      await toast(page).getByRole("button", { name: "Undo" }).click(); await pacedWait(page, 400);
      ok(`[${tag}] ...the toast's Undo still does`, live(await stored(page), "cont"));
    }

    // ---- a branch: the question ----
    if (opts.phone) await showList(page);
    const platOpenBefore = await expanded(page, "plat");
    await pickDelete(page, "plat", opts.phone);
    ok(`[${tag}] a page WITH subpages asks, in the list`, await strip(page, "plat").count() === 1 && live(await stored(page), "deep"));
    ok(`[${tag}] ...in words that count the page itself`,
      /These 4 pages go to the Bin/.test(await strip(page, "plat").innerText())
      && (await page.locator('[data-testid="notes-del-plat-yes"]').innerText()).trim() === "Delete 4 pages");
    const doomed = await page.locator('[data-doomed="true"]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace("notes-row-", "")));
    ok(`[${tag}] ...EVERY page that would go is on screen and tinted, the deep one too`, BRANCH.every((id) => doomed.includes(id)) && doomed.length === BRANCH.length, doomed.join(","));
    ok(`[${tag}] ...Keep holds the focus, so Enter never deletes by accident`, await page.evaluate(() => document.activeElement?.dataset?.testid) === "notes-del-plat-no");
    ok(`[${tag}] ...the selected row is tinted like the rest — never red on plum`,
      await row(page, "plat").evaluate((e) => getComputedStyle(e).backgroundColor) === await row(page, "check").evaluate((e) => getComputedStyle(e).backgroundColor));
    for (const [label, loc] of [["question", strip(page, "plat").locator("span").first()], ["Delete button", page.locator('[data-testid="notes-del-plat-yes"]')], ["Keep button", page.locator('[data-testid="notes-del-plat-no"]')], ["tinted row", row(page, "plat")]]) {
      const c = await contrastOf(loc);
      ok(`[${tag}] ...${label} text clears AA`, c >= 4.5, c.toFixed(2));
    }
    if (opts.phone) {
      const h = (await page.locator('[data-testid="notes-del-plat-yes"]').boundingBox())?.height || 0;
      ok(`[${tag}] ...the buttons are a finger's size`, h >= 44, String(h));
    }
    if (opts.shot) await page.screenshot({ path: `${opts.shot}-ask.png` });

    // ---- every way of saying "keep" ----
    await page.locator('[data-testid="notes-del-plat-no"]').click(); await pacedWait(page, 300);
    ok(`[${tag}] Keep keeps, and closes only what the question opened`, await strip(page, "plat").count() === 0 && live(await stored(page), "deep") && await page.locator("[data-doomed]").count() === 0 && await expanded(page, "plat") === platOpenBefore);
    if (!opts.phone) {
      await pickDelete(page, "plat");
      await page.keyboard.press("Escape"); await pacedWait(page, 300);
      ok(`[${tag}] Escape keeps`, await strip(page, "plat").count() === 0 && live(await stored(page), "deep"));
      await pickDelete(page, "plat");
      await row(page, "perm").click(); await pacedWait(page, 400);
      ok(`[${tag}] a click on another page keeps`, await strip(page, "plat").count() === 0 && live(await stored(page), "deep"));
      await pickDelete(page, "plat");
      await page.locator(".tiptap").first().click({ position: { x: 40, y: 20 } }); await pacedWait(page, 300);
      ok(`[${tag}] a click in the page keeps`, await strip(page, "plat").count() === 0 && live(await stored(page), "deep"));
      await page.locator('[data-testid="notes-toggle-plat"]').click(); await pacedWait(page, 200);
      const mine = await expanded(page, "plat");
      await pickDelete(page, "plat"); await page.keyboard.press("Escape"); await pacedWait(page, 200);
      ok(`[${tag}] a branch the person opened stays open after Keep`, mine === "true" && await expanded(page, "plat") === "true");
      await pickDelete(page, "cmts");
      ok(`[${tag}] a subpage with its own subpage asks for its 2`, /These 2 pages go to the Bin/.test(await strip(page, "cmts").innerText().catch(() => "")));
      await page.keyboard.press("Escape"); await pacedWait(page, 200);
      await page.locator('[data-testid="notes-toggle-cmts"]').click(); await pacedWait(page, 200);
      await pickDelete(page, "deep");
      ok(`[${tag}] a leaf deep in a branch goes at once`, !live(await stored(page), "deep") && await page.locator("[data-delete-strip]").count() === 0);
      await toast(page).getByRole("button", { name: "Undo" }).click(); await pacedWait(page, 400);
      ok(`[${tag}] ...and comes back to the same place`, live(await stored(page), "deep"));
      await row(page, "plat").click(); await pacedWait(page, 300);
    }

    // ---- the delete itself ----
    await pickDelete(page, "plat", opts.phone);
    await page.locator('[data-testid="notes-del-plat-yes"]').click(); await pacedWait(page, 600);
    let t = await stored(page);
    ok(`[${tag}] Delete 4 pages takes all four to the Bin, as ONE entry`, BRANCH.every((id) => !live(t, id)) && (t.trash || []).some((e) => BRANCH.every((id) => e.pageIds.includes(id))));
    ok(`[${tag}] ...the toast counts only the OTHER pages`, /Deleted “Platting” and 3 subpages\. They are in the Bin for 30 days\./.test(await toast(page).innerText().catch(() => "")));
    if (opts.shot) await page.screenshot({ path: `${opts.shot}-toast.png` });
    if (opts.phone) await toast(page).getByRole("button", { name: "Undo" }).click();
    else await page.keyboard.press("Control+z");
    await pacedWait(page, 500);
    t = await stored(page);
    ok(`[${tag}] ${opts.phone ? "Undo" : "Ctrl+Z"} brings the whole branch back`, BRANCH.every((id) => live(t, id)) && !(t.trash || []).length);
    ok(`[${tag}] no old "Delete?" text anywhere`, await page.getByText("Delete?", { exact: true }).count() === 0);
  } finally {
    await ctx.close();
  }
}

const browser = await chromium.launch({ executablePath: EXEC });
try {
  for (const theme of ["light", "dark"]) {
    await run(browser, { theme, phone: false, shot: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/laptop-${theme}` : null });
    await run(browser, { theme, phone: true, shot: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/phone-${theme}` : null });
  }
} finally {
  await browser.close();
}
console.log(failures.length ? `\n⛔ ${failures.length} failed:\n - ${failures.join("\n - ")}` : "\n✓ all passed");
process.exit(failures.length ? 1 : 0);
