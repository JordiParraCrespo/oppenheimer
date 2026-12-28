# Frontend Architecture — two splits, one direction

`packages/frontend` is what the console (`apps/web`) loads below its routes.
It is split twice, and the two splits answer different questions.

This document is the source of truth for the tier. The machine-checked rules
in each package's `.dependency-cruiser.cjs` (built from
`packages/tsconfig/depcruise/*.cjs`), `scripts/check-frontend-structure.mjs` and
the scoped rule file `.agents/rules/frontend-architecture.md` enforce what is
described here. When they disagree, fix the code or update both together.

## The two splits

**By product, for logic.** An entity, a repository, a service or a query hook
belongs to the kernel or to a product. `core` is the kernel every app loads: the signed-in session and user, their
settings, what the deployment can do, analytics and feature flags, with the
InversifyJS container (`OppenheimerApp`, `TOKENS`) and `validation/`.
`consumer` is the console's product plus the account chrome it keeps
(`organizations` as the personal workspace, `profile`, and `permissions`, the
catalog OAuth consent names scopes from). Each package's modules are the
directories under its `src/modules/` — that is the list, and `pnpm
check:structure` reads it; the kernel's `core/` there is its own wiring, and no
module of an app takes its name. An app loads exactly one product package, and
the kernel never imports it.

**By platform, for UI and glue.** A component, a hook over a browser API, an
i18n bootstrap belong to a platform kit. `web` is the web kit (`shell`,
`auth`, `layout`, `forms`, `theme`, `chat` and the others its `src/index.ts`
lists) and `mobile` the Expo one, held to the same rules. A kit is organised by
concern, each concern with the kind directories that its kit has: `components/`,
`hooks/` and `lib/`, in the web kit also `dialogs/`, and in the phone's `auth`
also `forms/` and `screens/`.

The split by product keeps logic free of the DOM and testable without one;
the split by platform keeps UI out of the packages that hold the domain.
Logic is written once, below any platform; UI is written once per platform,
above the product.

```
packages/frontend/
├── core/        @oppenheimer/frontend-core      modules/ react/ di/ validation/
├── consumer/    @oppenheimer/frontend-consumer  modules/ react/ di/
├── api-client/  @oppenheimer/api-client         generated from the API's OpenAPI spec
├── web/         @oppenheimer/frontend-web       <concern>/{components,dialogs,hooks,lib}/
└── mobile/      @oppenheimer/frontend-mobile    <concern>/…, the Expo kit
```

## The placement grid

| What it is | Used by | Goes in |
| --- | --- | --- |
| Logic: entity, repository, service, query hook | every app (session, users, settings) | `core` |
| Logic | the product | `consumer` |
| UI or glue | more than one module of an app | `web` |
| A primitive: a button, a field, a dialog frame | | `packages/frontend/design-system/web` |
| Everything else | one module | a unit of `apps/web/src/<module>/` |

Two cells are never filled. **Logic in a platform kit**: it would be tied to
the DOM and invisible to the product's tests; `kit-knows-no-product` and the
kit's dependency list (the kernel only) hold this. **UI in a product package**:
a component needs `react-dom`, and the product package holds no platform code;
`domain-knows-no-platform` holds this. When something seems
to need one of these cells it is two things glued together: the hook goes down
to a product package and the component sideways to the kit, and the unit
that needed both composes them.

## Dependency direction

```
     @oppenheimer/shared      @oppenheimer/api-client
               │                        │
               └───────────┬────────────┘
                           ▼
              @oppenheimer/frontend-core          design-system/web
                           │                             │
                           ▼                             ▼
          @oppenheimer/frontend-consumer      @oppenheimer/frontend-web
                           │                             │
                           └──────────────┬──────────────┘
                                          ▼
                                      apps/web

   shared ─► core ─► consumer ─► apps/web
   design-system/web ─► frontend/web kit ─► apps/web
```

- A product package imports the kernel, `@oppenheimer/shared` and
  `@oppenheimer/api-client`. Never a kit.
- A kit imports its design system and the kernel. Never a product, never an
  app. A component that needs a product hook belongs to a module of the app, not kit.
- An app imports one product package, one kit and one design system, each by
  its package name.
- Inside a domain package, `modules/` never imports `react/`; the React
  bindings sit on top of the domain and read it through the container.
- A product's `modules/` and `di/` import the kernel as
  `@oppenheimer/frontend-core/kernel`, the entry that loads without React. The
  root is that entry plus `/react`.

## How an app assembles itself

The app's `lib/oppenheimer.ts` is the composition root, and loading a product's
modules is what makes the app that product (`apps/web/src/lib/oppenheimer.ts`):

```ts
export const app = OppenheimerApp.create({
  apiBaseUrl,
  storage: new LocalStorageService(),      // from the kit
  authClient: webAuthClient,               // lib/auth-client.ts
  analytics: createWebAnalyticsClient(),   // from the kit
  modules: consumerModules,                // the product package
});
```

`OppenheimerApp` binds the kernel (`createCoreModule`, `AuthModule`,
`CapabilitiesModule`, `FeatureFlagsModule` and the others in
`core/src/di/oppenheimer-app.ts`) and then whatever `modules` the app passes. `OppenheimerProvider` puts the app in
context; `useOppenheimerApp()` reads it. The kernel only knows kernel services, so a
product resolves its own through a wrapper over the same container:
`ConsumerApp.for(app)` behind `useConsumerApp()`. A product query hook reads `useConsumerApp().sessions`
the way a kernel hook reads `useOppenheimerApp().auth`.

The query cache follows the same shape. The kernel ships the persistence
policy (`defaultQueryClientOptions`, `createQueryPersistOptions`,
`shouldDehydrateQuery`); the app supplies the platform's persister and names
the product's features that may be stored:

```ts
createQueryPersistOptions(__APP_VERSION__, {
  persistedFeatures: CONSUMER_PERSISTED_FEATURES,
});
```

## Kernel contracts

The kernel never imports the product, so what the kernel defines for every
product to follow is an export, not an import:

- `createQueryPersistOptions` stores only what is allowed: the kernel's own
  plain-data features (`featureFlags`, `capabilities`, in
  `KERNEL_PERSISTED_FEATURES`), the product's (`CONSUMER_PERSISTED_FEATURES`
  in `consumer/src/react/persistence.ts`, which the app passes through
  `persistedFeatures`), and a read that opts in with `PERSIST_META`. A new
  feature is not stored until it is listed.
- `user-settings` is a kernel module, not a consumer one, because applying
  the saved theme and locale on mount is not product logic
  (`useApplyUserSettings` in the web kit reads `useUserSettings`).
- `TOKENS` in a product package spreads the kernel's, so a product service
  injects `TOKENS.AnalyticsService` and `TOKENS.OrganizationsRepository`
  through one object.

## Promotion paths

Nothing moves before its second consumer appears; nothing is written twice.

- **App module → kit**: a second module needs the component or hook. It moves to the concern it belongs to, is exported from that
  concern's `index.ts`, and the modules import it from the package name.
  `pnpm check:structure` rejects an app file whose basename the kit ships.
- **Kit → design system**: it is a primitive (a button, a field, a dialog
  frame) and carries no product or kernel knowledge.
- **Product → kernel**: the module or the query key is not product logic —
  every app would need it. The module moves to `core/src/modules/`, its tokens to the kernel
  `TOKENS`, its getter to `OppenheimerApp`; a shared key alone goes to
  `core/src/react/query-keys.ts`.

## Add a module to a product package

`sessions` in `packages/frontend/consumer` is the reference. For a module
`things` in the consumer package:

1. `src/modules/things/thing.entity.ts` — plain classes with readonly fields,
   as the UI needs them (`OrganizationEntity`). A wide one is made from named
   props through `assignProps` (`SessionEntity`), never a long positional list.
2. `src/modules/things/things.errors.ts` — client-side fallbacks, `as const
   satisfies Record<string, ErrorDefinition>`, codes `THINGS_CLIENT_001…`.
   They apply only when the API sent no problem document; `toAppError` keeps
   the server's `code` otherwise.
3. `src/modules/things/things.repository.ts` — `@injectable()`, each
   method one `callApi(ThingsErrors.X, async (api) => …)` that calls
   `heyApiSdk` through `api.body` / `api.result` and maps DTOs to entities.
   The mapping is functions at the top of the file; once it outgrows them it
   moves to `<name>.mappers.ts` beside it, as `bots` has.
4. **A service only when there is a use case to hold.**
   `src/modules/things/things.service.ts` — `@injectable()`, injects the
   repository through `TOKENS.ThingsRepository` — exists when a method does
   more than call the repository: combines two calls (`sessions`' start
   progress), owns a stream (`openStream`), or holds a rule
   (`organizations.claimPersonalWorkspace`). A module whose every method
   would be `return this.repository.same(…)` has none, and the hooks call the
   repository: projects, installations and automations are that shape. `hosts`
   has both: the repository for its reads and writes, and a service that dials
   a host's desktop. A service that only forwards is a second place to add every
   method, and Inversify already lets a test swap the repository.
5. `src/modules/things/things.module.ts` — a `ContainerModule` binding
   `TOKENS.ThingsRepository` (and `TOKENS.ThingsService`, if there is one) in
   singleton scope.
6. `src/modules/things/index.ts` — export the entity, the module, and the
   repository or service `ConsumerApp` hands out; add `export * from
   './things'` to `src/modules/index.ts`. The error catalog stays unexported
   until an app reads it: `pnpm check:unused` fails on an export nothing
   imports.
7. `src/di/tokens.ts` — add the `ThingsRepository` symbol (and
   `ThingsService`) next to the spread kernel `TOKENS`.
8. `src/di/consumer-app.ts` — push `ThingsModule` into `consumerModules` and
   add a `get things()` getter on `ConsumerApp` returning the service, or the
   repository when there is none. The hooks read `app.things` either way.
9. `src/react/things.keys.ts` — `thingsKeys` (every key derived from
   `all: ['things']`), alone in its file so the persistence list (or anything
   else on the entry) can name it without loading the hooks;
   `src/react/things.queries.ts` — the query hooks over `useConsumerApp()`, and
   one `mutation({ run, invalidates, update })` for each write (`./mutation`),
   which invalidates by prefix. A write that needs an `onMutate` or `onError` of
   its own is a `useMutation` with `...withCacheOnSuccess(options, update)`.
10. `src/react/index.ts` — export by name the hooks the app imports. The key
    factory stays in its file: nothing outside the package names a key, and
    `pnpm check:unused` fails an export nobody imports.
11. Nothing to do for storage: a module's reads are not persisted unless
    its prefix is in `CONSUMER_PERSISTED_FEATURES`
    (`src/react/persistence.ts`), which only plain data that is safe in a
    browser joins.

Then `apps/web/src/things/` may exist: `pnpm check:structure` allows
an app module's name only once a module of the kernel or of the app's product
package carries it.

## Add a concern to a kit

The kit's own `ARCHITECTURE.md` (`web/ARCHITECTURE.md`) has the full
cookbook. In short: create
`src/<concern>/` with only the kind directories it needs (`components/`,
`hooks/`, `lib/`, and in the web kit `dialogs/`), give it an `index.ts` that names what is
public, add `export * from './<concern>'` to `src/index.ts`, place the concern in one of the
`leaves`, `middle` or `top` lists of the kit's `.dependency-cruiser.cjs`, and add its row,
what it holds and its layer, to the table in the kit's `ARCHITECTURE.md`.

## What the checkers enforce

`pnpm --filter <pkg> arch` runs dependency-cruiser with one of three factories
in `packages/tsconfig/depcruise/`.

`frontend-domain.cjs` (`core`, `consumer`):

- `no-circular` — no import cycles.
- `domain-knows-no-react` — `src/modules/` never imports `src/react/`,
  `react`, `@tanstack/react-query` or the package's own root, which is both.
- `kernel-without-react` (consumer) — `modules/` and `di/` import the kernel
  as `@oppenheimer/frontend-core/kernel`, never its root or `/react`.
- `repositories-call-the-api` — `src/react/` never imports the API client; a
  repository in `modules/` calls it.
- `kernel-knows-no-product` (core) — the kernel never imports a product.
- `products-never-meet` (consumer) — a product never imports another product
  package; a meeting point is a kernel contract.
- `domain-knows-no-platform` — nothing imports a kit, `react-dom`,
  `@tanstack/react-router`, `react-native` or an `expo-*` package.
- `one-api-client` — the API is called through `@oppenheimer/api-client`'s
  root, which exports `heyApiSdk` and nothing else that calls it; never a
  path into its `src/`. The SDK's function names come from the API's
  operation-id factory (`apps/api/src/openapi-document.ts`). Better Auth's routes under
  `/api/auth` are not in the SDK: they go through the Better Auth client
  (`modules/auth/auth.client.ts`).

`frontend-kit.cjs` (`web`, `mobile`):

- `no-circular`.
- `leaves-stay-leaves` — a leaf concern never imports a middle or top one.
- `leaves-import-no-leaf` (`mobile`) — a leaf concern never imports another leaf.
- `middle-below-top` — a middle concern never imports a top one, nor another
  middle one.
- `concern-has-a-layer` — a concern is in one of the kit's three lists.
- `concerns-meet-at-their-index` — a concern imports another only through
  that concern's `index.ts`, never through the kit's own root.
- `lib-has-no-jsx` — a concern's `lib/` imports `react` and `react-dom` for types only.
- `kit-knows-no-product` — nothing imports a product package or the API client.
- `kit-knows-no-app` — nothing imports `apps/`.
- `resolves` — every import leads to a file, so none goes by an app's alias.

`frontend-app.cjs` (`apps/web`, `apps/mobile`): `no-circular`,
`one-product-per-app`, `kit-through-its-entry`, and the rules of the app's own
layout, listed under "What the checkers enforce" in
[`apps/web/ARCHITECTURE.md`](../../apps/web/ARCHITECTURE.md) for the console's
modules and their units, and in
[`apps/mobile/ARCHITECTURE.md`](../../apps/mobile/ARCHITECTURE.md) for the phone
app's features.

`pnpm check:structure` (`scripts/check-frontend-structure.mjs`) checks the
shapes the cruiser cannot: module names against the domain packages' lists, that
an app has its code in its routes, its modules and what starts them, the layout
of the console's modules and the kind directories of the phone app's features and
of a kit's concern, what a file of a kind is (a `use-*` name in `hooks/`, no
markup in `lib/`, specs in `__tests__/`, dialogs in `dialogs/`), the `index.ts`
of a concern with no other file beside it, that nothing the console loads calls an
effect, the route line cap, app files the kit already ships, a query a
screen holds for one child, a form or a component that calls a hook which
reads, two components in one app file, a component that never says its Suspense
read failed later, TanStack's own
`useQuery` in a package's React layer (the core's shares entities), a
`refetchInterval` anywhere but the product package's `live-poll.ts`, a ternary
inside another, a call to an effect in the console or the packages below it (the
design system and the phone app are exempt), and that
every package here carries a `README.md`, an `AGENTS.md` linking a rule file,
and — for the tier and the kits — an `ARCHITECTURE.md`.

`pnpm check:unused` (knip, `knip.json`) fails on an unused file, dependency or
export in `apps/web` and the `core`, `consumer` and `web` packages, checked through the barrels, so a
package exports what the app imports. A documented kernel contract with no
caller yet carries `/** @public <why> */` on its barrel line. The rule is "Nothing is kept for later" in
`.agents/rules/frontend-architecture.md`.

`pnpm check:practices` (`scripts/practices/`) fails the breaks of `.agents/rules/`
that a script can see: markup that decides, a late answer that wins, a lost focus
ring.
