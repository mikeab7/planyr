/* popup.jsx — the two ways a right-click menu's pieces get on screen: the menu itself (useCursorMenu, opened at the
 * pointer) and whatever opens FROM it (Flyout). Both measure the real box and place it with menuFit.js. Every piece
 * carries data-sched-menu, so a menu's click-away / scroll-away handling can tell "inside my own family" from "outside"
 * even though a Flyout is its own portal (a scrolling menu would otherwise clip it). */
import { placeContextMenu } from "../../../../shared/ui/contextMenuPlacement.js";
import { naturalSize, useAnchoredPopover } from "../common.jsx";
import { EDGE } from "./menuFit.js";

const { useState, useRef, useEffect, useLayoutEffect } = React;

export const inSchedMenu = t => !!(t && t.closest && t.closest("[data-sched-menu]"));

/** Fixed box for a menu opened at a click point. Hidden for the one pre-paint pass in which it is measured. */
export function useCursorMenu(ref, x, y) {
  const [box, setBox] = useState(null);
  const [, remeasure] = useState(0);
  useEffect(() => {
    const again = () => remeasure(n => n + 1);
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, []);
  // No dependency list on purpose: the menu's rows can change while it is open; an unchanged box sets no state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const { w, h } = naturalSize(ref.current);
    const p = placeContextMenu({ cursorX: x, cursorY: y, menuW: w, menuH: h, viewportW: window.innerWidth, viewportH: window.innerHeight, margin: EDGE, gap: 0 });
    const next = { left: p.left, top: p.top, maxHeight: h > p.maxHeight ? p.maxHeight : undefined };
    setBox(b => (b && b.left === next.left && b.top === next.top && b.maxHeight === next.maxHeight ? b : next));
  });
  return menuBoxStyle(box);
}

export const menuBoxStyle = box => ({position:"fixed", left:box ? box.left : 0, top:box ? box.top : 0, visibility:box ? "visible" : "hidden",
  ...(box && box.maxHeight != null ? {maxHeight:box.maxHeight, overflowY:"auto", overscrollBehavior:"contain", boxSizing:"border-box"} : {})});

/** A submenu ("beside" its row) or a small dropdown ("below" its button). `popRef` is optional. */
export function Flyout({anchorRef, side = "below", cap, onGone, popRef, style, children}) {
  const own = useRef(null);
  const ref = popRef || own;
  const pos = useAnchoredPopover(true, anchorRef, r => ({top:r.bottom + 4, left:r.left}), onGone, {ref, side, cap});
  return ReactDOM.createPortal(
    <div ref={ref} data-sched-menu="flyout" onMouseDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()}
      style={{background:"var(--bg)", border:"1px solid var(--bd2)", borderRadius:6, boxShadow:"0 8px 24px rgba(0,0,0,0.18)",
        fontFamily:"'Inter',system-ui,sans-serif", zIndex:10002, ...style, ...menuBoxStyle(pos)}}>
      {children}
    </div>,
    document.body
  );
}
