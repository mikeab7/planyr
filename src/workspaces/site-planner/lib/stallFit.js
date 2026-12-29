/* lib/stallFit.js — how much short of a whole stall a length may be and still hold it (0.06″), the ONE tolerance for car and trailer layouts AND the Rows counters.
 * (2026-12-29) A dragged / typed / derived length carries float dust (143.999999 for a 144′ row of twelve 12′ stalls) and `floor` took the dust as a missing stall:
 * the row read one trailer light while the Rows counter, which allowed 1e-6, said it was full. A real partial stall (even an inch short) is still dropped. */
export const STALL_FIT_EPS = 0.005;
