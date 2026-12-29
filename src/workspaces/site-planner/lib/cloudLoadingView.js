/* B-NEW "Loading your sites…" must never gray out a plan that is already on screen.
 *
 * The post-sign-in cloud pull runs on EVERY page load and on any real auth switch, and on a slow
 * connection it can take a long time. The full-window dim + centred message is only honest when
 * there is NOTHING to show yet (a first load with no cached plan and no cached sites). When a plan
 * is open — or the cached site list is already drawn — the pull is background work: show a small
 * corner note, never a dim, never over the canvas. Pure, so a test can pin the rule. */
export function loadingNoticeKind({ cloudLoading, planOpen, siteCount }) {
  if (!cloudLoading) return "none";
  if (planOpen || (Number(siteCount) || 0) > 0) return "corner";
  return "blocking";
}
