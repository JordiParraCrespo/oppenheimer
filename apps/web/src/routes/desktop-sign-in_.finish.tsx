import { createFileRoute, redirect, useLocation } from '@tanstack/react-router';
import { FinishDesktopSignInScreen } from '@/auth/screens/finish-desktop-sign-in';

/** Opened by the desktop app alone. Without a code in its fragment there is nothing to finish. */
export const Route = createFileRoute('/desktop-sign-in_/finish')({
  beforeLoad: ({ location }) => {
    if (!location.hash) throw redirect({ to: '/', replace: true });
  },
  component: FinishDesktopSignInPage,
});

function FinishDesktopSignInPage() {
  const hash = useLocation({ select: (location) => location.hash });
  const { auth } = Route.useRouteContext();
  return <FinishDesktopSignInScreen hash={hash} signedIn={auth.isAuthenticated} />;
}
