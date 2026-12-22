# @oppenheimer/backend-core

Cross-cutting NestJS primitives for the API: error model, exception filter,
the sanitization pipe, request-context plumbing, and paginated response
helpers. Depends on `@oppenheimer/backend-ddd`.

See `.agents/rules/nestjs-architecture.md` and `api-config.md` for how these are
wired into the API.

## What's inside

| Export                                                    | Purpose                                                                 |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| `AppError`, `ErrorDefinition`                             | Catalog error: code, stable title, per-occurrence detail                |
| `requireFound`                                            | The value in an `Option` lookup, or its named class or catalog entry    |
| `namedErrorClass`, `NamedAppErrorClass`                   | An `AppError` subclass of one catalog entry, named after its key        |
| `namedCatalogErrors`                                      | A named class for every entry of a catalog, and `raise` for one chosen at run time |
| `appErrorOf`, `AppErrorSource`                            | The error of a named class or a bare entry, for a helper that raises for its caller |
| `AllExceptionsFilter`                                     | Global filter rendering every exception as an RFC 7807 problem document, and reporting every 5xx (`@oppenheimer/backend-error-reporting`) |
| `loggedError`, `loggedStack`                               | What a log says of a caught error: capped, and without what a database or a model provider quoted. An error answers for its own text with `logText()` |
| `ProblemDetails`, `InvalidParam`                          | The problem-document contract the filter renders                        |
| `ProblemDetailsDto`, `ApiProblemResponse`                 | Swagger model + decorator for documenting failures                      |
| `SanitizePipe`, `KeepsMarkup`                             | Input sanitization pipe; `@KeepsMarkup()` on a request DTO whose body carries code or transcript text keeps it as sent |
| `RequestContextMiddleware`                                | Opens the per-request correlation id before guards run (backend-ddd's `RequestContextService`) |
| `LoggingModule`                                           | Hardened request logging (`nestjs-pino`): no headers/query/bodies, `userId` + credential scopes on every line; with `file`, also JSON lines to that file for a log shipper |
| `createAuthRouteLoggingMiddleware`                        | Request logging for Better Auth routes (its `middleware` option)        |
| `toPageMeta`, `PageMeta`                                  | A paginated response's `meta` from a repository's `Paginated` result    |
| `PaginatedResponseDto(Item, Meta)`                        | Base class for a paginated response DTO's `data` / `meta`               |
| `likeContains`                                            | An `ILIKE` contains-pattern with the term's `%`, `_` and `\` escaped     |
| `requestMemo`                                             | One in-flight computation per key per request, shared by every caller   |
| `MetricsModule.forRoot`, `METRICS_REGISTRY`               | The application's own Prometheus registry (global), with process metrics |
| `createMetricsProvider`, `InjectMetric`, `ModuleMetrics`  | Declare a module's counters, gauges and histograms; inject them by name |
| `HttpMetricsModule.register`, `httpMetricRoute`           | `http_requests_total` / `http_request_duration_seconds` by route group  |
| `Time`, `Duration`                                        | Immutable instants and elapsed spans in checked whole milliseconds; a day is 24 elapsed hours |
| `Clock`, `systemClock`, `FakeClock`                       | Where now comes from: `Clock` is the injection token, `FakeClock` moves only when told |

## Usage

```ts
import { AppError, requireFound, toPageMeta } from "@oppenheimer/backend-core";

// The catalog message titles the problem type; `detail` describes this request.
throw new AppError(UserErrors.NOT_FOUND, { detail: `No user with id ${id}` });

// The same error for an empty lookup, in one line.
const user = requireFound(await repo.findOneById(id), UserErrors.NOT_FOUND, {
  detail: `No user with id ${id}`,
});

// A list response's meta from the repository's page.
return { data: page.data.map(toResponse), meta: toPageMeta(page) };
```

`Time`, `Duration` and `Clock` are the classes of `@oppenheimer/shared/time`,
re-exported; here they throw this package's argument exceptions. Time is read
from a clock, so a test can pin it:

```ts
import { Clock, Duration, FakeClock, systemClock, Time } from "@oppenheimer/backend-core";

const cutoff = Time.now().subtract(Duration.days(30)); // 30 × 24 elapsed hours, not calendar days
const since = cutoff.toDate(); // a fresh Date; Time.fromDate(d) copies on the way in

// a module binds the token; a handler takes `private readonly clock: Clock`
@Module({ providers: [{ provide: Clock, useValue: systemClock }] })
export class SomeModule {}

// its spec passes a clock that moves only when told
const clock = new FakeClock(Time.fromDate(new Date("2026-01-01T00:00:00Z")));
clock.advance(Duration.hours(1));
Time.now(clock); // 2026-01-01T01:00:00.000Z
```

A `Time` stays inside the `Date` range and a `Duration` inside
`Number.MAX_SAFE_INTEGER` milliseconds; anything outside throws
`ArgumentOutOfRangeException`, and a non-finite or fractional-millisecond input
`ArgumentInvalidException` (both from `@oppenheimer/backend-ddd`), never a
wrapped or clamped value.

Metrics are declared next to what they measure and registered on the one
registry `MetricsModule.forRoot` binds:

```ts
const QueueMetrics: ModuleMetrics = {
  queue_jobs: { type: "gauge", help: "Jobs by queue and state", labelNames: ["queue", "state"] },
};

@Module({ providers: [...createMetricsProvider(QueueMetrics), QueueDepthSampler] })
export class QueueModule {}

// in the sampler
constructor(@InjectMetric("queue_jobs") private readonly jobs: Gauge) {}
```

Labels are closed sets. `HttpMetricsModule` labels a request by the **route
template** the router matched, mapped to a group by a policy the application
owns (at most 100 rules and 20 groups, or `register` throws), never by its URL;
everything unmatched is `other`. Every group and status class is created at
zero, a guard's refusal is counted, a connection the client dropped is
`aborted` and not timed, and each response is recorded once.

Responses look like this (see the [error reference](https://oppenheimer.dev/errors)):

```json
{
  "type": "https://oppenheimer.dev/errors#user_001",
  "title": "User not found",
  "status": 404,
  "detail": "No user with id 3f1c…",
  "instance": "/api/v1/users/3f1c…",
  "code": "USER_001",
  "correlationId": "2b4f…",
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
```

## Consumed by

`apps/api`, other `@oppenheimer/backend-*` packages.
