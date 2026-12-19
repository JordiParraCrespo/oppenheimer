# The bot engine: our own agent loop

**Status: proposed 2026-12-19, at the owner's ask.** Agreed with the owner
in a long discussion recorded in issue #1342 ("Bots: our own TypeScript
agent loop"), after comparing the loop in Claude Code, OpenClaw and Hermes
Agent with ours. Built in stacked pull requests, one layer each (§9); until
a layer is built, [`bots.md`](bots.md) §2 describes the engines that run.

It replaces one earlier call: 2026-10-15 in `bots.md` ("Decided"), **the
engines are the Claude Agent SDK and the OpenAI Agents SDK**, chosen for
their tooling over a loop of our own. The Claude Agent SDK engine stays for
one case (§8). The `host` runtime of [`bot-homes.md`](bot-homes.md), Claude
Code run in the bot's home, is not touched by this note.

Where this note goes past the issue (the package, which provider sits on
which adapter, the event and reason names, the order of work), the passage
is marked **Proposed here**: the author's default, the owner's to change.

## Why

The loop lives inside two SDKs today, and their limits shape the product:

- The Claude Agent SDK takes one prompt, so earlier turns are flattened to
  a text transcript, each tool result in it cut to 300 characters
  (`apps/api/src/bots-chat/domain/bot-history.policy.ts`), and history is
  capped at 24,000 tokens (`BOT_HISTORY_TOKEN_BUDGET`).
- A steer is glued onto a tool result as text
  (`packages/backend/agents/src/claude/claude-tool-call.ts`), so a turn that
  calls no tool never hears it.
- A worker that dies mid-turn fails the turn ("Send the message again",
  `BotTurnEntity.abandon`).
- Claude-model bots and OpenAI-style bots behave differently: compaction,
  tool search, steering and errors are each the SDK's own.
- Of Claude Code, bots use only the loop, web search, a to-do list, tool
  search and compaction; its shell and file tools are off.

## Decided

1. **We maintain our own agent loop.**
2. **Bot code is TypeScript.** The runner (Go) only executes work on the
   host.
3. **The loop runs in the API first**, in a package with no server-only
   dependency (§1), so it can later run on a host as a Node process.
4. **One bot, one computer.** Each bot works on its home host
   (`homeHostId`). The model never sees or picks a host; the API routes
   every file and shell call there.
5. **Make life simple for the model:** few tools, few inputs, errors that
   say what to do next, and anything the program can decide (host, key,
   folder) decided by the program.
6. **No code is copied from Claude Code.** We learn from its design and
   write our own. OpenClaw and Hermes Agent are MIT; whether to adapt
   OpenClaw code, with its notice, is decided per piece (§10).

## 1. Where the code lives

**Proposed here.** A new backend package, **`@oppenheimer/backend-engine`**
(`packages/backend/engine`), holds the model ports and adapters (§2) and,
from layer 3, the turn (§3). It depends on nothing but Node: no NestJS, no
vendor SDK, no database driver, `fetch` and `WebSocket` from the platform.

Not `@oppenheimer/backend-agents`, because that package is the one that
imports the agent SDKs (`agentSdksLiveInAgents`), and the loop would carry
them along to a host (decision 3). `backend-agents` keeps the `BotEngine`
port and plugs the new engine in behind it, beside the SDK engines, until
each provider has moved (§9). Not `@oppenheimer/backend-llm` either: that is
a pluggable service picking one driver per deployment for one-shot
completions, and it depends on NestJS. It is the **starting point**, as the
issue says: the adapters start from its approach (plain `fetch` rather than
a vendor SDK, every failure turned into one error type, a rate limit's
`resetAt`), and its `LlmRateLimitError` stays the one rate-limit type the
API maps.

The package is a library in the sense of `.agents/rules/backend-packages.md`:
it exports ports, types and building blocks, with no `@Global` module.

## 2. Talking to models

```
ModelProvider  ── id, capabilities(model), stream(request, signal) → AsyncIterable<ModelEvent>
   ├── AnthropicMessagesProvider      Anthropic · GLM (z.ai) · DeepSeek
   ├── OpenAiResponsesProvider        OpenAI · ChatGPT (Codex backend) · xAI
   └── OpenAiChatCompletionsProvider  Gemini · any OpenAI-compatible endpoint
Transport      ── HTTP streaming (SSE) · WebSocket where offered, falling back to HTTP
```

- **The port speaks our types.** A request is the system prompt, the
  messages, the tool specs, the model, the effort and the limits; a message
  is a role and an ordered list of parts (text, image, thinking, tool call,
  tool result). No SDK or wire type crosses the port.
- **One adapter per wire format, not per company.** GLM and DeepSeek are
  configuration of the Anthropic Messages adapter (a base URL, a header,
  what they lack); Gemini and xAI are configuration of the OpenAI ones.
  **Proposed here**: xAI and ChatGPT's Codex backend on the Responses
  adapter, as their SDK engines run today, and Gemini on Chat Completions.
- **The stream is a short list of events** (**proposed here**, the names): `text.delta`, `thinking.delta`,
  `tool_call.start`, `tool_call.delta`, `tool_call.end`, `usage` and one
  final `done` with why the model stopped (`end_turn`, `tool_use`,
  `max_tokens`, `refused`) or the error that ended it. Every adapter emits
  exactly one `done`, last.
- **`capabilities(model)`** says what the program must know before it asks:
  images, thinking, effort levels, prompt caching, the context window when
  known, the transports offered.
- **A `Transport` port** carries the bytes: `HttpSseTransport`, and later
  `WebSocketTransport` for the OpenAI Responses API, falling back to HTTP
  (**proposed here**: when the socket fails before its first event). The adapters never
  call `fetch` themselves, so a test hands them a transport that replays a
  recording.
- **One error list.** Every adapter maps what its wire answers onto six
  kinds: `rate_limited {resetAt}`, `overloaded`, `context_too_long`, `auth`,
  `bad_request`, `network`. Each carries the provider's message, cut and
  with the key scrubbed, and whether trying again can help. An abort is
  not an error: it ends the stream with `done { reason: 'aborted' }`.
- **A registry** builds the adapter from the bot's settings (provider id,
  key, base URL, account), so nothing above it names a class.
- **One contract test suite** runs against every adapter over recorded
  responses: a text answer, a tool call, parallel tool calls, thinking,
  usage, each error kind, an abort mid-stream, a stream cut off.

This follows `.agents/rules/provider-integrations.md`: one capability as
one port, a provider behind it per wire, one list the registry builds.
**Proposed here**: the rule's walk (which provider is tried next, and when)
is the `FailoverPolicy` (§6), which keeps its rule that a rate limit is not
hidden by spending another provider's budget.

## 3. The turn

- **A state machine.** One `TurnState`, one step function, and a named
  reason (**proposed here**, the names) for every continue (`tool_results`, `steered`, `compacted`,
  `retry`) and every end (`answered`, `stopped`, `interrupted`, `adrift`,
  `loop`, `stalled`, `failed`, `max_steps`).
- **Pure decisions, effects at the edges.** The model, the tools, the
  storage and the clock are ports injected into the turn, so a turn is
  tested with fakes, a fake provider among them.
- **A turn emits a stream of events**; the console, the storage and the
  channels listen. They are today's `BotEngineEvent`s, so nothing above the
  `BotEngine` port changes.
- **Invariants**: every tool call gets exactly one result; every turn ends
  with exactly one final event; Stop always ends the turn.
- **Hooks**: before each model call (compaction, §5), before each tool
  (permission and approval), after each tool batch (steering, §4).
- **Guards kept**: the loop guard (`tool-loop-guard.ts`), `adrift` at 50
  calls without a word, `stalled` after 5 minutes of a silent model.

## 4. Tools, the inbox, steering and stopping

- **Tools run in the API.** Host tools (files, shell) go to the bot's home
  host through the runner; the model never names a host (decision 4). An
  offline host is a tool error that says so ("your computer is offline"),
  not a failed turn.
- **Read-only calls run in parallel**, and a tool does more per call so a
  turn makes fewer round trips. Measured with the `/netsim` skill.
- **One inbox per conversation.** Each incoming message is a row with a
  mode the policy sets, never the model:

  | Where it comes from | Mode |
  |---|---|
  | The person in the console while the bot works | **steer** |
  | A burst on WhatsApp or Telegram | **collect**: about 1.5 s after the last message, merged into one turn |
  | "stop" or the Stop button | **interrupt** |
  | Wakes, routines, other bots | **queue** |

- **Safe points** are after each tool batch and before each model call. A
  steer becomes a real user message there; unstarted tools of a sequential
  batch get "skipped for a new message". An interrupt cancels the model
  call and the running tools, keeps the partial text, records
  "interrupted" and starts a new turn. A steer that arrives after the
  final answer becomes the next turn.
- **Kept**: only the sender, in the same conversation, may steer
  (`bot-steer.policy.ts`).

## 5. Compaction

- **The working window** is the smaller of the model's window and 400,000
  tokens (`BOT_COMPACTION_MAX_TOKENS` already caps there).
- **Trim first**: old tool results are cleared only when the prompt cache
  is already cold, so a warm prefix is never rewritten.
- **Summarize in the background** from about 60% of the working window: a
  separate model call writes the summary while the turn goes on, and the
  turn switches to it at the next safe point. It blocks only when the
  limit is reached before the summary is ready.

## 6. Failures

- Adapters classify; a separate **`FailoverPolicy`** decides: retry with
  backoff that honours `Retry-After`, the next key, a fallback model, or
  give up.
- Reference points: Claude Code retries up to 10 times (overloaded only 3)
  then falls back to another model; OpenClaw retries 8 times within 90 s
  (16 for rate limits), rotates the sign-in profile, then the model; Hermes
  retries 3 times, rotates its key pool, then a fallback model with a
  cool-down. Our numbers are set in the layer that builds it.
- **Proposed here**, today's rules stay: up to ten keys per provider, a key out of credit
  marked and skipped (2026-11-28), and a routine's run or a wake not asking
  a provider again for an hour after it said the account is out of quota or
  the key is refused (2026-11-15).

## 7. Sessions and saving

- **A conversation is an append-only log** of entries in Postgres: a user
  message, an assistant message with its tool calls, a tool result, a
  compaction checkpoint (the summary and the first entry it keeps), a
  pruning view.
- **The model receives** the latest checkpoint's summary, then every entry
  after it, structured, with the pruning view applied. Nothing is
  rewritten, which keeps the prompt cache stable.
- **One writer at a time** (today's turn claim). After a crash the turn is
  rebuilt from the log, unfinished tool calls are marked interrupted, and
  it goes on instead of failing.
- **Tools with side effects carry an id**, so a resumed turn never repeats
  one.
- It replaces the 24,000-token text history.

## 8. What stays on the SDKs

- **A Claude subscription sign-in** (listed open in the issue, §10) (an `sk-ant-oat` token from `claude
  setup-token`, 2026-12-18) is meant for Claude Code, so those bots keep the
  Claude Agent SDK engine.
- **The `host` runtime** of `bot-homes.md` runs Claude Code in the home and
  is outside this note. Running our loop on a host as a Node process
  (decision 3) is a later note's.
- Each provider moves to the new engine on its own, behind a switch (§9),
  and its SDK path is deleted once it passes the bot evals on the new one.

## 9. The order of work

**Proposed here**, from the brief this work started with. Each layer is a pull request based on the one before; none merges until
the owner accepts it.

1. **This note**, the decisions and the brief.
2. **Talking to models** (§2): the package, the `ModelProvider` and
   `Transport` ports, the three adapters over HTTP streaming, the error
   list, the registry, and the contract suite over recorded responses. Not
   wired to any bot.
3. **The turn** (§3) behind the existing `BotEngine` port, with a fake
   provider in its tests, and a switch per bot (or a feature flag) so bots
   move one provider at a time.
4. Then, each its own layer: the append-only session log (§7, with
   `/design-database`), the conversation inbox (§4), background compaction
   (§5), the `FailoverPolicy` (§6), host tools through the runner (§4), and
   the WebSocket transport.

## 10. Open questions

- **Adapt OpenClaw's loop code (MIT, with its notice) or write from
  scratch?** Default until the owner answers: write from scratch, reading
  OpenClaw (`packages/ai/src/{transports,providers}` is the reference shape)
  and Hermes Agent for ideas only.
- **Claude subscription sign-ins**: the issue notes the `sk-ant-oat`
  token is meant for Claude Code. Default, from the brief this work started
  with: those bots keep the Claude Agent SDK engine (§8).
- **Measure first**: Claude Code's start time per turn and the prompt cache
  hit rate, so the new engine is compared against numbers rather than a
  feeling.
