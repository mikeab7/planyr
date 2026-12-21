/* Map credits, compact. Leaflet joins EVERY layer's credit into one always-open line, and a county GIS
 * source's own copyright text can be a paragraph (the 2026-12-16 wall of ten lines over the map). This
 * keeps every credit (licences require them) but shows ONE short line, with the full list one tap away.
 *   - the first credit (the basemap's, always added first) stays visible in a single clipped line
 *   - "ⓘ Sources" opens the full, de-duplicated, sanitized list; it scrolls and never covers the map
 * `sanitizeCredit` is pure and unit-tested. */

/** A comma-separated credit with keyboard-mash chunks removed ("vcbcvbxcvbxcbxcvbxcvb"), whitespace
 * collapsed. A chunk is junk when it is one long unbroken run of letters (no space, digit, "@", "." or "/"). */
export function sanitizeCredit(html) {
  if (typeof html !== "string") return "";
  const text = html.replace(/\s+/g, " ").trim();
  if (!text) return "";
  // keep markup (links) untouched: junk can only be judged on plain text chunks
  if (/<[a-z][\s\S]*>/i.test(text)) return text;
  const kept = text.split(/,\s*/).filter((chunk) => {
    const c = chunk.trim();
    return c && !(c.length > 14 && /^[A-Za-z]+$/.test(c));
  });
  return kept.join(", ");
}

/** Entries (the keys of Leaflet's attribution table that are still counted) → sanitized, unique, in order. */
export function compactEntries(table) {
  const seen = new Set(), out = [];
  for (const k of Object.keys(table || {})) {
    if (!table[k]) continue;
    const s = sanitizeCredit(k);
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

/** Replace the render of `map.attributionControl` (Leaflet's `L.Control.Attribution`). Safe to call once per map. */
export function installCompactAttribution(map) {
  const ctl = map && map.attributionControl;
  if (!ctl || ctl._planyrCompact) return;
  ctl._planyrCompact = true;
  let open = false;
  ctl._update = function () {
    const el = this._container;
    if (!this._map || !el) return;
    const entries = compactEntries(this._attributions);
    el.textContent = "";
    el.classList.add("planyr-attr");
    el.classList.toggle("planyr-attr-open", open && entries.length > 1);
    const line = document.createElement("span");
    line.className = "planyr-attr-line";
    if (entries[0]) line.innerHTML = entries[0]; // Leaflet's own contract: a credit may carry a link
    el.appendChild(line);
    if (entries.length > 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "planyr-attr-btn";
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.title = "Data sources";
      btn.textContent = `ⓘ Sources (${entries.length - 1})`;
      btn.addEventListener("click", (e) => { e.stopPropagation(); open = !open; this._update(); });
      el.appendChild(btn);
      if (open) {
        const list = document.createElement("div");
        list.className = "planyr-attr-list";
        list.setAttribute("role", "list");
        entries.slice(1).forEach((s) => { const p = document.createElement("div"); p.setAttribute("role", "listitem"); p.innerHTML = s; list.appendChild(p); });
        el.appendChild(list);
      }
    } else open = false;
  };
  ctl._update();
}
