# @oppenheimer/frontend-consumer — Agent Instructions

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) first.

The console's domain on top of `@oppenheimer/frontend-core`: `sessions` (a
worktree with a terminal on a host), `projects` (what sessions belong to),
`hosts` (the machines the user owns), `automations` (saved prompts that
start sessions on a schedule or an event, and the runs they made), `bots`,
`tasks` and the others in `src/modules/` are the product; `organizations`, `profile` and `permissions` are the account
chrome it keeps. `organizations` is the *personal workspace* only — read it,
rename it, create one for an account that has none. Workspaces have no roster:
there is no member or invitation hook
here, on purpose, and the teams slice adds them when it arrives. Platform-free
logic only; the UI that renders it lives in `apps/web` or the web kit. The layer model
and the full "add a module" cookbook are
[`../ARCHITECTURE.md`](../ARCHITECTURE.md).

## Where things go

- A new module `things` → `src/modules/things/` with `thing.entity.ts`,
  `things.errors.ts`, `things.repository.ts`, `things.module.ts` and
  `index.ts` — plus `things.service.ts` only when a method does more than call
  the repository (`../ARCHITECTURE.md`, step 4); then `export * from './things'`
  in `src/modules/index.ts`, the symbols in `src/di/tokens.ts`, and
  `ThingsModule` plus a `get things()` getter in `src/di/consumer-app.ts`.
  Only after that may `apps/web/src/things/` exist —
  `pnpm check:structure` allows an app module the name of a domain module.
- A new query hook → `src/react/things.queries.ts`, keys from
  `thingsKeys` in `src/react/things.keys.ts` (every key derived from
  `thingsKeys.all`), hooks over `useConsumerApp()`, mutations made with
  `mutation({ run, invalidates | update })` (`src/react/mutation.ts`,
  `defineMutation` from `@oppenheimer/frontend-core/react`), invalidating by
  prefix; one that needs its own `onMutate` or `onError` writes `useMutation`
  out over `withCacheOnSuccess`. Export by name from
  `src/react/index.ts` the hooks the app imports. The key factory stays
  unexported from the barrel — `pnpm check:unused` fails an export nothing
  outside reads.
- Nothing is written to storage unless it is listed: plain data (no entity,
  no `Date`) that is safe to keep in a browser → its key prefix in
  `CONSUMER_PERSISTED_FEATURES` (`src/react/persistence.ts`), imported from
  `things.keys.ts`, never from `things.queries.ts`: the console's entry
  loads that list, and a `.queries` import puts every hook in the file on the
  first load (`pnpm check:bundle`). Or one read with `meta: PERSIST_META`.
- Something that is not product logic (every app would need it) → promote it
  to `@oppenheimer/frontend-core` rather than keeping it here.

## Before pushing

```bash
pnpm --filter @oppenheimer/frontend-consumer lint
pnpm --filter @oppenheimer/frontend-consumer test
pnpm --filter @oppenheimer/frontend-consumer arch
pnpm --filter @oppenheimer/frontend-consumer build   # the apps import dist/
```

## Patterns agents get wrong

- Calling `useOppenheimerApp()` in a product hook. The kernel container getter only
  knows kernel services; a consumer hook reads `useConsumerApp().sessions`.
- Adding a member or invitation hook to `organizations` because the API has
  the endpoint. The console has no roster; that surface is the teams slice's.
- Defining a query key or type here that the kernel owns: use the kernel's
  contract from `@oppenheimer/frontend-core/react`.
- Putting a component or a DOM import here. A product package holds no
  platform code; `domain-knows-no-platform` fails.
- Importing the kernel's root (`@oppenheimer/frontend-core`) in `src/modules/`
  or `src/di/`. The root loads React and React Query, which are optional here;
  import `@oppenheimer/frontend-core/kernel`, for types too: `pnpm arch` fails on
  either (`kernel-without-react`), and `src/__tests__/without-react.spec.mjs` on a
  value import. A getter on `ConsumerApp` names its return type, or `tsc` writes
  the root into the declaration.
- Importing `src/react/` from `src/modules/`. Services know nothing of React;
  the bindings sit on top.

See [`.agents/rules/frontend-architecture.md`](../../../.agents/rules/frontend-architecture.md).
