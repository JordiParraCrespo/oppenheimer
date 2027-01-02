# @oppenheimer/backend-ddd — Agent Instructions

Domain-Driven Hexagon building blocks used by `apps/api`. Framework-agnostic —
depends on nothing in the workspace; `@oppenheimer/backend-core` depends on
this package, not the other way around.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md), [`apps/api/ARCHITECTURE.md`](../../../apps/api/ARCHITECTURE.md),
> and [`.agents/rules/nestjs-architecture.md`](../../../.agents/rules/nestjs-architecture.md).

## Building blocks

```
src/
├── index.ts                    # `.`: export * from ./domain and ./persistence
├── domain.ts                   # `./domain`: the pure bases, no runtime package
├── paging.ts                   # `./paging`: the cursor contract, no runtime package
├── persistence.ts              # `./persistence`: TypeORM, outbox, paging
├── aggregate-root.base.ts      # AggregateRoot base (emits domain events)
├── entity.base.ts              # Entity base
├── new-id.ts                   # newId: a new random id, typed by where it goes
├── value-object.base.ts        # ValueObject base
├── domain-event.base.ts        # DomainEvent base
├── command.base.ts             # CQRS command base
├── query.base.ts               # CQRS query base
├── repository.port.ts          # repository port interface (insert/save/findOneById/delete), Paginated
├── typeorm-repository.base.ts  # non-tenant TypeORM adapter base: the port's four methods over the outbox, saveVersioned (the default), saveIf (conditional write)
├── versioned-aggregate-root.base.ts # VersionedAggregateRoot: the aggregate carries the version its row was loaded at
├── versioned-write.ts          # writeVersioned (UPDATE … WHERE id AND version, else VersionConflictException), retryOnVersionConflict
├── sql-list.ts                 # sqlList: a closed set of ours as the inside of an IN (…), in a CHECK or a query; not escaped
├── constraint-violation.ts     # uniqueViolationOf, foreignKeyViolationOf: the constraint a refused write broke; isRefusedStatement
├── mapper.interface.ts         # PersistenceMapper (toPersistence, toDomain), ResponseMapper (toResponse), and Mapper, which is both
├── outbox/
│   ├── outbox-message.ts       # outbox row types + EntitySchema (outbox_message), TIMESTAMP_COLUMN_TYPE
│   ├── outbox.service.ts       # transaction() + staging (wakes after commit), SKIP LOCKED leasing, retention delete
│   ├── outbox-log.ts           # what the outbox reports: one typed event per fault, rows named by id
│   └── outbox-relay.ts         # coalescing drain loop (wake + poll), publisher contract
├── paging/
│   ├── keyset.ts               # keysetAfter (the row comparison) + keysetPage (limit + 1 → page, next cursor)
│   ├── cursor-codec.ts         # the one wire cursor: base64url JSON; also reads the older `|`-joined form
│   └── keyset-cursor.ts        # keysetCursorOf(allowed, label, { key? }): every keyset list's `{ s, k, i }` cursor, uuid id, key and scope checked, its 400s
├── request-context.service.ts  # request-scoped context
├── exceptions.ts               # domain exceptions
├── describe-error.ts           # describeError: a caught value in one line, as it is
├── logged-error.ts             # loggedError, loggedStack, rootCauseOf: what a log line says of a caught value, bounded and without the data a message quotes
├── guard.ts                    # invariant guards
└── utils.ts
```

## Conventions

- Ships **CommonJS**. Library package (no runtime services to plug in).
- Four entrypoints: `./domain` (`src/domain.ts`, the pure bases), `./paging`
  (`src/paging.ts`, the cursor contract a domain's cursor policy uses),
  `./persistence` (`src/persistence.ts`, TypeORM, the outbox, all of paging)
  and `.` (`src/index.ts`, `export *` of `./domain` and `./persistence`).
  `./domain` and `./paging` load nothing but `node:` built-ins, type-only
  imports aside. A new export goes in `./domain` or `./persistence`, never
  straight in `index.ts`; one that is part of the cursor contract goes in
  `./paging`, which `./persistence` re-exports whole. SQL (`keysetAfter`) and
  the page of rows (`keysetPage`) stay out of `./paging`.
  `src/__tests__/entrypoints.spec.ts` holds the split on the source, and
  `built-entrypoints.spec.ts` what each one loads once built.
- These base classes define the contracts every `apps/api` module extends:
  aggregates, entities, value objects, commands/queries, ports, and mappers.
- A mapper declares the contract it honours: `PersistenceMapper` when it only
  stores and loads, `ResponseMapper` when it only answers a client. In the API
  those are two classes, each in the layer it serves (`apps/api/ARCHITECTURE.md`,
  "Mapper"), and none implements `Mapper`, which is both.
  `TypeOrmRepositoryBase` asks for `PersistenceMapper` and nothing more; keep it
  so. `built-entrypoints.spec.ts` compiles a consumer of each.
- Prefer changing a base here over duplicating patterns in modules — but treat
  the public surface as stable; many modules depend on it.
- The transactional outbox (`outbox/`) is the durability layer for domain
  events and queued jobs: repositories stage rows via
  `OutboxService.stageEvents` / `stageJob` / `stageJobs` **inside the same TypeORM
  transaction** as the aggregate write, opened with `OutboxService.transaction`
  (or `writeWithEvents` for a single write), which wakes the relay after
  commit when something was staged and never after a rollback;
  `OutboxRelay` (hosted by the app) claims rows with `FOR UPDATE SKIP LOCKED`, so replicas lease disjoint rows
  and expired leases are reclaimed. A claimed batch is published concurrently
  (bounded by `batchSize`, settled with `Promise.allSettled`), so rows carry
  no delivery order a listener may rely on. While it delivers a batch the relay renews
  the lease (`extendLease`, a heartbeat at a third of the lease), and the marks
  that end a delivery only touch rows the relay still owns. `wake()` is fire-and-forget: it asks the
  relay for a drain and returns without waiting for delivery; at most one
  drain runs, and wakes during it collapse into one more pass. `stop()` waits for
  the batch being delivered and claims no other. Delivery is at
  least once. `stageJob` takes the correlation id from its caller (a command's
  or an event's `metadata.correlationId`, `null` for a sweep) and never reads
  ambient context; `backlog()` reads how many rows are pending and failed, and
  since when the oldest **due** one has waited (a row scheduled for later is
  not late), in one index-backed statement. `markProcessed` returns the ids it still owned,
  and only those count as delivered. `deleteProcessedBefore` is the retention delete the app
  schedules. The `outbox_message` table is created by a migration in the
  consuming app, mirroring `OutboxMessageSchema`.

## Commands

```bash
pnpm --filter @oppenheimer/backend-ddd build
pnpm --filter @oppenheimer/backend-ddd dev
pnpm --filter @oppenheimer/backend-ddd test
```
