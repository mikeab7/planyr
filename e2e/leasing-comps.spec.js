/* Leasing Comps (NEW-COMPS) — logged-out UI mechanics, driven headlessly per
 * ATTEMPT-BEFORE-YOU-PARK: no external GIS, no sign-in needed for these checks. Proves the
 * comp-pin flow arms, opens the create form pre-filled with the clicked anchor, and that saving
 * while signed out fails LOUDLY (an owner-facing message), never silently.
 *
 * B831777/B831776 (2026-08-28, merged into main the same day this spec's own owner-chat block
 * arrived) moved Comps from a floating right-side "Leasing Comps" panel with a "＋ Comp" button
 * into a left-rail TAB ("Sites"/"Comps"). Every locator below targets that shape — there is
 * no more "Leasing Comps" title or "＋ Comp" button anywhere in the app.
 *
 * ⛔ B848304 (2026-09-02) then NEW-1 (2026-09-08) each touched only the ONE assumption this file's
 * `openCompCreateForm` makes about the map's ENTRY POINT. NEW-1 took that toolbar GROUND-FIRST:
 * there is no "Place comp" button and no Site/Comp mode any more — you point at ground (Drop a
 * pin), and the decide bar that follows is where you say it is a comp. Same anchor, same
 * downstream flow, one more click; fixed below. Everything past
 * that click (a "Type" field + a "Save comp" button opening directly) predates B849232/B849233
 * (2026-09-01), which replaced that single-comp create form with the CompEntryGrid paste sheet as
 * the one create surface; a map pick now opens that grid pre-seeded with one row, not a field
 * form. This file was not brought forward for that rework (owned by the comps-grid sessions, out
 * of scope here) — treat every assertion past the first two per test as STALE until it is.
 *
 * BROUGHT FORWARD (2026-12-13, e2e triage): #1289 (B986096/B986097 — "paste-into-the-grid batch
 * entry", the change the B849232/B849233 note above describes) made the CompEntryGrid sheet the one
 * create surface, and #1300 (B986096 ×6) turned it into a real spreadsheet in which EVERY column
 * exists on EVERY row. So each case below now asks its ORIGINAL question of the sheet: the map pick
 * still opens the create surface with the picked point as the row's location and a signed-out save
 * still fails loudly; the rate's period is still a compact MO/YR choice right beside the rate with
 * no separate Period field; free rent (months) is still a lease field; the party fields still accept
 * a brand-new name with no friction. The one question that cannot be asked any more is the
 * per-type RELABEL: #1300 replaced it with one fixed pair of party columns ("Landlord/Seller",
 * "Tenant/Buyer") that every comp type fills, so that case now proves the pair is there and
 * fillable for each of the three types instead.
 *
 * The signed-in round trip (insert/update/delete actually landing in Supabase, team-visibility,
 * and everything the DETAIL view renders) is `Blocker: auth` — parked as V### items (see
 * BACKLOG.md/VERIFICATION.md) — Supabase sign-in is CORS-blocked from this sandbox. This spec
 * covers what a browser can prove without a session: the UI mechanics.
 *
 * Run: PW_CHROME=/opt/pw-browsers/chromium npx playwright test e2e/leasing-comps.spec.js --project=chromium
 */
import { test, expect } from "@playwright/test";
import { openModule } from "./helpers.js";

// The left rail's "Records" tab (relabeled from "Comps" — NEW-2, the settled "site record" term;
// see MapFinder.jsx's RailTab comment) opens the rail if it was collapsed — one click reaches the
// comps list/create-form surface (RailTab, MapFinder.jsx). NEW-1 (2026-09-08): it is its own
// state and no longer moves anything on the centre toolbar (there is no centre mode left to move).
async function openCompsTab(page) {
  await page.goto("/");
  await openModule(page, "site-planner");
  await page.getByRole("tab", { name: "Records" }).click();
}

async function openCompCreateForm(page) {
  await openCompsTab(page);
  // NEW-1 (2026-09-08) — GROUND FIRST. "Drop a pin" marks a point; it does not decide what the
  // point is. The decide bar that follows is where "Log a comp" lives.
  await page.getByTestId("map-toolbar-drop-pin").click();
  // Armed: the map says it is waiting for a point, and says nothing about what it will become.
  await expect(page.getByText("Click the map to mark a point…")).toBeVisible();
  const mapBox = await page.locator(".leaflet-container").first().boundingBox();
  await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
  // The armed prompt is gone — the pin consumed it — and the decide bar is asking.
  await expect(page.getByText("Click the map to mark a point…")).toHaveCount(0);
  await expect(page.getByTestId("map-decide-summary")).toBeVisible();
  // B1892544 (2026-09-24) — "Log a comp" moved off the bar into the "Record info ▾" menu.
  await page.getByTestId("map-decide-record-info").click();
  await page.getByTestId("map-decide-verb-comp").click();
  // #1289 — the create surface is the comp entry SHEET now (it used to be a field form whose
  // "Type" field was the tell). It opens with exactly ONE row, seeded from that click.
  const sheet = page.getByRole("grid", { name: "Comp entry sheet" });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(sheet.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText("Type", { exact: true })).toBeVisible();
  return sheet;
}

// The sheet's own column header row (the second header row; the first is the group band).
const headerLabels = (sheet) => sheet.locator("thead tr").nth(1).locator("th").allTextContents()
  .then((t) => t.map((x) => x.trim()));
// Row `r`'s cell under the column headed `label`, found by that header's position.
async function cellUnder(sheet, r, label) {
  const labels = await headerLabels(sheet);
  const i = labels.indexOf(label);
  expect(i, `the sheet has a "${label}" column (headers: ${labels.join(" | ")})`).toBeGreaterThanOrEqual(0);
  return sheet.locator("tbody tr").nth(r).locator("td").nth(i);
}
// Pick a choice cell's value the way a person does: one click mounts its <select>, choosing commits.
async function choose(sheet, r, label, value) {
  const cell = await cellUnder(sheet, r, label);
  await cell.click();
  await cell.locator("select").selectOption(value);
}

test("the Drop-a-pin flow arms, opens the create form pre-filled, and a signed-out save fails loudly", async ({ page }) => {
  const sheet = await openCompCreateForm(page);

  // Pre-filled from the click: the one row's Location is the picked point, not an empty cell
  // waiting for a pick.
  const location = await cellUnder(sheet, 0, "Location");
  await expect(location).not.toHaveText(/^\s*$/);

  // The required fields now (validateComp): a comp type and a location — Executed no longer is.
  // The location came from the pick; choose the type, and the one row is ready to save.
  await choose(sheet, 0, "Type", "land");
  await page.getByRole("button", { name: "Save 1 comp" }).click();

  // LOUD-FAILURE: the save must say so — never a silent no-op. Which honest message appears
  // depends on the build: "Sign in to add a comp" when Supabase is configured but no session
  // exists, "Supabase not configured" when this build carries no Supabase env at all (this
  // sandbox's case, confirmed live) — either is a real, specific failure, never silence.
  await expect(page.getByText(/Sign in to add a comp|Supabase not configured/)).toBeVisible({ timeout: 10_000 });
});

test("the Comps tab opens an honest empty list when signed out", async ({ page }) => {
  await openCompsTab(page);
  // NEW-1 — the empty-state copy names the ground-first entry point.
  await expect(page.getByText("No comps yet. Paste a few from a broker email with “＋ Paste comps” above, or point at the map and choose “Log a comp”.")).toBeVisible({ timeout: 10_000 });
});

test("lease rate + period render inline on one row, as a compact labelled MO/YR control — no separate Period row", async ({ page }) => {
  const sheet = await openCompCreateForm(page);
  // Type defaults to Land; switch to Lease to reach the rate/period cells.
  await choose(sheet, 0, "Type", "lease");

  // #1300 — the period is the "Per" column, immediately right of "Rate" in the same row.
  const labels = await headerLabels(sheet);
  expect(labels.indexOf("Per"), "Per sits directly beside Rate").toBe(labels.indexOf("Rate") + 1);
  // No more standalone "Period" field label anywhere in the sheet.
  await expect(page.getByText("Period", { exact: true })).toHaveCount(0);

  // A real labelled choice, compact abbreviations.
  const perCell = await cellUnder(sheet, 0, "Per");
  await perCell.click();
  const periodSelect = perCell.locator("select");
  await expect(periodSelect).toBeVisible();
  await expect(periodSelect.locator("option:not([disabled])")).toHaveText(["MO", "YR"]);
  // Inline with the rate: the rate cell and the period control share one row (same Y, roughly)…
  const rateBox = await (await cellUnder(sheet, 0, "Rate")).boundingBox();
  const periodBox = await periodSelect.boundingBox();
  expect(Math.abs(rateBox.y - periodBox.y)).toBeLessThan(4);
  // …and the control never overflows its own narrow column.
  const perBox = await perCell.boundingBox();
  expect(periodBox.x + periodBox.width).toBeLessThanOrEqual(perBox.x + perBox.width + 1);
});

test("free rent (months) is a lease field and takes a value", async ({ page }) => {
  const sheet = await openCompCreateForm(page);
  await choose(sheet, 0, "Type", "lease");
  // #1300 — "Free (mo)" (full label "Free rent (months)") is a lease column, and it takes a value.
  await expect(sheet.locator('th[title="Free rent (months)"]')).toBeVisible();
  const free = await cellUnder(sheet, 0, "Free (mo)");
  await free.click();
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await expect(free).toHaveText("3");
});

test("party columns are one fixed Landlord/Seller + Tenant/Buyer pair, fillable on land, building-sale and lease rows", async ({ page }) => {
  const sheet = await openCompCreateForm(page);
  // #1300 — one fixed pair of party columns serves every comp type (no per-type relabel any more),
  // so for each type the pair must be there AND fillable on that row (never a greyed "—").
  for (const type of ["land", "building_sale", "lease"]) {
    await choose(sheet, 0, "Type", type);
    await expect(sheet.locator('th[title="Landlord / Seller"]')).toBeVisible();
    await expect(sheet.locator('th[title="Tenant / Buyer"]')).toBeVisible();
    for (const label of ["Landlord/Seller", "Tenant/Buyer"]) {
      await expect(await cellUnder(sheet, 0, label), `${label} is fillable on a ${type} row`).not.toHaveText("—");
    }
  }
});

test("a party cell never forces a value — a brand-new name types with zero friction", async ({ page }) => {
  const sheet = await openCompCreateForm(page);
  await choose(sheet, 0, "Type", "lease");
  const provider = await cellUnder(sheet, 0, "Landlord/Seller");
  await provider.click();
  const providerField = provider.locator("input");
  await expect(providerField).toBeVisible();
  await providerField.fill("Brand New Development Co");
  await expect(providerField).toHaveValue("Brand New Development Co");
  // No candidates exist signed-out (an empty comps list), so no suggestion list opens — and
  // nothing about typing a name with no match blocks or alters what was typed.
  await expect(page.locator('[role="listbox"]')).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(provider).toHaveText("Brand New Development Co");
});
