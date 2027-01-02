# Oppenheimer API quality and refactoring specification

[Review handoff and implementation order](quality-review-handoff.md) · Source links point to the reviewed revision. Recheck each finding on the target branch.

Engineering review · 21 December 2026 · main `04cacce0732ab90f091681d6e2d97af0de90b712`

**Recommendation.** Keep the modular NestJS application. Fix incomplete reads first. Then make boundaries explicit enough that two people implementing the same feature choose the same directory, contract, failure model and tests. Extract a reusable Bots runtime only after its behavior is pinned by contract tests.

This is a research note for implementation planning. It changes no product decision, code, published interface or CI rule. The current [API architecture](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/ARCHITECTURE.md), [agent rules](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/AGENTS.md) and [structure checker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/check-api-structure.mjs) govern until each replacement lands. Code paths in this engineering note start at the repository root or, for module-local files, at `apps/api/src/<module>`.

## Reading guide

1. **Findings and evidence** identifies the work likely to change what people see.
2. **Target conventions** records the direction agreed during review. Detailed names, thresholds, implementation sequences and new findings are recommendations.
3. **Module review** gives every module a concrete change or reason to keep it, an evidence link and a test to protect it.
4. **Delivery plan** orders the work into independently reversible increments.
5. **Appendices** give the measured inventory and every current structure exception.

The scope includes the 38 API modules, bootstrap, configuration, migrations, tests and package boundaries they use. See the [companion console review](web-quality-spec.md) for web coverage. This API note does not cover every package internal, runner workflow or repository script. No external proprietary source comparison was used. This is a quality and maintainability study, with selected behavioral tests and database experiments. It makes no claim of exhaustive path coverage, production latency, or a security audit.

## 1. Findings and evidence

### What to schedule first

| Order | Trigger and impact | Evidence | Completion criterion |
| --- | --- | --- | --- |
| 1 | A chat message follows a summarized message at the same timestamp. A later turn can lack that message. | Earlier PostgreSQL reproduction and current predicates | Summary creation, tail count, replay and prompt assembly agree on the exact message boundary. |
| 2 | A watched mail query needs page 11. The gateway gives callers the same array as an exhaustive search with no match. | Isolated gateway experiment on this revision | An interrupted scan can resume or report incomplete work. Advancing a checkpoint cannot silently discard unresolved matches. |
| 3 | Many users have the same creation time. Adjacent offset pages can overlap. Flag history and role names have similar ordering risks. | Users reproduced in PostgreSQL. Other two inferred from SQL. | Fixed-data traversal returns every expected ID exactly once, including ties. |
| 4 | An image removal fails in an otherwise full retention batch. Later attachments wait for the next sweep. | Existing explicit short-batch behavior | A failed object is retryable without blocking later objects or spinning in one run. |
| 5 | Large task and message histories pay for unnecessary data or repeated cursor lookups. | Local plans and timings | Equivalent results with fewer visited rows and no extra indexes unless the new plan requires one. |
| 6 | A list grows beyond its historical cap or a provider page. | 22 existing checker entries | Each route has a documented completeness guarantee backed by a test and an actual consumer migration where necessary. |

Items 1–3 can ship independently. The retention change deliberately alters an existing operational choice and needs a bounded retry policy. Keep performance changes separate from moves and naming work so a regression has a single likely cause.

### Baseline and reproducibility

- The earlier database and Bots Chat experiments used `71badf00c`. Main advanced to `04cacce07` before the final pass. The API delta touched auth, the environment test and bot policy, prompts and tests. The relevant SQL files did not change. Prior results below retain their original revision.
- `pnpm check:api-structure` passed, including 25 checker tests. It recognizes 38 modules, 134 explicitly listed dependency relationships and 38 accepted violations. The kernel has special treatment. A green check allows those existing entries.
- `pnpm --filter @oppenheimer/api arch` passed on Node 24.13.0, with 4,695 modules and 28,186 dependencies examined. Node 25.3.0 was rejected by the installed dependency-cruiser.
- Full API unit selection on a clean Git archive of the final revision using Node 24.13.0 and four workers passed **5,844 tests in 682 files**. The temporary Vitest config retained shared and isolated projects and pointed shared schemas, backend agents and a source copy of backend engine at source because installed builds were stale. Dependencies were reused locally. Integration and e2e files were excluded. Vite emitted configuration warnings and the Redis adapter tests logged a connection refusal. This establishes unit behavior under that configuration. Repeat on a fresh install with the normal build before using it as a release gate.
- On the working tree 5,839 tests passed and one suite failed during collection. The environment test enumerates every directory under `packages/backend` and assumes a `src` child. A stale `queue` directory contains only build and dependency artifacts. All five tests in the file also passed alone on the clean tree under Node 25. Keep the directory intact. Derive members from workspace packages and fail clearly if an actual member has lost its source. Add fixtures for an orphan output directory and a broken declared package.
- Earlier targeted runs included 12 schema integration tests and 197 Bots Chat integration tests. They are separate from the unit total. The complete integration suite, relay end to end, live vendor behavior, load under production traffic and full local CI were outside this pass.
- The gateway experiment was an additional test in a disposable copy. It exercised the actual `GmailGateway.matchingIds` with a fake session returning one ID and a continuation per page until page 11. Only page 11 contained the requested ID. Observed ten calls and `[]`. No provider request was made. Frequency and eventual recovery in a real mailbox remain unknown.

### Database evidence to preserve

The [database review](spikes/quality-review/api-database-review-71badf00c.html) contains the table and index inventory. The [query audit](spikes/quality-review/api-query-audit-71badf00c.html) distinguishes reviewed methods from the larger static inventory of 103 repository files. Open the downloaded HTML files in a browser to filter the inventories.

| Experiment | Observation | Implication |
| --- | --- | --- |
| PostgreSQL 16 isolated migration run | 163 migrations, 121 tables, 470 indexes including keys and 220 foreign keys | Keep rollback, reapply, constraint and literal-search checks. Compare schema output after any migration. |
| 1,000 users at the same timestamp, two pages of 50 | One duplicate across pages. Adding descending ID eliminated the overlap in the test. | A timestamp alone cannot define stable pagination. |
| Deep users page on 100k rows | About 36 ms at offset 90,000 vs 0.09 ms using indexed keyset pagination | Separate the immediate tie fix from switching consumers to indexed keysets. |
| Task links on 200k rows | About 11.9 ms vs 0.38 ms with the known organization included | Use the leading column of the existing composite key. |
| Deep chat history | About 80 ms vs 0.214 ms using a known organization for the cursor lookup | Compare the number of subplan loops and buffers. Preserve conversation membership checks. |
| Concurrent turn claim and finish | Earlier eight-way experiment passed | Preserve the atomic claim and its concurrency tests during extraction. |

The earlier query report used warm medians over five runs after a warm-up, without concurrent writers. These local fixtures establish a comparison only. Repeat with representative sizes, sparse and dense tenants, cold and warm caches, identical selected columns and recorded PostgreSQL settings. Capture `EXPLAIN (ANALYZE, BUFFERS)`, loop counts, rows visited, allocations where available, query count, p50 and p95. Compare sorted IDs and projection values before comparing time. Run write experiments in a disposable database. Measure lock time, WAL and index maintenance too. Three single-column indexes overlap longer leading keys. Keep them pending real read frequency, size, uniqueness, predicate and write-cost evidence.

## 2. Target conventions

### 2.1 Ownership and dependencies

The application already has useful inward dependencies and vertical command and query slices. Retain them. A feature owns its invariants, transactions, published changes, read contracts and vocabulary. The HTTP adapter translates requests. A handler orchestrates one operation. An entity protects state transitions. A pure policy answers a business question using supplied facts. A resolver obtains those facts through ports. An adapter implements a port with a database, provider or process resource.

| Need | Mechanism | Required evidence |
| --- | --- | --- |
| Read another owner's current facts | Narrow owner-exported reader or public query with an explicit result | Consumer never imports the other module's ORM, mapper or repository implementation. |
| Require a change before returning | Owner's public command and explicit outcome | Failure, idempotency and transaction boundary appear in the command contract. |
| React after a fact has committed | Owner event with independently retryable subscriber | Publishing twice has the same material effect as publishing once. |
| Persist a write and guarantee later delivery | Stage outbox record in the same transaction | Rollback exposes neither. A worker restart cannot lose accepted work. |
| Stream live changes | Transport adapter and resync contract | A reconnect can reconstruct state from an authoritative read. |
| Pure shared computation | Named function with explicit inputs | No service locator or mutable global dependencies. |

**Graph finding.** Computing mutually reachable groups from the 134 listed edges gives a Roles–Users pair and a group containing Automations, Bots, Bots Chat, Hosts, Links, Mail, Projects, Pull Requests, Sessions, Slack, Tasks, Telegram, Voice and WhatsApp. This measures directory relationships including type imports. It does not establish a Nest injection cycle or runtime recursion. For example Users imports the request type from the Roles factory while Roles consumes the Users repository contract. Links binds bot-owned ports and also serves those owners. Treat composition wiring separately from policy coupling.

Record each edge as type, composition, synchronous access or event consumption. First move the shared request type to its owner and replace the role assignment handler's broad user dependency with a reader. Then identify adapter bindings that belong at composition time. Validate each removed edge with the graph checker. Guard against new foreign implementation imports. A smaller graph alone cannot justify asynchronous behavior for a synchronous decision.

### 2.2 Predictable directory layout

Use business capability first within a layer. Retain command and query directories per use case. A directory can contain directories. Give a Nest submodule its own providers and exports only when it needs a private dependency graph or a distinct lifecycle. Promote an independent business owner with external consumers to a feature module. Promote a reusable capability with an independently testable public API to a package. A large file count is a reason to inspect responsibilities.

Proposed example for the existing chat module, with illustrative filenames.

```text
bots-chat/
  commands/start-turn/
    start-turn.command.ts
    start-turn.command-handler.ts
    start-turn.http.controller.ts
  queries/find-history/
  domain/turns/
    turn.entity.ts
    turn-order.policy.ts
    events/
  application/turns/
    turn-context.resolver.ts
  database/turns/
    execution/turn-execution.repository.port.ts
    execution/turn-execution.repository.ts
    queue/turn-queue.repository.ts
    history/turn-history.repository.ts
    history/turn-history.mapper.ts
  infrastructure/tools/github/
    github-tool.adapter.ts
    github-tool.renderer.ts
  interface/history/
    history-response.mapper.ts
  bots-chat.module.ts
```

The proposed interface directory and nested layers need checker support. Start by writing positive and negative structural fixtures, updating the architecture guide, scaffold and checks together. Preserve current imports until the relevant rule lands. The current caps are 110 controller lines, 120 handler lines and 300 mapper lines. Keep them as backstops. Splitting a policy between two mappers to satisfy a line count fails review.

### 2.3 Mapper decision rule

1. If input and output represent the same fact in different systems, use a boundary mapper. Label it by responsibility, such as persistence, provider or response. Keep it pure and local to that boundary.
2. If the function chooses what should happen, use an entity method or policy. Examples include whether a pull request is stale and how to launch a session.
3. If it loads facts, use a resolver or business repository. If it decides which facts a query needs, put the projection on the read side. A mapper never calls a repository.
4. If it chooses words for a model, use a renderer with an explicit output budget. A cursor codec belongs with pagination. A regular expression belongs with the grammar or invariant it implements.
5. If the transport and read result already share a contract, pass it through where the architecture allows. For required envelopes, use a shared typed page function or the existing response boundary. Do not generate one class per object literal.

Example target for revisions.

```ts
return mapCursorPage(page, {
  limit,
  mapItem: revisionToResponse,
  encodeNext: cursor => encodeBotRevisionCursor(name, cursor),
})
```

The helper owns only the envelope, empty result and null continuation. The business query owns sort order and cursor scope. Test that the callback receives the last returned row, never the lookahead row. Test an empty page, exactly a page, one extra, invalid continuation and a filter change. Avoid a universal mapper with optional repositories, flags and output modes.

### 2.4 Contracts, style and annotations

- Current shared schemas remain authoritative until migration. The agreed target separates API contracts into `packages/api-contracts` and keeps reusable primitives in `packages/shared`. Require a dependency direction from contracts to primitives. Keep Nest decorators and TypeORM out of both. Keep feature-local values local until a second consumer needs the same semantics.
- Migrate Zod 3 to 4 as a compatibility project. Characterize existing input coercion, omitted vs null fields, unknown properties, defaults, unions, error paths, transforms and JSON schema output. Compose reusable IDs, page parameters, time zones, date windows and limits. Derive input and parsed output separately where transforms differ. A single parsable shape must drive validation and published constraints.
- API properties must agree on requiredness, nullability, format, enum values, example, bounds and units. Generate where supported. Compare the emitted OpenAPI document and generated client against fixtures. Require explicit explanations only for semantics schemas cannot express. Regenerate and compile consumers for public changes.
- Use one runtime catalog for closed vocabularies. Derive the union and validation from its values. Derive subsets from the same catalog. Brand identifiers at parse boundaries where mixing two strings is plausible. Keep provider vocabulary separate when it can evolve independently. Decide how an unknown provider value is represented.
- Accept `unknown` at untyped boundaries. Narrow once. Align ORM column types with database constraints, including legacy values. A type assertion cannot repair invalid persisted data. Reject new explicit `any`, double casts, unsupported non-null assertions and nested ternaries in owned code. Allow `as const` and reviewed adapter assertions paired with runtime validation. Exclude generated files. Use Biome where possible and a typed AST check where syntax alone is insufficient.
- Prefer early returns and names that expose the reason for branching. Comments should explain a contract, unit, ordering constraint, retry policy or surprising compatibility requirement. Remove comments that repeat the name. Lint objective defects such as stale suppression references and empty documentation. Review usefulness manually. Comment volume is a poor quality target.
- Keep reusable utilities for genuinely identical mechanisms. A single pure rule can be a function. Use a class when state, dependencies or an existing framework contract warrants it. For each duplicate, record whether both copies must change for the same reason before merging them.

### 2.5 Time, amounts and configuration

| Value | Owner and representation | Test |
| --- | --- | --- |
| Exact amount, rate requiring decimal semantics, large counter | Validated decimal or integer string at the wire boundary. A small BigNumber.js-backed arithmetic API internally. | No intermediate Number conversion. Cover values above the safe integer range, tiny values, negative rounding and zero denominator. |
| Page size, bounded retry count, array length | Validated safe integer with explicit maximum | Reject nonfinite, fractional and out-of-range values. |
| Display percentage | Keep precision through aggregation. Round once using a named scale and rounding mode. | Ratio of totals differs from average of ratios. Preserve no-data separately from zero. |
| Instant | Injected clock and UTC instant, converted at database and API boundaries | Equal timestamps, expired exactly at cutoff, fractional precision round trip. |
| Calendar day | Local date plus named time zone when mapping to an instant | Spring and autumn transitions, leap day, exclusive range end. |
| Elapsed time | Monotonic timer for local durations, explicit duration units for budgets | A wall-clock correction cannot make a measured duration negative. |

The intended convenience API is `Time.now().subtract(Duration.days(30))`. In use cases inject the clock, sample once and pass the result down. Define elapsed days as 24-hour durations when that is the policy. Provide a distinct calendar operation for local days. Evaluate Temporal behind this interface against supported Node and client runtimes, bundle size and precision requirements. Keep database cursor comparisons in the database if converting to JS Date would lose precision. Use database time consistently for lease predicates.

Replace duplicate `round2` and `round4` only after agreeing on rounding for each metric. Never convert an already imprecise JS number to a decimal string and claim recovered precision. Decimal wire changes require versioned rollout, client readers first, dual-read fixtures and removal of the earlier representation after consumers migrate.

Operational knobs such as concurrency, retention and timeouts belong to validated configuration with unit-bearing names and documented root environment defaults. Protocol values and stable domain invariants belong to their owning code. User-visible limits belong in the contract or capabilities response. Keep private implementation constants local. One setting must have one default and one definition of its units.

### 2.6 Failure model, logs and events

**B1 error model.** Keep the existing error catalogs as the source for code, HTTP status, title and documentation. The earlier inventory counted 355 definitions in 28 files. Generate or scaffold one named exception per definition. Keep call sites typed, for example `throw new FollowUpNotFoundError(followUpId)`. The exception supplies typed context and refers to its catalog entry. It cannot choose a different status. Characterize existing problem responses before replacement. Reject missing definitions, duplicate public codes and undocumented extensions in CI. Update Swagger, the client and the error reference together.

Use the existing Option convention for an expected missing value. Use a typed result when the caller must choose between several ordinary outcomes such as conflict, already applied and accepted. Use the named exception at the layer that decides a failure ends the operation. Avoid encoding the same outcome as null, a result and an exception along one call path. Infrastructure can throw native exceptions internally. A provider adapter normalizes known failures exactly once, retains the cause for diagnostics and exposes stable typed categories. Preserve cancellation and timeout distinctions. Do not retry an uncertain write without an idempotency strategy.

**Unexpected failures.** A blanket promise of zero HTTP 500 responses would incentivize hiding defects. Define success as zero unclassified *known* failures in the tested matrix. Test invalid input, absent resource, conflict, dependency rejection, timeout, malformed upstream payload, unavailable service and an unexpected defect. The last must still produce a generic traceable failure and one diagnostic. Include serialization and background worker paths, because controller tests alone miss them.

| Artifact | Owner | Minimum content | Lifetime |
| --- | --- | --- | --- |
| Domain event | Aggregate or feature | Past-tense fact, stable identity, subject, occurrence time, version and minimal payload | Durable if a consumer must act |
| Queue job | Scheduling owner | Command intent, job ID, attempt and idempotency key | Retry and retention policy |
| SDK event | Portable runtime | Typed progress or outcome with run and sequence | Consumer-controlled |
| Stream frame | Transport | Subscription audience, frame kind, sequence or refresh hint | Ephemeral with resync |
| Log | Boundary that can explain the outcome | Stable event name, level, operation, outcome, duration, trace ID and bounded fields | Operational retention |
| Metric | Service owner | Count, histogram or gauge with bounded labels | Aggregated by deployment and operation |

Generate typed log builders for recurring events. For example automation dispatch refusal carries a run ID, target kind, normalized reason and retry disposition. IDs belong in logs or traces, never in metric labels. Debug covers optional detail, info significant lifecycle transitions, warn recoverable degradation and error terminal failure requiring attention. Sample high-volume successes. Avoid raw message bodies, tokens, attachment bytes and raw provider payloads. Emit one terminal error at the responsible boundary, link asynchronous work with trace context, and connect logs to OpenTelemetry spans. Test allowed fields, cardinality and duplicate emission.

Feature modules declare job name, stable scheduler ID, UTC or explicit local zone, pattern, overlap behavior, catch-up, retry budget and retention. A central registrar validates collisions and installs definitions idempotently. Keep queue registration and producer options consistent. Stop old schedule IDs during a rename. Test two replicas booting, skipped intervals, a prolonged job, retry exhaustion and shutdown during processing. For independent reads use bounded parallelism after prerequisites. Preserve sequence for writes to one aggregate, ordered messages and operations sharing a transaction connection.

### 2.7 Data access contracts

**Repository option C.** Name repositories after a business responsibility. A turn queue repository claims work. A history repository projects messages. Execution owns transitions. Keep one public transaction coordinator for invariants spanning those operations, with the same manager passed to all participants. Reject generic CRUD wrappers that obscure scope, ordering or locking. Avoid splitting files at arbitrary line counts. A path is useful when it predicts who changes together.

| Read shape | Default | Required contract |
| --- | --- | --- |
| Unique lookup | One projected row and explicit absence | Unique key, scope and handling of deleted rows |
| Fixed catalog | Complete set | Test the actual bound, including any write path that expands it |
| Growing feed | Keyset and one extra row | Stable unique tuple, cursor version, filter scope and direction |
| Numbered administrative table | Offset when direct jumps or exact pages are a consumer requirement | Total order, bounded page size and measured deep-page cost |
| Summary | SQL aggregation or narrow projections over all required facts | Equivalence with full calculation and explicit treatment of empty inputs |
| Latest N | Explicit product window | Disclose truncation and expose a history route if older items matter |
| Worker scan | Bounded batches with progress marker and deadline | Per-row failure handling, retry, fairness and idempotency |

A limit bounds the response. Database work can still grow with history. Review window functions and joins before the limit. Use a total order for any operation selecting winners, including retention. Use fields that cannot change within the traversal, or state the consistency model. A cursor must include every sort key and preserve database precision. A stable tuple does not freeze a changing dataset. For a strict export use a snapshot or high-water mark with an explicit update policy.

Illustrative descending history query with the first page omitting the tuple predicate.

```sql
SELECT id, "createdAt", position, content
FROM bot_message
WHERE "organizationId" = $1 AND "conversationId" = $2
  AND ("createdAt", position, id) < ($3, $4, $5)
ORDER BY "createdAt" DESC, position DESC, id DESC
LIMIT $6
```

Derive the cursor tuple from a validated scoped row or a versioned cursor. Bind limit plus one. For bidirectional reads invert the comparison and order together, then restore display order. Define missing-cursor behavior. Avoid an outer-row reference when the scope is already a parameter. Counts are an explicit cost. A concurrent count may observe another snapshot and still consumes a connection. Specify when total and data must agree.

**Writes.** A multi-row insert should return the business keys of rows actually written. Deduplicate inputs by the same key used by the database, preserve first-wins or last-wins semantics explicitly and never correlate returned rows by array position. Choose a chunk size from parameter width, payload size, contention and measured throughput. Update outbox events and aggregate counts in the same transaction. Use optimistic version checks for stale updates and atomic claims for contested jobs. For cross-transaction batches, store a checkpoint only after durable effects. Simulate duplicate delivery, racing consumers, a failing middle chunk and retry after commit. Keep small ordered writes serial if batching would obscure their ordering guarantees.

### 2.8 Portable Bots runtime

Keep Bots as configuration, identity, revisions and policy owner. Keep Bots Chat as application orchestration, delivery and persistence owner. The portable package should let another application or a CLI run a bot with its own tools and persistence. Continue to use the current engine and agent SDK adapters through explicit ports. Avoid a second provider SDK wrapper unless a distinct behavior requires one.

| Portable core candidate | Supplied by host application |
| --- | --- |
| Typed tool definition, input/output schemas, execution context, cancellation and result | Actual GitHub, session, mail and messaging capabilities with product-specific policy |
| Turn planning, ordered progress, prompt composition contracts, budget accounting | Queue, durable claims, workspace scope, storage transaction and delivery |
| Clock, ID, history, file, model and event interfaces | PostgreSQL, optional SQLite for a future CLI, model adapters and logging |
| Retry classification and deterministic state transitions | Scheduler, worker process, transport and observability exporters |

Suggested public shape, intentionally incomplete until the first consumer tests establish the minimum.

```ts
const assistant = createBotRuntime({ model, history, files, clock, tools })
for await (const event of assistant.run({ conversationId, input, signal })) {
  await consumer.accept(event)
}
```

Keep business commands out of generic tool schemas. Compose field constraints from the same public contracts as the API. Separate tool declaration, execution, domain policy and human-readable rendering. Group tools by capability. A registration test checks unique names, parseable schemas, missing capability behavior and stable result shape. A runtime contract suite feeds a fake model deterministic tool sequences including cancellation, invalid input, timeout, retries and replay. Verify no Nest, TypeORM, BullMQ or Oppenheimer workspace import in the portable core. Run the same fixture in the Nest host and a minimal in-memory consumer before publishing. SQLite is a future adapter with its own concurrency contract.

Extract common HTTP deadlines, cancellation, bounded responses, provider failure types, retry metadata and file MIME rules only where multiple live adapters need them. Keep WebSocket lifecycle and HTTP request semantics distinct. Use one validated MIME-to-extension table, byte limits and storage ownership rules. Keep application-level provider account connections outside the portable core. Centralize repeated calls to established randomness and encoding APIs behind purpose-specific factories only where the inputs, output and lifetime agree.

Start in-process. Use an independently runnable worker if measured queue delay, memory pressure or API availability improves by doing so. A microservice needs independent deployment ownership, stable network contracts, version skew handling, observability and a justified scaling benefit. Reconsider using production queue wait, turn duration, peak memory and API p95. Package reuse alone does not require network calls.

### 2.9 Tests and enforceable uniformity

- Use typed port fakes and deterministic builders with required fields. Unexpected calls fail. Expose a clock, ID generator and provider fixture through ordinary owner ports. Prefer production interfaces over test-only hooks. Create a shared testing package only for reusable mechanisms. Feature examples and business defaults stay with their owners.
- Preserve the existing shared-worker guard, module-mock isolation and fixture reset. Make live integrations opt-in. Unit tests should import modules with external services offline. Check for leaked timers, queue handles and unhandled rejections on shutdown.
- Check every public contract with a representative success, ordinary absence, malformed boundary and failure. Test database semantics in PostgreSQL, especially tuple comparisons, timezone precision, partial indexes, conflict handling and locking. Use deterministic barriers instead of sleeps for competing calls.
- Extend the existing local CI plan and affected selection. Include schema, generated outputs, checker configuration and toolchain inputs in Turbo cache keys. Cache deterministic build and static work. Keep live service checks uncached unless the entire fixture and runtime are reproducible. Change one shared schema in a fixture and demonstrate downstream invalidation.
- Start new structural checks against a frozen list of exceptions keyed by file and rule. New debt fails. Removing the underlying violation also requires deleting its exception. Give every rule a passing and a failing fixture, a remediation message and an example in the scaffold. Track outcomes per campaign. Raw module size, comment count, cast count and test count are indicators for inspection, never grades.

## 3. Module review

Each entry gives a current observation, a proposed disposition and an acceptance test for future work. **Correct** means a behavior or contract deserves attention first. **Measure** means benchmark before changing the implementation. **Separate** means multiple responsibilities deserve named locations. **Standardize** means adopt the shared convention during the relevant campaign. **Keep** preserves a useful pattern with focused safeguards. The labels convey review priorities. Incident severity requires a separate assessment.

The source links point at the local files used for inspection. The tests described here are specifications unless the evidence section records an executed experiment.

### 1. Admin · Correct

The gateway adapter centralizes Better Auth failures. YOU_CANNOT_IMPERSONATE_ADMINS and self-target errors currently share a definition even though the target can be another person. String coercion also turns a missing ID into a plausible string.

**Proposed work.** Distinguish known reasons before generic status fallback. Decode required identity and dates once. Keep platform roles sourced from their catalog. Page sign-in history.

**Acceptance.** A distinct admin target gets the correct documented reason. Unknown code with each supported HTTP class produces a stable problem. Missing ID cannot serialize as the word undefined.

[admin-error.util.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/admin/infrastructure/admin-error.util.ts) · [admin-user.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/admin/admin-user.mapper.ts)

### 2. Analytics · Standardize

Formatting and rounding appear across reports. Cache-hit shares and capacity percentages explicitly preserve null. Flattening them into one generic formatter risks treating missing samples as zero.

**Proposed work.** Select one numeric contract per metric. Compute with decimal precision where required, apply display scale once, keep grouping in policies and map the report through named section functions.

**Acceptance.** Golden dataset with unequal denominators, nulls, zero and fractional values matches agreed totals and rounding. Count source calls as dashboard sections grow.

[analytics.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/analytics/analytics.mapper.ts) · [tool-analytics.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/analytics/tool-analytics.mapper.ts) · [analytics-report.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/analytics/domain/analytics-report.policy.ts)

### 3. API Tokens · Standardize

The token lifecycle and account lifecycle have different owners. The list has a write bound for active tokens and a separate historical window.

**Proposed work.** Have the account owner publish account changes. Let the token owner consume them and emit its own resulting fact only for a material transition. Reuse a purpose-specific generation adapter. Expose continuation for historical entries.

**Acceptance.** Duplicate notification gives one effective state transition. A page beyond 50 inactive items is reachable. Active counts stay unchanged by history traversal.

[api-token.entity.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/api-tokens/domain/api-token.entity.ts) · [api-token.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/api-tokens/database/api-token.repository.ts)

### 4. Artifacts · Standardize

Share slug generation currently sits in the entity. Storage, collision handling, lifetime policy and API formatting can change independently.

**Proposed work.** Inject generated values into the transition. Own the encoded shape in one factory, keep the uniqueness constraint authoritative and handle bounded retries at the write boundary. Define length in the same units across validation and storage.

**Acceptance.** Deterministic collision followed by success produces a single share. Multi-byte title boundaries and expiry exactly at the cutoff match persisted results.

[artifact.entity.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/artifacts/domain/artifact.entity.ts) · [share-artifact.command-handler.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/artifacts/commands/share-artifact/share-artifact.command-handler.ts)

### 5. Automations · Separate

Two over-cap mappers include trigger subjects, workspace limits, a launch plan and cause descriptions. Independent validation reads and ordered dispatch steps have different concurrency requirements.

**Proposed work.** Move decisions into trigger and launch policies. Group run storage, scheduling and retention separately. Declare schedule metadata once. Keep operation ordering for claim, dispatch and acknowledgement.

**Acceptance.** Two workers racing one run produce one claim. Retried delivery is idempotent. Verify early, exactly due and late execution with a fixed clock. Both mapper exceptions disappear.

[automation.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/automation.mapper.ts) · [automation-run.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/automation-run.mapper.ts) · [automation-run.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/database/automation-run.repository.ts)

### 6. Bots · Separate

The bot list already uses group, position, time and ID tie breakers. Memory includes facts from an unbounded number of owned bots. Stable read order alone cannot settle competing reorder writes.

**Proposed work.** Retain the explicit sort. Define the concurrency rule for moves and revision writes. Partition memory reads by the actual consumer. Keep tool and model behavior portable while the API owns revisions, identity and workspace configuration.

**Acceptance.** Race two moves and a group deletion. Assert each remaining bot appears once in deterministic order. Two simultaneous revision updates cannot silently replace a newer document. Traverse memory beyond one page.

[bot.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots/database/bot.repository.ts) · [bot-document.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots/database/bot-document.repository.ts) · [bot-skill-scan.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots/domain/bot-skill-scan.policy.ts)

### 7. Bots Chat · Correct

History uses tuple comparisons in some paths. The after-summary filter at line 434 and versioned summary advancement at line 120 compare time alone. An image sweep returns successful deletions as its progress signal. The module has 35 mapper files and 22 listed dependencies.

**Proposed work.** Apply the chat protocol below. Split execution, queue and history repositories with shared transaction ownership. Extract planning and rendering from tool mappers. Use typed tool schemas and failure classes. Keep approval, notice and message reads separately bounded.

**Acceptance.** Tied rows survive prompt assembly exactly once. A failed removal leaves its own record retryable and later batches progress. Long histories preserve ordering and memory limits. Repeat runtime fixtures with an alternate host.

[bot-message.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/database/bot-message.repository.ts) · [bot-conversation-summary.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/database/bot-conversation-summary.repository.ts) · [bot-attachment-retention.processor.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/infrastructure/bot-attachment-retention.processor.ts) · [bot-bots-tools.factory.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/application/bot-bots-tools.factory.ts)

### 8. Auth · Standardize

A queue is constructed at import time outside the normal Nest lifecycle. There is explicit shutdown code. The earlier account review found repeated workspace reads bounded by the small device account limit.

**Proposed work.** Use a lazy producer with one owner for startup and shutdown. Share producer options with Queue. Compose device workspace schemas and distinguish an absent workspace from a malformed result. Batch only if measurements justify the extra contract.

**Acceptance.** Import with dependencies offline and observe no connection attempt. First enqueue initializes once. Repeated close is safe. Test zero, one and five accounts plus malformed workspace data.

[better-auth.config.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/auth/infrastructure/better-auth.config.ts) · [email-queue.util.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/auth/infrastructure/email-queue.util.ts) · [account-selection.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/auth/infrastructure/account-selection.adapter.ts)

### 9. AuthZ · Separate

Scope resolution already obtains independent team and role facts in parallel, then folds grants. The resolver also knows team storage and grant query details.

**Proposed work.** Retain one place that assembles scope. Move storage-specific reads behind narrow owner contracts and keep folding pure. Preserve the separation of credential scopes, role abilities and row-level scope. Document where each decision belongs.

**Acceptance.** Compare old and new results for empty, repeated and overlapping team and role facts. Verify a bounded number of reads independent of grant count. Keep the existing scope suite green.

[scope.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/authz/application/scope.resolver.ts) · [authz.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/authz/authz.module.ts) · [authz.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/authz/authz.mapper.ts)

### 10. Calendar · Measure

A 62-day request window still admits many events. The all-day expansion loop starts at the source start date and filters individual days afterwards. The same utility contains link selection and account parsing.

**Proposed work.** Intersect the all-day interval with the requested interval before iteration. Separate provider decoding, calendar expansion and meeting-link policy. Specify pagination across calendars with stable occurrence keys.

**Acceptance.** A multi-year event queried for one week emits only intersecting days with work proportional to that week. Cover exclusive end, recurrence, timezone change, overlapping calendars and duplicate provider pages.

[google-calendar-event.util.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/calendar/infrastructure/google-calendar-event.util.ts) · [google-calendar.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/calendar/infrastructure/google-calendar.gateway.ts)

### 11. Capabilities · Keep

A single module computes deployment flags from configuration and initializes them at bootstrap. Health also consumes the result to build links.

**Proposed work.** Keep a small pure derivation function. Project a typed result including prerequisites for optional links so downstream code does not reconstruct partial combinations. Keep deployment capability distinct from per-user rollout.

**Acceptance.** Table-driven configuration cases for complete, missing and partially configured providers. Every advertised link has its required fields. No provider startup or network calls during evaluation.

[capabilities.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/capabilities/capabilities.module.ts)

### 12. Cloud Agents · Measure

The Cursor adapter has explicit request limits, queue budgets and separate catalog TTLs. The repository picker can grow with the provider account. Provider completeness has not been established.

**Proposed work.** Keep provider-specific request and cache semantics in the adapter. Represent continuation or incomplete results explicitly. Move tunable budgets into typed provider configuration only when deployment tuning is needed.

**Acceptance.** Fixture with several pages, duplicate entries, timeout and unavailable continuation. Confirm concurrent catalog calls respect the budget and incomplete results are never cached as complete.

[cursor-cloud-agents.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/cloud-agents/infrastructure/cursor-cloud-agents.gateway.ts) · [cursor-cloud-agent.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/cloud-agents/application/cursor-cloud-agent.resolver.ts)

### 13. Feature Flags · Correct

The snapshot design separates fast evaluation from refresh. Flag changes use createdAt alone and the segment list has no enforced maximum.

**Proposed work.** Add the unique order key to change history. Page segment administration independently of the complete evaluation snapshot. Maintain single-flight refresh and explicit last-success time.

**Acceptance.** Walk tied flag changes. Simulate two overlapping refreshes and a failed reload. Readers see a complete prior or new snapshot and recover after success.

[flag-snapshot.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/feature-flags/application/flag-snapshot.resolver.ts) · [flag-change.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/feature-flags/database/flag-change.repository.ts)

### 14. GitHub · Separate

Provider calls, OAuth work, repository discovery and pagination coexist. The adapter passes an explicit page ceiling. The structure ledger records three list and three response exceptions.

**Proposed work.** Keep GitHub-specific normalization and rate-budget decisions close to the adapter. Share deadlines and response parsing infrastructure. Make page exhaustion explicit. Route token envelopes through the response boundary.

**Acceptance.** Fixture an empty page, final page, continuation at budget and provider deferral. No missing IDs or repeated side effects. Token response schema stays byte-compatible for representative payloads.

[github-rest.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/infrastructure/github-rest.adapter.ts) · [github-pulls.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/infrastructure/github-pulls.adapter.ts) · [github-event-normalizer.util.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/infrastructure/github-event-normalizer.util.ts)

### 15. Health · Keep

Readiness and deployment capability projection serve different needs. Optional installation and preview URLs are built in the controller.

**Proposed work.** Keep health probes cheap. Move link projection to a typed capability response builder. Preserve readiness status, dependency deadlines and low-cardinality route labels.

**Acceptance.** A dependency timeout returns the documented unavailable response within the configured budget. Disabled optional integrations omit their links. Dynamic resource IDs do not create new route labels.

[health.probe.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/health/probes/health.probe.controller.ts) · [readiness.indicator.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/health/probes/readiness.indicator.ts) · [http-metrics.config.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/health/infrastructure/http-metrics.config.ts)

### 16. Hosts · Separate

The host mapper translates inventory, vitals, network and timeline, decodes cursors and inspects raised domain events. Pairing history and the host collection have ledger entries.

**Proposed work.** Move cursor logic to a codec and timeline decisions to the aggregate or a pure projection owned by Hosts. Keep registration, storage and inventory responses separate. Page historical records independently of active limits.

**Acceptance.** A newly raised event appears once in the immediate response and after reread. Tied timeline entries traverse consistently. Historical volume does not enlarge a registration response.

[host.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/host.mapper.ts) · [host-metadata.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/database/host-metadata.repository.ts) · [host-pairing-token.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/database/host-pairing-token.repository.ts)

### 17. Inbound Events · Measure

recordProcessed issues an awaited INSERT inside the organization × event loop. It correctly suppresses duplicate notifications with ON CONFLICT and stages changes transactionally.

**Proposed work.** Batch rows with explicit composite keys. Build notifications from returned keys and preserve input ordering where observable. Keep the delivery count and outbox work in the transaction. Benchmark before selecting a batch size.

**Acceptance.** Three organizations and 200 distinct events currently imply 600 event insert attempts. Compare SQL calls with batching. Run mixed duplicates, retry after success and rollback mid-batch. Persisted notifications equal new rows.

[inbound-event.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbound-events/database/inbound-event.repository.ts) · [process-inbound-delivery.command-handler.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbound-events/commands/process-inbound-delivery/process-inbound-delivery.command-handler.ts)

### 18. Inbox · Correct

Only the newest 1,000 marks are listed. Older marks are accessible by key. A client interpreting a missing mark as unread could misrepresent state.

**Proposed work.** Use a bounded lookup by the visible keys if the screen needs only current rows. Provide continuation for a true history consumer. Keep image and answer constraints in the report owner.

**Acceptance.** Seed over 1,000 marks and request an older visible item. A previously marked row stays marked. Unknown and unmarked states remain distinguishable during failed loads.

[inbox-mark.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbox/database/inbox-mark.repository.ts) · [inbox-report.entity.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbox/domain/inbox-report.entity.ts) · [find-inbox-marks.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbox/queries/find-inbox-marks/find-inbox-marks.http.controller.ts)

### 19. Links · Keep

Shared dispatch outcomes distinguish offline and unsupported operations. Delivery describes queuing a frame. Type-key dispatch stops on the first failure. The module also binds ports owned by Bots and Chat.

**Proposed work.** Keep the transport seam. Document accepted, acknowledged and completed as distinct outcomes. Isolate composition bindings from delivery policy. Never automatically parallelize an ordered key sequence.

**Acceptance.** Simulate failure after the second key. Later keys remain unsent and a caller does not report completed execution. Verify offline and unsupported outcomes across adapters.

[relay-dispatch.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/links/infrastructure/relay-dispatch.adapter.ts) · [links.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/links/links.module.ts) · [relay-bot-turn.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/links/infrastructure/relay-bot-turn.adapter.ts)

### 20. Mail · Correct

The port promises searching until all requested IDs are found or the provider ends. The implementation returns collected IDs after ten pages with up to 500 results each. Both resolver paths consume plain arrays.

**Proposed work.** Adopt the explicit completion contract below. Bound concurrency across watched filters and respect provider request budgets. Preserve partial progress and avoid advancing the cursor past undecided work.

**Acceptance.** An ID on page 11 is recovered on resume. Duplicate IDs produce one material delivery. A final page without an ID is a genuine non-match. Exercise both tracking and ordinary watch flows.

[gmail.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/mail/infrastructure/gmail.gateway.ts) · [gmail-provider.port.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/mail/infrastructure/gmail-provider.port.ts) · [mail-track.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/mail/application/mail-track.resolver.ts) · [mail-watch.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/mail/application/mail-watch.resolver.ts)

### 21. Organizations · Standardize

Mapping dates from unknown values uses an assertion. Five legacy organization, workspace and invitation lists are recorded as incomplete or unbounded. The personal workspace product uses a subset of this surface.

**Proposed work.** Inventory actual API consumers before changing legacy routes. Parse nested results and dates at the provider boundary. Keep membership meaning in the policy. Page supported lists and explicitly retire unused contracts only through a separate compatibility decision.

**Acceptance.** A malformed upstream timestamp yields a classified failure. Full list traversal preserves IDs. Snapshot the personal workspace response before touching legacy flows.

[organization.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/organization.mapper.ts) · [membership-access.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/application/membership-access.policy.ts) · [organization-auth.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/infrastructure/organization-auth.gateway.ts)

### 22. Outbox · Keep

Relay publication, retention and backlog sampling are distinct responsibilities. Existing queue registration supplies per-aggregate deduplication metadata and separate sample-success metrics.

**Proposed work.** Keep durable staging centralized. Document whether each job can coalesce newer work or must preserve every event. Keep failed sampling distinguishable from a zero backlog.

**Acceptance.** Restart after publication before acknowledgement. Redelivery has one logical effect. A subsequent distinct event still runs. Failed sampling retains useful last-success information.

[outbox-relay.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/outbox/infrastructure/outbox-relay.adapter.ts) · [backlog-metrics.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/outbox/infrastructure/backlog-metrics.adapter.ts) · [outbox-retention.processor.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/outbox/infrastructure/outbox-retention.processor.ts)

### 23. Profile · Standardize

General settings replacement deliberately leaves one separately controlled preference alone. The entity assigns wall time internally. Session history includes every unexpired session.

**Proposed work.** Keep separate state transitions and their event semantics. Pass one clock value to the operation. Page session history and preserve locale fallback for queued emails.

**Acceptance.** A general update preserves separately managed preferences. Saving the same switch value emits no duplicate event. Validate timestamp equality and traversal while some sessions expire.

[user-settings.entity.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/profile/domain/user-settings.entity.ts) · [profile.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/profile/profile.mapper.ts) · [find-sessions.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/profile/queries/find-sessions/find-sessions.http.controller.ts)

### 24. Projects · Keep

The repository already uses scoped reads, extra-row pagination and locked archive transitions. Its page also counts records and loads linked repositories.

**Proposed work.** Keep this as a reference implementation for stable pages and scoped hydration. Add a lightweight read path when clients do not use totals or linked details. Preserve the stable identity of the unassigned project.

**Acceptance.** Count database calls for 1 and 100 projects. Queries should grow with batches. Race archive with settings and confirm the documented winning state. Compare full and compact page IDs.

[project.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/projects/database/project.repository.ts) · [project.entity.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/projects/domain/project.entity.ts)

### 25. Pull Requests · Measure

The queue uses an ordered offset page plus total, tallies and gaps in parallel. The mapper also decides stale and review-requested states. Bulk upsert already chunks at 200.

**Proposed work.** Preserve distinct filters for page totals and broader tallies. Move decisions into pure policies. Profile four concurrent queries under a realistic pool limit. Keep direct page jumps where clients require them.

**Acceptance.** Fixture two repositories with the same pull number and timestamp, multiple lanes and empty sets. Compare counts and page membership. Exercise 199, 200 and 201 upserts including conflicts.

[pull-request.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/pull-requests/database/pull-request.repository.ts) · [pull-request.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/pull-requests/pull-request.mapper.ts) · [pull-request-analytics.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/pull-requests/domain/pull-request-analytics.policy.ts)

### 26. Queue · Correct

Central queue registration is valuable. The email processor repeats recipient and formatter setup. An unknown job name reaches a warning and normal return.

**Proposed work.** Define versioned job schemas and one typed dispatcher. Choose explicit terminal disposition for an unsupported version so operations can distinguish it from a successful send. Preserve per-recipient language resolution.

**Acceptance.** Send a valid fixture for each registered job. Unknown and malformed jobs neither send mail nor appear as successful delivery. Verify producer and consumer versions across a rolling deploy.

[queue.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/queue/queue.module.ts) · [email.processor.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/queue/infrastructure/email.processor.ts) · [email-job.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/queue/email-job.mapper.ts)

### 27. Redis · Keep

A shared subscriber fans messages out synchronously. Closing it clears all channels and informs lost subscribers. A listener throwing during the direct loop could interrupt later callbacks.

**Proposed work.** Specify listener failure isolation and remove subscriptions deterministically. Keep cache and pub/sub lifecycle independent. Add a small callback boundary if the failure test confirms interference.

**Acceptance.** Two subscriptions share a channel. One listener throws, another still receives the event. Disconnect during subscribe, close twice and reopen. Verify at most one loss notification per subscription.

[redis-pub-sub.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/redis/infrastructure/redis-pub-sub.adapter.ts) · [redis-connection.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/redis/infrastructure/redis-connection.adapter.ts)

### 28. Relay · Separate

Browser attachment has viewport negotiation, history waiting, heartbeat, buffer limits and multiple timers. Runner links and preview proxy have separate lifecycles.

**Proposed work.** Extract pure transition decisions and dedicated timer cleanup while keeping a single socket owner. Preserve wire semantics and existing budgets. Treat a full buffer as a defined backpressure outcome.

**Acceptance.** Use a fake clock for missing viewport, late history, slow consumer and reconnect. Every terminal transition releases timers and listeners exactly once. Run relay e2e before any wire change.

[browser-attach.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/relay/infrastructure/browser-attach.gateway.ts) · [runner-link.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/relay/infrastructure/runner-link.gateway.ts) · [preview-proxy.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/relay/infrastructure/preview-proxy.gateway.ts)

### 29. Roles · Correct

Role paging orders by name alone. The same display name can exist in different scopes. Role assignment loads a user for existence. Ability building already memoizes work per request.

**Proposed work.** Add a unique tie breaker and page assignments where required. Use a user-owned existence reader. Keep role-set and ability memoization and the current versioned invalidation contract.

**Acceptance.** Two same-name roles cross a page boundary with no repetition. Repeated reads within one request share resolution. The next request observes an updated assignment.

[role.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/roles/database/role.repository.ts) · [ability.factory.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/roles/application/ability.factory.ts) · [assign-user-roles.command-handler.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/roles/commands/assign-user-roles/assign-user-roles.command-handler.ts)

### 30. Sessions · Separate

The event sequence is a strong paging reference. Work-session persistence spans creation, checkouts, conditional appends, cloud runs and moves. Checkout inserts run in sequence.

**Proposed work.** Keep one transaction coordinator. Separate checkout, execution and history operations by business port. Batch checkout writes only if fan-out measurements justify it. Keep lock ordering and expected-version checks explicit.

**Acceptance.** Concurrent creation with one idempotency key returns one session. A stale writer cannot append over a newer transition. A failed checkout rolls back the session and its events. Replay by sequence returns no gaps.

[work-session.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/sessions/database/work-session.repository.ts) · [work-session-event.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/sessions/database/work-session-event.repository.ts) · [session-state.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/sessions/domain/session-state.policy.ts)

### 31. Slack · Standardize

The gateway has distinct timeouts for names, reactions and main calls, several TTLs and an operation budget. Account enumeration grows with bots.

**Proposed work.** Retain method-specific outcomes and idempotent reaction handling. Reuse common request budgeting and typed logs. Page connected accounts. Keep inbound routing distinct from delivery.

**Acceptance.** A reaction already applied is settled. A slow optional display-name call does not hold up the whole workflow. Repeated provider deferrals respect the budget. Traverse all accounts.

[slack-web-api.gateway.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/slack/infrastructure/slack-web-api.gateway.ts) · [slack-inbound.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/slack/domain/slack-inbound.policy.ts) · [slack-channel-watch.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/slack/domain/slack-channel-watch.policy.ts)

### 32. Tasks · Measure

A task link query omits the known organization prefix. Plan summary materializes links that summary mapping discards. Analytics mixes local dates and fixed millisecond units.

**Proposed work.** Use the scoped composite key and a dedicated summary projection. Keep full summary semantics and one calculation policy. Distinguish calendar boundaries from elapsed work time.

**Acceptance.** Compare result sets and query plans on dense and sparse tenants. Summary issues no link read. Cover archived projects, empty milestones, unassigned tasks and a daylight-saving boundary.

[task.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/tasks/database/task.repository.ts) · [find-plan-summary.query-handler.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/tasks/queries/find-plan-summary/find-plan-summary.query-handler.ts) · [work-analytics.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/tasks/domain/work-analytics.policy.ts)

### 33. Telegram · Correct

Per-chat selection breaks ties by ID. The outer chat limit and pruneBeyond order by sentAt alone. Window calculations still examine account history even with a small output limit.

**Proposed work.** Define consistent ordering for retained messages, latest names and top chats. Use a stable secondary ID or an authoritative sequence according to the product meaning of latest. Profile before adding a summary table.

**Acceptance.** Create several chats and names at the same timestamp across the cutoff. Repeating the read and prune on identical data keeps the same messages. Count and preview describe the same chat.

[telegram-message.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/telegram/database/telegram-message.repository.ts) · [telegram-answer.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/telegram/application/telegram-answer.resolver.ts)

### 34. Throttling · Keep

The storage adapter converts milliseconds to rounded seconds while the guard owns request integration. The adapter already emits dependency failure diagnostics.

**Proposed work.** Preserve the current operational policy. Express units at the interface, centralize conversion and aggregate repetitive dependency diagnostics into bounded counters plus recovery logs.

**Acceptance.** With a fake store, cover 0, 1, 999, 1000 and 1001 ms. Verify normalized values, one degradation transition and one recovery transition.

[credential-throttler.guard.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/throttling/guards/credential-throttler.guard.ts) · [redis-throttler.adapter.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/throttling/infrastructure/redis-throttler.adapter.ts)

### 35. Users · Correct

findAndCount at line 65 sorts only by creation time. Several controllers import AbilityRequest directly from the Roles factory, creating a type dependency back into Roles.

**Proposed work.** Add descending ID immediately without changing the existing page contract. Measure optional keyset migration separately. Place the request type with the public ability contract.

**Acceptance.** Repeat the 1,000-tied-user fixture with 50-row pages. Assert exactly 1,000 distinct IDs over the full traversal and stable search results. Verify the reverse implementation import is gone.

[user.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/users/database/user.repository.ts) · [update-user.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/users/commands/update-user/update-user.http.controller.ts) · [find-user-by-id.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/users/queries/find-user-by-id/find-user-by-id.http.controller.ts)

### 36. Voice · Standardize

One speech utility includes form building, response decoding, transcript handling, synthesis and distinct network timeouts. Text and audio have separate size semantics.

**Proposed work.** Share the bounded transport primitive. Keep audio validation, transcript decoding, provider errors and polishing policy independently testable. Use one file-type catalog with the upload boundary.

**Acceptance.** Test exact byte limit and one over for text and audio, a stream ending early, empty transcript, invalid media and cancellation. The operation releases resources once.

[speech-request.util.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/voice/infrastructure/speech-request.util.ts) · [voice-polish.policy.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/voice/domain/voice-polish.policy.ts) · [transcribe-voice.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/voice/commands/transcribe-voice/transcribe-voice.http.controller.ts)

### 37. WhatsApp · Correct

botsNamed loops over distinct names. Each ownBots call resolves scope and executes a page query. The ID path already batches. Chat ranking and retention share the Telegram timestamp tie issue.

**Proposed work.** Introduce a bot-owner batch reader that returns zero, one or ambiguous per normalized name. Resolve scope once. Preserve owner filtering, quoted-message order and channel-specific routing. Stabilize chat and retention order.

**Acceptance.** Mix duplicate, ambiguous, missing and unique names. Compare decisions with the current path and assert bounded calls. Repeat tied chat and retention tests with WhatsApp-specific sequence semantics.

[whatsapp-answer.resolver.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/whatsapp/application/whatsapp-answer.resolver.ts) · [whatsapp-message.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/whatsapp/database/whatsapp-message.repository.ts) · [whatsapp-chat-route.repository.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/whatsapp/database/whatsapp-chat-route.repository.ts)

### 38. Workspace Events · Keep

The observable subscribes to user and optional workspace audiences, then announces readiness. Subscription setup is asynchronous and races with close. The module consumes ten listed feature dependencies.

**Proposed work.** Keep this as a projection of owner facts. Publish a stable frame catalog with refresh semantics. Preserve late subscription cleanup, heartbeat and maximum lifetime. Do not rely on a live frame as the only business record.

**Acceptance.** Close before subscription resolves, interrupt after ready, overlap two audiences and reconnect. Assert one cleanup per subscription and authoritative state recovery after a missed frame.

[stream-workspace-events.query-handler.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/workspace-events/queries/stream-workspace-events/stream-workspace-events.query-handler.ts) · [stream-workspace-events.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/workspace-events/queries/stream-workspace-events/stream-workspace-events.http.controller.ts) · [workspace-events.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/workspace-events/workspace-events.module.ts)

### Cross-cutting code outside the 38 modules

**Config.** [app.module.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/app.module.ts) gathers configuration sections. [hosts.config.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/config/hosts.config.ts) illustrates configuration parsing and readiness helpers. Keep one validated owner per setting. Document defaults, units and restart requirements in the root example. Build table-driven tests for omitted, empty, zero, invalid and conflicting values. Extend the environment-coverage fixture to model package removal on a long-lived checkout.

**Bootstrap and OpenAPI.** Compare [main.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/main.ts), [openapi-document.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/openapi-document.ts) and [generate-openapi.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/generate-openapi.ts) whenever the root module changes. Generating docs should not start workers, open provider connections or need live databases. Compare the configured route set and public schemas in a controlled fixture. Build generated clients from the same commit, then run representative consumers.

**Database tooling.** Keep migration creation, discovery and seed scripts in the shared tooling area and module-specific migrations with the owner. Validate a fresh install and upgrade from the previous release. Treat an applied migration as historical. Use expand, backfill, switch and contract for a new non-null cursor column. Count incomplete backfills, compare sampled rows and test a mixed-version deployment before cleanup.

## 4. Implementation protocols

### Chat summary consistency

1. Confirm a single canonical order for the history under consideration. Current message paging orders by creation time, position and ID. Check whether a position can change after summarization, including steering. If it can, freeze a stable sequence or rebuild affected summaries before using positions as persistent boundaries.
2. Build the failing fixture with messages A, B and C sharing an instant and D later. Place B at the cutoff. The tail must contain C and D once each. Repeat with equal positions and distinct IDs, and timestamps separated only by database microseconds.
3. Make the tail filter, coverage count, summary advancement predicate, domain monotonicity check and prompt history use the same order. Keep the existing optimistic version requirement. Do not equate the separate turn-start boundary with the summary boundary without testing its semantics.
4. Either join the stored cutoff message under its owner or persist immutable order fields. If the source message may disappear, define a recovery action. Prefer explicit summary invalidation and reconstruction over guessing where coverage ends. Backfill from the actual message row. Validate before turning on new reads.
5. Test two competing summarizers, an older worker completing last, a deleted cutoff and a retry. The losing write leaves the winning state untouched. Compare old and new prompt membership on non-tied data. Re-run the affected bot evals for any change to model-visible context.
6. Roll out read changes only when all writers can maintain the boundary. Keep old fields until the mixed-version window closes. On rollback retain enough information to recompute summaries. Monitor stale write rejections and count mismatches without logging content.

### Mail search completeness

The three states are complete search, suspended search with continuation and provider failure. A partial set of matches must retain its provisional status. An unmatched ID is only conclusively absent when the provider ends or an explicit product rule excludes it.

- Keep ten pages as a per-attempt work budget initially. Return a discriminated result with matched IDs, remaining IDs and the provider continuation if work remains. Stop early when every requested ID has been found even if the provider offers another page.
- Persist progress keyed by connection, query version and history range or hold the existing checkpoint until a retryable unit completes. A bounded suspension must eventually advance to page 11. Replaying only pages 1–10 forever fails acceptance.
- Handle expired continuations by controlled restart and deduplication. Reevaluate the query if the filter changes. Establish a retry ceiling and visible terminal status so an exceptional backlog cannot block all mail indefinitely.
- Exercise matching labels on the first, tenth and eleventh pages, no results, duplicate IDs, completion exactly at the budget, interrupted page fetch and expired continuation. Test both callers. Include concurrent filters where only one suspends.
- Track pages per poll, outstanding IDs, checkpoint age and incomplete attempts. Before enabling broadly, show that duplicate mail does not trigger a second automation. A rollback must retain unresolved work or enqueue an explicit reconciliation.

### Paging and write acceptance matrix

| Fixture | Required result |
| --- | --- |
| Zero rows, exactly N, N + 1 and multiple full pages | Correct empty state and terminal cursor. No phantom final page. |
| Equal dates, names or ranks at both page boundaries | Full traversal has exact set equality and no overlap. Repeating it on fixed data is deterministic. |
| New insert or deleted cursor between requests | Matches documented consistency and cursor-expiry behavior. A missing cursor never silently restarts from the beginning. |
| Filter changes, empty ID list or no matching workspace records | Reset or reject mismatched continuation consistently. An empty set stays empty. |
| Aggregate total and filtered rows from concurrent reads | Snapshot semantics documented and tested. A UI requiring exact equality obtains a consistent read. |
| Contended insert with duplicate business keys | One material change per key, events refer to the correct rows and caller order is preserved where promised. |
| Failure during chunk, after commit or during acknowledgement | Atomic rollback or safe resume according to the declared transaction boundary. |
| Full cleanup batch with a persistent failure in row one | Advance using inspected rows or a stable cursor, retain the failed row for retry, cap attempts and reach the next batch. |
| Large workspace, shallow and deep page | Record plan, buffers, pool pressure and payload size. A new index needs a measured benefit and rollback plan. |

## 5. Delivery plan

Each row is a workstream that can be split into small reviews. The sequence expresses dependencies. No workstream authorizes a code change today.

| Wave | Deliverable | Exit gate and rollback |
| --- | --- | --- |
| A · Reproducibility | Normal clean build baseline, source-alias comparison, environment discovery fixture and exception inventory | Verify checker and unit counts from a fresh workspace. Remove temporary aliases. Keep tooling changes separate. |
| B · Behavior | Separate fixes for chat summary, mail continuation, user/flag/role ties and attachment progress | Failing reproductions first. Verify both old and new state where data changes. Keep additive fields for rollback. |
| C · Query efficiency | Scoped task link query, narrow plan summary, chat cursor plan, inbound event batching and WhatsApp name lookup | Compare equivalent results, statements and plans per change. Revert one query independently if contention increases. |
| D · Public list completeness | Classify all 22 endpoints, migrate one consumer group at a time | Introduce additive paging or a versioned endpoint. Keep old clients working until usage and tests permit removal. |
| E · Conventions | Approved directory examples, checker fixtures, scaffolds, type and style rules, mock builders and catalog-backed errors | Existing working slices still compile. Negative fixtures fail for the intended reason. Avoid mass automatic rewrites. |
| F · Responsibility splits | Hosts and Pull Requests first, Automations next, then Chat and Sessions. Remove mapper and response exceptions as owners move. | Compare API payloads and transaction effects. A move-only review has no behavior delta. Revert by owner. |
| G · Shared foundations | Zod migration, schema composition, time, exact arithmetic, transport, files, logging and scheduler registration in separate increments | One stable consumer and a second independent use for each shared abstraction. Wire changes require generated client and consumer tests. |
| H · Bots portability | Extract one vertical tool path and a deterministic runtime, then add tools capability by capability | Same scenario runs in the API and a standalone host. Preserve event order, resource cleanup and eval outcomes. Keep the old adapter until parity. |
| I · Documentation and removal | Update architectural references, publish examples, remove temporary compatibility paths and reconcile the exception ledger | Every documented command works from a fresh checkout. Every retired entry has a replacement test. |

**First implementation review.** Start with the chat tie fixture as an isolated regression, then make the smallest consistent fix across summary guards and reads. In parallel planning, specify the Mail checkpoint state machine. Users ordering is an independent low-complexity change. Defer the service split, universal repository abstractions, blanket index removals and wholesale DTO replacement.

### Required review packet for each change

- Name the concrete input, owner, invariant and affected consumers. Link the failing test or before/after plan.
- State the compatibility impact for JSON, database rows, jobs, events, prompts and generated clients. Include only relevant surfaces.
- Attach the focused tests and relevant integration result. Run architecture, structure and duplication checks for moves. Use the existing local CI plan for final verification. Record the tested commit, environment and excluded checks.
- Define rollback before destructive cleanup. A schema expansion remains readable by a previous binary. A queue event version remains consumable during a mixed deployment. A changed public list retains a supported migration path.
- Update the owner README, applicable agent instructions, examples and architecture rule in the same increment. If the product decision changes, update the owning design note, decision log and generated brief per repository policy.

### Documentation after the refactor

Produce a navigable map of feature owners, allowed dependencies and published contracts. Include one example each for a synchronous owner read, transactional command, durable event, live notification, bounded provider scan and portable tool. Document the complete lifecycle of a bot turn from admission through claim, context assembly, model execution, tools, delivery, replay and cleanup. For every asynchronous step name the idempotency key, timeout, retry owner, metric and manual recovery path.

Generate the module graph, API schema, error catalog, queue inventory and exception list from their owners. Handwrite the rationale, tradeoffs, state diagrams and troubleshooting steps. Include decision records for package boundaries, timestamp precision, amount encoding, cursor migration and the worker deployment threshold. Give a new contributor one end-to-end example and a fixture proving the scaffold conforms. A diagram that cannot be regenerated should name its maintainer and update trigger.

## Appendix A · Measured inventory

Source counts include TypeScript under each directory except migrations, test directories, specs and generated files ending in .gen.ts. Mapper and repository counts use filename suffixes. Edges count explicit outgoing entries in the module graph. Exceptions count rule violations, so one file can contribute twice. Tests count passing assertions by Vitest file location in the clean run. Counts do not measure branch coverage.

| Area | Source files | Mappers | Repositories | Edges | Exceptions | Unit tests |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| __tests__ | 0 | 0 | 0 | 0 | 0 | 97 |
| admin | 57 | 1 | 0 | 0 | 1 | 45 |
| analytics | 54 | 2 | 0 | 6 | 0 | 73 |
| api-tokens | 40 | 1 | 2 | 3 | 1 | 68 |
| artifacts | 31 | 1 | 1 | 1 | 0 | 29 |
| auth | 86 | 1 | 2 | 2 | 0 | 348 |
| authz | 30 | 1 | 1 | 5 | 0 | 11 |
| automations | 161 | 2 | 4 | 10 | 2 | 127 |
| bots | 250 | 10 | 8 | 2 | 1 | 306 |
| bots-chat | 590 | 35 | 22 | 22 | 9 | 1932 |
| calendar | 62 | 2 | 2 | 0 | 1 | 29 |
| capabilities | 1 | 0 | 0 | 0 | 0 | 14 |
| cloud-agents | 39 | 1 | 1 | 0 | 1 | 17 |
| config | 35 | 0 | 0 | 0 | 0 | 56 |
| database | 3 | 0 | 0 | 0 | 0 | 14 |
| feature-flags | 69 | 2 | 3 | 0 | 1 | 43 |
| github | 140 | 2 | 3 | 1 | 6 | 271 |
| health | 14 | 0 | 0 | 1 | 0 | 76 |
| hosts | 120 | 2 | 3 | 7 | 4 | 205 |
| inbound-events | 20 | 1 | 1 | 1 | 0 | 6 |
| inbox | 61 | 2 | 2 | 1 | 1 | 72 |
| links | 29 | 1 | 0 | 5 | 0 | 135 |
| mail | 110 | 4 | 3 | 3 | 0 | 108 |
| organizations | 156 | 2 | 6 | 2 | 5 | 127 |
| outbox | 4 | 0 | 0 | 1 | 0 | 14 |
| profile | 67 | 2 | 2 | 1 | 1 | 93 |
| projects | 45 | 1 | 1 | 4 | 0 | 62 |
| pull-requests | 85 | 4 | 4 | 4 | 1 | 120 |
| queue | 8 | 2 | 0 | 1 | 0 | 51 |
| redis | 6 | 0 | 0 | 0 | 0 | 15 |
| relay | 31 | 0 | 0 | 10 | 0 | 147 |
| roles | 54 | 1 | 3 | 1 | 1 | 103 |
| sessions | 401 | 16 | 14 | 12 | 0 | 614 |
| slack | 61 | 1 | 1 | 4 | 1 | 72 |
| tasks | 128 | 6 | 5 | 2 | 0 | 51 |
| telegram | 58 | 2 | 2 | 3 | 1 | 41 |
| throttling | 5 | 0 | 0 | 1 | 0 | 17 |
| users | 44 | 1 | 1 | 1 | 0 | 40 |
| voice | 66 | 2 | 1 | 3 | 0 | 76 |
| whatsapp | 123 | 4 | 5 | 4 | 0 | 90 |
| workspace-events | 19 | 0 | 0 | 10 | 0 | 29 |
| **Total** | 3363 | 115 | 103 | 134 | 38 | 5844 |

## Appendix B · Exception closure register

Derived from the current structure checker. The descriptions summarize the existing rationale. Confirm the current consumer and provider behavior before changing any contract. Every row below must eventually disappear from the checker or be replaced by an explicit, tested contract.

### List completeness (22)

| Owner | File | Reason and proposed resolution |
| --- | --- | --- |
| bots-chat | [find-workspace-bot-approvals.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-workspace-bot-approvals/find-workspace-bot-approvals.http.controller.ts) | Page historical statuses beyond WORKSPACE_BOT_APPROVALS_MAX and bound the pending view as bots grow. |
| bots-chat | [find-workspace-bot-notices.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-workspace-bot-notices/find-workspace-bot-notices.http.controller.ts) | One notice per bot still grows with the number of bots. |
| inbox | [find-inbox-marks.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/inbox/queries/find-inbox-marks/find-inbox-marks.http.controller.ts) | The newest 1,000 marks omit older keys. Fetch visible keys directly or expose history. |
| admin | [list-user-sessions.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/admin/queries/list-user-sessions/list-user-sessions.http.controller.ts) | Session expiry alone places no fixed bound on sign-in volume. |
| api-tokens | [find-api-tokens.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/api-tokens/queries/find-api-tokens/find-api-tokens.http.controller.ts) | The active limit is 50. Provide access beyond the newest 50 inactive entries. |
| bots | [find-bot-memory.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots/queries/find-bot-memory/find-bot-memory.http.controller.ts) | The 500-fact bot limit excludes additional person facts from other owned bots. |
| calendar | [find-calendar-events.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/calendar/queries/find-calendar-events/find-calendar-events.http.controller.ts) | A maximum window of 62 days still permits high event density. |
| cloud-agents | [find-cloud-agent-repositories.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/cloud-agents/queries/find-cloud-agent-repositories/find-cloud-agent-repositories.http.controller.ts) | Confirm the provider limit and signal partial results while browsing repositories. |
| feature-flags | [find-flag-segments.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/feature-flags/queries/find-flag-segments/find-flag-segments.http.controller.ts) | Operator-created segments have no enforced ceiling. |
| github | [find-github-token-reads.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/queries/find-github-token-reads/find-github-token-reads.http.controller.ts) | The combined repository view can grow with the number of connected tokens. |
| github | [find-github-tokens.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/queries/find-github-tokens/find-github-tokens.http.controller.ts) | The token collection lacks a write-time maximum. |
| github | [find-installations.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/queries/find-installations/find-installations.http.controller.ts) | Installation count per workspace can grow independently. |
| hosts | [find-hosts.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/queries/find-hosts/find-hosts.http.controller.ts) | Include both paired and unpaired hosts in the paging contract. |
| hosts | [find-pairing-tokens.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/queries/find-pairing-tokens/find-pairing-tokens.http.controller.ts) | Spent, expired and revoked history outlives the active cap. |
| organizations | [list-my-invitations.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/queries/list-my-invitations/list-my-invitations.http.controller.ts) | Invitations span an unconstrained set of organizations. |
| organizations | [list-my-workspaces.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/queries/list-my-workspaces/list-my-workspaces.http.controller.ts) | Teams accumulate across all memberships. |
| organizations | [list-organization-invitations.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/queries/list-organization-invitations/list-organization-invitations.http.controller.ts) | Confirm upstream defaults before claiming any enforced invitation bound. |
| organizations | [list-organizations.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/queries/list-organizations/list-organizations.http.controller.ts) | Organization creation has no configured collection maximum. |
| organizations | [list-workspaces.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/organizations/queries/list-workspaces/list-workspaces.http.controller.ts) | Teams have no configured maximum per organization. |
| profile | [find-sessions.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/profile/queries/find-sessions/find-sessions.http.controller.ts) | Session expiry does not bound concurrent sign-ins. |
| roles | [find-user-roles.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/roles/queries/find-user-roles/find-user-roles.http.controller.ts) | Custom roles and assignments can both grow. |
| slack | [find-slack-accounts.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/slack/queries/find-slack-accounts/find-slack-accounts.http.controller.ts) | One account per bot still permits growth with bot count. |

### Oversized mapper (7)

| Owner | File | Reason and proposed resolution |
| --- | --- | --- |
| pull-requests | [pull-request.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/pull-requests/pull-request.mapper.ts) | Move staleness and review-request decisions into the pull request policy. |
| hosts | [host.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/host.mapper.ts) | Separate inventory, presence and network mapping from cursor encoding and capability decisions. |
| automations | [automation.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/automation.mapper.ts) | Have Hosts project raised facts into timeline entries outside the mapper. |
| bots-chat | [bot-github-tool.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/bot-github-tool.mapper.ts) | Let domain policies own trigger subjects and workspace limits. |
| bots-chat | [bot-message.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/bot-message.mapper.ts) | Give GitHub tool rendering and output budgets a dedicated renderer. |
| automations | [automation-run.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/automation-run.mapper.ts) | Decode persisted message variants with typed readers at the persistence boundary. |
| bots-chat | [bot-session-tool.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/bot-session-tool.mapper.ts) | Move launch planning and cause selection to their business owners. |

### Mapper reads domain events (1)

| Owner | File | Reason and proposed resolution |
| --- | --- | --- |
| hosts | [host.mapper.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/hosts/host.mapper.ts) | Separate session planning policy from text rendering. |

### Response outside mapper (8)

| Owner | File | Reason and proposed resolution |
| --- | --- | --- |
| bots-chat | [find-bot-goal.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-bot-goal/find-bot-goal.http.controller.ts) | Return the goal envelope through the response mapper. |
| bots-chat | [find-bot-loop.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-bot-loop/find-bot-loop.http.controller.ts) | Return the loop envelope through the response mapper. |
| bots-chat | [find-bot-suggestion.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-bot-suggestion/find-bot-suggestion.http.controller.ts) | Return the suggestion envelope through the response mapper. |
| bots-chat | [find-pending-bot-question.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/bots-chat/queries/find-pending-bot-question/find-pending-bot-question.http.controller.ts) | Return the pending question envelope through the response mapper. |
| github | [add-github-token.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/commands/add-github-token/add-github-token.http.controller.ts) | Replace the token read assertion with a shared typed response projection. |
| github | [check-github-token.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/commands/check-github-token/check-github-token.http.controller.ts) | Use the same typed token projection after check. |
| github | [rename-github-token.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/github/commands/rename-github-token/rename-github-token.http.controller.ts) | Use the same typed token projection after rename. |
| telegram | [open-telegram-owner-link.http.controller.ts](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/telegram/commands/open-telegram-owner-link/open-telegram-owner-link.http.controller.ts) | Build the owner-link response at the Telegram response boundary. |

## Appendix C · Source of truth

Start with [the module graph](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/module-graph.json), [structure checker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/check-api-structure.mjs), [architecture checks](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/.dependency-cruiser.cjs), [unit configuration](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/vitest.config.ts), [environment scan](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/__tests__/environment-coverage.spec.ts), [CI plan](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/ci/plan.mjs) and [eval instructions](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/evals/README.md). Consult the original local feedback for motivation. Current code, reproducible tests and public contracts take precedence over a historical example.

This specification leaves the application unchanged. The first implementation milestone is complete only after the relevant failure is pinned by a test, the change passes its owner checks and the regression can no longer be reproduced.
