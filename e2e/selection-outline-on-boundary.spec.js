/* Constraint #69 (B2671407, owner 2026-12-16: "we can just use the boundary of the truck court … as opposed to creating a new outer
 * rectangle") and #84 (2026-12-29, "Points only"): what marks a selected thing sits ON ITS OWN CORNERS, the same points its corner
 * grips sit on, for every element type and a drawn rectangle, square and turned, after growing it, after shrinking it, and after
 * Ctrl+Z; and there is no outline anywhere.
 * KNOWN-BAD ARM: the same probe asked about spots 4 px off the grips must answer "4 px off", or it could not see a gap.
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

/* Selection points vs corner-grip centres, both in screen px. `shift` moves the grips' answer, for the known-bad arm. */
const geometry = (page, gripSel, shift = 0) => page.evaluate(([gs, sh]) => {
  const path = document.querySelector('[data-testid="selection-highlight"] [data-sel-part="points"] path');
  const grips = [...document.querySelectorAll(gs)].filter((g) => gs.includes("corner") || g.getAttribute("width") === "10");
  if (!path || grips.length !== 4) return { ok: false, why: `points ${!!path}, grips ${grips.length}` };
  const m = path.getCTM(), o = path.ownerSVGElement.getBoundingClientRect();
  const pts = [...path.getAttribute("d").matchAll(/M(\S+) (\S+?)h0/g)].map(([, x, y]) => [m.a * x + m.c * y + m.e + o.x, m.b * x + m.d * y + m.f + o.y]);
  const cs = grips.map((g) => { const r = g.getBoundingClientRect(); return [r.x + r.width / 2 + sh, r.y + r.height / 2]; });
  const outlines = [...document.querySelectorAll('[data-handle-layer="1"] polygon, [data-handle-layer="1"] rect, [data-sel-live] path')]
    .filter((n) => n.getAttribute("fill") === "none" && n.getAttribute("stroke") === "#2563eb" && !n.closest('[data-sel-part="points"]')).length;
  return { ok: !outlines, why: `${outlines} outlines`, worst: Math.max(...cs.map(([x, y]) => Math.min(...pts.map(([a, b]) => Math.hypot(a - x, b - y))))) };
}, [gripSel, shift]);
const elGeom = (page) => geometry(page, 'rect[data-handle="corner"]');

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
  test(`rot ${deg}: every element type's points sit on its own corners — select, grow, shrink, undo`, async ({ page }) => {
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
      expect(g.worst, `${label} selected: a corner grip has no point under it`).toBeLessThan(0.75);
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
    // A drawn rectangle follows the same rule, and the probe must SEE a gap when there is one.
    await page.keyboard.press("Escape");
    await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 1), [host.cx, host.cy]);
    await page.getByRole("button", { name: /^Rectangle/ }).first().click();
    const b = await canvas(page).boundingBox();
    await page.mouse.move(b.x + 60, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 220, b.y + 160, { steps: 8 }); await page.mouse.up();
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await page.mouse.click(b.x + 60, b.y + 110); await page.waitForTimeout(300);
    const mk = await geometry(page, '[data-handle-layer="1"] rect');
    expect(mk.ok, `drawn rectangle: ${mk.why || ""}`).toBe(true);
    expect(mk.worst, "drawn rectangle: points on its own corners").toBeLessThan(0.75);
    expect((await geometry(page, '[data-handle-layer="1"] rect', 4)).worst, "known-bad arm: a 4 px gap reads as one").toBeGreaterThan(3);
  });
}
