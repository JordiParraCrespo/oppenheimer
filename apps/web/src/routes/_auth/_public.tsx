import { redirectSignedIn } from '@oppenheimer/frontend-web';
import { createFileRoute } from '@tanstack/react-router';
import { passesSignedIn } from '@/features/auth/lib/search';

/**
 * The signed-out half of the auth layout: sign in, register, and the two
 * password screens. A signed-in visitor has no business on any of them and is
 * sent to the console, or to wherever the `?redirect=` they arrived with says.
 *
 * Pathless, and with no component of its own: it exists only to hold that one
 * guard, so `onboarding` can sit under the same layout with the opposite one.
 * Add another account (`?add=1`) and a reset link pass it (`passesSignedIn`).
 */
export const Route = createFileRoute('/_auth/_public')({
  beforeLoad: ({ context, location }) => {
    if (passesSignedIn(location)) return;
    redirectSignedIn({ context, location, landing: '/' });
  },
});
