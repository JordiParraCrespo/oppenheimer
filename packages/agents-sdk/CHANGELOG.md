# @oppenheimer/agents-sdk

## 0.1.0

### Minor Changes

- d26797d: A bot that works on its home host now says when that host doesn't give bots a full shell, and links to its Home host page instead of offering Retry. A goal pauses because it needs you and a loop stops, rather than running into the same refusal. The failure kind is `host_blocked`. `ChatErrorAction` takes a `render`, for an action that is a link.
- 6969038: `@oppenheimer/agents-sdk`: one turn of an agent as a package of its own, for a
  browser or Node, with no dependency. It holds the engine that was
  `@oppenheimer/backend-engine`, `runBotTurn`, the loop guard and the redaction. A
  host can hand in a `model` of its own in place of an account, so a page needs no
  provider key; `./adapter` is the kit for writing another engine.
  `@oppenheimer/backend-agents/sdk` re-exports it under the names and shapes it
  had. `runTool` starts no tool on a signal
  already aborted. What a bot's turn does in the API is unchanged.
- 1b15199: The own loop retries a failed model call that showed nothing:
  `FailoverPolicy` and `RetryFailoverPolicy` in `@oppenheimer/agents-sdk`
  (a rate limit and a dropped connection up to four times, an overload up to
  three, with doubling waits or until a rate limit lifts within a minute),
  used by `OwnBotEngine`.
- 8a083c9: The bots' own loop runs a turn: `runTurn` in `@oppenheimer/agents-sdk`,
  a state machine over the model, tool and steering ports, and
  `OwnBotEngine` in `@oppenheimer/backend-agents` behind the `BotEngine`
  port, chosen by `engine: 'own'` on the request. The `bot_engine` variant
  flag (`sdk` by default) picks the loop per workspace.
- 54ee309: A new package for the bots' own agent loop. Its first layer talks to
  models: a `ModelProvider` port with neutral types, adapters for Anthropic
  Messages (Anthropic, GLM, DeepSeek), OpenAI Responses (OpenAI, ChatGPT,
  xAI) and OpenAI Chat Completions (Gemini) over a `Transport` port, one
  error list of six kinds, and a registry. Not used by any bot yet.

### Patch Changes

- 24eaa09: A bot's turn that OpenAI refuses, for its content or a picture in it, after it started answering now says so: the chat asks for another message or model instead of offering to send the same one again, and the bots' own loop no longer sends it again by itself. On a ChatGPT or OpenAI bot, a rate limit, a spent quota and a full context that arrive the same way are named too, and so is a refused key. When OpenAI asks a bot to slow down, the chat says it is a rate limit, not that the provider is down.
- aff2cca: Analytics prices every model the bots, Codex and Antigravity offer, not only
  Claude's: OpenAI, Gemini (Gemini 4 Neon among them), Grok, GLM, DeepSeek, Kimi
  and Muse, each read off its provider's pricing page with the date. A model
  with no published price still reads "No price".

  A bot on OpenAI or a ChatGPT sign-in now records the tokens written to the
  prompt cache apart from its input, since GPT-5.6 and later charge more for them.

- 17b979d: A retried model call never waits longer than `maxDelayMs`: the spread is applied before the cap, not after it, so a 1 s cap no longer waits up to 1.2 s. A rate limit the provider dated still waits until its time, up to `maxWaitMs`.
