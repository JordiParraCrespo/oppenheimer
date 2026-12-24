# @oppenheimer/backend-llm

## 0.3.0

### Minor Changes

- baf4c2c: One rate-limit type for both model stacks.

  - `@oppenheimer/backend-llm`: `LlmRateLimitError`, the `rate_limited`
    `LlmError` with `resetAt: Date | null`. `LlmError.resetAt` is gone (read it
    from the subclass), and `LlmError.provider`, `LlmService.provider` and
    `LlmCompletion.provider` are plain strings so a bot provider fits.
  - `@oppenheimer/backend-agents`: `BotEngine.complete` throws
    `LlmRateLimitError` where it threw `BotRateLimitError`, which is removed.
    `engineLlm(engine, binding)` puts a bot engine's completion behind
    `LlmService`.
  - `@oppenheimer/api`: voice's polish runs on one `LlmService` whichever stack
    answers (`POLISH_LLM`); the bot-summaries worker delays a job on
    `LlmRateLimitError`. No behaviour changes.

### Patch Changes

- d1262be: Every call the API makes to GitHub, Google, Cursor, Slack, ChatGPT sign-in,
  Google Places and the weather providers now has one deadline that covers the
  body, a cap on how much of it is read, and an in-flight slot held until it is
  in (`fetchUpstream`). An answer cut off half-way is the integration's own
  "unavailable" problem instead of a 500, a stopped bot turn leaves the queue
  without spending the provider's budget, and a `Retry-After` too large for a
  date no longer pauses an integration for good. A model provider's answer is
  bounded too, and a dropped connection reads as `network`.

  These clients, and the one `opp` and the MCP server call the API through, end a
  stalled answer at the deadline themselves: Node's `fetch` can let go of its
  abort signal once the headers are in.

  A cloud session's launch whose answer was lost is retried under the same agent
  id and picks up the agent Cursor already started, where each retry used to
  start another one. What cut an answer off is kept as the error's cause, so the
  log says whether it was the deadline or the connection; a logged error and its
  causes are bounded, and a value a database error quotes is left out. An automation run
  that already asked Cursor is launched again as it was then, though the
  automation was edited or moved to a host in between.

- 5c404cf: Operational logs that were prose are structured records with a fixed message, built by typed builders beside what logs them. An account's address, a mail's recipient and subject, a request's query string, a model provider's answer and a database error's parameters no longer reach the log in production, and a mail refused for rate is reported once, by the worker that holds the queue. `backend-agents` exports `completionFailureOf`, the kind of a failed completion without its words; the outbox's `logger` option is handed typed events instead of strings. A record logged with a stack keeps its own text as the line's `msg`, with the stack under `err`; the stack had taken its place. A caught error is logged through `loggedError` and `loggedStack` (`backend-ddd`, also exported by `backend-core`): 500 characters of message and 8,000 of stack at most, a database error whose message can quote a value named by its SQLSTATE, and a model provider's failure by its kind. An error whose message quotes private text says what a log may hold in `logText()`, which `LlmError` and `BotCompletionError` do.

## 0.2.0

### Minor Changes

- 7ff8b30: `@oppenheimer/backend-llm`: one `complete()` client over several LLM providers;
  the API binds it from `LLM_*`.

  Sessions are named from their first prompt: a model with a short deadline,
  otherwise the prompt's own words. `SESSION_NAMER_PROVIDER`,
  `SESSION_NAMER_BASE_URL`, `SESSION_NAMER_API_KEY` and `ANTHROPIC_API_KEY` are gone.

- 2f7fdce: `LlmError` gains the `rate_limited` code and `resetAt`; `@oppenheimer/backend-email` gains `EmailRateLimitedError`. The email worker holds its queue until a provider's reset.
