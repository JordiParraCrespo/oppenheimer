# API Architecture — Domain-Driven Hexagon

`apps/api` follows **Domain-Driven Design + Hexagonal (Ports & Adapters)**,
adapted from [Sairyss/domain-driven-hexagon](https://github.com/Sairyss/domain-driven-hexagon).

This is the contract. How to work inside it, with a real file to copy for each
kind of change, is [`CONTRIBUTING.md`](./CONTRIBUTING.md); how far the code is
from it, measured, is [`SCORECARD.md`](./SCORECARD.md).

This document is the source of truth. The machine-checked rules in
`.dependency-cruiser.cjs` and the scoped agent rules in `.agents/rules/` enforce
what is described here. When they disagree, fix the code or update both together.

## The one rule that matters

**Dependencies point inward.** Inner layers never import outer layers.

```
        ┌───────────────────────────────────────────────┐
        │  Interface adapters   commands|queries (*.http.controller, dtos)
        │  ┌─────────────────────────────────────────┐  │
        │  │  Application   command/query handlers     │  │
        │  │  ┌───────────────────────────────────┐    │  │
        │  │  │  Domain   entities, value objects, │   │  │
        │  │  │  domain events, errors (PURE)      │   │  │
        │  │  └───────────────────────────────────┘    │  │
        │  └─────────────────────────────────────────┘  │
        │  Infrastructure   database (orm-entity, repository, ports)
        └───────────────────────────────────────────────┘
        depends on ──►  @oppenheimer/backend-ddd, -authz, @oppenheimer/shared only (domain)
```

- **Domain** depends on nothing but `@oppenheimer/backend-ddd/domain`,
  `@oppenheimer/backend-authz`, `@oppenheimer/shared`, another module's
  `domain/` and the part of node core that does no input or output, which the
  import rule `domain-does-no-io` lists (`node:crypto`, `node:util` and a few
  more). No NestJS, no TypeORM, no `oxide.ts`, no `express`.
  (`backend-authz` is in that list because the resource declaration a module's
  domain owns is written against it. The ddd package's root also loads its
  TypeORM half, so a domain imports the `/domain` entrypoint, and a cursor
  policy `/paging`; a type-only import of the root is allowed.)
- **Application** (handlers) depends on the domain and on **repository ports**,
  never on the concrete repository, and runs no statement of its own: it hands the
  `manager` of a transaction on to its ports. A command, a query or a handler names no
  controller, request DTO, guard, decorator or interceptor, and nothing of Express.
  Neither does what handlers share in `application/`, which names no response DTO either.
- **Infrastructure** (`database/`) implements the ports and maps domain ↔ ORM.
  Like `application/`, it imports no handler, and names no controller or
  request DTO, not even with `import type`.
- **Interface adapters** (controllers) only translate HTTP ↔ command/query bus.
  They call no handler and inject no port.

`.dependency-cruiser.cjs` is the enforced statement of this, but for two things that
no import shows, and a practice holds each: that a use case runs no statement
(`statement-in-a-use-case`), and that a controller is handed the buses and what builds
its answer, and nothing else of `application/` (`controller-skips-the-bus`). A mapper
builds it, and has no port. Where an answer needs one, a factory in `application/`
builds it: `SessionResponseFactory`, which the import rule
`application-knows-no-interface` lets through by name. A link that a
storage signs is the query's to ask for: `GetProfileQuery` answers the account and its
avatar's link. `controllers-inject-no-port` refuses a DI token in any controller.

## The module contract

Every directory under `src/` is a module, and so is every one in the `modules/`
of a module (below). Every module is cut the same way.
There is **one shape**, and nothing in it is optional in the sense of "you may
put this elsewhere" — only in the sense that **a directory appears when it has
something to hold**. There are no placeholder directories: a module with
nothing to put in `domain/` has none, and that is a statement about the module,
not a gap.

What a module's root may carry, and nothing else:

| File                     | What it is                                     |
| ------------------------ | ---------------------------------------------- |
| `<module>.module.ts`     | the NestJS module — exactly one, and required   |
| `*.di-tokens.ts`         | the `Symbol` tokens its ports are bound to      |
| `*.resource.ts`          | the CASL resource it owns                       |

Everything else lives in a layer directory whose name says which layer it is,
holding only the file names that layer admits:

| Directory                     | Holds                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| `domain/`                     | `*.entity.ts`, `*.errors.ts`, `*.policy.ts`, `*.factory.ts`, `*.types.ts`, `*.data.ts` (a table of facts, no rule in it), and `value-objects/*.value-object.ts`, `events/*.domain-event.ts`, `prompts/*.md` with its `prompts.gen.ts`, in folders one level deep (`prompts/core/*.md`) |
| `database/`                   | `*.orm-entity.ts`, `*.mapper.ts`, `*.repository.port.ts`, `*.repository.ts`, and `migrations/<13-digit timestamp>-<Name>.ts` |
| `infrastructure/`             | `*.port.ts`, `*.adapter.ts`, `*.gateway.ts`, `*.mapper.ts`, `*.processor.ts`, `*.config.ts`, `*.util.ts`, `*.types.ts` |
| `commands/<use-case>/`        | `<use-case>.command.ts`, `.command-handler.ts`, `.http.controller.ts`, `.request.dto.ts`   |
| `queries/<use-case>/`         | `<use-case>.query.ts`, `.query-handler.ts`, `.http.controller.ts`, `.request.dto.ts`       |
| `application/`                | `*.factory.ts`, `*.policy.ts`, `*.resolver.ts`, `*.registry.ts`, `*.port.ts`, and `event-handlers/*.domain-event-handler.ts` |
| `dtos/`                       | `*.response.dto.ts`, `*-response.mapper.ts`                                                |
| `guards/`                     | `*.guard.ts`                                                                               |
| `decorators/`                 | `*.decorator.ts`                                                                           |
| `interceptors/`               | `*.interceptor.ts`                                                                         |
| `probes/`                     | `*.probe.controller.ts`, `*.indicator.ts`                                                  |
| `__tests__/`                  | `*.spec.ts` (`*.integration.spec.ts` needs Docker), `*.spec-support.ts` for helpers its specs share — and each layer may have its own `*.spec.ts` |

`domain/` and `application/` may sort their files into folders named for a
capability, in kebab-case and one level deep (`bots-chat/domain/approvals/`,
`bots-chat/application/approvals/`), once a flat list no longer says what is in
it. The folder holds what the layer holds, the same name means the same
capability in both layers, and `domain/events/`, `application/event-handlers/`
and the specs stay where they are.

A module too large to read may hold smaller ones, in its `modules/`:
`<module>/modules/<part>/`. A part is a module like any other: the whole shape, a
`*.module.ts`, tables and migrations of its own, and no `modules/`. The one around
it is another module to it: a part imports only what that one publishes. The one
around it never imports a part (`scripts/checks/api/module-graph.mjs` refuses it); what it
needs back, the part contributes at start ([CONTRIBUTING.md](./CONTRIBUTING.md),
`BotsChatModule.contributeTools`). A part owns something, as every module does:
rows, a vendor, a word of the product. What only sorts files is a capability folder.

Six rules follow from the table and are worth stating on their own, because
they are the ones that decay first:

1. **There is no `services/`.** A "service" is not a layer, and a directory
   named after one is where a module goes to stop being a hexagon. Pure rules
   are `domain/*.policy.ts` or `*.factory.ts`. Something that calls out of the
   process is a port plus an adapter. Something a route reaches is a use case.
   Work that needs ports but is not a use case — building an ability, asserting
   a grant is permitted, resolving which organization a request acts in,
   collecting what other modules contribute to a kernel — is `application/`. The same goes for `entities/`, `utils/`, `common/`,
   `types/`, `interfaces/` and every other bucket named after nothing.
2. **A use case is a directory, and every file in it carries its name.**
   `commands/update-user/` holds `update-user.command.ts` and
   `update-user.command-handler.ts`, not `command.ts` and `handler.ts`. A message and
   its handler come as a pair. A slice with only a controller is one that
   dispatches another slice's message — legitimate, and the only way to have a
   controller without a handler beside it.
3. **An HTTP route is declared in a use-case controller.** Nowhere else. A
   `@Get` outside `commands/<use-case>/` or `queries/<use-case>/` is a route
   with no use case behind it.
4. **A probe is not a use case.** `/health` and `/ready` report on the process
   itself: there is no command or query behind them and never will be, so they
   live in `probes/` rather than owing a slice they would leave empty.
5. **Caps.** A controller is 110 lines, a handler 120, a mapper 300. They are
   not style preferences: past them, a controller has started deciding
   things, a handler has started doing them, and a mapper has started holding
   rules.
6. **A mapper maps.** It imports no domain event (`*.domain-event.ts`): the
   aggregate raises its events, and what a request owes the domain — a log
   entry, an event, a default the domain decides — is built in `domain/`
   (an entity method, a `*.policy.ts` or a `*.factory.ts`). A wire format
   with rules of its own, such as a list cursor, is a small module of its
   own, not a mapper method.

`pnpm check:api-structure` is this table, executable.

## Module anatomy

The `users` module is the reference implementation:

```
users/
├── commands/                         # state-changing use cases
│   └── update-user/
│       ├── update-user.command.ts        # extends CommandBase
│       ├── update-user.command-handler.ts # @CommandHandler (returns the id, UserId)
│       ├── update-user.http.controller.ts
│       └── update-user.request.dto.ts    # Zod DTO via createZodDto
├── queries/                          # read-only use cases
│   └── find-users/
│       ├── find-users.query.ts           # extends QueryBase
│       ├── find-users.query-handler.ts   # @QueryHandler
│       ├── find-users.http.controller.ts
│       └── find-users.request.dto.ts
├── domain/                           # PURE — no framework/persistence imports
│   ├── user.entity.ts                    # AggregateRoot
│   ├── value-objects/email.value-object.ts
│   ├── events/user-deleted.domain-event.ts
│   └── user.errors.ts
├── database/                         # infrastructure (the adapters)
│   ├── user.mapper.ts                    # toPersistence / toDomain
│   ├── user.orm-entity.ts                # TypeORM persistence model
│   ├── user.repository.port.ts           # the PORT (interface)
│   └── user.repository.ts                # TypeORM adapter implements the port
├── application/                      # needs ports, is not a use case
│   ├── user-access.policy.ts             # row-level authorization
│   └── event-handlers/
│       └── user-deleted.domain-event-handler.ts
├── dtos/
│   ├── user.response.dto.ts              # response DTO via createZodDto
│   └── user-response.mapper.ts           # toResponse
├── user.di-tokens.ts                 # Symbol tokens (e.g. USER_REPOSITORY)
└── user.module.ts                    # wires CqrsModule + handlers + repo binding
```

Modules are sliced **vertically** by use case, not horizontally by layer.

## Building blocks

All base classes come from `@oppenheimer/backend-ddd`.

### Domain entity / aggregate (`domain/*.entity.ts`)

Extends `AggregateRoot`/`Entity`. Always valid: invariants live in `validate()`.
State changes go through methods that may raise domain events. No `@nestjs/*`,
no `typeorm`. `now` is the instant that the handler read from the injected `Clock`.

```typescript
export class UserEntity extends AggregateRoot<UserProps> {
  static create(create: CreateEntityProps<UserProps>): UserEntity {
    return new UserEntity(create);
  }
  updateProfile(props: UpdateUserProps, now: Date): void {
    if (props.firstName !== undefined) this.props.firstName = props.firstName;
    this.setUpdatedAt(now);
    this.validate();
  }
  delete(): void {
    this.addEvent(
      new UserDeletedDomainEvent({ aggregateId: this.id, email: this.email }),
    );
  }
  public validate(): void {
    if (!this.props.firstName)
      throw new ArgumentNotProvidedException("firstName cannot be empty");
  }
}
```

> ⚠️ Never redeclare `_id` (or other base fields) in a subclass — under
> `useDefineForClassFields` a subclass field initializer resets what the base
> constructor set. The base owns `_id`.

### Value object (`domain/value-objects/*.value-object.ts`)

Extends `ValueObject`, immutable, structural equality, validated in `validate()`.

### Domain event (`domain/events/*.domain-event.ts`)

Extends `DomainEvent`. Raised by the aggregate via `addEvent` (with a
human-readable `reason` for the outbox row), **staged on the transactional
outbox by the repository inside the same transaction as the write**, then
cleared after commit. The outbox relay delivers the row to `EventEmitter2`
(keyed by class name) after commit — immediately via a post-commit wake, with a
background poll reclaiming rows whose process died first. See
`.agents/rules/nestjs-architecture.md` ("Event-driven async processing").

### Repository port + adapter (`database/`)

The port extends `RepositoryPort<Aggregate>` (`insert`, `save`, `findOneById`,
`delete`, nothing else); lookups return `Option<T>` from `oxide.ts`, not
`T | null`. A list is not part of the base port: a port that needs one
declares it, with the arguments that bound it.

```typescript
// user.repository.port.ts
// No `save`: other writers reach this row, so a copy read earlier is never written back.
export interface UserRepositoryPort extends Omit<RepositoryPort<UserEntity>, 'save'> {
  edit(id: UserId, change: (user: UserEntity) => void): Promise<Option<UserEntity>>;
  findOneByEmail(email: string): Promise<Option<UserEntity>>;
  findUsers(params: FindUsersParams): Promise<Paginated<UserEntity>>;
}
```

The adapter (`user.repository.ts`) is the **only** place that touches both the
ORM entity and the domain entity. It maps via the mapper and stages the
aggregate's domain events on the outbox, atomically with the write. Which base
it extends depends on the aggregate:

- **Non-tenant** (users, user settings): extend
  `TypeOrmRepositoryBase<Aggregate, Orm>` from `@oppenheimer/backend-ddd`. It
  owns `insert`, `save`, `findOneById` and `delete` (map, write through
  `OutboxService`, map back); the adapter injects the ORM
  repository, the mapper and `OutboxService` as `protected readonly`
  constructor parameters, keeps its own queries, and overrides what differs
  (`UserRepository.edit` changes the row under a lock and turns the username
  constraint into `USERNAME_TAKEN`; `UserSettingsRepository` sets
  `idColumn = 'userId'`). The inherited `save` writes every column of the copy
  it is handed: which write to use instead is
  [`CONTRIBUTING.md`, section 4](./CONTRIBUTING.md#4-insert-and-update-boundaries).
  Feature flags and their segments do not extend it: every write of theirs takes
  the manager that `FeatureFlagRepository.serialized` hands out under its lock.
- **Tenant-scoped** (projects, sessions, hosts, automations): extend
  `ScopedRepositoryBase` from `@oppenheimer/backend-authz`, whose reads all
  take an `AccessScope`. The port does not extend `RepositoryPort`.

A write that spans several statements (lock, check, write) runs them in one
`this.outbox.transaction(async (manager) => …)` and stages on that `manager`
with `stageEvents` / `stageJob`. The helper wakes the relay after commit when
something was staged, and never after a rollback; the adapter keeps no
`staged` flag and never calls `wake()` itself. Clearing the aggregate's events
stays with the adapter, after the call returns.

### Command + handler (`commands/<use-case>/`)

```typescript
export class UpdateUserCommand extends CommandBase {
  readonly userId: UserId;
  // ...
  constructor(props: CommandProps<UpdateUserCommand>) {
    super(props); /* assign */
  }
}

@CommandHandler(UpdateUserCommand)
export class UpdateUserCommandHandler implements ICommandHandler<
  UpdateUserCommand,
  UserId
> {
  constructor(
    @Inject(USER_REPOSITORY) private readonly repo: UserRepositoryPort,
    @Inject(SESSION_CACHE) private readonly sessionCache: SessionCachePort,
    private readonly clock: Clock,
  ) {}
  async execute(command: UpdateUserCommand): Promise<UserId> {
    const now = this.clock.now().toDate();
    // The change is made on the row as it is now, held until it is committed.
    const found = await this.repo.edit(command.userId, (user) =>
      user.updateProfile({ firstName: command.firstName, lastName: command.lastName }, now),
    );
    // requireFound (@oppenheimer/backend-core): the value, or the module's named error.
    const user = requireFound(found, UserNotFoundError);
    // Better Auth judges each request by the copy of the account in the cached session.
    await this.sessionCache.refreshUser(user.id);
    return user.id; // commands return only the id
  }
}
```

### Query + handler (`queries/<use-case>/`)

Same shape with `QueryBase` / `@QueryHandler`. Queries are read-only and return
data for the controller to map.

### Controller (`*.http.controller.ts`)

One controller per use case. **No business logic** — it dispatches through
`CommandBus`/`QueryBus` and maps the result. After a write it dispatches a query
to return the full DTO. Needs `@ApiTags`/`@ApiOperation`/`@ApiResponse`,
`@Version('1')`, and the auth guards/policies. Multiple controllers share
`@Controller('users')`; register static routes (`me`) before `:id` in the module.

### Mapper (`*.mapper.ts`)

A mapper is in the layer it serves:

| Mapper | In | Named | Implements |
| --- | --- | --- | --- |
| rows ↔ domain | `database/` | `<name>.mapper.ts` | `PersistenceMapper<Entity, OrmEntity>` |
| domain → the answer, its page included | `dtos/` | `<name>-response.mapper.ts` | `ResponseMapper<Entity, ResponseDto>` |
| what a vendor answers → our own shape | `infrastructure/` | `<name>.mapper.ts` | nothing |

The first has `toPersistence` (write only app-owned columns) and `toDomain`, the
second `toResponse` (never leak sensitive fields). So `database/` names no response
DTO, and what builds an answer sees no ORM entity; `.dependency-cruiser.cjs` holds
both. `projects/` is the example. Field-by-field translation between representations lives
here, not in handlers — including turning a vendor's answer into our own shape,
as `OrganizationAuthMapper` does with Better Auth's. A mapper may add methods
beyond the interface's for these cross-boundary shapes.

A mapper does not build what the domain decides. The entries a create request
owes a session's log are `domain/session-log-entry.factory.ts`, not a
`toRequestEvents` on the mapper, and the session list's cursor codec is
`domain/session-list-cursor.policy.ts`. The structure check holds a mapper to
300 lines and to importing no domain event, and no mapper is past either
today.

An aggregate stored across several tables keeps **one repository port**, and
its adapter may keep each member table in a file of its own: `sessions`'
`WorkSessionRepository` writes the checkouts, the cloud run, the turns and
the log through `SessionCheckoutRepository`, `SessionCloudRunRepository`,
`SessionTurnRepository` and `WorkSessionEventRepository`. Those are plain
classes the adapter constructs, not providers: nothing else may write a
member table, and every write runs on the transaction the adapter opened.
Each member's rows are its own mapper's in `database/`
(`session-checkout.mapper.ts`, `session-cloud-run.mapper.ts`,
`session-turn.mapper.ts`, `work-session-event.mapper.ts`), static and
framework-free; `WorkSessionMapper` keeps the root row and assembles the
aggregate from the members' mappers. `WorkSessionResponseMapper` in `dtos/`
builds the answer from the members' response mappers the same way.

## Request flow

```
Write:  HTTP → Controller → new Command → CommandBus → Handler
        → load aggregate (port) → domain method → repository write → returns id
        → Controller dispatches Query → maps → ResponseDto
        (repo stages domain events on the outbox in the same transaction
         → relay delivers after commit → @OnEvent handler → side effects)

Read:   HTTP → Controller → new Query → QueryBus → QueryHandler
        → port read → mapper.toResponse → ResponseDto
```

## Lists

A list the workspace grows is paged (`.agents/rules/api-config.md`,
`.agents/rules/edge-cases.md`, "A list is read past its cap"). A `GET`
that answers a bare array either names what keeps it small on a
`// Bounded: <why>` line or fails `pnpm check:api-structure` as
`list-route-unbounded`; the arrays older readers still hold are in that
check's `LEDGER`, inventoried below, each served a page at a time beside it.
How any other whole list states its bound is `CONTRIBUTING.md`, section 3.

### The paging primitives

| Shape | In | Out | Built from | Model |
| --- | --- | --- | --- | --- |
| Offset page | `paginationSchema` (`page` up to `PAGINATION.MAX_PAGE`, `limit` up to `PAGINATION.MAX_LIMIT`, 100) | `{ data, meta: { total, page, limit, totalPages } }` | a port answering the rows and their `total` (`Paginated<T>`, `@oppenheimer/backend-ddd`), `toPageMeta` in the mapper and `pageSchema(item, meta)` (`@oppenheimer/api-contracts/common`) | `whatsapp/queries/find-whatsapp-chat-routes` |
| Keyset page | `limit`, `cursor` | `{ data, meta: { limit, nextCursor, total? } }` | `keysetAfter` and `keysetPage` on a unique `(key, id)` order (`@oppenheimer/backend-ddd`, `paging/keyset.ts`), the cursor text from `listCursorOf(name)` or `keysetCursorOf(scopes, label)` (`@oppenheimer/backend-ddd/paging`) in a `*-cursor.policy.ts`, with `isPrintedTimestamptz` for a key that is an instant | `inbox/queries/find-inbox-reports` with `inbox/domain/inbox-report-cursor.policy.ts` |
| Keyset page of one query | `ApiListPageQuery()` and a DTO over `listPageSchema` (`limit`, `cursor`) | `{ data, meta: { limit, nextCursor, total } }` | `readListPage(query, order, page, toItem)`, `listPageRequestOf` and `byInstant` (`src/config/list-page.ts`), `pageSchema(item, listPageMetaSchema)` (`@oppenheimer/api-contracts/common`) and `toListPageResponse` (`src/config/list-page.dto.ts`) | `roles/queries/find-user-roles-page` with `roles/application/user-role-cursor.policy.ts` |
| A vendor's list, paged by us | `page`, `limit` | an offset page | our cached copy of the vendor's whole answer, cut by the API | `github/queries/list-installation-repositories` |

A keyset page fits a history ordered by time, where rows arrive at the top
while someone pages; an offset page fits a list whose order rows rarely move
in and whose total the reader shows. The client side is one walk,
`walkPages` (`@oppenheimer/shared/paging`), bounded and answering
`stoppedShort`; a row is read by its id (`GET /things/:id`, `?ids=`), never
found in a walk.

`find-inbox-reports` leaves out one thing a new page must have: the documented 400
of a cursor the list did not issue. Copy that from `find-user-roles-page`.

### Moving a bare array to a page

1. **Make the order total first.** A keyset needs a unique `(key, id)`, and
   so does an offset page, or a tie on the key repeats or skips a row at a
   page edge. Adding `id` as the last sort key changes no contract: a tie has
   no promised order today. Any other order is a new parameter.
2. **The array is not changed in place: it gains a page beside it**,
   `GET <list>/page`, declared right after the array's controller, with the array's
   own scopes and policies. The array answers older readers as it did, cut
   included, and keeps its ledger entry until none is left. The routes below
   went this way.
3. **Every reader of ours moves to the page in the same change**, `opp` and the
   MCP server like the console, after `pnpm generate:api-client`. A reader of the
   whole list walks; a reader that looks a row up by id or name reads it by id or
   counts the name on the server.
4. **A history cut becomes a page with no cap.** The constant it was cut at goes
   when the array does; a reader that needs an old row asks for it by key, as
   the Inbox does with `POST /v1/inbox/marks/lookup`.
5. **A Better Auth list is not paged through `auth.api.*`.** Better Auth
   1.6 reads at most `advanced.database.defaultFindManyLimit` rows, 100 when
   unset as here, with no `ORDER BY` (`@better-auth/core`'s adapter factory),
   so its organization lists are cut at 100 rows in no defined order, before
   any filter of ours. Page them with a repository port that reads Better
   Auth's tables directly, as `profile`'s `SessionRepository` does; the
   admin gateway's `listSessions` stays off `auth.api.*` too, through Better
   Auth's adapter with its own limit, order and offset.
6. **A bound proven on write keeps the array.** When a cap enforced in the
   insert's transaction bounds the whole list (a count under an advisory
   lock, a unique index), the route says so on a `// Bounded:` line and
   leaves the ledger instead of being paged.

### Arrays kept beside their page

Each of these answers a bare array and, at the same path with `/page`, the
page in the last column, its total counted by the same predicate. Every page
is walked whole over HTTP, past the array's old cut, with ties and a row
written mid-walk, by `config/__tests__/list-pages.integration.spec.ts` (the
offset pages by their mapper's spec). A row whose key changes during a walk
(`updatedAt` on a mark or a notice) moves to the top, where a walk already
past it does not see it: the reader's next read does.

Each row says what the array reads. **Bound** separates a bound that
is proven (enforced on write, a window checked in the handler) from an
arbitrary cut (a constant, older rows unreachable) and from none.
"Characterized" names the spec that pins today's answer, so a migration
shows what it changed.

| Route (operation) | The array reads: filter · order · cut · cost | Bound | Consumers | `…/page` |
| --- | --- | --- | --- | --- |
| `GET /v1/bot-approvals` (`findWorkspaceBotApprovals`) | workspace and `status` (default `pending`) · `createdAt, id` desc · `WORKSPACE_BOT_APPROVALS_MAX` (100) unless pending · two statements, plus every bot of the workspace read to drop orphans | pending: one per bot (`UQ_bot_approval_pending`), bots uncapped. Other statuses: arbitrary cut at 100 | console Inbox and rail (pending only, whole list), e2e `fleet/inbox-stress` | keyset on `(createdAt, id)` desc in every status, the cursor bound to `status`; no cut. Console reads it |
| `GET /v1/bot-notices` (`findWorkspaceBotNotices`) | workspace · `updatedAt, id` desc · none · one statement joined to `bot` | one per bot (upsert on `UQ_bot_notice_bot`), bots uncapped | console Inbox, whole list | keyset on `(updatedAt, id)` desc. Console reads it |
| `GET /v1/inbox/marks` (`findInboxMarks`) | the caller in the workspace, ended snoozes dropped before the cut · `updatedAt, id` desc · `INBOX_MARKS_MAX` (1,000) · one statement, sorts the caller's rows (no index on `updatedAt`) | arbitrary cut; older marks found only by key. Characterized: `inbox/__tests__/inbox-mark-list-contract.integration.spec.ts` | e2e only (`api/inbox-marks`, `web/inbox`, `fleet/inbox-stress`); the console uses the lookup | keyset on `(updatedAt, id)` desc; no cut. Sorts the caller’s rows, as the array does: an index waits for a reader that needs one |
| `GET /v1/bots/:id/memory` (`findBotMemory`) | the bot's facts and the person facts of every bot its owner made · `createdAt, id` desc · none · two statements, nested subqueries on `bot` | a bot's own facts: 500 (`BOT_MEMORY_FACTS_MAX`, counted under the bot's row lock). The shared person facts: none, bots uncapped | console bot Memory and keepsakes (whole list, count, by id), e2e `api/bots` | keyset on `(createdAt, id)` desc, or `(position, id)` desc with `?order=placed`, over both kinds of fact in one statement. Console reads it as placed. A save can move a fact either way, so a walk may miss it or read it twice; the next read puts it right |
| `GET /v1/slack/accounts` (`findSlackAccounts`) | the caller in the workspace · `createdAt, id` asc · none · one statement | one per bot (`UQ_slack_account_bot`), bots uncapped | console bot Slack, looked up by `botId` | keyset on `(createdAt, id)` asc, narrowed by `?botId=`. Console reads it |
| `GET /v1/calendar/events` (`findCalendarEvents`) | workspace and a `from`–`to` window · `date, startTime` asc, no tie-breaker · none · one statement | the window: 62 days (`CALENDAR_RANGE_MAX_DAYS`, `CALENDAR_003`). The events in it: none | console Calendar, view counts, today's count, the saved event (by id) | keyset on `(date and startTime, id)` asc, all-day events first in their day, the same window. Console reads it |
| `GET /v1/admin/users/:id/sessions` (`listUserSessions`) | the user's unexpired sessions, delegated ones included · `createdAt` desc, no tie-breaker · none · Better Auth's adapter read by offset, 500 a read, until a short read | sessions expire after 7 days; nothing caps sign-ins | generated client only | keyset on `(createdAt, id)` desc, from `admin`’s `AccountSessionRepository`; the caller’s right to list is still Better Auth’s |
| `GET /v1/profile/sessions` (`findProfileSessions`) | the caller's unexpired, not delegated sessions · `updatedAt` desc, no tie-breaker · none · one statement | expiry only | console Profile devices (whole list) | keyset on `(createdAt, id)` desc: `updatedAt` moves while a session is used, and would move it past a walk. Console walks it whole and sorts by last seen, so the devices stay whole (2026-12-20) |
| `GET /v1/invitations` (`listMyInvitations`) | Better Auth: the caller's email, every status, then pending kept, then the credential's scope · no order · Better Auth's 100 before the pending filter | arbitrary cut at 100, in no order | generated client only | keyset on `(createdAt, id)` desc over the pending ones, the credential’s scope in the predicate; no cut. An unverified address is refused with `ORG_011`, as Better Auth refuses it |
| `GET /v1/workspaces/mine` (`listMyWorkspaces`) | Better Auth: the caller's team memberships, then the credential's scope · no order · 100 before our filter, one query per row for the team | arbitrary cut at 100 | generated client only | keyset on `(createdAt, id)` asc, the credential’s scope in the predicate; no cut. A team in an organization the caller has left is not theirs |
| `GET /v1/organizations/:orgId/invitations` (`listOrganizationInvitations`) | Better Auth: the organization's invitations, every status, then pending kept · no order · 100 | arbitrary: `invitationLimit` (100) counts live pending ones, while the read's 100 also counts accepted, canceled and expired rows | generated client only | keyset on `(createdAt, id)` desc over the pending ones; no cut. Members alone, a 403 as from the array (`ORG_003` here, `ORG_004` there for a platform administrator) |
| `GET /v1/organizations` (`listOrganizations`) | Better Auth: the caller's memberships, then the credential's scope, the active one moved first · no order · 100, one query per row | arbitrary cut at 100; no `organizationLimit` | console and phone workspace gate and onboarding (`[0]`, by slug, by id), e2e `web/accounts` | keyset on `(createdAt, id)` asc, the credential’s scope in the predicate; no cut. `meta.activeOrganizationId` says which is active, on any page. Console and phone walk it whole and put that one first |
| `GET /v1/workspaces` (`listWorkspaces`) | Better Auth: the organization's teams · no order · 100 | arbitrary cut at 100; no `maximumTeams` | generated client only | keyset on `(createdAt, id)` asc; no cut. Members alone, a 403 as from the array (`ORG_003` here, `ORG_004` there for a platform administrator) |
| `GET /v1/tokens` (`findApiTokens`) | the caller · usable ones unordered, spent ones `createdAt, id` desc, merged on `createdAt` alone · spent cut at `INACTIVE_TOKENS_LISTED` (50) · two statements | usable: 50 (`MAX_ACTIVE_TOKENS_PER_USER`, counted under an advisory lock). Spent: arbitrary cut at 50. Characterized: `api-tokens/__tests__/api-tokens.integration.spec.ts`, "the token list, before it is paged" | `opp tokens list` (filters usable unless `--all`), e2e `api/api-tokens` | keyset on `(createdAt, id)` desc, `?state=usable` or `spent`, both unless asked; no cut. `opp tokens list` reads it |
| `GET /v1/cloud-agents/providers/:provider/repositories` (`findCloudAgentRepositories`) | one `GET /v1/repositories` to Cursor, cached ten minutes a bucket · Cursor's order · none, no vendor page followed · one vendor call | none of ours; the vendor's one answer. Characterized: `cloud-agents/__tests__/cursor-repositories-list-contract.spec.ts` | e2e `api/cloud-agents` only | offset page of the cached answer, by URL, each once |
| `GET /v1/feature-flags/segments` (`findFlagSegments`) | global · `key` asc (unique) · none · two statements, `usedBy` in memory over every flag | none; operators write segments | generated client only | keyset on `(key, id)` asc; `usedBy` still read from the flags the code declares, a fixed list |
| `GET /v1/github/tokens/repositories` (`findGithubTokenReads`) | the caller's tokens' stored repositories, deduplicated, sorted by name in memory · none · two statements | each token's list cut at `MAX_TOKEN_REPOSITORIES` (1,000) when it was read from GitHub (least recently pushed dropped); tokens uncapped | generated client only | offset page by `(fullName, githubRepoId)` of what the tokens store; the tokens are read whole to deduplicate it, so the answer is bounded and the read is not until a per-token table holds them |
| `GET /v1/github/tokens` (`findGithubTokens`) | the caller · `createdAt` asc, no tie-breaker · none, each row embeds up to 1,000 repositories · one statement | none on tokens | generated client; `POST /v1/github/tokens` reads it back | keyset on `(createdAt, id)` asc |
| `GET /v1/installations` (`findInstallations`) | workspace, not deleted · `createdAt` desc, no tie-breaker · none · one statement | none: no cap on a workspace's installations. `UQ_github_installation_live_github_id` only keeps one GitHub installation from serving two workspaces | console pickers (every id), onboarding (by id, `[0]`), `opp` repository resolve | keyset on `(createdAt, id)` desc. Console and `opp` read it |
| `GET /v1/hosts` (`findHosts`) | own or granted by id, in every workspace; unpaired unless `include=unpaired` · `createdAt` desc, no tie-breaker · none · four or five statements, each over every host id | none: hosts uncapped, an unpaired row is never deleted. Characterized: `hosts/__tests__/host-list-contract.integration.spec.ts` | console (whole list, many lookups by id), phone (by id), `opp hosts list` and resolve by name or id, `opp sessions list` and `opp projects list` (an id-to-name map), MCP `list_hosts`, e2e | keyset on `(createdAt, id)` desc, `include=unpaired` as before; the other statements over the page’s host ids alone. Console, phone and `opp` walk it whole, so the hosts stay whole (2026-12-20); MCP `list_hosts` pages when asked |
| `GET /v1/hosts/pairing` (`findPairingTokens`) | own (the grant clause matches Host ids, not token ids) · `createdAt` desc, no tie-breaker · none · one statement | unspent: 5 (`HOSTS_MAX_UNSPENT_PAIRING_TOKENS`, under an advisory lock). Spent, revoked, expired: none, never purged. Characterized: as `GET /v1/hosts` | console pairing flow, which finds its own token by id (`GET /v1/hosts/pairing/:id` exists) | keyset on `(createdAt, id)` desc. Console reads it |
| `GET /v1/users/:userId/roles` (`findUserRoles`) | the user's global assignments and the tenant's · `name` asc (a global and an org role may share one) · none · two statements | none enforced; small in practice | generated client only | keyset on `(name, id)` asc |

## Naming conventions

| Artifact           | File                            |
| ------------------ | ------------------------------- |
| Command            | `<use-case>.command.ts`         |
| Command handler    | `<use-case>.command-handler.ts` |
| Query              | `<use-case>.query.ts`           |
| Query handler      | `<use-case>.query-handler.ts`   |
| HTTP controller    | `<use-case>.http.controller.ts` |
| Request DTO        | `<use-case>.request.dto.ts`     |
| Aggregate/entity   | `<name>.entity.ts`              |
| Value object       | `<name>.value-object.ts`        |
| Domain event       | `<name>.domain-event.ts`        |
| Domain errors      | `<module>.errors.ts`            |
| ORM model          | `<module>.orm-entity.ts`        |
| Repository port    | `<module>.repository.port.ts`   |
| Repository adapter | `<module>.repository.ts`        |
| Response DTO       | `<module>.response.dto.ts`      |
| Mapper of rows     | `<module>.mapper.ts`            |
| Mapper of an answer | `<module>-response.mapper.ts`  |
| DI tokens          | `<module>.di-tokens.ts`         |
| Domain policy/rule | `<name>.policy.ts`              |
| Domain factory     | `<name>.factory.ts`             |
| Non-database port  | `<name>.port.ts`                |
| Adapter for a port | `<name>.adapter.ts`             |
| Adapter for a SaaS | `<name>.gateway.ts`             |
| Queue worker       | `<name>.processor.ts`           |
| Application resolver | `<name>.resolver.ts`          |
| Contribution registry | `<name>.registry.ts`         |

## Adding a new module

Run the `/scaffold-module` skill to generate a compliant skeleton, then fill in
the domain. Manual checklist:

1. `domain/` — aggregate (+ value objects), events, `errors.ts`. Keep it pure.
2. `database/` — `*.orm-entity.ts`, `*.mapper.ts`, `*.repository.port.ts` (extends
   `RepositoryPort`, or declares scoped methods for tenant data),
   `*.repository.ts` (extends `TypeOrmRepositoryBase` for non-tenant data or
   `ScopedRepositoryBase` for tenant data; multi-statement writes go through
   `outbox.transaction`).
3. One folder per use case under `commands/` and `queries/`.
4. `*.di-tokens.ts`, `dtos/*.response.dto.ts`, `dtos/*-response.mapper.ts`.
5. `*.module.ts` — import `CqrsModule` + `TypeOrmModule.forFeature([OrmEntity])`,
   register handlers, bind `{ provide: X_REPOSITORY, useClass: XRepository }`.
   Then name the module in the `imports` of `src/app.module.ts`, one inside
   another module too: Nest loads none that no other names.
6. Reuse Zod schemas from `@oppenheimer/shared` for request DTOs.
7. After endpoint changes: `pnpm generate:api-client`. Add a changeset.
8. `pnpm check:api-structure`, `pnpm --filter @oppenheimer/api arch` and
   `pnpm check:practices` must pass.

A module whose records live in an external system skips steps 1 and 2: there is
no aggregate to write and no table to map. It still gets a port
(`infrastructure/<module>-gateway.port.ts`), a gateway that implements it, and
one slice per operation — and no empty `domain/` left behind.

## Authorization (roles & permissions)

Authorization is **database-backed dynamic RBAC** — see `.agents/rules/rbac-roles.md`
for the working guide. Key points relevant to the architecture:

- The **`roles/` module** is a normal DDD-Hexagon slice (`RoleEntity` aggregate
  owning `Permission` value objects stored as `jsonb`, plus a `user_role` join
  for multiple-roles-per-user). It is the reference for a module that also owns a
  link table and factories and policies in `application/`.
- It is declared `@Global` so its **`AbilityFactory`**, which it binds to the
  `auth` kernel's `ABILITY` port for `PoliciesGuard` to read, and its
  repository ports are available app-wide without circular module imports.
- Permissions live in `@oppenheimer/shared` (`defineAbilitiesFromPermissions`,
  `PermissionDefinition`). Controllers stay thin: `@UseGuards(ApiAuthGuard,
PoliciesGuard)` + `@CheckPolicies({ action, subject })`. Instance-level
  (resource-scoped) checks use the ability the guard attaches to
  `request.ability`.

## Modules that own no aggregate

Some modules own no aggregate. `auth/`'s records are Better Auth's; `health/`,
`queue/`, `outbox/`, `throttling/` and `capabilities/` are infrastructure.

This does **not** buy them a different shape. They are held to the same
contract, and the contract accommodates them by the same means it accommodates
everything: a directory appears when it has something to hold. A module with no
aggregate has a `domain/` only when it owns errors, policies, types or events,
as `auth`, `throttling` and `analytics` do — never an empty one, and never a
`UserOrmEntity` dressed up as an aggregate to satisfy a checker. What it *does* have still has
to be named for the layer it is in: Better Auth's configured instance is
`auth/infrastructure/better-auth.config.ts`, the BullMQ worker is
`queue/infrastructure/email.processor.ts`, the throttler's Redis store is
`throttling/infrastructure/redis-throttler.adapter.ts`.

The same applies to a module that wraps an external system it does not own.
Better Auth owns the organization and admin tables, so there is no aggregate to
write — but there is a **port** describing what the application needs from it,
a **gateway** in `infrastructure/` that speaks to it, and a use-case slice per
operation. "We don't own the data" is a reason to have a port, not a reason to
have a 500-line service.

A gateway or adapter that calls a system outside the process also honours
that system's rate limit, and is not done until it does: every call goes
through one `UpstreamLimiter.exchange`, with buckets named for what the
provider counts, and a rate limit answers the module's own `429` code. The
rule is `.agents/rules/integrations.md`.

## How a browser reaches a host

A browser opens a terminal, a desktop, a device's screen or a preview with a
ticket that is good once, for sixty seconds. `relay/` redeems it, joins the
browser to its host's link, and judges it again every minute while it is open:
the session, the membership, the account, the host. When it closes the
attachment, the runner ends the direct path to that browser too.

`links/` holds the live links, owns no table and imports no other module.
`delivered` means queued on a live link, never done: what became of it is what
the host reports. A module that asks something of a host declares a port of its
own and implements it over `links/`, in a `relay-*.adapter.ts`, so no module
imports `relay/`. What the link promises both sides is in
[`packages/shared/AGENTS.md`](../../packages/shared/AGENTS.md).

## Enforcement

Three checks, and they answer different questions. The structure check says
**where a file may live and what it may be called**; the dependency check says
**what it is then allowed to know about**; the practices say **how the code in it
is written**, as far as a script can see. None subsumes another: a file in the
right directory can still import the wrong thing, and a correct import graph can
still be unnavigable.

- **`scripts/checks/api/structure.mjs`** is the module contract above, executable
  — the closed directory set, the file names each admits, use-case slice
  completeness, the name of a controller, the dissolved buckets, the route rule,
  the line caps and the mapper rule, each rule a class in `structure/` beside it.
  Its `LEDGER` (`structure/ledger.mjs`) lists the known breaches, each with a reason, and
  fails on an entry with none or one that no longer matches. Beside it,
  **`scripts/checks/api/module-graph.mjs`** holds the module graph on
  dependency-cruiser's own edges: `apps/api/module-graph.json` lists which
  module may import from which (`auth` and `authz` are the kernel and need no entry;
  one inside another goes by its path, `<module>/modules/<part>`). A
  module that starts importing from one it is not listed against fails, so a
  new coupling between features is a reviewed edit to that file; a listed
  edge nothing uses any more fails until it is deleted, so the graph only
  shrinks on its own. A cycle between modules fails too, listed or not. Run
  `pnpm check:api-structure`.
- **`.dependency-cruiser.cjs`** encodes the boundaries (domain purity, no
  import of an outer layer, handlers and guards use ports not adapters,
  controllers go through the bus, TypeORM, Better Auth and all other input and
  output stay behind adapters, no cross-slice and no cross-module internals).
  It does not refuse a handler that calls a `*.util.ts` or a `*.config.ts` of
  `infrastructure/` which reads a file or calls out itself, with no port between them.
  Run `pnpm --filter @oppenheimer/api arch`. `module-boundary-rules.spec.ts`
  shows each rule what it has to refuse, and fails for a rule with no case.
- **Ledger entries.** Where a dependency rule carries a `pathNot` naming a
  specific file, the comment says why the file is accepted, or which change it
  waits for. Adding a name to one of those lists deserves the same scrutiny as
  deleting the rule.
- **`pnpm check:practices`** holds the rules of `CONTRIBUTING.md` and
  `.agents/rules/` that a script can see. Each practice is a file in an
  area of `scripts/practices/`, its old breaches counted in a ledger beside it
  (`CONTRIBUTING.md`, section 18).
- **`pnpm ci:local`** runs them in its lint job, before a push. Pull requests
  get no GitHub CI: the report they carry is the proof, and the scheduled run
  on `main` repeats it.
- **Claude Code Stop hook** (`.agents/hooks/arch-check.sh`) runs them, all but
  the module graph, at the end of a turn that leaves uncommitted changes in
  `apps/api/src`, so violations are caught in-loop, and runs one that failed
  until it passes. What else the turn has committed, it does not look at, and
  `pnpm ci:local` does.
- **`.agents/rules/`** surface the conventions to the agent while editing.
