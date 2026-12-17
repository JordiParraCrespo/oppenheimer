import { redirectSignedIn } from '@oppenheimer/frontend-web';
import { createFileRoute } from '@tanstack/react-router';

/**
 * The signed-out half of the auth layout: sign in, register, and the two
 * password screens. A signed-in visitor has no business on any of them and is
 * sent to the console, or to wherever the `?redirect=` they arrived with says.
 *
 * Pathless, and with no component of its own: it exists only to hold that one
 * guard, which Add another account (`?add=1` on sign-in and sign-up) passes, so `onboarding` can sit under the same layout with the opposite one.
 */
export const Route = createFileRoute('/_auth/_public')({
  beforeLoad: ({ context, location }) => {
    // Add another account: a signed-in tab signs in (or up) as one more
    // account on the device, which sign-in and sign-up alone allow.
    if (isAddingAccount(location)) return;
    redirectSignedIn({ context, location, landing: '/' });
  },
});

function isAddingAccount(location: { pathname: string; search: unknown }): boolean {
  const adding = (location.search as { add?: unknown }).add;
  return (
    (location.pathname === '/login' || location.pathname === '/register') &&
    (adding === true || adding === 1 || adding === '1' || adding === 'true')
  );
}
