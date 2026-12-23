# @oppenheimer/backend-engine

The bots' own agent loop, in TypeScript, with no server-only dependency
(`product/design/bots/engine.md`). This first layer is **talking to
models**: one `ModelProvider` port, an adapter per wire format, a
`Transport` port under them, one error list and a registry. The turn
(`runTurn`) runs over it, and `@oppenheimer/backend-agents/sdk` is how a host
runs a bot's turn on both.

It depends on nothing but Node 22: no NestJS, no vendor SDK. `fetch` is the
platform's, so the package can later run on a host as a plain Node process.

## Providers

| `provider`  | Adapter                | Endpoint (overridden by `baseUrl`)                      |
| ----------- | ---------------------- | ------------------------------------------------------- |
| `anthropic` | Anthropic Messages     | `https://api.anthropic.com`, `x-api-key`                 |
| `glm`       | Anthropic Messages     | `https://api.z.ai/api/anthropic`, bearer token, no images |
| `deepseek`  | Anthropic Messages     | `https://api.deepseek.com/anthropic`, bearer, no images   |
| `openai`    | OpenAI Responses       | `https://api.openai.com/v1`                              |
| `chatgpt`   | OpenAI Responses       | `https://chatgpt.com/backend-api/codex`, needs `accountId` |
| `xai`       | OpenAI Responses       | `https://api.x.ai/v1`                                    |
| `gemini`    | OpenAI Chat Completions | `https://generativelanguage.googleapis.com/v1beta/openai` |

A Claude subscription token (`sk-ant-oat…`) is refused: those bots stay on
the Claude Agent SDK engine in `@oppenheimer/backend-agents`.

**Effort** is sent as the highest level the provider takes at or below the
one asked (`effortFor`), from each provider's list in the registry: a level
past what it knows would be a 400 on every call. **`baseUrl`** is deployment
configuration: the engine calls it and returns the start of its error
bodies, so a value a workspace or a bot could set is checked where that
setting is validated (https, no private or loopback address).

## Usage

```ts
import { createModelProvider } from '@oppenheimer/backend-engine';

const model = createModelProvider({ provider: 'glm', apiKey });

for await (const event of model.stream(
  { model: bot.model, system, messages, tools, effort: bot.effort, cacheKey: chatId },
  signal,
)) {
  // text.delta · thinking.delta · tool_call.start · tool_call.delta · tool_call.end · done
}
```

## The turn

`runTurn(input, ports, signal)` calls the model, runs the tools it calls,
hands it their results, and repeats until it answers or something ends
the turn. The model, the tools and the person's new messages are ports
(`TurnPorts`), so a turn is tested with fakes.

- **One decision, pure** (`decide`): a turn goes on for `tool_results` or
  `steered`, and ends `answered`, `stopped`, `max_steps`, `max_tokens`,
  `refused` or `failed`.
- **Every tool call gets exactly one result**: a call to no such tool, or
  with arguments that are not an object, is answered saying so and not
  run; calls Stop left unrun are answered as not run.
- **Read-only calls** next to each other run side by side; the rest one at
  a time; results go back in the order of the calls.
- **What the person sent meanwhile** becomes a message of the turn after a
  batch of results.
- **One `end`, last**, carrying what the turn added to the conversation.

Not yet: compaction, the inbox's modes, notes from Oppenheimer,
Code Mode (`product/design/bots/engine.md` §9).

## The stream contract

- **Exactly one `done`, last, and never a throw.** `done.reason` is
  `end_turn`, `tool_use`, `max_tokens`, `refused`, `aborted` or `error`;
  `done.message` is the assistant message as it stands and `done.usage`
  what the call spent (`inputTokens` counts cached input too).
- **An abort keeps what arrived**: `aborted`, with the partial text. A
  caller that stops reading cancels the response, so the provider stops
  generating.
- **A tool call joins the message only when complete.** One whose arguments
  are not a JSON object comes with `input: {}` and an `inputError` saying
  so, for the turn to answer instead of running the tool.
- **What the provider wants back rides on the part** (`replay`): Anthropic's
  thinking signature, the Responses API's encrypted reasoning, Gemini's
  thought signature. An adapter of another wire drops it.

## Errors

Every failure is a `ModelError` of one kind: `rate_limited` (with `resetAt`
from `Retry-After`, and `outOfCredit` for an account out of quota, which
waiting does not cure), `overloaded`, `context_too_long`, `auth`,
`bad_request`, `network`. `retryable` says whether the same request may be
sent again: not for an account out of credit, and not once the stream had
handed out a complete tool call (`afterToolCall`), which a resend could run
twice. The message carries the provider's words, cut to 300
characters, with the key replaced by `[redacted]` wherever it was echoed.

An adapter calls once and reports. Whether the turn sends the call again
is its `FailoverPolicy`'s (`turn/failover.ts`), asked only when nothing of
the failed answer was shown: `RetryFailoverPolicy` retries a rate limit and
a dropped connection up to four times and an overload up to three, waiting
1, 2, 4, 8 s (spread by ±20 %, capped at 30 s), or until the time a rate
limit names if that is within a minute. The next key and a fallback model
are a later layer.

## Rate limits

`integrations.md`, "Outside the API": a package with no workspace
dependency cannot use the API's `UpstreamLimiter`. Each provider counts per
key (requests and tokens a minute, per model); this package reports a
refusal as `rate_limited` with `resetAt`. The turn's `FailoverPolicy`
waits until `resetAt` when it is within a minute, and otherwise ends the
turn with it, so the caller waits instead. It is not
`backend-llm`'s `LlmRateLimitError`, the one type the API handles today:
the layer that plugs this package in behind `BotEngine` turns a
`rate_limited` `ModelError` into one (`integrations.md` says so).

## The contract a host relies on

[`CONTRACT.md`](./CONTRACT.md): the order of the events, how each
outcome maps across this package, `backend-agents` and `backend-llm`, what
no adapter supports yet, what the host owes, and what a portable SDK must
keep. `src/__tests__/portable-turn.contract.spec.ts` pins it through the
public entry, over an in-memory `Transport`.

## Tests

`src/models/__tests__/model-provider.contract.spec.ts` runs one suite
against every adapter, over a provider on localhost that replays recorded
streams in 7-byte pieces. The Anthropic Messages and Chat Completions
recordings are real, from z.ai; the Responses ones are written from
OpenAI's reference until a key records them (`fixtures/README.md`).
