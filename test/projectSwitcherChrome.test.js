/* NEW-1 / NEW-2 / NEW-3 — the project switcher dropdown: no duplicate controls, one rename entry
 * point that is actually reachable, and real icons.
 *
 * Owner report (2026-08-11): "I don't know that I need an all projects map button because I have
 * that right to the top left right there. And I don't need a rename Clay & Porter right there… there
 * already is the option for the three dots, so I don't need a second option there. And then let's
 * improve the emojis for the rename and delete buttons. They just look kinda like shit."
 *
 * ⛔ THE ONE GUARD THAT IS NOT COSMETIC is the kebab's reachability (NEW-2). Removing the crumb-level
 * rename is only safe BECAUSE the per-row kebab stopped being hover-gated: it used to render solely
 * while `hoverRow === p.id`, so on a touch device there was no rename or delete at all, and for a
 * keyboard user the button was not in the DOM to tab to. Deleting one of two entry points must never
 * leave zero — that is what the removed block's own comment warned about ("invisible, and dead on
 * touch"), and it is why this file asserts presence, not absence, for that control.
 */
import { describe, it, expect } from "vitest";
import { deleteConfirmModel } from "../src/shared/ui/projectMenuModel.js";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Comments quote the removed markup verbatim (so the next reader knows what NOT to re-add), which
// would satisfy or trip every grep below. Strip them: guards read CODE ONLY.
const code = (p) => readFileSync(resolve(here, p), "utf8")
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const crumb = code("../src/shared/ui/ProjectBreadcrumb.jsx");

describe("NEW-1 — the duplicate 'All projects' row is gone from the dropdown", () => {
  it("no dropdown row renders an 'All projects (…)' label", () => {
    expect(crumb).not.toMatch(/All projects \(/);
  });

  it("goDashboard now has exactly ONE caller: the always-visible Dashboard crumb", () => {
    // The row and the crumb called the same handler, inches apart. One call site == one control.
    expect((crumb.match(/onClick=\{goDashboard\}/g) || []).length).toBe(1);
  });

  it("⛔ the 'current' signal the removed row carried is NOT lost — the crumb still carries it", () => {
    // NEW-1 asked this explicitly: if the row conveyed something the crumb doesn't, move the signal
    // rather than lose it. It doesn't — the crumb already answers in the a11y tree AND in colour.
    expect(crumb).toMatch(/aria-current=\{onDash \? "page" : undefined\}/);
    expect(crumb).toMatch(/color: onDash \? INK : MUTED/);
  });
});

describe("NEW-2 — one rename entry point, and it is reachable without a mouse", () => {
  it("the crumb-level 'Rename “…”' row and its test hook are gone", () => {
    expect(crumb).not.toContain("project-rename-current");
    expect(crumb).not.toMatch(/Rename “/);
  });

  it("the per-row kebab still exists, and Rename/Delete still live in its menu", () => {
    expect(crumb).toMatch(/data-testid=\{`project-kebab-\$\{p\.id\}`\}/);
    // The menu itself is the ONE shared ProjectMenu.jsx (owner 2026-12-14) — both rows live there.
    const menu = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/shared/ui/ProjectMenu.jsx"), "utf8");
    expect(menu).toContain('data-testid="project-rename"');
    expect(menu).toContain('data-testid="project-delete"');
    expect(crumb).toMatch(/<ProjectMenu\b/);
  });

  it("⛔ MUTATION CHECK: the kebab is NOT gated on hover — `canManage && active ?` is gone", () => {
    // The exact pre-fix gate. With it, touch and keyboard users had no rename at all, which is why
    // the crumb-level duplicate could not simply be deleted.
    expect(crumb).not.toMatch(/canManage\s*&&\s*active\s*\?/);
    expect(crumb).toMatch(/\{canManage\s*&&\s*\(/);
  });

  it("hover only changes the kebab's COLOUR — presentation is never the hit-test gate", () => {
    // Restyle (NEW-1): the kebab is a constant-colour button; the row's hover wash is CSS (.psw-row:hover).
    expect(crumb).toMatch(/const KEBAB_BTN = \{[^}]*color: "var\(--text-secondary\)"/);
    expect(crumb).not.toMatch(/canManage\s*&&\s*active\s*\?/);
  });

  it("the row's timestamp / 'current' marker is no longer swapped out BY the kebab", () => {
    // Both render now, side by side; hovering a row used to hide when it was last edited.
    // Restyle (NEW-1): the time reads off the one shared `lastOpenedAt` field, in its own slot.
    expect(crumb).toMatch(/relTimeShort\(lastOpenedAt\(p, opened\)\)/);
    expect(crumb).toMatch(/cur \? "Current"/);
  });

  it("`editingWhere` is removed, since one id no longer addresses two editors", () => {
    expect(crumb).not.toMatch(/editingWhere/);
    expect(crumb).not.toMatch(/setEditingWhere/);
    expect(crumb).toMatch(/const startRename = \(p\) =>/);   // the `where` parameter is gone too
    expect(crumb).toMatch(/const editing = editingId === p\.id;/);
  });

  it("RenameInput SURVIVES — the per-row rename still uses it", () => {
    expect(crumb).toMatch(/function RenameInput\(/);
    expect(crumb).toMatch(/<RenameInput/);
  });
});

describe("NEW-3 — real SVG icons, inheriting their row's colour", () => {
  it("the pencil and wastebasket glyphs are gone from the manage menu", () => {
    expect(crumb).not.toContain("✎");      // ✎  a TEXT glyph in the UI font
    expect(crumb).not.toContain("\u{1F5D1}");   // 🗑  a COLOUR emoji from the OS font
  });

  it("both are drawn components in this file's existing stroke idiom", () => {
    for (const name of ["KebabIcon", "CalendarIcon", "WarnIcon"]) {
      expect(crumb).toMatch(new RegExp(`const ${name} = \\(\\{ size`));
      expect(crumb).toContain(`<${name} `.trim().replace(" ", "")); // used, not just defined
    }
    // The whole point: colour comes from the row, so Delete's icon is red because its row is red.
    const icons = crumb.split("const crumbBtn")[0];
    expect((icons.match(/stroke="currentColor"/g) || []).length).toBeGreaterThanOrEqual(5);
  });

  it("Delete's row is still the danger token, so its icon inherits that red", () => {
    const menu = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/shared/ui/ProjectMenu.jsx"), "utf8");
    expect(menu).toMatch(/rowStyle\(\{ color: "var\(--danger-text\)" \}\)/);
  });

  it("the ⋯ text ellipsis and the 📅 / ⚠ emoji are gone from this file too", () => {
    expect(crumb).not.toContain("⋯");      // ⋯
    expect(crumb).not.toContain("\u{1F4C5}");   // 📅
    expect(crumb).not.toContain("⚠");      // ⚠
  });

  it("the crumb's own ▾ caret is DELIBERATELY left as a text glyph", () => {
    // Owner's own call: "a disclosure triangle as a text glyph is defensible". It is monochrome
    // text on every platform and inherits colour already, so it is not the reported defect.
    // (The bin's ▾/▸ toggle triangle went with the footer restyle — the footer link now uses a drawn
    // RestoreIcon and swaps the list for the bin view instead of expanding inline.)
    expect(crumb).toMatch(/opacity: 0\.6, fontSize: 11, flex: "none" \}\}>▾</);
  });
});

describe("B1303825 — the delete confirmation always names its target, never a blank 'Delete ?'", () => {
  it("the confirm text falls back to a real word if the project's name is ever falsy", () => {
    // The wording moved into the pure model (delete box "B", 2026-12-21); the fallback is asserted on its output.
    const menu = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/shared/ui/ProjectMenu.jsx"), "utf8");
    expect(menu).toMatch(/deleteConfirmModel\(\{ name: project\.name/);
    for (const census of [null, { state: "ready", noteCount: 2, pageCount: 2 }]) {
      const m = deleteConfirmModel({ name: "", census });
      expect(m.intro).toContain("“this project”");
    }
  });
});

describe("NEW-3 (sweep) — the 📍 emoji is gone from every Site Planner control that used it", () => {
  // ParcelRecordPanel dropped OFF this list (B1239329): its one PinIcon consumer was
  // PlacementControls' "Move to a different spot…" button, removed with the whole Placement
  // section. The file carries no 📍/PinIcon reference of its own any more — nothing to sweep.
  const files = ["LayerPanel", "JurisdictionBadge", "ParcelInfoCard"];
  for (const f of files) {
    it(`${f}.jsx uses PinIcon instead of the emoji`, () => {
      const src = code(`../src/workspaces/site-planner/components/${f}.jsx`);
      expect(src).not.toContain("\u{1F4CD}");
      expect(src).toMatch(/PinIcon/);
      expect(src).toMatch(/from "\.\/icons\.jsx"/);
    });
  }

  it("ParcelInfoCard's ONE status slot no longer mixes an emoji with two text glyphs", () => {
    const src = code("../src/workspaces/site-planner/components/ParcelInfoCard.jsx");
    expect(src).toMatch(/<PinIcon size=\{13\} \/>/);
    expect(src).toMatch(/<EmptyCircleIcon size=\{13\} \/>/);
    expect(src).toMatch(/<WarnTriangleIcon size=\{13\} \/>/);
  });

  it("the icon module stays ROUTE-LOCAL — moving it to shared/ui would charge every route", () => {
    const icons = readFileSync(resolve(here, "../src/workspaces/site-planner/components/icons.jsx"), "utf8");
    expect(icons).toMatch(/Do not move this to `shared\/ui\/`/);
    expect(icons).not.toMatch(/^import /m);   // dependency-free, so it cannot drag a chunk with it
  });
});

/* NEW-1 (B2147200-class follow-up to B2124304) — the dropdown never dims the page. #2040 added a
 * full-viewport scrim; the owner does not want it. Outside-click dismissal is AnchoredMenu's own
 * document mousedown listener (B1106256), exactly as before #2040. */
describe("project switcher — no full-page scrim", () => {
  const menu = code("../src/shared/ui/AnchoredMenu.jsx");
  it("renders no scrim / portal overlay", () => {
    expect(crumb).not.toMatch(/project-scrim|SCRIM_STYLE|createPortal/);
    expect(crumb).not.toMatch(/position:\s*"fixed",\s*inset:\s*0/);
  });
  it("outside click and Escape still close via AnchoredMenu", () => {
    expect(menu).toMatch(/addEventListener\("mousedown", onDown, true\)/);
    expect(menu).toMatch(/e\.key === "Escape"/);
  });
});

/* Owner pick "A" (2026-12-29, constraint #89): "it shouldn't be so much vertically … not an efficient use of space". */
describe("project switcher — one flat list, the company is a one-line row", () => {
  it("no gray gutter and no separate raised cards", () => {
    expect(crumb).not.toMatch(/\bCARD\b/);
    expect(crumb).toMatch(/const switcherPanel = \{[^}]*background: "var\(--surface-raised\)"/);
  });
  it("the company row takes the SAME height as a project row, tight for a mouse and unchanged on touch", () => {
    expect(crumb).toMatch(/const ROW_H = \(\) => \(isCoarsePointer\(\) \? 38 : 32\)/);
    expect((crumb.match(/height: ROW_H\(\)/g) || []).length).toBe(2);
    expect(crumb).not.toMatch(/minHeight: 52/);
  });
  it("New project and Recently deleted share the one footer line", () => {
    const footer = crumb.slice(crumb.indexOf('testId="project-footer"'), crumb.indexOf("</MenuFooter>"));
    expect(footer).toMatch(/justifyContent: "space-between"/);
    expect(footer).not.toMatch(/flexDirection: "column"/);
    expect(footer).toContain('data-testid="project-new"');
    expect(footer).toContain('data-testid="project-bin-toggle"');
  });
});
