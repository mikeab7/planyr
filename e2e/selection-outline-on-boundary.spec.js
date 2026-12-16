/* B2671407 (owner 2026-12-16: "we can just use the boundary of the truck court … as opposed to creating a new outer rectangle") —
 * a selected site element's blue outline runs THROUGH ITS OWN CORNERS, the same points its corner grips sit on, for every
 * element type, square and rotated, after growing it, after shrinking it, and after Ctrl+Z. Before the fix the outline was a
 * ring grown 4 px outward (B848720), so each corner grip sat a few pixels INSIDE a second rectangle.
 * KNOWN-GOOD ARM: the markup rectangle keeps its outward gap (B848720), so its outline vertices must NOT meet its grips —
 * if this harness could not tell the two apart, that row would fail.
 * Logged out. Run: npx playwright test e2e/selection-outline-on-boundary.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks, addWallLayer } from "./helpers.js";
import { canvas, startBlank } from "./drawKinds.js";

const plan = (page) => page.evaluate(() => {
  const map = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}");
  const site = map[Object.keys(map)[0]] || {};
  return site;
});
const els = async (page) => (await plan(page)).els || [];
const rot2 = (x, y, deg) => { const r = (deg * Math.PI) / 180; return { x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) }; };

/* Put the element's interior point (local fx, fy of its half-size) under the canvas centre and click it there. */
async function selectEl(page, el, fx = 0.3, fy = 0) {
  await page.keyboard.press("Escape");
  const o = rot2(fx * el.w / 2, fy * el.h / 2, el.rot || 0);
  const box = await canvas(page).boundingBox();
  const ppf = Math.min(2, (box.width * 0.8) / Math.max(el.w, el.h));
  await page.evaluate(([x, y, p]) => window.__plannerView.centerOn(x, y, p), [el.cx + o.x, el.cy + o.y, ppf]);
  await page.waitForTimeout(250);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
}

/* Outline vertices vs corner-grip centres, both read from the SAME handle-layer group (SVG user units). */
const geometry = (page, outlineSel, gripSel) => page.evaluate(([os, gs]) => {
  const poly = document.querySelector(os);
  const grips = [...document.querySelectorAll(gs)];
  if (!poly || grips.length !== 4) return { ok: false, why: `outline ${!!poly}, grips ${grips.length}` };
  const pts = poly.getAttribute("points").trim().split(/\s+/).map((s) => s.split(",").map(Number));
  const cs = grips.map((g) => [Number(g.getAttribute("x")) + Number(g.getAttribute("width")) / 2, Number(g.getAttribute("y")) + Number(g.getAttribute("height")) / 2]);
  const worst = Math.max(...cs.map(([x, y]) => Math.min(...pts.map(([a, b]) => Math.hypot(a - x, b - y)))));
  return { ok: true, n: pts.length, worst };
}, [outlineSel, gripSel]);
const elGeom = (page) => geometry(page, '[data-sel-outline="el"]', 'rect[data-handle="corner"]');

async function dragEdge(page, dirPx) {
  // the right-hand edge grip in the element's own frame is data-edge="1,0"
  const g = page.locator('rect[data-handle="edge"][data-edge="1,0"]');
  const r = await g.boundingBox(), o = await page.locator('rect[data-handle="edge"][data-edge="-1,0"]').boundingBox();
  const p = { x: r.x + r.width / 2, y: r.y + r.height / 2 }, m = { x: o.x + o.width / 2, y: o.y + o.height / 2 };   // outward = away from the opposite edge
  const L = Math.hypot(p.x - m.x, p.y - m.y) || 1, u = { x: (p.x - m.x) / L, y: (p.y - m.y) / L };
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + u.x * dirPx / 2, p.y + u.y * dirPx / 2, { steps: 4 });
  await page.mouse.move(p.x + u.x * dirPx, p.y + u.y * dirPx, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(300);
}

test.beforeEach(async ({ page }) => { await armPlannerHooks(page); });

for (const deg of [0, 315]) {
  test(`rot ${deg}: every element type's outline sits on its own corners — select, grow, shrink, undo`, async ({ page }) => {
    test.setTimeout(240_000);
    await startBlank(page);
    await page.getByRole("button", { name: "Building", exact: true }).click();
    const box = await canvas(page).boundingBox();
    await page.mouse.move(box.x + 200, box.y + 260); await page.mouse.down();
    await page.mouse.move(box.x + 620, box.y + 400, { steps: 12 }); await page.mouse.up();
    await expect.poll(async () => (await els(page)).some((e) => e.type === "building")).toBe(true);
    const host = (await els(page)).find((e) => e.type === "building");
    await selectEl(page, host, 0.5, 0.5);
    await page.keyboard.press("Enter").catch(() => {});
    const pt = await page.evaluate((id) => { const r = document.querySelector(`[data-el-id="${id}"]`).querySelector("rect, path").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, host.id);
    await page.mouse.dblclick(pt.x, pt.y);
    await expect(page.getByTestId("building-header")).toBeVisible();
    if (deg) { const f = page.getByLabel("Rotation in degrees"); await f.fill(String(deg)); await f.press("Enter"); await expect.poll(async () => Math.round((await els(page)).find((e) => e.id === host.id).rot)).toBe(deg); }
    const dock = page.locator('[data-testid="wall-row"][data-role="dock"]').first();
    for (const k of ["court", "trailer"]) await addWallLayer(dock, k);
    const rear = page.locator('[data-testid="wall-row"][data-role="rear"]').first();
    for (const k of ["sidewalk", "parking"]) await addWallLayer(rear, k);
    await expect.poll(async () => (await els(page)).filter((e) => e.attachedTo === host.id).length).toBeGreaterThanOrEqual(4);
    await page.keyboard.press("Escape");
    // a free-standing paving lot and pond, drawn with the real tools
    for (const [name, fx] of [["Paving", 0.15], ["Detention Pond", 0.7]]) {
      await page.keyboard.press("Escape");
      await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 0.6), [host.cx, host.cy]);
      await page.getByRole("button", { name, exact: true }).click();
      const b = await canvas(page).boundingBox();
      await page.mouse.move(b.x + b.width * fx - 50, b.y + 160); await page.mouse.down();   // clear of the View / Imagery chips
      await page.mouse.move(b.x + b.width * fx + 10, b.y + 200, { steps: 5 }); await page.mouse.move(b.x + b.width * fx + 50, b.y + 260, { steps: 8 }); await page.mouse.up();
      await page.waitForTimeout(300);
    }
    await page.keyboard.press("Escape");
    const all = await els(page);
    const picks = [
      ["building", all.find((e) => e.id === host.id)],
      ["truck court", all.find((e) => e.truckCourt)],
      ["trailer parking", all.find((e) => e.type === "trailer")],
      ["car parking", all.find((e) => e.type === "parking")],
      ["paving", all.find((e) => e.type === "paving" && !e.truckCourt && !e.attachedTo)],
      ["pond", all.find((e) => e.type === "pond")],
    ];
    for (const [label, el0] of picks) {
      expect(el0, `${label} exists`).toBeTruthy();
      if (el0.points) continue; // polygon elements wear vertex squares, not corner grips; their outline IS their ring (source guard)
      await selectEl(page, el0, label === "building" ? 0.3 : 0.6, label === "building" ? 0.3 : 0);
      let g = await elGeom(page);
      expect(g.ok, `${label}: ${g.why || ""}`).toBe(true);
      expect(g.worst, `${label} selected: outline corner off its grip`).toBeLessThan(0.75);
      // shrink first, then grow back: a wall layer may never run past its wall, so "grow first" can be a no-op on a full-wall row
      const before = (await els(page)).find((e) => e.id === el0.id);
      await dragEdge(page, -70);  // shrink
      g = await elGeom(page); expect(g.worst, `${label} after shrink`).toBeLessThan(0.75);
      const shrunk = (await els(page)).find((e) => e.id === el0.id);
      await dragEdge(page, 40);   // grow
      g = await elGeom(page); expect(g.worst, `${label} after grow`).toBeLessThan(0.75);
      const grown = (await els(page)).find((e) => e.id === el0.id);
      expect(shrunk.w + shrunk.h < before.w + before.h - 1, `${label}: the shrink drag made it smaller`).toBe(true);
      expect(grown.w + grown.h > shrunk.w + shrunk.h + 1, `${label}: the grow drag made it bigger`).toBe(true);
      await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
      await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
      const back = (await els(page)).find((e) => e.id === el0.id);
      await selectEl(page, back, label === "building" ? 0.3 : 0.6, label === "building" ? 0.3 : 0);
      g = await elGeom(page); expect(g.worst, `${label} after undo`).toBeLessThan(0.75);
    }
    // KNOWN-GOOD ARM — a markup rectangle keeps its outward gap, and this probe must SEE that gap.
    await page.keyboard.press("Escape");
    await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 1), [host.cx, host.cy]);
    await page.getByRole("button", { name: /^Rectangle/ }).first().click();
    const b = await canvas(page).boundingBox();
    await page.mouse.move(b.x + 60, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 220, b.y + 160, { steps: 8 }); await page.mouse.up();
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await page.mouse.click(b.x + 60, b.y + 110); await page.waitForTimeout(300);
    const mk = await page.evaluate(() => {
      const poly = [...document.querySelectorAll('[data-handle-layer="1"] polygon')].find((p) => p.getAttribute("stroke") === "#2563eb");
      const grips = [...document.querySelectorAll('[data-handle-layer="1"] rect')].filter((r) => r.getAttribute("width") === "10");
      if (!poly || grips.length !== 4) return null;
      const pts = poly.getAttribute("points").trim().split(/\s+/).map((s) => s.split(",").map(Number));
      return Math.min(...grips.map((g) => { const x = +g.getAttribute("x") + 5, y = +g.getAttribute("y") + 5; return Math.min(...pts.map(([a, c]) => Math.hypot(a - x, c - y))); }));
    });
    expect(mk, "known-good arm: the markup rectangle was selected and measured").not.toBeNull();
    expect(mk, "known-good arm: the markup outline keeps its outward gap").toBeGreaterThan(3);
  });
}
