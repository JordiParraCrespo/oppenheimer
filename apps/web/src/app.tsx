import { Toaster } from '@oppenheimer/design-system-web';
import {
  useActiveAccountSync,
  useAuthState,
  useSessionRestore,
} from '@oppenheimer/frontend-core/react';
import {
  AppPending,
  LoadingAnnouncer,
  RouteError,
  SessionRestoreError,
  useAccountNotice,
  useTheme,
} from '@oppenheimer/frontend-web';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { SIGNED_IN_PARAM } from '@/lib/auth-client';
import { app } from '@/lib/oppenheimer';
import { routeTree } from './routeTree.gen';

export interface RouterContext {
  auth: {
    isAuthenticated: boolean;
  };
}

const router = createRouter({
  routeTree,
  context: {
    auth: { isAuthenticated: false },
  },
  // Fetch a route's chunk when the pointer or focus lands on a link to it, so
  // the navigation itself has nothing left to download. `autoCodeSplitting`
  // puts every route in its own file, which otherwise means a click is always
  // a request; the routes carry no `loader`, so this prefetches code only.
  defaultPreload: 'intent',
  // TanStack Query owns data freshness here — every screen reads through it,
  // not through a route loader. Leaving the router's own preload cache at 30s
  // would give a second, disagreeing staleness rule the day a loader appears.
  defaultPreloadStaleTime: 0,
  // Every route catches its own render errors unless it names a boundary of
  // its own. A route without one would let the error climb to the nearest
  // ancestor that has one, and `_authenticated`'s boundary wraps the shell
  // itself — so a pane that threw took the sidebar down with it.
  defaultErrorComponent: RouteError,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

// Guarded routes read `context.auth` in `beforeLoad`, which re-runs only when
// the router is invalidated, so the auth store tells the router directly
// rather than an effect doing it a render late. The context is updated before
// the invalidation, or the guards re-run against the previous flag. An
// unmounted router is left alone: session restore flips the flag before the
// provider exists, and invalidating then would redirect to /login on the
// initial `false` before the app has drawn.
app.auth.store.subscribe((state, previous) => {
  if (state.isAuthenticated === previous.isAuthenticated) return;
  router.update({ context: { auth: { isAuthenticated: state.isAuthenticated } } });
  if (router.state.matches.length > 0) router.invalidate();
});

// A provider's success return, or the desktop app's finished sign-in, names
// itself, read before the session restore that settles the tab's account: the
// sign-in this tab started landed, so the tab takes the account it made the
// default. The mark leaves the address.
const landing = new URL(window.location.href);
if (landing.searchParams.has(SIGNED_IN_PARAM)) {
  app.activeAccount.confirmSignIn();
  landing.searchParams.delete(SIGNED_IN_PARAM);
  window.history.replaceState(window.history.state, '', landing);
}

// A switch of the tab's account lands on Sessions: the page it was on is the
// previous account's (a session, a project), and none of it exists in the next.
// The switch's cache clear unmounts the router while the next account's
// session is read; the navigation is waiting when it comes back.
app.activeAccount.store.subscribe((state, previous) => {
  if (!previous.accountId || !state.accountId || state.accountId === previous.accountId) return;
  if (!app.auth.store.getState().isAuthenticated) return;
  void router.navigate({ to: '/sessions' });
});

/**
 * The app's root: the router, once the session is known, the single
 * `Toaster`, and the one "Loading…" every placeholder counts itself into
 * (`LoadingAnnouncer`). Sonner renders every `toast()` into *every* mounted `<Toaster>`,
 * so a second one anywhere in the tree shows each toast twice — mount it here
 * and nowhere else.
 */
export function App() {
  // The design system's `Toaster` reads `next-themes`, which this app does not
  // run — left to itself it would fall back to `system` and light up against
  // `prefers-color-scheme` while the rest of the product follows the toggle.
  const { resolvedTheme } = useTheme();
  const { isAuthenticated } = useAuthState();
  // Rehydrate the persisted session query (the credential is a cookie) before
  // the route guards run, so a signed-in reload isn't bounced to /login.
  // `isPending`, not `isLoading`: under `PersistQueryClientProvider` a query
  // sits idle while the persisted cache is restored, and `isLoading` (pending
  // *and* fetching) is false for that window.
  const { isPending, isError, isFetching, refetch } = useSessionRestore();
  useActiveAccountSync();
  useAccountNotice();

  function page() {
    if (isPending) return <AppPending />;
    if (isError) {
      // Restoring failed: the router would treat the reader as signed out.
      return <SessionRestoreError onRetry={() => refetch()} isRetrying={isFetching} />;
    }
    return <RouterProvider router={router} context={{ auth: { isAuthenticated } }} />;
  }

  return (
    <LoadingAnnouncer>
      {page()}
      <Toaster theme={resolvedTheme} position="bottom-right" />
    </LoadingAnnouncer>
  );
}
