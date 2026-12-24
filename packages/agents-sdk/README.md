# @oppenheimer/agents-sdk

One turn of an agent, wherever JavaScript runs: a page, a worker, a Node
process. It calls the model, runs the tools it asks for, hands back their
results and streams events until the model answers. It has no dependency and
uses only what browsers and Node share (`fetch`, streams, Web Crypto). The
Oppenheimer API runs its bots' own loop on it.

What it promises, and what a host owes, is [`CONTRACT.md`](./CONTRACT.md). The
host keeps everything a product decides: accounts and keys, storage, approvals,
billing, what each tool does.

## In a server or a CLI, on an account

```ts
import { runBotTurn } from '@oppenheimer/agents-sdk';

for await (const event of runBotTurn(
  { model, systemPrompt, history, message }, // read from the host's storage
  {
    account: { provider: 'glm', apiKey },     // the host's; redacted from every event
    tools,                                    // BotEngineTool[], run by the host under its policy
    steering,                                 // optional: what the person sends meanwhile
    models,                                   // optional: how the account's model is reached
    failover,                                 // optional: whether a failed call is sent again
  },
  signal,                                     // Stop
)) {
  // text.delta · text.done · tool.started · tool.finished · usage · … · done
}
```

The stream never throws and ends with exactly one `done`.

## In a page, on the host's gateway

A key in browser code is a key anyone can read, so a page gives no account. It
hands in a `model`: a `ModelProvider` whose `stream` reaches the host's own
backend, which holds the key.

```ts
runBotTurn(turn, { model: { id, wire, capabilities, stream: gateway }, tools }, signal);
```

[`examples/browser/`](./examples/browser) is a whole page: `agent.ts` is the
turn and a tool that reads the page, `main.ts` takes the gateway its embedder
sets, and `demo-gateway.ts` is a scripted model so it runs with no account. Try
it after a build:

```bash
pnpm exec vite examples/browser
```

This package ships no gateway server, and the Oppenheimer API has no route for
one: whoever embeds it writes that side, with its own sign-in and limits.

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

A Claude subscription token (`sk-ant-oat…`) is refused: those bots run on the
Claude Agent SDK, in `@oppenheimer/backend-agents`. The providers' endpoints
are for a server: whether one answers a browser at all is its own CORS policy.

**Effort** is sent as the highest level the provider takes at or below the
one asked (`effortFor`), from each provider's list in the registry: a level
past what it knows would be a 400 on every call. **`baseUrl`** is deployment
configuration: the engine calls it and returns the start of its error
bodies, so a value a workspace or a bot could set is checked where that
setting is validated (https, no private or loopback address).

`createModelProvider(settings, transport)` takes a host's own `Transport`, so a
relay, a proxy or a model in memory needs no new adapter.

## The loop

`runTurn(input, ports, signal)` is the loop under `runBotTurn`, over ports, for
a host that wants its own events.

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

Not yet: compaction, the engine's own tools, a fallback key or model
(`CONTRACT.md` §4).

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

A rate limit whose `resetAt` is past the minute ends the turn with it: the host
waits, and does not call that key again before then.

## `./adapter`

For whoever writes another engine and wants the same guarantees: `guardTurn`
(one `done`, last; Stop ends it at once; the key and the scratch path in no
event), `runTool` (a throw is a result, its output redacted), `ToolLoopGuard`
(a call repeated with the same answer is refused) and the failure helpers.
`@oppenheimer/backend-agents` runs the vendor SDKs through it.

## Formats and versions

ES modules for bundlers and browsers, CommonJS for Node, where `import` and
`require` get the same copy, so `error instanceof ModelError` holds. Types
resolve under `node16`, `bundler` and `node10`. Published names are listed in
[`api/exports.txt`](./api/exports.txt); a change to them is reviewed with the
diff. The package versions on its own through Changesets. It is `private` until
someone decides to publish it: `pnpm pack` makes the tarball today.

## Tests

| Command | What it runs |
| --- | --- |
| `test` | the specs in Node, the adapters against a provider on localhost that replays recorded streams (`src/models/__tests__/fixtures/README.md`) |
| `smoke` | the packed tarball, installed offline in an empty folder: `conformance/scenarios.mjs` as ES modules, CommonJS and the browser build, then types |
| `e2e` | the built modules and the example in Chromium, over https and over plain http |

`smoke` and `e2e` need a `build` first.
