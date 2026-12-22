// printMemo.js — "remember the last PDF box" (owner 2026-12-22): the print frame the person last DOWNLOADED, with the sheet
// choices that go with it, is remembered PER PLAN and offered as the starting box next time. Pure: no DOM, no React.
// Stored as `settings.printMemo` (plan header settings: cloud-synced, merged per key, not an undo step).
const num = (v) => typeof v === "number" && Number.isFinite(v);

// What gets remembered: the PICKED frame (an explicit scale re-derives its own size from it), paper, orientation, scale, fit-page.
export function buildPrintMemo({ frame, paper, orient, scale, fitToFramePage }) {
  if (!frame || !num(frame.cx) || !num(frame.cy) || !(frame.wFt > 0) || !(frame.hFt > 0)) return null;
  return {
    frame: { cx: frame.cx, cy: frame.cy, wFt: frame.wFt, hFt: frame.hFt },
    paper: typeof paper === "string" ? paper : "letter",
    orient: orient === "portrait" ? "portrait" : "landscape",
    scale: num(scale) && scale > 0 ? scale : null,
    fitToFramePage: !!fitToFramePage && !(num(scale) && scale > 0),
  };
}

// Is the remembered box usable on this plan? It must be well-formed AND still overlap the plan's extent ({cx,cy,w,h}, feet);
// otherwise (plan moved/changed, a duplicate placed elsewhere) the caller falls back to the automatic fit.
export function usablePrintMemo(memo, extent) {
  if (!memo || !memo.frame || !extent) return null;
  const f = memo.frame;
  if (![f.cx, f.cy].every(num) || !(f.wFt > 0) || !(f.hFt > 0)) return null;
  const ox = Math.min(f.cx + f.wFt / 2, extent.cx + extent.w / 2) - Math.max(f.cx - f.wFt / 2, extent.cx - extent.w / 2);
  const oy = Math.min(f.cy + f.hFt / 2, extent.cy + extent.h / 2) - Math.max(f.cy - f.hFt / 2, extent.cy - extent.h / 2);
  if (!(ox > 0) || !(oy > 0)) return null;
  return memo;
}
