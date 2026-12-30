import { createFileRoute, redirect } from '@tanstack/react-router';
import { railLanding } from '@/sessions/lib/rail-landing';

/**
 * The console's front door, and the landing every "go to the console" points
 * at: the first list of the reader's rail (`railLanding`), or the sign-in form
 * when nobody is signed in. `replace`, so Back never returns to an address
 * that only redirects.
 */
export const Route = createFileRoute('/')({
  beforeLoad: ({ context }) => {
    throw redirect({ to: context.auth.isAuthenticated ? railLanding() : '/login', replace: true });
  },
});
