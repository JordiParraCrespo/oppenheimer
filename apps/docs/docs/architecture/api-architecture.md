---
sidebar_position: 3
---

# API Architecture

The NestJS API (`apps/api`) is a **Domain-Driven Hexagon**: dependencies point
inward, each use case is a vertical slice, and everything that talks to the
outside world does so through a port.

:::info The contract is in the repository, and it is checked
`apps/api/ARCHITECTURE.md` is the source of truth for how a module is cut —
the closed set of layer directories, what each may hold, and what a file in it
may be called. It is executable as `pnpm check:api-structure`, with the import
rules in `apps/api/.dependency-cruiser.cjs` (`pnpm arch`) beside it. How the code
in a file is written is held by `pnpm check:practices`, as far as a script can
tell.

This page describes what the API *does*. It deliberately does not restate that
table: a second copy would drift from the one CI enforces.

Every module has that shape. The places that still break one of its rules are
listed with their reason in the check's own ledger, and
`apps/api/SCORECARD.md` counts them, before and after the refactor. To add or
change code, start from `apps/api/CONTRIBUTING.md`: for each kind of change it
names the file to copy, the check that holds it and what is only partly
adopted. `admin/` and `organizations/`, the delegating Better Auth façades,
are cut like the rest: a port and a gateway in `infrastructure/` for Better
Auth, and one use-case slice per operation. See `apps/api/AGENTS.md`.
:::

## Module structure

Every module under `src/` is cut the same way, and a directory appears only
once it has something to hold:

```
apps/api/src/<module>/
├── domain/              # aggregates, value objects, events, errors — pure
├── database/            # ORM model, repository port, TypeORM adapter, the mapper between rows and domain
├── infrastructure/      # ports + adapters for everything else outside
├── commands/<use-case>/ # a write: command, handler, controller, request DTO
├── queries/<use-case>/  # a read: query, handler, controller
├── application/         # needs ports, is not a use case
├── dtos/                # the response contracts it publishes, and the mapper that builds them
├── guards/ decorators/ interceptors/   # inbound adapters
├── probes/              # liveness / readiness, for modules that have them
├── modules/<part>/      # smaller modules, each cut like this one, in one too large to read
├── <module>.di-tokens.ts
└── <module>.module.ts
```

There is **no `services/` directory**, and no service at a module root. A thing
is domain logic, a port, an adapter, or a use case.

## Auth module

Authentication is handled by [Better Auth](https://www.better-auth.com/),
mounted into NestJS via [`@thallesp/nestjs-better-auth`](https://github.com/ThallesP/nestjs-better-auth).
The Better Auth instance lives in `auth/infrastructure/better-auth.config.ts` and is registered in
`AppModule` with `BetterAuthModule.forRoot({ auth, … })`, the library's module
under a name that does not clash with the app's own `AuthModule`.

### Configuration (`auth/infrastructure/better-auth.config.ts`)

| Feature            | Setup                                                                 |
| ------------------ | --------------------------------------------------------------------- |
| Database           | Native Postgres adapter over a `pg` pool of its own (`DB_AUTH_POOL_MAX`) |
| Email / password   | `emailAndPassword` with `sendResetPassword` → BullMQ email queue      |
| Email verification | `emailVerification.sendVerificationEmail` → BullMQ email queue        |
| Social providers   | Google + GitHub (`socialProviders`), enabled when env vars are set    |
| Custom user fields | `firstName`, `lastName`, `role`, `isActive` (additional fields)       |
| Welcome email      | `databaseHooks.user.create.after` → BullMQ email queue                |
| Sign-up            | the same hook raises `CompleteSignUpCommand`: the default role and the personal workspace |

### Endpoints

Better Auth exposes its own handler under `/api/auth/*` (sign-in/up, sign-out,
OAuth callbacks, password reset, email verification, session). Sessions are
**cookie-based**: an httpOnly cookie on the web.

### Sessions & guards

The library's own guard is disabled (`disableGlobalAuthGuard: true`). A
protected controller opts in with the app's `ApiAuthGuard`, which accepts a
session cookie, an API token or an OAuth token, and reads the caller with
`@CurrentUser()` and `@CurrentSession()`. Two guards are global: the rate
limiter, and `ScopesGuard`, which refuses a scoped credential on a route that
declares no scope.

### Authorization

Roles decide what a person may do (`@CheckPolicies`), scopes what a credential
may do (`@RequireScopes`). A route declares both. One that needs no role says
so with `@NoPolicy('<why>')`, and one with no scope is reachable from a browser
session only:

```typescript
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class FindUserByIdHttpController {
  @Get(':id')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'User' })
  @RequireScopes('users:read')
  async findOne() { ... }
}
```

Permissions come from the roles stored in the database. The `roles` module
builds them into one CASL ability per request; `packages/shared` holds the
helper that does it and what the system roles are seeded with. The `role` on
the user's own row gates Better Auth's admin plugin and joins that set.

## Users module

`users/` is the reference implementation of the contract — read it when a
shape is unclear.

### Mapper

`UserMapper` implements `Mapper<UserEntity, UserOrmEntity, UserResponseDto>`:

- `toPersistence()` — domain entity → ORM record, writing only app-owned columns
- `toDomain()` — ORM record → domain entity
- `toResponse()` — domain entity → response DTO, never leaking sensitive fields

It is still one class at the module's root. New mappers are split by the layer they
serve, as in `projects/`: `database/project.mapper.ts` for rows and
`dtos/project-response.mapper.ts` for the answer.

### Routes

Each is its own slice under `commands/` or `queries/`, with one controller:

| Route                      | CASL policy | Slice                            |
| -------------------------- | ----------- | -------------------------------- |
| `GET /v1/users`            | manage User | `queries/find-users/`            |
| `GET /v1/users/:id`        | read User   | `queries/find-user-by-id/`       |
| `GET /v1/users/me`         | —           | `queries/get-me/`                |
| `GET /v1/users/me/permissions` | —       | `queries/get-my-permissions/`    |
| `PATCH /v1/users/:id`      | update User | `commands/update-user/`          |
| `DELETE /v1/users/:id`     | delete User | `commands/delete-user/`          |
| `DELETE /v1/profile`       | —           | `commands/delete-own-account/`   |

## Authentication & sessions

Authentication is handled by [Better Auth](https://better-auth.com) (mounted via
`@thallesp/nestjs-better-auth`), not a custom JWT service. Sessions are
**cookie-based** — the API sets an httpOnly session cookie; there is no
app-managed access/refresh token pair. Better Auth also provides:

- **Super-admin** (`admin` plugin): list/ban/impersonate users, set roles,
  revoke sessions — gated by the `superadmin` / `admin` roles under
  `/api/auth/admin/*`.
- **Organizations, members & invitations** (`organization` plugin): sign-up
  gives the account the default role and its personal workspace, one
  organization it owns. That step is best effort; an account it did not land
  for makes its workspace from onboarding. Invitations are emailed via the
  queue.
- **Workspaces** (org plugin teams): `team` / `teamMember`, scoped to an org.

CASL remains the authorization engine for the app's own REST routes (see the
roles/RBAC docs); Better Auth's plugin roles only gate the `/api/auth/*` surface.

## Event-driven processing

Domain events are raised by aggregates and staged on a **transactional
outbox** by the repository, inside the same transaction as the write — so the
state change and the events it owes commit or roll back together:

```
UserEntity.delete() raises UserDeletedDomainEvent
  → repository stages it on the outbox in the same transaction
  → commit → relay delivers it → every @OnEvent handler of that event
```

The relay claims due rows with `FOR UPDATE SKIP LOCKED`, so concurrent API
replicas lease disjoint rows. Delivery failures retry with backoff and park as
`failed` rather than being dropped; a handler's own failure counts as one only
when it is declared with `{ suppressErrors: false }`, since Nest swallows it
otherwise. BullMQ still owns retries, delayed jobs and
concurrency for the queued work itself; the outbox solves only the one thing it
cannot — atomicity with the database transaction.

## Error catalog

Each module declares its errors in `domain/<module>.errors.ts` and throws each
entry as a named class, an `AppError` built by `namedCatalogErrors`
(`@oppenheimer/backend-core`) in `application/<module>-errors.factory.ts`. The global `AllExceptionsFilter`
renders every one as an **RFC 7807 problem document** served as
`application/problem+json` — see the [error reference](../errors.md) for the
full catalog and the response shape.

```typescript
// domain/user.errors.ts — the catalog message is the problem *title*
export const UserErrors = {
  NOT_FOUND: { code: "USER_001", message: "User not found", httpStatus: 404 },
} as const satisfies Record<string, ErrorDefinition>;

// a handler — what varies per request is the problem *detail*
throw new UserNotFoundError({ detail: `No user with id ${id}` });
```

Document the failure on the endpoint so it reaches the OpenAPI document and the
generated client:

```typescript
@ApiProblemResponse({ status: 404, description: 'User not found', code: 'USER_001' })
```

## Health checks

| Route         | Type      | Checks                                                       |
| ------------- | --------- | ------------------------------------------------------------ |
| `GET /health` | Liveness  | None: the process answers                                    |
| `GET /ready`  | Readiness | PostgreSQL `SELECT 1` and Redis `PING`, each in its deadline |

Both readiness checks run concurrently under `withDeadline`
(`HEALTH_DATABASE_TIMEOUT_MS`, `HEALTH_REDIS_TIMEOUT_MS`): the database check is
a `SELECT 1` on the application's own pool, the Redis check a `PING` on the
shared connection. The body says one word per dependency; the reason is logged.

## Bootstrap order (`main.ts`)

1. Pino logger (structured JSON, pretty-print in dev)
2. Helmet (security headers)
3. CORS (origin from `app.frontendUrl`)
4. Global prefix `/api`
5. URI versioning (`v1`)
6. Global pipes: `SanitizePipe`, `ZodValidationPipe`
7. Swagger at `/api/docs`
8. Bull Board at `/admin/queues`

## Configuration

One Zod-validated factory per concern, listed in `apps/api/src/config/index.ts`.
Every variable is documented in the root `.env.example`; these are the ones a
first deployment meets:

| Config     | Key env vars                                                                           |
| ---------- | -------------------------------------------------------------------------------------- |
| `app`      | `PORT`, `NODE_ENV`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `FRONTEND_URL`, `TRUST_PROXY` |
| `database` | `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`                      |
| `redis`    | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_DB`                               |
| `email`    | `EMAIL_PROVIDER`, `EMAIL_FROM`, `SMTP_*`, `RESEND_API_KEY`                             |
| `oauth`    | `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`                                   |
| `storage`  | `STORAGE_PROVIDER`, `UPLOAD_DIR`, `S3_*`                                               |
