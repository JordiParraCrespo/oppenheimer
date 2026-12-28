# apps/web Architecture — routes compose, modules contain

`apps/web` is the consumer product's browser app: a Vite SPA on TanStack
Router. It owns its routes and its modules and nothing else; every line of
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
  src/<module>/                   units: screens tables dialogs forms, or <unit>/
      │                           shared: components hooks lib __tests__
      ├──────────────► @oppenheimer/frontend-web        the web platform kit
      │                  AppShell, ConfirmDialog, useZodResolver,
      │                  dateFormatter, LocalStorageService
      │                       │
      │                       ▼
      │                @oppenheimer/design-system-web   Base UI + Tailwind v4
      │
      ├──────────────► @oppenheimer/frontend-consumer   sessions, projects, hosts, bots, tasks,
      │                                  inbox, automations; organizations, profile,
      │                                  permissions: each folder of its src/modules/
      │                       │
      └──────────────► @oppenheimer/frontend-core       auth, users, user-settings,
                              │                   capabilities, analytics, OppenheimerApp
                              ▼
                       @oppenheimer/api-client, @oppenheimer/shared
```

Imports run one way down that list. A module never imports another module; a
kit is imported by its package name, never by a path into its `src/`; this app
loads `@oppenheimer/frontend-consumer`, its product package, and nothing in
the kernel or the kit imports it back.

## A module in the unit layout

`src/<module>/` groups its files by the view that owns them, not by technical
kind: a unit is a screen, a table, a dialog or a pane together with what only
it uses.

```
src/<module>/
├── screens/  tables/  dialogs/  forms/   # families of units: one file, or a folder
├── <unit>/                               # a unit outside those families, a sidebar for one
│   ├── <unit>.tsx                        #   its entry, its private components beside it
│   ├── <part>/                           #   a unit inside it, when a part has files of its own
│   └── hooks/  lib/                      #   its own hooks and helpers
├── components/  hooks/  lib/             # what several units use
└── __tests__/                            # Vitest + Testing Library specs
```

| Where | What goes there | Data and router? | Example |
| --- | --- | --- | --- |
| `screens/` | the page body a route mounts | its entry | `tasks/screens/board/board.tsx` |
| `tables/` | a table, its rows and facets; loose files are parts its tables share | its entry | `automations/tables/runs-table/runs-table.tsx` |
| `dialogs/` | a dialog, owning its mutation | its entry | `hosts/dialogs/add-host.tsx` |
| `<unit>/` | a pane or a control a route or several units mount | its entry | `tasks/plan-sidebar/plan-sidebar.tsx` |
| `forms/` | a form several units use: React Hook Form over a shared Zod schema; props in, `onSubmit` out | no | `bots/forms/connect-slack-form.tsx` |
| `components/` | entity UI several units use: a glyph, a badge, a row | no | `automations/components/trigger-glyph.tsx` |
| `hooks/` | `use-*.ts` over queries and UI state; no effect of its own | yes | `automations/hooks/use-automation-actions.ts` |
| `lib/` | types, mappers, constants, search schemas; no JSX | no | `tasks/lib/todo.ts` |

- A folder unit is entered through the file with its name:
  `tables/runs-table/runs-table.tsx`. There is no `index.ts`.
- A unit at the module's root is always a folder, even of one file: a module
  root holds no loose file. A unit in a family may be a single file, except a
  table, which is always a folder.
- Every dialog lives in `dialogs/`, even with one opener, unless it is a
  private step of another dialog. A form one dialog or screen uses sits in that
  unit (`profile/dialogs/change-email/change-email-form.tsx`).
- A hook is always in a `hooks/` and a plain `.ts` file always in a `lib/`, even
  when it is the only one: the unit's own when one unit uses it, the module's
  when several do. A folder appears with its first file, never empty.
- A search schema a route validates stays in the module's `lib/`, unless a unit
  already exposes it (`tables/runs-table/lib/runs-search.ts`).
- A hook covers one interaction: its related state and actions together, so
  what must succeed or fail together stays in one file. A calculation is a
  plain function in `lib/`. One hook per returned value is too many; there is
  no cap on how many hooks or how long.
- Outside a folder unit, only its entry and `<name>-skeleton` may be imported.
  Inside it, only the entry and the hooks in its `hooks/` read data or the
  router; the others take props. A part that reads is a unit inside it, entered
  through its own file, or is listed in `units.cjs`, which holds the exceptions
  a unit at a time: `exposes` and `reads`.
- `components/`, `forms/` and the files directly in `tables/` take props and
  never read, nor import a unit, which does: the unit that uses them reads and
  passes the result down. `pnpm check:structure` fails one that calls a hook
  which reads.
- A `lib/` never reads either: a function there is handed what it works on.
- A module imports no other module, no route and no provider. A route mounts
  units and reads search schemas; a provider mounts dialogs.

`scripts/module-boundaries.test.mjs` has an example of each import that passes
and each that fails.

## A route file composes

A route file holds the `Route` — `beforeLoad`, `validateSearch`, `staticData`,
`component` — and a component that mounts a screen or another unit. It may read
a search schema from a module. It may not reach into `forms/`, `components/`
or `hooks/`, and it stays under 120 lines; past that the checker tells you to
move the body into the module's `screens/`.

```tsx
// src/routes/_auth/_public/forgot-password.tsx
import { createFileRoute } from '@tanstack/react-router';
import { ForgotPasswordScreen } from '@/auth/screens/forgot-password/forgot-password';

export const Route = createFileRoute('/_auth/_public/forgot-password')({
  component: ForgotPasswordPage,
  staticData: { legalNoteKey: 'auth.forgotPassword.legal' },
});

function ForgotPasswordPage() {
  return <ForgotPasswordScreen />;
}
```

The longer ones are the same shape with more router surface:
`src/routes/_auth/_public/login.tsx` validates its search with a schema that
names every key it trusts (because `validateSearch` *replaces* the search),
`src/routes/_authenticated.tsx` redirects an unauthenticated caller in
`beforeLoad`, answers a 404 inside the shell and a throw of the shell itself in
its place, and `src/routes/_authenticated/$.tsx` is the catch-all that puts a
URL the console does not have on the same 404 — with the sidebar still beside
it.
`src/routeTree.gen.ts` is generated by the router plugin — never edited.

### The first walk is one layout

`_auth` is the split screen from the artboards, and both halves of the walk
into the console sit under it: `_auth/_public/` holds the four sign-in screens,
`_auth/onboarding/` the numbered first-run steps. It is not "everything outside
the console" — `/`, `/about`, `/privacy`, `/terms`, `/oauth/consent` and what a
link shares (`/s/…`, `/a/…`) are outside it too, each its own page with no
shared chrome.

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
- **Subscribe at the leaf.** `src/projects/dialogs/project/project-editor/project-save-button.tsx`
  is the reference: it takes `control` and calls `useWatch` itself, so a
  keystroke in the project name re-renders the Save button it gates, not the
  dialog around it. A dialog-level `useWatch` is the thing this replaced.
- **No effects.** Nothing here calls `useEffect`; `pnpm check:structure` refuses
  it. A few shared hooks (`useGlobalEvent`, `useElement`, `useSubscription`,
  `useTimeout`, `useOncePer`…) cover what React cannot. Which need takes which,
  and what needs none, is the table under "No effects" in
  `.agents/rules/frontend-architecture.md`.
- **The React Compiler is on** (`compiler: true` in `vite.config.ts`). No
  `useMemo`, `useCallback` or `memo` outside `hooks/`; Biome forbids the import.
- **One component per file.** Biome's `noNestedComponentDefinitions` refuses one
  declared inside another, `pnpm check:structure` two declared side by side.

## Add a module, or a unit to one

```bash
node scripts/scaffold-feature.mjs --app web --module <module> [--screen <name>]
```

For a module `src/` does not hold yet, it creates a screen and the panel it
composes, a unit inside the screen's folder that is where the query goes. To a
module that is there, add a unit by hand. Then: write the screen, add a route in
`src/routes/` that mounts it, add a nav row in `src/lib/nav.ts` if the screen is
a destination (a gated row's `policies` come from `ENDPOINT_POLICIES` in
`@oppenheimer/shared/permissions`, keyed by the method and route it reads —
`ENDPOINT_POLICIES['GET /tokens']`), add the translation keys, and add a spec in
`e2e/tests/web/`.

A module's name is a domain module's: `pnpm check:structure` reads the module
directories of the kernel and of this app's product package (the kernel's
`core/`, its own wiring, excepted) and adds the app's allowlist, `public` (the
marketing pages render no entity). The directories are the list — a new domain
module makes a new name legal under `src/`. Anything else has to become a module of
`@oppenheimer/frontend-consumer` first — the domain leads.

## What the checkers enforce

`pnpm --filter @oppenheimer/web arch` (`.dependency-cruiser.cjs` over
`packages/tsconfig/depcruise/frontend-app.cjs`):

- `no-circular` — no import cycles, type-only edges excepted.
- `modules-are-islands` — a module never imports another module.
- `modules-below-routes` — a module never imports a route or a provider, not even
  a type.
- `app-lib-below-modules` — nor does `src/lib/`, which every module reads, and it
  imports no module either: through it one would reach another.
- `routes-mount-units` — a route never imports a module's `forms/`,
  `components/`, a `hooks/`, or the parts its tables share.
- `private-to-<unit>` — outside a folder unit, only its entry, its skeleton and
  what it `exposes` are imported.
- `reads-in-<unit>` — inside one, only the entry, the hooks and the components
  under `reads` touch the query port or the router.
- `module-components-stay-pure` — `forms/`, `components/` and the parts tables
  share touch neither, nor import a unit.
- `module-lib-stays-pure` — neither does a `lib/`, the module's or a unit's, types
  excepted. The three files from before the rule are in `.dependency-cruiser.cjs`,
  each with its reason.
- `module-lib-has-no-jsx` — a `lib/` imports `react` and `react-dom` for types only.
- `providers-mount-module-dialogs` — `src/providers/` imports a module's
  `dialogs/` and nothing else of it.
- `modules-query-through-the-product` — a module never imports
  `@tanstack/react-query` or `@oppenheimer/api-client` outside its tests; it
  reads and writes through the product package's hooks.
- `one-product-per-app` — this app is the consumer product and loads no other
  product package.
- `kit-through-its-entry` — `@oppenheimer/frontend-web` by its package name only.

`pnpm check:structure` — the layout and the render rules this document states
that a cruiser cannot see: module names, what a file of each folder is, where a
unit's entry, hooks and helpers sit, what `units.cjs` declares, that nothing
calls an effect, the route cap, that the app has code in `src/` alone and there
only in the folders and files the script names, what may sit in `src/lib/`, and
where a query is subscribed. `scripts/check-frontend-structure.mjs` is the list.

`pnpm check:practices`: the rules of `.agents/rules/` that a script can see (a bare
control, a ternary inside another, a late answer that wins). `scripts/practices/` is
the list.

`pnpm check:unused` (knip) — no unused file, dependency or export here or in
the frontend packages.

Biome (`overrides` in `biome.json`) — no `useMemo`, `useCallback` or `memo`
outside `hooks/`, through the React namespace either, and no nested components.

## What is deliberately per-app

`src/lib/` holds configuration, never helpers: `oppenheimer.ts`, `auth-client.ts`,
`nav.ts`, `console.ts`. `pnpm check:structure` fails a file that its
`APP_CONFIG_FILES` does not name.

- **`oppenheimer.ts`** — `OppenheimerApp.create({ modules: consumerModules })` with the
  kit's `LocalStorageService` and `createWebAnalyticsClient()`. Loading the
  consumer modules is what makes this app that product.
- **`auth-client.ts`** — the Better Auth browser client. `signUp` actually
  creates an account here, and `signInSocial` passes
  `requestSignUp: intent === 'sign-up'` so only `/register` lifts the API's
  `disableImplicitSignUp`. Its `errorCallbackURL` returns to the screen the reader started on,
  and `getSession` consumes `public/session-preload.js` when the API is
  same-origin.
- **`nav.ts`** — the workspace's destinations. `NAV` has one, `/sessions/new`,
  which the console draws as the button over the session list and not as a nav
  row; the kit's `useAuthorizedNav` reads it for the sidebar and the command
  palette. It is ungated (`policies: []`); a row that needs a permission takes
  it from `ENDPOINT_POLICIES` in `@oppenheimer/shared/permissions`, keyed by
  method and route (`ENDPOINT_POLICIES['GET /tokens']`), never a literal rule
  list. The account menu's links and the address of a bot's chat in each
  section are there too.
- **`console.ts`** — which of the console's dialogs is up and which list stands
  beside the rail, for the units of different modules that ask for them.

The query client is a provider, not a lib file: `src/providers/query-provider.tsx`
applies the kernel's persistence policy with `CONSUMER_PERSISTED_FEATURES`,
and `src/providers/oppenheimer-provider.tsx` puts `app` in context.
