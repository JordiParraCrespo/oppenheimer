# @oppenheimer/backend-agents

The engines a bot's turn runs on. A bot is a chat agent whose loop runs in a
BullMQ worker inside the API (`product/design/bots/bots.md` §2); this
package is the only code that imports the two agent SDKs, and it hides both
behind one port.

## Providers

| `provider`  | Engine                                     | Reaches the model at                                                     |
| ----------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| `anthropic` | Claude Agent SDK (Claude Code as a library) | Anthropic's API (`ANTHROPIC_API_KEY`), or `baseUrl` when given            |
| `glm`       | Claude Agent SDK                           | z.ai's Anthropic-compatible endpoint, `https://api.z.ai/api/anthropic` (`ANTHROPIC_AUTH_TOKEN`), or `baseUrl` |
| `deepseek`  | Claude Agent SDK, without web search       | DeepSeek's Anthropic-compatible endpoint, `https://api.deepseek.com/anthropic` (`ANTHROPIC_AUTH_TOKEN`), or `baseUrl` |
| `openai`    | OpenAI Agents SDK, Responses API           | OpenAI's API, or `baseUrl` when given                                    |
| `chatgpt`   | OpenAI Agents SDK, Responses API           | ChatGPT's Codex backend, `https://chatgpt.com/backend-api/codex`, on a ChatGPT sign-in (`apiKey` is its access token, `accountId` its account), or `baseUrl` |
| `xai`       | OpenAI Agents SDK, Responses API           | xAI's API, or `baseUrl` when given                                       |
| `gemini`    | OpenAI Agents SDK, Chat Completions        | the Gemini API's OpenAI-compatible endpoint, or `baseUrl` when given     |

A request with `engine: 'own'` runs on Oppenheimer's own loop instead
(`@oppenheimer/backend-engine`, `own/own-bot-engine.ts`), through the same
contract: our tools through `runTool`, the stream through `guardTurn`. A
Claude subscription's token and a ChatGPT sign-in never do (`runsOnOwnLoop`),
nor does a turn on the bot's host, which `createBotEngine` routes away before
it asks. The API sets it from the `bot_engine` flag.

No model id is written in the package: the bot's model comes in on every
request. `effort` goes to Claude Code's `effort` option and to OpenAI's
`reasoning.effort`; a model or endpoint that takes none ignores it.

## Usage

```ts
import { createBotEngine, type BotEngineTool } from '@oppenheimer/backend-agents';

const engine = createBotEngine();

for await (const event of engine.run({
  provider: 'glm',
  apiKey,                       // the workspace's key, decrypted for this turn
  model: bot.model,
  effort: bot.effort,
  systemPrompt,                 // soul, instructions, memory
  history,                      // earlier turns, oldest first
  message,                      // this turn's user message
  tools,                        // BotEngineTool[]: JSON Schema in, text out
  signal,                       // Stop aborts it
  scratchDir,                   // created and deleted by the caller
})) {
  // publish to the chat's stream, store the messages
}
```

A `chatgpt` turn runs on a ChatGPT subscription instead of API billing, the
way the Codex CLI and OpenClaw do (`openai/chatgpt-bot-engine.ts`, the OpenAI
engine with another endpoint): the request
names the account (`chatgpt-account-id`), sends `store: false` and asks for
its reasoning back encrypted (`include: ['reasoning.encrypted_content']`).
Signing in and refreshing the token are the caller's; the engine only uses
the access token it is given, and fails a turn that names no account.

For text the caller keeps rather than a chat turn (a conversation's
summary), `complete` asks for one answer with no tool at all, ours or the
engine's, no history and one model round trip, through `run` and its
contract. It resolves to the text, or rejects with the turn's reason:

```ts
const summary = await engine.complete({
  provider, apiKey, model, systemPrompt, message, signal, scratchDir,
});
```

**Keys are passed per call and never read from the environment.** The
package reads no `ANTHROPIC_*`, `OPENAI_*` or other provider variable, and
it never logs a key; an error or a tool result that echoes one has it
replaced with `[redacted]` before it leaves the engine, and a tool result
before the model reads it.

## The bot turn SDK

`@oppenheimer/backend-agents/sdk` runs one turn on Oppenheimer's own loop
inside any Node process, with no agent SDK and no NestJS loaded. It is an
entry of this private package, not something published.

```ts
import { runBotTurn } from '@oppenheimer/backend-agents/sdk';

for await (const event of runBotTurn(
  { model, systemPrompt, history, message },   // read from the host's storage
  {
    account: { provider: 'glm', apiKey },       // the host's provider account
    tools,                                      // BotEngineTool[], run by the host under its policy
    steering,                                   // optional: what the person sends meanwhile
    models,                                     // optional: how an account's model is reached
    failover,                                   // optional: whether a failed call is sent again
  },
  signal,                                       // Stop
)) {
  // store and show it; the stream never throws and ends with one `done`
}
```

The events are the ones below. The host keeps everything else: accounts,
storage, policy and what a tool does (`../engine/CONTRACT.md` §7). For a
model in memory, `models.open` answers `createModelProvider(account,
transport)` over a `Transport` of the host's, as
`apps/api/src/bots-chat/__tests__/standalone-bot-turn.spec-support.ts`
does.

The API is one host of it: `OwnLoopBotEngine` (`apps/api/src/bots-chat/infrastructure/own-loop-bot-engine.adapter.ts`),
which `BotsChatModule` hands to `createBotEngine` for the turns that ask for
`engine: 'own'`. A caller with no adapter gets `OwnBotEngine`, the same call.

**Taking it back.** Turning a workspace's `bot_engine` flag to `sdk` moves its
turns off the own loop with no deploy. To drop only the adapter, bind
`INNER_BOT_ENGINE` to `createBotEngine(hosts)` again. Nothing is stored, so
reverting the change needs no migration.

## The event contract

`run(request)` returns an `AsyncIterable<BotEngineEvent>`:

| Event                                              | Means                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------- |
| `text.delta { text }`                              | Text as the model writes it (main thread only)                         |
| `text.done { text }`                               | One assistant text block complete                                      |
| `tool.started { callId, name, input }`             | The model called a tool; `name` is ours, without Claude's `mcp__` prefix |
| `tool.finished { callId, name, output, isError }`  | Its result, as the model read it                                       |
| `steered { callId, steers }`                       | What the person sent meanwhile reached the model with that call's result |
| `retrying { reason, delayMs }`                     | The provider refused a call and the engine waits to try it again. Never sent by `runBotTurn`: see below |
| `working`                                          | The model is producing what the chat does not show; at most once every 10 s. On `runBotTurn`, also each retry |
| `usage { inputTokens, outputTokens }`              | What calls spent, added up by the caller (input includes cached tokens); a summary's own call is one |
| `compacted { tokensBefore, tokensAfter }`          | What the turn read was folded into a summary mid-turn (estimates)       |
| `done { reason, error? }`                          | `completed`, `cancelled`, `max_steps` or `failed` with a reason        |

- A host of the bot turn SDK listens for `working`, not `retrying`:
  `runBotTurn` reports each retry as a `working`, outside the 10 s limit.
  That event does not say it was a retry, nor how long the wait is.
- The stream never throws once iteration starts. Every failure (a refused
  key, an unknown model, a crashed subprocess) ends with
  `done { reason: 'failed', error }`.
- There is exactly one `done`, and it is last.
- Aborting `signal` ends the turn with `done { reason: 'cancelled' }` at
  once; the Claude Code subprocess is killed (it exits within a couple of
  seconds of the abort).
- A tool that throws becomes an error result the model reads
  (`isError: true`), not a crash. Tool calls from Claude subagents are
  reported too; subagent text is not.
- A failure the provider refused for rate or quota carries
  `done.rateLimit = { resetAt }`: when it may be called again, or null when
  it did not say. The Claude engine reads the SDK's `rate_limit` error, a
  `429` status, a rejected rate-limit event (its reset) and Claude Code's own
  retry wait; the OpenAI engine reads a `429` and its `Retry-After`.
  `complete` throws it as `LlmRateLimitError` from `@oppenheimer/backend-llm`,
  the one rate-limit type both model stacks raise. This package depends on
  nothing in the workspace but that one and `@oppenheimer/backend-engine`, so it cannot hold a shared pause itself
  (`.agents/rules/integrations.md`): the caller must not call the provider
  again with that key before `resetAt`, and a queued job is moved to delayed
  until then rather than retried on its own schedule.
- Any other failure `complete` throws as `BotCompletionError`, with the
  turn's reason as its message and `failure`, the kind the engine named
  (null when it named none, as on a cancel), so a caller can tell the
  provider refusing the account (`usage_limit`, `credential`), which no
  retry fixes, from a fault worth reporting.
- `maxSteps` caps model round trips when given: Claude Code's `maxTurns`,
  the Agents SDK's `maxTurns`; reaching it ends with `max_steps`. Absent,
  a turn has no limit (`product/design/bots/bots.md` §2, 2026-11-09).
- **Every turn on an SDK engine compacts mid-turn** (the own loop does not
  compact yet) past `compactionThreshold(contextWindow)`,
  70% of `contextWindow` (200,000 when unknown, `BOT_FALLBACK_WINDOW`), never
  past `BOT_COMPACTION_MAX_TOKENS` (400,000): Claude Code by itself, told that
  cap and share and, for GLM and DeepSeek, the window (`CLAUDE_CODE_MAX_CONTEXT_TOKENS`); the OpenAI engines through `TurnCompactor`
  (`openai/openai-compaction.ts`) on the Agents SDK's `callModelInputFilter`,
  which folds the turn's earlier items into a summary its own model writes,
  keeps the newest `BOT_COMPACTION_KEEP_TOKENS` and the turn's message, and
  never cuts a call from its result. `compaction: false` turns it off (a
  completion does).
- **Every turn has a loop guard** (`tool-loop-guard.ts`, in `runTool`): the
  same call (tool and input) that failed the same way 3 times in a row, or
  that answered the same thing 10 times among the last 30, is not run; its
  error result's `data` carries `LOOP_GUARD_DATA_KEY: 'refused'`, so the
  caller can stop a turn that keeps running into it.

How these events line up with the turn's and with `LlmService`, and the
gaps between them (usage `engineLlm` drops, failures it throws outside
`LlmError`), is `../engine/CONTRACT.md`, pinned by
`src/__tests__/portable-contract.spec.ts`.

## The Claude engine

Claude Code runs as a subprocess per turn, with:

- **No shell, no files, no fetch, no subagents.** Only `WebSearch` (run on
  the provider's side, and not offered on DeepSeek) and `TodoWrite` are
  offered, with `ToolSearch` when our own tools are many enough to be read on
  demand; everything else that
  runs on the control plane is disallowed (`BUILT_IN_TOOLS` and
  `DISALLOWED_TOOLS` in `claude/claude-options.ts`), and
  `permissionMode: 'dontAsk'` denies anything not on the allowlist without
  prompting.
- **Our tools in process.** They are served by an MCP server inside the API
  process (`mcp__oppenheimer__<name>`), with their JSON Schemas as given.
- **An environment built from nothing.** `PATH`, the proxy and CA
  variables, `HOME` and `CLAUDE_CONFIG_DIR` inside `scratchDir`, and the
  provider's variables. Nothing else of the API's environment (its database
  URL, its secrets, a provider key) reaches the subprocess. Every model
  Claude Code would pick on its own (the small model, a subagent's) is set to
  the bot's model.
- **No state between turns.** `settingSources: []`, `persistSession: false`;
  earlier turns open the turn's message as a delimited transcript, because the
  SDK takes only user prompts as input. They stay out of the system prompt so
  the provider's prompt cache still hits on it.

The SDK ships its Claude Code binary as a per-platform optional dependency
(`@anthropic-ai/claude-agent-sdk-linux-x64`, `-linux-x64-musl`, …); the API
image must install the one for its platform.

## Testing

`FakeBotEngine` is for the API's tests. Give it a script per request; it
replays the events under the same contract and ends a script with no `done`
as `completed`. A script never reports a tool's end: every scripted
`tool.started` is followed by the fake's own `tool.finished`, from the
call's `result` when the script gives one, otherwise from running the
request's tool of that name (an unknown name is an error result, as on a
real engine):

```ts
const engine = new FakeBotEngine(() => [
  { type: 'tool.started', callId: 'c1', name: 'remember', input: { fact: 'likes tea' } },
  { type: 'tool.started', callId: 'c2', name: 'WebSearch', input: {}, result: { output: 'hits' } },
  { type: 'text.done', text: 'Noted.' },
]);
```

## A bot engine as an `LlmService`

`engineLlm(engine, { provider, apiKey, accountId, model, effort })` puts a
bot engine's `complete` behind `@oppenheimer/backend-llm`'s `LlmService`, so
a caller that runs on a workspace's own credential or on the deployment's
LLM holds one interface: voice's polish does
(`apps/api/src/voice/infrastructure/polish-llm.adapter.ts`). One user
message, no history. A bot engine has no temperature or token cap, so a
request that sets `temperature` or `maxTokens` is refused rather than run
without them.

`scratchDir` is optional on a turn and on a completion: only the Claude
engine needs one, and without one it makes its own for the turn and removes
it afterwards.

## Scripts

```bash
pnpm build   # tsc -> dist (CommonJS)
pnpm test    # vitest; a live spec runs only when its key is set: GLM_API_KEY, XAI_API_KEY
```

The GLM one (`src/__tests__/glm.live.spec.ts`) runs one real turn on
z.ai, model `GLM_MODEL` or `glm-5.4`. Put the key in the test command's
environment only, for example
`node --env-file=<file with GLM_API_KEY> node_modules/vitest/vitest.mjs run`.

## Consumed by

`apps/api`: the bots' turns and completions, the voice polish, and the utility
model that names sessions.
