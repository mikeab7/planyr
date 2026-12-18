/* Map notes carry attached files (NEW-1, 2026-12-16, owner-picked option A) — the client half end to
 * end, real app code against a STUBBED server (the verify-map-notes-writes pattern: PostgREST, Auth
 * and Storage are answered here; the component tree, the editor, the stores and the request bodies
 * are the shipped code). It proves what the browser sends and shows; it does NOT prove the bucket's
 * policies or a reload on a real account — that is the signed-in live check (V#, Blocker: none).
 *
 * Needs a build made with VITE_SUPABASE_URL=https://stubproj.supabase.co, served at BASE_URL.
 *
 * Arms, each with a KNOWN answer (DRIVER-SCROLL-IS-NOT-APP-SCROLL's rule):
 *   A  a seeded note's marker tooltip says "· 1 file"; opening it lists that file under "Files · 1"
 *   B  attaching a PDF uploads to <uid>/map-notes/…, shows Uploading…, Save waits, then the row appears
 *   C  a .docx is refused in a sentence BEFORE any upload (known: zero storage POSTs)
 *   D  Open asks for a short-lived link and points a new tab at it
 *   E  Remove asks once, Undo restores, Remove + Save PATCHes the list without it; a SAVED file's bytes
 *      are kept (soft-delete contract) — only an upload removed before it was ever saved is released
 *   F  a NEW note: attach then Cancel → no row written, the upload released
 *   G  a files-only new note saves (no text) and the POST carries the file
 *   H  a file dropped on the open card attaches and never reaches the map's site-plan drop
 *   I  phone width: the card no longer covers the bottom-corner controls (Help, zoom)
 *   N  a note's plans are read with the notes, so a plan draws (and its row's eye knows) without Records
 *   R  Rename from ⋯ and from a right-click, files and maps: Enter/blur keep, Escape abandons, Undo, Save
 *      writes the names, a renamed map renames its site plan, and reopening the note shows the new names
 */
import { chromium } from "playwright";
import { assertMeasurable } from "./lib/tabTiming.mjs";
import { pacedWait } from "./lib/tabTiming.mjs";

const BASE = process.env.BASE_URL || "http://localhost:4184/";
const EXEC = process.env.PW_CHROME || undefined; // the repo's pinned Playwright browser by default; set PW_CHROME to use another
const results = [];
const ok = (t, pass, d = "") => { results.push({ t, pass }); console.log(`  ${pass ? "✅" : "❌"} ${t}${d ? " — " + d : ""}`); };

const UID = "00000000-0000-4000-8000-000000000001";
const seededFile = { id: "f-seed", key: `${UID}/map-notes/f-seed/Falcon concept site plan.pdf`, name: "Falcon concept site plan.pdf", size: 2516582, type: "application/pdf", addedAt: "2026-12-16T00:00:00Z" };
let rows = [{
  id: "note-a", user_id: UID, team_id: null, project_id: null,
  title: "Falcon development", body: "Concept plan from the broker.",
  anchor_kind: "pin", lat: 29.78, lon: -95.95, county: "waller",
  parcel_apn: null, parcel_geom: null, files: [seededFile],
  created_at: "2026-12-16T10:00:00Z", updated_at: "2026-12-16T10:00:00Z",
}, {
  // owner pick 2026-12-18 — a note carrying a MAP (a site plan laid on the ground) and a file
  id: "note-b", user_id: UID, team_id: null, project_id: null,
  title: "Falcon plan note", body: "Their concept plan, laid on the land.",
  anchor_kind: "pin", lat: 29.79, lon: -95.93, county: "waller",
  parcel_apn: null, parcel_geom: null,
  files: [{ id: "map-ov-1", kind: "map", overlayId: "ov-1", name: "Falcon concept", addedAt: "2026-12-18T00:00:00Z" }, { ...seededFile, id: "f-b", key: `${UID}/map-notes/f-b/photo.jpg`, name: "photo.jpg" }],
  created_at: "2026-12-18T10:00:00Z", updated_at: "2026-12-18T10:00:00Z",
}];
let overlays = [{
  id: "ov-1", user_id: UID, team_id: null, project_id: "proj-1", site_link_declined: false, review_id: "rev-1", page: 1,
  doc_title: "Falcon concept", doc_date: "2026-12-16", source_file_name: "falcon.pdf", img_w: 800, img_h: 600,
  raster_key: null, thumb_data_url: null, center_lat: 29.7955, center_lon: -95.9205, ft_per_px: 2, rotation_deg: 0,
  crop: null, opacity: 0.85, visible: true, locked: false, version: 1, created_at: "2026-12-18T09:00:00Z", updated_at: "2026-12-18T09:00:00Z",
}];
const seen = [];
let uploadDelayMs = 0;

const stub = async (route) => {
  const req = route.request();
  const url = req.url();
  const method = req.method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (url.includes("/auth/v1/user")) return json({ id: UID, aud: "authenticated", email: "owner@example.com" });
  if (url.includes("/auth/v1/token")) return json({ access_token: "stub", token_type: "bearer", expires_in: 3600, refresh_token: "r", user: { id: UID } });
  if (url.includes("/storage/v1/object/sign/") && method === "POST") {
    seen.push({ kind: "sign", method, url });
    return json({ signedURL: "/object/sign/doc-review-files/x?token=stub" }); // the shape Storage answers with
  }
  if (url.includes("/storage/v1/object/sign/")) return route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4" });
  if (url.includes("/storage/v1/object/doc-review-files") && method === "DELETE") {
    let body = null; try { body = req.postDataJSON(); } catch (_) {}
    seen.push({ kind: "release", method, url, body });
    return json([]);
  }
  if (url.includes("/storage/v1/object/doc-review-files/") && method === "POST") {
    seen.push({ kind: "upload", method, url: decodeURIComponent(url) });
    if (uploadDelayMs) await new Promise((r) => setTimeout(r, uploadDelayMs));
    return json({ Key: "doc-review-files/x", Id: "x" });
  }
  if (url.includes("/storage/v1/object/sign") || url.includes("/storage/")) return json({});
  if (url.includes("/rest/v1/site_plan_overlays")) {
    let body = null; try { body = req.postDataJSON(); } catch (_) {}
    const single = (req.headers()["accept"] || "").includes("pgrst.object");
    const shape = (r) => (single ? r : [r]);
    if (method === "GET") { seen.push({ kind: "overlay-get" }); return json(overlays.filter((o) => !o.deleted_at)); }
    if (method === "POST") { const r = { ...body, id: `ov-new-${seen.length}`, user_id: UID, version: 1, created_at: new Date().toISOString() }; overlays = [r, ...overlays]; seen.push({ kind: "overlay-insert", body }); return json(shape(r), 201); }
    if (method === "PATCH") {
      const id = decodeURIComponent((url.match(/id=eq\.([^&]+)/) || [])[1] || "");
      seen.push({ kind: "overlay-update", id, body });
      overlays = overlays.map((o) => (o.id === id ? { ...o, ...body } : o));
      return json(shape(overlays.find((o) => o.id === id)));
    }
  }
  if (url.includes("/rest/v1/doc_reviews") && method === "POST") {
    let body = null; try { body = req.postDataJSON(); } catch (_) {}
    seen.push({ kind: "review-insert" });
    const r = Array.isArray(body) ? body[0] : body;
    return json([{ ...(r || {}), version: 1 }], 201);
  }
  if (url.includes("/rest/v1/map_notes")) {
    let body = null; try { body = req.postDataJSON(); } catch (_) {}
    const single = (req.headers()["accept"] || "").includes("pgrst.object");
    const shape = (r) => (single ? r : [r]);
    if (method === "GET") return json(rows.filter((r) => !r.deleted_at));
    if (method === "POST") { const r = { ...rows[0], ...body, id: `new-${seen.length}` }; rows = [...rows, r]; seen.push({ kind: "insert", method, body }); return json(shape(r), 201); }
    if (method === "PATCH") {
      seen.push({ kind: "update", method, url, body });
      const id = decodeURIComponent((url.match(/id=eq\.([^&]+)/) || [])[1] || "");
      rows = rows.map((r) => (r.id === id ? { ...r, ...body } : r));
      return json(shape(rows.find((r) => r.id === id)));
    }
  }
  return json([]);
};

const seedAuth = ({ uid }) => {
  try {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem("sb-stubproj-auth-token", JSON.stringify({
      access_token: "stub", token_type: "bearer", expires_at: exp, expires_in: 3600, refresh_token: "r",
      user: { id: uid, aud: "authenticated", role: "authenticated", email: "owner@example.com" },
    }));
  } catch (e) {}
};

const browser = await chromium.launch(EXEC ? { executablePath: EXEC } : {});
async function openMap(viewport, extra = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra });
  await ctx.route("**/stubproj.supabase.co/**", stub);
  await ctx.route(/arcgisonline|nationalmap|arcgis\.com|census\.gov|openfreemap|houstontx|hctx|quiddity/, (r) => r.abort());
  await ctx.addInitScript(seedAuth, { uid: UID });
  await ctx.addInitScript(() => { window.__PLANYR_E2E = true; });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", String(e).slice(0, 160)));
  await assertMeasurable(page, "verify-map-note-files");
  await page.goto(BASE + "#/site", { waitUntil: "load" });
  await page.waitForSelector(".leaflet-container", { timeout: 30000 });
  await pacedWait(page, 2500);
  return { ctx, page };
}
const pdf = (name, kb = 40) => ({ name, mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(kb * 1024, 32)]) });
const fileRows = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-file"]')].map((r) => r.textContent));
const openSeeded = async (page) => {
  const pt = await page.evaluate(() => { const el = document.querySelector('[data-note-id="note-a"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (!pt) return false;
  await page.mouse.move(pt.x, pt.y); await pacedWait(page, 400);
  const tip = await page.evaluate(() => document.querySelector(".leaflet-tooltip")?.textContent || "");
  await page.mouse.click(pt.x, pt.y); await pacedWait(page, 700);
  return tip;
};
const startNewNote = async (page) => {
  await page.getByRole("button", { name: /Drop a pin/ }).click();
  const box = await page.evaluate(() => { const r = document.querySelector(".leaflet-container").getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.45 }; });
  await page.mouse.click(box.x, box.y); await pacedWait(page, 1500);
  await page.getByRole("button", { name: /Record info/ }).click(); await pacedWait(page, 400);
  await page.getByText("Add a note", { exact: true }).click(); await pacedWait(page, 900);
};

// ── desktop ───────────────────────────────────────────────────────────────────────────────────
{
  const { ctx, page } = await openMap({ width: 1440, height: 900 });
  // centre on the seeded note so its marker is on screen
  await page.evaluate(() => window.__mapFinderMap?.setView([29.78, -95.95], 15));
  await pacedWait(page, 800);

  // A
  const tip = await openSeeded(page);
  ok("A · the seeded note's marker tooltip counts its file", /Falcon development · 1 file/.test(tip || ""), JSON.stringify(tip));
  const listed = await fileRows(page);
  ok("A · the card lists the attached file under Attached · 1", listed.length === 1 && /Falcon concept site plan\.pdf/.test(listed[0])
    && (await page.locator('[data-testid="map-note-files"]').textContent()).includes("Attached · 1"), JSON.stringify(listed));

  // B
  uploadDelayMs = 1200;
  await page.setInputFiles('[data-testid="map-note-file-input"]', [pdf("Lakeside frontage.pdf")]);
  await pacedWait(page, 300);
  const mid = await page.evaluate(() => ({
    uploading: !!document.querySelector('[data-testid="map-note-file-uploading"]'),
    saveDisabled: document.querySelector('[data-testid="map-note-save"]')?.disabled,
    saveText: document.querySelector('[data-testid="map-note-save"]')?.textContent,
  }));
  ok("B · while uploading the row says Uploading… and Save waits", mid.uploading && mid.saveDisabled && /Uploading/.test(mid.saveText), JSON.stringify(mid));
  await pacedWait(page, 1600);
  uploadDelayMs = 0;
  const up = seen.filter((s) => s.kind === "upload").pop();
  ok("B · the bytes go to the uploader's own map-notes folder", !!up && up.url.includes(`/doc-review-files/${UID}/map-notes/`) && up.url.endsWith("Lakeside frontage.pdf"), up?.url.split("doc-review-files/")[1]);
  ok("B · the new file joins the list", (await fileRows(page)).length === 2);

  // C
  const uploadsBefore = seen.filter((s) => s.kind === "upload").length;
  await page.setInputFiles('[data-testid="map-note-file-input"]', [{ name: "memo.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("x") }]);
  await pacedWait(page, 400);
  const errText = await page.evaluate(() => document.querySelector('[data-testid="map-note-error"]')?.textContent || "");
  ok("C · a Word file is refused in a sentence", /can't be attached.*PDFs, photos/.test(errText), errText);
  ok("C · and nothing was uploaded for it", seen.filter((s) => s.kind === "upload").length === uploadsBefore);

  // D
  const [popup] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null),
    page.locator('[data-testid="map-note-file-open"]').first().click(),
  ]);
  await pacedWait(page, 800);
  const sign = seen.filter((s) => s.kind === "sign").pop();
  ok("D · Open asks for a short-lived link to that file", !!sign && decodeURIComponent(sign.url).includes(seededFile.key), sign ? decodeURIComponent(sign.url).split("/sign/")[1] : "none");
  const popupUrl = popup ? popup.url() : "";
  ok("D · and a new tab is pointed at it", /stubproj\.supabase\.co\/storage\/v1\/object\/sign\//.test(popupUrl), popupUrl);
  if (popup) await popup.close();

  // E
  await page.locator('[data-testid="map-note-file-menu"]').first().click(); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-remove"]').click(); await pacedWait(page, 200);
  ok("E · Remove asks once, on the row's own line", await page.locator('[data-testid="map-note-file-confirm"]').count() === 1);
  await page.locator('[data-testid="map-note-file-remove-confirm"]').click(); await pacedWait(page, 200);
  ok("E · the file leaves the list and an Undo appears", (await fileRows(page)).length === 1 && await page.locator('[data-testid="map-note-file-undo"]').count() === 1);
  await page.locator('[data-testid="map-note-file-undo"]').click(); await pacedWait(page, 200);
  const afterUndo = await fileRows(page);
  ok("E · Undo puts it back in its place", afterUndo.length === 2 && /Falcon concept/.test(afterUndo[0]), JSON.stringify(afterUndo));
  await page.locator('[data-testid="map-note-file-menu"]').first().click(); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-remove"]').click(); await pacedWait(page, 200);
  await page.locator('[data-testid="map-note-file-remove-confirm"]').click(); await pacedWait(page, 200);
  const releasesBefore = seen.filter((s) => s.kind === "release").length;
  ok("E · nothing is released before Save", releasesBefore === 0);
  await page.click('[data-testid="map-note-save"]'); await pacedWait(page, 900);
  const patch = seen.filter((s) => s.kind === "update").pop();
  const names = (patch?.body?.files || []).map((f) => f.name);
  ok("E · Save writes the list without the removed file, with the new one", names.length === 1 && names[0] === "Lakeside frontage.pdf", JSON.stringify(names));
  ok("E · a previously saved file's bytes are kept, not destroyed (soft delete)", seen.filter((s) => s.kind === "release").length === 0);

  // A again — reopen shows the saved list
  const tip2 = await openSeeded(page);
  ok("A · reopened, the tooltip and list follow the save", /· 1 file/.test(tip2 || "") && /Lakeside frontage/.test((await fileRows(page))[0] || ""), tip2);
  await page.getByRole("button", { name: "Cancel" }).click(); await pacedWait(page, 400);

  // F
  await startNewNote(page);
  ok("F · a new note card opened", await page.locator('[data-testid="map-note-editor"]').count() === 1);
  await page.setInputFiles('[data-testid="map-note-file-input"]', [pdf("draft only.pdf")]);
  await pacedWait(page, 900);
  const inserts0 = seen.filter((s) => s.kind === "insert").length;
  const rel0 = seen.filter((s) => s.kind === "release").length;
  await page.getByRole("button", { name: "Cancel" }).click(); await pacedWait(page, 900);
  const relF = seen.filter((s) => s.kind === "release").slice(rel0);
  ok("F · Cancel writes no note", seen.filter((s) => s.kind === "insert").length === inserts0);
  ok("F · and releases the upload it never saved", relF.length === 1 && /draft only\.pdf/.test(JSON.stringify(relF[0].body)), JSON.stringify(relF[0]?.body));

  // G + H
  await page.keyboard.press("Escape"); await pacedWait(page, 300);
  await startNewNote(page);
  const windowDrops = await page.evaluate(() => { window.__drops = 0; window.addEventListener("drop", () => { window.__drops += 1; }); return 0; });
  await page.evaluate(() => {
    const card = document.querySelector('[data-testid="map-note-editor"]');
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(2048)], "dropped plan.pdf", { type: "application/pdf" }));
    const r = card.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 40, clientY: r.top + 40 };
    card.dispatchEvent(new DragEvent("dragover", at));
    card.dispatchEvent(new DragEvent("drop", at));
  });
  await pacedWait(page, 1200);
  ok("H · a file dropped on the card attaches to the note", /dropped plan\.pdf/.test((await fileRows(page)).join(" ")));
  ok("H · and never reaches the map's own site-plan drop", (await page.evaluate(() => window.__drops)) === windowDrops);
  await page.setInputFiles('[data-testid="map-note-file-input"]', [pdf("changed my mind.pdf")]);
  await pacedWait(page, 900);
  await page.locator('[data-testid="map-note-file-menu"]').last().click(); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-remove"]').click(); await pacedWait(page, 200);
  await page.locator('[data-testid="map-note-file-remove-confirm"]').click(); await pacedWait(page, 200);
  const relG0 = seen.filter((s) => s.kind === "release").length;
  const saveOn = await page.evaluate(() => !document.querySelector('[data-testid="map-note-save"]').disabled);
  ok("G · a note with a file and no text can be saved", saveOn);
  await page.click('[data-testid="map-note-save"]'); await pacedWait(page, 900);
  const ins = seen.filter((s) => s.kind === "insert").pop();
  ok("G · the new row carries the file", (ins?.body?.files || []).length === 1 && ins.body.files[0].name === "dropped plan.pdf", JSON.stringify(ins?.body?.files?.map((f) => f.name)));
  const relG = seen.filter((s) => s.kind === "release").slice(relG0);
  ok("G · an upload removed before it was ever saved is released after Save", relG.length === 1 && /changed my mind\.pdf/.test(JSON.stringify(relG[0].body)), JSON.stringify(relG[0]?.body));

  // J–N — "+ Attach ▾" menu, File / Map (owner pick 2026-12-18)
  await page.evaluate(() => window.__mapFinderMap?.setView([29.79, -95.93], 15)); await pacedWait(page, 900);
  const tipB = await page.evaluate(async () => {
    const el = document.querySelector('[data-note-id="note-b"]'); if (!el) return null;
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  let tipText = "";
  if (tipB) { await page.mouse.move(tipB.x, tipB.y); await pacedWait(page, 400); tipText = await page.evaluate(() => document.querySelector(".leaflet-tooltip")?.textContent || ""); await page.mouse.click(tipB.x, tipB.y); await pacedWait(page, 800); }
  ok("J · a note with a map and a file says so on hover", /Falcon plan note · 1 map, 1 file/.test(tipText), JSON.stringify(tipText));
  ok("J · the map is listed with the file", await page.locator('[data-testid="map-note-map"]').count() === 1 && (await fileRows(page)).length === 1);
  // N — the plan is paired with its note without the Records tab: the note list alone reads the plans once,
  // and the map row knows its plan is on the map (owner 2026-12-18: "it doesnt seem to pair to the note").
  const recordsOpenN = await page.locator('[data-testid="comp-record-document"]').count();
  ok("N · with the Records tab never opened, the plans were read for the notes", seen.some((x) => x.kind === "overlay-get") && recordsOpenN === 0, `records rows ${recordsOpenN}`);
  ok("N · and the note's map row already knows its plan is on the map", (await page.getAttribute('[data-testid="map-note-map"]', "data-map-shown")) === "1");
  await page.click('[data-testid="map-note-attach"]'); await pacedWait(page, 300);
  const menuItems = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-attach-menu"] [role="menuitem"]')].map((b) => b.textContent));
  ok("J · + Attach opens a menu with File and Map", menuItems.length === 2 && /^File/.test(menuItems[0]) && /^Map/.test(menuItems[1]), JSON.stringify(menuItems));
  await page.keyboard.press("Escape"); await pacedWait(page, 200);
  const stillOpen = await page.locator('[data-testid="map-note-editor"]').count();
  if (!stillOpen) { await page.mouse.click(tipB.x, tipB.y); await pacedWait(page, 800); }

  // K — show / hide: the eye reads the plan's own visibility and writes it through the plan's one path
  await pacedWait(page, 400);
  await page.locator('[data-testid="map-note-map-open"]').click(); await pacedWait(page, 1800);
  const centre = await page.evaluate(() => { const c = window.__mapFinderMap?.getCenter(); return c ? [c.lat, c.lng] : null; });
  ok("K · clicking the map's name flies to the plan", !!centre && Math.abs(centre[0] - 29.7955) < 0.002 && Math.abs(centre[1] + 95.9205) < 0.002, JSON.stringify(centre));
  const shown1 = await page.getAttribute('[data-testid="map-note-map"]', "data-map-shown");
  ok("K · the eye shows the plan as on the map", shown1 === "1", shown1);
  const upd0 = seen.filter((x) => x.kind === "overlay-update").length;
  await page.click('[data-testid="map-note-map-eye"]'); await pacedWait(page, 1500);
  const updK = seen.filter((x) => x.kind === "overlay-update").slice(upd0);
  ok("K · the eye hides the plan through its own save", updK.some((u) => u.id === "ov-1" && u.body?.visible === false), JSON.stringify(updK.map((u) => u.body?.visible)));
  ok("K · and the row now reads hidden", (await page.getAttribute('[data-testid="map-note-map"]', "data-map-shown")) === "0");
  await page.click('[data-testid="map-note-map-eye"]'); await pacedWait(page, 1500);
  ok("K · the eye shows it again", (await page.getAttribute('[data-testid="map-note-map"]', "data-map-shown")) === "1" && overlays.find((o) => o.id === "ov-1").visible === true);

  // L — Attach map: the ordinary site-plan flow opens, centred on the note; Save waits; Cancel undoes the wait
  await page.click('[data-testid="map-note-attach"]'); await pacedWait(page, 300);
  await page.click('[data-testid="map-note-attach-map"]'); await pacedWait(page, 1500);
  const pend = await page.evaluate(() => ({
    pending: !!document.querySelector('[data-testid="map-note-map-pending"]'),
    saveDisabled: document.querySelector('[data-testid="map-note-save"]')?.disabled,
    saveText: document.querySelector('[data-testid="map-note-save"]')?.textContent,
    flow: /Choose a PDF or image/.test(document.body.innerText),
  }));
  ok("L · Map opens the site plan upload in the Records panel", pend.flow, JSON.stringify(pend));
  ok("L · the note shows the map being chosen and Save waits", pend.pending && pend.saveDisabled && /Placing map/.test(pend.saveText || ""), JSON.stringify(pend));
  await page.click('[data-testid="map-note-map-cancel"]'); await pacedWait(page, 600);
  const afterCancel = await page.evaluate(() => ({
    pending: !!document.querySelector('[data-testid="map-note-map-pending"]'),
    flow: /Choose a PDF or image/.test(document.body.innerText),
    saveDisabled: document.querySelector('[data-testid="map-note-save"]')?.disabled,
  }));
  ok("L · Cancel on the note closes the upload and frees Save", !afterCancel.pending && !afterCancel.flow && !afterCancel.saveDisabled, JSON.stringify(afterCancel));
  await page.click('[data-testid="map-note-attach"]'); await pacedWait(page, 300);
  await page.click('[data-testid="map-note-attach-map"]'); await pacedWait(page, 1200);
  await page.getByRole("button", { name: "Cancel", exact: true }).first().click().catch(() => {});
  await pacedWait(page, 600);
  const afterFlowCancel = await page.evaluate(() => ({
    pending: !!document.querySelector('[data-testid="map-note-map-pending"]'),
    flow: /Choose a PDF or image/.test(document.body.innerText),
  }));
  ok("L · cancelling in the Records panel also ends the wait on the note", !afterFlowCancel.pending && !afterFlowCancel.flow, JSON.stringify(afterFlowCancel));

  // M — the whole round trip: pick a picture, place it, and the note lists the new map; Save writes it
  if (!(await page.locator('[data-testid="map-note-editor"]').count())) { await page.mouse.click(tipB.x, tipB.y); await pacedWait(page, 800); }
  await page.click('[data-testid="map-note-attach"]'); await pacedWait(page, 300);
  await page.click('[data-testid="map-note-attach-map"]'); await pacedWait(page, 1200);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8DwnwEJMDEgARQOAEQ1AQeT8l3tAAAAAElFTkSuQmCC", "base64");
  await page.locator('input[type="file"][accept="application/pdf,image/*"]').setInputFiles({ name: "Falcon phase 2.png", mimeType: "image/png", buffer: png });
  await pacedWait(page, 1500);
  await page.getByRole("button", { name: "Place on map" }).click().catch((e) => console.log("  place:", String(e).slice(0, 120)));
  await pacedWait(page, 4000);
  const ovIns = seen.filter((x) => x.kind === "overlay-insert").pop();
  const maps = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-map"]')].map((r) => r.textContent));
  ok("M · placing it makes an ordinary site plan, centred on the note", !!ovIns && Math.abs((ovIns.body?.center_lat ?? 0) - 29.79) < 0.0005 && Math.abs((ovIns.body?.center_lon ?? 0) + 95.93) < 0.0005, JSON.stringify(ovIns && { lat: ovIns.body?.center_lat, lon: ovIns.body?.center_lon }));
  ok("M · and the note lists the new map", maps.length === 2 && maps.some((t) => /Falcon phase 2/.test(t)), JSON.stringify(maps));
  // R — Rename (owner 2026-12-18: "let me rename the file from the note … on right click, I should also be able to rename")
  const nameOfFile = async () => (await page.locator('[data-testid="map-note-file-open"]').first().textContent()) || "";
  const fileWas = await nameOfFile();
  await page.locator('[data-testid="map-note-file"] [data-testid="map-note-file-menu"]').first().click(); await pacedWait(page, 300);
  const fileMenu = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-file-menu-panel"] [role="menuitem"]')].map((b) => b.textContent));
  ok("R · a file's ⋯ menu has Rename next to Remove", JSON.stringify(fileMenu) === JSON.stringify(["Open", "Download", "Rename", "Remove"]), JSON.stringify(fileMenu));
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  const sel = await page.evaluate(() => { const i = document.querySelector('[data-testid="map-note-file-rename-input"]'); return i && document.activeElement === i ? i.value.slice(i.selectionStart, i.selectionEnd) : null; });
  ok("R · the name opens for typing with the part before the extension selected", sel === fileWas.replace(/\.[^.]+$/, ""), JSON.stringify(sel));
  await page.keyboard.type("Falcon survey"); await page.keyboard.press("Enter"); await pacedWait(page, 300);
  ok("R · Enter keeps the new name, with the file's own extension", (await nameOfFile()) === fileWas.replace(/^.*(\.[^.]+)$/, "Falcon survey$1"), await nameOfFile());
  ok("R · and the note card is still open", await page.locator('[data-testid="map-note-editor"]').count() === 1);
  await page.locator('[data-testid="map-note-file-rename-undo"]').click(); await pacedWait(page, 300);
  ok("R · Undo puts the old name back", (await nameOfFile()) === fileWas, await nameOfFile());
  await page.locator('[data-testid="map-note-file"]').first().click({ button: "right" }); await pacedWait(page, 300);
  const rcMenu = await page.locator('[data-testid="map-note-file-menu-panel"]').count();
  ok("R · right-clicking the file row opens the same menu", rcMenu === 1);
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  await page.keyboard.type("throwaway"); await page.keyboard.press("Escape"); await pacedWait(page, 300);
  ok("R · Escape abandons the typing and keeps the old name", (await nameOfFile()) === fileWas && await page.locator('[data-testid="map-note-editor"]').count() === 1, await nameOfFile());
  await page.locator('[data-testid="map-note-file"]').first().click({ button: "right" }); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  await page.keyboard.press("Control+a"); await page.keyboard.press("Delete"); await page.keyboard.press("Enter"); await pacedWait(page, 300);
  ok("R · a blank name is refused (the old name stays)", (await nameOfFile()) === fileWas, await nameOfFile());
  await page.locator('[data-testid="map-note-file"]').first().click({ button: "right" }); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  await page.keyboard.type("Falcon survey"); await page.keyboard.press("Enter"); await pacedWait(page, 300);
  const mapRow0 = page.locator('[data-testid="map-note-map"]').first();
  await mapRow0.click({ button: "right" }); await pacedWait(page, 300);
  const mapMenu = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-file-menu-panel"] [role="menuitem"]')].map((b) => b.textContent));
  ok("R · right-clicking a map row offers Rename too", mapMenu.includes("Rename") && mapMenu.includes("Remove from note"), JSON.stringify(mapMenu));
  ok("R · and the map's right-click never opens the map's own menu", await page.locator('[data-testid="map-context-menu"], .leaflet-contextmenu').count() === 0);
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  await page.keyboard.press("Control+a"); await page.keyboard.type("Falcon concept v2"); await page.keyboard.press("Tab"); await pacedWait(page, 300);
  const mapNames = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-map-open"]')].map((b) => b.textContent));
  ok("R · Tab (leaving the box) keeps a map's new name, as typed", mapNames.includes("Falcon concept v2"), JSON.stringify(mapNames));
  // the map attached in THIS session (not yet saved on the note) renames its plan too (found live 2026-12-18)
  await page.locator('[data-testid="map-note-map"]').nth(1).click({ button: "right" }); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-rename"]').click(); await pacedWait(page, 300);
  await page.keyboard.press("Control+a"); await page.keyboard.type("Falcon phase 2b"); await page.keyboard.press("Enter"); await pacedWait(page, 300);
  const ovUp0 = seen.filter((x) => x.kind === "overlay-update").length;
  const upNotes0 = seen.filter((x) => x.kind === "update").length;
  await page.click('[data-testid="map-note-save"]'); await pacedWait(page, 1200);
  const saved = seen.filter((x) => x.kind === "update").slice(upNotes0).pop();
  const savedMaps = (saved?.body?.files || []).filter((f) => f.kind === "map");
  ok("M · Save writes both maps on the note (pointers only)", savedMaps.length === 2 && savedMaps.every((f) => f.overlayId && !f.key), JSON.stringify(savedMaps));
  ok("R · Save writes the new names on the note", (saved?.body?.files || []).some((f) => /^Falcon survey\.[a-z]+$/.test(f.name)) && savedMaps.some((f) => f.name === "Falcon concept v2"), JSON.stringify((saved?.body?.files || []).map((f) => f.name)));
  ok("R · the saved file keeps its storage key (only the name changed)", (saved?.body?.files || []).some((f) => /^Falcon survey\./.test(f.name) && f.key && !/Falcon survey/.test(f.key)), JSON.stringify((saved?.body?.files || []).filter((f) => f.key).map((f) => f.key)));
  await pacedWait(page, 1500);
  const ovRenames = seen.filter((x) => x.kind === "overlay-update").slice(ovUp0).filter((x) => x.body && "doc_title" in x.body);
  ok("R · and the renamed map renames its site plan (one name)", ovRenames.some((x) => x.id === "ov-1" && x.body.doc_title === "Falcon concept v2"), JSON.stringify(ovRenames.map((x) => [x.id, x.body.doc_title])));
  ok("R · a map attached and renamed before the first Save renames its plan too", ovRenames.some((x) => /^ov-new/.test(x.id) && x.body.doc_title === "Falcon phase 2b"), JSON.stringify(ovRenames.map((x) => [x.id, x.body.doc_title])));
  // O — the plan's Adjust panel / Records row names the note it is on, and opens it. The stub has no
  // Market record for a new plan, so neither surface mounts here: the pure answer is unit-tested
  // (notesByOverlayId, test/mapNotes.test.js) and the panels are checked live (V# for B2671414 ×2).
  await pacedWait(page, 800);
  const surfaces = await page.locator('[data-testid="site-plan-adjust-panel"], [data-testid="comp-record-documents"]').count();
  if (!surfaces) console.log("  ⏭  O · no Adjust panel or Records card in the stub (no Market record) — checked live instead");
  else {
    const noteLine = await page.evaluate(() => [...document.querySelectorAll('[data-testid="comp-record-document-note"], [data-testid="site-plan-adjust-note"]')].map((e) => e.textContent));
    ok("O · the new plan's Adjust panel / Records row says which note it is on", noteLine.some((t) => /On note\s*Falcon plan note/.test(t)), JSON.stringify(noteLine));
  }
  // R — reopened, the note shows the new names
  if (await page.locator('[data-testid="map-note-editor"]').count()) { await page.locator('[data-testid="map-note-editor"]').getByRole("button", { name: "Cancel" }).click().catch(() => {}); await pacedWait(page, 400); }
  await page.evaluate(() => window.__mapFinderMap?.setView([29.79, -95.93], 15)); await pacedWait(page, 900);
  const tipR = await page.evaluate(() => { const el = document.querySelector('[data-note-id="note-b"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  // The new plan is still in move/resize mode right after placing, so its handles cover the pin: click the pin itself.
  if (tipR) { await page.locator('[data-note-id="note-b"]').dispatchEvent("click"); await pacedWait(page, 900); }
  const reopenedNames = await page.evaluate(() => [...document.querySelectorAll('[data-testid="map-note-file-open"], [data-testid="map-note-map-open"]')].map((b) => b.textContent));
  ok("R · reopening the note shows the new names", reopenedNames.some((n) => /^Falcon survey\./.test(n)) && reopenedNames.includes("Falcon concept v2"), JSON.stringify({ reopenedNames, tipR, editors: await page.locator('[data-testid="map-note-editor"]').count() }));
  await ctx.close();
}

// ── phone ─────────────────────────────────────────────────────────────────────────────────────
{
  const { ctx, page } = await openMap({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  for (let i = 0; i < 6; i++) { await page.locator('a[title="Zoom in"]').first().click().catch(() => {}); await pacedWait(page, 150); }
  await page.getByRole("button", { name: /Drop a pin/ }).click();
  await page.touchscreen.tap(195, 420); await pacedWait(page, 1500);
  await page.getByRole("button", { name: /Record info/ }).click(); await pacedWait(page, 400);
  await page.getByText("Add a note", { exact: true }).click(); await pacedWait(page, 1000);
  await page.evaluate(() => document.activeElement?.blur()); await pacedWait(page, 500);
  const geo = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="map-note-card"]')?.getBoundingClientRect();
    const rects = [...document.querySelectorAll('[data-testid="help-report-fab"], .leaflet-bottom.leaflet-left a, .leaflet-bottom.leaflet-left button')]
      .map((el) => ({ el: el.getAttribute("aria-label") || el.title || el.textContent.trim(), r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0);
    const hit = rects.filter((x) => card && !(x.r.right <= card.left || x.r.left >= card.right || x.r.bottom <= card.top || x.r.top >= card.bottom)).map((x) => x.el);
    return { hasCard: !!card, controls: rects.length, hit };
  });
  ok("I · phone: the note card opened and the corner controls were found", geo.hasCard && geo.controls >= 2, `${geo.controls} controls`);
  ok("I · phone: the card covers none of the bottom-corner controls", geo.hit.length === 0, JSON.stringify(geo.hit));
  // R · phone: no right-click on a touch screen, so the ⋯ menu's Rename must work by tap
  await page.setInputFiles('[data-testid="map-note-file-input"]', [pdf("phone scan.pdf")]); await pacedWait(page, 800);
  await page.locator('[data-testid="map-note-file"] [data-testid="map-note-file-menu"]').first().tap(); await pacedWait(page, 300);
  await page.locator('[data-testid="map-note-file-rename"]').tap(); await pacedWait(page, 300);
  const phoneInput = page.locator('[data-testid="map-note-file-rename-input"]');
  const inView = await phoneInput.evaluate((i) => { const r = i.getBoundingClientRect(); return r.width > 40 && r.left >= 0 && r.right <= innerWidth; }).catch(() => false);
  ok("R · phone: ⋯ → Rename opens the name box inside the screen", inView);
  await phoneInput.fill("Phone renamed"); await page.keyboard.press("Enter"); await pacedWait(page, 300);
  const phoneName = (await page.locator('[data-testid="map-note-file-open"]').first().textContent()) || "";
  ok("R · phone: the new name is kept with its extension", phoneName === "Phone renamed.pdf", phoneName);
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
