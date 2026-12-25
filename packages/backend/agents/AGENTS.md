# @oppenheimer/backend-agents — Agent Instructions

The engines a bot's turn runs on: one `BotEngine` port over the Claude Agent
SDK (`anthropic`, `glm`, `deepseek`) and the OpenAI Agents SDK (`openai`, and `chatgpt`,
the same engine pointed at ChatGPT's Codex backend on a subscription sign-in,
`xai` at xAI's Responses API, and `gemini` at the Gemini API's
OpenAI-compatible Chat Completions). Designed in
`product/design/bots/bots.md` §2.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) and
> [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md).

## Layout

```
src/
├── bot-engine.ts          # the port: request, tool, event types, abstract BotEngine (run, complete)
├── bot-engine.factory.ts  # createBotEngine: routes by provider
├── engine-llm.ts          # engineLlm: a bot engine's completion as backend-llm's LlmService
├── completion-failure.ts  # completionFailureOf: the kind of a failed completion, what a caller may log of it
├── fake-bot-engine.ts     # FakeBotEngine, for the API's tests
├── turn.ts                # the SDK's guardTurn and runTool, and what only these engines need: steer notes, a call's data
├── claude/                # Claude Agent SDK: options + env, MCP tool server, message translation
├── openai/                # OpenAI Agents SDK: agent and run, stream translation
├── sdk/                   # the ./sdk entry: @oppenheimer/agents-sdk's runBotTurn under its first name
├── own/                   # OwnBotEngine: runBotTurn behind the port
├── __tests__/             # fake, routing, the live GLM spec
└── index.ts
```

## Conventions

- **The only importer of either SDK.** Nothing an SDK names (a type, a
  zod schema, a message shape) appears in what `index.ts` exports;
  `pnpm check:public-api` holds it, and its `ALLOWED` list gets nothing for
  this package.
- **`sdk/` is a re-export.** The loop, the guard and the turn's types are
  `packages/agents-sdk`'s, and a change to them goes there. The entry imports
  nothing else: no agent SDK, no engine built on one, and not
  `bot-engine.ts`, whose `backend-llm` import loads NestJS.
  `sdk-reaches-no-vendor` in `.dependency-cruiser.cjs` holds the first two,
  the API's `own-loop-bot-engine.adapter.spec.ts` the last.
- **No zod value crosses this package.** Both SDKs peer-depend on zod ^4, so
  the package depends on it itself and takes no zod value in or out: a tool
  arrives as JSON Schema.
- **SDKs load lazily.** Each adapter `import()`s its SDK on its first turn,
  so importing the package (and booting the API) starts nothing. The Claude
  SDK is ESM-only; Node 22 loads it from our CommonJS through
  `require(esm)`.
- **Every engine goes through `guardTurn`.** It is what makes the contract
  hold whatever an SDK does: no throw, one `done` last, abort is
  `cancelled` at once, no key in an error.
- **Keys come in on the request.** Never read a provider variable from
  `process.env`, and never pass the API's environment to the Claude
  subprocess: `claudeEnv` builds it from an allowlist.
- **No model ids in code.** Tests use placeholders; the live spec passes
  its model from the test.
- **No test seam in the adapters.** Their constructors take nothing but
  `ClaudeHostBotEngine`'s way to the host, a production dependency; the
  adapter specs `vi.mock` the SDK module (`@anthropic-ai/claude-agent-sdk`,
  `@openai/agents`), which also catches the lazy `import()`, and script the
  stream through the mock. `openai-responses.spec.ts` runs the real Agents
  SDK against a local Responses API server, and
  `gemini-chat-completions.spec.ts` against a local Chat Completions one;
  both must stay unmocked.
- **Tool output is redacted in `runTool`.** The request's key is replaced
  in every tool result before the model or `tool.finished` sees it, the way
  `guardTurn` does for `done.error`.
- **What a call made is data, not words.** A tool's result may carry
  `data` (strings by name: the session it started); the model never reads
  it, and `tool.finished` hands it back. An SDK's own report of a call
  carries only its words, so each adapter records `data` by call id as it
  runs the tool (`ToolCallData`): the OpenAI SDK's `callId`, Claude Code's
  `claudecode/toolUseId` in the MCP call's `_meta`.
- **A tool may wait.** `BotEngineTool.deferrable` marks a tool the engine
  may leave out of the request until the model looks for it. The Claude
  engine defers them when they pass `DEFER_TOOLS_ABOVE_CHARS` together,
  offering `ToolSearch` and setting `ENABLE_TOOL_SEARCH=true`
  (`claudeToolSearch`), on Anthropic's own API only; every other tool keeps
  `anthropic/alwaysLoad`. The OpenAI engines send every tool as before.
- **Model pinning has one owner.** `pinAllModels` sets every variable
  Claude Code picks a model through (`MODEL_VARIABLES`, read from the
  binary the SDK ships); recheck that list when the SDK is upgraded.
- **Two workspace dependencies.** `@oppenheimer/backend-llm`, for the
  contract both model stacks share: `LlmRateLimitError` (what `complete`
  throws on a rate limit) and `LlmService` (what `engineLlm` returns). And
  `@oppenheimer/agents-sdk`, Oppenheimer's own loop, which
  `OwnBotEngine` runs a turn on when the request says `engine: 'own'`
  (`runsOnOwnLoop`: never a Claude subscription's token, never a ChatGPT
  sign-in, never a host turn). Nothing else from the workspace.
- Ships **CommonJS**.

## Commands

```bash
pnpm --filter @oppenheimer/backend-agents build
pnpm --filter @oppenheimer/backend-agents test
```
