---
paths:
  - "apps/api/**/*"
---

# API Configuration Rules

What a list answers, what a response holds, and how errors and logs are written is
[`apps/api/CONTRIBUTING.md`](../../apps/api/CONTRIBUTING.md), sections 3, 7, 8 and 9.
No tool loads that file: open it.

## One `.env`, at the root of the repo

There is **one `.env`, at the workspace root**, and the root `.env.example` is
its documentation. Never add a per-package `.env` or `.env.example`.

- If you add a variable, add it to the root `.env.example` with a note on what
  it does. The inverse rule keeps the file honest: every variable the repo
  reads is in it, and nothing that is not read is in it.
- Loading goes through `@oppenheimer/env` (`packages/env`): it finds the workspace
  root, loads `.env` then `.env.local` (local wins between the files), and
  **never overwrites a value already in `process.env`** — real environment
  variables always win, so the same code is correct in CI and in production
  containers. `vercel env pull` writes `.env.local`, which therefore silently
  overrides `.env`.
- Entry points load it as their first import: `import '@oppenheimer/env/load';`
  (`config/instrument.ts`, itself `main.ts`'s first import,
  `config/data-source.ts`, `database/seed.ts`,
  `openapi-env.ts` (for `generate-openapi.ts`), `auth/infrastructure/better-auth.config.ts`). Do not import `dotenv/config` —
  it resolves `.env` against `process.cwd()`, which is exactly the fragility
  `@oppenheimer/env` replaces.
- `config/instrument.ts` starts the error reporter, which patches Nest, Express
  and the drivers as they load. Nothing it imports may load one of them, a config
  made with `registerAs` included: what it shares with one is a plain function,
  as `errorReportingConfig()` is.
- `apps/web` does not use the loader: `vite.config.ts` points `envDir` at the
  workspace root.

## Optional capabilities: a missing key removes a feature, it never throws

Anything a self-hoster might not have — OAuth credentials, the GitHub App,
S3, SMTP/Resend, an integration's API key — is **optional capability
config**, and the code must work without it. Model absence honestly:

- Optional keys are genuinely optional in the Zod schema
  (`z.string().optional()`). **Never** a sentinel default like
  `.default('not-set')` or `|| 'disabled'` — a sentinel is a string pretending
  to be an absence: nothing type-checks that consumers know the magic value,
  and a consumer that doesn't check hands it to a real service, surfacing as
  an opaque provider-side error instead of "this feature isn't configured".
  With `.optional()`, absence is `undefined` and the compiler forces the
  check.
- Normalize blank env vars (`FOO=`) to `undefined` before validation with the
  `orUndefined` helper in `config/env.ts`, so `.url().optional()` and friends
  still boot. It uses whitespace to decide **blankness only** and never trims
  the value it returns — a credential may legitimately be padded, and a config
  that quietly rewrote `DB_PASSWORD` would hand Postgres a password nobody set.
  Do not add a trim here or at a call site. Better Auth's pool, configured at
  module scope, reads the same parsed section through `databaseConfigFromEnv()`
  rather than `process.env`.
- Declare the feature in `resolveCapabilities()`
  (`src/capabilities/capabilities.module.ts`). The resolved set, whose names are
  `DEPLOYMENT_CAPABILITIES` in
  `packages/shared/src/types/deployment-capabilities.ts`, is computed once at
  boot and logged at startup, so a self-hoster learns what the deployment can do from
  the log. Only the **client-facing subset** (`CLIENT_CAPABILITIES` in
  `@oppenheimer/shared`) is served by `GET /health/capabilities`, so clients
  can hide UI for capabilities that are off. Server-internal
  capabilities (`s3_storage`, `email_delivery`) never go over the wire — a
  public endpoint must not describe a deployment's infrastructure beyond what
  its UI already reveals. Add a capability to `CLIENT_CAPABILITIES` only when
  a client has a UI decision hanging on it.
- Feature code that would need a missing key fails fast with a clear domain
  error ("Hosts are not configured on this server", `HOSTS_004`, the way the
  host routes answer without the runner release settings) — never by passing a
  placeholder downstream.

```typescript
// WRONG — crashes at boot if env var is empty
clientID: configService.getOrThrow<string>('oauth.google.clientId'),

// WRONG — boots, but leaks a fake credential to every consumer
clientId: z.string().default('not-set'),

// CORRECT — absence is representable; consumers must handle undefined
clientId: z.string().optional(),
```

### Required vs optional — keep the boundary explicit

Not every variable gets the capability treatment, and conflating the two is
how a deployment boots into a broken state. Settings the app cannot function
without (database credentials, `BETTER_AUTH_SECRET`) are **required**: validate
strictly (`z.string().min(8)`) and fail fast and loud at boot, as
`app.config.ts` does. The capability pattern is only for keys whose absence
removes a feature rather than breaking the app. Say which one a key is in a
comment in the config file.

## Where a constant lives

| The value is | It lives in |
| --- | --- |
| how a module tunes its own work and a person may want to change (a page read at a time, a batch) | that module's section in `src/config/` |
| a business rule or its default | the owning domain policy |
| vocabulary two files or an API contract share (a role, a status) | a constant object in `packages/shared`, its type and Zod schema derived from it |
| a length of time, or arithmetic on calendar days | `Duration` and the calendar-day functions of `@oppenheimer/shared/time`, never `86_400_000` |
| a private detail of one file | that file |

A section entry gets no environment variable unless a deployment has a reason to
set it: `admin.config.ts` has none.

## Reading config in services — private getters, not inline lookups

Don't scatter `configService.get(...)` calls and their `?? default` ternaries
through a handler's `execute()`. Wrap each config-derived value in a named
`private get` accessor and let `execute()` read the intent, not the plumbing.
This keeps the method readable and the fallbacks in one place.

**The compiler does not compare the name of a setting with the settings there
are**; only the practice `unknown-setting` does. A new `registerAs` config goes in
`load` in `app.module.ts`, and a key is read as its `config/*.config.ts` spells it.
A wrong name answers `undefined`, which reads as a feature nobody switched on.

**A key that its schema gives a value, or stops the start without, is read with
`getOrThrow`.** A `?? default` beside it is a second default, and beside a secret a
made-up one (`setting-default-typed-twice`). `get` is for a key a deployment may
leave out.

```typescript
// WRONG — the lookups and their fallbacks stand in the method
async synthesize(text: string): Promise<Buffer> {
  const baseUrl =
    this.config.get<string>('voice.ttsBaseUrl') ?? this.config.get<string>('voice.sttBaseUrl');
  const model = this.config.get<string>('voice.ttsModel');
  if (!baseUrl || !model) throw new VoiceSynthesisNotConfiguredError();
  // ...
}

// CORRECT — the method names what it needs, and a getter knows where that comes from
async synthesize(text: string): Promise<Buffer> {
  const { baseUrl, model } = this;
  if (!baseUrl || !model) throw new VoiceSynthesisNotConfiguredError();
  // ...
}

private get baseUrl(): string | undefined {
  return this.config.get<string>('voice.ttsBaseUrl') ?? this.config.get<string>('voice.sttBaseUrl');
}

private get model(): string | undefined {
  return this.config.get<string>('voice.ttsModel');
}
```

### Settings are an input to the domain, never a lookup inside it

A rule that depends on a setting (a ceiling, a TTL, a batch size) is written as
a pure function or policy in `domain/` that **takes the values as arguments**.
`ConfigService` is read outside the domain, in one place per set of values:

- a handler's private getter, when that handler is the only reader
  (`MintPairingTokenCommandHandler`'s `lifetimeMs`);
- a resolver in `application/`, when several readers share the values or they
  combine with stored ones: `AutomationLimitsResolver` reads the platform
  ceilings from config and hands them, with the workspace's saved overrides,
  to `resolveAutomationLimits` in `domain/automation-limits.policy.ts`.

So a policy spec passes numbers, not a mocked `ConfigService`. A setting's key
lives once, in the reader, and its default once, in its schema: only one that a
deployment may leave out has its fallback in the reader. The domain cannot import
`@nestjs/config` anyway (`nestjs-architecture.md`); this is the shape that
keeps the rule there instead of moving it into the reader.

Config files (`config/*.config.ts`) still parse and validate the environment with
Zod.

## Controllers

Endpoints live in per-use-case `*.http.controller.ts` files inside their
`commands/` or `queries/` slice (see `nestjs-architecture.md`). Controllers only
dispatch through the `CommandBus` / `QueryBus` and map results — no business
logic. Multiple controllers share a `@Controller('<resource>')` path; order them
in the module's `controllers` array so static routes (e.g. `me`) are registered
before parameterized ones (e.g. `:id`).

## Swagger decorators required

All API endpoints need `@ApiOperation`, `@ApiResponse`, and `@ApiTags` decorators for the auto-generated client (`pnpm generate:api-client`).

Operation names come from one factory, `apps/api/src/openapi-document.ts`,
never from a hand-written `operationId`. A slice's `<UseCase>HttpController`
names its operation after the use case (`FindHostsHttpController` →
`findHosts`), which is the console client's function name; a controller that
holds several operations names each by its method. A name two handlers share
fails `generate:openapi` and lists the collisions, so a new controller class
needs a name no other module uses (`FindThingsHttpController`, never
`ListHttpController`), and a façade method a name unique in the API.

Say what a name does not: the operation's `summary` says what it does, and its
`description`, which every operation has, what it refuses and what it leaves as it
was. A response property has one when its unit or its meaning is not plain from the
name. One that repeats the name is noise. **A nullable response field says when it is null**: "Null until
the runner has reported", not "The note, or null".

## Validation

- Request DTOs use Zod schemas from `packages/shared`: a class that extends
  `createZodDto(schema)`, imported as a value where the route takes it. The pipe
  below asks that class for its schema. An interface or a type gives it none, so a
  body of any shape goes through, up to the 512 KB that the app takes, and
  `pnpm check:practices` refuses it (`unparsed-body`). No pipe runs on a header:
  take each by its name, never `@Headers()` whole
- A body, a query and a route parameter go through `SanitizePipe` and then
  `nestjs-zod`'s `ZodValidationPipe`, both registered globally in
  `apps/api/src/main.ts`. The first only makes text storable: it drops NUL and
  replaces a lone surrogate half, which Postgres refuses. It keeps `<`, `>` and
  markup as typed and leaves a field named `…password` untouched, so whoever writes
  user text into HTML escapes it there
- Paginated list queries extend `paginationSchema` from `@oppenheimer/shared` (its bounds are
  `PAGINATION`); the mapper builds the page and its `meta`, with `toPageMeta` from
  `@oppenheimer/backend-core`, and the controller answers it
- A list the workspace grows is paged. One that something keeps small says so: a
  `GET` that answers a bare array on a `// Bounded: <why>` line, or
  `pnpm check:api-structure` fails it, and any other whole list as
  `apps/api/CONTRIBUTING.md`, section 3, says

## Responses

- What a route answers is a Zod schema in `packages/api-contracts/src/<module>/`,
  and its class in `dtos/*.response.dto.ts` is one line over it:
  `export class XResponseDto extends createZodDto(xResponseSchema) {}`. A class with
  fields of its own is refused by `pnpm check:practices` (`hand-written-response`)
- `.meta({ id: 'XResponseDto' })` names the schema in the document and in the generated
  client. Keep the name when you move one: the clients import it
- An instant is `instantSchema`, an ISO string, so a mapper calls `.toISOString()`

## Rate limiting

A route with a `@Throttle` of its own must document its 429 (`RATE_001`). The global
limit is not repeated on every route: `apps/docs/docs/errors.md` says any route can
answer it.

Apply `@Throttle()` on public-facing endpoints:

| Endpoint        | Limit  |
| --------------- | ------ |
| Register        | 5/min  |
| Login           | 10/min |
| Forgot password | 3/min  |

The `/api/auth/*` routes never reach the NestJS `ThrottlerGuard` (Better Auth
mounts them on the HTTP adapter first), so their limits live in Better Auth's
own `rateLimit` block (`auth/infrastructure/auth-rate-limit.util.ts`), stored
in the `rateLimit` table so they hold across replicas. It is on everywhere but
under `NODE_ENV=test`, and `AUTH_RATE_LIMIT_ENABLED=false` switches it off (the
e2e stack does).

**The tracker is keyed on the credential, not the IP.**
`CredentialThrottlerGuard` (`src/throttling/`) is the app's `APP_GUARD`. It
derives the bucket from what the request presents, **without verifying it** —
no database, no Better Auth — because a limiter that resolved credentials first
would do its work before deciding whether to shed the request
(`CredentialScopePort.rateLimitKey`):

- a bearer or `x-api-key` → `cred:<sha256 prefix>`, one bucket per secret (a
  host's single-use assertion is bucketed by the host it resolves to, a session
  token by the token, signed or not);
- a Better Auth session cookie whose signature verifies → the same bucket as
  its token as a bearer, one per signed-in browser rather than one per office
  NAT (`rateLimitKey` answers `session:<digest>` for it, which the auth-failure
  brake skips);
- otherwise the user id (when applied after authentication), then the IP.

The default IP tracker is wrong for every machine caller — a relay forwards
many callers' traffic from one address, so an IP bucket is shared by all of
them and the per-route number describes nothing anybody intended.

A digest bucket costs nothing to open, so the brake on made-up credentials is
the **auth-failure budget** (`AUTH_FAILURE_LIMITER`, bound in `throttling`):
every refused credential (`TOKEN_003`) counts against its source IP, and past
`RATE_LIMIT_AUTH_FAILURES` (30 by default) in `RATE_LIMIT_AUTH_FAILURE_WINDOW_SECONDS`
that IP's bearer requests are refused with `RATE_001` for
`RATE_LIMIT_AUTH_FAILURE_BLOCK_SECONDS` before any lookup (the `throttling`
config section) — except a credential that recently succeeded, so one broken
client does not lock out the others behind its address.

**Counters live in Redis** (`RedisThrottlerStorage`), because the in-memory
default multiplies every limit by the replica count without saying so. It
increments atomically in one round trip, and **fails open** if Redis is
unreachable: a limiter must not be a second thing that can take the API down.

## Versioning

All routes use URI versioning with `@Version('1')`. The default version is `v1`.

## Logging

Request logging comes from `LoggingModule` in `@oppenheimer/backend-core`
(`nestjs-pino` with hardened defaults), imported once in `AppModule`.

- **Never log headers, query strings, or request bodies.** They routinely carry
  session cookies, bearer tokens, and personal data. The module's serializers
  drop them (and redact credential headers as a backstop) — log only the
  specific fields a handler knows are safe.
- **Structured fields, one object per line.** Nest prints one line per
  argument, so `logger.log('Saved', { taskId })` emits two lines. Hoist fields
  to the top level of a single object instead:

  ```typescript
  // WRONG — two log lines; fields never attach to the message
  this.logger.log("Saved task", { taskId });

  // CORRECT — one JSON line with searchable top-level fields
  this.logger.log({ message: "Saved task", taskId });
  ```

- **An event worth searching for has a typed builder** in
  `application/<subject>-log.factory.ts`, with a literal `message` and a
  parameter for each field that may be logged. Copy
  `automations/application/runs/automation-run-log.factory.ts`. Which events those
  are: `apps/api/CONTRIBUTING.md`, section 9.

- **Errors pass the stack as the second argument, through `loggedStack`.**
  Passing the error object itself loses the trace, and a raw stack or message
  can quote a bound value or a model provider's answer. `loggedStack(error)` and
  `loggedError(error)` (`@oppenheimer/backend-core`) cap the text and leave that
  out:

  ```typescript
  this.logger.error(
    { message: "Subscription sync failed", subscriptionId },
    loggedStack(error),
  );
  ```

- **Correlation ids are opened in middleware.** `RequestContextMiddleware`
  (applied to every route in `AppModule.configure`) opens the
  `RequestContextService` scope before any guard runs, so a 401/403/429 carries
  a `correlationId` too. The id is pino's `req.id` and is echoed as the
  `x-correlation-id` response header: a client's header is honoured only when it
  is 1–64 characters of `[A-Za-z0-9._:-]`, otherwise a UUID replaces it. Log
  the validated id, never the raw header.
- **User context is automatic.** `UserContextInterceptor` attaches `userId`
  (and the credential's effective `scopes`) to the request log context once the
  auth guards resolve — never add them by hand, and never log emails or names.
- **`/api/auth/*` is logged through Better Auth's `middleware` option** on
  `BetterAuthModule.forRoot` in `AppModule`. Better Auth mounts its handler
  onto the HTTP adapter before Nest binds consumer middleware, so the main
  request logger cannot see those routes — keep that option wired.
- **SQL query logging is opt-in** via `DB_LOG_QUERIES=true`, off by default
  because it buries every other line under a wall of SELECTs. Even when
  enabled, `TypeOrmQueryLogger` drops bound parameters — they carry user data.
