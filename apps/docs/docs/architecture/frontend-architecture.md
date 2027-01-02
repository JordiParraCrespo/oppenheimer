---
sidebar_position: 2
---

# Frontend Architecture

`packages/frontend` is what the console (`apps/web`) loads below its routes.
It is split twice, and the two splits answer different questions.

## The two splits

**By product, for logic.** An entity, a repository, a service or a query hook
belongs to the kernel every app loads or to the product the app is. **By
platform, for UI and glue.** A component, a hook over a browser API or an i18n
bootstrap belongs to the platform kit.

| Package                   | Name                      | Holds                                                                                                  |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `packages/frontend/core`      | `@oppenheimer/frontend-core`      | The kernel: `auth`, `users`, `user-settings`, `capabilities`, `feature-flags` and the rest of its `src/modules/`, the InversifyJS container (`OppenheimerApp`, `TOKENS`), `validation/` |
| `packages/frontend/consumer`  | `@oppenheimer/frontend-consumer`  | The product (`sessions`, `hosts`, `projects`, `bots`, `tasks` and the rest of its `src/modules/`) and the account chrome (`organizations`, `profile`, `permissions`) |
| `packages/frontend/api-client`| `@oppenheimer/api-client`         | The typed client generated from the API's OpenAPI spec                                                |
| `packages/frontend/web`       | `@oppenheimer/frontend-web`       | The web platform kit, by concern: `shell`, `auth`, `layout`, `forms`, `theme`, `i18n`, `chat` and the others in its `src/index.ts` |
| `packages/frontend/mobile`    | `@oppenheimer/frontend-mobile`    | The Expo platform kit, under the same rules                                                           |

Imports run one way:

```
shared ─► core ─► consumer ─► apps/web
design-system/web ─► frontend/web kit ─► apps/web
```

A product package imports the kernel, `@oppenheimer/shared` and `@oppenheimer/api-client`,
never a kit. A kit imports its design system and the kernel, never a product
and never an app. An app imports exactly one product package, one kit and one
design system, each by its package name. Inside a product package, `modules/`
never imports `react/`: the React bindings sit on top of the domain and read it
through the container.

Two placements are never valid. Logic in the platform kit belongs to no
product and cannot be tested without a DOM; UI in a product package would pull
`react-dom` into code that has no platform. Something that seems to need either
is two things glued together — the hook goes down to the product package, the
component sideways to the kit.

## Inside the console: routes compose, modules contain

The console is its routes, its modules and a small `lib/`. A module is named
after one of the kernel or of the product package (or is `public`, the pages
that render no entity), and groups its files by the view that owns them:

```
apps/web/src/<module>/
├── screens/      # what a route mounts
├── tables/       # a folder per table; the files beside them are the parts tables share
├── dialogs/      # one dialog per unit, owns its mutation
├── forms/        # a form several units use; props in, onSubmit out; never fetches
├── <unit>/       # a pane or a control outside those families: <unit>/<unit>.tsx
├── components/   # entity UI several units use; props only; never fetches
├── hooks/        # use-*.ts several units use
├── lib/          # types, mappers, search schemas; no JSX
└── __tests__/
```

- A unit is one file in a family, or a folder entered through the file with its
  name. It keeps its private components beside the entry, its hooks in its
  `hooks/` and its helpers in its `lib/`.
- Outside a folder unit, only its entry and its skeleton are imported. Inside
  it, only the entry and its hooks read data or the router; the rest take
  props. `apps/web/units.cjs` lists the exceptions.
- Modules never import each other. What two of them need moves to the kit when
  the second consumer appears.
- A route file mounts screens and other units and stays under 120 lines.
- There is no `index.ts` inside a module; a route imports the screen by path.

## Render rules

- State lives in the lowest component that reads it; a page holds only what two
  siblings share.
- Subscribe at the leaf: `useWatch` and `useFormState` take `control` in the
  component that shows the value, and `select` narrows a query to what a row
  renders.
- One component per file.
- No effects: nothing in the console calls `useEffect`. A value is derived in
  render, an action happens in its handler, and a few shared hooks
  (`useGlobalEvent`, `useElement`, `useSubscription`, `useTimeout`,
  `useOncePer`) cover what React cannot do.
- The React Compiler is on in every app, so no manual `useMemo`, `useCallback`
  or `memo` outside `hooks/`.

## How an app assembles itself

`apps/<app>/src/lib/oppenheimer.ts` is the composition root, and the modules it loads
are what make the app the product it is:

```typescript
export const app = OppenheimerApp.create({
  apiBaseUrl,
  storage: new LocalStorageService(),      // from the kit
  authClient: webAuthClient,               // lib/auth-client.ts
  analytics: createWebAnalyticsClient(),   // from the kit
  modules: consumerModules,                // the product package
});
```

`OppenheimerApp` binds the kernel's modules and then whatever `modules` the app
passes. `OppenheimerProvider` puts the app in context and `useOppenheimerApp()` reads it.
The kernel only knows kernel services, so a product resolves its own through a
wrapper over the same container: `useConsumerApp()`. A
product query hook reads `useConsumerApp().organizations` the way a kernel hook
reads `useOppenheimerApp().auth`.

The query cache follows the same shape. The kernel ships the policy
(`defaultQueryClientOptions`, `createQueryPersistOptions`,
`shouldDehydrateQuery`); the app supplies the platform's persister and names
the product's features that may be stored:

```typescript
createQueryPersistOptions(__APP_VERSION__, {
  persistedFeatures: CONSUMER_PERSISTED_FEATURES,
});
```

Nothing else is stored, unless one read opts in with `meta: PERSIST_META`.

See [React Query Keys](./query-keys.md) for the key convention and the
persistence policy.

## The checks

- `pnpm arch` — dependency-cruiser in every frontend package and app: no
  cycles, `domain-knows-no-react`, `products-never-meet`,
  `domain-knows-no-platform`, `kit-knows-no-product`, `modules-are-islands`,
  `modules-below-routes`, `routes-mount-units`, `module-components-stay-pure`,
  `module-lib-stays-pure`, `one-product-per-app`, and what each unit keeps
  private.
- `pnpm check:structure` — module names against the domain packages, no code of
  the console outside its routes, its modules and what starts them, the layout of
  a module, calls to an effect, the route line cap, and app files whose basename
  the kit already ships.
- Biome — nested component definitions, and the
  manual memo imports the React Compiler makes unnecessary.
- `pnpm check:practices` — the written rules that a script can see in the code: a
  bare control, a nested ternary, markup that decides, a late answer that wins.
  `scripts/practices/` is the list, a folder for each area.

The full rules are `.agents/rules/frontend-architecture.md` and
`packages/frontend/ARCHITECTURE.md`.

## Accounts and the workspace (web)

The console's account flows sit under `apps/web/src/routes`:

| Route | What it does | Module |
| --- | --- | --- |
| `/login`, `/register` | Email/password plus the social providers the deployment exposes. Of the two, only `/register` passes the sign-up intent; a provider identity with no account here is refused on `/login` (`?error=signup_disabled`) and redirected to `/register`. | `auth` |
| `/desktop-sign-in`, `/desktop-sign-in/finish` | Google and GitHub sign-in for the desktop app: the page it opens in the system browser, and the one its own window finishes on. | `auth` |
| `/forgot-password`, `/reset-password` | Requests a reset link and consumes it; the link's `token` and any `error` come in through the search params. | `auth` |
| `/onboarding` | The steps a new account goes through: its workspace, GitHub, a first host. `WorkspaceGate` also sends here an account whose workspace was not made at sign-up. | `organizations`, `installations`, `hosts` |
| `/settings/profile` | The signed-in user's own account. | `profile` |
| `/settings` | Goes to `/settings/profile`. Every other section is a route of its own beside it (`hosts`, `repositories`, `model-providers`, `memory`…), under `apps/web/src/routes/_authenticated/settings/`. | the section's module |
| `/oauth/consent` | The consent screen an OAuth client is sent to. | `auth` |

The rows of the kit's sidebar and command palette are in `apps/web/src/lib/nav.ts`.
No row is gated today: a workspace is personal, so its owner reaches everything
in it. A row that needs a permission takes its policies from
`ENDPOINT_POLICIES` in `@oppenheimer/shared/permissions`, the catalog the API's
`@CheckPolicies` decorators are asserted against, and the kit's shell filters
it with the caller's ability.
