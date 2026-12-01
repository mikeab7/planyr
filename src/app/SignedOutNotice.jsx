/* "You were signed out. Sign in to continue." (NEW-1 point 5, follow-up to B2619760)
 *
 * Shown when the session ended without the person asking — a refresh token the server no longer honours
 * (revoked, expired, "sign out on all devices" from another machine) or a boot that found a stored session
 * and could not keep it. It used to be silent: the open plan closed to the map and nothing said why. A
 * deliberate Sign out shows nothing (sessionIntent.js tells them apart). The route is NOT touched, so signing
 * back in returns to the same plan. Floating through the shared FloatingNotice (docs/DESIGN.md), module scope. */
import FloatingNotice from "../shared/ui/FloatingNotice.jsx";
import NoticeCard from "../shared/ui/NoticeCard.jsx";
import { SIGNED_OUT_NOTICE } from "../shared/auth/sessionIntent.js";

const MAX_WIDTH = "min(480px, calc(100vw - 16px))";

// Drawn as the shared NoticeCard (owner pick "B: Panel card", 2026-11-30): amber "heads-up" square with a lock.
export default function SignedOutNotice({ onSignIn, onDismiss }) {
  return (
    <FloatingNotice maxWidth={MAX_WIDTH}>
      <NoticeCard data-testid="signed-out-notice" kind="warn" icon="lock" title={SIGNED_OUT_NOTICE}
        action={{ label: "Sign in", onClick: onSignIn }} onDismiss={onDismiss} dismissLabel="Dismiss" />
    </FloatingNotice>
  );
}
