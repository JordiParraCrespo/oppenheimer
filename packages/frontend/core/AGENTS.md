# @oppenheimer/frontend-core — Agent Instructions

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) first.

The kernel every frontend app loads: the logic that is no one product's, the
InversifyJS container the product package extends, and the React bindings over it.
The layer model is [`../ARCHITECTURE.md`](../ARCHITECTURE.md).

## Where things go

- A new kernel module `things` → `src/modules/things/` with
  `thing.entity.ts`, `things.errors.ts`, `things.repository.ts`,
  `things.module.ts` and `index.ts` — plus `things.service.ts` only when a
  method does more than call the repository (`../ARCHITECTURE.md`, step 4); then
  `export * from './things'` in `src/modules/index.ts`, the tokens in
  `src/di/tokens.ts`, the `ContainerModule` in `OppenheimerApp.create`
  (`src/di/oppenheimer-app.ts`) and a `get things()` getter beside `get auth()`.
  A module belongs here only when it is not product logic — every app would
  need it (session, users, settings); otherwise it goes to `../consumer`.
- A new query hook → `src/react/<module>.queries.ts` next to its key factory
  (every key derived from `all`), then exported by name from
  `src/react/index.ts`. `src/modules/` never imports `src/react/`. A
  mutation hook is `defineMutation(useApp)({ run, invalidates | update })`
  (`src/react/mutations.ts`), or, when it needs its own `onMutate` or
  `onError`, `useMutation` with its cache update through
  `withCacheOnSuccess(options, update)` — never a hand-written `onSuccess`
  beside `...options`: spread in the wrong order, a caller's `onSuccess`
  replaces it.
- An export code without React needs → `src/di/` or `src/modules/`, which
  `src/kernel.ts` (`/kernel`) carries. `src/react/` reaches only `/react` and
  the root. The consumer's `without-react.spec.mjs` loads the built `/kernel`
  with the peers absent.
- A key that is a kernel contract, one a product must name without the
  kernel importing it → `src/react/query-keys.ts`, not a product package.
- A feature whose reads may be kept in storage → add its key prefix to
  `KERNEL_PERSISTED_FEATURES` in `src/react/persistence.ts`. Beside the
  product's own list and a read marked `PERSIST_META`, nothing else is stored, so a
  private feature needs no entry. Only plain data qualifies: a
  restored entity has lost its class and its `Date`s.
- A translated message for a Zod issue → `src/validation/zod-error-map.ts`
  plus every locale in `@oppenheimer/translations`; for an API error code,
  `errors.byCode.<CODE>` in every locale, resolved by
  `createErrorMessageResolver` in `src/modules/core/error-message.ts`.

## Before pushing

```bash
pnpm --filter @oppenheimer/frontend-core lint
pnpm --filter @oppenheimer/frontend-core test
pnpm --filter @oppenheimer/frontend-core arch
pnpm --filter @oppenheimer/frontend-core build   # the apps import dist/, so build after changing exports
```

## Patterns agents get wrong

- Importing a product package from here. The kernel never imports
  `@oppenheimer/frontend-consumer`; what a product builds on is an export of
  this package. `kernel-knows-no-product` fails otherwise.
- Reaching for `react-dom` or `@tanstack/react-router`, or importing a
  platform kit. The kernel holds no platform code; `domain-knows-no-platform`
  fails.
- Putting a component here. There is no UI in a domain package — it goes to
  `../web`, and the hook it needs stays here.
- Adding a module here because the product needs it now. It goes to the
  product package and is promoted only when it turns out not to be product
  logic.

See [`.agents/rules/frontend-architecture.md`](../../../.agents/rules/frontend-architecture.md).
