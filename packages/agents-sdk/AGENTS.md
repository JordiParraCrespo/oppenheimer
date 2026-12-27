# @oppenheimer/agents-sdk — Agent Instructions

One turn of an agent for any host, in a browser or in Node: the loop, the model
providers, the tool and event contracts, retries. The engine's design is
`product/design/bots/engine.md`; what a host relies on is
[`CONTRACT.md`](./CONTRACT.md).

> Read the root [`CLAUDE.md`](../../CLAUDE.md),
> [`.agents/rules/edge-cases.md`](../../.agents/rules/edge-cases.md) and
> [`.agents/rules/integrations.md`](../../.agents/rules/integrations.md)
> ("Outside the API").

## Layout

```
src/
├── index.ts        # the root entry: runBotTurn, the contracts, the engine, the providers
├── adapter.ts      # ./adapter: the kit for whoever writes another engine
├── bot/            # runBotTurn and its host, guardTurn (the stream contract), runTool, ToolLoopGuard
├── turn/           # runTurn, decide (the pure step), the turn's ports, FailoverPolicy
├── models/         # ModelProvider, one adapter per wire format, ModelError, createModelProvider
└── transport/      # the Transport port, HTTP + SSE, the SSE parser
conformance/        # turns every runtime must play the same, on the built package
examples/browser/   # a page on a gateway its host injects
e2e/                # both of those in Chromium
api/exports.txt     # every exported name; `vitest -u` rewrites it
```

## Conventions

- **It imports nothing but itself**, not even for a type: no npm package, no
  workspace package, no Node module. `arch` holds the imports, `tsconfig.json`
  (no Node types, no `window`) the globals, `pnpm check:public-api` the
  declarations, `smoke` the packed result. What a host has comes in through a
  port.
- **Relative imports end in `.js`**: the ES modules load in a browser unbundled.
- **Only what every runtime has.** `crypto.subtle` is missing on a page over
  plain http, and not every browser iterates a `ReadableStream`: read one with
  `getReader()`, and give anything optional a fallback with a test.
- **A key is never required and never shown.** `BotGatewayHost` has none; one
  that is given goes through `guardTurn` and `providerDetail`. Never read one
  from the environment, and put none in the example.
- **Every engine goes through `guardTurn`, every adapter through
  `runModelStream`.** They are what makes one `done`, last, and no throw hold.
- **One adapter per wire format, not per company.** A provider that speaks a wire
  we have is a case in `model-registry.ts`. Adapters never call `fetch`: they
  hand a `TransportRequest` to the `Transport`.
- **The turn decides in one pure function** (`decide`): every continue and every
  end has a named reason. Every tool call gets exactly one result.
- **Awaiting is a place Stop can land.** Code that awaits between a tool's
  `tool.started` and its `run` checks the signal again before running it.
- **No model ids in code.** Tests use `test-model`.
- **Provider tests run against `RecordedServer`** on localhost, never a `fetch`
  double. A new wire behaviour gets a recording and a case in the contract suite.
- **A behaviour a host can see gets a scenario** in `conformance/scenarios.mjs`,
  so Node, Chromium and the packed consumer all play it.
- **A change here is agentic**: the evals own it (`scripts/evals/README.md`), and
  only `BOT_EVAL_ENGINE=own` with a provider key reaches this loop.

## Commands

```bash
pnpm --filter @oppenheimer/agents-sdk build
pnpm --filter @oppenheimer/agents-sdk test
pnpm --filter @oppenheimer/agents-sdk arch
pnpm --filter @oppenheimer/agents-sdk smoke              # needs a build
pnpm --filter @oppenheimer/agents-sdk e2e --trace off    # needs a build and Chromium
```
