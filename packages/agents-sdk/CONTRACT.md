# The turn and model contracts, for a portable SDK

What a host of the bots' loop reads and owes today, across the packages
that carry a turn:

```
agents-sdk      ModelProvider → runTurn            ModelEvent → TurnEvent
                runBotTurn                         TurnEvent → BotEngineEvent
backend-agents  BotEngine (OwnBotEngine is runBotTurn; the SDK engines; FakeBotEngine)
backend-llm     LlmService (engineLlm in agents)   BotEngineEvent → LlmCompletion | throw
```

§1 to §4 describe the packages. Apart from what is listed after the
specs as not pinned, every ordering, mapping and capability they state is pinned by
one of these specs, and a change to it fails one. §6 lists what a portable
SDK must keep of them:

- `src/__tests__/portable-turn.contract.spec.ts`: the public entry,
  over an in-memory `Transport` and in-memory tools.
- `backend/agents/src/__tests__/portable-contract.spec.ts`: the `BotEngine` port,
  `complete` and `engineLlm`, in memory.
- `backend/agents/src/own/__tests__/own-bot-engine.spec.ts`: the own loop behind
  the port, against a model on localhost.
- `backend/llm/src/llm.spec.ts`, "a completion that did not finish".
- `src/turn/__tests__/turn.spec.ts`: the decision table, read-only
  batches, and steering when no step is left.
- `backend/agents/src/__tests__/engine-llm.spec.ts`: what `engineLlm` refuses
  before calling.
- `src/models/__tests__/model-provider.contract.spec.ts`: one model
  call (§1, "One model call"), which every adapter passes against a
  recorded provider on localhost.
- `src/models/__tests__/model-provider.request.spec.ts`: what each
  adapter sends, including the effort it picks (§4).
- `backend/agents/src/__tests__/bot-engine.complete.spec.ts`: `complete` and
  `completeWithUsage` (§3).
- `src/bot/__tests__/run-bot-turn.spec.ts`: the SDK's own ports (§7).
- `conformance/scenarios.mjs`: the built package in Chromium and, packed and
  installed, in Node (§7).
- `apps/api/src/bots-chat/infrastructure/__tests__/own-loop-bot-engine.adapter.spec.ts`:
  the same turns in the API and in a standalone process, event for event (§7).

These are read from the source and not pinned:
- the mapping of `overloaded` and `network` to `unavailable` (§2): a turn
  retries those first, so no fast test reaches the end that maps them;
- the `working` throttle's interval, and that a `retrying` becomes a
  `working` without passing through it (the one retry pinned would pass
  the throttle too);
- `guardTurn` dropping what an engine yields after `done` (§1): every
  engine here already stops at `done`;
- how `OwnBotEngine` flattens a tool result whose text has several parts,
  or whose call id repeats (§1): the turn's tool runner makes one text
  part per call;
- cached input counted inside `inputTokens` on Chat Completions (§3):
  its recordings cache nothing, so only Anthropic Messages and OpenAI
  Responses are pinned;
- the absences in §4's "Not on the own loop yet" list, apart from
  `engineCapabilities`. A test cannot pin a feature that is not there.

§5 describes the host as the API is today. Only the last spec above runs
the API's engine, and none tests the rest of the host, so §5 is not pinned.

It describes the code as it stands. It decides nothing:
`product/design/bots/engine.md` is where the engine's design is decided.

## 1. Event ordering

### One model call (`ModelProvider.stream`)

Deltas come as the wire sends them: `text.delta`, `thinking.delta`,
`tool_call.start`, `tool_call.delta`, `tool_call.end`. Then exactly one
`done` comes last, carrying `reason`, the assistant `message` (complete
parts only), the call's `usage` and, on `error`, a `ModelError`. Nothing
throws (`runModelStream`).

### One turn (`runTurn`)

For a model call that writes text and calls a tool, then answers:

```
text.delta "Checking."
writing                      ← tool_call.start
writing                      ← tool_call.delta   (tool_call.end is not surfaced)
usage { step, total }        ← the call's done
text.done "Checking."        ← after usage, one per non-blank text part
tool.started  c1
tool.finished c1
continue { reason: tool_results, step: 1 }
text.delta "18°C."
usage { step, total }
text.done "18°C."
end { reason: answered, messages, usage }
```

- `thinking.delta` streams, and thinking never becomes a `text.done`.
- `tool.started` comes for every call of a batch before any of them
  runs. The `tool.finished` events follow in call order.
- `steered` comes at most once per answer, after the `tool.finished` of
  its last call, once every batch has run. It precedes `continue`, whose
  reason is then `steered`. `afterCallId` names that last call.
- `retrying { attempt, afterMs, error }` replaces a failed call that showed
  no text. It has no `usage` event of its own.
- `end` is last, exactly once.

### One turn through the port (`BotEngine.run`, via `guardTurn`)

`text.delta`, `text.done`, `tool.started`, `tool.finished`, `steered`
(after its call's `tool.finished`), `retrying`, `compacted`, `working`, and
then `usage` and `done`, in that order, with `done` exactly once and last.
Anything after `done` is dropped. `OwnBotEngine` maps the turn as follows:

| `TurnEvent`                         | `BotEngineEvent`                                        |
| ----------------------------------- | ------------------------------------------------------- |
| `text.delta`, `text.done`           | the same                                                |
| `thinking.delta`, `writing`         | `working`, at most once per `BOT_ENGINE_WORKING_EVERY_MS` |
| `retrying`                          | `working`, always                                       |
| `tool.started`, `tool.finished`     | flattened to `callId`, `name`; output is the text parts joined by `\n`, `data` once |
| `steered`                           | `steered { callId: afterCallId }`                       |
| `usage` (per step)                  | dropped; one `usage` with the turn's total just before `done` |
| `continue`                          | dropped                                                 |
| `end`                               | `done`, mapped as in §2                                 |

## 2. Outcomes

| Model `StopReason` | Turn `EndReason` | Port `done`                                             | `complete` / `engineLlm`                     |
| ------------------ | ---------------- | ------------------------------------------------------- | -------------------------------------------- |
| `end_turn`, `tool_use` with no call | `answered` | `completed`                                  | resolves with the text                       |
| `tool_use` or `end_turn`, with calls | goes on |                                                         |                                              |
| —                  | `max_steps`      | `max_steps`                                             | `BotCompletionError`, `failure: null`        |
| `max_tokens`       | `max_tokens`     | `failed`, `failure: other`, "…output limit…"            | `BotCompletionError`, `other`                |
| `refused`          | `refused`, no `error` | `failed`, `failure: refused`                       | `BotCompletionError`, `refused`              |
| `aborted`          | `stopped`        | `cancelled`                                             | `BotCompletionError`, `failure: null`        |
| `error`            | `failed`, `error: ModelError` | `failed`, the kind's failure (below)       | `LlmRateLimitError` for `rate_limit`, else `BotCompletionError` |

`ModelErrorKind` → `BotEngineFailure`: `rate_limited` → `rate_limit`
with `rateLimit.resetAt`, or `usage_limit` when `outOfCredit`;
`overloaded` and `network` → `unavailable`; `auth` → `credential`;
`bad_request` → `refused`; `context_too_long` → `context`.

**Refusal.** The words written before the refusal are kept, both in the
turn's `messages` and as `text.done`. The answer's tool calls are dropped
and never run. In `backend-llm`, a refusal is not an error at all: it
resolves as a completion whose `finishReason` is the provider's own word
(`refusal`, `content_filter`), as a cut-off does (`length`). The exception
is an OpenAI-shaped refusal with `content: null`, which rejects as
`LlmError` `invalid_response`.

**Cancellation.**
- Mid-stream, the turn ends `stopped`, keeping the partial text, and the
  transport sends nothing more.
- During tools, the call that ran keeps its result, and every call not run
  is answered as an error ("Not run: …"). A call in a later batch that
  never started gets that `tool.finished` with no `tool.started` before
  it. The turn ends `stopped` without calling the model again.
- Through the port, `guardTurn` ends the stream with `cancelled` at once.
  A `tool.started` may then have no `tool.finished`, and the `usage` that
  `OwnBotEngine` sends before `done` never comes. A host must not assume
  started and finished come in pairs after a cancel, nor that a cancelled
  turn reported what it spent.

**Errors.**
- A provider's error answer (a refused key, a bad request) arrives as
  `end.error`, a `ModelError` whose message has the key replaced.
- A transport that never answered is `network`. It is retried while no
  text was shown, and never once text was shown.
- A tool port that throws is caught: the call's result is an error
  carrying the thrown message, and the turn goes on. A steering port that
  throws delivers nothing, and the turn goes on.
- A model port that throws, against its promise, ends the turn `failed`
  with **no** `error`. The cause is lost. `messages` and `usage` keep what
  the turn had before the throw.

## 3. Usage

- A model call's `usage` counts cached input inside `inputTokens`.
- A turn's `end.usage` and the last `usage.total` sum every call,
  **including attempts that failed and were retried**, which have no
  `usage` event. A host that bills by adding up the `usage.step` events
  undercounts. It should read the total instead.
- Through the port, `OwnBotEngine` sends `usage` once, with the total and
  `context: { tokens: <the last call's input>, window: request.contextWindow }`,
  just before `done`. A turn that is cancelled, or that fails before any
  model call, sends none (§2).
- `completeWithUsage` hands it back. **`engineLlm` drops it**:
  `LlmCompletion.usage` and `finishReason` are always `null` there, while
  `backend-llm`'s own services fill both.

## 4. What is not supported

- **Transports.** Every adapter declares `transports: ['http']`. The
  `Transport` port takes `websocket`, but no adapter offers it yet.
- **Context window.** `capabilities().contextWindow` is `null` for every
  provider. The caller's catalog knows the window (`BotTurnRequest.contextWindow`).
- **Images.** `glm` and `deepseek` read none. The caller must not send
  them.
- **Effort.** Each provider takes a subset (`effortFor` sends the highest
  level at or below the one asked): `glm` low/medium/high, `deepseek`
  low/high/max, `xai` and `gemini` up to xhigh, the rest all five.
- **Prompt cache.** The Anthropic wire marks what to cache (`explicit`).
  The OpenAI wires cache by themselves (`automatic`).
- **Not on the own loop yet:** compaction (`compacted` never comes), the
  engine's own tools (web search, a to-do list; `engineCapabilities(…, 'own')`
  is empty), the next key or a fallback model, a Claude subscription's
  token and a ChatGPT sign-in (`runsOnOwnLoop` sends those to the SDKs),
  and a turn on a host.
- **`complete` streams nothing.** It reads `text.done` only. An engine
  that only sends deltas completes empty.
- **`LlmService`** takes no tools and no stream, and `engineLlm` takes one
  user message: no history, no `temperature`, no `maxTokens` (refused with
  a `TypeError`).

## 5. What the host is responsible for

Today the host is the API.

- **Credentials and endpoints.** It passes the key on every request
  (never `process.env`). A `baseUrl` reaches the engine as the host
  passed it: the engine does not check it, so a host that lets a
  workspace set one must check it first (https, not private or
  loopback). The API checks no model `baseUrl` today.
- **Rate limits beyond a minute.** The turn waits out a dated limit within
  `maxWaitMs`, 60 s. A longer one ends the turn with `resetAt`, and the
  host must not call that key again before then. A queued job is delayed,
  not retried.
- **Ports that never throw.** A throwing tool or steering port is caught
  and the turn goes on. A throwing model port ends the turn without its
  cause (§2).
- **Steering.** The host hands each message over once, from `take()`. A
  failed `take` delivers nothing, and the messages wait for the next
  turn. With no step left, `take` is not called.
- **What a call made.** `tool.finished.data` reaches only the caller; the
  model never sees it.
- **The scratch directory.** The host creates and deletes it. `guardTurn`
  replaces its path, and the key, in every text, input, output and error,
  across delta boundaries.
- **Billing.** The host reads the turn's total (§3). A cancelled turn
  reports none through the port, so what it spent is not billed today.
- **Retries.** `OwnBotEngine` sends a retry as `working`, never as the
  port's `retrying`, so a host that counts retries from `retrying` counts
  none on the own loop.

## 6. What a portable SDK must keep

1. **One terminal event, last, and no throw**, at every layer: `done` per
   model call, `end` per turn, `done` per port turn. A consumer needs no
   `try`.
2. **Every tool call kept in the conversation has exactly one result**,
   in call order. An answer that ends the turn keeps none of its calls.
3. **No retry once text was shown, or after a complete tool call**
   (`ModelError.afterToolCall`).
4. **The key never leaves in an event or an error**, including split
   across deltas, nor the scratch path.
5. **The `Transport` port is the seam.** Adapters never call `fetch`, so
   a host's WebSocket or relay is a `Transport`, not a new adapter.
6. **The mappings in §1 and §2 hold**, or change on purpose with their
   tests. The `usage` and error gaps in §2 and §3 are today's behaviour,
   not promises: closing one is a decision, with its test changed in the
   same diff.
7. **An engine of someone else's needs `guardTurn`.** One written against
   the bare `BotEngine` class gets none of 1 or 4, and `complete` then trusts
   its stream: one with no `done` resolves with whatever text came. The SDK
   (§7) applies the guard to every turn itself; `./adapter` exports it for
   whoever writes another engine.

## 7. The SDK

`runBotTurn(turn, host, signal)` is one port turn (§1) on `runTurn`, wherever
the host runs: a page, a worker or a Node process. `OwnBotEngine` and the
API's `OwnLoopBotEngine` are both that call behind the `BotEngine` port, so
there is one loop and one mapping. How to use it is the [README](./README.md).

| §5's responsibility | The host hands in                                             |
| ------------------- | ------------------------------------------------------------- |
| Provider account    | `host.account`: resolved, checked and refreshed by the host    |
| Reaching the model  | `host.models`, or the account's provider over HTTP; or `host.model`, a gateway, with no account at all |
| Execution, policy   | `host.tools`: `run` is the host's, with its approvals inside   |
| Retry policy        | `host.failover`, or `RetryFailoverPolicy`                     |
| Steering            | `host.steering`                                               |
| Storage             | nothing: `turn.history` comes in, events go out               |

- A `Transport` of the host's reports `content-type: text/event-stream` on a
  streamed answer. Without it the adapters read a 200 as an error body.
- With `host.model` there is no key for the SDK to redact. A gateway keeps its
  own secrets out of what it answers.
- The loop guard compares calls by a SHA-256 digest from `crypto.subtle`. A
  page over plain http has none, and there it compares their text: it decides
  the same, and keeps that text for the length of the turn.
- Stop while the guard is being asked starts no tool: the call is answered
  as not run.
- A `models.open` that throws ends the turn `failed` with `credential`.
- §1 to §4 hold as they are, gaps included: a cancelled turn reports no
  `usage`, and a retry reads as `working`.
