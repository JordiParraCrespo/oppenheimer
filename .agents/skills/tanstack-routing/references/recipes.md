# Recipes

## Add a route

1. Decide the URL first, then name the file backwards from it
   (`references/file-conventions.md`). Decide which layout should wrap it —
   that decides which directory it goes in, and it is the part people get
   wrong.
2. Write the route file: the `Route`, and a component that mounts a screen.
   The screen goes in `src/<module>/screens/`; `/scaffold-feature`
   builds that shape.
3. Regenerate and build:

```bash
node .agents/skills/tanstack-routing/scripts/generate-route-tree.mjs apps/web
pnpm turbo run build --filter=@oppenheimer/web
```

4. If the route should appear in navigation, add it where its kind is listed: a
   list of the console in the rail (`sessions/lib/rail-landing.ts`, its name and
   glyph in `rail-order.ts` beside it), a settings page in
   `routes/_authenticated/settings.tsx`, a link of the account menu in
   `src/lib/nav.ts`. Each is typed from the route tree, so a URL that does not
   exist fails the build.

## Add a guarded subtree under an existing layout

The case the auth tree solves: a layout already renders the chrome you want,
but your routes need a different guard from its existing children.

Do **not** add a second condition to the parent's `beforeLoad`. Add a pathless
child that carries only the new guard, and move the existing children under a
sibling pathless child carrying theirs:

```tsx
// routes/_auth/_public.tsx — no component; it defaults to <Outlet />
export const Route = createFileRoute('/_auth/_public')({
  beforeLoad: ({ context, location }) =>
    redirectSignedIn({ context, location, landing: '/' }),
});
```

Both subtrees keep the parent's component and their URLs are untouched, because
a `_`-prefixed segment contributes no path.

## Restructure without changing URLs

1. `git mv` the files. Use `git mv` so the rename is visible in review rather
   than a delete plus an add.
2. Update the string inside each `createFileRoute('...')` to match its new
   path. The generator will not fix this for you, and a mismatch is a
   confusing type error rather than a clear one.
3. Regenerate the tree.
4. Diff the URL surface — this is the step that proves the restructure was
   behaviour-preserving:

```bash
urls() { sed -n '/interface FileRoutesByTo/,/^}/p' "$1"; }
git show HEAD:apps/web/src/routeTree.gen.ts > /tmp/tree-before.ts
diff <(urls /tmp/tree-before.ts) <(urls apps/web/src/routeTree.gen.ts)
```

(Reading the old tree out of `HEAD` rather than stashing: a stash during a
half-finished move is a good way to lose the move.)

Expect the route *types* on the right-hand side to change (they are named after
the files) and the *keys* on the left to be identical. A changed key is a
changed URL.

5. Grep for what referenced the old paths: `e2e/tests/web/`, `src/lib/nav.ts`,
   any `Link`/`Navigate`/`redirect`, and the app's `ARCHITECTURE.md`.

## A search param that other routes must not delete

A route's search is a Zod object from the module's `lib/`, or from a unit that
exposes it, as here (shortened); what it does not name is dropped:

```ts
// automations/tables/runs-table/lib/runs-search.ts
export const runsSearchSchema = z.object({
  status: z.enum(RUN_STATUS_TABS).optional().catch(undefined),
  project: searchText,
  page: searchPage,
});

// routes/_authenticated/automations/runs.tsx
export const Route = createFileRoute('/_authenticated/automations/runs')({
  validateSearch: runsSearchSchema,
  component: RunsOverviewScreen,
});
```

A hook that writes it goes through the route that draws the list, merges into
the current search and replaces the entry, so a filter is not a page Back
returns to:

```ts
// automations/tables/runs-table/hooks/use-runs-filters.ts
const overview = getRouteApi('/_authenticated/automations/runs');

const navigate = overview.useNavigate();
navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
```

When you want a clean slate instead, pass the whole object:
`navigate({ search: { section } })` replaces rather than merges.

## Send a reader on after sign-in

The target arrives in the URL, so it is attacker-controlled. Two rules:

```tsx
// 1. Sanitise, in the route's schema. An absolute or protocol-relative value is an open redirect.
export const loginSearchSchema = z.object({
  redirect: z.unknown().optional().transform(sanitizeRedirect),
});

// 2. `to` is a pathname. A target may carry its own search, so split it.
const [pathname, query] = (redirectTo ?? '/').split('?');
navigate({ to: pathname, search: Object.fromEntries(new URLSearchParams(query ?? '')) });
```

Passing the whole string as `to` swallows everything after the `?` into the
pathname and 404s. `auth/lib/search.ts` and `auth/screens/login/login.tsx` are
the reference.

For the reverse direction — a guard capturing where someone was going — send
`location.href`, not `location.pathname`, or a deep link loses its search
params on the way back.

## When the generator and the build disagree

The script and the Vite plugin call the same generator, so they should not
disagree. If a build changes `routeTree.gen.ts` after the script ran, the
plugin config in `vite.config.ts` has an option the script did not read —
check it and fix the script rather than working around it.

If the tree looks right but `tsc` fails on it, the mismatch is almost always a
`createFileRoute('...')` string that does not match the file's location.

## Block navigation away from an unsaved form

`useBlocker` is the router's own mechanism; do not hand-roll one with a
`beforeunload` listener, which cannot see in-app navigation at all.

```tsx
const { proceed, reset, status } = useBlocker({
  shouldBlockFn: () => formState.isDirty,
  withResolver: true,   // you render the confirm dialog
  enableBeforeUnload: () => formState.isDirty,  // covers tab close and reload
});
```

Render the app's `ConfirmDialog` from the kit on `status === 'blocked'`. Put
the hook in the screen's `hooks/`, not in the route file — a route composes.

## Make a route answer "this does not exist"

A URL that no route matches is answered already: `__root.tsx` for one outside
any layout, and `_authenticated/$.tsx`, the console's catch-all, for the rest.

An id that is not there is known when the page's read answers 404, since no
route has a `loader`. The screen says so in its `QueryState`, and any other
failure stays a failure with a way to try again:

```tsx
// sessions/screens/session.tsx
<QueryState.Error>
  {(error, retry) =>
    isSessionNotFound(error) ? (
      <RouteNotFound>
        <Button variant="secondary" render={<Link to="/sessions/new" />}>
          {t('nav.newSession')}
        </Button>
      </RouteNotFound>
    ) : (
      <RouteError error={error} onRetry={retry} />
    )
  }
</QueryState.Error>
```

The page's own `beforeLoad` throws `notFound()` only for an address that its
params alone rule out. `notFoundMode` is `fuzzy` by default, so that renders at
the closest match with a boundary, with the shell still around it.
