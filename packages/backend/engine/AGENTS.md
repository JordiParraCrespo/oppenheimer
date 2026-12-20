# @oppenheimer/backend-engine — Agent Instructions

The bots' own agent loop (`product/design/bots/engine.md`): talking to
models (the `ModelProvider` port, one adapter per wire format, the
`Transport` port and the registry) and the turn (`runTurn`, a state
machine over injected ports). `@oppenheimer/backend-agents` runs it behind
the `BotEngine` port.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) and
> [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md).

## Layout

```
src/
├── models/
│   ├── model.types.ts                       # the port and our neutral types: request, messages, events
│   ├── model.errors.ts                      # ModelError and its six kinds
│   ├── model-stream.ts                      # runModelStream (one done, last), MessageBuilder, HTTP failures
│   ├── anthropic-messages.provider.ts       # Anthropic, GLM, DeepSeek
│   ├── openai-responses.provider.ts         # OpenAI, ChatGPT, xAI
│   ├── openai-chat-completions.provider.ts  # Gemini
│   ├── openai-errors.ts                     # the OpenAI-family error shapes and kinds both OpenAI adapters read
│   ├── model-registry.ts                    # createModelProvider: provider id → adapter
│   └── __tests__/                           # the contract suite, request specs, recorded fixtures
├── turn/
│   ├── turn.types.ts                        # the turn's ports, input, events, continue and end reasons
│   ├── turn.ts                              # decide (the pure step), runTurn (the loop over the ports)
│   ├── failover.ts                          # FailoverPolicy: whether a failed model call is sent again, and when
│   └── __tests__/                           # the turn over a scripted model
├── transport/                               # Transport port, HTTP + SSE, the SSE parser
└── index.ts
```

## Conventions

- **No server-only dependency.** No NestJS, no vendor SDK, no database
  driver: the loop must later run on a host as a Node process. A new
  dependency is a decision for review.
- **No SDK or wire type crosses the port.** The adapters turn their wire's
  JSON into our types; nothing in `index.ts` names a wire field.
- **One adapter per wire format, not per company.** A new provider that
  speaks a wire we have is a case in `model-registry.ts`, not a class.
- **Every adapter goes through `runModelStream`.** It is what makes the
  contract hold whatever the wire does: one `done`, last, no throw, abort
  keeps the partial message.
- **Adapters never call `fetch`.** They hand a `TransportRequest` to the
  `Transport`, so the WebSocket transport slots in without touching them.
- **Keys come in on the settings.** Never read a provider variable from
  `process.env`; every error message goes through `providerDetail`, which
  replaces an echoed key.
- **No model ids in code.** Tests use `test-model`.
- **Tests run against a provider on localhost** (`RecordedServer`), never a
  `fetch` double: the real transport and parser run under every adapter.
  A new wire behaviour gets a recording in `fixtures/<wire>/` and a case in
  the contract suite, which every adapter then has to pass.
- **The turn decides in one pure function** (`decide`): every continue
  and every end has a named reason, and every path is tested without a
  model. Effects (the model, the tools, the person's messages) are ports.
- **The turn's promises**: every tool call gets exactly one result, one
  `end` comes last and nothing throws, and Stop always ends it.
- Ships **CommonJS**.

## Commands

```bash
pnpm --filter @oppenheimer/backend-engine build
pnpm --filter @oppenheimer/backend-engine test
pnpm --filter @oppenheimer/backend-engine arch
```
