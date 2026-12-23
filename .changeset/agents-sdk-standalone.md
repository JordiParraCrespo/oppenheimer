---
'@oppenheimer/agents-sdk': minor
'@oppenheimer/backend-engine': patch
'@oppenheimer/backend-agents': minor
'@oppenheimer/api': patch
---

`@oppenheimer/agents-sdk`: one turn of an agent as a package of its own, for a
browser or Node, with no dependency. It holds the engine that was
`@oppenheimer/backend-engine`, `runBotTurn`, the loop guard and the redaction. A
host can hand in a `model` of its own in place of an account, so a page needs no
provider key; `./adapter` is the kit for writing another engine.
`@oppenheimer/backend-engine` and `@oppenheimer/backend-agents/sdk` re-export it
under the names and shapes they had. `runTool` starts no tool on a signal
already aborted. What a bot's turn does in the API is unchanged.
