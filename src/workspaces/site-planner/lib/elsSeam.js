/* AUDIT BATCH G2 — THE ONE SEAM every element write goes through (named, so it has a home and a unit test).
 *
 * `SitePlanner.jsx`'s `setEls` hands its updater here: the update is applied, then a road connected to a parking field / truck court
 * FOLLOWS it (`followDrives`, owner constraint #48), then drive-in ramps are re-seated on their wall (`reseatRamps`) and re-fitted
 * (`refitRamps`). `gestureBase` is the elements as the current gesture BEGAN (`drag.current.followBase`), so the let-go threshold is
 * measured over the whole drag; outside a gesture the base is the previous state.
 *
 * THE RAW-WRITE EXCEPTIONS — the only callers that bypass this seam, by design (they RESTORE exact geometry and must never be
 * re-interpreted): undo / redo (`applySnapshot`), a remote row (the sync engine), a plan load, a version restore, a seed adoption,
 * and the dock-height ramp refit. They all call `setElsRaw` through `replacePlanContents` or directly. Never add another. */
import { followDrives } from "./driveFollow.js";
import { refitRamps, reseatRamps } from "./driveInRamp.js";
import { withMissingZ } from "./zOrder.js";
import { alignTrailerRows } from "./trailerAlign.js";

/* NEW-1 (2026-12-13) — and every element it writes leaves with a real `z`. Creation order IS paint order (constraint 10 / B1788912), so a
 * freshly drawn element must land ON TOP the moment it is written. The canvas guard (`assemblyGuard` → `withMissingZ`) was the only
 * stamp, and it is deferred while a gesture is in flight (`busyRef`) — exactly when a drag-drawn building is committed, on pointer-up —
 * and its gesture-end re-run (`flushElems`) only exists for a signed-in tab. Measured logged out: a building dragged over a road
 * junction stayed z-less in the canvas, painted as z 0, UNDER both roads it was drawn after, until a reload. Stamping here, at the one
 * seam every local write passes, closes that for every write path. Identity-preserving when every element already has a z. */
export function seamElements(prev, update, { gestureBase = null, restrip, rampSeatCtx, dockSidesOf, dockIn, trailerTw = 12 }) {
  const next = followDrives(gestureBase || prev, prev, typeof update === "function" ? update(prev) : update, { restrip });
  // 2026-12-29 — an attached trailer row's stall grid follows the row it touches (lib/trailerAlign.js), re-derived at every write
  return alignTrailerRows(withMissingZ(refitRamps(reseatRamps(gestureBase || prev, prev, next, rampSeatCtx()), dockSidesOf, dockIn)), trailerTw);
}
