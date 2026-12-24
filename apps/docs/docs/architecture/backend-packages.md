---
sidebar_position: 2
---

# Backend Packages

The backend is split into reusable packages under `packages/backend/`. There are two kinds. Some are libraries (`core`, `ddd`, `authz`…): they export building blocks. The others (`email`, `storage`, `cache`, `llm`) follow a **pluggable service pattern**: an abstract class defines the interface, concrete implementations provide behavior, and a `@Global` DynamicModule with a factory reads config to select the active implementation at runtime.

## `@oppenheimer/backend-core`

Cross-cutting concerns shared across all NestJS apps.

| Export                                     | Purpose                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `AppError`                                 | Catalog error — an `HttpException` carrying a `code`, a stable title and a per-occurrence `detail`                   |
| `requireFound`                             | The value in an `Option` lookup, or its named class or catalog entry raised when there is none                       |
| `namedCatalogErrors`                       | A named class for every entry of a catalog, and `raise` for an entry chosen while running                             |
| `loggedError`, `loggedStack`               | What a log says of a caught error: capped, without what a database or a model provider quoted                         |
| `UpstreamLimiter`, `fetchUpstream`         | One exchange per system we call, and the one bounded `fetch` inside it                                                |
| `AllExceptionsFilter`                      | Global filter rendering every exception as an [RFC 7807 problem document](../errors.md) (`application/problem+json`) |
| `ProblemDetailsDto` / `ApiProblemResponse` | Swagger model + decorator for documenting error responses                                                            |
| `RequestContextMiddleware`                 | Opens the request's correlation ID (`RequestContextService`, from `@oppenheimer/backend-ddd`) before guards run, echoed as `x-correlation-id` |
| `SanitizePipe`                             | Drops the characters Postgres refuses (NUL, lone surrogates) from request text; markup and passwords are kept as typed |
| `toPageMeta`                               | A paginated response's `meta` (`total`, `page`, `limit`, `totalPages`) from a repository's `Paginated` result        |
| `PaginatedResponseDto(Item, Meta)`         | Base class for a paginated response DTO's `data` / `meta` properties; the subclass keeps its own OpenAPI name        |

The global validation pipe is `nestjs-zod`'s `ZodValidationPipe`, registered in `apps/api/src/main.ts`. The pagination query schema is `paginationSchema` from `@oppenheimer/shared`, and the mapper interface (`toPersistence` / `toDomain` / `toResponse`) is `@oppenheimer/backend-ddd`'s.

### Usage in `app.module.ts`

```typescript
import {
  AllExceptionsFilter,
  RequestContextMiddleware,
} from "@oppenheimer/backend-core";

@Module({
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule implements NestModule {
  // Middleware, not an interceptor: guards run before interceptors, and a
  // guard's 401/403/429 must carry the correlation id too.
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes("*");
  }
}
```

## `@oppenheimer/backend-email`

Pluggable email service with React Email templates.

### Implementations

| Class                    | When to use                                                |
| ------------------------ | ---------------------------------------------------------- |
| `ConsoleEmailService`    | Development — logs email content to console                |
| `NodemailerEmailService` | SMTP — renders React templates, sends via nodemailer       |
| `ResendEmailService`     | Production — renders React templates, sends via Resend API |

### Templates

Located in `src/templates/`, built with `@react-email/components`:

- `password-reset.tsx` — Reset button + fallback link
- `email-verification.tsx` — Verify button + fallback link
- `welcome.tsx` — Welcome message with user's name
- `action-email.tsx` — the one-link layout behind `sendAction`, which the API
  fills with its own copy for product notices (a host paired, a host on a new
  network)

### Configuration

Set `EMAIL_PROVIDER` to `console`, `nodemailer`, or `resend`.

```typescript
import { EmailModule } from "@oppenheimer/backend-email";

@Module({
  imports: [EmailModule.register()],
})
export class AppModule {}
```

## `@oppenheimer/backend-cache`

Redis cache abstraction. Values are JSON, and every key is written under a
prefix (`cache:` by default) so the cache never mixes with BullMQ's `bull:*` or
the rate limiter's `throttle:*` in the same database.

| Method                                    | For                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `get`, `mget`, `set`, `del`, `getOrSet`   | Cache-aside: a value computed on a miss                                |
| `setIfAbsent`, `take`, `delIfEqual`       | Claims: something that happens once, a ticket, a lock (`acquireLock`)  |
| `setMax`, `incrementBy`, `setWithinLimit` | Counters and caps every replica shares                                 |

Build a key with `cacheKey<T>(namespace, ...parts)`, which ties it to what it
holds. Every write takes a lifetime in seconds. `getOrSet` is single-flight per
process: concurrent callers for one key share one `load`, and a `del` on any
replica keeps a load that was already running from being stored. There is no
flush: the database also holds queued jobs and rate-limit counters. The
signatures are in the package's `cache.service.ts`.

The module never owns a connection; it is handed the API's shared
`REDIS_CLIENT` (`apps/api/src/redis/`), which is closed on shutdown:

```typescript
import { CacheModule } from "@oppenheimer/backend-cache";

@Module({
  imports: [
    CacheModule.registerAsync({
      inject: [REDIS_CLIENT],
      useFactory: (client: Redis) => ({ client, keyPrefix: "cache:" }),
    }),
  ],
})
export class AppModule {}
```

## `@oppenheimer/backend-llm`

The API binds this one-call LLM client from the `LLM_*` settings and uses it for
short, best-effort calls such as naming a session. See the package README
(`packages/backend/llm/README.md`).

## `@oppenheimer/backend-agents`

The engines a bot's turn runs on: one `BotEngine` port, with the Claude Agent
SDK behind providers `anthropic`, `glm` and `deepseek` and the OpenAI Agents SDK behind
`openai`, `chatgpt`, `xai` and `gemini`. A turn that asks for `engine: 'own'`
runs on Oppenheimer's own loop instead. That loop is a package outside
`packages/backend`, `@oppenheimer/agents-sdk`: `runBotTurn(turn, host, signal)`
runs one turn in a browser or in Node, with no dependency at all. The API is
one host of it. `@oppenheimer/backend-agents/sdk` and
`@oppenheimer/backend-engine` re-export it under the names it had before.
`createBotEngine().run(request)` streams the turn as plain events
(text, tool steps, usage, one `done`); the key is passed per call and never
read from the environment. `FakeBotEngine` replays scripted turns for tests.
See the package README (`packages/backend/agents/README.md`) and
`product/design/bots/bots.md` §2.

## `@oppenheimer/backend-storage`

File storage abstraction with local filesystem and S3 implementations.

| Method   | Signature                                                              |
| -------- | ---------------------------------------------------------------------- |
| `upload` | `upload(file: Buffer, key: string, mimeType: string): Promise<string>` |
| `download` | `download(key: string): Promise<Buffer>`                             |
| `delete` | `delete(key: string): Promise<void>`                                   |
| `getUrl` | `getUrl(key: string, expiresIn?: number): Promise<string>`             |

`upload` resolves to the key on every back-end. Persist the key, never a URL,
and resolve it with `getUrl` when responding: S3 signs the URL for `expiresIn`
seconds, the local back-end answers `<publicUrl>/uploads/<key>`. The API serves only
`avatars/` there; any other local file is read with `download` behind a
guarded route. `download` rejects with `StoredFileMissingError` when nothing is
stored under the key, whichever back-end is selected.

Set `STORAGE_PROVIDER` to `local` or `s3`.

```typescript
import { StorageModule } from "@oppenheimer/backend-storage";

@Module({
  imports: [StorageModule.register()],
})
export class AppModule {}
```

## Queues

BullMQ is not a package: every queue is registered once, in the API's
`src/queue/queue.module.ts`, and the Bull Board dashboard is mounted by
`setupBullBoard` (`src/queue/infrastructure/bull-board.util.ts`) from
`main.ts`, at `/admin/queues`, behind Basic auth.

## CJS compatibility

All backend packages export both ESM and CJS:

```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "require": "./dist/index.js"
    }
  }
}
```

This is required because NestJS runs in CommonJS mode.
