---
'@oppenheimer/backend-agents': minor
'@oppenheimer/api': patch
---

The bot turn SDK, `@oppenheimer/backend-agents/sdk`: `runBotTurn` runs one
turn on Oppenheimer's own loop in any Node process, over ports the host owns
(account, model, tools, steering, retry policy). The API runs its own-loop
turns through it with one Nest adapter; what a turn reports is unchanged.
