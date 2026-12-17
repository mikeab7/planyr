/* cssVarResolve — B2671412 (owner report 2026-12-16: "when we print a 4-lane road with a boulevard dividing it, the boulevard
 * doesn't show up").
 *
 * THE DEFECT. A few canvas colours are theme TOKENS written straight into SVG presentation attributes — a road cross-section's
 * band fills (`BAND_FILL_TOKEN`: the median, parkway, sidewalk, ditch… are `fill="var(--success-text)"` and friends). On screen
 * the live document defines those custom properties, so they paint. The exported sheet is the SAME SVG cloned and taken out of
 * the page: the flattened PDF and the PNG rasterise it as a stand-alone image (no stylesheet, so `var(--…)` resolves to
 * nothing), and the editable PDF's annotation writer reads the attribute as a colour string (`parseColor` knows hex / rgb /
 * names, so a `var(…)` reads as "no fill"). Either way the median simply vanished from every print while the screen showed it.
 *
 * THE FIX. Before the clone leaves the page, every `var(--name[, fallback])` in a colour attribute (and in an inline `style`)
 * is replaced by the value the LIVE document computes for it — the very colour the screen is painting (PDF-PARITY). One pass,
 * at the one place the export clone is built, so every printed object that carries a token is fixed at once, not just roads.
 * A token the document does not define keeps its own fallback when it has one; with neither, the attribute is left as it was
 * and reported, never silently guessed (LOUD-FAILURE: the caller warns).
 *
 * Pure: `lookup(name)` is injected (the browser passes getComputedStyle of <html>), so this is unit-tested without a DOM. */

export const COLOR_ATTRS = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];

const VAR_RE = /var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/;

/** Resolve every `var(--x[, fb])` in one CSS value. → { value, unresolved: [names] }. Nested vars (a fallback that is itself a
 *  var, or a token whose value is a var) resolve too, bounded so a cycle can never spin. */
export function resolveVarsInValue(value, lookup) {
  const unresolved = [];
  if (typeof value !== "string" || value.indexOf("var(") < 0) return { value, unresolved };
  let out = value;
  for (let guard = 0; guard < 16; guard++) {
    const m = VAR_RE.exec(out);
    if (!m) break;
    const name = m[1];
    const fb = m[2] != null ? m[2].trim() : null;
    const got = lookup(name);
    const v = typeof got === "string" ? got.trim() : "";
    let rep;
    if (v) rep = v;
    else if (fb) rep = fb;
    else { unresolved.push(name); return { value, unresolved }; }
    out = out.slice(0, m.index) + rep + out.slice(m.index + m[0].length);
  }
  if (out.indexOf("var(") >= 0) { unresolved.push(out); return { value, unresolved }; }
  return { value: out, unresolved };
}

/** Walk an element tree (anything with getAttribute/setAttribute/children — a DOM node or a test double) and inline every
 *  colour token. → { changed, unresolved: [names] }. */
export function resolveCssVarsInTree(root, lookup) {
  let changed = 0;
  const unresolved = new Set();
  const visit = (node) => {
    if (!node || typeof node.getAttribute !== "function") return;
    for (const attr of COLOR_ATTRS) {
      const raw = node.getAttribute(attr);
      if (!raw || raw.indexOf("var(") < 0) continue;
      const r = resolveVarsInValue(raw, lookup);
      r.unresolved.forEach((n) => unresolved.add(n));
      if (r.value !== raw) { node.setAttribute(attr, r.value); changed++; }
    }
    const style = node.getAttribute("style");
    if (style && style.indexOf("var(") >= 0) {
      const r = resolveVarsInValue(style, lookup);
      r.unresolved.forEach((n) => unresolved.add(n));
      if (r.value !== style) { node.setAttribute("style", r.value); changed++; }
    }
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) visit(kids[i]);
  };
  visit(root);
  return { changed, unresolved: [...unresolved] };
}

/** The browser lookup: what the live document computes for a custom property (the theme that is on screen right now). */
export function documentVarLookup(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || !doc.documentElement || typeof getComputedStyle !== "function") return () => "";
  const cs = getComputedStyle(doc.documentElement);
  return (name) => cs.getPropertyValue(name);
}
