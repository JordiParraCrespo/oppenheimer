---
"@oppenheimer/web": minor
"@oppenheimer/api": minor
"@oppenheimer/api-contracts": minor
"@oppenheimer/api-client": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/shared": minor
"@oppenheimer/translations": minor
---

What an agent did reads the same in a bot's chat and in a session's: one line
per call, its words, command and facts on one baseline, only "failed" and the
reason in red. A bot's line now names the command it ran, not its folder or its
host, and a session's tells a web search from a page it opened. The design
system's `ToolCallGroup`, `ToolCallRow`, `ToolCallLive`, `ReasoningRow`,
`SubagentRunCard` and `SubagentRow` are gone: a `Trace` draws them all.

A run of one kind says what it did ("Ran 3 commands") and a mix in a
bot's chat "Used 4 tools".
A bot's step now carries what became of a call that answered without an error
(`outcome`): one waiting on a card reads "Asked to run", and one that did
not do its work, or may not have (its host refused it, was offline or never
answered, a page did not confirm a submit, a command ended with an exit code, no image,
forecast, place, product page or attachment could be had, a form was not valid, a
limit was reached), says "failed" and why. The line that reports a call run
after a yes on its card still says "Done", whatever came of it. The phone app keeps its
own drawing.
