/* NEW-2 — the right-click "Share with team" control didn't say what it shares.
 *
 * Owner's words: it is "not really clear that it's sharing anything." Before this, the menu named
 * WHO a project would be shared with (the team) but never WHAT (site plans only — Notes, Library,
 * Review and Schedule have no team column and are never touched, per B326416), and a clean
 * share/unshare closed the menu and said nothing else — the only evidence was the project row
 * eventually relabelling itself on the next render, with no visible link back to the click.
 *
 * The "shared state at a glance in the project list" half already existed (`siteRow`'s
 * `ShareGlyph` + "Shared with {team}" line, always rendered, never gated on hover/selection) —
 * this guards the two genuinely new halves: the scope statement shown before the click, and the
 * confirmation shown after a clean success.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { shareToast, SHARE_TOAST_KEY } from "../src/workspaces/site-planner/lib/shareResultText.js";

const here = dirname(fileURLToPath(import.meta.url));
const finder = readFileSync(resolve(here, "../src/workspaces/site-planner/MapFinder.jsx"), "utf8");

describe("NEW-2 · the share menu states scope, confirms outcome, and stays honest", () => {
  it("names WHAT is shared, before the team buttons, inside the share section", () => {
    // 2026-12-14: the share block is drawn by the ONE shared ProjectMenu.jsx.
    const menuSrc = readFileSync(resolve(here, "../src/shared/ui/ProjectMenu.jsx"), "utf8");
    const shareSection = menuSrc.slice(menuSrc.indexOf('{r.shared ? "Sharing" : "Share with team"}'), menuSrc.indexOf('case "team":'));
    expect(shareSection).toMatch(/site plans/i);
    // Truthful about scope (B326416): never claims the whole project, notes, library, review or
    // schedule move — those have no team column and are never touched.
    expect(shareSection).toMatch(/Notes, Library, Review and Schedule stay private/);
  });

  it("confirms a clean share with a visible after-state naming the team", () => {
    const words = readFileSync(resolve(here, "../src/workspaces/site-planner/lib/shareResultText.js"), "utf8");
    expect(finder).toMatch(/appToast\.show\(m\.shareToast\(r\)\)/);
    expect(words).toMatch(/Shared .*site plans with \$\{teamName\}/);
  });

  it("confirms a clean unshare too, not just a share", () => {
    expect(readFileSync(resolve(here, "../src/workspaces/site-planner/lib/shareResultText.js"), "utf8")).toMatch(/is private again/);
  });

  it("never shows a stale error alongside a fresh confirmation, or vice versa (one toast slot)", () => {
    // B2671385 — both doors raise ONE app toast keyed by SHARE_TOAST_KEY: a new outcome replaces the last in place.
    const t1 = shareToast({ kind: "notice", text: "ok" });
    const t2 = shareToast({ kind: "error", text: "bad" });
    expect(t1.dedupeKey).toBe(SHARE_TOAST_KEY);
    expect(t2.dedupeKey).toBe(SHARE_TOAST_KEY);
    expect(t2.kind).toBe("error");
    expect(t1.kind).toBe("notice");
  });

  it("the confirmation toast auto-dismisses (never sticks around forever); errors stay up longer", () => {
    expect(shareToast({ kind: "notice", text: "ok" }).ttlMs).toBeGreaterThan(0);
    expect(shareToast({ kind: "error", text: "x" }).ttlMs).toBeGreaterThan(shareToast({ kind: "notice", text: "ok" }).ttlMs);
  });

  it("B2671385 — BOTH doors confirm a share through the same app toast, never a banner or card of their own", () => {
    const crumb = readFileSync(resolve(here, "../src/shared/ui/ProjectBreadcrumb.jsx"), "utf8");
    expect(crumb).toMatch(/appToast\.show\(m\.shareToast\(r\)\)/);
    expect(finder).not.toMatch(/shareNotice/);
    expect(shareToast(null)).toMatchObject({ kind: "error" });
  });
});
