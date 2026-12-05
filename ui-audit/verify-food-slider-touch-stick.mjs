#!/usr/bin/env node
/* verify-food-slider-touch-stick — owner 2026-12-05: "I slide it and it doesn't stick; sometimes it removes my rating."
 * Chromium + real CDP touch events on ui-audit/fixtures/food-panel.html (vite on :5199). Known-answer arm: a clean sideways drag sets a value.
 * Arms (unrated AND rated slider): vertical swipe leaves it alone (never clears); sideways drag that wobbles vertically keeps the drag;
 * a tap rates; a press on the thumb does not jump it; drag back down the range (shrink) and up (grow); mouse drag. */
import { chromium, devices } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";
const BASE = process.argv.find((a) => a.startsWith("http")) || "http://localhost:5199";
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const ctx = await b.newContext({ ...devices["iPhone 15"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
await page.goto(`${BASE}/ui-audit/fixtures/food-panel.html`);
await assertMeasurable(page, "verify-food-slider-touch-stick");
await page.locator('[data-testid="food-log-visit-btn"]').tap();
let failed = 0; const check = (n, ok, d = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}  — ${d}`); };
const sl = page.locator('[data-testid="rating-slider"]').first();
const val = () => page.locator('[data-testid="rating-slider-readout"]').first().innerText();
const send = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
const geom = async () => { await sl.evaluate((e) => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(300); const r = await sl.boundingBox(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; };
const xFor = (g, v) => g.x + 12 + ((v - 1) / 9) * (g.w - 24);
async function gesture(path) { // path: [[x,y],...]
  await send("touchStart", [{ x: path[0][0], y: path[0][1], id: 1 }]);
  for (const [x, y] of path.slice(1)) { await new Promise((r) => setTimeout(r, 25)); await send("touchMove", [{ x, y, id: 1 }]); }
  await send("touchEnd", []); await page.waitForTimeout(200);
}
const line = (x0, y0, x1, y1, n = 10) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
let g = await geom();
// known-answer arm
await gesture(line(xFor(g, 5.5), g.y, xFor(g, 8), g.y));
check("known-answer: sideways drag from rest sets ~8", (await val()).startsWith("8"), await val());
await page.locator('[data-testid="rating-slider-clear"]').first().tap(); g = await geom();
check("cleared → Not rated", (await val()) === "Not rated", await val());
// the reported bug: unrated, finger lands and first moves vertically
await gesture(line(xFor(g, 3), g.y, xFor(g, 3) + 3, g.y - 40)); g = await geom();
check("UNRATED + vertical swipe stays Not rated", (await val()) === "Not rated", await val());
// rated, vertical swipe keeps value
await gesture(line(xFor(g, 6), g.y, xFor(g, 6), g.y)); // tap → 6
check("tap rates where it landed", (await val()).startsWith("6"), await val()); g = await geom();
await gesture(line(xFor(g, 9), g.y, xFor(g, 9) + 4, g.y + 60)); g = await geom();
check("RATED + vertical swipe keeps 6 (never cleared)", (await val()).startsWith("6"), await val());
// sideways drag that wanders vertically afterwards keeps the drag
const path = [...line(xFor(g, 6), g.y, xFor(g, 8), g.y, 6), ...line(xFor(g, 8), g.y, xFor(g, 8.5), g.y - 30, 6)];
await gesture(path); g = await geom();
check("sideways drag then vertical wobble keeps ~8-8.5", /^8/.test(await val()), await val());
// press on thumb does not jump
const before = await val(); await gesture(line(xFor(g, 8.5) + 6, g.y, xFor(g, 8.5) + 6, g.y, 1)); g = await geom();
check("tap on the thumb keeps the value", (await val()) === before, `${before} → ${await val()}`);
// shrink then grow
await gesture(line(xFor(g, 8.5), g.y, xFor(g, 2), g.y)); g = await geom();
check("drag down the range (shrink) lands ~2", /^2/.test(await val()), await val());
await gesture(line(xFor(g, 2), g.y, xFor(g, 9.5), g.y)); g = await geom();
check("drag up the range (grow) lands ~9.5", /^9/.test(await val()), await val());
// mouse
const mb = await sl.boundingBox(); await page.mouse.move(mb.x + 40, mb.y + 26); await page.mouse.down(); await page.mouse.move(mb.x + 200, mb.y + 40, { steps: 8 }); await page.mouse.up();
check("desktop mouse drag sets a value", (await val()) !== "Not rated" && (await val()) !== before, await val());
await b.close(); process.exit(failed ? 1 : 0);
