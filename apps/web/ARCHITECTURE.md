# apps/web Architecture — routes compose, features contain

`apps/web` is the consumer product's browser app: a Vite SPA on TanStack
Router. It owns its routes and its features and nothing else; every line of
domain logic and every component a second app could want lives below it, in a
package.

This document is the source of truth for the app. `.dependency-cruiser.cjs`,
`scripts/check-frontend-structure.mjs` and the scoped rule file
`.agents/rules/frontend-architecture.md` enforce what is described here. When
they disagree, fix the code or update both together. The tier-wide model is
[`packages/frontend/ARCHITECTURE.md`](../../packages/frontend/ARCHITECTURE.md).

## The layers

```
  src/routes/                     TanStack Router file routes
      │                           Route + beforeLoad/validateSearch + a mount
      ▼
  src/features/<module>/          screens sections dialogs forms
      │                           components hooks lib __tests__
      ├──────────────► @oppenheimer/frontend-web        the web platform kit
      │                  AppShell, ConfirmDialog, useZodResolver,
      │                  dateFormatter, LocalStorageService
      │                       │
      │                       ▼
      │                @oppenheimer/design-system-web   Base UI + Tailwind v4
      │
      ├──────────────► @oppenheimer/frontend-consumer   sessions, projects, hosts, installations,
      │                                  automations, tasks, calendar; organizations,
      │                                  profile, permissions
      │                       │
      └──────────────► @oppenheimer/frontend-core       auth, users, user-settings,
                              │                   capabilities, analytics, OppenheimerApp
                              ▼
                       @oppenheimer/api-client, @oppenheimer/shared
```

Imports run one way down that list. A feature never imports another feature; a
kit is imported by its package name, never by a path into its `src/`; this app
loads `@oppenheimer/frontend-consumer`, its product package, and nothing in
the kernel or the kit imports it back.

## The anatomy of a feature

`src/features/<module>/` holds kind directories and nothing else — no
`index.ts`, no sub-directory inside a kind.

| Kind | What goes there | Fetch? | Router? | Example in this app |
| --- | --- | --- | --- | --- |
| `screens/` | the page body a route mounts | yes | yes | `sessions/screens/session.tsx` |
| `sections/` | a pane, a card group, a table | yes | yes | `sessions/sections/sessions-sidebar.tsx` |
| `dialogs/` | one dialog per file, owning its mutation | yes | yes | `hosts/dialogs/add-host.tsx` |
| `forms/` | React Hook Form over a shared Zod schema; props in, `onSubmit` out | no | no | `auth/forms/login-form.tsx` |
| `components/` | entity UI: a row, a badge, a hero, a checklist | no | no | `installations/components/installation-card.tsx` |
| `hooks/` | `use-*.ts` over queries and UI state; the only home of an effect | yes | yes | `sessions/hooks/use-elapsed.ts` |
| `lib/` | types, mappers, constants; no JSX | no | no | `sessions/lib/session-groups.ts` |
| `__tests__/` | Vitest + Testing Library specs | — | — | — |

`forms-and-components-stay-pure` is the cruiser rule behind the two "no"
columns: the section, dialog or screen above them fetches and passes the
result down.

## A module in the unit layout

The console is moving from features to modules directly under `src/`, one at a
time, each whole. A module groups its files by the view that owns them instead
of by kind; the features not moved yet keep the layout above, and new work goes
where its module already is.

```
src/<module>/
├── screens/  tables/  dialogs/  forms/   # units: one file, or a folder
├── <unit>/                               # a unit outside those families, a sidebar for one
│   ├── <unit>.tsx                        #   its entry, its private components beside it
│   └── hooks/  lib/                      #   its own hooks and helpers
├── components/  hooks/  lib/             # what several units use
└── __tests__/
```

- A folder unit is entered through the file with its name:
  `tables/runs-table/runs-table.tsx`. Its rows and facets sit beside
  it, and a unit may hold another.
- A hook is always in a `hooks/` and a plain `.ts` file always in a `lib/`, even
  when it is the only one: the unit's own when one unit uses it, the module's
  when several do.
- A hook covers one interaction: its related state and actions together, so
  what must succeed or fail together stays in one file. A calculation is a
  plain function in `lib/`. One hook per returned value is too many.
- Outside the unit, only the entry and `<name>-skeleton` may be imported.
  Inside it, only the entry and the unit's hooks read data or the router.
  `units.cjs` lists the exceptions, a unit at a time: `exposes` and `reads`.
- `components/`, `forms/` and the files directly in `tables/` take props and
  never read. An effect or a manual memo lives in a hook.
- A module imports no other module and no feature. A route mounts units and
  reads search schemas; a provider mounts dialogs.

`scripts/module-boundaries.test.mjs` has an example of each import that passes
and each that fails.

## A route file composes

A route file holds the `Route` — `beforeLoad`, `validateSearch`, `staticData`,
`component` — and a component that mounts a screen or arranges sections. It
may read a feature's `lib/` for a search schema. It may not reach into
`forms/`, `components/` or `hooks/`, and it stays under 120 lines; past that
the checker tells you to move the body into `features/<module>/screens/`.

```tsx
// src/routes/_auth/_public/forgot-password.tsx
import { createFileRoute } from '@tanstack/react-router';
import { ForgotPasswordScreen } from '@/features/auth/screens/forgot-password';

export const Route = createFileRoute('/_auth/_public/forgot-password')({
  component: ForgotPasswordPage,
  staticData: { legalNoteKey: 'auth.forgotPassword.legal' },
});

function ForgotPasswordPage() {
  return <ForgotPasswordScreen />;
}
```

The longer ones are the same shape with more router surface:
`src/routes/_auth/_public/login.tsx` names every search key it trusts (because
`validateSearch` *replaces* the search), `src/routes/_authenticated.tsx` redirects an unauthenticated caller in
`beforeLoad` and answers a 404 or a thrown render inside the shell, and
`src/routes/_authenticated/$.tsx` is the catch-all that puts a URL the console
does not have on the same 404 — with the sidebar still beside it.
`src/routeTree.gen.ts` is generated by the router plugin — never edited.

### The first walk is one layout

`_auth` is the split screen from the artboards, and both halves of the walk
into the console sit under it: `_auth/_public/` holds the four sign-in screens,
`_auth/onboarding/` the numbered first-run steps. It is not "everything outside
the console" — `/`, `/about`, `/privacy`, `/terms` and `/oauth/consent` are
outside it too, each its own page with no shared chrome.

The layout route carries no guard, because the two subtrees want opposite ones:
`_auth/_public.tsx` sends a signed-in visitor to the console,
`_auth/onboarding.tsx` sends a signed-out one to the login page. `_public` is
pathless, which is why `/login` and `/register` sit at the root;
`onboarding` is not — it *is* the `/onboarding` prefix its steps hang from.

What differs per page is route `staticData` the layout reads off the innermost
match: `authWidth` (the column: `form`, `wide`, `panel`) and `legalNoteKey`
(the line under it — a key for that line, or `null` for none). A page overrides
its layout by declaring its own: `_auth/onboarding.tsx` says `null` for every
step, past the point where the reader agreed to the terms, and
`_auth/onboarding/host.tsx` widens the column for its two code cards.

A route also says how the shell should frame it, and the shell is the only
thing that does: `staticData.pane` names the page's measure, and a layout
route that declares it renders nothing but its `Outlet`. The model, the
measures and what `pnpm check:structure` holds are
`.agents/rules/frontend-architecture.md`, "The page frame is the shell's".
`resolveContentPane` in `@oppenheimer/frontend-web` reads the pane off the
innermost match.


## Render rules

- **State lives in the lowest component that reads it.** Which session is
  open is the URL's, read by the screen that renders it; what a pane is doing
  inside it is the pane's own.
- **Subscribe at the leaf.** `src/features/projects/components/project-save-button.tsx`
  is the reference: it takes `control` and calls `useWatch` itself, so a
  keystroke in the project name re-renders the Save button it gates, not the
  dialog around it. A dialog-level `useWatch` is the thing this replaced.
- **An effect synchronises with something outside React, and says what.** It
  lives in a `hooks/` file with a comment naming the system; Biome forbids
  `useEffect` anywhere else in the app.
- **The React Compiler is on** (`compiler: true` in `vite.config.ts`). No
  `useMemo`, `useCallback` or `memo` outside `hooks/`; Biome forbids the import.
- **One component per file.** Biome's `noNestedComponentDefinitions` is on.

## Add a feature

```bash
node scripts/scaffold-feature.mjs --app web --module sessions [--screen session]
```

It creates the eight kind directories with a note in each and a first screen.
Then: write the screen, add a route in `src/routes/` that mounts it, add a nav
row in `src/lib/nav.ts` if the screen is a destination (a gated row's
`policies` come from `ENDPOINT_POLICIES` in `@oppenheimer/shared/permissions`, keyed
by the method and route it reads — `ENDPOINT_POLICIES['GET /tokens']`), add the
translation keys, and
add a spec in `e2e/tests/web/`.

A feature's name is a module's: `pnpm check:structure` reads the module
directories of the kernel and of this app's product package (the kernel's
`core/`, its own wiring, excepted) and adds the app's allowlist, `public` (the
marketing pages render no entity). The directories are the list — a new module
makes a new feature name legal. Anything else has to become a module of
`@oppenheimer/frontend-consumer` first — the domain leads.

## What the checkers enforce

`pnpm --filter @oppenheimer/web arch` (`.dependency-cruiser.cjs` over
`packages/tsconfig/depcruise/frontend-app.cjs`):

- `no-circular` — no import cycles, type-only edges excepted.
- `features-are-islands` — a feature never imports another feature.
- `routes-compose` — a route never imports a feature's `forms/`, `components/`
  or `hooks/`.
- `forms-and-components-stay-pure` — neither touches the query port or the router.
- `lib-has-no-jsx` — a feature's `lib/` imports `react` for types only.
- `providers-mount-dialogs` — `src/providers/` imports a feature's `dialogs/`
  and nothing else of a feature.
- `features-query-through-the-product` — a feature never imports
  `@tanstack/react-query` outside its tests; it reads and writes through the
  product package's hooks.
- `one-product-per-app` — this app is the consumer product and loads no other
  product package.
- `kit-through-its-entry` — `@oppenheimer/frontend-web` by its package name only.

`pnpm check:structure` — the layout and the render rules this document states
that a cruiser cannot see: feature names and kinds, the route cap, what may sit
in `src/lib/`, and where a query is subscribed. `scripts/check-frontend-structure.mjs`
is the list.

`pnpm check:unused` (knip) — no unused file, dependency or export here or in
the frontend packages.

Biome (`overrides` in `biome.json`) — no `useEffect` outside `hooks/`, no
`useMemo`/`useCallback`/`memo` outside `hooks/`, no nested components.

## What is deliberately per-app

`src/lib/` holds configuration, never helpers: `oppenheimer.ts`, `auth-client.ts`,
`nav.ts`, `console.ts`. A fifth file fails `check:structure`.

- **`oppenheimer.ts`** — `OppenheimerApp.create({ modules: consumerModules })` with the
  kit's `LocalStorageService` and `createWebAnalyticsClient()`. Loading the
  consumer modules is what makes this app that product.
- **`auth-client.ts`** — the Better Auth browser client. `signUp` actually
  creates an account here, and `signInSocial` passes
  `requestSignUp: intent === 'sign-up'` so only `/register` lifts the API's
  `disableImplicitSignUp`. Its `errorCallbackURL` returns to the screen the reader started on,
  and `getSession` consumes `public/session-preload.js` when the API is
  same-origin.
- **`nav.ts`** — the workspace's destinations, `/sessions` and
  `/sessions/new`. The console draws neither as a nav row (its sidebar is the
  session list), but `useAuthorizedNav` and the landing route still read them.
  Every row is ungated (`policies: []`);
  a row that needs a permission takes it from `ENDPOINT_POLICIES` in
  `@oppenheimer/shared/permissions`, keyed by method and route
  (`ENDPOINT_POLICIES['GET /tokens']`), never a literal rule list.

The query client is a provider, not a lib file: `src/providers/query-provider.tsx`
applies the kernel's persistence policy with `CONSUMER_NON_PERSISTED_FEATURES`,
and `src/providers/oppenheimer-provider.tsx` puts `app` in context.
