import { createFileRoute } from '@tanstack/react-router';
import { desktopSignInSearchSchema } from '@/auth/lib/search';
import { DesktopSignInScreen } from '@/auth/screens/desktop-sign-in';

/** No guard: the desktop app opens it in a browser that may be signed in, and it comes back signed in. */
export const Route = createFileRoute('/_auth/desktop-sign-in')({
  validateSearch: desktopSignInSearchSchema,
  component: DesktopSignInPage,
});

function DesktopSignInPage() {
  return <DesktopSignInScreen search={Route.useSearch()} />;
}
