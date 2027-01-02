import { AuthLayout } from '@oppenheimer/frontend-web';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { AuthPanel } from '@/auth/auth-panel/auth-panel';

/**
 * The walk into the console: the sign-in forms under `_public` and the
 * first-run steps under `onboarding`, one layout so their chrome does not
 * drift. The column width and legal line are route `staticData` that
 * `AuthLayout` reads off the innermost match. The desktop app's sign-in page
 * (`desktop-sign-in`) is here for the chrome, and has no guard.
 *
 * `_auth` is chrome, not a gate: `_public` turns a signed-in visitor away
 * and `onboarding` a signed-out one, so those two carry their own guards. A
 * `redirectSignedIn` here would bounce the account `_authenticated` sends to
 * `/onboarding` for having no workspace, closing the recovery path.
 */
export const Route = createFileRoute('/_auth')({
  component: ConsumerAuthLayout,
});

function ConsumerAuthLayout() {
  return (
    <AuthLayout
      panel={
        <AuthPanel className="hidden p-6 min-[900px]:flex min-[900px]:py-10 min-[900px]:pr-10" />
      }
    >
      <Outlet />
    </AuthLayout>
  );
}
