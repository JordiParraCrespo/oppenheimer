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
| `AllExceptionsFilter`                                     | Global filter rendering every exception as an RFC 7807 problem document, and reporting every 5xx not marked `reported: false` (`@oppenheimer/backend-error-reporting`) |
| `loggedError`, `loggedStack`, `rootCauseOf`                | What a log says of a caught error, and the cause at the end of its chain: capped, and without what a database or a model provider quoted. An error answers for its own text with `logText()` |
| `ProblemDetails`, `InvalidParam`                          | The problem-document contract the filter renders                        |
| `ProblemDetailsDto`, `ApiProblemResponse`                 | Swagger model + decorator for documenting failures                      |
| `SanitizePipe`                                            | Global pipe that makes request text storable: drops NUL, repairs lone surrogates. It keeps markup as typed (escape where text is written into HTML) and leaves passwords untouched |
| `RequestContextMiddleware`                                | Opens the per-request correlation id before guards run (backend-ddd's `RequestContextService`) |
| `LoggingModule`                                           | Hardened request logging (`nestjs-pino`): no headers/query/bodies, `userId` + credential scopes on every line; with `file`, also JSON lines to that file for a log shipper |
| `createAuthRouteLoggingMiddleware`                        | Request logging for Better Auth routes (its `middleware` option)        |
| `toPageMeta`, `PageMeta`                                  | A paginated response's `meta` from a repository's `Paginated` result    |
| `likeContains`                                            | An `ILIKE` contains-pattern with the term's `%`, `_` and `\` escaped     |
| `escapeLike`                                              | The same escaping alone, for a pattern the SQL builds around the term    |
| `ifMatchVersion`                                          | The version an `If-Match` header names, or null                         |
| `isUploadTooLarge`                                        | Whether a refused upload was over its limit, as multer or Nest says it  |
| `accountOfIdToken`                                        | The account an ID token from Google's token endpoint names, or null     |
| `secretBucket`                                            | A limiter's bucket for a key or a token: a digest, never the secret     |
| `requestMemo`                                             | One in-flight computation per key per request, shared by every caller   |
| `MetricsModule.forRoot`, `METRICS_REGISTRY`               | The application's own Prometheus registry (global), with process metrics |
| `createMetricsProvider`, `InjectMetric`, `ModuleMetrics`  | Declare a module's counters, gauges and histograms; inject them by name |
| `HttpMetricsModule.register`, `httpMetricRoute`           | `http_requests_total` / `http_request_duration_seconds` by route group  |
| `UpstreamLimiter`, `upstreamRateLimitOf`                  | The one exchange per system we call: in-flight cap, shared pause, budget, rate refusals as the module's own 429 (`.agents/rules/integrations.md`) |
| `fetchUpstream`                                           | The one `fetch` inside that exchange: a total deadline, a body cap and the caller's cancellation, the body read before it answers |
| `untilAborted`                                            | What some work answers, or the signal's reason once it aborts: only this caller's wait stops, and the work goes on for whoever shares it |
| `GoogleOAuthClient`                                       | A Google grant (Gmail, the calendar) over both: consent, tokens, and every call made with them |
| `Time`, `Duration`                                        | Immutable instants and elapsed spans in checked whole milliseconds; a day is 24 elapsed hours |
| `Clock`, `systemClock`, `FakeClock`                       | Where now comes from: `Clock` is the injection token, `FakeClock` moves only when told |
| `ClockModule`                                             | Binds `Clock` to the system clock, globally, once per application |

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
import { ClockModule, Duration, FakeClock, Time } from "@oppenheimer/backend-core";

const cutoff = this.clock.now().subtract(Duration.days(30)); // 30 × 24 elapsed hours, not calendar days
const since = cutoff.toDate(); // a fresh Date; Time.fromDate(d) copies on the way in

// the application imports `ClockModule` once; a handler takes `private readonly clock: Clock`
@Module({ imports: [ClockModule] })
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

A vendor is called through its limiter, and the bytes come in through
`fetchUpstream`. What the answer means stays with the adapter:

```ts
try {
  const { response, errorBody } = await this.limiter.exchange(
    bucket,
    () => fetchUpstream(url, { method: "POST", headers, body }, { timeoutMs, maxBytes, signal }),
    readRefusal, // only this vendor's words for "too many"
    cost,
    signal, // a call cancelled while it waits leaves the queue, unsent
  );
  if (errorBody !== null) throw refusalOf(response.status, errorBody);
  return parse(await response.text()); // rejects here when the body stalled, dropped or passed the cap
} catch (error) {
  if (error instanceof AppError) throw error; // the rate limit, or the refusal above
  // `detail` is public: our words, never the error's, which can quote the request. The log prints the cause.
  throw new VendorUnavailableError({ detail: "The vendor could not be reached", cause: error });
}
```

It never retries: whether a write is safe to send again is the caller's to
know. These calls do not go through it, each for a reason:

| Call | Why |
| --- | --- |
| `backend-llm`'s `postJson` | A package with no workspace dependency; it keeps the same deadline and cap itself |
| `agents-sdk`, `backend-agents` | A turn's answer is a stream read as it comes, and the turn owns its cancellation |
| `web_fetch` (`GuardedWebPageAdapter`) | Pins the connection to an address it checked, which `fetch` cannot; bounded by its own deadline and cap, and cuts a long page instead of refusing it |
| Resend, S3, SMTP, Sentry | The vendor's SDK owns the transport |
| `@oppenheimer/http-client` | Our own API, called from `opp` and the MCP server, neither of which loads Nest |

Who owns what under `src/upstream/`:

| Where | Owns | Never |
| --- | --- | --- |
| `src/upstream/*.ts` | What every system shares: the bounded fetch, the rate headers, the pause, the cap, the budget, the bucket of a secret whose owner is not known, and a wait that one caller can leave | Imports a provider's directory; what only a provider's body says comes in as the call's `RefusalReader` |
| `src/upstream/google/google-oauth.client.ts` | A Google grant: its config keys, the consent URL, the tokens, and the call that carries them | Decides what a quota refusal means |
| `src/upstream/google/google-quota.ts` | Google's buckets, its reasons for a quota refusal, and which bucket each one pauses | Sends a call |
| `src/upstream/google/google-id-token.ts` | The account an ID token names, read without checking its signature | Reads a token that did not come straight from Google's own token endpoint |

What Gmail and the calendar do not share stays in their gateways in `apps/api`:
the unit price of a call, the limiter's numbers, the API's own endpoints and
the error codes. `src/upstream/__tests__/generic-transport.spec.ts` fails when
the shared files reach a provider's.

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

A failed request is answered in two steps, each in its own file under
`src/filters/`, so what the client reads can be changed or tested without a
response, and what a failure does to the connection without the translation:

| File | Decides | Never |
| --- | --- | --- |
| `problem-details-of.ts` | Which document an exception becomes: its status, type, title, what of its message is safe to show, and the fields a schema refused | Touches a request, a response, a log or a report |
| `all-exceptions.filter.ts` | What happens to the request: the instance and correlation id, one log line and one report for a 5xx, `Retry-After`, sending the document, or cutting a stream whose headers are out | Reads an exception's message or body to build the document |

`AllExceptionsFilter.toProblemDetails(exception, context)` is the public way
in, for code outside Nest's router that writes the document itself. It answers
for the exception as given; only `catch` first takes out what a schema threw
from the pipe's exception, because it logs and reports that error too.

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
```

## Consumed by

`apps/api`, other `@oppenheimer/backend-*` packages.
