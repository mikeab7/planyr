/* strayLabelProbe.js — a self-capturing recorder for the owner's "Building B / 245,574,000 sq ft" box that flashes in
 * the Map's bottom-left corner while zooming (2026-12-16, not reproducible by a session). STANDING RULE #2: an owner-reported
 * symptom is instrumented until it captures itself. For ~2 s after every zoom starts it watches for ANY element that appears
 * carrying building-ish area text, and reports what it is (class chain, test ids, position) through the existing
 * client_errors telemetry as `map-stray-label`. Read-only; never throws into the app; one report per distinct text per tab. */
import { reportClientEvent } from "../../../shared/telemetry/clientErrors.js";

export const STRAY_TEXT_RE = /\bBuilding\s+[A-Za-z0-9]{1,3}\b|\b\d{1,3}(,\d{3}){1,}\s*(sq\.?\s*ft|sf)\b/i;
export const WATCH_MS = 2000;
export function looksStray(text) { return typeof text === "string" && text.length > 0 && text.length < 400 && STRAY_TEXT_RE.test(text); }

const chain = (el) => {
  const out = [];
  for (let n = el, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) {
    const c = String((n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className) || "").slice(0, 40);
    out.push(`${n.tagName.toLowerCase()}${n.dataset && n.dataset.testid ? `[${n.dataset.testid}]` : ""}${c ? `.${c.split(" ")[0]}` : ""}`);
  }
  return out.join(" < ");
};

const seen = new Set();
export function watchForStrayLabels(root = typeof document !== "undefined" ? document.body : null, ms = WATCH_MS) {
  if (!root || typeof MutationObserver === "undefined") return () => {};
  let mo = null, t = null;
  try {
    mo = new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) {
        if (!n || n.nodeType !== 1) continue;
        const text = (n.textContent || "").trim();
        if (!looksStray(text) || seen.has(text)) continue;
        seen.add(text);
        const r = n.getBoundingClientRect();
        reportClientEvent("map-stray-label", text.slice(0, 120), { chain: chain(n), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vw: window.innerWidth, vh: window.innerHeight, hash: typeof location !== "undefined" ? location.hash.slice(0, 40) : "" });
      }
    });
    mo.observe(root, { childList: true, subtree: true });
    t = setTimeout(() => { try { mo.disconnect(); } catch { /* gone */ } }, ms);
  } catch { return () => {}; }
  return () => { clearTimeout(t); try { mo && mo.disconnect(); } catch { /* gone */ } };
}
