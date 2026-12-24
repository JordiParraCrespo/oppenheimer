# The bot engine: our own agent loop

**Status: proposed 2026-12-19, at the owner's ask.** Agreed with the owner
in a long discussion recorded in issue #1342 ("Bots: our own TypeScript
agent loop"), after comparing the loop in Claude Code, OpenClaw and Hermes
Agent with ours. Built in stacked pull requests, one layer each (§9); until
a layer is built, [`bots.md`](bots.md) §2 describes the engines that run.

It replaces one earlier call: 2026-10-15 in `bots.md` ("Decided"), **the
engines are the Claude Agent SDK and the OpenAI Agents SDK**, chosen for
their tooling over a loop of our own. The Claude Agent SDK engine stays for
one case (§8). It also changes [`bot-homes.md`](bot-homes.md): a bot on the
`host` runtime becomes a bot of this engine whose file and shell tools run
on its home host, and Claude Code run in the home goes away once its
provider has moved (§8).

Where this note goes past the issue (the package, which provider sits on
which adapter, the event and reason names, the order of work), the passage
is marked **Proposed here**: the author's default, the owner's to change.

## Why

The loop lives inside two SDKs today, and their limits shape the product:

- The Claude Agent SDK takes one prompt, so earlier turns are flattened to
  a text transcript, each tool result in it cut to 300 characters
  (`apps/api/src/bots-chat/domain/messages/bot-history.policy.ts`), and history is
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
4. **One bot, one computer.** The bot's own file and shell tools run on
   its home host (`homeHostId`); the model never names a host for them, and
   the API routes every such call there. Sessions are another matter: they
   start where the work belongs (cloud first for repositories), as the
   prompt describes, so the model sees where work can run and
   `start_session` takes a host (2026-12-19, #1351 topic 2.3).
5. **Make life simple for the model:** few tools, few inputs, errors that
   say what to do next, and anything the program can decide (host, key,
   folder) decided by the program.
6. **No code is copied from Claude Code.** We learn from its design and
   write our own. OpenClaw and Hermes Agent are MIT; whether to adapt
   OpenClaw code, with its notice, was to be decided per piece; the owner
   decided on 2026-12-19: none is adapted, the loop is our own code written
   from the design (§10).

Decided after the issue, on 2026-12-19, while the bots' system prompt was
rewritten (#1351) and its tools described (#1352):

7. **Notes from Oppenheimer are messages of their own** (§3.1).
8. **Code Mode first, provider tool search as the fallback**, chosen per
   model (§3.2).
9. **Approvals follow the bot's permission preset and nothing else**: under
   Full access no tool raises a card; a tool the person set to Ask by hand
   keeps asking (#1352, the owner: "If I choose YOLO we go YOLO").
10. **Watching a session spends no tokens while nothing moves** (§4.1).
11. **Skills are kept up in the background** (§4.2).
12. **Memory, skills, persona and job live in Oppenheimer's database**; a
    bot's home on its host is a work folder for projects, scripts and
    outputs (#1351, "Home", locked).

## 1. Where the code lives

**Changed 2026-12-23.** The engine is `@oppenheimer/agents-sdk`
(`packages/agents-sdk`), outside `packages/backend`, at the owner's word: a
general-purpose package that runs in a browser as well as in Node, not a
backend subpath. It depends on nothing, Node included, and holds what this
section gave to `backend-engine` plus the bot's turn over it (`runBotTurn`, the
loop guard, the redaction). A page hands it a model gateway of its host's, so
no provider key reaches the browser. Accounts, storage, policy, tools and the
agent SDKs stay with the host. `backend-agents/sdk` re-exports it;
`backend-engine` did too until 2026-12-24, when it was removed because
nothing imported it. The rest of this section is the 2026-12-19 proposal, kept as it
was; its reasons for a package of its own still hold.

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
- **Hooks**: before each model call (compaction, §5, and the notes of
  §3.1), before each tool (permission: the bot's preset decides whether it
  asks, nothing else, decision 9), after each tool batch (steering, §4).
- **Guards kept**: the loop guard (`tool-loop-guard.ts`), `adrift` at 50
  calls without a word, `stalled` after 5 minutes of a silent model.

### 3.1 Notes from Oppenheimer

What the bot should know right now (the time, its computers and where work
can run, where the person writes from, who writes, how full the context
is, a held answer) reaches the model as **notes from Oppenheimer**, never
glued into the person's message as today's turn context is:

- **A message of its own**, clearly labelled as Oppenheimer's, after the
  cached prefix.
- **Split into parts**, each sent **only when it changes**: the engine
  remembers what it last sent of each part and compares; the time line goes
  every turn.
- **Kept in the session log** (§7) like any other entry and replayed with
  it; the newest note of a part supersedes the older ones, and compaction
  keeps only the latest of each.

So the cache stays warm, most turns cost one line instead of the whole
note, the bot sees what changed and when, and the note cannot be mistaken
for the person's words. The prompt describes notes in general rather than
listing their parts, so a new part needs no prompt change.

### 3.2 The tool surface: Code Mode first

Two surfaces, **chosen per model before the turn**, never switched mid-run;
a per-bot or per-model override can force either:

| Surface | The model sees | For |
|---|---|---|
| **Code Mode** | `exec` (run a JavaScript cell), `wait` (resume a suspended cell), the direct-only tools, and a compact index of every other tool | Models the catalog marks as preferring it, chosen by evals |
| **Tool search** | The always-loaded tools, a directory of areas and tool names, and a search tool; an area loads whole | Every other tool-capable model |

- **Our own code, from the design** (OpenClaw's Code Mode), none copied.
- **QuickJS (WASM) always**, never `node:vm`: model-written code is treated
  as hostile, and QuickJS gives a serializable snapshot.
- **A suspended cell is persisted** with the turn and resumes on any worker
  or after a restart.
- **One bridge, the same rules**: every call from a cell goes through the
  same tool executor as a direct call (scopes, the preset, the loop guard,
  limits, audit).
- **An approval ends the turn** with its card; the person's answer starts
  a turn that resumes the cell through `wait`, and a denial is an error
  inside the cell.
- **Direct-only tools** stay outside the cell: everything that talks to the
  person or draws in the chat (questions, forms, visuals, images,
  reactions, effects, notices) and what cannot cross a JSON bridge.
- **Full scope**: reads and actions both go through the cell from the
  start.
- **Tool search** uses the provider's own where it exists (Anthropic's
  `tool_search` with `defer_loading`, OpenAI's with namespaces) behind our
  port, and our own search tool elsewhere. If Code Mode is chosen and its
  executor cannot load, the turn fails rather than exposing every tool.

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

### 4.1 Watching sessions without burning tokens

A bot that follows a session is woken by its events first (it needs input,
ends, fails, stalls). Its regular looks change:

- **No look without change**: before a look wakes the bot, the engine
  compares the session's activity with what the bot last saw; nothing new
  means no turn and no tokens.
- **Looks back off**: 10, 20, 40, then at most every 60 minutes; new
  activity resets to 10.
- **A ceiling**: after a day of following with no progress the bot tells
  the person once and the regular looks stop; events still wake it.
- **Cloud sessions are watch-only**: the bot starts them, reads their state
  and gives the link, and never writes to them.

The numbers are a starting point to tune. Today's policy
(`bot-subscription.policy.ts`) moves to this before the engine does.

### 4.2 Skill upkeep

- **A background review** after a turn with real work rereads the
  conversation, off the main chat and its cache, and saves or fixes a
  skill: fix the skill just used, else extend an existing one, and only
  then create one. A skill the person wrote changes only when they asked.
- **Corrections are signals**: when the person corrects how something was
  done, the skill that was followed is fixed, not only memory.
- **A curator**, beside the memory dream, merges duplicate skills and
  archives unused ones while the bot is idle; it never deletes, and a
  pinned skill is left alone.

It is being built on today's engine and moves with the rest.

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
  cool-down.
- **Built 2026-12-20, retries first** (layer 4): a call is sent again only
  when nothing of its answer was shown, so the person never reads text
  twice. A rate limit and a dropped connection are retried up to four
  times, an overload up to three, after 1, 2, 4 and 8 s spread by ±20 %;
  a rate limit that names when it lifts waits until then if that is within
  a minute, and past that the turn fails with the time, which the caller
  waits for. An account out of credit, a refused key and a stream that had
  handed out a tool call are never resent. Stop ends a wait at once. The
  next key and a fallback model are the next part of this layer.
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

## 8. What stays on the SDKs, and the `host` runtime

- **A Claude subscription sign-in** (an `sk-ant-oat` token from `claude
  setup-token`, 2026-12-18) is meant for Claude Code, so those bots keep the
  Claude Agent SDK engine (the owner, 2026-12-19).
- **A ChatGPT sign-in** (the `chatgpt` provider) is a subscription too, and
  stays on the OpenAI Agents SDK engine for the same reason, which also
  reports the plan's five-hour and weekly windows that this engine does not
  read yet (2026-12-19, from the review of layer 3).
- **The `host` runtime moves to this engine.** With the loop in the API and
  the host only running commands (decisions 2 and 4), a bot on the `host`
  runtime becomes a bot of this engine whose file and shell tools go to its
  home host through the runner. Its memory, skills, persona and job move to
  Oppenheimer's database (decision 12; existing homes are migrated) and its
  home stays a work folder: `projects/`, `bin/`, `state/`, `files/`,
  `scratch/`. Claude Code run in the home goes away once its provider has
  moved; [`bot-homes.md`](bot-homes.md) records the change. Running the
  loop itself on a host as a Node process (decision 3) is a later note's.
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
   provider in its tests. **Built 2026-12-19**: the switch is a variant
   flag, `bot_engine` (`sdk` by default, `own`), targeted by workspace; a
   turn on a Claude subscription's token, on a ChatGPT sign-in or on the
   bot's host stays where it runs whatever the flag says. On `own` a bot has
   no engine tools yet (web search, a to-do list), and its prompt says so; a
   turn does not compact and a refused call is not retried, until the
   layers below. Without the `FailoverPolicy` a workspace on `own` lost
   the SDKs' retries of a passing 429, 529 or network failure, so `own`
   stayed off real workspaces until layer 4.
4. **Retries** (§6), taken ahead of the session log because `own` cannot
   reach a real workspace without them. **Built 2026-12-20**: the
   `FailoverPolicy` port and `RetryFailoverPolicy`; the next key and a
   fallback model follow.
5. Then, each its own layer: the append-only session log (§7, with
   `/design-database`), the conversation inbox (§4), background compaction
   (§5), the rest of the `FailoverPolicy` (§6), host tools through the runner (§4),
   notes from Oppenheimer (§3.1), **Code Mode with tool search as its
   fallback** (§3.2: the executor, the persisted cell, the bridge, then the
   index; evals first), and the WebSocket transport. Session watching
   (§4.1) and skill upkeep (§4.2) land on today's engine first and move with
   it.

## 10. Open questions

Answered by the owner on 2026-12-19, and kept here so the questions stay
findable:

- **Adapt OpenClaw's loop code or write from scratch?** Our own code,
  written from the design; none of OpenClaw's is adapted. OpenClaw and
  Hermes Agent are read for ideas only.
- **Claude subscription sign-ins**: those bots keep the Claude Agent SDK
  engine (§8). ChatGPT sign-ins likewise keep the OpenAI one.

Still open:

- **Which models start on Code Mode**: decided by evals, not guessed.
- **Measure first**: Claude Code's start time per turn and the prompt cache
  hit rate, so the new engine is compared against numbers rather than a
  feeling.
