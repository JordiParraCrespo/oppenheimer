# Contributing to the API

How to add or change code in `apps/api` and the backend packages it is built
on, with the real file to copy for each kind of change. Three documents split
the work:

| Document | Answers |
| --- | --- |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | what the contract is: the layers, the file names, the paging inventory |
| this guide | how to work inside it: where a piece goes, which example to copy, what checks it, what is not adopted yet |
| [`SCORECARD.md`](./SCORECARD.md) | how far the code is from the contract, measured, before and after the refactor |

The scoped rules in [`.agents/rules/`](../../.agents/rules/) hold the full
reasoning behind each section; each section links its own.

**Reading the status lines.** Each section ends with what holds it and where
it stands. *Shipped* means the code does this today and a check or a spec
holds it. *Partial* means the pattern exists and some of the code uses it:
copy it in new code, and do not assume the module you are reading has it.
*Pending* means it is not on this branch; the `REF-` id is the refactor
assignment that owns it, named in the
[scorecard's pending table](./SCORECARD.md#shipped-and-pending).

Contents: [Structure](#1-module-structure) ·
[Module edges](#2-dependencies-between-modules) ·
[Reads](#3-query-boundaries) · [Writes](#4-insert-and-update-boundaries) ·
[Migrations](#5-migrations) · [Events and jobs](#6-events-and-jobs) ·
[DTOs and mappers](#7-dtos-and-mappers) · [Errors](#8-errors) ·
[Logs](#9-logs-and-metrics) · [Time and money](#10-time-and-money) ·
[Cache](#11-cache-and-shared-state) · [Transport](#12-outbound-transport) ·
[Bot SDK](#13-the-bot-engine-and-sdk) · [Tests](#14-tests) ·
[Evals](#15-evals) · [CI](#16-ci) · [Rollback](#17-rollback) ·
[What is enforced](#18-what-is-enforced-and-what-is-not)

## 1. Module structure

Every directory under `src/` except `config`, `database` and `__tests__` is
one flat module with the same closed set of directories. The table of
directories and file names is in
[`ARCHITECTURE.md`, "The module contract"](./ARCHITECTURE.md#the-module-contract).

```mermaid
flowchart LR
  subgraph slice["commands/ · queries/ (one directory per use case)"]
    C["*.http.controller.ts<br/>≤ 110 lines"] --> B["CommandBus / QueryBus"]
    B --> H["*-handler.ts<br/>≤ 120 lines"]
  end
  H --> A["application/<br/>policies, factories, resolvers"]
  H --> D["domain/<br/>entities, policies, errors, events"]
  A --> D
  H --> P["ports<br/>*.repository.port.ts · *.port.ts"]
  A --> P
  R["database/<br/>*.repository.ts"] -. implements .-> P
  I["infrastructure/<br/>*.adapter.ts · *.gateway.ts"] -. implements .-> P
  C --> M["*.mapper.ts<br/>≤ 300 lines"]
  R --> M
  M --> D
```

Solid arrows are imports; dotted ones are bindings made in `*.module.ts`
through a `Symbol` token.

**Where does it go?** Ask in this order:

1. It decides something from values it is handed → `domain/*.policy.ts`,
   `domain/*.factory.ts` or a method on the entity.
   Example: [`task-rank.policy.ts`](./src/tasks/domain/task-rank.policy.ts).
2. It is what a route does → a slice.
   Example: [`archive-project/`](./src/projects/commands/archive-project/).
3. It needs a port but no route reaches it → `application/`.
   Example: [`host-write-retry.policy.ts`](./src/hosts/application/host-write-retry.policy.ts).
4. It leaves the process → a port and an adapter or gateway in
   `infrastructure/`.
   Example: [`gmail.gateway.ts`](./src/mail/infrastructure/gmail.gateway.ts).
5. It turns one shape into another and decides nothing → the mapper
   ([section 7](#7-dtos-and-mappers)).

**Start from a real module.** [`projects/`](./src/projects/) is the smallest
one that shows most of this guide: a tenant repository, a cursor policy, a
mapper, named errors, a contribution registry and a typed test double. Start a
new one with the `/scaffold-module` skill.

Decisions worth knowing before you argue with them:

- **There is no `services/`.** The check rejects the directory and says which
  of the five answers above to use.
- **A domain file loads `@oppenheimer/backend-ddd/domain`, not the package
  root.** The root re-exports the persistence half, so importing it loads
  TypeORM into the domain. A type-only import of the root is fine.
- **A wide aggregate keeps one port and splits its adapter.**
  [`work-session.repository.ts`](./src/sessions/database/work-session.repository.ts)
  constructs one plain class per member table, each on the transaction the
  adapter opened.
- **A setting is an argument to the domain.** `ConfigService` is read in a
  handler's private getter or an `application/` resolver, as
  [`automation-limits.resolver.ts`](./src/automations/application/automation-limits.resolver.ts)
  does, and the values are passed in.

> **Enforced by** `pnpm check:api-structure` (where a file lives, its name, the
> caps) and `pnpm --filter @oppenheimer/api arch` (what it may import).
> **Status:** shipped. Left over: nine cursor policies still load the ddd root,
> because the paging helpers are not exported from `./domain`. They are listed
> in [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs).
> Rules: [`nestjs-architecture.md`](../../.agents/rules/nestjs-architecture.md),
> [`nestjs-di.md`](../../.agents/rules/nestjs-di.md).

## 2. Dependencies between modules

[`module-graph.json`](./module-graph.json) lists which module may import from
which. The key is the importer: `"tasks": ["projects", "sessions"]` lets
`src/tasks` import from those two. An import with no entry fails, and so does
an entry nothing uses, so a new coupling is always a visible line in the diff. Modules never
form a cycle, listed or not, and a type-only import counts.

What another module may import is its public surface: `domain/`, `dtos/`, its
ports, DI tokens, `*.command.ts` and `*.query.ts`, guards, decorators,
resources and ORM entities. Handlers, controllers, repositories and mappers
are private.

**When the arrow would point the wrong way, contribute instead.** `projects`
must ask "is any session still open here?" without importing `sessions`:

```mermaid
flowchart LR
  subgraph projects
    PP["ProjectUsagePort"]
    PR["ProjectUsageRegistry"]
    AH["archive-project handler"] --> PR
  end
  subgraph sessions
    SU["SessionProjectUsage"]
  end
  SU -- implements --> PP
  sessions -- "ProjectsModule.contributeUsage([SessionProjectUsage])" --> PR
```

- the port: [`project-usage.port.ts`](./src/projects/application/project-usage.port.ts)
- the registry: [`project-usage.registry.ts`](./src/projects/application/project-usage.registry.ts)
- the contributor: [`session-project-usage.resolver.ts`](./src/sessions/application/session-project-usage.resolver.ts)

The contributor spreads `contributeUsage([...])` into its own `providers`, so
the class is built in the injector that has its ports. With nobody registered
the registry refuses (`PROJECTS_003`) and never assumes there is nothing open.
The same shape carries credential kinds (`AuthModule.contributeCredentials`),
account erasure, host usage, inbound event sources, the subjects routines watch
(`InboundEventsModule.contributeWatchedSubjects`), automation run targets and
bot copies.

**An adapter lives with the port it implements**, not with the transport it
uses. The 17 adapters that reach a host over its link are in their owners'
`infrastructure/` (`relay-*.adapter.ts`), so `links/` imports no module. To
read one fact of another module, take a narrow port of its own, as `USER_LOOKUP`
is for an account, and not its whole repository.

`auth` is a kernel: its production code imports only itself and `src/config`,
apart from the one sign-up handler that dispatches two commands. What it needs
from a feature it declares as a token that the feature binds, as `roles` binds
`ABILITY`.

> **Enforced by** `pnpm check:api-structure` (the graph, and cycles) and `arch`
> (`no-cross-module-internals`, `only-wiring-imports-a-module`,
> `auth-is-a-kernel`, `no-circular`).
> **Status:** shipped: 125 edges and no cycle between modules. Imports
> of the kernel (`auth`, `authz`) are not in the graph, so its cycles with some
> features are not caught, and some modules still take another's whole repository port.

## 3. Query boundaries

**A handler never sees a query builder.** It calls a port; the repository owns
the SQL, the scope and the page.

**A tenant read takes an `AccessScope`.** The repository extends
`ScopedRepositoryBase` and starts from `scopedQuery(scope)`, which adds the
organization and grant predicates and throws when it is handed no scope.
`unscopedQuery(reason)` exists for sweeps and refuses a blank reason.

**A filter only narrows.**
[`task-list.repository.ts`](./src/tasks/database/task-list.repository.ts) is
the model: `narrowToTaskList(query, filter)` receives a query the caller has
already scoped and adds conditions; it picks no columns, order or page.
[`task.repository.ts`](./src/tasks/database/task.repository.ts) calls it as
`narrowToTaskList(this.scopedQuery(scope), filter)`, so the list, its count
and its summary cannot disagree about what a filter means.

**A list has a page or a proven bound.**

| You have | Use | Copy |
| --- | --- | --- |
| rows ordered by time that keep arriving | a keyset page: `keysetAfter` and `keysetPage` on a unique `(key, id)` | [`project.repository.ts`](./src/projects/database/project.repository.ts) with [`project-list-cursor.policy.ts`](./src/projects/domain/project-list-cursor.policy.ts) |
| a stable order and a total the reader shows | an offset page: `paginationSchema`, `Paginated<T>`, `toPageMeta` | [`find-users/`](./src/users/queries/find-users/) |
| a list something keeps small on write | a bare array with a `// Bounded: <why>` line among the route's decorators | [`find-bot-skills.http.controller.ts`](./src/bots/queries/find-bot-skills/find-bot-skills.http.controller.ts) |

Three details that break quietly:

- Read a keyset's instant as `(<key>)::text`. A JavaScript `Date` drops the
  microseconds of a `timestamptz`, and rows go missing at the page edge.
- Build the cursor with `listCursorOf` or `keysetCursorOf` and pass
  `key: isPrintedTimestamptz` when the key is an instant. A forged or foreign
  cursor is then a 400 and never a failed cast.
- `manager.query` answers an `UPDATE` or `DELETE` with `[rows, affected]`,
  and a `SELECT` or `INSERT … RETURNING` with the rows alone. Destructure the
  first; see [`typeorm.md`](../../.agents/rules/typeorm.md).

> **Enforced by** `check:api-structure` (`list-route-unbounded`), `arch`
> (`typeorm-stays-in-the-adapters`, `handlers-depend-on-port-not-adapter`) and
> each module's integration specs. Nothing checks that a repository started
> from `scopedQuery`; a reviewer does.
> **Status:** partial. 22 list routes still answer an unbounded array
> ([inventory](./ARCHITECTURE.md#lists-that-are-not-paged-yet)), and two
> cursors (the host timeline, the session transcript) are still encoded by
> hand. **Pending:** REF-062 owns the list contracts.

## 4. Insert and update boundaries

A repository method is one transaction. When a write has several statements,
or may stage something, it runs in
`this.outbox.transaction(async (manager) => …)` and every statement uses that
`manager`. Pick the write by what can race with it:

| The write | Use | Copy |
| --- | --- | --- |
| a new aggregate, not tenant data | `TypeOrmRepositoryBase.insert` | [`user.repository.ts`](./src/users/database/user.repository.ts) |
| an edit two writers can make | `writeVersioned`, with the handler's work inside `retryOnVersionConflict` | [`host.repository.ts`](./src/hosts/database/host.repository.ts), [`host-write-retry.policy.ts`](./src/hosts/application/host-write-retry.policy.ts) |
| a transition only one writer may win | `UPDATE … WHERE id AND status = <status when loaded>`, won only if one row changed | [`bot-approval.repository.ts`](./src/bots-chat/database/bot-approval.repository.ts) |
| an insert under a cap | an advisory lock per owner, then count, then insert, in one transaction | [`api-token.repository.ts`](./src/api-tokens/database/api-token.repository.ts) |
| many rows, some already stored | batched `INSERT … ON CONFLICT DO NOTHING RETURNING` | [`inbound-event.repository.ts`](./src/inbound-events/database/inbound-event.repository.ts) |
| an update that must respect a scope | the scoped read as a sub-query of the `UPDATE` | [`project.repository.ts`](./src/projects/database/project.repository.ts), `saveSettingsIfActive` |
| a sweep that claims due work | `FOR UPDATE SKIP LOCKED`, restaging the jobs in the same transaction | `restageStalled` in [`automation-run.repository.ts`](./src/automations/database/automation-run.repository.ts) |

The batched insert, in the order that matters. This is
`InboundEventRepository.recordProcessed`:

1. Drop duplicate business keys in memory, keeping the first.
2. Insert at most 500 rows a statement. Postgres accepts 65,535 parameters in
   one statement, and a row here binds 14.
3. `RETURNING` the business key as well as the id, and match rows back **by
   key**. A conflicting row does not come back, so positions do not line up.
4. Stage events only for the rows that landed.
5. Update the parent row and stage, still inside the transaction.

`writeWithEvents(entities, write)` opens a transaction only when an entity has
events to stage. A write of several statements that may carry none uses
`outbox.transaction`.

> **Enforced by** integration specs against a real Postgres, module by module.
> No check looks for a bare `save` on an existing row.
> **Status:** partial. `HostRepository` is the only caller of the shared
> `writeVersioned`; `automations`, `tasks` and the bots' follow-ups version
> their rows with their own SQL, most others write targeted SQL, and about
> nine (roles, users, API tokens, feature flags…) still use a blind `save`.
> `TypeOrmRepositoryBase.saveIf` and `saveVersioned` exist and no API
> repository calls them. No assignment owns moving them.
> Rules: [`nestjs-architecture.md`](../../.agents/rules/nestjs-architecture.md)
> ("Writing an existing aggregate", "A limit, a side effect or a loop is part
> of the write").

## 5. Migrations

```bash
pnpm migration:new tasks AddTaskEstimate   # src/tasks/database/migrations/<now>-AddTaskEstimate.ts
pnpm migration:new shared SplitSomething   # src/database/migrations/, when it spans modules
pnpm --filter @oppenheimer/api migration:run
pnpm --filter @oppenheimer/api migration:revert
```

- A migration lives in the module whose table it changes. TypeORM orders all
  of them by the timestamp in the class name, whatever folder they are in.
- **They run at boot, forward only**, in one transaction, on a connection of
  their own with no statement or lock timeout
  ([`boot-migrations.ts`](./src/config/boot-migrations.ts)). A slow one delays
  the release's start, so build a big index or backfill with that in mind.
- **Every migration has a `down()` that reverses it exactly.** No deploy runs
  it; the schema spec does, for all of them.
- **Expand, then contract.** The previous release must be able to run on the
  new schema, because a rollback restores images and never the schema
  ([section 17](#17-rollback)). Adding a nullable column and reading it is one
  release; dropping the old column is a later one. A deploy also runs the old
  and the new API side by side for a few seconds on the migrated schema.
- **Never rename a migration that may have run.** The database remembers it
  by class name.
- A migration that edits a role's permissions bumps the counter that caches
  them ([`rbac-roles.md`](../../.agents/rules/rbac-roles.md)).
- Points in time are `timestamptz`; every foreign key has an index behind it.

Design the table first with the `/design-database` skill. Its
[`check-migration.mjs`](../../.agents/skills/design-database/scripts/check-migration.mjs)
runs up, down and up again on a scratch database.

> **Enforced by**
> [`migration-timestamps.spec.ts`](./src/__tests__/migration-timestamps.spec.ts)
> (names, folders, shared or future timestamps) and
> [`schema.integration.spec.ts`](./src/__tests__/schema.integration.spec.ts)
> (column types, foreign-key indexes, every `down()` and up again). Whether a
> change is safe for the previous release is a reviewer's question.
> **Status:** shipped.
> Rules: [`database-design.md`](../../.agents/rules/database-design.md),
> [`typeorm.md`](../../.agents/rules/typeorm.md).

## 6. Events and jobs

An aggregate raises an event; the repository stages it in the same transaction
as the row; the relay delivers it after the commit.

```mermaid
sequenceDiagram
  participant H as Handler
  participant A as Aggregate
  participant R as Repository
  participant DB as Postgres
  participant Y as Outbox relay
  participant L as Listener or BullMQ

  H->>A: domain method (addEvent)
  H->>R: save(aggregate)
  R->>DB: BEGIN · write row · insert outbox_message · COMMIT
  R-->>Y: wake (not awaited)
  R-->>H: done
  Y->>DB: lease due rows (FOR UPDATE SKIP LOCKED)
  Y->>L: emitAsync(event) or queue.add(job)
  alt delivered
    Y->>DB: mark processed (purged after 7 days)
  else threw
    Y->>DB: back off, retry, park as failed after 8 attempts
  end
```

| You owe | Stage with | Retries belong to |
| --- | --- | --- |
| a reaction other modules may add to | the aggregate's event, `stageEvents` | the outbox: 8 attempts, from 5 s up to about 5 min apart, about 10 min in all |
| one piece of work on a queue | `stageJob` | the queue's own options once it is added |
| a job for each row a sweep claimed | `stageJobs`, one insert per 500, all in the sweep's transaction | the same |

Rules that are easy to miss:

- **A listener that must be retried says `{ suppressErrors: false }`.** Nest's
  default logs the rejection and swallows it, so the relay marks the row
  delivered. Copy
  [`user-deactivated.domain-event-handler.ts`](./src/users/application/event-handlers/user-deactivated.domain-event-handler.ts).
- **Listeners are idempotent.** Delivery is at least once, and one row is one
  delivery to *every* listener of that event: when one throws, all of them run
  again. Key the effect on a stable id, as
  [`github-pull-wakes.domain-event-handler.ts`](./src/sessions/application/event-handlers/github-pull-wakes.domain-event-handler.ts)
  does.
- **A listener gets a plain object**, the event's fields, not the class. Rely
  on no order between rows: a batch is published concurrently.
- **Every event and job carries a `reason`**, a sentence that explains the row
  to whoever reads the table.
- **A queue is registered in one place**,
  [`queue.module.ts`](./src/queue/queue.module.ts), with its name in
  `QUEUE_NAMES`. One the outbox feeds is marked `stagedOnOutbox: true`; without
  it a staged row fails, retries and parks.
- **Recurring work** is `queue.upsertJobScheduler` in a processor's
  `onApplicationBootstrap`, which is one entry in Redis however many replicas
  run. Copy
  [`outbox-retention.processor.ts`](./src/outbox/infrastructure/outbox-retention.processor.ts).
  There is no `@Cron`.

> **Enforced by**
> [`outbox.integration.spec.ts`](./src/outbox/__tests__/outbox.integration.spec.ts)
> and [`queue-registration.spec.ts`](./src/queue/__tests__/queue-registration.spec.ts).
> **Status:** the outbox is shipped. Listener retry is partial: 33 of the 58
> `@OnEvent` handlers do not set `suppressErrors: false`, so their failures are
> logged and not retried, and nothing checks for it. They are
> [residual work of their own](./SCORECARD.md#residual-the-33-listeners).

## 7. DTOs and mappers

**Requests.** The Zod schema lives in `@oppenheimer/shared`; the DTO is one
line in the slice:

```ts
export class CreateProjectRequest extends createZodDto(createProjectSchema) {}
```

([`create-project.request.dto.ts`](./src/projects/commands/create-project/create-project.request.dto.ts)).
The global pipes strip `<…>` from every string and then validate. A body that
carries code or a transcript opts out with `@KeepsMarkup()`.

**Responses.** A hand-written class with Swagger decorators in
`dtos/*.response.dto.ts`. **Only a mapper builds one**: `new XResponseDto()`,
`as XResponseDto` or `satisfies XResponseDto` anywhere else fails the check.
A request class name ends in `Request` and a response class name in `Dto`, or
the generated client does not export it.

**Mappers.** One class per aggregate at the module root, named for it, at most
300 lines, importing no domain event.
[`project.mapper.ts`](./src/projects/project.mapper.ts) is the whole shape in
one file: `toPersistence`, `toDomain`, `toResponse`, `toPageResponse`.

What goes in the mapper and what does not:

| It | Goes in | Example |
| --- | --- | --- |
| copies fields from one shape to another | the mapper | `ProjectMapper.toResponse` |
| narrows an `unknown` vendor answer | the mapper, once | [`organization.mapper.ts`](./src/organizations/organization.mapper.ts) |
| parses stored JSON under rules of its own | a domain policy the mapper calls | [`bot-message-step.policy.ts`](./src/bots-chat/domain/bot-message-step.policy.ts) |
| encodes a cursor | `domain/*-cursor.policy.ts` | [`project-list-cursor.policy.ts`](./src/projects/domain/project-list-cursor.policy.ts) |
| decides what a request owes the log, or raises an event | the entity or a domain factory | [`session-log-entry.factory.ts`](./src/sessions/domain/session-log-entry.factory.ts) |

A mapper that outgrows the cap usually holds rules: move those to the domain
first. If it is still too long, split it by shape and inject one into the
other, as [`automation.mapper.ts`](./src/automations/automation.mapper.ts)
takes `AutomationRunMapper`.

**After changing a route, a DTO or an error on a route**, run
`pnpm generate:api-client` and commit `openapi.json` and the generated client.
No CI step notices when you forget.

> **Enforced by** `check:api-structure` (`response-dto-outside-mapper`,
> `mapper-over-cap`, `mapper-imports-domain-event`) and
> [`openapi-document.spec.ts`](./src/__tests__/openapi-document.spec.ts).
> **Status:** shipped with no exceptions: no mapper is over the cap and no
> controller builds a response. The rule is that a command answers an id or
> nothing, and what no query can read back. About two thirds of the handlers
> answer an id or nothing, about a quarter a result object, and four an entity
> (create, update and archive a project, react to a bot message): do not copy
> the four. **Pending:** REF-062 owns the generated clients, REF-067 Zod.

## 8. Errors

Every failure a client can see is an entry in the module's catalog,
[`domain/<module>.errors.ts`](./src/projects/domain/projects.errors.ts):

```ts
ARCHIVED: { code: 'PROJECTS_004', message: 'That project is archived', httpStatus: 409 },
```

```mermaid
flowchart LR
  T["throw AppError(entry, options)"] --> F["AllExceptionsFilter"]
  N["a bare Nest exception"] --> F
  F -->|"catalog entry"| P["problem+json with code, title, detail"]
  F -->|"bare exception"| Q["about:blank, no code"]
  F -->|"5xx"| L["logged with its stack, reported"]
```

- `message` becomes the `title` and never changes per request. What varies
  goes in `detail`; what a client branches on goes in `extensions`.
- A lookup that must find something uses `requireFound(option, entry, …)`.
- A bare `NotFoundException` or `ForbiddenException` reaches the client with
  no code. Throw the catalog entry.
- An upstream error is folded onto the catalog in the gateway, with the
  original kept as `upstreamCode`:
  [`admin-error.util.ts`](./src/admin/infrastructure/admin-error.util.ts).

**Named errors.** `namedErrorClass(prefix, key, entry)` gives an entry a class
of its own, so a handler throws `new ProjectHasOpenSessionsError({ detail })` and a stack
names it. The problem document is the same as a plain `AppError`'s. Declare them in
`application/<module>-errors.factory.ts`:
[`project-errors.factory.ts`](./src/projects/application/project-errors.factory.ts).
Across modules compare `error.code`, never `instanceof`: `sessions` raises
`PROJECTS_001` as a plain `AppError`.

**A new code needs four things:** the catalog entry; `@ApiProblemResponse` on
the route; a row in [`errors.md`](../docs/docs/errors.md); a message under
`errors.byCode` in every locale of `packages/translations`.

> **Enforced by**
> [`error-catalog-coverage.spec.ts`](./src/__tests__/error-catalog-coverage.spec.ts):
> unique codes, the docs row, the translations. The `@ApiProblemResponse` is a
> reviewer's.
> **Status:** catalogs shipped in 28 modules. Named errors are partial: 4 of
> the 28 (`projects`, `admin`, `voice`, `calendar`). Two bare
> `NotFoundException`s remain. **Pending:** REF-069 owns errors.

## 9. Logs and metrics

One object per line, fields at the top level, the stack as the second argument
of `error`. Never log headers, query strings, bodies, emails or names;
`userId` and the correlation id are already on the line.

**An event worth searching for gets a typed builder** in
`application/<subject>-log.factory.ts`: a pure function that returns an
interface with a literal `message`.

```ts
this.logger.warn(runRefusedAtDispatchLog({ runId, target, code }));
```

Copy
[`automation-run-log.factory.ts`](./src/automations/application/automation-run-log.factory.ts).
The parameter type names every field that may be logged, so a prompt, a
recipient or an upstream `detail` cannot slip in with a spread. Search for the
literal message in Loki; treat changing it as changing an interface.

A metric is a `ModuleMetrics` constant, registered with
`createMetricsProvider`, whose labels are closed sets: never an id. Copy
[`cache-metrics.adapter.ts`](./src/redis/infrastructure/cache-metrics.adapter.ts).

> **Enforced by** the type of each builder and its spec; no check requires one.
> **Status:** partial. 12 builders in `automations`, `mail`, `telegram` and
> `whatsapp`, against 238 logger calls in production code. **Pending:**
> REF-070 owns logs.
> Rules: [`api-config.md`](../../.agents/rules/api-config.md) ("Logging").

## 10. Time and money

**Time.** `Time`, `Duration`, `Clock` and `FakeClock` are defined in
`@oppenheimer/shared/time`, which depends on nothing. `domain/` imports them from
there; everything else in the API imports the same classes from
`@oppenheimer/backend-core`. Arithmetic on instants reads:

```ts
Time.now().subtract(Duration.days(retentionDays)).toDate()
```

([`outbox-retention.processor.ts`](./src/outbox/infrastructure/outbox-retention.processor.ts)).
A `Duration` is elapsed milliseconds, so `Duration.days(1)` is 24 hours and
not "tomorrow at the same time"; a calendar day needs the reader's time zone.
Ports and persistence keep taking `Date`: convert at the edge.

A domain rule that depends on now takes the instant as an argument, which is
also what makes it testable.

**Money and exact numbers.** `@oppenheimer/math` holds amounts as decimal
strings. `SafeMath.divide` and `round` make you name the scale and the
rounding mode; `Money` is bound to a currency and refuses to mix two. The one
use in the API is a rate:
[`tool-analytics.mapper.ts`](./src/analytics/tool-analytics.mapper.ts). Read
the [package README](../../packages/math/README.md) before rounding anything
a person is billed or shown as a cost.

> **Enforced by** the packages' own specs. Nothing rejects `Date.now()`
> arithmetic or float money.
> **Status:** time is shipped: 125 production files use `Time` or `Duration`.
> 25 still call `Date.now()`, and `Clock` is not bound in the API. Money is
> partial: `Money` has no consumer, and analytics rounds dollars as floats.
> **Pending:** REF-066 owns monetary arithmetic.

## 11. Cache and shared state

Inject the abstract `CacheService` from `@oppenheimer/backend-cache`. Every
TTL is in **seconds**, and `set` with no TTL never expires.

| You need | Use | Not |
| --- | --- | --- |
| a value computed on a miss | `getOrSet(key, ttl, load)` | `get`, then `set` |
| something that happens once | `setIfAbsent` to claim, `take` to redeem | `get`, then `del` |
| a ticket | `issueSingleUseTicket` | a random string of your own |
| a counter or a high-water mark every replica shares | `incrementBy`, `setMax` | a field on a provider |

- `getOrSet` runs one load per key **per process**. Three replicas can load
  three times when a key expires.
- `getOrSet` falls through to the load when Redis is down; `get`, `mget`,
  `set` and `take` throw. Decide which one your caller can bear.
- [`RedisModule`](./src/redis/redis.module.ts) owns the shared connection and
  closes it. Never `quit()` it, and never open another client for commands.
- A write to Better Auth's `user` or `session` rows outside Better Auth goes
  through `SESSION_CACHE` ([`AGENTS.md`](./AGENTS.md)).
- A cached permission is invalidated by a counter bumped **in the write's own
  transaction** ([`rbac-roles.md`](../../.agents/rules/rbac-roles.md)).

> **Enforced by** the cache package's specs. Choosing the right primitive is a
> reviewer's.
> **Status:** shipped. **Pending:** REF-071 owns the cache.

## 12. Outbound transport

Every call to a system we do not run goes through one
`UpstreamLimiter.exchange`, in a gateway, with buckets named for what the
vendor counts.

```mermaid
flowchart LR
  G["gateway"] --> X["limiter.exchange(buckets, send)"]
  X --> W{"paused, over budget<br/>or queue full?"}
  W -->|yes| E["the module's own 429<br/>with Retry-After"]
  W -->|no| S["send(): your fetch,<br/>your timeout, your size cap"]
  S -->|"≥ 400"| R["body read for you;<br/>a rate limit pauses the bucket<br/>on every replica"]
  S -->|ok| K["response"]
```

**`exchange` does not bound the call.** It sets no timeout, takes no signal
and caps no body. That is `send`'s job:

- **a deadline**: `AbortSignal.timeout(ms)`, joined to the caller's signal with
  `AbortSignal.any([signal, AbortSignal.timeout(ms)])` when there is one;
- **a size cap**, applied while reading and not after;
- **the body read inside `send`** when the concurrency slot must cover it. The
  slot is released when `send` resolves.

[`speech-request.util.ts`](./src/voice/infrastructure/speech-request.util.ts)
does all three: one deadline over headers and body, 1 MiB, the read inside the
slot.
[`weather-http.util.ts`](./src/bots-chat/infrastructure/weather-http.util.ts)
is shorter and shows a caller's signal and a capped read, outside the slot.

A capability several vendors can provide is one port with an ordered list of
providers; [`src/voice/`](./src/voice/) is the worked example and
`/integrate-provider` walks through it.

> **Enforced by** specs at each gateway. Nothing checks for a timeout or a cap.
> **Status:** the limiter is used by every vendor gateway; `web_fetch` is the
> deliberate exception, with its own guarded client. Bounded reads are
> partial: four private copies, no shared helper, and other gateways (GitHub,
> Slack's API calls) read success bodies uncapped. Only the bots' tool gateways
> honour a caller's cancellation. **Pending:** REF-072 owns transport.
> Rules: [`integrations.md`](../../.agents/rules/integrations.md),
> [`provider-integrations.md`](../../.agents/rules/provider-integrations.md).

## 13. The bot engine and SDK

```mermaid
flowchart TB
  API["apps/api · bots-chat<br/>credentials, prompts, tools, billing, key failover"]
  AG["@oppenheimer/backend-agents<br/>BotEngine port, createBotEngine"]
  SDK["Claude Agent SDK · OpenAI Agents SDK"]
  EN["@oppenheimer/backend-engine<br/>runTurn, decide, ModelProvider, Transport"]
  LLM["@oppenheimer/backend-llm<br/>one-shot completions"]
  API --> AG
  API --> LLM
  AG --> SDK
  AG -->|"OwnBotEngine, flag bot_engine = own"| EN
  AG --> LLM
```

- **`backend-engine`** is a turn as a library: `runTurn(input, ports, signal)`
  yields events and ends with exactly one `end`; `decide` is its one pure
  decision. It has no runtime dependencies. What it promises a host, and what
  the host must do, is
  [`CONTRACT.md`](../../packages/backend/engine/CONTRACT.md).
- **`backend-agents`** is the port the API speaks, `BotEngine.run(request)`,
  and the only code that imports an agent SDK. `createBotEngine` picks the
  engine; `FakeBotEngine(script)` replays one in a test.
- **`apps/api`** keeps everything a product decides. The path of a turn is
  [`run-bot-turn.command-handler.ts`](./src/bots-chat/commands/run-bot-turn/run-bot-turn.command-handler.ts)
  → [`bot-turn-context.resolver.ts`](./src/bots-chat/application/bot-turn-context.resolver.ts)
  → [`bot-turn-key-failover.resolver.ts`](./src/bots-chat/application/bot-turn-key-failover.resolver.ts)
  → [`turn-transcript.policy.ts`](./src/bots-chat/application/turn-transcript.policy.ts).

Where a change goes:

| Change | Where |
| --- | --- |
| a model provider on a wire format we speak | a case in `createModelProvider`, and the route in `createBotEngine` |
| a tool for the bot | [`bot-tool.factory.ts`](./src/bots-chat/application/bot-tool.factory.ts) and the module's tools, with a failing eval case first |
| words the model reads | Markdown in `domain/prompts/`, then `pnpm --filter @oppenheimer/api generate:prompts` ([`AGENTS.md`](./AGENTS.md)) |
| retry on the same key | the engine's `FailoverPolicy` |
| moving to the next key | the API, `bot-turn-key-failover.resolver.ts` |

> **Enforced by** `arch` (`agent-sdks-live-in-agents`), `pnpm check:public-api`,
> `pnpm check:prompt-strings`,
> [`prompt-files.spec.ts`](./src/__tests__/prompt-files.spec.ts) and the
> contract specs `CONTRACT.md` lists. That the engine names no NestJS or
> database driver is a written rule only.
> **Status:** partial. `OwnBotEngine` runs for a workspace whose `bot_engine`
> flag is `own`; the default is `sdk`. Not built on the own loop: compaction,
> the engine's own tools, Claude subscription tokens, ChatGPT sign-ins, host
> turns. **Pending:** a portable SDK with a consumer outside the API, which
> REF-063 owns. On this branch there is none, and `guardTurn`, which gives the
> `BotEngine` port its guarantees, is not exported.

## 14. Tests

Put the proof at the boundary that owns the behaviour:

| To prove | Write | Copy |
| --- | --- | --- |
| a rule | a domain spec that passes values | [`task-rank.policy.spec.ts`](./src/tasks/__tests__/task-rank.policy.spec.ts) |
| what a handler decides | a handler spec over a typed fake port | [`archive-project`'s specs](./src/projects/commands/archive-project/) |
| SQL, a lock, a constraint, a scope | `*.integration.spec.ts` on real Postgres | [`inbound-events.integration.spec.ts`](./src/inbound-events/__tests__/inbound-events.integration.spec.ts) |
| who may do what | `expectAbility` from `@oppenheimer/backend-authz/testing` | [`host-scoping.spec.ts`](./src/hosts/__tests__/host-scoping.spec.ts) |
| what a gateway does with a slow, huge or refusing vendor | a spec with a stubbed `fetch` | [`speech-transport.spec.ts`](./src/voice/infrastructure/__tests__/speech-transport.spec.ts) |

**Fake a port with a typed factory that fails loudly.**
[`project-repository.spec-support.ts`](./src/projects/__tests__/project-repository.spec-support.ts)
takes the answers a test expects; any other method throws
`<Port>.<method> was called, and this test did not expect it`.

```ts
const projects = projectRepositoryFake({ findOneById: async () => Some(project) });
```

This matters more than usual here because **nothing in CI type-checks an API spec**:
the build excludes them and Vitest strips types. `{} as unknown as FooPort`
keeps passing after the port changes, and so does a `Pick<…>` literal. Compile
the one you are writing in your editor. A fake of `manager.query` answers in
the driver's shape ([section 3](#3-query-boundaries)).

Helpers go in the module's own `__tests__/*.spec-support.ts`, and production
code may not import from there.

```bash
pnpm --filter @oppenheimer/api test                # unit
pnpm --filter @oppenheimer/api test:integration    # Docker: Postgres and Redis
pnpm --filter @oppenheimer/api test:relay-e2e      # by hand: no CI step runs it
```

> **Enforced by** `check:api-structure` (placement) and `arch`
> (`production-imports-no-tests`).
> **Status:** typed fakes are partial: `projects`, `sessions`, `bots-chat` and
> `update-bot`. `as unknown as …Port` is still on 294 lines. **Pending:**
> REF-068 owns test doubles.
> Rules: [`testing-backend.md`](../../.agents/rules/testing-backend.md); the
> value bar is the `/test-audit` skill.

## 15. Evals

A change to what a model reads or can call is evaluated before it is pushed:
`src/bots-chat/`, `src/bots/domain/`, any `domain/prompts/`, and the `agents`,
`engine` and `llm` packages. The exact list is `CHECKS.evals.paths` in
[`verification.mjs`](../../.agents/hooks/verification.mjs).

```bash
pnpm turbo run build --filter='@oppenheimer/api^...'   # once
pnpm eval:bot-memory --case <name> --runs 1            # a focused run counts
node scripts/evals/record.mjs --status                 # what is owed
node scripts/evals/record.mjs --skip "<why no eval can see this>"
```

- A new tool or rule gets a **failing case first**.
- A green run records itself against a fingerprint of the change; a later edit
  to agentic code asks again.
- **The default run does not use `createBotEngine`.** The harness has a loop
  of its own. Changing `backend-engine` or `OwnBotEngine` needs
  `BOT_EVAL_ENGINE=own`.
- Specs and Markdown outside a `prompts/` folder owe nothing.

> **Enforced by** [`verify-guard.mjs`](../../.agents/hooks/verify-guard.mjs),
> which refuses a coding agent's push while an eval is owed. A push made by
> hand is on its author.
> **Status:** shipped. Commands and cases:
> [`scripts/evals/README.md`](../../scripts/evals/README.md).

## 16. CI

**Pull requests get no GitHub CI.** You run the pipeline, on the commit you are
about to push, and paste its report into the pull request.

```bash
pnpm ci:local --dirty                          # lint only, uncommitted work included
pnpm ci:local                                  # what the branch touches, against origin/main
pnpm ci:local --base origin/<target>           # when the pull request targets another branch
pnpm ci:local --all                            # everything
```

```mermaid
flowchart LR
  lint["lint<br/>Biome, structure, arch, budgets"]
  go["go"]
  evals["evals<br/>fixtures only, no model call"]
  test["test<br/>build, unit, public API"]
  services["services<br/>Postgres, Redis, stubs"]
  integration["integration"]
  e2e["e2e<br/>API only"]
  test -.->|"build, before arch"| lint
  services --> integration
  services --> e2e
```

- The jobs run side by side and the first failure stops the run. Each step's
  output is in `.ci-local/logs/`.
- The run refuses uncommitted files, because the report names a commit.
- Any change under `apps/api/`, this file included, selects the integration
  and e2e suites. Have Docker running and your own dev API stopped.
- [`ci.yml`](../../.github/workflows/ci.yml) runs everything on `main` every
  four hours, and a red run opens a `main-red` issue.
- A new check is a step in [`plan.mjs`](../../scripts/ci/plan.mjs), nowhere
  else. Never raise a budget or a cap to get green.

> **Status:** shipped. What it does not run: type-checking of API specs,
> whether `openapi.json` and the client are current, the relay e2e, model
> evals. The order of a pull request's steps is the
> [`/steward` skill](../../.agents/skills/steward/SKILL.md).

## 17. Rollback

| What went wrong | Do | What stays changed or is lost |
| --- | --- | --- |
| a bad change, not urgent | revert the pull request; the merge deploys as usual where deploys are on | migrations that have already run stay |
| a bad release on the dev server | `sudo -u deploy oppctl rollback`: the previous images and config | the schema and `api.env` stay as they are |
| a deploy failed its health check after migrating, and the previous release cannot read the new schema | `oppctl restore`, from the dump taken before the deploy | everything written since the dump is lost |
| the same, after a deploy that completed | `oppctl rollback`, then `oppctl restore` from that dump | the same |
| a feature behind a flag | turn the flag off | rows it has already written stay |
| a bad migration on your own database | `pnpm --filter @oppenheimer/api migration:revert` | — |
| a stuck outbox row | read its `reason` and `lastError`; `failed` rows are kept for this | — |

The order matters after a completed deploy. `oppctl restore` starts the
*current* release, and an API runs its pending migrations at boot: restore
while the new release is current, and you lose the writes and get the new
schema straight back. `oppctl rollback` makes the previous release current
first. It refuses when that release does not come up healthy on the new
schema; then fix forward.

A deploy that fails its health check goes back to the previous release on its
own. The commands and their checks are in
[`deploy/dev/README.md`](../../deploy/dev/README.md).

So plan it before you merge: say in the pull request how to undo the change,
and keep the schema readable by the release before. A change that rewrites
stored data has no rollback but the dump; put it in a pull request of its own.

> **Enforced by** nothing before the deploy. A reviewer asks "what happens if
> we roll back an hour after this?"

## 18. What is enforced, and what is not

| Rule | Held by | Exceptions live in |
| --- | --- | --- |
| directories, file names, slices, caps | `pnpm check:api-structure` | `LEDGER` in [`check-api-structure.mjs`](../../scripts/check-api-structure.mjs) |
| response DTOs built in mappers, bounded lists | `pnpm check:api-structure` | the same |
| which module may import which | `pnpm check:api-structure` | [`module-graph.json`](./module-graph.json) |
| no cycle between modules, kernel aside | `pnpm check:api-structure` | none |
| layers, ports, purity, kernel, no tests in production | `pnpm --filter @oppenheimer/api arch` | entries commented "Ledger" in [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs) |
| what a backend package's types expose | `pnpm check:public-api` | `ALLOWED` in [`check-backend-public-api.mjs`](../../scripts/check-backend-public-api.mjs) |
| copied code | `pnpm check:duplication` | [`duplication-budget.json`](../../scripts/duplication-budget.json) |
| scopes, policies and authentication on every route | `route-scope-coverage`, `route-policy-coverage` and `route-auth-coverage` specs | their inventories |
| error codes documented and translated | `error-catalog-coverage.spec.ts` | none |
| migrations: names, `down()`, `timestamptz`, indexes | `migration-timestamps.spec.ts`, `schema.integration.spec.ts` | a list in the spec |
| prompts current, used and out of strings | `prompt-files.spec.ts`, `pnpm check:prompt-strings` | `LEDGER` in [`check-prompt-strings.mjs`](../../scripts/check-prompt-strings.mjs) |

An entry in a ledger names a known breach and its reason. Adding one deserves
the scrutiny of deleting the rule. An entry that no longer matches fails in
the structure check, the module graph and the prompt-strings check, so those
only shrink. The dependency-cruiser entries and the public-API `ALLOWED` list
have no such check: remove a dead one yourself.

**Nothing catches these. Look for them in review:**

- [ ] A tenant read starts from `scopedQuery(scope)`.
- [ ] An existing row is not written with a bare `save` when two writers can
      reach it.
- [ ] A cap is counted under a lock in the insert's transaction.
- [ ] A listener whose failure matters sets `suppressErrors: false`, and is
      idempotent.
- [ ] An outbound call has a deadline and a size cap.
- [ ] Each failure the route can raise has its `@ApiProblemResponse`, and it
      is a catalog entry and not a bare Nest exception.
- [ ] `pnpm generate:api-client` ran after a contract change.
- [ ] A log line carries no prompt, recipient, email or upstream detail.
- [ ] A cost is not rounded as a float, and a day is not 24 hours when a
      person means tomorrow.
- [ ] The release before this one can read the schema this one leaves.
- [ ] The spec fails when the behaviour it names is broken.
