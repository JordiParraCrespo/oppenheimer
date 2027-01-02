# @oppenheimer/backend-ddd

Domain-Driven Hexagon building blocks for the API. Framework-agnostic — it has
**no NestJS dependency** — so the domain layer stays pure. (TypeORM is a
dependency only of `./persistence`: the repository base, versioned writes and
the outbox. `./domain` and `./paging` do not load it.) `Result`-based error
handling comes from [`oxide.ts`](https://github.com/traverse1984/oxide.ts).

See [`apps/api/ARCHITECTURE.md`](../../../apps/api/ARCHITECTURE.md) for how these
pieces fit the layer model, and `.agents/rules/nestjs-architecture.md` for usage
rules.

## What's inside

- **Tactical patterns**: `Entity`, `AggregateRoot`, `ValueObject`, and their
  prop/ID types (`AggregateID`, `BaseEntityProps`, `CreateEntityProps`,
  `DomainPrimitive`, `Primitives`). `Entity`, `AggregateRoot` and `DomainEvent`
  take the type of the id as well (`AggregateRoot<BotProps, BotId>`).
- **`newId()`**: a new random id, of the type the place it goes to expects.
- **CQRS bases**: `CommandBase`, `QueryBase`, `DomainEvent` (+ their metadata/props types).
- **Ports**: `RepositoryPort` (`insert`, `save`, `findOneById`, `delete`),
  `Paginated`.
- **Mappers**: `PersistenceMapper`, `ResponseMapper` and `Mapper`, which is
  both ([which one](#which-mapper-contract)).
- **Repository base**: `TypeOrmRepositoryBase`, the port's four methods for a
  non-tenant TypeORM adapter (map, write through `writeWithEvents`, map back;
  `idColumn` for a table keyed by something other than `id`). `delete` stages
  its events only when it removed the row. Tenant-scoped adapters use
  `ScopedRepositoryBase` from `@oppenheimer/backend-authz` instead.
- **Optimistic concurrency, the default write of an existing aggregate**:
  `VersionedAggregateRoot` (carries the row's version), `writeVersioned`
  (one `UPDATE … WHERE id AND version` that bumps it, or throws
  `VersionConflictException`), `TypeOrmRepositoryBase.saveVersioned` (the
  same inside `writeWithEvents`), and `retryOnVersionConflict` for the
  handler that decides again on a fresh read.
- **Closed sets in SQL**: `sqlList(values)`, the inside of `IN (…)`, so an
  entity's CHECK, or the states a query reads, come from the set's own constant.
  It escapes nothing: only for our own constants, never for a value from outside.
- **Constraint violations**: `uniqueViolationOf(error)` and
  `foreignKeyViolationOf(error)`, the name of the constraint a refused write
  broke, or `null` when it failed for another reason. A repository compares it
  with the constraint it expects and rethrows the rest. `isRefusedStatement(error)`
  tells a statement Postgres refused, and would again, from a database that is away.
- **A limit on sends**: `claimSend` takes a send's place under a limit before it
  goes, one account at a time, so sends made at once cannot pass it together;
  `mayHaveGone` says whether a send that ended keeps its place. The claim table
  is the module's own.
- **Exceptions**: `ExceptionBase`, `NotFoundException`,
  `ConflictException`, `VersionConflictException`, `ArgumentInvalidException`, `ArgumentNotProvidedException`,
  `ArgumentOutOfRangeException`, `PayloadTooLargeException`.
- **Share addresses**: `generateShareSlug()`, the unguessable part of a public link.
- **Transactional outbox**: `OutboxService` (`transaction(fn)` runs a
  multi-statement write and wakes the relay after commit when it staged
  anything; stage domain events / BullMQ jobs in the same transaction as the
  aggregate write; claim with
  `FOR UPDATE SKIP LOCKED`; retries with backoff and expiring leases, renewed
  by `extendLease` while a batch is delivered and fenced on the owner; a
  fire-and-forget `wake()`; `deleteProcessedBefore` for retention;
  `OutboxService` is the whole API, and the statements on stored rows sit in
  the internal `OutboxDeliveryRepository`, which no entrypoint exports),
  `OutboxRelay` (a drain loop that runs one drain at a time and folds wakes
  into one more pass, and whose `stop()` waits for the batch being delivered
  and leaves the rest pending, + publisher contract), `OutboxMessageSchema`
  (decorator-free `EntitySchema` for the `outbox_message` table), and
  `TIMESTAMP_COLUMN_TYPE` — `timestamptz`, the type its dates and every date
  column of the API's ORM entities are stored as.
- **Paging**: `keysetPage` and `keysetAfter` (a page of `limit + 1` rows and
  the SQL that resumes after a `KeysetCursor`), `CursorCodec` (the one wire
  cursor, base64url JSON), `isPrintedTimestamptz` (whether a cursor's key is an
  instant Postgres can cast), and
  `keysetCursorOf(allowed, label, { key? })`: a list's `{ s, k, i }` cursor
  scoped by one of `allowed` (a sort, a status, `*` for every status), whose
  `decode` checks the id is a uuid, the key holds no NUL (Postgres refuses it)
  and passes `key` when given, and the scope is the one asked for, and throws
  `ArgumentInvalidException` with the `label` in its message; `listCursorOf(list, { key? })` is the same cursor
  for a list with no scope, bound to its name. Every keyset list builds its
  cursor on one of them.
- **Utilities**: `RequestContextService`.

## Usage

```ts
import { AggregateRoot, type RepositoryPort } from "@oppenheimer/backend-ddd";
```

Four entrypoints, each with `types`, `import` and `require` (and
`typesVersions` for TypeScript's `node` resolution, which the API compiles
with):

| Entrypoint | Holds | Loads |
| --- | --- | --- |
| `@oppenheimer/backend-ddd/domain` | `Entity`, `AggregateRoot`, `VersionedAggregateRoot`, `ValueObject`, `newId`, `DomainEvent`, `CommandBase`, `QueryBase`, the exceptions, `RepositoryPort`, `Paginated`, `Mapper`, `ResponseMapper`, `RequestContextService`, `loggedError`, `loggedStack`, `rootCauseOf`, `describeError` | Node built-ins only |
| `@oppenheimer/backend-ddd/paging` | the cursor contract: `CursorCodec`, `keysetCursorOf`, `listCursorOf`, `isPrintedTimestamptz`, `KeysetCursor` and the policy types | Node built-ins only |
| `@oppenheimer/backend-ddd/persistence` | `TypeOrmRepositoryBase`, `PersistenceMapper`, `writeVersioned`, `retryOnVersionConflict`, `uniqueViolationOf`, `foreignKeyViolationOf`, `isRefusedStatement`, `sqlList`, `claimSend`, `mayHaveGone`, the outbox, `TIMESTAMP_COLUMN_TYPE`, all of paging (`./paging`, `keysetAfter`, `keysetPage`) | TypeORM |
| `@oppenheimer/backend-ddd` | `./domain` and `./persistence`, so everything | TypeORM |

A domain layer imports `/domain`, and `/paging` in a cursor policy; so does a
package that needs no TypeORM of its own. The root is `export *`, so a class is the same binding whichever
entrypoint it came from and `instanceof` holds across them.
`src/__tests__/entrypoints.spec.ts` holds the split, and
`built-entrypoints.spec.ts` what each built entrypoint loads.

### Which mapper contract

| The mapper | Implements | From |
| --- | --- | --- |
| stores and loads an aggregate, and answers no client from it alone | `PersistenceMapper<Entity, Row>`: `toPersistence`, `toDomain` | `./persistence` |
| only answers a client | `ResponseMapper<Entity, Response>`: `toResponse` | `./domain` |
| does all three in one class; none in the API does | `Mapper<Entity, Row, Response>`, which extends both | `./domain` |

`TypeOrmRepositoryBase` asks for a `PersistenceMapper`, so a repository takes
a mapper with no `toResponse`, and a whole `Mapper` still fits. The three are
types: none loads anything. In the API a new aggregate has two classes, one in
`database/` and one in `dtos/` (`apps/api/ARCHITECTURE.md`, "Mapper").

```ts
import type { PersistenceMapper } from "@oppenheimer/backend-ddd/persistence";

export class RunMapper implements PersistenceMapper<RunEntity, RunOrmEntity> {
  toPersistence(run: RunEntity): RunOrmEntity { /* … */ }
  toDomain(row: RunOrmEntity): RunEntity { /* … */ }
}
```

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
```

## Consumed by

`apps/api`, `@oppenheimer/backend-core`, `@oppenheimer/backend-error-reporting`.
