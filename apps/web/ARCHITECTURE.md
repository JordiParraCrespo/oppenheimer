# apps/web Architecture — routes compose, modules contain

`apps/web` is the consumer product's browser app: a Vite SPA on TanStack
Router. It owns its routes and its modules and nothing else; every line of
domain logic and every component a second app could want lives below it, in a
package.

This document is the source of truth for the app. `.dependency-cruiser.cjs`,
`scripts/checks/frontend/structure.mjs` and the scoped rule file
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
      ├──────────────► @oppenheimer/frontend-consumer   the product's modules (sessions, bots,
      │                                  tasks, hosts…) and its account chrome
      │                                  (organizations, profile, permissions)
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

`scripts/checks/frontend/structure/module-boundaries.test.mjs` has an example of each import that passes
and each that fails.

### Where a new file goes

Answer in order and stop at the first yes. Question 1 takes judgment;
the rest are mostly facts about the file: what it draws and who imports it.

1. Is it an entity, a repository, a service, a hook that declares a query or a
   mutation, or a rule of the product rather than of one view? The domain
   package: `packages/frontend/consumer`, or `core` when every product needs
   it. A module's own hook may still call the package's.
2. Do two modules use it? The kit (`packages/frontend/web`), or the design
   system when it knows nothing of the kernel. It takes props there; a product
   hook it needs stays in the product package, and each module calls it.
3. Is it a search schema a route validates? The module's `lib/`, unless a unit
   already exposes it.
4. Does it draw a dialog's frame (`Dialog`, `ConfirmDialog`)? The module's
   `dialogs/`. A step inside another dialog stays in that dialog.
5. Does a route mount it? `screens/` when it is the page's body; anything else
   (a sidebar, a count, a gate) is a unit at the module's root,
   `<unit>/<unit>.tsx`.
6. Is it a table a screen mounts whole, or one several units use?
   `tables/<table>/<table>.tsx`, and a part that only tables share directly in
   `tables/`. A small table that is part of a single view stays in that view.
7. Does one unit use it? That unit's folder. A `use-*.ts` goes in its `hooks/`
   and any other `.ts` in its `lib/`. A component goes beside the entry, or in
   a `<part>/<part>.tsx` of its own when it has private files or reads data. A
   single-file unit becomes a folder with its first private file.
8. Do several units use it, or a file that is already shared? The module's
   `components/`, `forms/`, `hooks/` or `lib/`; a component that reads data or
   the router is a unit at the module's root instead.

A few large units with one user today, such as a bot's composer, sit at their
module's root because they stand on their own. That is an exception, not a
pattern to copy.

### One screen, file by file

Settings → Hosts, `src/hosts/screens/hosts-settings/`:

```
hosts-settings/
├── hosts-settings.tsx        # the entry: a title, a button, the list; reads nothing
├── host-list.tsx             # the read's states: placeholder, failure, data
├── host-list-skeleton.tsx    # the placeholder, in the rows' shape
├── host-list-rows.tsx        # reads the list and draws a row for each host
├── host-row.tsx              # one host; owns which of its dialogs is open
├── host-actions-menu.tsx     # props in, a callback for each action out
├── host-seen.tsx             # when it was last seen; its clock redraws only this line
├── rename-host.tsx           # a form: props in, onSubmit out
├── hooks/use-host-rename.ts  # one interaction: open, save, refuse, cancel
├── lib/host-card.ts          # HostEntity to the card's status and meta line
└── host-problems/            # a part that reads for itself, so a unit
    ├── host-problems.tsx
    ├── host-problem-fix.tsx
    └── lib/host-problems.ts
```

- `host-list-rows` and `host-row` read data without being the entry, so
  `units.cjs` lists them under `reads`. `host-problems` needs no line there:
  it is the entry of its own folder.
- The remove, update and preferences dialogs are in `src/hosts/dialogs/`,
  though only this row opens them: every dialog of a module is in one place.
- `use-host-rename` holds the open form, the save, its error and the cancel
  together, because a refused save must keep the form open. Splitting it into
  a hook for each would spread one rule over four files.
- `lib/host-card.ts` calls no hook, so its cases are tested as plain values.

## A route file composes

A route file holds the `Route` — `beforeLoad`, `validateSearch`, `staticData`,
`component` — and a component that mounts a screen or another unit. It may read
a search schema from a module. It may not reach into `forms/`, `components/`
or `hooks/`, and it stays under 120 lines; past that the checker tells you to
move the body into the module's `screens/`.

```tsx
// src/routes/_auth/_public/forgot-password.tsx
import { createFileRoute } from '@tanstack/react-router';
import { forgotPasswordSearchSchema } from '@/auth/lib/search';
import { ForgotPasswordScreen } from '@/auth/screens/forgot-password/forgot-password';

export const Route = createFileRoute('/_auth/_public/forgot-password')({
  validateSearch: forgotPasswordSearchSchema,
  component: ForgotPasswordPage,
  staticData: { legalNoteKey: 'auth.forgotPassword.legal' },
});

function ForgotPasswordPage() {
  const { add } = Route.useSearch();

  return <ForgotPasswordScreen adding={add === true} />;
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
`_auth/onboarding/` the numbered first-run steps. `_auth/desktop-sign-in` is there
for the same chrome: the desktop app opens it in the system browser. It is not "everything outside
the console" — `/`, `/about`, `/privacy`, `/terms`, `/oauth/consent`,
`/desktop-sign-in/finish` (the desktop app's own window) and the
pages of a shared artifact or session are outside it too, each its own page with no shared chrome. `/` and
`/about` draw nothing: the first opens the console or the sign-in form, the
second leads to the landing page, a site of its own (`apps/landing`).

The layout route carries no guard, because the two subtrees want opposite ones:
`_auth/_public.tsx` sends a signed-in visitor to the console,
`_auth/onboarding.tsx` sends a signed-out one to the login page. `_public` is
pathless, which is why `/login` and `/register` sit at the root;
`onboarding` is not — it *is* the `/onboarding` prefix its steps hang from.
`/desktop-sign-in` has no guard: the browser may be signed in or out, and comes
back to it signed in.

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
node scripts/scaffold/feature.mjs --app web --module <module> [--screen <name>]
```

For a module `src/` does not hold yet, it creates a screen and the panel it
composes, a unit inside the screen's folder that is where the query goes. To a
module that is there, add a unit by hand. Then: write the screen, add a route in
`src/routes/` that mounts it, add it to the rail (`sessions/lib/rail-landing.ts` and `rail-order.ts`) if it is a place of its own, add the
translation keys, and add a spec in `e2e/tests/web/`.

A module's name is a domain module's: `pnpm check:structure` reads the module
directories of the kernel and of this app's product package (the kernel's
`core/`, its own wiring, excepted) and adds the app's allowlist, `public` (the
marketing pages render no entity). The directories are the list — a new domain
module makes a new name legal under `src/`. Anything else has to become a module of
`@oppenheimer/frontend-consumer` first — the domain leads.

## Which check holds each rule

A rule a script can decide fails `pnpm ci:local`. The second table is what is
left for a reviewer: a fresh one is asked it before the push
(`/practice-review`), and `/frontend-audit` covers part of it.

| Rule | Held by |
| --- | --- |
| a module is named after a domain module, or is `public`; it holds no loose file and no `index.ts` | `check:structure` |
| a folder unit has an entry with its name | `check:structure` |
| `use-*` only in a `hooks/`, any other `.ts` only in a `lib/` | `check:structure` |
| a module draws a dialog's frame only in its `dialogs/` | `check:structure` |
| no call to an effect | `check:structure` |
| no ternary inside another | `check:practices` |
| one component per file; a route under 120 lines | `check:structure` |
| no query held only for one child that could read it itself | `check:structure`, a tripwire on the usual shape |
| no `refetchInterval` outside `live-poll.ts` | `check:structure` |
| `units.cjs` names only units and files that exist | `check:structure` |
| no second copy of a file the kit ships (by file name) | `check:structure` |
| a function at the top of a file is not written again, under its name or another | `check:practices` |
| no import from another module, or of a folder unit's private file | `arch` |
| no package imports one above it | `arch`; the design system is not read, and depends on no workspace package |
| `components/`, `forms/`, the loose files of `tables/` and undeclared private files import neither the query hooks nor the router | `arch`; one that calls a hook of ours that reads, `check:structure`, which does not look in a unit's private files |
| no unused file, dependency or exported value | `check:unused`; types are not seen, and a class member that only specs read is `check:practices`' to find |
| no `useMemo`, `useCallback` or `memo` outside `hooks/` | Biome |
| no component the React Compiler skips | `check:compiler`: alone it lists, in `ci:local` it fails |

| Rule | How a reviewer tells |
| --- | --- |
| a rule of the product is in the domain package | question 1 above |
| a hook covers one interaction, no more and no less | read what must fail together |
| what one unit uses is in that unit, not the module's shared folders | `git grep` its importers |
| a helper is not written twice in other words, or inside another function | search by what it does |
| no component takes a prop only to forward it | read its props |
| state is in the lowest component that reads it | `*-render.spec.tsx` where cost matters |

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
  excepted. The two files from before the rule are in `.dependency-cruiser.cjs`,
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
only in the folders and files that `scripts/checks/frontend/structure/apps.mjs`
names, what may sit in `src/lib/`, and where a query is subscribed.
`scripts/checks/frontend/structure.mjs` lists the rules.

`pnpm check:practices`: the rules of `.agents/rules/` that a script can see (a bare
control, a ternary inside another, a late answer that wins). `scripts/practices/`
is the list, a folder for each area.

`pnpm check:unused` (knip) — no unused file, dependency or export here or in
the frontend packages.

Biome (`overrides` in `biome.json`) — no `useMemo`, `useCallback` or `memo`
outside `hooks/`, through the React namespace either, and no nested components.

## What is deliberately per-app

`src/lib/` holds configuration, never helpers: `oppenheimer.ts`, `auth-client.ts`,
`nav.ts`, `console.ts`. `check:structure` holds the list.

- **`oppenheimer.ts`** — `OppenheimerApp.create({ modules: consumerModules })` with the
  kit's `LocalStorageService` and `createWebAnalyticsClient()`. Loading the
  consumer modules is what makes this app that product.
- **`auth-client.ts`** — the Better Auth browser client. `signUp` actually
  creates an account here, and `signInSocial` passes
  `requestSignUp: intent === 'sign-up'` so only `/register`, and `/desktop-sign-in` for the
  desktop app, lift the API's `disableImplicitSignUp`. Its `errorCallbackURL` returns to the screen the reader started on,
  and `getSession` consumes `public/session-preload.js` when the API is
  same-origin.
- **`nav.ts`** — the destination the kit's shell reads (`/sessions/new`), the
  account menu's links, and where a bot's chat opens in each section
  (`botChatDestination`). The console's own destinations are its rail
  (`sessions/lib/rail-landing.ts`), which also picks where `/` lands. A row that
  needs a permission takes its `policies` from `ENDPOINT_POLICIES` in
  `@oppenheimer/shared/permissions`, keyed by method and route
  (`ENDPOINT_POLICIES['GET /tokens']`), never a literal rule list.
- **`console.ts`** — which of the console's dialogs is up and which list stands
  beside the rail, for the units of different modules that ask for them.

The query client is a provider, not a lib file: `src/providers/query-provider.tsx`
applies the kernel's persistence policy with `CONSUMER_PERSISTED_FEATURES`,
and `src/providers/oppenheimer-provider.tsx` puts `app` in context.
