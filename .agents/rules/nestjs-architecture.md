---
paths:
  - "apps/api/**/*"
  - "packages/backend/**/*"
---

# NestJS Architecture Rules

The API (`apps/api`) follows **Domain-Driven Hexagon** architecture. Dependencies
point inward: the domain depends on nothing, the application orchestrates the
domain, and infrastructure/interface adapters depend on the inside. The shared
building blocks live in `@oppenheimer/backend-ddd`.

[`apps/api/CONTRIBUTING.md`](../../apps/api/CONTRIBUTING.md) holds as much as this
file, and no tool loads it by itself. Open the sections your change touches: 2
(another module), 3 (reads), 4 (writes), 6 (events and jobs), 7 (responses), 8
(errors), 9 (logs), 10 (time and money), 11 (cache), 12 (calls outside), 14 (tests).

## Module layout: one shape, enforced

Every module under `apps/api/src/`, one in the `modules/` of another included, is
cut the same way. A directory appears only when it has something to hold — there
are no placeholder layers — but the set of directories is closed, and so is the
set of file names each admits.

**That table lives in one place:
[`apps/api/ARCHITECTURE.md`](../../apps/api/ARCHITECTURE.md), and is executable
as `pnpm check:api-structure`.** Read it there rather than from a copy here —
a second copy is a second thing to update when the contract moves.

Three commands decide whether a module conforms, and they answer different
questions:

```bash
pnpm check:api-structure        # where a file may live, what it may be called
pnpm --filter @oppenheimer/api arch   # what it is then allowed to import
pnpm check:practices            # how the code in it is written, as far as a script can see
```

### There is no `services/`

A "service" is not a layer, and a directory named after one is where a module
goes to stop being a hexagon. When you are about to write one, ask which of
these it is:

| It…                                        | goes in                                        |
| ------------------------------------------ | ---------------------------------------------- |
| decides something from the domain alone     | `domain/<name>.policy.ts` / `.factory.ts`      |
| calls out of the process                    | `infrastructure/<name>.port.ts` + an adapter   |
| is what a route does                        | `commands/<use-case>/` or `queries/<use-case>/`|
| needs ports but no route reaches it         | `application/<name>.{factory,policy,resolver}.ts` |

A policy in `domain/` decides from what it is handed. One in `application/` is the
one way several handlers take a step, and may be handed a port: copy
`sessions/application/launch/require-active-project.policy.ts`.

The same applies to `entities/`, `utils/`, `helpers/`, `common/`, `types/`,
`interfaces/`, `constants/` and `models/`. `pnpm check:api-structure` names
each of them and the question to ask instead. The command handler is
`<use-case>.command-handler.ts` — there is no `.service.ts` either.

### What a handler may import

This is the part that is local to writing code, rather than to laying it out:

- `domain/` imports **only** `@oppenheimer/backend-ddd/domain` and, in a cursor
  policy, `@oppenheimer/backend-ddd/paging` (the package root for types alone:
  it loads TypeORM), `@oppenheimer/backend-authz`, `@oppenheimer/shared`,
  another module's `domain/` and the part of node core that does no input or
  output, which the import rule `domain-does-no-io` lists (`node:crypto`,
  `node:util` and a few more). No `@nestjs/*`, `typeorm`, `oxide.ts` or
  `express`.
- Handlers (`commands/`, `queries/`, `application/`), guards, decorators and
  interceptors inject the **port** via its DI token — never a `*.repository.ts`,
  `*.adapter.ts` or `*.gateway.ts`.
- A command, a query and their handlers name no controller, request DTO, guard,
  decorator or interceptor and nothing of Express, not even with `import type`.
  Neither does `application/`, which names no response DTO and imports no handler
  either. `database/` and `infrastructure/` import no handler, and name no
  controller or request DTO either.
- In a module, only `database/`, `infrastructure/`, `probes/` and its wiring
  name TypeORM or run a statement: a use case hands the `manager` of its
  transaction on to its ports. Only `infrastructure/` (and the auth module's own
  guards) name Better Auth.
- A controller dispatches on the bus and maps; it calls no handler, injects no
  port and never touches `database/` at runtime. It is capped at 110 lines, a
  handler at 120.
- Slices do not import each other's internals. Reusing another slice's
  `*.command.ts` / `*.query.ts` to dispatch is fine.
- A module publishes its `domain/`, `dtos/`, ports, DI tokens, bus messages,
  inbound adapters, resources and ORM entities. Everything else is its own, and
  no module imports a file at the root of `src/`.

### Reads

**Reads that do not depend on each other start together** (`Promise.all`), and
**no query is awaited once per row**: read what every row needs in one
statement, by its ids. The same holds for writes in one transaction: one
`INSERT`, one `UPDATE … FROM unnest(…)`, or `stageJobs`, and no statement in a
loop. A loop over bounded batches is fine.

## CQRS command/query handlers

Use `@nestjs/cqrs`. Each use case is one handler — this is how
single-responsibility is enforced (no god-services).

- Commands extend `CommandBase`, queries extend `QueryBase` (both from `@oppenheimer/backend-ddd`).
- Controllers dispatch through `CommandBus` / `QueryBus`; they never call handlers directly.
- **Commands return only the aggregate id** (or nothing). To return a full DTO
  after a write, dispatch a follow-up query and map the result. The one thing
  that may ride beside the id is what no query can read back because it is
  about this request, not the aggregate. For example, sessions return
  `{ sessionId, hints }`, where `hints` is what the control plane could not do
  just now (`host_offline`). The entity itself never comes back from a command.
- Queries are read-only and may bypass the domain to read optimized models.
- Import `CqrsModule` in the feature module and register handlers as providers.

## Domain layer

- Aggregates extend `AggregateRoot`, entities extend `Entity`, value objects
  extend `ValueObject` (from `@oppenheimer/backend-ddd`). Invariants are enforced in
  `validate()` / value-object constructors — entities are always valid.
- Do **not** redeclare `_id` (or other base fields) in a subclass: under
  `useDefineForClassFields` a subclass field initializer resets the value the
  base constructor set. The base owns `_id`.
- State changes go through domain methods (e.g. `user.updateProfile(...)`),
  which raise domain events via `addEvent(...)`.
- No TypeORM, no NestJS and nothing that does input or output in `domain/`.
- **A handler refuses by asking**: the entity about a status, a `*.policy.ts`
  about a limit on one value. It compares neither itself.
- **A query asks too.** Which states count as open, live or ended is a rule: name
  the group beside the states (`ENDED_TURN_STATUSES`) and hand it to the query, as
  `bot-turn.repository.ts` does with `turn.status IN (:...ended)`. Typed into SQL
  (`status <> 'done'`) it is a second answer, and a state added later is missed
  there. One state by its name, in a claim (`status = 'queued'`), is no group.
- **A lock does not move the rule.** A check that has to hold under one (is the
  project archived) is asked the same way, by the repository or listener, of the
  row it holds, as `ProjectRepository.archiveIfUnused` does. The one exception is
  how many rows there may be: the write counts them, under a lock.
- **Instants go through `Time` and `Duration`** (`@oppenheimer/shared/time`):
  `Time.fromDate(now).subtract(Duration.days(retentionDays))`, never `Date.now() - …`.
  A `Duration` day is 24 hours; a calendar day or month needs the reader's time zone.
- **The time comes from the injected `Clock`, read once.** A handler, resolver,
  listener or processor takes `private readonly clock: Clock`
  (`@oppenheimer/backend-core`), calls `this.clock.now()` once and hands that
  instant to every rule, entity and repository it calls. `domain/` takes it as a
  required argument, `now`, a stamp (`this.setUpdatedAt(now)`) included. Read it
  again only after a wait the work was meant to notice, or inside the retry of a
  versioned write that lost, which decides again on a fresh row (`host-unpair.policy.ts`).
- **Money and exact numbers never go through float arithmetic or `toFixed`.**
  Which helper fits is the table in `apps/api/CONTRIBUTING.md`, section 10.

## Repository ports & adapters

- Define a port interface in `database/<module>.repository.port.ts`, extending
  `RepositoryPort<Aggregate>` from `@oppenheimer/backend-ddd` (`insert`, `save`,
  `findOneById`, `delete`). Lookups return `Option<T>` (from `oxide.ts`), not
  `T | null`. A list is declared on the port that needs it, bounded; the base
  port has none. A port, in `infrastructure/` too, hands out the domain entity
  or a record that it declares itself, never an `*.orm-entity.ts`.
- The TypeORM adapter implements the port, maps domain ↔ ORM via the mapper, and
  stages the aggregate's domain events on the **transactional outbox** inside
  the same transaction as the write (see "Event-driven async processing").
  A non-tenant adapter extends `TypeOrmRepositoryBase` (same package), which
  does exactly that for the four port methods; a tenant adapter extends
  `ScopedRepositoryBase` from `@oppenheimer/backend-authz`.
- A write of several statements runs in one
  `this.outbox.transaction(async (manager) => …)`. There is no repository
  `transaction()` method: a callback that does not receive the manager cannot
  join the transaction.
- Inject the port through a DI token (see `nestjs-di.md`), never the concrete class.

### Writing an existing aggregate: versioned by default

An aggregate whose row more than one writer can change (a person and a
machine, two people, a request and a job) is never written from a copy read
earlier. For a new one the default is a version. Most tables have none, and are
written in one of the two ways further down; an edit is no reason to add one. With
a version:

- the aggregate extends `VersionedAggregateRoot` (`@oppenheimer/backend-ddd`),
  which carries the version the row held when it was loaded; the mapper
  passes `version` both ways;
- the table has `"version" integer NOT NULL DEFAULT 1` (`@VersionColumn` on
  the ORM entity);
- the repository writes it with `writeVersioned(manager, Orm, entity,
  record)` on the manager of the transaction that stages its events (a
  non-tenant repository calls `TypeOrmRepositoryBase.saveVersioned(entity)`,
  which does both), then `entity.markVersionWritten()` after the commit. It is
  one `UPDATE … WHERE id = $1 AND "version" = $2` that bumps the version, and
  a stale copy throws `VersionConflictException` (`GENERIC.VERSION_CONFLICT`,
  409), which rolls back the side rows and events with it;
- the handler decides what a conflict means, in one place: wrap the load,
  the decision and the save in `retryOnVersionConflict(async () => …)`, which
  runs it once more on a fresh read. An idempotent command (unpair, cancel)
  finds the state it wanted and writes nothing; an edit (rename) is made again
  on the current row. When the retry loses too, a handler that faces a person
  answers its module's own code (`HOSTS_009`), one that does not lets the
  generic one through. A client that sends the version it read (`If-Match`,
  `expectedVersion`) gets the conflict without a retry, since the person
  decided on that version.

**TypeORM's `save` is called only on a row the same method has locked; a new row
is `insert`.** `save` writes every column the loaded copy holds, so a copy loaded
before someone else's change puts the old values back: a host renamed from a copy
loaded before it was unpaired came back trusted. `hosts` is the module on
`writeVersioned`; `automations`, `tasks`, `mail` and `bots-chat` version their
rows with their own SQL.

A table with no version column keeps both of two edits in one of two ways:

- **Write only the columns this edit changed.** The entity records them as its
  methods run, and the `UPDATE` sets those and no others
  (`BotRepository.save`, `ProjectRepository.saveSettingsIfActive`). It fits
  fields that do not depend on each other.
- **Change the row as it is now, under its lock.** The port offers
  `edit(id, change)` instead of `save`: the adapter reads the row with a lock,
  runs `change` on it and saves in the same transaction (`UserRepository.edit`,
  `RoleRepository.edit`). It fits a rule that reads what the row holds.

Either way the proof is an integration spec: load two copies, change a
different field on each, save both, and find both changes in the row.

### A transition two writers can race is a conditional write

A versioned write refuses *any* concurrent change, which is what an edit
wants. A claim wants something narrower: it answers who won a transition
(claim a run, resolve a request, stop a session) and lets unrelated writes
through. Two workers, two replicas or a retry can make it at once; both load
the row in the same state, both decide, and only one may apply.

- **The write is conditional on the state the aggregate was loaded in.** The
  aggregate remembers it (`statusAtLoad`, or a version), and the repository
  writes `UPDATE … WHERE id = $1 AND status = $statusAtLoad`.
- **It won only if it affected exactly one row** (`affected === 1`). Zero means
  another writer moved the row first.
- **A loser abandons.** The port method answers `false` (or a named outcome),
  and the handler stops: it reloads if it still has work, and never retries
  the same instance, whose decision was made on a state that no longer
  exists.
- **Events are staged only on a win**, in the same transaction as the write.
  An event from the losing write describes a change that never happened.
- **The winning write marks the aggregate persisted** (`markPersisted()`), so
  a second conditional write in the same attempt (claim, then record the
  attempt) is conditioned on the state the first one stored, not the one it
  was loaded in.

`TypeOrmRepositoryBase.saveIf(entity, condition)` is all of that for a
non-tenant repository whose aggregate is `PersistenceTracked`: one `UPDATE`
on the manager of an `OutboxService.transaction`, whatever the aggregate owes,
staging and clearing the events and calling `markPersisted()` only when it
won, and answering whether it did. It is `protected`, because the condition
names columns: the port exposes the transition (`claim(run): Promise<boolean>`)
and the adapter calls `this.saveIf(run, { status: run.statusAtLoad })`. A
write that is raw SQL (a claim with `FOR UPDATE SKIP LOCKED`, a tenant
repository) follows the same rules by hand.

### A limit, a side effect or a loop is part of the write

Versioned and conditional writes cover one row. The races around them:

- **A cap is counted under the lock that inserts.** "Count,
  then insert if under 50" in two statements lets two requests both see 49. Serialize per owner in the insert's transaction
  (`SELECT … FOR UPDATE` on the owner's row, or
  `pg_advisory_xact_lock(hashtext(owner))`). One
  `INSERT … SELECT … WHERE (SELECT count(*) …) < $cap` is not enough: two at
  once each miss the other's uncommitted row and both insert. A cap kept as a
  counter needs no count: a conditional upsert on its row
  (`bots-chat/modules/places/database/places-usage.repository.ts`).
- **What a save implies happens in the save's transaction, or through the
  outbox.** Revoking the URL a trigger used to have, clearing the code
  a request replaced: done as a call after the commit, a failure leaves the
  two disagreeing.
- **Clearing a pending value is conditional on it still being yours.** A
  failed send that clears "the pending code" can clear a newer request's code: clear `WHERE code = $theOneThisCallCreated`.
- **A claim says what gives it back**: the work done, the work failed, or a
  lease that runs out. It stays when the error may hide a success, or the next
  attempt sends twice.
- **Claim before you classify.** A batch that decides who owns a
  conversation and then wakes on it claims the owner first, or a later
  message in the same batch loses its wake.
- **A loop of writes is one transaction, or reports what it changed.** A
  failure halfway through a bulk update leaves earlier items changed; either
  roll them back or answer with the ones that applied.
- **A slot is held until the work behind it is done.** A concurrency limit
  released when the response headers arrive, before the body is read, lets
  the next request start while this one still streams.
- **An older observation never overwrites a newer record.** A follower's
  view, a replayed event or a recovered flag compares a version or a
  timestamp before it writes.

## Mapper

A mapper is in the layer it serves. The interfaces are `@oppenheimer/backend-ddd`'s:

| Mapper | In | Named | Implements |
| --- | --- | --- | --- |
| rows ↔ domain | `database/` | `<name>.mapper.ts` | `PersistenceMapper<Entity, OrmEntity>` |
| domain → the answer, its page included | `dtos/` | `<name>-response.mapper.ts` | `ResponseMapper<Entity, ResponseDto>` |
| what a vendor answers → our own shape | `infrastructure/` | `<name>.mapper.ts` | nothing |

- `toPersistence()` — domain entity → ORM record (only write columns the app owns)
- `toDomain()` — ORM record → domain entity
- `toResponse()` — domain entity → response DTO (never expose sensitive fields)

`projects/` is the example. No mapper is at a module's root
(`scripts/checks/api/structure/module-root.mjs`).

**Shape-to-shape translation belongs in the mapper, not in handlers.** Any
"copy these fields from representation A into representation B" logic — including
turning a vendor's answer into our own shape, as `OrganizationAuthMapper` does with
Better Auth's — is a mapper method. Handlers orchestrate; they don't
hand-assemble object literals field by field. A mapper may add methods beyond the interface's for these cross-boundary shapes.

**A mapper decides nothing.** It picks no default but the wire's own empty value
(`null`, `''`, `0`, `[]`), compares nothing to name a state, and is handed `now`.
The events an aggregate raises, the entries a request owes its log, what a missing
value means: those are an entity method, a `domain/*.policy.ts` or a
`domain/*.factory.ts`. It imports no `*.domain-event.ts` and stays under 300 lines;
`pnpm check:api-structure` holds both, and no mapper is excused from either.

## Pluggable service pattern (backend packages)

Pluggable backend packages (`@oppenheimer/backend-email`, `-storage`, `-cache`)
follow this pattern:

1. **Abstract class** defines the interface (e.g. `EmailService`)
2. **Concrete implementations** provide behavior (e.g. `ConsoleEmailService`, `ResendEmailService`)
3. **`@Global` DynamicModule** with a factory reads config to select the active implementation

When adding a new pluggable service, follow this same pattern. Never hardcode a
specific implementation in consumer code. (Library packages like
`@oppenheimer/backend-core` and `@oppenheimer/backend-ddd` export building blocks instead —
see `backend-packages.md`.)

## Structured errors (RFC 7807)

Every error response is a **problem document** (`application/problem+json`,
[RFC 7807](https://datatracker.ietf.org/doc/html/rfc7807)) produced by the
global `AllExceptionsFilter`. Each module has an error catalog in
`domain/<module>.errors.ts`, and raises its entries as the named classes its
`application/<module>-errors.factory.ts` builds with `namedCatalogErrors`
(`@oppenheimer/backend-core`). Each is an `AppError`:

```typescript
import { UserNotFoundError } from "../../application/user-errors.factory";

throw new UserNotFoundError({
  detail: `No user with id ${id}`, // specific to THIS request
  extensions: { userId: id }, // extra members on the problem document
});
```

**Title vs detail.** The catalog `message` becomes the problem `title` and must
stay stable per error type — never interpolate request data into it
(`{...UserErrors.NOT_FOUND, message: \`…: ${id}\`}`is the anti-pattern this
replaced). Anything that varies per occurrence goes in`detail`, and anything a
client should act on programmatically goes in `extensions`.

Each catalog entry has a code (e.g. `USER_001`), message and HTTP status; the
code becomes both the `code` member and the problem `type` URI
(`https://oppenheimer.dev/errors#user_001`, base configurable via
`ERROR_TYPE_BASE_URL`). Domain exceptions from `@oppenheimer/backend-ddd` (e.g.
`ArgumentInvalidException`, `NotFoundException`) carry their own `httpStatus`
and surface through the same filter. Validation failures list every rejected
field in `invalidParams`. 5xx responses never echo the underlying message —
only a correlation id.

### Only `AppError` gets a code — never throw a bare Nest exception

`AllExceptionsFilter` reads a `code` from **`AppError` alone**. A bare
`HttpException` — including `new HttpException({ message, code }, status)` —
renders as a problem document with **no `code`** and `type: about:blank`, whose
`title` is only the status phrase ("Conflict", "Forbidden"). That is deliberate:
only curated catalog codes are part of the public contract. The consequence is
that `throw new ForbiddenException(...)` / `new NotFoundException(...)` in a
handler or guard silently leaves the catalog, and every client — scripts on an API token,
OAuth clients, the web app's translated messages — loses the thing it branches
on.

```typescript
// WRONG — reaches the client as a bare 403 with no code
throw new ForbiddenException('No user found in request');

// WRONG — the `code` is dropped; the filter does not read it off the body
throw new HttpException({ message: 'Slug taken', code: 'SLUG_TAKEN' }, 409);

// CORRECT: this module's own entry
throw new UserNotFoundError({ detail });

// CORRECT: another module's entry, whose factory may not be imported
throw new AppError(AuthErrors.FORBIDDEN);
```

`src/__tests__/named-errors.spec.ts` fails a module that raises its own entry
plainly.

A guard that returns `false` also yields Nest's own codeless 403 — throw the
catalog error instead of returning `false`.

The only sanctioned non-`AppError` throws are the `@oppenheimer/backend-ddd` domain
exceptions (`ArgumentInvalidException`, `NotFoundException`, …), which carry
their own `code`/`httpStatus` and are documented as `GENERIC.*`; and plain `Error` on
paths that never reach an HTTP response (the outbox relay, queue processors,
the standalone `packages/backend/*` services, which have no `@oppenheimer` deps by
design).

A plain `new Error(...)` is therefore the exception, and carries its reason:
`// allow(plain-error): <why>` on the line above names the state the code makes
impossible, or the path that has no response. Its message is not the reason.

### Wrapping a third-party service

When a module delegates to something with its own error vocabulary — as the
organization and admin façades do with Better Auth — **do not pass the upstream
error through**. Fold its code onto a catalog entry with a mapper, and keep the
original as an `upstreamCode` extension member so debugging loses nothing:

```typescript
// organizations/infrastructure/organization-error.util.ts
const { raise } = namedCatalogErrors('Organization', OrganizationErrors);
export const invokeOrganizationApi = betterAuthInvoker(mapOrganizationError, raise);
```

Group upstream codes by **what a client would do about them**, not one-to-one:
Better Auth has dozens of organization codes, told apart by the wording of an
English sentence. A mapper must be **total** — match the codes worth branching
on, then fall back on the HTTP status — so a code added by a future release
still produces a documented problem instead of an unhandled 500.

### Documenting failures

Document each failure on the controller so it reaches the OpenAPI document:

```typescript
@ApiProblemResponse({ status: 404, description: 'User not found', code: 'USER_001' })
```

A route that writes and then reads the row back documents the not-found of that
read too: the row can be removed in between. `detail` is our own sentence, never
the vendor's text, which belongs in `cause` and the log. A list with a cursor
documents the 400 `GENERIC.ARGUMENT_INVALID` of a malformed one. A route that
takes a body or a query documents the 400 `VALIDATION_FAILED` of its schema, with
any code its 400 has of its own.

The 401/403 every guarded route can produce are covered once at the **class**
level by `@ApiAuthProblemResponses()` from `@oppenheimer/backend-core` — apply that to
the controller rather than repeating two decorators on every method.

### A new code needs four things

A catalog entry alone is not enough. Adding one means:

1. the entry in `apps/api/src/<module>/domain/<module>.errors.ts`;
2. an `@ApiProblemResponse` on the endpoint that can raise it;
3. a row in `apps/docs/docs/errors.md` — the problem `type` URI is an anchor on
   that page, so an undocumented code points at a dead link;
4. a message under `errors.byCode.<CODE>` in **every** locale in
   `packages/translations`, or the apps fall back to a generic sentence.

## Event-driven async processing (transactional outbox)

Domain events are raised by aggregates and **staged on the transactional
outbox** (`outbox_message`) by the repository, via
`OutboxService.stageEvents(manager, events)` from `@oppenheimer/backend-ddd`, **inside
the same TypeORM transaction as the aggregate write**. The state change and the
events it owes commit or roll back together — `commit(); emit();` has no window
in which a listener crash, a Redis blip, or a killed process can silently lose
the side effect. The row *is* the message: `aggregateId` is a plain column with
no foreign key, so a queued event outlives the record it names.

After commit the relay (`OutboxRelayService` in `apps/api/src/outbox/`) is
woken, not awaited: `OutboxService.transaction` and `writeWithEvents` do it
themselves once their transaction commits with something staged, so a
repository never calls `wake()`. A wake asks for a drain and returns, so the
request never waits for delivery (the listeners have not necessarily run when
it returns). At most one drain runs per process;
wakes during it collapse into one more pass. A background poll is the safety
net for rows whose process died between commit and delivery. The relay claims due rows with
`FOR UPDATE SKIP LOCKED` — concurrent API replicas lease disjoint rows, which is
what makes the pattern safe under horizontal scaling — and delivers them:

- `channel: 'event'` rows → re-emitted on `EventEmitter2`, keyed by event class
  name. Existing `@OnEvent` handlers are unchanged, but they receive the
  deserialized **payload** (a plain object with the event's fields), not the
  class instance.
- `channel: 'queue'` rows (staged with `OutboxService.stageJob`) → added to the
  BullMQ queue named by `topic`.

**`@OnEvent` names the event the method takes**, one decorator for each event of a
union. Only the practice `listener-of-another-event` compares the two: with
another name it compiles, and a spec that calls the method passes.

**Every listener says what becomes of its failure.** Nest's default logs a
listener's rejection and swallows it, so the relay sees a delivered row and
retries nothing. `@OnEvent(X.name, { suppressErrors: false })` has the outbox
deliver it again, and is the usual answer
(`user-deactivated.domain-event-handler.ts` is the model).
`{ suppressErrors: true }` accepts the loss, and needs its reason in
`NOT_RETRIED` of `src/__tests__/event-listener-retry.spec.ts`, which fails a
listener that says neither.

**One failed row does not hold back the rest, and a listener that acts reads the
current state first**, because its event can arrive minutes late. Both rules, what
they leave out and the files to copy are in `apps/api/CONTRIBUTING.md`, section 6.

Delivery is at least once, so **listeners must be idempotent**: an event row
is one delivery to every `@OnEvent` listener of that event, so when one
listener throws (with that option), the retry runs all of them again; a
process that stalls past its lease (a slow listener alone does not: the relay renews the lease
while it delivers) lets another replica claim and run the row a second time;
and a process that dies after publishing a batch but before marking it
processed redelivers that batch.

Delivery failures retry with exponential backoff and park as `failed` after
`maxAttempts` — kept for inspection, never dropped. Leases expire
(`lockedUntil`), so rows owned by a dead process are reclaimed rather than
stuck. Delivered rows are purged by age (`OutboxRetentionProcessor`);
`failed` rows are kept. Every row records a human-readable **reason** (pass `reason` when raising
the event) so the table is self-explaining at 2am.

This does **not** replace BullMQ: BullMQ still owns retries, delayed jobs and
concurrency for queued work. The outbox sits in front of it and solves exactly
one problem BullMQ cannot — atomicity with the database transaction. Work that
can be deferred (e.g. sending email) must still not block the request.

```
DeleteUserCommand → UserEntity.delete() raises UserDeletedDomainEvent (with reason)
  → repository stages it on the outbox in the same transaction as the delete
  → commit → relay delivers (wake now; poll as safety net)
  → @OnEvent handler → (Email Queue → Processor)
```

**A queue's processor reads the job and dispatches a command.** Two need none: a
purge by age, through `purgeInBatches`, and the mail queue's, which only sends the
email the job holds (`queue/infrastructure/email.processor.ts`).

**Recurring work is a job scheduler, and nothing else**: `upsertJobScheduler` in
a processor's `onApplicationBootstrap`, once for all replicas. No `@Cron`, and no
`setInterval` but for one replica's own keepalive or refresh. A timer one replica
keeps for itself says so on the line above: `// allow(recurring-work): <why>`. Copy
`outbox/infrastructure/outbox-retention.processor.ts`.

**An open screen hears of a change through `workspace-events/`.** Its handlers
take the events that the owner staged with the write, and send a type and an id,
never the row: the console reads that again through the route that authorises
it. No repository and no other module publishes there. A host that comes or goes
is not on it, because whether it is online is worked out from `lastSeenAt`,
which the console polls; an open chat with a bot has a stream of its own
(`BOT_STREAM`).

## Cross-cutting concerns

- DDD building blocks (entity/value-object/aggregate/event/command/query bases,
  ports, mapper interface, domain exceptions) live in `@oppenheimer/backend-ddd`
- Filters, interceptors, pipes, and shared interfaces go in `@oppenheimer/backend-core`, not in `apps/api`
- Email layouts go in `packages/backend/email/src/templates/` as React components;
  a product email's copy is the API's (`queue/infrastructure/email-job.mapper.ts`)
- Shared types/schemas go in `packages/shared`, not duplicated in apps
