# @oppenheimer/backend-error-reporting

## 0.2.0

### Minor Changes

- 3b73d6f: The API reports errors to Sentry when `SENTRY_DSN` is set.

  - `@oppenheimer/backend-error-reporting` (new): the `ErrorReporter` port,
    its Sentry driver and a no-op, `initErrorReporting` (run before Nest so
    HTTP, Express, Postgres, ioredis and BullMQ are traced) and
    `ErrorReportingModule`. Every event is scrubbed: no body, cookie, token or
    secret-named parameter, and the user reduced to an id.
  - `@oppenheimer/backend-core`: `AllExceptionsFilter` reports every 5xx, an
    unforeseen one as an error and a curated one as a warning grouped by its
    code, with the route, the user and the workspace.
  - `@oppenheimer/api`: a BullMQ job out of retries is reported, whichever
    processor ran it; a bot turn that threw outside the catalog, or that the
    engine failed without a kind, is reported with its bot, provider and model.
    `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` and
    `SENTRY_TRACES_SAMPLE_RATE` are new; the dev deployment sets the release to
    its commit. The unused `@sentry/nestjs` dependency moves into the package.

- 7094ed7: Sentry no longer receives what an error says. An exception's message, its
  causes', the event's and a breadcrumb's are withheld, since any of them can
  quote a prompt, a provider's answer or a key. So is free text in extras and
  breadcrumb data, a stack frame the SDK read out of a message, the query of a
  traced URL and the arguments of a traced Redis command (a queued job's
  data). The type, the stack, the tags and the correlation id still arrive;
  the message is in the API's log, on the failed job or on the bot's turn.

  The public answer of a failed ChatGPT sign-in, Slack or voice call no longer
  repeats the network error's own words. It says who could not be reached, and
  the log keeps the cause.

### Patch Changes

- ac41a71: `@oppenheimer/backend-ddd/paging` is the cursor contract on its own:
  `CursorCodec`, `keysetCursorOf`, `listCursorOf`, `isPrintedTimestamptz` and
  their types, with no TypeORM behind them. The API's nine cursor policies import
  it, so no domain file loads TypeORM through the package's root, and
  `backend-core` and `backend-error-reporting` take what they need from
  `/domain`, so requiring either no longer loads TypeORM. The root and
  `/persistence` export what they did, as the same bindings, and every cursor is
  encoded, decoded and refused as before.
- fe891c1: Sentry no longer reports each attempt of a queued job as its own unhandled
  issue. Sentry's NestJS SDK wraps every BullMQ `@Processor` and captured every
  throw from it: each attempt BullMQ retries, and each `DelayedError` or
  `RateLimitError` a worker throws to wait (OPPENHEIMER-API-5: four events from
  one bot summary job retrying through a provider overload). Those captures are
  dropped in `beforeSend`.

  A job that fails for good is still reported once, grouped by queue and job.
  That report is now made with a fresh error carrying the job error's name,
  message, stack and cause. Before, the SDK had already captured the worker's
  own error and skipped the report.

- Updated dependencies [7673d0a]
- Updated dependencies [68c03d7]
- Updated dependencies [2f74190]
- Updated dependencies [d26797d]
- Updated dependencies [8d6295f]
- Updated dependencies [d1262be]
- Updated dependencies [ec69b4a]
- Updated dependencies [afa7db7]
- Updated dependencies [ac41a71]
- Updated dependencies [b056766]
- Updated dependencies [85c11ad]
- Updated dependencies [2a5ca26]
- Updated dependencies [3fdc2ce]
- Updated dependencies [1704898]
- Updated dependencies [cafbb53]
- Updated dependencies [64ce439]
- Updated dependencies [e7c1083]
- Updated dependencies [d5aeec3]
- Updated dependencies [5c404cf]
- Updated dependencies [5aab64b]
- Updated dependencies [22b5c58]
  - @oppenheimer/backend-ddd@0.4.0
