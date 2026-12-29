/* Shared e2e helpers (B278). */
import { expect } from "@playwright/test";

export const E2E_EMAIL = process.env.E2E_EMAIL || "";
export const E2E_PASSWORD = process.env.E2E_PASSWORD || "";
/* NEW-1: when set, sign-in goes through /api/auth/e2e-session — a headless browser cannot pass Cloudflare's Turnstile
 * check the app's own sign-in panel now sends (the panel works for real users; only automation needs this door). */
export const E2E_LOGIN_KEY = process.env.E2E_LOGIN_KEY || "";
export const hasAccount = !!(E2E_LOGIN_KEY || (E2E_EMAIL && E2E_PASSWORD));

/* Where auth.setup.js saves the signed-in session for the auth-gated specs to reuse. */
export const STORAGE_STATE = "e2e/.auth/user.json";

/* Sign in with the seeded test account (B280). Opens the account/auth panel, fills the
 * email + password fields (targeted by their stable type + placeholder), submits, and waits
 * for the signed-in chrome. Call `test.skip(!hasAccount, …)` BEFORE this in any spec that
 * needs auth so a contributor without the secrets gets a clean skip, not a failure. */
export async function signIn(page) {
  if (E2E_LOGIN_KEY) {
    // Key route: the server mints a session for the test account ONLY; hand it to the page's client.
    // Same-origin fetch inside the page (uses the browser's trust store; no CORS needed).
    const r = await page.evaluate(async (k) => {
      const res = await fetch("/api/auth/e2e-session", { method: "POST", headers: { "x-e2e-login-key": k } });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, E2E_LOGIN_KEY);
    if (r.status !== 200 || !r.body?.access_token) throw new Error(`e2e-session route answered ${r.status} (404 = E2E_LOGIN_KEY not set/wrong on that deploy)`);
    await page.evaluate(() => { try { sessionStorage.setItem("planyr:diag", "1"); } catch (_) {} }); // window.pfSupabase answers only when armed (audit M2)
    await page.waitForFunction(() => !!window.pfSupabase, null, { timeout: 20_000 });
    await page.evaluate(({ access_token, refresh_token }) => window.pfSupabase.auth.setSession({ access_token, refresh_token }), r.body);
    // Proven by something only the signed-in owner sees — not by tabs, which also render signed out.
    await expect.poll(() => page.evaluate(async () => (await window.pfSupabase.auth.getUser()).data?.user?.email), { timeout: 15_000 }).toBe("e2e@planyr.test");
    await expect(page.getByTestId("account-signed-out")).toHaveCount(0, { timeout: 15_000 });
    return;
  }
  // Open the auth panel from the header. The signed-out header shows a "Sign in" affordance;
  // clicking any control that reveals the email field is enough — we find it by role/text.
  const emailField = page.locator('input[type="email"]');
  if (!(await emailField.count())) {
    await page.getByRole("button", { name: /sign in|account|log ?in/i }).first().click().catch(() => {});
  }
  await expect(emailField.first()).toBeVisible();
  await emailField.first().fill(E2E_EMAIL);
  // B2671344 (#3103): an automated browser is shown the emailed-code layout first, and the password form waits
  // behind "Use my password instead" (data-testid agent-use-password). Open it when it is showing; on a build or
  // a browser without that layout the button is absent and this is a no-op.
  const usePassword = page.getByTestId("agent-use-password");
  if (await usePassword.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) await usePassword.click();
  const pwField = page.locator('input[type="password"]').first();
  await pwField.fill(E2E_PASSWORD);
  // Submit via Enter on the password field. The form renders TWO "Sign in" buttons (a mode tab
  // + the submit), so a name-based click hit a strict-mode violation; and the auth-submit testid
  // only exists once this branch deploys. Enter commits the form on the CURRENT live build too,
  // so this works deploy-independently. (The auth-submit testid stays for explicit future use.)
  await pwField.press("Enter");
  // Signed-in: the email field is gone and the app chrome shows the module tabs.
  await expect(moduleNav(page, "site-planner")).toBeVisible({ timeout: 15_000 });
}

/* The ACTIVE workspace's module tab. Keep-alive keeps every visited workspace mounted —
 * each with its own (hidden) header — so a bare getByTestId can match several tabs and
 * trip Playwright's strict mode. Only the visible header's tab is the real one. */
export function moduleTab(page, moduleId) {
  return page.getByTestId(`module-tab-${moduleId}`).filter({ visible: true });
}

/* The one-row header (short mouse window) and phones (2026-12-18, B2671348) show ONE module
 * dropdown beside the logo instead of the tab row. Its button names the module it is on. */
export function moduleSwitcher(page) {
  return page.getByTestId("module-switcher").filter({ visible: true });
}

/* Either the module's tab or the module dropdown, whichever this window size shows. */
export function moduleNav(page, moduleId) {
  return moduleTab(page, moduleId).or(moduleSwitcher(page)).first();
}

/* Switch to a workspace module. moduleId is the internal id
 * ("site-planner" | "doc-review" | …) — the user-facing label may differ ("Review").
 * Uses the tab where the window shows tabs, the dropdown beside the logo where it does not
 * (phones, short mouse windows).
 *
 * A transient overlay (a post-sign-in "cloud on"/sync toast, or a closing auth-panel backdrop)
 * can briefly sit over the header tabs and intercept the click. Retry the whole click→verify
 * until the tab actually becomes current, rather than failing on the first interception. */
export async function openModule(page, moduleId) {
  const tab = moduleTab(page, moduleId);
  const sw = moduleSwitcher(page);
  await moduleNav(page, moduleId).waitFor({ state: "visible", timeout: 20_000 });
  await expect(async () => {
    if (await tab.count()) {
      await tab.click({ timeout: 3_000 });
      await expect(tab).toHaveAttribute("aria-current", "page", { timeout: 3_000 });
      return;
    }
    if ((await sw.getAttribute("data-active-module", { timeout: 3_000 })) !== moduleId) {
      await sw.click({ timeout: 3_000 });
      await page.getByTestId(`module-switch-${moduleId}`).filter({ visible: true }).click({ timeout: 3_000 });
    }
    await expect(sw).toHaveAttribute("data-active-module", moduleId, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

/* B266082 — "visible" is NOT "on screen", and that gap silently blessed a broken assertion.
 *
 * Playwright's toBeVisible() means "has a non-empty box and is not visibility:hidden". It says
 * NOTHING about where that box is. When the app enters real fullscreen the header slides to
 * y = −44: every module tab is still `visible` by that definition, unreachable by any user,
 * and unclickable by Playwright itself ("element is outside of the viewport"). So
 * `module-keepalive`'s "the chrome came back" assertion PASSED for weeks against a page whose
 * chrome had not come back — and the failure only surfaced one line later, on a click, which
 * is why the spec's real subject was never reached.
 *
 * Assert the box is inside the viewport when what you mean is "the user can see and click it".
 *
 * Both helpers POLL rather than sampling once: the header slides, so a single read taken the
 * instant the Exit-fullscreen control appears catches it mid-transition (measured: bottom edge
 * at 4.5 on the first frame, −1 once settled). Polling waits for the settled state and still
 * fails outright if it never arrives — it is a wait, not a relaxation. */
export async function expectOnScreen(page, locator, what = "element") {
  await expect(locator).toBeVisible();
  const size = page.viewportSize() || { width: 1280, height: 720 };
  await expect
    .poll(async () => {
      const b = await locator.boundingBox();
      return b ? Math.round(b.y) : null;
    }, { message: `${what} never came back on screen (viewport height ${size.height}) — "visible" is not "on screen"` })
    .toEqual(expect.any(Number));
  const box = await locator.boundingBox();
  await expect
    .poll(async () => {
      const b = await locator.boundingBox();
      return b && b.y + b.height > 0 && b.y < size.height;
    }, { message: `${what} is off screen (last seen y=${Math.round(box?.y ?? NaN)}) — "visible" is not "on screen"` })
    .toBe(true);
}

/* The inverse: present in the DOM but translated off screen — what a collapsed fullscreen
 * header actually does to the module tabs. */
export async function expectOffScreen(page, locator, what = "element") {
  await expect
    .poll(async () => {
      const b = await locator.boundingBox();
      return b ? b.y + b.height <= 0 : null;
    }, { message: `${what} is still on screen — the chrome did not collapse` })
    .toBe(true);
}


/* ---- Detention-pond inspector (B266088) ---------------------------------------------------
 * SIX pond specs each carried their own private copy of a helper block written against the FLAT
 * pond inspector, and every copy went stale on the same day for the same reason. The inspector
 * was reorganised into collapsible groups and the copies were not updated:
 *
 *   • 7ef3d3a5 (B934, PR #744, 2026-07-21) — the "Top-of-bank elev. (ft)" Field was removed and
 *     its `det.tobElev` binding moved to the always-visible "Rim" glance row (same NumInput,
 *     same onCommit, same clear button; only the label and the position changed). Every
 *     engineering input — Freeboard, Drainage area, Impervious %, Allowable release — moved
 *     inside the "Engineering assumptions" <Collapse>, and the outlet controls inside
 *     "Outlet & storms". Both groups are CLOSED by default.
 *   • d4595625 / c105648e (B969 / B970, PR #779 / #780, 2026-07-23) — that first group was
 *     renamed "Sizing & criteria" → "Engineering assumptions" and pinned closed on every load
 *     (`persist={false}`), so a spec cannot rely on a stored open state either.
 *   • 85f9062b (B1188, PR #873, 2026-07-30) — a single click SELECTS; only a double click opens
 *     Properties. A spec that clicks once gets a selected pond and a closed inspector.
 *
 * The E2E workflow's last green run was 2026-07-21 and it has been red every scheduled run from
 * 2026-07-22 — the morning after the first of those. Keeping the knowledge here, once, is the
 * point: the next reorganisation is one edit, not six.
 *
 * NOTE: these helpers deliberately do NOT touch any engineering value. They open groups and
 * address fields; what the fields then compute is what the specs are for. */

export const POND_GROUP = {
  sizing: "Engineering assumptions",   // freeboard · side slope · drainage area · impervious % · allowable release
  outlet: "Outlet & storms",           // rate control · outlet stages · the routed per-storm table
  flood: "Flood & datum",
  district: "Drainage district",
  appearance: "Appearance",
};

/* A pond-inspector <Collapse> header, addressed by its title. The accessible name is
 * "<title> <closed-state summary>", so match on the leading title only. */
export const pondGroupHeader = (page, title) =>
  page.getByRole("button", { name: new RegExp(`^${title}`, "i") }).first();

/* Open one of the inspector's collapsed groups. Idempotent — an already-open group is left
 * alone rather than toggled shut, so callers can open the same group twice safely. */
export async function openPondGroup(page, title) {
  const header = pondGroupHeader(page, title);
  await header.scrollIntoViewIfNeeded();
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}

/* A `Field`-rendered input inside the inspector: <div><span>{label}</span>{children}</div>,
 * no label[for], so locate by the label text's parent container. */
export const pondFieldInput = (page, labelText) =>
  page.getByText(labelText, { exact: true }).first().locator("xpath=ancestor::div[1]").locator("input").first();

export async function fillPondField(page, labelText, value) {
  const input = pondFieldInput(page, labelText);
  await input.scrollIntoViewIfNeeded();
  await input.fill(String(value));
  await input.press("Tab");
}

/* The pond's top-of-bank anchor (`det.tobElev`) — the "Rim" glance row since B934. It is
 * addressed by id rather than by label text because the label span also carries its ⓘ button,
 * which is exactly why the release field beside it has always been addressed the same way. */
export const pondRimInput = (page) => page.locator('[id^="pond-rim-field-"] input').first();
export const pondReleaseInput = (page) => page.locator('[id^="pond-release-field-"] input').first();

export async function setPondRim(page, elevFt) {
  const input = pondRimInput(page);
  await input.scrollIntoViewIfNeeded();
  await input.fill(String(elevFt));
  await input.press("Tab");
}

/* Draw a detention-pond rectangle on the canvas and open its inspector (double click — B1188).
 * Returns the pond's screen centre so a spec can re-open it after a reload. */
export async function drawAndOpenPond(page, { x1 = 320, y1 = 250, x2 = 560, y2 = 420 } = {}) {
  const box = await page.getByTestId("planner-canvas").boundingBox();
  await page.getByRole("button", { name: "Detention Pond", exact: true }).click();
  const ax = box.x + x1, ay = box.y + y1, bx = box.x + x2, by = box.y + y2;
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax + 60, ay + 40, { steps: 5 });
  await page.mouse.move(bx, by, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Escape"); // back to the Select tool
  const centre = { cx: Math.round((ax + bx) / 2), cy: Math.round((ay + by) / 2) };
  await page.mouse.dblclick(centre.cx, centre.cy);
  return centre;
}

/* Draw a pond, anchor it (rim elevation) and give it a tributary area — the setup every
 * outlet/routing spec needs before the rate-control section will resolve. Leaves BOTH the
 * "Engineering assumptions" and "Outlet & storms" groups open. */
export async function drawAnchoredPond(page, { rimFt = 100, drainageAcres = null, impervPct = null, ...box } = {}) {
  const centre = await drawAndOpenPond(page, box);
  await setPondRim(page, rimFt);
  // Always open BOTH groups: the release field lives in the first and the outlet controls in the
  // second, and a spec that touches neither still costs nothing by having them open.
  await openPondGroup(page, POND_GROUP.sizing);
  if (drainageAcres != null) await fillPondField(page, "Drainage area (ac)", drainageAcres);
  if (impervPct != null) await fillPondField(page, "Impervious %", impervPct);
  await openPondGroup(page, POND_GROUP.outlet);
  return centre;
}

/* ---- Dissolved road network (NEW-1/NEW-2) ------------------------------------------------
 * The road connection is no longer a cover patch painted over a seam — it is a boolean UNION of
 * pavement (see src/workspaces/site-planner/lib/roadNetwork.js). So a spec should not ask "is there a
 * cover element / a mask hole"; it should ask what the owner actually sees: how many pavement regions
 * the junction dissolved to, whether any sliver holes survived, and how big the curb returns came out.
 * `armPlannerHooks` must run BEFORE page.goto — it arms the same `window.__PLANYR_E2E` gate the geo-map
 * hook uses, which exposes `window.__plannerRoadNet()`. */
export async function armPlannerHooks(page) {
  await page.addInitScript(() => { window.__PLANYR_E2E = true; });
}
export const roadNetwork = (page) => page.evaluate(() => (window.__plannerRoadNet ? window.__plannerRoadNet() : null));
export const netSurfaces = (p) => p.locator('[data-testid="road-network-surface"]');
export const netEdges = (p) => p.locator('[data-testid="road-network-edge"]');
/* |ring| area, for "did a sliver survive the dissolve" assertions. */
export const ringArea = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0) / 2);

/* ---- Building panel v2 (the Loading rows) ---------------------------------------------------
 * The old "Dock zones ＋ / Car parking ＋ / Bump-outs ＋" steppers are gone: a building's layers are now
 * per-wall rows with chips and a dashed "+" (src/workspaces/site-planner/SitePlanner.jsx, WallRows).
 * `panelPlus(page, label).click()` gives specs that only need "a building with bonded children" the same
 * three one-step additions in the new UI — a truck court (then trailer parking), a sidewalk on every
 * non-dock wall (then parking), and a corner bump-out from the wall picker. */
/* Add ONE layer to a wall row through the NEW-1 (2026-11-03) control: the named button adds the NEXT layer (its `data-kind`
 * says which); anything else is in the ▾ list under its full name. `row` is the `wall-row` locator. */
export async function addWallLayer(row, key) {
  await row.getByTestId(`wall-add-${key}`).click();     // every option is its own icon on the row (no ▾)
}
/* One row, measured (not eyeballed): one line, the strip and the add group never overlap, no icon squeezed below its size, none past the row's right edge. */
export const rowFit = (row) => row.evaluate((r) => {
  const line = r.firstElementChild, lr = line.getBoundingClientRect(), g = r.querySelector('[data-testid="wall-add-group"]'), strip = r.querySelector('[data-testid="wall-strip"]');
  const out = [];
  if (line.scrollWidth > line.clientWidth + 1) out.push(`row overflows (${line.scrollWidth} > ${line.clientWidth})`);
  // SIX icons (a rear / end wall with no sidewalk, road or court yet) deliberately WRAP: the add group drops to its own line under the head.
  const nIcons = g ? g.querySelectorAll("button").length : 0, wrapsByDesign = nIcons > 5;
  if (lr.height > (wrapsByDesign ? 64 : 30)) out.push(`row wrapped (height ${Math.round(lr.height)})`);
  if (g) {
    const gr = g.getBoundingClientRect(), bs = [...g.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    if (gr.right > lr.right + 0.5) out.push(`add group ends at ${Math.round(gr.right)}, past the row's ${Math.round(lr.right)}`);
    bs.forEach((b, i) => {
      if (b.width < 21.5 || b.height < 21.5) out.push(`icon ${i} squeezed to ${Math.round(b.width)}×${Math.round(b.height)}`);
      if (b.left < lr.left - 0.5 || b.right > lr.right + 0.5) out.push(`icon ${i} clipped`);
      if (i && b.left < bs[i - 1].right - 0.5) out.push(`icon ${i} overlaps icon ${i - 1}`);
      if (Math.abs(b.top - bs[0].top) > 1) out.push(`icon ${i} is on another line`);
    });
    if (strip && !wrapsByDesign && strip.getBoundingClientRect().right > gr.left + 0.5) out.push("the strip runs into the add group");
    if (strip && wrapsByDesign && gr.top < strip.getBoundingClientRect().bottom - 0.5 && strip.getBoundingClientRect().right > gr.left + 0.5) out.push("the strip runs into the wrapped add group");
    const sw = strip ? strip.getBoundingClientRect().width : 0, planned = strip ? Number(strip.dataset.barW) : 0;
    if (strip && sw < planned - 0.5 && !strip.dataset.grown) out.push(`strip squeezed from its planned ${Math.round(planned)} to ${Math.round(sw)}`);
    if (strip && !wrapsByDesign && Math.abs(strip.getBoundingClientRect().top + strip.getBoundingClientRect().height / 2 - (gr.top + gr.height / 2)) > 6) out.push("strip and icons are not on one line");
  }
  return out;
});

export function panelPlus(page, label) {
  return {
    click: async () => {
      if (label === "Dock zones") {
        const row = page.locator('[data-testid="wall-row"][data-role="dock"]').first();
        await addWallLayer(row, (await row.getByTestId("wall-add-court").count()) ? "court" : "trailer");
      } else if (label === "Car parking") {
        const rows = page.locator('[data-testid="wall-row"]:not([data-role="dock"])');
        for (let i = 0, n = await rows.count(); i < n; i++) {
          const row = rows.nth(i);
          if (!(await row.getByTestId("wall-add-group").count())) continue;
          await addWallLayer(row, (await row.getByTestId("wall-add-sidewalk").count()) ? "sidewalk" : "parking");
        }
      } else if (label === "Bump-outs") {
        await page.getByTestId("picker-corner-add").first().click({ force: true });
      }
    },
  };
}

// a layer's length + centre ALONG its wall, in the host's frame
export const alongOf = (host, side, k) => {
  const r = (host.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = k.cx - host.cx, dy = k.cy - host.cy, lx = dx * c + dy * s, ly = -dx * s + dy * c;
  const rel = (((k.rot - host.rot) % 360) + 360) % 360, cross = Math.min(Math.abs(rel - 90), Math.abs(rel - 270)) < 45;
  const bx = cross ? k.h : k.w, by = cross ? k.w : k.h, horiz = side === "top" || side === "bottom";
  return { len: horiz ? bx : by, centre: horiz ? lx : ly };
};
/* Select the layer on the map and drag its along-wall grip on the chosen end ("plus" = the end toward +x / +y of the wall's own
 * frame) inward by `feet`. The view is centred on THAT END first (a 5-ft Walk is under 2 px tall at the default zoom, where a
 * click selects the building — the owner works zoomed in), and the layer is picked a few feet inboard of the end. */
export async function dragWallLayerEnd(page, host, side, el, end, feet) {
  const rot = (host.rot * Math.PI) / 180;
  const horiz = side === "top" || side === "bottom";
  const uw = horiz ? { x: Math.cos(rot), y: Math.sin(rot) } : { x: -Math.sin(rot), y: Math.cos(rot) };   // along-wall unit (world feet = screen directions)
  const sgn = end === "plus" ? 1 : -1, len = alongOf(host, side, el).len, PPF = 2.5;
  await page.evaluate(([x, y, p]) => window.__plannerView.centerOn(x, y, p), [el.cx + sgn * uw.x * len / 2, el.cy + sgn * uw.y * len / 2, PPF]);
  await page.waitForTimeout(250);
  const box = await page.getByTestId("planner-canvas").boundingBox(), c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.click(c.x - sgn * uw.x * 5 * PPF, c.y - sgn * uw.y * 5 * PPF);
  // A road wears an END circle at each end of its w-axis AND two squares on its h-axis (which the code calls "width grips" but which
  // are the along-wall ends on an end wall); every other layer wears four edge squares. Take whichever sits at this end of the wall.
  const isRoad = el.type === "road";
  const grips = isRoad ? page.locator('[data-handle-layer="1"] circle, [data-handle-layer="1"] rect') : page.locator('rect[data-handle="edge"]');
  await expect(grips).not.toHaveCount(0, { timeout: 1500 });
  const pos = await grips.evaluateAll((n) => n.map((g) => { const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
  const near = pos.map((p) => ({ p, d: Math.hypot(p.x - c.x, p.y - c.y) })).sort((a, b) => a.d - b.d)[0];
  if (near.d > 12) throw new Error(`no grip at the ${end} end (nearest ${Math.round(near.d)}px)`);
  // The grip sits a few px from the selecting click: pressed at once the pair is a DOUBLE-CLICK on the piece (its panel opens), never a drag.
  await page.waitForTimeout(700);
  const to = { x: near.p.x - sgn * uw.x * feet * PPF, y: near.p.y - sgn * uw.y * feet * PPF };
  await page.mouse.move(near.p.x, near.p.y); await page.mouse.down();
  await page.mouse.move((near.p.x + to.x) / 2, (near.p.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
}


/* After dragging a wall layer's handle the side panel is that LAYER's Properties; bring the building's own panel (Docks & walls)
 * back: centre the view on the building at the app's working scale and double-click it. */
export async function reopenBuildingPanel(page, host) {
  await page.evaluate(([x, y]) => window.__plannerView.centerOn(x, y, 0.3), [host.cx, host.cy]);
  await page.waitForTimeout(300);
  const box = await page.getByTestId("planner-canvas").boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("building-header")).toBeVisible();
}
