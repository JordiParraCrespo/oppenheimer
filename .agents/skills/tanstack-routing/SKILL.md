---
name: tanstack-routing
description: Routing in the Oppenheimer web console (apps/web), which uses TanStack Router with file-based routing. Use this whenever you add, move, rename, split or delete a route file; add or change a route guard, redirect, layout route or search param; touch routeTree.gen.ts, beforeLoad, validateSearch, staticData or the router context; or debug a 404, a redirect loop, a route that renders the wrong layout, or a URL that changed when it should not have. Also use it when the user asks about the route tree, URL structure, protected or authenticated routes, sign-in redirects, or where a screen should live — even if they never say "router".
---

# Routing in the web console

`apps/web` is a TanStack Router SPA with file-based routing: the files under
`src/routes/` *are* the route tree, and `src/routeTree.gen.ts` is generated
from them.

The single most expensive mistake in this area is changing a URL by accident.
File-based routing means a rename is a URL change, and URLs are in bookmarks,
in e2e specs, in emails the API sends and in `Link`s across the app. Before you
move any route file, know what URL each file produces — and afterwards, prove
the set of URLs is what you intended by reading `FileRoutesByTo` in the
regenerated tree.

## Where things are

```
apps/web/src/
├── app.tsx             createRouter, the RouterContext type, the auth subscription
├── routeTree.gen.ts    GENERATED — never edit by hand
└── routes/
    ├── __root.tsx      PageViewTracker, no guard
    ├── index.tsx       /  → the first list of the reader's rail, or /login
    ├── _auth.tsx       the split screen (AuthLayout + panel), no guard
    ├── _auth/
    │   ├── _public.tsx     guard: signed-in → /; no component
    │   ├── _public/        login · register · forgot-password · reset-password
    │   ├── desktop-sign-in.tsx  no guard: the desktop app opens it in the browser
    │   ├── onboarding.tsx  guard: signed-out → /login; no component
    │   └── onboarding/     index (redirects to workspace) · the four steps
    ├── _authenticated.tsx  guard: signed-out → /login; AppShell + its 404/error
    ├── _authenticated/     sessions/ · bots/ · plan/ · settings/ and others · $ (console catch-all)
    └── a/ · s/ · about · privacy · terms · oauth/consent · desktop-sign-in_.finish   (public, no layout)
```

## The rules that catch most mistakes

**A route file composes; it does not contain.** It holds the `Route`
(`beforeLoad`, `validateSearch`, `staticData`, `component`) and a small
component that mounts a screen from `src/<module>/screens/` or another of a
module's units. `pnpm check:structure` caps it at 120 lines, and
dependency-cruiser's `routes-mount-units` rule forbids importing a module's
`forms/`, `components/` or any `hooks/` — a route reaching into those is a
screen that has not been written yet.

**The layout route and the guard are different jobs.** A layout route exists to
render chrome; a guard exists to decide who may be here. Put the guard on the
narrowest route that owns that decision. When one layout serves subtrees with
opposite answers — `_auth` wraps both the sign-in screens, which turn signed-in
visitors away, and onboarding, which turns signed-out ones away — the layout
carries no guard and each subtree gets a pathless child that carries its own.
Stacking both onto the shared parent is how you get a redirect loop.

**A route's search is its schema, and nothing else.** `validateSearch` is a
Zod object from the module (`src/<module>/lib/*-search.ts`, or the `lib/` of a
unit that exposes it in `units.cjs`; built from the kit's `searchText` /
`searchFlag` / `searchPage`), passed to the router as it is: Zod is a Standard
Schema, so no adapter. The router replaces the search with what the schema
returns, so a key it does not name is dropped, on purpose: one rule, and no
second writer of the URL for it to protect. A value of the wrong shape reads as
absent (`.catch(undefined)`) rather than failing the route. A list's filters are
search params of the routes that show the list (`runsSearchSchema` on both runs
routes), read and written through the route that draws it: `getRouteApi(id)`'s
`useSearch()` and its `useNavigate()` with `search: (previous) => …, replace:
true`, as `useRunsFilters` does. Not `useSearch({ strict: false })`, which reads
keys the route did not name; the kit's `useSearchPage` has to, since it serves
any route.

`validateSearch` is critical-path code that `autoCodeSplitting` will not split
out, so a schema imports nothing heavy: Zod is already on the first load, and
whatever a schema reaches in `@oppenheimer/shared` lands on it (the package
tree-shakes, but what is used is kept whole). `pnpm check:bundle` is the
arbiter.

**`to` is a pathname, never a URL with a query.** `to: '/settings?section=security'`
puts the whole string in the pathname and 404s. Split it and pass `search`
separately, as `auth/screens/login/login.tsx` does when it sends a reader on
after sign-in.

**`routeTree.gen.ts` is generated.** Never hand-edit it, and never leave it
stale: the app's `build` is `tsc -b && vite build`, so a tree that disagrees
with the route files fails typecheck before Vite ever runs. Regenerate with
`node .agents/skills/tanstack-routing/scripts/generate-route-tree.mjs apps/web`
(seconds, no build) or by running the app's `dev`/`build`, then commit it.

## File name → URL

| File | URL | Notes |
|---|---|---|
| `__root.tsx` | — | always matched, wraps everything |
| `about.tsx` | `/about` | |
| `sessions/index.tsx` | `/sessions` | matches the parent exactly |
| `sessions/$sessionId.tsx` | `/sessions/$sessionId` | `$` is a param; `Link to="/sessions/$sessionId" params={{ sessionId }}` |
| `_auth.tsx` + `_auth/_public/login.tsx` | `/login` | `_` prefix: **pathless layout**, wraps without a URL segment |
| `onboarding.tsx` + `onboarding/host.tsx` | `/onboarding/host` | a file beside a directory of the same name is that directory's layout |
| `posts_.$id.edit.tsx` | `/posts/$id/edit` | `_` **suffix**: un-nests from the parent's layout |
| `(marketing)/pricing.tsx` | `/pricing` | parens: grouping folder, no URL segment |
| `-helpers.ts` | — | `-` prefix: excluded from the tree entirely |

Nesting composes both ways: `_auth/onboarding/host.tsx` renders
`__root → _auth → onboarding → host` while its URL is only `/onboarding/host`,
because `_auth` contributes a component and no segment. That is the tool for
"same chrome, different URLs" — reach for it before duplicating a layout.

`references/file-conventions.md` has the full table, the escaping rules and
worked before/after examples of moves that keep URLs stable.

## Guards and the auth context

Guards read `context.auth.isAuthenticated` in `beforeLoad` and throw a
`redirect`. Three facts about this app make them behave:

1. **`beforeLoad` runs parent-first, and only when the router re-runs it.** It
   is not a subscription. `app.tsx` subscribes to the auth store at module
   scope, hands the router the new context *before* calling
   `router.invalidate()`, and skips invalidation while the router is unmounted
   — read the comment there before changing any of it.
2. **Session restore gates the router, not the guards.** The credential is a
   cookie the page cannot read, so who is signed in is known once the session
   is read: `App` holds the router behind `useSessionRestore()`'s `isPending`.
   Without that gate every signed-in cold load bounces to `/login` and back.
3. **A guard is chrome, not authorization.** The API authorizes every request
   independently. A route guard only saves the reader from a screen that would
   refuse them.

For "signed in, but send them on", use `redirectSignedIn` from
`@oppenheimer/frontend-web` rather than writing the check again: it honours a
`?redirect=` and sanitises it. Any redirect target that came from a URL must go
through `sanitizeRedirect` — an absolute or protocol-relative value is an open
redirect, and the helper exists because two call sites once checked different
things.

## Configuring a layout from its pages

When a layout needs to vary per page, the page declares route `staticData` and
the layout reads it off the innermost match — the page overrides its layout
without reaching up into it.

Three places do this, each augmenting `StaticDataRouteOption` with a
`declare module` block beside the code that reads it, so a key and its only
consumer stay together. `AuthLayout` reads `authWidth` and `legalNoteKey`.
`AppShell` reads `pane` (a page's measure, `full`, or a function of the
route's search that returns one), `bar`, `sidebar` and `tabBar`, through the
kit's `shell/lib/pane.ts`. `_authenticated.tsx` reads `shell`: `own` for a
route that draws its own chrome, as Settings does. Adding a key means adding it
next to its reader, not to a shared types file.

Three things to get right:

- **No helper generic over the key.** The router cannot resolve one, so its
  selector's return type widens to include the match array. `AuthLayout` reads
  its two keys in one `useMatches`; `AppShell` has a small function for each of
  its four, which answers a plain value.
- **Test "declared", not "truthy".** `'key' in staticData` — or `!== undefined`
  where no falsy value is meaningful. Otherwise a legitimate `null` or `false`
  reads as "this page said nothing" and the layout inherits.
- **Give a key its own states rather than adding a flag beside it.**
  `legalNoteKey` is `undefined` (the default line), a key (that line) or `null`
  (no line). A separate boolean for "off" would be a second key that exists
  only to be `false`, and a branch in the layout to match.

## Code splitting, preloading, and the loader decision

`autoCodeSplitting` is on, so each route's `component`, `errorComponent` and
`pendingComponent` are their own chunk while `beforeLoad`, `validateSearch`,
`staticData` and `loader` stay in the critical bundle. That is why guards cost
nothing and why a fat route file costs everyone. The critical path is budgeted
— `pnpm check:bundle` is where a heavy import shows up.

`defaultPreload: 'intent'` fetches a route's chunk on hover or focus, after a
50ms delay. Because no route here carries a `loader`, that prefetches code
only.

**No route has a `loader`, deliberately.** Every screen reads through TanStack
Query, and `defaultPreloadStaleTime: 0` hands freshness entirely to it rather
than running a second, disagreeing staleness rule. Know that this is a real
trade, not an oversight: upstream guidance is to preload a screen's critical
data in the loader with `queryClient.ensureQueryData` so navigation lands on
data instead of a spinner, and this app accepts the spinner to keep one cache
and one rule. If you add the first `loader`, that is an architectural change,
not a route change — put the `queryClient` on the router context, say why the
router should own that data, and revisit `defaultPreloadStaleTime` in the same
diff.

## Not-found and error boundaries

Both exist; do not rebuild them. `__root.tsx` carries an `errorComponent` and
a `notFoundComponent` for a URL outside any layout. Inside the console the
shell stays around both: a 404 is `_authenticated.tsx`'s `notFoundComponent`,
and a page whose render throws is caught by the router's
`defaultErrorComponent` (`app.tsx`). `_authenticated.tsx`'s own
`errorComponent` is for what the shell itself throws. `_authenticated/$.tsx` is
the catch-all that routes an unknown console URL into the same 404.

`notFoundMode` defaults to `fuzzy`, which is what renders the 404 at the
closest match with a boundary rather than replacing the whole page.

"This id does not exist" is not the route's to say: with no `loader`, it is
known when the page's read answers 404. The screen's `QueryState.Error` draws
`RouteNotFound` for that answer and `RouteError` for any other failure
(`sessions/screens/session.tsx`).

## What the console still does not have

Worth knowing before you assume a mechanism exists, and worth proposing rather
than quietly adding, since each is app-wide:

- **No `useBlocker`.** That is the tool for a form with unsaved changes, and
  it drives the browser's own `beforeunload` too.
- **No scroll restoration in the router.** The shell's `PageFrame` does it
  (`useScrollReset` in the kit): a new page opens at the top, and Back opens
  one where the reader left it.

## Verify before you push

```bash
node .agents/skills/tanstack-routing/scripts/generate-route-tree.mjs apps/web
pnpm turbo run build --filter=@oppenheimer/web   # tsc -b + vite; the real check
pnpm --filter @oppenheimer/web arch              # routes-mount-units and friends
pnpm check:structure                             # the 120-line route cap
pnpm check:bundle                                # needs a build of apps/web
```

If you moved or renamed anything, also diff the URL surface — this is the check
that catches an accidental URL change, and nothing else does:

```bash
sed -n '/interface FileRoutesByTo/,/^}/p' apps/web/src/routeTree.gen.ts
```

Then grep the repo for the URLs you touched: `e2e/tests/web/` asserts on them,
and so do `Link`/`Navigate`/`redirect` call sites and `src/lib/nav.ts`.

## Recipes

`references/recipes.md` walks through the moves that come up: adding a route,
adding a guarded subtree under an existing layout, restructuring without
changing URLs, adding a search param, sending a reader on after sign-in, what
to do when the generator and the build disagree, holding a reader on an unsaved
form, and an id that does not exist.
