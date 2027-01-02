# @oppenheimer/backend-ddd

## 0.4.0

### Minor Changes

- d26797d: A bot that works on its home host now says when that host doesn't give bots a full shell, and links to its Home host page instead of offering Retry. A goal pauses because it needs you and a loop stops, rather than running into the same refusal. The failure kind is `host_blocked`. `ChatErrorAction` takes a `render`, for an action that is a link.
- 8d6295f: `keysetCursorOf` takes a `key` check, and the package exports `isPrintedTimestamptz`, so every keyset list validates its cursor the same way. A bot's approvals and follow-ups build their cursor on it, with `*` as the scope for every status, instead of a copy of its own; a forged key such as the 31st of February is now refused as a 400 there too.
- ec69b4a: Two more entrypoints beside the root: `@oppenheimer/backend-ddd/domain` (the
  entity, aggregate, value-object, event, command and query bases, the
  exceptions, the ports and `RequestContextService`), which loads no package but
  Node's own, and `@oppenheimer/backend-ddd/persistence` (the TypeORM repository
  base, versioned writes, the outbox and paging). The root still exports every
  name it did, as the same binding, so nothing that imports it changes.
- afa7db7: `PersistenceMapper` (`toPersistence`, `toDomain`, from `./persistence`) and `ResponseMapper` (`toResponse`, from `./domain`) are the two halves of `Mapper`, which now extends both with the same generics, default and methods. `TypeOrmRepositoryBase` asks for a `PersistenceMapper`, so a mapper that answers no client implements a contract of its own instead of `Omit<Mapper, 'toResponse'>`. Types only: no runtime export changes.
- ac41a71: `@oppenheimer/backend-ddd/paging` is the cursor contract on its own:
  `CursorCodec`, `keysetCursorOf`, `listCursorOf`, `isPrintedTimestamptz` and
  their types, with no TypeORM behind them. The API's nine cursor policies import
  it, so no domain file loads TypeORM through the package's root, and
  `backend-core` and `backend-error-reporting` take what they need from
  `/domain`, so requiring either no longer loads TypeORM. The root and
  `/persistence` export what they did, as the same bindings, and every cursor is
  encoded, decoded and refused as before.
- 85c11ad: Optimistic concurrency is the default write of an existing aggregate.
  `@oppenheimer/backend-ddd` adds `VersionedAggregateRoot` (the aggregate carries
  the version its row was loaded at), `writeVersioned` (one `UPDATE … WHERE id
AND version` that bumps it, or throws `VersionConflictException`,
  `GENERIC.VERSION_CONFLICT`), `TypeOrmRepositoryBase.saveVersioned` and
  `retryOnVersionConflict`. Hosts are the first module on it: a host gets a
  `version` column, a rename loaded before an unpair or an uninstall no longer
  writes `unpairedAt` back to null, and an unpair racing the machine's uninstall
  raises `HostUnpaired` and writes its timeline entry once. Rename retries once on
  a fresh read; unpair and uninstall find the host already unpaired and write
  nothing. Losing the retry too answers `HOSTS_009`.
- 2a5ca26: The API's hottest reads and writes ask Postgres for less: a bot's last context and provider, a host's free slots, a session's latest turn and title, a chat list and an MCP token refresh read a few pages instead of a whole history, and sweeps, the schedule tick, automation edits and WhatsApp chat routes write in one statement each. A change of who answers several WhatsApp chats now lands whole or not at all. `OutboxService.stageJobs` stages many jobs in bounded inserts.
- 3fdc2ce: `listCursorOf` is the keyset cursor of a list with no scope, built on `keysetCursorOf`: the scheduled mail and the facts about you use it instead of two copies of the same policy. The kit's `LoadMore` draws the foot of a list read a page at a time (Load more, pending, or the failure with Try again), and the scheduled mail, the facts about you and a bot's document history draw theirs with it.
- 1704898: Scheduled mail and the facts your bots learned about you page on the API. `GET /v1/mail/scheduled` answers `{ data, meta: { limit, nextCursor } }`, soonest first by a keyset cursor, instead of the soonest 100 with the rest cut. `GET /v1/bot-memory/person` is replaced by `GET /v1/bot-memory/person/about` (what you wrote, as `PUT` answers it) and `GET /v1/bot-memory/person/facts` (`{ data, meta: { limit, nextCursor, total } }`, newest first across your bots), instead of every fact at once. A cursor the list did not issue, or whose time is no instant, is a 400. Settings → Mail gets **Load later sends** and Settings → Memory **Load older facts**, with the heading counting every fact. `@oppenheimer/backend-ddd` adds `isPrintedTimestamptz` and `isUuidText` for checking a keyset cursor before Postgres casts it.
- cafbb53: One copy of each small helper that the API had written several times.

  - `@oppenheimer/shared/json`: `recordOf`, `listOf`, `textOf`, `parsedRecordOf` and `oneOf`, how JSON from outside is read.
  - `@oppenheimer/shared`: `knownScopes`, `oneLine`, `capitalised`, `escapeRegExp`, `lastFourOf` and `fillSlots`; `calendarDayIn` in `/time` and `TokenCounts` and `freshInputTokens` in `/tokens`.
  - `@oppenheimer/backend-core`: `secretBucket`, `ifMatchVersion`, `isUploadTooLarge` and `accountOfIdToken`.
  - `@oppenheimer/backend-ddd`: `describeError` is here now, and backend-core passes it on; a list's cursor whose key holds a NUL is refused for every list, also one that passes no `key` check.

- 64ce439: `keysetCursorOf(allowed, label)` in `@oppenheimer/backend-ddd` is a list's keyset cursor (`{ s, k, i }`, a uuid id, scoped by a sort or a status) with its two 400s; the sessions list and the Inbox reports use it, and a cursor issued for another scope now reads "`cursor` was issued for sort `name`; this request asks for sort `recent`" on both. `walkPages` in `@oppenheimer/frontend-core` walks a paged list up to a bound: the first page failing throws, a later one keeps what was read and says it stopped short, a repeated cursor ends the walk.
- d5aeec3: The API shuts down cleanly on `SIGTERM` and `SIGINT`: it refuses new
  connections, finishes the requests it is answering for up to four seconds,
  delivers the outbox batch it holds, then closes its queues, Redis and Postgres,
  and exits after eight seconds whatever is left. `OutboxRelay.stop()` waits for
  the current batch and leaves the rest of the backlog pending. Bull Board shows
  every registered queue instead of 10 of 20. New shared readers for
  repositories: `uniqueViolationOf` and `foreignKeyViolationOf`
  (`@oppenheimer/backend-ddd/persistence`) name the constraint a refused write
  broke, and `escapeLike` (`@oppenheimer/backend-core`) escapes a `LIKE` term.
- 5c404cf: Operational logs that were prose are structured records with a fixed message, built by typed builders beside what logs them. An account's address, a mail's recipient and subject, a request's query string, a model provider's answer and a database error's parameters no longer reach the log in production, and a mail refused for rate is reported once, by the worker that holds the queue. `backend-agents` exports `completionFailureOf`, the kind of a failed completion without its words; the outbox's `logger` option is handed typed events instead of strings. A record logged with a stack keeps its own text as the line's `msg`, with the stack under `err`; the stack had taken its place. A caught error is logged through `loggedError` and `loggedStack` (`backend-ddd`, also exported by `backend-core`): 500 characters of message and 8,000 of stack at most, a database error whose message can quote a value named by its SQLSTATE, and a model provider's failure by its kind. An error whose message quotes private text says what a log may hold in `logText()`, which `LlmError` and `BotCompletionError` do.
- 5aab64b: Remove helpers nothing called: the formatter's `percentDelta`, `Guard.lengthIsBetween`, `RequestContextService.setCorrelationId`, `ValueObject.isValueObject`, `InboxQuestions`, `directPathSupported` and `columnOf`, and the photograph `auth-workstation.webp`.

### Patch Changes

- 7673d0a: A bot no longer stops answering when the database is away for a moment as it
  starts or ends a reply: for an hour it tries again, and goes on when the database
  is back.
- 68c03d7: Two requests deleting the same account at once record one deletion event, not two.
- 2f74190: The API no longer sends Sentry an error when a person's own host is offline or does not answer in time. It is still logged, with its correlation id.
- d1262be: Every call the API makes to GitHub, Google, Cursor, Slack, ChatGPT sign-in,
  Google Places and the weather providers now has one deadline that covers the
  body, a cap on how much of it is read, and an in-flight slot held until it is
  in (`fetchUpstream`). An answer cut off half-way is the integration's own
  "unavailable" problem instead of a 500, a stopped bot turn leaves the queue
  without spending the provider's budget, and a `Retry-After` too large for a
  date no longer pauses an integration for good. A model provider's answer is
  bounded too, and a dropped connection reads as `network`.

  These clients, and the one `opp` and the MCP server call the API through, end a
  stalled answer at the deadline themselves: Node's `fetch` can let go of its
  abort signal once the headers are in.

  A cloud session's launch whose answer was lost is retried under the same agent
  id and picks up the agent Cursor already started, where each retry used to
  start another one. What cut an answer off is kept as the error's cause, so the
  log says whether it was the deadline or the connection; a logged error and its
  causes are bounded, and a value a database error quotes is left out. An automation run
  that already asked Cursor is launched again as it was then, though the
  automation was edited or moved to a host in between.

- b056766: Entity holds `createdAt` and `updatedAt` as private copies: the Dates it is built or touched with, and the ones its accessors, `getProps()` and `toObject()` return, no longer share an instance with the caller, so mutating one cannot rewrite the entity's timestamps.
- e7c1083: Messages a bot sends at the same moment on WhatsApp or Telegram can no longer
  pass the day's limit together, two changes to the automation limits saved at
  once are both kept, a name made only of spaces is refused, and an administrator
  can create an account again (`POST /v1/admin/users` answered 502).
- 22b5c58: An API token pinned to an organization is revoked when the organization is
  deleted, by its owner or with the owner's account. It was already refused
  (`TOKEN_003`), but stayed listed as active and counted against the limit. The
  tokens of organizations deleted before this release are refused as before, and
  stay listed until their owner revokes them.

  A new organization's Unassigned project is owed on the outbox, so one whose
  creation fails is tried again; it may appear a moment after the organization. A
  GitHub or Slack webhook, or a bot's home, over its size limit answers
  `GENERIC.PAYLOAD_TOO_LARGE` with its 413, and the logs of readiness, the
  capabilities, email jobs, ticket sockets and upstream limits are fixed messages
  with what they are about in fields of their own.

## 0.3.0

### Minor Changes

- affe343: Fix the building blocks: a command with an empty payload is accepted; an entity refuses an empty id, exposes `domainEvents` read-only and `setUpdatedAt()` defaults to now; `Guard.isEmpty` treats a whitespace-only string as empty and `lengthIsBetween` answers `false` for an empty value instead of throwing; `convertPropsToObject` walks the props instead of `structuredClone`-ing them, so nested value objects are unpacked and dates stay dates; exceptions are named after their class, export `GenericErrorCode`, and serialize `httpStatus` and only the name and message of their cause; `RequestContextService.run` returns the function's result.
- 22e89e4: Add `TypeOrmRepositoryBase.saveIf(entity, condition)`, a conditional write for an aggregate that is `PersistenceTracked`: one `UPDATE` on the manager of an `OutboxService.transaction`, whatever the aggregate owes. Only when it affected exactly one row are the aggregate's events staged (and the relay woken after commit), then cleared, and its `markPersisted()` called; a lost race stages nothing, wakes nothing and leaves the events. It answers whether the write won.
- fad86a0: The outbox relay publishes a claimed batch concurrently and marks it once every row settles, reading what went out from the settled results. `markProcessed` returns the ids it marked (the same shape as `extendLease`), and the relay counts only those, so a row whose lease was lost mid-delivery is not counted as delivered. `stageJob` takes `correlationId: string | null` from its caller (a command's or an event's `metadata.correlationId`, `null` for a sweep) and no longer reads the request context. `OutboxService.backlog()` reads the pending count, the failed count and the oldest pending `createdAt` in one statement, and `OutboxMessageSchema` declares the partial index `IDX_outbox_message_failed` that serves its failed count. A command's `metadata` may be passed in part (`{ correlationId }`), as a domain event's already could.
- 5a88302: Slim `RepositoryPort`, share the non-tenant TypeORM write path, and move
  "wake after commit" into `OutboxService.transaction`.

  - `@oppenheimer/backend-ddd`: `RepositoryPort` declares only `insert`, `save`,
    `findOneById` and `delete`. `findAll`, `findAllPaginated` and `transaction`
    are gone: nothing called `transaction`, and every implementation dropped the
    `EntityManager`, so writes made inside it never joined the transaction. A
    port that needs a list declares it. New `OutboxService.transaction(work)`
    runs `work` in one transaction and wakes the relay after commit when
    `stageEvents` (with at least one event) or `stageJob` ran on its manager;
    never after a rollback, never when nothing was staged. `writeWithEvents` is
    built on it. New `TypeOrmRepositoryBase<Aggregate, Orm>`: the port's four
    methods for a non-tenant adapter (map, write through `writeWithEvents`, map
    back), with `idColumn` for a table keyed by something other than `id`.
  - `@oppenheimer/api`: the user, feature-flag, flag-segment and user-settings
    adapters extend `TypeOrmRepositoryBase`; roles and API tokens lose their dead
    `findAll` / `findAllPaginated` / `transaction`. Every repository that staged
    outbox rows in its own transaction (projects, inbound events, automations,
    automation runs, hosts, host metadata, sessions, the personal workspace) now
    opens it with `outbox.transaction` and keeps no `staged` flag or `wake()`
    call of its own.

- f099524: Add transactional-outbox building blocks: `OutboxMessageSchema`, an `OutboxService` that stages inside the caller's transaction and leases claims with `FOR UPDATE SKIP LOCKED`, and `OutboxRelay`.
- 249b51b: The outbox relay renews its lease while it delivers a batch. A listener slower
  than the lease (30 s by default) could be claimed and run a second time by
  another replica's poll; now a heartbeat (`OutboxService.extendLease`, every
  third of the lease) keeps the rows, fenced on the relay's owner. The marks that
  end a delivery are fenced too: `markProcessed(ids, owner)` only marks rows that
  owner still leases, and `markFailed` only touches the claim it came from, so a
  relay that lost its lease anyway never finishes or releases another relay's
  claim. `OutboxRelayOptions.heartbeatMs` sets the renewal interval.

  Removed the unused `PaginatedQueryParams` and `OrderBy` types from the package's
  exports; nothing in the workspace read them since list queries moved onto the
  ports that need them.

- 1c2ae71: The outbox no longer puts delivery on the request path, and no longer grows
  for ever.

  - `OutboxService.wake()` returns `void` and does not wait for the drain it
    asks for. Before, `await wake()` resolved only after every drain queued
    ahead of it and a drain of every due row, listeners included, had finished,
    so a webhook accept or a runner `events.append` waited on the global
    backlog. Call it without `await`; an `await` on it still compiles and does
    nothing. Nothing tells a caller when its listeners have run.
  - `OutboxRelay.requestDrain()` runs at most one drain at a time; requests
    that land during it collapse into one more pass, instead of an unbounded
    chain of passes. `drainOnce()` still waits for the drain.
  - The relay marks a batch processed in one statement. A process that dies
    between publishing and that statement redelivers up to `batchSize` rows,
    which at-least-once delivery already allowed.
  - New `OutboxService.deleteProcessedBefore(cutoff, batch)`: the batched
    retention delete of `processed` rows. The API runs it daily
    (`QUEUE_NAMES.OUTBOX_RETENTION`, 7 days); `pending` and `failed` rows are
    kept.
  - `OutboxMessageSchema` declares `IDX_outbox_message_pending` (partial,
    `("createdAt") WHERE status = 'pending'`) and `IDX_outbox_message_created_brin`
    in place of `IDX_outbox_message_status_available`, mirroring the API's
    schema.

- f099524: Domain exceptions carry an `httpStatus`, so a `NotFoundException` surfaces as 404 rather than a blanket 500.
- a81af0d: `TIMESTAMP_COLUMN_TYPE` (`timestamptz`) is the type a date column is stored as; the outbox table's dates use it.

### Patch Changes

- 3de723c: Open the request's correlation id in middleware, so a guard's refusal carries it.

  - Removed: `RequestContextInterceptor`. Guards run before interceptors, so a
    401, 403 or 429 a guard threw went out with no `correlationId`.
  - Added: `RequestContextMiddleware`, which the API applies to every route in
    `AppModule.configure`, and `resolveCorrelationId` / `isValidCorrelationId` /
    `CORRELATION_HEADER`. An inbound `x-correlation-id` is honoured only when it
    is 1–64 characters of `[A-Za-z0-9._:-]` (the first value of a repeated
    header); anything else becomes a fresh UUID.
  - `buildPinoHttpOptions` sets `genReqId`, so the request log's `req.id` is the
    correlation id (no longer pino's counter), and every response, including the
    Better Auth routes, echoes it as `x-correlation-id`.

- c3c7883: `OutboxRelay.drainOnce()` recognises a call from inside a delivery with a flag
  that is true only while the publisher's promise is pending, instead of
  `AsyncLocalStorage`, whose context also followed a handler's detached work
  after the delivery had ended.
- 2d00e7e: The outbox relay no longer deadlocks when a delivery wakes it. An event handler
  that dispatches a command whose repository stages a row and calls `wake()` ran
  inside the drain it then waited on; every later wake queued behind the pair.
  A wake from inside a delivery now queues its pass and returns at once.

## 0.2.0

### Minor Changes

- aa0eefd: Refactor the API toward Domain-Driven Hexagon architecture.

  - Add `@oppenheimer/backend-ddd`, a building-blocks package with `Entity`,
    `AggregateRoot`, `ValueObject`, `DomainEvent`, `CommandBase`, `QueryBase`,
    the `RepositoryPort`/`Paginated` abstractions, a domain/persistence/response
    `Mapper` interface, domain exceptions and `Guard`.
  - Restructure the users module into vertical slices (`commands/`, `queries/`,
    `domain/`, `database/`, `dtos/`, `application/`) on top of `@nestjs/cqrs`,
    with a `UserEntity` aggregate, an `Email` value object, a
    `UserRepositoryPort` and its TypeORM adapter, and domain-event publishing.
  - Invert the `@oppenheimer/backend-ddd` ↔ `@oppenheimer/backend-core` layering: the
    framework-free `RequestContextService` and the `ErrorDefinition` contract now
    live in `@oppenheimer/backend-ddd` (re-exported from `@oppenheimer/backend-core` for
    backwards compatibility), so the domain layer depends on no infrastructure.
  - Document the architecture in `apps/api/ARCHITECTURE.md`, add a
    `/scaffold-module` skill, and enforce the layer boundaries with
    dependency-cruiser (`pnpm arch`, wired into CI and a Stop hook).
