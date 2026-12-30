import { createFileRoute, redirect } from '@tanstack/react-router';

/**
 * What Oppenheimer is, for anyone, signed in or not: the landing page, which
 * is a site of its own (`apps/landing`). The address stays because it is a
 * home page an OAuth consent screen can link to. A deployment with no
 * landing page has the console's front door instead.
 */
export const Route = createFileRoute('/about')({
  beforeLoad: () => {
    const landing = import.meta.env.VITE_LANDING_URL;
    throw landing
      ? redirect({ href: landing, replace: true })
      : redirect({ to: '/', replace: true });
  },
});
