import { useOncePer, useOppenheimerApp } from '@oppenheimer/frontend-core/react';
import { AppPending, leaveFor } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { signedInReturn, socialLanding } from '@/lib/auth-client';
import { desktopCodeOf, exchangeDesktopCode } from '../lib/desktop-sign-in';
import { addAccountSearch } from '../lib/search';

/**
 * The desktop app's own window, opened with the code the browser handed it. It
 * then lands as a provider's success return does, by a full load: the same path
 * settles the tab's account, the analytics and the first-run steps.
 */
export function FinishDesktopSignInScreen({
  hash,
  signedIn,
}: {
  /** The address's fragment, which carries the code. Empty once the window moves on. */
  hash: string;
  /** Another account is signed in already, so a failure goes back to adding one. */
  signedIn: boolean;
}) {
  const navigate = useNavigate();
  const { activeAccount } = useOppenheimerApp();

  useOncePer(hash || null, () => {
    const { code, intent } = desktopCodeOf(hash);
    async function finish() {
      // Again, though the button did it: loading this page spent that one.
      await activeAccount.beforeSignIn();
      await exchangeDesktopCode(code);
      const landing = new URL(socialLanding(intent), window.location.origin);
      leaveFor(signedInReturn(landing.href), { replace: true });
    }
    finish().catch(() => {
      activeAccount.signInFailed();
      return navigate({
        to: '/login',
        search: { error: 'desktop_sign_in_failed', ...addAccountSearch(signedIn) },
        replace: true,
      });
    });
  });

  return <AppPending />;
}
