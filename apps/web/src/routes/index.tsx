import { createFileRoute, redirect } from '@tanstack/react-router';
import { LandingScreen } from '@/public/screens/landing/landing';
import { railLanding } from '@/sessions/lib/rail-landing';

/**
 * The front door. Signed in, it is the landing every "go to the console"
 * points at: the first list of the reader's rail (`railLanding`), with
 * `replace`, so Back never returns to an address that only redirects. Signed
 * out, it says what the product is.
 */
export const Route = createFileRoute('/')({
  beforeLoad: ({ context }) => {
    if (context.auth.isAuthenticated) {
      throw redirect({ to: railLanding(), replace: true });
    }
  },
  component: HomePage,
});

function HomePage() {
  return <LandingScreen />;
}
