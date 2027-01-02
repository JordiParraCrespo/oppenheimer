# @oppenheimer/shared — Agent Instructions

Cross-cutting contracts shared between backend and frontend: Zod schemas,
types, constants, and CASL permission helpers.

> Read the root [`CLAUDE.md`](../../CLAUDE.md). The RBAC rules in
> [`.agents/rules/rbac-roles.md`](../../.agents/rules/rbac-roles.md) also scope
> this package.

## Layout

```
src/
├── schemas/       # Zod schemas — single source of truth for DTOs
├── types/         # shared TS types
├── constants/     # shared constants
├── permissions/   # CASL ability helpers + the endpoint policy catalog
├── scopes/        # the credential scope catalog
├── agents/        # the closed coding-agent catalog
├── protocol/      # the runner link's wire vocabulary, as Zod
├── feature-flags/ # the flag catalog, the evaluator, targeting schemas
├── time/          # Time, Duration, Clock: elapsed time, no dependency; backend-core re-exports them
├── urls/          # `isSameOriginPath`: the one open-redirect rule the console and the API share
├── pricing/       # the model price table, `costOf` and `CostTally`: how a dollar figure is made from tokens
├── decimal/       # exact sums, quotients and rounding of numbers, over `@oppenheimer/math`; off the root barrel
├── automations/   # the trigger catalog, and when a schedule or a cron expression next fires
├── sessions/      # driving a session from a client, with no schema: the keys that answer its agent, a launch's body, when a wait is over
├── plan/          # where a project stands, from its tasks and milestones, and which tasks To do lists on a day
├── workspace-events/ # what `GET /v1/events` says has changed, one type per change
├── bots/          # `linesInPlace`: the order of a bot's memory after a save, for the API that stores it and the console that shows it
├── text/          # a channel's messages: late, unanswered or asking to stop, and a long reply cut into several; `oneLine`, `capitalised`, `escapeRegExp`, `lastFourOf`, `fillSlots` for a prompt's `{{name}}`, reading markup from outside in linear time (`markup.ts`), and the marks Claude Code puts around a typed prompt
├── json/          # reading JSON from outside: `recordOf`, `listOf`, `textOf`, `parsedRecordOf`, `oneOf`, each with its empty value for another shape
├── tokens/        # `TokenCounts` and `freshInputTokens`: what a model read and wrote, with no price table behind it
├── paging/        # `walkPages`: the one walk of a paged list the console and `opp` take
├── guide/         # "Using Oppenheimer" as bots read it, generated from apps/docs (never edit the .gen.ts)
└── index.ts
```

`pnpm --filter @oppenheimer/shared arch` holds three of these lines
(`packages/tsconfig/depcruise/shared-package.cjs`): `time/` imports nothing outside
itself, `sessions/` loads no schema, and `index.ts` passes on none of `agents/`,
`automations/`, `decimal/`, `feature-flags/` and `protocol/`.

## What lives here

- **Zod schemas** are the single source of truth for DTOs. Define once here;
  the API validates against them and the frontend reuses them. Do not duplicate
  DTO shapes in apps. They state the **constraint only, never a message** — see
  below.
- **CASL helpers**: `defineAbilitiesFromPermissions`, over permissions from
  the database (the source of truth) or `SYSTEM_ROLE_PERMISSIONS`.
- **`ENDPOINT_POLICIES`** (`permissions/endpoint-policies.ts`): what each
  guarded endpoint demands, keyed by the path Nest mounts it at. One
  declaration of a rule the API enforces and a client gates a destination on;
  `apps/api/src/auth/__tests__/endpoint-policies.spec.ts` pins the controllers
  to it.
- **The feature-flag catalog** (`feature-flags/catalog.ts`): every flag the
  code may read, and the pure evaluator the API runs over it. Like `agents/`
  and `protocol/`, it is reached through its own subpaths and not the root
  barrel: the API imports `@oppenheimer/shared/feature-flags`, the web tier
  `@oppenheimer/shared/feature-flags/catalog` (no Zod); see
  `.agents/rules/feature-flags.md`.
- **Types**: `Role` (free-form role-name `string`), `PaginatedResponse<T>`, the deployment/client capability catalogs and the
  RFC 7807 problem-details helpers; `PermissionDefinition` and
  `SYSTEM_ROLE_PERMISSIONS` live in `permissions/`.
- **Constants**: `PAGINATION`, `PASSWORD_MIN_LENGTH`, `ROLES`,
  `SYSTEM_ROLES`, `MEMBERSHIP_ROLES`, `ORGANIZATION_ROLES`, `QUEUE_NAMES`.
- **The coding-agent catalog** (`agents/catalog.ts`): a closed union plus one
  frozen config record per agent. It is deliberately **not a table** — every
  entry carries behaviour the runner needs code for anyway, so a row would be a
  second source of truth. The ids and types an entry is made of are
  `agents/definition.ts`, which imports nothing: an agent's own file imports
  them from there, never from `catalog.ts`, which imports it (`pnpm arch`
  refuses the cycle). Keep it data; its only functions are type
  guards and small lookups over the records (`effortFor`, `canTeleport`),
  which every tier asks the same way.
- **A new fact about a host starts in Go.** `Facts`
  (`apps/runner/internal/host/domain/facts.go`) is the one part of the wire
  written by hand there: the runner marshals it whole into `POST /hosts/register`
  and into the link's `hello` and `heartbeat`. Add the field to the struct, then
  to `hostFactsSchema` under the same key, optional because older runners do not
  send it, then run `generate`: the protocol's copy is built from this schema.
  The runner's `protocol_test.go` fails while the two differ, and
  `src/__tests__/wire-primitives.spec.ts` parses a sample of the Go output against
  both schemas. Agents are read from `tools` (entries named `claude` / `codex`);
  there is no agents key.
- **The wire protocol** (`protocol/`): the runner link's control messages as
  Zod, with `protocolMessageSchema` the discriminated union over `type`. It is
  the **only** description of the wire, a host's facts aside: `generate` emits
  `protocol-schema/protocol.schema.json` from it and the Go structs are
  generated from that, so never hand-write a twin in either language. Changing
  a message means running `generate` and committing what it writes —
  `src/protocol/__tests__/` fails if you forget. The emitter
  (`src/protocol/json-schema.ts`) is build-only and deliberately not exported
  from `src/protocol/index.ts`, and so is `src/protocol/samples.ts`, one
  message of every type. The samples go to
  `protocol-schema/samples.json`, and `scripts/emit-link-protocol.cjs` renders
  the schema (with the link's constants under `x-constants`) into the
  runner's `apps/runner/internal/link/protocol.gen.go`; the runner's
  `protocol_test.go` decodes every sample strictly into it. A new integer on
  the wire needs a Go width in that emitter's `INTEGER_TYPES`, which fails
  the generation rather than guess.
- **`build` compiles, `generate` writes the committed files.** Turborepo caches
  `build` and restores only `dist/`, so nothing in `build` may write outside it.
  After a change to a source the runner's Go or the protocol schema comes from,
  run `pnpm --filter @oppenheimer/shared generate` (it builds first, on a clean
  checkout too) and commit what it writes; a green build says nothing about
  those files. `pnpm --filter @oppenheimer/shared check:generated` is the check
  CI runs: it writes nothing, names every missing or stale file and exits 1. It
  compares with the `dist/` already built, so build first when `src/` changed.
  `scripts/generate.cjs` is both, over every `scripts/emit-*.cjs`; a new
  generator is a new `emit-*.cjs` that exports `outputs()`, its
  `[path, content]` pairs, and writes nothing itself. `scripts/emitter.cjs` has
  the runner's paths and the gofmt alignment they share.

  **The link only grows.** `protocol-schema/released.schema.json` is the
  schema as the last runner release (`runner-v*`) shipped it, and
  `src/protocol/__tests__/released-protocol.spec.ts` holds what the Zod emits
  today to it with `src/protocol/compatibility.ts` (build-only, like the
  emitter). It fails, with one line per break, on a message type or property
  removed, a property newly required or no longer required, a type changed or
  made nullable, an enum value removed, a `const`, `pattern`, `format` or
  `default` changed, a bound tightened (a max lowered, a min raised, or either
  added), and a link constant changed or dropped. The direction of a message
  is not in the schema, so the rules hold both peers to it at once. A new
  message, a new optional property, a looser bound and a new enum value pass;
  a new value the control plane sends lands in an old runner's default branch,
  so gate it on `hello.capabilities` or the negotiated version. A real break is
  a `PROTOCOL_VERSION` bump on purpose, which excuses it. Refresh the snapshot
  only when a runner release is cut, with
  `pnpm --filter @oppenheimer/shared protocol:release`, and commit it with the
  release; refreshing it to turn the spec green ships the break to every
  runner already out there.

  **The wire pins its own formats.** `src/protocol/` builds from the DTO
  primitives in `src/schemas/primitives.ts`, and takes a uuid, an email and an
  instant from `src/protocol/formats.ts` instead: those carry the exact
  `pattern` released runners hold, which a Zod upgrade would otherwise rewrite.

- **The scalars** (`schemas/scalars.ts`): `uuidSchema`, `instantSchema`,
  `offsetInstantSchema`, `rfc3339InstantSchema` and `absoluteUrlSchema`. A DTO
  takes these rather than Zod's own `uuid()`, `datetime()` and `url()`, which
  refuse ids and instants the API has always accepted (a uuid with no RFC
  version, an instant without seconds) and trim a URL.
- **The ids** (`schemas/ids.ts`): the id of an account, workspace, project, bot,
  session, host, automation or task takes its own schema (`projectIdSchema`), so
  that the API gets it with its type; `uuidSchema` is for the other ids. The wire
  brands its own format instead (`src/protocol/primitives.ts`).
- **A default belongs to the create schema.** `.partial()` or `.optional()`
  over a field with a `.default()` fills the default in when the key is
  missing, so an update derived from it would reset what the caller left out.
  Keep the fields without defaults and add them where the create schema is
  made, as `automation.schema.ts` does.

## What does not live here

A client's own vocabulary, even when it is derived from a contract that does.
Route paths are the clearest case: a URL belongs to the app that mounts it, and
two clients may reach the same endpoint under different names. A nav row that gates on a permission names its endpoint where
the row is declared and reads `ENDPOINT_POLICIES[<endpoint>]`; there is no
shared route list, and the API takes no dependency on a frontend package to
check itself against the catalog.

A state, a sum or a verdict that several clients show is answered by the API, not
worked out here for each of them.

The test is whether both tiers would need the thing if the other were replaced
wholesale. A DTO shape, a role name, an endpoint's rules: yes. A screen, a
sidebar row, a URL: no.

One kind of code passes that test before a second tier asks for it: a small pure
function with no import of its own (`json/`, `text/`, `time/`). The API's
`domain/` may import no other package of ours that the clients can import too, and the console,
the phone and the extension still carry copies to replace (the ledger of the
practice `repeated-function`).

## What the link promises

The control plane and a host speak over one link, in the messages of
`src/protocol/`. Whoever adds or handles one, on either side, keeps three
promises:

- **A command can come twice.** The link drops before the answer, or the runner
  restarts, and the control plane sends it again: a launch, a stop and a close at
  the host's next `hello`, a stop at a `heartbeat` too, an approved call when its
  job runs again. The second delivery does nothing new and answers as the first
  did, because the runner knows a session's command by what that session already
  is on the host, and a call by its `commandId` (`link.Replays`, in memory, so a
  restart forgets it). A launch and a close stay owed on the session's row until
  the host says how they ended. A stop is recorded at once, so the session reads
  as stopped, and stays owed until the host no longer lists the session or
  refuses the stop, or somebody closes the session or starts it again. A refusal
  while the session is still being built came too early, and the stop stays owed.
- **The host is the record of what only it knows**: its windows, its changes,
  its files, a transcript. Its answer goes to whoever asked, and into no table
  and no cache. What is kept is what a host reports by itself (its facts in a
  `hello` and a `heartbeat`, a session's log, a channel's messages, the backup
  of a bot's home) and, in a bot's chat, what came back to its turn. Another
  copy is a decision, with a line in `product/decisions.md`.
- **A terminal's bytes are never dropped**, on either side: one frame lost cuts
  an escape sequence in half and never comes back as credit, so the pane stalls
  for good. A pane whose browser cannot keep up is not read until credit comes
  back, and a socket that is too far behind is closed: no frame is skipped. The
  runner's one writer sends every control frame first, then one frame of each
  attachment in turn, with an `attachment.closed` behind that attachment's own
  frames. Each link of a host has a higher `epoch` than the one before: the
  control plane closes the older socket, and the runner opens nothing that was
  asked for on it.

## Schemas carry no message strings

```ts
// Right
email: z.string().email(),
password: z.string().min(8),

// Wrong — untranslatable
email: z.string().email('Invalid email address'),
```

Zod ignores the error map it is handed whenever a check states its own message,
so a hardcoded string silently pins every consumer to English. The apps' forms
translate from the issue code instead (`createZodErrorMap` in
`@oppenheimer/frontend-core/validation`), and that only works if the schema stays quiet.

A `refine` has no issue code worth reading, so it names its message:
`.refine(fn, { params: { i18nKey: 'validation.tooLong' } })`, one of the
`VALIDATION_MESSAGE_KEYS` beside `createZodErrorMap`. One that names none reads as
`validation.invalid`. The IP-or-CIDR check on API tokens still states its own
English: do not copy it. A new message fails `pnpm check:practices`
(`message-in-schema`).

Full context in [`.agents/rules/forms.md`](../../.agents/rules/forms.md).

## When modifying

- Changing a schema/type may ripple into `apps/api`, the
  `@oppenheimer/frontend-*` packages and `@oppenheimer/api-client`. Check consumers before altering the public surface.
- What an installed client or runner reads goes only once no release in use reads it.
- The build is two outputs from one source: CommonJS plus the `.d.ts` in
  `dist/` for `require` (the API, the backend packages, the `emit-*.cjs`
  scripts), and ESM in `dist/esm/` for `import` (Vite, vitest, Next, and a
  plain Node ESM `import`). Node's ESM loader takes no extensionless or
  directory specifier, so **every relative import in `src/` is fully
  specified**: `'./link.js'`, `'./constants/index.js'` (the `.js` resolves to
  the `.ts` for tsc and vitest). The build's last step,
  `scripts/check-esm-imports.mjs`, imports every ESM entry in plain Node and
  fails on one that is not. `require` and `default` stay on CommonJS.
- The export map is four patterns: `.`, `./schemas/*` →
  `schemas/*.schema`, `./feature-flags/catalog`, and `./*` → `*/index`. Every
  new `src/<dir>/index.ts` is therefore a public subpath, and a new
  `src/schemas/<x>.schema.ts` is `./schemas/<x>`; nothing else to register.
  `src/__tests__/exports.spec.ts` resolves every one after a build.
- `sideEffects` lists the one module that writes to `z.globalRegistry` at load
  (`protocol/primitives.ts`); everything else is side-effect free, which is
  what lets `apps/web` tree-shake the package. A new module-level statement
  that is not a declaration goes on that list, in both its `dist/` and
  `dist/esm/` forms, so keep one out of `protocol/messages.ts`: listed, it
  kept every message on the link in the console's first load. A registration
  only the emitter reads goes in `protocol/json-schema.ts`, as
  `eventIdempotencyKey`'s does.
- A web import from the root is tree-shaken, but what it uses lands whole:
  prefer a narrow subpath, `./schemas/auth` is the worked example.
- After schema changes that affect API DTOs, regenerate the client
  (`pnpm generate:api-client`).

## Commands

```bash
pnpm --filter @oppenheimer/shared... build   # and @oppenheimer/math, which it imports
pnpm --filter @oppenheimer/shared generate   # build, then write the committed schema and Go files
pnpm --filter @oppenheimer/shared check:generated   # name the missing and stale ones, write nothing
pnpm --filter @oppenheimer/shared dev
```
