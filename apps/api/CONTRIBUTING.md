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
*Pending* means it is not done yet. *A practice* is one file of
`pnpm check:practices`, named here by its id: it refuses new code that breaks the
rule, and lists the old in a ledger ([section 18](#18-what-is-enforced-and-what-is-not)). The
[scorecard](./SCORECARD.md#shipped-and-pending) lists what each refactor
assignment, a `REF-` id, left behind.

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
one module with the same closed set of directories. The table of directories and
file names, and how a module too large to read holds smaller ones, is in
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
   Example: [`require-active-project.policy.ts`](./src/sessions/application/launch/require-active-project.policy.ts).
4. It leaves the process → a port and an adapter or gateway in
   `infrastructure/`.
   Example: [`gmail.gateway.ts`](./src/mail/infrastructure/gmail.gateway.ts).
5. It turns one shape into another and decides nothing → a mapper, in the layer it
   serves
   ([section 7](#7-dtos-and-mappers)).

**Start from a real module.** [`projects/`](./src/projects/) is the smallest
one that shows most of this guide: a tenant repository, a cursor policy, a
mapper, named errors, a contribution registry and a typed test double. Its
commands answer an id, nothing, or what no query can read back
([section 7](#7-dtos-and-mappers)). Start a new one with the
`/scaffold-module` skill.

Decisions worth knowing before you argue with them:

- **There is no `services/`.** The check rejects the directory and says which
  of the five answers above to use.
- **A domain file loads `@oppenheimer/backend-ddd/domain`, not the package
  root.** The root re-exports the persistence half, so importing it loads
  TypeORM into the domain. A cursor policy takes `listCursorOf` or
  `keysetCursorOf` from `@oppenheimer/backend-ddd/paging`, as
  [`project-list-cursor.policy.ts`](./src/projects/domain/project-list-cursor.policy.ts)
  does. A type-only import of the root is fine.
- **A wide aggregate keeps one port and splits its adapter.**
  [`work-session.repository.ts`](./src/sessions/database/work-session.repository.ts)
  constructs one plain class per member table, each on the transaction the
  adapter opened.
- **A setting is an argument to the domain.** `ConfigService` is read in a
  handler's private getter or an `application/` resolver, as
  [`automation-limits.resolver.ts`](./src/automations/application/automation-limits.resolver.ts)
  does, and the values are passed in.
- **One decision sits in the repository: whether a cap is reached.** The count
  and the insert have to share a lock ([section 4](#4-insert-and-update-boundaries)),
  so the repository compares them. The cap itself is still an argument. Any other
  check that must hold under the lock asks the entity or a policy with the locked
  row.

> **Enforced by** `pnpm check:api-structure` (where a file lives, its name, the
> caps), `pnpm --filter @oppenheimer/api arch` (what it may import) and the
> practices `controller-skips-the-bus` (what a controller is handed),
> `decision-outside-domain`, `clock-in-domain`, `block-without-its-base`,
> `unregistered-class`, `setting-default-typed-twice` and `unknown-setting` (a config no
> module loads, a key it does not have, `getOrThrow` on one that may be missing,
> `process.env` in a module, a lookup in a handler's method).
> **Status:** shipped. No domain file loads the ddd root, and
> `domain-loads-ddd-domain` in [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs)
> excuses none.
> Rules: [`nestjs-architecture.md`](../../.agents/rules/nestjs-architecture.md),
> [`nestjs-di.md`](../../.agents/rules/nestjs-di.md).

## 2. Dependencies between modules

[`module-graph.json`](./module-graph.json) lists which module may import from
which. The key is the importer: `"tasks": ["projects", "sessions"]` lets
`src/tasks` import from those two. An import with no entry fails, and so does
an entry nothing uses, so a new coupling is always a visible line in the diff. Modules never
form a cycle, listed or not, and a type-only import counts. All of this holds between
a module and one in its `modules/` too, which goes by its path:
`"<module>/modules/<part>": ["<module>"]`.

What another module may import is its public surface: `domain/`, `dtos/`, its
ports, DI tokens, `*.command.ts` and `*.query.ts`, guards, decorators,
resources and ORM entities. Handlers, controllers, repositories and mappers
are private.

**A module's tables are written by its own repositories only.** Another module
asks the owner: a port that takes its transaction's `manager`, as
`UserRoleRepositoryPort.setRolesForUser` does, a command or an event.

**What a list shows of another module beside each row is read in a join**, as
[`member.repository.ts`](./src/organizations/database/member.repository.ts) reads each
member's name: a port would be asked once a row. **One fact that code acts on** (whom
to write to, whether an account exists) comes through a narrow port of its owner, as
`USER_LOOKUP` is for an account. Only a module that also writes the aggregate, as
`profile` does an account, takes its whole repository port.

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
- the contributor: [`session-project-usage.resolver.ts`](./src/sessions/application/usage/session-project-usage.resolver.ts)

The contributor spreads `contributeUsage([...])` into its own `providers`, so
the class is built in the injector that has its ports. With nobody registered
the registry refuses (`PROJECTS_003`) and never assumes there is nothing open.
The same shape carries credential kinds (`AuthModule.contributeCredentials`),
account erasure, host usage, the bots' tools of a submodule
(`BotsChatModule.contributeTools`), inbound event sources, the subjects routines watch
(`InboundEventsModule.contributeWatchedSubjects`), automation run targets,
bot copies and what goes with a bot's cleared memory (`BotsModule.contributeMemoryClear`).

**A trigger records why it fired, and the owner of the work runs it.**
`automations/` keeps the firing: the cause, what its guards decided, and the id
of the session or the bot's turn it dispatched. Nothing of the run is copied
back: the runs list joins it. An outside event of a new kind comes in through a
source of `inbound-events/` (`contributeSources`), which refuses the same signed
body twice and says who caused it. Only a routine's own webhook posts to
`automations/`.

**An adapter lives with the port it implements**, not with the transport it
uses. The adapters that reach a host over its link are in their owners'
`infrastructure/` (`relay-*.adapter.ts`), so `links/` imports no module.

`auth` is a kernel: its production code imports only itself and `src/config`,
apart from the one sign-up handler that dispatches two commands. What it needs
from a feature it declares as a token that the feature binds, as `roles` binds
`ABILITY`.

> **Enforced by** `pnpm check:api-structure` (the graph, and cycles), `arch`
> (`no-cross-module-internals`, `no-module-imports-the-root`,
> `only-wiring-imports-a-module`, `auth-is-a-kernel`, `no-circular`) and the practices
> `foreign-table-write` and `whole-repository-for-a-fact`.
> **Status:** shipped: no cycle between modules. Imports of the kernel (`auth`,
> `authz`) are not in the graph, so its cycles with some features are not caught.
> No module takes another's whole repository port to read a fact. The one write to
> another's table that stays says why above it.

## 3. Query boundaries

**A handler never sees a query builder.** It calls a port; the repository owns
the SQL, the scope and the page.

**A tenant read takes an `AccessScope`.** The repository extends
`ScopedRepositoryBase` and starts from `scopedQuery(scope)`, which adds the
organization and grant predicates and throws when it is handed no scope.
`unscopedQuery(reason)` exists for sweeps and refuses a blank reason. A
hand-written statement holds `"organizationId"` to the caller's. A read that has to
cross workspaces says who asks and why above it:
`// allow(unscoped-read): <why>`. Another workspace's id answers "not found", never
an empty list, null or zero.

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
| a plain list that only needs to stop growing without a page | the shared list page: `ApiListPageQuery()`, `listPageRequestOf`, `readListPage` | [`find-user-roles-page/`](./src/roles/queries/find-user-roles-page/) with [`user-role-cursor.policy.ts`](./src/roles/application/user-role-cursor.policy.ts) |
| a stable order and a total the reader shows | an offset page: `paginationSchema`, the rows and their `total` from the port, and `toPageMeta` in the mapper | [`find-whatsapp-chat-routes/`](./src/whatsapp/queries/find-whatsapp-chat-routes/) |
| a list something keeps small on write | the whole list, its bound stated | [`find-bot-skills.http.controller.ts`](./src/bots/queries/find-bot-skills/find-bot-skills.http.controller.ts) |

**A whole list says what bounds it.**

- A `GET` that answers a bare array: on a `// Bounded: <why>` line among its
  decorators (a cap enforced on write, a catalog in code, a vendor's own page). It is
  the only shape the check reads.
- A list inside an object: in the `description` of its field, how many at most and
  where the rest is, as `grown` in
  [`tool-analytics.response.schema.ts`](../../packages/api-contracts/src/analytics/tool-analytics.response.schema.ts).
- A `POST` that answers a row for each id it was sent: in its description, the
  `.max()` of its request, as [`lookup-inbox-marks/`](./src/inbox/queries/lookup-inbox-marks/).

**A list that older readers hold is not changed in place.** An array gains
`GET <list>/page` beside it with the same scopes and policies, every reader of
ours moves to the page, and the array keeps its ledger entry until no reader is
left. Its order is part of what they rely on, and so is what a cursor means: another
order is a new parameter whose default is the old one, as `order` in
`listBotRoutinesQuerySchema` (`packages/shared/src/schemas/automation.schema.ts`).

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
> (`typeorm-stays-in-the-adapters`, `handlers-depend-on-port-not-adapter`),
> each module's integration specs and the practices `statement-in-a-use-case`,
> `unscoped-read` (a read names a workspace) and `read-per-row`. That the workspace is
> the caller's own is a reviewer's question.
> **Status:** shipped: every list has a page or a stated bound. The check's
> `LEDGER` holds the unbounded arrays kept for older readers
> ([inventory](./ARCHITECTURE.md#arrays-kept-beside-their-page)). The cursors of
> the host timeline, a bot's revisions, a Plan column and the session transcript
> are still encoded by hand.

## 4. Insert and update boundaries

A repository method is one transaction. When a write has several statements,
or may stage something, it runs in
`this.outbox.transaction(async (manager) => …)` and every statement uses that
`manager`. Pick the write by what can race with it:

| The write | Use | Copy |
| --- | --- | --- |
| a new aggregate, not tenant data | `TypeOrmRepositoryBase.insert` | [`user.repository.ts`](./src/users/database/user.repository.ts) |
| an edit two writers can make | `writeVersioned`, with the handler's work inside `retryOnVersionConflict` | [`host.repository.ts`](./src/hosts/database/host.repository.ts), [`host-write-retry.policy.ts`](./src/hosts/application/host-write-retry.policy.ts) |
| the same, on a table with no version column | an `UPDATE` of only the columns this edit changed; the entity records which | `save` in [`bot.repository.ts`](./src/bots/database/bot.repository.ts), `saveSettingsIfActive` in [`project.repository.ts`](./src/projects/database/project.repository.ts) |
| an edit whose rule needs the row as it is now | the row locked, changed by a callback and saved in one transaction | `edit` in [`role.repository.ts`](./src/roles/database/role.repository.ts) |
| a transition only one writer may win | `UPDATE … WHERE id AND status = <status when loaded>`, won only if one row changed | [`bot-approval.repository.ts`](./src/bots-chat/database/bot-approval.repository.ts) |
| an insert under a cap | an advisory lock per owner, then count, then insert, in one transaction. `SELECT … FOR UPDATE` on the owner's row does as well. One `INSERT … SELECT` that counts does not: two at once each miss the other's row. A cap kept as one counter row is a conditional upsert on it ([`places-usage.repository.ts`](./src/bots-chat/modules/places/database/places-usage.repository.ts)) | [`api-token.repository.ts`](./src/api-tokens/database/api-token.repository.ts) |
| many rows, some already stored | batched `INSERT … ON CONFLICT DO NOTHING RETURNING` | [`inbound-event.repository.ts`](./src/inbound-events/database/inbound-event.repository.ts) |
| an update that must respect a scope | the scoped read as a sub-query of the `UPDATE` | [`project.repository.ts`](./src/projects/database/project.repository.ts), `saveSettingsIfActive` |
| a sweep that claims due work | `FOR UPDATE SKIP LOCKED`, restaging the jobs in the same transaction | `restageStalled` in [`automation-run.repository.ts`](./src/automations/database/automation-run.repository.ts) |

**Two edits made at once must both hold.** Writing every column from a copy
read earlier puts back what someone else has just changed, even when the
request named one field. Prove it with a spec that loads two copies, changes a
different field on each and saves both. A client that names the version it read
is refused with a conflict instead; one that names none has its edit made again
on the latest row, as
[`edit-over-rivals.policy.ts`](./src/tasks/application/edit-over-rivals.policy.ts)
does for tasks and milestones.

The batched insert, in the order that matters. This is
`InboundEventRepository.recordProcessed`:

1. Drop duplicate business keys in memory, keeping the first.
2. Insert at most 500 rows a statement. Postgres accepts 65,535 parameters in
   one, and every column of every row is a parameter.
3. `RETURNING` the business key as well as the id, and match rows back **by
   key**. A conflicting row does not come back, so positions do not line up.
4. Stage events only for the rows that landed.
5. Update the parent row and stage, still inside the transaction.

`writeWithEvents(entities, write)` opens a transaction only when an entity has
events to stage. A write of several statements that may carry none uses
`outbox.transaction`.

> **Enforced by** integration specs against a real Postgres, module by module, and
> the practices `unlocked-save` (TypeORM's `save`, and an `update`, `set` or `upsert` of
> the whole record, only on a row the same method locked),
> `statement-skips-transaction` (every statement on the `manager`) and
> `count-then-insert`. That two edits both hold takes a spec.
> **Status:** shipped. Repositories no longer save an existing row from a stale copy:
> users, roles and settings save under a row lock, feature flags and their
> segments under one lock for all flag writes, and the rest use one of the
> writes above. The automation, voice and utility-model settings are one
> `INSERT … ON CONFLICT` naming only the columns sent, so two saves of
> different choices both stay; the utility model is a single choice, and the
> last save of it stands. `HostRepository` is the only caller of the shared
> `writeVersioned`; `automations`, `tasks` and the conversation summaries
> version their rows with their own SQL. `TypeOrmRepositoryBase.saveIf` and
> `saveVersioned` exist and no API repository calls them.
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
  and the new API side by side for a few seconds on the migrated schema. A
  migration that drops, renames, retypes or tightens something, or rewrites rows,
  says above the statement why the previous release still works:
  `// allow(breaking-migration): <why>`.
- **Never rename a migration that may have run, nor change what it runs.** The
  database remembers it by class name, and runs it once.
- A migration that edits a role's permissions bumps the counter that caches
  them ([`rbac-roles.md`](../../.agents/rules/rbac-roles.md)).
- Points in time are `timestamptz`; every foreign key has an index behind it.

Design the table first with the `/design-database` skill. Its
[`check-migration.mjs`](../../.agents/skills/design-database/scripts/check-migration.mjs)
runs up, down and up again on a scratch database.

> **Enforced by**
> [`migration-timestamps.spec.ts`](./src/__tests__/migration-timestamps.spec.ts)
> (names, folders, shared or future timestamps),
> [`schema.integration.spec.ts`](./src/__tests__/schema.integration.spec.ts)
> (the design rules in [`schema-rules.ts`](./src/__tests__/schema-rules.ts), entities
> that say what the migrations built, every `down()`) and the practices
> `hand-picked-migration` (a new one's timestamp, folder and header),
> `rewritten-migration` (any change in the file of one on `main` to what it runs or
> is called),
> `misdeclared-column` (what an entity says of a date, of a union and of a column's
> name) and
> `breaking-migration`, which asks a new one for the reason. Whether the reason is
> true, and whether a new constraint refuses what the previous release writes, is a
> reviewer's question.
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
    Y->>DB: mark processed (purged later)
  else threw
    Y->>DB: back off, retry, park as failed after the last attempt
  end
```

| You owe | Stage with | Retries belong to |
| --- | --- | --- |
| a reaction other modules may add to | the aggregate's event, `stageEvents` | the outbox, for minutes and not hours: `DEFAULT_MAX_ATTEMPTS` in [`outbox.service.ts`](../../packages/backend/ddd/src/outbox/outbox.service.ts) |
| one piece of work on a queue | `stageJob` | the queue's own options once it is added |
| a job for each row a sweep claimed | `stageJobs`, all in the sweep's transaction | the same |

Rules that are easy to miss:

- **Every listener says what becomes of its failure.** `{ suppressErrors:
  false }` has the outbox deliver the event again, and is the usual answer.
  `{ suppressErrors: true }` accepts the loss, and `NOT_RETRIED` in
  [`event-listener-retry.spec.ts`](./src/__tests__/event-listener-retry.spec.ts)
  says why. Leaving it out fails that spec: Nest's default logs the rejection
  and swallows it, so the relay marks the row delivered. Copy
  [`user-deactivated.domain-event-handler.ts`](./src/users/application/event-handlers/user-deactivated.domain-event-handler.ts).
- **Listeners are idempotent.** Delivery is at least once, and one row is one
  delivery to *every* listener of that event: when one throws, all of them run
  again. Key the effect on a stable id, as
  [`github-pull-wakes.domain-event-handler.ts`](./src/sessions/application/event-handlers/github-pull-wakes.domain-event-handler.ts)
  does.
- **One failed row does not hold back the rest.** A listener, a processor or a
  sweep that works through several rows tries them all, then throws the first
  failure, so the next delivery repeats only what is still owed.
- **A late delivery reads the current state before it acts.** An event can
  arrive minutes after it was raised, when a person has already undone what it
  reports.
  [`slack-access-lost.domain-event-handler.ts`](./src/automations/application/event-handlers/slack-access-lost.domain-event-handler.ts)
  does both. A listener that only records what did happen writes it as told,
  keyed by the event's id and dated by the event's own time: that stays true
  whatever came after. Copy
  [`bot-routine-activity.domain-event-handler.ts`](./src/bots-chat/application/event-handlers/bot-routine-activity.domain-event-handler.ts).
- **A listener gets a plain object**, the event's fields, not the class. Rely
  on no order between rows: a batch is published concurrently.
- **Every event and job carries a `reason`**, a sentence that explains the row
  to whoever reads the table.
- **A queue is registered in one place**,
  [`queue.module.ts`](./src/queue/queue.module.ts), with its name in
  `QUEUE_NAMES`. One the outbox feeds is marked `stagedOnOutbox: true`; without
  it a staged row fails, retries and parks.
- **A job's name is one constant**, read by what stages the job and by the
  processor that takes it. A name the processor does not know is logged, and the
  work is dropped.
- **Recurring work** is `queue.upsertJobScheduler` in a processor's
  `onApplicationBootstrap`, which is one entry in Redis however many replicas
  run. Copy
  [`outbox-retention.processor.ts`](./src/outbox/infrastructure/outbox-retention.processor.ts).
  There is no `@Cron`.

> **Enforced by**
> [`outbox.integration.spec.ts`](./src/outbox/__tests__/outbox.integration.spec.ts),
> [`queue-registration.spec.ts`](./src/queue/__tests__/queue-registration.spec.ts),
> [`event-listener-retry.spec.ts`](./src/__tests__/event-listener-retry.spec.ts) and
> the practices `row-stops-the-rest`, `processor-does-the-work`, `recurring-work`,
> `event-skips-outbox`, `listener-of-another-event`, `job-nobody-takes` and
> `rate-limit-without-limiter` (a worker that holds its queue). That a listener is safe
> to repeat is a reviewer's question.
> **Status:** shipped: every `@OnEvent` listener is retried, or is in the spec's
> `NOT_RETRIED` with its reason.

## 7. DTOs and mappers

**Requests.** The Zod schema lives in `@oppenheimer/shared`; the DTO is one
line in the slice:

```ts
export class CreateProjectRequest extends createZodDto(createProjectSchema) {}
```

([`create-project.request.dto.ts`](./src/projects/commands/create-project/create-project.request.dto.ts)).
Take the id of an account, workspace, project, bot, session, host, automation or
task from [`ids.ts`](../../packages/shared/src/schemas/ids.ts)
(`projectIdSchema`), and any other id, an instant or a URL from
[`scalars.ts`](../../packages/shared/src/schemas/scalars.ts) (`uuidSchema`,
`instantSchema`, `absoluteUrlSchema`): Zod's own `uuid()`, `datetime()` and
`url()` refuse values the API has always accepted. Put a `.default()` on the
create schema only: under `.partial()` it fills the default in, and an update
resets what the caller left out. The global pipes drop the characters Postgres
refuses (NUL, lone surrogates) from everything but passwords, and then validate.
Markup arrives as typed, so escape it wherever text is written into HTML.

**Responses.** The Zod schema lives in
[`@oppenheimer/api-contracts`](../../packages/api-contracts/README.md), under the module's
name, and its class in `dtos/*.response.dto.ts` is one line:

```ts
export class ProjectResponseDto extends createZodDto(projectResponseSchema) {}
```

([`project.response.dto.ts`](./src/projects/dtos/project.response.dto.ts)). An instant is an
ISO string there, so the mapper calls `.toISOString()`. A class with
fields of its own fails the check. **Only a mapper builds one**, a page's `meta` included:
`new XResponseDto()`, `as XResponseDto` or `satisfies XResponseDto` anywhere else
fails the check. An object literal of two or more fields that becomes a response
counts as building one, whether its type is written down, cast, or named by the
route's `@ApiResponse` alone. A probe's answer does not.
A request class name ends in `Request` and a response class name in `Dto`, or
the generated client does not export it.

**Mappers.** Each is in the layer it serves, named for its aggregate, at most 300
lines, importing no domain event:

- between rows and the domain, in `database/`:
  [`project.mapper.ts`](./src/projects/database/project.mapper.ts)
  (`toPersistence`, `toDomain`);
- the answer, in `dtos/` beside its class:
  [`project-response.mapper.ts`](./src/projects/dtos/project-response.mapper.ts)
  (`toResponse`, `toPageResponse`);
- what a vendor answers, in `infrastructure/`.

What goes in the mapper and what does not:

| It | Goes in | Example |
| --- | --- | --- |
| copies fields from one shape to another | the mapper of that layer | `ProjectResponseMapper.toResponse` |
| narrows an `unknown` vendor answer | the mapper, once | [`organization-auth.mapper.ts`](./src/organizations/infrastructure/organization-auth.mapper.ts) |
| parses stored JSON under rules of its own | a domain policy the mapper calls | [`bot-message-step.policy.ts`](./src/bots-chat/domain/messages/bot-message-step.policy.ts) |
| encodes a cursor | `domain/` or `application/*-cursor.policy.ts` | [`project-list-cursor.policy.ts`](./src/projects/domain/project-list-cursor.policy.ts) |
| decides what a request owes the log, or raises an event | the entity or a domain factory | [`session-log-entry.factory.ts`](./src/sessions/domain/session-log-entry.factory.ts) |

A mapper that outgrows the cap usually holds rules: move those to the domain
first. If it is still too long, split it by shape and inject one into the
other, as [`automation-response.mapper.ts`](./src/automations/dtos/automation-response.mapper.ts)
takes `AutomationRunResponseMapper`.

A nullable enum needs no special care: `withNullInEnums`
([`openapi-document.ts`](./src/openapi-document.ts)) adds the `null` the
generated client would otherwise leave out of its type.

**After changing a route, a DTO or an error on a route**, run
`pnpm generate:api-client` and commit `openapi.json` and the generated client.
`pnpm ci:local` fails when either is stale.

> **Enforced by** `check:api-structure` (`response-dto-outside-mapper`,
> `mapper-over-cap`, `mapper-imports-domain-event`, `mapper-at-module-root`),
> `arch` (`database-knows-no-response`, `orm-entity-stays-in-database`),
> [`openapi-document.spec.ts`](./src/__tests__/openapi-document.spec.ts),
> [`route-documentation.spec.ts`](./src/__tests__/route-documentation.spec.ts)
> (a description, a refusal for an id, the codes a use case raises), the
> CI step "API document and client are current" and the practices
> `hand-written-response`, `undecorated-field`, `unparsed-body`, `hand-built-response`, `hand-built-entity`,
> `mapper-decides` and `command-returns-entity`.
> **Status:** shipped, with no ledger: no mapper is over the cap or picks a default or a
> state, and no controller or handler writes a response out as a literal. A command
> answers an id or nothing, and what no query can read back. The repository is on one
> Zod, version 4, and the practice `zod-own-format` refuses its `uuid()`, `datetime()`
> and `url()` in a schema of `@oppenheimer/shared` or a request DTO.

## 8. Errors

Every failure a client can see is an entry in the module's catalog,
[`domain/<module>.errors.ts`](./src/projects/domain/projects.errors.ts):

```ts
ARCHIVED: { code: 'PROJECTS_004', message: 'That project is archived', httpStatus: 409 },
```

```mermaid
flowchart LR
  T["throw new XNotFoundError(options)"] --> F["AllExceptionsFilter"]
  N["a bare Nest exception"] --> F
  F -->|"catalog entry"| P["problem+json with code, title, detail"]
  F -->|"bare exception"| Q["about:blank, no code"]
  F -->|"5xx"| L["logged with its stack, reported<br/>unless reported: false"]
```

- `message` becomes the `title` and never changes per request. What varies
  goes in `detail`; what a client branches on goes in `extensions`.
- A `5xx` that a person's own host causes by being offline or slow carries
  `reported: false`: it stays in the log and out of Sentry, where nobody could act
  on it. When a code has other causes too, the throw says it instead.
- A lookup that must find something uses
  `requireFound(found, ProjectNotFoundError, { detail })`.
- A bare `NotFoundException` or `ForbiddenException` reaches the client with
  no code. Throw the catalog's class.
- An error raised in a `catch` passes the one it caught as `cause`, unless the
  `catch` has just logged it (`loggedError`, `loggedStack`). When it must not travel,
  because it quotes a secret or a callee has logged it, say so on the line above:
  `// allow(lost-cause): <why>`.
- An upstream error is folded onto the catalog in the gateway, with the
  original kept as `upstreamCode`:
  [`admin-error.util.ts`](./src/admin/infrastructure/admin-error.util.ts).
- Write the `detail` yourself; the vendor's own words go in `upstreamMessage`,
  which is logged and never sent, and in `cause`.

**What a route documents.** Each failure its own code can raise, with
`@ApiProblemResponse`:

- A route that writes and then reads the row back documents the not-found of
  that read, because the row can be removed in between. Copy
  [`link-whatsapp.http.controller.ts`](./src/whatsapp/commands/link-whatsapp/link-whatsapp.http.controller.ts).
- A route that takes a body or a query documents the 400 `VALIDATION_FAILED` of its
  schema. A route with one `@ApiProblemResponse` for its 400 names it there, beside the
  route's own codes.
- A list with a cursor documents its 400 with both codes: `VALIDATION_FAILED` for a
  limit or a filter out of range, `GENERIC.ARGUMENT_INVALID` for a cursor it did not
  issue. Copy
  [`find-user-roles-page.http.controller.ts`](./src/roles/queries/find-user-roles-page/find-user-roles-page.http.controller.ts).
- A route with a `@Throttle` of its own documents 429 `RATE_001`. The global limit
  is not repeated on every route: [`errors.md`](../docs/docs/errors.md) says any
  route can answer it.

**A module raises its own entries as named classes.**
`application/<module>-errors.factory.ts` builds one for every entry of the
catalog with `namedCatalogErrors` and exports those the code throws:

```ts
const { classes } = namedCatalogErrors('Project', ProjectErrors);
export const ProjectNotFoundError = classes.NOT_FOUND;
```

([`project-errors.factory.ts`](./src/projects/application/project-errors.factory.ts)).
The problem document is the same as a plain `AppError`'s; the stack, the log
and Sentry get a name. An entry chosen while running goes through the factory's
`raise`, as [`session-errors.factory.ts`](./src/sessions/application/session-errors.factory.ts)
does for a session's refusal.

**Another module's entry stays a plain `AppError`**, because one module does
not import another's factory: `sessions` raises `PROJECTS_001` as
`new AppError(ProjectErrors.NOT_FOUND, …)`. So across modules compare
`error.code`, never `instanceof`. What else stays plain, and why, is in
[`errors.md`](../docs/docs/errors.md#what-is-raised-without-a-named-class).

**A new code needs four things:** the catalog entry; `@ApiProblemResponse` on
the route; a row in [`errors.md`](../docs/docs/errors.md); a message under
`errors.byCode` in every locale of `packages/translations`.

> **Enforced by**
> [`error-catalog-coverage.spec.ts`](./src/__tests__/error-catalog-coverage.spec.ts):
> unique codes, the docs row, the translations.
> [`named-errors.spec.ts`](./src/__tests__/named-errors.spec.ts): a class for
> every entry of every catalog, and no module raising its own entry plainly. The
> practices `codeless-failure`, `plain-error`, `lost-cause` and `undocumented-failure`,
> which compares a route with what it and its handlers raise by name and with what the
> schema of its body or query refuses; what an entity, a port or an injected class
> refuses is a reviewer's question.
> **Status:** shipped in every module with a catalog; the metrics probe still raises a
> bare `NotFoundException`. Of the failures the practice reads, no route leaves one
> out. A plain error that stays says why above it: `// allow(plain-error): <why>`. Nothing
> checks for an undocumented `extensions` field ([gaps](./SCORECARD.md#gaps)).

## 9. Logs and metrics

One object per line, fields at the top level, the stack as the second argument
of `error`. **A caught error reaches a log through `loggedError(error)` or
`loggedStack(error)`** (`@oppenheimer/backend-core`), never as `error.message`
or `error.stack`: they cap the text, and drop what a database or a model
provider quoted in it.

```ts
this.logger.error({ message: 'Subscription sync failed', subscriptionId }, loggedStack(error));
```

Never log headers, query strings, bodies, emails or names;
`userId` and the correlation id are already on the line. A row that was skipped, a
run that was cut short and a job that failed its last attempt are logged, with the
id and the reason: Bull Board forgets the job, and not every deployment has an error
tracker. Copy `logIfFinal` in
[`email.processor.ts`](./src/queue/infrastructure/email.processor.ts).

**An event worth searching for gets a typed builder** in
`application/<subject>-log.factory.ts` (or `infrastructure/<subject>-log.util.ts`
when an adapter logs it): a pure function that returns an
interface with a literal `message`. An event is worth it when somebody will ask
what became of one thing, by its id: a run refused, a mail or a reply not sent, a
job given up, a token revoked, an account deleted. A line that is only read beside
its neighbours (a link that opened, what a sweep counted) is built in place.

```ts
this.logger.warn(runRefusedAtDispatchLog({ runId, target, code }));
```

Copy
[`automation-run-log.factory.ts`](./src/automations/application/runs/automation-run-log.factory.ts).
The parameter type names every field that may be logged, so a prompt, a
recipient or an upstream `detail` cannot slip in with a spread. Search for the
literal message in Loki; treat changing it as changing an interface.

A metric is a `ModuleMetrics` constant, registered with
`createMetricsProvider`, whose labels are closed sets: never an id. Copy
[`cache-metrics.adapter.ts`](./src/redis/infrastructure/cache-metrics.adapter.ts).

> **Enforced by** the type of each builder and its spec, and the practice
> `log-shape`: a fixed message, an error through `loggedError` or `loggedStack`, no
> field named for a person's words, address or credential, no `url` or `query` of a
> request, and no `console.*`. No check requires a builder.
> **Status:** shipped; the one call that breaks the shape says why above it. Of
> the jobs that fail for good only a refused email is logged:
> `job-failure-reporting.adapter.ts` tells the error tracker, where there is one.
> Rules: [`api-config.md`](../../.agents/rules/api-config.md) ("Logging").

## 10. Time and money

**Time.** `Time`, `Duration`, `Clock` and `FakeClock` are defined in
`@oppenheimer/shared/time`, which depends on nothing. `domain/` imports them from
there; everything else in the API imports the same classes from
`@oppenheimer/backend-core`. Arithmetic on instants reads:

```ts
this.clock.now().subtract(Duration.days(retentionDays)).toDate()
```

([`outbox-retention.processor.ts`](./src/outbox/infrastructure/outbox-retention.processor.ts)).
A length of time is a `Duration` too: `Duration.hours(1).toSeconds()`, never
`3_600`. A `Duration` is elapsed milliseconds, so `Duration.days(1)` is 24 hours and
not "tomorrow at the same time"; a calendar day needs the reader's time zone.
Ports and persistence keep taking `Date`: convert at the edge.

What time it is comes from the injected `Clock`, which `ClockModule` binds for the
whole API. A handler reads it once and hands that instant on, so two steps of one
request never disagree; a domain rule and a stamp take it as an argument:

```ts
const now = this.clock.now().toDate();
```

([`create-api-token.command-handler.ts`](./src/api-tokens/commands/create-api-token/create-api-token.command-handler.ts);
its spec passes `new FakeClock(…)` and moves it with `advance`). Time that passes inside one process (a timeout, a
round trip) is measured on the monotonic clock, not with `Date.now()`, which
jumps when the machine's clock is set: subtract two `performance.now()` readings.

**Money and exact numbers.** Never add, subtract, multiply, divide or round an
amount of money with JavaScript's operators, in dollars or in cents: what is left of
one is `sumExact([budget, -spent])`.

| You hold | Use | Copy |
| --- | --- | --- |
| a cost that is a `number` on the wire | `sumExact`, `divideExact`, `roundHalfUp` from `@oppenheimer/shared/decimal` | [`analytics-response.mapper.ts`](./src/analytics/dtos/analytics-response.mapper.ts) |
| token counts to price | `CostTally` or `costOf` from `@oppenheimer/shared/pricing` | [`bot-tab.policy.ts`](./src/analytics/domain/bot-tab.policy.ts) |
| an amount in a currency | `Money` from `@oppenheimer/math`: bound to its currency, refuses to mix two | [`formatter.ts`](../../packages/backend/i18n/src/formatter.ts) |
| a decimal string | `SafeMath`: `divide` and `round` make you name the scale and the rounding | [`tool-analytics-response.mapper.ts`](./src/analytics/dtos/tool-analytics-response.mapper.ts) |

`domain/` may import `@oppenheimer/shared` but not `math`, which is why the
bridge lives in `shared`. An exact sum is several times slower than a float:
price a tally once, not every row. Where a number still crosses, and the plan
to end it, is in the [package README](../../packages/math/README.md).

> **Enforced by** the packages' own specs, the practices `raw-time`,
> `clock-in-domain`, `clock-not-injected` and `float-money`, and `check:api-structure`
> (`clock-arithmetic`, `clock-read-unlisted`): `Date.now()` is read only in the
> files that `CLOCK_READS` names, each with its reason.
> **Status:** time and money are shipped: `raw-time`, `clock-not-injected` and
> `float-money` have no ledger, and a place that stays says why above it
> (`// allow(<practice>): <why>`).
> Costs are still JavaScript numbers on the wire. That is temporary, for
> compatibility: moving them to decimal strings goes
> [in stages](../../packages/math/README.md#moving-the-cost-bridges-to-decimal-strings),
> and the first is done.

## 11. Cache and shared state

Inject the abstract `CacheService` from `@oppenheimer/backend-cache`. Every
write takes a lifetime in **seconds**; zero, a negative or a non-number throws.
Build the key with `cacheKey<T>(namespace, …parts)`, in one file that owns the
namespace. A key names everything its value depends on: the workspace, the person,
the language, the parameters.

| You need | Use | Not |
| --- | --- | --- |
| a value computed on a miss | `getOrSet(key, ttl, load)`, and `del` to invalidate | `get`, then `set` |
| something that happens once | `setIfAbsent` to claim, `take` to redeem | `get`, then `del` |
| a lock | `acquireLock`, then `release()` in a `finally` | `setIfAbsent`, then `del`: it can free the next holder's lock |
| a ticket | `issueSingleUseTicket` | a random string of your own |
| at most N entries for one owner | `setWithinLimit` | count, then `set` |
| a counter or a high-water mark every replica shares | `incrementBy`, `setMax` | a field on a provider |

Copy [`github-user-grant.resolver.ts`](./src/github/application/credentials/github-user-grant.resolver.ts)
for a lock (it reads again under it, and keeps the grant when Redis is down)
and [`cache-parked-file.adapter.ts`](./src/links/infrastructure/cache-parked-file.adapter.ts)
for a limit.

- `getOrSet` runs one load per key **per process**. Three replicas can load
  three times when a key expires.
- A `del` beats a load already running, on every replica: that load is not
  stored. A caller that had joined it still gets its answer, once.
- `getOrSet` falls through to the load when Redis is down; `get`, `mget`,
  `set`, `take` and `acquireLock` throw. Decide which one your caller can bear.
- Do not give a shared load one caller's `AbortSignal`: stopping that caller
  would fail the others.
- [`RedisModule`](./src/redis/redis.module.ts) owns the shared connection and
  closes it. Never `quit()` it, and never open another client for commands.
- A write to Better Auth's `user` or `session` rows outside Better Auth goes
  through `SESSION_CACHE` ([`AGENTS.md`](./AGENTS.md)).
- A cached permission is invalidated by a counter bumped **in the write's own
  transaction** ([`rbac-roles.md`](../../.agents/rules/rbac-roles.md)).

> **Enforced by** the cache package's specs,
> [`cache-consistency.integration.spec.ts`](./src/redis/__tests__/cache-consistency.integration.spec.ts)
> (two replicas on a real Redis) and
> [`cache-key-owners.spec.ts`](./src/__tests__/cache-key-owners.spec.ts) (one
> owner per namespace, no key written in place), and the practice
> `account-skips-session-cache`. Choosing the right primitive, and what the key
> names, is a reviewer's question.
> **Status:** shipped.

## 12. Outbound transport

Every call to a system we do not run goes through one
`UpstreamLimiter.exchange`, in a gateway, with buckets named for what the
vendor counts.

```mermaid
flowchart LR
  G["gateway"] --> X["limiter.exchange(buckets, send)"]
  X --> W{"paused, over budget<br/>or queue full?"}
  W -->|yes| E["the module's own 429<br/>with Retry-After"]
  W -->|no| S["fetchUpstream(): total deadline,<br/>size cap, cancellation"]
  S -->|"≥ 400"| R["body read for you;<br/>a rate limit pauses the bucket<br/>on every replica"]
  S -->|ok| K["response"]
```

**`exchange` does not bound the call; `fetchUpstream` does.** Make it the
`send`:

```ts
await this.limiter.exchange(
  bucket,
  () => fetchUpstream(url, init, { timeoutMs, maxBytes, signal }),
  readRefusal,
  cost,
  signal,
);
```

- `timeoutMs` covers the whole call, to the last byte of the body, and the
  in-flight slot is held until then.
- `maxBytes` is applied while reading. An answer over it is an error.
- Pass the caller's `signal` twice: to leave the queue, and to cut the request.
- The body's failures surface at `response.text()`, so read it inside the same
  `try` that folds the fault onto your catalog, with the original as `cause`.
- **It never retries.** A write whose answer was lost may have happened: give it
  an id that a second attempt repeats, as a cloud launch does with its
  `Idempotency-Key`.

**A new gateway adds its case to
[`upstream-transport.spec.ts`](./src/__tests__/upstream-transport.spec.ts)**: one
entry in `GATEWAYS` runs it against a stalled, a cut and an oversized answer.

Copy [`google-places.gateway.ts`](./src/bots-chat/modules/places/infrastructure/google-places.gateway.ts),
which does all of it in one method. What does not go through it, and why, is in
the [`backend-core` README](../../packages/backend/core/README.md).

A capability several vendors can provide is one port with an ordered list of
providers; [`src/voice/`](./src/voice/) is the worked example and
`/integrate-provider` walks through it.

> **Enforced by**
> [`upstream-transport.spec.ts`](./src/__tests__/upstream-transport.spec.ts) and
> the voice module's `speech-transport.spec.ts`: a stalled, cut or oversized
> answer from each vendor. The practice `unguarded-vendor-call`, which has no ledger,
> refuses a bare `fetch`, a `fetchUpstream` outside an `exchange`, a `signal` given to
> only one of the two, and a gateway neither spec runs.
> **Status:** shipped for every vendor called over HTTP by our own code. No
> production file calls `fetch` itself. `web_fetch` keeps its own guarded
> client, and Resend, S3 and SMTP use their SDKs, with no deadline of ours.
> Rules: [`integrations.md`](../../.agents/rules/integrations.md),
> [`provider-integrations.md`](../../.agents/rules/provider-integrations.md).

## 13. The bot engine and SDK

```mermaid
flowchart TB
  API["apps/api · bots-chat<br/>credentials, prompts, tools, billing, key failover"]
  AG["@oppenheimer/backend-agents<br/>BotEngine port, createBotEngine"]
  SDK["Claude Agent SDK · OpenAI Agents SDK"]
  RUN["@oppenheimer/agents-sdk<br/>runBotTurn → runTurn, ModelProvider, Transport"]
  HOST["any other host: a page, a Node process"]
  LLM["@oppenheimer/backend-llm<br/>one-shot completions"]
  API --> AG
  API --> LLM
  AG --> SDK
  API -->|"OwnLoopBotEngine, flag bot_engine = own"| RUN
  HOST -.->|"none in the product yet"| RUN
  AG --> LLM
```

- **`packages/agents-sdk`** is one turn for any host, a browser included:
  `runBotTurn(turn, host, signal)`, over `runTurn` and its one pure decision,
  `decide`. It has no dependency, stores nothing, never throws, and ends with
  exactly one `done`. The host hands in `tools` and either an `account` or a
  `model` (a gateway, so a page holds no key), and may hand in `steering`,
  `models` (how an account's model is reached) and `failover` (whether a failed
  call is sent again). It is not published
  ([how to use it](../../packages/agents-sdk/README.md)). What it promises a
  host, and what the host must do, is
  [`CONTRACT.md`](../../packages/agents-sdk/CONTRACT.md).
  `backend-agents/sdk`, which the API imports, re-exports it under the names
  it had before.
- **`backend-agents`** is the port the API speaks, `BotEngine.run(request)`,
  and the only code that imports an agent SDK. `createBotEngine` picks the
  engine; `FakeBotEngine(script)` replays one in a test.
- **`apps/api`** is one host of the SDK, through
  [`own-loop-bot-engine.adapter.ts`](./src/bots-chat/infrastructure/own-loop-bot-engine.adapter.ts),
  which `BotsChatModule` passes to `createBotEngine(hosts, own)`. It keeps
  everything a product decides. The path of a turn is
  [`run-bot-turn.command-handler.ts`](./src/bots-chat/commands/run-bot-turn/run-bot-turn.command-handler.ts)
  → [`bot-turn-context.resolver.ts`](./src/bots-chat/application/turns/bot-turn-context.resolver.ts)
  → [`bot-turn-key-failover.resolver.ts`](./src/bots-chat/application/turns/bot-turn-key-failover.resolver.ts)
  → [`turn-transcript.policy.ts`](./src/bots-chat/application/turns/turn-transcript.policy.ts).

Where a change goes:

| Change | Where |
| --- | --- |
| a model provider on a wire format we speak | a case in `createModelProvider`, and the route in `createBotEngine` |
| a tool for the bot | [`bot-tool.factory.ts`](./src/bots-chat/application/tools/bot-tool.factory.ts) and the module's tools, with a failing eval case first |
| words the model reads | Markdown in `domain/prompts/`, then `pnpm --filter @oppenheimer/api generate:prompts` ([`AGENTS.md`](./AGENTS.md)) |
| what a turn on the own loop does | `run-bot-turn.ts` in the SDK, never the adapter: every host shares it |
| retry on the same key | the engine's `FailoverPolicy`, which a host can replace with `failover` |
| moving to the next key | the API, `bot-turn-key-failover.resolver.ts` |

Bot tools, MCP tools and `opp` run the use case the route runs, and have no rule of
their own.

**A tool that reaches outside Oppenheimer declares `asks`**: it starts or stops
work on a host, posts to GitHub, sends mail. `summarize` writes its card: what
the call will do, and to whom. `asks: true` lets the reviewer clear a call under
Auto, `'always'` leaves it to the person there too, and `'pinned'` also runs
only the call that `normalize` wrote out. `readOnly` is for a tool with no
effect at all, and `defineBotTool` refuses it beside `asks`.

**Who a bot is, what it remembers and what it can do is kept in Oppenheimer's
database**: its persona and job (`bot_document`), its memory (`bot_memory_fact`)
and its skills (`bot_skill`). Its home on a host keeps what a program needs
beside it: projects, commands, state and files. A bot whose turns run in that
home still has the first four there, as files (`HOME_OWNED_TOOLS`); nothing new
of a bot goes there.

> **Enforced by** `arch` (`agent-sdks-live-in-agents`), `pnpm check:public-api`,
> `pnpm check:prompt-strings`,
> [`prompt-files.spec.ts`](./src/__tests__/prompt-files.spec.ts) and the
> contract specs `CONTRACT.md` lists. `sdk-reaches-no-vendor`, in the `agents`
> package's `arch`, fails if the SDK reaches an agent SDK.
> [`own-loop-bot-engine.adapter.spec.ts`](./src/bots-chat/infrastructure/__tests__/own-loop-bot-engine.adapter.spec.ts)
> plays the same turns in the API and in a standalone process, and expects
> the same events. `check:public-api` reads every entry the SDK exports.
> **Status:** partial. The SDK is shipped, and the own loop runs for a workspace
> whose `bot_engine` flag is `own`; the default is `sdk`. Not built on the own
> loop: compaction, the engine's own tools, Claude subscription tokens, ChatGPT
> sign-ins, host turns.
> **Live eval:** the bot-memory eval on a live z.ai model passed at `16ff965f`; a
> later change to the bots [needs it again before `main`](./SCORECARD.md#required-before-main).
> **Undo:** set the workspace's `bot_engine` flag to `sdk`; no deploy is needed.

## 14. Tests

Put the proof at the boundary that owns the behaviour:

| To prove | Write | Copy |
| --- | --- | --- |
| a rule | a domain spec that passes values | [`task-rank.policy.spec.ts`](./src/tasks/__tests__/task-rank.policy.spec.ts) |
| what a handler decides | a handler spec over a typed fake port | [`archive-project`'s specs](./src/projects/commands/archive-project/) |
| SQL, a lock, a constraint, a scope | `*.integration.spec.ts` on real Postgres | [`inbound-events.integration.spec.ts`](./src/inbound-events/__tests__/inbound-events.integration.spec.ts) |
| who may do what | `expectAbility` from `@oppenheimer/backend-authz/testing` | [`host-scoping.spec.ts`](./src/hosts/__tests__/host-scoping.spec.ts) |
| what a gateway does with a slow, cut or huge answer | a case in the shared transport spec, over a real local server | [`upstream-transport.spec.ts`](./src/__tests__/upstream-transport.spec.ts) |
| a check written by hand in a shared schema | a spec that parses a value on each side of it | [`voice-settings.schema.spec.ts`](../../packages/shared/src/schemas/__tests__/voice-settings.schema.spec.ts) |

**Fake a port with its owner's typed factory, which fails loudly.** It is in the
module's `__tests__/*-ports.spec-support.ts` (a class of the module:
`*-collaborators.spec-support.ts`). An older port may have none yet: write it when
your spec needs one. It takes the answers a test expects; any other method throws
`<Port>.<method> was called, and this test did not expect it`. The bus, the
cache, the queue and TypeORM are in [`src/__tests__/`](./src/__tests__/).

```ts
const projects = projectRepositoryFake({ findOneById: async () => Some(project) });
```

**A new port gets a new fake, listing every method**, built with `fakeOf`
([`port-fake.spec-support.ts`](./src/__tests__/port-fake.spec-support.ts)).
[`port-fakes.spec.ts`](./src/__tests__/port-fakes.spec.ts) reads the port's
source and fails when the fake misses a method. CI type-checks the API's specs
too (`pnpm --filter @oppenheimer/api typecheck`), so a fake whose answer has the
wrong type fails there. Vitest itself strips types: a spec can pass on its own
and fail that step. A cast (`{} as unknown as FooPort`) hides the drift from both.
A fake of `manager.query` answers in the driver's shape
([section 3](#3-query-boundaries)).

Helpers go in the module's own `__tests__/*.spec-support.ts`, and production
code may not import from there.

```bash
pnpm --filter @oppenheimer/api test                # unit
pnpm --filter @oppenheimer/api test:integration    # Docker: Postgres and Redis
pnpm --filter @oppenheimer/api test:relay-e2e      # by hand: no CI step runs it
```

> **Enforced by** `check:api-structure` (placement), `arch`
> (`production-imports-no-tests`), the `Typecheck` step, `port-fakes.spec.ts` and the
> practices `port-without-a-fake`, `faked-by-cast`, `misplaced-handler-spec`,
> `rule-without-a-spec`, `refusal-by-class` and `member-read-by-specs-alone`. Whether a
> spec fails when a line is wrong: `node scripts/review/tests-prove.mjs`, by hand.
> **Status:** partial. A new port has a typed fake and a new spec uses it. Older ports
> with none, and older specs that cast or write a port out by hand or sit outside their
> handler's slice, are in the ledgers.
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
  of its own. Changing the agents SDK needs
  `BOT_EVAL_ENGINE=own` and a provider key. The final candidate has
passed: [the run and what it covers](./SCORECARD.md#required-before-main).
- Specs and Markdown outside a `prompts/` folder owe nothing.

> **Enforced by** [`verify-guard.mjs`](../../.agents/hooks/verify-guard.mjs),
> which refuses a coding agent's push while an eval is owed, and by the first job of
> `pnpm ci:local`, `push-ready`, which fails for the same. A push made by hand without
> that run is on its author.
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
  push["push-ready<br/>the review, the evals, the screenshots, the run on the stack"]
  lint["lint<br/>Biome, practices, structure, arch, types, budgets"]
  go["go"]
  evals["evals<br/>fixtures only, no model call"]
  test["test<br/>build, unit, public API, API client"]
  services["services<br/>Postgres, Redis, stubs"]
  integration["integration"]
  e2e["e2e<br/>API only"]
  push --> lint & go & evals & test & services
  test -.->|"build, before arch and types"| lint
  services --> integration
  services --> e2e
```

- The jobs run side by side and the first failure stops the run. Each step's
  output is in `.ci-local/logs/`.
- The run refuses uncommitted files, because the report names a commit.
- Its first job, [`push-ready`](../../.agents/hooks/push-ready.mjs), fails while the
  branch owes what a push waits for: the review by fresh agents, an eval, screenshots,
  and in a cloud session a run on the local stack. It says which, and how to record it.
  Every other job waits for it. While you mend another job,
  `pnpm ci:local --skip push-ready` runs the others without asking. A report made like
  that is not one for a pull request.
- Any change under `apps/api/`, this file included, selects the integration
  and e2e suites. Have Docker running and your own dev API stopped.
- [`ci.yml`](../../.github/workflows/ci.yml) runs everything on `main` every
  four hours, and a red run opens a `main-red` issue.
- A new rule that a script can see is a practice, and the `Practices` step finds
  it by itself: [how to write one](../../scripts/practices/README.md). A check that
  no step runs yet gets one in [`plan.mjs`](../../scripts/ci/plan.mjs), nowhere
  else. Never raise a budget, a cap or a ledger to get green.

> **Status:** shipped. What it does not run: the relay e2e, the model evals,
> `node scripts/review/tests-prove.mjs` on the lines you changed, and the review by fresh
> agents ([`/practice-review`](../../.agents/skills/practice-review/SKILL.md)).
> The order of a pull request's steps is the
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

> **Enforced by** the practice `breaking-migration`: a new migration that takes
> something away says why the previous release still works. Whether that release also
> runs on the rows, jobs and events this one has written is a reviewer's question.
> Nothing checks that the pull request says how to undo the change.

## 18. What is enforced, and what is not

| Rule | Held by | Exceptions live in |
| --- | --- | --- |
| directories, the names of files and of controllers, slices, caps | `pnpm check:api-structure` | `LEDGER` in [`scripts/checks/api/structure/ledger.mjs`](../../scripts/checks/api/structure/ledger.mjs) |
| response DTOs built in mappers, bounded lists | `pnpm check:api-structure` | the same |
| which module may import which | `pnpm check:api-structure` | [`module-graph.json`](./module-graph.json) |
| no cycle between modules, kernel aside | `pnpm check:api-structure` | none |
| layers, ports, purity, input and output behind adapters (but for what a `*.util.ts` or a `*.config.ts` of `infrastructure/` does), kernel, no tests in production, the error reporter loads no Nest | `pnpm --filter @oppenheimer/api arch` | `pathNot` entries that name a file in [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs), each with its reason |
| each of those rules is an error and refuses what it should, and a new one needs a case | `module-boundary-rules.spec.ts` | two rules with a test of their own, named in the spec |
| `main.ts` loads the error reporter first | `module-boundary-rules.spec.ts` | none |
| what a backend package's types expose | `pnpm check:public-api` | `ALLOWED` in [`scripts/checks/api/public-api.mjs`](../../scripts/checks/api/public-api.mjs) |
| no agent SDK behind the bot turn SDK | `pnpm --filter @oppenheimer/backend-agents arch` | none |
| the agents SDK imports nothing but itself, in code and in types | its `build` (no Node types), `arch`, `smoke` and `pnpm check:public-api` | none |
| what the agents SDK exports, by name | `public-api.spec.ts` in the package | [`exports.txt`](../../packages/agents-sdk/api/exports.txt) |
| `openapi.json` and the generated client are current | the CI step "API document and client are current" ([`scripts/checks/api/client.mjs`](../../scripts/checks/api/client.mjs)) | none |
| every route described, with the refusals its use case raises | `route-documentation.spec.ts` | two lists in the spec |
| no arithmetic on `Date.now()`, and who may read it | `pnpm check:api-structure`, and the practice `clock-not-injected` for every read of the time | `CLOCK_READS` in [`clock-readers.mjs`](../../scripts/checks/api/structure/clock-readers.mjs), and `// allow(clock-not-injected): <why>` above the read |
| the API's code and specs type-check | `pnpm --filter @oppenheimer/api typecheck` | none |
| what becomes of a listener's failure | `event-listener-retry.spec.ts` | `NOT_RETRIED` in the spec |
| copied code, from ten lines up | `pnpm check:duplication` | [`duplication-budget.json`](../../scripts/checks/repo/duplication-budget.json) |
| a function written again, under its name or another | the practice `repeated-function` | its ledger, or `// allow(repeated-function): <why>` above each of the two |
| scopes, policies and authentication on every route | `route-scope-coverage`, `route-policy-coverage` and `route-auth-coverage` specs | their inventories |
| error codes documented and translated | `error-catalog-coverage.spec.ts` | none |
| a module's own errors raised as named classes | `named-errors.spec.ts` | lists in the spec |
| one owner per cache namespace | `cache-key-owners.spec.ts` | the list in the spec |
| every method of a port on its fake | `port-fakes.spec.ts` | none |
| migrations: names, timestamps, folders, headers, `down()`, the previous release still works | `migration-timestamps.spec.ts`, `schema.integration.spec.ts`, the practices `hand-picked-migration`, `rewritten-migration` and `breaking-migration` | `// allow(<id>): <why>` above the statement that takes something away (`breaking-migration`), or above the class of one on `main` that fails on a deployment's rows (`rewritten-migration`) |
| the schema they build: types, keys, indexes, names, entities that say the same | `schema.integration.spec.ts` | [`schema-rules.ts`](./src/__tests__/schema-rules.ts) and a list in the spec |
| prompts current, used and out of strings | `prompt-files.spec.ts`, `pnpm check:prompt-strings` | `LEDGER` in [`scripts/checks/api/prompt-strings.mjs`](../../scripts/checks/api/prompt-strings.mjs) |
| the practices the sections above name | `pnpm check:practices`, one file each in [`scripts/practices/`](../../scripts/practices/) | `<id>.ledger.json` beside it, or a reason in the code |

An entry in a ledger names a known breach and its reason. Adding one deserves
the scrutiny of deleting the rule. An entry that no longer matches fails in
the structure check, the module graph and the prompt-strings check, so those only
shrink. The dependency-cruiser entries and the public-API `ALLOWED` list have no
such check: remove a dead one yourself.

**A practice's ledger counts what each file had before the check, with no reason,
and takes nothing new**: a file with one breach more fails. So does one with fewer,
in the branch that mended the breach, also where the fix is in another file, until
`node scripts/checks/repo/practices.mjs --shrink` writes the lower number. A line that is
right to break the rule says why above it, `// allow(<id>): <why>`, where the
practice accepts that: its message says so. The reason is read in review, and one
that is not true is a finding.

**No CI step catches these. Look for them in review:**

- [ ] The workspace a read names is the caller's own, and another's id answers "not
      found".
- [ ] Two edits of one row made at once both hold.
- [ ] A retried listener is safe to repeat and reads the current state before it acts.
- [ ] A write whose answer can be lost is safe to send again.
- [ ] A refusal by an entity, a port or an injected class is on the route too.
- [ ] A log line carries no prompt, recipient or upstream detail under a harmless name.
- [ ] A day is not 24 hours when a person means tomorrow.
- [ ] A new constraint accepts all that the release before this one still writes.
- [ ] Each `// allow(…)` gives a reason that is true.
- [ ] The spec fails when the behaviour it names is broken.
      `node scripts/review/tests-prove.mjs` breaks each line you changed and lists the
      breaks that no spec noticed.
