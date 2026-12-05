/* A message that clears itself after `ms` — for the Food map's locate-me notices (blocked, no GPS, timeout).
 * Lives outside FoodMap.jsx because that file is guarded against any setTimeout (B651872: no timers near tiles). */
import { useCallback, useEffect, useRef, useState } from "react";

export function useTransientMessage(ms = 6000) {
  const [msg, setMsg] = useState(null);
  const timer = useRef(null);
  const show = useCallback((m) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setMsg(null); timer.current = null; }, ms);
  }, [ms]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [msg, show];
}
