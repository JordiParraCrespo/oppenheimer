# Oppenheimer refactor plan

The first audit covered 38 API modules and 11 backend packages at main revision 04cacce07. Treat the current source, tests and open PRs as the authority for new assignments. Each wave below describes an outcome. The executable queue in work.json contains the bounded changes ready for delegation. Later waves require decomposition after earlier results are known. Each PR needs a narrow owner, a baseline, acceptance evidence and a rollback path.

All campaign branches start from `origin/api-arch-refactor` and all campaign PRs target `api-arch-refactor`, including this skill. Keep integration into `main` for a separate, explicitly approved release.

## Baseline and priority

Record the origin/api-arch-refactor SHA, Node and pnpm versions and dependency status. Run API structure and architecture checks, duplication checks and owner tests. The original scan found 134 explicitly listed API edges, 115 mapper files and 103 repository files. Its 38 checker exceptions comprised 22 list routes, seven mapper size violations, a mapper consuming events and eight responses built outside mappers. Use the checker ledger for file-level ownership. Count a resolved exception only when its replacement contract is exercised. Keep thresholds fixed.

The original 5,844 API unit tests passed using temporary source aliases. Engine and Agents required workspace dependency links in temporary copies. Reestablish a normal install and build baseline before claiming whole-repository parity. A stale backend/queue output directory interfered with environment discovery. Test actual workspace membership and distinguish an orphan directory from a declared package missing its source.

## Execution sequence

| Wave | Scope and dependencies | Exit evidence |
| --- | --- | --- |
| 0 | Measure the baseline and inventory existing work. Recheck open PRs including Roles #1210 and Bots #1385. | Commit, installed versions, working checks and explicit exceptions recorded in each review. |
| 1 | Dispatch REF-001 through REF-003 independently. Stable Users pages, Chat summary boundaries, Task link lookup. | Fixed-data traversal, tied history and equivalent SQL results with plans. |
| 2 | Continue through the remaining queue by capacity. Keep each correction separate. | One failing test or measured baseline per defect. Preserve API and storage compatibility. |
| 3 | Update the architecture guide, module scaffold and structure fixtures together. Enable reviewed rules against recorded debt. | Passing and failing fixtures for each rule. A new violation fails and a paid-off exception is removed. |
| 4 | Create typed builders, clock and provider fakes. Introduce testing subpath exports. | Offline unit imports, no open handles or cross-test state. Application imports of test helpers fail the architecture check. |
| 5 | Introduce time, decimal arithmetic and currency-aware money after agreeing on units. | Round-trip exact amounts, fractional precision, DST, leap day, zero denominator and boundary tests. |
| 6 | Separate the domain kernel, persistence, HTTP and observability. Depends on wave 3. | Importing Entity loads no ORM. Existing transaction, outbox and version tests pass. Public exports migrate incrementally. |
| 7 | Characterize Zod 3 inputs, then migrate to Zod 4 and composed contracts. Depends on consumer inventory. | Compare parse outcomes, omitted and null fields, errors, generated OpenAPI and compiled clients. |
| 8 | Introduce named errors, typed logging, event ownership and scheduler definitions. | Catalog coverage, stable problem payloads, duplicate delivery tests and bounded metric labels. |
| 9 | Standardize cache, transport, storage and integrations after waves 4–5. | Provider parity, explicit duration units, bounded response reads, cancellation and retry tests. |
| 10 | Finish query audits and list contracts per owner. Public changes depend on wave 7. | Same data, stable order, complete traversal, benchmark evidence and migrated consumers. |
| 11 | Apply module boundaries in small vertical slices after waves 3, 6 and 8. | Stable behavior and fewer ledger entries. Separate moves from semantic changes. |
| 12 | Extract the Bots SDK only after the Engine, Agents and LLM contracts are characterized. | One scenario runs in Nest and an independent in-memory consumer with identical events, tool outcomes and evals. |
| 13 | Audit shared, auth, env, HTTP client, frontend packages, design systems, web, Go, runner, mobile, extension, CLI, MCP, scripts and CI. Read existing feedback where available. | Evaluation first for each unreviewed surface. Publish additional assignments only after checking owner conventions and user-visible impact. |
| 14 | Remove dead code, retire compatibility paths, rerun duplication checks and produce the contributor guide. | Fresh-checkout reproduction, updated owner instructions, generated diagrams and catalogs, before/after scorecard and unresolved risks. |

## Decisions to preserve

- Keep the modular monolith. Commands express writes. Synchronous owner queries return required facts. Events announce committed changes. Stage reliable delivery in the write transaction. Live frames need a resync path. A type cycle in the module list is insufficient evidence of runtime recursion.
- Group nested directories by business responsibility. Create a Nest submodule for private providers or a separate lifecycle. Repositories implement business ports. Split turn execution, queue and history while preserving one transaction coordinator. Separate persistence and response mapping. Extract policy decisions, display renderers, pagination codecs and provider decoding from mappers.
- Keep shared primitives stable. Proposed API contracts depend on primitives. Migrate consumers before moving existing shared schemas. Derive types from runtime catalogs and schemas. Narrow unknown values once. Keep useful pure utilities. Prefer readable branching and comments that explain invariants. Enforce objective rules through Biome and architecture fixtures.
- Sample a clock once per operation. clock.now().subtract(Duration.days(30)), on the injected Clock, describes elapsed time. Model calendar dates and zones separately. Evaluate Temporal behind the interface. Preserve database timestamp precision. Exact wire amounts use validated strings after consumer migration. Use BigNumber.js for decimal operations with explicit scale and rounding. Bound ordinary numeric counts to safe integers.
- Generate named exception classes from existing catalogs. Use Option for ordinary absence and typed outcomes for expected alternatives. Preserve unexpected errors as traceable failures. Distinguish domain events, SDK events, logs and stream frames. Keep one terminal report per failure, stable event names and bounded labels. Reuse central queue registration with module-owned schedules.
- Keep caching separate from atomic primitives and counters. Use typed module-owned key definitions, schemas and explicit TTLs. Preserve single-flight and application-owned connections. Define behavior for old loads that finish after refresh on multiple replicas. Consolidate common MIME handling, storage absence and transfer limits.
- Keep Engine as the portable turn kernel. Agents supplies SDK and host adapters. LLM supplies completion capabilities. Expose one-message completion separately from multi-message sampling where supported. Separate typed tool declarations, execution, policy and rendering. Keep persistence and provider accounts host-owned. A standalone CLI and SQLite are future consumers. A separate worker needs operational evidence.

## Module closure checklist

| Owners | What to verify before closing |
| --- | --- |
| Admin, Auth, AuthZ, Roles, Users, Organizations, API Tokens, Profile | Accurate upstream failure mapping, lazy producer lifecycle, typed owner reads, catalog consistency, unique history order, account shape validation and independent events. |
| Analytics, Calendar, Feature Flags, Projects, Pull Requests, Tasks | Exact ratios, clipped all-day expansion, stable history, lightweight projections, deliberate counts, concurrent pool cost and consistent totals. |
| Artifacts, Hosts, Links, Relay, Sessions | File ownership and lengths, timeline mapping, delivery vs completion, timeout cleanup, sequence replay, checkout rollback and idempotent concurrent creation. |
| Automations, Inbound Events, Outbox, Queue, Redis, Throttling | Claim ordering, bounded insert batches, notifications only for new keys, relay replay, unsupported job disposition, subscriber isolation and time units. |
| Bots, Bots Chat, Cloud Agents, Voice | Concurrent moves and revision conflicts, summary membership, bounded attachment cleanup, provider pagination, file limits, cancellation and standalone runtime parity. |
| GitHub, Mail, Slack, Telegram, WhatsApp, Inbox | Explicit partial results, checkpoint recovery, provider budgets, stable winner selection, ambiguity-preserving batch lookup and older visible marks. |
| Capabilities, Health, Workspace Events | Optional service combinations, readiness within deadlines, clean late unsubscribe and reconnect recovery. |
| Email, Error Reporting, i18n, Storage | Render once before transport, preserve provider-specific quota waits, report final failures once, exact currency formatting and common deletion semantics. |

## Evidence and escalation

For SQL compare identical results before timing warm and cold plans, buffers, loops and query counts. Evaluate inserts with replay, contention and a failed middle chunk. Keep existing indexes until representative read and write plans justify changes. The historical PostgreSQL 16 run covered 163 migrations and 121 tables. Treat the measurements as fixtures, never production service targets.

Publish each PR with its base, scope, verified head, test results, CI report, known gaps and rollback. Revert isolated logic changes by PR. Use expand, backfill, switch and contract for persistent formats. Stop for contract changes, data deletion, new deployment boundaries or incompatible consumer requirements. Preserve all working branches until review. Never raise a quality budget to finish a campaign.

## Parallel architecture pilots

REF-016 through REF-029 can run alongside REF-015. Each starts from the same integration branch and must work without another pilot landing. These are isolated trials within waves 3–9. The sequence above still governs adoption across modules.

| Assignments | Independent work | Wait before wider adoption |
| --- | --- | --- |
| 016–018 | API import checks, backend dependency checks and scaffold examples | Compare fixtures with current source and the architecture guide before extending rules. |
| 019–020 | Authorization testing entrypoint and Projects test doubles | Verify built consumers and isolated fixtures before moving callers. |
| 021–022 | Elapsed time in core and exact arithmetic in a private math package | Confirm units, currency scales and rounding before replacing call sites. Only 022 may update the root lockfile for its package. |
| 023–024 | DDD entrypoints and Tasks list query construction | Prove clean domain imports and equivalent scoped SQL before migrating other owners. |
| 025–027 | Admin errors, Automations logs and Voice transport | Compare wire responses, log fields and provider behavior before generalizing. |
| 028–029 | Hosts cursor codec and pull request reviewer decisions | Recheck mapper sizes and remove resolved exceptions separately after integration. |

Keep package consumers on existing exports during these trials. If a pilot would need another owner's files or a simultaneous checker exception change, report the dependency and hold that change for coordination. Recheck the combined branch before scheduling migrations.

## First consumers of the merged primitives

REF-030 through REF-033 apply elapsed days separately in Automations, Outbox, Telegram and WhatsApp. Each depends on REF-021. Preserve exact instants, including across daylight saving transitions. Keep one cutoff across purge batches. Leave calendar arithmetic alone.

REF-034 checks that the time implementation can use the domain entrypoint from REF-023 without changing the existing core API. The four consumers depend only on the already merged time API. REF-035 and REF-036 use the testing export and typed doubles from REF-019 and REF-020 in Hosts and Sessions. Keep root exports until all consumers have migrated.

Each owner can revert its own PR independently. Check the combined branch before widening adoption. Keep decimal consumers deferred until REF-022 passes CI and merges.

## Consumer and mapper wave

REF-037 through REF-050 build on the first 36 merged assignments. Each brief includes shared execution constraints from brief.md. The queue names the actual prerequisite for each task. All fourteen can run from the same integration revision.

| Assignments | Scope | Integration check |
| --- | --- | --- |
| 037–038 | Tool failure rates and Money minor units | Only 037 may add the API math dependency and regenerate the lockfile. It uses existing SafeMath exports. Compare response rounding, ordering and currency round trips before migrating other amounts. |
| 039–041 | Automation causes, review timing and host tool detection | Retain DTOs in mappers. Compare legacy inputs and results. Recount checker exceptions centrally after integration. |
| 042–045 | Bots, two separate Bots Chat suites and Sessions | Inspect remaining port casts and duplication. Hold off on shared test infrastructure until the owner fixtures demonstrate a common need. |
| 046–047 | Users and Calendar domain imports | Verify runtime identity and dependency direction before moving other consumers. |
| 048 | Project schema composition | Compare parse outcomes, inferred types and generated contracts on the installed version before a Zod upgrade. |
| 049–050 | Project errors and Mail warnings | Compare public problems, event counts and field sets. Preserve the existing catalogs and logging sinks. |

Revert individual PRs independently. Keep the API math dependency while any consumer still imports it. No assignment authorizes a release to main.

## Coordinated owner migrations

Start from the 50 merged assignments. Use the current integration branch for each dispatch. This batch groups changes by outcome and reserves all shared paths. Every owner reports affected behavior, evidence, before and after counts when relevant, and a rollback path.

| Assignments | Outcome | Gate |
| --- | --- | --- |
| 051 | Finish domain import separation across the API | Check the actual module graph and constructor identity before extending the rule. |
| 052–053 | Session and bot test fixtures | Compare unsafe casts, duplication and negative calls with the baseline. |
| 054 | Portable turn contracts | Demonstrate provider, stream and cancellation behavior offline before SDK work. |
| 055–056 | Errors and delivery logs across related owners | Keep stable problem payloads, log fields and retry behavior. |
| 057 | Inventory the 22 unbounded list exceptions | Verify actual legacy consumers and characterize representative reads before migration. |
| 058–061 | Mapper and response construction cleanup | Serialize changes to the checker ledger. Remove resolved rows and keep real debt visible. |
| 062 | Compatible paging across related consumers | Protect legacy clients, scope, ties and older records. Breaking changes require an explicit decision. |
| 063 | Reusable SDK with a Nest adapter | Compare standalone and hosted traces using the contract suite. No release or deployment. |
| 064 | Combined verification and contributor guide | Wait for both final integrations. Publish measured remaining work, never a claim based on session counts. |

A conflict on an additional path defers dispatch even when the dependency list is satisfied. Review each change independently and recheck the combined result. Revert consumers before shared interfaces. Keep the existing transport and storage contracts available throughout rollback.
