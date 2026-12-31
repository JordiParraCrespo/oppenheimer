# @oppenheimer/backend-core — Agent Instructions

Shared NestJS backend primitives: errors, exception filters, pipes,
interceptors, middleware, request helpers, and base services. Consumed by `apps/api` and
other backend packages.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) first, and the backend rules
> in [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md).

## Layout

```
src/
├── crypto/         # secrets at rest: the sealed-blob layout, and the config-keyed sealer modules bind to their own token
├── clock/          # ClockModule: binds Clock for the whole application
├── errors/         # error types + the RFC 7807 problem-document contract
├── filters/        # NestJS exception filters
├── database/       # SQL helpers that need no ORM (likeContains, escapeLike)
├── decorators/     # Swagger decorators (ApiProblemResponse)
├── dtos/           # Swagger models (ProblemDetailsDto)
├── logging/        # hardened nestjs-pino setup (LoggingModule + helpers, correlation ids)
├── metrics/        # Prometheus: the registry module, metric providers, HTTP request metrics
├── middleware/     # Nest middleware (RequestContextMiddleware)
├── pipes/          # validation & transform pipes
├── requests/       # request-scoped helpers, the version an `If-Match` header names, whether an upload was too large, and an IPv4 address out of its IPv6 form (`unmappedIpAddress`)
├── responses/      # paginated response helpers (toPageMeta)
├── services/       # shared base services
├── time/           # Time, Duration and Clock, re-exported from @oppenheimer/shared/time, with ddd's exceptions
├── upstream/       # calling systems we do not run: the bounded fetch, rate-limit signals, the shared pause, the concurrency cap, a wait one caller can leave, the bucket of a secret whose owner is not known, the Google OAuth client and the ID token reader Gmail and the calendar share
└── index.ts        # public surface
```

## Conventions

- Ships **CommonJS** (see `backend-packages.md`). Keep exports CJS-compatible.
- This is a **library** package (imported directly), not a pluggable service.
- **What it takes from ddd comes from `@oppenheimer/backend-ddd/domain`.** The
  root also loads TypeORM, which every consumer of this package
  would then load; `src/__tests__/loads-no-persistence.spec.ts` fails on it.
- Only export from `index.ts`; keep internal modules out of the public surface.
- **Errors are RFC 7807 problem documents.** `AllExceptionsFilter` renders every
  exception as `application/problem+json`; the wire type lives in
  `@oppenheimer/shared` (`ProblemDetails`) so clients share it. An error's catalog
  message is the stable problem `title` — per-request specifics belong in
  `AppError`'s `detail`/`extensions`, never interpolated into the message. When
  adding an error code, add a row to `apps/docs/docs/errors.md`: problem `type`
  URIs are anchors on that page.
- **An adapter sends through `fetchUpstream`, inside `UpstreamLimiter.exchange`.**
  It reads the body before it answers, so the limiter's slot and the deadline
  cover the last byte and the memory is bounded. A bare `fetch` there hands the
  slot back at the headers and lets a stalled body escape as a raw abort. Read
  `text()` or `bytes()` inside the same `try` that maps the call's failures.
- **Metric labels are closed sets.** A label value comes from a list the code
  owns (a route group, a queue name, an outcome), never from a request: an id,
  a path or a user turns one series into millions. `HttpMetricsModule` takes
  the route policy from the app and refuses one past its budget.

## Commands

```bash
pnpm --filter @oppenheimer/backend-core build
pnpm --filter @oppenheimer/backend-core dev    # watch
```
