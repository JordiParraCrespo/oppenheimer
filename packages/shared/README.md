# @oppenheimer/shared

Framework-agnostic contracts shared between the API, the frontend package, and
the generated API client. This is the single source of truth for DTO shapes,
domain types, authorization rules, and constants — define them here once instead
of duplicating them per app.

## What's inside

| Export path                          | Contents                                                                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `@oppenheimer/shared`                | Re-exports `schemas`, `types`, `constants`, `permissions`, `scopes` and `text` — **not** `agents` or `protocol` (see below)                             |
| `@oppenheimer/shared/schemas`        | Zod schemas — the source of truth for request/response DTOs — plus the shared primitives every schema is built from                             |
| `@oppenheimer/shared/schemas/*`      | One narrow subpath per `src/schemas/<x>.schema.ts` (`auth`, `admin`, `profile`, `organization`, `role`, `host`, `project`, `session`, …)        |
| `@oppenheimer/shared/types`          | `Role`, `PaginatedResponse<T>`, the deployment/client capability catalogs and the RFC 7807 problem-details helpers                               |
| `@oppenheimer/shared/constants`      | `PAGINATION`, the password lengths, `ROLES`, `SYSTEM_ROLES`, `MEMBERSHIP_ROLES`, `ORGANIZATION_ROLES`, `QUEUE_NAMES`                            |
| `@oppenheimer/shared/permissions`    | CASL helpers — `defineAbilitiesFromPermissions` (DB-driven, source of truth), `SYSTEM_ROLE_PERMISSIONS`, `ENDPOINT_POLICIES` |
| `@oppenheimer/shared/scopes`         | The credential scope catalog: `SCOPE_RESOURCES`, `PERMISSION_GROUPS`, `SCOPES`, and the helpers that expand, sort, compare and grant them, and read a stored grant (`knownScopes`)       |
| `@oppenheimer/shared/agents`         | The closed coding-agent catalog: `CODING_AGENT_IDS`, `CODING_AGENTS`, `isCodingAgentId`                                                         |
| `@oppenheimer/shared/protocol`       | The runner link's wire vocabulary as Zod: `protocolMessageSchema`, the per-message schemas, the hint sets, and `PROTOCOL_VERSION`               |
| `@oppenheimer/shared/feature-flags`  | The flag catalog, the evaluator and the targeting schemas; `…/feature-flags/catalog` is the catalog alone, with no Zod                            |
| `@oppenheimer/shared/automations`    | The automation trigger catalog and schedule arithmetic                                                                                          |
| `@oppenheimer/shared/time`           | `Time`, `Duration` and `Clock` with no dependency, for clients and domain code; backend-core re-exports the same classes. Also arithmetic on calendar days (`calendarDayIn` a zone, `addCalendarDays`, `calendarDaysBetween`, `calendarDaysCovered` with both ends counted, `lastCalendarDaysOf`, `mondayOf`), of which only the first takes a time zone |
| `@oppenheimer/shared/json`           | Reading JSON from outside: `recordOf`, `listOf`, `textOf`, `parsedRecordOf` and `oneOf`, each answering its empty value for another shape       |
| `@oppenheimer/shared/tokens`         | `TokenCounts` and `freshInputTokens`: what a model read and wrote, with no price table behind it                                                |

`agents`, `protocol`, `feature-flags` and `automations` are reachable **only**
through their subpaths.

The export map is patterns, not a list: `./schemas/<x>` is
`src/schemas/<x>.schema.ts`, `./<dir>` is `src/<dir>/index.ts`, and
`./feature-flags/catalog` is the one file-level subpath. Each resolves to
CommonJS for `require` and to the ESM build in `dist/esm/` for `import`, and
the package declares its side effects (the one protocol module that
registers JSON-Schema ids when it loads), so a bundler drops whatever a web import does not use — from
a subpath or from the root.

## Usage

```ts
import { loginSchema } from "@oppenheimer/shared/schemas";
import type { PaginatedResponse } from "@oppenheimer/shared/types";
import { defineAbilitiesFromPermissions } from "@oppenheimer/shared/permissions";
import { PAGINATION } from "@oppenheimer/shared/constants";
```

## Conventions

- Zod schemas are the single source of truth for DTOs; the API derives its
  validation from them and the typed API client is generated to match.
- Authorization is database-backed dynamic RBAC. `defineAbilitiesFromPermissions`
  builds a CASL ability from a role's stored permissions and is shared by both
  backend and frontend. See `.agents/rules/rbac-roles.md`.
- `ENDPOINT_POLICIES` declares what each guarded endpoint demands, keyed by the
  path the API mounts it at. A client that hides a destination behind
  permissions reads its rules from here rather than restating them.
- A client's own route paths are **not** shared — they stay in the app that
  mounts them, and a gated nav row names the endpoint it reads. That is what
  lets `apps/api` check its controllers against the catalog without depending
  on a frontend package.

## Scripts

```bash
pnpm build            # tsc -> dist (CJS + .d.ts) and dist/esm (ESM), then a Node ESM load check; writes only dist/
pnpm generate         # build, then write the committed protocol schema, samples and runner Go files
pnpm check:generated  # name each of those that is missing or stale against the last build; writes nothing
pnpm dev              # both tsc builds in watch mode
pnpm lint             # biome check src/
```

`protocol-schema/protocol.schema.json` is **generated and committed**, by
`generate` and never by `build`: Turborepo restores only `dist/` from its cache,
so a cached build would leave it stale. It is what the Go structs for the runner
are generated from, so a wire change shows up as a reviewable diff in it, and the
spec in `src/protocol/__tests__/` fails if the committed file has drifted from
the schemas.

`protocol-schema/released.schema.json` is the same artifact frozen at the last
runner release. `released-protocol.spec.ts` fails on any change that would break
a runner built against it (a field removed or newly required, an enum value
dropped, a bound tightened, …; `src/protocol/compatibility.ts` has the full
list) unless `PROTOCOL_VERSION` was bumped for it. Refresh it when a runner
release is cut, and only then:

```bash
pnpm --filter @oppenheimer/shared protocol:release   # generate, then copy protocol.schema.json to released.schema.json
```

## Consumed by

Every app but the docs site, `packages/auth`, `packages/http-client`,
`packages/backend/core`, `packages/backend/authz`, and the
`packages/frontend` packages (`core`, `consumer`, `web`, `mobile`).
