# apps/api — Agent Instructions

NestJS **Domain-Driven Hexagon** API. The authoritative references are
[`ARCHITECTURE.md`](./ARCHITECTURE.md) (layer model, module anatomy, the
"add a module" cookbook), [`CONTRIBUTING.md`](./CONTRIBUTING.md) (which file to
copy for each kind of change, what checks it and what is only partly adopted)
and the scoped rules in `.agents/rules/`
(`nestjs-architecture.md`, `nestjs-di.md`, `typeorm.md`, `database-design.md`, `api-config.md`,
`rbac-roles.md`). Boundaries are enforced by `.dependency-cruiser.cjs`
(`pnpm --filter @oppenheimer/api arch`). This file adds the conventions that are easy
to get wrong.

## Mappers own all data-shape transformations

**Any operation that shapes, normalizes, or builds a data structure belongs in a
mapper — not inline in a service, handler, or controller.** This includes:

- Domain ↔ ORM conversion (`toPersistence` / `toDomain`, in `database/`) and
  domain → response DTO (`toResponse`, in `dtos/`). Where each mapper goes is
  `ARCHITECTURE.md`, "Mapper".
- Building a props object for a domain method (e.g. a `toSyncProps(data)` that
  assembles the fields for `entity.sync(props)`).
- Normalizing an external API result into a DTO (coercion, date parsing,
  unwrapping `{ member }` / `{ users }` envelopes).

What a mapper does **not** build is what the domain decides: the entries a
request owes an aggregate's log, its domain events, a default the domain
picks. Those are an entity method, a `domain/*.policy.ts` or a
`domain/*.factory.ts`, and `pnpm check:api-structure` fails a mapper that
imports a domain event or passes 300 lines (`ARCHITECTURE.md`, "Mapper").

Services and controllers stay thin: they orchestrate and delegate to a mapper
for the transform. Keep mappers **pure** (framework-free, no DI) so they are
trivially unit-testable and reusable.

### No `as`-cast soup — narrow once, in the mapper

Mapper functions **accept `unknown`** and narrow a single time with a small
helper, so callers pass values cast-free. One of a raw row of
ours takes a row type that names its ids (`RunReadRow`) and reads the figures from
it. Never write `x as unknown as { ... }`
double-casts or repeated `as Record<string, unknown>` at call sites.

```ts
// GOOD — the mapper narrows once; the gateway is cast-free
export class OrganizationAuthMapper {
  static toMember(input: unknown): MemberResponseDto {
    const m = recordOf(input); // @oppenheimer/shared/json
    return {
      id: String(m.id),
      userId: String(m.userId),
      role: String(m.role) /* ... */,
    };
  }
}
// gateway:  return OrganizationAuthMapper.toMember(unwrap(result, 'member'));

// BAD — dirty casts leaking into the gateway
const member =
  (result as unknown as { member?: Raw }).member ?? (result as unknown as Raw);
```

What comes from outside is read with `@oppenheimer/shared/json` (`recordOf`, `listOf`,
`textOf`, `parsedRecordOf`). What only Better Auth's answers need (`unwrap`, `unwrapArray`,
`betterAuthFields`) is in `src/auth/infrastructure/better-auth.util.ts`. Only an
`infrastructure/` and the two mappers that the import rule
`better-auth-toolkit-is-for-adapters` names may import them. What is not Better Auth's
is not narrowed with them: where a helper for that goes is "Reuse" in
`.agents/rules/readable-code.md`.

**One mapper per aggregate, named for it** — `subscription.mapper.ts`, not a
`*.mappers.ts` bag of loose functions. `pnpm check:api-structure` rejects the
plural name. Array and envelope mappers belong on the aggregate's response mapper
beside the scalar ones, as methods. Where Better Auth owns the record and there is no
aggregate, the same holds: `infrastructure/admin-user.mapper.ts` and
`infrastructure/organization-auth.mapper.ts` are one class each, a static method
per shape the plugin returns.

## What a model is told is prose, in `domain/prompts/`

Text written for a model to read (a system prompt's sections, what a wake
asks) is Markdown in the module's `domain/prompts/`, never a string in
a `*.policy.ts`. A folder, one level deep, is a capability: what the bot
can do in one area, and every word about it (`core/` for the bot itself:
who it is, how it does the work, the rules, what every turn carries; then
`mail/`, `sessions/`, `github/`, `whatsapp/`…). A file's name says where its
words are sent, by its first word: `system` for a section of the system
prompt, `turn` for what a turn carries besides its opening (its context,
the notes in its history, a slash command), `wake` for what an event says
to the bot (what opens the turn it starts and the lines it leaves in the
chat outside one), `job` for a model call that is not a bot's turn (the
dream, the reviews, the summary, a subagent), `tools` for what a tool tells
the model (its description, its answers and refusals), `skill` for a
built-in skill: how-to that only some turns need, read with `use_skill`
when the work comes up instead of sent on every turn, written as a SKILL.md
(a `name` and `description` frontmatter, then the body; Agent Skills, the
format Claude Code, Codex and OpenClaw read). The rest of the name
says which, when a capability has several (`mail/tools-write.md`,
`sessions/wake-failed.md`). Folder and file are the id
(`core/system-rules`), so a new capability is a new folder, and everything
it tells a model is in it, plus one row in `BOT_CAPABILITIES`
(`bots-chat/domain/tools/bot-capability.policy.ts`): its "What you can do"
label, what a new bot's hello says of it, the sections that hold on every
turn offering its tools, and its built-in skills. The prompt's core names
no capability; it reads that list. A module with few prompts (`src/sessions/`) keeps one
folder per kind (`system/`, `turn/`, `wake/`). A file is
one prompt, or several fragments under
`<!-- fragment: name -->` markers when the code chooses among them;
`{{name}}` is a slot the code fills; any other HTML comment is a note for
whoever edits the file (why a sentence is there, the incident behind it) and
is never sent. `apps/api/scripts/prompt-files.mjs` says the rest.

The code reads the words by id through the module's `promptText`
(`bots-chat/domain/tools/bot-prompt-text.policy.ts`), typed by
`prompts/prompts.gen.ts`: a prompt renamed or a slot left unfilled does not
compile. After editing a `.md`, run
`pnpm --filter @oppenheimer/api generate:prompts` and commit the module
with it; `src/__tests__/prompt-files.spec.ts` fails on a stale one. The
policy keeps what is logic: which prompt, when, and what fills its slots.
Where a prompt is several parts in an order, the order is a list in the
policy (`SECTIONS` in `bot-prompt.policy.ts`, `CONTEXT_LINES` in
`bot-turn-context.policy.ts`): each row answers its words or null, so a new
part is a row and where the row is, is where it is sent.
One paragraph per line, as written: nothing reflows these files. A prompt
longer than the ceiling in `prompt-files.spec.ts` fails it: split the
prompt, or raise the number and say why. The same spec fails a prompt no
source file reads.

`pnpm check:prompt-strings` holds the other side: in a module that has
prompt files, and in those inside it, a sentence written as a string literal
fails (four words and 28 characters or more; an exception's message, a log
line and a query are not counted). Text that is not for a model (shown to the
person, stored as state) is listed in the check's ledger with why; `--excused`
lists every sentence it passes over and the place that excuses it.

## Delegating façades (organizations, admin)

`src/organizations/` and `src/admin/` expose the Better Auth organization/admin
plugin operations as typed, Swagger-documented, CASL-guarded REST endpoints that
**delegate to `auth.api.*`**. Better Auth owns the tables, so there is no
aggregate to write — but not owning the data is a reason to have a **port**,
not a reason to skip the module contract. The target shape, like every other
module (see [`ARCHITECTURE.md`](./ARCHITECTURE.md)), is: a port in
`infrastructure/` describing what the application needs, a gateway beside it
that speaks to `auth.api.*`, and one use-case slice per operation.

- `admin/` has one port, `AdminAuthPort` (`infrastructure/admin-auth.port.ts`),
  and a slice per route under `/v1/admin`.
- `organizations/` has one per part of the plugin — `OrganizationAuthPort`
  (organizations and members), `InvitationAuthPort` and `WorkspaceAuthPort`
  (teams) — plus the repository ports for what it reads straight from
  Postgres (members' accounts and roles, invitations, the access a removed
  member loses).
- Every door into an organization — creating one, adding a member, changing
  a member's role, accepting an invitation — goes through
  `MembershipAccessPolicy.admit(write, undo)`: Better Auth's roster write, then
  the application role that opens it, and the write undone if the role cannot
  be granted. There is no transaction across the two stores, so a new door
  that grants by hand reopens issue #106.
- Commands answer an id, as everywhere else; the controller reads the result
  back with a query over the tables Better Auth writes (`find-organization`,
  `find-member`, …), so the answer costs no second Better Auth round trip. The
  exceptions answer what no query could read back: a deleted organization, a
  removed member, the administrator `stop-impersonating` restores.
- The problem responses every route of a group documents are one decorator in
  the module's `decorators/` (`AdminProblemResponses`,
  `OrganizationProblemResponses`, …), so each use-case controller carries the
  set without restating it.
- The HTTP surface is what the generated client is built from: a slice's name
  is its operation id (`openapi-document.ts`) and a request DTO's class name is
  the schema name. Name a slice for what the client should call it — the admin
  update is `admin-update-user` because the users module already has
  `updateUser`.

Use `betterAuthHeaders` from `src/auth/infrastructure/better-auth.util.ts`,
and normalize every `auth.api` result through a mapper (see above). See
`.agents/rules/rbac-roles.md` for the full RBAC + org/admin guide.

**A rule the app owns is a slice, even inside a façade module.** The personal
workspace is the worked example: sign-up gives every account one organization
it owns, with the org-scoped `owner` role that opens it — Better Auth has no
such concept, so it is an aggregate, a repository port and a command handler
(`organizations/commands/provision-personal-workspace/`), not another
`auth.api` call. The test is whose rule it is, not which module it lands in.

**A Better Auth hook may read. It may not write a product rule.** `auth/auth.ts`
is configured at module scope — it has to be, because the handler is mounted on
the HTTP adapter before Nest builds its injector — so its `databaseHooks` can
inject nothing, and anything they do reach for is reached for directly.

A read is allowed to stay a query on Better Auth's own pool. `session.create.before`
is the standing example: it picks the organization a returning user lands in,
it has to answer before the session row is written, and getting it wrong costs
a redirect. It also keeps the organization a pinned credential's session already
names, where a mistake breaks that credential's calls. Keep such a query in one labelled block that says what it decides.

A **write that encodes a product rule** — what an account is owed, what it may
do, what it belongs to — never goes in a hook. That is how the personal
workspace ended up as `INSERT` statements no domain object knew about. The hook
raises one command (`CompleteSignUpCommand`) through `dispatchFromAuthHook`
(`src/auth/infrastructure/auth-command-bus.util.ts`), and a handler that *can* inject decides what
that means. The hook names no module: a new side effect is a change to
`CompleteSignUpCommandHandler`, not another import here.

Dispatches from a hook are best-effort and logged — Better Auth does not await
`after` hooks, so a throw there would be an unhandled rejection rather than a
failed request. Outside the API (the seed) there is no command bus, and the
script owes itself those side effects by calling the handlers directly.

**A write to Better Auth's `user` or `session` rows outside Better Auth goes
through `SESSION_CACHE`.** Better Auth caches every session in Redis with a copy
of its user (`secondaryStorage`), and the request pipeline reads that copy —
`isActive`, `banned`, `activeOrganizationId` included. It keeps the copy
current for its own writes; a repository save, a TypeORM `update` or raw SQL
leaves it stale for as long as the session lives. So after such a write, call
`SessionCachePort.refreshUser(userId)` (the `SESSION_CACHE` token, bound by the
auth kernel), and before a write that removes session rows behind Better
Auth's back (an account deletion's cascade) call `evictUser`. Deleting rows
*through* Better Auth (`internalAdapter.deleteSession(s)`,
`deleteUserSessions`) needs nothing: the `session.delete.before` hook drops the
copy of every row it deletes. The handlers of `update-user`, `delete-user`,
`update-profile`, the avatar slices, `provision-personal-workspace` and
`MembershipAccessPolicy.revoke` (member removal, in `organizations/application/`)
are the worked examples.

**Wrap every `auth.api.*` call in the module's own invoker** —
`invokeOrganizationApi` (`organizations/infrastructure/organization-error.util.ts`),
`invokeAdminApi` (`admin/infrastructure/admin-error.util.ts`) or `invokeProfileApi`
(`profile/infrastructure/profile-error.util.ts`), each built
with `betterAuthInvoker` and kept beside the gateways that call it. They fold Better Auth's `APIError` onto the module's error
catalog so the response is a proper problem document with an `ORG_*`,
`ADMIN_*` or `PROFILE_*` code, keeping the upstream code as an `upstreamCode` extension. Throwing a bare
`HttpException` here loses the code entirely — see "Structured errors" in
`.agents/rules/nestjs-architecture.md`.

## Raise a catalog entry as its named class

A module raises its own `<module>.errors.ts` entries as classes. Its
`application/<module>-errors.factory.ts` builds one for every entry with
`namedCatalogErrors`, and exports the ones the code throws
(`throw new SessionNotFoundError({ detail })`,
`requireFound(found, SessionNotFoundError)`); the three Better Auth façades
keep theirs beside the invoker. An entry picked while running goes through the
factory's `raise` (`throw sessionErrorOf(refusal, { detail })`) and is the same
class. Another module's entry is `new AppError(XErrors.KEY, …)`, so a caller
matches `error.code` and never a class from elsewhere.
`src/__tests__/named-errors.spec.ts` holds this; what stays plain, and why, is
in `apps/docs/docs/errors.md`.

## Third-party services are providers

A capability more than one vendor can provide (speech, messages, a model) is
one port with a provider per vendor in one ordered list; a system we reach
only one way is a port and a gateway. The rule is
`.agents/rules/provider-integrations.md`, the walk is the `/integrate-provider`
skill, and `src/voice/` is the worked example.

## Config

Config is composed from `registerAs` factories in `src/config/` (`app`,
`database`, `redis`, `email`, `storage`, `oauth`, `githubApp`, `hosts`, `llm`,
`sessions`), loaded in `AppModule` and read via `ConfigService`.
Optional-credential config (OAuth, the GitHub App, S3, SMTP) uses genuinely
optional schema keys (`z.string().optional()`, never a sentinel default or
`getOrThrow`) so the app boots without those env vars; each such feature is
declared in `src/capabilities/capabilities.module.ts`, logged at startup, and
the client-facing subset (`CLIENT_CAPABILITIES`) is served by `GET /health/capabilities` — see `api-config.md`. The TypeORM CLI datasource
(`src/config/data-source.ts`) and the seed (`src/database/seed.ts`) find every
module's `database/*.orm-entity.ts` by path (`src/config/entity-paths.ts`), so a
new ORM entity is registered only in its module's `TypeOrmModule.forFeature`.

Integration suites sit beside the module they exercise, as
`src/<module>/__tests__/<name>.integration.spec.ts`; the few that span modules
(the schema, correlation ids) are in `src/__tests__/`, with the run's one
Postgres and Redis (`integration-global-setup.ts`), the per-file database and
Redis db each spec takes from them (`integration-services.ts`, over
`integration-servers.ts`) and the helper
that builds the test schema (`run-migrations.ts`). `pnpm test` skips
them; `pnpm test:integration` runs only them.

## Commands

```bash
pnpm --filter @oppenheimer/api dev                # watch mode
pnpm --filter @oppenheimer/api arch               # dependency-cruiser boundary check
pnpm --filter @oppenheimer/api test               # unit tests
pnpm --filter @oppenheimer/api test:integration   # needs Docker (Postgres + Redis)
pnpm --filter @oppenheimer/api test:relay-e2e     # the real Go runner against the relay (go, tmux, git, network)
pnpm migration:new <module> <PascalName>          # start a migration: src/<module>/database/migrations/<now>-<Name>.ts (<module>/modules/<part> for one inside another, `shared` when it spans modules: src/database/migrations/)
pnpm --filter @oppenheimer/api migration:generate -- src/<module>/database/migrations/<Name>  # diff entities against a database (foreign keys are not in the entities)
pnpm --filter @oppenheimer/api migration:run
pnpm --filter @oppenheimer/api generate:openapi   # emit openapi.json
```
