# @oppenheimer/backend-error-reporting

Where the API reports an error someone should look at, and the Sentry driver
behind it. With no `SENTRY_DSN` it is a no-op, so tests, local development and
`generate:openapi` need nothing.

## What's inside

| Export | Purpose |
| --- | --- |
| `initErrorReporting(options)` | Starts the Sentry SDK. Called first thing, before Nest loads (`apps/api/src/config/instrument.ts`), so HTTP, Express, Postgres, ioredis, BullMQ and Nest are traced. Import it from `@oppenheimer/backend-error-reporting/init`, which loads nothing of Nest; the root also exports it |
| `ErrorReportingModule.forRoot()` | Global module providing `ErrorReporter`: Sentry when started, a no-op otherwise |
| `ErrorReporter` | The port: `capture(error, context)`, `flush(timeoutMs)`, `enabled` |
| `ErrorReportContext` | Level, tags, extras, fingerprint, user id and workspace id of one report |
| `NoopErrorReporter` | The no-op driver, also a base for a test's recording fake |

## What reports what

| Reporter | Reports | Level |
| --- | --- | --- |
| `AllExceptionsFilter` (`backend-core`) | Every 5xx: an unforeseen error, or a curated one (an `AppError`, a framework 503) grouped by its code. Not one a person's own host causes by being offline or slow (`reported: false`), which is only logged | error / warning |
| `JobFailureReportingAdapter` (`apps/api/src/queue`) | A BullMQ job out of retries, or failed with `UnrecoverableError`, grouped by queue and job | error |
| `RunBotTurnCommandHandler` (`apps/api/src/bots-chat`) | A bot turn that threw outside the catalog, or that the engine failed without a kind (`other`) | error / warning |
| The SDK itself | Uncaught exceptions and unhandled rejections | fatal / error |

What the SDK captures from a `@Processor`'s `process()` is not sent
(`job-attempt-event.ts`, in `beforeSend`). It wraps every processor and
reports each throw as unhandled: each attempt BullMQ retries, and each
`DelayedError` or `RateLimitError` a worker throws to wait. That made one job
several issues (OPPENHEIMER-API-5). The SDK also skips a second capture of an
object it saw, so the adapter reports a job's last failure with a fresh error
carrying the same name, message, stack and cause
(`JobFailureMapper.toReportedError`).

Every report carries the request's correlation id (`correlation_id`), the same
id a 5xx hands the client and every log line carries.

## Privacy

`scrub-event.ts` runs on every event after every integration has added to it.

- **No message is sent**: not an exception's or its causes', not the event's,
  not a breadcrumb's. Each reads `[redacted]`, since a message can quote a
  prompt, a provider's answer or a key and no pattern tells those from other
  text. An issue shows the error's type, stack and tags. What it said is in
  the API's log under the report's `correlation_id`, on the job in Bull Board
  under `jobId`, or on the bot's turn under `bot.turn_id`.
- A stack is parsed from its trailing frames alone (`stack-frames.ts`). The SDK
  would also read frames out of the message a stack opens with, and attach the
  source of the files they name. A frame whose `line:column` a message quotes
  is dropped too, for a message that ends with a pasted stack. One case is left:
  a message that ended with a pasted frame and was reworded after its stack was
  made still sends that frame's function and file names and the source there.
- An `extra`, like a breadcrumb's data, keeps numbers, booleans, ids (`jobId`),
  HTTP methods and scrubbed URLs. Any other text reads `[redacted]`. Console
  breadcrumbs are dropped.
- No request body, cookie, `Authorization` or API-key header, no query
  parameter whose name says it is a secret, and the user reduced to an id.
- A trace's request headers and caller addresses are withheld, its URLs lose
  their query, and its Redis commands their arguments: a
  queue adds a job with a script whose arguments are the job's data.

## Usage

```ts
// main.ts, first import
import './config/instrument';

// app.module.ts
imports: [ErrorReportingModule.forRoot(), ...]

// anywhere
constructor(private readonly reporter: ErrorReporter) {}
this.reporter.capture(error, { level: 'warning', tags: { 'queue.name': name } });
```

Configuration is `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` and
`SENTRY_TRACES_SAMPLE_RATE` in the root `.env.example`.
