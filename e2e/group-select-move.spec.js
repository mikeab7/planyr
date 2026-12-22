/* Selecting and moving SEVERAL things at once: a box select takes text boxes too, Ctrl+A takes the whole plan, and a
 * locked item stays put while the rest of the group moves (drag and arrow keys). Logged out, throwaway local plan.
 * Rules: lib/planSelection.js (unit: test/planSelection.test.js).
 * Run: npx playwright test e2e/group-select-move.spec.js --project=chromium --no-deps */
import { test, expect } from "@playwright/test";
import { armPlannerHooks } from "./helpers.js";

const ID = "e2e-group-move";
const SITE = {
  id: ID, groupId: ID, site: "ZZ group move (throwaway)", name: "Plan 1", origin: null, county: null, parcels: [], settings: { snap: false },
  els: [
    { id: "b1", type: "building", cx: -300, cy: 0, w: 240, h: 160, rot: 0, dock: "none", z: 1000 },
    { id: "tc1", type: "paving", cx: -300, cy: 140, w: 240, h: 100, rot: 0, attachedTo: "b1", z: 2000 },
    { id: "b2", type: "building", cx: 200, cy: 0, w: 240, h: 160, rot: 0, dock: "none", locked: true, z: 3000 },
    { id: "tc2", type: "paving", cx: 200, cy: 140, w: 240, h: 100, rot: 0, attachedTo: "b2", z: 4000 },
    { id: "pond", type: "pond", points: [{ x: 420, y: -80 }, { x: 560, y: -80 }, { x: 560, y: 60 }, { x: 420, y: 60 }], z: 5000 },
  ],
  markups: [{ id: "m1", kind: "line", a: { x: -400, y: -160 }, b: { x: -200, y: -160 }, stroke: "#c00", weight: 3 }],
  measures: [{ id: "d1", mode: "line", pts: [{ x: 60, y: -160 }, { x: 320, y: -160 }] }],
  callouts: [
    { id: "text", text: "Text box", noLeader: true, box: { x: -300, y: 280 } },
    { id: "call", text: "Callout", box: { x: 0, y: 300 }, tip: { x: 40, y: 220 } },
    { id: "pinned", text: "Pinned", noLeader: true, box: { x: 300, y: 280 }, locked: true },
  ],
  sheetOverlays: [], parcelDrawings: [], updatedAt: 1,
};

const read = (page) => page.evaluate((id) => {
  const s = JSON.parse((globalThis.__planyrSitesRaw || ((k) => localStorage.getItem(k)))("planarfit:sites:v1") || "{}")[id] || {};
  const out = {};
  for (const e of s.els || []) out[e.id] = e.points ? e.points[0] : { x: e.cx, y: e.cy };
  for (const m of s.markups || []) out[m.id] = m.a || (m.pts || [])[0];
  for (const m of s.measures || []) out[m.id] = m.pts[0];
  for (const c of s.callouts || []) { out[c.id] = c.box; const tip = c.tip || (c.tips || [])[0]; if (tip) out[`${c.id}:tip`] = tip; }
  return out;
}, ID);
/* How far each thing travelled, as "x,y" whole feet. */
const travel = (from, to) => Object.fromEntries(Object.keys(from).map((k) => [k, to[k] ? `${Math.round(to[k].x - from[k].x)},${Math.round(to[k].y - from[k].y)}` : "gone"]));
const MOVES = ["b1", "tc1", "pond", "m1", "d1", "text", "call", "call:tip"];
const HELD = ["b2", "tc2", "pinned"];
const expectGroupMove = async (page, from, want) => {
  await expect.poll(async () => { const t = travel(from, await read(page)); return MOVES.every((k) => t[k] === t.b1) && (want ? t.b1 === want : t.b1 !== "0,0"); }).toBe(true);
  const t = travel(from, await read(page));
  for (const k of HELD) expect(t[k], `${k} is locked`).toBe("0,0");
};
const mid = async (page, feature) => {
  const b = await page.locator(`[data-feature="${feature}"]`).first().boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const drag = async (page, a, b) => {
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
};
const boxSelectAll = async (page) => {
  const c = await page.getByTestId("planner-canvas").boundingBox();
  const xs = [], ys = [];
  for (const f of ["el:b1", "el:pond", "callout:text", "callout:pinned", "markup:m1"]) { const p = await mid(page, f); xs.push(p.x); ys.push(p.y); }
  await page.keyboard.press("m");
  await drag(page, { x: Math.max(c.x + 60, Math.min(...xs) - 90), y: Math.max(c.y + 50, Math.min(...ys) - 40) }, { x: Math.min(c.x + c.width - 70, Math.max(...xs) + 60), y: Math.min(c.y + c.height - 8, Math.max(...ys) + 25) });
};
const undo = (page) => page.keyboard.press("Control+z");

test.beforeEach(async ({ page }) => {
  await armPlannerHooks(page);
  await page.addInitScript(([id, site]) => {
    if (sessionStorage.getItem("seeded")) return; // a reload must read what the app saved
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("planarfit:sites:v1", JSON.stringify({ [id]: site }));
    localStorage.setItem("planarfit:currentSite:v1", id);
    localStorage.setItem("planarfit:startHintDismissed", "1");
  }, [ID, SITE]);
  await page.goto("/");
  await expect(page.locator('[data-feature="el:b1"]').first()).toBeVisible();
  await page.evaluate(() => window.__plannerView.centerOn(60, 70, 0.75));
  await page.waitForTimeout(600);
});

test("box select takes text boxes; the group moves together, locked items stay, one undo and redo cover it, and it survives a reload", async ({ page }) => {
  const from = await read(page);
  await boxSelectAll(page);
  const p = await mid(page, "el:b1");
  await drag(page, p, { x: p.x + 45, y: p.y + 30 });
  await expectGroupMove(page, from);
  const moved = await read(page);
  await undo(page);
  await expect.poll(async () => new Set(Object.values(travel(from, await read(page)))).size === 1 && travel(from, await read(page)).b1).toBe("0,0");
  await page.keyboard.press("Control+y");
  await expect.poll(async () => travel(moved, await read(page)).text).toBe("0,0");
  await expectGroupMove(page, from);
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.locator('[data-feature="el:b1"]').first()).toBeVisible();
  expect(travel(moved, await read(page))).toEqual(Object.fromEntries(Object.keys(moved).map((k) => [k, "0,0"])));
});

test("Ctrl+A selects the whole plan from any tool; arrow keys then move all but the locked", async ({ page }) => {
  const from = await read(page);
  await page.keyboard.press("l");                    // a drawing tool is armed: Ctrl+A hands back to Select
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Shift+ArrowRight");
  await expectGroupMove(page, from, "10,0");
  await undo(page);
  await expect.poll(async () => travel(from, await read(page)).text).toBe("0,0");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");               // a lock guards a move, never a deliberate Delete
  await expect.poll(async () => Object.keys(await read(page)).length).toBe(0);
  await undo(page);
  await expect.poll(async () => Object.keys(await read(page)).length).toBe(Object.keys(from).length);
});

test("a text box, callout, measurement or its label drags the whole selection; a locked one drags nothing", async ({ page }) => {
  for (const f of ["callout:text", "callout:call", "measure:0", "measure:0 label"]) {
    const from = await read(page);
    await page.keyboard.press("Control+a");
    let p = await mid(page, f.split(" ")[0]);
    if (f === "measure:0") { const b = await page.locator('[data-feature="measure:0"]').first().boundingBox(); p = { x: b.x + b.width * 0.2, y: b.y + b.height / 2 }; } // on the line, clear of its label
    if (f === "callout:call") p = await page.locator('[data-feature="callout:call"] text').first().boundingBox().then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
    await drag(page, p, { x: p.x + 24, y: p.y - 18 });
    await expectGroupMove(page, from);
    await undo(page);
    await expect.poll(async () => travel(from, await read(page)).text).toBe("0,0");
  }
  const from = await read(page);
  for (const f of ["el:b2", "callout:pinned"]) {
    await page.keyboard.press("Control+a");
    const p = await mid(page, f);
    await drag(page, p, { x: p.x + 40, y: p.y - 30 });
    await expect(page.getByText(/Locked items stay put/).first()).toBeVisible();
  }
  await page.waitForTimeout(600);
  expect(new Set(Object.values(travel(from, await read(page))))).toEqual(new Set(["0,0"]));
});

test("Shift-click takes a text box out of the selection and puts it back", async ({ page }) => {
  const from = await read(page);
  await page.keyboard.press("Control+a");
  const t = await mid(page, "callout:text");
  await page.keyboard.down("Shift"); await page.mouse.click(t.x, t.y); await page.keyboard.up("Shift");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => { const m = travel(from, await read(page)); return [m.b1, m.call, m.text].join(" "); }).toBe("10,0 10,0 0,0");
  await page.waitForTimeout(500);
  await page.keyboard.down("Shift"); await page.mouse.click(t.x, t.y); await page.keyboard.up("Shift");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => { const m = travel(from, await read(page)); return [m.b1, m.text].join(" "); }).toBe("20,0 10,0");
});

test("inside a text box being typed in, Ctrl+A selects only that text", async ({ page }) => {
  const from = await read(page);
  const t = await mid(page, "callout:text");
  await page.mouse.dblclick(t.x, t.y);
  const box = page.locator("foreignObject textarea");
  await expect(box).toBeFocused();
  await page.keyboard.press("Control+a");
  expect(await box.evaluate((n) => n.value.slice(n.selectionStart, n.selectionEnd))).toBe("Text box");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("New words");
  await expect(box).toHaveValue("New words");
  await page.waitForTimeout(600);
  expect(travel(from, await read(page)).b1).toBe("0,0");
});
