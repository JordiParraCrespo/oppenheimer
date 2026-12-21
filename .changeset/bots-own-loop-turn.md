---
'@oppenheimer/backend-engine': minor
'@oppenheimer/backend-agents': minor
'@oppenheimer/shared': minor
---

The bots' own loop runs a turn: `runTurn` in `@oppenheimer/backend-engine`,
a state machine over the model, tool and steering ports, and
`OwnBotEngine` in `@oppenheimer/backend-agents` behind the `BotEngine`
port, chosen by `engine: 'own'` on the request. The `bot_engine` variant
flag (`sdk` by default) picks the loop per workspace.
